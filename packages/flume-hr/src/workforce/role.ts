import {existsSync, readFileSync, mkdirSync, lstatSync} from "node:fs";
import {join, dirname, resolve} from "node:path";
import {homedir} from "node:os";
import {spawnSync} from "node:child_process";
import YAML from "yaml";
import {resolveFlumeRoot} from "../kernel/paths";
import {withFileLock} from "../kernel/file-lock";
import {resolveAgentRegistryPath} from "../kernel/fleet-paths";
import {placementProblems, projectPlacement} from "./placement";
import {validateRoleDeclaration, type RoleDeclaration} from "./validator";
import {applyRoleSelection, auditRoleSelection, planRoleSelection, preflightRoleSelection, previewRoleSelection, resolveRoleLoadout, roleSelectionManifest, type RoleSelectionPreview, type RoleSelectionResult, type SelectionContext} from "./selection";
import type {ResolvedSkill, ValidationOptions} from "./types";

export interface RoleProjectionOptions extends ValidationOptions {
  fleetRoot?: string; registryPath?: string; orgPath?: string; deskPath?: string; renderer?: string;
  catalogPath?: string; catalogModels?: string[]; dryRun?: boolean;
  /** XDG state home for Skillex's profile receipts and locks (defaults to the environment's). */
  stateHome?: string;
}
export interface RoleProjectionResult {
  department: string|undefined; reports_to: string|undefined; skills: ResolvedSkill[]; chain?: unknown; overrides: string[];
  /** The Skillex selection that carries the loadout (null for a role without one). */
  selection: RoleSelectionResult|RoleSelectionPreview|null; fallback_surface?: string;
}
function read(path:string): any {return existsSync(path) ? YAML.parse(readFileSync(path,"utf8")) ?? {} : {};}
function paths(options:RoleProjectionOptions) {
  const home=options.home ?? homedir(), fleet=options.fleetRoot ?? process.env.HERMES_FLEET_HOME ?? join(home,".hermes");
  return {home,fleet,registry:options.registryPath ?? resolveAgentRegistryPath(process.env,home,fleet),
    org:options.orgPath ?? process.env.HERMES_ORG_PATH ?? join(fleet,"org.yaml")};
}
function selectionContext(options:RoleProjectionOptions, p:ReturnType<typeof paths>): SelectionContext {
  return {hermesRoot:p.fleet,home:p.home,...(options.skillexRoot?{skillexRoot:options.skillexRoot}:{}),...(options.stateHome?{stateHome:options.stateHome}:{})};
}
/** Every problem between the role's skills loadout and what Skillex projects into its desk. */
export async function auditRoleSkills(profile:string, profileDir:string, declaration:RoleDeclaration, options:RoleProjectionOptions={}) {
  if(!declaration.skills) return [];
  return auditRoleSelection(profile,profileDir,declaration.skills,selectionContext(options,paths(options)));
}
/** Does the declared loadout resolve against the live Skillex catalog? Async because Skillex is. */
export async function skillsProblems(role:RoleDeclaration, employee:string, options:RoleProjectionOptions={}): Promise<string[]> {
  if(!role.skills) return [];
  try {await resolveRoleLoadout(role.skills,selectionContext(options,paths(options)));return [];}
  catch(error){return [`${employee}: skills loadout does not resolve: ${(error as Error).message}`];}
}
/**
 * Does this role hand work to workers (and so need delegation, terminal and file on unattended turns)?
 * PMs, EMs and every director: Jarad 2026-11-15, "a director needs root tools", after an MCP-only pin
 * left tolt-director unable to read its ticket. That holds for any director title (hr-director,
 * context-director, director-of-communications, ...), not only the bare `director` role.
 * Hire no longer narrows anyone else (2026-12-11); this only decides who is GUARANTEED the tools.
 */
