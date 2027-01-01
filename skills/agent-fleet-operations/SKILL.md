---
name: agent-fleet-operations
description: |
  Operate and maintain the Hermes workforce with `flume`: hire/onboard an employee into a repo, the org chart in `~/.hermes/agents-registry.yaml`, the handbook (`contracts/handbook.yaml`), real named profiles with generated base-plus-delta config, ignored local runtime, the single host gateway (`hermes-gateway.service` serves every profile and the Bloodbank lane; an employee owns no unit, and a leftover per-agent `hermes-<agent>-gateway.service` is drift to retire), compliance audits and remediations, credential migration, transactional config recovery, and TTS defaults. Use for `flume hire|onboard|offboard|roster|org|record|review|audit|remediate|handbook|launch`, PM launch mode (`.launch.yaml`, the launch pass, offboarding launch directors, em-to-pm conversion), `~/.hermes/*`, `hermes-agent-template`, PM deployment verification, generated profiles, gateway state, MCP drift, template propagation, or voice changes. Do NOT use for project bootstrap/identity requests (→ 33god-projects), Plane ticket operations (→ project-lifecycle), Bloodbank event schemas (→ bloodbank-integration), or generic config fan-out (→ agent-config-fanout).
---

# Hermes Workforce Operations

## Global skills are universal (operator clarification, 2026-10-27)

Every employee receives the shared global skills, irrespective of role or a
specialist set. The effective loadout is global selection UNION role/project
selection, deduplicated by canonical name. Role sets replace the role-owned
selection only. Strict Skillex ownership and empty arbitrary external discovery
roots do not mean excluding globals; project global skills through the owning
adapter. Never report inherited global members as a leak merely because the
active count exceeds the role set. Earlier exclusive-loadout guidance and
FLUME-68's original expectation are superseded by this clarification.

Route here for anything that touches a deployed Hermes agent, the agent template,
or the runtime provisioning contract — not the project that happens to employ one.

`flume` is the CLI. It hires, onboards and reviews employees; pjangler bootstraps
repos and keeps the project registry. The vocabulary is deliberate and the
mechanical mapping is exact:

| corporate | mechanical |
|---|---|
| employee | a deployed Hermes agent (`33god-pm`) |
| name | a NAMED employee's identity (`grolf`), role.yaml `identity:`; see "Named agents" |
| title | role (`pm`) |
| desk | `~/.hermes/profiles/<name>` |
| record | that agent's row in `~/.hermes/agents-registry.yaml` |
| org chart | the whole registry |
| job description | `agents/hermes/<title>/role.yaml` |
| handbook | `flume/contracts/handbook.yaml` |

<!-- skillex:commands:start -->
- `flume`
- `flume refresh-scheduling-policy` — `--apply`, `--registry <REGISTRY>`, `--fleet-home <FLEET_HOME>`, `--json`
- `flume hire` — `--definition <DEFINITION>`, `--json`, `-y --yes`, `--target-repo <TARGET_REPO>`, `--purpose <PURPOSE>`, `--tone <TONE>`, `--model-provider <MODEL_PROVIDER>`, `--model-name <MODEL_NAME>`, `--model-base-url <MODEL_BASE_URL>`, `--model-api-mode <MODEL_API_MODE>`, `--model-key-env <MODEL_KEY_ENV>`, `--skip-telegram`, `--email`, `--skip-plane`, `--skip-systemd`, `--local`, `--force-config`, `--dry-run`, `-f --force`
- `flume onboard` — `--definition <DEFINITION>`, `--employee <EMPLOYEE>`, `--json`, `-y --yes`, `--target-repo <TARGET_REPO>`, `--skip-telegram`, `--skip-plane`, `--skip-systemd`, `--local`, `--dry-run`
- `flume launch`
- `flume launch status` — `--json`
- `flume launch enable` — `--dry-run`, `--schedule <SCHEDULE>`, `--timezone <TIMEZONE>`, `--json`
- `flume launch disable` — `--dry-run`, `--json`
- `flume launch employee` — `--cwd <CWD>`
- `flume reconcile`
- `flume reconcile status` — `--json`
- `flume reconcile authority` — `--json`
- `flume reconcile route` — `--labels <LABELS>`, `--json`
- `flume reconcile observe` — `--offset <OFFSET>`, `--json`
- `flume mode`
- `flume mode status` — `--json`
- `flume mode enable` — `--dry-run`, `--schedule <SCHEDULE>`, `--timezone <TIMEZONE>`, `--json`
- `flume mode disable` — `--dry-run`, `--json`
- `flume offboard` — `--reason <REASON>`, `--keep-role-dir`, `--restart`, `--apply`, `--json`
- `flume rehire` — `--archive <ARCHIVE>`, `--reason <REASON>`, `--no-serve`, `--apply`, `--json`
- `flume retire` — `--reason <REASON>`, `--archive-desk`, `--apply`, `--json`
- `flume identity`
- `flume identity enroll` — `--handle <HANDLE>`, `--as-post`, `--apply`, `--json`
- `flume identity show` — `--json`
- `flume identity manifest` — `--project <PROJECT>`, `--markdown`, `--json`
- `flume identity voice` — `--assign <ASSIGN>`, `--clone <CLONE>`, `--pick <PICK>`, `--force`, `--clear`, `--cwd <CWD>`, `--apply`, `--no-reload`, `--json`
- `flume identity status` — `--apply`, `--json`
- `flume identity update` — `--name <NAME>`, `--tone <TONE>`, `--directives-file <DIRECTIVES_FILE>`, `--apply`, `--json`
- `flume identity provision` — `--apply`, `--only <ONLY>`, `--no-reload`, `--json`
- `flume identity bind` — `--principal <PRINCIPAL>`, `--instance <INSTANCE>`, `--credential-ref <CREDENTIAL_REF>`, `--attribution-mode <ATTRIBUTION_MODE>`, `--apply`, `--json`
- `flume identity adopt-actor` — `--board <BOARD>`, `--apply`, `--json`
- `flume identity suspend` — `--revoke <REVOKE>`, `--apply`, `--json`
- `flume identity restore` — `--apply`, `--json`
- `flume identity retire` — `--revoke <REVOKE>`, `--apply`, `--json`
- `flume identity credentials` — `--json`
- `flume identity rotate` — `--credential-ref <CREDENTIAL_REF>`, `--principal <PRINCIPAL>`, `--instance <INSTANCE>`, `--apply`, `--json`
- `flume identity continuity` — `--record`, `--comment <COMMENT>`, `--apply`, `--json`
- `flume identity readiness` — `--probe <PROBE>`, `--json`
- `flume identity recent` — `--touch <TOUCH>`, `--at <AT>`, `--source <SOURCE>`, `--apply`, `--json`
- `flume identity recall` — `--narrow`, `--json`
- `flume routing`
- `flume routing show` — `--registry <REGISTRY>`
- `flume routing serve` — `--registry <REGISTRY>`, `--host <HOST>`, `--port <PORT>`
- `flume access`
- `flume access serve` — `--config <CONFIG>`, `--host <HOST>`, `--port <PORT>`
- `flume access run` — `--cwd <CWD>`
- `flume access as` — `--cwd <CWD>`
- `flume access request` — `--service <SERVICE>`, `--resource <RESOURCE>`, `--permission <PERMISSION>`, `--lifetime <LIFETIME>`, `--request-id <REQUEST_ID>`, `--employee <EMPLOYEE>`, `--exec`
- `flume access receipts` — `--employee <EMPLOYEE>`, `--run <RUN>`, `--since <SINCE>`, `--gateway-proof <GATEWAY_PROOF>`, `--json`
- `flume access github-inspect` — `--employee <EMPLOYEE>`, `--app-id <APP_ID>`, `--key-ref <KEY_REF>`, `--json`
- `flume mail`
- `flume mail list`
- `flume mail read`
- `flume comment`
- `flume comment post` — `--body <BODY>`, `--body-file <BODY_FILE>`, `--marker <MARKER>`, `--review`, `--commit <COMMIT>`, `--path <PATH>`, `--line <LINE>`, `--side <SIDE>`, `--start-line <START_LINE>`, `--position <POSITION>`, `--subject-type <SUBJECT_TYPE>`, `--event <EVENT>`, `--json`
- `flume comment verify` — `--comment <COMMENT>`, `--json`
- `flume comment verify-plane` — `--comment <COMMENT>`, `--apply`, `--json`
- `flume channel`
- `flume channel offline` — `--platform <PLATFORM>`, `--reason <REASON>`, `--apply`, `--no-reload`, `--json`
- `flume channel online` — `--platform <PLATFORM>`, `--credential-ref <CREDENTIAL_REF>`, `--app-token-ref <APP_TOKEN_REF>`, `--apply`, `--no-reload`, `--json`
- `flume channel list` — `--employee <EMPLOYEE>`, `--all`, `--json`
- `flume channel verify` — `--platform <PLATFORM>`, `--park-rejected`, `--reason <REASON>`, `--apply`, `--no-reload`, `--json`
- `flume gateway-key`
- `flume gateway-key status` — `--json`
- `flume gateway-key create` — `--shared`, `--group <GROUP>`, `--apply`, `--restart`, `--json`
- `flume gateway-key set` — `--consumer <CONSUMER>`, `--group <GROUP>`, `--apply`, `--restart`, `--json`
- `flume gateway-key rotate` — `--group <GROUP>`, `--apply`, `--no-restart`, `--json`
- `flume gateway`
- `flume gateway strategy`
- `flume gateway strategy show` — `--desk <DESK>`, `--json`
- `flume gateway strategy use` — `--desk <DESK>`, `--apply`, `--check-grants`, `--json`
- `flume handbook`
- `flume handbook validate` — `--contract <CONTRACT>`, `--json`
- `flume handbook bootstrap` — `--force`, `--dry-run`
- `flume org` — `--agent-registry <AGENT_REGISTRY>`, `--org <ORG>`, `--json`
- `flume org place` — `--department <DEPARTMENT>`, `--reports-to <REPORTS_TO>`, `--title <TITLE>`, `--apply`, `--json`
- `flume roster` — `--agent <AGENT>`, `--project-registry <PROJECT_REGISTRY>`, `--agent-registry <AGENT_REGISTRY>`, `--contract <CONTRACT>`, `--deadline-ms <DEADLINE_MS>`, `--live`, `--json`
- `flume record` — `--agent <AGENT>`, `--project-registry <PROJECT_REGISTRY>`, `--agent-registry <AGENT_REGISTRY>`, `--contract <CONTRACT>`, `--deadline-ms <DEADLINE_MS>`, `--json`
- `flume review` — `--agent <AGENT>`, `--domain <DOMAIN>`, `--live`, `--baseline <BASELINE>`, `--exit-code`, `--project-registry <PROJECT_REGISTRY>`, `--agent-registry <AGENT_REGISTRY>`, `--contract <CONTRACT>`, `--deadline-ms <DEADLINE_MS>`, `--json`
- `flume overlay`
- `flume overlay show` — `--file <FILE>`, `--json`
- `flume overlay render-config` — `--file <FILE>`
- `flume lanes`
- `flume lanes show` — `--file <FILE>`, `--json`
- `flume lanes get` — `--file <FILE>`
- `flume audit` — `--employee <EMPLOYEE>`, `--agent <AGENT>`, `--rules <RULES>`, `--json`
- `flume remediate` — `--agent <AGENT>`, `--all`, `--register-projects`, `--soul-only`, `--policy <POLICY>`, `--scripts-only`, `--no-reload`, `--dry-run`, `--json`
<!-- skillex:commands:end -->

