// `flume gateway-key`: every Hermes desk runs on its OWN AutomaticAI gateway consumer.
//
// The fleet base (`~/.hermes/config.yaml`) maps the shared consumer `hermes`; a desk that maps nothing of its own inherits
// it, and then the gateway cannot tell that desk's spend from every other's (consumer budgets, the ledger, revocation).
// This module is the one owner of a desk's gateway key:
//
//   status   which consumer each desk runs: own | shared | none | unreadable (read-only, no secret is read)
//   create   mint (or confirm) the desk's own consumer `hermes-<profile>` and map it (the default for every hire)
//   set      map an existing consumer into the desk, replacing what it maps
//   rotate   rotate the desk's own consumer: new key saved, old key revoked, the host gateway restarted
//
// The engine is `scripts/gateway-member-tokens.py`: it holds the canonical profile lock, edits only the
// `secrets.onepassword.env.AUTOMATICAI_GATEWAY_KEY` leaf of the desk's `config.delta.yaml`, re-renders `config.yaml` and
// reads the key back from the vault. `flume hire`, `flume onboard`, `flume rehire` and specialist hires call
// `ensureGatewayKey` here, so a new employee gets its own key by default.
//
// A running host gateway keeps the key it resolved at start: a create or set takes effect on the next
// `hermes-gateway-restart`, a rotate needs one at once (the old key is revoked), so rotate restarts unless told not to.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import YAML from "yaml";
import { resolveAgentRegistryPath, resolveFleetHomeDir } from "../kernel/fleet-paths";
import { resolveFlumeRoot } from "../kernel/paths";
import { deskGatewayConsumer } from "./gateway-desk";

/** The fleet base's consumer: a desk on it has no key of its own. */
export const SHARED_GATEWAY_CONSUMER = "hermes";
const MAX_CONSUMER = 26;
const PROFILE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,100}$/u;

export type GatewayKeyMode = "ensure" | "set" | "rotate";

/** One desk's outcome, as the engine reports it. Only authored codes cross the boundary, never a key. */
export interface GatewayKeyOutcome {
  profile: string;
  mode?: GatewayKeyMode;
  consumer: string | null;
  reference: string | null;
  token: string;
  delta: string;
  render: string;
  ok: boolean;
  error?: string;
  /** The token authority's own refusal reason, when it refused the mint or rotation. */
  detail?: string;
  /** Rotate only: the authority was called, so the old key may be revoked whatever the outcome says. */
  rotation_invoked?: boolean;
}

export interface GatewayKeyResult {
  ok: boolean;
  mode: GatewayKeyMode;
  apply: boolean;
  members: GatewayKeyOutcome[];
  restart: { state: "not-needed" | "not-requested" | "withheld" | "restarted" | "failed" | "planned"; command: string; detail?: string };
  error?: string;
}

export interface GatewayKeyStatusRow {
  profile: string;
  /** The consumer this desk should own (`hermes-<profile>`, hash-shortened past 26 characters). */
  own: string;
  /** The consumer the desk RUNS on, when its reference is the FLUME-39 shape. */
  consumer?: string;
  state: "own" | "shared" | "none" | "unreadable";
  /** Other desks running on the same non-base consumer. */
  sharedWith?: string[];
  source?: string;
  drift: boolean;
}

export interface GatewayKeyStatus {
  ok: boolean;
  fleet: string;
  rows: GatewayKeyStatusRow[];
  counts: Record<GatewayKeyStatusRow["state"], number>;
}

const fleetHome = (env: NodeJS.ProcessEnv = process.env): string => resolveFleetHomeDir(env, env.HOME || homedir());

/** `hermes-<profile>`, as the engine names it (scripts/gateway-member-tokens.py consumer_name). */
export function ownConsumer(profile: string): string {
  const base = profile.replace(/\./gu, "-");
  const name = `hermes-${base}`;
  if (name.length <= MAX_CONSUMER) return name;
  const digest = createHash("sha1").update(profile).digest("hex").slice(0, 4);
  const keep = MAX_CONSUMER - "hermes-".length - 1 - digest.length;
  return `hermes-${base.slice(0, keep).replace(/[-_]+$/u, "")}-${digest}`;
}

