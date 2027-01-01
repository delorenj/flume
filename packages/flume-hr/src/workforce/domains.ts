import { realpathSync } from "node:fs";
import { basename } from "node:path";
import { registryRequest, resolveRegistryLocation } from "../kernel/registryClient";
import { liveBankList } from "./recall-banks";
import type { AgentWorkspace, NamedAgentContract } from "./types";

/**
 * A specialist's working roots and project recall banks, derived from the registered domains it runs (FLUME-146).
 *
 * `domains: [midi]` in agent.yaml is a back-pointer. The project registry owns the edges (`pj domain link`), so
 * linking a project to the domain reaches its specialist on the next onboard or launch and nobody edits agent.yaml.
 * Nothing derived is written back into the definition: hand-written workspaces and recall banks come first and win.
 *
 * Nothing here is fatal. An unknown domain, or one that names another specialist, warns and derives nothing. A
 * registry that cannot be read keeps the last derivation the desk recorded, so an outage is not reported as drift.
 */
export const MAX_WORKSPACES = 12;
/** Recall spends one shared token budget across every bank, so a derived bank stops being worth its share past this. */
export const MAX_RECALL_BANKS = 7;

export interface DomainDerivation {
  /** The declared domain ids this derivation answers. */
  domains: string[];
  /** Workspaces added after the hand-written ones. */
  workspaces: AgentWorkspace[];
}
export interface DomainBinding extends DomainDerivation {
  /** registry: read now. recorded: the registry was unreadable, the desk's last derivation stands. none: neither. */
  source: "registry" | "recorded" | "none";
  warnings: string[];
}

interface RegistryEntry { name?: unknown; repo_path?: unknown; domains?: unknown; domain?: { specialist?: unknown; about?: unknown; projects?: unknown } }
type Registry = { domains?: Record<string, RegistryEntry>; projects?: Record<string, RegistryEntry> };

const absolute = (path: string, home: string): string => (path.startsWith("~/") ? `${home}/${path.slice(2)}` : path).replace(/\/+$/u, "");
const own = <T>(map: Record<string, T> | undefined, key: string): T | undefined => map && Object.hasOwn(map, key) ? map[key] : undefined;
const repoPath = (entry?: RegistryEntry): string | undefined => typeof entry?.repo_path === "string" && entry.repo_path.startsWith("/") ? entry.repo_path : undefined;

/** The derivation a desk recorded, when it answers the same domains. */
function recordedFor(domains: string[], recorded: unknown): DomainDerivation | undefined {
  const value = recorded as Partial<DomainDerivation> | undefined;
  return Array.isArray(value?.domains) && Array.isArray(value.workspaces) && value.domains.join("\n") === domains.join("\n")
    ? value as DomainDerivation : undefined;
}

