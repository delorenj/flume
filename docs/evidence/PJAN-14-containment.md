# PJAN-14 containment evidence

## Scope

Candidate based on Flume main `77a427c621d3d5aed6a6c4c1e9bce63e5dd1ca3b`; no unsafe recovery-branch ancestry was imported. `run` and `restore` refuse unconditionally before their operational work. The special refusal avoids fallback last-run writes while returning a failure result to Candybar. Inventory and verification remain callable. This does not implement safe backup or restore, change a schedule, or establish production readiness.

## Checks in isolated candidate worktree

- `/usr/bin/python3 tests/runtime-backup-regressions.py`: exit 0, 7 passed, 20 skipped; system Python 3.14.4.
- `python3 tests/runtime-backup-regressions.py`: exit 0, 7 passed, 20 skipped; developer Python 3.14.9. Both used `forever-ago 0.4.0` and synthetic scratch fixtures. Skipped tests require the held operational paths and do not establish recovery safety.
- `node tests/runtime-backup-provisioning.mjs`: exit 0, 3 fixture cases passed, after building and checking out the pinned template commit in this isolated worktree.
- `npm run typecheck` and `npm run build`: exit 0. `git diff --check`: exit 0. `TMPDIR` pointed to the active profile scratch directory.
- Full `npm test` was not run: the baseline runner hardcodes `/tmp`, outside this task's permitted scratch boundary. No live runtime payload, service, schedule, archive, or restore was touched.
- A separate read-only static review of the uncommitted candidate identified an existing verifier safety gap: `verify` extracts under `--dest` without source-overlap validation and its temporary extraction is not protected against concurrent destination-parent replacement. This slice deliberately leaves verification callable as directed; it is not a safe live verification contract. The reviewer also noted limited verifier-only fixtures and the real-engine prerequisite for the focused suite. No independent exact-commit review is claimed here.
- Earlier detailed race observations and evidence references are preserved in the pre-containment `docs/runtime-backups.md` at base commit `77a427c621d3d5aed6a6c4c1e9bce63e5dd1ca3b`; those observations describe earlier code and do not prove this candidate safe.

## Open acceptance and next integration

Fleet-wide source coverage and runtime Git ignore/untracking must be verified for all applicable employees, including ignored/untracked sources. A safe, complete snapshot and contained restore remain unimplemented, as do proven nightly Candybar registration, sole-clock and successful scheduled recovery. The parent reported a separate read-only inventory of 70 employees and 140 roots with no missing sources; that is not proof of backup completeness or this candidate's test result.

Coordinate with source lifecycle and runtime owners on a supported cooperative snapshot protocol, including SQLite main/WAL/journal namespace continuity and required-source identity and completeness. Integrate restore with a supported publication boundary that prevents writes to active sources even during namespace changes. Validate both with appropriate independent safety review before removing the guards; pathname checks, database inode checks alone, or unverified quiescence assumptions are not substitutes. Then complete remaining inventory, migration, scheduler, and scheduled-recovery acceptance separately.