`roster`, `record`, `review` and `handbook validate` are strictly read-only, take
the same option surface (`--agent`, `--contract`, `--project-registry`,
`--agent-registry`, `--deadline-ms`, `--json`), and exit 0 even when the
workforce is in bad shape. Only a command failure, a blown `--deadline-ms`, or a
cancellation is nonzero — `flume review --exit-code` opts into projecting the
verdict onto the process exit (10 on notice, 11 unable to assess).

`flume onboard` is `runHire(force: false)`, and hire refuses any non-empty role
dir, so on an employee that is already deployed it stops at "Hermes target
directory is not empty" (every PM does this, 2026-09-23). To converge a deployed
employee, run its own marker-guarded steps from the role dir instead, then
`flume audit` + `flume review`:

```bash
cd <repo>/agents/hermes/pm
SKIP_TELEGRAM=1 bash .scripts/30-telegram.sh   # record the channel as deferred (or omit SKIP_* to wire a token; it prompts)
# a bot token already in DeLoSecrets is ADOPTED, not pasted (no second vault item):
#   TELEGRAM_BOT_TOKEN_REF=op://DeLoSecrets/<item-uuid>/<field> TELEGRAM_ALLOWED_USERS=<id> bash .scripts/30-telegram.sh
bash .scripts/70-systemd.sh                     # retire leftover per-agent units, ask the host gateway to serve the profile, record service_state.gateway active|deferred|error (template f8da8f0+)
bash .scripts/80-registry.sh                    # project the row
```

`80-registry.sh` re-dumps the WHOLE registry through `yaml.safe_dump`, which
requotes and re-indents every other row. When you need a one-row change,
simulate it first (`REGISTRY_FILE=<scratch copy> bash .scripts/80-registry.sh`),
back up `~/.hermes/agents-registry.yaml`, take `flock <registry>.lock` (other
agents write the same file), edit only that row, and re-parse to prove every
other row is unchanged.

The simulation is what the provisioner WOULD write, not what the contract
allows. Carry over only fields the handbook declares writable
(`contracts/handbook.yaml` `writable_fields`), then run `flume review --agent
<id>` and confirm the row raises no `registry-retired-key`. A role dir's
deployed scripts can lag the template: before template 5ee1909, 80-registry.sh
projected role.yaml `service_state` into `systemd.gateway_state` and
`systemd.heartbeat_state`, keys the handbook's `systemd_lifecycle` seam does
not declare (tonnybox-pm picked both up by a verbatim copy on 2026-09-23). Run
`flume remediate hermes.pm-scaffold <repo> --scripts-only` before you trust a
simulation or rerun the steps. Gateway and heartbeat state live in role.yaml
`service_state`, and a registry row names no unit. A row's `systemd.gateway_unit`
(`hermes-<agent>-gateway.service`) or `systemd.heartbeat_timer` is a stale
projection (older `80-registry.sh`, and the handbook's
`service_model.per_agent.gateway_unit`), not a real unit: never probe, start or
reinstall it. Collectors that took it at face value are why the daily report
listed "gateway units unknown to systemd". A current `80-registry.sh` projects
no `systemd` block and drops both keys; `hermes.registry-parity` reports a
leftover `gateway_unit` as retired and `flume remediate hermes.registry-parity`
strips it.

`flume remediate` keeps `migrate` as a frozen hidden alias. 74 copies of
`20-runtime-repo.sh` on this machine run
`<bin> migrate hermes.runtime-singleton <path> [--dry-run] --json`, so that argv
must keep working; write `remediate` in anything new.

`flume remediate hermes.pm-scaffold <repo>` does more than refresh scripts: it
also composes SOUL.md (tracked and runtime), rewrites the `hermes` wrapper and
`.gitignore`, seeds the runtime and adds missing registry rows. To land a
template change that only touched `.scripts/`, pass `--scripts-only`. It refreshes
the verbatim `.scripts/**` and the rendered `.scripts/sentinel.prompt.md` and
writes nothing else. Either mode still preserves a *locally-modified* script,
meaning bytes the template never shipped. Diff each one against its nearest
template version before you overwrite it by hand, and fold real behaviour into
the template as configuration (e.g. the extended ticket states are role.yaml
`ticket_provider:` keys) rather than keeping a per-repo fork. When you copy a
template file over one, copy its mode too: a 0644 script fails with
`status=203/EXEC` wherever it is an `ExecStart` (that is how retired per-agent
gateways died on a 0644 `credential-launch.sh`). A hand-written SOUL.md
(no composer marker, none of the rendered headings) is preserved and audits as
`soul-authored`; that is the intended steady state, not drift to clear. The
composed SOUL's `{{ project_bank }}` is the bank the Claude hooks actually write,
resolved like `~/.claude/hooks/lib/hindsight-bank.sh`: the main checkout's
`.hindsight/bank` override, then the origin remote's repo name, then the checkout
basename (33god-pm → `33GOD`, delocontainers-pm → `DeLoContainers`).

A PM's SOUL also carries a generated "Domain specialists for this project"
section, read from the project registry (`/v1/registry`): the domains that serve
the project, who runs each and how to reach them. Change it with
`pj domain link|unlink`, never by hand; when the registry cannot be read, a
refresh keeps the section the desk already has. `flume roster` shows the same
links in its `domains` column: the domains a specialist runs, and the ones
serving a PM's project.

The scaffold reads role.yaml scalars through ONE block-scoped walker,
`.scripts/lib/role-yaml.py` (used by `_lib.sh yaml_get`, `credential-launch.sh`
and `heartbeat.sh`); it refuses duplicate keys instead of guessing, so never add
an awk/grep role.yaml reader beside it. Plane boards follow Krebs lifecycle v2
(`~/code/33GOD/krebs/spec/lifecycle.v2.yaml`): five stock lanes, with review and
holds carried by labels. `tp transition <id> in_review` lands In Progress +
`lifecycle:review`, `awaiting_decision` adds `lifecycle:needs-input` in place
(`lifecycle:human` is the owner's own hold: agents never write it),
and the retired nine-lane extended targets are refused; `tp resolve_state
<state>` validates a target read-only.

`pj audit` still exists and owns the PROJECT rules (`mise.*`, `bmad.*`, `sot.*`,
`secrets.env-op`, `provenance.copier`, `skills.project-manifest`, `notebook.*`,
`momo-lifecycle-plane`, `board.schema`). It gained `--rules <comma,ids>` too.
`flume hire` uses it as a postcondition probe
(`pj audit --rules mise.config-root,sot.project-json --json`); a probe that
cannot reach `pj` reports **unable to assess** and does **not** fail the hire.
Flume never hard-depends on pjangler being installed.

## The canonical deployment standard (enforced)

One PM per repo. **An employee owns no systemd unit.** One host unit,
`hermes-gateway.service` (`~/.hermes/hermes-agent/.hermes/bin/hermes gateway run`,
`HERMES_HOME=~/.hermes`, `gateway.multiplex_profiles`), multiplexes every
profile under `~/.hermes/profiles`: each profile's Telegram/Slack adapters AND
the Bloodbank fleet command lane run inside that one process. On macOS the same
role is the LaunchAgent `ai.hermes.gateway`. A profile is served or unserved
through the gateway's control socket, `~/.hermes/gateway.sock` (`serve-profile` /
`unserve-profile`); the live roster is `served_profiles` (and `parked_profiles`)
in `~/.hermes/gateway_state.json`. Liveness is `hermes-gateway.service`
(`Restart=always`) plus `hermes-gateway-watchdog.timer`.

**Restart rule.** Never `systemctl --user restart|reload|stop hermes-gateway`,
`kill -USR1` it, or run `hermes gateway restart`: a restart cuts every profile's
in-flight turns. Batch your changes and run `hermes-gateway-restart --reason
"<why>"` once after the last one (it waits for idle, coalesces callers and
detaches when called from inside the gateway). For one profile, cycle it on the
control socket (`unserve-profile` then `serve-profile`) instead.

**Retired units are drift, never a deployment style** (both gateway units below
retired 2026-10-11). Flag and retire them; never start, enable or reinstall one:

- `hermes-<agent>-gateway.service`, the old per-agent chat gateway. A leftover
  that starts competes for the host role: on 2026-10-20 `james-brennan-pm`'s unit
  fought the host gateway and blocked the Bloodbank lane for ~3 h, and on 2026-11-02
  hiring `tolt-pm` enabled one that took over ~45 profiles while
  `hermes-gateway.service` restart-looped (~975 restarts).
