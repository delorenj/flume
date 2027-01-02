# PJAN-14 — runtime backup technical checkpoint

**Disposition: HOLD. Not safe for main landing, registration, activation, or live
backup/restore.** Ordinary source-branch preservation is authorized; the parent
`pjangler-pm` owns that separate delivery. This checkpoint is technical evidence,
not a replacement for board state. The unsafe runner is already present on main;
this source-only containment is not deployed there. Do not operate the runner on
live data.

## Source-only containment candidate

The branch now contains a fail-closed guard at the start of both `run()` and
`restore_archive()`. It refuses unconditionally, including direct callers and
concurrent invocations; inventory and verify remain available. Refusal preserves
existing archives, checksums and success/attempt receipts; Candybar's explicit
result-file interface still receives failure. This is partial containment, **not**
a working backup, restore or PJAN-14 acceptance. The old unsafe executable on
main is unaffected until a separately reviewed containment-only integration;
never merge unsafe predecessors wholesale to deliver this guard.

Synthetic checks exercise CLI and direct-entrypoint refusals, concurrently issued
commands, prior artifact preservation, Candybar failure reporting, fixture inventory,
and verification of an existing synthetic archive. `verify` writes a private
temporary extraction under its destination and assumes a trusted destination;
this guard does not resolve the separate verification-path concurrency question.
The previous recovery regressions depending on enabled run/restore are explicitly
skipped, not counted as passed. No real fleet state was backed up or restored.

This containment round: `/usr/bin/python3 tests/runtime-backup-regressions.py`
and `python3 tests/runtime-backup-regressions.py` each exited 0 with 8 passing,
24 skipped; real-engine provisioning fixture exited 0 with 3 cases. `npm run
typecheck` and `npm run build` exited 0. The first guard test run on both
interpreters failed because the synthetic verification destination had incorrect
permissions; its fixture was corrected to 0700 and both were rerun successfully.
Full `npm test` was not run because its baseline hardcodes `/tmp`, outside the
scratch-only boundary. No independent review is claimed for this candidate.

## Candidate and ownership

- Independently reviewed candidate: `6bf1dbc53040f347ea18a8c67353175890cb05f7`,
  based on `4e26fa018c3346d28d22f0712b429b8e9b0a7f04`; checkpoint commit
  `c379036634bf11673edc21ab29d6d06b934548cb` is an ancestor.
- Lane: Flume worktree `fix/PJAN-14-runtime-backup-safety`. Candidate paths:
  `scripts/hermes-runtime-backup.py`, `tests/runtime-backup-regressions.py`,
  `docs/runtime-backups.md`. This handoff additionally owns this checkpoint file.
  No submodule pointer was changed; the isolated worktree's template clone was
  provisioned from the local canonical object at
  `cf956ca9a2b3a79078d1f115bf5087f8809b5988`.
- Continuation owner: `pjangler-pm` coordinates; Flume owns the backup adapter,
  source corrections, test contract and remediation of its existing main exposure.
  Candybar owns scheduling, not the backup implementation. No live mutation was
  performed by this worker.

## Independent review of exact candidate

The independent SPEC verdict is **PARTIAL**: fixtures demonstrate required-store
omission and simple replacement handling, and restore containment improves, but
full race-safe publication is not established. QUALITY is **HOLD**. Ticket/live
release is **FAIL / HOLD**. This is a faithful metadata-only summary of
`pjan14-independent-review-6bf1dbc.json`, not a claim that the review reproduced
all risks.

1. **SQLite source and sidecars (P1, unresolved, prior observation cited):**
   The SQLite connection can open a different inode than the parent's pin during
   pathname replacement. `database_list` and pre/post pathname checks do not
   establish the inode held by the connection. A consistent backup also needs an
   enforceable stable original database **and** WAL/journal/shm namespace across
   open, backup and close, with normal SQLite locking. `/proc` fd accounting is a
   research candidate only: attribution and sidecar continuity are not proven;
   it is not an endorsed solution. No speculative workaround was implemented.
   The independent reviewer confirmed source behavior and cited the historical
   observation; the reviewer did not reproduce it in this round.
