/**
 * Turn a scratch repository (pushed, on `main`) into a worktrees-only one: the tracked marker file, and a pre-commit hook
 * with the same rule as this machine's guard, so a commit in the primary checkout is refused and one in a worktree is not.
 * `refuse(text)` makes the hook refuse every commit, `refuse("")` stops that.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function makeWorktreesOnly(repo, env = process.env) {
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: repo, env, encoding: "utf8" });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout;
  };
  writeFileSync(join(repo, ".worktrees-only"), "Commit in a worktree; this checkout is shared.\n");
  git("add", ".worktrees-only");
  git("commit", "-q", "-m", "worktrees only", "--", ".worktrees-only");
  git("push", "-q");
  const hooks = join(repo, ".git", "guard-hooks"), refusal = join(hooks, "refuse");
  mkdirSync(hooks, { recursive: true });
  writeFileSync(join(hooks, "pre-commit"), `#!/bin/sh
[ -f ${JSON.stringify(refusal)} ] && { cat ${JSON.stringify(refusal)} >&2; exit 1; }
[ -f "$(git rev-parse --show-toplevel)/.worktrees-only" ] || exit 0
[ "$(git rev-parse --path-format=absolute --git-dir)" = "$(git rev-parse --path-format=absolute --git-common-dir)" ] || exit 0
echo "this checkout is shared: commit in a worktree" >&2
exit 1
`, { mode: 0o755 });
  git("config", "core.hooksPath", hooks);
  const attempt = spawnSync("git", ["commit", "-q", "--allow-empty", "-m", "x"], { cwd: repo, env, encoding: "utf8" });
  assert.match(attempt.stderr, /commit in a worktree/u, "the fixture's own rule holds");
  return {
    git,
    refuse: (text) => (text ? writeFileSync(refusal, `${text}\n`) : rmSync(refusal, { force: true })),
    /** The primary checkout is on the pushed main, with nothing of ours left over (`others`: paths somebody else had changed). */
    settled: (others = []) => {
      assert.equal(git("rev-parse", "HEAD"), git("ls-remote", "origin", "refs/heads/main").replace(/\t.*\n$/u, "\n"), "the shared checkout is on the pushed main");
      assert.deepEqual(git("status", "--porcelain").split("\n").filter(Boolean).map((line) => line.slice(3)), others);
      assert.equal(git("worktree", "list").trim().split("\n").length, 1, "the throwaway worktree is gone");
    },
  };
}