- `hermes-fleet-bloodbank-gateway.service`, the old fleet-shared Bloodbank unit.
  The PROFILE `fleet-bloodbank-gateway` still exists and is live (its `state.db`
  and `logs/agent.log` are written by the host gateway's Bloodbank lane); only the
  unit is gone.
- `hermes-<agent>-heartbeat.timer`/`.service`, `hermes-<agent>-consumer.service`,
  `hermes-<agent>-checkpoint.timer`.

`70-systemd.sh` (template f8da8f0+) writes no per-agent unit. It retires the
leftovers above (disable, delete the file and drop-in, `daemon-reload`; one whose
process IS the live host gateway is deleted but never stopped, and the step tells
you to hand over with `hermes-gateway-restart`), installs `hermes-gateway.service`
through the hermes CLI only when it is missing, asks the host to serve the
profile, and records `service_state.gateway` `active`, `deferred` or `error`.

**Per-agent heartbeat timers are retired (2026-09-17).** Every agent used to get a
one-minute oneshot whose reconciliation pass was gated on a `role.yaml` flag that
was true in exactly one repo, so ~20,000 no-op invocations a day is all it did.
What took over its three apparent jobs:

- **liveness**: the host gateway, `hermes-gateway.service` (`Restart=always`) plus
  `hermes-gateway-watchdog.timer`;
- **scheduling**: Candybar (it fires Bloodbank commands and Hermes invocations);
- **persistence**: krebs leases.

`70-systemd.sh` removes any heartbeat units it finds and records
`service_state.heartbeat: retired` in `role.yaml`, so re-running provisioning
converges a legacy host. `flume audit --rules systemd.sentinel` should require
`hermes-gateway.service` loaded and active, the role's profile served, and no
per-agent gateway unit file. **At flume 1b75896 its Linux branch still reads the
retired per-agent unit** (`hermes-<agent>-gateway.service should be installed`),
and `flume remediate systemd.sentinel` would `enable --now` a per-agent unit file
it finds, which is the hijack above. Treat that finding as a stale rule, and never
run that remediation on Linux until the rule is fixed.

**Recurring work.** Candybar owns WHEN recurring work runs; Hermes, systemd
services and webhook workflows only execute what it fires. Never create a
crontab entry, a new systemd `.timer`, `systemd-run --on-*`, a Hermes recurring
job (the `cronjob` tool, or `hermes cron create` without `--scheduler external`),
a heartbeat timer, a workflow-engine Schedule Trigger or a private recurring
poll loop for an agent or desk; register a Candybar manifest (skill `candybar`,
`~/code/33GOD/candybar`) and let it fire a `.service`, a Hermes job pinned
`scheduler=external` (Candybar runs `hermes -p <profile> cron run <job_id> --wait`)
or any exec argv. The standing exception is `candybar-watchdog.timer` (AD-22); the
exception register is `~/code/33GOD/candybar/deploy/scheduling-policy.json`. Rule
and audit: flume's `docs/scheduling-policy.md` and
`flume refresh-scheduling-policy --json`.

Wiring a Hermes job to run an LLM pass on that clock? Build it as an interval driver (`interval-driver` skill): monitor-script gate, roadmap brief, lean toolsets. Unchanged board = 0 tokens. For a launch, the PM launch pass already is one ("Launch mode" below).

Bloodbank command ingress is the **fleet lane of the host gateway**:
`hermes-gateway.service` runs the Bloodbank adapter
(`bloodbank/services/hermes-gateway`, durable consumer `bloodbank-hermes-gateway`),
which subscribes once to `bloodbank.cmd.agent.invocation.start` and routes
`data.target_agent_id` → Hermes profile via the registry's `profile_name`. The
name `fleet-bloodbank-gateway` survives as that lane's profile and the registry
routing scope, not as a unit. There is **no per-agent consumer unit, no
checkpoint timer, no filesystem inbox**: any of those is drift. Every registry
row advertises `bloodbank: {enabled, gateway_scope: fleet, target_agent_id: <id>}`,
and the registry's top-level `gateways.bloodbank` block records the shared
contract (`systemd_unit: hermes-gateway.service`). Canonical command envelopes need
an `actor` object and `schemaref: bloodbank.agent.invocation.start.v1` or the
gateway terminally rejects them. Enforcement: `flume audit` / `flume remediate
hermes.registry-parity` detects and converges violations. Canon:
`hermes-agent-template/docs/architecture.md` § "One host gateway, no per-agent
unit" and § "Bloodbank wiring". The retired scrum-master title's duties folded
into the PM. So did the launch-director, paired-launch-director and em titles
(2026-11-18): see "Launch mode".

### Full command journey

```text
producer → bloodbank.cmd.agent.invocation.start
  → BLOODBANK_COMMANDS work-queue stream
  → durable pull consumer bloodbank-hermes-gateway (the host gateway's Bloodbank lane)
  → validate envelope + prompt + actor + schema
  → authorize data.target_agent_id against the org chart
  → journal command state in mode-0600 SQLite
  → dispatch selected Hermes profile
  → emit conversation/invocation started + completed|failed events
    (invocation events echo the command's data.context; the n8n
     Ticket Pickup Chip keys agent:working off that echo)
  → BLOODBANK_EVENTS → Candystore → Holocene/toaster
```

Commands are short-lived intent and do not become Candystore rows directly.
The gateway's lifecycle **events** are the durable audit trail. A running gateway
does not prove a target is routable: eligibility requires `bloodbank.enabled`
absent or `true` (**no key means enabled**; only an explicit `false`
quarantines, and a present non-boolean is invalid, treated as disabled and
logged at ERROR), `gateway_scope: fleet`, matching `target_agent_id`, and a
nonblank `profile_name` in the current registry. The same rule holds in
`role.yaml`: `80-registry.sh` projects an absent key as `true`, and both it and
flume read the key with a YAML parser, so `enabled: "false"`, `enabled: ""`,
a bare `enabled:` and `True`/`yes` are all invalid (a blocked remediation), never
a quarantine or an enable. A past `completed` row in
the execution journal proves historical execution only.

## Reading a review verdict

`flume review` returns one of three verdicts. The JSON envelope and the ANSI
report both spell them mechanically; read them as the standing they mean:

| envelope `health.verdict` | standing | means |
|---|---|---|
| `healthy` | in good standing | every observation passed |
| `unhealthy` | on notice | an observation was read and it failed |
| `unproven` | unable to assess | the observation itself could not be trusted |

The third state is load-bearing. It fires when the run was incomplete, stale, or
carried an unjustified skip, and collapsing it into either of the other two is
how an aggregate report starts lying. `health.proven` is
`verdict === healthy && fleet_complete` — that, not the verdict alone, is what
lets you claim the whole workforce is clean. The nine observation domains are
`registry`, `project_binding`, `template_scaffold`, `profile`, `runtime`,
`systemd`, `live_process`, `bloodbank`, `release_provenance`; `--domain` scopes
to one. `--live` is an authorization, not a mode: it permits bounded read-only
host and network observation (the recipe-owned audit rules), never mutation,
process control, service changes, board changes, or Bloodbank activation.

## Launch mode (the one way to drive a launch, 2026-11-18)

A launch is driven by the repo's single PM in **launch mode**. Launch directors,
paired launch directors and the EM that paired with them are retired fleet-wide
(owner decision 2026-11-18); do not hire, recreate or re-pair one. Launch mode is
repo data, not a role. Role contract: `flume/roles/pm.md`, "## Launch mode".

| Part | Where | Rule |
|---|---|---|
| Declaration | committed `<repo>/.launch.yaml` | `mode: launch\|live\|steady`, `declared`, `source`, `finish_line`, `target_date`, `contract: [paths]`, `epic: <BOARD-n>`, optional `cut_line {launch_critical, after_launch}`. Absent file = steady. **Owner-edited only**; the PM proposes `mode: live` (in production) or `mode: steady` in one ticket when the finish line is met on evidence. A `live` file also carries `live_since` and a `live:` block read by the Holocene Live hub. |
| Driver | `<role dir>/.scripts/launch-pass.py` (+ `launch-pass.prompt.md`), shipped by hermes-agent-template | `--monitor` (the gate snapshot), `--brief` (contract + declaration + snapshot + roadmap + plan schema), `--apply plan.json` (the only board writer: board-driver lease, `[pm]` tag, ops `comment\|create\|move\|close\|cancel\|rank\|link`, write cap, receipt under `runtime/launch-receipts/`, roadmap `runtime/launch-roadmap.md`) |
| Wrappers | `~/.hermes/profiles/<repo>-pm/scripts/launch-{monitor,brief}.sh` | real files (Hermes refuses symlinks) that exec the repo driver |
| Job | one Hermes job pinned `--scheduler external`, leaned with `interval-driver` `lean-job.py` | `monitor_script launch-monitor.sh`, `script launch-brief.sh` |
| Clock | Candybar manifest `<repo>/.candybars/<repo>-pm-launch-pass.candybar.toml` | name is always `<repo>-pm-launch-pass`; Candybar is the only clock |

Operate it with `flume launch`:

```bash
flume launch status [repo] [--json]   # declaration, desk, job, candybar state, last run
flume launch enable [repo] --dry-run  # then without --dry-run; --schedule "<cron>" overrides the default
flume launch disable [repo] [--dry-run]  # mode went steady: pauses the Candybar job, keeps manifest and job
```

`enable` needs `.launch.yaml` with `mode: launch` and a pm desk for the repo. It
writes the two wrappers, creates (or adopts) the external-pinned lean Hermes job,
writes the Candybar manifest, registers it (dry run first) and enables it. It
commits nothing: commit and push the manifest yourself. It is idempotent; prove
the first fire with `candybar history <repo>-pm-launch-pass` and the second
(unchanged) one at `tokens 0`. Worked example: earshot (`earshot-pm`, job
`b0a35860840f`, `.candybars/earshot-pm-launch-pass.candybar.toml`).

**Audit.** `flume audit --rules hermes.launch-mode` (project scope): `mode: launch`
requires the enabled Candybar `<repo>-pm-launch-pass`, an external Hermes job on
the repo's pm desk and, in a pjangler project, crank on (`flume launch enable`
runs `pj crank enable` for you); `mode: live`, `mode: steady` or no file requires no enabled launch pass; any
registry row whose role is `launch-director`, `paired-launch-director` or `em`,
retired or not, is a finding that names `flume offboard <id> --apply` (or the
em-to-pm conversion below for a live `em`): out of service is not out of the org chart.

