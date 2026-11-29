/** Read-only owning-PM authority. Registry/role policy is observed, never repaired here. */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import YAML from "yaml";
import { agentsOf, boardRouting, claimedBoards, claimantsOf, fleetEligibility, pickClaimant } from "./board-routing";
import { readRegistryAgents, readProfileJobs, type LaunchEnv } from "./launch";
import { resolveFleetHomeDir } from "../kernel/fleet-paths";

const mapping = (v: unknown): Record<string, unknown> | undefined => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
const real = (p: string) => { try { return realpathSync(p); } catch { return resolve(p); } };
const identifier = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9][a-z0-9_-]*$/u.test(v);
function inactive(row: Record<string, unknown> | undefined): boolean {
  if (!row) return true;
  const retired = new Set(["retired", "suspended", "offboarded"]);
  return [row.status, row.employment].some((v) => typeof v === "string" && retired.has(v.trim().toLowerCase()))
    || row.retired === true || (typeof row.retired_at === "string" && row.retired_at.trim().length > 0)
    || (typeof row.retired_at === "number" && Number.isFinite(row.retired_at));
}
export interface ReconcileScope { board: string; label: string; owner: string; eligible: boolean; reason: string }
export function reconcileCoverage(repoArg: string | undefined, env: LaunchEnv = {}) {
  const repo = real(repoArg ?? process.cwd());
  const registry = readRegistryAgents(env);
  const agents = agentsOf({ agents: registry.agents });
  const matches = Object.entries(agents).filter(([, raw]) => {
    const row = mapping(raw);
    return row?.role === "pm" && typeof row.project_path === "string" && real(row.project_path) === repo;
  });
  const problems: string[] = registry.error ? [registry.error] : [];
  const [employee, raw] = matches.length === 1 ? matches[0]! : [null, null];
  if (matches.length !== 1) problems.push(`expected one owning PM at ${repo}, found ${matches.length}`);
  const row = mapping(raw);
  const roleDir = typeof row?.role_dir === "string" ? row.role_dir : join(repo, "agents", "hermes", "pm");
  if (!real(roleDir).startsWith(repo + "/")) problems.push("PM role directory is outside owning repository");
  const active = Boolean(employee && row && !inactive(row) && fleetEligibility(employee, row).eligible);
  if (!active) problems.push("PM retired, inactive or unroutable");
  if (!identifier(employee)) problems.push("unsafe PM identifier");
  let role: Record<string, unknown> | undefined;
  try { role = mapping(YAML.parse(readFileSync(join(roleDir, "role.yaml"), "utf8"))); }
  catch { problems.push("PM role policy unreadable"); }
  const policy = mapping(role?.reconcile);
  const enabled = active && policy?.enabled === true && (policy?.explicit_opt_out === undefined || policy.explicit_opt_out === false);
  if (policy?.explicit_opt_out !== undefined && typeof policy.explicit_opt_out !== "boolean") problems.push("unknown explicit opt-out policy");
  if (!enabled) problems.push("reconciliation disabled or not explicitly enabled; preserve policy");
  const ids = row ? claimedBoards(row) : [];
  if (ids.length !== 1) problems.push("expected exactly one native board claim");
  const nativeBoard = ids.length === 1 ? ids[0]! : null;
  const plane = mapping(role?.plane), provider = mapping(role?.ticket_provider);
  const code = plane?.identifier ?? provider?.identifier;
  const board = typeof code === "string" && /^[A-Z0-9]+$/u.test(code) ? code : null;
  if (!board) problems.push("board identifier unavailable");
  const roleScope = role?.board_scope;
  const allowed = Array.isArray(roleScope) && roleScope.every((s) => typeof s === "string") ? roleScope as string[] : null;
  if (roleScope !== undefined && roleScope !== "owner" && !allowed) problems.push("advisory or malformed board scope");
  if (role?.unlabeled_intake !== undefined && typeof role.unlabeled_intake !== "boolean") problems.push("unknown unlabeled intake policy");
  const scopes: ReconcileScope[] = [];
  if (board && employee && nativeBoard) {
    const routing = boardRouting(agents, nativeBoard);
    if (routing.flags.some((f) => f.code === "multiple-defaults")) problems.push("ambiguous default owners");
    const scopePolicy = mapping(policy?.scopes);
    if (policy?.scopes !== undefined && !scopePolicy) problems.push("malformed per-scope policy");
    for (const route of routing.routes.filter((r) => r.owner === employee)) {
      const label = route.label ?? "(unlabeled)";
      const override = scopePolicy?.[label];
      const inScope = (!allowed || allowed.includes(label)) && (label !== "(unlabeled)" || (routing.claimants.length === 1 && role?.unlabeled_intake !== false));
      const reason = !enabled ? "PM policy disabled" : override === false ? "scope explicitly disabled"
        : override !== undefined && override !== true ? "scope policy unknown"
        : !inScope ? "outside declared scope or shared-board unlabeled intake"
        : !route.eligible || !route.declared ? "owner route unavailable" : "owned";
      scopes.push({ board, label, owner: employee, eligible: reason === "owned", reason });
    }
    if (!scopes.length) problems.push("PM has no routed scopes");
  }
  const profile = identifier(row?.profile_name) ? row.profile_name : null;
  if (!profile) problems.push("unsafe or missing PM profile");
  const driverPath = join(roleDir, ".scripts", "pm-reconcile.py");
  const driver = [driverPath, join(roleDir, ".scripts", "pm-reconcile-pilot.mjs"), join(roleDir, ".scripts", "launch-pass.py")].every(existsSync);
  const fleet = env.fleetHome ?? resolveFleetHomeDir(process.env, env.home);
  const jobs = profile ? readProfileJobs(profile, env).filter((j) => j.script === "pm-reconcile-brief.sh" || j.monitor_script === "pm-reconcile-monitor.sh" || j.name === `${employee} PM reconcile`) : [];
  return { ok: problems.length === 0, repo, employee, enabled, board, board_id: nativeBoard, scopes, problems, driver, driver_path: driverPath,
    profile, profiles_path: join(fleet, "profiles"), jobs: jobs.map((j) => ({ id: j.id, enabled: j.enabled, scheduler: j.scheduler })),
    automatic_writes: "disabled", runtime: "not installed or enabled by this command" };
}
export function reconcileAuthority(repo: string | undefined, env: LaunchEnv = {}) {
  const c = reconcileCoverage(repo, env);
  const scopes = c.scopes.filter((s) => s.eligible).map((s) => s.label);
  const registry = readRegistryAgents(env);
  const claimants = !registry.error && c.board_id ? claimantsOf(agentsOf({ agents: registry.agents }), c.board_id) : [];
  return { ok: c.ok && scopes.length > 0 && !registry.error, employee: c.employee, enabled: c.enabled, board: c.board, board_id: c.board_id, scopes, claimants, problems: c.problems };
}
export function reconcileTicketAuthority(repo: string | undefined, labels: string[], env: LaunchEnv = {}) {
  const c = reconcileCoverage(repo, env);
  if (!c.ok || !c.employee || !c.board_id || !Array.isArray(labels) || !labels.every((l) => typeof l === "string")) return { ok: false, reason: "authority unavailable" };
  const scopeLabels = labels.filter((l) => l.toLowerCase().startsWith("repo:"));
  if (scopeLabels.length > 1 || scopeLabels.some((l) => l !== l.toLowerCase())) return { ok: false, reason: "ambiguous or noncanonical scope labels" };
  const scope = scopeLabels[0] ?? "(unlabeled)";
  const registry = readRegistryAgents(env);
  if (registry.error) return { ok: false, reason: "registry unavailable" };
  const selected = pickClaimant(claimantsOf(agentsOf({ agents: registry.agents }), c.board_id), labels.map((l) => l.toLowerCase()));
  return { ok: selected?.id === c.employee && selected.eligible && c.scopes.some((s) => s.label === scope && s.eligible), employee: c.employee, board: c.board, scope, reason: "observation authority only; never mutation authorization" };
}