export function roleDelegatesWorkers(role: RoleDeclaration): boolean {
  return ["pm", "em"].includes(role.role) || role.role.split("-").includes("director")
    || role.behavior?.delegate_all_code_changes === true;
}
export function readRoleDeclaration(root:string, role:string, post="", profile=post): RoleDeclaration {
  if (!/^[a-z0-9][a-z0-9_-]*$/u.test(role)) throw new Error("Unsafe role filename");
  const path=join(root,"roles",`${role}.md`);
  const fallback=join(root,"roles","_default.md");
  const raw=readFileSync(existsSync(path)?path:fallback,"utf8");
  const front=/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw)?.[1];
  if(front===undefined) throw new Error(`roles/${role}.md has no frontmatter`);
  const doc=YAML.parseDocument(front,{uniqueKeys:true});
  if(doc.errors.length) throw new Error(doc.errors[0]!.message);
  return validateRoleDeclaration({...doc.toJS(),role},post,profile);
}
/** A role file that carries `retired:` in its frontmatter: no new hire, no composed SOUL. */
export interface RetiredRole { role: string; since: string; superseded_by: string; message: string }
/**
 * Is `roles/<role>.md` retired? A retired role keeps its file (history, deployed desks) but its body
 * is a notice and its frontmatter says `retired: {since, superseded_by}`. `flume hire|onboard`
 * refuse it, and the composer refuses to render it, with the same pointer. Returns undefined for a
 * live role, a role with no file of its own, or a file that cannot be read (never throws).
 */
