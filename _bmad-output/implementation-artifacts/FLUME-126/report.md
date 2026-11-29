# FLUME-126 — candidate handoff

Status: review HOLD P2 test-gate integration corrected in a follow-up candidate; **both independent specification and quality reviews must re-review the changed candidate**. No landing, push, catalog refresh, installation, activation, board mutation or runtime operation performed.

## Candidate scope

- Base: `3d25dc717a6319a491e0be9f1989982f5880e308` (main at isolation).
- Branch: `feat/FLUME-126-generated-hub-commands`.
- Worktree: `/home/delorenj/code/33GOD/flume/.worktrees/feat-FLUME-126-generated-hub-commands`.
- Canonical workforce hub only: `skills/agent-fleet-operations/SKILL.md`, plus colocated `usage.kdl` emitted from freshly built native Commander registrations. The first handwritten inventory was replaced by one ordered marker pair and 70 generated command rows. Every byte before and after the removed original inventory is preserved. Operational guidance remains unchanged.
- Narrow tests: native emission parity in `tests/usage-spec.test.mjs`; external-generator real-CLI coverage in `tests/hub-commands.integration.test.mjs`. Both are now registered in the normal `npm test` manifest `scripts/run-tests.mjs`; the runner preserves the inherited scratch TMPDIR only for these suites, retaining its existing `/tmp` contract for legacy suites.
- Evidence: this directory. Accepted planning files were not edited. Global, profile, registry, foreign-repo and shared-checkout source files were not changed.
- Doctrine: `belsky-doctrine`; neighbouring level is **Flume native command documentation**. Existing Skillex rendering is reused, not reimplemented; future CLI changes must refresh native KDL and generated documentation together.

## Acceptance evidence

| Contract | Execution and result |
| --- | --- |
| CAP-1 native authority and one marker pair | Exact byte parity with fresh native `--usage-spec` output; 38,307 bytes / 670 lines; `usage lint -W` exit 0; real JSON parser exit 0. `SKILL.md` has exactly one ordered marker pair. |
| CAP-2 real generation | Real hub dry run: exit 0, `changed:true`, hub bytes unchanged. First apply: exit 0, `changed:true`. Second apply: exit 0, `changed:false`; complete bytes and mtime unchanged. Prefix/suffix hashes match before generation and preserved original guidance. See [adoption output](adoption-output.md). |
| CAP-2 refusal matrix | Missing spec skips with exit 0 / `I_HUB_COMMANDS_SPEC_MISSING`. Invalid KDL and an actually unreadable (mode 000, EACCES verified) spec refuse exit 3 / `E_HUB_COMMANDS_SPEC_INVALID`. Missing both/either, duplicate either, reversed markers refuse exit 3 / `E_HUB_COMMANDS_MARKERS`. Hub and ancestor symlinks refuse exit 3 / `E_HUB_COMMANDS_IO`; SKILL.md links refuse markers; usage.kdl links refuse invalid spec. All four link classes include dangling cases. Apply and dry-run both tested. Full fixture-tree content hashes, link targets, modes, mtime and ctime remain equal across every refusal/skip, including external targets. |
| CAP-3 drift | Fixture command `run` → `launch` and flag `--force` → `--hard`: lint exit 6, only `W_HUB_COMMANDS_DRIFT`. Regeneration changes block; lint then exit 0. Stale block plus missing reference: exit 3 with both drift and `E_HUB_REFERENCE_MISSING`. Regeneration removes only drift; independent error remains exit 3. |
| CAP-3 real hub readback | Dry run now `changed:false`. Lint exit 3, exactly the four pre-existing findings below, no command drift. |
| P2 normal gate | `npm test -- --list usage-spec hub-commands` lists both suites (2 steps); `SKILLEX_CLI=/home/delorenj/code/skillex/dist/cli.js mise exec -- npm test -- usage-spec hub-commands` runs typecheck, build and both suites, exits 0 with 2/2 passed. Without `SKILLEX_CLI`, the installed pinned Skillex predates `skill commands`, so the hub integration suite **fails** (not skipped), leaving the gate honest. See [gate-fix output](gate-fix-output.md). |

[Verification output](verification-output.md) records the final source checks: **20 passed, 0 failed, 0 skipped**. [CLI receipts](cli-receipts.md) contain 47 actual subprocess arguments, exits, JSON stdout and stderr. Fixtures were under the provided scratch `TMPDIR`, then removed by test teardown; no `/tmp` fixtures.

## Checks and reproduction

Prerequisites observed: Node v24.15.0; usage 7.4.0 through `mise exec`; supported generator `/home/delorenj/code/skillex/dist/cli.js`, Skillex source HEAD `0b9cc8de637e8b611abc931c235ee8e45eb96459`. Skillex had a pre-existing dirty `all-skills` submodule and was not modified. Installed PATH `skillex` does not expose `skill commands`; use the supported Node entry, not that installed CLI.

From the candidate worktree:

```sh
mise exec -- npm run typecheck
mise exec -- npm run build
# Normal test gate; the named external CLI is required until the pinned dependency contains skill commands.
SKILLEX_CLI=/home/delorenj/code/skillex/dist/cli.js mise exec -- npm test -- usage-spec hub-commands
# Use a regular stdout file descriptor, not a subprocess capture pipe.
mise exec -- node packages/flume-hr/dist/index.js --usage-spec > "$TMPDIR/flume-126-native.kdl"
cmp "$TMPDIR/flume-126-native.kdl" skills/agent-fleet-operations/usage.kdl
mise exec -- usage lint -W skills/agent-fleet-operations/usage.kdl
mise exec -- node /home/delorenj/code/skillex/dist/cli.js skill commands --path skills/agent-fleet-operations --dry-run --json
SKILLEX_CLI=/home/delorenj/code/skillex/dist/cli.js mise exec -- node --test tests/usage-spec.test.mjs tests/hub-commands.integration.test.mjs
mise exec -- node /home/delorenj/code/skillex/dist/cli.js skill lint --path skills/agent-fleet-operations --json
# The last command intentionally exits 3; inspect all findings, not just status.
git diff --check
```

To refresh after an authorized CLI change: rebuild; redirect native emission directly to `skills/agent-fleet-operations/usage.kdl`; run `usage lint -W`; preview the supported generator; generate; repeat expecting `changed:false`; run the scoped tests and read all real-hub lint findings. Do not refresh the catalog or installed profile as part of this source workflow.

Both project typecheck and build exit 0; both now also run as hard gates for selected suites in the normal `npm test` runner. Both changed JS tests pass syntax checks; diff whitespace check exits 0. Root package/mise expose build, typecheck and test but no separate lint script or CI workflow. The aggregate test runner now enumerates these two suites (not quarantined); the runner's `/tmp` override remains in effect for legacy operational suites, while these two suites inherit the profile scratch TMPDIR. The external supported generator must be selected by `SKILLEX_CLI` in this environment: the pinned installed package is too old and a missing/unsupported generator produces a nonzero gate result, never a silent skip. The full unfiltered aggregate runner was not invoked; broad Python/operational coverage is outside this documentation-only adoption. No full npm-test or Python pass is claimed; SKRILL-62 owns the Python baseline.

## Findings retained, not repaired

Real-hub lint exit **3**:

- `E_HUB_COUNT`: three skill roots (`agent-fleet-operations`, `hermes-pm-template-maintenance`, `plane-identity-provisioning`).
- `E_HUB_FRONTMATTER`: description 1,147 characters, limit 1,024.
- `W_HUB_SIZE`: 970 lines after adopting the complete generated list (previously 917), budget 500.
- `W_HUB_PROVENANCE`: existing `.source.yaml`.

No `W_HUB_COMMANDS_DRIFT` is present. None of these baseline issues was hidden or fixed by altering lint thresholds.

## Issues encountered

1. **Local dependency setup:** `npm ci --ignore-scripts` installed the pinned Git Skillex dependency without its generated `dist/`, causing real Flume startup to fail `ERR_MODULE_NOT_FOUND`. Resolved only in this worktree's ignored dependencies with `npm ci --ignore-scripts=false --no-audit --no-fund --foreground-scripts`; its normal prepare built that pinned package. No source, package manifest or lockfile changes. `npm rebuild` alone did not regenerate the package.
2. **Native stdout pipe truncation:** `--usage-spec` calls immediate `process.exit(0)` after writing; subprocess pipe capture returned only 8,192 bytes and invalid KDL. Direct stdout-file capture emitted the full 38,307 bytes, verified by the real parser. Tests use open regular file descriptors and close/read afterwards, not invented completion text. The native emitter itself is unchanged because runtime source is outside the allowed paths. This is a source-owner follow-up concern, not a generator failure.
3. **Review boundary:** no child delegation capability. The parent will perform independent specification and quality reviews of the exact committed candidate. This worker does not claim independent review or publish source. The standing owner grant covers later ordinary reviewed delivery; no new owner permission question is needed.

## Sealed source hashes

- `usage.kdl`: `db5c8425cb9110938b7c7a2267ac1df83a6cb5ae8bfea39fc613d3998e96c739`.
- `SKILL.md`: `d16164623d34eceb1478e4234d63846a4ab9938ab41e02fcd351b10ce9dec73e`.
- Preserved prefix through start marker: `584f11543422c59d5cac8e21b6dea030552df734a727b7ecb32b14cb742e1b1c`.
- Preserved suffix from end marker: `93d7177706ddedecb43246f4b15621b5e7f1be67a45fb7f84214eace94b8be2c`.

The candidate commit is reported externally after the path-scoped commit to avoid a self-referential revision in this document. Parent landing must account for main advancing during implementation, without disturbing shared dirty files or other worktrees. Catalog refresh remains separately owned by Skillex; parent 33GOD-108 remains open.
