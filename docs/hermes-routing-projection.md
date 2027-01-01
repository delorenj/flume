# Hermes routing projection

`~/.hermes/agents-registry.yaml` says who works where. It also holds checkout paths, vault
references, chat ids and identities. A consumer that only routes (first: the n8n Bloodbank node,
once it runs in a container, INFR-185) gets the routing claims alone:

- **Contract:** [`contracts/hermes-routing.schema.json`](../contracts/hermes-routing.schema.json),
  `flume.hermes-routing.v1`. It is closed: a registry field it does not name never leaves.
- **Source:** `packages/flume-hr/src/workforce/routing-projection.ts`.
- **Proof:** `node scripts/run-tests.mjs hermes-routing` (disposable registry, made-up tokens).

```bash
flume routing show                 # print this host's projection, read-only
FLUME_ROUTING_TOKEN_SHA256=<digest> flume routing serve   # GET http://127.0.0.1:8788/v1/hermes-routing
```

Nothing runs this service today. Starting it, giving a container a way to reach it and issuing its
token are separate decisions.

## What a reader gets

One entry per registry row something can route to (it has a repository, claims a board, or is called
`<repo>-pm`, the name the node falls back to), sorted by `agent_id`:

| Field | Meaning |
| --- | --- |
| `agent_id`, `repo` | Who answers for which repository. Several rows may name one repo or one board; every claim is listed. `repo` is `null` when the row names none. |
| `fleet.eligible`, `fleet.reason` | Whether fleet commands may be addressed to this agent, and why not (`disabled`, `invalid-activation`, `not-fleet`, `target-mismatch`, `no-profile`, `no-bloodbank`). Same four checks, in the same order, as the node's own resolver, compared exactly as the gateway does: a target id with a space around it does not count. |
| `board` | The Plane board the row claims: `ids` (the first is the board's own), `workspace`, `identifier`, `scope_labels`, `scope_default`. Empty `ids` means the row claims no board and only says which workspace and identifier its project uses. `null` means it says nothing: ask the project registry by `repo`, never a checkout on the host. |

Choosing between several claims on one board is unchanged: `scope_default` first, then id; a ticket
label that one claimant declares picks that claimant. The chosen owner is then checked for
eligibility, never skipped for the next one.

`provenance` names the owner and carries the SHA-256 of the exact registry bytes plus the time they
were read, so two answers can be compared.

## Precedence

`precedence` states it in the document itself, so a reader does not have to know it:

- **Fleet activation is canonical here.** No other source says whether an agent takes commands.
- **Board claims are a fallback.** The pjangler project registry is canonical project identity. A
  claim here counts only for a board no project there claims; for a board a project does claim, it
  may fill a missing `workspace` or `identifier` and nothing else.

## Who may read it

A caller sends `Authorization: Bearer <token>`. The service is configured with the token's SHA-256
(`FLUME_ROUTING_TOKEN_SHA256`), so it never holds the token. Two digests, comma-separated, are
accepted while a token is being replaced: add the new one, restart, move the readers over, drop the
old one, restart. It does not start with no digest, with more than two, or with anything that is
not a digest. Tokens under 32 characters are refused even when their digest is configured.

A caller without a valid token gets `401 {"ok":false,"code":"unauthorized"}` for every path and
method. The transport is plain HTTP and the default address is loopback; putting it on any other
address means deciding who else can see that network.

## When it has no answer

The registry is read for every request, and the service keeps no copy:

| Answer | When |
| --- | --- |
| `503 registry-unavailable` | The file is missing or unreadable. |
| `503 registry-malformed` | Not YAML, another `schema_version`, a row or a `plane` block that is not a mapping, a board claim written as anything but text, or a projected value outside the contract's shapes (a path or a vault reference in a name or a label). One bad row refuses the whole document: a partial table would route tickets to the wrong place without saying so. |

Keeping the last good answer through an outage is the reader's job, because only the reader knows
how old its copy is. The responses carry a code; the service log adds which row and field, never a
value, a path or a token.