2. **Restore publication and cleanup (P1, source-grounded risk, not reproduced):**
   The final parent and staging identity checks precede separate `renameat2` and
   `rmdir` operations. A pinned parent descriptor does not prove that its directory
   remains at an allowed path if moved, and a staging name may change after its
   identity check. `RENAME_NOREPLACE` protects the destination name only; it does
   not atomically authenticate the source or fence parent placement. The cleanup
   name check likewise is separate from removal. Existing deterministic fixture
   replacements around extraction and concurrent destination creation do **not**
   establish these final intervals. Do not claim concurrent mutation safety.
3. **Required store (partial):** inventory carries active post `state.db` device
   and inode; staging checks identity, target mapping and required presence before
   returning a manifest. Fixtures cover omission and simple replacement and the
   omission case preserves prior archive, SHA and last-success. This does not prove
   the SQLite connection identity or complete race-safe end-to-end coverage.

The independent report's source locations refer to the reviewed candidate, not
this documentation-only successor. It did not execute attack probes, modify
source, read live payloads, register a schedule, change the board, or merge.

## Acceptance criteria (ticket-level, not a release certificate)

| AC | Disposition | Evidence and remaining work |
|---|---|---|
| 1 — registered physical sources and config; missing named | **FAIL / partial fixture evidence** | Inventory and required-state cases exist; actual full fleet coverage and identity-safe SQLite snapshots are not established. Do not omit or fabricate an unavailable employee. |
| 2 — fresh/existing untracked runtime migration, preserve other submodules | **NOT RUN end-to-end / fixture pass** | Three disposable provisioning fixtures pass, repeated for fresh, tracked files and gitlink. Live fleet-wide migration/ignore evidence remains incomplete. |
| 3 — forever-ago snapshot, retention, exclusions, recovery and SQLite | **FAIL** | Real engine fixture restores WAL-backed committed rows and exercises retention, modes and links. Held source identity and sidecar namespace are unresolved; restore publication is not fenced. |
| 4 — committed nightly manifest, one Candybar clock and live doctor | **NOT RUN as accepted cutover** | Manifest exists disabled; no registration/API acceptance or activation proof. See doctor observation below; no sole-clock pass is claimed. |
| 5 — natural scheduled terminal run, archives/SHA, failure preservation | **NOT RUN** | Fixture engine/retention/failure tests are not a natural scheduled fire. No live job or archive was created. |
| 6 — isolated restore integrity, sessions, memory, SQLite, links and retention | **FAIL / fixture pass only** | Positive synthetic isolated restore and retention pass; review holds publication/cleanup concurrency guarantees and live drill remains unperformed. |
| 7 — fresh and migration repeat-safe, no duplicate coverage/clocks, ops docs | **NOT RUN end-to-end / fixture pass** | Repeated disposable provisioning/inventory passes and docs exist; live fleet coverage and no-duplicate-clock proof remain open. |

## Executed checks and evidence

All fixture work used `TMPDIR=/home/delorenj/.hermes/profiles/pjangler-pm/cache/scratch`.
No real runtime archives, sessions, memory, credentials or payloads are included in
this document. Scratch logs can expire; the results below record their observed
terminal status and scope, not archive content.

| Check | Actual result | Scratch log |
|---|---|---|
| `/usr/bin/python3 tests/runtime-backup-regressions.py` | exit 0, 27 tests; one unclosed fixture SQLite ResourceWarning observed by independent review | `pjan14-restore-system-commit.log` |
| `python3 tests/runtime-backup-regressions.py` | exit 0, 27 tests | `pjan14-restore-developer-commit.log` |
| `node tests/runtime-backup-provisioning.mjs` | exit 0, 3 cases | `pjan14-restore-provisioning-candidate.log` |
| `npm run typecheck` | exit 0 | `pjan14-restore-typecheck.log` |
| `npm run build` | exit 0 | `pjan14-restore-build.log` |
| `git diff --check` and candidate clean status | exit 0 at review | independent review metadata |
| Full `npm test` | **not run**: baseline runner forcibly uses `/tmp`, outside the authorized scratch-only boundary | — |

