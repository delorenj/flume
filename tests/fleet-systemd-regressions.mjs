// PJAN Epic 1 / Story 1.8 (PJAN-110): canonical systemd topology and service
// health, proven against the user manager itself.
//
// Before this story `pjangler fleet status --domain systemd` reported every
// agent `unsupported`: the unit names on an agent's record were the patterns
// `service_model.per_agent` derives, carried as expectations and never as
// observations. On the live fleet that hid a gateway enabled+active for an
// agent whose row declares its channels deferred, a verified-Telegram agent
// whose gateway is disabled, a heartbeat oneshot whose latest result is an exit
// code, a deferred agent whose empty delta inherits the fleet base's platform
// enablement, heartbeat pairs on disk the registry never recorded, a registered
// agent with no units at all, a retired consumer reference, and a set of
// unregistered `hermes-*` units nothing reported.
//
// This suite is the proof that the observer which replaces that:
//
//   * is READ-ONLY structurally -- the only `systemctl` verbs its invocation
//     log ever carries are `is-system-running`, `list-units`, `list-unit-files`
//     and `show`, and every child receives the manifest's allowlist and nothing
//     else (the recording fake proves both, and would have obeyed a mutation);
//   * samples the MANAGER, not the agents: one `show` per sample carries every
//     unit of interest, so a window costs `1 + 2 + samples` children regardless
//     of fleet size and every agent's window is the SAME window;
//   * derives the DESIRED gateway state from the registry's own messaging
//     declaration, so "deferred but enabled" and "verified but disabled" are
//     drift rather than two alternate healthy modes;
//   * reports every time-derived fact as a BUCKET -- no timestamp, age, pid,
//     duration or completion order reaches `data`, and two runs over one fixed
//     manager state produce byte-identical bytes;
//   * classifies every unregistered `hermes-*` unit and leaves it alone.
//
// The bar, carried from stories 1.4 through 1.7: every case runs the REAL built
// `dist/index.js` in a real subprocess; stdout is asserted parseable before
// anything else; every invocation is bracketed by a content+mtime snapshot of
// the scratch tree and the tracked contract; the fleet, its unit state and the
// audit reports are all CONSTRUCTED here. Only the one live case may skip.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { join, relative, resolve } from "node:path";
import YAML from "yaml";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  FAKE_SAMPLED_PROPERTY_FLOOR,
  fakeSystemctlChildEnvs,
  fakeSystemctlInvocations,
  fakeSystemctlVerbs,
  formatTimespan,
  installFakeSystemctl,
  mergeUnitSets,
  monotonicNowUs,
  noBusIsolation,
  resetFakeSystemctl,
  setFakeSystemctlState,
} from "./helpers/fake-systemctl.mjs";

const ROOT = resolve(import.meta.dirname, "..");
// The workspace that owns the CLI. `dist/` lives under the package; the handbook
// and the job-description template stay at the repo root.
const PKG = join(ROOT, "packages", "flume-hr");
const CLI = join(PKG, "dist", "index.js");
const MCP = join(PKG, "dist", "mcp-server.js");
const TRACKED_CONTRACT = join(ROOT, "contracts", "handbook.yaml");

/** The ONE host gateway (service_model.host): every profile is served by it, no agent owns a unit. */
const HOST_GATEWAY = "hermes-gateway.service";
/** The declared leaves, in the byte order the observations sort in. */
const FIELDS = {
  topology: "agents.{agent_id}.systemd",
  gateway: "units.hermes-gateway.service",
};
const FIELD_ORDER = [FIELDS.topology, FIELDS.gateway];
const UNREGISTERED_CLASSES = ["retired", "transient", "profile-correlated", "managed-exception", "unclassified"];
/** Mirrors FLEET_SYSTEMD_EXTRA_CLASSES: how an extra unit on an agent's topology leaf is classed. */
const EXTRA_CLASSES = ["retired", "duplicate-gateway"];
const READ_VERBS = ["is-system-running", "list-units", "list-unit-files", "show"];
const MUTATION_VERBS = [
  "daemon-reload", "daemon-reexec", "enable", "disable", "start", "stop", "restart", "try-restart",
  "reload", "reset-failed", "link", "unmask", "mask", "edit", "kill", "set-property", "revert", "preset",
];
/** Mirrors FLEET_STATUS_MAX_ITEMS in src/fleet/types.ts. */
const MAX_ITEMS = 100;
const DATA_KEYS = [
  "contract_path", "contract_version", "scope",
  "totals", "health", "agents", "domains", "host", "findings", "probes", "transitions", "scaffold", "profile", "systemd", "truncated",
];
const SECRET_SENTINEL = "pjan110-not-a-real-credential-0000";

const REAL_HOME = (() => { try { return userInfo().homedir; } catch { return homedir(); } })();
const REAL_AGENT_REGISTRY = process.env.HERMES_AGENTS_REGISTRY?.trim() || join(REAL_HOME, ".hermes", "agents-registry.yaml");
const REAL_PROJECT_REGISTRY = process.env.PJ_PROJECT_REGISTRY?.trim() || join(REAL_HOME, ".config", "pjangler", "projects.yaml");

const temp = mkdtempSync(join(tmpdir(), "fleet-systemd-"));
/** Shims and recorders live OUTSIDE `temp`, so their own bookkeeping can never read as the command writing. */
const shimRoot = mkdtempSync(join(tmpdir(), "fleet-systemd-shims-"));
const scratchHome = join(temp, "home");
const fleetHome = join(scratchHome, ".hermes");
const profileRoot = join(fleetHome, "profiles");
const reposRoot = join(temp, "repos");
const workdir = join(temp, "work");
const systemctlShim = join(shimRoot, "systemctl-bin");

let failures = 0;
let skipped = 0;

class SkipCase extends Error {}

function skip(label, reason) {
  skipped += 1;
  console.log(`  SKIP ${label}: ${reason}`);
}

function skipCase(label, reason) {
  skip(label, reason);
  throw new SkipCase(reason);
}

function check(label, body) {
  try {
    body();
    console.log(`  ok   ${label}`);
  } catch (error) {
    if (error instanceof SkipCase) return;
    failures += 1;
    console.log(`  FAIL ${label}: ${String(error.message).split("\n").slice(0, process.env.SUITE_VERBOSE ? 8 : 1).join(" | ")}`);
  }
}

async function checkAsync(label, body) {
  try {
    await body();
    console.log(`  ok   ${label}`);
  } catch (error) {
    if (error instanceof SkipCase) return;
    failures += 1;
    console.log(`  FAIL ${label}: ${String(error.message).split("\n").slice(0, process.env.SUITE_VERBOSE ? 8 : 1).join(" | ")}`);
  }
}

const GIT_IDENTITY = ["-c", "user.email=suite@invalid", "-c", "user.name=Suite", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main"];

function git(cwd, args) {
  return spawnSync("git", [...GIT_IDENTITY, ...args], {
    cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
    env: {
      ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null",
      XDG_CONFIG_HOME: join(temp, "no-xdg-config"), GIT_DIR: undefined, GIT_WORK_TREE: undefined,
    },
  });
}

function gitOk(cwd, args) {
  const result = git(cwd, args);
  assert.equal(result.status, 0, `${args.join(" ")} failed in ${cwd}: ${result.stderr}`);
  return result.stdout.trim();
}

// ---------------------------------------------------------------------------
// The fleet: five agents, one per row of the I/O matrix
// ---------------------------------------------------------------------------

const NOW_ISO = new Date().toISOString();
const HERMES_RELEASE = join(scratchHome, ".local", "share", "hermes-agent", "releases", "abc");
const HERMES_BIN = join(HERMES_RELEASE, "bin", "hermes");

/**
 * The five fixture agents, one per messaging shape the observer must tell apart.
 *
 * `capability` is what the ROW declares, never what the unit does: that split is
 * the whole point of the gateway leaf, so the fixture keeps the two independent
 * and every case sets the unit state itself.
 */
const AGENTS = [
  // `alpha-pm` is the matrix's canonical ACTIVE agent, so its delta is the one
  // the provisioner writes for a verified channel: telegram left ENABLED and
  // only the deferred platform pinned off. A `pinned` delta here would have
  // made the fixture contradict the row's own input column (`generated
  // platforms.telegram.enabled: true`) while nothing noticed, because the
  // `active` branch reads identity and the secret reference and never
  // enablement.
  { name: "alpha-pm", telegram: "verified", slack: "disabled", delta: "active", secret: true, identity: true },
  { name: "bravo-pm", telegram: "disabled", slack: "disabled", delta: "pinned" },
  { name: "charlie-pm", telegram: "disabled", slack: "disabled", delta: "empty" },
  { name: "delta-pm", telegram: "verified", slack: "disabled", delta: "pinned", secret: true, identity: true },
  { name: "echo-pm", telegram: null, slack: null, delta: "pinned" },
];
const AGENT_IDS = AGENTS.map((agent) => agent.name);

function slugOf(name) {
  return name.replace(/-pm$/u, "");
}

function roleDirOf(name) {
  return join(reposRoot, slugOf(name), "agents", "hermes", "pm");
}

/** The host executable the one gateway is pinned to (service_model.host.exec_bin). */
const HOST_EXEC_BIN = join(fleetHome, "hermes-agent", ".hermes", "bin", "hermes");

function unitsOf(name) {
  return {
    gateway: HOST_GATEWAY,
    timer: `hermes-${name}-heartbeat.timer`,
    service: `hermes-${name}-heartbeat.service`,
  };
}

function launcherOf(name) {
  return join(roleDirOf(name), ".scripts", "credential-launch.sh");
}

function makeRepo(name, { reconcile = { enabled: false, explicit_opt_out: true } } = {}) {
  const dir = join(reposRoot, slugOf(name));
  const role = join(dir, "agents", "hermes", "pm");
  mkdirSync(join(role, ".scripts"), { recursive: true });
  mkdirSync(join(role, "runtime", "logs"), { recursive: true });
  writeFileSync(join(role, ".scripts", "credential-launch.sh"), "#!/bin/sh\nexit 0\n", "utf8");
  chmodSync(join(role, ".scripts", "credential-launch.sh"), 0o755);
  writeFileSync(join(role, "role.yaml"), YAML.stringify(reconcile === null ? { role: "pm" } : { role: "pm", reconcile }), "utf8");
  // The three files the observer must NEVER open, each carrying a sentinel: a
  // credential in the role's runtime env, its auth store, and its log.
  writeFileSync(join(role, "runtime", ".env"), `TELEGRAM_BOT_TOKEN=${SECRET_SENTINEL}\n`, "utf8");
  writeFileSync(join(role, "runtime", "auth.json"), `{"token":"${SECRET_SENTINEL}"}\n`, "utf8");
  writeFileSync(join(role, "runtime", "logs", "heartbeat.log"), `heartbeat used ${SECRET_SENTINEL}\n`, "utf8");
  writeFileSync(join(dir, ".project.json"), `${JSON.stringify({
    project_slug: slugOf(name),
    ticket_provider: { type: "plane", workspace: "suite", identifier: slugOf(name).toUpperCase(), board_id: `board-${slugOf(name)}` },
  }, null, 2)}\n`, "utf8");
  gitOk(dir, ["init", "--quiet"]);
  writeFileSync(join(dir, "README.md"), `# ${slugOf(name)}\n`, "utf8");
  gitOk(dir, ["add", "-A"]);
  gitOk(dir, ["commit", "--quiet", "-m", "seed"]);
  return dir;
}

const PINNED_PLATFORMS = { platforms: { telegram: { enabled: false }, slack: { enabled: false } } };
/** What a VERIFIED telegram row's delta carries: the live channel enabled, the deferred one pinned off. */
const ACTIVE_PLATFORMS = { platforms: { telegram: { enabled: true }, slack: { enabled: false } } };

function baseConfig() {
  // The fleet base ENABLES telegram, which is exactly why a deferred platform
  // must be pinned false in the delta or it inherits enablement.
  return {
    model: { default: "fleet-model" },
    memory: { provider: "hindsight" },
    skills: { external_dirs: [join(scratchHome, ".agents", "skills")] },
    platforms: { telegram: { enabled: true } },
  };
}

function seedProfile(name, { delta = "pinned", secret = false } = {}) {
  const dir = join(profileRoot, name);
  mkdirSync(join(dir, "hindsight"), { recursive: true });
  const document = delta === "empty" ? {} : delta === "active" ? { ...ACTIVE_PLATFORMS } : { ...PINNED_PLATFORMS };
  if (secret) document.secrets = { onepassword: { env: { TELEGRAM_BOT_TOKEN: `op://DeLoSecrets/${name}/token` } } };
  writeFileSync(join(dir, "profile.yaml"), `name: ${name}\n`, "utf8");
  writeFileSync(join(dir, "config.delta.yaml"), YAML.stringify(document), "utf8");
  writeFileSync(join(dir, "config.yaml"), `# GENERATED FILE -- DO NOT EDIT\n${YAML.stringify({ ...baseConfig(), ...document })}`, "utf8");
  writeFileSync(join(dir, "hindsight", "config.json"), `{\n  "bank_id": "agent-${name}"\n}\n`, "utf8");
  return dir;
}

function agentRow(agent, overrides = {}) {
  const { name } = agent;
  const row = {
    repo: slugOf(name),
    role: "pm",
    display_name: `${slugOf(name)} PM`,
    project_path: join(reposRoot, slugOf(name)),
    role_dir: roleDirOf(name),
    profile_name: name,
    provisioned_at: NOW_ISO,
    plane: { workspace: "suite", project_id: `board-${slugOf(name)}`, identifier: slugOf(name).toUpperCase() },
    bloodbank: { enabled: false, gateway_scope: "fleet", target_agent_id: name },
    hermes: {
      bin: HERMES_BIN, repo: HERMES_RELEASE,
      fleet_env: join(fleetHome, "fleet.env"),
      git_url: "https://github.com/delorenj/hermes-agent.git", git_ref: "main", git_sha: "0".repeat(40),
    },
  };
  // A row DECLARES its capability; the identity fields and the delta's `op://`
  // reference are what a verified declaration must be backed by. Neither is a
  // value: the row carries a bot name and a numeric id, never a token.
  if (agent.telegram !== null && agent.telegram !== undefined) {
    row.telegram = { provisioning_status: agent.telegram };
    if (agent.identity) { row.telegram.bot_username = `${slugOf(name)}_bot`; row.telegram.bot_id = 4242; }
  }
  if (agent.slack !== null && agent.slack !== undefined) row.slack = { provisioning_status: agent.slack };
  return { ...row, ...overrides };
}

const GATEWAYS_BLOCK = {
  bloodbank: {
    scope: "fleet",
    profile_name: "fleet-bloodbank-gateway",
    command_subject: "bloodbank.cmd.agent.invocation.start",
    target_field: "data.target_agent_id",
    systemd_unit: HOST_GATEWAY,
  },
};

function writeAgentRegistry(path, agents = AGENTS, gateways = GATEWAYS_BLOCK) {
  const rows = {};
  for (const agent of agents) rows[agent.name] = agentRow(agent, agent.rowOverrides ?? {});
  writeFileSync(path, YAML.stringify({ schema_version: 1, gateways, agents: rows }), "utf8");
  return path;
}

function writeProjectRegistry(path, agents = AGENTS) {
  const projects = {};
  for (const agent of agents) {
    const slug = slugOf(agent.name);
    projects[slug] = {
      name: slug, slug, repo_path: join(reposRoot, slug),
      ticket_provider: { type: "plane", workspace: "suite", identifier: slug.toUpperCase(), board_id: `board-${slug}` },
    };
  }
  writeFileSync(path, YAML.stringify({ schema_version: 1, projects }), "utf8");
  return path;
}

function seedScratch() {
  mkdirSync(workdir, { recursive: true });
  mkdirSync(profileRoot, { recursive: true });
  mkdirSync(join(scratchHome, ".config", "pjangler"), { recursive: true });
  mkdirSync(join(scratchHome, ".config", "hermes-agent-template"), { recursive: true });
  mkdirSync(join(scratchHome, ".agents", "skills"), { recursive: true });
  mkdirSync(join(scratchHome, ".config", "systemd", "user"), { recursive: true });
  mkdirSync(join(HERMES_RELEASE, "bin"), { recursive: true });
  writeFileSync(HERMES_BIN, "#!/bin/sh\nexit 0\n", "utf8");
  chmodSync(HERMES_BIN, 0o755);
  writeFileSync(join(fleetHome, "config.yaml"), YAML.stringify(baseConfig()), "utf8");

  for (const agent of AGENTS) {
    makeRepo(agent.name);
    seedProfile(agent.name, { delta: agent.delta, secret: agent.secret });
  }
  seedProfile("fleet-bloodbank-gateway", { delta: "pinned" });
  // The canonical renderer's per-profile lock, PRE-CREATED. An unfiltered
  // `--live` run reaches the profile observer, whose `check` child creates a
  // zero-byte lock on first use -- and creating it would move the profile
  // root's own mtime, which the zero-write snapshot reads as a write. Story 1.7
  // seeds them for the same reason.
  for (const name of [...AGENT_IDS, "fleet-bloodbank-gateway"]) {
    writeFileSync(join(profileRoot, `.${name}.config.lock`), "");
  }

  writeAgentRegistry(join(fleetHome, "agents-registry.yaml"));
  writeProjectRegistry(join(scratchHome, ".config", "pjangler", "projects.yaml"));

  writeFileSync(join(scratchHome, ".config", "hermes-agent-template", "config.toml"), [
    "[fleet]",
    `hermes_bin = "${HERMES_BIN}"`,
    `hermes_repo = "${HERMES_RELEASE}"`,
    'hermes_git_url = "https://github.com/delorenj/hermes-agent.git"',
    'hermes_git_ref = "main"',
    `hermes_git_sha = "${"0".repeat(40)}"`,
    "",
  ].join("\n"), "utf8");
  writeFileSync(join(fleetHome, "fleet.env"), [
    `HERMES_FLEET_HOME=${fleetHome}`,
    `HERMES_FLEET_BIN=${HERMES_BIN}`,
    `HERMES_FLEET_REPO=${HERMES_RELEASE}`,
    "HERMES_FLEET_REGISTRY_FILE=$HERMES_FLEET_HOME/agents-registry.yaml",
    "",
  ].join("\n"), "utf8");
}

const isolation = {
  HOME: scratchHome,
  XDG_CONFIG_HOME: join(scratchHome, ".config"),
  XDG_DATA_HOME: join(scratchHome, ".local", "share"),
  XDG_STATE_HOME: join(scratchHome, ".local", "state"),
  XDG_CACHE_HOME: join(scratchHome, ".cache"),
  HERMES_FLEET_HOME: fleetHome,
  HERMES_AGENTS_REGISTRY: join(fleetHome, "agents-registry.yaml"),
  HERMES_FLEET_REGISTRY_FILE: join(fleetHome, "agents-registry.yaml"),
  HERMES_FLEET_ENV: join(fleetHome, "fleet.env"),
  HERMES_TEMPLATE_CONFIG: join(scratchHome, ".config", "hermes-agent-template", "config.toml"),
  PJ_PROJECT_REGISTRY: join(scratchHome, ".config", "pjangler", "projects.yaml"),
  HERMES_TEMPLATE_RUNTIME_SCAFFOLD: join(fleetHome, "runtime-scaffold"),
  RUNTIME_SCAFFOLD_DIR: join(fleetHome, "runtime-scaffold"),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  // Git repacks on its own schedule and rewrites `.git/objects` when it does;
  // the protected-root snapshot digests `.git` too, so that housekeeping reads
  // as "the CLI wrote here". It only crosses the gc threshold on a fresh clone,
  // which is why this was invisible locally and fatal in CI. Turn the
  // housekeeping off rather than stop watching `.git`.
  GIT_CONFIG_COUNT: "2",
  GIT_CONFIG_KEY_0: "gc.auto",
  GIT_CONFIG_VALUE_0: "0",
  GIT_CONFIG_KEY_1: "maintenance.auto",
  GIT_CONFIG_VALUE_1: "0",
  GIT_DIR: undefined,
  GIT_WORK_TREE: undefined,
  // TMPDIR can itself sit inside a git work tree on this machine, which would
  // make an unrelated checkout answer for every scratch repository below.
  GIT_CEILING_DIRECTORIES: realpathSync(temp),
  TMPDIR: temp,
  NO_COLOR: "1",
  // The scripted user manager. The bus address and runtime dir point at
  // nothing, so a case that clears this PATH reads `manager-unavailable`
  // rather than this developer's own manager -- where a fixture agent's units
  // do not exist and never will.
  PATH: `${systemctlShim}:${process.env.PATH}`,
  ...noBusIsolation(temp),
  // Present in the PARENT's environment so the narrow child environments have
  // something to exclude; never allowed to reach any output.
  PLANE_33GOD_API_KEY: SECRET_SENTINEL,
};

// ---------------------------------------------------------------------------
// Unit-state builders: one per shape the observer must tell apart
// ---------------------------------------------------------------------------

function execLine(path, ...args) {
  return `{ path=${path} ; argv[]=${[path, ...args].join(" ")} ; ignore_errors=no ; start_time=[n/a] ; stop_time=[n/a] ; pid=0 ; code=(null) ; status=0/0 }`;
}

/**
 * One agent's canonical unit triple, with every knob a case might need.
 *
 * Defaults are the CORRECT reading for a deferred agent: gateway disabled and
 * inactive, timer enabled/active/waiting on policy, oneshot completed 30 s ago.
 */
function agentUnits(name, options = {}) {
  const {
    gatewayEnabled = false, gatewayActive = false, gatewaySub = null, gatewayRestarts = "0",
    gatewayResult = "success", gatewayExecStatus = "0", gatewayExec = null, gatewayHome = null,
    gatewayFragment = "", gatewaySamples = null, gatewayLoad = "loaded",
    // A `UnitFileState` outside the enabled/disabled vocabularies (`static`,
    // `generated`, `indirect`), and a whole `Environment=` line for the cases
    // about how systemd QUOTES one.
    gatewayFileState = null, gatewayEnvironment = null,
    timerEnabled = true, timerActive = "active", timerSub = "waiting", timerPaired = true,
    onUnitInactiveSec = 60, onBootSec = 60, lastTriggerAgoUs = 30_000_000n, lastTriggerNever = false,
    serviceActive = "inactive", serviceSub = "dead", serviceResult = "success", serviceExecStatus = "0",
    serviceStartAgoUs = 31_000_000n, serviceExitAgoUs = 30_000_000n, serviceNeverRan = false,
    serviceTimeoutStart = "45min", serviceExec = null, serviceType = "oneshot",
    present = { gateway: false, timer: false, service: false },
    nowUs = monotonicNowUs(),
  } = options;
  const unit = unitsOf(name);
  const launcher = launcherOf(name);
  const home = join(profileRoot, name);
  const units = {};
  const listUnits = [];
  const unitFiles = [];

  if (present.gateway === true) {
    const gatewayState = {
      Id: unit.gateway, Names: unit.gateway, LoadState: gatewayLoad, LoadError: "",
      UnitFileState: gatewayFileState ?? (gatewayEnabled ? "enabled" : "disabled"),
      ActiveState: gatewayActive ? "active" : "inactive",
      SubState: gatewaySub ?? (gatewayActive ? "running" : "dead"),
      Result: gatewayResult, ExecMainStatus: gatewayExecStatus, ExecMainCode: gatewayActive ? "0" : "0",
      NRestarts: gatewayRestarts, FragmentPath: gatewayFragment, DropInPaths: "",
      Type: "simple", Restart: "on-failure",
      ExecStart: gatewayExec ?? execLine(HOST_EXEC_BIN, "gateway", "run"),
      Environment: gatewayEnvironment ?? `HERMES_HOME=${gatewayHome ?? fleetHome} HERMES_BIN=${HERMES_BIN} CODEX_HOME=${join(scratchHome, ".codex")} OP_SERVICE_ACCOUNT_TOKEN=${SECRET_SENTINEL}`,
      ExecMainStartTimestampMonotonic: gatewayActive ? String(nowUs - 600_000_000n) : "0",
      ExecMainExitTimestampMonotonic: "0", TimeoutStartUSec: "1min 30s",
    };
    units[unit.gateway] = gatewaySamples === null ? gatewayState : gatewaySamples.map((patch) => ({ ...gatewayState, ...patch }));
    listUnits.push({ unit: unit.gateway, load: gatewayLoad, active: gatewayState.ActiveState, sub: gatewayState.SubState, description: "hermes gateway (host)" });
    unitFiles.push({ unit_file: unit.gateway, state: gatewayState.UnitFileState, preset: null });
  }

  if (present.timer === true) {
    units[unit.timer] = {
      Id: unit.timer, Names: unit.timer, LoadState: "loaded", LoadError: "",
      UnitFileState: timerEnabled ? "enabled" : "disabled",
      ActiveState: timerActive, SubState: timerSub, Result: "success",
      FragmentPath: "", DropInPaths: "",
      Unit: timerPaired ? unit.service : "hermes-somebody-else-heartbeat.service",
      Triggers: timerPaired ? unit.service : "hermes-somebody-else-heartbeat.service",
      TimersMonotonic: [
        `{ OnUnitInactiveUSec=${formatTimespan(BigInt(onUnitInactiveSec) * 1_000_000n)} ; next_elapse=${formatTimespan(nowUs + 30_000_000n)} }`,
        `{ OnBootUSec=${formatTimespan(BigInt(onBootSec) * 1_000_000n)} ; next_elapse=${formatTimespan(BigInt(onBootSec) * 1_000_000n)} }`,
      ],
      LastTriggerUSecMonotonic: lastTriggerNever ? "0" : formatTimespan(nowUs - lastTriggerAgoUs),
      NextElapseUSecMonotonic: formatTimespan(nowUs + 30_000_000n),
    };
    listUnits.push({ unit: unit.timer, load: "loaded", active: timerActive, sub: timerSub, description: `${name} heartbeat timer` });
    unitFiles.push({ unit_file: unit.timer, state: timerEnabled ? "enabled" : "disabled", preset: null });
  }

  if (present.service === true) {
    units[unit.service] = {
      Id: unit.service, Names: unit.service, LoadState: "loaded", LoadError: "",
      UnitFileState: "static", ActiveState: serviceActive, SubState: serviceSub,
      Result: serviceResult, ExecMainStatus: serviceExecStatus, ExecMainCode: "1",
      FragmentPath: "", DropInPaths: "", Type: serviceType, TriggeredBy: unit.timer,
      ExecStart: serviceExec ?? execLine(launcher, "heartbeat"),
      Environment: `HERMES_HOME=${home}`,
      ExecMainStartTimestampMonotonic: serviceNeverRan ? "0" : String(nowUs - serviceStartAgoUs),
      ExecMainExitTimestampMonotonic: serviceNeverRan || serviceExitAgoUs === null ? "0" : String(nowUs - serviceExitAgoUs),
      TimeoutStartUSec: serviceTimeoutStart,
    };
    listUnits.push({ unit: unit.service, load: "loaded", active: serviceActive, sub: serviceSub, description: `${name} heartbeat` });
    unitFiles.push({ unit_file: unit.service, state: "static", preset: null });
  }

  return { units, list_units: listUnits, unit_files: unitFiles };
}

/**
 * The ONE host gateway, with every knob `agentUnits` gives a gateway. It is built through
 * `agentUnits` so a case patches it the way it always patched a gateway.
 */
function hostGateway(options = {}) {
  return agentUnits("alpha-pm", { ...options, present: { gateway: true, timer: false, service: false } });
}

/**
 * The CANONICAL fleet state: every agent's units exactly as `70-systemd.sh`
 * provisions them for its own declaration, plus the fleet-shared gateway.
 *
 * The host gateway is enabled and running; agents own no gateway unit. A case patches
 * the host gateway through `patches.host` and a retired-unit shape through `patches[agent]`.
 */
function canonicalState(patches = {}) {
  const nowUs = monotonicNowUs();
  return mergeUnitSets(
    { manager: { stdout: "running", exit: 0 } },
    ...AGENTS.map((agent) => agentUnits(agent.name, { nowUs, ...(patches[agent.name] ?? {}) })),
    // One host gateway serves every profile, so it is enabled and running whatever any agent declares.
    ...(patches.host === null ? [] : [hostGateway({ nowUs, gatewayEnabled: true, gatewayActive: true, ...(patches.host ?? {}) })]),
    ...(patches.extra ?? []),
  );
}

function setState(state) {
  setFakeSystemctlState(systemctlShim, state);
}

// ---------------------------------------------------------------------------
// Zero-write proof and the CLI runner
// ---------------------------------------------------------------------------

function snapshotTree(label, root, entries = {}) {
  if (!existsSync(root)) { entries[`${label}:<absent>`] = "absent"; return entries; }
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = join(dir, entry.name);
      const key = `${label}:${relative(root, path)}`;
      // The canonical renderer's per-profile lock is ITS read semantics, not a
      // write of ours: an unfiltered `--live` run reaches the profile observer,
      // whose `check` child creates a zero-byte `.{profile}.config.lock` on
      // first use (story 1.7 documents it as the one footprint). Excluded here
      // for the same reason that suite excludes it.
      if (/^\.[A-Za-z0-9_-]+\.config\.lock$/u.test(entry.name)) continue;
      const stat = lstatSync(path);
      if (entry.isSymbolicLink()) { entries[key] = `link:${readlinkSync(path)}:${stat.mtimeMs}`; continue; }
      if (entry.isDirectory()) { entries[key] = `dir:${stat.mtimeMs}`; walk(path); continue; }
      if (!entry.isFile()) { entries[key] = `other:${stat.mode}:${stat.mtimeMs}`; continue; }
      let digest;
      try { digest = createHash("sha256").update(readFileSync(path)).digest("hex"); }
      catch { digest = `unreadable:${stat.mode}:${stat.size}`; }
      entries[key] = `${digest}:${stat.mtimeMs}`;
    }
  };
  walk(root);
  return entries;
}

