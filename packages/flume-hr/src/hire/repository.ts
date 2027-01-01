/**
 * Git for the exits and returns of an employee: path-scoped commits in the repository that holds the role directory.
 *
 * Some repositories are worktrees-only: a tracked `.worktrees-only` file at the root, and a machine-wide hook that refuses
 * a commit in the primary checkout, because every agent shares that checkout and a commit there sits unpushed on
 * everyone's main. Retiring somebody there used to end in "not committed" (2027-01-01, pile-of-dumb-things-pm), and the
 * advice printed was the very commit the hook refuses. `commitAndPush` makes the same commit the way that repository
 * wants it: in a throwaway worktree of the upstream branch, pushed from there, and then the shared checkout is
 * fast-forwarded to it. The repository's hooks run on that commit like on any other.
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function git(cwd: string, args: string[], timeout = 60_000) {
  return spawnSync("git", args, { cwd, encoding: "utf8", timeout, shell: false, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
}

type GitRun = ReturnType<typeof git>;
const q = (value: string): string => JSON.stringify(value);
/** The line of git's output that says why, without its hints. */
const why = (run: GitRun): string => {
  if (run.error) return run.error.message;
  const lines = `${run.stderr}\n${run.stdout}`.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("hint:"));
  return lines.find((line) => /^(?:error|fatal):/u.test(line)) ?? lines[0] ?? `git exited ${run.status}`;
};

/** Push the commit just made: once, then once more after a rebase onto the upstream. `command` is the manual finish when it could not. */
export function pushRepository(repo: string): { note: string; command?: string } {
  if (git(repo, ["remote"]).stdout.trim() === "") return { note: "no remote to push to" };
  if (git(repo, ["rev-parse", "--abbrev-ref", "@{u}"]).status !== 0) return { note: "no upstream to push to", command: `git -C ${q(repo)} push -u origin HEAD` };
  let pushed = git(repo, ["push", "-q"], 120_000);
  if (pushed.status !== 0 && git(repo, ["pull", "-q", "--rebase", "--autostash"], 120_000).status === 0) pushed = git(repo, ["push", "-q"], 120_000);
  if (pushed.status !== 0) return { note: `push failed: ${pushed.stderr.trim().split("\n")[0]}`, command: `git -C ${q(repo)} pull --rebase --autostash && git -C ${q(repo)} push` };
  return { note: "pushed" };
}