/** Every desk directory under the fleet: a real directory with a config.delta.yaml. */
export function fleetProfiles(fleet = fleetHome()): string[] {
  let names: string[];
  try { names = readdirSync(join(fleet, "profiles")); } catch { return []; }
  return names.filter((name) => {
    if (!PROFILE.test(name) || name === "default") return false;
    try {
      const dir = lstatSync(join(fleet, "profiles", name));
      return dir.isDirectory() && !dir.isSymbolicLink() && lstatSync(join(fleet, "profiles", name, "config.delta.yaml")).isFile();
    } catch { return false; }
  }).sort();
}

/** A profile name, or a registry id whose row names its profile. */
export function resolveDeskProfile(name: string, env: NodeJS.ProcessEnv = process.env): string {
  const fleet = fleetHome(env);
  if (fleetProfiles(fleet).includes(name)) return name;
  try {
    const registry = YAML.parse(readFileSync(resolveAgentRegistryPath(env, env.HOME || homedir(), fleet), "utf8")) as { agents?: Record<string, { profile_name?: unknown }> } | null;
    const profile = registry?.agents?.[name]?.profile_name;
    if (typeof profile === "string" && fleetProfiles(fleet).includes(profile.trim())) return profile.trim();
  } catch { /* an unreadable registry resolves nothing */ }
  throw new Error(`no Hermes desk named ${name} (a profile under ${join(fleet, "profiles")} or a registry id with a profile_name)`);
}

/** Which consumer every desk runs on. Reads only reference text, never a secret. */
export function gatewayKeyStatus(profiles?: string[], env: NodeJS.ProcessEnv = process.env): GatewayKeyStatus {
  const fleet = fleetHome(env);
  const every = fleetProfiles(fleet);
  const runs = new Map(every.map((profile) => [profile, deskGatewayConsumer(fleet, profile)]));
  const byConsumer = new Map<string, string[]>();
  for (const [profile, desk] of runs) if (desk.consumer) byConsumer.set(desk.consumer, [...(byConsumer.get(desk.consumer) ?? []), profile]);
  const wanted = profiles?.length ? profiles.map((name) => resolveDeskProfile(name, env)) : every;
  const rows = wanted.map((profile): GatewayKeyStatusRow => {
    const desk = runs.get(profile) ?? deskGatewayConsumer(fleet, profile);
    const others = desk.consumer ? (byConsumer.get(desk.consumer) ?? []).filter((other) => other !== profile) : [];
    const state: GatewayKeyStatusRow["state"] = desk.unreadable ? "unreadable"
      : !desk.consumer ? "none"
        : desk.consumer === SHARED_GATEWAY_CONSUMER || others.length ? "shared" : "own";
    return { profile, own: ownConsumer(profile), ...(desk.consumer ? { consumer: desk.consumer } : {}), state,
      ...(others.length && desk.consumer !== SHARED_GATEWAY_CONSUMER ? { sharedWith: others } : {}),
      ...(desk.source ? { source: desk.source } : {}), drift: desk.drift };
  });
  const counts = { own: 0, shared: 0, none: 0, unreadable: 0 };
  for (const row of rows) counts[row.state] += 1;
  return { ok: counts.shared + counts.none + counts.unreadable === 0, fleet, rows, counts };
}

// One desk per engine run: a mint can wait out the gateway's login limiter (a ~20 minute window), and a desk that runs
// out of time must not take the outcomes of the desks before it down with it.
const ENGINE_DEADLINE = 600;

/** The engine, desk by desk; every outcome is kept. Gateway and vault output may hold credentials: never quote it. */
function runEngine(mode: GatewayKeyMode, profiles: string[], options: { apply: boolean; group?: string; consumer?: string; home?: string }): { ok: boolean; members: GatewayKeyOutcome[]; error?: string } {
  const members: GatewayKeyOutcome[] = [];
  let error: string | undefined;
  for (const profile of profiles) {
    const one = runEngineOnce(mode, profile, options);
    const outcome = one.members.find((member) => member.profile === profile);
    if (outcome) members.push(outcome);
    else {
      // No report: for a rotate the authority may already have revoked the old key.
      members.push({ profile, mode, consumer: null, reference: null, token: "unknown", delta: "unknown", render: "unknown", ok: false,
        error: one.error ?? "authority-unavailable", ...(mode === "rotate" && options.apply ? { rotation_invoked: true } : {}) });
    }
    if (one.error && !error) error = one.error;
  }
  return { ok: members.length === profiles.length && members.every((member) => member.ok), members, ...(error ? { error } : {}) };
}