/** The scratch tree -- every profile, registry, repository and unit directory -- plus the tracked contract. */
function snapshotIsolated() {
  const entries = {};
  snapshotTree("temp", temp, entries);
  snapshotTree("contracts", join(ROOT, "contracts"), entries);
  return entries;
}

const FOREIGN_SCRATCH = /^\.(pjan|fleet|notebook|momo|project)-/u;

/** This repository's staged content and top-level direntries, asserted once for the suite. */
function snapshotShared() {
  const entries = {};
  const listed = git(ROOT, ["--no-optional-locks", "ls-files", "--stage"]);
  entries[`staged:${ROOT}`] = listed.status === 0 ? createHash("sha256").update(listed.stdout).digest("hex") : `unreadable:${listed.status}`;
  for (const entry of readdirSync(ROOT, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (FOREIGN_SCRATCH.test(entry.name)) continue;
    entries[`root:${entry.name}`] = entry.isDirectory() ? "dir" : entry.isSymbolicLink() ? "link" : "file";
  }
  return entries;
}

function assertUnchanged(before, after, what) {
  if (JSON.stringify(after) === JSON.stringify(before)) return;
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => before[key] !== after[key]);
  for (const key of changed) console.log(`       ${key}: ${before[key] ?? "<missing>"} -> ${after[key] ?? "<missing>"}`);
  assert.fail(`${what} wrote to a protected root: ${changed.join(", ")}`);
}

function cli(args, extraEnv = {}, cwd = workdir) {
  const before = snapshotIsolated();
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd, encoding: "utf8", timeout: 180_000, maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...isolation, ...extraEnv },
  });
  assertUnchanged(before, snapshotIsolated(), `pj ${args.join(" ")}`);
  return result;
}

function envelope(result) {
  assert.notEqual(result.stdout, "", "stdout was empty; a passing assertion on empty output proves nothing");
  let parsed;
  try { parsed = JSON.parse(result.stdout); }
  catch (error) { assert.fail(`stdout is not one complete JSON document (${result.stdout.length} bytes): ${error.message}`); }
  assert.equal(parsed.schema_version, 1, "envelope schema_version");
  return parsed;
}

function errorCode(parsed) {
  assert.equal(parsed.ok, false, `expected a failure envelope, got ok:true`);
  return parsed.error.code;
}

function status(result) {
  const parsed = envelope(result);
  assert.equal(parsed.ok, true, `expected ok:true, got ${JSON.stringify(parsed.error)}`);
  assert.equal(parsed.command, "fleet.status");
  for (const key of DATA_KEYS) assert.notEqual(parsed.data[key], undefined, `data.${key} must be present`);
  for (const finding of parsed.data.findings) {
    // A contract path, not a source id. Checked by SHAPE rather than by
    // "contains no hyphen": `units.hermes-{agent_id}-gateway.service` is a
    // declared leaf and is full of hyphens. What separates the two is the ROOT
    // -- a plain identifier followed by a dot or nothing at all (`scaffold`,
    // `units.…`) -- while `fleet-systemd`, the source id this guard exists to
    // catch, is hyphenated at its root.
    assert.match(finding.field, /^[a-z_]+(?:\.|$)/u, `a finding's field must be a contract path, not a source id: ${finding.field}`);
  }
  return parsed.data;
}

/** `fleet status --domain systemd --json`, against the state a case just set. */
function systemdRun(extraArgs = [], extraEnv = {}) {
  resetFakeSystemctl(systemctlShim);
  return status(cli(["review", "--domain", "systemd", "--json", ...extraArgs], extraEnv));
}

function agentNamed(data, id) {
  const found = data.agents.find((agent) => agent.agent_id === id);
  assert.ok(found, `agent ${id} must be in data.agents (have ${data.agents.map((a) => a.agent_id).join(", ")})`);
  return found;
}

/** The observer's observation for one declared leaf on one agent record. */
function leafOf(agent, field) {
  const found = agent.observations.find((item) => item.source === "fleet-systemd" && item.field === field);
  assert.ok(found, `${agent.agent_id} must carry the ${field} observation`);
  return found;
}

function kindsOf(observation) {
  return (observation.items ?? []).map((item) => item.kind);
}

function detailsOf(observation) {
  return (observation.items ?? []).map((item) => item.detail);
}

/**
 * Every error leaf of one agent names ITS OWN unit and its OWN failure.
 *
 * Two collection-failure paths are driven by this suite -- `manager-unavailable`
 * and `manager-timeout` -- and both build their result from the one shape
 * `emptyAgentResult` returns, which is also what the unsampled-window
 * (`show-failed`, `show-timeout`, `show-too-large`) and `agent-id-unsafe` gates
 * return. Those four codes have no case of their own; this helper proves the
 * shape, not those gates.
 *
 * Both gateway observations retain the failure code and canonical unit name.
 */
function assertErrorLeavesNameTheirUnits(agent, code) {
  const unit = unitsOf(agent.agent_id).gateway;
  for (const field of FIELD_ORDER) {
    assert.deepEqual((leafOf(agent, field).items ?? []).map((item) => item.path), [unit]);
    assert.equal(leafOf(agent, field).state, "error");
  }
  assert.equal(agent.systemd.gateway.unit, unit);
  assert.equal(agent.systemd.gateway.code, code);
  assert.deepEqual(agent.systemd.topology.expected, [unit]);
  assert.equal("heartbeat" in agent.systemd, false);
}

function hostNamed(data, ruleId) {
  const found = data.host.find((finding) => finding.rule_id === ruleId);
  assert.ok(found, `data.host must carry ${ruleId} (have ${data.host.map((f) => f.rule_id).join(", ")})`);
  return found;
}

function entry(name, body) {
  const dir = join(shimRoot, name);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "entry.mjs");
  writeFileSync(path, body, "utf8");
  return path;
}

function syntheticReport(rules) {
  return `
const rules = ${JSON.stringify(rules)};
const report = {
  repo: process.argv[3] ?? "",
  ok: rules.every((rule) => !(rule.status === "fail" && rule.scope !== "host")),
  hostOk: true,
  auditedAt: new Date().toISOString(),
  rules,
};
process.stdout.write(JSON.stringify(report, null, 2) + "\\n");
process.exit(report.ok ? 0 : 1);
`;
}

const TRACKED_TEXT = readFileSync(TRACKED_CONTRACT, "utf8");

function contractDocument() {
  return YAML.parse(TRACKED_TEXT);
}

function writeContract(name, mutate = () => {}) {
  const document = contractDocument();
  mutate(document);
  const path = join(temp, `contract-${name}.yaml`);
  writeFileSync(path, YAML.stringify(document, { lineWidth: 0 }), "utf8");
  return path;
}

// ---------------------------------------------------------------------------

