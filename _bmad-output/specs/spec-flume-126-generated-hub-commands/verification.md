# Verification and ownership

## Authorities

- Ticket: https://plane.delo.sh/33god/browse/FLUME-126/
- Parent (keep open): https://plane.delo.sh/33god/browse/33GOD-108/
- Contract: https://github.com/delorenj/skillex/blob/aac306201d707dc28cbee5d7769c3c97c3a08786/docs/implementation/link-sources.md#generated-command-blocks-skrill-61
- Hub owner: Flume, `skills/agent-fleet-operations/`; existing workforce command inventory is in `SKILL.md` near its beginning. No second authoritative inventory.
- Native CLI owner: `packages/flume-hr/src/index.ts`; root entry handles `--usage-spec` using `renderKDL(convertRoot(program))`. Build current source before capturing `packages/flume-hr/dist/index.js` output.
- Generator/catalog owner: Skillex. Its catalog currently vendors the Flume source at `c61abde3c2584b139c2e708e726a9d1418aa0a46`, not link mode. Use the supported local-path generator, do not migrate catalog ownership or refresh generated copies from this ticket. Return source delivery to Skillex PM for any separately authorized vendor refresh.
- Doctrine: `~/code/33GOD/momo/PILLARS.md`, pillars 2 (dogfood the platform) and 3 (reuse the delivered generator); belsky-doctrine bounds this to native command documentation, not workforce behavior.

## Real preflight (2026-11-29 UTC)

- Source inspected at `9a0771ffe47af6e99249bf5d4734e03ccdea7271`; owned hub/spec paths initially clean. Other shared changes exist and remain untouched.
- `node /home/delorenj/code/skillex/dist/cli.js skill commands --path skills/agent-fleet-operations --dry-run --json`: exit 0, `I_HUB_COMMANDS_SPEC_MISSING`, skipped with no mutation. Colocated `usage.kdl` does not yet exist; creating it from the native emitter is implementation, not intake.
- `node packages/flume-hr/dist/index.js --usage-spec` emits native KDL. Existing `tests/usage-spec.test.mjs` verifies real-parser compatibility. Intake reviewer observed a different line count than this pass; line counts are not an acceptance gate. Implementation must rebuild and compare exact emitted bytes for its own sealed candidate.
- Bare `node --test tests/usage-spec.test.mjs`: fails `ENOENT usage`. Alternative `mise exec -- usage --version` reports 7.4.0; `mise exec -- node --test tests/usage-spec.test.mjs` passes. Use this execution environment rather than installing or changing global tools.
- Real hub lint exits 3: `E_HUB_COUNT` (three skill roots), `E_HUB_FRONTMATTER` (description 1147 characters, limit 1024), `W_HUB_SIZE` (917 lines, budget 500), `W_HUB_PROVENANCE`. No `W_HUB_COMMANDS_DRIFT` is expected until opt-in. Baseline errors are not adoption success or a reason to conceal findings.
- Read-only BMAD driver assessment reports broader missing PRD/sprint/policy/hook gates and a dirty shared checkout. Do not run prepare/install/launch or repair unrelated infrastructure. This bounded child spec is the planning contract; Krebs remains dispatcher.
- Hindsight skill is quarantined and direct project/identity recall failed invalid API key. Use retained spec and live ticket evidence; do not repair credentials in scope.

## Implementation sequence after Krebs dispatch

1. Re-read live ticket and its holds; isolate candidate work without disturbing unrelated changes. Keep source and generated candidate evidence attributable.
2. Build candidate with existing project build procedure. Capture native `--usage-spec` into real hub `usage.kdl`; validate with real `usage lint -W` and parsing. Add a narrow parity regression against fresh candidate output so copied KDL cannot silently diverge.
3. Replace the existing handwritten top-level command inventory with exactly one `<!-- skillex:commands:start -->` / `<!-- skillex:commands:end -->` pair. Do not duplicate it in a new hub. Preserve operational guidance outside the selected block.
4. Use `node /home/delorenj/code/skillex/dist/cli.js skill commands --path <real-hub> --dry-run --json`, then generation, then repeat. Seal outside-marker bytes before generation and compare after both runs; read back the real hub and parse real colocated KDL. Do not run sync/activation or write catalog copies.
5. Disposable fixture matrix: missing spec skip; invalid and unreadable spec; missing/duplicate/reversed markers; hub/file/ancestor symlinks including dangling links; assert no writes or outside-target effects. Use supported contract expectations; report a generator gap to its owner rather than changing it here.
6. In a valid isolated hub fixture, alter command and flag registrations in the spec and prove drift warning and exit 6. Regenerate, prove drift clears, then combine stale commands with an independent hub error and prove exit 3 with both findings preserved. This isolates warning-only behavior from real hub baseline errors.
7. Run real-hub lint and disclose baseline errors, requiring no command-drift warning. Preserve raw command exits and test output. Do not claim full Python pass (SKRILL-62).
8. Obtain independent specification and quality reviews tied to the exact candidate, with reviewer distinct from implementer; changed candidates require fresh review. Reviewed ordinary source delivery is authorized without another permission question, but this PM does not approve merges. Return evidence links and source hub/spec readback to Grolf and coordinate any catalog refresh with Skillex PM; never close parent.

## Handback boundary

This pass produces planning only. No implementation worker is dispatched. Remaining implementation has no blocker requiring Jarad: the missing KDL is generated from existing native authority, and known lint baseline errors remain disclosed rather than expanding scope. Next execution is normal `krebs tick` dispatch when the triaged ticket reaches a slot; the assigned implementation turn follows this sequence.