Observed environment: `/usr/bin/python3` **3.14.4**, SQLite **3.46.1**;
developer `python3` **3.14.9**, SQLite **3.53.1**; `forever-ago` **0.4.0**.
These replace older documentation's historical observations for this run, not
proof of future deployed binary versions. Independently verify the eventual
scheduled interpreter, SQLite/VFS and writer patch provenance; the system SQLite
version alone does not prove whether distribution backports exist.

The parent reports the exact `uv run candybar doctor --repo . --live --json`
observation as **exit 2**, repo pass, machine **unknown**: two update-notifier
system timers unclassified, and `arnold-communications` / `earshot-pm` external
jobs lacking an enabled Candybar owner. These unrelated clocks were not changed.
That observation is neither post-activation evidence nor a clean-machine pass.
The backup Candybar was reported unregistered; no schedule action was performed.

## Independent review correction and bounded design (2027-01-02)

Independent review of `b2bb0818e2f6e6980056b9cc10cc7ce084d87e3a`: SPEC
**PARTIAL**, QUALITY **CHANGES REQUESTED** for the decision text, executable
**HOLD**. Its universal same-UID exclusion and mandatory fleet-wide nightly drain
were not justified; that recommendation is withdrawn. This correction changes no
executable behavior and does not lift the hold. Ordinary scoped branch commit/push
is authorized; the no-main-landing restriction is a technical hold, not a missing
publication approval. Earlier observations and independent-review limitations
above remain historical evidence, not newly reproduced current-revision attacks.

### Required boundaries and intended operation

A supported solution must bind the SQLite connection's actual source to the
inventoried authority, retain correct SQLite locking and database/WAL/journal
namespace semantics for the operation, and contain restore extraction, publication
and cleanup outside active sources. Ordinary concurrent SQLite writes are expected:
SQLite's backup API and normal SQLite locking are intended to handle them; blanket
writer shutdown is not established as necessary. Procfd spelling, pathname checks
or `PRAGMA database_list` alone do not authenticate the held source; the previous
synthetic ABA observation remains relevant. No custom VFS, private ABI, raw live
copies, hardlink aliases, `immutable`, `nolock`, or simple extra pathname checks
are proposed.

For a restore, a private, owner-controlled parent outside live sources and Git,
with the operator and normal lifecycle tools not moving that chosen parent or
altering its staging entry during the operation, is a plausible intended-operation
contract. A 0700 parent alone does not exclude same-UID processes: arbitrary
hostile same-UID mutation and unrelated activity are not the default threat model,
and any such residual assumption must be explicit. The current candidate still
checks before separate operations, and `RENAME_NOREPLACE` protects the destination
name, not the staging identity or parent placement. No implemented contract or test
currently demonstrates that the intended restore assumptions are honored; retain
HOLD rather than claiming this candidate is safe.

### Current metadata-only inventory

`/usr/bin/python3 scripts/hermes-runtime-backup.py inventory` returned **exit 0**,
`status: success`, **70 registered employees, 140 declared roots, zero errors**.
For each canonical physical root returned, `findmnt -n -o TARGET,SOURCE,FSTYPE -T`
returned `/ /dev/nvme0n1p2 ext4` (140/140, all roots present). The current CLI
reported **no named omissions**; the earlier 48-row observation and missing
`delonet-company-reporter` remain historical, not a present omission claim. This
is one point-in-time registry/path/required-store metadata check: not proof that
all data is covered, no independent physical scan, no race-safe capture or live
restore. No database, session, memory or credential payload was opened for the
inventory, and no archive or receipt was made. `btrfs` and `zfs` commands were
absent; `lvs`, `bwrap` and `unshare` exist but do not establish a supported
snapshot or exclusion interface.

### Bounded writer and lock matrix

This is a source inspection, not an exhaustive live-process census. Flume paths
below are from this worktree; Hermes source observations are from local checkout
`e3d5fe7aeeb7484ee9a0d8e32337c6c43b57c692`, not proof of every running binary.

