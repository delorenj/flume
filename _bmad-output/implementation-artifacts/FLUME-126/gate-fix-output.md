# FLUME-126 normal test gate follow-up — actual command output

## `mise exec -- npm test -- --list usage-spec hub-commands`

Exit: 0

```text

> flume@1.0.0 test
> node scripts/run-tests.mjs --list usage-spec hub-commands

suite  usage-spec.test
suite  hub-commands.integration.test

2 step(s)
```

## `mise exec -- npm test -- usage-spec hub-commands`

Exit: 0

```text

> flume@1.0.0 test
> node scripts/run-tests.mjs usage-spec hub-commands

gate  typecheck ... ok (4.1s)
gate  build ... ok (249ms)
[ 1/2] usage-spec.test ... PASS (438ms)
[ 2/2] hub-commands.integration.test ... PASS (7.7s)

========================================================================
SUMMARY  attempted 2  passed 2  failed 0  quarantined-failing 0  (8.2s)
========================================================================
All suites passed.
```

## `mise exec -- node --check scripts/run-tests.mjs`

Exit: 0

```text
```

## `mise exec -- node --check tests/hub-commands.integration.test.mjs`

Exit: 0

```text
```

## `git diff --check`

Exit: 0

```text
```

## Deliberate missing-supported-generator probe: `mise exec -- npm test -- --no-typecheck --no-build hub-commands` (SKILLEX_CLI unset)

Exit: 1; 1/1 suite attempted, 1 failed; no skip. The pinned package's `skill commands` subcommand is absent.

```text

> flume@1.0.0 test
> node scripts/run-tests.mjs --no-typecheck --no-build hub-commands

[ 1/1] hub-commands.integration.test ... FAIL (195ms)

========================================================================
SUMMARY  attempted 1  passed 0  failed 1  quarantined-failing 0  (195ms)
========================================================================
FAIL      hub-commands.integration.test
node:internal/modules/run_main:107
    triggerUncaughtException(
    ^

AssertionError [ERR_ASSERTION]: Unsupported Skillex generator: /home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/node_modules/@delorenj/skillex/dist/cli.js
    at file:///home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands/tests/hub-commands.integration.test.mjs:22:8
    at ModuleJob.run (node:internal/modules/esm/module_job:437:25)
    at async node:internal/modules/esm/loader:639:26
    at async asyncRunEntryPointWithESMLoader (node:internal/modules/run_main:101:5) {
[Node assertion details truncated; exit and gate summary retained]
```

Full unfiltered aggregate suite deliberately not run. Main advanced to f2f9433407ee4d0fd3c91de8dec67cc7452280f7; source worktree remains isolated from its dirty shared checkout.
