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

## Bounded owner decision — coordinated quiescence (2027-01-02)

**Recommendation: authorize a coordinated, fleet-wide quiescence window, not a
filesystem snapshot.** Scope is every registered Flume employee, including post
profiles and runtimes and portable profiles/desks, plus the isolated restore
parent and its ancestors. This is a proposed operational contract, **not an
implemented or verified fence**, and does not lift the HOLD.

Observed interfaces and limits on this checkout/host:

- `findmnt -T "$HOME"` and `findmnt -T "$HOME/code/33GOD"` both report `/` on
  `/dev/nvme0n1p2`, `ext4`; `btrfs` and `zfs` commands were not found. `lvs`,
  `bwrap`, and `unshare` exist, but presence is not evidence that these roots
  have an available, supported, atomic snapshot or a namespace fence for all
  writers. Other actual inventoried source mounts have not been checked. No
  snapshot, unshare or sandbox operation was attempted.
- The workforce's documented host gateway is `hermes-gateway.service`, serving
  profiles and the Bloodbank lane; its documented `unserve-profile` /
  `serve-profile` socket operations route profiles, but neither the reviewed Flume
  source nor this investigation establishes an all-writer drain/lease, prevention
  of new writers, or control of standalone Hermes processes. The documented
  `hermes-gateway-restart` waits for idle to restart; it is not evidence of a held
  backup quiescence lease. The only adapter `flock` at lines 598–604 serializes
  backup runs at the destination, not profile, sidecar or restore namespace writers.
- At lines 226–253 the adapter uses `sqlite3.connect` on a procfd spelling,
  `PRAGMA database_list` and pathname checks; the system Python connection does
  not expose `file_control`. This does not authenticate SQLite's open inode or
  stabilize its database/WAL/journal names. At lines 674–714 restore checks parent
  and stage before separate rename/cleanup; `RENAME_NOREPLACE` fences the target
  name only. No supported enforceable source/restore exclusion interface was
  identified under the current no-service-control/no-permission-change authority.

**One bounded authorization requested from the host/operator and Flume owners:**
permit them to coordinate, for each nightly backup's source-inventory-through-
SQLite-close and staging interval, and separately for each isolated restore's
parent-validation-through-publication/cleanup interval, a complete writer drain
and an enforced no-new-writers/no-namespace-mutations window. This explicitly
includes the single `hermes-gateway.service` and its Bloodbank/chat work, gateway
watchdog/restart coordination, Candybar-triggered Hermes or other jobs that write
any inventoried profile/runtime/portable desk, standalone interactive/headless
Hermes agents and their child processes, Flume hire/onboard/remediate/offboard,
Skillex sync and any other process or operator able to change those source paths,
their ancestors or SQLite sidecars. For restore also exclude every other same-user
process and operator capable of renaming the chosen parent, its ancestors or stage
entry. The exact live process/job list is **not yet established**: discovery and
owner acknowledgment of each actual writer is a mandatory precondition, not an
assumption that the above categories are exhaustive. Unknown or unmanageable
writers, including arbitrary same-UID actors, mean **abort and keep the hold**.
Stopping only the gateway, a voluntary marker, a backup-only flock, or a one-time
process scan does not enforce this contract.

Operational effect: fleet invocations and writes are delayed for the coordinated
staging window; in-flight turns must drain or the run aborts, not be silently cut.
Restore requires its own exclusive maintenance window. This is recurring nightly
service impact, potentially the duration of the full inventory and staging, not
just SQLite's backup call. No duration or ability to drain is claimed yet. Candybar
remains the only recurring clock; forever-ago remains the archive/retention engine.
No agent role, behavior or old Git history is changed.

**Executable continuation after the scoped authorization, not a command to run
now:**

1. Host/Hermes/Candybar/Flume owners inventory all source mounts, writers and
   namespace mutators read-only; agree on a supported coordination mechanism that
   blocks new writers throughout the interval and on fail-closed handling if any
   writer or ancestor cannot be controlled. Specify and prove release/recovery on
   timeout, crash and partial drain, including watchdog and scheduled-job behavior.
   If they cannot supply that interface, stop: this proposal is not a substitute.
2. In Flume's authorized source lane, bind the existing adapter to that owner-provided
   held maintenance lease, acquire it **before inventory**, hold it until all source
   SQLite connections close and staging completes, and fail before archive/retention
   when unavailable or lost. Restore must similarly obtain a lease that covers its
   isolated parent, every relevant ancestor and staging entry through publication or
   cleanup. Do not implement a flag or flock as a claim of fleet-wide exclusion.
3. Using only disposable fixtures under the active profile scratch directory, exercise
   no-lease/lost-lease refusal, actual controlled interleavings at both old race
   boundaries, WAL committed/uncommitted correctness, parent/stage mutation and
   cleanup, last-good archive/SHA preservation, links and retention. Run the focused
   suite on both interpreters and obtain independent SPEC/QUALITY review of the exact
   commit. Only a demonstrated maintained exclusion contract can close these races.
4. Parent coordinates any separately authorized live maintenance, missing inventory
   repair, Candybar API readback/sole-clock doctor, actual scheduled terminal run,
   archive/SHA and isolated recovery. No source landing, registration, activation or
   live backup/restore follows from this recommendation alone.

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
