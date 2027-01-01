/** Git for the exits and returns of an employee: path-scoped commits in the repository that holds the role directory. */

import { spawnSync } from "node:child_process";

export function git(cwd: string, args: string[], timeout = 60_000) {
  return spawnSync("git", args, { cwd, encoding: "utf8", timeout, shell: false, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
}

/** Push the commit just made: once, then once more after a rebase onto the upstream. `command` is the manual finish when it could not. */
export function pushRepository(repo: string): { note: string; command?: string } {
  if (git(repo, ["remote"]).stdout.trim() === "") return { note: "no remote to push to" };
  if (git(repo, ["rev-parse", "--abbrev-ref", "@{u}"]).status !== 0) return { note: "no upstream to push to", command: `git -C ${JSON.stringify(repo)} push -u origin HEAD` };
  let pushed = git(repo, ["push", "-q"], 120_000);
  if (pushed.status !== 0 && git(repo, ["pull", "-q", "--rebase", "--autostash"], 120_000).status === 0) pushed = git(repo, ["push", "-q"], 120_000);
  if (pushed.status !== 0) return { note: `push failed: ${pushed.stderr.trim().split("\n")[0]}`, command: `git -C ${JSON.stringify(repo)} pull --rebase --autostash && git -C ${JSON.stringify(repo)} push` };
  return { note: "pushed" };
}