export function retiredRole(root:string, role:string): RetiredRole|undefined {
  if (!/^[a-z0-9][a-z0-9_-]*$/u.test(role)) return undefined;
  const path=join(root,"roles",`${role}.md`);
  if (!existsSync(path)) return undefined;
  try {
    const front=/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(readFileSync(path,"utf8"))?.[1];
    if (front===undefined) return undefined;
    const retired=(YAML.parse(front) ?? {}).retired;
    if (retired===null || typeof retired!=="object" || Array.isArray(retired)) return undefined;
    const since=String(retired.since ?? ""), superseded=String(retired.superseded_by ?? "pm");
    return {role,since,superseded_by:superseded,message:
      `Role "${role}" is retired${since?` (${since})`:""}: launch mode on a single PM replaced it. ${
        role==="em"?"Convert an existing em desk to pm (docs/launch-mode.md, \"em to pm conversion\"), do not hire a new one.":
        `Hire a pm instead (${superseded}); declare the launch in the repo's .launch.yaml and run \`flume launch enable <repo>\`.`}`};
  } catch { return undefined; }
}
export function gatewayCatalog(options:RoleProjectionOptions={}): Set<string> {
  if(options.catalogModels) return new Set(options.catalogModels);
  const {home}=paths(options);
  const path=options.catalogPath ?? process.env.FLUME_GATEWAY_CATALOG ?? join(home,"docker/stacks/ai/newapi/ops/routes.json");
  const raw=JSON.parse(readFileSync(path,"utf8"));
  return new Set((raw.routes ?? raw).map((r:any)=>typeof r==="string"?r:r.id));
}
export function declarationProblems(role:RoleDeclaration, employee:string, options:RoleProjectionOptions={}): string[] {
  const {registry,org}=paths(options);
  const problems:string[]=[];
  if(!role.department) problems.push(`${employee}: no department declared`);
  problems.push(...placementProblems(employee,role,{registry,org},false));
  if(role.skills) {try {roleSelectionManifest(role.skills);} catch(error){problems.push(`${employee}: ${(error as Error).message}`);}}
  if(role.chain) {
    try {const catalog=gatewayCatalog(options);for(const route of role.chain) if(!catalog.has(route)) problems.push(`${employee}: chain route ${route} absent from gateway catalog`);}
    catch(error){problems.push(`${employee}: gateway catalog unavailable: ${(error as Error).message}`);}
  }
  return problems;
}
export async function withRegistryLock<T>(path:string, action:()=>Promise<T>):Promise<T> {
  mkdirSync(dirname(path),{recursive:true});
  const lock=path+'.lock';
  if(existsSync(lock)&&lstatSync(lock).isSymbolicLink()) throw new Error(`Refusing registry lock symlink ${lock}`);
  // flock(1) where it exists (Linux, unchanged); python3's fcntl.flock on a host without it (macOS).
  // Both take flock(2) on the same `<path>.lock`, so they exclude each other and the template's writers.
  return withFileLock(lock,action);
}
export async function projectRoleDeclaration(input:unknown, employee:string, profile:string, options:RoleProjectionOptions={}): Promise<RoleProjectionResult> {
  if(options.dryRun) return projectUnlocked(input,employee,profile,options);
  return withRegistryLock(paths(options).registry,()=>projectUnlocked(input,employee,profile,options));
}
async function projectUnlocked(input:unknown, employee:string, profile:string, options:RoleProjectionOptions={}): Promise<RoleProjectionResult> {
  const role=validateRoleDeclaration(input,employee,profile), p=paths(options);
  const errors=declarationProblems(role,employee,options);if(errors.length) throw new Error(errors.join("; "));
  const department=read(p.org).departments.find((d:any)=>d.id===role.department);
  const superior=role.reports_to ?? department.manager;
  const desk=options.deskPath ?? join(p.fleet,"profiles",profile);
  if(existsSync(desk)&&lstatSync(desk).isSymbolicLink()) throw new Error("desk must be a real directory");
  const selected=selectionContext(options,p);
  // Skillex projects into <hermes root>/profiles/<profile> and nowhere else: a loadout is
  // never delivered through a second directory the desk would have to be told about.
  if(role.skills&&resolve(desk)!==resolve(join(p.fleet,"profiles",profile))) throw new Error(`skills loadout: Skillex projects into ${join(p.fleet,"profiles",profile)}, not ${desk}`);
  const plan=role.skills ? await planRoleSelection(desk,role.skills,selected) : undefined;
  const skills=plan?.skills ?? [];
  const flume=resolveFlumeRoot();
  if(role.chain && !options.catalogModels) {
    const current=read(join(desk,"config.yaml"));
    const reference=current.secrets?.onepassword?.env?.AUTOMATICAI_GATEWAY_KEY;
    const check=spawnSync("python3",[join(flume,"scripts/role-catalog-check.py")],{input:JSON.stringify({chain:role.chain,reference}),encoding:"utf8",timeout:40_000});
    if(check.status!==0) throw new Error(String(check.stderr).trim()||"Authenticated catalog check failed");
  }
  // Read-only, so a dry run reports the refusal a real run would hit (and a real run hits it before any change).
  if(plan) await preflightRoleSelection(profile,desk,selected);
  if(options.dryRun) return {department:role.department,reports_to:superior,skills,chain:role.chain??null,overrides:[],selection:plan?await previewRoleSelection(profile,plan,selected):null};
  // 0700 is what Hermes gives a home on first load; a later change would read as another desk to Skillex.
  mkdirSync(desk,{recursive:true,mode:0o700});
  // A loadout makes the desk strict: discovery is pinned to the Skillex projection before Skillex
  // writes it (a strict sync refuses a generated config that still lists external roots).
  const configured=spawnSync("python3",[join(flume,"scripts/role-profile-config.py"),options.renderer??join(flume,"templates/hermes-agent/scripts/hermes-profile-config.py"),profile],
    {input:JSON.stringify({chain:role.chain,strict_skills:Boolean(role.skills),delegate_workers:roleDelegatesWorkers(role)}),encoding:"utf8",timeout:35_000,env:{...process.env,HERMES_FLEET_HOME:p.fleet}});
  if(configured.status!==0) throw new Error(`Role config projection failed: ${configured.stderr}`);
  const selection=plan ? await applyRoleSelection(profile,plan,selected) : null;
  projectPlacement(employee,{department:role.department!,reports_to:role.reports_to},{registry:p.registry,org:p.org});
  return {department:role.department,reports_to:superior,skills,selection,...JSON.parse(configured.stdout)};
}
