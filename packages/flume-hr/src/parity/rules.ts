import { constants as fsConstants, existsSync, lstatSync, statSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, readdirSync, realpathSync, renameSync, symlinkSync, unlinkSync, writeFileSync, chmodSync, copyFileSync, rmSync, openSync, closeSync, fstatSync, ftruncateSync, writeSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { homedir } from "node:os";
import { spawnSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import YAML from "yaml";
import { bold, dim, green, red, yellow, gray, glyph, statusStyle, joinDot } from "../utils/style";
import { blobId as scaffoldBlobId, compareAssets as compareScaffoldAssets, renderTemplate as renderScaffoldTemplate, type ScaffoldDesiredAsset, type ScaffoldObservedAsset } from "../scaffold/compare";
import { obsoleteScaffoldScripts, removeObsoleteScaffoldScript, scaffoldScriptsHaveSafeParents } from "../scaffold/obsolete";
import { readRoleDeclaration, roleDelegatesWorkers, auditRoleSkills, projectRoleDeclaration, retiredRole, withRegistryLock } from "../workforce/role";
import { roleBloodbankEnabledText } from "../workforce/role-gate";
import { isRetiredRow } from "../workforce/retired";
import { applyLifecycle, isHeldDrift, lifecycleDrift, rowLifecycle } from "../workforce/registry-lifecycle";
import { updateRegistryDocumentUnlocked } from "../hire/PreserveRegistryComments";
import { resolveFlumeRoot } from "../kernel/paths";
import { resolveAgentRegistryPath } from "../kernel/fleet-paths";
import { gatewayPolicyOf, loadHostOverlay, type GatewayPolicy } from "../kernel/host-overlay";
import { hostPlatform, isLaunchdHost, launchdGatewayTarget, launchdNotObservable, LAUNCHD_GATEWAY_INSTALL, LAUNCHD_GATEWAY_LABEL, observeLaunchdGateway, type LaunchdGatewayObservation } from "../kernel/host-platform";
import { retiredRoutingCheck, roleDeclarationCheck } from "../workforce/audit";
import { launchModeCheck } from "../workforce/launch";
import { domainsServing, type ProjectDomain } from "../workforce/domains";
import { skillDiagnostics, skillCoreOptions } from "./skills";
import { OWNED_PROFILE_ENTRIES, OWNED_PROFILE_FILES, PROFILE_HOMED_FILES, SQLITE_SIDECARS, homedStoreLink, isDanglingLink, lacksRequiredTarget, linkState, ownedDirMode, targetMustExist } from "./singleton-links";
import { showProfile, syncProfile } from "@delorenj/skillex";


/**
 * BMAD is NOT a Skillex pack.
 *
 * pjangler used to pin a frozen `packs/bmad/<version>` in the Skillex registry
 * and project it into `.agents/skills/bmad-*` as symlinks. That was a mirror of
 * something `bmad-method` already does natively: `bmad-method install` writes
 * its skills into `.agents/skills/bmad-*` and into each `--tools` root itself,
 * per repo, versioned by `_bmad/_config/manifest.yaml`.
 *
 * Two sources of truth for the same files is a bug waiting for one of them to
 * move, and on 2026-08-18 one did: the registry dropped `packs/bmad`, and every
 * machine without a warm cache lost `pjangler project create`.
 *
 * BMAD is now owned end to end by the external `bmad-method` npm package, and
 * pjangler's BMAD rules are a wrapper around it: install it, keep it current,
 * keep its CLI projections configured. `packs[]` still exists for real Skillex
 * packs; `bmad` is no longer special to it in any way.
 */

export type RuleStatus = "pass" | "fail" | "warn" | "skip";


export interface AuditFinding {
  id: string;
  title: string;
  status: RuleStatus;
  summary: string;
  details: string[];
  fixable: boolean;
  /**
   * PJAN-84: "project" (the repo can fix it, and a failure gates the repo) or
   * "host" (this machine's shared state — reported, never gating). Absent means
   * "project".
   */
  scope?: "project" | "host";
}


export interface AuditReport {
  repo: string;
  /** Is the audited PROJECT in parity? Host findings never affect this. */
  ok: boolean;
  /** Is this machine's shared state healthy? Reported separately, never gating. */
  hostOk?: boolean;
  auditedAt: string;
  rules: AuditFinding[];
}


export interface MigrationRuleResult {
  id: string;
  title: string;
  status: "applied" | "noop" | "blocked" | "skipped" | "partial";
  summary: string;
  changedFiles: string[];
  details: string[];
}


export interface MigrationReport {
  repo: string;
  dryRun: boolean;
  ok: boolean;
  selectedRules: string[];
  results: MigrationRuleResult[];
  changedFiles: string[];
}


interface RoleMeta {
  role: string;
  roleDir: string;
  roleYamlPath: string;
  repo: string;
  agentId: string;
  profileName: string;
  displayName: string;
  purpose: string;
  botHandle: string;
  /** The named-agent declaration in role.yaml `identity:`; `none` for an unnamed post. */
  identity: RoleIdentity;
  /** FLUME-52: the employee's provider-verified native Plane user, or null until `adopt-actor ... plane` has verified one. */
  planeIdentity: RolePlaneIdentity | null;
  runtimeRepo: string;
  runtimeOwner: string;
  planeWorkspace: string;
  ticketProviderName: string;
  ticketProviderBoardId: string;
  ticketProviderIdentifier: string;
  bloodbankEnabled: string;
  deploymentSystemd: string;
  serviceStateGateway: string;
  legacyReconcileEnabled: string;
  legacyReconcileGraceHours: string;
  legacyReconcileAutoReview: string;
  legacyScrumGraceHours: string;
  legacyScrumAutoReview: string;
}


export interface Context {
  repoRoot: string;
  dryRun: boolean;
  pjanglerRoot: string;
  homeDir: string;
  /** Exact BMAD package version used by an in-flight fresh-project transaction. */
  bmadVersionPin?: string;
  // PJAN-28: opt-in gate for mapping legacy committed skills into
  // .agents/skills.json. Absent/false => migrate only REPORTS the proposal.
  acceptRegistryMatches?: boolean;
  /**
   * The service manager's platform. Absent means `hostPlatform()` (process.platform, or the
   * FLUME_HOST_PLATFORM test seam). A launchd host gets explicit "not observable" findings from every
   * systemd rule instead of a failure, and a launchd observation of the one multiplexed gateway.
   */
  platform?: NodeJS.Platform;
}


/** This audit's service-manager platform. */
function ctxPlatform(ctx: Context): NodeJS.Platform {
  return ctx.platform ?? hostPlatform();
}


export interface RecipeOwnedCheck {
  id: string;
  title: string;
  /**
   * PJAN-84: "host" for a rule about this MACHINE's shared state, which the
   * audited repository cannot change. Absent means "project". See
   * LifecycleScope in src/recipes/types.ts.
   */
  scope?: "project" | "host";
  audit: (ctx: Context) => AuditFinding | Promise<AuditFinding>;
  migrate: (ctx: Context, finding: AuditFinding) => MigrationRuleResult | Promise<MigrationRuleResult>;
}


function normalizeNewlines(value: string): string {
  return value.replace(/\r\n/g, "\n");
}


function readText(path: string): string {
  return normalizeNewlines(readFileSync(path, "utf8"));
}


function safeReadText(path: string): string | null {
  return existsSync(path) ? readText(path) : null;
}


function ensureParent(path: string): void {
  mkdirSync(dirname(path), { recursive: true });
}


function writeText(path: string, content: string): void {
  ensureParent(path);
  writeFileSync(path, content);
}


function tryParseJson(text: string | null): Record<string, unknown> | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
}


/**
 * One YAML scalar as text: surrounding quotes removed, a trailing `# comment`
 * dropped. Matches the template's shell `yaml_get` (hermes-agent-template
 * 4582731), so `enabled: false  # why` is the quarantine it says on both sides;
 * kept verbatim here it read `false  # why`, which `roleBloodbankEnabled`
 * called malformed while 80-registry.sh projects a quarantine.
 */
function yamlScalarText(rest: string): string {
  const raw = rest.trim();
  if (raw === "" || raw.startsWith("#")) return "";
  const doubled = /^"((?:[^"\\]|\\.)*)"(?:[ \t]+#.*)?$/.exec(raw);
  if (doubled) return doubled[1]!;
  const single = /^'((?:[^']|'')*)'(?:[ \t]+#.*)?$/.exec(raw);
  if (single) return single[1]!.replace(/''/g, "'");
  if (raw.startsWith('"') || raw.startsWith("'")) return raw.replace(/^['"]|['"]$/g, "").trim();
  return raw.replace(/[ \t]+#.*$/, "").trim();
}


function yamlGet(text: string, keyPath: string): string {
  const parts = keyPath.split(".");
  const lines = text.split("\n");
  let start = 0;
  // The indentation of the block being searched. The top level is 0; a child
  // block's is whatever its FIRST line uses, never an assumed parent + 2 -- a
  // 4-space `bloodbank:` block read as absent under that assumption, i.e.
  // enabled.
  let indent = 0;
  let parentIndent = -1;
  for (let idx = 0; idx < parts.length; idx += 1) {
    const key = parts[idx]!;
    let found = false;
    let blockIndent: number | null = idx === 0 ? indent : null;
    for (let i = start; i < lines.length; i += 1) {
      const line = lines[i]!;
      if (!line.trim() || line.trim().startsWith("#")) continue;
      const match = line.match(/^(\s*)([^:#]+):\s*(.*)$/);
      const currentIndent = line.length - line.trimStart().length;
      if (idx > 0 && currentIndent <= parentIndent) break;
      if (blockIndent === null) blockIndent = currentIndent;
      if (!match) continue;
      const currentKey = match[2]!.trim();
      const rest = match[3]!.trim();
      if (currentIndent !== blockIndent || currentKey !== key) continue;
      found = true;
      if (idx === parts.length - 1) {
        return yamlScalarText(rest);
      }
      start = i + 1;
      parentIndent = currentIndent;
      indent = currentIndent;
      break;
    }
    if (!found) return "";
  }
  return "";
}


/**
 * A named agent, as role.yaml declares it.
 *
 * A role directory is a POST: `agent_id`/`profile` (`33god-pm`) route units,
 * registry rows and Bloodbank commands. Most posts are held by an unnamed agent
 * (`none`) whose identity memory is the compatibility bank `agent-<profile>`.
 * A NAMED agent declares who it is:
 *
 *     identity:
 *       name: grolf
 *       write_bank: agent-grolf      # optional; always agent-<name>
 *       recall_banks: [agent-33god-pm]
 *
 * Validation mirrors hermes-agent-template `.scripts/lib/role-identity.py`
 * exactly (the provisioner pins and projects from THAT answer): a name that is
 * never the post id -- `agent-<post>` is the bank the next unnamed holder
 * inherits -- a write bank of exactly `agent-<name>`, recall banks that are
 * valid ids and never the shared fallback. `recallBanks` always leads with the
 * write bank and carries no duplicates.
 */
export { readRoleIdentity, type RoleIdentity } from "../workforce/identity";
import { readRoleIdentity, type RoleIdentity } from "../workforce/identity";


let scopedAgent: string | undefined;
function agentInScope(id: string): boolean {
  return !scopedAgent || scopedAgent === id;
}
export function scopeEmployee(repo: string, id: string, rules: readonly string[]): void {
  const supported = new Set(["hermes.pm-scaffold", "hermes.runtime-singleton", "hermes.registry-parity", "hermes.bloodbank-toolsets"]);
  if (!/^[a-z0-9][a-z0-9_-]*$/u.test(id) || !rules.length || rules.some(rule => !supported.has(rule))) {
    throw new Error("--agent requires an employee id and explicit --rules (audit) or one of hermes.pm-scaffold, hermes.runtime-singleton, hermes.registry-parity, hermes.bloodbank-toolsets");
  }
  if (!discoverRoles(repo).some(role => role.agentId === id)) throw new Error(`No provisioned employee ${id} in ${repo}`);
  scopedAgent = id;
}
function discoverRoles(repoRoot: string): RoleMeta[] {
  const rolesDir = join(repoRoot, "agents", "hermes");
  if (!existsSync(rolesDir)) return [];
  return readdirSync(rolesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const roleDir = join(rolesDir, entry.name);
      const roleYamlPath = join(roleDir, "role.yaml");
      if (!existsSync(roleYamlPath)) return null;
      const text = readText(roleYamlPath);
      const runtimeRepoRaw = yamlGet(text, "runtime.github_repo");
      return {
        role: yamlGet(text, "role") || entry.name,
        roleDir,
        roleYamlPath,
        repo: yamlGet(text, "repo"),
        agentId: yamlGet(text, "agent_id"),
        profileName: yamlGet(text, "profile") || yamlGet(text, "agent_id"),
        displayName: yamlGet(text, "display_name"),
        purpose: yamlGet(text, "purpose"),
        botHandle: yamlGet(text, "telegram.bot_username"),
        identity: readRoleIdentity(text, yamlGet(text, "agent_id"), yamlGet(text, "profile") || yamlGet(text, "agent_id")),
        planeIdentity: readRolePlaneIdentity(text),
        runtimeRepo: runtimeRepoRaw.includes("/") ? runtimeRepoRaw.split("/").slice(-1)[0] ?? runtimeRepoRaw : runtimeRepoRaw,
        runtimeOwner: yamlGet(text, "runtime.github_owner"),
        planeWorkspace: yamlGet(text, "ticket_provider.workspace") || yamlGet(text, "plane.workspace"),
        ticketProviderName: yamlGet(text, "ticket_provider.name"),
        ticketProviderBoardId: yamlGet(text, "ticket_provider.board_id"),
        ticketProviderIdentifier: yamlGet(text, "plane.identifier"),
        bloodbankEnabled: roleBloodbankEnabledText(text),
        deploymentSystemd: yamlGet(text, "deployment.systemd"),
        serviceStateGateway: yamlGet(text, "service_state.gateway"),
        legacyReconcileEnabled: yamlGet(text, "reconcile.enabled"),
        legacyReconcileGraceHours: yamlGet(text, "reconcile.grace_hours"),
        legacyReconcileAutoReview: yamlGet(text, "reconcile.auto_review"),
        legacyScrumGraceHours: yamlGet(text, "scrum_master.grace_hours"),
        legacyScrumAutoReview: yamlGet(text, "scrum_master.auto_review"),
      } satisfies RoleMeta;
    })
    .filter((value): value is RoleMeta => Boolean(value) && agentInScope(value!.agentId));
}


/** The org chart, resolved the way workforce/role.ts writes it (HERMES_AGENTS_REGISTRY, ..., HERMES_FLEET_HOME). */
function registryPath(homeDir: string): string {
  return resolveAgentRegistryPath(process.env, homeDir);
}


// Retired per-agent systemd contract. Since 2026-10-11 ONE host gateway
// (hermes-gateway.service, `hermes gateway run`, HERMES_HOME=~/.hermes) serves
// every profile, and the fleet command lane (registry `gateways.bloodbank`,
// routed by data.target_agent_id) rides on it. An agent has no unit of its own:
// per-agent consumer units, checkpoint timers and the per-agent `gateway_unit`
// are legacy. This constant is the ONLY place the legacy key names may appear —
// tests/fleet-shared-bloodbank-regressions.mjs enforces that scoping so the
// legacy contract can be detected and cleaned but never provisioned again.
const LEGACY_SYSTEMD_KEYS = ["consumer_unit", "checkpoint_timer", "gateway_unit"] as const;

/**
 * The one host gateway unit. It serves every profile and is NEVER a per-agent
 * artifact: nothing in this file may enable, disable, stop, restart or remove it
 * (restarts go through `hermes-gateway-restart --reason "<why>"` only).
 */
const HOST_GATEWAY_UNIT = "hermes-gateway.service";
/** The only sanctioned way to restart the host gateway. */
const HOST_GATEWAY_RESTART = "hermes-gateway-restart";

/**
 * The retired per-agent gateway unit name for an agent id. Used ONLY to detect and
 * disable a leftover: a loaded one can hijack the host role, and is a conflict. The
 * host unit can never be produced by this, but the guard is explicit anyway.
 */
function retiredAgentGatewayUnit(agentId: string): string {
  return `hermes-${agentId}-gateway.service`;
}

/** True for the host gateway unit, which no per-agent code path may touch. */
function isHostGatewayUnit(unit: string): boolean {
  return unit === HOST_GATEWAY_UNIT;
}


/** A provider-verified native Plane user, as the employee's definition records it. */
export interface RolePlaneIdentity { nativeUserId: string; credentialRef: string }

/**
 * FLUME-52: the native Plane identity an ACTIVE employee's role.yaml carries in
 * `company_identity.bindings.plane`. Only an ADOPTED binding (`native_actor_id`
 * set, equal to the requested `principal`, i.e. verified by Pilot) is projected; a bare
 * request, a suspended or retired employee, or a malformed block projects nothing,
 * so the registry never gains an unverified principal.
 */
export function readRolePlaneIdentity(text: string): RolePlaneIdentity | null {
  let root: unknown;
  try {
    const doc = YAML.parseDocument(text, { uniqueKeys: true });
    if (doc.errors.length > 0) return null;
    root = doc.toJS();
  } catch {
    return null;
  }
  const block = (root as Record<string, unknown> | null)?.company_identity;
  if (!block || typeof block !== "object" || Array.isArray(block)) return null;
  const identity = block as Record<string, unknown>;
  if (identity.status !== "active") return null;
  const bindings = identity.bindings;
  const plane = bindings && typeof bindings === "object" ? (bindings as Record<string, unknown>).plane : undefined;
  if (!plane || typeof plane !== "object" || Array.isArray(plane)) return null;
  const binding = plane as Record<string, unknown>;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
  if (typeof binding.principal !== "string" || !uuid.test(binding.principal)) return null;
  if (binding.native_actor_id !== binding.principal) return null;
  if (typeof binding.credential_ref !== "string" || !/^op:\/\/[^/\s]+\/[A-Za-z0-9]{26}\/[A-Za-z0-9]+$/u.test(binding.credential_ref)) return null;
  return { nativeUserId: binding.principal, credentialRef: binding.credential_ref };
}


/**
 * How a registry row's native Plane identity (`plane.member_id`, `plane.key_ref`)
 * disagrees with the verified binding in role.yaml. role.yaml is the SSOT; the
 * registry carries a projection only. Absent a verified binding nothing is claimed,
 * so legacy rows are left alone rather than guessed at.
 */
function registryPlaneIdentityDrift(role: RoleMeta, entry: Record<string, unknown>): string[] {
  const bound = role.planeIdentity;
  if (!bound) return [];
  const plane = (typeof entry.plane === "object" && entry.plane !== null && !Array.isArray(entry.plane)) ? entry.plane as Record<string, unknown> : {};
  const out: string[] = [];
  const show = (value: unknown) => (typeof value === "string" && value !== "" ? `"${value}"` : "absent");
  if (plane.member_id !== bound.nativeUserId) out.push(`registry plane.member_id for ${role.agentId} is ${show(plane.member_id)} (role.yaml's verified native Plane user is "${bound.nativeUserId}")`);
  if (plane.key_ref !== bound.credentialRef) out.push(`registry plane.key_ref for ${role.agentId} is ${show(plane.key_ref)} (role.yaml's verified credential reference is "${bound.credentialRef}")`);
  return out;
}


/**
 * How a registry row's named-agent projection disagrees with role.yaml.
 *
 * role.yaml `identity:` is the SSOT and 80-registry.sh projects it into
 * `agents.<id>.identity` + `agents.<id>.hindsight.{write_bank,recall_banks}`.
 * A named role whose row lacks the projection leaves every registry reader
 * (the profile observer, 10-hermes-profile.sh's fallback) on the post's
 * compatibility bank; a row that still names an agent the role no longer
 * declares pins the post to somebody's private bank. Both are drift.
 */
function registryIdentityDrift(role: RoleMeta, entry: Record<string, unknown>): string[] {
  const out: string[] = [];
  if (role.identity.state === "invalid") return out;
  const hindsight = (typeof entry.hindsight === "object" && entry.hindsight !== null && !Array.isArray(entry.hindsight))
    ? entry.hindsight as Record<string, unknown>
    : {};
  const rowIdentity = typeof entry.identity === "string" && entry.identity.trim() !== "" ? entry.identity : undefined;
  if (role.identity.state === "named") {
    const { name, writeBank, recallBanks } = role.identity;
    if (rowIdentity !== name) {
      out.push(`registry identity for ${role.agentId} is ${rowIdentity ? `"${rowIdentity}"` : "absent"} (role.yaml names "${name}")`);
    }
    if (hindsight.write_bank !== writeBank) {
      out.push(`registry hindsight.write_bank for ${role.agentId} is ${typeof hindsight.write_bank === "string" ? `"${hindsight.write_bank}"` : "absent"} (role.yaml declares "${writeBank}")`);
    }
    const rowRecall = Array.isArray(hindsight.recall_banks) ? hindsight.recall_banks : [];
    if (JSON.stringify(rowRecall) !== JSON.stringify(recallBanks)) {
      out.push(`registry hindsight.recall_banks for ${role.agentId} is [${rowRecall.join(", ")}] (role.yaml declares [${recallBanks.join(", ")}])`);
    }
  } else if (rowIdentity !== undefined) {
    out.push(`registry names ${role.agentId} "${rowIdentity}" but ${role.role}/role.yaml declares no identity`);
  }
  return out;
}


/** The title a row carries against the one role.yaml declares: what an em desk converted to pm leaves behind until its row is projected. */
function registryRoleDrift(role: RoleMeta, entry: Record<string, unknown>): string[] {
  return typeof entry.role === "string" && entry.role !== "" && entry.role !== role.role
    ? [`registry role for ${role.agentId} is "${entry.role}" (role.yaml declares "${role.role}")`]
    : [];
}


/**
 * A retired row whose role.yaml still says the employee is on the bus. Never repaired by switching the row back on:
 * that is how a remediation un-retired an employee. Which side is right is a person's call, so both ways out are named.
 */
function retiredGateDrift(role: RoleMeta, entry: Record<string, unknown>): string[] {
  return isRetiredRow(entry) && roleBloodbankEnabled(role) === true
    ? [`${role.agentId} is retired in the registry but its role.yaml still enables bloodbank; run: flume retire ${role.agentId} --apply (or, to bring the employee back, ${join(role.roleDir, ".scripts", "80-registry.sh")})`]
    : [];
}


/**
 * Write onto a registry row what its role.yaml declares, in place: title, purpose, role directory, bloodbank gate,
 * named identity and verified native Plane identity. Returns one line per change; no lines means the row was in step.
 * The one projection `hermes.registry-parity` and `flume onboard` share, so a converted desk and a remediated one
 * end up with the same row. It merges: `plane.project_id`, `scope_label` and every key it does not own are kept.
 */
function projectRoleRow(role: RoleMeta, entry: Record<string, unknown>, repoRoot: string): string[] {
  const changes: string[] = [];
  const retired = isRetiredRow(entry);
  if (registryRoleDrift(role, entry).length) {
    changes.push(`project role ${String(entry.role)} -> ${role.role} onto ${role.agentId}`);
    entry.role = role.role;
  }
  if (role.purpose && entry.purpose !== role.purpose) {
    entry.purpose = role.purpose;
    changes.push(`project role purpose onto ${role.agentId}`);
  }
  const entryRoleDir = String(entry.role_dir ?? "");
  if (entryRoleDir && realOrSelf(entryRoleDir) !== realOrSelf(role.roleDir)) {
    changes.push(`repoint ${role.agentId} role_dir -> ${role.roleDir}`);
    entry.role_dir = role.roleDir;
    entry.project_path = repoRoot;
  }
  // Converge on the fleet-bloodbank standard: advertise fleet routing. A retired row stays off whatever role.yaml says.
  const bloodbank = (entry.bloodbank ?? {}) as Record<string, unknown>;
  const enabled = retired ? false : roleBloodbankEnabled(role) ?? false;
  if (bloodbank.enabled !== enabled || bloodbank.gateway_scope !== "fleet" || bloodbank.target_agent_id !== role.agentId) {
    changes.push(`normalize fleet bloodbank routing for ${role.agentId} with enabled=${enabled}`);
    entry.bloodbank = { ...bloodbank, enabled, gateway_scope: "fleet", target_agent_id: role.agentId };
  }
  // Named agents: project role.yaml identity exactly as 80-registry.sh does.
  if (registryIdentityDrift(role, entry).length > 0) {
    const hindsight = (typeof entry.hindsight === "object" && entry.hindsight !== null && !Array.isArray(entry.hindsight))
      ? { ...(entry.hindsight as Record<string, unknown>) }
      : {};
    if (role.identity.state === "named") {
      changes.push(`project named identity "${role.identity.name}" (bank ${role.identity.writeBank}) onto ${role.agentId}`);
      entry.identity = role.identity.name;
      entry.hindsight = { ...hindsight, write_bank: role.identity.writeBank, recall_banks: [...role.identity.recallBanks] };
    } else if (role.identity.state === "none" && typeof entry.identity === "string") {
      const prior = entry.identity;
      changes.push(`drop stale identity "${prior}" from ${role.agentId} (role.yaml declares none)`);
      delete entry.identity;
      if (hindsight.write_bank === `agent-${prior}`) delete entry.hindsight;
    }
  }
  // FLUME-52: project the verified native Plane identity exactly as role.yaml records it. Not onto a retired row: a
  // `plane` block is the board claim retiring removed.
  if (!retired && role.planeIdentity && registryPlaneIdentityDrift(role, entry).length > 0) {
    const plane = (typeof entry.plane === "object" && entry.plane !== null && !Array.isArray(entry.plane))
      ? { ...(entry.plane as Record<string, unknown>) }
      : {};
    changes.push(`project verified native Plane identity ${role.planeIdentity.nativeUserId} (key ${role.planeIdentity.credentialRef}) onto ${role.agentId}`);
    entry.plane = { ...plane, member_id: role.planeIdentity.nativeUserId, key_ref: role.planeIdentity.credentialRef };
  }
  return changes;
}


/**
 * `flume onboard` on an existing desk: bring its registry row in step with role.yaml, and touch no other row. Written
 * under the fleet registry lock from the row as it is on disk then, one changed path at a time, so comments, quoting
 * and another writer's edits survive. `absent` is a desk with no row yet, which only provisioning creates.
 */
export async function projectRegistryRow(options: { repoRoot: string; roleDir: string; registryPath: string; dryRun: boolean }): Promise<{ state: "absent" | "unchanged" | "changed"; agentId: string; changes: string[] }> {
  const role = discoverRoles(options.repoRoot).find((candidate) => resolve(candidate.roleDir) === resolve(options.roleDir));
  if (!role) throw new Error(`${options.roleDir} has no role.yaml`);
  if (roleBloodbankEnabled(role) === null) throw new Error(`${role.roleYamlPath}: bloodbank.enabled must be the strict YAML boolean true or false`);
  if (role.identity.state === "invalid") throw new Error(`${role.roleYamlPath}: ${role.identity.reason}`);
  const project = (): { state: "absent" | "unchanged" | "changed"; agentId: string; changes: string[] } => {
    const row = (readRegistry(options.registryPath) ?? {})[role.agentId];
    if (!row || typeof row !== "object" || Array.isArray(row)) return { state: "absent", agentId: role.agentId, changes: [] };
    const next = structuredClone(row) as Record<string, unknown>;
    const changes = projectRoleRow(role, next, options.repoRoot);
    if (!changes.length) return { state: "unchanged", agentId: role.agentId, changes };
    if (!options.dryRun) updateRegistryDocumentUnlocked(options.registryPath, (document) => patchYamlNode(document, ["agents", role.agentId], row, next));
    return { state: "changed", agentId: role.agentId, changes };
  };
  return options.dryRun ? project() : withRegistryLock(options.registryPath, async () => project());
}


/**
 * How the registry's lifecycle projection (`company_identity`, `gateway_consumer`) disagrees with each row's
 * owning definition and desk config. Every row, not only this repository's: see workforce/registry-lifecycle.ts.
 */
function registryLifecycleDrift(registry: Record<string, unknown>, fleet: string): string[] {
  const out: string[] = [];
  for (const [agentId, entry] of Object.entries(registry)) {
    if (!agentInScope(agentId)) continue;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    out.push(...lifecycleDrift(row, rowLifecycle(agentId, row, fleet)));
  }
  return out;
}


/**
 * Apply the JS-side delta (before -> after) onto an already-parsed YAML Document, node by node.
 *
 * YAML.stringify on the plain JS object would re-render every scalar and lose quoting the operators
 * and other tools depend on (an ISO timestamp left quoted on disk must stay a string, not become a
 * plain scalar that PyYAML reads as a datetime). Only paths that actually changed are touched;
 * comments and untouched styles survive. `before` must be the value of `path` parsed from the same
 * source text the Document came from.
 */
function patchYamlNode(document: ReturnType<typeof YAML.parseDocument>, path: (string | number)[], before: unknown, after: unknown): void {
  if (isDeepStrictEqual(before, after)) return;
  const isPlain = (value: unknown): value is Record<string, unknown> =>
    Boolean(value) && typeof value === "object" && !Array.isArray(value);
  if (isPlain(before) && isPlain(after) && YAML.isMap(document.getIn(path, true))) {
    for (const key of Object.keys(before)) {
      if (!(key in after)) document.deleteIn([...path, key]);
    }
    for (const [key, value] of Object.entries(after)) {
      patchYamlNode(document, [...path, key], before[key], value);
    }
    return;
  }
  if (after === undefined) document.deleteIn(path);
  else document.setIn(path, document.createNode(after));
}


function legacyConsumerUnitPath(homeDir: string, agentId: string): string {
  return join(homeDir, ".config", "systemd", "user", `hermes-${agentId}-consumer.service`);
}


function systemctlUser(args: string[]): { ok: boolean; stdout: string; stderr: string } {
  // A launchd host has no user manager to ask; say so rather than spawning a missing binary.
  if (isLaunchdHost(hostPlatform())) return { ok: false, stdout: "", stderr: launchdNotObservable("systemd --user units") };
  const result = spawnSync("systemctl", ["--user", ...args], { encoding: "utf8" });
  // A spawn that never started (no systemctl on PATH) leaves stdout and stderr
  // unset, and `.trim()` on them would throw out of the audit.
  return {
    ok: result.status === 0,
    stdout: (result.stdout ?? "").trim(),
    stderr: (result.stderr ?? "").trim(),
  };
}


function lstatIfPresent(path: string): ReturnType<typeof lstatSync> | undefined {
  try {
    return lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}



function isContainedBy(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (rel !== ".." && !rel.startsWith("../") && !rel.startsWith("..\\"));
}



function atomicWriteBuffer(path: string, content: Buffer, mode: number, temporary: string): void {
  writeFileSync(temporary, content, { flag: "wx" });
  chmodSync(temporary, mode);
  renameSync(temporary, path);
}


function readProjectJson(ctx: Context): Record<string, unknown> | null {
  return tryParseJson(safeReadText(join(ctx.repoRoot, ".project.json")));
}


interface DeclaredAgentEntry {
  agentId: string;
  role?: string;
  roleDir?: string;
  extras: Record<string, unknown>;
}


function readDeclaredAgents(ctx: Context): DeclaredAgentEntry[] {
  const project = readProjectJson(ctx);
  const agents = project?.agents as Record<string, unknown> | undefined;
  if (!agents || typeof agents !== "object") return [];
  return Object.entries(agents).filter(([agentId]) => agentInScope(agentId)).map(([agentId, value]) => {
    const entry = (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}) as Record<string, unknown>;
    return {
      agentId,
      role: typeof entry.role === "string" ? entry.role : undefined,
      roleDir: typeof entry.role_dir === "string" ? entry.role_dir : undefined,
      extras: Object.fromEntries(Object.entries(entry).filter(([key]) => key !== "role" && key !== "role_dir")),
    };
  });
}


/**
 * True when a declared/registered agent has no `role.yaml` behind it -- i.e.
 * the role is unprovisioned or half-provisioned rather than merely drifted.
 *
 * PJAN-75: this predicate is deliberately SHARED between `sot.project-json`
 * and `hermes.registry-parity`. Those two rules used to test the same
 * condition independently and reach opposite conclusions: registry-parity
 * called it a non-fixable blocker ("provision or restore the role, do not
 * delete its registry/declaration") while project-json quietly deleted the
 * declaration as invalid. A single `migrate --all` therefore destroyed the
 * only repo-local record of an agent's identity AND still left the audit
 * failing, because the fleet registry entry it could not see survived.
 *
 * An empty/missing role_dir counts as unprovisioned for the same reason: there
 * is nothing on disk to recover the identity from, so the declaration is all
 * that is left of it.
 */
function declaredRoleIsUnprovisioned(repoRoot: string, roleDir: string | undefined): boolean {
  if (!roleDir) return true;
  return !existsSync(join(resolve(repoRoot, roleDir), "role.yaml"));
}


// ---------------------------------------------------------------------------
// The ONE soul composer
// ---------------------------------------------------------------------------
//
// A SOUL used to be rendered by three different things, and all three had
// stamped a different generation onto the live fleet:
//
//   1. `templates/hermes-agent/template/SOUL.md.jinja` -- an `{% if role ==
//      "pm" %}` ladder, evaluated once at hire and never re-read.
//   2. `renderSoul()` right here -- a hand-maintained TypeScript duplicate of
//      the same prose, used by this rule's migration.
//   3. `templates/hermes-agent/scripts/momo-unify-agent.py` -- a third renderer
//      driven off momo's `momo-agent.spec.yaml`, with no caller anywhere.
//
// Measured on 2026-09-20: `bloodbank-pm` (Jul 23) and `pjangler-pm` (Aug 29)
// differ only by identity substitution and generation drift -- there is no
// agent-authored content in ANY deployed SOUL, and Hermes itself only ever
// seeds its default into an EMPTY profile (`hermes_cli/config.py`
// `_ensure_default_soul_md`), never over one that exists. So re-composing is
// safe: nothing evolved is being clobbered.
//
// The role prose lives in `<flume>/roles/` now -- one file per role, branchable
// by `cp` -- and this is the only thing that turns it into a SOUL. The copier
// template renders a placeholder that flume overwrites; renderer (3) is gone.

/** What a deployed agent supplies to the composer. Everything else comes from `roles/`. */
export interface SoulIdentity {
  agentId: string;
  role: string;
  repo: string;
  displayName: string;
  profileName: string;
  purpose: string;
  botHandle: string;
  /**
   * The `soul_tone` key from `role.yaml`.
   *
   * Empty for every role hired before `role.yaml` carried one, which is all 60
   * deployed today: tone was a hire-time-only copier variable that was never
   * persisted anywhere. `resolveSoulTone` recovers those by RECOGNISING the
   * tone paragraph already in the deployed soul rather than normalising the
   * whole fleet to `direct`.
   */
  soulTone: string;
  /**
   * The Hindsight project bank: the basename of the repo's git toplevel
   * (`33GOD`, `bloodbank`), which is how every agent resolves its active bank.
   * `repo` is the registry slug (`33god`) and naming it creates a new, empty
   * bank. Falls back to `repo` when the checkout cannot be located.
   */
  projectBank?: string;
  /**
   * The named-agent identity (role.yaml `identity:`), absent for an unnamed
   * post. A named agent is addressed by name, told that the agent id is only
   * the post it holds, and shown its personal bank plus the history banks it
   * may recall. An unnamed post composes byte-identically to before names
   * existed.
   */
  named?: { name: string; writeBank: string; recallBanks: string[] };
  /**
   * The domains serving this PM's project, from the project registry. Absent
   * when that is not known (registry unreadable, checkout not registered): the
   * block already deployed is then carried forward instead of being dropped.
   */
  domains?: ProjectDomain[];
}

export interface SoulComposition {
  /** The composed soul, newline-normalised and newline-terminated. */
  text: string;
  /** The `roles/` file that supplied the charter -- `_default.md` when the role has none. */
  source: string;
  /** Which tone was used, and how it was chosen. */
  tone: { key: string; origin: "role.yaml" | "recognised" | "default" };
}

/** The role-definition directory for a flume checkout. */
export function soulRolesDir(flumeRoot: string): string {
  return join(flumeRoot, "roles");
}

/** A role name safe to resolve to a file: no separators, no dots, no surprises. */
const ROLE_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/u;

interface RoleDefinition {
  path: string;
  front: Record<string, unknown>;
  body: string;
}

function readRoleDefinition(dir: string, role: string): RoleDefinition {
  const named = ROLE_FILE_NAME.test(role) ? join(dir, `${role}.md`) : "";
  const path = named && existsSync(named) ? named : join(dir, "_default.md");
  if (!existsSync(path)) throw new Error(`roles/${basename(path)} is missing`);
  const raw = readText(path);
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/u.exec(raw);
  if (!match) throw new Error(`roles/${basename(path)} is missing its YAML frontmatter`);
  const parsed = YAML.parse(match[1] ?? "") as unknown;
  if (parsed !== null && (typeof parsed !== "object" || Array.isArray(parsed))) {
    throw new Error(`roles/${basename(path)} frontmatter must be a YAML mapping`);
  }
  return { path, front: (parsed ?? {}) as Record<string, unknown>, body: match[2] ?? "" };
}

/** A frontmatter list as markdown bullets. `code` wraps each item in backticks. */
function soulBullets(value: unknown, code: boolean): string {
  if (!Array.isArray(value) || value.length === 0) return "";
  return value.map((item) => (code ? `- \`${String(item)}\`` : `- ${String(item)}`)).join("\n");
}


function soulScalar(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}


/** `{repo}` / `{role}` interpolation, for `purpose_template` only. */
function fillPurposeTemplate(template: string, identity: SoulIdentity): string {
  return template.replace(/\{repo\}/gu, identity.repo).replace(/\{role\}/gu, identity.role);
}


function renderSoulPart(label: string, source: string, inputs: Record<string, string | null>): string {
  const result = renderScaffoldTemplate(source, inputs);
  if (!result.ok) throw new Error(`roles/${label}: ${result.detail}`);
  return result.text;
}


/** The `## Tone` paragraph of a soul that is already on disk, or "". */
function deployedToneParagraph(soul: string | null): string {
  if (!soul) return "";
  const lines = soul.split("\n");
  const heading = lines.findIndex((line) => /^##\s+Tone\s*$/u.test(line));
  if (heading < 0) return "";
  const rest = lines.slice(heading + 1);
  const next = rest.findIndex((line) => /^##\s/u.test(line));
  return (next < 0 ? rest : rest.slice(0, next)).join("\n").trim();
}


interface ToneBook {
  default: string;
  tones: Record<string, { text: string; recognise: string[] }>;
}


function readToneBook(dir: string): ToneBook {
  const path = join(dir, "_tones.yaml");
  if (!existsSync(path)) throw new Error("roles/_tones.yaml is missing");
  const parsed = YAML.parse(readText(path)) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("roles/_tones.yaml must be a YAML mapping");
  }
  const raw = parsed as Record<string, unknown>;
  const tones: ToneBook["tones"] = {};
  const declared = raw.tones;
  if (!declared || typeof declared !== "object" || Array.isArray(declared)) {
    throw new Error("roles/_tones.yaml must declare a `tones` mapping");
  }
  for (const [key, value] of Object.entries(declared as Record<string, unknown>)) {
    const entry = (value ?? {}) as Record<string, unknown>;
    const text = soulScalar(entry.text);
    if (!text) throw new Error(`roles/_tones.yaml: tone ${key} has no text`);
    const recognise = Array.isArray(entry.recognise) ? entry.recognise.map((item) => String(item)) : [];
    tones[key] = { text, recognise };
  }
  const fallback = soulScalar(raw.default) || "direct";
  if (!tones[fallback]) throw new Error(`roles/_tones.yaml: default tone ${fallback} is not declared`);
  return { default: fallback, tones };
}


/**
 * Which tone this agent gets, and why.
 *
 * `role.yaml` wins when it carries one. Otherwise the tone paragraph already
 * deployed is matched against each tone's `recognise` prefixes -- that is the
 * ONLY way to recover the operator's original choice for an agent hired before
 * `soul_tone` was persisted, and without it a re-compose silently normalises
 * every one of them to `direct`.
 */
function resolveSoulTone(book: ToneBook, identity: SoulIdentity, deployed: string | null): SoulComposition["tone"] & { text: string } {
  const declared = identity.soulTone.trim();
  if (declared && book.tones[declared]) {
    return { key: declared, origin: "role.yaml", text: book.tones[declared]!.text };
  }
  const paragraph = deployedToneParagraph(deployed);
  if (paragraph) {
    for (const [key, tone] of Object.entries(book.tones)) {
      if (tone.recognise.some((prefix) => prefix && paragraph.startsWith(prefix))) {
        return { key, origin: "recognised", text: tone.text };
      }
    }
  }
  return { key: book.default, origin: "default", text: book.tones[book.default]!.text };
}


/**
 * The `_base.md` inputs that differ between a named agent and an unnamed post.
 *
 * Every value is chosen so an UNNAMED post renders exactly the prose it always
 * did (empty inserts, the historical bank/wiring wording) -- adding names to the
 * fleet must not drift 60 deployed souls that have none.
 */
function namedAgentSoulInputs(identity: SoulIdentity): Record<string, string> {
  const named = identity.named;
  if (!named) {
    return {
      named_intro: "",
      identity_rows: "",
      identity_bank: `agent-${identity.agentId}`,
      identity_wiring: "(`memory.bank_id_template: agent-{profile}`)",
      identity_keyed_to: "your profile name",
      recall_note: "",
    };
  }
  const shown = identity.displayName.trim() || named.name;
  const post = identity.agentId;
  const history = named.recallBanks.filter((bank) => bank !== named.writeBank);
  const recallNote = history.length === 0 ? "" : [
    "",
    "",
    "Your personal bank starts with your name. What you learned before that",
    "still lives in the bank it was written to, and the provider will not",
    "recall it for you -- when a question is about your own history, recall it",
    "explicitly:",
    "",
    "```bash",
    ...history.map((bank) => `hindsight memory recall ${bank} "<question>"`),
    "```",
  ].join("\n");
  return {
    named_intro: [
      "",
      "",
      `You are a **named agent**. *${shown}* (\`${named.name}\`) is who you are;`,
      `\`${post}\` is only the post you currently hold. Your name, your personal`,
      `memory (\`${named.writeBank}\`) and your chat identity travel with you if you`,
      "ever change posts; the repo, its board and its project memory stay with the",
      `post. Answer to ${shown}. The agent id \`${post}\` remains your routing and`,
      "provenance key in every envelope, unit and registry row.",
    ].join("\n"),
    identity_rows: `\n| Name | **${shown}** (\`${named.name}\`) — a named agent holding the \`${post}\` post |`,
    identity_bank: named.writeBank,
    identity_wiring: `(pinned to your personal bank \`${named.writeBank}\` in your profile's \`hindsight/config.json\`)`,
    identity_keyed_to: `your name (\`${named.name}\`), not to the post you hold`,
    recall_note: recallNote,
  };
}


const DOMAIN_BLOCK_START = "<!-- flume:domain-specialists:start -->";
const DOMAIN_BLOCK_END = "<!-- flume:domain-specialists:end -->";

/** The generated "who serves this project" section of a PM's soul; empty for a project no domain serves. */
function domainSpecialistsBlock(domains: ProjectDomain[] | undefined, deployed: string | null): string {
  if (!domains) {
    const start = deployed?.indexOf(DOMAIN_BLOCK_START) ?? -1;
    const end = deployed?.indexOf(DOMAIN_BLOCK_END, start) ?? -1;
    return start < 0 || end < 0 ? "" : deployed!.slice(start, end + DOMAIN_BLOCK_END.length);
  }
  if (!domains.length) return "";
  return [
    DOMAIN_BLOCK_START,
    "## Domain specialists for this project",
    "",
    "These specialists serve this project in their own field. When a ticket needs one, ask that specialist before you",
    "hand the work to a general worker. The ticket, its review and the board stay yours.",
    "",
    ...domains.map((domain) => `- **${domain.name}**: \`${domain.specialist}\`${domain.about ? `. ${domain.about}.` : ""}`),
    "",
    "Reach one with a Bloodbank command, `bloodbank.agent.invocation.start`: `target_agent_id` is the name in",
    "backticks, and the prompt names the ticket and what you need back.",
    "",
    "Generated from the project registry. To change it, link or unlink the domain there (`pj domain link`).",
    DOMAIN_BLOCK_END,
  ].join("\n");
}


/** composeSoul refused because the role file is retired (see `retired:` in roles/<role>.md). */
export class RetiredRoleError extends Error {
  constructor(readonly role: string, message: string) { super(message); this.name = "RetiredRoleError"; }
}


/**
 * Compose one agent's SOUL from `<flumeRoot>/roles/`.
 *
 * `deployed` is the soul currently on disk, when there is one. It is read to
 * recover an unpersisted tone, and to keep the generated domain section when the
 * project registry cannot be read. Everything else in the output comes from
 * `roles/`, `role.yaml` and the project registry.
 *
 * Throws when `roles/` is malformed. Callers check `existsSync(soulRolesDir())`
 * first: a packaged install without the directory composes nothing rather than
 * inventing a soul.
 */
export function composeSoul(flumeRoot: string, identity: SoulIdentity, deployed: string | null = null): SoulComposition {
  const dir = soulRolesDir(flumeRoot);
  const base = join(dir, "_base.md");
  if (!existsSync(base)) throw new Error("roles/_base.md is missing");
  const definition = readRoleDefinition(dir, identity.role);
  // A retired role has a notice for a body, never a charter: composing it would overwrite a desk's
  // live SOUL with the notice. Callers treat this as "leave the desk as it is".
  if (definition.front.retired !== undefined && definition.front.retired !== null) {
    throw new RetiredRoleError(identity.role, retiredRole(flumeRoot, identity.role)?.message
      ?? `Role "${identity.role}" is retired: launch mode on a single PM replaced it.`);
  }
  const tone = resolveSoulTone(readToneBook(dir), identity, deployed);

  const purposeTemplate = soulScalar(definition.front.purpose_template) || "{role} agent for {repo}";
  const purpose = identity.purpose.trim() || fillPurposeTemplate(purposeTemplate, identity);
  const shared: Record<string, string | null> = {
    ...namedAgentSoulInputs(identity),
    repo: identity.repo,
    project_bank: identity.projectBank?.trim() || identity.repo,
    role: identity.role,
    agent_id: identity.agentId,
    display_name: identity.displayName || identity.agentId,
    profile: identity.profileName || identity.agentId,
    telegram: identity.botHandle ? `@${identity.botHandle}` : "(unwired)",
    purpose,
  };

  const behavior = renderSoulPart(basename(definition.path), definition.body.trim(), {
    ...shared,
    prime_directives: soulBullets(definition.front.prime_directives, false),
    bloodbank_events: soulBullets(definition.front.bloodbank_events, true),
    default_execution: soulScalar(definition.front.default_execution),
    domain_specialists: identity.role === "pm" ? domainSpecialistsBlock(identity.domains, deployed) : "",
  });

  const composed = renderSoulPart("_base.md", readText(base), {
    ...shared,
    tone: tone.text,
    role_behavior: behavior.trim(),
  });

  // An empty frontmatter block leaves a blank line where its bullets would have
  // been. Collapse runs rather than making every role file carry the same
  // conditional whitespace the jinja ladder used to.
  const text = `${composed.replace(/\n{3,}/gu, "\n\n").trimEnd()}\n`;
  return { text, source: definition.path, tone: { key: tone.key, origin: tone.origin } };
}


/**
 * The provenance line every composed soul carries, and the thing that makes a
 * later compose safe: a soul that has it was written by this composer.
 */
export const SOUL_COMPOSED_MARKER = "Composed by flume from roles/";


/**
 * The opt-in that narrows `hermes.pm-scaffold` to a scripts-only refresh.
 *
 * A full remediation also composes SOUL.md (tracked and runtime), rewrites the
 * `hermes` wrapper and `.gitignore`, seeds the ignored runtime, upserts
 * `runtime/profile.yaml` metadata and adds missing registry rows. Each of those
 * has its own owner and its own moment; a fleet-wide template bump that only
 * changed `.scripts/` must be able to land without composing every soul in the
 * fleet as a side effect. `flume remediate hermes.pm-scaffold --scripts-only`
 * sets this for the process: the verbatim `.scripts/**` and the rendered
 * `.scripts/sentinel.prompt.md` are refreshed, locally-modified scripts are
 * still preserved, and nothing outside `.scripts/` is written.
 */
export const SCAFFOLD_SCRIPTS_ONLY_ENV = "FLUME_SCAFFOLD_SCRIPTS_ONLY";
export const SCAFFOLD_SOUL_ONLY_ENV = "FLUME_SCAFFOLD_SOUL_ONLY";
export const SCAFFOLD_SOUL_POLICY_ENV = "FLUME_SCAFFOLD_SOUL_POLICY";

/** Project only the named canonical one-line PM directive into composer-owned text. */
export function projectProportionateVerification(current: string, canonical: string): string {
  const title = "**Proportionate verification, honest handback**";
  const anchor = "**Evidence over status**";
  const roleHeading = "## Role-specific behavior";
  const count = (text: string, part: string) => text.split(part).length - 1;
  const section = (text: string) => {
    if (count(text, roleHeading) !== 1) throw new Error("ambiguous or missing Role-specific behavior section");
    const start = text.indexOf(roleHeading);
    if ((start !== 0 && text[start - 1] !== "\n") || !/^## Role-specific behavior\r?\n/.test(text.slice(start))) throw new Error("invalid Role-specific behavior heading");
    const directives = "**Prime directives (non-negotiable):**";
    if (count(text, directives) !== 1) throw new Error("ambiguous or missing prime directives");
    const prime = text.indexOf(directives);
    if (prime < start || text[prime - 1] !== "\n") throw new Error("invalid prime directives section");
    const beforePrime = text.slice(start + roleHeading.length, prime);
    const lastHeading = beforePrime.match(/(?:^|\n)## ([^\r\n]+)/gu)?.at(-1) ?? "";
    if (!lastHeading.includes("Provider gate")) throw new Error("prime directives are outside PM role behavior");
    const listStart = text.indexOf("\n", prime) + 1;
    if (!listStart) throw new Error("unterminated prime directives heading");
    let end = listStart;
    while (end < text.length && text.startsWith("- ", end)) {
      const newline = text.indexOf("\n", end);
      if (newline < 0) throw new Error("unterminated prime directive");
      end = newline + 1;
    }
    return { start: listStart, end };
  };
  const line = (text: string, label: string, area: { start: number; end: number }) => {
    if (count(text, label) !== 1) throw new Error(`ambiguous or missing ${label}`);
    const pos = text.indexOf(label);
    const start = text.lastIndexOf("\n", pos) + 1;
    let end = text.indexOf("\n", pos);
    if (end === -1) throw new Error(`unterminated ${label}`);
    if (text[end - 1] === "\r") end--;
    if (start < area.start || end > area.end || !text.slice(start, end).startsWith(`- ${label}`)) throw new Error(`invalid ${label} bullet`);
    const following = text.slice(text.indexOf("\n", pos) + 1).split("\n", 1)[0] ?? "";
    if (/^[ \t]+\S/u.test(following)) throw new Error(`multiline ${label} bullet is ambiguous`);
    return { start, end, text: text.slice(start, end) };
  };
  if (count(current, "<!-- Composed by flume from roles/pm.md.") !== 1) throw new Error("PM composer ownership marker required");
  const sourceArea = section(canonical);
  const directive = line(canonical, title, sourceArea).text;
  line(canonical, anchor, sourceArea);
  if (canonical.includes("\uFFFD") || current.includes("\uFFFD")) throw new Error("SOUL text is not safely UTF-8 representable");
  const area = section(current);
  const anchorLine = line(current, anchor, area);
  const occurrences = count(current, title);
  if (occurrences > 1) throw new Error("duplicate proportionate verification directive");
  if (occurrences === 1) {
    const existing = line(current, title, area);
    if (existing.start <= anchorLine.end) throw new Error("policy directive precedes its anchor");
    return current.slice(0, existing.start) + directive + current.slice(existing.end);
  }
  const newline = current.slice(anchorLine.end, anchorLine.end + 2) === "\r\n" ? "\r\n" : "\n";
  return current.slice(0, anchorLine.end) + newline + directive + current.slice(anchorLine.end);
}

/** The `## ` headings every generation of the three renderers emitted. */
const SOUL_RENDERED_SPINE = ["## Identity", "## Tone", "## Role-specific behavior"];


/**
 * Whether a deployed soul may be overwritten.
 *
 * The brief for this work stated that no deployed SOUL carries agent- or
 * operator-authored content, and that a re-compose is therefore always safe.
 * MEASURED against all 58 role directories on this host, that is true of 57 of
 * them and FALSE of `james-brennan-pm`, whose soul is a hand-written client
 * persona ("# George Carlin — James Brennan PM", `## Voice`, `## PM contract`,
 * a Slack channel id and a draft-for-human-approval rule) that no renderer ever
 * produced. A convergent compose would have deleted it on the first apply.
 *
 * So the composer refuses, exactly as the scaffold migration refuses to
 * overwrite a locally-modified script: a soul is replaceable only when it says
 * this composer wrote it, when it is Copier's explicitly marked placeholder,
 * or when it still carries the three headings every
 * generation of the three renderers emitted. Anything else is somebody's work,
 * and it is reported by name rather than repaired.
 */
export function soulIsReplaceable(deployed: string | null): boolean {
  if (deployed === null || deployed.trim() === "") return true;
  if (deployed.includes(SOUL_COMPOSED_MARKER)) return true;
  if (deployed.includes("<!-- FLUME SOUL PLACEHOLDER -- not the agent's soul.")) return true;
  const headings = new Set(deployed.split("\n").map((line) => line.trimEnd()));
  return SOUL_RENDERED_SPINE.every((heading) => headings.has(heading));
}


/** A PM's `domains` input, or nothing when the role has no use for it or the answer is not known. */
export function projectDomainsOf(role: string, roleDir: string): Pick<SoulIdentity, "domains"> {
  const domains = role === "pm" ? domainsServing(resolve(roleDir, "..", "..", "..")) : undefined;
  return domains ? { domains } : {};
}


/** A discovered role's identity, as the composer wants it. */
function soulIdentityOf(role: RoleMeta): SoulIdentity {
  return {
    agentId: role.agentId,
    role: role.role,
    repo: role.repo,
    displayName: role.displayName,
    profileName: role.profileName,
    purpose: role.purpose,
    botHandle: role.botHandle,
    soulTone: yamlGet(safeReadText(role.roleYamlPath) ?? "", "soul_tone"),
    projectBank: projectBankFor(role.roleDir, role.repo),
    ...projectDomainsOf(role.role, role.roleDir),
    ...(role.identity.state === "named"
      ? { named: { name: role.identity.name, writeBank: role.identity.writeBank, recallBanks: role.identity.recallBanks } }
      : {}),
  };
}

/**
 * The Hindsight project bank for a checkout, resolved exactly the way the
 * memory hooks resolve it (~/.claude/hooks/lib/hindsight-bank.sh), so the SOUL
 * names the bank the hooks actually write:
 *   1. `.hindsight/bank` in the main checkout root (explicit override)
 *   2. the origin remote's repo name (`delorenj/DeLoContainers` -> `DeLoContainers`)
 *   3. the main checkout root's basename (worktrees anchor to the main checkout)
 * The per-shell HINDSIGHT_BANK override is deliberately not consulted: a SOUL is
 * static. Falls back to `fallback` outside a git checkout.
 */
export function projectBankFor(start: string, fallback: string): string {
  const git = (...args: string[]) => {
    const run = spawnSync("git", ["-C", start, ...args], { encoding: "utf8" });
    return run.status === 0 ? run.stdout.trim() : "";
  };
  const common = git("rev-parse", "--path-format=absolute", "--git-common-dir");
  if (!common) return fallback;
  const root = dirname(common);
  const overrideFile = join(root, ".hindsight", "bank");
  if (existsSync(overrideFile)) {
    const override = readFileSync(overrideFile, "utf8").split("\n")
      .map((line) => line.replace(/\s+/gu, ""))
      .find((line) => line && !line.startsWith("#"));
    if (override) return override;
  }
  const url = git("remote", "get-url", "origin").replace(/\.git$/u, "");
  const name = url.split(/[/:]/u).pop() ?? "";
  if (name) return name;
  return basename(root);
}


/** The two souls a deployed role carries: the tracked copy, and the one Hermes loads. */
function soulPaths(role: RoleMeta): { tracked: string; runtime: string } {
  return { tracked: join(role.roleDir, "SOUL.md"), runtime: join(role.roleDir, "runtime", "SOUL.md") };
}


/**
 * Compose this role's soul and say how the two on-disk copies differ from it.
 *
 * The RUNTIME copy is the one that matters: `<repo>/agents/hermes/<role>/runtime/SOUL.md`
 * is what Hermes loads, and 27 of 36 profiles link straight at it. An audit
 * that only checked the tracked copy would pass a fleet whose agents were all
 * running two-generation-stale prose -- which is exactly what it did.
 */
function soulParityDetails(ctx: Context, role: RoleMeta): string[] {
  if (!existsSync(soulRolesDir(ctx.pjanglerRoot))) return [];
  const { tracked, runtime } = soulPaths(role);
  let composed: SoulComposition;
  try {
    composed = composeSoul(ctx.pjanglerRoot, soulIdentityOf(role), safeReadText(runtime) ?? safeReadText(tracked));
  } catch (error) {
    // A retired role is reported once, by hermes.launch-mode, with its conversion/retirement command.
    if (error instanceof RetiredRoleError) return [];
    return [`soul composer failed: ${error instanceof Error ? error.message : String(error)}`];
  }
  const details: string[] = [];
  const check = (path: string, note: string): void => {
    const seen = safeReadText(path);
    // Absence of the tracked copy is already the scaffold presence finding, and
    // a role with no runtime directory has no runtime soul to be stale.
    if (seen === null || seen === composed.text) return;
    if (!soulIsReplaceable(seen)) {
      details.push(`soul-authored ${relative(ctx.repoRoot, path)} (${note}; written by hand, not by any renderer — the composer will not overwrite it)`);
      return;
    }
    details.push(`soul-drift ${relative(ctx.repoRoot, path)} (${note}; composed from roles/${basename(composed.source)})`);
  };
  check(tracked, "tracked copy");
  check(runtime, "the file Hermes loads");
  return details;
}


/**
 * The one renderer, shared with the fleet scaffold observer.
 *
 * Simple `{{ name }}` substitution only. A template that has grown control
 * flow in a rendered asset is refused here rather than written half-rendered
 * into a deployed role, which is what the regex replacement it replaces would
 * have done.
 */
function renderScaffoldAsset(templateRoleDir: string, jinjaRel: string, inputs: Record<string, string | null>): string {
  const result = renderScaffoldTemplate(readText(join(templateRoleDir, jinjaRel)), inputs);
  if (!result.ok) throw new Error(`${jinjaRel}: ${result.detail}`);
  return result.text;
}


function renderHermesWrapper(role: RoleMeta, templateRoleDir: string): string {
  return renderScaffoldAsset(templateRoleDir, "hermes.jinja", { agent_id: role.agentId });
}


/** The render inputs the sentinel prompt takes, with the rule's historical fallbacks. */
function sentinelPromptInputs(role: RoleMeta): Record<string, string | null> {
  return {
    agent_id: role.agentId,
    role: role.role,
    target_repo: role.repo,
    display_name: role.displayName || role.agentId,
    ticket_provider: role.ticketProviderName || "plane",
  };
}


/**
 * Whether the hermes-agent template ever shipped exactly these bytes.
 *
 * `blobId` is git's own digest — sha1 over `blob <len>\0` — so one
 * `cat-file -e` against the template's object database decides
 * stale-versus-modified without the async lineage probe the fleet observer
 * uses. Answers `true` (the historical "stale" reading, and the behaviour of
 * every release before this) whenever that database is unavailable: an
 * npm-installed pjangler ships `templates/` as plain files with no git dir, so
 * a packaged install is unchanged. Failing closed matters — calling an
 * undecidable file "locally-modified" would make `migrate` skip a genuinely
 * stale script and quietly stop repairing it.
 */
function templateLineageProbe(templateRoot: string): (blobId: string) => boolean {
  const seen = new Map<string, boolean>();
  let usable: boolean | null = null;
  return (id) => {
    if (!id) return true;
    const memo = seen.get(id);
    if (memo !== undefined) return memo;
    if (usable === null) {
      // `rev-parse` answers for the nearest enclosing repository, so a plain
      // copy of the template nested inside some other checkout would silently
      // probe THAT repository's objects and find none of the template's --
      // reporting every file as locally-modified. Require the checkout found
      // to be the template itself.
      let root: string | null = null;
      try { root = realpathSync.native(templateRoot); } catch { root = null; }
      const top = spawnSync("git", ["-C", templateRoot, "rev-parse", "--show-toplevel"], { encoding: "utf8" });
      let found: string | null = null;
      if (top.status === 0) { try { found = realpathSync.native(top.stdout.trim()); } catch { found = null; } }
      usable = root !== null && found !== null && root === found;
    }
    if (!usable) return true;
    const hit = spawnSync("git", ["-C", templateRoot, "cat-file", "-e", id], { encoding: "utf8" }).status === 0;
    seen.set(id, hit);
    return hit;
  };
}


/** Whether the file at `path` holds bytes the template never shipped — somebody's edit, not staleness. */
function scaffoldLocallyModified(path: string, inLineage: (blobId: string) => boolean): boolean {
  const seen = observeScaffoldAsset(path);
  return seen.present && seen.blobId !== null && !inLineage(seen.blobId);
}


/** What is on disk at one owned path, by `lstat`. Filesystem only; lineage is decided separately. */
function observeScaffoldAsset(path: string): ScaffoldObservedAsset {
  const seen: ScaffoldObservedAsset = { present: false, type: null, executable: false, blobId: null, unsafeSymlink: false, unreadable: null, wip: false };
  try {
    const stat = lstatSync(path);
    seen.present = true;
    if (stat.isSymbolicLink()) {
      seen.type = "symlink";
      seen.blobId = scaffoldBlobId(Buffer.from(readlinkSync(path), "utf8"));
    } else if (stat.isDirectory()) {
      seen.type = "directory";
    } else if (stat.isFile()) {
      seen.type = "file";
      seen.executable = (stat.mode & 0o111) !== 0;
      try { seen.blobId = scaffoldBlobId(readFileSync(path)); } catch { seen.unreadable = "unreadable"; }
    } else {
      seen.type = "other";
    }
  } catch {
    // absent
  }
  return seen;
}


/**
 * The desired asset set the audit compares, read from the template WORKTREE
 * through the filesystem -- this rule stays filesystem-only (`mcp-server.ts`
 * relies on it) and the fleet observer is the one that reads git objects.
 *
 * The asset set is the rule's historical one: verbatim `.scripts/**` minus the
 * rendered prompt, rendered `hermes`, `.gitignore` and `.scripts/sentinel.prompt.md`,
 * and presence of `role.yaml`, `SOUL.md` and `.runtime-scaffold/README.md`.
 * Bytes, not normalised text: the comparison is the shared core's.
 */
function scaffoldDesiredForRule(role: RoleMeta, templateRoleDir: string, managedScripts: readonly string[]): ScaffoldDesiredAsset[] {
  const desired: ScaffoldDesiredAsset[] = [];
  const asset = (path: string, blob: string | null, incomplete: ScaffoldDesiredAsset["incomplete"] = null, presenceOnly = false): void => {
    desired.push({ path, type: "file", executable: false, blobId: blob, presenceOnly, incomplete });
  };
  for (const rel of ["role.yaml", "SOUL.md", ".runtime-scaffold/README.md"]) asset(rel, null, null, true);
  const rendered = (path: string, jinjaRel: string, inputs: Record<string, string | null>): void => {
    const source = join(templateRoleDir, jinjaRel);
    if (!existsSync(source)) { asset(path, null, { reason: "render-unsupported", detail: `render-unsupported: ${jinjaRel} is absent from the template` }); return; }
    const result = renderScaffoldTemplate(readFileSync(source).toString("utf8"), inputs);
    if (!result.ok) { asset(path, null, { reason: result.reason, detail: result.detail }); return; }
    asset(path, scaffoldBlobId(Buffer.from(result.text, "utf8")));
  };
  rendered("hermes", "hermes.jinja", { agent_id: role.agentId });
  rendered(".gitignore", ".gitignore.jinja", { role: role.role });
  for (const rel of managedScripts) asset(`.scripts/${rel}`, scaffoldBlobId(readFileSync(join(templateRoleDir, ".scripts", rel))));
  rendered(".scripts/sentinel.prompt.md", ".scripts/sentinel.prompt.md.jinja", sentinelPromptInputs(role));
  return desired;
}


function templateFiles(sourceDir: string, current = sourceDir): string[] {
  if (!existsSync(current)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    if (entry.name === "__pycache__" || entry.name.endsWith(".pyc") || entry.name.endsWith(".pyo")) continue;
    const sourcePath = join(current, entry.name);
    if (entry.isDirectory()) files.push(...templateFiles(sourceDir, sourcePath));
    else if (entry.isFile()) files.push(relative(sourceDir, sourcePath));
  }
  return files.sort();
}


/**
 * Git never shows an owner these: desk files the scaffold writes, which git does not track and an ignore rule hides.
 * A repository whose root `.gitignore` says `.*` (for editor and cache directories) hides `agents/hermes/<role>/.scripts`
 * with it, so the scripts a desk runs on exist on one disk and nowhere else. The generated `hermes` launcher is left
 * out, and so is a desk whose role.yaml is itself ignored: that repository keeps its whole desk out of git on purpose.
 */
function hiddenScaffoldFiles(repoRoot: string, role: RoleMeta, managedScripts: readonly string[]): { path: string; rule: string }[] {
  const base = relative(repoRoot, role.roleDir).split(sep).join("/");
  const wanted = ["role.yaml", "SOUL.md", ".gitignore", ".runtime-scaffold/README.md", ...managedScripts.map((rel) => `.scripts/${rel}`), ".scripts/sentinel.prompt.md"];
  const result = spawnSync("git", ["-C", repoRoot, "check-ignore", "-v", "-z", "--stdin"], {
    input: wanted.map((rel) => `${base}/${rel}`).join("\0"), encoding: "utf8", timeout: 10_000,
  });
  // 1 is "nothing is ignored", 128 "not a git repository": neither is a finding.
  if (result.status !== 0) return [];
  const fields = result.stdout.split("\0");
  const hidden: { path: string; rule: string }[] = [];
  for (let i = 0; i + 3 < fields.length; i += 4) {
    const [source, line, pattern, path] = fields.slice(i, i + 4) as [string, string, string, string];
    if (pattern.startsWith("!")) continue;
    hidden.push({ path: path.slice(base.length + 1), rule: `${source}:${line} ${JSON.stringify(pattern)}` });
  }
  return hidden.some((file) => file.path === "role.yaml") ? [] : hidden;
}

/** Of these directories (repo-relative), the ones an ignore rule excludes. Git never looks inside one, whatever a later rule says about its files. */
function ignoredDirectories(repoRoot: string, directories: string[]): Set<string> {
  const result = spawnSync("git", ["-C", repoRoot, "check-ignore", "-z", "--stdin"], {
    input: directories.map((dir) => `${dir}/`).join("\0"), encoding: "utf8", timeout: 10_000,
  });
  return new Set(result.status === 0 ? result.stdout.split("\0").filter(Boolean).map((dir) => dir.replace(/\/$/u, "")) : []);
}

/** The root `.gitignore` lines that bring hidden desk files back: one per directory, anchored to this desk only. */
function scaffoldIgnoreExceptions(repoRoot: string, role: RoleMeta, hidden: { path: string }[]): string[] {
  const base = relative(repoRoot, role.roleDir).split(sep).join("/");
  return [...new Set(hidden.map(({ path }) => (path.includes("/") ? `!/${base}/${path.split("/")[0]}/` : `!/${base}/${path}`)))].sort();
}

/** Add those exceptions. `manual` names what no line in the root `.gitignore` can reach (an excluded parent directory, a deeper ignore file). */
function unhideScaffold(repoRoot: string, role: RoleMeta, managedScripts: readonly string[], dryRun: boolean, changedFiles: string[]): { details: string[]; manual: string[] } {
  const hidden = hiddenScaffoldFiles(repoRoot, role, managedScripts);
  if (!hidden.length) return { details: [], manual: [] };
  const prefix = role.agentId || role.role;
  const path = join(repoRoot, ".gitignore");
  const stat = lstatIfPresent(path);
  if (stat && !stat.isFile()) return { details: [], manual: [`${prefix}: git ignores ${hidden.length} desk file(s) (${hidden[0]!.rule}) and ${path} is not a regular file`] };
  const before = safeReadText(path) ?? "";
  const exceptions = scaffoldIgnoreExceptions(repoRoot, role, hidden);
  const withLines = (lines: string[]) => `${before}${before === "" || before.endsWith("\n") ? "" : "\n"}\n# Hermes desk source that a broader rule above hides (added by flume)\n${lines.join("\n")}\n`;
  if (dryRun) {
    changedFiles.push(path);
    return { details: [`${prefix}: would add ${exceptions.join(", ")} to .gitignore`], manual: [] };
  }
  writeText(path, withLines(exceptions));
  let rest = hiddenScaffoldFiles(repoRoot, role, managedScripts);
  if (rest.length) {
    // A rule on the files themselves (`*.sh`, `.scripts/**`) outlives an exception for their directory: name each file,
    // and every directory on the way to it that the same rule excludes.
    const base = relative(repoRoot, role.roleDir).split(sep).join("/");
    const parents = [...new Set(rest.flatMap(({ path }) => path.split("/").slice(0, -1).map((_, depth, parts) => `${base}/${parts.slice(0, depth + 1).join("/")}`)))].sort();
    const closed = ignoredDirectories(repoRoot, parents);
    const lines = [...parents.filter((dir) => closed.has(dir)).map((dir) => `!/${dir}/`), ...rest.map((file) => `!/${base}/${file.path}`)];
    exceptions.push(...lines.filter((line) => !exceptions.includes(line)));
    writeText(path, withLines(exceptions));
    rest = hiddenScaffoldFiles(repoRoot, role, managedScripts);
  }
  const manual = rest.length ? [`${prefix}: git still ignores ${rest.length} desk file(s), e.g. ${rest[0]!.path} (${rest[0]!.rule}); no exception in the root .gitignore reaches them, so change that rule by hand`] : [];
  if (rest.length === hidden.length) {
    if (stat) writeText(path, before); else rmSync(path, { force: true });
    return { details: [], manual };
  }
  changedFiles.push(path);
  return { details: [`${prefix}: added ${exceptions.join(", ")} to .gitignore`], manual };
}


/** This machine's retired employees (`isRetiredRow`). An unreadable registry retires nobody. */
function retiredAgentIds(ctx: Context): Set<string> {
  const registry = readRegistry(registryPath(ctx.homeDir)) ?? {};
  return new Set(Object.entries(registry).filter(([, row]) => isRetiredRow(row)).map(([id]) => id));
}

/** The repository's desks that still have an employee: a retired desk's runtime and memory belong to nobody. */
function rolesInService(ctx: Context): RoleMeta[] {
  const gone = retiredAgentIds(ctx);
  return discoverRoles(ctx.repoRoot).filter((role) => !gone.has(role.agentId));
}

/**
 * Per-agent gateway units that outlived a retired employee. Nothing is required of a retired desk, but such a unit can
 * still hijack the host gateway, so it stays a conflict. Systemd hosts only.
 */
function retiredDeskUnits(ctx: Context): Array<ReturnType<typeof legacyAgentGatewayState>> {
  if (isLaunchdHost(ctxPlatform(ctx))) return [];
  const gone = retiredAgentIds(ctx);
  return discoverRoles(ctx.repoRoot)
    .filter((role) => gone.has(role.agentId) && role.deploymentSystemd !== "deferred")
    .map((role) => legacyAgentGatewayState(ctx.homeDir, role.agentId))
    .filter((state) => state.loaded);
}

/**
 * The desks the scaffold owns. A retired employee's desk is a record: it is named in `retired` and nothing audits,
 * refreshes or re-provisions it. Before FLUME-96 every scaffold pass rewrote a retired desk's scripts, and reported
 * them missing once somebody removed them.
 */
function managedHermesScaffoldRoles(ctx: Context): { roles: RoleMeta[]; blockers: string[]; retired: string[] } {
  const gone = retiredAgentIds(ctx);
  const everyone = discoverRoles(ctx.repoRoot);
  const discovered = everyone.filter((role) => !gone.has(role.agentId));
  const everyDeclaration = readDeclaredAgents(ctx);
  const declared = everyDeclaration.filter((entry) => !gone.has(entry.agentId));
  const retired = [...new Set([...everyone.map((role) => role.agentId), ...everyDeclaration.map((entry) => entry.agentId)])].filter((id) => gone.has(id)).sort();
  if (everyDeclaration.length === 0) {
    const orchestrators = discovered;
    const blockers = orchestrators
      .filter((role) => roleBloodbankEnabled(role) === null)
      .map((role) => `${relative(ctx.repoRoot, role.roleYamlPath)} bloodbank.enabled must be the strict YAML boolean true or false`);
    return {
      roles: orchestrators.filter((role) => roleBloodbankEnabled(role) !== null),
      blockers,
      retired,
    };
  }

  const roles: RoleMeta[] = [];
  const blockers: string[] = [];
  for (const entry of declared) {
    if (!entry.roleDir) {
      blockers.push(`agents.${entry.agentId}.role_dir missing`);
      continue;
    }
    const roleDir = resolve(ctx.repoRoot, entry.roleDir);
    if (!isContainedBy(ctx.repoRoot, roleDir)) {
      blockers.push(`agents.${entry.agentId}.role_dir resolves outside the project`);
      continue;
    }
    const role = discovered.find((candidate) => resolve(candidate.roleDir) === roleDir);
    if (!role) {
      blockers.push(`agents.${entry.agentId}.role_dir ${entry.roleDir} missing role.yaml`);
      continue;
    }
    if (role.agentId !== entry.agentId || role.role !== entry.role) {
      blockers.push(`agents.${entry.agentId} identity does not match ${entry.roleDir}/role.yaml`);
      continue;
    }
    if (roleBloodbankEnabled(role) === null) {
      blockers.push(`${entry.roleDir}/role.yaml bloodbank.enabled must be the strict YAML boolean true or false`);
      continue;
    }
    roles.push(role);
  }
  return { roles, blockers, retired };
}


/**
 * Why this project declaration does not prove an employee works here, or null when it does.
 *
 * Older declarations carry no `provisioning_state` (pjangler reads that as provisioned), and re-binding a desk's board
 * rewrites it to `linked`. Neither says whether anyone was hired, so the fleet registry decides: it gets its row at the
 * end of provisioning. Every other state is an answer, and is taken at its word.
 */
function provisioningRefusal(ctx: Context, id: string, entry: Record<string, unknown>): string | null {
  const state = entry.provisioning_state;
  if (state === "provisioned") return null;
  if (state !== undefined && state !== "linked") return "provisioning_state must be provisioned";
  const said = state === undefined ? "the declaration has no provisioning_state" : "the declaration only says its board is linked";
  const row = (readRegistry(registryPath(ctx.homeDir)) ?? {})[id] as Record<string, unknown> | undefined;
  if (!row) return `${said} and the fleet registry has no row for this employee`;
  if (isRetiredRow(row)) return `${said} and the fleet registry says this employee is retired`;
  const claimed = typeof row.role_dir === "string" && typeof entry.role_dir === "string"
    && resolve(row.role_dir) === resolve(ctx.repoRoot, entry.role_dir);
  if (!claimed) return `${said} and the fleet registry does not place this employee at ${String(entry.role_dir)}`;
  if (!row.provisioned_at) return `${said} and the fleet registry never recorded that provisioning finished (provisioned_at)`;
  return null;
}

function soulOnlyMigration(ctx: Context, finding: AuditFinding): MigrationRuleResult {
  const policy = process.env[SCAFFOLD_SOUL_POLICY_ENV];
  const details = [policy ? `soul-only policy ${policy}: full scaffold parity not assessed` : "soul-only: full scaffold parity was not checked or changed"];
  if (policy && policy !== "proportionate-verification") return { id: finding.id, title: finding.title, status: "blocked", summary: "unsupported SOUL policy", changedFiles: [], details };
  const changedFiles: string[] = [];
  const discovered = discoverRoles(ctx.repoRoot);
  const ids = new Set<string>();
  for (const role of discovered) {
    if (ids.has(role.agentId)) {
      return { id: finding.id, title: finding.title, status: "blocked", summary: "SOUL-only selection has conflicting role ownership", changedFiles, details: [...details, `${role.agentId}: multiple role directories claim this employee`] };
    }
    ids.add(role.agentId);
  }
  // Do not let a scoped empty declaration set fall back to discovery when a
  // manifest exists. An absent manifest retains the legacy discovery behavior;
  // a present but malformed or incomplete one cannot establish ownership.
  try {
    const path = join(ctx.repoRoot, ".project.json");
    const stat = lstatIfPresent(path);
    if (stat) {
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("unsafe .project.json");
      const project: unknown = JSON.parse(readFileSync(path, "utf8"));
      if (!project || typeof project !== "object" || Array.isArray(project)) throw new Error("invalid .project.json root");
      const agents = (project as Record<string, unknown>).agents;
      if (!agents || typeof agents !== "object" || Array.isArray(agents)) throw new Error(".project.json agents must be a mapping");
      const selected = Object.entries(agents).filter(([id]) => agentInScope(id));
      if (!selected.length) throw new Error(scopedAgent ? `${scopedAgent}: not declared in .project.json` : "no employees declared in .project.json");
      const dirs = new Set<string>();
      for (const [id, value] of selected) {
        if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${id}: invalid project declaration`);
        const entry = value as Record<string, unknown>;
        const refusal = provisioningRefusal(ctx, id, entry);
        if (refusal) throw new Error(`${id}: ${refusal}`);
        if (typeof entry.role_dir !== "string" || !entry.role_dir || typeof entry.role !== "string" || !entry.role) throw new Error(`${id}: role and role_dir required`);
        const dir = resolve(ctx.repoRoot, entry.role_dir);
        if (dirs.has(dir)) throw new Error(`${id}: role_dir is claimed by multiple employees`);
        dirs.add(dir);
        for (const [otherId, other] of Object.entries(agents)) {
          if (otherId === id || !other || typeof other !== "object" || Array.isArray(other)) continue;
          const otherDir = (other as Record<string, unknown>).role_dir;
          if (typeof otherDir === "string" && otherDir && resolve(ctx.repoRoot, otherDir) === dir) throw new Error(`${id}: role_dir also claimed by ${otherId}`);
        }
      }
    } else details.push("legacy discovery: .project.json is absent; provisioned manifest ownership is not verified");
  } catch (error) {
    return { id: finding.id, title: finding.title, status: "blocked", summary: "SOUL-only selection preflight refused", changedFiles, details: [...details, error instanceof Error ? error.message : String(error)] };
  }
  const selection = managedHermesScaffoldRoles(ctx);
  if (selection.retired.length) details.push(`retired, left as they are: ${selection.retired.join(", ")}`);
  if (!selection.blockers.length && !selection.roles.length && selection.retired.length) {
    return { id: finding.id, title: finding.title, status: "noop", summary: "Only retired desks here", changedFiles, details };
  }
  if (selection.blockers.length || !selection.roles.length) {
    return { id: finding.id, title: finding.title, status: "blocked", summary: "No safe provisioned scaffold selection", changedFiles, details: [...details, ...selection.blockers] };
  }
  const plans: { path: string; before: string; text: string; dev: number; ino: number }[] = [];
  const preserved: string[] = [];
  const absent: string[] = [];
  try {
    for (const role of selection.roles) {
      const prefix = role.agentId || role.role;
      if (!ROLE_FILE_NAME.test(role.role) || !existsSync(join(soulRolesDir(ctx.pjanglerRoot), `${role.role}.md`))) throw new Error(`${prefix}: role definition is missing or invalid`);
      if (role.identity.state === "invalid") throw new Error(`${prefix}: invalid identity: ${role.identity.reason}`);
      if (policy && role.role !== "pm") throw new Error(`${prefix}: policy applies to PM roles only`);
      const rel = relative(resolve(ctx.repoRoot), resolve(role.roleDir));
      if (!rel || rel === ".." || rel.startsWith(`..${sep}`)) throw new Error(`${prefix}: unsafe role path`);
      let current = resolve(ctx.repoRoot);
      for (const part of ["", ...rel.split(sep)]) {
        current = join(current, part);
        const stat = lstatSync(current);
        if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`${prefix}: unsafe parent ${current}`);
      }
      const { tracked, runtime } = soulPaths(role);
      const runtimeDir = dirname(runtime);
      try {
        const stat = lstatSync(runtimeDir);
        if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`${prefix}: unsafe runtime parent ${runtimeDir}`);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      const entries: { path: string; before: string; dev: number; ino: number }[] = [];
      for (const path of [tracked, runtime]) {
        let stat;
        try { stat = lstatSync(path); }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") { absent.push(`${prefix}: absent ${path} preserved`); continue; }
          throw error;
        }
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) throw new Error(`${prefix}: unsafe SOUL target ${path}`);
        const before = readFileSync(path, "utf8");
        if (!soulIsReplaceable(before)) preserved.push(`${prefix}: authored SOUL preserved: ${path}`);
        entries.push({ path, before, dev: stat.dev, ino: stat.ino });
      }
      if (entries.some(entry => !soulIsReplaceable(entry.before))) continue;
      try {
        const deployed = entries.find(entry => entry.path === runtime)?.before ?? entries.find(entry => entry.path === tracked)?.before ?? null;
        const composed = composeSoul(ctx.pjanglerRoot, soulIdentityOf(role), deployed);
        details.push(policy ? `${prefix}: projecting ${policy} from roles/pm.md only` : `${prefix}: composed from roles/${basename(composed.source)} (tone ${composed.tone.key}, ${composed.tone.origin})`);
        for (const entry of entries) {
          const text = policy ? projectProportionateVerification(entry.before, composed.text) : composed.text;
          if (entry.before !== text) plans.push({ ...entry, text });
        }
      } catch (error) {
        if (error instanceof RetiredRoleError) preserved.push(`${prefix}: retired role ${error.role}; SOULs preserved`);
        else throw error;
      }
    }
    // Authored and retired personas block the whole selection, including any
    // otherwise eligible copy; missing copies are reported but never seeded.
    if (preserved.length) return { id: finding.id, title: finding.title, status: "partial", summary: "SOUL-only preflight preserved exceptions; no files changed", changedFiles, details: [...details, ...absent, ...preserved] };
    details.push(...absent);
    if (ctx.dryRun) changedFiles.push(...plans.map(plan => plan.path));
    else for (const plan of plans) {
      // Revalidate immediately before opening and use O_NOFOLLOW; writes retain
      // the inode and permissions, so profile links pointing to it remain intact.
      let current = resolve(ctx.repoRoot);
      const rel = relative(current, dirname(plan.path));
      for (const part of ["", ...rel.split(sep)]) {
        current = join(current, part);
        const stat = lstatSync(current);
        if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`unsafe parent at write: ${current}`);
      }
      const fd = openSync(plan.path, fsConstants.O_RDWR | fsConstants.O_NOFOLLOW);
      try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.nlink !== 1 || stat.dev !== plan.dev || stat.ino !== plan.ino || readFileSync(fd, "utf8") !== plan.before) throw new Error(`SOUL changed since preflight: ${plan.path}`);
        // Record the path before the first mutation, including interrupted writes.
        changedFiles.push(plan.path);
        ftruncateSync(fd, 0);
        const bytes = Buffer.from(plan.text);
        let offset = 0;
        while (offset < bytes.length) offset += writeSync(fd, bytes, offset, bytes.length - offset, offset);
      } finally { closeSync(fd); }
    }
  } catch (error) {
    return { id: finding.id, title: finding.title, status: changedFiles.length ? "partial" : "blocked", summary: changedFiles.length ? "SOUL-only interrupted after changes" : "SOUL-only preflight refused", changedFiles, details: [...details, error instanceof Error ? error.message : String(error)] };
  }
  return { id: finding.id, title: finding.title, status: changedFiles.length ? "applied" : "noop", summary: policy ? (changedFiles.length ? `SOUL policy ${policy} planned or applied; full scaffold parity not assessed` : `SOUL policy ${policy}: no changes required; full scaffold parity not assessed`) : (changedFiles.length ? "SOUL-only composition planned or applied; full scaffold parity not assessed" : "SOUL-only: no changes required; full scaffold parity not assessed"), changedFiles, details };
}

function renderSentinelPrompt(role: RoleMeta, templateRoleDir: string): string {
  return renderScaffoldAsset(templateRoleDir, join(".scripts", "sentinel.prompt.md.jinja"), sentinelPromptInputs(role));
}


function copyMissingRecursive(sourceDir: string, targetDir: string, changedFiles: string[], dryRun: boolean, skip?: (source: string) => boolean): void {
  if (!existsSync(sourceDir)) return;
  if (!dryRun) mkdirSync(targetDir, { recursive: true });
  for (const entry of readdirSync(sourceDir, { withFileTypes: true })) {
    const sourcePath = join(sourceDir, entry.name);
    if (skip?.(sourcePath)) continue;
    const targetPath = join(targetDir, entry.name);
    if (entry.isDirectory()) {
      copyMissingRecursive(sourcePath, targetPath, changedFiles, dryRun, skip);
      continue;
    }
    if (existsSync(targetPath)) continue;
    changedFiles.push(targetPath);
    if (!dryRun) {
      ensureParent(targetPath);
      copyFileSync(sourcePath, targetPath);
    }
  }
}


function runtimeSubmodulePath(repoRoot: string, role: RoleMeta): string | null {
  const rolePath = relative(repoRoot, role.roleDir).replace(/\\/g, "/");
  if (!/^agents\/hermes\/[^/]+$/.test(rolePath)) return null;
  return `${rolePath}/runtime`;
}


function submoduleSectionHasPath(section: string, targetPath: string): boolean {
  return section
    .split(/\r?\n/)
    .some((line) => /^\s*path\s*=/.test(line) && line.replace(/^\s*path\s*=\s*/, "").trim() === targetPath);
}


function hasRuntimeSubmoduleMapping(repoRoot: string, role: RoleMeta): boolean {
  const gitmodulesPath = join(repoRoot, ".gitmodules");
  const current = safeReadText(gitmodulesPath) ?? "";
  const sections = current.match(/^\[submodule "[^"\n]+"\][\s\S]*?(?=^\[submodule "|(?![\s\S]))/gm) ?? [];
  const targetPath = runtimeSubmodulePath(repoRoot, role);
  return Boolean(targetPath && sections.some((section) => submoduleSectionHasPath(section, targetPath)));
}


function removeRuntimeSubmoduleMapping(repoRoot: string, role: RoleMeta, changedFiles: string[], dryRun: boolean): string[] {
  const gitmodulesPath = join(repoRoot, ".gitmodules");
  const current = safeReadText(gitmodulesPath) ?? "";
  if (!hasRuntimeSubmoduleMapping(repoRoot, role)) return [];
  const targetPath = runtimeSubmodulePath(repoRoot, role);
  if (!targetPath) return [];
  const next = current
    .replace(/^\[submodule "[^"\n]+"\][\s\S]*?(?=^\[submodule "|(?![\s\S]))/gm, (section) =>
      submoduleSectionHasPath(section, targetPath) ? "" : section)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  changedFiles.push(gitmodulesPath);
  if (!dryRun) writeText(gitmodulesPath, next ? `${next}\n` : "");
  return [gitmodulesPath];
}


interface RuntimeRetirementResult {
  ok: boolean;
  details: string[];
  error?: string;
}


function retireRuntimeSubmodule(
  repoRoot: string,
  role: RoleMeta,
  changedFiles: string[],
  dryRun: boolean,
): RuntimeRetirementResult {
  const runtimePath = runtimeSubmodulePath(repoRoot, role);
  if (!runtimePath) {
    return { ok: false, details: [], error: `refusing unsafe runtime path for ${role.roleDir}` };
  }
  const probe = spawnSync("git", ["ls-files", "--stage", "--", runtimePath], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  if (probe.status !== 0) {
    return { ok: false, details: [], error: `failed to inspect runtime index at ${runtimePath}: ${probe.stderr.trim() || `exit ${probe.status}`}` };
  }

  const details: string[] = [];
  if (probe.stdout.trim()) {
    details.push(`untrack ${runtimePath}`);
    if (dryRun) {
      changedFiles.push(runtimePath);
    } else {
      const removal = spawnSync("git", ["rm", "--cached", "-r", "-f", "--", runtimePath], {
        cwd: repoRoot,
        encoding: "utf8",
      });
      if (removal.status !== 0) {
        return { ok: false, details, error: `failed to untrack ${runtimePath}: ${removal.stderr.trim() || `exit ${removal.status}`}` };
      }
      const verification = spawnSync("git", ["ls-files", "--stage", "--", runtimePath], {
        cwd: repoRoot,
        encoding: "utf8",
      });
      if (verification.status !== 0 || verification.stdout.trim()) {
        return {
          ok: false,
          details,
          error: verification.status !== 0
            ? `failed to verify untracked runtime ${runtimePath}: ${verification.stderr.trim() || `exit ${verification.status}`}`
            : `runtime remains tracked after index-only removal: ${runtimePath}`,
        };
      }
      changedFiles.push(runtimePath);
    }
  }

  if (hasRuntimeSubmoduleMapping(repoRoot, role)) {
    details.push(`remove stale .gitmodules mapping for ${runtimePath}`);
    removeRuntimeSubmoduleMapping(repoRoot, role, changedFiles, dryRun);
  }
  return { ok: true, details };
}


function upsertRegistryEntry(role: RoleMeta, homeDir: string, changedFiles: string[], dryRun: boolean): string | null {
  const path = registryPath(homeDir);
  const current = safeReadText(path) ?? "# Hermes agent fleet registry.\n# One entry per provisioned agent. Managed by hermes-agent-template/.scripts/80-registry.sh.\nschema_version: 1\nagents: {}\n";
  if (current.includes(`${role.agentId}:`)) return null;
  const enabled = roleBloodbankEnabled(role);
  if (enabled === null) return null;
  if (role.identity.state === "invalid") return null;
  const identityBlock = role.identity.state === "named"
    ? `    identity: ${role.identity.name}\n    hindsight:\n      write_bank: ${role.identity.writeBank}\n      recall_banks:\n${role.identity.recallBanks.map((bank) => `        - ${bank}\n`).join("")}`
    : "";
  const advisory = readRoleDeclaration(process.env.FLUME_ROLES_ROOT ?? resolveFlumeRoot(), role.role, role.agentId, role.profileName).board_scope === "advisory";
  const planeBlock = advisory
    ? `    board_scope: advisory\n    plane:\n      workspace: ${ctxEscape(role.planeWorkspace)}\n      identifier: ${ctxEscape(role.ticketProviderIdentifier)}\n`
    : `    plane:\n      workspace: ${ctxEscape(role.planeWorkspace)}\n      project_id: ${ctxEscape(role.ticketProviderBoardId)}\n      identifier: ${ctxEscape(role.ticketProviderIdentifier)}\n`;
  const block = `  ${role.agentId}:\n    repo: ${role.repo}\n    role: ${role.role}\n    type: hermes\n    display_name: ${JSON.stringify(role.displayName || role.agentId)}\n    project_path: ${ctxEscape(role.roleDir ? dirname(dirname(dirname(role.roleDir))) : "")}\n    role_dir: ${ctxEscape(role.roleDir)}\n    profile_name: ${role.profileName || role.agentId}\n    telegram:\n      bot_username: ${ctxEscape(role.botHandle)}\n${planeBlock}    runtime_repo: ${ctxEscape(role.runtimeRepo)}\n${identityBlock}    bloodbank:\n      enabled: ${enabled ? "true" : "false"}\n      gateway_scope: fleet\n      target_agent_id: ${role.agentId}\n`;
  const next = current.includes("agents: {}") ? current.replace("agents: {}", `agents:\n${block}`) : `${current.replace(/\s*$/, "\n")}${block}`;
  changedFiles.push(path);
  if (!dryRun) writeText(path, next);
  return path;
}


/**
 * A role's effective Bloodbank activation. No key means enabled: an ABSENT
 * `bloodbank.enabled` is `true`, exactly as 80-registry.sh projects it and the
 * fleet gateway routes it. Only an explicit plain `false` quarantines. Any
 * other present value (see `roleBloodbankEnabledText`) is malformed (`null`),
 * which callers report as a blocker -- effectively disabled, like the gateway.
 */
function roleBloodbankEnabled(role: RoleMeta): boolean | null {
  if (role.bloodbankEnabled === "" || role.bloodbankEnabled === "true") return true;
  if (role.bloodbankEnabled === "false") return false;
  return null;
}

/**
 * A registry row's effective Bloodbank activation, by the same rule: an absent
 * `enabled` is `true`, a strict boolean is itself, anything else is `null`.
 */
function registryBloodbankEnabled(bloodbank: Record<string, unknown>): boolean | null {
  if (!("enabled" in bloodbank) || bloodbank.enabled === undefined) return true;
  return typeof bloodbank.enabled === "boolean" ? bloodbank.enabled : null;
}


function profileMetaInheritsDefault(path: string): boolean {
  const text = safeReadText(path);
  return Boolean(
    text &&
      /^config:\s*$/m.test(text) &&
      /^\s+inherit_from:\s*default\s*$/m.test(text) &&
      /^\s+save_mode:\s*delta\s*$/m.test(text)
  );
}


function upsertInheritedProfileMeta(path: string, changedFiles: string[], dryRun: boolean): string | null {
  const current = safeReadText(path) ?? "";
  const lines = current.split("\n");
  let next: string;
  const start = lines.findIndex((line) => /^config:\s*$/.test(line));

  if (!current.trim()) {
    next = "config:\n  inherit_from: default\n  save_mode: delta\n";
  } else if (start === -1) {
    next = `${current.replace(/\s*$/, "\n")}config:\n  inherit_from: default\n  save_mode: delta\n`;
  } else {
    let end = start + 1;
    while (end < lines.length && !/^[^#\s][^:]*:\s*/.test(lines[end] ?? "")) end++;

    let hasInherit = false;
    let hasSave = false;
    for (let idx = start + 1; idx < end; idx++) {
      if (/^\s+inherit_from:\s*/.test(lines[idx] ?? "")) {
        lines[idx] = "  inherit_from: default";
        hasInherit = true;
      } else if (/^\s+save_mode:\s*/.test(lines[idx] ?? "")) {
        lines[idx] = "  save_mode: delta";
        hasSave = true;
      }
    }

    const inserts: string[] = [];
    if (!hasInherit) inserts.push("  inherit_from: default");
    if (!hasSave) inserts.push("  save_mode: delta");
    if (inserts.length) lines.splice(end, 0, ...inserts);
    next = lines.join("\n");
    if (!next.endsWith("\n")) next += "\n";
  }

  if (next === current) return null;
  changedFiles.push(path);
  if (!dryRun) writeText(path, next);
  return path;
}


function ctxEscape(value: string): string {
  return JSON.stringify(value || "");
}


/**
 * `systemd.sentinel` on a launchd host.
 *
 * There are no per-agent units to read. The one thing that decides whether these roles are served
 * is the single multiplexed LaunchAgent `hermes gateway install` writes, so that is what is observed
 * (read-only `launchctl print`). Roles whose `service_state.gateway` is `deferred` need nothing; a
 * gateway launchctl cannot describe is `skip` (unable to assess), never a pass or a failure.
 * `deployment.systemd: deferred` is NOT an exemption here: a hire on a launchd host always records it.
 */
export function launchdSentinelFinding(roles: readonly RoleMeta[], gateway: LaunchdGatewayObservation): AuditFinding {
  const id = "systemd.sentinel";
  const title = "Hermes systemd/sentinel units enabled + active";
  const served = roles.filter((role) => role.serviceStateGateway !== "deferred");
  const units = launchdNotObservable("per-agent systemd units");
  const facts = [
    units,
    `${gateway.target}: ${gateway.word}${gateway.pid !== null ? ` (pid ${gateway.pid})` : ""}`,
  ];
  if (!served.length) {
    return { id, title, status: "pass", summary: `every Hermes role here declares its gateway deferred; ${LAUNCHD_GATEWAY_LABEL} is ${gateway.word}`, details: facts, fixable: false };
  }
  const who = `${served.length} role(s) (${served.map((role) => role.agentId).join(", ")})`;
  if (gateway.state === "running") {
    return { id, title, status: "pass", summary: `launchd gateway ${LAUNCHD_GATEWAY_LABEL} is running and serves ${who}`, details: facts, fixable: false };
  }
  if (gateway.state === "unobservable") {
    return { id, title, status: "skip", summary: `unable to assess on a launchd host: ${gateway.detail}`, details: facts, fixable: false };
  }
  const fix = gateway.state === "not-loaded"
    ? `${LAUNCHD_GATEWAY_INSTALL} installs and starts the LaunchAgent ${LAUNCHD_GATEWAY_LABEL}`
    : `launchctl kickstart -k ${launchdGatewayTarget()} (or hermes gateway start) starts it`;
  return { id, title, status: "fail", summary: `launchd gateway ${LAUNCHD_GATEWAY_LABEL} is ${gateway.word}, so ${who} are not served`, details: [...facts, fix], fixable: false };
}


function checkUnit(unit: string): { enabled: boolean; active: boolean } {
  const enabled = systemctlUser(["is-enabled", unit]).ok;
  const active = systemctlUser(["is-active", unit]).ok;
  return { enabled, active };
}


function persistRoleServiceState(
  role: RoleMeta,
  updates: Partial<Record<"gateway", "active" | "deferred">>,
): { changed: boolean; error?: string } {
  try {
    const stat = lstatSync(role.roleYamlPath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return { changed: false, error: `refusing unsafe role manifest ${role.roleYamlPath}` };
    }
    const current = readFileSync(role.roleYamlPath, "utf8");
    const document = YAML.parseDocument(current);
    if (document.errors.length) throw document.errors[0];
    const serviceState = document.get("service_state", true);
    if (serviceState !== undefined && serviceState !== null && !YAML.isMap(serviceState)) {
      return { changed: false, error: `${role.roleYamlPath} service_state must be a YAML mapping` };
    }
    for (const [leaf, value] of Object.entries(updates)) {
      document.setIn(["service_state", leaf], value);
    }
    const next = String(document);
    if (next === current) return { changed: false };

    // The declaration becomes durable only after every unit action and probe
    // succeeds. A same-directory rename atomically replaces role.yaml without
    // following a symlink or exposing a partially serialized manifest.
    const transaction = mkdtempSync(join(dirname(role.roleYamlPath), ".pjangler-role-state-"));
    try {
      atomicWriteBuffer(
        role.roleYamlPath,
        Buffer.from(next),
        Number(stat.mode) & 0o777,
        join(transaction, "role.yaml"),
      );
    } finally {
      rmSync(transaction, { recursive: true, force: true });
    }
    return { changed: true };
  } catch (error) {
    return { changed: false, error: error instanceof Error ? error.message : String(error) };
  }
}


/**
 * What this host knows about a role's RETIRED per-agent gateway unit
 * (hermes-<agentId>-gateway.service). Since 2026-10-11 an agent has no unit of its
 * own: the one host gateway serves every profile, so any such unit that is still
 * around is a leftover that can hijack the host role. Read-only.
 */
function legacyAgentGatewayState(homeDir: string, agentId: string): {
  unit: string; path: string; fileExists: boolean; enabled: boolean; active: boolean; loaded: boolean;
} {
  const unit = retiredAgentGatewayUnit(agentId);
  const path = join(homeDir, ".config", "systemd", "user", unit);
  // The host unit is never a per-agent artifact, whatever an agent id spells.
  if (isHostGatewayUnit(unit)) return { unit, path, fileExists: false, enabled: false, active: false, loaded: false };
  const fileExists = existsSync(path);
  const { enabled, active } = checkUnit(unit);
  return { unit, path, fileExists, enabled, active, loaded: fileExists || enabled || active };
}

/** `systemctl --user show -p MainPID`, or 0 when the unit is not running or cannot be read. */
function unitMainPid(unit: string): number {
  const shown = systemctlUser(["show", "--no-pager", "-p", "MainPID", "--value", unit]);
  if (!shown.ok) return 0;
  const pid = Number.parseInt(shown.stdout.trim(), 10);
  return Number.isInteger(pid) && pid > 0 ? pid : 0;
}

/**
 * Retire one leftover per-agent gateway unit: disable it, confirm it is disabled and
 * inactive, then remove its unit file. This is the ONLY unit mutation flume makes for a
 * gateway. It refuses the host unit by name, and when the leftover's process IS the live
 * host gateway (a hijack) it disables the unit but does not stop it: stopping would take
 * every profile down, so the operator is told to hand the gateway over with
 * `hermes-gateway-restart`.
 */
function retireLegacyAgentGateway(
  ctx: Context,
  legacy: ReturnType<typeof legacyAgentGatewayState>,
  changedFiles: string[],
  details: string[],
): boolean {
  const { unit } = legacy;
  if (isHostGatewayUnit(unit)) {
    details.push(`script failed: refusing to touch ${HOST_GATEWAY_UNIT}; it is the host gateway and only ${HOST_GATEWAY_RESTART} may restart it`);
    return false;
  }
  if (ctx.dryRun) {
    details.push(`would run: systemctl --user disable --now ${unit} (retired per-agent gateway unit)`);
    if (legacy.fileExists) details.push(`would remove retired unit file ${legacy.path}`);
    return true;
  }
  const hostPid = unitMainPid(HOST_GATEWAY_UNIT);
  const hijacker = hostPid > 0 && unitMainPid(unit) === hostPid;
  const disabled = systemctlUser(hijacker ? ["disable", unit] : ["disable", "--now", unit]);
  if (!disabled.ok) {
    details.push(`script failed: could not disable retired ${unit}: ${disabled.stderr || disabled.stdout || "unknown error"}`);
    return false;
  }
  if (hijacker) {
    details.push(`script failed: retired ${unit} is the live host gateway process (pid ${hostPid}); disabled but NOT stopped. Hand the gateway over with: ${HOST_GATEWAY_RESTART} --reason "retire ${unit}"`);
    return false;
  }
  const after = checkUnit(unit);
  if (after.enabled || after.active) {
    details.push(`script failed: retired ${unit} did not become disabled+inactive after systemctl reported success`);
    return false;
  }
  if (legacy.fileExists) {
    rmSync(legacy.path, { force: true });
    changedFiles.push(legacy.path);
    details.push(`removed retired per-agent gateway unit ${legacy.path}`);
    systemctlUser(["daemon-reload"]);
    systemctlUser(["reset-failed", unit]);
  }
  details.push(`retired ${unit} (disabled+inactive); ${HOST_GATEWAY_UNIT} serves this profile`);
  return true;
}

/**
 * Reconcile one role against the single-host-gateway model. flume never enables a
 * per-agent gateway unit and never touches hermes-gateway.service: it retires a leftover
 * per-agent unit, then (for a role that is meant to be served) VERIFIES the host unit is
 * enabled+active and records `service_state.gateway: active` only on that evidence.
 */
function reconcileHermesRoleUnits(
  ctx: Context,
  role: RoleMeta,
  changedFiles: string[],
  details: string[],
): boolean {
  const gatewayDeferred = role.serviceStateGateway === "deferred";
  const stateUpdates: Partial<Record<"gateway", "active" | "deferred">> = {};
  if (!gatewayDeferred && role.serviceStateGateway !== "active") stateUpdates.gateway = "active";

  if (ctx.dryRun) {
    details.push("would run: systemctl --user daemon-reload");
    const legacy = legacyAgentGatewayState(ctx.homeDir, role.agentId);
    if (legacy.loaded) retireLegacyAgentGateway(ctx, legacy, changedFiles, details);
    if (!gatewayDeferred) details.push(`would verify ${HOST_GATEWAY_UNIT} is enabled+active (read-only)`);
    if (Object.keys(stateUpdates).length) {
      if (!changedFiles.includes(role.roleYamlPath)) changedFiles.push(role.roleYamlPath);
      details.push(`would atomically record verified service_state in ${relative(ctx.repoRoot, role.roleYamlPath)}`);
    }
    return true;
  }

  const reload = systemctlUser(["daemon-reload"]);
  if (!reload.ok) {
    details.push(`script failed: systemctl --user daemon-reload: ${reload.stderr || reload.stdout || "unknown error"}`);
    return false;
  }
  const legacy = legacyAgentGatewayState(ctx.homeDir, role.agentId);
  if (legacy.loaded && !retireLegacyAgentGateway(ctx, legacy, changedFiles, details)) return false;

  if (!gatewayDeferred) {
    const host = checkUnit(HOST_GATEWAY_UNIT);
    if (!host.enabled || !host.active) {
      details.push(`script failed: ${HOST_GATEWAY_UNIT} is not enabled+active, so ${role.agentId} is not served. flume never starts it; restart the host gateway with: ${HOST_GATEWAY_RESTART} --reason "serve ${role.agentId}"`);
      return false;
    }
  }

  const persisted = persistRoleServiceState(role, stateUpdates);
  if (persisted.error) {
    details.push(`script failed: could not update ${relative(ctx.repoRoot, role.roleYamlPath)}: ${persisted.error}`);
    return false;
  }
  if (persisted.changed) {
    if (!changedFiles.includes(role.roleYamlPath)) changedFiles.push(role.roleYamlPath);
    details.push(`atomically recorded verified service_state in ${relative(ctx.repoRoot, role.roleYamlPath)}`);
  }
  details.push(gatewayDeferred
    ? `verified ${role.agentId} gateway deferred; no per-agent unit remains`
    : `verified ${HOST_GATEWAY_UNIT} enabled+active serving ${role.agentId}`);
  return true;
}


// ── Hermes singleton-runtime contract ────────────────────────────────────────
// One fleet root holds the shared truth (config.yaml, auth.json, .env, skills/).
// Each agent gets ~/.hermes/profiles/<name>/ as a REAL directory: shared entries
// symlink up to the root, person-owned entries symlink back into the repo
// runtime. That split is load-bearing — Hermes resolves the profile NAME from
// the unresolved HERMES_HOME path (so the profile dir must not itself be a
// symlink) and only offers ~/.hermes/auth.json as a shared fallback when
// HERMES_HOME differs from the fleet root.
// Fleet-shared, symlinked up to ~/.hermes/<entry>.
//
// config.yaml is deliberately NOT here. It used to be, and the symlink was
// actively harmful: Hermes' atomic_yaml_write does os.replace, which REPLACES a
// symlink with a regular file, so the first in-agent config write (/model,
// onboarding, a config migration) silently detached the profile and froze it on
// a stale copy of the base forever. Symlinking also gave a profile no way to
// override anything, which is why several profiles were hand-forked into
// 700-line copies instead.
//
// config.yaml is now GENERATED: deep_merge(~/.hermes/config.yaml, <profile>/
// config.delta.yaml), rendered by hermes-agent-template/scripts/
// hermes-profile-config.py. The delta is the hand-edited SSOT and is usually
// empty (identical to base). See PROFILE_RENDER_MARKER below.
const SHARED_PROFILE_ENTRIES = [".env"] as const;


// Header stamped into every generated profile config.yaml. Its presence is how
// we tell "rendered from base+delta" apart from "hand-forked copy that has
// silently drifted", which look identical on disk otherwise.
const PROFILE_RENDER_MARKER = "GENERATED FILE -- DO NOT EDIT";

// The owned-entry lists and the link-health judgement live in ./singleton-links
// (shared with the `flume review` profile observer, org/profile.ts).


interface SingletonLink {
  path: string;
  target: string;
  /** Owned directory: migrate materializes it, even when the link is already correct. */
  ensureTargetDir: boolean;
  /** The link is only healthy while its target exists (owned directories and SOUL.md). */
  requireTarget: boolean;
  /**
   * A PROFILE_HOMED_FILES entry: `path` is the runtime link, `target` the real file in
   * the profile. Migrate first moves a store still living in the runtime (the pre-2026-11-03
   * direction) home, and the audit flags a profile-side link Hermes would refuse.
   */
  homed?: boolean;
}


interface SingletonPlan {
  fleetRoot: string;
  profileDir: string;
  runtimeDir: string;
  links: SingletonLink[];
  sharedSeeds: { rootPath: string; runtimePath: string }[];
}


/** What Hermes allows one startup file when no limit is set and it does not know the model's window (every subagent). */
const HERMES_STARTUP_FILE_FLOOR = 20_000;

function startupFileLimit(cfg: any): number {
  const value = cfg?.context_file_max_chars;
  return typeof value === "number" && value > 0 ? Math.trunc(value) : HERMES_STARTUP_FILE_FLOOR;
}

/** The instructions this repository's agents start with: each desk's SOUL and the repo's own file, which its subagents read too. */
function startupFiles(ctx: Context): Array<{ path: string; chars: number }> {
  const profiles = rolesInService(ctx).map((role) => join(fleetHome(ctx), "profiles", role.profileName, "SOUL.md"));
  const project = ["AGENTS.md", "CLAUDE.md"].map((name) => join(ctx.repoRoot, name)).find((path) => existsSync(path));
  return [...new Set([...profiles, ...(project ? [project] : [])])].flatMap((path) => {
    // Hermes counts characters, not UTF-16 units.
    try { return [{ path, chars: [...readFileSync(path, "utf8").trim()].length }]; } catch { return []; }
  });
}

function fleetHome(ctx: Context): string {
  return process.env.HERMES_FLEET_HOME || join(ctx.homeDir, ".hermes");
}

// What a Bloodbank-dispatched turn needs for a PM to hand work to a worker.
// The bloodbank plugin registers no toolset of its own and PM desks do not
// enable it, so without an explicit platform_toolsets.bloodbank list Hermes
// resolves the platform to a nonexistent "hermes-bloodbank" composite: MCP
// tools only, no delegate_task, no file, no terminal, and no error anywhere.
// delegate_task runs synchronously on this platform (the adapter declares
// supports_async_delivery = False), and a worker inherits the PM turn's
// toolsets, so terminal and file are here for the workers.
const BLOODBANK_PM_TOOLSETS = ["delegation", "terminal", "file", "skills"] as const;
// The gateway every agent inference path must go through -- provider, host, label and curated routes -- is a
// fact about the HOST, not a constant of this rule: big-chungus's values are the default (DEFAULT_GATEWAY_POLICY)
// and a host overlay (kernel/host-overlay.ts `gateway:`) replaces them for another host. Every helper below takes
// the policy it is judging against; none reaches for a module constant.
// A PM blocks inside delegate_task until its worker returns, and Hermes bounds
// every tool call by timeouts.tools.{sequential_call,concurrent_batch}
// (stock 420 s, 0 disables). A real delegation outlasts that: the call errors,
// the worker keeps running detached, and the PM -- seeing the worker alive --
// claims the ticket and ends its turn, so the lease lapses while work goes on.
// Found on FLUME-25 (2026-09-30). 1800 matches agent.gateway_timeout.
const BLOODBANK_MIN_TOOL_DEADLINE_S = 900;
const BLOODBANK_TOOL_DEADLINE_KEYS = ["sequential_call", "concurrent_batch"] as const;

/** Why a config's tool deadline cannot carry a delegation, or null when it can. */
function toolDeadlineProblem(cfg: any): string | null {
  const bad: string[] = [];
  for (const key of BLOODBANK_TOOL_DEADLINE_KEYS) {
    const raw = cfg?.timeouts?.tools?.[key];
    if (typeof raw !== "number") bad.push(`${key} is unset (stock 420 s)`);
    else if (raw > 0 && raw < BLOODBANK_MIN_TOOL_DEADLINE_S) bad.push(`${key} is ${raw} s`);
  }
  return bad.length ? `timeouts.tools: ${bad.join(", ")}; a delegation longer than that errors out while its worker keeps running detached, and the PM claims the ticket and ends its turn (want >= ${BLOODBANK_MIN_TOOL_DEADLINE_S}, set 1800 = agent.gateway_timeout, or 0 to disable)` : null;
}


// ---------------------------------------------------------------------------
// All-inference gateway routing (`hermes.gateway-routing`).
//
// Policy: every agent inference path goes through api.automaticai.io -- the main
// model, every auxiliary side task, delegated workers, fallbacks and MoA. The
// checks below mirror how the running Hermes release RESOLVES each path, not how
// the config reads, because every bypass found so far was a default nobody wrote:
// an absent auxiliary task is "auto" (the main provider, then -- on a failed call --
// OpenRouter, Nous, a custom endpoint and direct-key discovery), and an MoA slot
// with no provider is silently replaced by Hermes' stock openrouter/openai-codex slot.
//
// The owner's design leaves helpers on "auto" so they follow the main model, and
// closes the fall-through with the fork's guard instead of pinning every task:
// model.provider on the gateway + auxiliary.free_only: true + auxiliary.discovery:
// false (delorenj/hermes-agent; Hermes default true = discovery on).
// ---------------------------------------------------------------------------

/**
 * Every auxiliary task Hermes routes through call_llm: the DEFAULT_CONFIG
 * auxiliary blocks (hermes_cli/config_defaults.py) plus kanban_estimator, which
 * has no default block but calls call_llm(task="kanban_estimator") and so reads
 * auxiliary.kanban_estimator (absent = "auto"). session_search and flush_memories
 * are NOT auxiliary tasks in the fork (no default block, no call site).
 *
 * An ABSENT task is not "off": Hermes defaults it to provider "auto", so it is
 * checked exactly like a configured one. Only title_generation honors `enabled`
 * (agent/title_generator.py `_auto_title_enabled`); every other task ignores the
 * key and still makes its call, so `enabled: false` there must not hide an
 * off-gateway provider.
 */
const GATEWAY_AUX_TASKS = [
  "vision",
  "web_extract",
  "compression",
  "skills_hub",
  "approval",
  "mcp",
  "title_generation",
  "memory_query_rewrite",
  "tts_audio_tags",
  "triage_specifier",
  "kanban_decomposer",
  "profile_describer",
  "goal_judge",
  "curator",
  "monitor",
  "background_review",
  "moa_reference",
  "moa_aggregator",
  "kanban_estimator",
] as const;

/** Providers that make an auxiliary task follow the main model instead of pinning one. */
const AUX_INHERITING_PROVIDERS = new Set<string>(["", "auto", "main"]);

// hermes_cli/moa_config.py: what Hermes substitutes when a preset has no complete
// reference slot, or an aggregator with no provider or model.
const MOA_STOCK_REFERENCES = [
  { provider: "openai-codex", model: "gpt-5.5" },
  { provider: "openrouter", model: "deepseek/deepseek-v4-pro" },
] as const;
const MOA_STOCK_AGGREGATOR = { provider: "openrouter", model: "anthropic/claude-opus-4.8" } as const;
// hermes_cli/config_defaults.py DEFAULT_CONFIG["moa"]. load_config() deep-merges
// the user's config.yaml OVER this, so the stock "default" preset (enabled, on
// openai-codex/openrouter) exists in every effective config unless config.yaml
// overrides moa.presets.default itself -- a presets map without a "default" key,
// or the legacy flat moa shape, leaves it enabled.
const MOA_STOCK_BLOCK = {
  presets: {
    default: {
      reference_models: MOA_STOCK_REFERENCES.map((slot) => ({ ...slot })),
      aggregator: { ...MOA_STOCK_AGGREGATOR },
      enabled: true,
    },
  },
} as const;

/** The only auxiliary tasks whose `enabled: false` actually suppresses the call. */
const AUX_TASKS_HONORING_ENABLED = new Set<string>(["title_generation"]);

function isPlainObject(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function blankValue(value: unknown): boolean {
  return value === undefined || value === null || String(value).trim() === "";
}

/** `automaticai` and `custom:automaticai` both name the gateway provider. */
function isGatewayProvider(value: unknown, gw: GatewayPolicy): boolean {
  return String(value ?? "").trim().toLowerCase().replace(/^custom:/u, "") === gw.provider;
}

function isGatewayRoute(value: unknown, gw: GatewayPolicy): boolean {
  return String(value ?? "").trim().startsWith(`${gw.provider}/`);
}

/** The host of a configured URL -- never the whole value, which may carry a query token. */
function urlHost(value: unknown): string {
  try {
    return new URL(String(value).trim()).host.toLowerCase();
  } catch {
    return "an unparseable URL";
  }
}

function isGatewayUrl(value: unknown, gw: GatewayPolicy): boolean {
  const host = urlHost(value);
  // api-direct.<domain> is the same gateway, app and tokens without the Cloudflare edge (client-portal gateway/ops/CLOUD.md).
  return host === gw.host || (gw.host.startsWith("api.") && host === `api-direct.${gw.host.slice("api.".length)}`);
}

/** `<provider>/auto[/role]` or a routing strategy `<provider>/<name>/auto[/role]`: names the gateway resolves itself. */
export function isAutoFamilyName(value: unknown, gw: GatewayPolicy): boolean {
  const escaped = gw.provider.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return new RegExp(`^${escaped}/(?:[a-z][a-z0-9-]{1,31}/)?auto(?:/(?:orchestrator|subagent|fast|strong))?$`, "u").test(String(value ?? "").trim());
}

/** hermes_cli/config.py `_deep_merge`: dicts merge recursively, a null never replaces a dict, anything else replaces. */
function hermesDeepMerge(base: Record<string, any>, override: Record<string, any>): Record<string, any> {
  const result: Record<string, any> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (key in result && isPlainObject(result[key]) && isPlainObject(value)) result[key] = hermesDeepMerge(result[key], value);
    else if (key in result && isPlainObject(result[key]) && value === null) continue;
    else result[key] = value;
  }
  return result;
}

/** utils.py `is_truthy_value`. */
function hermesTruthy(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
  return pyTruthy(value);
}

/** Python truthiness, which is what Hermes applies to these flags. */
function pyTruthy(value: unknown): boolean {
  if (value === undefined || value === null || value === false || value === 0 || value === "") return false;
  if (Array.isArray(value)) return value.length > 0;
  if (isPlainObject(value)) return Object.keys(value).length > 0;
  return true;
}

/** hermes_cli/moa_config.py `_coerce_bool`. */
function moaBool(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    if (["0", "false", "no", "off"].includes(text)) return false;
    if (["1", "true", "yes", "on"].includes(text)) return true;
    return fallback;
  }
  return pyTruthy(value);
}

/** hermes_cli/moa_config.py `_clean_slot`: a slot Hermes keeps, or null when it drops it. */
function moaSlot(slot: unknown): { provider: string; model: string; enabled: boolean } | null {
  if (!isPlainObject(slot)) return null;
  const provider = String(slot.provider ?? "").trim();
  const model = String(slot.model ?? "").trim();
  if (!provider || !model || provider.toLowerCase() === "moa") return null;
  return { provider, model, enabled: moaBool(slot.enabled, true) };
}

/** The main agent's own provider, endpoint and route. */
function mainModelProblems(cfg: any, gw: GatewayPolicy): string[] {
  const model = cfg?.model;
  if (typeof model === "string" && model.trim() !== "") {
    return [`model is the bare string "${model.trim()}": Hermes auto-detects its provider instead of calling "${gw.provider}"; set model.provider: ${gw.provider} and model.default to an ${gw.provider}/<account>/<model> route`];
  }
  if (!isPlainObject(model)) {
    return [`model is unset: Hermes auto-detects the main provider instead of calling "${gw.provider}"`];
  }
  const problems: string[] = [];
  if (!isGatewayProvider(model.provider, gw)) {
    problems.push(`model.provider is "${model.provider ?? ""}", not "${gw.provider}": the main agent calls a provider directly`);
  }
  if (!blankValue(model.base_url) && !isGatewayUrl(model.base_url, gw)) {
    problems.push(`model.base_url points at ${urlHost(model.base_url)}, not the ${gw.host} gateway: it overrides the provider's endpoint`);
  }
  if (!isGatewayRoute(model.default, gw)) {
    problems.push(`model.default is "${model.default ?? ""}", not a canonical ${gw.provider}/<account>/<model> route`);
  }
  if (!blankValue(model.api_key)) {
    problems.push(`model.api_key is set: a key literal in config bypasses the per-profile secret scope; use providers.${gw.provider}.key_env`);
  }
  return problems;
}

/**
 * Every auxiliary side task, the hidden paid OpenRouter lane included.
 *
 * A task left unset, on "auto" or on "main" follows the main model. It is
 * compliant iff the effective config puts the main model on the gateway AND
 * closes both fall-through lanes: auxiliary.free_only: true (no paid OpenRouter
 * backup) and auxiliary.discovery: false (the fork key that stops a failed call
 * walking OpenRouter -> Nous -> custom -> direct-key discovery, which is how
 * helpers landed on direct Gemini, z.ai and Kimi). An explicitly pinned task
 * must name the gateway itself.
 *
 * discovery: false is required even when every task is pinned: call_llm and
 * async_call_llm re-walk discovery (_try_payment_fallback, "stale fallback
 * credential") for an explicit provider too, once its fallback candidate turns
 * out to hold a stale credential. With discovery off, the only lanes left are
 * the task's provider, its auxiliary.<task>.fallback_chain, the main model and
 * fallback_providers, so every fallback_chain entry must be a gateway route.
 */
function auxiliaryProblems(cfg: any, gw: GatewayPolicy): string[] {
  const aux = isPlainObject(cfg?.auxiliary) ? cfg.auxiliary : {};
  const model = isPlainObject(cfg?.model) ? cfg.model : null;
  const mainOnGateway = model !== null && isGatewayProvider(model.provider, gw) && (blankValue(model.base_url) || isGatewayUrl(model.base_url, gw));
  // Hermes deep-merges config.yaml over DEFAULT_CONFIG: free_only defaults false,
  // discovery defaults true. Only the literal YAML booleans close a lane.
  const missingGuard: string[] = [];
  if (aux.free_only !== true) missingGuard.push("auxiliary.free_only: true");
  if (aux.discovery !== false) missingGuard.push("auxiliary.discovery: false");
  const inheriting: string[] = [];
  const offGateway: string[] = [];
  const offRoute: string[] = [];
  const offHost: string[] = [];
  const withKey: string[] = [];
  const offChain: string[] = [];
  for (const task of GATEWAY_AUX_TASKS) {
    const entry = isPlainObject(aux[task]) ? aux[task] : null;
    if (entry && AUX_TASKS_HONORING_ENABLED.has(task) && !hermesTruthy(entry.enabled, true)) continue;
    const provider = entry && !blankValue(entry.provider) ? String(entry.provider).trim() : "";
    if (AUX_INHERITING_PROVIDERS.has(provider.toLowerCase())) {
      if (!mainOnGateway || missingGuard.length) inheriting.push(entry === null ? `${task} (unset = auto)` : `${task} (${provider || "auto"})`);
    } else if (!isGatewayProvider(provider, gw)) {
      offGateway.push(`${task} (${provider})`);
    }
    // A model sent to the gateway (pinned, or inherited from a gateway main) must
    // be one of its routes; model "auto" is Hermes' inherit-the-main-model sentinel.
    const ownModel = entry && !blankValue(entry.model) ? String(entry.model).trim() : "";
    const toGateway = isGatewayProvider(provider, gw) || (AUX_INHERITING_PROVIDERS.has(provider.toLowerCase()) && mainOnGateway);
    if (toGateway && ownModel && ownModel.toLowerCase() !== "auto" && !isGatewayRoute(ownModel, gw)) offRoute.push(`${task} (${ownModel})`);
    if (entry && !blankValue(entry.base_url) && !isGatewayUrl(entry.base_url, gw)) offHost.push(`${task} (${urlHost(entry.base_url)})`);
    if (entry && !blankValue(entry.api_key)) withKey.push(task);
    // agent/auxiliary_client.py _try_configured_fallback_chain/_resolve_fallback_entry:
    // an entry with no provider or no model is skipped; any other one is called.
    const chain: unknown[] = entry && Array.isArray(entry.fallback_chain) ? entry.fallback_chain : [];
    chain.forEach((fb, i) => {
      if (!isPlainObject(fb) || blankValue(fb.provider) || blankValue(fb.model)) return;
      const fbProvider = String(fb.provider).trim();
      const onGateway = isGatewayProvider(fbProvider, gw) || (fbProvider.toLowerCase() === "main" && mainOnGateway);
      if (!onGateway || !isGatewayRoute(fb.model, gw) || (!blankValue(fb.base_url) && !isGatewayUrl(fb.base_url, gw))) {
        offChain.push(`${task} fallback_chain[${i}] (${fbProvider}/${String(fb.model).trim()}${blankValue(fb.base_url) ? "" : ` at ${urlHost(fb.base_url)}`})`);
      }
      if (!blankValue(fb.api_key)) withKey.push(`${task} fallback_chain[${i}]`);
    });
  }
  const problems: string[] = [];
  if (inheriting.length) {
    const guard = missingGuard.length ? missingGuard.join(" and ") : "";
    problems.push(mainOnGateway
      ? `auxiliary task(s) follow the main model ("auto"): ${inheriting.join(", ")} -- the main provider is the gateway, but a failed call falls through Hermes' auxiliary fallbacks (paid OpenRouter, Nous, a custom endpoint and direct-key discovery); set ${guard}`
      : `auxiliary task(s) follow the main model ("auto"), and the main provider is not the "${gw.provider}" gateway: ${inheriting.join(", ")} -- put model.provider on ${gw.provider}${guard ? ` and set ${guard}` : ""}, or pin auxiliary.<task>.provider: ${gw.provider} with an ${gw.provider}/<account>/<model> route`);
  }
  if (offGateway.length) {
    problems.push(`auxiliary task(s) are pinned to a provider other than "${gw.provider}": ${offGateway.join(", ")} -- a pinned provider is called directly; set auxiliary.<task>.provider: ${gw.provider} with an ${gw.provider}/<account>/<model> route, or drop the pin so the task follows the gateway main model`);
  }
  if (offRoute.length) problems.push(`auxiliary task(s) on the gateway name a model that is not an ${gw.provider}/<account>/<model> route: ${offRoute.join(", ")}`);
  if (offHost.length) problems.push(`auxiliary task(s) set a base_url that is not the ${gw.host} gateway, and base_url takes precedence over the provider: ${offHost.join(", ")}`);
  if (offChain.length) problems.push(`auxiliary fallback_chain entr(ies) leave the gateway: ${offChain.join(", ")} -- a failed task tries its fallback_chain first; every entry needs provider: ${gw.provider}, an ${gw.provider}/<account>/<model> route and no non-gateway base_url`);
  if (withKey.length) problems.push(`auxiliary task(s) carry an api_key in config (a literal bypasses the per-profile secret scope): ${withKey.join(", ")}`);
  // The follow-the-main line above already names the key when any task inherits.
  if (aux.discovery !== false && !inheriting.length) {
    problems.push(`auxiliary.discovery is ${aux.discovery === undefined ? "unset (fork default true)" : JSON.stringify(aux.discovery)}: a task pinned to the gateway still re-walks Hermes' provider discovery (OpenRouter, Nous, a custom endpoint, then direct keys such as GEMINI_API_KEY) when its fallback hits a stale credential; set auxiliary.discovery: false`);
  }
  if (aux.free_only !== true) {
    problems.push(`auxiliary.free_only is ${aux.free_only === undefined ? "unset (Hermes default false)" : JSON.stringify(aux.free_only)}: any auxiliary call that falls through to "auto" can engage a PAID OpenRouter model (stock google/gemini-3.6-flash) as a hidden backup lane; set auxiliary.free_only: true`);
  }
  return problems;
}

/** Legacy `fallback_model` (a dict or a list) feeds the same chain as fallback_providers. */
function fallbackEntries(cfg: any): any[] {
  const out: any[] = [];
  for (const key of ["fallback_providers", "fallback_model"]) {
    const value = cfg?.[key];
    if (Array.isArray(value)) out.push(...value);
    else if (isPlainObject(value) && (!blankValue(value.provider) || !blankValue(value.model))) out.push(value);
  }
  return out;
}

/** The complete reference slots of a preset's `reference_models` (a list, one mapping, or a JSON string). */
function moaReferenceSlots(value: unknown): NonNullable<ReturnType<typeof moaSlot>>[] {
  let refs = value;
  if (typeof refs === "string") {
    try { refs = JSON.parse(refs); } catch { refs = []; }
  }
  const list = Array.isArray(refs) ? refs : isPlainObject(refs) ? [refs] : [];
  return list.map(moaSlot).filter((slot): slot is NonNullable<ReturnType<typeof moaSlot>> => slot !== null);
}

/**
 * Mixture-of-Agents presets, resolved the way Hermes does. load_config()
 * deep-merges config.yaml OVER DEFAULT_CONFIG, whose moa block carries an
 * enabled stock "default" preset on openai-codex/openrouter; only then does
 * hermes_cli/moa_config.py normalize it: named presets win (and because the stock
 * one always exists, the legacy flat top-level shape is ignored), a preset is
 * enabled unless it says otherwise, a preset with no complete reference slot gets
 * Hermes' stock direct references, and an aggregator with no provider or model
 * gets the stock openrouter aggregator. So an absent moa block, a presets map
 * without "default", and a flat moa block all leave the stock preset enabled.
 */
function moaProblems(cfg: any, gw: GatewayPolicy): string[] {
  const own = cfg?.moa;
  // _deep_merge(DEFAULT_CONFIG, config.yaml): a null or absent moa keeps the stock
  // block; any other non-mapping replaces it, and normalize_moa_config sees {}.
  const effective: Record<string, any> = own === undefined || own === null
    ? hermesDeepMerge({}, MOA_STOCK_BLOCK)
    : isPlainObject(own) ? hermesDeepMerge(MOA_STOCK_BLOCK, own) : {};
  const ownPresets: Record<string, any> = isPlainObject(own) && isPlainObject(own.presets) ? own.presets : {};
  const ownFlat = isPlainObject(own) && !isPlainObject(own.presets)
    && ["reference_models", "aggregator", "enabled"].some((key) => own[key] !== undefined);
  let presets: [string, any][] = isPlainObject(effective.presets)
    ? Object.entries(effective.presets).filter(([name]) => String(name).trim() !== "")
    : [];
  const flat = presets.length === 0;
  if (flat) presets = [["default", effective]];
  const problems: string[] = [];
  for (const [name, rawPreset] of presets) {
    const preset = isPlainObject(rawPreset) ? rawPreset : {};
    if (!moaBool(preset.enabled, true)) continue;
    // What config.yaml itself wrote for this preset; undefined = Hermes' built-in one.
    const written: Record<string, any> | undefined = flat
      ? (isPlainObject(own) ? own : undefined)
      : isPlainObject(ownPresets[name]) ? ownPresets[name] : undefined;
    const kept = moaReferenceSlots(preset.reference_models);
    const refs = kept.length ? kept : MOA_STOCK_REFERENCES.map((slot) => ({ ...slot, enabled: true }));
    const stockRefs = moaReferenceSlots(written?.reference_models).length === 0;
    const bad: string[] = [];
    for (const ref of refs) {
      if (!ref.enabled) continue;
      if (!isGatewayProvider(ref.provider, gw) || !isGatewayRoute(ref.model, gw)) {
        bad.push(`reference ${ref.provider}/${ref.model}${stockRefs ? " (Hermes' stock slot: no complete reference is configured)" : ""}`);
      }
    }
    const aggregator = moaSlot(preset.aggregator) ?? { ...MOA_STOCK_AGGREGATOR, enabled: true };
    if (!isGatewayProvider(aggregator.provider, gw) || !isGatewayRoute(aggregator.model, gw)) {
      const note = written?.aggregator === undefined
        ? " (Hermes' stock slot: no aggregator is configured)"
        : moaSlot(written.aggregator) === null
          ? " (the configured aggregator has no provider or model, so Hermes fills it from its stock openrouter slot)"
          : "";
      bad.push(`aggregator ${aggregator.provider}/${aggregator.model}${note}`);
    }
    if (!bad.length) continue;
    const where = !isPlainObject(own)
      ? "no moa block, so Hermes' stock preset"
      : flat
        ? "moa (flat preset)"
        : written === undefined
          ? `moa preset "${name}" (Hermes' built-in preset: config.yaml does not override moa.presets.${name}, so load_config merges it in)`
          : `moa preset "${name}"`;
    const note = !flat && ownFlat
      ? "; the flat moa.reference_models/aggregator/enabled keys are ignored because Hermes' built-in moa.presets.default always exists"
      : !flat && isPlainObject(own) && own.enabled !== undefined && !moaBool(own.enabled, true)
        ? "; moa.enabled at the top level is ignored when presets exist"
        : "";
    problems.push(`${where} is enabled and leaves ${gw.label}: ${bad.join(", ")} -- route every slot through ${gw.provider} or set ${flat ? "moa.enabled" : `moa.presets.${name}.enabled`}: false${note}`);
  }
  return problems;
}

/** The command strings of one Hermes hook entry list (or a bare string). */
function hookCommands(value: unknown): string[] {
  const list = Array.isArray(value) ? value : [value];
  return list
    .map((entry) => (typeof entry === "string" ? entry : isPlainObject(entry) ? String(entry.command ?? "") : ""))
    .filter((command) => command.trim() !== "");
}

/** `bb-hook --cli hermes --native <event>` (or the positional `bb-hook hermes <event>`). */
function callsCanonicalPublisher(command: string, event: string): boolean {
  if (!/(?:^|[\s/"'])bb-hook(?=$|[\s"'])/u.test(command)) return false;
  const flagged = /--cli\s+hermes(?=$|\s)/u.test(command) && new RegExp(`--native\\s+${event}(?=$|\\s)`, "u").test(command);
  const positional = new RegExp(`bb-hook["']?\\s+hermes\\s+${event}(?=$|\\s)`, "u").test(command);
  return flagged || positional;
}

/**
 * Whether a config's wake word silently rotates the session.
 *
 * On every wake -- a false trigger included -- Hermes calls new_session(silent=
 * True) unless wake_word.start_new_session is false (stock default: true).
 * new_session resets the model to model.default but never clears the pending
 * "[Note: model was just switched ...]" message, so a /model switch is silently
 * undone while the next turn still claims the switched model.
 */
function wakeWordProblem(cfg: any): string | null {
  const wake = cfg?.wake_word;
  if (!isPlainObject(wake) || !pyTruthy(wake.enabled)) return null;
  if (wake.start_new_session === false) return null;
  const current = wake.start_new_session === undefined ? "unset (Hermes default true)" : JSON.stringify(wake.start_new_session);
  return `wake_word.enabled is true and wake_word.start_new_session is ${current}: every wake, a false trigger included, calls new_session(silent=True), which rotates the session and resets the model to model.default -- a /model switch is silently undone while the stale switch note is still sent; set wake_word.start_new_session: false`;
}

interface DotenvOpRef {
  name: string;
  ref: string;
  /** Zero-based index into the file's lines. */
  line: number;
}

/**
 * `NAME=op://...` lines of a dotenv file. Only the NAME is ever reported: the
 * reference is compared, never printed.
 */
function dotenvOpRefs(text: string): DotenvOpRef[] {
  const out: DotenvOpRef[] = [];
  normalizeNewlines(text).split("\n").forEach((raw, line) => {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/u.exec(raw);
    if (!match || match[1] === undefined) return;
    let value = (match[2] ?? "").trim();
    const quote = value[0];
    const close = quote === '"' || quote === "'" ? value.indexOf(quote, 1) : -1;
    if (close > 0) {
      // A quoted value ends at its closing quote; anything after is a comment.
      value = value.slice(1, close).trim();
    } else {
      value = value.replace(/\s+#.*$/u, "").trim();
    }
    if (value.startsWith("op://")) out.push({ name: match[1], ref: value, line });
  });
  return out;
}

interface DotenvTarget {
  /** The .env as found (reported). */
  path: string;
  /** What to write: the file itself, never the symlink in front of it. */
  realPath: string;
  /** The config whose secrets.onepassword.env this .env feeds. */
  configPath: string;
  /** Where an operator adds a mapping: the base config, or the profile's delta. */
  ownerPath: string;
  profile: string | null;
}

/** ~/.hermes/.env plus every profile .env that is not the same file. */
function dotenvTargets(fleetRoot: string): DotenvTarget[] {
  const targets: DotenvTarget[] = [];
  const seen = new Set<string>();
  const add = (path: string, configPath: string, ownerPath: string, profile: string | null) => {
    let real: string;
    try { real = realpathSync(path); } catch { return; }
    if (seen.has(real)) return;
    seen.add(real);
    targets.push({ path, realPath: real, configPath, ownerPath, profile });
  };
  const baseConfig = join(fleetRoot, "config.yaml");
  add(join(fleetRoot, ".env"), baseConfig, baseConfig, null);
  const profilesRoot = join(fleetRoot, "profiles");
  let entries: string[] = [];
  try { entries = readdirSync(profilesRoot).sort(); } catch { entries = []; }
  for (const name of entries) {
    const envPath = join(profilesRoot, name, ".env");
    if (!existsSync(envPath)) continue;
    const generated = join(profilesRoot, name, "config.yaml");
    add(envPath, existsSync(generated) ? generated : baseConfig, join(profilesRoot, name, "config.delta.yaml"), name);
  }
  return targets;
}

interface DotenvClassified {
  target: DotenvTarget;
  refs: DotenvOpRef[];
  /** Mapped to the identical reference in the effective config: the line is pure clobber. */
  redundant: DotenvOpRef[];
  /** Mapped to a different reference: which one wins is an operator decision. */
  conflicting: DotenvOpRef[];
  /** Not mapped at all: the reference has to move before the line can go. */
  unmapped: DotenvOpRef[];
  /** Whether the effective config's DeLoSecrets source is on (Hermes: enabled is True). */
  sourceEnabled: boolean;
}

function classifyDotenv(target: DotenvTarget): DotenvClassified | null {
  const text = safeReadText(target.realPath);
  if (text === null) return null;
  const refs = dotenvOpRefs(text);
  if (!refs.length) return null;
  let cfg: any = {};
  try { cfg = YAML.parse(safeReadText(target.configPath) ?? "") ?? {}; } catch { cfg = {}; }
  const source = isPlainObject(cfg?.secrets?.onepassword) ? cfg.secrets.onepassword : {};
  const mapped = isPlainObject(source.env) ? source.env : {};
  const result: DotenvClassified = { target, refs, redundant: [], conflicting: [], unmapped: [], sourceEnabled: source.enabled === true };
  for (const ref of refs) {
    if (!(ref.name in mapped) || blankValue(mapped[ref.name])) result.unmapped.push(ref);
    else if (String(mapped[ref.name]).trim() === ref.ref) result.redundant.push(ref);
    else result.conflicting.push(ref);
  }
  return result;
}

function namesOf(refs: DotenvOpRef[]): string {
  return [...new Set(refs.map((ref) => ref.name))].join(", ");
}

/**
 * Report member configs, folding those that only repeat the base's own problems.
 *
 * A desk rendered from a broken base inherits every one of its problems, and
 * repeating them per member buries the one line that matters -- fix the base,
 * then re-render. A problem the base does NOT have is member drift (a stale
 * render or a delta) and is reported by name with the exact re-render command.
 */
function memberProblemDetails(fleetRoot: string, baseProblems: readonly string[], check: (cfg: any) => string[]): { details: string[]; members: number; inheriting: number; configs: Map<string, any> } {
  const baseSet = new Set(baseProblems);
  const details: string[] = [];
  const configs = new Map<string, any>();
  let members = 0;
  let inheriting = 0;
  const registry = readRegistry(resolveAgentRegistryPath(process.env, homedir(), fleetRoot));
  for (const [agentId, raw] of Object.entries(registry ?? {})) {
    const entry = (raw ?? {}) as Record<string, unknown>;
    const profile = String(entry.profile_name || agentId);
    const generated = safeReadText(join(fleetRoot, "profiles", profile, "config.yaml"));
    if (generated === null) continue;
    let cfg: any = null;
    try { cfg = YAML.parse(generated) ?? {}; } catch { cfg = null; }
    if (cfg === null) continue;
    members += 1;
    configs.set(agentId, cfg);
    let inherited = false;
    for (const problem of check(cfg)) {
      if (baseSet.has(problem)) {
        inherited = true;
        continue;
      }
      details.push(`${agentId}: ${problem}; re-render: hermes-profile-config.py render --profile ${profile}`);
    }
    if (inherited) inheriting += 1;
  }
  if (inheriting) {
    details.push(`${inheriting} member desk(s) inherit the fleet base problem(s) above; fix the base, then re-render each: hermes-profile-config.py render --profile <name>`);
  }
  return { details, members, inheriting, configs };
}


/** The Bloodbank plugin, whose final-answer observer must be in every desk that receives requests. */
const REPLY_OBSERVER_PLUGIN = "bloodbank-platform";

interface ReplyObserverScan {
  /** Why no desk can be judged, when none can: nothing on this host loads the plugin, or Bloodbank never installed it. */
  unused?: string;
  unavailable?: string;
  desks: number;
  missing: Array<{ agentId: string; profile: string; profileDir: string }>;
  problems: string[];
}

function pluginLoaded(cfg: any): boolean {
  const list = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);
  // Hermes gives `disabled` precedence over `enabled`.
  return list(cfg?.plugins?.enabled).includes(REPLY_OBSERVER_PLUGIN) && !list(cfg?.plugins?.disabled).includes(REPLY_OBSERVER_PLUGIN);
}

/** Which desks the gateway routes to lack the observer, read from the links and configs alone (`hermes.reply-observer`). */
function scanReplyObserver(ctx: Context, base: any): ReplyObserverScan {
  const fleetRoot = fleetHome(ctx);
  const scan: ReplyObserverScan = { desks: 0, missing: [], problems: [] };
  if (!pluginLoaded(base)) return { ...scan, unused: `the fleet base does not load ${REPLY_OBSERVER_PLUGIN}, so this host answers no Bloodbank requests` };
  const source = join(fleetRoot, "plugins", REPLY_OBSERVER_PLUGIN);
  let expected: string;
  try {
    expected = realpathSync(source);
  } catch {
    return { ...scan, unavailable: `${source} is missing: install it with bloodbank/services/hermes-gateway/hermes-plugin/install.sh` };
  }
  const registry = readRegistry(resolveAgentRegistryPath(process.env, ctx.homeDir, fleetRoot));
  for (const [agentId, raw] of Object.entries(registry ?? {})) {
    const entry = (raw ?? {}) as Record<string, unknown>;
    const gate = entry.bloodbank as Record<string, unknown> | undefined;
    // The gateway's own routing gate: a bloodbank block, and `enabled` absent or exactly true.
    if (isRetiredRow(entry) || !gate || typeof gate !== "object" || ("enabled" in gate && gate.enabled !== true)) continue;
    const profile = String(entry.profile_name || agentId);
    const profileDir = join(fleetRoot, "profiles", profile);
    const generated = safeReadText(join(profileDir, "config.yaml"));
    let cfg: any = null;
    if (generated !== null) { try { cfg = YAML.parse(generated); } catch { cfg = null; } }
    // A desk with no readable config is another rule's finding (registry-parity, runtime-singleton).
    if (!cfg) continue;
    scan.desks += 1;
    if (!pluginLoaded(cfg)) {
      scan.problems.push(`${agentId}: its config does not load ${REPLY_OBSERVER_PLUGIN}, so the gateway refuses every Bloodbank request to it; remove the plugins override from ${join(profileDir, "config.delta.yaml")}, then re-render: hermes-profile-config.py render --profile ${profile}`);
      continue;
    }
    const link = join(profileDir, "plugins", REPLY_OBSERVER_PLUGIN);
    if (!lstatIfPresent(link)) {
      scan.missing.push({ agentId, profile, profileDir });
      continue;
    }
    let actual: string | null = null;
    try { actual = realpathSync(link); } catch { /* dangling */ }
    if (actual !== expected) {
      scan.problems.push(`${agentId}: ${link} ${actual === null ? "is a dangling link" : `is ${actual}, not ${expected}`}; the gateway refuses every Bloodbank request to it. Move it aside, then run flume remediate hermes.reply-observer`);
    }
  }
  return scan;
}


function fleetBinPath(ctx: Context): string {
  const candidates = [
    process.env.HERMES_FLEET_BIN,
    join(fleetHome(ctx), "hermes-agent", ".venv", "bin", "hermes"),
    join(fleetHome(ctx), "hermes-agent", "venv", "bin", "hermes"),
    join(ctx.homeDir, ".local", "bin", "hermes"),
  ].filter(Boolean) as string[];
  return candidates.find((candidate) => existsSync(candidate)) ?? "";
}


/**
 * Create a missing owned directory behind a profile link.
 *
 * Returns false when the target cannot be materialized (something non-directory
 * or a dangling link already occupies the name): the caller must then leave that
 * link alone and the result carries a `blocked:` detail, because replacing or
 * deleting whatever sits there is not this rule's call.
 */
function materializeOwnedDir(link: SingletonLink, role: RoleMeta, ctx: Context, details: string[], changedFiles: string[]): boolean {
  const occupant = lstatIfPresent(link.target);
  if (occupant) {
    if (existsSync(link.target) && statSync(link.target).isDirectory()) return true;
    details.push(`blocked: ${link.target} exists but is not a directory (${occupant.isSymbolicLink() ? "a dangling link" : "a file"}); ${role.agentId}'s ${basename(link.path)} link needs an operator to clear it`);
    return false;
  }
  const mode = ownedDirMode(basename(link.path));
  details.push(`${ctx.dryRun ? "would create" : "create"} runtime dir ${link.target}${mode === undefined ? "" : ` (mode ${mode.toString(8)})`}`);
  changedFiles.push(link.target);
  if (!ctx.dryRun) {
    mkdirSync(link.target, { recursive: true, ...(mode === undefined ? {} : { mode }) });
    // mkdir's mode is masked by the umask and applies only to the leaf; say what we mean.
    if (mode !== undefined) chmodSync(link.target, mode);
  }
  return true;
}

/**
 * SOUL.md is identity, so migrate never invents one. When the runtime has none it
 * seeds the one source that is already authoritative for the desk -- the role's
 * own tracked SOUL.md that hermes.pm-scaffold composes, the very file template
 * step 20 copies -- and otherwise reports `blocked:` and points at the composer.
 * An existing runtime SOUL.md is never overwritten.
 */
function seedSoul(link: SingletonLink, role: RoleMeta, ctx: Context, details: string[], changedFiles: string[]): boolean {
  if (lstatIfPresent(link.target)) {
    if (existsSync(link.target) && statSync(link.target).isFile()) return true;
    details.push(`blocked: ${link.target} is ${existsSync(link.target) ? "not a regular file" : "a dangling link"}; ${role.agentId} has no soul until an operator clears it`);
    return false;
  }
  const source = join(role.roleDir, "SOUL.md");
  const sourceStat = lstatIfPresent(source);
  if (!sourceStat || !sourceStat.isFile() || sourceStat.size === 0) {
    details.push(`blocked: ${role.agentId} has no SOUL.md to link (${link.target} is absent and ${source} is ${sourceStat ? "empty or not a file" : "absent"}); compose it with: flume remediate hermes.pm-scaffold`);
    return false;
  }
  details.push(`${ctx.dryRun ? "would seed" : "seed"} ${link.target} from ${source}`);
  changedFiles.push(link.target);
  if (!ctx.dryRun) {
    mkdirSync(dirname(link.target), { recursive: true });
    copyFileSync(source, link.target, fsConstants.COPYFILE_EXCL);
  }
  return true;
}


/**
 * Bring a PROFILE_HOMED_FILES store home before its runtime link is written.
 *
 * `link.path` is runtime/<store>, `link.target` the profile's <store>. The pre-2026-11-03
 * layout had the real store in the runtime and a profile link to it, which Hermes >= v0.22.6
 * refuses. The store and its sqlite sidecars are renamed into the profile (same filesystem:
 * open handles follow the inode, and the rename over the old link is atomic, so the profile
 * path never vanishes). Stale sidecars already in the profile -- left there when the store
 * was first linked away -- would attach to the moved store as its WAL, so they are parked
 * first. Data is never deleted; anything ambiguous is `blocked:`.
 */
function homeStore(link: SingletonLink, role: RoleMeta, ctx: Context, details: string[], changedFiles: string[]): "moved" | "unchanged" | "blocked" {
  const home = link.target;
  const away = link.path;
  const homeStat = lstatIfPresent(home);
  const awayStat = lstatIfPresent(away);
  const awayIsStore = Boolean(awayStat && awayStat.isFile());
  if (homeStat && !homeStat.isSymbolicLink()) {
    if (!homeStat.isFile()) {
      details.push(`blocked: ${home} is not a regular file; ${role.agentId}'s ${basename(home)} needs an operator to clear it`);
      return "blocked";
    }
    if (awayIsStore) {
      // Two real stores: which one holds the history is an operator's call, and parking the
      // runtime one through the generic path would strand its -wal/-shm (sqlite names sidecars
      // after the resolved file, so they would belong to neither store).
      details.push(`blocked: ${role.agentId} has two real stores, ${home} and ${away}; keep one (move the other with its -wal/-shm aside) before linking`);
      return "blocked";
    }
    return "unchanged";
  }
  if (homeStat) {
    // The profile entry is a link. Only the one shape flume itself wrote is moved automatically.
    let resolved: string | null = null;
    try { resolved = realpathSync(home); } catch { resolved = null; }
    const awayReal = awayIsStore ? realpathSync(away) : null;
    if (resolved === null && !awayIsStore) {
      details.push(`${ctx.dryRun ? "would remove" : "remove"} dangling store link ${home} (sqlite creates ${basename(home)} in the profile on first open)`);
      changedFiles.push(home);
      if (!ctx.dryRun) unlinkSync(home);
      return "unchanged";
    }
    if (resolved === null || resolved !== awayReal) {
      details.push(`blocked: ${home} links to ${readlinkSync(home)}, not to ${away}; move that store into ${dirname(home)} by hand`);
      return "blocked";
    }
  } else if (!awayIsStore) {
    return "unchanged"; // a desk that has not run yet: sqlite creates the store in the profile
  }
  for (const sidecar of SQLITE_SIDECARS) {
    const stale = `${home}${sidecar}`;
    if (!lstatIfPresent(stale)) continue;
    const parked = `${stale}.pre-homing`;
    if (lstatIfPresent(parked)) {
      details.push(`blocked: ${stale} is stale and ${parked} already exists; clear one before ${role.agentId}'s store can move home`);
      return "blocked";
    }
    details.push(`${ctx.dryRun ? "would park" : "park"} stale ${stale} at ${parked}`);
    changedFiles.push(stale);
    if (!ctx.dryRun) renameSync(stale, parked);
  }
  details.push(`${ctx.dryRun ? "would move" : "move"} store ${away} home to ${home}`);
  changedFiles.push(home, away);
  if (ctx.dryRun) return "moved";
  renameSync(away, home);
  for (const sidecar of SQLITE_SIDECARS) {
    if (lstatIfPresent(`${away}${sidecar}`)) renameSync(`${away}${sidecar}`, `${home}${sidecar}`);
  }
  return "moved";
}


function singletonPlan(ctx: Context, role: RoleMeta): SingletonPlan {
  const fleetRoot = fleetHome(ctx);
  const profileName = role.profileName || role.agentId;
  const profileDir = join(fleetRoot, "profiles", profileName);
  const runtimeDir = join(role.roleDir, "runtime");
  const links: SingletonLink[] = [];
  for (const entry of SHARED_PROFILE_ENTRIES) {
    links.push({ path: join(profileDir, entry), target: join(fleetRoot, entry), ensureTargetDir: false, requireTarget: false });
  }
  for (const entry of OWNED_PROFILE_ENTRIES) {
    links.push({ path: join(profileDir, entry), target: join(runtimeDir, entry), ensureTargetDir: true, requireTarget: true });
  }
  for (const entry of OWNED_PROFILE_FILES) {
    links.push({ path: join(profileDir, entry), target: join(runtimeDir, entry), ensureTargetDir: false, requireTarget: targetMustExist(entry) });
  }
  for (const entry of PROFILE_HOMED_FILES) {
    links.push({ path: join(runtimeDir, entry), target: join(profileDir, entry), ensureTargetDir: false, requireTarget: false, homed: true });
  }
  const sharedSeeds = ["config.yaml", "auth.json", ".env"].map((entry) => ({
    rootPath: join(fleetRoot, entry),
    runtimePath: join(runtimeDir, entry),
  }));
  return { fleetRoot, profileDir, runtimeDir, links, sharedSeeds };
}


function profileNameOf(role: RoleMeta): string {
  return role.profileName || role.agentId;
}


// The base+delta renderer ships in hermes-agent-template, which is a sibling
// component rather than a pjangler dependency — so locate it rather than
// vendoring a second implementation of Hermes' merge semantics.
function templateScriptPath(ctx: Context, script: string): string | null {
  const candidates = [
    join(ctx.repoRoot, "hermes-agent-template", "scripts", script),
    join(ctx.repoRoot, "..", "hermes-agent-template", "scripts", script),
    join(homedir(), "code", "33GOD", "hermes-agent-template", "scripts", script),
    join(ctx.pjanglerRoot, "templates", "hermes-agent", "scripts", script),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return resolve(c);
  }
  return null;
}

function profileRendererPath(ctx: Context): string | null {
  return templateScriptPath(ctx, "hermes-profile-config.py");
}

interface MemoryFileRow {
  profile: string;
  file: string;
  path: string;
  limit: number;
  state: "ok" | "unwritable" | "would-repair" | "repaired";
  reason: string | null;
  backup: string | null;
}

/**
 * Hermes's own size limits decide whether an agent can save anything, so the
 * template's hermes-memory-file.py measures the files (one implementation, also
 * usable without flume) and this only reads its JSON.
 */
function memoryFiles(ctx: Context, roles: RoleMeta[], args: string[]): { files: MemoryFileRow[] } | { error: string } {
  const script = templateScriptPath(ctx, "hermes-memory-file.py");
  if (!script) return { error: "hermes-memory-file.py is not in the template checkout (run: git submodule update --init templates/hermes-agent)" };
  const profiles = [...new Set(roles.map(profileNameOf))].flatMap((name) => ["--profile", name]);
  const res = spawnSync("python3", [script, ...args, "--json", "--hermes-root", fleetHome(ctx), ...profiles], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  try {
    const files = JSON.parse(res.stdout).files;
    if (Array.isArray(files)) return { files };
  } catch {
    // No report means the script itself failed; its last line says why.
  }
  return { error: `hermes-memory-file.py ${args[0]} failed: ${(res.stderr || res.error?.message || "no report").trim().split("\n").at(-1)}` };
}


// Per-profile config + memory invariants that replaced the old
// "config.yaml is a symlink to the fleet base" contract.
//
// Returns human-readable findings; empty means in parity.
/**
 * Resolve the explicit personal-bank declaration for a role.
 *
 * role.yaml `identity:` is the source: a named role's bank is its write bank.
 * A role.yaml whose identity block is malformed is `null` (named, but no bank
 * can be trusted) so the audit fails and the remediation refuses to pin
 * anything rather than guessing. Only a role with no identity block falls back
 * to the registry row, which covers rows named before role.yaml carried it.
 * `undefined` means no declaration exists and preserves the PM compatibility
 * template; `null` means the row is named but forgot to declare its bank.
 */
function declaredPersonalBank(ctx: Context, role: RoleMeta): string | null | undefined {
  if (role.identity.state === "named") return role.identity.writeBank;
  if (role.identity.state === "invalid") return null;
  const agentId = role.agentId;
  const entry = readRegistry(registryPath(ctx.homeDir))?.[agentId];
  if (!entry || typeof entry !== "object") return undefined;
  const row = entry as Record<string, unknown>;
  const identity = typeof row.identity === "string" && row.identity.trim() !== "" ? row.identity : null;
  const hindsight = row.hindsight;
  const bank = typeof hindsight === "object" && hindsight !== null
    ? (hindsight as Record<string, unknown>).write_bank
    : undefined;
  if (typeof bank === "string" && bank.trim() !== "") return bank;
  return identity !== null ? null : undefined;
}

function profileConfigFindings(profileDir: string, profileName: string, declaredBank: string | null | undefined = undefined): string[] {
  const out: string[] = [];
  const cfg = join(profileDir, "config.yaml");
  const delta = join(profileDir, "config.delta.yaml");

  // 1. config.yaml must be a real, generated file — never a symlink (see
  //    SHARED_PROFILE_ENTRIES) and never a hand-forked copy.
  if (!existsSync(cfg)) {
    out.push(`profile config missing (run hermes-profile-config.py render): ${cfg}`);
  } else if (lstatSync(cfg).isSymbolicLink()) {
    out.push(`config.yaml is a symlink — it detaches on the first Hermes write; render it instead: ${cfg}`);
  } else {
    let head = "";
    try {
      head = readFileSync(cfg, "utf8").slice(0, 800);
    } catch {
      /* unreadable is reported below via the marker check */
    }
    if (!head.includes(PROFILE_RENDER_MARKER)) {
      out.push(`config.yaml is not a rendered artifact (missing generated header) — likely a hand-forked copy that will drift: ${cfg}`);
    }
  }

  // 2. The delta is the hand-edited source of truth. Absent means "no overrides",
  //    which is valid — but the FILE must exist so the profile is demonstrably
  //    under inheritance rather than merely un-migrated.
  if (!existsSync(delta)) {
    out.push(`config.delta.yaml missing — profile is not under base+delta inheritance: ${delta}`);
  } else if (lstatSync(delta).isSymbolicLink()) {
    out.push(`config.delta.yaml must be a real file, not a symlink: ${delta}`);
  }

  // 3. Identity-memory bank must be pinned explicitly. Relying on
  //    bank_id_template: agent-{profile} is unsafe: {profile} resolves through
  //    get_active_profile_name(), which calls Path.resolve() on HERMES_HOME and
  //    requires a lowercase id directly under profiles/. A symlinked profile dir
  //    or an uppercase name silently yields the literal "custom", merging several
  //    agents' PRIVATE memory into one shared bank.
  const memCfg = join(profileDir, "hindsight", "config.json");
  const wantBank = declaredBank === undefined ? `agent-${profileName}` : declaredBank ?? "declared personal bank";
  if (!existsSync(memCfg)) {
    out.push(`identity-memory bank not pinned (expected bank_id "${wantBank}"): ${memCfg}`);
  } else {
    try {
      const parsed = JSON.parse(readFileSync(memCfg, "utf8")) as Record<string, unknown>;
      const got = typeof parsed.bank_id === "string" ? parsed.bank_id : "";
      if (declaredBank === null || got !== wantBank) {
        out.push(`identity-memory bank_id is ${got ? `"${got}"` : "unset"}, expected "${wantBank}": ${memCfg}`);
      }
    } catch {
      out.push(`identity-memory pin is unparseable JSON: ${memCfg}`);
    }
  }
  return out;
}


function realOrSelf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}


// Employee wiring excludes retired heartbeat units; the retirement sweep owns them.
// The per-agent gateway unit is retired (one host gateway serves every profile), so it is
// not wired here: the sentinel flags a leftover and the retirement path removes it.
function profileUnits(role: RoleMeta): string[] {
  return [
    `hermes-${role.agentId}-checkpoint.service`,
  ];
}


function readRegistry(registryPath: string): Record<string, unknown> | null {
  const raw = safeReadText(registryPath);
  if (raw === null) return null;
  try {
    const doc = YAML.parse(raw) as Record<string, unknown>;
    return (doc?.agents ?? {}) as Record<string, unknown>;
  } catch {
    return null;
  }
}


function declaredAgentIds(repoRoot: string): string[] {
  return declaredAgentEntries(repoRoot).map(([agentId]) => agentId);
}


function declaredAgentEntries(repoRoot: string): [string, Record<string, unknown>][] {
  const raw = safeReadText(join(repoRoot, ".project.json"));
  if (raw === null) return [];
  try {
    const doc = JSON.parse(raw) as { agents?: Record<string, unknown> };
    return Object.entries(doc.agents ?? {}).filter(([agentId]) => agentInScope(agentId)).map(([agentId, entry]) => [agentId, (entry ?? {}) as Record<string, unknown>]);
  } catch {
    return [];
  }
}


// Registry entries this repo actually owns. role_dir is
// <project>/agents/hermes/<role>, so the project root is three levels up. A
// prefix match on repoRoot would wrongly claim nested submodule agents
// (33GOD contains bloodbank, candystore, candybar, holocene...).
function ownedRegistryEntries(
  registry: Record<string, unknown>,
  repoRoot: string,
): [string, Record<string, unknown>][] {
  const want = realOrSelf(repoRoot);
  const owned: [string, Record<string, unknown>][] = [];
  for (const [agentId, raw] of Object.entries(registry)) {
    if (!agentInScope(agentId)) continue;
    const entry = (raw ?? {}) as Record<string, unknown>;
    const roleDir = String(entry.role_dir ?? "");
    if (!roleDir) continue;
    if (realOrSelf(dirname(dirname(dirname(roleDir)))) !== want) continue;
    owned.push([agentId, entry]);
  }
  return owned;
}


interface UnprovisionedRoleAgent {
  agentId: string;
  roleDir: string;
  sources: ("registry" | ".project.json")[];
}


function unprovisionedRoleAgents(
  registry: Record<string, unknown>,
  repoRoot: string,
  canonical: Set<string>,
): UnprovisionedRoleAgent[] {
  const blockers = new Map<string, { roleDir: string; sources: Set<"registry" | ".project.json"> }>();
  const record = (agentId: string, roleDir: string, source: "registry" | ".project.json") => {
    const current = blockers.get(agentId) ?? { roleDir, sources: new Set<"registry" | ".project.json">() };
    if (!current.roleDir && roleDir) current.roleDir = roleDir;
    current.sources.add(source);
    blockers.set(agentId, current);
  };

  for (const [agentId, entry] of ownedRegistryEntries(registry, repoRoot)) {
    if (canonical.has(agentId)) continue;
    // The registry stores role_dir absolute; `resolve` leaves those untouched,
    // so the same repo-relative-aware predicate serves both sources.
    const roleDir = String(entry.role_dir ?? "");
    if (declaredRoleIsUnprovisioned(repoRoot, roleDir)) record(agentId, roleDir, "registry");
  }
  for (const [agentId, entry] of declaredAgentEntries(repoRoot)) {
    if (canonical.has(agentId)) continue;
    const configured = String(entry.role_dir ?? "");
    const roleDir = configured ? resolve(repoRoot, configured) : "";
    if (declaredRoleIsUnprovisioned(repoRoot, configured)) record(agentId, roleDir, ".project.json");
  }

  return [...blockers.entries()].map(([agentId, value]) => ({
    agentId,
    roleDir: value.roleDir,
    sources: [...value.sources],
  }));
}


// Drop a duplicate agent id from .project.json so the next provisioning run
// does not resurrect the registry entry we just removed.
function dropDeclaredAgent(ctx: Context, agentId: string, changedFiles: string[], details: string[]): void {
  const path = join(ctx.repoRoot, ".project.json");
  const raw = safeReadText(path);
  if (raw === null) return;
  let doc: { agents?: Record<string, unknown> };
  try {
    doc = JSON.parse(raw) as { agents?: Record<string, unknown> };
  } catch {
    return;
  }
  if (!doc.agents || !(agentId in doc.agents)) return;
  delete doc.agents[agentId];
  details.push(`drop agent "${agentId}" from .project.json`);
  changedFiles.push(path);
  if (!ctx.dryRun) writeText(path, `${JSON.stringify(doc, null, 2)}\n`);
}


// The one correct right-hand side for HERMES_HOME: the named profile dir,
// either as the canonical expression or already expanded to a literal path.
function isProfileHomeExpr(assigned: string): boolean {
  const bare = assigned.replace(/^["']|["']$/g, "");
  return bare === "$FLEET_HOME/profiles/$PROFILE_NAME"
    || /^\$\{?HERMES_FLEET_HOME.*\}?\/profiles\//.test(bare)
    || /\/\.hermes\/profiles\/[^/]+$/.test(bare);
}


function rewriteLauncher(text: string, profileName?: string): string {
  let next = text;
  const assigned = /^HERMES_HOME=(.*)$/m.exec(next)?.[1]?.trim();
  if (assigned !== undefined && !isProfileHomeExpr(assigned)) {
    // A bare substitution would leave $FLEET_HOME/$PROFILE_NAME undefined, and
    // these launchers run under `set -u`. Emit the definitions with it, and
    // keep the old value as RUNTIME_HOME — the provisioning guard still needs
    // the repo runtime path.
    const name = profileName ? `\${HERMES_PROFILE_NAME:-${profileName}}` : "${HERMES_PROFILE_NAME:-$(basename \"$ROLE_DIR\")}";
    next = next.replace(
      /^HERMES_HOME=(.*)$/m,
      [
        `RUNTIME_HOME=$1`,
        `FLEET_HOME="\${HERMES_FLEET_HOME:-$HOME/.hermes}"`,
        `PROFILE_NAME="${name}"`,
        `# Singleton-runtime contract: HERMES_HOME MUST be the named profile dir.`,
        `HERMES_HOME="$FLEET_HOME/profiles/$PROFILE_NAME"`,
      ].join("\n"),
    );
    // The provisioning guard referenced HERMES_HOME when it meant the runtime.
    next = next.replace(
      /if \[\[ ! -d "\$HERMES_HOME" \]\]; then\n(\s*)echo "hermes: local runtime not provisioned at \$HERMES_HOME"/,
      'if [[ ! -d "$RUNTIME_HOME" ]]; then\n$1echo "hermes: local runtime not provisioned at $RUNTIME_HOME"',
    );
  }
  next = next.replace(/^HERMES_OAUTH_FILE=.*\n/m, "");
  next = next.replace(/\s*HERMES_OAUTH_FILE="\$HERMES_OAUTH_FILE"/g, "");
  next = next.replace(/^.*\/home\/delorenj\/code\/hermes-agent\/\.venv\/bin\/hermes.*$/m, (line) =>
    line.replace("/home/delorenj/code/hermes-agent/.venv/bin/hermes", "$HOME/.hermes/hermes-agent/.venv/bin/hermes"),
  );
  return next;
}


/** One list-valued key whose delta value replaces, rather than extends, the base. */
interface ListOverride {
  path: string;
  lost: string[];
  adds: string[];
}


function renderListEntry(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}


/**
 * Identity of one list entry, independent of object key ORDER.
 *
 * Plain JSON.stringify would call `{provider, model}` and `{model, provider}`
 * two different entries, so re-listing a base entry with its keys typed in a
 * different order would be reported as dropping it. Real deltas carry
 * object-valued lists (`fallback_providers`), so that false positive is
 * reachable in exactly the place the rule is most likely to be believed.
 */
function listEntryKey(value: unknown): string {
  const normalize = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(normalize);
    if (!v || typeof v !== "object") return v;
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, inner]) => [k, normalize(inner)]),
    );
  };
  return JSON.stringify(normalize(value));
}


/**
 * The entry without the billing account in its model route: `automaticai/metered/auto/fast` is
 * `automaticai/auto/fast` paid for by another account. Null when the entry names no such route.
 */
function onFleetAccount(value: unknown): unknown {
  if (!isPlainObject(value) || typeof value.model !== "string") return null;
  const [gateway, , ...route] = value.model.split("/");
  return route.length ? { ...value, model: [gateway, ...route].join("/") } : null;
}


/**
 * Every list-valued key where the delta DROPS entries the fleet base provides.
 *
 * YAML deep-merge has no union semantics for arrays: a delta list replaces the
 * base list wholesale. Keys are compared by path, and only where BOTH sides are
 * arrays -- a delta that introduces a key the base never had takes nothing away
 * and is not an override. Neither is a desk billed to its own account that lists
 * the same model routes under that account (FLUME-38).
 */
function listOverrides(base: unknown, delta: unknown, path: string[] = []): ListOverride[] {
  const found: ListOverride[] = [];
  const isPlain = (v: unknown) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
  if (!isPlain(base) || !isPlain(delta)) return found;
  for (const [key, deltaValue] of Object.entries(delta as Record<string, unknown>)) {
    const baseValue = (base as Record<string, unknown>)[key];
    const here = [...path, key];
    if (Array.isArray(deltaValue) && Array.isArray(baseValue)) {
      const kept = new Set([...deltaValue, ...deltaValue.map(onFleetAccount).filter((v) => v !== null)].map(listEntryKey));
      const inBase = new Set(baseValue.map(listEntryKey));
      const lost = baseValue.filter((v) => !kept.has(listEntryKey(v)));
      if (lost.length) {
        found.push({
          path: here.join("."),
          lost: lost.map(renderListEntry),
          adds: deltaValue.filter((v) => !inBase.has(listEntryKey(v))).map(renderListEntry),
        });
      }
      continue;
    }
    if (isPlain(deltaValue)) found.push(...listOverrides(baseValue, deltaValue, here));
  }
  return found;
}



/**
 * Skillex-only PM policy (skillex ADR-0001, Hermes PM amendment 2026-10-01):
 * the desk's profile root carries a regular-file `.skillex-only` marker that
 * Skillex publishes on its first strict sync, and its config delta pins
 * `skills.external_dirs: []` so nothing outside the Skillex projection is
 * discoverable. Skillex (>= 0.1.3) then enforces strictness on every show/sync.
 */
type SkillexOnlyMarker = "regular" | "absent" | "invalid";

function skillexOnlyMarker(profileDir: string): SkillexOnlyMarker {
  const info = lstatIfPresent(join(profileDir, ".skillex-only"));
  if (!info) return "absent";
  return info.isFile() ? "regular" : "invalid";
}

function deltaPinsNoExternalSkillDirs(delta: unknown): boolean {
  if (!isPlainObject(delta) || !isPlainObject(delta.skills)) return false;
  const dirs = delta.skills.external_dirs;
  return Array.isArray(dirs) && dirs.length === 0;
}

function skillexCutoverHint(profile: string, project = "<repo>"): string {
  return `preview python3 ~/code/skillex/scripts/hermes-skillex-cutover.py --profile ${profile} --project ${project} --registry-root ~/code/skillex --renderer ~/code/33GOD/hermes-agent-template/scripts/hermes-profile-config.py, then rerun with --apply`;
}


/**
 * The Skillex-only desk auto-resync (skillex `scripts/hermes-skillex-resync.py`).
 *
 * A strict desk's Skillex receipt records the all-skills commit it was synced
 * against, so EVERY catalog commit leaves every strict desk "sync pending"
 * (`skillex profile show` exits 6 with one write-receipt change) and turns
 * hermes.runtime-singleton red until each desk is strict-synced. Since
 * 2026-10-02 a systemd path unit (the catalog's HEAD moved) and a 15-minute
 * clock run the resync script (the clock is the `skillex-hermes-resync` Candybar
 * since 2026-10; the systemd .timer is retired), which records
 * every real run in `$XDG_STATE_HOME/skillex/hermes-resync.last.json` (schema 1;
 * a `busy` run and a dry run never replace it).
 *
 * `hermes.skillex-resync` guards that automation, because its failures are
 * silent: with the units gone the desks just stay pending until somebody
 * notices, and a desk the script refuses (foreign content in a strict desk) is
 * left alone ON PURPOSE and reported only in the script's own record.
 */
const RESYNC_UNITS = ["skillex-hermes-resync.path"] as const;
/**
 * The schedule is a Candybar manifest, not a systemd timer (the .timer is retired
 * 2026-10; Candybar is the single clock). Registered + enabled is read from
 * `GET <CANDYBAR_API_URL or http://127.0.0.1:8700>/candybars`, read-only.
 */
const RESYNC_CANDYBAR = "skillex-hermes-resync";
/** Candybar fires the resync every 15 minutes, so two hours is eight missed runs. */
const RESYNC_STALE_MS = 2 * 60 * 60 * 1000;
const RESYNC_INSTALL = "~/code/skillex/scripts/install-hermes-resync.sh install";
const RESYNC_STATUS = "~/code/skillex/scripts/install-hermes-resync.sh status";
const RESYNC_RUN = "python3 ~/code/skillex/scripts/hermes-skillex-resync.py";
const RESYNC_JOURNAL = "journalctl --user -u skillex-hermes-resync.service -n 20 --no-pager";
/** How many desks one finding spells out before it folds the rest into a count. */
const RESYNC_DESKS_SHOWN = 5;

/**
 * The strict desks: real directories under `<fleet>/profiles` that carry a
 * regular-file `.skillex-only`. The resync script selects exactly these (a
 * symlinked desk or a non-regular marker is skipped there, and reported by
 * hermes.delta-list-override / hermes.runtime-singleton here).
 */
function skillexOnlyDesks(profilesRoot: string): { desks: string[]; error?: string } {
  try {
    const desks = readdirSync(profilesRoot, { withFileTypes: true })
      // lstat semantics: a symlinked profile is not a real directory.
      .filter((entry) => entry.isDirectory() && skillexOnlyMarker(join(profilesRoot, entry.name)) === "regular")
      .map((entry) => entry.name)
      .sort();
    return { desks };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { desks: [] };
    return { desks: [], error: (err as Error).message };
  }
}

/** `$XDG_STATE_HOME/skillex/hermes-resync.last.json`, falling back to `~/.local/state`, as the script resolves it. */
function resyncRecordPath(ctx: Context): string {
  const state = process.env.XDG_STATE_HOME?.trim() || join(ctx.homeDir, ".local", "state");
  return join(state, "skillex", "hermes-resync.last.json");
}

/** `systemctl show` prints one `Key=value` block per unit, separated by a blank line. */
function parseSystemctlShow(text: string): Record<string, string>[] {
  return text.split(/\n\s*\n/u).map((block) => {
    const properties: Record<string, string> = {};
    for (const line of block.split("\n")) {
      const at = line.indexOf("=");
      if (at > 0) properties[line.slice(0, at)] = line.slice(at + 1);
    }
    return properties;
  });
}

/**
 * One resync unit, observed with a single read-only `show`: loaded, enabled and
 * active, or the reason it is not. `unobservable` means the user manager could
 * not answer at all, which is a statement about the observer and not the unit.
 */
function readResyncUnit(unit: string, platform: NodeJS.Platform = hostPlatform()): { unit: string; problems: string[]; unobservable?: string } {
  if (isLaunchdHost(platform)) return { unit, problems: [], unobservable: `${unit}: ${launchdNotObservable("systemd --user units")}` };
  const shown = systemctlUser(["show", "--no-pager", "-p", "Id,LoadState,UnitFileState,ActiveState,SubState,Result", unit]);
  if (!shown.ok) {
    return { unit, problems: [], unobservable: `systemctl --user show ${unit} failed${shown.stderr ? `: ${shown.stderr}` : ""}` };
  }
  const properties = parseSystemctlShow(shown.stdout).find((block) => block.Id === unit);
  if (!properties) {
    return { unit, problems: [], unobservable: `systemctl --user show ${unit} reported no properties for it` };
  }
  const load = properties.LoadState ?? "";
  const enablement = properties.UnitFileState ?? "";
  const active = properties.ActiveState ?? "";
  const problems: string[] = [];
  if (load === "not-found") {
    problems.push("is not installed (LoadState=not-found)");
  } else if (load !== "loaded") {
    problems.push(`cannot be loaded (LoadState=${load || "unset"})`);
  } else {
    if (enablement !== "enabled") problems.push(`is installed but not enabled (UnitFileState=${enablement || "unset"})`);
    // A failed path unit is the one that matters most: a runaway tripped its
    // trigger limit and it STOPPED WATCHING the catalog until restarted.
    if (active === "failed") problems.push(`has failed (Result=${properties.Result || "unset"}) and no longer starts the resync`);
    else if (active !== "active") problems.push(`is not active (ActiveState=${active || "unset"}, SubState=${properties.SubState || "unset"})`);
  }
  return { unit, problems };
}

/**
 * The resync's Candybar, observed read-only through the Candybar API. `unobservable`
 * means the API could not answer, which is a statement about the observer and not
 * about the schedule.
 */
async function readResyncCandybar(platform: NodeJS.Platform): Promise<{ problems: string[]; unobservable?: string }> {
  if (isLaunchdHost(platform)) return { problems: [], unobservable: `candybar ${RESYNC_CANDYBAR}: macOS has no Candybar, launchd owns the schedule` };
  const base = (process.env.CANDYBAR_API_URL?.trim() || "http://127.0.0.1:8700").replace(/\/+$/u, "");
  let body: unknown;
  try {
    const response = await fetch(`${base}/candybars`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return { problems: [], unobservable: `GET ${base}/candybars answered ${response.status}` };
    body = await response.json();
  } catch (err) {
    return { problems: [], unobservable: `GET ${base}/candybars failed: ${(err as Error).message}` };
  }
  if (!Array.isArray(body)) return { problems: [], unobservable: `GET ${base}/candybars did not answer a list` };
  const candybar = body.find((entry) => isPlainObject(entry) && entry.name === RESYNC_CANDYBAR);
  if (!isPlainObject(candybar)) return { problems: [`candybar ${RESYNC_CANDYBAR} is not registered`] };
  if (candybar.enabled !== true) return { problems: [`candybar ${RESYNC_CANDYBAR} is registered but not enabled`] };
  return { problems: [] };
}

/** `3 min`, `47 min`, `2 h`, `2 h 5 min`: coarse on purpose, the limit is hours. */
function resyncAge(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 90) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
}

type ResyncRecord =
  | { kind: "missing" }
  | { kind: "unreadable"; reason: string }
  | { kind: "read"; data: Record<string, any> };

function readResyncRecord(path: string): ResyncRecord {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { kind: "missing" };
    return { kind: "unreadable", reason: (err as Error).message };
  }
  try {
    const data: unknown = JSON.parse(text);
    return isPlainObject(data) ? { kind: "read", data } : { kind: "unreadable", reason: "not a JSON object" };
  } catch (err) {
    return { kind: "unreadable", reason: `invalid JSON (${(err as Error).message})` };
  }
}

/**
 * Every desk the last run could not converge: a `refused` or `error` desk
 * record, plus any name `attention` lists that the records do not explain.
 * `refused` is skillex exit 3 (foreign or unowned content in a strict desk);
 * the script never touches such a desk, so only a human cutover clears it.
 */
function resyncDeskProblems(record: Record<string, any>, recordPath: string): { count: number; lines: string[] } {
  const lines = new Map<string, string>();
  for (const desk of Array.isArray(record.results) ? record.results : []) {
    if (!isPlainObject(desk) || typeof desk.desk !== "string" || !desk.desk) continue;
    const status = String(desk.status ?? "");
    if (status !== "refused" && status !== "error") continue;
    const finding = Array.isArray(desk.findings) ? desk.findings.find((item: unknown) => isPlainObject(item)) : undefined;
    const why = [desk.reason, finding?.message].find((value) => typeof value === "string" && value.trim()) ?? "no reason recorded";
    const where = typeof finding?.path === "string" && finding.path ? `; ${finding.path}` : "";
    lines.set(
      desk.desk,
      status === "refused"
        ? `${desk.desk}: refused by the resync (${why}${where}); it is left alone on purpose, so only a cutover clears it: ${skillexCutoverHint(desk.desk, typeof desk.project === "string" && desk.project ? desk.project : undefined)}; then run ${RESYNC_RUN}`
        : `${desk.desk}: the resync errored (${why}); read ${RESYNC_JOURNAL}, then run ${RESYNC_RUN} --profile ${desk.desk}`,
    );
  }
  for (const name of Array.isArray(record.attention) ? record.attention : []) {
    if (typeof name === "string" && name && !lines.has(name)) {
      lines.set(name, `${name}: the last run lists it as needing a human (see ${recordPath})`);
    }
  }
  const all = [...lines.values()];
  return {
    count: all.length,
    lines: all.length > RESYNC_DESKS_SHOWN
      ? [...all.slice(0, RESYNC_DESKS_SHOWN), `+${all.length - RESYNC_DESKS_SHOWN} more desk(s) the last run could not converge (see ${recordPath})`]
      : all,
  };
}

export function createHermesChecks(): RecipeOwnedCheck[] {
return [
  roleDeclarationCheck,
  retiredRoutingCheck,
  launchModeCheck,
  {
    id: "hermes.pm-scaffold",
    title: "Hermes orchestrator scaffold parity",
    audit: (ctx) => {
      if (process.env[SCAFFOLD_SOUL_ONLY_ENV] === "1") {
        const result = soulOnlyMigration({ ...ctx, dryRun: true }, { id: "hermes.pm-scaffold", title: "Hermes orchestrator scaffold parity", status: "fail", summary: "SOUL-only preflight", details: [], fixable: true });
        return { id: result.id, title: result.title, status: result.status === "noop" ? "pass" : "fail", summary: result.summary, details: result.details, fixable: result.status !== "blocked" };
      }
      const selection = managedHermesScaffoldRoles(ctx);
      const gone = selection.retired.length ? `retired, not checked: ${selection.retired.join(", ")}` : "";
      if (selection.roles.length === 0 && selection.blockers.length === 0) {
        return { id: "hermes.pm-scaffold", title: "Hermes orchestrator scaffold parity", status: "skip", summary: gone ? `Only retired desks here (${gone})` : "No provisioned pm or director role present", details: [], fixable: false };
      }
      const details: string[] = [...selection.blockers];
      const templateRoleDir = join(ctx.pjanglerRoot, "templates", "hermes-agent", "template");
      // Match Copier's provider exclusion; parity must not reintroduce Linear.
      const managedScripts = templateFiles(join(templateRoleDir, ".scripts"))
        .filter((rel) => rel !== "sentinel.prompt.md.jinja" && rel !== "providers/linear.sh");
      // Lineage is decidable only for the assets the template ships verbatim.
      // `hermes`, `.gitignore` and `sentinel.prompt.md` are rendered per role,
      // so their bytes never appear in the object database at all and a blob
      // probe would call every one of them locally-modified — which would stop
      // migrate ever repairing them. Those keep the historical "stale" reading.
      const probe = templateLineageProbe(join(ctx.pjanglerRoot, "templates", "hermes-agent"));
      const verbatim = new Set(managedScripts.map((rel) => `.scripts/${rel}`));
      const inLineage = (blobId: string, path: string): boolean => (verbatim.has(path) ? probe(blobId) : true);
      for (const role of selection.roles) {
        const prefix = role.agentId || role.role;
        // The runtime memory file is the one presence check outside the shared
        // core: it lives under the ignored runtime, which the core never reads.
        const memory = join(role.roleDir, "runtime", "memories", "MEMORY.md");
        if (!existsSync(memory)) details.push(`${prefix}: missing ${relative(ctx.repoRoot, memory)}`);
        // ONE comparison for the rule and the fleet observer (story 1.6):
        // `compareAssets` from the shared core, over the rule's historical
        // asset set. Lineage comes from `templateLineageProbe`, so a file
        // carrying bytes the template never shipped reports as
        // "locally-modified" rather than "stale" — the two need different
        // answers, because `migrate` overwrites without a backup and only
        // staleness is safe to overwrite. Modes are deliberately not compared,
        // because `migrate` writes bytes and never lowers a mode, and a rule
        // that cannot pass after its own repair is a lie.
        const desired = scaffoldDesiredForRule(role, templateRoleDir, managedScripts);
        const findings = compareScaffoldAssets(
          desired,
          (asset) => observeScaffoldAsset(join(role.roleDir, ...asset.path.split("/"))),
          { inLineage, modes: false },
        );
        for (const finding of findings) {
          const word = finding.kind === "stale-content" ? "stale" : finding.kind;
          const shown = relative(ctx.repoRoot, join(role.roleDir, ...finding.path.split("/")));
          details.push(`${prefix}: ${word} ${shown}${finding.detail ? ` (${finding.detail})` : ""}`);
        }
        for (const obsolete of obsoleteScaffoldScripts(ctx.repoRoot, role.roleDir, templateRoleDir)) {
          details.push(`${prefix}: ${obsolete.detail} ${relative(ctx.repoRoot, join(role.roleDir, obsolete.path))}${obsolete.removable ? " (remove with hermes.pm-scaffold)" : " (preserved)"}`);
        }
        // SOUL CONTENT, not presence. The shared scaffold core treats SOUL.md
        // as presence-only by contract (`contracts/handbook.yaml`), which is
        // why a soul two template generations stale audited as PASS. The
        // composer gives this rule a byte-exact expectation, so it can say so.
        for (const line of soulParityDetails(ctx, role)) details.push(`${prefix}: ${line}`);
        if (hasRuntimeSubmoduleMapping(ctx.repoRoot, role)) details.push(`${prefix}: .gitmodules contains retired ${role.role} runtime submodule mapping`);
        if (!profileMetaInheritsDefault(join(role.roleDir, "runtime", "profile.yaml"))) details.push(`${prefix}: runtime/profile.yaml missing inherited default config metadata`);
        const registry = safeReadText(registryPath(ctx.homeDir));
        if (!registry?.includes(`${role.agentId}:`)) details.push(`fleet registry missing ${role.agentId}`);
        const hidden = hiddenScaffoldFiles(ctx.repoRoot, role, managedScripts);
        if (hidden.length) details.push(`${prefix}: git ignores ${hidden.length} untracked desk file(s), e.g. ${hidden[0]!.path} (${hidden[0]!.rule}); .gitignore needs ${scaffoldIgnoreExceptions(ctx.repoRoot, role, hidden).join(" and ")}`);
      }
      return {
        id: "hermes.pm-scaffold",
        title: "Hermes orchestrator scaffold parity",
        status: details.length === 0 ? "pass" : "fail",
        summary: details.length === 0 ? `${selection.roles.length} orchestrator scaffold(s) verified${gone ? ` (${gone})` : ""}` : `${details.length} orchestrator scaffold issue(s) detected`,
        details,
        fixable: selection.blockers.length === 0,
      };
    },
    migrate: (ctx, finding) => {
      if (process.env[SCAFFOLD_SOUL_ONLY_ENV] === "1") return soulOnlyMigration(ctx, finding);
      const selection = managedHermesScaffoldRoles(ctx);
      const changedFiles: string[] = [];
      const details: string[] = [];
      if (selection.blockers.length > 0) {
        return { id: finding.id, title: finding.title, status: "blocked", summary: "Provisioned orchestrator manifest is invalid", changedFiles, details: selection.blockers };
      }
      if (selection.retired.length) details.push(`retired, left as they are: ${selection.retired.join(", ")}`);
      if (selection.roles.length === 0) {
        return selection.retired.length
          ? { id: finding.id, title: finding.title, status: "noop", summary: "Only retired desks here", changedFiles, details }
          : { id: finding.id, title: finding.title, status: "blocked", summary: "No provisioned pm or director role present", changedFiles, details: [] };
      }
      const templateRoleDir = join(ctx.pjanglerRoot, "templates", "hermes-agent", "template");
      // Only consulted for the verbatim managed scripts below; the rendered
      // assets are rewritten unconditionally, exactly as before.
      const inLineage = templateLineageProbe(join(ctx.pjanglerRoot, "templates", "hermes-agent"));
      const preserved: string[] = [];
      const manual: string[] = [];
      const scriptsOnly = process.env[SCAFFOLD_SCRIPTS_ONLY_ENV] === "1";
      if (scriptsOnly) details.push("scripts-only: refreshing .scripts/ only; SOUL, wrapper, .gitignore, runtime, profile metadata and registry rows are left alone");
      // Match Copier's provider exclusion; parity must not reintroduce Linear.
      const managedScripts = templateFiles(join(templateRoleDir, ".scripts"))
        .filter((rel) => rel !== "sentinel.prompt.md.jinja" && rel !== "providers/linear.sh");
      for (const role of selection.roles) {
        const prefix = role.agentId || role.role;
        if (!scaffoldScriptsHaveSafeParents(ctx.repoRoot, role.roleDir)) {
          preserved.push(`${prefix}: preserved unsafe scaffold parent directory`);
          continue;
        }
        if (!scriptsOnly) {
          const retirement = retireRuntimeSubmodule(ctx.repoRoot, role, changedFiles, ctx.dryRun);
          details.push(...retirement.details);
          if (!retirement.ok) {
            return { id: finding.id, title: finding.title, status: "blocked", summary: `Failed to retire ${role.role} runtime submodule metadata safely`, changedFiles, details: [retirement.error ?? "unknown runtime retirement failure"] };
          }
          // THE RE-RENDER PATH. This is the thing that did not exist: `hire`
          // refuses a provisioned role dir, `onboard` is `runHire(force:false)`
          // and this line used to be `if (!existsSync(...))` -- so no path in the
          // product could ever update a deployed soul. It is convergent now, and
          // it writes `runtime/SOUL.md` as well as the tracked copy, because the
          // runtime one is what Hermes loads and a write that skipped it would
          // change no agent's behaviour at all.
          //
          // `flume remediate hermes.pm-scaffold <repo> --dry-run` shows the diff
          // before anything is written; remediate applies only without it.
          if (existsSync(soulRolesDir(ctx.pjanglerRoot))) {
            const { tracked, runtime } = soulPaths(role);
            try {
              const before = changedFiles.length;
              const deployed = safeReadText(runtime) ?? safeReadText(tracked);
              const composed = composeSoul(ctx.pjanglerRoot, soulIdentityOf(role), deployed);
              // A hand-written soul is preserved, named, and left alone -- the
              // same contract the managed scripts keep. `writeIfDifferent` keeps
              // no backup, so clobbering one destroys the only copy.
              for (const [path, label] of [[tracked, "SOUL.md"], [runtime, "runtime/SOUL.md"]] as const) {
                if (path === runtime && !existsSync(dirname(runtime))) continue;
                const seen = safeReadText(path);
                if (!soulIsReplaceable(seen)) { preserved.push(`${prefix}: preserved hand-written ${label}`); continue; }
                writeIfDifferent(path, composed.text, ctx.dryRun, changedFiles);
              }
              if (changedFiles.length > before) {
                details.push(`${prefix}: composed SOUL from roles/${basename(composed.source)} (tone ${composed.tone.key}, ${composed.tone.origin})`);
              }
            } catch (error) {
              if (error instanceof RetiredRoleError) {
                preserved.push(`${prefix}: role ${error.role} is retired; SOUL left as is (convert an em desk to pm, or retire the row)`);
              } else return { id: finding.id, title: finding.title, status: "blocked", summary: `Cannot compose ${prefix}'s SOUL`, changedFiles, details: [...details, error instanceof Error ? error.message : String(error)] };
            }
          }
          writeIfDifferent(join(role.roleDir, "hermes"), renderHermesWrapper(role, templateRoleDir), ctx.dryRun, changedFiles, 0o755);
          writeIfDifferent(join(role.roleDir, ".gitignore"), readText(join(templateRoleDir, ".gitignore.jinja")).replace(/\{\{\s*role\s*\}\}/g, role.role), ctx.dryRun, changedFiles);
          copyMissingRecursive(join(templateRoleDir, ".runtime-scaffold"), join(role.roleDir, ".runtime-scaffold"), changedFiles, ctx.dryRun);
          copyMissingRecursive(join(templateRoleDir, ".runtime-scaffold"), join(role.roleDir, "runtime"), changedFiles, ctx.dryRun);
        }
        for (const obsolete of obsoleteScaffoldScripts(ctx.repoRoot, role.roleDir, templateRoleDir)) {
          if (!obsolete.removable) {
            preserved.push(`${prefix}: preserved ${obsolete.path} (${obsolete.detail})`);
            continue;
          }
          const target = join(role.roleDir, obsolete.path);
          if (ctx.dryRun) {
            changedFiles.push(target);
            details.push(`${prefix}: would remove obsolete template-owned ${obsolete.path}`);
            continue;
          }
          const removal = removeObsoleteScaffoldScript(ctx.repoRoot, role.roleDir, obsolete);
          if (!removal.removed) {
            preserved.push(`${prefix}: preserved ${obsolete.path} (${removal.detail})`);
            continue;
          }
          changedFiles.push(target);
          details.push(`${prefix}: removed obsolete template-owned ${obsolete.path}`);
        }
        for (const rel of managedScripts) {
          const source = join(templateRoleDir, ".scripts", rel);
          const executable = (lstatSync(source).mode & 0o111) !== 0;
          const target = join(role.roleDir, ".scripts", rel);
          // Never overwrite bytes the template never shipped. `writeIfDifferent`
          // keeps no backup, so clobbering a local edit destroys the only copy;
          // a stale-but-shipped script is still repaired as before.
          if (scaffoldLocallyModified(target, inLineage)) {
            preserved.push(`${prefix}: preserved locally-modified .scripts/${rel}`);
            continue;
          }
          writeIfDifferent(target, readText(source), ctx.dryRun, changedFiles, executable ? 0o755 : undefined);
        }
        writeIfDifferent(join(role.roleDir, ".scripts", "sentinel.prompt.md"), renderSentinelPrompt(role, templateRoleDir), ctx.dryRun, changedFiles);
        if (scriptsOnly) continue;
        // The desk now carries this template's scaffold, so its manifest says
        // which one -- unless a preserved local edit means it does not.
        if (!preserved.some((line) => line.startsWith(`${prefix}: `))) {
          const stamp = stampTemplateRev(join(role.roleDir, "role.yaml"), join(ctx.pjanglerRoot, "templates", "hermes-agent"), ctx.dryRun, changedFiles);
          if (stamp) details.push(`${prefix}: ${stamp}`);
        }
        const profileMetaUpdated = upsertInheritedProfileMeta(join(role.roleDir, "runtime", "profile.yaml"), changedFiles, ctx.dryRun);
        if (profileMetaUpdated) details.push(`updated ${profileMetaUpdated}`);
        const registryUpdated = upsertRegistryEntry(role, ctx.homeDir, changedFiles, ctx.dryRun);
        if (registryUpdated) details.push(`updated ${registryUpdated}`);
        const unhidden = unhideScaffold(ctx.repoRoot, role, managedScripts, ctx.dryRun, changedFiles);
        details.push(...unhidden.details);
        manual.push(...unhidden.manual);
      }
      details.push(...preserved, ...manual);
      // A preserved local edit means this rule cannot reach parity without
      // destroying work, so say so instead of reporting a clean pass the
      // postcondition would then contradict. Reconciling those bytes into the
      // template is a person's decision, not a migration's.
      if (preserved.length > 0) {
        return {
          id: finding.id,
          title: finding.title,
          status: "partial",
          summary: `${preserved.length} locally-modified script(s) preserved; reconcile them into the template before this rule can pass`,
          changedFiles,
          details,
        };
      }
      if (manual.length > 0) {
        return { id: finding.id, title: finding.title, status: "partial", summary: `git ignores desk files in ${manual.length} desk(s) and the rule is a person's to change`, changedFiles, details };
      }
      return {
        id: finding.id,
        title: finding.title,
        status: changedFiles.length ? "applied" : "noop",
        summary: changedFiles.length ? `${selection.roles.length} orchestrator scaffold(s) normalized` : "No changes required",
        changedFiles,
        details,
      };
    },
  },
  {
    id: "hermes.untracked-runtimes",
    title: "Hermes agent runtimes untracked + gitignored",
    audit: (ctx) => {
      const roles = discoverRoles(ctx.repoRoot);
      if (roles.length === 0) {
        return {
          id: "hermes.untracked-runtimes",
          title: "Hermes agent runtimes untracked + gitignored",
          status: "skip",
          summary: "No Hermes roles present",
          details: [],
          fixable: false,
        };
      }
      const details: string[] = [];
      for (const role of roles) {
        const roleRelDir = relative(ctx.repoRoot, role.roleDir);
        const runtimeRelPath = join(roleRelDir, "runtime");

        // 1. Check if tracked in git
        const lsResult = spawnSync("git", ["ls-files", "--stage", runtimeRelPath], {
          cwd: ctx.repoRoot,
          encoding: "utf8",
        });
        if (lsResult.status === 0 && lsResult.stdout.trim().length > 0) {
          details.push(`submodule runtime is tracked in Git index at ${runtimeRelPath}`);
        }

        if (hasRuntimeSubmoduleMapping(ctx.repoRoot, role)) {
          details.push(`stale .gitmodules mapping exists for ${runtimeRelPath}`);
        }

        // 2. Check if .gitignore ignores runtime/
        const gitignorePath = join(role.roleDir, ".gitignore");
        if (existsSync(gitignorePath)) {
          const content = safeReadText(gitignorePath) ?? "";
          const lines = content.split(/\r?\n/).map((line) => line.trim());
          if (!lines.includes("runtime/") && !lines.includes("runtime")) {
            details.push(`.gitignore missing runtime/ ignore entry in ${relative(ctx.repoRoot, gitignorePath)}`);
          }
        } else {
          details.push(`.gitignore is missing in ${relative(ctx.repoRoot, gitignorePath)}`);
        }
      }

      return {
        id: "hermes.untracked-runtimes",
        title: "Hermes agent runtimes untracked + gitignored",
        status: details.length === 0 ? "pass" : "fail",
        summary: details.length === 0 ? "All Hermes agent runtimes are untracked and gitignored" : `${details.length} issue(s) with untracked/ignored runtimes detected`,
        details,
        fixable: true,
      };
    },
    migrate: (ctx, finding) => {
      const roles = discoverRoles(ctx.repoRoot);
      const changedFiles: string[] = [];
      const details: string[] = [];

      for (const role of roles) {
        const retirement = retireRuntimeSubmodule(ctx.repoRoot, role, changedFiles, ctx.dryRun);
        details.push(...retirement.details);
        if (!retirement.ok) {
          return {
            id: finding.id,
            title: finding.title,
            status: "blocked",
            summary: "Failed to retire Hermes runtime submodule metadata safely",
            changedFiles,
            details: [retirement.error ?? "unknown runtime retirement failure"],
          };
        }

        // Update .gitignore only after index removal is verified and the stale
        // mapping has been retired.
        const gitignorePath = join(role.roleDir, ".gitignore");
        let content = "";
        let isIgnored = false;
        if (existsSync(gitignorePath)) {
          content = safeReadText(gitignorePath) ?? "";
          const lines = content.split(/\r?\n/).map((line) => line.trim());
          isIgnored = lines.includes("runtime/") || lines.includes("runtime");
        }

        if (!isIgnored) {
          details.push(`ignore runtime/ in ${relative(ctx.repoRoot, gitignorePath)}`);
          changedFiles.push(gitignorePath);
          if (!ctx.dryRun) {
            if (content && !content.endsWith("\n")) {
              content += "\n";
            }
            content += "runtime/\n";
            writeText(gitignorePath, content);
          }
        }
      }

      return {
        id: finding.id,
        title: finding.title,
        status: changedFiles.length ? "applied" : "noop",
        summary: changedFiles.length ? "Hermes agent runtimes made untracked and ignored" : "No changes required",
        changedFiles,
        details,
      };
    },
  },
  {
    id: "systemd.sentinel",
    title: "Hermes systemd/sentinel units enabled + active",
    // PJAN-84: host-scoped — systemd --user units on this machine.
    scope: "host",
    audit: (ctx) => {
      const roles = rolesInService(ctx);
      const leftover = retiredDeskUnits(ctx);
      if (!roles.length && !leftover.length) {
        return { id: "systemd.sentinel", title: "Hermes systemd/sentinel units enabled + active", status: "skip", summary: "No Hermes role in service here", details: [], fixable: false };
      }
      if (isLaunchdHost(ctxPlatform(ctx))) return launchdSentinelFinding(roles, observeLaunchdGateway());
      const requiredRoles = roles.filter((role) => role.deploymentSystemd !== "deferred");
      if (!requiredRoles.length && !leftover.length) {
        return { id: "systemd.sentinel", title: "Hermes systemd/sentinel units enabled + active", status: "pass", summary: "systemd is intentionally deferred for every local-only Hermes role", details: [], fixable: false };
      }
      const probe = systemctlUser(["is-system-running"]);
      if (!probe.ok && !/running|degraded|starting|maintenance/.test(`${probe.stdout} ${probe.stderr}`)) {
        const sysDir = join(ctx.homeDir, ".config", "systemd", "user");
        const details = leftover.map((unit) => `${unit.unit} outlived its retired employee and should be removed; a loaded per-agent gateway unit can hijack the host role`);
        // One host gateway serves every profile (since 2026-10-11), so no per-agent
        // unit is required: the host unit must be installed, and a leftover per-agent
        // gateway unit is a conflict. The per-agent heartbeat timer is retired too
        // (hermes-agent-template 63466a8); observing a retired unit is not demanding it.
        if (requiredRoles.some((role) => role.serviceStateGateway !== "deferred") && !existsSync(join(sysDir, HOST_GATEWAY_UNIT))) {
          details.push(`${HOST_GATEWAY_UNIT} should be installed (the one host gateway that serves every profile)`);
        }
        for (const role of requiredRoles) {
          const gateway = role.serviceStateGateway || "active";
          const legacyUnit = retiredAgentGatewayUnit(role.agentId);
          if (!isHostGatewayUnit(legacyUnit) && existsSync(join(sysDir, legacyUnit))) {
            details.push(`${legacyUnit} is retired and should be removed (the host gateway serves ${role.agentId}); a loaded per-agent gateway unit can hijack the host role`);
          }
          if (gateway !== "installed" && gateway !== "deferred") details.push(`${role.agentId} gateway should record installed or deferred while systemd --user is unavailable (got ${gateway})`);
        }
        return {
          id: "systemd.sentinel",
          title: "Hermes systemd/sentinel units enabled + active",
          status: details.length ? "warn" : "pass",
          summary: details.length ? "systemd --user unavailable and installed-state metadata is incomplete" : "Hermes units are installed; activation is deferred because systemd --user is unavailable",
          details,
          fixable: false,
        };
      }
      const details = leftover.map((unit) => `${unit.unit} is still ${unit.active ? "active" : unit.enabled ? "enabled" : "present"} although its employee is retired: it conflicts with ${HOST_GATEWAY_UNIT} (one host gateway serves every profile) and should be disabled and removed`);
      // The one host gateway serves every profile: it must be enabled+active whenever any
      // role is meant to be served. flume only OBSERVES it here; it never starts it.
      if (requiredRoles.some((role) => role.serviceStateGateway !== "deferred")) {
        const host = checkUnit(HOST_GATEWAY_UNIT);
        if (!host.enabled || !host.active) {
          details.push(`${HOST_GATEWAY_UNIT} should be enabled+active (the one host gateway that serves every profile; restart only via ${HOST_GATEWAY_RESTART})`);
        }
      }
      for (const role of requiredRoles) {
        // No per-agent unit is expected. A LOADED retired per-agent gateway unit (file on
        // disk, enabled or active) is a conflict: it can hijack the host role.
        const legacy = legacyAgentGatewayState(ctx.homeDir, role.agentId);
        if (legacy.loaded) {
          const state = legacy.active ? "active" : legacy.enabled ? "enabled" : "present";
          details.push(`${legacy.unit} is retired but still ${state}: it conflicts with ${HOST_GATEWAY_UNIT} (one host gateway serves every profile) and should be disabled and removed`);
        }
        const gatewayState = role.serviceStateGateway || "active";
        if (gatewayState !== "active" && gatewayState !== "deferred") {
          details.push(`${role.agentId} gateway should be recorded active or deferred (manifest: ${gatewayState || "missing"})`);
        }
      }
      return {
        id: "systemd.sentinel",
        title: "Hermes systemd/sentinel units enabled + active",
        status: details.length === 0 ? "pass" : "fail",
        summary: details.length === 0 ? "Hermes user units match each role's declared service state" : `${details.length} systemd parity issue(s) detected`,
        details,
        fixable: true,
      };
    },
    migrate: (ctx, finding) => {
      const changedFiles: string[] = [];
      const details: string[] = [];
      if (isLaunchdHost(ctxPlatform(ctx))) {
        // flume never writes a LaunchAgent: Hermes owns `hermes gateway install`. Nothing here runs
        // 70-systemd.sh or systemctl, and a healthy launchd gateway needs nothing at all.
        const observed = launchdSentinelFinding(rolesInService(ctx), observeLaunchdGateway());
        return {
          id: finding.id, title: finding.title,
          status: observed.status === "fail" || observed.status === "skip" ? "blocked" : "noop",
          summary: observed.summary, changedFiles, details: observed.details,
        };
      }
      const roles = rolesInService(ctx).filter((role) => role.deploymentSystemd !== "deferred");
      const leftover = retiredDeskUnits(ctx);
      if (!roles.length && !leftover.length) {
        return { id: finding.id, title: finding.title, status: "skipped", summary: "systemd is intentionally deferred for local-only Hermes roles", changedFiles, details };
      }
      const probe = systemctlUser(["is-system-running"]);
      if (!probe.ok && !/running|degraded|starting|maintenance/.test(`${probe.stdout} ${probe.stderr}`)) {
        return { id: finding.id, title: finding.title, status: "blocked", summary: "systemd --user unavailable on this host", changedFiles, details };
      }
      // A retired desk only ever loses its unit. Its 70-systemd.sh is never run: that script also attaches the profile.
      for (const unit of leftover) retireLegacyAgentGateway(ctx, unit, changedFiles, details);
      for (const role of roles) {
        // No per-agent unit is installed, enabled or restarted here. A leftover retired
        // gateway unit (or a manifest still pending) goes through the template's
        // 70-systemd.sh, which retires it and attaches the profile to the host gateway;
        // reconcileHermesRoleUnits then retires any remainder and verifies the host unit.
        const legacy = legacyAgentGatewayState(ctx.homeDir, role.agentId);
        const manifestNeedsReconcile = [role.serviceStateGateway]
          .some((state) => state === "pending" || state === "error");
        if (!legacy.loaded && !manifestNeedsReconcile) {
          reconcileHermesRoleUnits(ctx, role, changedFiles, details);
          continue;
        }
        let regenerated = false;
        const script = join(role.roleDir, ".scripts", "70-systemd.sh");
        if (!existsSync(script)) {
          details.push(`${script} not present; retiring ${legacy.unit} directly`);
          regenerated = true;
        } else if (ctx.dryRun) {
          details.push(`would run: FORCE_SYSTEMD=1 bash ${script}`);
        } else {
          const result = spawnSync("bash", [script], {
            cwd: role.roleDir,
            encoding: "utf8",
            env: { ...process.env, FORCE_SYSTEMD: "1" },
          });
          if (result.status !== 0) {
            details.push(`script failed: ${script}: ${result.stderr.trim() || result.stdout.trim()}`);
          } else {
            regenerated = true;
            details.push(`ran 70-systemd.sh for ${role.agentId} from ${role.roleDir} (retires per-agent units, attaches the host gateway)`);
          }
        }
        if (ctx.dryRun) {
          reconcileHermesRoleUnits(ctx, role, changedFiles, details);
          continue;
        }
        if (regenerated) {
          const refreshed = discoverRoles(ctx.repoRoot).find((candidate) => candidate.agentId === role.agentId);
          if (!refreshed) {
            details.push(`script failed: regenerated role ${role.agentId} could not be rediscovered`);
          } else {
            reconcileHermesRoleUnits(ctx, refreshed, changedFiles, details);
          }
        }
      }
      return {
        id: finding.id,
        title: finding.title,
        status: details.some((detail) => detail.includes("failed:")) ? "blocked" : details.length ? (ctx.dryRun ? "skipped" : "applied") : "noop",
        summary: details.length ? (ctx.dryRun ? "Planned systemd remediation commands" : "Reconciled and verified systemd service state") : "No changes required",
        changedFiles,
        details,
      };
    },
  },
  {
    id: "hermes.runtime-singleton",
    title: "Hermes singleton runtime (shared config/auth, per-agent memory)",
    audit: async (ctx) => {
      const roles = rolesInService(ctx);
      if (!roles.length) {
        return { id: "hermes.runtime-singleton", title: "Hermes singleton runtime (shared config/auth, per-agent memory)", status: "skip", summary: "No Hermes role in service here", details: [], fixable: false };
      }
      const details: string[] = [];
      for (const role of roles) {
        const plan = singletonPlan(ctx, role);
        if (!existsSync(plan.fleetRoot)) {
          details.push(`fleet root missing at ${plan.fleetRoot}`);
          continue;
        }
        if (!existsSync(plan.profileDir)) {
          details.push(`profile dir missing: ${plan.profileDir}`);
        }
        for (const link of plan.links) {
          if (link.homed && homedStoreLink(link.target)) {
            details.push(`linked-store: ${link.target} is a link; Hermes refuses a desk whose ${basename(link.target)} resolves outside its profile (run: flume remediate hermes.runtime-singleton)`);
          }
          const state = linkState(link.path, link.target);
          if (state !== "ok") details.push(`${state}: ${link.path} -> ${link.target}`);
          // A link in the right place is not a healthy link while its target is
          // absent (or the wrong kind): Hermes refuses to create the target of a
          // link, so the profile fails to initialize. This is the re-hire case
          // (correct links, fresh runtime dir). kanban.db is exempt
          // (sqlite creates them through the link).
          else if (link.requireTarget && lacksRequiredTarget(basename(link.path), link.path)) details.push(`missing-target: ${link.path} -> ${link.target}`);
        }
        const declaration=readRoleDeclaration(process.env.FLUME_ROLES_ROOT??resolveFlumeRoot(),role.role,role.agentId,profileNameOf(role));
        if(declaration.skills) {
          // The loadout is a Skillex selection: observe it the way Skillex does (strict desk, the
          // role's own selection project), not through a second skill directory.
          if(existsSync(plan.profileDir)) details.push(...await auditRoleSkills(profileNameOf(role),plan.profileDir,declaration,{home:ctx.homeDir,fleetRoot:plan.fleetRoot}));
        } else {
          const projection = await showProfile(profileNameOf(role), {
            ...skillCoreOptions(ctx), hermesRoot: plan.fleetRoot,
          });
          details.push(...skillDiagnostics(projection.findings));
          details.push(...(projection.data?.changes ?? []).map((change) => `profile skills ${change.action}: ${change.path}`));
          // PM desks are Skillex-only. Skillex enforces the policy once the
          // marker exists; a PM desk without it still discovers bundled,
          // local or external skills, so say so instead of passing.
          if (role.role === "pm" && existsSync(plan.profileDir) && skillexOnlyMarker(plan.profileDir) !== "regular") {
            details.push(`PM desk ${profileNameOf(role)} is not Skillex-only (no regular .skillex-only marker): ${skillexCutoverHint(profileNameOf(role), ctx.repoRoot)}`);
          }
        }
        if (role.identity.state === "invalid") {
          details.push(`${relative(ctx.repoRoot, role.roleYamlPath)}: ${role.identity.reason}`);
        }
        details.push(...profileConfigFindings(plan.profileDir, profileNameOf(role), declaredPersonalBank(ctx, role)));
      }
      return {
        id: "hermes.runtime-singleton",
        title: "Hermes singleton runtime (shared config/auth, per-agent memory)",
        status: details.length === 0 ? "pass" : "fail",
        summary: details.length === 0 ? "Singleton runtime contract satisfied" : `${details.length} singleton-runtime issue(s) detected`,
        details,
        fixable: true,
      };
    },
    migrate: async (ctx, finding) => {
      const roles = rolesInService(ctx);
      const changedFiles: string[] = [];
      const details: string[] = [];
      for (const role of roles) {
        const plan = singletonPlan(ctx, role);
        if (!existsSync(plan.fleetRoot)) {
          details.push(`blocked: fleet root missing at ${plan.fleetRoot}`);
          continue;
        }
        // Seed the shared singletons from the richest existing runtime copy so a
        // first migration never lands agents on an empty config.
        for (const shared of plan.sharedSeeds) {
          if (existsSync(shared.rootPath)) continue;
          const donor = existsSync(shared.runtimePath) ? shared.runtimePath : null;
          if (!donor) continue;
          details.push(`seed fleet ${basename(shared.rootPath)} from ${donor}`);
          changedFiles.push(shared.rootPath);
          if (!ctx.dryRun) copyFileSync(donor, shared.rootPath);
        }
        const skillsRoot = join(plan.profileDir, "skills");
        const skillsStat = lstatIfPresent(skillsRoot);
        if (skillsStat && !skillsStat.isDirectory()) {
          details.push(`blocked: ${skillsRoot} needs an explicit Skillex profile migration before projection; preserve its current target and run skillex migrate --profile ${profileNameOf(role)} --project ${JSON.stringify(ctx.repoRoot)}`);
          continue;
        }
        if (!existsSync(plan.profileDir)) {
          details.push(`create profile dir: ${plan.profileDir}`);
          changedFiles.push(plan.profileDir);
          if (!ctx.dryRun) mkdirSync(plan.profileDir, { recursive: true });
        }
        for (const link of plan.links) {
          // A homed store moves first: the link state below must see where it lands.
          const homing = link.homed ? homeStore(link, role, ctx, details, changedFiles) : "unchanged";
          if (homing === "blocked") continue;
          const state = ctx.dryRun && homing === "moved"
            ? "missing" // the dry run reported the move; the real run links over the vacated path
            : linkState(link.path, link.target);
          // Person-owned targets must exist before linking or the agent starts
          // against a dangling path and silently recreates empty state. This runs
          // for a link that is ALREADY correct too: the re-hire case is correct
          // links over a fresh runtime dir, and Hermes will not create the
          // target of a link itself. It only ever creates what is absent; an
          // existing target (and everything in it) is never touched.
          if (link.ensureTargetDir && !materializeOwnedDir(link, role, ctx, details, changedFiles)) continue;
          if (!link.ensureTargetDir && link.requireTarget && !seedSoul(link, role, ctx, details, changedFiles)) continue;
          if (state === "ok") continue;
          details.push(`link ${link.path} -> ${link.target}`);
          changedFiles.push(link.path);
          if (ctx.dryRun) continue;
          if (existsSync(link.path) || isDanglingLink(link.path)) {
            const lst = lstatSync(link.path);
            if (lst.isSymbolicLink()) {
              unlinkSync(link.path);
            } else {
              // Never discard real user data: park it beside the profile.
              const parked = `${link.path}.pre-singleton`;
              renameSync(link.path, parked);
              details.push(`parked pre-existing ${link.path} at ${parked}`);
            }
          }
          ensureParent(link.path);
          symlinkSync(link.target, link.path);
        }
        if (ctx.dryRun && !existsSync(plan.profileDir)) {
          details.push(`would project global + explicit project skills into ${plan.profileDir}/skills after creating the profile`);
          changedFiles.push(join(plan.profileDir, "skills"));
        } else {
          const declaration=readRoleDeclaration(process.env.FLUME_ROLES_ROOT??resolveFlumeRoot(),role.role,role.agentId,profileNameOf(role));
          if(declaration.skills) {
            try {
              const projected=await projectRoleDeclaration(declaration,role.agentId,profileNameOf(role),{home:ctx.homeDir,fleetRoot:plan.fleetRoot,dryRun:ctx.dryRun});
              const selection=projected.selection as {project?:string}|null;
              if(selection?.project) {
                details.push(`${ctx.dryRun?"would project":"projected"} role skills selection ${selection.project} into ${plan.profileDir}/skills`);
                changedFiles.push(join(plan.profileDir,"skills"));
              }
            } catch(error) {
              details.push(`blocked: role projection for ${profileNameOf(role)} failed: ${(error as Error).message}`);
            }
          } else {
          const projection = await syncProfile(profileNameOf(role), {
            ...skillCoreOptions(ctx), hermesRoot: plan.fleetRoot, dryRun: Boolean(ctx.dryRun),
          });
          details.push(...skillDiagnostics(projection.findings).map((detail) => projection.ok ? detail : `blocked: ${detail}`));
          changedFiles.push(...(ctx.dryRun ? projection.data?.changes ?? [] : projection.data?.applied ?? []).map((change) => change.path));
          if (!projection.ok) details.push(`blocked: profile skill projection returned exit ${projection.exit}`);
          }
        }
        // Render config.yaml from base+delta and pin the identity-memory bank.
        // This deliberately does NOT symlink config.yaml (see
        // SHARED_PROFILE_ENTRIES): the renderer owns that file now.
        const profileName = profileNameOf(role);
        const explicitBank = declaredPersonalBank(ctx, role);
        if (profileConfigFindings(plan.profileDir, profileName, explicitBank).length) {
          const renderer = profileRendererPath(ctx);
          if (!renderer) {
            details.push(`blocked: profile renderer not found (expected hermes-agent-template/scripts/hermes-profile-config.py); cannot render ${plan.profileDir}/config.yaml`);
          } else {
            details.push(`render config.yaml + pin memory bank for ${profileName}`);
            changedFiles.push(join(plan.profileDir, "config.yaml"), join(plan.profileDir, "config.delta.yaml"));
            if (!ctx.dryRun) {
              const memoryPinArgs = explicitBank === undefined
                ? ["memory-pin", "--profile", profileName]
                : explicitBank === null
                  ? null
                  : ["memory-pin", "--profile", profileName, "--bank-id", explicitBank];
              if (memoryPinArgs === null) {
                details.push(role.identity.state === "invalid"
                  ? `blocked: ${relative(ctx.repoRoot, role.roleYamlPath)} ${role.identity.reason}`
                  : `blocked: named agent ${role.agentId} has no hindsight.write_bank declaration`);
                continue;
              }
              for (const args of [["init", "--profile", profileName], memoryPinArgs]) {
                const res = spawnSync("python3", [renderer, ...args], { encoding: "utf8" });
                if (res.status !== 0) {
                  details.push(`blocked: ${basename(renderer)} ${args[0]} failed for ${profileName}: ${(res.stderr || res.stdout || "").trim().split("\n").slice(-2).join(" ")}`);
                }
              }
            }
          }
        }
      }
      return {
        id: finding.id,
        title: finding.title,
        status: details.some((d) => d.startsWith("blocked:")) ? "blocked" : changedFiles.length ? (ctx.dryRun ? "skipped" : "applied") : "noop",
        // PJAN-75: the summary has to follow the status. The blocked branch was
        // missing here, so a run that stopped on a missing profile renderer
        // still reported "Singleton runtime wired" -- and that string is what
        // surfaced as the recipe's ERROR message, telling the operator the
        // exact opposite of what happened.
        summary: details.some((d) => d.startsWith("blocked:"))
          ? "Singleton-runtime wiring blocked"
          : changedFiles.length ? (ctx.dryRun ? "Planned singleton-runtime wiring" : "Singleton runtime wired") : "No changes required",
        changedFiles,
        details,
      };
    },
  },
  {
    // FLUME-134: an agent whose MEMORY.md or USER.md is over Hermes's limit (or
    // holds one entry longer than it) has every save refused, and nothing says
    // so outside its own transcript. The old scaffold shipped files like that.
    // The repair drops scaffold text only; whatever the agent wrote stays.
    id: "hermes.memory-writable",
    title: "Every agent can save to its own memory",
    audit: (ctx) => {
      const id = "hermes.memory-writable";
      const title = "Every agent can save to its own memory";
      const roles = rolesInService(ctx);
      if (!roles.length) return { id, title, status: "skip", summary: "No Hermes role in service here", details: [], fixable: false };
      const read = memoryFiles(ctx, roles, ["check"]);
      if ("error" in read) return { id, title, status: "warn", summary: "Built-in memory files could not be measured", details: [read.error], fixable: false };
      const details = read.files.filter((row) => row.state !== "ok").map((row) => `${row.profile} ${row.file}: ${row.reason}: ${row.path}`);
      return {
        id,
        title,
        status: details.length === 0 ? "pass" : "fail",
        summary: details.length === 0 ? `${read.files.length} memory file(s) accept new entries` : `${details.length} memory file(s) refuse every save`,
        details,
        fixable: true,
      };
    },
    migrate: (ctx, finding) => {
      const base = { id: finding.id, title: finding.title };
      const roles = rolesInService(ctx);
      if (!roles.length) return { ...base, status: "noop", summary: "No Hermes role in service here", changedFiles: [], details: [] };
      const read = memoryFiles(ctx, roles, ctx.dryRun ? ["repair", "--dry-run"] : ["repair"]);
      if ("error" in read) return { ...base, status: "blocked", summary: "Built-in memory files could not be repaired", changedFiles: [], details: [`blocked: ${read.error}`] };
      const changed = read.files.filter((row) => row.state === "repaired" || row.state === "would-repair");
      const stuck = read.files.filter((row) => row.state === "unwritable");
      const details = [
        ...changed.map((row) => `${ctx.dryRun ? "would repair" : "repaired"} ${row.path}${row.backup ? ` (old text kept at ${row.backup})` : ""}`),
        ...stuck.map((row) => `blocked: ${row.path}: ${row.reason}`),
        ...(stuck.length ? ["Text an agent wrote is never cut; ask that agent to shorten its long entry"] : []),
      ];
      return {
        ...base,
        status: stuck.length ? "blocked" : changed.length ? (ctx.dryRun ? "skipped" : "applied") : "noop",
        summary: stuck.length
          ? `${stuck.length} memory file(s) could not be repaired`
          : changed.length ? `${ctx.dryRun ? "Would make" : "Made"} ${changed.length} memory file(s) writable again` : "No changes required",
        changedFiles: changed.map((row) => row.path),
        details,
      };
    },
  },
  {
    // Fleet-base invariants. Every profile inherits ~/.hermes/config.yaml by
    // generation, so a defect here is a defect in EVERY agent at once — and each
    // of these has already shipped silently: no error, no log, just an agent
    // quietly missing a capability.
    id: "hermes.fleet-config",
    title: "Fleet base config carries the capabilities every agent inherits",
    // PJAN-84: host-scoped — $HOME/.hermes/fleet.env, shared by every agent.
    scope: "host",
    audit: (ctx) => {
      const roles = discoverRoles(ctx.repoRoot);
      if (!roles.length) {
        return { id: "hermes.fleet-config", title: "Fleet base config carries the capabilities every agent inherits", status: "skip", summary: "No Hermes roles present", details: [], fixable: false };
      }
      const base = join(fleetHome(ctx), "config.yaml");
      const details: string[] = [];
      let cfg: any = null;
      if (!existsSync(base)) {
        details.push(`fleet base config missing: ${base}`);
      } else {
        try {
          cfg = YAML.parse(readFileSync(base, "utf8")) ?? {};
        } catch (err) {
          details.push(`fleet base config is unparseable YAML: ${base} (${(err as Error).message})`);
        }
      }

      if (cfg) {
        // Headless gateway turns cannot prompt to unlock a browser vault. Both
        // managers silently shipped locked fleet-wide despite installed CLIs.
        const onepassword = cfg?.vault?.onepassword;
        const bitwarden = cfg?.vault?.bitwarden;
        if (onepassword?.enabled !== false) {
          if (onepassword?.ambient_auth !== true) details.push("vault.onepassword.ambient_auth must be true for headless browser vault access (or disable the manager)");
          if (!onepassword?.binary_path) details.push("vault.onepassword.binary_path is unset — PATH resolution could reach /usr/bin/op; pin the op-router binary");
          else if (onepassword.binary_path === "/usr/bin/op") details.push("vault.onepassword.binary_path must not be /usr/bin/op — pin the op-router binary instead");
          if (typeof onepassword?.display_name === "string" && /1password/i.test(onepassword.display_name)) details.push("vault.onepassword.display_name must not contain 1Password — use DeLoSecrets");
        }
        if (bitwarden?.enabled !== false) {
          const session = bitwarden?.session_file;
          let valid = false;
          if (typeof session === "string" && session.trim()) {
            const path = session === "~" ? ctx.homeDir : session.startsWith("~/") ? join(ctx.homeDir, session.slice(2)) : session;
            try {
              const st = statSync(path);
              valid = st.isFile() && (st.mode & 0o7777) === 0o600 && st.size > 0;
            } catch { /* Missing or inaccessible session. */ }
          }
          if (!valid) details.push("vault.bitwarden.session_file must name a non-empty regular file with mode 0600 — run `bw-bridge unlock` in a real terminal on big-chungus");
        }

        // TTS provider must be the REGISTRY KEY, not the product name. "voxxy"
        // is the service (swappable engines: voxcpm/vibevoice/elevenlabs); the
        // Hermes plugin registers as "vox". An unknown provider does not error —
        // Hermes falls back to a built-in (ElevenLabs when the key is set, else
        // Edge) and you simply hear the wrong voice. Regressed twice.
        const ttsProvider = cfg?.tts?.provider;
        if (ttsProvider && ttsProvider !== "vox") {
          details.push(`tts.provider is "${ttsProvider}" — must be "vox" (registry key). "voxxy" is the service name and matches no registered provider, so TTS silently falls back to a built-in.`);
        }

        // Bloodbank lifecycle hooks. These lived on 3 of 36 profiles once, so 33
        // agents emitted no events at all while appearing healthy.
        const hooks = cfg?.hooks;
        const REQUIRED_HOOKS = ["on_session_start", "on_session_end", "pre_tool_call", "post_tool_call"];
        if (!hooks || typeof hooks !== "object") {
          details.push(`no hooks: block in the fleet base — every agent publishes zero Bloodbank lifecycle events: ${base}`);
        } else {
          const missing = REQUIRED_HOOKS.filter((h) => !hooks[h]);
          if (missing.length) details.push(`fleet base hooks missing event(s): ${missing.join(", ")}`);
          // The canonical publisher is the hook-hub client, not publish.py.
          // bloodbank/services/agent-hooks/hooks.master.json names `bb-hook` as
          // Hermes' publisher (runner `{hooks_dir}/bb-hook --cli hermes --native
          // <event>`) and lists hermes/publish.py and bloodbank/publish.py as
          // LEGACY publishers that only forward to the hub. Checking for the
          // legacy path failed a correctly wired fleet and passed a stale one.
          const uncanonical = REQUIRED_HOOKS.filter((h) => hooks[h] && !hookCommands(hooks[h]).some((command) => callsCanonicalPublisher(command, h)));
          if (uncanonical.length) {
            const legacy = uncanonical.some((h) => hookCommands(hooks[h]).some((command) => /publish\.py/u.test(command)));
            details.push(`fleet base hooks do not call the canonical publisher (~/.agents/hooks/bb-hook --cli hermes --native <event>) for: ${uncanonical.join(", ")}${legacy ? " -- bloodbank/publish.py is a legacy publisher that only forwards to the hook hub" : ""}`);
          }
        }

        // Memory: the provider can be configured and still be muzzled. Tool
        // injection is gated by agent.disabled_toolsets while auto recall/retain
        // keeps running underneath, so "memory works" and "the agent can use
        // memory" are different questions.
        const provider = cfg?.memory?.provider;
        if (!provider) {
          details.push(`memory.provider is unset in the fleet base — agents get no external memory`);
        }
        const disabled: unknown = cfg?.agent?.disabled_toolsets;
        if (Array.isArray(disabled) && disabled.includes("memory")) {
          details.push(`agent.disabled_toolsets contains "memory" — memory tools are suppressed fleet-wide even though memory.provider is set (auto recall/retain still runs, which masks it)`);
        }

        // Native Plane identity (FLUME-93): every adopted employee's desk injects its OWN
        // PLANE_API_KEY, but the terminal tool scrubs every secret from child env unless the
        // name is in terminal.env_passthrough. Without it `px comment` in a PM's shell falls back
        // to the operator's key and the comment posts as Jarad, with no error anywhere
        // (tolt-pm on TOLT-151, 2026-11-19). The gateway caches this list per home for its whole
        // life, so a change here needs one hermes-gateway-restart to reach running sessions.
        const passthrough: unknown = cfg?.terminal?.env_passthrough;
        if (!Array.isArray(passthrough) || !passthrough.includes("PLANE_API_KEY")) {
          details.push(`terminal.env_passthrough lacks PLANE_API_KEY — every employee's terminal drops its own Plane key and px posts as the operator. Add it to ${base}, re-render, then hermes-gateway-restart once`);
        }

        // Startup instructions (FLUME-36). Hermes keeps the head and tail of a startup file over its
        // limit and drops the middle, with one log line. With no explicit limit a subagent always gets
        // the 20,000-character floor, whatever its model, so it works without part of the repo's rules.
        const limit = startupFileLimit(cfg);
        for (const { path, chars } of startupFiles(ctx)) {
          if (chars + 64 > limit) {
            details.push(`${path} is ${chars} characters and can lose its middle: the limit is ${limit}${limit === HERMES_STARTUP_FILE_FLOOR && !cfg?.context_file_max_chars ? " (Hermes's floor; context_file_max_chars is unset)" : ""}. Raise context_file_max_chars in ${base} and re-render, or shorten the file`);
          }
        }

        // Named profiles load their real skills/ overlay. Skill reachability
        // is checked by hermes.runtime-singleton through the public core;
        // external_dirs may intentionally be empty.
      }

      return {
        id: "hermes.fleet-config",
        title: "Fleet base config carries the capabilities every agent inherits",
        status: details.length === 0 ? "pass" : "fail",
        summary: details.length === 0 ? "Fleet base config invariants satisfied" : `${details.length} fleet-base config issue(s) detected`,
        details,
        // Deliberately not auto-fixable: these are fleet-wide values whose
        // correct setting is an operator decision, and a wrong guess would
        // change behavior for every agent simultaneously.
        fixable: false,
      };
    },
    // The audit above is `fixable: false`, so `migrate --all` never selects
    // this rule -- but naming it explicitly must still produce an answer. It
    // shipped with no migrate at all, which the registry surfaced as
    // "migrate threw: check.migrate is not a function": true, but useless.
    migrate: (ctx, finding) => ({
      id: finding.id,
      title: finding.title,
      status: "blocked",
      summary: "Fleet base config is operator-owned; pjangler will not guess fleet-wide values",
      changedFiles: [],
      details: finding.details.length
        ? [...finding.details, `Edit ${join(ctx.homeDir, ".hermes", "config.yaml")} directly, then re-run audit`]
        : [`Edit ${join(ctx.homeDir, ".hermes", "config.yaml")} directly, then re-run audit`],
    }),
  },
  {
    // Every command sent to a PM over Bloodbank -- grooming, delegation, all of
    // it -- runs as a turn on the "bloodbank" platform, and the toolsets that
    // turn gets come from platform_toolsets.bloodbank in the TARGET profile's
    // generated config. Nothing ever set the key, so for two months no PM could
    // delegate a worker: grooming worked (it needs only the Plane MCP), the
    // delegation lane was silently unable to, and the PM claimed the ticket
    // anyway. Found on FLUME-25 (2026-09-29), fixed under FLUME-26.
    //
    // Three invariants, because each fails differently and none of them errors:
    //   1. the fleet base carries the list (else the next render drops it);
    //   2. every bloodbank-routable PM's GENERATED config carries it (a desk that
    //      was never re-rendered is stale and the base check cannot see that);
    //   3. a routable non-delegating employee whose delta PINS toolsets away
    //      (x-pjangler-merge list_patches platform_toolsets.bloodbank remove) never
    //      has them in its generated config: a render of the base must never quietly
    //      widen a desk someone deliberately narrowed. An employee with no pin is
    //      not reported: on 2026-12-10, 13 unpinned specialists and directors were
    //      doing real Bloodbank work with terminal, file and delegation (marge-simpson,
    //      peter-griffin, rererere, penny, infra-specialist), and stripping them to
    //      satisfy the old blanket rule would have broken that work. Homelab:
    //      momentum beats least privilege (Jarad 2026-11-15).
    id: "hermes.bloodbank-toolsets",
    title: "Bloodbank-dispatched PM turns can delegate a worker",
    // Host-scoped: $HOME/.hermes/{config.yaml,agents-registry.yaml,profiles}.
    scope: "host",
    audit: (ctx) => {
      const title = "Bloodbank-dispatched PM turns can delegate a worker";
      const roles = discoverRoles(ctx.repoRoot);
      if (!roles.length) {
        return { id: "hermes.bloodbank-toolsets", title, status: "skip", summary: "No Hermes roles present", details: [], fixable: false };
      }
      const fleetRoot = fleetHome(ctx);
      const basePath = join(fleetRoot, "config.yaml");
      const rawBase = safeReadText(basePath);
      if (rawBase === null) {
        // hermes.fleet-config owns a missing base; reporting it twice is noise.
        return { id: "hermes.bloodbank-toolsets", title, status: "skip", summary: `fleet base config missing: ${basePath}`, details: [], fixable: false };
      }
      let base: any;
      try {
        base = YAML.parse(rawBase) ?? {};
      } catch (err) {
        return { id: "hermes.bloodbank-toolsets", title, status: "warn", summary: `fleet base config is unparseable YAML: ${basePath} (${(err as Error).message})`, details: [], fixable: false };
      }

      const listOf = (cfg: any): string[] | null => {
        const value = cfg?.platform_toolsets?.bloodbank;
        return Array.isArray(value) ? value.map(String) : null;
      };
      const details: string[] = [];

      const baseList = listOf(base);
      if (baseList === null) {
        details.push(`fleet base has no platform_toolsets.bloodbank list -- Bloodbank-dispatched turns resolve to the nonexistent hermes-bloodbank toolset (MCP tools only): no PM can delegate, read files or run commands, and nothing errors. Add [${BLOODBANK_PM_TOOLSETS.join(", ")}] (plus todo, session_search, web) to ${basePath}`);
      } else {
        const missing = BLOODBANK_PM_TOOLSETS.filter((t) => !baseList.includes(t));
        if (missing.length) {
          details.push(`fleet base platform_toolsets.bloodbank is missing ${missing.join(", ")} -- a PM on a Bloodbank turn cannot delegate a worker without them: ${basePath}`);
        }
      }
      const baseDeadline = toolDeadlineProblem(base);
      if (baseDeadline) details.push(`fleet base ${baseDeadline}: ${basePath}`);

      const registry = readRegistry(resolveAgentRegistryPath(process.env, ctx.homeDir, fleetRoot));
      for (const [agentId, raw] of Object.entries(registry ?? {})) {
        if (!agentInScope(agentId)) continue;
        const entry = (raw ?? {}) as Record<string, unknown>;
        const bloodbank = entry.bloodbank;
        // The gateway's own routing gate: a bloodbank block, and `enabled`
        // either absent (no key means enabled) or exactly true.
        if (!bloodbank || typeof bloodbank !== "object") continue;
        const gate = bloodbank as Record<string, unknown>;
        if ("enabled" in gate && gate.enabled !== true) continue;

        const profile = String(entry.profile_name || agentId);
        // Delegating roles: PMs, engineering managers and directors (Jarad 2026-11-15:
        // a director needs root tools; this is a homelab, so momentum beats least privilege).
        let isPm: boolean;
        try {
          isPm = roleDelegatesWorkers(readRoleDeclaration(process.env.FLUME_ROLES_ROOT ?? resolveFlumeRoot(), String(entry.role ?? "unknown"), agentId, profile));
        } catch (error) {
          details.push(`${agentId}: unreadable role delegation declaration: ${(error as Error).message}`);
          continue;
        }
        const generated = safeReadText(join(fleetRoot, "profiles", profile, "config.yaml"));
        let cfg: any = null;
        if (generated !== null) {
          try { cfg = YAML.parse(generated) ?? {}; } catch { cfg = null; }
        }
        if (isPm && cfg === null) {
          details.push(`${agentId}: routable PM with no readable generated config at ${join(fleetRoot, "profiles", profile, "config.yaml")}`);
          continue;
        }
        const list = listOf(cfg);
        if (isPm) {
          if (list === null) {
            details.push(`${agentId}: no platform_toolsets.bloodbank in its generated config -- its Bloodbank turns cannot delegate, read files or run commands, and nothing errors; re-render: hermes-profile-config.py render --profile ${profile}`);
          } else {
            const missing = BLOODBANK_PM_TOOLSETS.filter((t) => !list.includes(t));
            if (missing.length) details.push(`${agentId}: platform_toolsets.bloodbank is missing ${missing.join(", ")}; re-render or fix its delta: hermes-profile-config.py render --profile ${profile}`);
          }
          const deadline = toolDeadlineProblem(cfg);
          if (deadline) details.push(`${agentId}: ${deadline}; re-render: hermes-profile-config.py render --profile ${profile}`);
        } else if (list !== null) {
          const deltaPath = join(fleetRoot, "profiles", profile, "config.delta.yaml");
          let pinned: string[] = [];
          const rawDelta = safeReadText(deltaPath);
          if (rawDelta !== null) {
            try {
              const remove = (YAML.parse(rawDelta) ?? {})?.["x-pjangler-merge"]?.list_patches?.["platform_toolsets.bloodbank"]?.remove;
              if (Array.isArray(remove)) pinned = remove.map(String);
            } catch {
              details.push(`${agentId}: unparseable delta ${deltaPath}; its Bloodbank pin cannot be checked`);
            }
          }
          const widened = pinned.filter((t) => list.includes(t));
          if (widened.length) {
            details.push(`${agentId} (role ${String(entry.role ?? "unknown")}) pins ${widened.join(", ")} off its Bloodbank turns in ${deltaPath}, but its generated config still carries them; re-render: hermes-profile-config.py render --profile ${profile}`);
          }
        }
      }

      return {
        id: "hermes.bloodbank-toolsets",
        title,
        status: details.length === 0 ? "pass" : "fail",
        summary: details.length === 0 ? "Bloodbank-dispatched PM turns can delegate; pinned employees stay pinned" : `${details.length} Bloodbank toolset issue(s) detected`,
        details,
        // Fleet-wide, operator-owned values: a wrong guess would change what
        // every agent can do at once, so this reports and lets the operator edit.
        fixable: false,
      };
    },
    migrate: (ctx, finding) => ({
      id: finding.id,
      title: finding.title,
      status: "blocked",
      summary: "Bloodbank toolsets are operator-owned; pjangler will not guess what an unattended turn may do",
      changedFiles: [],
      details: [
        ...finding.details,
        `Edit ${join(fleetHome(ctx), "config.yaml")} (platform_toolsets.bloodbank), then re-render each named desk with hermes-profile-config.py render --profile <name>. Do not use render --all while legacy profiles without a config.delta.yaml exist.`,
      ],
    }),
  },
  {
    // A desk without the Bloodbank reply observer is never given a request.
    //
    // The gateway records an answer through hooks the bloodbank-platform plugin
    // registers on the routed desk's own plugin manager, and refuses a request
    // it could not record ("final_answer_capture_unavailable_before_dispatch")
    // rather than lose the reply. Enabling the plugin is not enough: each desk
    // also needs the link under <desk>/plugins. Hiring places it, but five desks
    // hired before it did had none, and every request to them was refused for a
    // month (Arnold 12 times) with nothing here saying so (FLUME-67, FLUME-109).
    //
    // This proves the link and the config, not that the running gateway loaded
    // them: Hermes reads plugins once, at start.
    id: "hermes.reply-observer",
    title: "Every desk can receive Bloodbank requests and answer them",
    // Host-scoped: $HOME/.hermes/{config.yaml,agents-registry.yaml,plugins,profiles}.
    scope: "host",
    audit: (ctx) => {
      const id = "hermes.reply-observer";
      const title = "Every desk can receive Bloodbank requests and answer them";
      if (!discoverRoles(ctx.repoRoot).length) {
        return { id, title, status: "skip", summary: "No Hermes roles present", details: [], fixable: false };
      }
      const basePath = join(fleetHome(ctx), "config.yaml");
      const rawBase = safeReadText(basePath);
      let base: any = null;
      if (rawBase !== null) { try { base = YAML.parse(rawBase) ?? {}; } catch { base = null; } }
      // hermes.fleet-config owns a missing or unparseable base; reporting it twice is noise.
      if (base === null) return { id, title, status: "skip", summary: `fleet base config missing or unparseable: ${basePath}`, details: [], fixable: false };
      const scan = scanReplyObserver(ctx, base);
      if (scan.unused) return { id, title, status: "skip", summary: scan.unused, details: [], fixable: false };
      const details = [
        ...(scan.unavailable ? [scan.unavailable] : []),
        ...scan.missing.map((desk) => `${desk.agentId}: no ${REPLY_OBSERVER_PLUGIN} link in ${join(desk.profileDir, "plugins")}, so the gateway refuses every Bloodbank request to it`),
        ...scan.problems,
      ];
      return {
        id,
        title,
        status: details.length === 0 ? "pass" : "fail",
        summary: details.length === 0 ? `The reply observer is linked in all ${scan.desks} desk(s) the gateway routes to`
          : scan.unavailable ? "The Bloodbank plugin is not installed on this host"
          : `${scan.missing.length + scan.problems.length} of ${scan.desks} desk(s) cannot receive a Bloodbank request`,
        details,
        fixable: scan.missing.length > 0,
      };
    },
    migrate: (ctx, finding) => {
      let base: any = null;
      try { base = YAML.parse(safeReadText(join(fleetHome(ctx), "config.yaml")) ?? ""); } catch { /* the audit already said so */ }
      const scan = scanReplyObserver(ctx, base);
      const changedFiles: string[] = [];
      // What sits there instead of the link belongs to somebody: named, never replaced.
      const details = [...(scan.unavailable ? [scan.unavailable] : []), ...scan.problems];
      let blocked = details.length;
      const root = resolveFlumeRoot();
      for (const desk of scan.missing) {
        const link = join(desk.profileDir, "plugins", REPLY_OBSERVER_PLUGIN);
        // The same writer a hire uses: it checks the plugin and links it under the desk's lock.
        const run = spawnSync("python3", [join(root, "scripts/specialist-observer.py"), ...(ctx.dryRun ? ["--check"] : []), "--current-config",
          "--source", join(fleetHome(ctx), "plugins", REPLY_OBSERVER_PLUGIN), "--profile", desk.profileDir,
          "--base-config", join(fleetHome(ctx), "config.yaml"),
          "--lock-source", join(root, "templates/hermes-agent/template/.scripts/lib/profile-config-lock.py")],
        { encoding: "utf8", timeout: 35_000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
        if (run.error || run.status !== 0) {
          blocked += 1;
          details.push(`${desk.agentId}: ${run.error?.message || run.stderr.trim() || "the observer could not be linked"}`);
          continue;
        }
        changedFiles.push(link);
        details.push(`${desk.agentId}: ${ctx.dryRun ? "would link" : "linked"} the reply observer`);
      }
      if (changedFiles.length) details.push(`The gateway loads plugins when it starts${ctx.dryRun ? "" : ": run hermes-gateway-restart --reason 'load the reply observer'"}`);
      return {
        id: finding.id,
        title: finding.title,
        status: blocked ? (changedFiles.length ? "partial" : "blocked") : changedFiles.length ? (ctx.dryRun ? "skipped" : "applied") : "noop",
        summary: changedFiles.length || blocked
          ? `${ctx.dryRun ? "Would link" : "Linked"} the reply observer into ${changedFiles.length} desk(s)${blocked ? `; ${blocked} need an operator` : ""}`
          : "No changes required",
        changedFiles,
        details,
      };
    },
  },
  {
    // Policy: ALL agent inference goes through api.automaticai.io -- the main
    // model, every auxiliary side task, delegated workers, fallbacks and MoA.
    // The main model and auxiliary tasks are the paths an agent actually spends
    // on; a desk pinned to kimi-coding with openrouter helpers and an enabled
    // openrouter MoA preset passed this rule for weeks because it only looked at
    // delegation. Delegated workers were the first path moved (they ran on paid
    // OpenRouter DeepSeek, ~36 min for a task that takes ~4 on Kimi), and each
    // way of getting delegation wrong fails silently:
    //   - delegation.base_url set with no api_key makes the child INHERIT THE
    //     PARENT's key, so a desk's direct provider key is sent to the gateway;
    //   - a literal ${VAR} in delegation.api_key reads plain os.environ, which
    //     never holds a desk's own key inside the multiplexed Bloodbank gateway,
    //     and stays a literal string when unset (a 401, or a wrong key);
    //   - a named provider WITHOUT key_env has no key at all.
    // So the routing lives in a named provider (providers.automaticai, key_env),
    // whose key Hermes resolves through the per-turn, per-profile secret scope.
    // The base maps that variable to the FLEET token; a member overrides one line
    // in its delta with its own token for tracking, and inherits the fleet token
    // otherwise. Only op:// references ever appear; a raw key is a failure.
    id: "hermes.gateway-routing",
    title: "All agent inference routes through the AutomaticAI gateway",
    // Host-scoped: $HOME/.hermes/{config.yaml,agents-registry.yaml,profiles}.
    scope: "host",
    audit: (ctx) => {
      // The gateway this HOST routes through (kernel/host-overlay.ts): big-chungus's values unless the host overlay
      // names its own. A broken overlay is a failing finding, never a silent fall back to another host's gateway.
      const overlay = loadHostOverlay(process.env, ctx.homeDir);
      const gw = gatewayPolicyOf(overlay);
      const title = `All agent inference routes through the ${gw.label} gateway`;
      if (overlay.status === "invalid") {
        return {
          id: "hermes.gateway-routing",
          title,
          status: "fail",
          summary: `host overlay is invalid, so the gateway this host routes through is unknown: ${overlay.path}`,
          details: overlay.errors.map((error) => `host overlay: ${error}`),
          fixable: false,
        };
      }
      const roles = discoverRoles(ctx.repoRoot);
      if (!roles.length) {
        return { id: "hermes.gateway-routing", title, status: "skip", summary: "No Hermes roles present", details: [], fixable: false };
      }
      const fleetRoot = fleetHome(ctx);
      const basePath = join(fleetRoot, "config.yaml");
      const rawBase = safeReadText(basePath);
      if (rawBase === null) {
        // hermes.fleet-config owns a missing base; reporting it twice is noise.
        return { id: "hermes.gateway-routing", title, status: "skip", summary: `fleet base config missing: ${basePath}`, details: [], fixable: false };
      }
      let base: any;
      try {
        base = YAML.parse(rawBase) ?? {};
      } catch (err) {
        return { id: "hermes.gateway-routing", title, status: "warn", summary: `fleet base config is unparseable YAML: ${basePath} (${(err as Error).message})`, details: [], fixable: false };
      }

      const details: string[] = [];
      const isOpRef = (value: unknown) => typeof value === "string" && /^op:\/\/\S+$/u.test(value);
      const blank = (value: unknown) => value === undefined || value === null || String(value).trim() === "";

      // What a config's delegation block and gateway provider must look like.
      const routingProblems = (cfg: any): string[] => {
        const problems: string[] = [];
        const provider = cfg?.providers?.[gw.provider];
        const keyEnv = provider?.key_env;
        if (!provider || typeof provider !== "object") {
          problems.push(`no providers.${gw.provider} entry`);
        } else {
          if (!isGatewayUrl(provider.api, gw) && !String(provider.api ?? "").includes(gw.host)) problems.push(`providers.${gw.provider}.api is "${provider.api ?? ""}", not the ${gw.host} gateway`);
          if (blank(keyEnv)) problems.push(`providers.${gw.provider} has no key_env, so no key reaches the gateway`);
          const configuredModels = new Set<string>(Array.isArray(provider.models) ? provider.models.map(String) : []);
          const requiredModels = new Set<string>(gw.models);
          const missingModels = gw.models.filter((model) => !configuredModels.has(model));
          // The auto family and every routing strategy (automaticai/<name>/auto[/role], client-portal AUTO-ROUTER.md
          // "Routing strategies") are virtual names the gateway resolves itself, not paid routes: `flume gateway strategy
          // use` lists them so /model and fallbacks can reach the strategy the fleet runs on.
          const extraModels = [...configuredModels].filter((model) => !requiredModels.has(model) && !isAutoFamilyName(model, gw));
          if (missingModels.length) problems.push(`providers.${gw.provider}.models omits ${missingModels.join(", ")}`);
          if (extraModels.length) problems.push(`providers.${gw.provider}.models adds uncurated route(s): ${extraModels.join(", ")}`);
          // The level for every call that resolves no effort of its own. Since Hermes fork d80415f6e5 a
          // call's own effort (by source, delegation.reasoning_effort) replaces this key, so it is only
          // the default; without it such a call gets the route's default (kimi-2.8 = max: the whole
          // budget spent thinking).
          if (blank(provider.extra_body?.reasoning_effort)) problems.push(`providers.${gw.provider}.extra_body.reasoning_effort is unset: a call that sets no effort of its own gets the route's default (kimi-2.8 defaults to max)`);
        }
        const d = cfg?.delegation ?? {};
        if (d.provider !== gw.provider) problems.push(`delegation.provider is "${d.provider ?? ""}", not "${gw.provider}": workers call a provider directly`);
        if (!isGatewayRoute(d.model, gw)) problems.push(`delegation.model is "${d.model ?? ""}", not a canonical ${gw.provider}/<account>/<model> route`);
        if (!blank(d.base_url)) problems.push(`delegation.base_url is set ("${d.base_url}"): it overrides the provider, and with no api_key the child inherits the PARENT's key`);
        if (!blank(d.api_key)) problems.push(`delegation.api_key is set: a literal or \${VAR} here reads plain os.environ, which never holds a desk's own key in the multiplexed gateway; use providers.${gw.provider}.key_env`);
        const routingModels = new Set<string>(Array.isArray(provider?.models) ? provider.models.map(String) : []);
        for (const fallback of fallbackEntries(cfg)) {
          if (!isGatewayProvider(fallback?.provider, gw) || !routingModels.has(String(fallback?.model ?? ""))) {
            problems.push(`fallback_providers entry ${fallback?.provider ?? ""}/${fallback?.model ?? ""} leaves ${gw.label}: a failed route must preserve its account and fail rather than switch providers`);
          }
        }
        const mapped = keyEnv ? cfg?.secrets?.onepassword?.env?.[String(keyEnv)] : undefined;
        if (!blank(keyEnv) && blank(mapped)) problems.push(`secrets.onepassword.env maps no ${keyEnv}, so the gateway key is never injected`);
        else if (!blank(mapped) && !isOpRef(mapped)) problems.push(`secrets.onepassword.env.${keyEnv} is not an op:// reference (a raw key must never be written to config)`);
        // Everything else an agent spends inference on: the main model, every
        // auxiliary side task (absent = "auto"), and Mixture-of-Agents presets.
        problems.push(...mainModelProblems(cfg, gw), ...auxiliaryProblems(cfg, gw), ...moaProblems(cfg, gw));
        return problems;
      };

      const baseProblems = routingProblems(base);
      for (const problem of baseProblems) details.push(`fleet base: ${problem}: ${basePath}`);

      // A member whose desk was rendered before the routing existed is stale, and
      // the base check cannot see that. One inheriting a broken base is folded.
      const scan = memberProblemDetails(fleetRoot, baseProblems, routingProblems);
      details.push(...scan.details);
      const members = scan.members;
      let onFleetKey = 0;
      const baseKeyEnv = String(base?.providers?.[gw.provider]?.key_env ?? "");
      const fleetRef = baseKeyEnv ? base?.secrets?.onepassword?.env?.[baseKeyEnv] : undefined;
      for (const cfg of scan.configs.values()) {
        const own = baseKeyEnv ? cfg?.secrets?.onepassword?.env?.[baseKeyEnv] : undefined;
        if (!blank(own) && own === fleetRef) onFleetKey += 1;
      }

      return {
        id: "hermes.gateway-routing",
        title,
        status: details.length === 0 ? "pass" : "fail",
        summary: `Main, auxiliary, delegated, fallback and MoA inference gateway audit: ${members - onFleetKey} of ${members} members carry their own token, ${onFleetKey} use the fleet token; ${details.length} routing issue(s)${details.length ? " (inspect details, including pre-existing base defects)" : ""}`,
        details,
        // Fleet-wide, operator-owned values (and tokens are minted, not guessed).
        fixable: false,
      };
    },
    migrate: (ctx, finding) => {
      const gw = gatewayPolicyOf(loadHostOverlay(process.env, ctx.homeDir));
      return {
      id: finding.id,
      title: finding.title,
      status: "blocked",
      summary: "Gateway routing is operator-owned; pjangler will not guess accounts, routes or tokens",
      changedFiles: [],
      details: [
        ...finding.details,
        `Edit ${join(fleetHome(ctx), "config.yaml")} (model, auxiliary.free_only: true and auxiliary.discovery: false so no auxiliary call walks provider discovery, any pinned auxiliary.<task> and its fallback_chain on the gateway, moa presets, providers.${gw.provider}, delegation, fallback_providers, secrets.onepassword.env), give members their own token with scripts/gateway-member-tokens.py, then re-render each named desk with hermes-profile-config.py render --profile <name> and restart the one host gateway with hermes-gateway-restart --reason 'gateway routing' (never a raw systemctl restart).`,
      ],
      };
    },
  },
  {
    // A literal op:// reference in a Hermes .env is sent to providers AS THE KEY.
    //
    // load_hermes_dotenv() runs at import time from several modules (hermes_cli/
    // main.py, cli.py, run_agent.py), and every call reloads <home>/.env with
    // override=True -- but the DeLoSecrets source is applied only once per
    // HERMES_HOME (the _APPLIED_HOMES guard). The second import therefore puts
    // the literal "op://..." string back over the resolved secret, and Kimi,
    // OpenRouter and GLM answer 401 ("API Key appears to be invalid", "Missing
    // Authentication header") with nothing pointing at the .env. Upstream fixed
    // the loader (NousResearch 303d839133, da2e571b98); the fleet's fork does not
    // carry it, and no .env should depend on the loader either way: a reference
    // belongs in secrets.onepassword.env, which resolves it in memory.
    //
    // Scans ~/.hermes/.env and every profile .env that is not the same file (a
    // profile .env is normally a symlink to the fleet one). Only variable NAMES
    // are ever reported; references are compared, never printed.
    id: "hermes.dotenv-no-op-refs",
    title: "Hermes .env files carry no literal op:// references",
    // Host-scoped: $HOME/.hermes/.env and $HOME/.hermes/profiles/*/.env.
    scope: "host",
    audit: (ctx) => {
      const title = "Hermes .env files carry no literal op:// references";
      const roles = discoverRoles(ctx.repoRoot);
      if (!roles.length) {
        return { id: "hermes.dotenv-no-op-refs", title, status: "skip", summary: "No Hermes roles present", details: [], fixable: false };
      }
      const targets = dotenvTargets(fleetHome(ctx));
      const classified = targets.map(classifyDotenv).filter((c): c is DotenvClassified => c !== null);
      const details: string[] = [];
      let fixable = false;
      let variables = 0;
      for (const c of classified) {
        const { target } = c;
        variables += c.refs.length;
        const rerender = target.profile ? `, re-render (hermes-profile-config.py render --profile ${target.profile})` : "";
        if (!c.sourceEnabled) {
          details.push(`${target.path}: ${namesOf(c.refs)} hold a literal op:// value, and secrets.onepassword.enabled is not true in ${target.configPath}, so nothing there is ever resolved -- enable it, map each variable in secrets.onepassword.env of ${target.ownerPath}${rerender}, then delete the .env lines`);
          continue;
        }
        if (c.redundant.length) {
          fixable = true;
          details.push(`${target.path}: ${namesOf(c.redundant)} already mapped to the same reference in secrets.onepassword.env of ${target.configPath} -- the .env line only overwrites the resolved secret with the literal reference; delete it (flume remediate hermes.dotenv-no-op-refs does)`);
        }
        if (c.unmapped.length) {
          details.push(`${target.path}: ${namesOf(c.unmapped)} not mapped in ${target.configPath} -- move each reference into secrets.onepassword.env of ${target.ownerPath}${rerender}, then delete the .env line`);
        }
        if (c.conflicting.length) {
          details.push(`${target.path}: ${namesOf(c.conflicting)} mapped to a DIFFERENT reference in ${target.configPath} -- decide which reference is right, set it in secrets.onepassword.env of ${target.ownerPath}${rerender}, then delete the .env line`);
        }
      }
      return {
        id: "hermes.dotenv-no-op-refs",
        title,
        status: details.length === 0 ? "pass" : "fail",
        summary: details.length === 0
          ? `No Hermes .env carries a literal op:// value (${targets.length} file(s) scanned)`
          : `${variables} literal op:// value(s) in ${classified.length} .env file(s): every import after the first re-applies them over the resolved secrets, and the literal reference is sent as the key`,
        details,
        // Only the redundant lines (mapped to the identical reference, with the
        // DeLoSecrets source on) are corrected automatically: deleting them loses
        // nothing. Moving a reference into config, or choosing between two, is
        // an operator decision.
        fixable,
      };
    },
    migrate: (ctx, finding) => {
      const changedFiles: string[] = [];
      const details: string[] = [];
      if (finding.status === "skip") {
        return { id: finding.id, title: finding.title, status: "noop", summary: finding.summary, changedFiles, details };
      }
      let blocked = false;
      for (const c of dotenvTargets(fleetHome(ctx)).map(classifyDotenv)) {
        if (c === null) continue;
        const deletable = c.sourceEnabled ? c.redundant : [];
        const kept = c.refs.filter((ref) => !deletable.includes(ref));
        if (kept.length) {
          blocked = true;
          details.push(`blocked: ${c.target.path}: ${namesOf(kept)} need an operator to map them in secrets.onepassword.env of ${c.target.ownerPath} (the source must be enabled) before the .env line can go`);
        }
        if (!deletable.length) continue;
        if (!ctx.dryRun) {
          // Re-read at write time: other writers edit this file, and a line
          // index from the audit pass must not delete someone else's line.
          const text = readFileSync(c.target.realPath, "utf8");
          const wanted = new Set(deletable.map((ref) => `${ref.name}\u0000${ref.ref}`));
          const drop = new Set(dotenvOpRefs(text).filter((ref) => wanted.has(`${ref.name}\u0000${ref.ref}`)).map((ref) => ref.line));
          if (!drop.size) continue;
          const next = text.split("\n").filter((_, index) => !drop.has(index)).join("\n");
          const mode = lstatSync(c.target.realPath).mode & 0o777;
          const tmp = join(dirname(c.target.realPath), `.${basename(c.target.realPath)}.flume-${process.pid}.tmp`);
          writeFileSync(tmp, next, { mode });
          chmodSync(tmp, mode);
          renameSync(tmp, c.target.realPath);
        }
        details.push(`${ctx.dryRun ? "would delete" : "deleted"} ${namesOf(deletable)} from ${c.target.path} (mapped to the same reference in ${c.target.configPath})`);
        changedFiles.push(c.target.realPath);
      }
      return {
        id: finding.id,
        title: finding.title,
        status: changedFiles.length ? (ctx.dryRun ? "skipped" : blocked ? "partial" : "applied") : blocked ? "blocked" : "noop",
        summary: changedFiles.length
          ? `${ctx.dryRun ? "Would remove" : "Removed"} redundant op:// lines from ${changedFiles.length} .env file(s)${blocked ? "; the rest need an operator" : ""}`
          : blocked ? "Every remaining op:// line needs an operator to map it first" : "No changes required",
        changedFiles,
        details,
      };
    },
  },
  {
    // A wake word must not rotate the session. On every wake -- a false trigger
    // included -- Hermes calls new_session(silent=True) unless
    // wake_word.start_new_session is false (stock default true). new_session
    // resets the model to model.default and does not clear the pending
    // "[Note: model was just switched ...]" message, so a /model switch to a
    // gateway route was silently reverted to the direct default while the next
    // turn still claimed the switched model. Reproduced 2026-09-30.
    //
    // The fleet base is also the interactive default profile's config
    // (HERMES_HOME=~/.hermes), which is where the voice CLI runs; a member can
    // enable its own wake word in its delta, so generated desks are checked too.
    id: "hermes.wake-word-session",
    title: "A wake word never silently rotates the session",
    // Host-scoped: $HOME/.hermes/{config.yaml,agents-registry.yaml,profiles}.
    scope: "host",
    audit: (ctx) => {
      const title = "A wake word never silently rotates the session";
      const roles = discoverRoles(ctx.repoRoot);
      if (!roles.length) {
        return { id: "hermes.wake-word-session", title, status: "skip", summary: "No Hermes roles present", details: [], fixable: false };
      }
      const fleetRoot = fleetHome(ctx);
      const basePath = join(fleetRoot, "config.yaml");
      const rawBase = safeReadText(basePath);
      if (rawBase === null) {
        // hermes.fleet-config owns a missing base; reporting it twice is noise.
        return { id: "hermes.wake-word-session", title, status: "skip", summary: `fleet base config missing: ${basePath}`, details: [], fixable: false };
      }
      let base: any;
      try {
        base = YAML.parse(rawBase) ?? {};
      } catch (err) {
        return { id: "hermes.wake-word-session", title, status: "warn", summary: `fleet base config is unparseable YAML: ${basePath} (${(err as Error).message})`, details: [], fixable: false };
      }
      const check = (cfg: any): string[] => {
        const problem = wakeWordProblem(cfg);
        return problem ? [problem] : [];
      };
      const baseProblems = check(base);
      const details = baseProblems.map((problem) => `fleet base: ${problem}: ${basePath}`);
      details.push(...memberProblemDetails(fleetRoot, baseProblems, check).details);
      return {
        id: "hermes.wake-word-session",
        title,
        status: details.length === 0 ? "pass" : "fail",
        summary: details.length === 0 ? "No enabled wake word starts a new session" : `${details.length} wake-word session issue(s) detected`,
        details,
        // Operator-owned config: the fix is one line, but it is theirs to write.
        fixable: false,
      };
    },
    migrate: (ctx, finding) => ({
      id: finding.id,
      title: finding.title,
      status: "blocked",
      summary: "Wake-word behavior is operator-owned; pjangler will not edit the fleet base",
      changedFiles: [],
      details: [
        ...finding.details,
        `Set wake_word.start_new_session: false in ${join(fleetHome(ctx), "config.yaml")} (or in the member's config.delta.yaml), then re-render each named desk with hermes-profile-config.py render --profile <name>.`,
      ],
    }),
  },
  {
    // The Skillex desk auto-resync must stay installed, firing and clean.
    //
    // A Skillex receipt records the all-skills commit it was written against,
    // so every catalog commit leaves each Skillex-only desk "sync pending" and
    // turns hermes.runtime-singleton red. A systemd path unit on the catalog's
    // HEAD plus the 15-minute `skillex-hermes-resync` Candybar strict-sync the desks within
    // seconds, and nothing else notices when that automation is uninstalled,
    // stopped, tripped (a failed path unit stops watching the catalog), starved
    // of completed runs, or refusing a desk: the desks just stay pending.
    //
    // Reads only. The units come from `systemctl --user show`, the last run from
    // $XDG_STATE_HOME/skillex/hermes-resync.last.json (schema 1, replaced
    // atomically by every real run; skillex docs/implementation/
    // hermes-skillex-resync.md). Passes quietly when no Skillex-only desk exists.
    id: "hermes.skillex-resync",
    title: "Skillex-only desks resync themselves after a catalog commit",
    // Host-scoped: the user systemd manager, $HOME/.hermes/profiles/*, $XDG_STATE_HOME/skillex.
    scope: "host",
    audit: async (ctx) => {
      const id = "hermes.skillex-resync";
      const title = "Skillex-only desks resync themselves after a catalog commit";
      const roles = discoverRoles(ctx.repoRoot);
      if (!roles.length) {
        return { id, title, status: "skip", summary: "No Hermes roles present", details: [], fixable: false };
      }
      const profilesRoot = join(fleetHome(ctx), "profiles");
      const strict = skillexOnlyDesks(profilesRoot);
      if (strict.error) {
        return { id, title, status: "warn", summary: `profiles directory unreadable: ${profilesRoot} (${strict.error})`, details: [], fixable: false };
      }
      if (strict.desks.length === 0) {
        return { id, title, status: "pass", summary: "No Skillex-only desk exists, so there is nothing to resync", details: [], fixable: false };
      }
      const desks = `${strict.desks.length} Skillex-only desk(s)`;
      const failures: string[] = [];
      const unassessed: string[] = [];
      const aspects: string[] = [];

      // 1. The units: installed, enabled and active. A failed one is none of those.
      const readings = RESYNC_UNITS.map((unit) => readResyncUnit(unit, ctxPlatform(ctx)));
      for (const reading of readings) {
        if (reading.problems.length) failures.push(`${reading.unit} ${reading.problems.join(" and ")}`);
        if (reading.unobservable) unassessed.push(reading.unobservable);
      }
      const unhealthy = readings.filter((reading) => reading.problems.length).map((reading) => reading.unit);
      if (unhealthy.length) {
        aspects.push(`${unhealthy.join(" and ")} must be installed, enabled and active (run ${RESYNC_INSTALL})`);
        failures.push(`${RESYNC_INSTALL} links the path unit, enables it and starts a run; it is idempotent and resets a failed unit, and ${RESYNC_STATUS} shows the unit and the last run`);
      }
      // The schedule: a Candybar manifest registered and enabled (the .timer is retired).
      const candybar = await readResyncCandybar(ctxPlatform(ctx));
      if (candybar.problems.length) {
        failures.push(...candybar.problems.map((problem) => `${problem}; commit its manifest (33GOD/candybar deploy/migration/ledger.yaml) and read back GET /candybars`));
        aspects.push(`candybar ${RESYNC_CANDYBAR} must be registered and enabled (it is the 15-minute clock)`);
      }
      if (candybar.unobservable) unassessed.push(candybar.unobservable);

      // 2. The last run: recorded, recent and clean.
      const recordPath = resyncRecordPath(ctx);
      const record = readResyncRecord(recordPath);
      let last = "";
      if (record.kind === "missing") {
        aspects.push("no resync run is recorded");
        failures.push(`${recordPath}: no resync run is recorded, so no desk has ever been synced automatically; ${RESYNC_INSTALL} installs the units and starts a run, and ${RESYNC_RUN} runs one now`);
      } else if (record.kind === "unreadable") {
        aspects.push("the last-run record is unreadable");
        failures.push(`${recordPath}: the last-run record is unreadable (${record.reason}); ${RESYNC_RUN} writes a fresh one`);
      } else if (record.data.schema !== 1) {
        // A record this rule cannot read proves nothing either way.
        unassessed.push(`${recordPath}: schema ${JSON.stringify(record.data.schema ?? null)} is not the one this rule reads (1); the rule has to follow the resync contract`);
      } else {
        const data = record.data;
        const status = typeof data.status === "string" ? data.status : "";
        const finished = typeof data.finished_at === "string" ? Date.parse(data.finished_at) : Number.NaN;
        if (Number.isNaN(finished)) {
          aspects.push("the last-run record has no valid finish time");
          failures.push(`${recordPath}: finished_at is missing or not a timestamp; ${RESYNC_RUN} writes a fresh record`);
        } else {
          const age = Math.max(0, Date.now() - finished);
          last = `${status || "unknown"} ${resyncAge(age)} ago`;
          if (age > RESYNC_STALE_MS) {
            aspects.push(`the last run finished ${resyncAge(age)} ago (limit ${resyncAge(RESYNC_STALE_MS)})`);
            failures.push(`${recordPath}: the last run finished ${String(data.finished_at)} (${resyncAge(age)} ago), over the ${resyncAge(RESYNC_STALE_MS)} limit; the Candybar is not firing or no run completes (a run that finds a peer holding ~/.hermes/.skillex-resync.lock records nothing), so read ${RESYNC_JOURNAL}, and ${RESYNC_RUN} runs one now`);
          }
        }
        // ok and partial (a desk was busy; the next run retries it) are clean.
        const unconverged = resyncDeskProblems(data, recordPath);
        if (unconverged.count) {
          aspects.push(`the last run could not converge ${unconverged.count} desk(s)`);
          failures.push(...unconverged.lines);
        }
        if (status !== "ok" && status !== "partial" && !(status === "attention" && unconverged.count)) {
          aspects.push(`the last run ended ${status || "without a status"}`);
          failures.push(`${recordPath}: the last run ended ${status || "without a status"} (exit ${String(data.exit ?? "unknown")})${typeof data.message === "string" && data.message ? `: ${data.message}` : ""}; read ${RESYNC_JOURNAL}`);
        }
      }

      const verdict: RuleStatus = failures.length ? "fail" : unassessed.length ? "warn" : "pass";
      return {
        id,
        title,
        status: verdict,
        summary: verdict === "fail"
          ? `${desks} are not kept in sync automatically: ${aspects.join("; ")}`
          : verdict === "warn"
            ? `${desks}: the auto-resync could not be fully assessed (${unassessed.length} observation(s) unavailable)`
            : `${desks} resync automatically (path unit active, candybar ${RESYNC_CANDYBAR} enabled, last run ${last})`,
        details: [...failures, ...unassessed],
        // Host install state: the operator runs the installer or the cutover.
        fixable: false,
      };
    },
    migrate: (_ctx, finding) => {
      if (finding.status === "pass" || finding.status === "skip") {
        return { id: finding.id, title: finding.title, status: "noop", summary: finding.summary, changedFiles: [], details: [] };
      }
      return {
        id: finding.id,
        title: finding.title,
        status: "blocked",
        summary: "The Skillex desk auto-resync is host install state; flume will not install units, start services or touch a desk for it",
        changedFiles: [],
        details: [
          ...finding.details,
          `Nothing here is mechanical: install or repair the units with ${RESYNC_INSTALL}; a desk the resync refuses needs its cutover (preview, then --apply), never a hand edit.`,
        ],
      };
    },
  },
  {
    // A delta that sets a LIST-valued key REPLACES the base list. YAML
    // deep-merge has no union semantics for arrays, so one redundant line in a
    // delta silently strips every base entry it did not repeat -- and the
    // redundant line is the common case, because the obvious way to "add a
    // plugin" is to write the one you want.
    //
    // Observed 2026-09-16: a profile delta carrying `plugins.enabled:
    // [tts/vox]` -- an entry the fleet base ALREADY had -- dropped the other 16
    // fleet plugins, including telegram-platform (the agent's own chat channel)
    // and openai-codex (the live provider). The agent had been half-provisioned
    // for two months with no error anywhere; its gateway simply never
    // connected. Six profiles carried the same shape.
    //
    // Same failure mode as hermes.fleet-config: no error, no log, just a
    // capability quietly missing.
    id: "hermes.delta-list-override",
    title: "Profile deltas extend fleet base lists instead of replacing them",
    // PJAN-84: host-scoped -- $HOME/.hermes/profiles, shared across every repo.
    scope: "host",
    audit: (ctx) => {
      const title = "Profile deltas extend fleet base lists instead of replacing them";
      const roles = discoverRoles(ctx.repoRoot);
      if (!roles.length) {
        return { id: "hermes.delta-list-override", title, status: "skip", summary: "No Hermes roles present", details: [], fixable: false };
      }
      const fleetRoot = fleetHome(ctx);
      const basePath = join(fleetRoot, "config.yaml");
      if (!existsSync(basePath)) {
        return { id: "hermes.delta-list-override", title, status: "skip", summary: `fleet base config missing: ${basePath}`, details: [], fixable: false };
      }
      let base: unknown;
      try {
        base = YAML.parse(readFileSync(basePath, "utf8")) ?? {};
      } catch (err) {
        return { id: "hermes.delta-list-override", title, status: "warn", summary: `fleet base config is unparseable YAML: ${basePath} (${(err as Error).message})`, details: [], fixable: false };
      }

      const profilesRoot = join(fleetRoot, "profiles");
      if (!existsSync(profilesRoot)) {
        return { id: "hermes.delta-list-override", title, status: "skip", summary: "No Hermes profiles present", details: [], fixable: false };
      }

      const details: string[] = [];
      let profileDirs: string[] = [];
      try {
        profileDirs = readdirSync(profilesRoot, { withFileTypes: true })
          // withFileTypes uses lstat semantics, so isDirectory() is FALSE for a
          // symlinked profile dir. Filtering on it alone silently skipped three
          // legacy profiles that symlink into repo-local runtime -- each one
          // carrying exactly the defect this rule exists to find. The symlink
          // topology is hermes.runtime-singleton's business; the capability loss
          // inside it is still real, so it must be reported here too. The
          // existsSync below (which does follow links) is what confirms a real
          // profile, so a plain file named like one is still excluded.
          .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
          .map((entry) => entry.name)
          .sort();
      } catch {
        return { id: "hermes.delta-list-override", title, status: "warn", summary: `profiles directory unreadable: ${profilesRoot}`, details: [], fixable: false };
      }

      for (const name of profileDirs) {
        // No delta means the profile is not under base+delta inheritance at
        // all; hermes.runtime-singleton owns that, and flagging it here would
        // report the same defect twice under two rule ids.
        const deltaPath = join(profilesRoot, name, "config.delta.yaml");
        if (!existsSync(deltaPath)) continue;
        let delta: unknown;
        try {
          delta = YAML.parse(readFileSync(deltaPath, "utf8")) ?? {};
        } catch (err) {
          details.push(`${name}: config.delta.yaml is unparseable YAML (${(err as Error).message})`);
          continue;
        }
        // Both lists are elided the same way: an entry can be an object, so an
        // uncapped join puts a whole provider record inline and buries the
        // sentence that says what to do about it.
        const elide = (entries: string[], keep: number) =>
          entries.slice(0, keep).join(", ") + (entries.length > keep ? `, +${entries.length - keep} more` : "");
        // A Skillex-only desk replaces the fleet discovery roots with [] on
        // purpose: its whole skill set is the Skillex projection in skills/.
        // The exemption needs BOTH the regular-file marker and exactly [], so
        // an accidental override on any other desk is still reported, and a
        // strict desk whose delta lost the pin is reported the other way round.
        const marker = skillexOnlyMarker(join(profilesRoot, name));
        const strictPinned = marker === "regular" && deltaPinsNoExternalSkillDirs(delta);
        if (marker === "invalid") {
          details.push(`${name}: .skillex-only must be a regular file (Skillex-only policy marker); ${skillexCutoverHint(name)}`);
        } else if (marker === "regular" && !strictPinned) {
          details.push(`${name}: Skillex-only desk (.skillex-only) but config.delta.yaml does not pin skills.external_dirs: [] -- external roots leak unselected skills into discovery; ${skillexCutoverHint(name)}`);
        }
        for (const override of listOverrides(base, delta)) {
          // A declared desk-gateway chain is an explicit replacement, not a shared-process chain.
          if (override.path === "fallback_providers" && isPlainObject(delta) && delta["x-flume-fallback-override"] === "desk-gateway") continue;
          if (override.path === "skills.external_dirs" && strictPinned) continue;
          if (override.path === "skills.external_dirs" && deltaPinsNoExternalSkillDirs(delta)) {
            details.push(`${name}: skills.external_dirs: [] without a .skillex-only marker -- a half-finished Skillex-only cutover; do not delete the key, finish it: ${skillexCutoverHint(name)}`);
            continue;
          }
          const shown = elide(override.lost, 4);
          // A delta that adds nothing is pure redundancy: deleting the key
          // restores inheritance outright. One that adds entries states a real
          // intent, so the base entries have to be merged back by hand -- the
          // operator may have meant to drop some of them.
          const remedy = override.adds.length
            ? `delta also adds ${elide(override.adds, 3)} -- merge the base entries back in, or confirm you meant to drop them`
            : `delta adds nothing new, so removing "${override.path}" from the delta restores inheritance`;
          details.push(`${name}: ${override.path} drops ${override.lost.length} fleet entr${override.lost.length === 1 ? "y" : "ies"} (${shown}) -- ${remedy}`);
        }
      }

      return {
        id: "hermes.delta-list-override",
        title,
        status: details.length === 0 ? "pass" : "fail",
        summary: details.length === 0
          ? "No profile delta replaces a fleet base list"
          : `${details.length} profile delta list override(s) detected`,
        details,
        // Not auto-fixable. Even a pure-subset delta may be a deliberate
        // restriction, and the alternative reading -- that the operator wanted
        // to ADD one entry -- produces the opposite edit. Both change what a
        // running agent can do, so pjangler reports and lets the operator pick.
        fixable: false,
      };
    },
    migrate: (ctx, finding) => ({
      id: finding.id,
      title: finding.title,
      status: "blocked",
      summary: "Profile deltas are operator-owned; pjangler will not guess which entries were meant to be dropped",
      changedFiles: [],
      details: [
        ...finding.details,
        `Edit the named config.delta.yaml under ${join(fleetHome(ctx), "profiles")}, then re-render with hermes-profile-config.py render --profile <name>`,
      ],
    }),
  },
  {
    id: "hermes.profile-wiring",
    title: "Launcher + systemd HERMES_HOME points at the named profile",
    // PJAN-84: host-scoped — $HOME/.hermes/profiles and the launcher's HERMES_HOME.
    scope: "host",
    audit: (ctx) => {
      const roles = rolesInService(ctx);
      if (!roles.length) {
        return { id: "hermes.profile-wiring", title: "Launcher + systemd HERMES_HOME points at the named profile", status: "skip", summary: "No Hermes role in service here", details: [], fixable: false };
      }
      const details: string[] = [];
      for (const role of roles) {
        const plan = singletonPlan(ctx, role);
        const launcher = join(role.roleDir, "hermes");
        const text = safeReadText(launcher);
        if (text === null) {
          details.push(`launcher missing: ${relative(ctx.repoRoot, launcher)}`);
        } else {
          // Match the ASSIGNMENT, not one known-bad spelling of it. Earlier
          // revisions only tested for `HERMES_HOME="$RUNTIME_HOME"`, so every
          // launcher still carrying the older `HERMES_HOME="$ROLE_DIR/runtime"`
          // form — which is what the fleet template emitted — passed this audit
          // while running split-brain against its own systemd unit.
          const assigned = /^HERMES_HOME=(.*)$/m.exec(text)?.[1]?.trim();
          if (assigned !== undefined && !isProfileHomeExpr(assigned)) {
            details.push(`launcher sets HERMES_HOME=${assigned} instead of the named profile dir (disables shared auth + profile identity): ${relative(ctx.repoRoot, launcher)}`);
          }
          if (/HERMES_OAUTH_FILE/.test(text)) {
            details.push(`launcher exports HERMES_OAUTH_FILE, which Hermes does not implement (dead config): ${relative(ctx.repoRoot, launcher)}`);
          }
        }
        for (const unit of profileUnits(role)) {
          const unitPath = join(ctx.homeDir, ".config", "systemd", "user", unit);
          const unitText = safeReadText(unitPath);
          if (unitText === null) continue;
          const current = /^Environment=HERMES_HOME=(.*)$/m.exec(unitText)?.[1]?.trim();
          if (current && current !== plan.profileDir) {
            details.push(`${unit} HERMES_HOME=${current} (expected ${plan.profileDir})`);
          }
          if (/^Environment=HERMES_OAUTH_FILE=/m.test(unitText)) {
            details.push(`${unit} sets HERMES_OAUTH_FILE (dead config)`);
          }
        }
      }
      return {
        id: "hermes.profile-wiring",
        title: "Launcher + systemd HERMES_HOME points at the named profile",
        status: details.length === 0 ? "pass" : "fail",
        summary: details.length === 0 ? "HERMES_HOME wiring is in parity" : `${details.length} HERMES_HOME wiring issue(s) detected`,
        details,
        fixable: true,
      };
    },
    migrate: (ctx, finding) => {
      const roles = rolesInService(ctx);
      const changedFiles: string[] = [];
      const details: string[] = [];
      let unitsTouched = false;
      for (const role of roles) {
        const plan = singletonPlan(ctx, role);
        const launcher = join(role.roleDir, "hermes");
        const text = safeReadText(launcher);
        if (text !== null) {
          const before = /^HERMES_HOME=(.*)$/m.exec(text)?.[1]?.trim();
          const rewritten = rewriteLauncher(text, role.profileName || role.agentId);
          if (rewritten !== text) {
            // Say which change actually happened — the previous single message
            // claimed a HERMES_HOME rewrite even when only the dead
            // HERMES_OAUTH_FILE export was stripped.
            const rel = relative(ctx.repoRoot, launcher);
            if (before !== undefined && !isProfileHomeExpr(before)) {
              details.push(`rewrite launcher HERMES_HOME ${before} -> ${plan.profileDir}: ${rel}`);
            }
            if (/HERMES_OAUTH_FILE/.test(text)) {
              details.push(`strip dead HERMES_OAUTH_FILE export: ${rel}`);
            }
            writeIfDifferent(launcher, rewritten, ctx.dryRun, changedFiles, 0o755);
          }
        }
        for (const unit of profileUnits(role)) {
          const unitPath = join(ctx.homeDir, ".config", "systemd", "user", unit);
          const unitText = safeReadText(unitPath);
          if (unitText === null) continue;
          let next = unitText.replace(/^Environment=HERMES_HOME=.*$/m, `Environment=HERMES_HOME=${plan.profileDir}`);
          next = next.replace(/^Environment=HERMES_OAUTH_FILE=.*\n/m, "");
          if (next !== unitText) {
            details.push(`repoint ${unit} HERMES_HOME -> ${plan.profileDir}`);
            writeIfDifferent(unitPath, next, ctx.dryRun, changedFiles);
            unitsTouched = true;
          }
        }
      }
      if (unitsTouched && !ctx.dryRun && !isLaunchdHost(ctxPlatform(ctx))) {
        systemctlUser(["daemon-reload"]);
        details.push("systemctl --user daemon-reload (units pick up the new HERMES_HOME when they next start)");
      }
      return {
        id: finding.id,
        title: finding.title,
        status: changedFiles.length ? (ctx.dryRun ? "skipped" : "applied") : "noop",
        summary: changedFiles.length ? (ctx.dryRun ? "Planned HERMES_HOME rewiring" : "HERMES_HOME rewired to named profiles") : "No changes required",
        changedFiles,
        details,
      };
    },
  },
  {
    id: "hermes.registry-parity",
    title: "Fleet registry matches .project.json (no duplicate or stale agents)",
    // PJAN-84: host-scoped — $HOME/.hermes/agents-registry.yaml.
    scope: "host",
    audit: (ctx) => {
      const roles = discoverRoles(ctx.repoRoot);
      const details: string[] = [];
      let malformedRoleGate = false;
      const undecided = new Set<string>();
      const registryPath = resolveAgentRegistryPath(process.env, ctx.homeDir);
      const registry = readRegistry(registryPath);
      if (!registry) {
        if (!roles.length && declaredAgentIds(ctx.repoRoot).length === 0) {
          return { id: "hermes.registry-parity", title: "Fleet registry matches .project.json (no duplicate or stale agents)", status: "skip", summary: "No Hermes roles or declared agents present", details: [], fixable: false };
        }
        return { id: "hermes.registry-parity", title: "Fleet registry matches .project.json (no duplicate or stale agents)", status: "warn", summary: `registry unreadable at ${registryPath}`, details: [], fixable: false };
      }
      // role.yaml is the identity SSOT. discoverRoles() only walks this repo's
      // own agents/hermes/*, so nested submodule agents are correctly excluded --
      // a naive role_dir.startsWith(repoRoot) would swallow them and propose
      // deleting perfectly good sibling agents.
      const canonical = new Set(roles.map((role) => role.agentId).filter(Boolean));
      const owned = ownedRegistryEntries(registry, ctx.repoRoot);
      const unprovisioned = unprovisionedRoleAgents(registry, ctx.repoRoot, canonical);
      if (unprovisioned.length) {
        return {
          id: "hermes.registry-parity",
          title: "Fleet registry matches .project.json (no duplicate or stale agents)",
          status: "fail",
          summary: `${unprovisioned.length} unprovisioned Hermes role blocker(s) detected`,
          details: unprovisioned.map(({ agentId, roleDir, sources }) =>
            `agent "${agentId}" (${sources.join(" + ")}) has no role.yaml${roleDir ? ` at ${roleDir}` : ""}; provision or restore the role, do not delete its registry/declaration`
          ),
          fixable: false,
        };
      }
      if (canonical.size === 0) {
        return { id: "hermes.registry-parity", title: "Fleet registry matches .project.json (no duplicate or stale agents)", status: "skip", summary: "No Hermes roles, declarations, or registry entries present", details: [], fixable: false };
      }
      // With at least one provisioned role, stale sibling identities can be
      // compared safely against role.yaml. The empty-role case returned above
      // as a truthful non-fixable blocker and never enters destructive repair.
      for (const [agentId, entry] of owned) {
        const roleDir = String((entry as Record<string, unknown>)?.role_dir ?? "");
        if (!canonical.has(agentId)) {
          details.push(`stale/duplicate registry agent "${agentId}" for ${roleDir} (role.yaml declares ${[...canonical].join(", ")})`);
        }
      }
      for (const extra of declaredAgentIds(ctx.repoRoot).filter((id) => !canonical.has(id))) {
        details.push(`.project.json declares agent "${extra}" that no role.yaml claims`);
      }
      for (const role of roles) {
        const expectedBloodbankEnabled = roleBloodbankEnabled(role);
        if (expectedBloodbankEnabled === null) {
          details.push(`${relative(ctx.repoRoot, role.roleYamlPath)} bloodbank.enabled must be the strict YAML boolean true or false`);
          malformedRoleGate = true;
        }
        if (role.identity.state === "invalid") {
          details.push(`${relative(ctx.repoRoot, role.roleYamlPath)} ${role.identity.reason}`);
          malformedRoleGate = true;
        }
        const entry = registry[role.agentId] as Record<string, unknown> | undefined;
        if (!entry) {
          details.push(`registry is missing an entry for ${role.agentId}`);
          continue;
        }
        const retired = isRetiredRow(entry);
        details.push(...registryRoleDrift(role, entry));
        if (role.purpose && entry.purpose !== role.purpose) details.push(`registry purpose for ${role.agentId} differs from role.yaml`);
        const entryRoleDir = String(entry.role_dir ?? "");
        if (entryRoleDir && realOrSelf(entryRoleDir) !== realOrSelf(role.roleDir)) {
          details.push(`registry role_dir for ${role.agentId} is ${entryRoleDir} (expected ${role.roleDir})`);
        }
        const bin = String((entry.hermes as Record<string, unknown> | undefined)?.bin ?? "");
        if (bin && !existsSync(bin)) {
          details.push(`registry hermes.bin for ${role.agentId} does not exist: ${bin}`);
        }
        // Fleet-bloodbank standard: one shared gateway owns command ingress.
        // Every agent entry advertises fleet routing; none carries the retired
        // per-agent consumer/checkpoint contract in the registry or on disk.
        const bloodbank = (entry.bloodbank ?? {}) as Record<string, unknown>;
        // No key means enabled, on both sides: an absent registry flag and an
        // absent role flag are each `true`, so only an effective disagreement
        // (or a present non-boolean) is drift.
        const registryEnabled = registryBloodbankEnabled(bloodbank);
        if (registryEnabled === null) {
          details.push(`registry entry for ${role.agentId} bloodbank.enabled must be a strict boolean when present`);
        } else if (retired) {
          for (const line of retiredGateDrift(role, entry)) { details.push(line); undecided.add(line); }
        } else if (expectedBloodbankEnabled !== null && registryEnabled !== expectedBloodbankEnabled) {
          details.push(`registry entry for ${role.agentId} bloodbank.enabled must match role value ${expectedBloodbankEnabled} (an absent key means true)`);
        }
        if (bloodbank.gateway_scope !== "fleet" || bloodbank.target_agent_id !== role.agentId) {
          details.push(`registry entry for ${role.agentId} must advertise bloodbank { gateway_scope: fleet, target_agent_id: ${role.agentId} }`);
        }
        details.push(...registryIdentityDrift(role, entry));
        if (!retired) details.push(...registryPlaneIdentityDrift(role, entry));
        const systemd = (entry.systemd ?? {}) as Record<string, unknown>;
        for (const key of LEGACY_SYSTEMD_KEYS) {
          if (systemd[key] !== undefined) {
            details.push(key === "gateway_unit"
              ? `registry entry for ${role.agentId} carries retired systemd.gateway_unit; one host gateway (${HOST_GATEWAY_UNIT}) serves every profile and an agent has no unit of its own`
              : `registry entry for ${role.agentId} carries retired systemd.${key}; the fleet-shared Bloodbank gateway owns command ingress`);
          }
        }
        const legacyUnit = legacyConsumerUnitPath(ctx.homeDir, role.agentId);
        if (existsSync(legacyUnit)) {
          details.push(`retired per-agent consumer unit still on disk: ${legacyUnit}`);
        }
      }
      // Registry projection for the ticket lifecycle (workforce/registry-lifecycle.ts): EVERY row's
      // company_identity and gateway_consumer, whichever repository runs this host-scoped rule. A portable
      // specialist has no repository of its own, and the n8n Fleet node reads the whole registry.
      details.push(...registryLifecycleDrift(registry, fleetHome(ctx)));
      return {
        id: "hermes.registry-parity",
        title: "Fleet registry matches .project.json (no duplicate or stale agents)",
        status: details.length === 0 ? "pass" : "fail",
        summary: details.length === 0 ? "Fleet registry is in parity" : `${details.length} registry parity issue(s) detected`,
        details,
        // A held lifecycle key (unreadable or missing source) is reported but no remediation can resolve it:
        // if that is all that is left, the finding is not fixable, so audit and remediate converge. The same goes for
        // a retired row whose role.yaml disagrees: switching the row back on is not a repair.
        fixable: !malformedRoleGate && details.some((detail) => !isHeldDrift(detail) && !undecided.has(detail)),
      };
    },
    migrate: async (ctx, finding) => {
      const changedFiles: string[] = [];
      const details: string[] = [];
      const registryPath = resolveAgentRegistryPath(process.env, ctx.homeDir);
      let raw = safeReadText(registryPath);
      if (raw === null) {
        return { id: finding.id, title: finding.title, status: "blocked", summary: `registry unreadable at ${registryPath}`, changedFiles, details };
      }
      const roles = discoverRoles(ctx.repoRoot);
      const invalidIdentities = roles.filter((role) => role.identity.state === "invalid");
      if (invalidIdentities.length > 0) {
        return {
          id: finding.id,
          title: finding.title,
          status: "blocked",
          summary: "Registry parity is blocked by a malformed role identity",
          changedFiles,
          details: invalidIdentities.map((role) =>
            `${relative(ctx.repoRoot, role.roleYamlPath)} ${role.identity.state === "invalid" ? role.identity.reason : ""}`
          ),
        };
      }
      const malformedRoleGates = roles.filter((role) => roleBloodbankEnabled(role) === null);
      if (malformedRoleGates.length > 0) {
        return {
          id: finding.id,
          title: finding.title,
          status: "blocked",
          summary: "Registry parity is blocked by malformed role Bloodbank gates",
          changedFiles,
          details: malformedRoleGates.map((role) =>
            `${relative(ctx.repoRoot, role.roleYamlPath)} bloodbank.enabled must be the strict YAML boolean true or false`
          ),
        };
      }
      const missingRoles = roles.filter((role) => !raw!.includes(`${role.agentId}:`));
      for (const role of missingRoles) {
        const updated = upsertRegistryEntry(role, ctx.homeDir, changedFiles, ctx.dryRun);
        if (updated) details.push(`add missing fleet registry entry for ${role.agentId}`);
        if (!ctx.dryRun) raw = safeReadText(registryPath) ?? raw;
      }
      if (ctx.dryRun && missingRoles.length) {
        return { id: finding.id, title: finding.title, status: "skipped", summary: "Planned missing fleet registry entries", changedFiles: [...new Set(changedFiles)], details };
      }
      let doc: Record<string, unknown>;
      try {
        doc = YAML.parse(raw) as Record<string, unknown>;
      } catch {
        return { id: finding.id, title: finding.title, status: "blocked", summary: "registry is not valid YAML", changedFiles, details };
      }
      const agents = (doc?.agents ?? {}) as Record<string, Record<string, unknown>>;
      const canonical = new Set(roles.map((role) => role.agentId).filter(Boolean));
      const unprovisioned = unprovisionedRoleAgents(agents, ctx.repoRoot, canonical);
      if (unprovisioned.length) {
        return {
          id: finding.id,
          title: finding.title,
          status: "blocked",
          summary: "Registry parity is blocked by an unprovisioned Hermes role",
          changedFiles,
          details: unprovisioned.map(({ agentId, roleDir, sources }) =>
            `blocked: "${agentId}" (${sources.join(" + ")}) has no role.yaml${roleDir ? ` at ${roleDir}` : ""}; provision or restore the role without pruning registry/declaration state`
          ),
        };
      }
      const fleetBin = fleetBinPath(ctx);
      let dirty = false;

      if (canonical.size === 0) {
        // Unprovisioned repo: report, never delete. Losing these entries costs
        // the Plane binding and unit names that provisioning cannot rebuild.
        for (const [agentId] of ownedRegistryEntries(agents, ctx.repoRoot)) {
          details.push(`blocked: "${agentId}" has no role.yaml; provision the role instead of pruning the registry`);
        }
        for (const agentId of declaredAgentIds(ctx.repoRoot)) {
          if (!details.some((detail) => detail.includes(`"${agentId}"`))) {
            details.push(`blocked: "${agentId}" is declared but has no role.yaml; provision or restore the role`);
          }
        }
        if (details.length) {
          return {
            id: finding.id,
            title: finding.title,
            status: "blocked",
            summary: "Registry parity is blocked by an unprovisioned Hermes role",
            changedFiles,
            details,
          };
        }
      }
      // A moved checkout is deliberately invisible to ownedRegistryEntries(),
      // because that helper scopes ownership using the registry's role_dir.
      // role.yaml gives us a safer canonical identity: repair the matching
      // agent by id first, then let normal ownership-scoped cleanup proceed.
      for (const role of roles) {
        const entry = agents[role.agentId] as Record<string, unknown> | undefined;
        if (!entry) continue;
        const undecided = retiredGateDrift(role, entry);
        const changes = projectRoleRow(role, entry, ctx.repoRoot);
        details.push(...undecided, ...changes);
        if (changes.length) dirty = true;
        // Drop the retired per-agent consumer/checkpoint contract, and any leftover consumer unit file on disk.
        const systemd = entry.systemd as Record<string, unknown> | undefined;
        if (systemd) {
          for (const key of LEGACY_SYSTEMD_KEYS) {
            if (systemd[key] !== undefined) {
              details.push(`drop retired systemd.${key} from ${role.agentId}`);
              delete systemd[key];
              dirty = true;
            }
          }
          // A block the cleanup emptied is itself a retired shape: drop it.
          if (Object.keys(systemd).length === 0) delete entry.systemd;
        }
        const legacyUnit = legacyConsumerUnitPath(ctx.homeDir, role.agentId);
        if (existsSync(legacyUnit)) {
          if (ctx.dryRun) {
            details.push(`would remove retired consumer unit ${legacyUnit}`);
          } else {
            const managed = !isLaunchdHost(ctxPlatform(ctx));
            if (managed) systemctlUser(["disable", "--now", basename(legacyUnit)]);
            rmSync(legacyUnit, { force: true });
            if (managed) {
              systemctlUser(["daemon-reload"]);
              systemctlUser(["reset-failed"]);
            }
            details.push(`removed retired consumer unit ${legacyUnit}`);
          }
          changedFiles.push(legacyUnit);
        }
      }
      for (const [agentId, entry] of ownedRegistryEntries(agents, ctx.repoRoot)) {
        // Only ids this repo's own role.yaml files claim survive. Scoping is by
        // derived project root, so nested submodule agents are never touched.
        if (canonical.size > 0 && !canonical.has(agentId)) {
          details.push(`drop stale/duplicate registry agent "${agentId}"`);
          delete agents[agentId];
          dropDeclaredAgent(ctx, agentId, changedFiles, details);
          dirty = true;
          continue;
        }
        const hermes = (entry.hermes ?? {}) as Record<string, unknown>;
        if (fleetBin && String(hermes.bin ?? "") !== fleetBin && !existsSync(String(hermes.bin ?? ""))) {
          details.push(`repoint ${agentId} hermes.bin -> ${fleetBin}`);
          hermes.bin = fleetBin;
          entry.hermes = hermes;
          dirty = true;
        }
        // HERMES_OAUTH_FILE is documented but unimplemented; drop the pointer so
        // the registry stops advertising a sharing mechanism that does nothing.
        if (hermes.oauth_file) {
          details.push(`drop dead hermes.oauth_file from ${agentId}`);
          delete hermes.oauth_file;
          dirty = true;
        }
      }

      // Once role.yaml establishes the canonical identity, stale declarations
      // can be retired alongside duplicate registry entries.
      if (canonical.size > 0) {
        for (const extra of declaredAgentIds(ctx.repoRoot).filter((id) => !canonical.has(id))) {
          dropDeclaredAgent(ctx, extra, changedFiles, details);
        }
      }

      // Registry projection for the ticket lifecycle: every row, as the audit reports it.
      const fleet = fleetHome(ctx);
      for (const [agentId, entry] of Object.entries(agents)) {
        if (!agentInScope(agentId)) continue;
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
        const changes = applyLifecycle(entry, rowLifecycle(agentId, entry, fleet));
        if (changes.length) {
          details.push(...changes);
          dirty = true;
        }
      }

      if (dirty) {
        changedFiles.push(registryPath);
        if (!ctx.dryRun) {
          // Every row is now in scope, so the write is compare-and-swap under the fleet registry lock
          // (the one 80-registry.sh, specialist onboarding and `flume identity` take): a row another
          // writer changed since this run read the file is never overwritten with the stale copy.
          // The write itself patches only the changed paths in the parsed Document, so quoting,
          // comments and untouched rows survive byte-for-byte (see patchYamlNode).
          const read = raw;
          const originalAgents = ((YAML.parse(read) ?? {}) as { agents?: Record<string, unknown> }).agents ?? {};
          const raced = await withRegistryLock(registryPath, async () => {
            if (safeReadText(registryPath) !== read) return true;
            updateRegistryDocumentUnlocked(registryPath, (document) => patchYamlNode(document, ["agents"], originalAgents, agents));
            return false;
          });
          if (raced) {
            return { id: finding.id, title: finding.title, status: "blocked", summary: "The fleet registry changed while it was being repaired; nothing was written to it, re-run the remediation", changedFiles: changedFiles.filter((file) => file !== registryPath), details };
          }
        }
      }
      return {
        id: finding.id,
        title: finding.title,
        status: changedFiles.length ? (ctx.dryRun ? "skipped" : "applied") : "noop",
        summary: changedFiles.length ? (ctx.dryRun ? "Planned registry repair" : "Fleet registry repaired") : "No changes required",
        changedFiles,
        details,
      };
    },
  },
];
}


const TEMPLATE_REV_COMMENT = [
  "# The template commit this role was rendered from; `flume remediate",
  "# hermes.pm-scaffold` moves it when it refreshes the scaffold to a newer pin.",
  "# The pjangler shell prompt shows it as the PM's manifest version.",
];

/**
 * Record in a role manifest the template commit its scaffold was just
 * refreshed from. Only a clean template worktree names a commit truthfully;
 * a dirty one is reported and the manifest left alone.
 */
export function stampTemplateRev(rolePath: string, templateRoot: string, dryRun: boolean, changedFiles: string[]): string | undefined {
  const text = safeReadText(rolePath);
  if (text === null) return undefined;
  const git = (args: string[]) => spawnSync("git", ["--no-optional-locks", "-C", templateRoot, ...args], { encoding: "utf8", timeout: 10_000 });
  const head = git(["rev-parse", "HEAD"]);
  const rev = head.status === 0 ? head.stdout.trim() : "";
  if (!/^[0-9a-f]{40}$/.test(rev)) return undefined;
  const dirty = git(["status", "--porcelain", "--", "template", "copier.yml"]);
  if (dirty.status !== 0 || dirty.stdout.trim()) return "template_rev not stamped: the template worktree has uncommitted changes";
  const line = `template_rev: "${rev}"`;
  let next: string;
  if (/^template_rev:.*$/m.test(text)) next = text.replace(/^template_rev:.*$/m, line);
  else if (/^provisioned_by:.*$/m.test(text)) next = text.replace(/^provisioned_by:.*$/m, (found) => [found, ...TEMPLATE_REV_COMMENT, line].join("\n"));
  else next = `${text.replace(/\n*$/, "\n")}${[...TEMPLATE_REV_COMMENT, line].join("\n")}\n`;
  if (next === text) return undefined;
  writeIfDifferent(rolePath, next, dryRun, changedFiles);
  return `template_rev -> ${rev.slice(0, 7)}`;
}

function writeIfDifferent(path: string, content: string, dryRun: boolean, changedFiles: string[], mode?: number): void {
  const normalized = content.endsWith("\n") ? content : `${content}\n`;
  if (safeReadText(path) === normalized) return;
  changedFiles.push(path);
  if (!dryRun) {
    writeText(path, normalized);
    if (mode) chmodSync(path, mode);
  }
}


function prettyTimestamp(iso: string): string {
  // 2026-07-07T09:59:00.989Z -> 2026-07-07 09:59:00 UTC
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/.exec(iso);
  return match ? `${match[1]} ${match[2]} UTC` : iso;
}


export function formatAuditReport(report: AuditReport): string {
  const counts: Record<string, number> = {};
  for (const rule of report.rules) counts[rule.status] = (counts[rule.status] ?? 0) + 1;
  const idWidth = report.rules.reduce((width, rule) => Math.max(width, rule.id.length), 0);

  const tally: string[] = [];
  if (counts.pass) tally.push(green(`${counts.pass} passed`));
  if (counts.fail) tally.push(red(`${counts.fail} failed`));
  if (counts.warn) tally.push(yellow(`${counts.warn} warning${counts.warn === 1 ? "" : "s"}`));
  if (counts.skip) tally.push(gray(`${counts.skip} skipped`));

  const overall = report.ok
    ? `${green(glyph.pass)} ${bold("Parity audit passed")}`
    : `${red(glyph.fail)} ${bold("Parity audit failed")}`;

  const lines = [""];
  lines.push(`  ${overall}${tally.length ? `  ${dim(glyph.dot)}  ${joinDot(tally)}` : ""}`);
  lines.push(`  ${dim(report.repo)}  ${dim(glyph.dot)}  ${dim(prettyTimestamp(report.auditedAt))}`);
  // PJAN-84: a host finding no longer fails the repo, so it has to be visible on
  // its own line — otherwise "Parity audit passed" would be the only thing an
  // operator reads while their machine's shared state is broken.
  const hostTrouble = report.rules.filter((rule) => rule.scope === "host" && (rule.status === "fail" || rule.status === "warn"));
  if (hostTrouble.length) {
    lines.push("");
    lines.push(`  ${yellow(glyph.warn)} ${bold("This machine needs attention")}  ${dim(glyph.dot)}  ${dim("not this project — these cannot be fixed from here")}`);
    for (const rule of hostTrouble) lines.push(`     ${dim(glyph.arrow)} ${rule.id}: ${rule.summary}`);
  }
  lines.push("");
  for (const rule of report.rules) {
    const style = statusStyle(rule.status);
    lines.push(`  ${style.color(style.glyph)}  ${style.color(rule.id.padEnd(idWidth))}  ${rule.summary}`);
    for (const detail of rule.details) lines.push(`     ${dim(glyph.arrow)} ${dim(detail)}`);
  }
  lines.push("");
  return lines.join("\n");
}


export function formatMigrationReport(report: MigrationReport): string {
  const idWidth = report.results.reduce((width, result) => Math.max(width, result.id.length), 0);
  const blocked = report.results.filter((result) => result.status === "blocked").length;
  const partial = report.results.filter((result) => result.status === "partial").length;

  // PJAN-75: "Migration complete" is now a claim the run has verified, so the
  // not-ok case has to say WHICH kind of unfinished it is. A blocker means the
  // rule refused to act; a partial means it acted and still did not reach
  // parity, which is the state that used to be reported as success.
  const overall = report.ok
    ? `${green(glyph.pass)} ${bold(report.dryRun ? "Migration preview complete" : "Migration complete")}`
    : blocked
      ? `${red(glyph.fail)} ${bold("Migration finished with blockers")}`
      : `${yellow(glyph.warn)} ${bold(`Migration incomplete  ${glyph.dot}  ${partial} rule${partial === 1 ? "" : "s"} still failing`)}`;

  const lines = [""];
  lines.push(`  ${overall}${report.dryRun ? `  ${dim(glyph.dot)}  ${yellow("dry run")}` : ""}`);
  lines.push(`  ${dim(report.repo)}`);
  if (report.selectedRules.length) lines.push(`  ${dim(`rules: ${report.selectedRules.join(", ")}`)}`);
  lines.push("");
  for (const result of report.results) {
    const style = statusStyle(result.status);
    lines.push(`  ${style.color(style.glyph)}  ${style.color(result.id.padEnd(idWidth))}  ${result.summary}  ${dim(`[${style.label}]`)}`);
    for (const detail of result.details) lines.push(`     ${dim(glyph.arrow)} ${dim(detail)}`);
    for (const file of result.changedFiles) lines.push(`     ${green(glyph.add)} ${file}`);
  }
  if (report.changedFiles.length) {
    lines.push("");
    lines.push(`  ${bold(`Changed files (${report.changedFiles.length})`)}`);
    for (const file of report.changedFiles) lines.push(`     ${green(glyph.add)} ${file}`);
  }
  const unresolved = partial + blocked;
  if (unresolved) {
    lines.push("");
    lines.push(`  ${dim(`Run \`flume audit\` for the full detail on the ${unresolved} rule${unresolved === 1 ? "" : "s"} still failing.`)}`);
  }
  lines.push("");
  return lines.join("\n");
}


// ─────────────────────────────────────────────────────────────────────────────
// Interactive rule picker presentation
//
// Presentation only: this never decides *which* rules are offered or in what
// order — the caller owns that. It just turns an already-selected list of
// findings into the label/hint pairs @clack's multiselect renders.
// ─────────────────────────────────────────────────────────────────────────────

/** One row of the interactive rule picker, in @clack `Option` shape. */
export interface RulePickerChoice {
  value: string;
  label: string;
  hint?: string;
}


export interface RulePicker {
  message: string;
  options: RulePickerChoice[];
}


/**
 * Widest hint the picker will emit before eliding, and the widest title column
 * it will pad to. Both are caps, not targets: rule titles run from ~20 to ~70
 * characters, and padding every row out to the longest one turns a short list
 * into a field of whitespace and pushes rows past any sane terminal width.
 * Titles longer than the cap are never truncated — that row just goes ragged.
 */
const RULE_HINT_WIDTH = 72;

const RULE_TITLE_COLUMN = 44;


/**
 * Row-width budget. @clack never wraps, so an over-long row is the terminal's
 * problem — we keep rows near a comfortable width instead. Fixed rather than
 * read from `process.stdout.columns`: the picker only ever runs on a TTY, but a
 * deterministic layout is worth more than a responsive one here (it keeps the
 * rendering reproducible in tests and identical across operators' terminals).
 */
const RULE_ROW_TARGET = 116;

const RULE_HINT_MIN = 28;

/** @clack's own gutter + checkbox prefix ("│  ◼ "), plus our " (...)" wrapper. */
const RULE_ROW_CHROME = 7;


function elide(value: string, width: number): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length <= width ? flat : `${flat.slice(0, Math.max(1, width - 1)).trimEnd()}…`;
}


/**
 * Fold a finding's summary + details into ONE bounded line. @clack renders a
 * hint only for the focused row and for already-selected rows, so this is the
 * progressive-disclosure layer: enough context to decide, never enough to bury
 * the list. `flume audit` stays the full-detail surface, which is why the
 * header points at it.
 *
 * Detail policy: a lone detail IS the whole story, so it is shown inline; two
 * or more collapse to a count. Every failing rule is pre-selected, so inlining
 * detail text unconditionally would put a paragraph on nearly every row — the
 * exact wall of text this ticket removes.
 *
 * Deliberately un-colored: @clack wraps hints in its own dim(), and nesting our
 * SGR codes inside that renders inconsistently across terminals.
 */
function ruleHint(rule: AuditFinding, budget: number): string | undefined {
  const summary = rule.summary.replace(/\s+/g, " ").trim();
  const fragments: string[] = [];
  if (summary) fragments.push(summary);
  if (rule.details.length === 1) {
    fragments.push(`${glyph.arrow} ${rule.details[0]}`);
  } else if (rule.details.length > 1) {
    fragments.push(`${glyph.arrow} ${rule.details.length} details`);
  }
  const hint = elide(fragments.join(` ${glyph.dot} `), budget);
  return hint || undefined;
}


/**
 * Compose the interactive rule picker.
 *
 * Row anatomy — the human sentence leads so the list is scannable, the rule id
 * stays visible (dim, in a column) because the operator still needs it for
 * `flume remediate <rule-id>`, and status drives both icon and color so a
 * failing rule is obvious. The icon carries the distinction on its own, so a
 * NO_COLOR / non-TTY terminal (where `src/utils/style` degrades every color
 * helper to identity) loses no information:
 *
 *   ✖ Canonical .project.json         sot.project-json   (1 parity issue …)
 *   ✔ managed mise versioning block   mise.versioning
 */
export function formatRulePicker(rules: AuditFinding[]): RulePicker {
  const titleColumn = Math.min(
    RULE_TITLE_COLUMN,
    rules.reduce((width, rule) => Math.max(width, rule.title.length), 0),
  );

  const options = rules.map((rule) => {
    const style = statusStyle(rule.status);
    // Pad OUTSIDE the color run, so a row never carries styled trailing space.
    const pad = " ".repeat(Math.max(0, titleColumn - rule.title.length));
    const headline =
      rule.status === "fail"
        ? bold(style.color(rule.title))
        : rule.status === "warn"
          ? style.color(rule.title)
          : rule.status === "skip"
            ? dim(rule.title)
            : rule.title;

    // Give the hint whatever row budget the label did not spend, so a long
    // title costs detail rather than overflowing the terminal.
    const labelWidth = 2 + rule.title.length + pad.length + 2 + rule.id.length;
    const budget = Math.min(RULE_HINT_WIDTH, Math.max(RULE_HINT_MIN, RULE_ROW_TARGET - RULE_ROW_CHROME - labelWidth));

    return {
      value: rule.id,
      label: `${style.color(style.glyph)} ${headline}${pad}  ${dim(rule.id)}`,
      hint: ruleHint(rule, budget),
    };
  });

  return { message: formatRulePickerMessage(rules), options };
}


/**
 * Header line: a status tally so the operator knows what they're looking at
 * before scanning, plus a pointer to the full-detail surface. @clack already
 * prints its own "press space to select, enter to submit" instructions, so we
 * do not repeat them. Single line by construction — a newline here would break
 * @clack's frame.
 */
function formatRulePickerMessage(rules: AuditFinding[]): string {
  const counts: Record<string, number> = {};
  for (const rule of rules) counts[rule.status] = (counts[rule.status] ?? 0) + 1;

  const fragments: string[] = [];
  if (counts.fail) fragments.push(red(`${counts.fail} failing`));
  if (counts.warn) fragments.push(yellow(`${counts.warn} warning${counts.warn === 1 ? "" : "s"}`));
  if (counts.pass) fragments.push(green(`${counts.pass} passing`));
  if (counts.skip) fragments.push(gray(`${counts.skip} skipped`));
  fragments.push(dim("`flume audit` for full detail"));

  return `Select parity rules to apply  ${joinDot(fragments)}`;
}
