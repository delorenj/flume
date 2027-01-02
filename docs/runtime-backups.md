# Employee runtime backups (PJAN-14)

## Safety hold: backup and restore disabled

The `run` and `restore` commands unconditionally fail with a PJAN-14 safety hold.
They do not create backups or restore data. A held `run` preserves the destination's
existing archives and receipts; Candybar receives a failure result when it supplies
its result-file path. No environment override enables these operations. Do not
register, enable, or rely on the nightly backup while this hold remains.

This is containment, not a fix. Known unresolved boundaries include source and
SQLite/WAL identity and continuity during snapshot, required-source completeness,
and restore extraction and publication under concurrent namespace changes. The
remaining implementation behind the guards is not an approved recovery procedure.

`inventory` remains available to inspect configured coverage. `verify` remains
callable for existing trusted archives, but it extracts into a temporary directory
under the supplied destination. **Verification is not contained against concurrent
namespace replacement and does not reject destination overlap with active sources.**
Do not run it on live data or in or near active sources; availability is not a safety
endorsement. Verification is not a restore, does not establish archive provenance,
and does not prove that a complete or safe backup was made. SHA-256 detects
corruption, not authenticity. Archives and operational output are private: sessions,
configuration, and databases may contain credentials or other sensitive data, and
filename exclusions are not a secret scrub. Do not commit, upload, or attach them.

The Candybar definition is shipped disabled. This change neither registers nor
activates it and is not proof of any live or scheduled run. A complete solution
requires an owner-supported cooperative source-lifecycle/snapshot contract and
safe restore integration, independently reviewed and tested, followed by coverage,
scheduling and recovery proof. See
[`PJAN-14-containment.md`](evidence/PJAN-14-containment.md).