**Retired titles.** `launch-director`, `paired-launch-director` and `em` are
retired role titles: `flume hire|onboard <title>` refuses with a pointer here (a
`retired:` block in the role file; the composer refuses to render it too, so a deployed
desk's SOUL is never overwritten). The plain `director` title is not retired as a
role, and neither is the TOLT portfolio desk `tolt-director` (offboarded with the
launch directors, rehired 2026-11-24); other repos' directors
(delonet-director, context-director, ...) are untouched.

**Offboard a director desk.** `flume offboard <agent> --reason "launch directors
retired: PM launch mode"` (preview), then the same with `--apply`. One command is the
whole exit: out of service (`flume retire` under the hood), identity retired with
every adapter revoked (tombstone kept), every Candybar that runs the profile
archived, the desk unserved live through the gateway control socket and moved to
`~/.hermes/profiles-retired/`, the role dir removed from its repo (path-scoped
commit, pushed; archived copy in `~/.hermes/agents-retired/`), the row archived and
removed from the registry. No gateway restart. It reports what only a person can do
(`@BotFather /deletebot` for a bot no other row uses); Hindsight bank and native
Plane user are kept as history. `flume retire` alone turns bloodbank off in the
row and in the desk's `role.yaml` (path-scoped commit, pushed; a run that could not land it is
finished by running it again) and keeps the row: every audit and remediation then leaves that
desk alone, archived or not. A live channel or a company identity still in force means in
service, so an enrolled employee also needs the `flume identity retire` it prints. The employee
stays in the roster, status line and Telegram. Offboarded 2026-11-24 (retired
2026-11-18): `tolt-launch-director`, `gruvato-launch-director`,
`green-in-between-launch-director` (and `tolt-director`, rehired the same day).

**Undo an offboard.** `flume rehire <agent> [--reason ".."] [--archive <path>] [--no-serve] [--apply]`
(preview unless `--apply`) reads the newest `~/.hermes/agents-retired/<id>-<stamp>.yaml` and
reverses what it can: the exact row back in the registry (comment-preserving; refused if the id
exists), the desk moved back from `profiles-retired/`, the role dir restored from its archive and
committed path-scoped and pushed, the candybars that offboard archived unarchived (and resumed if
they were scheduling), the FLUME-39 member key minted again, and the profile served through the
gateway control socket (no restart). The identity is un-retired only when the archive proves
THIS offboard retired it (the retire operation id, or the offboard's time window plus the ledger):
the tombstone moves into a recorded `unretired` history (never deleted), status goes
retired -> suspended -> active through `flume identity restore`, and the ledger gets
`lifecycle.unretire` lines. An identity retired before the offboard stays retired. Not reversible,
and listed: a deleted Access service token (`flume identity provision` issues a new one), a
Telegram bot (create it in @BotFather, then `flume channel online <agent> --platform telegram
--credential-ref op://DeLoSecrets/<item-uuid>/credential --apply`), and a candybar archived
before the offboard.

**Convert an EM desk to a PM** (`tolt-pm`, `gruvato-pm`; the EM pass
`tolt-em-pass`/`gruvato-em-pass` is replaced by the launch pass). Full recipe:
`flume/docs/launch-mode.md`, "em to pm conversion". Run from the repo.

1. Pause the EM Candybar job (`candybar pause <repo>-em-pass`); keep any Hermes job id the
   launch job should adopt.
2. Set `role: "pm"` in `agents/hermes/pm/role.yaml` **and** `agents.<id>.role: "pm"` in the
   repo's `.project.json` (both: `hermes.pm-scaffold` blocks with "identity does not match
   role.yaml" while they differ). Keep `agent_id`, `profile` and the registry key unchanged
   (routing, gitlink and desk never move). Until this step the scaffold rule leaves the desk's
   SOUL alone ("role em is retired; SOUL left as is").
3. `flume remediate hermes.pm-scaffold <repo> --dry-run`, read the diff, apply: the SOUL is
   recomposed from `roles/pm.md`. Never hand-edit a deployed `SOUL.md`.
4. Project the registry row (`role: pm`, other keys such as `plane.scope_label` merge and
   survive): `flume onboard pm --target-repo <repo> --yes` merges what role.yaml says onto the row
   (`plane.project_id` included; no `80-registry.sh` run; convergent). Read it back with `flume audit <repo> --rules
   hermes.launch-mode,hermes.pm-scaffold,hermes.registry-parity`.
5. Write `.launch.yaml`, then `flume launch enable <repo>`; delete the repo's `em-pass.py` and
   `em-pass.prompt.md` (not template managed). Commit and push everything.

**Cost.** One launch pass is about 0.4-0.6M tokens a day across a working day
(hourly cadence, 08:00-22:00); an unchanged board costs 0 tokens because the
monitor hash matches and the agent never starts. Recipe and measurements:
`interval-driver`. Ticket triage under launch mode: `project-lifecycle`.

## Operating Principles

- **Workforce truth lives in `~/.hermes/`.** `fleet.env`, `config.yaml`, and
  `agents-registry.yaml` are the shared sources; repo-local
  `agents/hermes/<title>/runtime/` contains only overrides and local state.
- **Profiles inherit the fleet base by GENERATION, not by a Hermes feature.**
  Hermes has **no** native profile config inheritance: `load_config()` merges only
  `DEFAULT_CONFIG` + `$HERMES_HOME/config.yaml` (plus a `/etc/hermes` managed
  overlay that *wins* at the leaf, so it cannot serve as an overridable base).
  `config.inherit_from: default` / `save_mode: delta` is read by **zero lines** of
  Hermes code — `profile.yaml` is metadata ABOUT a desk (description, role), never
  config. Inheritance is real only because `hermes-profile-config.py` renders it.
  Change the fleet default once, then `render --all`.
- **Template changes affect future employees; backfills affect current ones.** Do
  not backfill for a simple shared default or core update.
- **One board owns the shared workforce/template contract.** Fleet-wide fixes
  route to the Hermes Agent PM board, not the repo board.
- **Project identity is owned by `33god-projects` / pjangler.** This skill
  provisions against that identity; it does not create or rename projects.

## Triage Table

| You want to… | Read first | Then |
|---|---|---|
| Add an MCP server / hook / skill so **every** agent client gets it (incl. project-scoped) | [references/extension-points.md](references/extension-points.md) | the matching plane; MCP has no SSOT yet |
| Update Hermes core, shared config, or future-employee provisioning | [references/hermes-fleet-updates.md](references/hermes-fleet-updates.md) | the matching lane inside it |
| Change, backfill, validate, or recover profile config writers | [references/config-mutation-safety.md](references/config-mutation-safety.md) | inventory every writer and prove the real caller interleavings |
| Migrate a fleet credential or eradicate leaked history | [references/secret-migration.md](references/secret-migration.md) | separate containment from any approval-gated history rewrite |
| Run a workforce self-check or debug MCP failures that differ across repo-backed daemons | [references/fleet-self-check.md](references/fleet-self-check.md) | hermes-fleet-updates for remediation lanes |
| Trace or debug a Bloodbank command from producer through Hermes lifecycle events | this skill's full command journey | `bloodbank-integration` → `references/event-journey.md` for the transport contract |
| Capture a governance rule/workflow in the PM template and propagate to existing PMs | [references/pm-template-maintenance.md](references/pm-template-maintenance.md) | hermes-fleet-updates for backfill vs shared-config classification |
| Provision a new PM into a repo | → **33god-projects** `references/project-creation.md` | this skill only for runtime/template details |
| Assess, deploy, or rerun a PM without corrupting repo/fleet state | [references/pm-deployment.md](references/pm-deployment.md) | seal before-state, run `flume hire pm --yes`, then prove postconditions |

## Cross-Cutting Rules

- `~/.hermes/profiles/<repo>-<title>` must be a real named directory. Repo-local
  `agents/hermes/<title>/runtime/` is ignored local state, not the desk and not a
  nested Git repository; only explicit owned-state links may connect them. Reject
  a legacy profile symlink before any mutation rather than silently replacing or
  following it.
- **Never hand-edit `~/.hermes/profiles/<p>/config.yaml` — it is GENERATED.** Edit
  `config.delta.yaml` (override-only, usually 0–10 lines) then
  `hermes-profile-config.py render`. `check` is the drift gate. If Hermes itself
  wrote to a generated config (`/model`, onboarding), the next render leaves that
  desk alone, names the edited keys and exits 1. `absorb --profile <p>` moves them
  into the delta; `render --discard-edits` drops them. Every writer that
  re-renders a desk (voice, channel, role, gateway) refuses the same way. The
  generated file carries a render marker in its header; a `config.yaml` without
  one is a hand-forked copy and `hermes.runtime-singleton` fails it.
- Every initial seed, channel, voice, render, absorb, recovery, and backfill path
  that can rewrite `config.delta.yaml` or generated `config.yaml` uses the same
  symlink-safe, crash-releasing per-profile lock. Registry transactions acquire
  registry then profile, and acquire both before snapshotting any durable
  reference or identity they may later write. See
  [references/config-mutation-safety.md](references/config-mutation-safety.md).
- A `profile.yaml` `config:` block is inert — Hermes reads `profile.yaml` only for
  `description` / `role`. Do not add config there and do not trust one you find.
- Never duplicate fleet `mcp_servers` into a delta; the base owns them. A delta
  that redeclares a base LIST replaces it rather than extending it, which is what
  `hermes.delta-list-override` exists to catch.
- **`flume audit` enforces all of this.** The employee rules (`flume audit --json`
  lists every one) and what each one actually reads:

  | rule | scope | reads |
  |---|---|---|
  | `hermes.pm-scaffold` | project | `agents/hermes/<title>/` scripts and launcher match the pinned template; retired desks are skipped and named. Also fails when a broader `.gitignore` rule (`.*`) hides the desk's scripts; the remediation adds the exceptions to the root `.gitignore` |
  | `hermes.untracked-runtimes` | project | runtime is untracked + gitignored, no gitlink, no stale `.gitmodules` |
  | `systemd.sentinel` | host | intended: host `hermes-gateway.service` loaded and active, each role's profile served (`gateway_state.json` `served_profiles`) per its declared `service_state`, and no leftover `hermes-<agent>-gateway.service` unit file. At flume 1b75896 the Linux branch still checks the retired per-agent unit (the launchd branch already reads the one host gateway); read its per-agent findings as a stale rule, and do not run its remediation on Linux |
  | `hermes.runtime-singleton` | project | real desk dir, shared links, Skillex projection (a role that declares `skills:` is read against its own selection project: manifest matches the declaration, strict marker, no pending `skillex profile show` change, no legacy `<desk>/.agents/skills`), generated `config.yaml` + present `config.delta.yaml` + pinned memory bank |
  | `hermes.memory-writable` | project | each role's built-in `MEMORY.md` and `USER.md` accept a new entry: total size at or under `memory_char_limit` / `user_char_limit` and no single entry longer than it. Over that, Hermes refuses every save and only the agent's own transcript shows it. `flume remediate hermes.memory-writable` drops retired scaffold text, keeps everything the agent wrote, and saves the old file under `~/.local/state/hermes-memory-file/`; fleet-wide: `python3 templates/hermes-agent/scripts/hermes-memory-file.py check` |
  | `hermes.role-declaration` | project | `roles/<role>.md` deployment keys: `skills` resolves in the live Skillex catalog and is one expressible selection, `chain` routes exist in the gateway catalog, `department` and `reports_to` exist, no reporting cycle |
  | `hermes.fleet-config` | host | fleet base: `tts.provider: vox`, a `hooks:` block with all four events calling the canonical publisher `~/.agents/hooks/bb-hook --cli hermes --native <event>` (bloodbank `hooks.master.json`; `publish.py` is a legacy forwarder), `memory.provider` set, `memory` absent from `agent.disabled_toolsets`, `context_file_max_chars` large enough for every desk's SOUL.md and the repo's AGENTS.md (over the limit Hermes drops the middle; unset, a subagent gets 20,000 characters) |
  | `hermes.bloodbank-toolsets` | host | base `platform_toolsets.bloodbank` carries delegation, terminal, file, skills and `timeouts.tools.{sequential_call,concurrent_batch}` is ≥ 900 s (or 0); every routable PM's generated config does too; no routable non-PM employee has delegation, terminal or file |
  | `hermes.reply-observer` | host | every desk the gateway routes to loads `bloodbank-platform` and has its link at `<desk>/plugins/bloodbank-platform`; without it the gateway refuses every Bloodbank request to that desk (`final_answer_capture_unavailable_before_dispatch`). `flume remediate hermes.reply-observer` links the missing ones and never replaces what sits there instead; the gateway loads them at its next `hermes-gateway-restart`. Proves the link and config, not that the running gateway loaded them |
  | `hermes.gateway-routing` | host | ALL inference routes through the AutomaticAI gateway, in the base and every member's generated config (members that only inherit a broken base are folded into one count): `model.provider` is `automaticai`/`custom:automaticai` with an `automaticai/<account>/<model>` `model.default` and no non-gateway `model.base_url`; every auxiliary task (vision, web_extract, compression, skills_hub, approval, mcp, title_generation, memory_query_rewrite, tts_audio_tags, triage_specifier, kanban_decomposer, profile_describer, goal_judge, curator, monitor, background_review, moa_reference, moa_aggregator, kanban_estimator) is either pinned to the gateway or follows the main model (absent, `auto` or `main`) -- the owner's design, compliant only when `model.provider` is on the gateway AND `auxiliary.free_only: true` AND `auxiliary.discovery: false` (fork key, default true; without it a failed call falls through OpenRouter/Nous/direct-key discovery, which is how helpers reached direct Gemini, z.ai and Kimi), and the finding names the missing key; `auxiliary.discovery: false` is required even when every task is pinned (a pinned task re-walks discovery when its fallback hits a stale credential); every `auxiliary.<task>.fallback_chain` entry is a gateway route; `auxiliary.free_only: true` (no hidden paid OpenRouter lane); every enabled MoA preset's references and aggregator are gateway routes, read after Hermes' `load_config` deep-merges config.yaml over its built-in `moa.presets.default` (an absent `moa` block, a presets map without `default`, or the legacy flat shape all leave that stock openrouter/openai-codex preset enabled; only `moa.presets.default.enabled: false` or gateway slots in it turn it off; a slot with no provider is filled from the stock slot); of the auxiliary tasks only `title_generation` honors `enabled: false`; `fallback_providers`/`fallback_model` stay on the gateway; `providers.automaticai` with `key_env` and an explicit `extra_body.reasoning_effort`, `delegation.provider: automaticai` with a canonical route, no `delegation.base_url`/`api_key`, the key variable mapped to an `op://` reference |
  | `hermes.dotenv-no-op-refs` | host | neither `~/.hermes/.env` nor any profile `.env` that is its own file holds a literal `op://` value (names only are reported). Hermes reloads `.env` with `override=True` on every import while the DeLoSecrets source applies once, so the literal reference is sent as the key (401). `flume remediate hermes.dotenv-no-op-refs` deletes the lines already mapped to the identical reference in that config's `secrets.onepassword.env`; unmapped or conflicting ones need the operator to map them first |
  | `hermes.wake-word-session` | host | an enabled `wake_word` in the base or any member config sets `start_new_session: false`; otherwise every wake (false triggers too) calls `new_session(silent=True)`, which resets the model to `model.default` and silently undoes a `/model` switch |
  | `hermes.skillex-resync` | host | with at least one Skillex-only desk present, the trigger `skillex-hermes-resync.path` is installed, enabled and active (a path unit that tripped its trigger limit is `failed` and has stopped watching the catalog), the periodic fallback is the Candybar `skillex-hermes-resync` (`7,22,37,52 * * * *`, firing `skillex-hermes-resync.service`), `~/.local/state/skillex/hermes-resync.last.json` (schema 1) records a run that finished within 2 h, and that run left no desk `refused` or `error`. `skillex-hermes-resync.timer` is retired (Candybar took the schedule); its absence is correct. At flume 1b75896 the rule still lists the `.timer` among required units, so a "timer missing" finding is the stale rule, never a reason to reinstall the timer. The finding names `~/code/skillex/scripts/install-hermes-resync.sh install` for the units and the cutover for a refused desk. It passes quietly when no strict desk exists and is not auto-fixable (host install state: `flume remediate hermes.skillex-resync` is blocked with the same instructions) |
  | `hermes.delta-list-override` | host | no delta replaces a fleet-base list; the same model routes on the desk's own billing account count as kept |
  | `hermes.profile-wiring` | host | each role launcher (`agents/hermes/<title>/hermes`) sets `HERMES_HOME` to the named desk; no dead `HERMES_OAUTH_FILE`. The rule also reads a per-agent unit's `Environment=HERMES_HOME=` when a leftover file exists; that unit is drift whatever its env says. The one host unit runs with `HERMES_HOME=~/.hermes`, which is correct |
  | `hermes.registry-parity` | host | registry ↔ `role.yaml` ↔ `.project.json` agree; `bloodbank` block present; no legacy `consumer_unit`/`checkpoint_timer`/`gateway_unit` under `systemd` |
  | `hermes.launch-mode` | project | `.launch.yaml` `mode: launch` => enabled Candybar `<repo>-pm-launch-pass` plus an external-pinned Hermes job on the repo's pm desk; `live`/`steady`/absent => no enabled launch pass; any registry row with role `launch-director`, `paired-launch-director` or `em`, retired or not, is a finding (names `flume offboard <id> --apply` or the em-to-pm conversion). See "Launch mode" |
  | `hermes.retired-routing` | host | no row with a `retired` channel still has a `plane` board claim or enabled bloodbank, and no Plane board has two `plane.scope_default: true` rows. Not auto-fixable; each finding names `flume retire <id> --apply` |

  `hermes.fleet-config` is deliberately **not** auto-fixable: those are fleet-wide
  operator decisions and a wrong guess changes every agent at once. When you
  change a fleet invariant, add it to a rule in the same pass, or the next drift
  is silent again.
- Identity-memory bank is pinned per desk in `<profile>/hindsight/config.json`.
  Do NOT rely on `bank_id_template: agent-{profile}` alone — `{profile}` resolves
  through `Path.resolve()` + a lowercase id regex, and silently yields the literal
  `custom` for symlinked profile dirs or uppercase names, merging agents' private
  memory. Re-run `memory-pin` after any profile rename.
- The role launcher (`agents/hermes/<title>/hermes`) sets `HERMES_HOME` to the
  named desk path, not the raw runtime path. The one host unit,
  `hermes-gateway.service`, runs with `HERMES_HOME=~/.hermes` and scopes each turn
  to its profile; there is no per-agent unit whose env could be wired.
- Channel health is per profile and conditional, inside the one host gateway.
  Without a verified channel credential the profile's platform is deferred, never
  an enabling crash loop: the profile delta sets
  `platforms.telegram.enabled: false` and `platforms.slack.enabled: false` so a
  fleet-base enable cannot leak through, and only verified credential ownership
  may flip one true. Deferral is a delta pin plus `provisioning_status`; there is
  no per-agent unit to disable.
- The deferred state has four parts, and `flume review` passes it:
  `telegram.provisioning_status: deferred` in role.yaml AND in the registry row,
  `platforms.telegram.enabled: false` in the delta, and the host gateway not
  running that platform for the profile. A platform left running without a
  `verified` status is a finding, not health: `undeclared` when the row names no
  status (voxxy-pm), and a contract violation when it says `disabled`/`deferred`
  (deckard-pm). Give the
  role's `telegram:` block all three keys (`provisioning_status`, `bot_username`,
  `bot_id`). Before template 7c3b6b5 the channel writer appended any key the
  block lacked to the LAST block in role.yaml (tonnybox-pm got
  `service_state.provisioning_status`). `_lib.sh yaml_upsert_block_value` had
  the same DOTALL bug until template 0208c9e: `70-systemd.sh`'s reconcile
  migration appended `  explicit_opt_out: false` after the file's last line and
  left 33god-pm's role.yaml invalid YAML. After running 70 from a role dir whose
  scripts predate 0208c9e, re-parse role.yaml. The same migration flips an
  unmarked legacy `reconcile.enabled: false` to the operational default `true`
  (inert since the heartbeat retired, but it is a role.yaml diff you own).
