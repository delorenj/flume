---
title: 'PJAN-14 runtime backup containment'
type: 'bugfix'
created: '2027-01-01'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Current-main runtime backup and restore have known unsafe source and publication boundaries.

**Approach:** Refuse both operations before accessing sources or destinations; preserve inventory, archive verification, and Candybar failure reporting. Test synthetic fixtures and document the incomplete ticket and future owner integration. Do not modify live systems, import unsafe ancestry, push, or merge.

</frozen-after-approval>

## Implementation Notes

- Base is `77a427c621d3d5aed6a6c4c1e9bce63e5dd1ca3b`; current-main restore is inline in `main`, unlike the recovery commit's helper. Insert the guard at that dispatch boundary and in `run`, with a distinct exception that avoids fallback receipt writes.
- Adapt safety-hold tests to current-main; mark functional tests requiring backup or restore as skipped, leaving independent inventory cases active. Keep verification coverage synthetic.
- Update `docs/runtime-backups.md` to eliminate unsafe operational claims; document checks and open acceptance in issue evidence. Run both interpreter suites, provisioning, typecheck, build, and diff check; parent independently reviews the exact candidate.
- Current main has inline restore dispatch, so the refusal is placed there rather than importing the recovery branch's helper. Current main has 20 held functional cases, not the recovery branch's 24.

## Review Triage Log

- Existing verification parent-race risk: high, static code evidence; explicitly warned and handed to parent, not widened beyond requested containment. No race reproduction in this turn.
- Existing verification accepts overlapping destination: high, `main` invokes `private_dir(args.dest)` and extracts without `validate_dest`; warned and handed to parent.
- Skipped mixed verifier cases: medium, confirmed 20 functional cases skipped; separate verifier-only adversarial coverage remains open.
- Removing guard could leave tests green: false as stated; active `SafetyHoldTests` assert both run and restore refusal and would fail. Restoration of functional tests still required.
- Verification fixture covers only empty payload and outer checksum: medium, confirmed by fixture; no claim of comprehensive verification coverage.
- Active tests require forever-ago even while held: low, confirmed in suite bootstrap; retained existing dependency for this bounded slice.
- Historical diagnosis removed from current document: medium, linked exact base revision containing original observations in evidence.
- Secret-handling guidance removed: medium, restored explicit guidance in current document.
