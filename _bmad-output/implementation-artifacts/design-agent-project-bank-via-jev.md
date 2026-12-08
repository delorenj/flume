---
title: 'Design note: a named agent picks (or creates) its project bank via Jev, and remembers it'
type: design
created: 2026-12-08
status: deferred (ticketed as FLUME-137)
depends_on:
  - spec-flume-55-recall-compass.md
  - bloodbank/services/artifact-vault-projector/resolver.py
---

# Agent picks its project bank via Jev, and remembers it

## Where this stands (2026-12-08)

Jarad's spec: each named agent has its personal bank (`agent-<name>`) PLUS a project bank tied to the
working directory or project it is working in, chosen by the agent with discretion and remembered.

Landed now (one level up from Penny's cold-start failure, for every named specialist):

- `workspaces:` in `agent.yaml` (`{path, bank?, note?}`): the DECLARED working roots. The projection renders them as
  absolute paths in the SOUL ("Where your work lives") and adds each `bank` to `hindsight/config.json`
  `recall_additional_banks` (recall-only; the plugin never writes to them).
- `recall_sync: true` for every named agent (turn 1 of a new session and every oneshot recalls).
- `bank_mission` projected into `hindsight/config.json`.
- Recall banks validated case-preservingly against the live bank list at hire, onboard, audit and launch.

Declared workspaces are static. They answer "where does this agent usually work", not "which project is this
session about". That second question is this deferred step.

## The deferred step

At session start (or on the first user message) the agent, or a thin hook for it, answers one question: which
project bank does this session belong to, and does a new one need creating?

1. **Candidates**: the agent's declared workspaces, its MRU list (FLUME-55 `recency/<person>.json`, cap 5),
   and the cwd the session started in. Never a bank the person has no business reading.
2. **Decide**: reuse `resolver.py` from `bloodbank/services/artifact-vault-projector`:
   `build_subject` -> `score_candidates` (deterministic evidence over aliases, registry, repo basenames, vault
   `Projects/*` folders) -> `decide` (calls `ask_jev` against `https://jev.delo.sh/typesafe/v1/systemone`; with no
   Jev key or on failure only an unambiguous deterministic match is taken, else hold) -> `create_option` when
   Jev says "create a new folder". It decides; it never writes. That contract is exactly what the agent needs.
   The resolver returns a vault `Projects/*` folder; the bank is the folder's registered project id, resolved
   through pjangler, the owner of the `project.identity` atom (`features.toml`). Do not write a second
   slug-to-bank mapping.
3. **Remember**: touch the FLUME-55 recency list (`flume identity recent --touch`) so the next session's
   candidates are warm, and persist the choice per agent+workspace so a repeat session does not ask Jev again.
4. **Wire**: the Hindsight plugin has no per-call bank parameter. The chosen bank has to reach
   `recall_additional_banks` (recall) and, if the agent should also write project facts, `additional_banks`
   (write+recall). Options: (a) the session-start hook rewrites a per-session overlay of the profile's
   `hindsight/config.json` before the plugin initialises; (b) a small plugin extension reading the per-agent
   recency file. (a) needs no plugin change; the plugin is an external catalog plugin, not in git, so prefer (a)
   or an upstream PR over a local edit.

## Out of scope (stay one level up)

- No new classifier. Jev already exists; the resolver is the integration seam.
- No automatic bank creation for agents without a registered project; the resolver's "create" option applies to
  registered projects only, and that stays true.
- Nothing here changes the personal bank or the declared-recall contract.

## Acceptance sketch

- A named agent started in `~/code/DeLoDocs/Projects/JobHunting` (or any declared or registered project dir)
  gets that project's bank in recall without anyone editing `agent.yaml`.
- A second session in the same dir reuses the remembered choice with no Jev call.
- An unregistered dir holds (no bank invented), and says so.
- The case-preserving bank check passes for whatever the resolver picked.