- **Parking a bot is `flume channel offline`, not a hand edit.** Telegram caps how many bots
  are active, so tokens rotate; a rejected or rotated-out bot is OFFLINE, not broken. `flume
  channel offline <employee> --reason "..." --apply` keeps the `op://` reference in the delta,
  pins `platforms.telegram.enabled: false`, renders that ONE profile (registry flock, then the
  profile config lock; never an absorb) and records `telegram.provisioning_status: offline` with
  `offline_since`/`offline_reason` in the registry. The handbook lists `offline` among the
  deferred statuses, so `flume org`/`roster` show `[telegram offline]` and `flume review` reads
  it as parked, never a failure. Bring it back with `flume channel online <employee> --apply`
  (re-verifies the existing reference), or rotate: `--credential-ref op://<vault>/<item-uuid>/<field>`
  resolves the new token with `op` at apply time only, asks Telegram `getMe`, refuses a revoked
  token or a bot another profile owns, and records `bot_username`/`bot_id`. A gateway config
  re-scan only STARTS a newly enabled platform; it never stops a running one and skips a bot
  sitting in the reconnect queue. So the command cycles just that profile through the gateway's
  control socket (`unserve-profile` then `serve-profile` on `~/.hermes/gateway.sock`). When the
  socket does not answer, flume (at 1b75896) still falls back to a raw `systemctl --user reload
  hermes-gateway`, which drains every profile and breaks the restart rule. Pass `--no-reload`
  instead (it writes and says the gateway was not told), batch any other changes, and run
  `hermes-gateway-restart --reason "<why>"` once. `flume channel list` shows
  the live state and the active Telegram bot count. `infra-doctor` derives its channel
  expectations from the same registry status and delta pin: OFFLINE is informational, an online
  bot that is fatal with `telegram_auth_error` fails and names rotate-or-park.
