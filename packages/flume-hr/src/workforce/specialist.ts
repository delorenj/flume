import { accessSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import YAML from "yaml";
import { isDeepStrictEqual } from "node:util";
import { ExitCode, showProfile } from "@delorenj/skillex";
import { resolveFlumeRoot } from "../kernel/paths";
import { hostVaultName } from "../kernel/host-overlay";
import { copierFleetPaths, updateRegistryDocumentUnlocked } from "../hire/PreserveRegistryComments";
import { provisionDesk, renderDeskContract, resolveDeskPath } from "./desk";
import { readRoleIdentity } from "./identity";
import { employeeAccessEnv, employeeChildEnv } from "./launcher";
import { resultFileFor, runMeteredChat } from "./token-report";
import { withRegistryLock } from "./role";
import { placementProblems, placementDrift, projectPlacement, resolvedSuperior } from "./placement";
import { applyRoleSelection, auditRoleSelection, onlyRecoveryPending, planRoleSelection, previewRoleSelection, selectionRecoveryCommand, type SelectionContext } from "./selection";
import { validateNamedAgent } from "./validator";
import { specialistPolicyRequest, specialistSchedulingRequest } from "./scheduling";
import { provisionMemberCredential } from "../hire/MemberGatewayCredential";
import { announceBankWarnings, checkRecallBanks, type RecallBankCheck } from "./recall-banks";
import { deriveDomains } from "./domains";

const EMPLOYMENT = "portable-specialist";
const MARKER = ".flume-specialist.json";
export interface SpecialistOptions { dryRun?: boolean; expectedEmployee?: string }

function stat(path: string) {
  try { return lstatSync(path); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined; throw error; }
}
/** Check every ancestor too: a regular leaf behind a source symlink is unsafe. */
function safe(path: string, directory = false): void {
  const full = resolve(path);
  let cursor = full;
  while (true) {
    const info = stat(cursor);
    if (info?.isSymbolicLink()) throw new Error(`Unsafe symlink: ${cursor}`);
    if (cursor !== full && info && !info.isDirectory()) throw new Error(`Unsafe parent: ${cursor}`);
    const parent = dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  const info = stat(full);
  if (info && !(directory ? info.isDirectory() : info.isFile())) throw new Error(`Unsafe ${directory ? "directory" : "file"}: ${full}`);
}
function registry(path: string) {
  safe(path);
  const doc = YAML.parseDocument(existsSync(path) ? readFileSync(path, "utf8") : "schema_version: 1\nagents: {}\n", { uniqueKeys: true });
  if (doc.errors.length || !YAML.isMap(doc.contents) || !YAML.isMap(doc.get("agents", true))) throw new Error("Registry must contain a valid agents mapping");
  return doc.toJS().agents as Record<string, any>;
}
function write(path: string, bytes: string) {
  safe(path);
  if (existsSync(path) && readFileSync(path, "utf8") === bytes) return false;
  const temporary = join(dirname(path), `.specialist-${randomUUID()}.tmp`);
  try { writeFileSync(temporary, bytes, { mode: 0o600, flag: "wx" }); renameSync(temporary, path); }
  finally { rmSync(temporary, { force: true }); }
  return true;
}
interface PolicyContext { home?: string; fleetHome?: string; registry?: string }
function environment(options: PolicyContext = {}) {
  const home = options.home || process.env.HOME || homedir();
  const hermesRoot = resolve(options.fleetHome || process.env.HERMES_FLEET_HOME || join(home, ".hermes"));
  const fleetPaths = copierFleetPaths({ ...process.env, HOME: home });
  const registryPath = options.registry || fleetPaths.registryPath, fleetBin = fleetPaths.fleetBin;
  const selection: SelectionContext = { home, hermesRoot, skillexRoot: process.env.PJ_SKILLS_REGISTRY_ROOT || join(home, "code/skillex"), stateHome: process.env.XDG_STATE_HOME || join(home, ".local/state") };
  return { home, hermesRoot, registryPath, fleetBin, selection };
}
function deskMarker(desk: string) {
  const path = join(desk, MARKER);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
}
async function prepare(definitionPath: string, expectedEmployee?: string, options: PolicyContext = {}, checkPlacement = true) {
  const p = environment(options);
  const source = resolve(definitionPath);
  safe(source);
  const bytes = readFileSync(source, "utf8");
  const definition = await validateNamedAgent(bytes, { home: p.home, skillexRoot: p.selection.skillexRoot });
  if (definition.id === "default") throw new Error("Reserved Hermes profile identity: default");
  if (expectedEmployee && definition.id !== expectedEmployee) throw new Error(`Employee definition identity mismatch: requested ${expectedEmployee}, found ${definition.id}`);
  const desk = resolveDeskPath(definition, { home: p.home });
  const expected = join(p.home, ".agents/workforce", definition.id);
  if (resolve(desk) !== resolve(expected)) throw new Error(`Portable specialist desk must be ${expected}`);
  // The owning desk exposes canonical links; profile configuration owns the
  // persistent global inheritance policy used by normal-home Skillex callers.
  safe(join(desk, ".agents/skills.json"));
  if (existsSync(join(desk, ".agents/skills.json"))) throw new Error("Specialist desk cannot carry a global activation manifest");
  const profile = join(p.hermesRoot, "profiles", definition.id);
  for (const path of [desk, profile, join(desk, ".agents"), join(desk, ".agents/skills"), join(profile, ".skillex-selection"), join(profile, ".skillex-selection/.agents")]) safe(path, true);
  for (const path of [p.registryPath, join(desk, MARKER), join(desk, "agent.yaml"), join(desk, "contract.yaml"), join(profile, ".skillex-selection/.agents/skills.json")]) safe(path);
  if (stat(join(profile, ".agents"))) throw new Error("Strict specialist profile cannot have a .agents discovery root");
  const plan = await planRoleSelection(profile, definition.skills, p.selection);
  const identity = readRoleIdentity(YAML.stringify({ identity: { name: definition.id, ...definition.memory } }), "", "", "specialist");
  if (identity.state !== "named") throw new Error("Invalid specialist memory identity");
  if (definition.identity) {
    const other = readRoleIdentity(YAML.stringify({ identity: definition.identity }), "", "", "specialist");
    if (other.state !== "named" || !isDeepStrictEqual(other, identity)) throw new Error("identity and memory disagree");
  }
  const placement = { registry: p.registryPath, org: process.env.HERMES_ORG_PATH || join(p.hermesRoot, "org.yaml") };
  if (checkPlacement && (definition.department || definition.reports_to || definition.title)) {
    const problems = placementProblems(definition.id, definition, placement, false);
    if (problems.length) throw new Error(problems.join("; "));
  }
  // Derived on every read, never written into agent.yaml; the desk marker keeps the last answer for a registry outage.
  const domains = deriveDomains(definition, p.home, deskMarker(desk)?.domains);
  if (domains) announceBankWarnings(definition.id, domains.warnings);
  return { ...p, definition, bytes, source, desk, profile, plan, identity, placement, domains };
}
type Prepared = Awaited<ReturnType<typeof prepare>>;
function projection(p: Prepared, check: boolean, guardObserver = true) {
  const root = resolveFlumeRoot();
  const adapter = join(root, "templates/hermes-agent/scripts/hermes-specialist-profile.py");
  const command = [join(root, "scripts/specialist-observer-render.py"), "--renderer", adapter, ...(guardObserver ? [] : ["--no-observer-guard"])];
  const run = spawnSync("python3", [...command, ...(check ? ["--check"] : [])], {
    input: JSON.stringify({ ...specialistPolicyRequest(p.definition, resolveFlumeRoot()), definition: join(p.desk, "agent.yaml"),
      ...(p.domains ? { workspaces: [...(p.definition.workspaces ?? []), ...p.domains.workspaces] } : {}) }), encoding: "utf8", timeout: 35_000,
    env: { ...process.env, HERMES_FLEET_HOME: p.hermesRoot, PYTHONDONTWRITEBYTECODE: "1" },
  });
  if (run.error || run.status !== 0) throw new Error(run.error?.message || run.stderr.trim() || "Specialist profile projection failed");
  // replaced_drift: base-owned leaves a moved fleet base or a Hermes migration left in config.yaml; onboard
  // re-renders them and keeps the replaced bytes at `backup` (null in --check).
  const result = JSON.parse(run.stdout) as { changed: string[]; write_bank: string; recall_banks: string[];
    recall_additional_banks?: string[]; workspaces?: Array<{ path: string; bank: string | null }>; workspace_warnings?: string[];
    replaced_drift?: { paths: string[]; backup: string | null }; profile_lock?: "held" | "absent_unlocked_preview" };
  // Every bank the runtime will recall from must exist under its exact-case name; a typo renders cleanly and
  // recalls nothing, so say so on every hire, onboard, audit and launch rather than at the first missing memory.
  const banks: RecallBankCheck = checkRecallBanks(p.definition.id, [...result.recall_banks, ...(result.recall_additional_banks ?? [])]);
  announceBankWarnings(p.definition.id, [...banks.warnings, ...(result.workspace_warnings ?? [])]);
  return { ...result, bank_check: banks, domains: p.domains };
}
function observer(p: Prepared, check: boolean, currentConfig = false): { changed: string[] } {
  const root = resolveFlumeRoot();
  const run = spawnSync("python3", [join(root, "scripts/specialist-observer.py"), ...(check ? ["--check"] : []), ...(currentConfig ? ["--current-config"] : []),
    "--source", join(p.hermesRoot, "plugins/bloodbank-platform"), "--profile", p.profile,
    "--base-config", join(p.hermesRoot, "config.yaml"),
    "--lock-source", join(root, "templates/hermes-agent/template/.scripts/lib/profile-config-lock.py")],
  { encoding: "utf8", timeout: 35_000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
  if (run.error || run.status !== 0) throw new Error(run.error?.message || run.stderr.trim() || "Specialist observer projection failed");
  return JSON.parse(run.stdout) as { changed: string[] };
}
function row(p: Prepared) {
  return { employment: EMPLOYMENT, definition_path: join(p.desk, "agent.yaml"), desk_path: p.desk,
    identity: p.definition.id, profile_name: p.definition.id, display_name: p.definition.display_name,
    role: p.definition.role, type: "hermes", hindsight: { write_bank: p.identity.writeBank, recall_banks: p.identity.recallBanks } };
}
function ownership(p: Prepared, hire: boolean) {
  const rows = registry(p.registryPath);
  const existing = rows[p.definition.id];
  const marker = deskMarker(p.desk);
  if (hire) {
    if (stat(p.desk) || stat(p.profile) || existing || Object.values(rows).some((r: any) => r?.identity === p.definition.id || r?.profile_name === p.definition.id)) throw new Error(`Occupied employee identity: ${p.definition.id}`);
    return;
  }
  if (!marker || marker.id !== p.definition.id || marker.definition !== join(p.desk, "agent.yaml")) throw new Error("Desk ownership conflict: hire the definition first");
  if (existing && (existing.employment !== EMPLOYMENT || existing.definition_path !== marker.definition || existing.desk_path !== p.desk || existing.profile_name !== p.definition.id || existing.identity !== p.definition.id || existing.repo || existing.project_path || existing.role_dir
    || existing.plane?.workspace || existing.plane?.project_id || existing.plane?.identifier || existing.systemd?.gateway_unit)) throw new Error("Registry ownership conflict: portable employee has contradictory identity or project bindings");
  if (!existing && marker.status !== "pending") throw new Error("Owned employee record is missing");
  for (const name of existsSync(join(p.desk, ".agents/skills")) ? readdirSync(join(p.desk, ".agents/skills")) : []) {
    if (name.startsWith(".")) continue;
    const path = join(p.desk, ".agents/skills", name);
    if (!stat(path)?.isSymbolicLink() || readlinkSync(path) !== marker.skills?.[name]) throw new Error(`Desk skill ownership conflict: ${name}`);
  }
  return marker;
}

/** Onboarding refreshes an employee; it never drops, mints or rewrites who they are. */
function identityContinuity(p: Prepared): void {
  const path = join(p.desk, "agent.yaml");
  const enrolled = existsSync(path) ? (YAML.parse(readFileSync(path, "utf8")) as { company_identity?: unknown } | null)?.company_identity ?? null : null;
  const incoming = p.definition.company_identity ?? null;
  // Only `flume identity enroll` mints a block: it alone censuses every other definition first.
  if (!enrolled && incoming) throw new Error("Company identity continuity: hire and onboard never introduce a company_identity; remove it from the definition and run `flume identity enroll`");
  if (!isDeepStrictEqual(enrolled, incoming)) throw new Error("Company identity continuity: the definition's company_identity differs from the enrolled desk agent.yaml; carry the enrolled block forward (flume identity show) or onboard with --employee");
}

/** Strict Bloodbank typing for a present mapping: an absent enabled key means
 * enabled (the fleet default), an explicit false is the operator's quarantine,
 * and any other PRESENT value (string "false", null, 1, an array) is operator
 * handwriting the writer refuses to coerce or guess about. */
function fleetBloodbankEnabled(id: string, block: Record<string, unknown>): boolean {
  const enabled = block.enabled;
  if (enabled === undefined) return true;
  if (enabled === false) return false;
  if (enabled === true) return true;
  throw new Error(`Bloodbank enabled for ${id} must be a boolean: absent means enabled, explicit false quarantines; refusing to coerce ${JSON.stringify(enabled)}`);
}

/** The same strictness, checked before any desk or registry write, so a refusal
 * leaves the employee's desk, marker and registry row untouched. An absent or
 * non-mapping block is not an error: onboarding converges it. */
function bloodbankContinuity(p: Prepared): void {
  const block = registry(p.registryPath)[p.definition.id]?.bloodbank;
  if (!block || typeof block !== "object" || Array.isArray(block)) return;
  fleetBloodbankEnabled(p.definition.id, block as Record<string, unknown>);
}

function deskContractDiffers(p: Prepared): boolean {
  const path = join(p.desk, "contract.yaml");
  return !existsSync(path) || readFileSync(path, "utf8") !== renderDeskContract(p.definition);
}

async function profileOwnership(p: Prepared): Promise<void> {
  if (!existsSync(p.profile) || !existsSync(join(p.profile, "skills"))) return;
  const shown = await showProfile(p.definition.id, { ...p.selection, registryRoot: p.selection.skillexRoot, project: p.plan.project, skillexOnly: true });
  // Managed drift and a sync that stopped part way are repair work for onboarding; ownership refusals remain fatal.
  if (shown.ok || shown.exit === ExitCode.DRIFT || onlyRecoveryPending(shown)) return;
  const recovery = shown.data?.pending ? `; recover with: ${selectionRecoveryCommand(p.definition.id, p.plan.project)}` : "";
  throw new Error(`Profile skill ownership refused: ${shown.findings.map(f => `${f.code}: ${f.message}`).join("; ")}${recovery}`);
}

/** Hold the registry lock across an owning-definition edit and its onboarding refresh. */
export async function withSpecialistUpdate<T>(employee: string, action: (refresh: (dryRun?: boolean, candidatePath?: string) => ReturnType<typeof hireSpecialist>) => Promise<T>): Promise<T> {
  if (!/^[a-z0-9][a-z0-9_-]{0,57}$/u.test(employee)) throw new Error("Unsafe employee identity");
  const p = environment();
  return withRegistryLock(p.registryPath, () => action((dryRun = false, candidatePath) =>
    runSpecialist(candidatePath ?? join(p.home, ".agents/workforce", employee, "agent.yaml"), true, { expectedEmployee: employee, dryRun }, true)));
}

/** Hire is exclusive; onboard reconciles the same owned definition. */
export async function hireSpecialist(definitionPath: string, onboard = false, options: SpecialistOptions = {}) {
  return runSpecialist(definitionPath, onboard, options);
}
async function runSpecialist(definitionPath: string, onboard = false, options: SpecialistOptions = {}, registryLockHeld = false) {
  const initial = await prepare(definitionPath, options.expectedEmployee); // Invalid catalog/paths refuse before lock creation or publication.
  const apply = async () => {
    const p = await prepare(definitionPath, options.expectedEmployee || initial.definition.id);
    ownership(p, !onboard);
    identityContinuity(p);
    // Bloodbank typing is validated before any desk or registry write: a
    // present non-boolean enabled refuses the whole refresh with the row
    // untouched instead of coercing or half-writing.
    bloodbankContinuity(p);
    const preview = projection(p, true);
    const observerPreview = observer(p, true);
    await profileOwnership(p);
    if (options.dryRun) return { ok: true, dryRun: true, id: p.definition.id, desk: p.desk, profile: p.profile, projection: preview, observer: observerPreview, placement: p.definition.department ? { department: p.definition.department, reports_to: resolvedSuperior(p.definition as { department: string; reports_to?: string }, p.placement), title: p.definition.title } : null, selection: await previewRoleSelection(p.definition.id, p.plan, p.selection) };
    let started = false;
    try {
      mkdirSync(p.desk, { recursive: true });
      started = true;
      const markerPath = join(p.desk, MARKER);
      const oldMarker = deskMarker(p.desk) ?? {};
      const desiredSkills = Object.fromEntries(p.plan.skills.map(s => [s.name, s.path]));
      const marker = { id: p.definition.id, definition: join(p.desk, "agent.yaml"), skills: desiredSkills,
        ...(p.domains && p.domains.source !== "none" ? { domains: { domains: p.domains.domains, workspaces: p.domains.workspaces } } : {}), status: "pending" };
      // A reservation makes interrupted projection explicitly recoverable through onboard.
      const deskPreview = await provisionDesk(p.definition, { home: p.home, resolvedSkills: p.plan.skills, dryRun: true, quiet: true });
      const changedDefinition = !existsSync(join(p.desk, "agent.yaml")) || readFileSync(join(p.desk, "agent.yaml"), "utf8") !== p.bytes;
      const contractChanged = deskContractDiffers(p);
      if (!existsSync(markerPath) || changedDefinition || contractChanged || preview.changed.length || observerPreview.changed.length || deskPreview.created + deskPreview.updated + deskPreview.removed) {
        write(markerPath, JSON.stringify({ ...marker, skills: { ...oldMarker.skills, ...desiredSkills } }, null, 2) + "\n");
      }
      const definitionChanged = write(join(p.desk, "agent.yaml"), p.bytes);
      const desk = await provisionDesk(p.definition, { home: p.home, resolvedSkills: p.plan.skills, quiet: true });
      const profile = projection(p, false);
      const observerResult = observer(p, false);
      // A pending hire may have failed at the gateway step. Onboard must
      // confirm the same credential before publishing the employee as complete.
      const credential = provisionMemberCredential(p.definition.id, { home: p.hermesRoot });
      const selection = await applyRoleSelection(p.definition.id, p.plan, p.selection);
      const record = row(p);
      const recordChanged = updateRegistryDocumentUnlocked(p.registryPath, doc => {
        const current = doc.toJS().agents[p.definition.id] ?? {};
        for (const [key, value] of Object.entries(record)) {
          if (value && typeof value === "object" && !Array.isArray(value)) {
            for (const [leaf, wanted] of Object.entries(value)) {
              if (!isDeepStrictEqual(current[key]?.[leaf], wanted)) doc.setIn(["agents", p.definition.id, key, leaf], wanted);
            }
          } else if (!isDeepStrictEqual(current[key], value)) doc.setIn(["agents", p.definition.id, key], value);
        }
        // Fleet default: an employee is addressable. The record advertises the
        // routable fleet contract (enabled, scope fleet, target self). An
        // explicit strict-boolean false already on the row is the operator's
        // quarantine; onboarding never reverts it. Absent or non-mapping rows
        // converge whole (a plain object here would break later per-leaf
        // setIn: Expected YAML collection); an existing mapping is edited
        // leaf-by-leaf so its comments and unknown fields survive. The node
        // check decides the write strategy; `current` (doc.toJS()) supplies
        // the values -- getIn without keep returns the YAMLMap node itself,
        // whose properties are not the row's leaves.
        const isBloodbankMap = YAML.isMap(doc.getIn(["agents", p.definition.id, "bloodbank"], true));
        const priorBloodbank = isBloodbankMap ? current.bloodbank as Record<string, unknown> | undefined : undefined;
        const wantedBloodbank: Record<string, unknown> = {
          enabled: priorBloodbank ? fleetBloodbankEnabled(p.definition.id, priorBloodbank) : true,
          gateway_scope: "fleet",
          target_agent_id: p.definition.id,
        };
        if (!isBloodbankMap) {
          doc.setIn(["agents", p.definition.id, "bloodbank"], doc.createNode(wantedBloodbank));
        } else {
          for (const [leaf, value] of Object.entries(wantedBloodbank)) {
            if (!isDeepStrictEqual(priorBloodbank?.[leaf], value)) doc.setIn(["agents", p.definition.id, "bloodbank", leaf], value);
          }
        }
      });
      const placementChanged = p.definition.department ? projectPlacement(p.definition.id, { department: p.definition.department, reports_to: p.definition.reports_to, title: p.definition.title }, p.placement) : false;
      const completionChanged = write(markerPath, JSON.stringify({ ...marker, status: "complete" }, null, 2) + "\n");
      return { ok: true, id: p.definition.id, desk: p.desk, profile: p.profile, write_bank: p.identity.writeBank, recall_banks: p.identity.recallBanks,
        skills: p.plan.skills.map(s => s.name), credential: credential ? { token: credential.token, delta: credential.delta, render: credential.render, consumer: credential.consumer } : undefined,
        changed: placementChanged || definitionChanged || contractChanged || completionChanged || recordChanged || profile.changed.length > 0 || observerResult.changed.length > 0 || desk.created + desk.updated + desk.removed > 0 || selection.manifestChanged || selection.applied.length > 0, projection: profile, observer: observerResult, selection };
    } catch (error) {
      throw new Error(`${started ? "Partial specialist projection; inspect owned state and retry onboard" : "Specialist refused before projection"}: ${(error as Error).message}`);
    }
  };
  return options.dryRun || registryLockHeld ? apply() : withRegistryLock(initial.registryPath, apply);
}

export async function auditSpecialist(employee: string) {
  if (!/^[a-z0-9][a-z0-9_-]{0,57}$/u.test(employee)) throw new Error("Unsafe employee identity");
  const { home } = environment();
  const p = await prepare(join(home, ".agents/workforce", employee, "agent.yaml"), employee, {}, false);
  const marker = ownership(p, false);
  if (marker.status !== "complete") throw new Error("Incomplete specialist publication: desk marker is pending");
  const config = projection(p, true, false);
  const drift = config.replaced_drift?.paths ?? [];
  const problems = [...config.changed.map(file => file === "config.yaml" && drift.length
    ? `Profile projection differs: config.yaml (base-owned drift from a moved fleet base or a Hermes migration: ${drift.slice(0, 6).join(", ")}${drift.length > 6 ? ` +${drift.length - 6} more` : ""}; onboard re-renders it and keeps a backup)`
    : `Profile projection differs: ${file}`), ...await auditRoleSelection(employee, p.profile, p.definition.skills, p.selection)];
  if (config.profile_lock === "absent_unlocked_preview") problems.push("Profile config lock absent: audit snapshot is unlocked; onboard establishes and rechecks the canonical lock");
  let observerReadiness: { installed: boolean | null; profile_linked: boolean | null; hook_loading: "unverified"; live_reply: "unverified" } = { installed: null, profile_linked: null, hook_loading: "unverified", live_reply: "unverified" };
  try {
    if (projection(p, true).profile_lock === "absent_unlocked_preview") throw new Error("observer snapshot is unlocked until the canonical profile lock is established");
    const observed = observer(p, true, true);
    observerReadiness = { installed: true, profile_linked: observed.changed.length === 0, hook_loading: "unverified", live_reply: "unverified" };
    if (observed.changed.length) problems.push("Bloodbank final-answer observer missing from specialist profile (gateway restart and live request/reply verification still required)");
  } catch (error) {
    problems.push(`Bloodbank final-answer observer unready: ${(error as Error).message}`);
  }
  if (p.definition.department || p.definition.reports_to || p.definition.title) {
    try { problems.push(...placementDrift(employee, p.definition, p.placement)); }
    catch (error) { problems.push(`Placement unreadable: ${(error as Error).message}`); }
  }
  if (deskContractDiffers(p)) problems.push("Desk contract differs: contract.yaml");
  for (const skill of p.plan.skills) {
    const link = join(p.desk, ".agents/skills", skill.name);
    if (!stat(link)?.isSymbolicLink() || readlinkSync(link) !== skill.path) problems.push(`Desk skill differs: ${skill.name}`);
  }
  const current = registry(p.registryPath)[employee];
  for (const [key, value] of Object.entries(row(p))) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [leaf, wanted] of Object.entries(value)) if (!isDeepStrictEqual(current?.[key]?.[leaf], wanted)) problems.push(`Record differs: ${key}.${leaf}`);
    } else if (!isDeepStrictEqual(current?.[key], value)) problems.push(`Record differs: ${key}`);
  }
  // Fleet default: an employee is addressable. The record must advertise the
  // routable fleet contract. An absent enabled key means enabled: with valid
  // scope/target the row passes and onboarding backfills the key. An explicit
  // strict-boolean false is the operator's quarantine and passes as-is; a
  // present non-boolean enabled, a malformed block, or an enabled row missing
  // {gateway_scope: fleet, target_agent_id: self} is drift the next onboarding
  // refresh converges or refuses.
  const currentBloodbank = current?.bloodbank;
  if (!(currentBloodbank && typeof currentBloodbank === "object" && !Array.isArray(currentBloodbank))) {
    problems.push("Record differs: bloodbank (must be the routable fleet mapping)");
  } else if (currentBloodbank.enabled === false) {
    // Operator quarantine: pass untouched.
  } else if (currentBloodbank.enabled !== true && currentBloodbank.enabled !== undefined) {
    problems.push("Record differs: bloodbank.enabled (must be a boolean: absent means enabled, explicit false quarantines)");
  } else {
    if (currentBloodbank.gateway_scope !== "fleet") problems.push("Record differs: bloodbank.gateway_scope (fleet is the only ingress)");
    if (currentBloodbank.target_agent_id !== employee) problems.push("Record differs: bloodbank.target_agent_id (must be this employee)");
  }
  return { ok: problems.length === 0, id: employee, standing: problems.length ? "on notice" : "in good standing", problems, observer_readiness: observerReadiness, desk: p.desk, profile: p.profile, write_bank: p.identity.writeBank, recall_banks: p.identity.recallBanks, skills: p.plan.skills.map(s => s.name) };
}

/** Narrow instruction projection; registry lock is held by the policy-refresh caller. */
export async function refreshSpecialistSchedulingPolicy(employee: string, record: any, check: boolean, context: PolicyContext = {}) {
  const p = await prepare(record.definition_path, employee, context);
  const marker = ownership(p, false);
  if (marker.status !== "complete") throw new Error("Incomplete specialist publication");
  if (record.definition_path !== join(p.desk, "agent.yaml") || record.profile_name !== employee) throw new Error("Specialist policy ownership conflict");
  const run = spawnSync("python3", [join(resolveFlumeRoot(), "scripts/specialist-policy-refresh.py"), ...(check ? ["--check"] : [])], {
    input: JSON.stringify({ request: { ...specialistSchedulingRequest(p.definition, resolveFlumeRoot()), definition: record.definition_path },
      purpose: p.definition.charter.purpose }), encoding: "utf8", timeout: 35_000,
    env: { ...process.env, HERMES_FLEET_HOME: p.hermesRoot, PYTHONDONTWRITEBYTECODE: "1" },
  });
  if (run.error || run.status !== 0) throw new Error(run.error?.message || run.stderr.trim() || "Specialist policy projection failed");
  return JSON.parse(run.stdout) as { changed: string[]; files: unknown[] };
}

/** No chdir, no sticky profile switch, no inherited/global inference credential. */
export async function launchSpecialist(employee: string, args: string[], cwd = process.cwd()): Promise<number> {
  let audited = await auditSpecialist(employee);
  // The employment record decides identity and memory routing: a record that disagrees with the
  // definition is refused for the operator to look at, never rewritten on the way to a launch.
  const recordDrift = audited.problems.some(problem => /^Record differs/u.test(problem));
  const placementFault = audited.problems.some(problem => problem.startsWith("Placement unreadable:") || problem.startsWith(`${employee}: `));
  if (placementFault) throw new Error(`Specialist launch refused: ${audited.problems.join("; ")}`);
  if (!audited.ok && !recordDrift) {
    // Ordinary use drifts a desk: a Hermes run re-dumps its YAML, a fleet base or catalog edit moves
    // the projection. Converge through the same onboarding refresh an operator would run; it still
    // refuses handwritten changes and foreign skills, so only benign drift heals here.
    try {
      const refreshed: any = await hireSpecialist(join(environment().home, ".agents/workforce", employee, "agent.yaml"), true, { expectedEmployee: employee });
      const replaced = refreshed?.projection?.replaced_drift;
      if (replaced?.paths?.length) process.stderr.write(`flume: ${employee}: re-rendered ${replaced.paths.length} base-owned config.yaml value(s) a Hermes migration or moved fleet base left behind (${replaced.paths.slice(0, 4).join(", ")}${replaced.paths.length > 4 ? ", ..." : ""}); previous bytes: ${replaced.backup}\n`);
    } catch (error) {
      throw new Error(`Specialist launch refused: ${audited.problems.join("; ")}; onboarding refresh failed: ${(error as Error).message}`);
    }
    audited = await auditSpecialist(employee);
  }
  if (!audited.ok) throw new Error(`Specialist launch refused: ${audited.problems.join("; ")}`);
  if (args.some(arg => {
    if (/^-p/u.test(arg)) return true;
    const option = /^--([^=]+)/u.exec(arg)?.[1];
    return Boolean(option && ["profile", "api-key", "base-url", "provider"].some(forbidden => forbidden.startsWith(option)));
  })) throw new Error("Specialist launcher refuses profile or inference overrides");
  const runtime = environment().fleetBin || "hermes";
  if (runtime !== "hermes") {
    try {
      if (!isAbsolute(runtime) || !lstatSync(runtime).isFile()) throw new Error("invalid pin");
      accessSync(runtime, constants.X_OK);
    } catch { throw new Error(`Deployment dependency: declared Hermes runtime unavailable: ${runtime}`); }
  }
  let reference: string;
  try {
    const configPath = join(audited.profile, "config.yaml");
    // Use the rendered desk source of truth; no fallback to a different
    // credential, which could silently reassign runtime attribution.
    const doc = YAML.parse(readFileSync(configPath, "utf8")) as { secrets?: { onepassword?: { env?: Record<string, string> } } };
    const ref = doc?.secrets?.onepassword?.env?.AUTOMATICAI_GATEWAY_KEY;
    if (typeof ref !== "string" || !/^op:\/\/DeLoSecrets\/yeurk5dpqkaarspvsn3cjtmkki\/hermes-[A-Za-z0-9_-]+$/u.test(ref)) throw new Error("missing member reference");
    reference = ref;
  } catch { throw new Error("Deployment dependency: generated member token reference unavailable (FLUME-39)"); }
  const gateway = spawnSync("op", ["read", reference], { encoding: "utf8", timeout: 30_000, maxBuffer: 64 * 1024 });
  if (gateway.error || gateway.status !== 0 || !gateway.stdout.trim()) throw new Error("Deployment dependency: employee member token unavailable (FLUME-39)");
  // Who this run is comes from enrolled configuration; unenrolled, inactive or unbound employees are refused here.
  const access = await employeeAccessEnv(employee, "hermes");
  // The shared scrub drops the vault token, foreign Access/run secrets and explicit-provider fallback keys; only this employee's access is added back.
  const env = employeeChildEnv(process.env, { ...access.env, HERMES_HOME: audited.profile, AUTOMATICAI_GATEWAY_KEY: gateway.stdout.trim() });
  const resultFile = resultFileFor(args, process.env);
  if (resultFile) {
    return runMeteredChat(runtime, employee, args, resultFile, { cwd: resolve(cwd), env })
      .catch(() => { throw new Error("Deployment dependency: Hermes CLI runtime unavailable"); });
  }
  return new Promise<number>((resolveExit, reject) => {
    const child = spawn(runtime, ["--profile", employee, ...args], { cwd: resolve(cwd), env, stdio: "inherit" });
    child.once("error", () => reject(new Error("Deployment dependency: Hermes CLI runtime unavailable")));
    child.once("close", (code, signal) => resolveExit(code ?? (signal ? 1 : 0)));
  });
}