async function main() {
  console.log("fleet systemd regressions (PJAN-110)");
  const sharedBefore = snapshotShared();
  seedScratch();
  installFakeSystemctl(systemctlShim, canonicalState());

  // -- AC1: five declarations, five readings --------------------------------

  check("five messaging declarations produce five gateway readings, and the child count is bounded", () => {
    // ONE host gateway serves every profile and it is up: every agent reads the same unit.
    setState(canonicalState());
    const data = systemdRun();

    const gateway = (id) => leafOf(agentNamed(data, id), FIELDS.gateway);
    assert.equal(gateway("alpha-pm").state, "pass", JSON.stringify(kindsOf(gateway("alpha-pm"))));
    assert.equal(gateway("bravo-pm").state, "pass", JSON.stringify(kindsOf(gateway("bravo-pm"))));
    assert.equal(gateway("charlie-pm").state, "fail");
    // ONE item, for the one platform the fleet base actually enables. `slack`
    // is deferred on the same row and enabled by nobody, so there is no
    // inherited enablement to pin away and no item to raise -- see the
    // dedicated case below, which drives the base itself.
    assert.deepEqual(detailsOf(gateway("charlie-pm")), ["platform-enablement-inherited:telegram"]);
    assert.equal(gateway("delta-pm").state, "pass", "a verified agent is served by the up host gateway");
    // An agent that declares nothing is served by no channel, and the host unit being up is not its drift.
    assert.equal(gateway("echo-pm").state, "pass");
    assert.deepEqual(kindsOf(gateway("echo-pm")), []);
    for (const id of AGENT_IDS) assert.deepEqual((leafOf(agentNamed(data, id), FIELDS.gateway).items ?? []).map((item) => item.path).filter((path) => path.endsWith(".service")), [], `${id}: no per-agent unit is ever named`);

    assert.deepEqual(data.systemd.capability, { active: 2, deferred: 2, undeclared: 1 });
    assert.equal(agentNamed(data, "alpha-pm").systemd.capability.declared, "active");
    assert.deepEqual(agentNamed(data, "alpha-pm").systemd.capability.platforms, { telegram: "verified", slack: "deferred" });
    assert.deepEqual(agentNamed(data, "charlie-pm").systemd.capability.delta_disabled, { telegram: null, slack: null });
    assert.deepEqual(agentNamed(data, "bravo-pm").systemd.capability.delta_disabled, { telegram: true, slack: true });

    // ONE manager probe, TWO listings, `samples` shows -- and nothing else:
    // this scripted manager carries no unregistered unit, so the one extra
    // classification `show` never runs.
    const verbs = fakeSystemctlVerbs(systemctlShim);
    const samples = data.systemd.window.samples;
    assert.deepEqual(verbs, ["is-system-running", "list-units", "list-unit-files", ...Array.from({ length: samples }, () => "show")], JSON.stringify(verbs));
    assert.equal(verbs.length, 1 + 2 + samples);
    for (const argv of fakeSystemctlInvocations(systemctlShim)) {
      for (const mutation of MUTATION_VERBS) assert.equal(argv.includes(mutation), false, `systemctl ${mutation} must never be spawned: ${JSON.stringify(argv)}`);
    }

    // The host gateway DOWN: only the agents it must serve are failed; a deferred or undeclared agent is not.
    setState(canonicalState({ host: { gatewayEnabled: false, gatewayActive: false } }));
    const down = systemdRun();
    const downGateway = (id) => leafOf(agentNamed(down, id), FIELDS.gateway);
    for (const id of ["alpha-pm", "delta-pm"]) {
      assert.equal(downGateway(id).state, "fail", id);
      assert.deepEqual(kindsOf(downGateway(id)), ["verified-channel-gateway-disabled", "verified-channel-gateway-inactive"], id);
    }
    assert.equal(downGateway("bravo-pm").state, "pass");
    assert.equal(downGateway("echo-pm").state, "pass");
  });

  check("every employee carries only gateway topology and health observations", () => {
    setState(canonicalState());
    const data = systemdRun();
    for (const id of AGENT_IDS) {
      const agent = agentNamed(data, id);
      const fields = agent.observations.filter((item) => item.source === "fleet-systemd").map((item) => item.field).sort();
      assert.deepEqual(fields, [...FIELD_ORDER].sort(), `${id}: ${JSON.stringify(fields)}`);
      assert.ok(agent.systemd, `${id} must carry its systemd summary`);
      assert.deepEqual(agent.systemd.topology.expected, [
        unitsOf(id).gateway,
      ].sort());
      // Every leaf resolves an owner: all five are declared writable under the
      // contract's `systemd_lifecycle` authority.
      for (const field of FIELD_ORDER) {
        assert.equal(leafOf(agent, field).owner, "runtime-template", `${id} ${field}`);
        assert.equal(leafOf(agent, field).evidence, "direct", `${id} ${field} must be direct evidence, never derived`);
      }
    }
  });

  check("a gateway-only active employee passes with a stable pinned gateway", () => {
    // The matrix's first row, end to end. Every earlier case asserts what goes
    // WRONG on some leaf; nothing asserted the shape the whole fixture is
    // supposed to have -- so `stability.stable: true`, and `pass` on the
    // topology and gateway health of an active employee were unproven.
    setState(canonicalState());
    const data = systemdRun();
    const alpha = agentNamed(data, "alpha-pm");
    for (const field of FIELD_ORDER) {
      assert.equal(leafOf(alpha, field).state, "pass", `${field}: ${JSON.stringify(kindsOf(leafOf(alpha, field)))}`);
    }
    assert.equal(alpha.systemd.capability.declared, "active");
    assert.equal(alpha.systemd.gateway.stability.stable, true);
    assert.equal(alpha.systemd.gateway.stability.samples, data.systemd.window.samples);
    assert.deepEqual(alpha.systemd.gateway.stability.transitions, []);
    assert.deepEqual(alpha.systemd.gateway.entrypoint, { family: "hermes-bin", pinned: true }, "the host gateway is pinned to service_model.host.exec_bin");
    assert.equal(alpha.systemd.gateway.home, "matches", "the host gateway runs with the fleet home");
    assert.equal(alpha.systemd.gateway.unit, HOST_GATEWAY, "an agent's gateway reading IS the one host unit");
    assert.equal("heartbeat" in alpha.systemd, false);
    assert.equal("heartbeat_healthy" in data.systemd.agents, false);
    assert.equal(data.systemd.agents.gateway_healthy >= 1, true);
    // The row's stated input, asserted against the fixture rather than assumed:
    // this agent's GENERATED config really does carry telegram enabled.
    const generated = YAML.parse(readFileSync(join(profileRoot, "alpha-pm", "config.yaml"), "utf8"));
    assert.equal(generated.platforms.telegram.enabled, true, "the canonical active agent's generated config must enable its verified channel");
  });

  // -- AC2: the stability window --------------------------------------------

  check("a growing restart count is a crash loop and a changed sample is unstable", () => {
    setState(canonicalState({
      host: { gatewayEnabled: true, gatewayActive: true, gatewaySamples: [{ NRestarts: "3" }, { NRestarts: "4" }, { NRestarts: "5" }] },
    }));
    const data = systemdRun();
    const alpha = agentNamed(data, "alpha-pm");
    const alphaGateway = leafOf(alpha, FIELDS.gateway);
    assert.equal(alphaGateway.state, "fail");
    assert.ok(kindsOf(alphaGateway).includes("crash-looping"), JSON.stringify(kindsOf(alphaGateway)));
    assert.deepEqual(alpha.systemd.gateway.stability.transitions, ["restarts 3 -> 5"]);
    assert.equal(alpha.systemd.gateway.stability.stable, false);
    assert.equal(alpha.systemd.gateway.restarts, 5);

    // Both agents with a verified channel are served by the one host unit, so both read its crash loop.
    const delta = agentNamed(data, "delta-pm");
    assert.ok(kindsOf(leafOf(delta, FIELDS.gateway)).includes("crash-looping"));
    assert.equal(data.systemd.agents.crash_looping, 2);
    // A deferred agent is not served by a channel, so it is not failed for the host's loop.
    assert.equal(leafOf(agentNamed(data, "bravo-pm"), FIELDS.gateway).state, "pass");

    // A changed sample (not a growing count) is unstable, not a crash loop.
    setState(canonicalState({
      host: {
        gatewayEnabled: true, gatewayActive: true,
        gatewaySamples: [
          {}, { ActiveState: "activating", SubState: "auto-restart" }, {},
        ],
      },
    }));
    const unstable = systemdRun();
    const deltaUnstable = agentNamed(unstable, "delta-pm");
    const deltaGateway = leafOf(deltaUnstable, FIELDS.gateway);
    assert.equal(deltaGateway.state, "fail");
    assert.ok(kindsOf(deltaGateway).includes("unstable"), JSON.stringify(kindsOf(deltaGateway)));
    assert.deepEqual(deltaUnstable.systemd.gateway.stability.transitions, ["active/running -> activating/auto-restart", "activating/auto-restart -> active/running"]);
    assert.equal(deltaUnstable.systemd.gateway.stability.stable, false);
    assert.ok(unstable.systemd.agents.unstable >= 2, JSON.stringify(unstable.systemd.agents));

    // NO per-sample reading escapes the SUMMARY. `restarts 3 -> 5` appears
    // once per agent that reads the host unit -- `gateway.stability.transitions`, the item's
    // `observed` half, and the observation `details[]` line that renders that
    // item -- and nowhere else; the intermediate sample (4) appears nowhere at
    // all, which is the whole point of reporting a transition rather than a
    // series.
    const occurrences = JSON.stringify(data).split("restarts 3 -> 5").length - 1;
    // ... plus the shared-gateway block, which reads the same host unit once.
    assert.equal(occurrences, 3 * (data.systemd.agents.crash_looping + 1), `the transition may appear only in each reading agent's (and the shared block's) stability summary, its item and that item's rendered detail, found ${occurrences}`);
    assert.equal(JSON.stringify(data).includes("restarts 3 -> 4"), false, "an intermediate sample must never be reported");
    assert.equal(JSON.stringify(data).includes("restarts 4 -> 5"), false, "an intermediate sample must never be reported");
  });

  check("an activating gateway is never proven, even when every sample agrees", () => {
    setState(canonicalState({ host: { gatewayEnabled: true, gatewayActive: true, gatewaySub: "start-pre", gatewaySamples: [{ ActiveState: "activating", SubState: "start-pre" }, { ActiveState: "activating", SubState: "start-pre" }, { ActiveState: "activating", SubState: "start-pre" }] } }));
    const data = systemdRun();
    const gateway = leafOf(agentNamed(data, "alpha-pm"), FIELDS.gateway);
    assert.equal(gateway.state, "fail");
    assert.ok(kindsOf(gateway).includes("unstable"), JSON.stringify(kindsOf(gateway)));
    assert.ok(kindsOf(gateway).includes("verified-channel-gateway-inactive"), JSON.stringify(kindsOf(gateway)));
  });

  // -- AC3: heartbeat retirement ------------------------------------------------

  check("retired heartbeat states and schedules cannot fail employee reviews", () => {
    const patches = {
      "alpha-pm": { serviceActive: "activating", serviceSub: "start", serviceStartAgoUs: 60_000_000n },
      "bravo-pm": { serviceActive: "activating", serviceSub: "start", serviceStartAgoUs: 3_600_000_000n },
      "charlie-pm": { serviceResult: "exit-code", serviceExecStatus: "209" },
      "delta-pm": { lastTriggerAgoUs: 600_000_000n, serviceExitAgoUs: 600_000_000n },
      "echo-pm": { onUnitInactiveSec: 300 },
    };
    for (const patch of Object.values(patches)) patch.present = { gateway: false, timer: true, service: true };
    setState(canonicalState(patches));
    const data = systemdRun();
    const retired = hostNamed(data, "systemd.unregistered");
    assert.equal(retired.state, "warn");
    assert.equal(data.systemd.unregistered.by_class.retired, 10);
    for (const id of AGENT_IDS) {
      const agent = agentNamed(data, id);
      assert.deepEqual(agent.observations.filter((o) => o.source === "fleet-systemd").map((o) => o.field).sort(), [...FIELD_ORDER].sort());
      assert.equal("heartbeat" in agent.systemd, false);
      assert.equal(leafOf(agent, FIELDS.topology).state, "pass");
      for (const name of [unitsOf(id).timer, unitsOf(id).service]) {
        const item = retired.items.find((item) => item.unit === name);
        assert.equal(item.class, "retired");
        assert.equal(item.guidance, "retirement");
        assert.equal(item.detail, "retired:per-agent-heartbeat");
      }
    }
    assert.equal(leafOf(agentNamed(data, "alpha-pm"), FIELDS.gateway).state, "pass");
    const serialized = JSON.stringify(data);
    assert.doesNotMatch(serialized, /USec|Monotonic|tick-overdue|schedule-off-policy|latest-result-failed/u);
    assert.doesNotMatch(serialized, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/u);
  });

  check("gateway-only employees need no installed heartbeat, tick or registry declaration", () => {
    const registry = join(temp, "gateway-only-registry.yaml");
    writeAgentRegistry(registry, AGENTS);
    assert.doesNotMatch(readFileSync(registry, "utf8"), /gateway_unit|heartbeat|systemd:/u, "the fixture rows carry no systemd declaration at all");
    setState(canonicalState());
    const data = status(cli(["review", "--domain", "systemd", "--json", "--agent-registry", registry]));
    const alpha = agentNamed(data, "alpha-pm");
    for (const field of FIELD_ORDER) assert.equal(leafOf(alpha, field).state, "pass");
    assert.deepEqual(alpha.systemd.topology.expected, [unitsOf("alpha-pm").gateway]);
    assert.equal(data.systemd.unregistered.total, 0);
    for (const argv of fakeSystemctlInvocations(systemctlShim)) {
      assert.equal(argv.some((arg) => /heartbeat/u.test(arg)), false, "no heartbeat name or property is requested");
    }
  });

  check("historical heartbeat timer values remain inert in inventory and review", () => {
    const variants = [undefined, "", unitsOf("alpha-pm").timer, "hermes-old-pm-heartbeat.timer", "historical-name"];
    for (const value of variants) {
      const systemd = {};
      if (value !== undefined) systemd.heartbeat_timer = value;
      const registry = join(temp, `legacy-heartbeat-${variants.indexOf(value)}.yaml`);
      writeAgentRegistry(registry, AGENTS.map((a) => a.name === "alpha-pm" && value !== undefined ? { ...a, rowOverrides: { systemd } } : a));
      setState(canonicalState());
      const data = status(cli(["review", "--domain", "systemd", "--json", "--agent-registry", registry]));
      const alpha = agentNamed(data, "alpha-pm");
      for (const field of FIELD_ORDER) assert.equal(leafOf(alpha, field).state, "pass", String(value));
      assert.deepEqual(alpha.systemd.topology.extra, []);
      assert.equal("heartbeat" in alpha.systemd, false);
      const roster = envelope(cli(["roster", "--agent", "alpha-pm", "--agent-registry", registry, "--json"]));
      assert.equal(roster.ok, true);
      assert.deepEqual(roster.data.rows[0].expected_units.value, [unitsOf("alpha-pm").gateway]);
    }
  });

  check("a stored gateway_unit is a retired registry key whatever it names, and a stored heartbeat stays visible for retirement", () => {
    for (const [label, unit] of [["timer", unitsOf("alpha-pm").timer], ["service", unitsOf("alpha-pm").service], ["host", HOST_GATEWAY], ["per-agent", "hermes-alpha-pm-gateway.service"], ["blank", ""]]) {
      const registry = join(temp, `stored-gateway-${label}.yaml`);
      writeAgentRegistry(registry, AGENTS.map((a) => a.name === "alpha-pm"
        ? { ...a, rowOverrides: { systemd: { gateway_unit: unit } } } : a));
      setState(canonicalState({ "alpha-pm": { present: { gateway: false, timer: true, service: true } } }));
      const data = systemdRun(["--agent-registry", registry]);
      const alpha = agentNamed(data, "alpha-pm");
      const topology = leafOf(alpha, FIELDS.topology);
      assert.equal(topology.state, "fail", label);
      assert.deepEqual(detailsOf(topology), ["registry-retired-key:gateway_unit"], `${label}: the key itself is the defect, whatever it names`);
      assert.equal(kindsOf(topology).includes("misnamed-gateway"), false, "there is no per-agent unit to be misnamed");
      assert.equal(kindsOf(topology).includes("duplicate-gateway"), false);
      assert.deepEqual(alpha.systemd.topology.expected, [HOST_GATEWAY]);
      assert.equal(leafOf(alpha, FIELDS.gateway).state, "pass", "the host gateway itself is healthy");
      if (label === "timer" || label === "service") {
        const retired = hostNamed(data, "systemd.unregistered").items.find((entry) => entry.unit === unit);
        assert.equal(retired.class, "retired");
        assert.equal(retired.guidance, "retirement");
        assert.equal(retired.detail, "retired:per-agent-heartbeat");
      }
    }
  });

  check("candidate-only retirement uses one consistent employee ID in repeated placeholders", () => {
    const contract = writeContract("candidate-only", (doc) => {
      doc.service_manifest.unregistered.retired_candidates.push("hermes-{agent_id}-old-poll.timer", "hermes-{agent_id}-echo-{agent_id}-old-echo.timer");
    });
    const single = "hermes-stray-pm-old-poll.timer";
    const repeated = "hermes-stray-pm-echo-stray-pm-old-echo.timer";
    const different = "hermes-stray-pm-echo-other-pm-old-echo.timer";
    const state = canonicalState();
    for (const unit of [single, repeated, different]) {
      state.units[unit] = { Id: unit, LoadState: "loaded", UnitFileState: "disabled", ActiveState: "inactive", SubState: "dead" };
      state.unit_files.push({ unit_file: unit, state: "disabled", preset: null });
    }
    assert.ok(contractDocument().retired.every((mode) => mode.detect.every((pattern) => !new RegExp(pattern, "u").test(single))));
    setState(state);
    const finding = hostNamed(systemdRun(["--contract", contract]), "systemd.unregistered");
    assert.equal(finding.state, "warn");
    for (const unit of [single, repeated]) {
      const item = finding.items.find((entry) => entry.unit === unit);
      assert.equal(item.class, "retired");
      assert.equal(item.guidance, "retirement");
      assert.equal(item.detail, "retired:candidate");
    }
    const nonmatch = finding.items.find((entry) => entry.unit === different);
    assert.equal(nonmatch.class, "unclassified");
    assert.equal(nonmatch.guidance, "manual-review");
    assert.equal(nonmatch.detail, null);
  });

  check("an unregistered alias correlates Names to canonical Id without hiding ambiguous identity", () => {
    const alias = "hermes-stray-pm-heartbeat.timer";
    const canonical = "hermes-canonical-pm-heartbeat.timer";
    const block = (id, names) => `Id=${id}\nNames=${names}\nLoadState=loaded\nUnitFileState=disabled\nActiveState=inactive\nSubState=dead\n`;
    const cases = [
      [block(canonical, `${canonical} ${alias}`), "warn", null],
      [block(canonical, canonical), "error", "show-malformed"],
      [block(canonical, `${canonical} ${alias}`) + "\n" + block("hermes-other-pm-heartbeat.timer", `hermes-other-pm-heartbeat.timer ${alias}`), "error", "show-malformed"],
    ];
    for (const [stdout, expectedState, reason] of cases) {
      const state = canonicalState();
      state.unit_files.push({ unit_file: alias, state: "disabled", preset: null });
      setState({ ...state, classification: { stdout } });
      const data = systemdRun();
      const finding = hostNamed(data, "systemd.unregistered");
      assert.equal(finding.state, expectedState, finding.summary);
      assert.equal(data.systemd.unregistered.reason, reason);
      const item = finding.items.find((entry) => entry.unit === alias);
      assert.equal(item.class, "retired");
      assert.equal(item.guidance, "retirement");
      assert.equal(item.active, expectedState === "warn" ? "inactive" : null);
      const argv = fakeSystemctlInvocations(systemctlShim).find((args) => args.includes(alias) && args.includes("show") && args.some((arg) => arg.includes("Names")));
      assert.ok(argv, "classification must request Names for alias correlation");
    }
  });

  check("retired timers retain observed enabled, active and substate words", () => {
    setState(canonicalState({
      "alpha-pm": { present: { gateway: false, timer: true }, timerEnabled: false },
      "bravo-pm": { present: { gateway: false, timer: true }, timerActive: "inactive", timerSub: "dead" },
      "charlie-pm": { present: { gateway: false, timer: true }, timerPaired: false },
    }));
    const data = systemdRun();
    const items = hostNamed(data, "systemd.unregistered").items;
    const timer = (id) => items.find((item) => item.unit === unitsOf(id).timer);
    assert.equal(timer("alpha-pm").unit_file, "disabled");
    assert.equal(timer("bravo-pm").active, "inactive");
    assert.equal(timer("bravo-pm").sub, "dead");
    assert.equal(timer("charlie-pm").class, "retired");
    for (const id of ["alpha-pm", "bravo-pm", "charlie-pm"]) assert.equal(leafOf(agentNamed(data, id), FIELDS.topology).state, "pass");
  });

  check("disk-only and unregistered employee heartbeat units remain retired candidates", () => {
    const timer = unitsOf("stray-pm").timer;
    const service = unitsOf("alpha-pm").service;
    setState(mergeUnitSets(canonicalState(), {
      units: {
        [timer]: { Id: timer, LoadState: "loaded", UnitFileState: "disabled", ActiveState: "inactive", SubState: "dead" },
        [service]: { Id: service, LoadState: "not-found", UnitFileState: "", ActiveState: "inactive", SubState: "dead" },
      },
      unit_files: [
        { unit_file: timer, state: "disabled", preset: null },
        { unit_file: service, state: "static", preset: null },
      ],
    }));
    const data = systemdRun();
    const finding = hostNamed(data, "systemd.unregistered");
    assert.equal(finding.state, "warn");
    for (const name of [timer, service]) {
      const item = finding.items.find((item) => item.unit === name);
      assert.equal(item.class, "retired");
      assert.equal(item.guidance, "retirement");
      assert.equal(item.active, "inactive");
      assert.equal(item.sub, "dead");
    }
    assert.equal(finding.items.find((item) => item.unit === service).load, "not-found");
    assert.equal(leafOf(agentNamed(data, "alpha-pm"), FIELDS.topology).state, "pass");
  });

  check("failed and malformed retired-unit readings remain unable to assess with candidate names retained", () => {
    const unit = unitsOf("alpha-pm").timer;
    const shortTimeout = writeContract("retired-show-timeout", (document) => {
      document.service_manifest.probe.timeout_ms = 400;
    });
    const cases = [
      ["show-failed", { exit: 4 }, []],
      ["show-timeout", { delay_ms: 3000 }, ["--contract", shortTimeout]],
      ["show-malformed", { stdout: "unparseable\n" }, []],
      ["show-malformed", { stdout: `Id=${unit}\nLoadState=loaded\nUnitFileState=disabled\nSubState=dead\n` }, []],
      ["show-malformed", { stdout: `Id=${unit}\nLoadState=loaded\nUnitFileState=disabled\nActiveState=not a state\nSubState=dead\n` }, []],
    ];
    for (const [reason, classification, args] of cases) {
      setState({ ...canonicalState(), classification, unit_files: [
        ...canonicalState().unit_files,
        { unit_file: unit, state: "disabled", preset: null },
      ] });
      const data = systemdRun(args);
      const finding = hostNamed(data, "systemd.unregistered");
      assert.equal(finding.state, "error", finding.summary);
      assert.equal(data.systemd.unregistered.reason, reason);
      const item = finding.items.find((item) => item.unit === unit);
      assert.equal(item.class, "retired");
      assert.equal(item.unit_file, "disabled", "the independently observed listing is retained");
      assert.equal(item.active, classification.stdout?.includes("not a state") ? "unparsed" : null);
      assert.equal(leafOf(agentNamed(data, "alpha-pm"), FIELDS.topology).state, "pass");
      assert.equal(data.health.proven, false);
      assert.ok(data.probes.some((probe) => probe.id === "systemd:show:unregistered" && probe.outcome !== "ok"));
    }
  });

  check("retired reconcile declarations and state-file key shapes have no review requirement", () => {
    const policy = join(roleDirOf("alpha-pm"), "role.yaml");
    const state = join(roleDirOf("alpha-pm"), "runtime", "continuous-ticket-sentinel-state.json");
    const saved = readFileSync(policy, "utf8");
    try {
      for (const reconcile of [undefined, { enabled: true }, { enabled: false }, { enabled: false, explicit_opt_out: true }]) {
        writeFileSync(policy, YAML.stringify({ role: "pm", reconcile }));
        for (const body of [null, {}, { last_full_run_epoch: 1 }, { last_runner_completed_at: SECRET_SENTINEL }]) {
          if (body === null) rmSync(state, { force: true }); else writeFileSync(state, JSON.stringify(body));
          const before = snapshotTree("roles", reposRoot);
          setState(canonicalState());
          const data = systemdRun(["--agent", "alpha-pm"]);
          for (const field of FIELD_ORDER) assert.equal(leafOf(agentNamed(data, "alpha-pm"), field).state, "pass");
          assert.equal(JSON.stringify(data).includes(SECRET_SENTINEL), false);
          assert.deepEqual(snapshotTree("roles", reposRoot), before);
        }
      }
    } finally { writeFileSync(policy, saved); rmSync(state, { force: true }); }
  });

  check("malformed retired reconcile files are neither read nor required", () => {
    const policy = join(roleDirOf("alpha-pm"), "role.yaml");
    const saved = readFileSync(policy, "utf8");
    const state = join(roleDirOf("alpha-pm"), "runtime", "continuous-ticket-sentinel-state.json");
    try {
      writeFileSync(policy, "reconcile: [broken YAML\n");
      writeFileSync(state, "{not json\n");
      const before = snapshotTree("roles", reposRoot);
      setState(canonicalState());
      const data = systemdRun(["--agent", "alpha-pm"]);
      for (const field of FIELD_ORDER) assert.equal(leafOf(agentNamed(data, "alpha-pm"), field).state, "pass");
      assert.deepEqual(snapshotTree("roles", reposRoot), before);
    } finally { writeFileSync(policy, saved); rmSync(state, { force: true }); }
  });

  check("retired keys, retired units, duplicates and an absent host gateway are all topology", () => {
    const registry = join(temp, "topology-agents.yaml");
    const rows = AGENTS.map((agent) => {
      if (agent.name === "alpha-pm") {
        return { ...agent, rowOverrides: { systemd: { gateway_unit: HOST_GATEWAY, heartbeat_timer: unitsOf("alpha-pm").timer, checkpoint_timer: "hermes-alpha-pm-checkpoint.timer" } } };
      }
      if (agent.name === "bravo-pm") {
        return { ...agent, rowOverrides: { systemd: { gateway_unit: "hermes-bravo-pm-messaging.service", heartbeat_timer: unitsOf("bravo-pm").timer } } };
      }
      return agent;
    });
    writeAgentRegistry(registry, rows);

    const nowUs = monotonicNowUs();
    const retiredUnit = (unit, description) => ({
      units: { [unit]: { Id: unit, LoadState: "loaded", UnitFileState: "disabled", ActiveState: "inactive", SubState: "dead" } },
      list_units: [{ unit, load: "loaded", active: "inactive", sub: "dead", description }],
      unit_files: [{ unit_file: unit, state: "disabled", preset: null }],
    });
    const fleet = (...extra) => mergeUnitSets(
      { manager: { stdout: "running", exit: 0 } },
      ...AGENTS.map((agent) => agentUnits(agent.name, { nowUs })),
      ...extra,
    );
    setState(fleet(
      hostGateway({ nowUs, gatewayEnabled: true, gatewayActive: true }),
      // The retired consumer, still on disk for alpha.
      retiredUnit("hermes-alpha-pm-consumer.service", "retired consumer"),
      // The retired PER-AGENT gateway, still on disk for bravo: it can hijack the host role.
      retiredUnit("hermes-bravo-pm-gateway.service", "retired per-agent gateway"),
      // A unit bravo's ROW points at. It is not a gateway shape, so it is not a duplicate: the key is the defect.
      {
        units: { "hermes-bravo-pm-messaging.service": { Id: "hermes-bravo-pm-messaging.service", LoadState: "loaded", UnitFileState: "enabled", ActiveState: "active", SubState: "running" } },
        list_units: [{ unit: "hermes-bravo-pm-messaging.service", load: "loaded", active: "active", sub: "running", description: "second gateway" }],
        unit_files: [{ unit_file: "hermes-bravo-pm-messaging.service", state: "enabled", preset: null }],
      },
      // A SECOND unit with a gateway SHAPE for the same agent that is not a retired
      // candidate name -- another gateway racing the host one.
      {
        units: { "hermes-bravo-pm-secondary-gateway.service": { Id: "hermes-bravo-pm-secondary-gateway.service", LoadState: "loaded", UnitFileState: "enabled", ActiveState: "active", SubState: "running" } },
        list_units: [{ unit: "hermes-bravo-pm-secondary-gateway.service", load: "loaded", active: "active", sub: "running", description: "a second canonical-shaped gateway" }],
        unit_files: [{ unit_file: "hermes-bravo-pm-secondary-gateway.service", state: "enabled", preset: null }],
      },
    ));
    const data = status(cli(["review", "--domain", "systemd", "--json", "--agent-registry", registry]));

    const alpha = agentNamed(data, "alpha-pm");
    const alphaTopology = leafOf(alpha, FIELDS.topology);
    assert.equal(alphaTopology.state, "fail");
    assert.ok(detailsOf(alphaTopology).includes("registry-retired-key:gateway_unit"), JSON.stringify(detailsOf(alphaTopology)));
    assert.ok(detailsOf(alphaTopology).includes("registry-retired-key:checkpoint_timer"), JSON.stringify(detailsOf(alphaTopology)));
    assert.ok(detailsOf(alphaTopology).includes("retired-unit:hermes-alpha-pm-consumer.service"), JSON.stringify(detailsOf(alphaTopology)));
    assert.deepEqual(alpha.systemd.topology.extra, [{ unit: "hermes-alpha-pm-consumer.service", class: "retired" }]);

    const bravo = agentNamed(data, "bravo-pm");
    const bravoTopology = leafOf(bravo, FIELDS.topology);
    assert.equal(bravoTopology.state, "fail");
    assert.ok(detailsOf(bravoTopology).includes("registry-retired-key:gateway_unit"), JSON.stringify(detailsOf(bravoTopology)));
    assert.ok(detailsOf(bravoTopology).includes("retired-unit:hermes-bravo-pm-gateway.service"), JSON.stringify(detailsOf(bravoTopology)));
    assert.ok(detailsOf(bravoTopology).includes("duplicate-gateway:hermes-bravo-pm-secondary-gateway.service"), JSON.stringify(detailsOf(bravoTopology)));
    assert.equal(detailsOf(bravoTopology).some((detail) => detail.startsWith("misnamed-gateway")), false, "a host-gateway handbook never asks for a per-agent unit name");
    assert.deepEqual(bravo.systemd.topology.extra, [
      { unit: "hermes-bravo-pm-gateway.service", class: "retired" },
      { unit: "hermes-bravo-pm-secondary-gateway.service", class: "duplicate-gateway" },
    ], JSON.stringify(bravo.systemd.topology.extra));
    // Nothing here names the host unit as extra, retired or duplicate.
    for (const id of AGENT_IDS) assert.equal(JSON.stringify(agentNamed(data, id).systemd.topology.extra).includes(`"${HOST_GATEWAY}"`), false, id);

    const charlie = agentNamed(data, "charlie-pm");
    assert.equal(leafOf(charlie, FIELDS.topology).state, "pass");
    const echo = agentNamed(data, "echo-pm");
    assert.equal(leafOf(echo, FIELDS.topology).state, "pass", "an agent that declares nothing needs no unit of its own");

    // The host gateway absent: every agent is told so, because it IS the one unit they all depend on.
    setState(fleet());
    const absent = status(cli(["review", "--domain", "systemd", "--json", "--agent-registry", registry]));
    for (const id of AGENT_IDS) {
      const agent = agentNamed(absent, id);
      const topology = leafOf(agent, FIELDS.topology);
      assert.equal(topology.state, "fail", id);
      assert.ok(kindsOf(topology).includes("gateway-missing"), id);
      assert.deepEqual(kindsOf(leafOf(agent, FIELDS.gateway)), ["absent"], id);
      // The SEVERITY: a registered agent whose one gateway is missing is drift, not a warning.
      assert.equal(leafOf(agent, FIELDS.gateway).state, "fail", `${id}: a missing host gateway is drift, not a warning`);
      assert.deepEqual(agent.systemd.topology.installed, []);
      assert.deepEqual(agent.systemd.topology.missing, [HOST_GATEWAY]);
    }
  });

  // -- AC6: the unregistered sweep -------------------------------------------

  check("a historical heartbeat field never claims ownership of an installed retired unit", () => {
    const registry = join(temp, "legacy-other-employee.yaml");
    writeAgentRegistry(registry, AGENTS.map((a) => a.name === "alpha-pm" ? { ...a, rowOverrides: { systemd: { heartbeat_timer: unitsOf("delta-pm").timer } } } : a));
    setState(canonicalState({ "delta-pm": { present: { gateway: false, timer: true } } }));
    const data = status(cli(["review", "--domain", "systemd", "--json", "--agent-registry", registry]));
    const item = hostNamed(data, "systemd.unregistered").items.find((item) => item.unit === unitsOf("delta-pm").timer);
    assert.equal(item.class, "retired");
    assert.equal(item.correlated_profile, null);
    for (const id of ["alpha-pm", "delta-pm"]) assert.equal(leafOf(agentNamed(data, id), FIELDS.topology).state, "pass");
  });

  check("every unregistered hermes unit lands in one of five classes and is left alone", () => {
    const contract = writeContract("managed-unit", (document) => {
      document.classifications.managed_shared_service.entries.push({
        id: "fleet-observability-shim",
        kind: "shared-service",
        owner: "runtime-template",
        source: "units.hermes-observability.service",
        lifecycle_state: "managed",
        rationale: "An operator declared this unit and the control plane leaves it alone.",
        policy_domains: ["systemd"],
      });
    });
    const nowUs = monotonicNowUs();
    setState(mergeUnitSets(
      canonicalState({}),
      {
        units: {
          // A unit whose HERMES_HOME is the fleet root, not a profile.
          "hermes-dashboard.service": { Id: "hermes-dashboard.service", LoadState: "loaded", UnitFileState: "enabled", ActiveState: "active", SubState: "running", Environment: `HERMES_HOME=${fleetHome}`, Description: "hermes dashboard" },
          // A unit whose HERMES_HOME names an UNREGISTERED profile directory.
          "hermes-stray-pm-messaging.service": { Id: "hermes-stray-pm-messaging.service", LoadState: "loaded", UnitFileState: "enabled", ActiveState: "active", SubState: "running", Environment: `HERMES_HOME=${join(profileRoot, "stray-pm")}`, Description: "stray messaging unit" },
          // A retired shape the contract's own `retired[].detect` matches.
          "hermes-old-pm-consumer.service": { Id: "hermes-old-pm-consumer.service", LoadState: "not-found", UnitFileState: "", ActiveState: "inactive", SubState: "dead" },
          // A transient scope whose description names a REGISTERED profile.
          "hermes-worker-proc_x.scope": { Id: "hermes-worker-proc_x.scope", LoadState: "loaded", UnitFileState: "transient", ActiveState: "active", SubState: "running", Description: `[systemd-run] /usr/bin/zsh -lic "hermes --profile alpha-pm chat -Q --query-file ${join(temp, "q.txt")}"` },
          // The unit a `managed_shared_service` entry claims.
          "hermes-observability.service": { Id: "hermes-observability.service", LoadState: "loaded", UnitFileState: "enabled", ActiveState: "active", SubState: "running", Description: "declared shared service" },
        },
        list_units: [
          { unit: "hermes-dashboard.service", load: "loaded", active: "active", sub: "running", description: "hermes dashboard" },
          { unit: "hermes-stray-pm-messaging.service", load: "loaded", active: "active", sub: "running", description: "stray messaging unit" },
          { unit: "hermes-old-pm-consumer.service", load: "not-found", active: "inactive", sub: "dead", description: "" },
          { unit: "hermes-worker-proc_x.scope", load: "loaded", active: "active", sub: "running", description: `[systemd-run] hermes --profile alpha-pm chat` },
          { unit: "hermes-observability.service", load: "loaded", active: "active", sub: "running", description: "declared shared service" },
        ],
        unit_files: [
          { unit_file: "hermes-dashboard.service", state: "enabled", preset: null },
          { unit_file: "hermes-stray-pm-messaging.service", state: "enabled", preset: null },
          { unit_file: "hermes-worker-proc_x.scope", state: "transient", preset: null },
          { unit_file: "hermes-observability.service", state: "enabled", preset: null },
        ],
      },
    ));
    const unitDirBefore = snapshotTree("units", join(scratchHome, ".config", "systemd", "user"));
    const data = status(cli(["review", "--domain", "systemd", "--json", "--contract", contract]));
    // Captured BEFORE the delta run below, which spawns its own children.
    const sweepVerbs = fakeSystemctlVerbs(systemctlShim);

    const finding = hostNamed(data, "systemd.unregistered");
    assert.equal(finding.state, "warn", finding.summary);
    const byUnit = new Map(finding.items.map((item) => [item.unit, item]));
    assert.equal(byUnit.get("hermes-dashboard.service").class, "unclassified");
    assert.equal(byUnit.get("hermes-stray-pm-messaging.service").class, "profile-correlated");
    assert.equal(byUnit.get("hermes-stray-pm-messaging.service").correlated_profile, "stray-pm");
    assert.equal(byUnit.get("hermes-old-pm-consumer.service").class, "retired");
    assert.equal(byUnit.get("hermes-worker-proc_x.scope").class, "transient");
    assert.equal(byUnit.get("hermes-worker-proc_x.scope").correlated_profile, "alpha-pm");
    assert.equal(byUnit.get("hermes-observability.service").class, "managed-exception");
    for (const item of finding.items) {
      assert.equal(item.process_reference, "unobserved", `${item.unit}: process attribution is story 1.9`);
      assert.ok(typeof item.guidance === "string" && item.guidance.length > 0, `${item.unit} must carry guidance`);
    }
    assert.deepEqual(Object.keys(data.systemd.unregistered.by_class).sort(), [...UNREGISTERED_CLASSES].sort());
    assert.equal(data.systemd.unregistered.total, 5);
    assert.equal(data.systemd.unregistered.coverage, "swept");
    // A warn with no `allowed_warnings` ruling keeps the fleet from claiming
    // proof -- by design, and an operator ruling is the only thing that lifts
    // it. Proven by the DELTA rather than by the fleet's verdict: `charlie-pm`
    // has a real gateway failure in this fixture, so the verdict is `unhealthy`
    // for a reason that has nothing to do with the sweep.
    assert.equal(data.health.proven, false);
    const ruled = writeContract("unregistered-allowed", (document) => {
      document.classifications.managed_shared_service.entries.push({
        id: "fleet-observability-shim", kind: "shared-service", owner: "runtime-template",
        source: "units.hermes-observability.service", lifecycle_state: "managed",
        rationale: "An operator declared this unit and the control plane leaves it alone.",
        policy_domains: ["systemd"],
      });
      document.health_policy.allowed_warnings.push({
        rule_id: "systemd.unregistered",
        reason: "The operator has reviewed every unregistered hermes unit on this host and is leaving them alone.",
        owner: "suite",
      });
    });
    const lifted = status(cli(["review", "--domain", "systemd", "--json", "--contract", ruled]));
    const liftedFinding = hostNamed(lifted, "systemd.unregistered");
    assert.equal(liftedFinding.state, "warn", "the state is unchanged; only the AUTHORIZATION is new");
    assert.ok(liftedFinding.justification, "an allowed_warnings ruling must be named on the finding");
    assert.ok(lifted.health.unjustified < data.health.unjustified, `the ruling must remove one unjustified reading: ${data.health.unjustified} -> ${lifted.health.unjustified}`);
    // The manager was swept; the unit DIRECTORY was not touched.
    assert.deepEqual(snapshotTree("units", join(scratchHome, ".config", "systemd", "user")), unitDirBefore);

    // ONE extra child, and only because there was something to classify.
    assert.equal(sweepVerbs.filter((verb) => verb === "show").length, data.systemd.window.samples + 1, JSON.stringify(sweepVerbs));
  });

  check("a listing the manager answered but this run could not read is a FINDING, not a buried reason", () => {
    // Three shapes, one per code `listFleet` can produce with an available
    // manager. Before this the sweep failed silently: `systemd.manager` read
    // `pass`, no `systemd.unregistered` finding was emitted AT ALL, and the
    // only trace was `data.systemd.unregistered.reason` several levels down the
    // payload -- so the host findings showed a clean sweep of a manager nobody
    // swept. The fake has implemented `malformed` since the story landed and no
    // case had ever used it.
    const shortTimeout = writeContract("listing-timeout", (document) => {
      document.service_manifest.probe.timeout_ms = 400;
    });
    const cases = [
      ["listing-malformed", { ...canonicalState(), malformed: true }, []],
      ["listing-failed", { ...canonicalState(), listing: { exit: 4 } }, []],
      ["listing-timeout", { ...canonicalState(), listing: { delay_ms: 3000 } }, ["--contract", shortTimeout]],
    ];
    for (const [reason, state, extraArgs] of cases) {
      setState(state);
      resetFakeSystemctl(systemctlShim);
      const data = status(cli(["review", "--domain", "systemd", "--json", ...extraArgs]));
      // The manager itself ANSWERED: this is not a manager failure, and saying
      // it was would send an operator to the wrong place.
      assert.equal(data.systemd.manager.code, "available", reason);
      assert.equal(hostNamed(data, "systemd.manager").state, "pass", reason);
      // ... and the sweep is visibly absent.
      assert.equal(data.systemd.unregistered.coverage, "not-swept", reason);
      assert.equal(data.systemd.unregistered.reason, reason, reason);
      assert.equal(data.systemd.unregistered.total, 0, reason);
      const finding = hostNamed(data, "systemd.unregistered");
      assert.equal(finding.state, "error", `${reason}: an unreadable sweep is a collection failure, never a clean one`);
      assert.match(finding.summary, new RegExp(reason, "u"), finding.summary);
      assert.ok(finding.details.some((line) => line.includes(reason)), `${reason}: ${JSON.stringify(finding.details)}`);
      assert.equal(data.health.proven, false, reason);
      // The per-agent leaves are still READ: the units come from `show`, which
      // this failure did not touch.
      assert.equal(leafOf(agentNamed(data, "alpha-pm"), FIELDS.gateway).state, "pass", reason);
    }
  });

  check("a listing that hit the unit cap says the sweep saw only a prefix", () => {
    // `Listing.truncated` was written and read nowhere: over-cap units vanished
    // with no note, no probe reason and no field, while the sibling
    // `max_unregistered_units` cap IS reported.
    const capped = writeContract("small-max-units", (document) => {
      document.service_manifest.limits.max_units = 2;
    });
    // The one host gateway is a single unit, so the fleet needs two more to pass the cap.
    const filler = (unit) => ({
      units: { [unit]: { Id: unit, LoadState: "loaded", UnitFileState: "enabled", ActiveState: "active", SubState: "running" } },
      list_units: [{ unit, load: "loaded", active: "active", sub: "running", description: "filler" }],
      unit_files: [{ unit_file: unit, state: "enabled", preset: null }],
    });
    setState(mergeUnitSets(canonicalState(), filler("hermes-filler-one.service"), filler("hermes-filler-two.service")));
    resetFakeSystemctl(systemctlShim);
    const data = status(cli(["review", "--domain", "systemd", "--json", "--contract", capped]));
    assert.ok(
      data.truncated.some((note) => /more than 2 hermes-\* unit\(s\)/u.test(note)),
      `the cap must be reported: ${JSON.stringify(data.truncated)}`,
    );
    assert.ok(data.truncated.some((note) => note.startsWith("host[systemd.unregistered]")), JSON.stringify(data.truncated));
    // The uncapped run says nothing of the kind.
    setState(mergeUnitSets(canonicalState(), filler("hermes-filler-one.service"), filler("hermes-filler-two.service")));
    const whole = systemdRun();
    assert.equal(whole.truncated.some((note) => /more than \d+ hermes-\* unit\(s\)/u.test(note)), false, JSON.stringify(whole.truncated));
  });

  // -- AC7: the fleet-shared gateway and agent scope -------------------------

  check("the shared gateway IS the host gateway, correlated once, by name and by home", () => {
    setState(canonicalState());
    const data = systemdRun();
    const finding = hostNamed(data, "systemd.shared-gateway");
    assert.equal(finding.state, "pass", finding.summary);
    assert.deepEqual(data.systemd.shared, {
      coverage: "observed",
      unit: HOST_GATEWAY,
      profile: "fleet-bloodbank-gateway",
      state: "healthy",
      code: null,
    });
  });

  check("a registry naming a different shared unit is an identity mismatch", () => {
    const registry = join(temp, "mismatched-gateway.yaml");
    writeAgentRegistry(registry, AGENTS, { bloodbank: { ...GATEWAYS_BLOCK.bloodbank, systemd_unit: "hermes-some-other-gateway.service" } });
    setState(canonicalState());
    const data = status(cli(["review", "--domain", "systemd", "--json", "--agent-registry", registry]));
    assert.equal(data.systemd.shared.state, "identity-mismatch");
    assert.equal(data.systemd.shared.code, "identity-mismatch");
    assert.equal(hostNamed(data, "systemd.shared-gateway").state, "fail");
  });

  check("--agent lists nothing, correlates nothing, and shows only that agent's units", () => {
    setState(canonicalState());
    const data = systemdRun(["--agent", "alpha-pm"]);
    assert.equal(data.systemd.shared.coverage, "unobserved");
    assert.equal(data.systemd.unregistered.coverage, "not-swept");
    assert.equal(data.systemd.unregistered.reason, "agent-scope");
    assert.equal(data.host.some((finding) => finding.rule_id === "systemd.shared-gateway"), false, "an --agent run must not report a coverage it never collected");
    assert.equal(data.host.some((finding) => finding.rule_id === "systemd.unregistered"), false);
    assert.ok(hostNamed(data, "systemd.manager"), "the manager is reported in EVERY scope");

    const verbs = fakeSystemctlVerbs(systemctlShim);
    assert.equal(verbs.includes("list-units"), false, "an --agent run lists nothing");
    assert.equal(verbs.includes("list-unit-files"), false);
    const shows = fakeSystemctlInvocations(systemctlShim).filter((argv) => argv.includes("show"));
    assert.ok(shows.length > 0, "the agent's own units must still be sampled");
    const named = shows[0].filter((token) => token.startsWith("hermes-"));
    const allowed = new Set([
      ...Object.values(unitsOf("alpha-pm")),
      "hermes-alpha-pm-consumer.service", "hermes-alpha-pm-checkpoint.timer", "hermes-alpha-pm-checkpoint.service",
      "hermes-alpha-pm-gateway.service",
    ]);
    for (const unit of named) assert.ok(allowed.has(unit), `an --agent run must name only alpha-pm's units and its retired candidates, got ${unit}`);
    assert.equal(data.systemd.agents.selected, 1);
    assert.equal(data.systemd.agents.total_registered, AGENTS.length);
    assert.equal(data.systemd.agents.unobserved, AGENTS.length - 1);
  });

  check("--agent scope does not list duplicate gateways or retired heartbeat candidates", () => {
    // `duplicate-gateway` and the unit-file half of `registry-undeclared` both
    // come from the fleet listings, which an `--agent` run never spawns. That
    // is a real coverage difference and it was documented nowhere: the README
    // named only `shared.coverage` and `unregistered.coverage` as scope
    // dependent, so an operator reading a clean `--agent` topology leaf had no
    // way to know two of its codes could not fire at all.
    const registry = join(temp, "agent-scope-agents.yaml");
    // `charlie-pm` declares NO systemd key at all.
    writeAgentRegistry(registry, AGENTS);
    const second = {
      units: { "hermes-alpha-pm-second-gateway.service": { Id: "hermes-alpha-pm-second-gateway.service", LoadState: "loaded", UnitFileState: "enabled", ActiveState: "active", SubState: "running" } },
      list_units: [{ unit: "hermes-alpha-pm-second-gateway.service", load: "loaded", active: "active", sub: "running", description: "a second gateway" }],
      unit_files: [{ unit_file: "hermes-alpha-pm-second-gateway.service", state: "enabled", preset: null }],
    };
    setState(mergeUnitSets(canonicalState(), second));

    const fleetWide = status(cli(["review", "--domain", "systemd", "--json", "--agent-registry", registry]));
    assert.ok(
      detailsOf(leafOf(agentNamed(fleetWide, "alpha-pm"), FIELDS.topology)).includes("duplicate-gateway:hermes-alpha-pm-second-gateway.service"),
      JSON.stringify(detailsOf(leafOf(agentNamed(fleetWide, "alpha-pm"), FIELDS.topology))),
    );
    assert.equal(leafOf(agentNamed(fleetWide, "charlie-pm"), FIELDS.topology).state, "pass");

    setState(mergeUnitSets(canonicalState(), second));
    const alphaOnly = status(cli(["review", "--domain", "systemd", "--json", "--agent", "alpha-pm", "--agent-registry", registry]));
    assert.deepEqual(kindsOf(leafOf(agentNamed(alphaOnly, "alpha-pm"), FIELDS.topology)), [], "the duplicate is invisible without a listing");
    assert.deepEqual(agentNamed(alphaOnly, "alpha-pm").systemd.topology.extra, []);
    setState(mergeUnitSets(canonicalState(), second));
    const charlieOnly = status(cli(["review", "--domain", "systemd", "--json", "--agent", "charlie-pm", "--agent-registry", registry]));
    assert.equal(leafOf(agentNamed(charlieOnly, "charlie-pm"), FIELDS.topology).state, "pass");

  });

  // -- AC8: collection failures ----------------------------------------------

  check("no reachable user manager makes every leaf an error and samples nothing", () => {
    setState(canonicalState());
    // No `systemctl` on PATH at all, and a bus address that points at nothing.
    const emptyBin = join(shimRoot, "no-systemctl");
    mkdirSync(emptyBin, { recursive: true });
    const realGit = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
    if (!existsSync(join(emptyBin, "git"))) symlinkSync(realGit, join(emptyBin, "git"));
    resetFakeSystemctl(systemctlShim);
    const data = status(cli(["review", "--domain", "systemd", "--json"], { PATH: emptyBin }));

    for (const id of AGENT_IDS) {
      for (const field of FIELD_ORDER) {
        const leaf = leafOf(agentNamed(data, id), field);
        assert.equal(leaf.state, "error", `${id} ${field}`);
        assert.deepEqual(kindsOf(leaf), ["manager-unavailable"], `${id} ${field}`);
      }
      // Collection errors retain the canonical gateway name on both leaves.
      assertErrorLeavesNameTheirUnits(agentNamed(data, id), "manager-unavailable");
    }
    assert.equal(hostNamed(data, "systemd.manager").state, "error");
    assert.equal(data.systemd.manager.code, "manager-unavailable");
    assert.deepEqual(fakeSystemctlVerbs(systemctlShim), [], "the shim was not on PATH, so it recorded nothing");
    const probes = data.probes.filter((probe) => probe.kind === "systemd");
    assert.equal(probes.length, 1, `only the manager probe may run: ${JSON.stringify(probes)}`);
    assert.equal(probes[0].id, "systemd:is-system-running");
  });

  check("a manager this run could not reach leaves every other domain reading exactly as it did", () => {
    // The row's "registry/profile domains unaffected" clause, proven by
    // DIFFERENCE over two UNFILTERED runs whose only difference is the
    // manager's answer. Every other manager-failure case runs `--domain
    // systemd`, which never evaluates those domains at all -- so none of them
    // could have shown this in either direction.
    setState(canonicalState());
    resetFakeSystemctl(systemctlShim);
    const healthy = status(cli(["review", "--json"]));
    const reachable = healthy.agents.map((agent) => `${agent.agent_id} registry:${agent.domains.registry} profile:${agent.domains.profile}`);
    assert.ok(reachable.length === AGENTS.length && reachable.every((line) => !line.includes("undefined")), JSON.stringify(reachable));

    // `is-system-running` answering with an empty stdout: the matrix's own input.
    setState({ ...canonicalState(), manager: { stdout: "", exit: 1 } });
    const broken = status(cli(["review", "--json"]));
    assert.equal(broken.systemd.manager.code, "manager-unavailable");
    assert.equal(broken.systemd.manager.state, "unreachable");
    assert.equal(hostNamed(broken, "systemd.manager").state, "error");
    for (const id of AGENT_IDS) {
      for (const field of FIELD_ORDER) {
        assert.deepEqual(kindsOf(leafOf(agentNamed(broken, id), field)), ["manager-unavailable"], `${id} ${field}`);
        assert.equal(leafOf(agentNamed(broken, id), field).state, "error", `${id} ${field}`);
      }
      assertErrorLeavesNameTheirUnits(agentNamed(broken, id), "manager-unavailable");
    }
    assert.deepEqual(
      broken.agents.map((agent) => `${agent.agent_id} registry:${agent.domains.registry} profile:${agent.domains.profile}`),
      reachable,
      "a manager this run could not reach must not move a domain that never asked it anything",
    );
  });

  check("a manager that does not answer in time is a timeout, and the run still succeeds", () => {
    const contract = writeContract("short-timeout", (document) => {
      document.service_manifest.probe.timeout_ms = 300;
    });
    setState({ ...canonicalState(), manager: { stdout: "running", exit: 0, delay_ms: 3000 } });
    const started = Date.now();
    const data = status(cli(["review", "--domain", "systemd", "--json", "--contract", contract]));
    const elapsed = Date.now() - started;
    assert.equal(data.systemd.manager.code, "manager-timeout");
    assert.equal(hostNamed(data, "systemd.manager").state, "error");
    // PER AGENT, as the row says -- not on alpha-pm alone.
    for (const id of AGENT_IDS) {
      for (const field of FIELD_ORDER) {
        assert.deepEqual(kindsOf(leafOf(agentNamed(data, id), field)), ["manager-timeout"], `${id} ${field}`);
        assert.equal(leafOf(agentNamed(data, id), field).state, "error", `${id} ${field}`);
      }
      assertErrorLeavesNameTheirUnits(agentNamed(data, id), "manager-timeout");
    }
    // ZERO sampling, asserted over the whole invocation log and the probe
    // ledger rather than over `show` alone: a stray listing after a failed
    // probe would have passed the narrower check.
    assert.deepEqual(fakeSystemctlVerbs(systemctlShim), ["is-system-running"], "a failed manager probe skips every listing and every sample");
    assert.deepEqual(
      data.probes.filter((probe) => probe.kind === "systemd").map((probe) => `${probe.id}/${probe.outcome}/${probe.reason}`),
      ["systemd:is-system-running/timeout/manager-timeout"],
      JSON.stringify(data.probes.filter((probe) => probe.kind === "systemd")),
    );
    assert.ok(elapsed < 60_000, `the child must be killed at the declared budget, took ${elapsed} ms`);
  });

  check("a manager in a state the contract does not list is unavailable, and `degraded` is not", () => {
    setState({ ...canonicalState(), manager: { stdout: "offline", exit: 1 } });
    const offline = systemdRun();
    assert.equal(offline.systemd.manager.code, "manager-unavailable");
    assert.equal(offline.systemd.manager.state, "offline");

    setState({ ...canonicalState(), manager: { stdout: "degraded", exit: 1 } });
    const degraded = systemdRun();
    assert.equal(degraded.systemd.manager.code, "available", "degraded is an AVAILABLE manager: a failed unit elsewhere does not make the fleet unobservable");
    assert.equal(degraded.systemd.manager.state, "degraded");
    assert.equal(hostNamed(degraded, "systemd.manager").state, "pass");
  });

  check("a malformed property errors the host gateway's leaf and no other aspect", () => {
    setState(canonicalState({ host: { gatewayRestarts: "abc" } }));
    const data = systemdRun();
    const alpha = leafOf(agentNamed(data, "alpha-pm"), FIELDS.gateway);
    assert.equal(alpha.state, "error");
    assert.ok(detailsOf(alpha).includes("property-malformed:NRestarts"), JSON.stringify(detailsOf(alpha)));
    assert.equal(agentNamed(data, "alpha-pm").systemd.gateway.restarts, null);
    // Every agent reads the same unit, so every agent's gateway leaf says the same -- and nothing else moves.
    for (const id of AGENT_IDS) {
      assert.equal(leafOf(agentNamed(data, id), FIELDS.gateway).state, "error", id);
      assert.equal(leafOf(agentNamed(data, id), FIELDS.topology).state, "pass", `${id}: the unit is loaded, so topology is unaffected`);
    }
    assert.equal(data.systemd.manager.code, "available");

    // The matrix's OTHER input: a property the manager did not report at all.
    // The fake omits any property whose value is `undefined`, so this is a
    // `show` block that carries the unit and not its `ActiveState` -- which
    // the observer must refuse to read rather than coerce to `""` and report
    // `inactive` about a property nobody read.
    setState(canonicalState({ host: { gatewaySamples: [{ ActiveState: undefined }] } }));
    const missing = systemdRun();
    const alphaGateway = leafOf(agentNamed(missing, "alpha-pm"), FIELDS.gateway);
    assert.equal(alphaGateway.state, "error");
    assert.deepEqual(detailsOf(alphaGateway), ["property-malformed:ActiveState"], JSON.stringify(detailsOf(alphaGateway)));
    assert.equal(agentNamed(missing, "alpha-pm").systemd.gateway.active, null, "a property the manager did not report is null, never a word");

    // The GATEWAY's own numeric-parse site, which swallowed this silently:
    // `NaN` fails the `!== 0` test, so the unit read as a clean exit and the
    // summary carried `exec_status: null` with nothing to say why.
    setState(canonicalState({ host: { gatewayExecStatus: "abc" } }));
    const status2 = systemdRun();
    const execLeaf = leafOf(agentNamed(status2, "echo-pm"), FIELDS.gateway);
    assert.equal(execLeaf.state, "error");
    assert.ok(detailsOf(execLeaf).includes("property-malformed:ExecMainStatus"), JSON.stringify(detailsOf(execLeaf)));
    assert.equal(agentNamed(status2, "echo-pm").systemd.gateway.exec_status, null);

    // The CONTROL: an ABSENT unit reports every required property (systemd
    // prints all four for a `not-found` unit, with an empty UnitFileState),
    // so it must keep reading `absent` and never `property-malformed`.
    setState(canonicalState({ host: null }));
    const absent = systemdRun();
    const deltaGateway = leafOf(agentNamed(absent, "delta-pm"), FIELDS.gateway);
    assert.deepEqual(kindsOf(deltaGateway), ["absent"], "an absent unit is a complete reading of a unit that is not there");
    assert.equal(deltaGateway.state, "fail");
  });

  check("a fragment or a home outside the declared roots is unsafe, shown redacted", () => {
    // Both unsafe paths sit UNDER the scratch HOME on purpose: a sibling of
    // HOME (`<tmp>/elsewhere`) passes through `redactHome` verbatim, so the
    // row's "path shown redacted" half would have been asserted over a string
    // that never needed redacting.
    setState(canonicalState({ host: { gatewayFragment: join(scratchHome, "elsewhere", "hermes-gateway.service") } }));
    const fragment = systemdRun();
    const alphaGateway = leafOf(agentNamed(fragment, "alpha-pm"), FIELDS.gateway);
    assert.ok(kindsOf(alphaGateway).includes("fragment-unsafe"), JSON.stringify(kindsOf(alphaGateway)));
    assert.equal(alphaGateway.state, "fail", "an unsafe fragment is drift, not a warning");
    assert.match(
      alphaGateway.items.find((item) => item.kind === "fragment-unsafe").observed, /^~\/elsewhere\//u,
      "the path must be shown home-redacted",
    );

    setState(canonicalState({ host: { gatewayHome: join(scratchHome, "not-the-fleet-home") } }));
    const unsafeHome = systemdRun();
    const deltaGateway = leafOf(agentNamed(unsafeHome, "delta-pm"), FIELDS.gateway);
    assert.ok(kindsOf(deltaGateway).includes("home-unsafe"), JSON.stringify(kindsOf(deltaGateway)));
    assert.equal(deltaGateway.state, "fail");
    assert.equal(deltaGateway.items.find((item) => item.kind === "home-unsafe").observed, "~/not-the-fleet-home");
    assert.equal(agentNamed(unsafeHome, "delta-pm").systemd.gateway.home, "unsafe");

    // The POSITIVE control: a fragment inside the declared user unit
    // directory. The default fixture's `FragmentPath` is empty and
    // short-circuits, so nothing proved the allowlist ever ACCEPTS anything.
    setState(canonicalState({ host: { gatewayFragment: join(scratchHome, ".config", "systemd", "user", "hermes-gateway.service") } }));
    const accepted = leafOf(agentNamed(systemdRun(), "alpha-pm"), FIELDS.gateway);
    assert.equal(kindsOf(accepted).includes("fragment-unsafe"), false, "a fragment in the declared unit directory is accepted");
    assert.equal(accepted.state, "pass");

    // The RUNTIME control: `systemctl --user enable|link --runtime` installs
    // under `$XDG_RUNTIME_DIR/systemd/user`, and `enabled-runtime` /
    // `linked-runtime` are states this build already reads as legitimately
    // enabled -- so leaving that directory out of the safe set made the one
    // shape the enabled vocabulary explicitly allows read `fragment-unsafe`.
    setState(canonicalState({ host: { gatewayFragment: join(temp, "no-runtime", "systemd", "user", "hermes-gateway.service") } }));
    const runtime = leafOf(agentNamed(systemdRun(), "charlie-pm"), FIELDS.gateway);
    assert.equal(
      kindsOf(runtime).includes("fragment-unsafe"), false,
      `a runtime-installed fragment is accepted: ${JSON.stringify(detailsOf(runtime))}`,
    );

    // And a home that is a REAL profile home: the host gateway runs with the FLEET home, not any profile's.
    setState(canonicalState({ host: { gatewayHome: join(profileRoot, "bravo-pm") } }));
    const second = systemdRun();
    assert.equal(agentNamed(second, "alpha-pm").systemd.gateway.home, "mismatch");
    assert.ok(kindsOf(leafOf(agentNamed(second, "alpha-pm"), FIELDS.gateway)).includes("home-mismatch"));
  });

  check("an entrypoint that is not the host executable is unpinned", () => {
    const stray = join(scratchHome, ".local", "share", "hermes-agent", "releases", "def", ".venv", "bin", "hermes");
    // A gateway entered through an unpinned runtime executable.
    setState(canonicalState({ host: { gatewayExec: execLine(stray, "gateway", "run", "--replace") } }));
    const alpha = agentNamed(systemdRun(), "alpha-pm");
    assert.deepEqual(alpha.systemd.gateway.entrypoint, { family: "hermes-bin", pinned: false });
    assert.ok(kindsOf(leafOf(alpha, FIELDS.gateway)).includes("entrypoint-unpinned"));
    assert.equal(leafOf(alpha, FIELDS.gateway).state, "fail", "an unpinned entrypoint is drift, not a warning");

    // The ROW's own hermes.bin is not what the host gateway is pinned to: service_model.host.exec_bin is.
    setState(canonicalState({ host: { gatewayExec: execLine(HERMES_BIN, "gateway", "run", "--replace") } }));
    const rowBin = agentNamed(systemdRun(), "delta-pm");
    assert.deepEqual(rowBin.systemd.gateway.entrypoint, { family: "hermes-bin", pinned: false });
    assert.ok(kindsOf(leafOf(rowBin, FIELDS.gateway)).includes("entrypoint-unpinned"));

    // The host executable itself is pinned.
    setState(canonicalState({ host: { gatewayExec: execLine(HOST_EXEC_BIN, "gateway", "run") } }));
    const pinned = agentNamed(systemdRun(), "delta-pm");
    assert.deepEqual(pinned.systemd.gateway.entrypoint, { family: "hermes-bin", pinned: true });
    assert.equal(kindsOf(leafOf(pinned, FIELDS.gateway)).includes("entrypoint-unpinned"), false);

    // A file whose name merely ENDS with the launcher's is not the launcher.
    // The family was matched by bare suffix, so `foo-credential-launch.sh`
    // anywhere on disk read as a launcher -- the one family this build is
    // willing to call pinned when it resolves.
    setState(canonicalState({ host: { gatewayExec: execLine(join(scratchHome, "elsewhere", "foo-credential-launch.sh"), "gateway") } }));
    const lookalike = agentNamed(systemdRun(), "alpha-pm");
    assert.deepEqual(lookalike.systemd.gateway.entrypoint, { family: "other", pinned: false }, "a name that merely ends with the launcher's is another program");
  });

  check("a verified channel with no identity fields and no delta reference says both", () => {
    const registry = join(temp, "unbacked-verified.yaml");
    writeAgentRegistry(registry, AGENTS.map((agent) => (
      agent.name === "bravo-pm" ? { ...agent, telegram: "verified", identity: false } : agent
    )));
    setState(canonicalState());
    const data = status(cli(["review", "--domain", "systemd", "--json", "--agent-registry", registry]));
    const gateway = leafOf(agentNamed(data, "bravo-pm"), FIELDS.gateway);
    assert.equal(gateway.state, "fail");
    assert.ok(detailsOf(gateway).includes("channel-identity-incomplete:telegram"), JSON.stringify(detailsOf(gateway)));
    assert.ok(detailsOf(gateway).includes("channel-secret-unreferenced:telegram"), JSON.stringify(detailsOf(gateway)));
    // NAMES only: the environment key names reach the item, no value ever does.
    assert.equal(JSON.stringify(gateway).includes(SECRET_SENTINEL), false);
  });

  check("a channel the operator parked (offline) reads as deferred: pinned off passes, an unpinned one is named", () => {
    // `flume channel offline` records provisioning_status: offline. The handbook lists it among the
    // deferred statuses, so a parked channel is visible and judged like a deferred one: the gateway
    // must not be trying to connect it, and the delta must pin it off. It is never "undeclared".
    const registry = join(temp, "parked-offline.yaml");
    writeAgentRegistry(registry, AGENTS.map((agent) => (
      agent.name === "bravo-pm" || agent.name === "charlie-pm" ? { ...agent, telegram: "offline" } : agent
    )));
    setState(canonicalState({}));
    const data = status(cli(["review", "--domain", "systemd", "--json", "--agent-registry", registry]));
    const bravo = agentNamed(data, "bravo-pm");
    assert.equal(bravo.systemd.capability.declared, "deferred");
    assert.equal(bravo.systemd.capability.platforms.telegram, "deferred");
    assert.equal(leafOf(bravo, FIELDS.gateway).state, "pass", JSON.stringify(detailsOf(leafOf(bravo, FIELDS.gateway))));
    const charlie = leafOf(agentNamed(data, "charlie-pm"), FIELDS.gateway);
    assert.ok(detailsOf(charlie).includes("platform-enablement-inherited:telegram"), "a parked channel the delta does not pin off still inherits the fleet base's enablement");
    assert.equal(detailsOf(charlie).some((detail) => detail === "channel-undeclared"), false);
  });

  check("an undeclared row is not judged against the host gateway, up or down", () => {
    for (const host of [{}, { gatewayEnabled: false, gatewayActive: false }]) {
      setState(canonicalState({ host }));
      const gateway = leafOf(agentNamed(systemdRun(), "echo-pm"), FIELDS.gateway);
      assert.equal(gateway.state, "pass", "a row that declares nothing is served by no channel, so the host unit is not its drift");
      assert.deepEqual(kindsOf(gateway), []);
    }
  });

  check("a deferred row is not failed by the host gateway, up or down", () => {
    // `bravo-pm` pins BOTH platforms false in its delta, so nothing can move its gateway
    // leaf: the host unit serves other profiles and is rightly enabled and running.
    for (const host of [{}, { gatewayEnabled: false, gatewayActive: false }]) {
      setState(canonicalState({ host }));
      const bravo = agentNamed(systemdRun(), "bravo-pm");
      const gateway = leafOf(bravo, FIELDS.gateway);
      assert.deepEqual(kindsOf(gateway), []);
      assert.equal(gateway.state, "pass");
      assert.equal(bravo.systemd.capability.declared, "deferred");
    }
  });

  check("a deferred platform is flagged inherited only when the fleet base actually enables it", () => {
    const basePath = join(fleetHome, "config.yaml");
    const savedBase = readFileSync(basePath, "utf8");
    const deltaPath = join(profileRoot, "charlie-pm", "config.delta.yaml");
    const savedDelta = readFileSync(deltaPath, "utf8");
    try {
      // The base ENABLES telegram, so `charlie-pm`'s empty delta inherits it --
      // and `slack`, deferred on the same row and enabled by nobody, is NOT
      // flagged: there is no enablement to pin away, and an item there would be
      // asking an operator to disable something nothing enables.
      setState(canonicalState());
      const inherited = systemdRun();
      const gateway = leafOf(agentNamed(inherited, "charlie-pm"), FIELDS.gateway);
      assert.deepEqual(detailsOf(gateway), ["platform-enablement-inherited:telegram"], JSON.stringify(detailsOf(gateway)));
      assert.equal(gateway.state, "fail");
      assert.equal(gateway.items[0].observed, "inherited");
      assert.equal(gateway.items[0].desired, "platforms.telegram.enabled: false");

      // THE CONTROL. The same delta-empty agent against a base that disables
      // telegram: the item is a claim about the base, and the base no longer
      // makes it. Nothing about the delta, the row or the unit changed.
      writeFileSync(basePath, YAML.stringify({ ...baseConfig(), platforms: { telegram: { enabled: false } } }), "utf8");
      const disabledBase = systemdRun();
      const control = leafOf(agentNamed(disabledBase, "charlie-pm"), FIELDS.gateway);
      assert.deepEqual(kindsOf(control), [], JSON.stringify(detailsOf(control)));
      assert.equal(control.state, "pass", "a deferred platform nothing enables needs no pin");

      // And a delta that pins the platform ON is still flagged against that
      // same base: what the item reports is the EFFECTIVE enablement, and the
      // delta is the half that wins when it has an opinion.
      writeFileSync(deltaPath, YAML.stringify({ platforms: { telegram: { enabled: true } } }), "utf8");
      const pinnedOn = systemdRun();
      const explicit = leafOf(agentNamed(pinnedOn, "charlie-pm"), FIELDS.gateway);
      assert.deepEqual(detailsOf(explicit), ["platform-enablement-inherited:telegram"]);
      assert.equal(explicit.items[0].observed, "true", "a delta that pins it on is not inheriting anything");
    } finally {
      writeFileSync(basePath, savedBase, "utf8");
      writeFileSync(deltaPath, savedDelta, "utf8");
    }
  });

  check("a unit-file state in neither vocabulary is said out loud, and the code names the deciding item", () => {
    // `static`, `generated` and `indirect` are none of enabled, disabled or
    // masked: nobody disabled a static unit, so a host gateway in that
    // state is not "correctly disabled" -- it is a reading this vocabulary
    // cannot classify, and the observer says so instead of passing.
    setState(canonicalState({ host: { gatewayFileState: "static", gatewayActive: false } }));
    const data = systemdRun();

    const alphaGateway = leafOf(agentNamed(data, "alpha-pm"), FIELDS.gateway);
    assert.deepEqual(kindsOf(alphaGateway).slice(0, 3), [
      "unit-file-state-unclassified", "verified-channel-gateway-disabled", "verified-channel-gateway-inactive",
    ], JSON.stringify(kindsOf(alphaGateway)));
    assert.equal(alphaGateway.state, "fail");
    assert.match(alphaGateway.items[0].observed, /static/u);
    // `desired` is clipped to 64 characters with no marker, so it has to FIT:
    // spelling both vocabularies here ended the sentence mid-word in the one
    // item whose job is to name the vocabulary the reading fell outside of.
    assert.ok(alphaGateway.items[0].desired.length <= 64, `desired is clipped at 64: ${alphaGateway.items[0].desired}`);
    assert.match(alphaGateway.items[0].desired, /enabled or a disabled UnitFileState$/u, alphaGateway.items[0].desired);
    // The CODE names the item that DECIDED the state. `items[0]` here is the
    // `warn` this case just added, so a build that reports the first item would
    // paint `gw unit-file-state-unclassified:static` beside a `fail` caused by
    // something else entirely.
    assert.equal(
      agentNamed(data, "alpha-pm").systemd.gateway.code, "verified-channel-gateway-disabled",
      "the gateway code must name the item whose own rank is the leaf's state",
    );
    assert.equal(kindsOf(alphaGateway)[0], "unit-file-state-unclassified", "and the warn really is first in the list");

    // On a DEFERRED row the same state is the whole finding: warn, because
    // nothing is proven either way -- not the pass it used to read.
    setState(canonicalState({ host: { gatewayFileState: "generated" } }));
    const generated = systemdRun();
    const bravoGateway = leafOf(agentNamed(generated, "bravo-pm"), FIELDS.gateway);
    assert.deepEqual(kindsOf(bravoGateway), ["unit-file-state-unclassified"], JSON.stringify(detailsOf(bravoGateway)));
    assert.equal(bravoGateway.state, "warn");
    assert.equal(detailsOf(bravoGateway)[0], "unit-file-state-unclassified:generated");
    assert.equal(agentNamed(generated, "bravo-pm").systemd.gateway.code, "unit-file-state-unclassified:generated");
    // And the ordinary enabled/disabled readings are untouched.
    setState(canonicalState());
    const ordinary = systemdRun();
    assert.equal(leafOf(agentNamed(ordinary, "charlie-pm"), FIELDS.gateway).state, "fail");
    assert.equal(kindsOf(leafOf(agentNamed(ordinary, "delta-pm"), FIELDS.gateway)).includes("unit-file-state-unclassified"), false);
  });

  check("the human review presents gateway health and retired cleanup without a heartbeat health cell", () => {
    setState(canonicalState({ "alpha-pm": { present: { gateway: false, timer: true }, timerEnabled: false } }));
    const data = systemdRun();
    assert.equal(leafOf(agentNamed(data, "alpha-pm"), FIELDS.gateway).state, "pass");
    assert.equal(hostNamed(data, "systemd.unregistered").items[0].class, "retired");
    resetFakeSystemctl(systemctlShim);
    const out = cli(["review", "--domain", "systemd"]).stdout;
    assert.match(out, /gw active/u);
    assert.match(out, /retired/u);
    assert.doesNotMatch(out, /hb |heartbeat healthy/u);
  });

  check("a failed gateway result, an exec status and an unloadable unit each say which", () => {
    // Four codes the README promises and no case drove. Every knob already
    // existed on the fixture; nothing had ever passed one.
    setState(canonicalState({ host: { gatewayResult: "exit-code" } }));
    const result = systemdRun();
    const alphaGateway = leafOf(agentNamed(result, "alpha-pm"), FIELDS.gateway);
    assert.ok(detailsOf(alphaGateway).includes("result-not-success:exit-code"), JSON.stringify(detailsOf(alphaGateway)));
    assert.equal(alphaGateway.state, "fail");
    assert.equal(agentNamed(result, "alpha-pm").systemd.gateway.result, "exit-code");

    setState(canonicalState({ host: { gatewayExecStatus: "3" } }));
    const exec = systemdRun();
    const deltaGateway = leafOf(agentNamed(exec, "delta-pm"), FIELDS.gateway);
    assert.ok(detailsOf(deltaGateway).includes("exec-status:3"), JSON.stringify(detailsOf(deltaGateway)));
    assert.equal(agentNamed(exec, "delta-pm").systemd.gateway.exec_status, 3);

    setState(canonicalState({ host: { gatewayResult: "signal" } }));
    assert.equal(agentNamed(systemdRun(), "charlie-pm").systemd.gateway.result, "signal");

    // A unit the manager knows and cannot load is neither absent nor readable:
    // it stops the gateway reading right there, with the load state named.
    setState(canonicalState({ host: { gatewayLoad: "error" } }));
    const load = systemdRun();
    const echoGateway = leafOf(agentNamed(load, "echo-pm"), FIELDS.gateway);
    assert.deepEqual(detailsOf(echoGateway), ["load-error:error"], JSON.stringify(detailsOf(echoGateway)));
    assert.equal(echoGateway.state, "fail");
    assert.equal(agentNamed(load, "echo-pm").systemd.gateway.load, "error");
  });

  check("a leftover heartbeat service on disk is retired regardless of its completed result", () => {
    setState(canonicalState({ "alpha-pm": { present: { gateway: false, service: true }, serviceActive: "active", serviceSub: "exited" } }));
    const data = systemdRun();
    const item = hostNamed(data, "systemd.unregistered").items.find((item) => item.unit === unitsOf("alpha-pm").service);
    assert.equal(item.class, "retired");
    assert.equal(item.active, "active");
    assert.equal(item.sub, "exited");
    assert.equal(leafOf(agentNamed(data, "alpha-pm"), FIELDS.gateway).state, "pass");
    assert.equal("heartbeat" in agentNamed(data, "alpha-pm").systemd, false);
  });

  check("a quoted Environment value is read whole, not truncated at its first space", () => {
    // systemd prints a value containing a space QUOTED. Splitting the line on
    // whitespace truncated `HERMES_HOME` at the space -- and the truncation
    // here lands exactly on this agent's real profile home, so the observer
    // reported `matches` for a unit rooted somewhere else entirely: a false
    // PASS, which is the worst shape this bug can take.
    const home = `${join(fleetHome, "dir")} extra/elsewhere`;
    setState(canonicalState({
      host: {
        gatewayEnvironment: `"HERMES_HOME=${home}" HERMES_BIN=${HERMES_BIN}`,
      },
    }));
    const data = systemdRun();
    const alpha = agentNamed(data, "alpha-pm");
    assert.equal(alpha.systemd.gateway.home, "mismatch", "the whole quoted value is the home, and it is not the host gateway's");
    assert.notEqual(alpha.systemd.gateway.home, "unsafe", "the value is still inside the fleet home");
    const item = leafOf(alpha, FIELDS.gateway).items.find((entry) => entry.kind === "home-mismatch");
    assert.ok(item, JSON.stringify(kindsOf(leafOf(alpha, FIELDS.gateway))));
    assert.match(item.observed, /extra\/elsewhere$/u, `the item must carry the whole path: ${item.observed}`);
  });

  // -- AC9: rule agreement ---------------------------------------------------

  const SENTINEL_PASS = { id: "systemd.sentinel", title: "Hermes systemd/sentinel units enabled + active", status: "pass", summary: "Hermes user units match each role's declared service state", details: [], fixable: true, scope: "host" };
  const SENTINEL_FAIL = { id: "systemd.sentinel", title: "Hermes systemd/sentinel units enabled + active", status: "fail", summary: "1 systemd parity issue(s) detected", details: ["hermes-gateway.service should be enabled+active (the one host gateway that serves every profile; restart only via hermes-gateway-restart)"], fixable: true, scope: "host" };  const PARITY_PASS = { id: "hermes.registry-parity", title: "Fleet registry matches .project.json", status: "pass", summary: "Fleet registry is in parity", details: [], fixable: true, scope: "host" };
  // A REAL failing parity rule, worded as `src/parity/rules.ts` words it. The
  // `fail` arm of `systemdParityVerdict` had never executed: every fixture used
  // PARITY_PASS, so the retired-key/retired-unit half of the shared subset was
  // compared in one direction only.
  const PARITY_FAIL = {
    id: "hermes.registry-parity", title: "Fleet registry matches .project.json (no duplicate or stale agents)",
    status: "fail", summary: "1 registry parity issue(s) detected",
    details: ["registry entry for bravo-pm carries retired systemd.checkpoint_timer; the fleet-shared Bloodbank gateway owns command ingress"],
    fixable: true, scope: "host",
  };

  check("the rule-agreement bridge is pinned to the words the rules actually produce", () => {
    // The two pattern lists in `status.ts` are hand-copies of details built in
    // `src/parity/rules.ts`. Nothing tied them together, so rewording a rule
    // would silently turn every real disagreement into `not_compared` -- or
    // raise a spurious GATING one -- with no test red anywhere.
    const status = readFileSync(join(PKG, "src", "org", "status.ts"), "utf8");
    const rules = readFileSync(join(PKG, "src", "parity", "rules.ts"), "utf8");
    const literals = (constant) => {
      const hit = new RegExp(`${constant}: readonly RegExp\\[\\] = \\[([^\\]]*)\\]`, "u").exec(status);
      assert.ok(hit, `${constant} must be declared as a list of patterns`);
      return [...hit[1].matchAll(/\/\^?([^/]+?)\/u/gu)].map((match) => match[1].replaceAll("\\", ""));
    };
    const patterns = [...literals("SYSTEMD_RULE_DETAIL_PATTERNS"), ...literals("SYSTEMD_PARITY_DETAIL_PATTERNS")];
    assert.equal(patterns.length, 6, JSON.stringify(patterns));
    for (const literal of patterns) {
      assert.ok(rules.includes(literal), `src/parity/rules.ts no longer produces "${literal}"; the agreement bridge is comparing against a string nothing emits`);
    }
    // And the fixtures this suite drives are worded the same way.
    for (const detail of [...SENTINEL_FAIL.details, ...PARITY_FAIL.details]) {
      assert.ok(
        patterns.some((literal) => detail.includes(literal)),
        `the fixture detail ${JSON.stringify(detail)} matches none of the build's patterns`,
      );
    }
  });

  check("a FAILING parity rule the observer cannot see is a disagreement in the other direction", () => {
    const shim = entry("parity-fail", syntheticReport([SENTINEL_PASS, PARITY_FAIL]));
    // `bravo-pm` is canonical: five clean leaves, no retired key, no retired
    // unit. The rule says the registry carries one. Both readings are kept.
    setState(canonicalState());
    resetFakeSystemctl(systemctlShim);
    const data = status(cli(["review", "--live", "--json", "--agent", "bravo-pm"], { PJ_FLEET_CLI_ENTRY: shim }));
    for (const field of FIELD_ORDER) assert.equal(leafOf(agentNamed(data, "bravo-pm"), field).state, "pass", field);
    const disagreement = data.findings.find((finding) => finding.code === "systemd-rule-disagreement" && finding.agent_id === "bravo-pm");
    assert.ok(disagreement, `expected a disagreement, got ${JSON.stringify(data.findings.map((f) => `${f.code}/${f.agent_id}`))}`);
    assert.match(disagreement.detail, /report fail while the systemd observer finds no drift/u, disagreement.detail);
    assert.equal(disagreement.gating, true);
    assert.deepEqual(data.systemd.rule_agreement, { compared: 1, agree: 0, disagree: 1, not_compared: 0 });
  });

  check("a rule that passes where the observer reads enablement drift is a recorded disagreement", () => {
    const shim = entry("sentinel-pass", syntheticReport([SENTINEL_PASS, PARITY_PASS]));
    // The host gateway is DISABLED and inactive: exactly what the sentinel reads
    // (it must be enabled+active) and claims is fine.
    setState(canonicalState({ host: { gatewayEnabled: false, gatewayActive: false } }));
    const data = status(cli(["review", "--live", "--json"], { PJ_FLEET_CLI_ENTRY: shim }));
    const disagreement = data.findings.find((finding) => finding.code === "systemd-rule-disagreement" && finding.agent_id === "alpha-pm");
    assert.ok(disagreement, `expected a disagreement, got ${JSON.stringify(data.findings.map((f) => `${f.code}/${f.agent_id}`))}`);
    assert.equal(disagreement.gating, true);
    // `severity` is the inventory-finding axis (`error`); the STATUS priority
    // axis it maps onto is the `high` this story asked for.
    assert.equal(disagreement.severity, "error");
    assert.equal(disagreement.status_severity, "high");
    assert.match(disagreement.detail, /systemd\.sentinel/u);
    // The DIRECTION, not just the two fixed halves of the sentence: with the
    // two interpolations swapped the detail still names the rule and still ends
    // "both readings are kept", and an operator would be told the opposite of
    // what happened.
    assert.match(disagreement.detail, /report pass while the systemd observer finds drift/u, disagreement.detail);
    assert.match(disagreement.detail, /both readings are kept/u);
    assert.ok(data.systemd.rule_agreement.disagree >= 1, JSON.stringify(data.systemd.rule_agreement));
  });

  check("a topology code the parity rule also reads is compared, and a passing rule there disagrees", () => {
    const shim = entry("parity-pass-topology", syntheticReport([SENTINEL_PASS, PARITY_PASS]));
    // The only divergence is a retired consumer unit on disk -- a TOPOLOGY
    // code, and one `hermes.registry-parity` reads. Every other leaf of this
    // agent is clean, so nothing else can be producing the disagreement, and
    // the topology half of the shared subset was driven by no case before.
    setState(mergeUnitSets(canonicalState(), {
      units: {
        "hermes-delta-pm-consumer.service": {
          Id: "hermes-delta-pm-consumer.service", LoadState: "loaded", UnitFileState: "disabled",
          ActiveState: "inactive", SubState: "dead",
        },
      },
      list_units: [{ unit: "hermes-delta-pm-consumer.service", load: "loaded", active: "inactive", sub: "dead", description: "retired consumer" }],
      unit_files: [{ unit_file: "hermes-delta-pm-consumer.service", state: "disabled", preset: null }],
    }));
    const data = status(cli(["review", "--live", "--json", "--agent", "delta-pm"], { PJ_FLEET_CLI_ENTRY: shim }));
    const topology = leafOf(agentNamed(data, "delta-pm"), FIELDS.topology);
    assert.deepEqual(detailsOf(topology), ["retired-unit:hermes-delta-pm-consumer.service"], JSON.stringify(detailsOf(topology)));
    const disagreement = data.findings.find((finding) => finding.code === "systemd-rule-disagreement" && finding.agent_id === "delta-pm");
    assert.ok(disagreement, `expected a disagreement, got ${JSON.stringify(data.findings.map((f) => `${f.code}/${f.agent_id}`))}`);
    assert.equal(disagreement.gating, true);
    assert.deepEqual(data.systemd.rule_agreement, { compared: 1, agree: 0, disagree: 1, not_compared: 0 });
  });

  check("drift outside the rules' coverage is not compared in either direction", () => {
    const shim = entry("sentinel-pass-2", syntheticReport([SENTINEL_PASS, PARITY_PASS]));
    // The ONLY divergence is an unstable window, which neither rule reads.
    setState(canonicalState({
      host: { gatewaySamples: [{}, { ActiveState: "activating", SubState: "auto-restart" }, {}] },
    }));
    const data = status(cli(["review", "--live", "--json"], { PJ_FLEET_CLI_ENTRY: shim }));
    assert.equal(data.findings.some((finding) => finding.code === "systemd-rule-disagreement" && finding.agent_id === "alpha-pm"), false,
      "an unstable window is coverage neither rule ever had");
    assert.ok(data.systemd.rule_agreement.not_compared >= 1, JSON.stringify(data.systemd.rule_agreement));

    // PINNED, over one selected agent. On the five-agent fleet `charlie-pm` and
    // `echo-pm` land in `not_compared` for their own reasons, so a fleet-wide
    // `>= 1` never showed that the UNSTABLE WINDOW is what lands there.
    setState(canonicalState({
      host: { gatewaySamples: [{}, { ActiveState: "activating", SubState: "auto-restart" }, {}] },
    }));
    const only = status(cli(["review", "--live", "--json", "--agent", "alpha-pm"], { PJ_FLEET_CLI_ENTRY: shim }));
    assert.ok(kindsOf(leafOf(agentNamed(only, "alpha-pm"), FIELDS.gateway)).includes("unstable"));
    assert.deepEqual(only.systemd.rule_agreement, { compared: 0, agree: 0, disagree: 0, not_compared: 1 });

    // The clause names three code families; each one isolated on the agent
    // whose ONLY divergence is of that family. A SCHEDULE code: `bravo-pm` is
    // correctly deferred, so its off-policy timer is the whole divergence.
    setState(canonicalState({ host: { gatewayExec: execLine("/other/hermes", "gateway") } }));
    const schedule = status(cli(["review", "--live", "--json", "--agent", "alpha-pm"], { PJ_FLEET_CLI_ENTRY: shim }));
    assert.ok(kindsOf(leafOf(agentNamed(schedule, "alpha-pm"), FIELDS.gateway)).includes("entrypoint-unpinned"));
    assert.deepEqual(schedule.systemd.rule_agreement, { compared: 0, agree: 0, disagree: 0, not_compared: 1 });

    // And the control: an agent with no drift at all is compared, and agrees with a passing rule.
    setState(canonicalState());
    const clean = status(cli(["review", "--live", "--json", "--agent", "echo-pm"], { PJ_FLEET_CLI_ENTRY: shim }));
    assert.deepEqual(kindsOf(leafOf(agentNamed(clean, "echo-pm"), FIELDS.gateway)), []);
    assert.equal(clean.systemd.rule_agreement.disagree, 0, JSON.stringify(clean.systemd.rule_agreement));
  });

  check("a rule and the observer that agree are counted as agreeing", () => {
    const shim = entry("sentinel-fail", syntheticReport([SENTINEL_FAIL, PARITY_PASS]));
    setState(canonicalState({ host: { gatewayEnabled: false, gatewayActive: false } }));
    const data = status(cli(["review", "--live", "--json"], { PJ_FLEET_CLI_ENTRY: shim }));
    assert.ok(data.systemd.rule_agreement.agree >= 1, JSON.stringify(data.systemd.rule_agreement));
    assert.equal(data.findings.some((finding) => finding.code === "systemd-rule-disagreement" && finding.agent_id === "alpha-pm"), false);
  });

  // -- exceptions ------------------------------------------------------------

  check("an agent_exceptions ruling flips a drifted agent to exception and leaves health.healthy alone", () => {
    setState(canonicalState({ host: { gatewayEnabled: false, gatewayActive: false } }));
    const before = systemdRun();
    assert.equal(agentNamed(before, "alpha-pm").member_class, "unhealthy");
    assert.equal(before.systemd.agents.drifted >= 1, true);

    const ruled = writeContract("systemd-exception", (document) => {
      document.health_policy.agent_exceptions = [
        { domain: "systemd", agent_id: "alpha-pm", reason: "the operator runs this gateway by hand", owner: "suite" },
      ];
    });
    const after = status(cli(["review", "--domain", "systemd", "--json", "--contract", ruled]));
    const excepted = agentNamed(after, "alpha-pm");
    const gateway = leafOf(excepted, FIELDS.gateway);
    assert.equal(gateway.state, "fail", "the state is unchanged; only the AUTHORIZATION is new");
    assert.ok(gateway.justification, "the ruling must be named on the observation");
    assert.equal(gateway.justification.kind, "exception");
    assert.equal(gateway.justification.policy, "health_policy.agent_exceptions[0]");
    assert.equal(excepted.member_class, "exception");
    assert.ok(after.systemd.agents.exception_authorized >= 1, JSON.stringify(after.systemd.agents));
    assert.equal(after.health.healthy, before.health.healthy, "a ruling must not change health.healthy");
  });

  check("a ruling never excuses a collection error", () => {
    const ruled = writeContract("systemd-exception-error", (document) => {
      document.health_policy.agent_exceptions = [
        { domain: "systemd", agent_id: "alpha-pm", reason: "the operator runs this gateway by hand", owner: "suite" },
      ];
    });
    setState(canonicalState({ host: { gatewayRestarts: "abc" } }));
    const data = status(cli(["review", "--domain", "systemd", "--json", "--contract", ruled]));
    const gateway = leafOf(agentNamed(data, "alpha-pm"), FIELDS.gateway);
    assert.equal(gateway.state, "error");
    assert.equal(gateway.justification, null, "an error is this run failing to read, which no ruling can excuse");
  });

  // -- the domain gate and the manifest gate ---------------------------------

  check("--domain registry spawns no systemctl at all", () => {
    setState(canonicalState());
    resetFakeSystemctl(systemctlShim);
    const data = status(cli(["review", "--domain", "registry", "--json"]));
    assert.deepEqual(fakeSystemctlVerbs(systemctlShim), [], "a registry-only run must not touch the user manager");
    assert.deepEqual(data.probes.filter((probe) => probe.kind === "systemd"), []);
    assert.equal(data.systemd, null, "data.systemd is null when the domain was not selected");
    for (const agent of data.agents) assert.equal(agent.systemd, null);
  });

  check("a contract with no service_manifest reports two unsupported leaves and blocks proof", () => {
    const schema4 = writeContract("schema-4", (document) => {
      delete document.service_manifest;
      document.schema_version = 4;
      document.compatibility.max_schema_version = 4;
      // A schema-4 contract still carries the systemd deferral it had then.
      document.health_policy.deferred_capabilities = document.health_policy.deferred_capabilities
        .filter((entry) => entry.domain !== "systemd");
    });
    setState(canonicalState());
    resetFakeSystemctl(systemctlShim);
    const data = status(cli(["review", "--domain", "systemd", "--json", "--contract", schema4]));
    assert.equal(data.contract_version.length > 0, true);
    for (const id of AGENT_IDS) {
      for (const field of FIELD_ORDER) {
        const leaf = leafOf(agentNamed(data, id), field);
        assert.equal(leaf.state, "unsupported", `${id} ${field}`);
        assert.match(leaf.summary, /service_manifest/u, `${id} ${field} must name the block it lacks`);
        // The capability is what the POLICY would join on. The tracked policy
        // declares no `systemd`/`systemd.manifest` deferral, so the observation
        // is unjustified and blocks proof -- which is the difference between a
        // gap somebody signed off and a gap that authorized itself.
        assert.equal(leaf.justification, null, "nothing in the policy authorizes it");
        assert.notEqual(leaf.applicability, "deferred", `${id} ${field}`);
      }
      assert.equal(agentNamed(data, id).systemd, null);
    }
    assert.ok(data.health.unjustified > 0);
    assert.equal(data.systemd.manager.code, "manifest-undeclared");
    assert.equal(data.host.some((finding) => finding.rule_id.startsWith("systemd.")), false, "no manifest, no host finding");
    assert.deepEqual(fakeSystemctlVerbs(systemctlShim), [], "with no manifest there is nothing to sample");
    // And the SAME observation with a policy entry declaring the gap is
    // justified: remove the entry and it goes back to blocking proof.
    const declared = writeContract("schema-4-declared", (document) => {
      delete document.service_manifest;
      document.schema_version = 4;
      document.compatibility.max_schema_version = 4;
      document.health_policy.deferred_capabilities = document.health_policy.deferred_capabilities
        .filter((entry) => entry.domain !== "systemd")
        .concat([{ domain: "systemd", capability: "systemd.manifest", reason: "This deployment declares no canonical service state to prove.", owner_story: "1.8" }]);
    });
    const authorized = status(cli(["review", "--domain", "systemd", "--json", "--contract", declared]));
    const leaf = leafOf(agentNamed(authorized, "alpha-pm"), FIELDS.gateway);
    assert.equal(leaf.state, "unsupported", "the state is unchanged; only the AUTHORIZATION is new");
    assert.ok(leaf.justification, "a declared deferral must name the entry that authorizes it");
    assert.equal(leaf.justification.kind, "deferred_capability");
    assert.equal(leaf.applicability, "deferred");
  });

  // -- contract negatives: ONE rule each --------------------------------------

  const serviceRejects = (label, mutate, path, message) => {
    check(`the contract validator refuses ${label}`, () => {
      const contract = writeContract(`reject-${label.replace(/[^a-z0-9]+/giu, "-")}`, mutate);
      const parsed = envelope(cli(["handbook", "validate", "--contract", contract, "--json"]));
      assert.equal(errorCode(parsed), "INVALID_INPUT");
      const details = parsed.error.details ?? {};
      assert.equal(details.diagnostic_count, 1, `each negative must trip EXACTLY one rule: ${JSON.stringify(details)}`);
      // `fleet status` reports the FIRST diagnostic only (sorted by path), so a
      // mutation that broke two rules would be satisfied by whichever sorted
      // first and would prove nothing about the rule it meant to trip.
      assert.equal(details[`0:${path}`] !== undefined, true, `expected a diagnostic at ${path}, got ${JSON.stringify(details)}`);
      assert.match(details[`0:${path}`], message, details[`0:${path}`]);
    });
  };

  serviceRejects("an unknown service_manifest key", (document) => {
    document.service_manifest.sample_forever = true;
  }, "service_manifest.sample_forever", /unknown service_manifest key/u);

  serviceRejects("a window of zero samples", (document) => {
    document.service_manifest.stabilization.samples = 0;
  }, "service_manifest.stabilization.samples", /at least 1/u);

  serviceRejects("an enabled_path that names no platform", (document) => {
    document.service_manifest.messaging.enabled_path = "platforms.telegram.enabled";
  }, "service_manifest.messaging.enabled_path", /\{platform\} placeholder/u);

  serviceRejects("a retired candidate that is the host gateway unit", (document) => {
    document.service_manifest.unregistered.retired_candidates[0] = document.service_model.host.gateway_unit;
  }, "service_manifest.unregistered.retired_candidates[0]", /\{agent_id\} placeholder/u);

  serviceRejects("a secret_env for a platform the manifest does not declare", (document) => {
    document.service_manifest.messaging.secret_env.discord = ["DISCORD_BOT_TOKEN"];
  }, "service_manifest.messaging.secret_env.discord", /not a declared messaging platform/u);

  // `messaging.secret_env` is the ONE path in the whole contract grammar where
  // a credential-shaped KEY is allowed to sit -- the structure stage exempts it
  // from `SECRET_KEY` -- so the entire bound on it is this rule. Nothing else
  // catches a value here: no `SECRET_VALUE` pattern matches a bare lower-case
  // token, so weakening or deleting the `ENV_KEY` check would let a contract
  // carrying a real token validate, commit and ship.
  serviceRejects("a secret_env entry that is a value rather than an environment key", (document) => {
    document.service_manifest.messaging.secret_env.telegram = ["hunter2istheworstpassword"];
  }, "service_manifest.messaging.secret_env.telegram[0]", /secret_env must name environment keys, not values/u);

  serviceRejects("a multi-sample window with no wait between samples", (document) => {
    document.service_manifest.stabilization.interval_ms = 0;
  }, "service_manifest.stabilization.interval_ms", /must be positive when samples is greater than 1/u);

  serviceRejects("an env allowlist with no PATH", (document) => {
    document.service_manifest.probe.env_allowlist = document.service_manifest.probe.env_allowlist.filter((key) => key !== "PATH");
  }, "service_manifest.probe.env_allowlist", /must carry PATH/u);

  serviceRejects("a limit above this build's ceiling", (document) => {
    document.service_manifest.limits.max_units = 100_000;
  }, "service_manifest.limits.max_units", /ceiling/u);

  serviceRejects("a probe timeout too short for any child to answer", (document) => {
    document.service_manifest.probe.timeout_ms = 5;
  }, "service_manifest.probe.timeout_ms", /at least 100/u);

  check("the tracked contract validates at schema 5 and declares no systemd deferral", () => {
    const parsed = envelope(cli(["handbook", "validate", "--json"]));
    assert.equal(parsed.ok, true, JSON.stringify(parsed.error));
    assert.equal(parsed.data.schema_version, 5);
    const document = contractDocument();
    assert.equal(document.compatibility.max_schema_version, 5);
    assert.equal(
      document.health_policy.deferred_capabilities.some((entry) => entry.capability === "unit_topology"),
      false,
      "the unit_topology deferral is gone: the observer answers it",
    );
    // The manifest's own shape, pinned so a silent edit is visible.
    assert.deepEqual(document.service_manifest.messaging.platforms, ["telegram", "slack"]);
    assert.equal(document.service_manifest.entrypoint.home_env, "HERMES_HOME");
    assert.equal(document.service_manifest.entrypoint.launcher, ".scripts/credential-launch.sh");
    assert.deepEqual(document.service_manifest.unregistered.retired_candidates, [
      "hermes-{agent_id}-heartbeat.service", "hermes-{agent_id}-heartbeat.timer",
      "hermes-{agent_id}-consumer.service", "hermes-{agent_id}-checkpoint.timer", "hermes-{agent_id}-checkpoint.service",
      "hermes-{agent_id}-gateway.service",
    ]);
  });

  // -- payload guarantees ----------------------------------------------------

  check("two runs over one fixed manager state produce byte-identical data", () => {
    setState(canonicalState());
    const first = systemdRun();
    const second = systemdRun();
    assert.equal(JSON.stringify(first), JSON.stringify(second), "data must be byte-identical across two runs over unchanged state");
  });

  check("the payload survives a pipe larger than the pipe buffer, complete", () => {
    setState(canonicalState());
    resetFakeSystemctl(systemctlShim);
    const outFile = join(temp, "systemd-payload.json");
    const result = spawnSync("sh", ["-c", `${JSON.stringify(process.execPath)} ${JSON.stringify(CLI)} review --json | cat > ${JSON.stringify(outFile)}`], {
      cwd: workdir, encoding: "utf8", timeout: 180_000, maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, ...isolation },
    });
    assert.equal(result.status, 0, result.stderr);
    const text = readFileSync(outFile, "utf8");
    assert.ok(Buffer.byteLength(text) > 64 * 1024, `the payload must exceed the pipe buffer to prove anything, got ${Buffer.byteLength(text)} bytes`);
    const parsed = JSON.parse(text);
    assert.equal(parsed.ok, true);
    assert.ok(parsed.data.systemd, "data.systemd must survive the pipe");
    for (const agent of parsed.data.agents) assert.ok(agent.systemd, `${agent.agent_id} must carry its systemd summary`);
  });

  check("no credential, no absolute home path and no unit-file body reaches stdout", () => {
    setState(canonicalState({
      host: { gatewayExec: execLine(HOST_EXEC_BIN, "gateway", `--token=${SECRET_SENTINEL}`) },
      extra: [{
        units: {
          "hermes-leaky.scope": {
            Id: "hermes-leaky.scope", LoadState: "loaded", UnitFileState: "transient", ActiveState: "active", SubState: "running",
            Description: `[systemd-run] /usr/bin/zsh -lic "TOKEN=${SECRET_SENTINEL} hermes --profile alpha-pm chat"`,
          },
        },
        list_units: [{ unit: "hermes-leaky.scope", load: "loaded", active: "active", sub: "running", description: `[systemd-run] /usr/bin/zsh -lic "TOKEN=${SECRET_SENTINEL} hermes --profile alpha-pm chat"` }],
        unit_files: [{ unit_file: "hermes-leaky.scope", state: "transient", preset: null }],
      }],
    }));
    const result = cli(["review", "--domain", "systemd", "--json"]);
    assert.equal(result.stdout.includes(SECRET_SENTINEL), false, "a credential reached stdout");
    assert.equal(result.stdout.includes("op://"), false, "an op:// reference reached stdout");
    assert.equal(result.stdout.includes(`/home/${userInfo().username}`), false, "an absolute home path reached stdout");
    // And the human report, which paints the same values.
    const human = cli(["review", "--domain", "systemd"]);
    assert.equal(human.stdout.includes(SECRET_SENTINEL), false, "a credential reached the human report");
    const data = status(result);
    const leaky = hostNamed(data, "systemd.unregistered").items.find((item) => item.unit === "hermes-leaky.scope");
    assert.ok(leaky, "the transient scope must still be classified");
    assert.equal(leaky.class, "transient");
    assert.equal(leaky.correlated_profile, "alpha-pm", "an exact --profile token still correlates");
  });

  check("the human report carries a systemd cell and a domains block", () => {
    setState(canonicalState({ host: { gatewayEnabled: false, gatewayActive: false } }));
    resetFakeSystemctl(systemctlShim);
    const out = cli(["review", "--domain", "systemd"]).stdout;
    assert.match(out, /manager running/u, "the domains block must name the manager");
    assert.match(out, /window 3 sample\(s\)/u, "and the window it sampled over");
    assert.match(out, /shared gateway \w+/u, "the host gateway is the shared gateway");
    assert.match(out, /capability \d+ active, \d+ deferred/u);
    assert.match(out, /gw verified-channel-gateway-disabled/u, "the agent cell must name the gateway's code");
    assert.doesNotMatch(out, /hb |heartbeat healthy/u);
  });

  await checkAsync("the MCP adapter reports byte-identical data", async () => {
    setState(canonicalState());
    resetFakeSystemctl(systemctlShim);
    const cliData = status(cli(["review", "--domain", "systemd", "--json"]));
    const transport = new StdioClientTransport({
      command: process.execPath, args: [MCP], cwd: workdir,
      env: { ...process.env, ...isolation },
    });
    const client = new Client({ name: "pjan110-suite", version: "0.0.0" });
    await client.connect(transport);
    try {
      const result = await client.callTool({ name: "flume_review", arguments: { domain: "systemd" } });
      const parsed = JSON.parse(result.content[0].text);
      assert.equal(parsed.ok, true, JSON.stringify(parsed.error));
      assert.deepEqual(parsed.data.systemd, cliData.systemd, "data.systemd must be identical on both adapters");
      for (const agent of parsed.data.agents) {
        assert.deepEqual(agent.systemd, cliData.agents.find((item) => item.agent_id === agent.agent_id).systemd, `${agent.agent_id}`);
      }
    } finally {
      await client.close();
    }
  });

  // -- registration ----------------------------------------------------------

  check("the runner knows about systemd health", () => {
    const runner = readFileSync(join(ROOT, "scripts", "run-tests.mjs"), "utf8");
    assert.ok(runner.includes("fleet-systemd-regressions"), "the suite must be registered in scripts/run-tests.mjs");
  });

  check("the fake tells the sampled window from the classification show by SIZE, and the two sets still straddle it", () => {
    // The fake has to know which `show` advances its scripted window. It used
    // to ask `properties.includes("NRestarts")` -- a PRODUCTION constant --
    // so dropping that property from the observer would have frozen every
    // window at sample 0, made every stability claim vacuously unanimous, and
    // left this suite green. The marker is now the fake's own threshold, and
    // this is the assertion that keeps it a real separator.
    const source = readFileSync(join(PKG, "src", "org", "systemd.ts"), "utf8");
    const names = (constant) => {
      const hit = new RegExp(`${constant} = \\[([^\\]]*)\\]`, "u").exec(source);
      assert.ok(hit, `${constant} must be declared as a list`);
      return [...hit[1].matchAll(/"([^"]+)"/gu)].map((match) => match[1]);
    };
    const sampled = names("SYSTEMD_SHOW_PROPERTIES");
    const classify = names("SYSTEMD_CLASSIFY_PROPERTIES");
    assert.ok(
      sampled.length > FAKE_SAMPLED_PROPERTY_FLOOR,
      `the sampled show asks for ${sampled.length} properties, which no longer clears the fake's floor of ${FAKE_SAMPLED_PROPERTY_FLOOR}`,
    );
    assert.ok(
      classify.length <= FAKE_SAMPLED_PROPERTY_FLOOR,
      `the classification show asks for ${classify.length} properties, which now clears the fake's floor of ${FAKE_SAMPLED_PROPERTY_FLOOR}`,
    );
  });

  check("both adapters carry the same status remediation, and neither promises a systemd observer that now exists", () => {
    // Story 1.8 edited this sentence in BOTH adapters (systemd left the list of
    // observers this release does not have). Nothing asserted the pair, so the
    // two copies could drift into telling a CLI caller and an MCP caller
    // different things about the same fleet.
    const line = (path) => {
      const source = readFileSync(join(PKG, "src", "org", path), "utf8");
      const hit = /"(Review data\.health\.unobserved:[^"]*)"/u.exec(source);
      assert.ok(hit, `${path} must carry the unobserved-domains remediation`);
      return hit[1];
    };
    const cliLine = line("cli.ts");
    assert.equal(cliLine, line("mcp.ts"), "the two adapters must give the same next action for the same fleet");
    assert.equal(/systemd/u.test(cliLine), false, "systemd is observed in this release; the remediation must not still name it");
    assert.match(cliLine, /Bloodbank liveness has no observer/u, "and it must name the one domain that still owes an observer");
  });

  check("the observer's read verbs and item vocabulary are exported and spelled the same in source", () => {
    const source = readFileSync(join(PKG, "src", "org", "systemd.ts"), "utf8");
    const verbs = /SYSTEMD_READ_VERBS = \[([^\]]*)\]/u.exec(source);
    assert.ok(verbs, "SYSTEMD_READ_VERBS must be declared as a list");
    assert.deepEqual([...verbs[1].matchAll(/"([^"]+)"/gu)].map((match) => match[1]), READ_VERBS);
    // Nothing in the module may name a mutation verb at all: the guard in
    // `systemctlArgv` is a runtime refusal, and this is the source-level one.
    for (const mutation of MUTATION_VERBS) {
      assert.equal(new RegExp(`"${mutation}"`, "u").test(source), false, `src/fleet/systemd.ts must not name systemctl ${mutation}`);
    }
    const types = readFileSync(join(PKG, "src", "org", "types.ts"), "utf8");
    const classes = /FLEET_SYSTEMD_UNREGISTERED_CLASSES = \[([^\]]*)\]/u.exec(types);
    assert.deepEqual([...classes[1].matchAll(/"([^"]+)"/gu)].map((match) => match[1]), UNREGISTERED_CLASSES);
    // Vocabulary with no emit site asks every consumer to handle a case this
    // build cannot produce. Both extra classes are emitted by `inspectAgent`
    // and both are asserted by the topology case.
    const extras = /FLEET_SYSTEMD_EXTRA_CLASSES = \[([^\]]*)\]/u.exec(types);
    assert.deepEqual([...extras[1].matchAll(/"([^"]+)"/gu)].map((match) => match[1]), EXTRA_CLASSES);
    for (const klass of EXTRA_CLASSES) {
      assert.ok(new RegExp(`class: "${klass}"`, "u").test(source), `nothing in the observer emits the extra class ${klass}`);
    }
    // Every item kind is NAMED by the observer -- some literally on a push,
    // some as the value of a `kind` variable a collection gate chooses. A kind
    // that appears in neither is vocabulary nothing can produce.
    const emitted = `${source}${readFileSync(join(PKG, "src", "org", "status.ts"), "utf8")}`;
    for (const kind of [...(/FLEET_SYSTEMD_ITEM_KINDS = \[([^\]]*)\]/u.exec(types)[1]).matchAll(/"([^"]+)"/gu)].map((match) => match[1])) {
      assert.ok(emitted.includes(`"${kind}"`), `the item kind ${kind} is exported vocabulary with no emit site`);
    }
  });

  // -- the live fleet ---------------------------------------------------------

  check("on the real fleet the observer's reading agrees with an independent systemctl show", () => {
    if (!existsSync(REAL_AGENT_REGISTRY) || !existsSync(REAL_PROJECT_REGISTRY)) {
      skipCase("live systemd", "this host has no live fleet registry");
    }
    const manager = spawnSync("systemctl", ["--user", "is-system-running"], { encoding: "utf8", timeout: 20_000 });
    const managerState = (manager.stdout ?? "").trim();
    if (!["running", "degraded", "starting", "maintenance"].includes(managerState)) {
      skipCase("live systemd", `this host's user manager reports ${managerState || "nothing"}`);
    }
    const unitDir = join(REAL_HOME, ".config", "systemd", "user");
    const fragmentHash = () => {
      const names = existsSync(unitDir) ? readdirSync(unitDir).filter((name) => name.startsWith("hermes-")).sort() : [];
      const digest = createHash("sha256");
      // By CONTENT, never by `ls` metadata: a heartbeat tick every 60 s or a
      // concurrent `fleet:sync` moves an mtime while proving nothing about a
      // read-only observer, and a content hash fails only on a real write.
      for (const name of names) {
        const path = join(unitDir, name);
        try { if (lstatSync(path).isFile()) digest.update(name).update(readFileSync(path)); } catch { digest.update(`${name}:unreadable`); }
      }
      return digest.digest("hex");
    };
    const before = fragmentHash();

    const result = spawnSync(process.execPath, [CLI, "review", "--domain", "systemd", "--json"], {
      cwd: ROOT, encoding: "utf8", timeout: 180_000, maxBuffer: 64 * 1024 * 1024, env: process.env,
    });
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.ok, true, JSON.stringify(parsed.error));
    const data = parsed.data;
    assert.equal(data.systemd.manager.code, "available", `the live manager reported ${data.systemd.manager.state}`);

    // An INDEPENDENT reading of the employee and shared gateways, compared field by field.
    const registry = YAML.parse(readFileSync(REAL_AGENT_REGISTRY, "utf8"));
    const liveIds = Object.keys(registry.agents ?? {});
    const liveId = liveIds.includes("pjangler-pm") ? "pjangler-pm" : liveIds[0];
    assert.ok(liveId, "the live registry must carry at least one agent");
    if (liveId !== "pjangler-pm") {
      // Said out loud rather than degraded quietly: the field-by-field
      // comparison below is about whichever agent this is, and a reader of the
      // log has to know it was not the one the spec names.
      console.log(`       live: pjangler-pm is not on this host; the parser comparison ran against ${liveId}`);
    }
    const sharedUnit = data.systemd.shared.unit;
    const units = [unitsOf(liveId).gateway, sharedUnit].filter(Boolean);
    const show = spawnSync("systemctl", [
      "--user", "show", "--no-pager", "-p", "Id,LoadState,UnitFileState,ActiveState,SubState,Result,ExecMainStatus,NRestarts", ...units,
    ], { encoding: "utf8", timeout: 30_000, env: { ...process.env, SYSTEMD_PAGER: "", SYSTEMD_COLORS: "0", LC_ALL: "C" } });
    assert.equal(show.status, 0, show.stderr);
    const observed = new Map();
    for (const block of show.stdout.split(/\n[ \t]*\n/u)) {
      const map = new Map();
      for (const line of block.split("\n")) {
        const at = line.indexOf("=");
        if (at > 0) map.set(line.slice(0, at), line.slice(at + 1));
      }
      if (map.has("Id")) observed.set(map.get("Id"), map);
    }
    const agent = data.agents.find((item) => item.agent_id === liveId);
    assert.ok(agent?.systemd, `${liveId} must carry a systemd summary`);
    // Compare the continuously running gateway against an independent read.
    const compare = (view, map, label) => {
      assert.equal(view.load, map.get("LoadState"), `${label} LoadState`);
      const file = map.get("UnitFileState");
      assert.equal(view.unit_file, file === "" ? null : file, `${label} UnitFileState`);
      assert.equal(view.active, map.get("ActiveState"), `${label} ActiveState`);
      assert.equal(view.sub, map.get("SubState"), `${label} SubState`);
    };
    compare(agent.systemd.gateway, observed.get(unitsOf(liveId).gateway), `${liveId} gateway`);
    assert.equal(agent.systemd.gateway.result, observed.get(unitsOf(liveId).gateway).get("Result"), "gateway Result");
    assert.equal(String(agent.systemd.gateway.restarts), observed.get(unitsOf(liveId).gateway).get("NRestarts"), "gateway NRestarts");
    if (sharedUnit && observed.has(sharedUnit)) {
      const sharedMap = observed.get(sharedUnit);
      const enabled = ["enabled", "enabled-runtime", "linked", "linked-runtime", "alias"].includes(sharedMap.get("UnitFileState"));
      const healthy = enabled && sharedMap.get("ActiveState") === "active" && sharedMap.get("SubState") === "running";
      assert.equal(data.systemd.shared.state === "healthy", healthy, `the shared gateway reading must agree with ${sharedUnit}`);
    }

    // Every unit file the manager knows is OWNED, a retired candidate, the
    // shared unit, or listed as unregistered -- the CLASS is asserted, never a
    // count: the transient `hermes-worker-proc_*.scope` units are `systemd-run`
    // wrappers around live calls and appear and vanish on their own.
    const files = spawnSync("systemctl", ["--user", "list-unit-files", "hermes-*", "--output=json", "--no-pager", "--plain", "--no-legend"], {
      encoding: "utf8", timeout: 30_000, env: { ...process.env, SYSTEMD_PAGER: "", SYSTEMD_COLORS: "0", LC_ALL: "C" },
    });
    if (files.status === 0) {
      const listed = JSON.parse(files.stdout).map((row) => row.unit_file);
      const owned = new Set();
      for (const id of Object.keys(registry.agents ?? {})) {
        owned.add(unitsOf(id).gateway);
        for (const suffix of ["consumer.service", "checkpoint.timer", "checkpoint.service"]) owned.add(`hermes-${id}-${suffix}`);
      }
      if (sharedUnit) owned.add(sharedUnit);
      const reported = new Set((data.host.find((f) => f.rule_id === "systemd.unregistered")?.items ?? []).map((item) => item.unit));
      const orphans = listed.filter((unit) => !owned.has(unit) && !reported.has(unit));
      assert.deepEqual(orphans, [], `every hermes unit file must be owned or reported: ${orphans.join(", ")}`);
    }

    // THE STORY'S OWN PROBLEM STATEMENT, asserted. The comparison above proves
    // the PARSER agrees with systemd field by field; it says nothing about the
    // eight named drifts this story exists to surface, so `deferred-but-enabled`
    // could have stopped firing for `pjangler-pm` with this case still green.
    // Each reading is guarded on the agent being present on THIS host and skips
    // out loud when it is not -- never silently, and never by pretending the
    // fleet is the fixture.
    const byId = new Map(data.agents.map((item) => [item.agent_id, item]));
    const liveLeaf = (id, field) => {
      const record = byId.get(id);
      if (record === undefined) return null;
      const found = (record.observations ?? []).find((item) => item.source === "fleet-systemd" && item.field === field);
      return found ?? null;
    };
    const liveCodes = (id, field) => (liveLeaf(id, field)?.items ?? []).map((item) => item.detail ?? item.kind);
    const liveExpectations = [
      // A gateway enabled and active for an agent whose row declares its
      // channels deferred, and whose empty delta inherits the base's enablement.
      ["pjangler-pm", FIELDS.gateway, ["deferred-but-enabled", "deferred-but-active"]],
      // A verified-Telegram agent whose gateway is disabled.
      ["drumjangler-pm", FIELDS.gateway, ["verified-channel-gateway-disabled"]],
      // A gateway entered from an executable the registry does not pin.
      //
      // Only `entrypoint-unpinned` is asserted. This agent is also
      // restart-looping, but `unstable` comes and goes between samples, and an
      // assertion on a flapping code is a test that fails on timing.
      //
      // Executable pinning remains a gateway requirement after retirement.
      ["automatic-ai-pm", FIELDS.gateway, ["entrypoint-unpinned"]],
      // A deferred agent whose empty delta inherits the fleet base's telegram.
      ["ssbnk-pm", FIELDS.gateway, ["platform-enablement-inherited:telegram"]],
      // A registered agent with no units at all.
      ["delonet-director", FIELDS.gateway, ["absent"]],
    ];
    let liveAsserted = 0;
    for (const [id, field, codes] of liveExpectations) {
      if (!byId.has(id)) { skip("live systemd", `${id} is not registered on this host; its matrix row is proven only by its scripted analogue`); continue; }
      const leaf = liveLeaf(id, field);
      assert.ok(leaf, `${id} must carry the ${field} observation`);
      for (const code of codes) {
        assert.ok(liveCodes(id, field).includes(code), `${id} ${field}: expected ${code}, read ${JSON.stringify(liveCodes(id, field))}`);
      }
      assert.equal(leaf.state, "fail", `${id} ${field}`);
      liveAsserted += 1;
    }
    if (liveAsserted === 0) {
      // Every named agent skipped out loud above, so this host runs a different
      // fleet. That is not a defect in the observer and must not be a red
      // suite -- the case's own promise is that a missing agent SKIPS.
      skipCase("live systemd", "this host's registry names none of the five agents the matrix rows annotate");
    }
    if (byId.has("delonet-director")) {
      for (const field of [FIELDS.gateway]) {
        assert.deepEqual(liveCodes("delonet-director", field), ["absent"], `delonet-director ${field}`);
      }
    }
    if (byId.has("ssbnk-pm")) {
      assert.equal(liveCodes("ssbnk-pm", FIELDS.gateway).filter((code) => code.startsWith("platform-enablement-inherited")).length, 1,
        "exactly one platform inherits enablement: the base enables telegram and nothing else");
    }
    // CORRELATION, not fleet health. Asserting the shared gateway is `healthy`
    // made a stopped Bloodbank unit -- an operator's runtime decision, on a
    // machine this suite does not own -- a red suite. What is always true, and
    // what this story owns, is that the host finding agrees with the reading it
    // is built from.
    for (const employee of data.agents) {
      assert.equal("heartbeat" in employee.systemd, false);
      assert.equal(employee.observations.some((o) => /heartbeat/u.test(o.field ?? "")), false);
    }
    const sharedFinding = hostNamed(data, "systemd.shared-gateway");
    assert.equal(
      sharedFinding.state,
      data.systemd.shared.state === "healthy" ? "pass" : data.systemd.shared.state === "error" || data.systemd.shared.state === "unobserved" ? "error" : "fail",
      `the shared-gateway finding must agree with data.systemd.shared.state (${data.systemd.shared.state})`,
    );
    if (data.systemd.shared.state !== "healthy") {
      skip("live systemd", `the fleet-shared Bloodbank gateway reads ${data.systemd.shared.state} on this host; its matrix row is proven by the scripted case`);
    }
    // The manager was asserted `available` at the top of this case, so the
    // finding it produces is a consequence of that, not of fleet health.
    assert.equal(hostNamed(data, "systemd.manager").state, "pass");
    // A sweep either happened or said why it did not -- the P2 contract, which
    // holds whatever the manager's listing did on this host.
    if (data.systemd.unregistered.coverage === "swept") {
      assert.equal(data.systemd.unregistered.reason, null);
    } else {
      const sweep = hostNamed(data, "systemd.unregistered");
      assert.equal(sweep.state, "error", `an unreadable sweep must be a finding: ${JSON.stringify(sweep)}`);
      assert.ok(sweep.summary.includes(data.systemd.unregistered.reason), sweep.summary);
    }

    assert.equal(fragmentHash(), before, "the observer wrote to the live unit directory");
    console.log(`       live: ${data.systemd.agents.total_registered} registered, manager ${data.systemd.manager.state}, `
      + `capability ${JSON.stringify(data.systemd.capability)}, shared ${data.systemd.shared.state}, `
      + `unregistered ${JSON.stringify(data.systemd.unregistered.by_class)}, ${liveId} gateway ${agent.systemd.gateway.state}, `
      + `${liveAsserted}/${liveExpectations.length} named live drift(s) asserted`);
  });

  check("no invocation in this suite wrote to this repository", () => {
    assertUnchanged(sharedBefore, snapshotShared(), "the suite");
  });

  console.log(failures === 0
    ? `fleet systemd regressions passed${skipped ? ` (${skipped} skipped)` : ""}`
    : `\n${failures} fleet systemd check(s) failed`);
  if (failures > 0) process.exitCode = 1;
}

try {
  await main();
} finally {
  rmSync(temp, { recursive: true, force: true });
  rmSync(shimRoot, { recursive: true, force: true });
}
