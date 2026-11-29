# Candidate scoped verification output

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

⚡ Done in 49ms

```
## `mise exec -- node --test tests/usage-spec.test.mjs tests/hub-commands.integration.test.mjs`

Exit: 0

```text
✔ real hub: native parity, valid parsing, generated block readback and disclosed lint baseline (540.590029ms)
✔ real CLI: dry run is read-only, generation preserves outside bytes, repeat is byte-identical (526.413617ms)
✔ command and flag drift exits 6; regen clears drift; independent errors retain exit 3 (1099.736164ms)
✔ missing spec skips; invalid and genuinely unreadable specs refuse without mutation (964.013734ms)
✔ markers: missing both refuse without mutation (303.673157ms)
✔ markers: missing start refuse without mutation (335.569147ms)
✔ markers: missing end refuse without mutation (382.867062ms)
✔ markers: duplicate start refuse without mutation (382.284472ms)
✔ markers: duplicate end refuse without mutation (320.741776ms)
✔ markers: reversed refuse without mutation (289.883133ms)
✔ symlink: hub, dangling=false, refuses without target effects (269.751473ms)
✔ symlink: ancestor, dangling=false, refuses without target effects (249.130009ms)
✔ symlink: SKILL.md, dangling=false, refuses without target effects (271.177013ms)
✔ symlink: usage.kdl, dangling=false, refuses without target effects (277.598732ms)
✔ symlink: hub, dangling=true, refuses without target effects (307.835891ms)
✔ symlink: ancestor, dangling=true, refuses without target effects (273.840119ms)
✔ symlink: SKILL.md, dangling=true, refuses without target effects (311.864464ms)
✔ symlink: usage.kdl, dangling=true, refuses without target effects (242.732626ms)
✔ committed workforce usage spec stays byte-identical to fresh native emission (211.33706ms)
✔ flume emits real-parser-compatible usage KDL from its Commander tree (253.387624ms)
ℹ tests 20
ℹ suites 0
ℹ pass 20
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 7396.991096

```
## `node --check tests/usage-spec.test.mjs`

Exit: 0

```text

```
## `node --check tests/hub-commands.integration.test.mjs`

Exit: 0

```text

```
## `git diff --check`

Exit: 0

```text

```