- A PM channel that is down or parked is usually a dead bot, not a dead project. Test the
  vaulted token with getMe, feeding the URL on stdin
  (`printf 'url = "https://api.telegram.org/bot%s/getMe"\n' "$tok" | curl -s --config -`),
  and open `https://t.me/<handle>`. A 401, plus a t.me page with no bot title,
  means the bot was deleted. Only the operator can mint a new one (BotFather
  `/newbot`). Then run `bash .scripts/30-telegram.sh` (it prompts for the token
  and stages it in DeLoSecrets), followed by `70-systemd.sh` and `80-registry.sh`.
  When the operator already vaulted the new token, adopt it by reference instead
  of pasting it: `TELEGRAM_BOT_TOKEN_REF=op://DeLoSecrets/<item-uuid>/<field>
  TELEGRAM_ALLOWED_USERS=<operator id> bash .scripts/30-telegram.sh` (template
  65753ef+). It getMe-verifies and ownership-scans exactly like a pasted token and
  maps the operator's own reference; nothing new is staged. The fleet's PM
  allow-list is the operator's Telegram user id in `runtime/.env`
  `TELEGRAM_ALLOWED_USERS`. Retire a superseded vault item by renaming it
  `RETIRED <date> - <title> (bot <id> @<handle>, <why>)`, never by deleting it.
  Never re-enable the platform (`platforms.telegram.enabled` in the delta) against
  the dead token. tonnybox-pm was parked this way
  on 2026-08-27, and pjangler also listed it in `DEAD_AGENT_IDS` because its role
  pointed at a hard-deleted board while `.project.json` still named the live
  one (PJAN-136). Check the Plane DB before you call a project dead.
- Service proof uses a bounded stabilization window over `Result`,
  `ExecMainStatus`, and `NRestarts`; one `is-active` sample is not success.
- PM skills are **Skillex-only**. Global/project `.agents/skills.json` manifests
  and canonical `all-skills/` definitions own selection and bytes. Retired
  `canonical_skills_dir`, `symlinked_runtime_skills`, and `pm_external_skill_dirs`
  must not recreate a second skill core. Use `skillex profile show <name>
  --project <repo> --json`, then preview/apply `skillex profile sync <name>
  --project <repo> --skillex-only`. Require a real profile `skills/` root,
  bundled seeding opt-out, no local shadows, and no external discovery roots.
  Preserve legacy content outside active roots before cutover; ordinary sync
  refuses foreign entries rather than deleting or silently adopting them.
  Never rerun full step 10 on a live desk just to sync skills. Never author or
  install directly into generated roots; import/edit `all-skills/`, select in
  manifests/sets, then sync through Skillex. Verify actual Hermes source paths
  and a no-op second preview, not the native list's misleading `local` label.
  A role file's `skills:` loadout is part of this selection, never a second
  one: flume writes it as `<desk>/.skillex-selection/.agents/skills.json`
  (`sets`/`packs`, generated from the role) and runs `skillex profile sync
  <name> --project <desk>/.skillex-selection --skillex-only`, so the desk is the
  global selection plus exactly that loadout. flume never writes
  `skills.external_dirs`, `<desk>/.agents/skills` or a copied payload into a desk.
  A pack is exclusive (one per role, never with a set). Such a desk's project is the
  selection, so do not `profile sync` it against its repo, and read its state with
  `skillex profile show <name>` (the receipt records the project).
- **Catalog commits resync the desks by themselves.** A strict desk's Skillex
  receipt records the `all-skills` HEAD it was synced against, so every catalog
  commit leaves all of them `sync pending` (`skillex profile show` exit 6, one
  `write-receipt` change) and turns `hermes.runtime-singleton` red. The user unit
  `skillex-hermes-resync.path` (catalog HEAD moved) and the Candybar
  `skillex-hermes-resync` (`7,22,37,52 * * * *`, the periodic fallback) both fire
  `skillex-hermes-resync.service`, which runs
  `~/code/skillex/scripts/hermes-skillex-resync.py`: it strict-syncs each desk that
  is merely pending and re-checks it, so do not run per-desk syncs by hand after a
  commit; give it about 20 seconds. (`skillex-hermes-resync.timer` did the fallback
  from 2026-10-02 until Candybar took the schedule; it is retired, do not
  reinstall it.) `~/code/skillex/scripts/install-hermes-resync.sh
  status` shows the units and the last run. Evidence is
  `~/.local/state/skillex/hermes-resync.jsonl` (a `run` line per run, a `desk` line
  per desk that was synced, refused, errored or busy) and `hermes-resync.last.json`;
  `journalctl --user -u skillex-hermes-resync.service` has one summary line per run.
  A desk reported `refused` (skillex exit 3) holds foreign or unowned content (a
  local skill, a curator `.archive` or `.hub`, a non-empty `skills.external_dirs`, a
  marker that is not a regular file) and the resync never touches it. Never
  hand-edit a strict desk or delete the entry: run
  `~/code/skillex/scripts/hermes-skillex-cutover.py` (preview, then `--apply`),
  which quarantines the content under `~/.hermes/.skill-quarantine/<profile>/<stamp>/`,
  then run the resync again (`python3 ~/code/skillex/scripts/hermes-skillex-resync.py`;
  the Skillex repo has no mise wrapper for it). Contract:
  `~/code/skillex/docs/implementation/hermes-skillex-resync.md`.
  `flume audit --rules hermes.skillex-resync` is the guard on all of this: it fails
  when strict desks exist and the `.path` trigger is missing, disabled or failed, the last
  run is older than 2 h, or that run left a desk `refused` or `error`.
- `flume roster` / `record` / `review` / `audit` are aggregate claims. Verify their
  result against `.project.json`, the registry row, real profile files, the host
  gateway's `served_profiles` and `hermes-gateway.service` active/restart state before
  declaring success.
- Never store literal credentials in `~/.hermes/.env`. Keep nonsecret toggles
  there if needed; store credentials in DeLoSecrets and map them with
  `secrets.onepassword.env` `op://` references. See
  [references/pm-deployment.md](references/pm-deployment.md) for the migration
  and process-verification boundary. Every `op` on this host is the
  `~/.local/bin/op` wrapper (generated by zshyzsh `op-token-sync`): it caches
  `read`, `item get`, `inject` and `run` in Redis (fresh 24h, stale value served
  when DeLoSecrets errors or rate-limits, falls through to the real op when Redis
  is down). `op-cache stats|flush <ref>|disable`; `OP_CACHE=off op ...` bypasses
  one call, which is the only honest way to test that DeLoSecrets itself answers.
- A clean working tree or rewritten branch tip does not prove a leaked secret is
  gone. Eradication must cover live text/database/cache state, the Git index and
  reachable refs, local reflogs/unreachable objects, and fetched remote-reachable
  history without printing the value. Rotation, retirement, and private-remote
  history rewriting each require explicit authorization; see
  [references/secret-migration.md](references/secret-migration.md).
- Bloodbank lifecycle events emitted by hooks are 4-token types
  (`bloodbank.<domain>.<entity>.<action>`, e.g. `bloodbank.agent.invocation.started`)
  published on 5-token subjects (`bloodbank.evt.agent.invocation.started`). There is
  no version token in the name — the only version left is the schema revision in
  `dataschema` / `schemaref` (§13 of `bloodbank/docs/event-naming.md`).
- Bloodbank hook install is owned by Bloodbank's fan-out
  (`~/code/33GOD/bloodbank/services/agent-hooks/sync.py --install`). Generated
  Hermes configs should call the hook-hub client
  `~/.agents/hooks/bb-hook --cli hermes --native <event>` (the legacy
  `bloodbank/publish.py` only forwards to the hub), not a Hermes-local publisher.
- Before a live command proof, audit the current target's Bloodbank registry
  eligibility. Never enable a target merely to make a smoke test pass; command
  dispatch invokes a real agent and requires explicit operational authority.

## What a PM can do on an unattended Bloodbank turn

Every command sent to a PM over Bloodbank (grooming, delegation, anything) runs
as a turn on the `bloodbank` platform. The toolsets that turn gets come from
`platform_toolsets.bloodbank` in the **target desk's generated `config.yaml`**
(the gateway scopes each turn to the target profile, not to
`fleet-bloodbank-gateway`).

- **No list means no native tools, and nothing errors.** The bloodbank plugin
  registers no toolset and PM desks do not enable it, so Hermes falls back to a
  nonexistent `hermes-bloodbank` composite: MCP tools only. Grooming still works
  (Plane MCP), so the fleet looked healthy while no PM could `delegate_task`,
  read a file or run a command. Found on FLUME-25 (2026-09-29), fixed under
  FLUME-26. Verify with Hermes' own resolver, not by reading YAML: run
  `hermes_cli.tools_config._get_platform_tools(cfg, "bloodbank")` under the
  target `HERMES_HOME`.
- **Canonical list (fleet base, `~/.hermes/config.yaml`):** `delegation, skills,
  todo, session_search, terminal, file, web`. Deliberately absent: `clarify` (no
  human is present), `cronjob`, `kanban`, `code_execution`, `browser`.
  `hermes.bloodbank-toolsets` asserts it.
- **The tool deadline must outlast a delegation.** Hermes cuts every tool call at
  `timeouts.tools.sequential_call` / `concurrent_batch` (stock **420 s**, `0`
  disables, no per-tool key). A PM blocks inside `delegate_task` until its worker
  returns, so a real worker outlasts 420 s: the call errors with `timed out after
  420.0s`, **the worker keeps running detached**, and the PM, finding it still
  alive, claims the ticket In Progress and ends its turn. `invocation.completed`
  then fires while the work continues and nothing is left holding the lease. The
  fleet base sets both to `1800` (= `agent.gateway_timeout`). It is generic, not
  per tool, so it applies to every platform. A trivial worker finishes under 420 s
  and hides the bug: prove dispatch with a worker that takes longer than seven
  minutes.