function runEngineOnce(mode: GatewayKeyMode, profile: string, options: { apply: boolean; group?: string; consumer?: string; home?: string }): { ok: boolean; members: GatewayKeyOutcome[]; error?: string } {
  const profiles = [profile];
  // FLUME_GATEWAY_MEMBER_TOKENS: a test seam (a fixture engine speaking the same --json contract), never set on a host.
  const engine = process.env.FLUME_GATEWAY_MEMBER_TOKENS?.trim() || join(resolveFlumeRoot(), "scripts/gateway-member-tokens.py");
  const args = [engine, "--members", profiles.join(","), "--json", "--render", "--mode", mode,
    ...(options.apply ? ["--apply"] : []), ...(options.group ? ["--group", options.group] : []),
    ...(options.consumer ? ["--consumer", options.consumer] : []),
    "--deadline", String(ENGINE_DEADLINE)];
  const run = spawnSync("python3", args, {
    encoding: "utf8", timeout: 1000 * (ENGINE_DEADLINE + 20), maxBuffer: 1024 * 1024,
    env: { ...process.env, ...(options.home ? { HERMES_FLEET_HOME: options.home } : {}), OP_CACHE: "off", PYTHONDONTWRITEBYTECODE: "1" },
  });
  try {
    const response = JSON.parse(run.stdout) as { ok?: boolean; members?: GatewayKeyOutcome[]; error?: string };
    const members = response.members ?? [];
    return { ok: Boolean(response.ok) && !run.error && run.status === 0 && members.length === profiles.length, members, ...(response.error ? { error: response.error } : {}) };
  } catch {
    return { ok: false, members: [], error: run.error ? "engine-did-not-finish" : "authority-unavailable" };
  }
}

const restartCommand = (reason: string): string => `hermes-gateway-restart --reason ${JSON.stringify(reason)}`;

/** One restart of the host gateway (it waits for idle and coalesces callers); never a raw systemctl. */
export function restartHermesGateway(reason: string): { ok: boolean; detail?: string } {
  const bin = process.env.FLUME_GATEWAY_RESTART_BIN?.trim() || "hermes-gateway-restart";
  const run = spawnSync(bin, ["--reason", reason], { encoding: "utf8", timeout: 20 * 60_000, maxBuffer: 1024 * 1024 });
  if (run.error || run.status !== 0) return { ok: false, detail: run.error ? run.error.message : `exit ${run.status}` };
  return { ok: true };
}

function changed(member: GatewayKeyOutcome): boolean {
  return ["added", "replaced"].includes(member.delta) || member.render === "rendered" || ["minted", "rotated"].includes(member.token);
}

function finish(mode: GatewayKeyMode, profiles: string[], engine: ReturnType<typeof runEngine>, options: { apply: boolean; restart: boolean }): GatewayKeyResult {
  const reason = `flume gateway-key ${mode === "ensure" ? "create" : mode} ${profiles.length > 3 ? `(${profiles.length} desks)` : profiles.join(",")}`;
  const command = restartCommand(reason);
  // A rotate that reached the authority may have revoked the key a desk runs: restart even if it then failed. A create or
  // set that failed part-way is not activated: the desks it did move keep the old (still valid) key until a clean rerun.
  const rotated = mode === "rotate" && engine.members.some((member) => member.rotation_invoked);
  const anyChange = rotated || engine.members.some(changed);
  let restart: GatewayKeyResult["restart"];
  if (!options.apply) restart = { state: options.restart ? "planned" : "not-requested", command };
  else if (!anyChange) restart = { state: "not-needed", command };
  else if (!options.restart) restart = { state: "not-requested", command };
  else if (!rotated && !engine.ok) restart = { state: "withheld", command, detail: "not every desk succeeded; fix them and rerun, or restart by hand to activate the ones that did" };
  else {
    const done = restartHermesGateway(reason);
    restart = done.ok ? { state: "restarted", command } : { state: "failed", command, detail: done.detail };
  }
  return { ok: engine.ok && restart.state !== "failed", mode, apply: options.apply, members: engine.members, restart, ...(engine.error ? { error: engine.error } : {}) };
}

