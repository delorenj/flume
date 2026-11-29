# Actual adoption output

```json
{
  "baseline": "3d25dc717a6319a491e0be9f1989982f5880e308",
  "spec_sha256": "db5c8425cb9110938b7c7a2267ac1df83a6cb5ae8bfea39fc613d3998e96c739",
  "hub_sha256": "d16164623d34eceb1478e4234d63846a4ab9938ab41e02fcd351b10ce9dec73e",
  "prefix_sha256": "584f11543422c59d5cac8e21b6dea030552df734a727b7ecb32b14cb742e1b1c",
  "suffix_sha256": "93d7177706ddedecb43246f4b15621b5e7f1be67a45fb7f84214eace94b8be2c",
  "outside_original_inventory_preserved": true,
  "dry_run_read_only": true,
  "first_changed": true,
  "second_changed": false,
  "repeat_mtime_unchanged": true,
  "outside_markers_preserved": true,
  "lint_codes": [
    "E_HUB_COUNT",
    "E_HUB_FRONTMATTER",
    "W_HUB_PROVENANCE",
    "W_HUB_SIZE"
  ]
}
```
## `mise exec -- npm run typecheck`

Exit: 0

```text

> flume@1.0.0 typecheck
> npm run typecheck --workspaces --if-present


> @delorenj/flume-core@1.0.0 typecheck
> tsc --noEmit -p tsconfig.json


> @delorenj/flume-hr@1.0.0 typecheck
> tsc --noEmit -p tsconfig.json


```
## `mise exec -- npm run build`

Exit: 0

```text

> flume@1.0.0 build
> npm run build --workspaces --if-present


> @delorenj/flume-hr@1.0.0 build
> esbuild src/index.ts src/mcp-server.ts --bundle --packages=external --platform=node --format=esm --sourcemap --outdir=dist


  dist/index.js             1.7mb ⚠️
  dist/mcp-server.js      969.5kb
  dist/index.js.map         3.7mb
  dist/mcp-server.js.map    2.5mb

⚡ Done in 53ms

```
## `mise exec -- node packages/flume-hr/dist/index.js --usage-spec`

Exit: 0

```text
[Native output captured verbatim to skills/agent-fleet-operations/usage.kdl; sha256 db5c8425cb9110938b7c7a2267ac1df83a6cb5ae8bfea39fc613d3998e96c739; 38307 bytes]

```
## `mise exec -- usage lint -W /home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations/usage.kdl`

Exit: 0

```text
No issues found.

```
## `mise exec -- usage generate json -f /home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations/usage.kdl`

Exit: 0

```text
[Real parser JSON loaded and validated; sha256 0e0ebaa4ad34e059e608fd6198fdebda3af2feafc7fc160933807d459a42b2cf; 200334 bytes]

```
## `mise exec -- node /home/delorenj/code/skillex/dist/cli.js skill commands --path /home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations --dry-run --json`

Exit: 0

```text
{"schema":2,"command":"skill commands","ok":true,"exit":0,"data":{"path":"/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations/SKILL.md","changed":true,"skipped":false},"findings":[]}

```
## `mise exec -- node /home/delorenj/code/skillex/dist/cli.js skill commands --path /home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations --json`

Exit: 0

```text
{"schema":2,"command":"skill commands","ok":true,"exit":0,"data":{"path":"/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations/SKILL.md","changed":true,"skipped":false},"findings":[]}

```
## `mise exec -- node /home/delorenj/code/skillex/dist/cli.js skill commands --path /home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations --json`

Exit: 0

```text
{"schema":2,"command":"skill commands","ok":true,"exit":0,"data":{"path":"/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations/SKILL.md","changed":false,"skipped":false},"findings":[]}

```
## `mise exec -- node /home/delorenj/code/skillex/dist/cli.js skill lint --path /home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations --json`

Exit: 3

```text
{"schema":2,"command":"skill lint","ok":false,"exit":3,"data":{"name":"agent-fleet-operations","path":"/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations","source":null,"checkout":null,"lines":970,"files":9,"links":24},"findings":[{"code":"E_HUB_COUNT","severity":"error","message":"/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills holds 3 skills; a repository has exactly one hub.","path":"/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills","name":"agent-fleet-operations","detail":["agent-fleet-operations","hermes-pm-template-maintenance","plane-identity-provisioning"],"fix":"Keep one hub per repository and route to components inside it (subskills/<name>/SUBSKILL.md)."},{"code":"W_HUB_SIZE","severity":"warning","message":"SKILL.md has 970 lines; the lint budget is 500 (target 200).","path":"/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations/SKILL.md","name":"agent-fleet-operations","fix":"Move facts that need more than a route row into references/ and route to them."},{"code":"E_HUB_FRONTMATTER","severity":"error","message":"SKILL.md frontmatter is incomplete or invalid.","path":"/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations/SKILL.md","name":"agent-fleet-operations","detail":["description has 1147 characters; the limit is 1024"],"fix":"Give the hub a canonical name (at most 64 characters) and a description of at most 1024 characters."},{"code":"W_HUB_PROVENANCE","severity":"warning","message":"A repo-owned skill carries a .source.yaml; its provenance is the repository itself.","path":"/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/skills/agent-fleet-operations/.source.yaml","name":"agent-fleet-operations","fix":"Delete the stale provenance receipt from the hub."}]}

```
