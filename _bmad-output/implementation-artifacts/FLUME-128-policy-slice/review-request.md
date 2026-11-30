# FLUME-128 focused same-reviewer verification request

## Scope

The independent combined specification/quality review of exact tip `5f4910081f4ab1263ac3e232899f738a1eac905e` is complete at `/home/delorenj/.local/state/flume/checkpoints/FLUME-128-independent-review/REVIEW.md`. It requests three bounded corrections before landing. Verify only the correction commit after that tip on branch `feat/FLUME-128-reviewed-delivery-policy`, worktree `/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-128-reviewed-delivery-policy`. Preserve valid unchanged reviews and checks; do not repeat the full implementation or independent review. Parent owns verification/landing sequencing; no push, merge, board writes or live composition is authorized here.

## Corrections to verify

1. `roles/_base.md` now distinguishes `implemented`, `integrated`, `deployed` and `store-published` claims and their respective native receipts: implementation/check results, fresh remote integration proof, actual deployment/readback and store-confirmed publication. Integration proves neither deployment nor store publication; missing evidence stays unverified, publication restrictions remain, and the rule grants no deployment/publishing authority. The focused suite checks exact canonical bytes and all substantive clauses across active/fallback/named/unnamed outputs and portable full requests, with negative mutations for each stage, receipt and authority boundary.
2. `scripts/run-tests.mjs` lets only the newly added scratch-compatible suite inherit caller TMPDIR, alongside existing native scratch suites. Legacy TMPDIR and credential/transport fences are unchanged. The focused suite executes a real runner-construction probe with all suite `spawnSync` calls intercepted: new suite and native suites retain caller scratch, representative legacy handback still receives `/tmp`, credential fences remain. No legacy fixture executes and the probe writes no `/tmp` fixture. A separate normal runner invocation actually runs reviewed-delivery under caller scratch with ordinary typecheck/build gates.
3. `roles/pm.md` joins the two added continuation lines with one space, preserving every word. Actual launch-mode run now reports 57 lines, matching the independently verified base; its existing 44-line cap is not changed or bypassed.

README and spec notes describe these source/test changes and the real review state. Findings 4-5 stay nonblocking follow-ups outside the user's exact three-finding scope; the independent 64-case exact-base upgrade check is valid unchanged evidence. Findings 6-7 remain full-ticket external acceptance, not new implementation scope.

## Actual affected checks

| Command | Actual result |
| --- | --- |
| `node scripts/run-tests.mjs reviewed-delivery-policy` | exit 0; normal typecheck and build gates both pass; 1 suite passes |
| `node tests/reviewed-delivery-policy-regressions.mjs` | exit 0; 6 groups, 10 instruction scenarios, 16 composed outputs, 6 retired refusals; runner probe passes |
| `node tests/handback-policy-regressions.mjs` | exit 0; 8 groups, 18 generated consumers; real private Python adapter and built public hire/repeated-onboard preview/apply/readback/no-op; persona and unrelated-state preservation |
| `node tests/pm-launch-mode.mjs` | exit 1 at pre-existing `<=44` cap, now 57 lines, same as exact base rather than prior candidate's 58 |
| `node --check scripts/run-tests.mjs` and `node --check tests/reviewed-delivery-policy-regressions.mjs` | exit 0 |
| `git diff --check` | exit 0 |

The correction harness uses caller active-profile scratch and fences production credentials/transports. Raw logs/results and projection receipts are in `/home/delorenj/.local/state/flume/checkpoints/FLUME-128-reviewed-delivery-policy-worker/review-fixes-checks/`. The runner probe is intentionally intercepted environment-construction evidence, not a claim that legacy/native suites ran inside that probe. Other unchanged independent review/check evidence is retained, not rerun. Full aggregate suite not run.

## Remaining boundaries

No actual executable delivery gate, legacy-writer enforcement, source remote integration or live employee rollout is established by this slice. Obtain the published 33GOD-151/PX-41 schema/command/result contract and owner execution receipts before binding; PJAN-242 inventory gates any authorized per-target native rollout/readback/no-op. FLUME-112 stays local-only. No fabricated checker, second store, persona override, manual SOUL, new clock, restart, staffing or permission change. Spec stays in-review pending focused same-reviewer verification; this commit is a local source candidate only.