export function deriveDomains(definition: NamedAgentContract, home: string, recorded?: unknown): DomainBinding | undefined {
  const domains = definition.domains ?? [];
  if (!domains.length) return undefined;
  const last = recordedFor(domains, recorded);
  let registry: Registry;
  try { registry = registryRequest<Registry>(resolveRegistryLocation(), "GET", "/v1/registry"); }
  catch (error) {
    const warnings = [`domains ${domains.join(", ")} not read, ${last ? "keeping the last derived workspaces" : "using only what agent.yaml declares"}: ${(error as Error).message}`];
    return last ? { ...last, source: "recorded", warnings } : { domains, workspaces: [], source: "none", warnings };
  }

  const warnings: string[] = [];
  const candidates: Array<{ path: string; note: string }> = [];
  for (const id of domains) {
    const entry = own(registry.domains, id);
    if (!entry) { warnings.push(`domain "${id}" is not in the project registry; nothing derived from it (pj domain list)`); continue; }
    const specialist = entry.domain?.specialist;
    if (specialist !== definition.id) {
      warnings.push(`domain "${id}" names ${typeof specialist === "string" ? `"${specialist}"` : "no one"} as its specialist, not "${definition.id}"; nothing derived from it (fix domain.specialist or this agent.yaml)`);
      continue;
    }
    const homePath = repoPath(entry);
    if (homePath) candidates.push({ path: homePath, note: `Home of your ${id} domain; read its AGENTS.md first.` });
    for (const project of Array.isArray(entry.domain?.projects) ? entry.domain.projects : []) {
      const path = typeof project === "string" ? repoPath(own(registry.projects, project)) : undefined;
      if (path) candidates.push({ path, note: `Project in your ${id} domain; its own PM owns the work there.` });
      else warnings.push(`domain "${id}" links project "${String(project)}", which the registry cannot place on disk; skipped`);
    }
  }

  const declared = definition.workspaces ?? [];
  const seen = new Set(declared.map(item => absolute(item.path, home)));
  const personal = definition.memory.write_bank;
  const banks = new Set([...(definition.memory.recall_banks ?? []), ...declared.flatMap(item => item.bank ? [item.bank] : [])].filter(bank => bank !== personal));
  const { banks: live } = liveBankList();
  /** The project's bank is its repo basename. Hand-written spelling wins, then the live list's exact case. */
  const bankFor = (path: string): string | undefined => {
    const name = basename(path), same = (bank: string) => bank.toLowerCase() === name.toLowerCase();
    if (banks.has(name)) return name;
    const written = [...banks].find(same);
    if (written) return written;
    if (!live) { const before = last?.workspaces.find(item => item.path === path); return before ? before.bank : name; }
    if (live.has(name)) return name;
    const near = [...live].filter(same);
    return near.length === 1 ? near[0] : undefined;
  };

  const workspaces: AgentWorkspace[] = [];
  const unplaced: string[] = [], unbanked: string[] = [];
  for (const { path: raw, note } of candidates) {
    const path = absolute(raw, home);
    if (seen.has(path)) continue;
    seen.add(path);
    if (declared.length + workspaces.length >= MAX_WORKSPACES) { unplaced.push(path); continue; }
    const bank = bankFor(path);
    const fits = bank !== undefined && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(bank) && (banks.has(bank) || banks.size < MAX_RECALL_BANKS);
    if (bank && !fits) unbanked.push(bank);
    if (fits) banks.add(bank);
    workspaces.push({ path, ...(fits ? { bank } : {}), note });
  }
  if (unplaced.length) warnings.push(`only ${MAX_WORKSPACES} workspaces fit; left out: ${unplaced.join(", ")}`);
  if (unbanked.length) warnings.push(`already recalls from ${banks.size} banks (derived banks stop at ${MAX_RECALL_BANKS}); listed without their memory bank: ${unbanked.join(", ")}`);
  return { domains, workspaces, source: "registry", warnings };
}

/** A domain that serves a project, as that project's PM needs to know it. */
export interface ProjectDomain { name: string; specialist: string; about: string }

/**
 * The domains serving the project checked out at `repoRoot` (FLUME-147), in registry order.
 *
 * `undefined` means unknown: the registry cannot be read, or it has no project at this path (a worktree, a repository
 * not registered yet). Unknown is never "none", so an outage cannot take the specialists out of a PM's instructions.
 * A domain nobody runs is left out, because there is no one to reach.
 */
export function domainsServing(repoRoot: string): ProjectDomain[] | undefined {
  let registry: Registry;
  try { registry = registryRequest<Registry>(resolveRegistryLocation(), "GET", "/v1/registry"); }
  catch { return undefined; }
  const root = realPath(repoRoot);
  const project = Object.values(registry.projects ?? {}).find((entry) => { const path = repoPath(entry); return path !== undefined && realPath(path) === root; });
  if (!project) return undefined;
  return (Array.isArray(project.domains) ? project.domains : []).flatMap((id) => {
    const entry = own(registry.domains, String(id));
    const specialist = entry?.domain?.specialist;
    if (!entry || typeof specialist !== "string" || !specialist) return [];
    return [{ name: oneLine(entry.name) || String(id), specialist, about: headline(oneLine(entry.domain?.about)) }];
  });
}

const realPath = (path: string): string => { try { return realpathSync(path); } catch { return path.replace(/\/+$/u, ""); } };
/** Registry prose goes into a markdown list: one line, and nothing that could open or close a generated section. */
const oneLine = (value: unknown): string => typeof value === "string" ? value.replace(/<!--|-->/gu, "").replace(/\s+/gu, " ").trim() : "";

const HEADLINE_MAX = 160;
/**
 * What a domain covers, in one line. `about` is written for routing and runs long, so keep the part before its first
 * colon when that says something, else the first sentence, cut at a comma. A PM's SOUL is tracked in its project's
 * repository, which may be public: the rest of `about` stays in the registry.
 */
function headline(about: string): string {
  const sentence = about.split(/\.\s/u)[0]!.replace(/\.$/u, "");
  const lead = sentence.split(/:\s/u)[0]!;
  const text = lead.split(" ").length >= 4 ? lead : sentence;
  if (text.length <= HEADLINE_MAX) return text;
  const cut = text.slice(0, HEADLINE_MAX);
  return cut.slice(0, cut.includes(",") ? cut.lastIndexOf(",") : cut.lastIndexOf(" "));
}