/** Does this checkout refuse commits? The primary checkout of a repository that says `.worktrees-only`; its worktrees do not. */
export function refusesCommits(dir: string): boolean {
  const asked = git(dir, ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-dir", "--git-common-dir"]);
  const [top, own, common] = asked.stdout.trim().split("\n");
  return asked.status === 0 && own === common && existsSync(join(top ?? "", ".worktrees-only"));
}

interface Upstream { remote: string; branch: string; ref: string }

/** Where the checked-out branch is pushed to, or null (no upstream, or a detached HEAD). */
function upstreamOf(dir: string): Upstream | null {
  const head = git(dir, ["symbolic-ref", "-q", "HEAD"]).stdout.trim();
  if (!head) return null;
  const [remote, branch, ref] = git(dir, ["for-each-ref", "--format=%(upstream:remotename)%0a%(upstream:remoteref)%0a%(upstream)", head]).stdout.trim().split("\n");
  return remote && branch && ref ? { remote, branch, ref } : null;
}

/** The command that makes this commit by hand, in a form the repository accepts. `paths` are relative to `dir`. */
export function commitByHand(dir: string, paths: string[], message: string): string {
  const here = `git -C ${q(dir)}`, files = paths.map(q).join(" "), subject = q(message.split("\n")[0]!);
  if (!refusesCommits(dir)) return `${here} commit -m ${subject} -- ${files} && ${here} push`;
  const to = upstreamOf(dir);
  const spare = `git -C "$w"`;
  return [
    `w=$(mktemp -d)/repo`, `${here} worktree add --detach "$w" ${to ? to.ref : "HEAD"}`, `${here} diff --binary HEAD -- ${files} | ${spare} apply --index --3way`,
    `${spare} commit -m ${subject}`, `${spare} push ${to ? `${to.remote} HEAD:${to.branch}` : "origin HEAD"}`, `${here} worktree remove "$w"`,
  ].join(" && ");
}

export interface Commit {
  /** The change is a commit (or already was one upstream). `false`: nothing was committed, and the files still hold the change. */
  ok: boolean;
  /** `commit abc1234, pushed`, or why there is no commit. */
  note: string;
  /** What is left to do by hand, when something is. */
  command?: string;
}

/** Commit the changes to `paths` (relative to `dir`; additions and removals already staged) and nothing else, then push. */
export function commitAndPush(dir: string, paths: string[], message: string): Commit {
  if (refusesCommits(dir)) return commitInWorktree(dir, paths, message);
  const committed = git(dir, ["commit", "-q", "-m", message, "--", ...paths]);
  if (committed.status !== 0) return { ok: false, note: (committed.stderr || committed.stdout).trim().split("\n")[0]!, command: commitByHand(dir, paths, message) };
  const sha = git(dir, ["rev-parse", "--short", "HEAD"]).stdout.trim();
  const pushed = pushRepository(dir);
  return { ok: true, note: `commit ${sha}, ${pushed.note}`, ...(pushed.command ? { command: pushed.command } : {}) };
}

function commitInWorktree(dir: string, paths: string[], message: string): Commit {
  const failed = (note: string): Commit => ({ ok: false, note, command: commitByHand(dir, paths, message) });
  // Staged, the shared checkout can be fast-forwarded to the commit: git keeps an entry that already says what the commit says.
  if (git(dir, ["diff", "--quiet", "--", ...paths]).status !== 0) {
    const staged = git(dir, ["add", "-u", "--", ...paths]);
    if (staged.status !== 0) return failed(`could not stage the change: ${why(staged)}`);
  }
  const to = upstreamOf(dir);
  if (to) git(dir, ["fetch", "-q", to.remote], 120_000); // Offline, the push below says so.
  const base = to?.ref ?? "HEAD";
  /** Bring the shared checkout to the commit, if it can be done without touching anybody's edits. */
  const settle = (sha: string, note: string): Commit => {
    const moved = git(dir, ["merge", "-q", "--ff-only", sha], 300_000);
    return moved.status === 0 ? { ok: true, note } : { ok: true, note: `${note}; the shared checkout is not on it yet: ${why(moved)}`, command: `git -C ${q(dir)} merge --ff-only ${to?.ref ?? sha}` };
  };
  // A run that pushed and could not update the checkout is finished here, without a second commit.
  if (git(dir, ["diff", "--cached", "--quiet", base, "--", ...paths]).status === 0) return settle(base, `already on ${base}`);

  const scratch = mkdtempSync(join(tmpdir(), "flume-commit-"));
  const spare = join(scratch, "repo"), patch = join(scratch, "change.patch");
  try {
    const diff = git(dir, ["diff", "--cached", "--binary", "--full-index", "--no-ext-diff", "--no-textconv", "--no-color", "--no-relative", "--src-prefix=a/", "--dst-prefix=b/", `--output=${patch}`, "HEAD", "--", ...paths]);
    if (diff.status !== 0) return failed(`could not read the change: ${why(diff)}`);
    const added = git(dir, ["worktree", "add", "-q", "--detach", spare, base], 300_000);
    if (added.status !== 0) return failed(`could not make a worktree: ${why(added)}`);
    const applied = git(spare, ["apply", "--index", "--3way", patch]);
    if (applied.status !== 0) return failed(`the change does not fit ${base}: ${why(applied)}`);
    const committed = git(spare, ["commit", "-q", "-m", message]);
    if (committed.status !== 0) return failed(why(committed));
    const head = (): string => git(spare, ["rev-parse", "HEAD"]).stdout.trim();
    const noted = (note: string): string => `commit ${head().slice(0, 7)}, ${note}`;
    if (!to) {
      const pushed = pushRepository(dir);
      const settled = settle(head(), noted(pushed.note));
      return settled.command || !pushed.command ? settled : { ...settled, command: pushed.command };
    }
    const push = (): GitRun => git(spare, ["push", "-q", to.remote, `HEAD:${to.branch}`], 120_000);
    let pushed = push();
    if (pushed.status !== 0 && git(spare, ["fetch", "-q", to.remote], 120_000).status === 0 && git(spare, ["rebase", "-q", to.ref]).status === 0) pushed = push();
    // Not fast-forwarded to an unpushed commit: that is exactly what the repository's rule is against. The commit stays in its object store.
    if (pushed.status !== 0) return { ok: true, note: noted(`push failed: ${why(pushed)}`), command: `git -C ${q(dir)} push ${to.remote} ${head()}:${to.branch} && git -C ${q(dir)} merge --ff-only ${to.ref}` };
    return settle(head(), noted("pushed"));
  } finally {
    git(dir, ["worktree", "remove", "--force", spare]);
    rmSync(scratch, { recursive: true, force: true });
    git(dir, ["worktree", "prune"]);
  }
}