- **Delegation is synchronous here.** The adapter declares
  `supports_async_delivery = False`, so `delegate_task` runs inline: the PM's
  turn blocks until the worker returns and `invocation.completed` fires when the
  work is done. A worker gets the PM turn's toolsets minus `delegation`,
  `clarify`, `memory`, `send_message`, `cronjob` and `kanban`, so `terminal` and
  `file` are on the PM's list **for its workers**. A worker can never exceed the
  PM turn's own power.
- **Routable non-PM employees stay restricted.** A reporter or legal assistant
  that is routable over Bloodbank has always had no native tools. Pin
  that in its `config.delta.yaml` with
  `x-pjangler-merge: list_patches: platform_toolsets.bloodbank: remove: [...]`.
  Do **not** write `platform_toolsets.bloodbank: []` in a delta: it works, but it
  is exactly the list override `hermes.delta-list-override` reports.
- **Rolling it out.** Edit the base, then `hermes-profile-config.py render
  --profile <name>` per desk, or `render --all`: a desk without a
  `config.delta.yaml`, or with edits its delta does not hold, is left as it is and
  named. If you script the loop in zsh,
  iterate with `while IFS= read -r p`, not `for p in $VAR`: zsh does not
  word-split, the whole list becomes one argument, and a `grep` on the error text
  can look like success. Verify with `hermes-profile-config.py check`, not with
  the renderer's own output line.
- **Sessions are per ticket, so a config change reaches a ticket only when its
  session rotates.** A ticket's grooming and delegation turns share one session
  (`agent:<pm>:bloodbank:dm:bloodbank:<thread>`), and it keeps the tool schema it
  was created with until `session_reset` (04:00 local or 24 h idle). A ticket
  groomed before the fix cannot delegate after it, and looks exactly like the
  bug. Prove a fix on a **fresh ticket**.
- **Proving dispatch end to end.** File a ticket whose worker task has an answer
  you compute yourself (e.g. `sha256sum` of a file and `wc -l` of another, read
  only), move it to Todo, and read the PM's session from
  `~/.hermes/profiles/fleet-bloodbank-gateway/state.db` (`sessions.title`,
  `messages.tool_name`): expect a `delegate_task` call, a worker result matching
  your numbers, a clean checkout, and a comment on the ticket. An `invocation.completed`
  event alone proves nothing about the work.
