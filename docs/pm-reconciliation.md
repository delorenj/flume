# FLUME-111 owning-PM observation candidate

## Delivered source slice

`flume reconcile status|authority|route|observe` now inspects the owning PM's
registry/role policy without writing it. Retired/inactive/unroutable PMs,
advisory/ambiguous ownership, disabled PMs/scopes and shared-board unlabeled
intake fail closed. Multiple scopes are independent: disabling one does not
silently re-enable it or disable its explicitly enabled neighbor.

Canonical `template/.scripts/pm-reconcile.py`, `pm-reconcile-pilot.mjs` and
`pm-reconcile.prompt.md` live in hermes-agent-template. Discovery uses the
**real Pilot Board/Plane read APIs** and the **real PX-34 protectedPM API**, not
synthetic CLI ticket schemas. A committed Pilot checkout is required; the
maintained default is `~/code/33GOD/pilot`, overridable by
`PM_RECONCILE_PILOT_ROOT`. Source loading failure means unavailable, never fake
capabilities. No Pilot source, runtime profile or shared checkout is modified.

Observation is capped at 32 provider GET attempts, 5,000 index rows, six detailed
tickets, 3-second request timeout, 12-second provider deadline (13-second process
kill) and a 25-second aggregate driver budget (27-second outer CLI ceiling).
The scoped Plane subclass overrides only its request transport with native fetch,
`redirect: error`, no retry, and a strict current-origin/board-path check before
sending its header. Pilot still owns credential resolution and resource methods;
no global fetch patch or Pilot source change is involved. Cross-origin redirects,
same-origin redirects outside the board, and redirect chains are rejected at the
actual transport boundary, with no next-hop request or credential transmission.
This replaces the earlier initial-URL-only guard, which did not bound redirect
hops and could leak its key. The regression checks actual wire requests against
the reported read count and verifies zero redirect-sink hits. Responses above 2 MB are
rejected after receipt; this is not a network streaming memory bound. Indexes
must complete; partial/unavailable pagination is not an empty board. Details
include native comments and relations, with a ticket freshness check after the
detail read; this is NOT CAS or proof no later actor can change a ticket.

Every open row has an owner-routing/exclusion reason. Prioritized independent
Backlog precedes held work; two held tickets consume no slots. The report never
claims request authorization, resolved holds, idle workers or dispatch eligibility.
`--offset` advances the bounded detail window; automatic fair rotation is not
implemented. Failed-handback diagnosis, original questions, dependency/file/launch
cut verification and accept/reject decisions remain with the owning PM.

All comments remain visible, including spoofed `[pm]` prefixes. Identical
observations have stable monitors; timestamp-only ticket churn is excluded but
all comments remain visible. An unavailable monitor is one stable
`pm-reconcile: UNAVAILABLE` line. There are no receipt, roadmap, lease, profile,
job, schedule, registry or board writes. Old `--apply` refuses before reading
configuration/plans/providers. An installer is deliberately NOT exposed.

## Capability truth and automatic-write boundary

PX-34 is `pilot/protected-pm-capabilities@1`, `execution: refusal_only`, runtime
`deployment: unknown`; all six guarantees remain individually `unknown`.
Plane's separately named audited deployment is unsupported, not runtime attested.
`--protected capabilities` reads that actual report. `--protected /absolute/file`
passes the actual proposal contract to Pilot's transportless refusal seam and
returns its receipt verbatim. No ordinary mutation fallback, explanatory board
comment, label preparation, lookup or retry exists. A future capability execution
change still cannot enable this consumer: it refuses locally until reviewed code
changes authorize a writer. Receipts describe **this invocation only**, never a
prior uncertain write or another actor.

Provider-native revision/human-hold atomicity, grouped effects, bound operation
identity/lookup and commit-time lease fencing remain Infrastructure-owned work,
routed to infra-pm. INFR-165 was an assessment and is closed; its closure does
not establish provider implementation or acceptance. A fresh read or local lease
is not a substitute. Full FLUME-111 acceptance remains HOLD.

## Event/clock assessment and remaining acceptance gaps

Read Bloodbank `docs/event-naming.md`, canonical
`schemas/bloodbank/agent/invocation.start.json`, and the maintained producer
`krebs/tick/run.mjs`. The existing generic command is
`bloodbank.agent.invocation.start` on `bloodbank.cmd.agent.invocation.start`.
Krebs produces ticket-delegation/grooming/review turns; there is no scoped PM
reconciliation producer/lease-handoff contract in that inspected seam. This
candidate does NOT invent a type, impersonate a Krebs turn, publish commands or
install a second clock. Generic invocation is possible as future integration;
it is NOT proof this candidate triggers owning-PM reconciliation automatically.

Still unmet: supported automatic owner invocation/duplicate-liveness/exact lease
handoff; actor/receipt-proven own-echo suppression; automatic paging fairness;
maintained runtime rollout coverage across active desks with disabled preserved;
real authorized intake/reject and hold recheck readback; actual ensuing Krebs
starts; provider protected-write implementation and native-human race acceptance.
FLUME-122's launch-writer classification is untouched. No live acceptance is
claimed. Independent parent review and template-first landing are required.

## Reproduce safely

Build/typecheck in the isolated Flume lane, then set `TMPDIR` to profile scratch,
`PM_RECONCILE_PILOT_ROOT` to the Pilot checkout, and
`FLUME_RECONCILE_TEMPLATE` to the candidate template directory before running
`node tests/pm-reconcile-regressions.mjs`. The test archives **committed** Pilot
HEAD into scratch (ignoring the owner's dirty files), uses blank provider env
with a loopback-only test key, real native read routes and transport spies. It
proves bounded offline observation/refusal, not live provider atomicity. No
runtime installation or publication is part of this candidate.
