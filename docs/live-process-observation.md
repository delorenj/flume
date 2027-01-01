# Who runs which Hermes process

`flume review --domain live_process [--json]` answers it read-only, from `/proc`. It never signals, drains or
restarts anything. The code is `packages/flume-hr/src/org/live-process.ts`; `tests/live-process-regressions.mjs`
holds every case below.

## What is looked at

- A process is a candidate when its name is `hermes` or a Python interpreter. It is selected when its command
  really starts Hermes: the `hermes` executable or console script, or `python -m hermes`, `hermes_cli` or
  `hermes_cli.main`, in any spelling Python accepts (`-mhermes_cli.main`, `-Bum hermes_cli.main`, switches before the
  entrypoint). Text in `-c` source, a prompt, a script's own arguments or anything after `--` is never read as one.
- The scan runs in a child process under the review's probe budget, run deadline and cancellation. Each file read is
  capped at 16 KiB and the table at 100,000 entries. Only PIDs, employee ids and fixed phrases leave that child:
  never a command line, an environment value or an error message.

## Who it belongs to

An employee is named only when the evidence agrees: a profile flag (`--profile`, `-p`, before or after the action)
and `HERMES_HOME`, matched against the whole registry even under `--agent`. Two identities, an unregistered one, a
home outside the profile root, or no identity at all stays a host finding. Nobody is guessed.

The host may run one shared gateway and one shared dashboard at the declared root. A second of either, or one
without that root, is reported. Any number of workers and interactive sessions is fine when each has one owner.

## When something cannot be read

| What happened | Host finding | The employees |
| --- | --- | --- |
| The table, the probe or one of this user's own candidate processes cannot be read | `error` | `error`: a process of theirs could be hidden |
| A process run by another user cannot be read | `error`, naming the PID | unaffected: every desk runs as this user |
| A process ended while it was being read | `warn`, naming the PID | unaffected: it is no longer running |
| Nothing is running | `pass` | `pass`. Whether a service should be up is the systemd observer's question |