export interface GatewayKeyOptions { apply?: boolean; group?: string; restart?: boolean; home?: string }

/** Mint (or confirm) each desk's own consumer and map it. Moves a desk off the shared consumer; refuses any other mapping. */
export function ensureGatewayKey(profiles: string[], options: GatewayKeyOptions = {}): GatewayKeyResult {
  const apply = options.apply !== false;
  return finish("ensure", profiles, runEngine("ensure", profiles, { apply, group: options.group, home: options.home }), { apply, restart: Boolean(options.restart) });
}

/** Map an existing consumer into one desk, replacing what it maps. Nothing is minted. */
export function setGatewayKey(profile: string, consumer: string, options: GatewayKeyOptions = {}): GatewayKeyResult {
  const apply = Boolean(options.apply);
  return finish("set", [profile], runEngine("set", [profile], { apply, consumer, group: options.group, home: options.home }), { apply, restart: Boolean(options.restart) });
}

/** Rotate each desk's own consumer. The old key is revoked at once, so the host gateway restarts unless restart is false. */
export function rotateGatewayKey(profiles: string[], options: GatewayKeyOptions = {}): GatewayKeyResult {
  const apply = Boolean(options.apply);
  return finish("rotate", profiles, runEngine("rotate", profiles, { apply, group: options.group, home: options.home }), { apply, restart: options.restart !== false });
}

/** The desks `create --shared` selects: every desk without a key of its own that a create can fix. */
export function desksWithoutOwnKey(env: NodeJS.ProcessEnv = process.env): string[] {
  return gatewayKeyStatus(undefined, env).rows.filter((row) => row.state === "none" || (row.state === "shared" && row.consumer === SHARED_GATEWAY_CONSUMER)).map((row) => row.profile);
}

export function formatGatewayKeyStatus(status: GatewayKeyStatus): string {
  const lines = status.rows.map((row) => {
    const mark = row.state === "own" ? "✓" : "✗";
    const runs = row.consumer ?? "(no FLUME-39 consumer)";
    const extra = row.sharedWith?.length ? ` (also ${row.sharedWith.join(", ")})` : row.state === "own" ? "" : ` -> flume gateway-key create ${row.profile} --apply`;
    return `${mark} ${row.profile.padEnd(28)} ${row.state.padEnd(10)} ${runs}${row.drift ? " [render drift]" : ""}${extra}`;
  });
  const { own, shared, none, unreadable } = status.counts;
  lines.push(`${status.rows.length} desk(s): ${own} own, ${shared} shared, ${none} none, ${unreadable} unreadable`);
  return `${lines.join("\n")}\n`;
}

export function formatGatewayKeyResult(result: GatewayKeyResult): string {
  const verb = result.mode === "ensure" ? "create" : result.mode;
  const lines = result.members.map((member) => `${member.ok ? "✓" : "✗"} ${member.profile}: consumer=${member.consumer ?? "-"} token=${member.token} delta=${member.delta} render=${member.render}${member.error ? ` error=${member.error}` : ""}${member.detail ? ` (${member.detail})` : ""}`);
  if (result.error) lines.push(`✗ ${result.error}`);
  if (!result.apply) lines.push(`preview only: rerun with --apply to ${verb}`);
  const restart = result.restart;
  if (restart.state === "restarted") lines.push("host gateway restarted: the desks now run their new key");
  else if (restart.state === "failed") lines.push(`✗ host gateway restart failed (${restart.detail ?? "unknown"}); run: ${restart.command}`);
  else if (restart.state === "not-requested" && result.apply && result.members.some(changed)) lines.push(`the running gateway still holds the old key until: ${restart.command}`);
  else if (restart.state === "planned") lines.push(`would then run: ${restart.command}`);
  else if (restart.state === "withheld") lines.push(`✗ host gateway restart withheld: ${restart.detail}; command: ${restart.command}`);
  return `${lines.join("\n")}\n`;
}
