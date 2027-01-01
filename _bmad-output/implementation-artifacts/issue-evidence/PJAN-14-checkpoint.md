# PJAN-14 — runtime backup technical checkpoint

**Disposition: HOLD. Not safe for main landing, registration, activation, or live
backup/restore.** Ordinary source-branch preservation is authorized; the parent
`pjangler-pm` owns that separate delivery. This checkpoint is technical evidence,
not a replacement for board state. The unsafe runner is already present on main;
this branch does not remove or contain that existing exposure. Escalate containment
to the existing Flume implementation owner; do not operate the runner on live data.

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

## Precise continuation

1. Preserve this exact branch as source-only; retain the safety hold. Flume owner
   must establish and document an **enforceable** restore parent-placement and
   staging-source ownership fence spanning publication and cleanup, or an
   explicitly enforced concurrency contract that rules out those mutations. A
   point-in-time path/inode check, descriptor pin alone, or `RENAME_NOREPLACE`
   alone is not that fence. Independently verify the final operation boundaries
   using an authorized isolated synthetic workflow before claiming closure.
2. Flume owner must specify a supported way to bind the actual SQLite-held source
   to inventory identity **and** maintain a stable database/sidecar namespace for
   the entire SQLite operation, without unsafe sidecar interactions. If this
   cannot be enforced under the existing host contract, return one concrete
   filesystem snapshot or coordinated application-quiescence proposal for owner
   authorization; neither is presently authorized. Procfd counts, private ABI,
   raw live copies, hardlink aliases and path rechecks do not establish the gate.
3. Implement only after the contracts are justified; rerun the focused suites on
   both actual interpreters and real engine, including independently verified
   boundary tests, then obtain fresh independent SPEC and QUALITY review of the
   exact immutable candidate. Reconcile live inventory and only then follow the
   separate parent-owned Candybar readback, natural scheduled terminal run,
   SHA/coverage, failure-preservation and isolated restore gates. Until all of
   these are satisfied, do not land to main, register, enable or use live state.
