/**
 * Retiring an employee: out of service, record kept.
 *
 * `flume offboard` deletes the row. `flume identity retire` is the company-identity lifecycle and
 * refuses an employee that was never enrolled. Neither takes a bot out of the ROUTING of a shared
 * Plane board, which is what a retired PM must stop doing.
 *
 * The incident this exists for (2026-11-02): pile-of-dumb-things-pm was "retired" by setting its
 * telegram provisioning_status to `retired` and nothing else. Its row kept `bloodbank.enabled: true`
 * and a `plane:` block claiming the shared TOLT board as scope_default, so the n8n Bloodbank node
 * kept choosing it as owner of every game, forge and unlabeled ticket for a day while the real PM got
 * none. It was hand-fixed on 2026-11-03. The subtlety that makes this a command and not a one-line
 * edit: setting only `bloodbank.enabled: false` does NOT help. The resolver still picks the row as the
 * board's owner and then refuses it as ineligible, silently dropping the ticket. The claim must go.
 *
 * What a retire does to the row (and nothing else):
 *   1. `bloodbank.enabled` -> false (gateway_scope / target_agent_id kept so it can be restored).
 *   2. the `plane:` block is deleted. Its old content is returned in the result, because deleting
 *      it from the registry is the point and losing it is not; no new key is added to the row
 *      (the registry contract does not declare one).
 *   3. every live chat channel is parked by calling `channelOffline` (never reimplemented), with
 *      noReload: the running gateway is left alone and the one restart is the operator's, below.
 * And to the role's own `role.yaml`, when the employee has one:
 *   4. `bloodbank.enabled` -> false, committed by path and pushed. role.yaml decides what the row says, so leaving it
 *      `true` made `hermes.registry-parity` fail and its remediation switch the retired employee back on. The role
 *      directory itself stays: a row in this shape is a retired one to every audit (`isRetiredRow`), so nothing
 *      refreshes its scripts or re-provisions it. A run that could not commit or push the gate is finished by the
 *      next one. (`flume offboard` skips this step: it archives the whole directory, and a rehire brings back the
 *      gate it had.)
 * A company identity still in force is the one thing it leaves to you (`flume identity retire` is terminal), and until
 * then the audits rightly treat the desk as in service.
 * Then it reports, from the rows as they will be, who gets a ticket on every board the row claimed.
 *
 * With `--archive-desk` it also takes the desk out of the gateway's sight, since a retired employee's
 * desk is otherwise loaded by the shared gateway forever (2026-11-19, tolt-launch-director: retired in
 * the registry, desk still served). The desk is MOVED to `<fleet home>/profiles-retired/<name>-<UTC
 * stamp>`, never deleted: memories, sessions and stores are kept, and moving it back restores it. Only
 * a row that is retired once this run is done is archived, and only after its channels are parked
 * (channelOffline renders the desk). The gateway restart stays the operator's one batched action.
 */

import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import YAML from "yaml";
import { resolveAgentRegistryPath, resolveFleetHomeDir } from "../kernel/fleet-paths";
import { hostPlatform, isLaunchdHost, LAUNCHD_GATEWAY_LABEL } from "../kernel/host-platform";
import { channelOffline, channelRegistryPath, type ChannelPlatform } from "../workforce/channel";
import { agentsOf, boardRouting, claimedBoards, type BoardRouting, type Row } from "../workforce/board-routing";
import { liveChannels, standingIdentity } from "../workforce/retired";
import { withRegistryLock } from "../workforce/role";
import { roleBloodbankEnabledText, withRoleGate, writeRoleGate } from "../workforce/role-gate";
import { updateRegistryDocumentUnlocked } from "./PreserveRegistryComments";
import { git, pushRepository } from "./repository";

export interface RetireChannel {
  platform: ChannelPlatform;
  /** `parked`: channelOffline ran. `would-park`: preview. `next-action`: not done here, see `command`. */
  action: "parked" | "would-park" | "next-action" | "skipped";
  detail: string;
  /** The exact command to run when `action` is `next-action`. */
  command?: string;
}

export interface RetireRoleGate {
  /** The role.yaml that holds the gate; null when the employee has none (a portable specialist). */
  path: string | null;
  /**
   * `unchanged`: it already said false, committed and pushed. `left`: not this run's to change, see `detail`.
   * `would-land` / `landed`: it said false on this disk only, and an earlier run did not get it into git.
   */
  action: "absent" | "unchanged" | "left" | "would-write" | "written" | "would-land" | "landed" | "failed";
  detail: string;
  /** What finishes the commit or push when this run could not. */
  command?: string;
}