| Writer / operation | Observed behavior and lock boundary | Implication |
|---|---|---|
| Hermes gateway and standalone agents | `gateway/session_recovery.py` creates persisted sessions; `gateway/shutdown_flush.py` appends messages; `persistence/sqlite/_registry.py:1-26` documents process-local holder, checkpoint and WAL lifecycle; `sqlite_support.py:345-346,452-455` attempts WAL with fallback. | Normal database writes/checkpoints are expected, not proof of namespace replacement or a reason to stop all writers. The process-local holder registry is not a cross-process Flume lifecycle lock. |
| Flume registry edits | `workforce/role.ts:110-116` takes advisory `<registry>.lock`; `hire/offboard.ts:221-225` and `hire/rehire.ts:148-152` use it for row updates. Backup `inventory()` reads the registry without taking it. | Serializes participating registry edits, not automatically the whole topology lifecycle or backup. |
| Offboard, retire and rehire | `hire/offboard.ts:208-209,283-286` removes role directory including runtime and renames profile; `hire/retire.ts:335-346` optionally renames profile; `hire/rehire.ts:279-282,293-296` moves profile before the separately locked row update. | Ordinary supported lifecycle can relocate/remove source roots outside the row lock; holding only `<registry>.lock` in backup does not fence those operations. |
| Singleton remediation | `parity/rules.ts:2970-3025` `homeStore` moves the database and separately renames sidecars; `:4236-4298` invokes it and rewrites/parks links. `engine/Recipe.ts:156-161` invokes migrations directly. No common backup lifecycle lock is evident in the inspected path. | Explicit source/sidecar namespace mutator; normal SQLite locking is not a substitute for coordinating this migration. The code's comment about moving an open store is not independent proof of sidecar safety. |
| Hire/onboard and template steps | `hire/HireRecipe.ts:153-156,239-240` existing onboard uses registry projection rather than rerunning provisioning; template `.scripts/20-runtime-repo.sh:38-91` creates runtime and seeds missing entries, and delegates singleton wiring. | New provisioning and registry publication are separate operations; no whole-window mutual exclusion with backup was established. Investigate actual entrypoints and rollback, not only row writes. |
| Config / skills | The documented `agent-fleet-operations` config contract uses a per-profile **config** lock and registry-before-profile order; template `10-hermes-profile.sh` invokes skill sync and changes profile entries. | A config lock is not demonstrated to fence root relocation or every included path; normal non-database file changes remain a staging consistency concern. |
| Backup / restore | `scripts/hermes-runtime-backup.py:598-604` locks only the backup destination; `:226-253` opens SQLite via procfd spelling; `:674-714` checks then publishes/cleans staging. | No existing shared lifecycle lock across the relevant source and restore boundaries is established. |

**Agent-owned next step:** Flume and Hermes implementation owners should trace the
actual lifecycle entrypoints and establish a small supported cooperative exclusion
contract for relevant *source namespace relocation*, inventory through each SQLite
close (and coverage/staging as required), including offboard/rehire, singleton
remediation and provisioning/rollback. Integrate backup with that owner contract
only after verifying every relevant participant and lock ordering; keep ordinary
SQLite writers live using supported SQLite locking/backup semantics. In parallel,
specify and test the trusted-private-parent restore contract, including normal
competing restore/cleanup and parent-placement behavior. A different supported
design that meets these boundaries is equally acceptable; no fleet-wide drain is
mandated. If a genuinely necessary design later requires interrupting identified
runtime writers, present its concrete service behavior and unknown duration as a
separate owner choice; no such interruption is requested now.

Then exercise disposable synthetic fixtures under the profile scratch directory,
including source identity/sidecar behavior, committed and uncommitted WAL data,
restore containment, failure preservation, links and retention; run focused suites
on both interpreters and obtain independent SPEC/QUALITY review of the exact code
candidate. Parent separately owns any authorized live inventory reconciliation,
Candybar API readback and sole-clock doctor, scheduled terminal archive/SHA run,
and isolated recovery. No main landing, registration, activation or live backup/
restore until executable blockers and their separate gates are resolved.