- **Known gaps.** Nothing structural stops a delegation turn from claiming a
  ticket In Progress without a worker (the prompt's rule is prose only).
  `max_inflight: 4` is a fleet-wide cap and a worker holds a slot for its whole
  run. `agent.gateway_timeout: 1800` caps one turn at 30 minutes, so a delegation
  that needs longer is cut regardless of the tool deadline.
- **Workers go through the AutomaticAI gateway, not a direct provider.** Policy: all
  agent inference uses `api.automaticai.io` (the `client-portal` hub, with its
  consumer-migration sub-skill for moving a worker onto it). Workers used to run on
  `deepseek/deepseek-v4-flash` via paid OpenRouter (median 41 s per call, max 319 s:
  a reconcile-sized task took ~36 min and outlived its PM's turn). The fleet base now
  has a **named provider**, `providers.automaticai` (`api: https://api.automaticai.io/v1`,
  `key_env: AUTOMATICAI_GATEWAY_KEY`, `extra_body: {reasoning_effort: high}`), and
  `delegation.provider: automaticai`, `delegation.model: automaticai/auto/subagent`
  with `base_url` and `api_key` left EMPTY. The same task takes ~4 min.
  `hermes.gateway-routing` asserts all of it -- and, since 2026-09-30, every OTHER
  inference path too: the main `model`, every `auxiliary.<task>` (absent = `auto`,
  compliant behind a gateway main with `auxiliary.free_only: true` and
  `auxiliary.discovery: false`), enabled MoA presets and the fallback chain.
  Why it is built this way, and what each
  wrong turn does:
  - **Named provider + `key_env`, never `base_url` + `${VAR}`.** `key_env` resolves
    through Hermes' per-turn, per-profile secret scope, so under the multiplexed
    Bloodbank gateway each desk's OWN key is used. A `${VAR}` in a config value reads
    plain `os.environ`, which never holds a desk's own key there, and stays a literal
    `${...}` string when unset. And with `delegation.base_url` set and no `api_key`,
    Hermes has the child **inherit the PARENT's key**: a desk's direct Kimi key would
    be sent to the gateway.
  - **Effort must ride on the provider.** Hermes sends `reasoning_effort` only when
    the child's provider is literally `custom`, but a delegated child is handed the
    configured NAME, so `delegation.reasoning_effort` never reaches the gateway and the
    route default applies (`kimi-2.8` = `max`, which spent a whole 600-token budget
    thinking). `extra_body` on the provider entry is merged into every request and does
    arrive. It applies to any agent using that provider.
  - **One gateway key per desk: `flume gateway-key`.** The base maps
    `secrets.onepassword.env.AUTOMATICAI_GATEWAY_KEY` to the SHARED consumer `hermes`; a
    desk that maps nothing inherits it, and the gateway then cannot tell its spend from
    any other desk's (consumer budgets, the ledger, revocation). Every desk owns
    `op://.../hermes-<profile>` in its `config.delta.yaml` instead:
    - `flume gateway-key status [desk...]`: which consumer each desk runs (own | shared |
      none | unreadable); exits 1 while any desk lacks its own key.
    - `flume gateway-key create <desk...> | --shared [--apply] [--restart]`: mint or
      confirm `hermes-<profile>`, map it, re-render. A desk on the shared consumer is
      moved; any other mapping refuses. `flume hire`, `flume onboard`, `flume rehire` and
      specialist hires run exactly this, so a new employee has its own key by default.
    - `flume gateway-key set <desk> --consumer <name> [--apply]`: map an existing consumer.
    - `flume gateway-key rotate <desk...> [--apply] [--no-restart]`: new key saved, old one
      revoked, host gateway restarted once (the old key stops working at once).
    Preview unless `--apply`. The engine is `scripts/gateway-member-tokens.py` (profile
    lock, leaf-only delta edit, render, vault read-back); call it through flume.
  - **Which auto the fleet runs on: `flume gateway strategy`.** The gateway serves plain
    `automaticai/auto[/role]` and named routing strategies `automaticai/<name>/auto[/role]`
    (`metered`: DeepSeek direct, the capped OpenRouter key and Radium, for when the Claude and
    OpenAI plans are spent; client-portal `gateway/ops/AUTO-ROUTER.md` "Routing strategies").
    `flume gateway strategy use metered --apply` grants the strategy to every desk consumer
    (`tokies strategy grant`, additive) BEFORE writing anything, then moves every auto-family
    value in the fleet base and the deltas onto it in place (comments kept; the picker list
    `providers.automaticai.models` only gains the strategy's five names) and re-renders every
    desk under its lock. `use auto --apply` goes back. `--desk P` is a canary: only that
    desk's delta gains the overrides (`use auto --desk P` removes them). `show` lists what
    each desk runs. No restart: the chain is read per routed profile on agent create. The
    front door for everything else about strategies is `tokies strategy` (its
    `use NAME --surface all` switches Claude Code and this fleet together). Engine:
    `scripts/gateway-strategy.py`; `hermes.gateway-routing` accepts auto-family and strategy
    names in the picker list, and `api-direct.automaticai.io` as the same gateway.
  - **Restart to pick up a new key.** Secrets are applied at process start (`DeLoSecrets:
    applied N secrets` in `logs/gateway.systemd.log`; `/proc/<pid>/environ` will not
    show it). The host gateway hydrates each profile's secrets once per process, for
    the Bloodbank lane and the chat adapters alike, so a token changed in a delta
    takes effect only after a host restart. Batch the delta edits, then run ONE
    `hermes-gateway-restart --reason "<why>"`: it picks up the new keys for every
    profile. No desk owns a gateway of its own to restart.
  - **The gateway's login is the bottleneck for minting tokens.** `gateway-tokens.py`
    logs in as `delo-relay` on every call and never logs out, which hits three limits:
    a fixed-window login limiter (429, roughly 20 per 20 minutes, so 26 mints span two
    or three windows: the script waits them out), a cap of **50 active sessions** (409
    `AUTH_SESSION_LIMIT`; sessions live 30 days and each call leaks one), and a token
    name limit (`aai:<consumer>:<19 digits>` over 50 characters is refused with "gateway
    refused operation", so a consumer name may not exceed 26 characters; the script
    shortens long profile names with a hash). When the cap is hit, revoke the idle leaked
    sessions with exactly what the application writes: `update user_sessions set
    status='revoked', revoked_at=<now>, revoked_reason='gateway_ops_leaked_session'` for
    `delo-relay`, active and idle for ten minutes or more, in one transaction (the API only
    lets a user revoke their own sessions, and the admin paths reset passwords or demote).
    API-key traffic does not depend on login sessions and is unaffected. Do it after a
    mint batch, not during one.
  - **Prove it from the gateway ledger, not the config:**
    `docker exec newapi-postgres psql -U newapi -d newapi`, table `logs`,
    `token_name like 'aai:hermes-<profile>:%'`; `other::json` carries
    `automaticai_account`, `upstream_model_name`, `automaticai_requested_effort` and
    `automaticai_effort_defaulted`. Expect `kimi-personal`, `kimi-for-coding`, `high`,
    `defaulted=false`, quota 0 (subscription), and the member's own consumer name.
  - **The primary model and the fallback chain go through the gateway too (2026-09-30).**
    One ordered list: `model:` is entry 1 (`provider: automaticai`), `fallback_providers`
    the rest. **No named models (owner, 2026-10-28/29):** the chain is `automaticai/auto` ->
    `automaticai/auto/subagent` -> `automaticai/auto/fast`, and `auxiliary.vision`,
    `auxiliary.tts_persona` and the MoA slots are auto aliases too. The router walks past an
    exhausted route within a tier; each Hermes fallback is a different tier (own candidate
    pool), and `fast` ends on free routes. Only the `/model` picker list
    (`providers.automaticai.models`) still names routes. Never fix an outage by pinning a
    named model: fix the tier chain in the gateway. Historical facts that shaped it:
    - **Kimi's weekly limit exhausts all three Kimi routes at once** (HTTP 403, one
      `kimi-personal` account; recurring since 09-09) and every PM primary was direct
      Kimi, so every Bloodbank turn failed. Until then the fleet had NO working
      fallback (`openai-codex` was `relogin_required`, no OpenRouter key reached the
      gateway process), which is why it never fired.
    - **Hermes calls a 403 "non-retryable" but still tries the fallback.** Proved live:
      primary `kimi-2.8` 403, then `Fallback activated: kimi-2.8 -> glm-5.3` in
      `agent.log`, and both rows in the gateway ledger under the desk's own consumer.
      To prove a change, force one desk's primary onto a route that is 403 right now.
    - **The fallback chain is read per routed profile.** In the host gateway,
      `_refresh_fallback_model` (`gateway/run_config_loaders.py`, hermes-agent
      819517fbac+) reads the ACTIVE gateway home: the routed profile's home under
      multiplexing, else the launch home `~/.hermes`. It re-reads that `config.yaml` on
      each agent create/reuse and keeps one last-known-good chain per home, so a base
      chain change reaches desks after `render` with no restart, and a per-desk chain
      override in a delta applies to that desk's turns. (Until that fork change the chain
      came from the process-level home, which is why older notes said to re-render
      `fleet-bloodbank-gateway`.) The primary `model:` is read per target desk too. Prove
      a per-desk chain live, by forcing that desk's primary onto a route that is 403
      right now, before you rely on it.
    - **Effort differs by path.** Provider `extra_body.reasoning_effort` is not sent on
      the fallback path (ledger `automaticai_effort_defaulted=true`: the route default
      applies, `glm-5.3` = max), and `agent.reasoning_effort: max` in the base applies to
      every main agent, so a PM on `sol-6.1` thinks at max.
    - **Every route must exist in the gateway catalog** (`ops/routes.json`); an unknown name
      answers 400 and, in a fallback, stays silent until the fallback is needed.
  Still direct: `auxiliary.*` tasks, MoA, and any desk whose delta pins its own primary
  (`james-brennan-pm`: `openai-codex`). Measure worker speed as `assistant`-to-`assistant` gaps in the worker's session
  (`sessions.parent_session_id` = the PM's session) before promising a task will finish.

## Named agents (posts vs. people)

A role directory is a **post**: `agent_id`/`profile` (`33god-pm`) key the
profile/desk, the registry row, Bloodbank `target_agent_id` and gitlinks. A **named agent** is a person-like identity holding a post; its name,
personal Hindsight bank and chat bot travel with it if it changes posts, while
the repo, board and project memory stay with the post. The first one is
**Grolf** (`grolf`, @Gr0lfBot), holding `33god-pm` since 2026-09-23.

- **Source:** role.yaml `identity: {name, write_bank, recall_banks}` plus the
  top-level `display_name` (`Grolf`). `write_bank` is always `agent-<name>`; the
  name may never equal the post id, because `agent-<post>` is the compatibility
  bank the NEXT unnamed holder of that post inherits (a personal bank named for
  a post would hand that holder this agent's private memory). The template's
  `.scripts/lib/role-identity.py` and flume's `readRoleIdentity()` enforce the
  same rules; `named-agent-regressions` cross-checks them.
- **Projection:** `80-registry.sh` and `flume remediate hermes.registry-parity`
  write `agents.<id>.identity` + `hindsight.{write_bank, recall_banks}`; a role
  that drops the block drops them. The audit flags either direction of drift,
  and an invalid block is a non-fixable blocker that writes nothing.
- **Memory pin:** `10-hermes-profile.sh` reads role.yaml first (it runs before
  step 80) and pins `hindsight/config.json` to the write bank. On a LIVE desk do
  not run step 10 (it deletes `gateway.pid`/`state.db` links); pin directly:
  `python3 ~/code/33GOD/hermes-agent-template/scripts/hermes-profile-config.py
  memory-pin --profile <post> --bank-id agent-<name>`.
- **History:** the provider auto-recalls ONE bank. Memory from before the name
  stays where it was written (`agent-33god-pm`, `workspace-grolf`); list those
  in `recall_banks` and the composed SOUL tells the agent to recall them
  explicitly. To carry the OLD bank's missions over, seed the new bank with
  `hindsight bank create` + `hindsight bank import-template <new> <export of
  the old>` BEFORE its first session; otherwise the identity template below
  lands first. A `memory
  retain` that answers 403 is Hindsight's extraction LLM (OpenRouter behind
  `hindsight-litellm`) over its key/budget limit, not a permission problem:
  `hindsight operation list <bank>` shows the real error, and a failed retain
  stores nothing. Always pass `--doc-id`: two CLI retains in the same second
  share one auto document id and the second replaces the first.
- **Identity bank template (automatic, 2026-09-26+).** Hire step 10 runs
  `hermes-profile-config.py memory-template --profile <p>`, which records
  config.toml `[hindsight] agent_bank_template`
  (`~/docker/stacks/ai/hindsight/templates/delonet-agent-identity.json`) as
  `bank_template` in `<desk>/hindsight/config.json`, leaving `bank_id` alone.
  The Hermes Hindsight provider (fork `adc4cd4059`+) GETs the bank's config
  overrides once per process and imports that manifest only when the bank has
  no retain/reflect/observations mission. It never overwrites a mission, so a
  hand-imported or ad-hoc mission wins. Look for `Hindsight bank <b> had no
  mission: imported bank template` in the agent log. Backfill a desk with the
  same command. Never use `memory-pin --all` for this: without `--bank-id` it
  rewrites every `bank_id` to `agent-<profile>` and breaks named or renamed
  pins (agent-grolf, agent-drumjangler-pm). Each import queues four
  mental-model refreshes plus a daily cron each, charged to the Hindsight
  OpenRouter key's $5/day cap. Customer-facing agents (dumply,
  intelliforia-voice-agent) do not carry it.
- **SOUL:** `flume remediate hermes.pm-scaffold <repo>` composes a named soul
  (addressed by name, Name row, personal bank, recall list). Unnamed posts
  compose byte-identically, so naming one agent drifts no other soul.
- **Never rename the post** to name an agent: routing, the profile dir, the
  registry row and flume's correlation all hang off `agent_id`.
- **Portable specialists (Penny, Marge, Joe...) get their recall from the
  projection, not from SOUL prose.** The Hindsight plugin reads ONLY
  `<profile>/hindsight/config.json`. `flume onboard --employee <id>` (and the
  self-heal inside `flume launch`) writes there: `recall_sync: true` (turn 1 of a
  new session and every oneshot recall; the default async prefetch gives them
  nothing), `recall_additional_banks` (declared `memory.recall_banks` plus each
  workspace bank, recall-only, exact case, never the personal bank),
  `recall_max_tokens` (4096 shared across the banks; the plugin spends it per
  bank per recall) and `bank_mission` (`memory.bank_mission`, else derived from the
  charter). `agent.yaml` `workspaces: [{path, bank?, note?}]` declares working
  roots: the SOUL's "Where your work lives" lists them (and the desk) as absolute
  paths because an interactive session starts in `$HOME`; `~/` expands on the
  rendering host. `domains: [<domain id>]` adds the home and linked projects of every
  registered domain the specialist runs (`pj domain show <id>`) after the
  hand-written entries, each with its repo's bank, up to 12 workspaces and 7 recall
  banks. They are read from the project registry on every onboard and launch and never
  written into `agent.yaml`, so `pj domain link` is the only edit a new project needs;
  a domain that names another specialist warns and adds nothing. Bank ids are case-sensitive (`33GOD`, `HeyMa`, `DeLoDocs`);
  hire, onboard, audit and launch compare every recall and workspace bank to the
  live bank list and print `flume: WARNING <id>: recall bank "x" does not exist`
  (with a did-you-mean) instead of rendering a dead bank silently. Tests inject
  the list with `FLUME_HINDSIGHT_BANK_LIST_FILE` or switch the check off with
  `FLUME_HINDSIGHT_BANK_CHECK=off`. Repo posts (`role.yaml`) still render through
  `hermes-profile-config.py` and do not get this yet. Choosing a project bank per
  session via Jev is FLUME-137.

## Voice / TTS defaults

Hermes uses the self-hosted Voxxy service at `https://vox.delo.sh` for TTS. A
desk's voice is controlled by `tts.vox.voice` (and the fallback `tts.voice`).

> **`tts.provider` MUST be `vox`, never `voxxy`.** Voxxy is the *service* (with
> swappable server-side engines: voxcpm, vibevoice, elevenlabs); the Hermes
> plugin's registry key is `vox` (`provider.name == "vox"`, plugin key
> `tts/vox`). `voxxy` matches no registered provider, so Hermes silently falls
> back to a built-in — ElevenLabs when `ELEVENLABS_API_KEY` is set, otherwise
> Edge — and you hear a stranger's voice with no error. **This has regressed
> twice** (canon: `voxxy/docs/plans/hermes-voxxy-tts-plugin.md`);
> `flume audit --rules hermes.fleet-config` now fails a base that sets anything
> else. Diagnose by asking the service which engine answered, which isolates
> Hermes from Voxxy:
>
> ```bash
> curl -s -D- -o/dev/null -X POST https://vox.delo.sh/synthesize-url \
>   -H 'Content-Type: application/json' \
>   -d '{"text":"probe","voice":"carlin"}' | grep -i x-vox-engine
> ```
>
> `x-vox-engine: voxcpm` means Voxxy is healthy and the fault is Hermes-side
> (wrong provider key). The host gateway caches config per session and process:
> after changing it, `/reset` the session, cycle just that profile on the control
> socket (`unserve-profile` then `serve-profile` on `~/.hermes/gateway.sock`), or batch
> the change with others and run ONE `hermes-gateway-restart --reason "tts voice
> change"`. Never a raw `systemctl` restart, and there is no per-agent unit to restart.

To change the default voice instantly, run the bundled script with the voice slug:

```bash
scripts/set_voice.sh carlin
```

See [references/voice-management.md](references/voice-management.md) for the full
workflow, manual fallback, and common pitfalls.

## Out of Scope

- **Project bootstrap / repo-local agent requests** → `33god-projects`.
- **Plane ticket lifecycle** → `project-lifecycle`.
- **Bloodbank event schemas or naming contract** → `bloodbank-integration`.
- **Generic SSOT config fan-out engine mechanics** → `agent-config-fanout`.
- **Launch-mode ticket triage (Todo = launch-critical only, cut line, readout)** → `project-lifecycle`; the pass cost recipe → `interval-driver`.