export interface RetireResult {
  ok: boolean;
  employeeId: string;
  registryPath: string;
  found: boolean;
  applied: boolean;
  /** Nothing left to do: routing already off and no live channel. */
  alreadyRetired: boolean;
  reason: string;
  bloodbank: { present: boolean; before: boolean | string | null; after: boolean | null; changed: boolean };
  /** The same switch in the role's own role.yaml, which the registry row is projected from. */
  roleGate: RetireRoleGate;
  /** The deleted `plane:` block, verbatim, so the history survives the deletion. null when the row had none. */
  removedPlane: unknown;
  channels: RetireChannel[];
  /** Per board the row claimed: the routing as it was, and as it is (or would be) after. */
  routing: Array<{ board: string; before: BoardRouting; after: BoardRouting }>;
  /** Every flag on the AFTER side, flattened: board-unowned, multiple-defaults, owner-ineligible. */
  flags: string[];
  nextActions: string[];
  leftBehind: string[];
  /** The desk under `--archive-desk`: where it was and where it went (or would go). */
  desk: { path: string; action: "archived" | "would-archive" | "absent" | "kept"; archivedTo: string | null };
  errors: string[];
}

export interface RetireOptions {
  apply?: boolean;
  reason?: string;
  homeDir?: string;
  registryPath?: string;
  platform?: NodeJS.Platform;
  /** Move the desk to `profiles-retired/` so the shared gateway stops loading it (record and desk kept). */
  archiveDesk?: boolean;
  /** Leave role.yaml's gate as it is: `flume offboard` archives the directory, and a rehire restores it. */
  keepRoleGate?: boolean;
  /** The archive stamp's clock; tests pin it. */
  now?: Date;
}

const isRow = (value: unknown): value is Row => value !== null && typeof value === "object" && !Array.isArray(value);

/** The row as it should be once retired: a pure function, used for the preview, the proof and the report. */
export function retiredRow(row: Row): { row: Row; removedPlane: unknown; bloodbank: RetireResult["bloodbank"] } {
  const next: Row = { ...row };
  let removedPlane: unknown = null;
  if (Object.hasOwn(next, "plane")) {
    removedPlane = next.plane;
    delete next.plane;
  }
  const bloodbank = isRow(row.bloodbank) ? row.bloodbank : undefined;
  const before = bloodbank ? (Object.hasOwn(bloodbank, "enabled") ? (typeof bloodbank.enabled === "boolean" ? bloodbank.enabled : String(bloodbank.enabled)) : null) : null;
  const changed = Boolean(bloodbank) && bloodbank!.enabled !== false;
  if (bloodbank) next.bloodbank = { ...bloodbank, enabled: false };
  return { row: next, removedPlane, bloodbank: { present: Boolean(bloodbank), before, after: bloodbank ? false : null, changed } };
}

/**
 * How far a gate that says `false` got in git. Writing the file, committing it and pushing it can each be where a run
 * stopped, and the next one has to pick it up there instead of reading `false` on this disk and calling it done.
 */
type GateLanding = "landed" | "uncommitted" | "mixed" | "unpushed";

function gateLanding(dir: string, file: string, text: string): GateLanding {
  if (git(dir, ["ls-files", "--error-unmatch", "--", file]).status !== 0) return "landed";
  const at = (revision: string): string | null => { const shown = git(dir, ["show", `${revision}:./${file}`]); return shown.status === 0 ? shown.stdout : null; };
  const head = at("HEAD"), staged = at("");
  if (head !== text) {
    // Only the gate may go in this commit: whatever else differs, in the file or staged, is somebody's own edit.
    try { return head !== null && withRoleGate(head, false) === text && (staged === head || staged === text) ? "uncommitted" : "mixed"; } catch { return "mixed"; }
  }
  if (git(dir, ["remote"]).stdout.trim() === "") return "landed";
  const upstream = at("@{u}");
  return upstream !== null && roleBloodbankEnabledText(upstream) === "false" ? "landed" : "unpushed";
}

