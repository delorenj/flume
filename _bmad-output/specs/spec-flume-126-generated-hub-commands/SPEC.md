---
id: SPEC-flume-126-generated-hub-commands
companions:
  - verification.md
sources: []
---

# Generate Flume workforce hub commands

## Why

Flume agents need command documentation derived from native registrations, not a second handwritten CLI authority. Adopt the delivered Skillex generator in the existing workforce hub for FLUME-126, serving parent Story 7.7 (33GOD-108). This is owner-scoped intake and triage; only Krebs dispatches implementation.

## Capabilities

- **CAP-1**
  - **intent:** Agents can read current native CLI commands and flags in the existing workforce hub.
  - **success:** The real `skills/agent-fleet-operations/SKILL.md` has exactly one ordered command marker pair replacing its handwritten command inventory; its colocated valid `usage.kdl` matches fresh native Commander emission from the exact candidate.
- **CAP-2**
  - **intent:** Owners can regenerate command documentation repeatably without changing unrelated content.
  - **success:** Dry-run is read-only, generation succeeds, an identical second run is a no-op, outside-marker bytes are preserved, missing spec skips, and invalid specs, bad markers and symlink paths refuse without mutation.
- **CAP-3**
  - **intent:** Agents can detect command drift independently of other hub problems.
  - **success:** A fixture command/flag change reports `W_HUB_COMMANDS_DRIFT` with lint exit 6; regeneration clears it; independent errors retain exit 3; real hub readback shows no command drift and discloses all other findings.

## Constraints

- Native Commander registrations remain the command/flag authority. Build the current candidate, derive KDL through `--usage-spec`, and add a reproducible narrow parity regression; never hand-maintain a second command table.
- Use SKRILL-61's delivered generator and contract. Select the real repo-owned workforce hub, not a foreign hub or discovery/activation link. Use `--path`; catalog refresh remains Skillex-owned.
- Independent specification and quality review of the exact implementation candidate precede ordinary source landing. Existing parent authorization covers reviewed delivery; no repeated owner approval question.
- Keep unrelated existing lint findings visible. This adoption does not repair the three-hub topology, oversized/invalid metadata or provenance receipt.
- Preserve unrelated shared-checkout changes. Use isolated implementation work and disposable negative fixtures.

## Non-goals

- No new hub, authoritative help surface, role/runtime template or provisioning behavior changes.
- No registry, catalog selection, discovery, activation, scheduler, service, permission, deployment or restart changes.
- No parent closure, implementation dispatch from this intake, or full Python gate claim; SKRILL-62 separately owns that baseline failure.

## Success signal

A rebuilt exact candidate produces its hub spec and generated command block without drift; repeat generation preserves all outside bytes. Independent reviewers verify positive and refusal cases and source delivery evidence is returned to Grolf. Parent closure and catalog distribution remain with their owners.