/** What a retire has to do about the role's own gate. Reads only. */
function planRoleGate(employeeId: string, row: Row, keep: boolean): RetireRoleGate {
  const path = typeof row.role_dir === "string" && row.role_dir ? join(row.role_dir, "role.yaml") : "";
  if (!path || !existsSync(path)) return { path: null, action: "absent", detail: "the employee has no role.yaml" };
  if (keep) return { path, action: "left", detail: "left as it is: the whole role directory is archived" };
  try {
    const text = readFileSync(path, "utf8");
    const gate = roleBloodbankEnabledText(text);
    if (gate === "invalid") return { path, action: "failed", detail: `${path}: bloodbank.enabled is not the strict YAML boolean true or false; set it to false by hand` };
    const owner = (YAML.parse(text) as Row | null)?.agent_id;
    if (owner !== employeeId) return { path, action: "left", detail: `${path} belongs to ${typeof owner === "string" && owner ? owner : "nobody"}, not ${employeeId}` };
    if (gate !== "false") return { path, action: "would-write", detail: `set bloodbank.enabled ${gate || "(absent)"} -> false in ${path}, then commit and push that one file` };
    const landing = gateLanding(dirname(path), basename(path), text);
    return landing === "landed"
      ? { path, action: "unchanged", detail: "role.yaml already says false" }
      : { path, action: "would-land", detail: `${landing === "unpushed" ? "push" : "commit and push"} ${path}, which already says false on this disk only` };
  } catch (error) {
    return { path, action: "failed", detail: `${path}: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** Write the planned gate, then land it: a path-scoped commit of the gate and nothing else, and a push. */
function applyRoleGate(plan: RetireRoleGate & { path: string }, employeeId: string, reason: string): RetireRoleGate {
  const { path } = plan;
  const dir = dirname(path), file = basename(path);
  const at = `git -C ${JSON.stringify(dir)}`;
  const message = `chore(agents): retire ${employeeId}`;
  let text: string;
  try { text = writeRoleGate(path, false); } catch (error) {
    return { path, action: "failed", detail: `${path}: ${error instanceof Error ? error.message : String(error)}` };
  }
  const wrote = plan.action === "would-write";
  const done = (note: string, command?: string): RetireRoleGate => ({
    path, action: wrote ? "written" : "landed", detail: `${wrote ? "set bloodbank.enabled -> false in" : "bloodbank.enabled was already false in"} ${path} (${note})`, ...(command ? { command } : {}),
  });
  if (git(dir, ["ls-files", "--error-unmatch", "--", file]).status !== 0) return done("not tracked in a git repository, nothing to commit");
  const commit = `${at} commit -m ${JSON.stringify(message)} -- ${file}`;
  const landing = gateLanding(dir, file, text);
  let note = "already committed";
  if (landing === "mixed") return done("not committed: the file also carries uncommitted edits that are not this run's", `${commit} && ${at} push`);
  if (landing === "uncommitted") {
    if (readFileSync(path, "utf8") !== text) return done("not committed: somebody edited the file just now", `${commit} && ${at} push`);
    // Path-scoped: other agents' staged work in this repository is never swept into the commit.
    const committed = git(dir, ["commit", "-q", "-m", `${message}\n\n${reason}. Written by flume retire so role.yaml and the registry row both say the employee is off the bus.`, "--", file]);
    if (committed.status !== 0) return done(`not committed: ${(committed.stderr || committed.stdout).trim().split("\n")[0]}`, `${commit} && ${at} push`);
    note = `commit ${git(dir, ["rev-parse", "--short", "HEAD"]).stdout.trim()}`;
  }
  const pushed = pushRepository(dir);
  return done(`${note}, ${pushed.note}`, pushed.command);
}

function failure(base: Omit<RetireResult, "ok" | "errors">, errors: string[]): RetireResult {
  return { ...base, ok: false, errors };
}

export async function retireFromService(employeeId: string, options: RetireOptions = {}): Promise<RetireResult> {
  const homeDir = options.homeDir ?? homedir();
  const registryPath = options.registryPath ?? resolveAgentRegistryPath(process.env, homeDir);
  const reason = (options.reason ?? "").trim() || "employee retired";
  const base: Omit<RetireResult, "ok" | "errors"> = {
    employeeId, registryPath, found: false, applied: false, alreadyRetired: false, reason,
    bloodbank: { present: false, before: null, after: null, changed: false },
    roleGate: { path: null, action: "absent", detail: "" },
    removedPlane: null, channels: [], routing: [], flags: [], nextActions: [], leftBehind: [],
    desk: { path: "", action: "absent", archivedTo: null },
  };

  if (!existsSync(registryPath)) return failure(base, [`org chart not found at ${registryPath}`]);
  const original = readFileSync(registryPath, "utf8");
  const document = YAML.parseDocument(original);
  if (document.errors.length) return failure(base, [`org chart YAML is invalid: ${registryPath}`]);

  const agents = agentsOf(document.toJS());
  const row = Object.hasOwn(agents, employeeId) && isRow(agents[employeeId]) ? (agents[employeeId] as Row) : undefined;
  if (!row) return failure(base, [`no employee "${employeeId}" in the org chart`]);
  if (Object.hasOwn(row, "bloodbank") && !isRow(row.bloodbank)) return failure({ ...base, found: true }, [`${employeeId}: bloodbank is not a mapping; refusing to guess how to disable it`]);

  const planned = retiredRow(row);
  const live = liveChannels(row);
  const needsRegistryWrite = planned.bloodbank.changed || Object.hasOwn(row, "plane");
  const roleGate = planRoleGate(employeeId, row, Boolean(options.keepRoleGate));
  const result: RetireResult = {
    ...base, ok: true, found: true,
    alreadyRetired: !needsRegistryWrite && !["would-write", "would-land"].includes(roleGate.action) && live.length === 0,
    bloodbank: planned.bloodbank, roleGate, removedPlane: planned.removedPlane,
    errors: [],
  };

  // Routing, before and after, for every board this row claimed. `after` is the pure transform of the
  // same parsed rows the write will be proven against, so a preview reports what an apply produces.
  const after: Row = { ...agents, [employeeId]: planned.row };
  result.routing = claimedBoards(row).map((board) => {
    const before = boardRouting(agents, board);
    // Every label the board routed before, so one only this row declared is still reported after it leaves.
    const known = before.routes.flatMap((route) => (route.label === null ? [] : [route.label]));
    return { board, before, after: boardRouting(after, board, known) };
  });
  result.flags = result.routing.flatMap((entry) => entry.after.flags.map((flag) => `${flag.code}: ${flag.detail}`));
  // Offboard retires the identity itself; here it is a separate, terminal step, and until it is taken the employee counts as in service.
  const identity = options.keepRoleGate ? undefined : standingIdentity(row);
  if (identity) result.nextActions.push(`flume identity retire ${employeeId} --apply  # the company identity is still ${identity}: audits treat the desk as in service until it is retired`);
  else if (!options.keepRoleGate && row.employment === "portable-specialist") result.nextActions.push(`flume offboard ${employeeId} --apply  # a portable specialist without a company identity has nothing else that says they left`);
  if (result.bloodbank.present === false) result.nextActions.push(`${employeeId} has no bloodbank block: already unroutable by the bus; nothing to disable`);

  // Name what survives BEFORE touching anything, so a dry run reports the list an apply does.
  const profileName = typeof row.profile_name === "string" ? row.profile_name : employeeId;
  const desk = join(resolveFleetHomeDir(process.env, homeDir), "profiles", profileName);
  const restart = `hermes-gateway-restart --reason "retired ${employeeId}"`;
  const fleetHome = resolveFleetHomeDir(process.env, homeDir);
  const stamp = (options.now ?? new Date()).toISOString().replace(/[-:]/gu, "").replace(/\.\d+Z$/u, "Z");
  const archiveTo = join(fleetHome, "profiles-retired", `${profileName}-${stamp}`);
  result.desk = { path: desk, action: existsSync(desk) ? "kept" : "absent", archivedTo: null };
  if (existsSync(desk) && !options.archiveDesk) {
    result.leftBehind.push(`desk ${desk}: the shared gateway keeps loading it until the desk is removed AND the gateway restarted (re-run with --archive-desk to move it to ${join(fleetHome, "profiles-retired")}/, then ${restart}; never raw systemctl)`);
  }
  const roleDir = typeof row.role_dir === "string" ? row.role_dir : undefined;
  if (roleDir && existsSync(roleDir)) result.leftBehind.push(`role directory ${roleDir}: kept with the record; no audit asks for its scripts and no scaffold refresh touches it while the row is retired (flume offboard ${employeeId} removes it)`);
  if (isLaunchdHost(options.platform ?? hostPlatform())) {
    result.leftBehind.push(`gateway: per-agent units are not observable on a launchd host; the multiplexed ${LAUNCHD_GATEWAY_LABEL} keeps serving profile ${profileName} until its desk is removed and the gateway restarted (hermes gateway restart)`);
  } else {
    const unit = `hermes-${employeeId}-gateway.service`;
    if (existsSync(join(homeDir, ".config", "systemd", "user", unit))) result.leftBehind.push(`retired per-agent gateway unit ${unit} is still on disk: one host gateway serves every profile. Retire it with the role's .scripts/70-systemd.sh (it never stops the live host gateway); if the unit's process IS the host gateway, hand over with ${restart}`);
  }

  if (options.apply && needsRegistryWrite) {
    try {
      await withRegistryLock(registryPath, async () => {
        updateRegistryDocumentUnlocked(registryPath, (doc) => {
          // Re-read under the lock: the plan above may be stale, and the proof must be against what is on disk now.
          const current = doc.toJS() as { agents?: Record<string, unknown> };
          const currentRow = current.agents?.[employeeId];
          if (!isRow(currentRow)) throw new Error(`${employeeId} left the org chart while waiting for the registry lock`);
          const edit = retiredRow(currentRow);
          if (edit.bloodbank.present) doc.setIn(["agents", employeeId, "bloodbank", "enabled"], false);
          if (Object.hasOwn(currentRow, "plane")) doc.deleteIn(["agents", employeeId, "plane"]);
          // Prove the surgery before it reaches disk: the result must be the original with exactly
          // this row's bloodbank.enabled and plane changed, and nothing else moved.
          const proven = YAML.parse(String(doc)) as { agents?: Record<string, unknown> };
          const expected = { ...current, agents: { ...current.agents, [employeeId]: edit.row } };
          if (!isDeepStrictEqual(proven, expected)) throw new Error("refusing to write: retiring the row would have changed something else");
          result.removedPlane = edit.removedPlane;
        });
      });
      result.applied = true;
    } catch (error) {
      return { ...result, ok: false, errors: [`could not write the org chart: ${error instanceof Error ? error.message : String(error)}`] };
    }
  }

  // The role's own gate, after the row it decides: a failure here leaves the employee out of service, and says so.
  if (options.apply && ["would-write", "would-land"].includes(roleGate.action) && roleGate.path) {
    result.roleGate = applyRoleGate({ ...roleGate, path: roleGate.path }, employeeId, reason);
    if (result.roleGate.action !== "failed") result.applied = true;
    if (result.roleGate.command) result.nextActions.push(result.roleGate.command);
  }
  if (result.roleGate.action === "failed") result.errors.push(`role.yaml: ${result.roleGate.detail}`);

  // Channels: park each live one with the existing channelOffline, never reimplemented.
  for (const platform of live) {
    const command = `flume channel offline ${employeeId} --platform ${platform} --reason ${JSON.stringify(reason)} --apply`;
    if (channelRegistryPath() !== registryPath) {
      // channelOffline resolves the registry from the environment alone; do not let it write a different file.
      result.channels.push({ platform, action: "next-action", command, detail: `not parked here: channel parking reads the registry from the environment (${channelRegistryPath()}), not ${registryPath}` });
      result.nextActions.push(command);
      continue;
    }
    try {
      const parked = await channelOffline(employeeId, { platform, reason, apply: Boolean(options.apply), noReload: true });
      if (!parked.ok) {
        const why = parked.blockers.map((blocker) => `${blocker.code}: ${blocker.detail}`).join("; ");
        result.channels.push({ platform, action: "next-action", command, detail: `channelOffline refused: ${why}` });
        result.nextActions.push(command);
        result.errors.push(`${platform}: could not be parked (${why})`);
      } else {
        result.channels.push({ platform, action: options.apply ? "parked" : "would-park", detail: parked.note ?? `${platform} ${parked.from.status ?? "unset"} -> ${parked.to.status}` });
      }
    } catch (error) {
      // Typically the desk is missing: channelOffline needs a real profile directory to render.
      const why = error instanceof Error ? error.message : String(error);
      result.channels.push({ platform, action: "next-action", command, detail: `channelOffline could not run: ${why}` });
      result.nextActions.push(command);
      if (options.apply) result.errors.push(`${platform}: could not be parked (${why})`);
    }
  }
  // The desk goes last: channelOffline needed it, and only a fully retired row may lose its desk.
  if (options.archiveDesk && existsSync(desk)) {
    if (!options.apply) {
      result.desk = { path: desk, action: "would-archive", archivedTo: archiveTo };
    } else if (result.errors.length || result.channels.some((channel) => channel.action !== "parked")) {
      result.leftBehind.push(`desk ${desk}: not archived, the retirement above did not finish (park every channel first)`);
    } else if (existsSync(archiveTo)) {
      result.errors.push(`desk not archived: ${archiveTo} already exists`);
    } else {
      try {
        mkdirSync(join(fleetHome, "profiles-retired"), { recursive: true });
        renameSync(desk, archiveTo);
        result.desk = { path: desk, action: "archived", archivedTo: archiveTo };
        result.alreadyRetired = false;
      } catch (error) {
        result.errors.push(`desk not archived: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  if (result.errors.length) result.ok = false;
  if (options.apply && (result.channels.some((channel) => channel.action === "parked") || result.desk.action === "archived")) {
    result.nextActions.push(`${restart}  # one restart, after the last change; this run left the live gateway alone`);
  }
  return result;
}

export function formatRetireResult(result: RetireResult): string {
  const lines: string[] = [];
  if (!result.found) {
    lines.push(`✗ retire ${result.employeeId} failed`);
    for (const error of result.errors) lines.push(`    ${error}`);
    return lines.join("\n");
  }
  if (!result.ok) lines.push(`✗ retire ${result.employeeId}: ${result.applied ? "registry written, but" : ""} not finished`);
  else if (result.alreadyRetired && result.desk.action !== "would-archive") lines.push(`${result.employeeId} is already retired (nothing to change)`);
  else if (result.alreadyRetired) lines.push(`${result.employeeId} is already retired; would archive the desk (dry run; pass --apply)`);
  else lines.push(result.applied || result.desk.action === "archived" ? `✓ ${result.employeeId} retired (record kept${result.desk.action === "archived" ? ", desk archived" : ""})` : `would retire ${result.employeeId}, keeping the record (dry run; pass --apply)`);
  lines.push(`    ${result.registryPath}`);
  const verb = result.applied ? "" : "would ";
  if (result.bloodbank.changed) lines.push(`  ${verb}set bloodbank.enabled ${String(result.bloodbank.before ?? "(absent)")} -> false`);
  if (["written", "landed"].includes(result.roleGate.action)) lines.push(`  ${result.roleGate.detail}`);
  if (["would-write", "would-land"].includes(result.roleGate.action)) lines.push(`  would ${result.roleGate.detail}`);
  if (result.removedPlane !== null) lines.push(`  ${verb}remove the plane claim: ${JSON.stringify(result.removedPlane)}`);
  if (result.desk.action === "archived" || result.desk.action === "would-archive") lines.push(`  ${result.desk.action === "archived" ? "" : "would "}archive the desk ${result.desk.path} -> ${result.desk.archivedTo}`);
  for (const channel of result.channels) lines.push(`  ${channel.platform}: ${channel.action} - ${channel.detail}${channel.command ? `\n      run: ${channel.command}` : ""}`);
  for (const entry of result.routing) {
    lines.push(`  board ${entry.board}, tickets now go to:`);
    for (const route of entry.after.routes) lines.push(`    ${(route.label ?? "(unlabeled)").padEnd(12)} ${route.owner ?? "nobody"}${route.label !== null && route.owner !== null && !route.declared ? "  (fallback: nobody declares it)" : ""}${route.owner !== null && !route.eligible ? "  (INELIGIBLE: dropped)" : ""}`);
    const lost = entry.before.routes.filter((route) => route.owner === result.employeeId).map((route) => route.label ?? "(unlabeled)");
    if (lost.length) lines.push(`    (before: ${lost.join(", ")} went to ${result.employeeId})`);
  }
  for (const flag of result.flags) lines.push(`  ! ${flag}`);
  for (const error of result.errors) lines.push(`  ✗ ${error}`);
  if (result.nextActions.length) {
    lines.push("", "  Next:");
    for (const action of result.nextActions) lines.push(`    · ${action}`);
  }
  if (result.leftBehind.length) {
    lines.push("", "  Not touched:");
    for (const item of result.leftBehind) lines.push(`    · ${item}`);
  }
  return lines.join("\n");
}
