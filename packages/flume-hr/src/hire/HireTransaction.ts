import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import YAML from "yaml";
import { listReceipts, retireReceipts } from "@delorenj/skillex";
import { resolveFleetHomeDir } from "../kernel/fleet-paths";
import { normalizeAgentRole } from "../kernel/paths";
import { skillDiagnostics } from "../parity/skills";
import { withRegistryLock } from "../workforce/role";
import { copierRegistryPath, updateRegistryDocumentUnlocked } from "./PreserveRegistryComments";
import { existingRoleDirectoryBlockers } from "./ValidateHermesOptions";
import type { HermesAgentContext } from "./types";

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** One employee's entry in a shared store before the hire: present (with its value) or not. */
interface Entry { present: boolean; value?: unknown }
const entryOf = (map: unknown, id: string): Entry =>
  isObject(map) && Object.hasOwn(map, id) ? { present: true, value: map[id] } : { present: false };
const sameEntry = (a: Entry, b: Entry): boolean => a.present === b.present && isDeepStrictEqual(a.value, b.value);

export interface HireRollback {
  /** What the failed hire had written and this rollback removed or put back. */
  undone: string[];
  /** What it could not put back, or deliberately left. Never empty when a retry would still be refused. */
  left: string[];
}

function occupied(path: string): boolean {
  try { lstatSync(path); return true; } catch { return false; }
}

/** Every path under `root`, deepest first, relative to it. Symlinks are leaves. */
function contents(root: string, directory = root): string[] {
  const paths: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) paths.push(...contents(root, path));
    paths.push(relative(root, path));
  }
  return paths;
}

function replaceFile(path: string, text: string): void {
  const temporary = join(dirname(path), `.${basename(path)}.hire-rollback-${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, text, { encoding: "utf8", flag: "wx", mode: statSync(path).mode & 0o777 });
    renameSync(temporary, path);
  } finally { rmSync(temporary, { force: true }); }
}

/**
 * The part of a NEW hire that is all or nothing.
 *
 * Opened after the effect-free validation, before the first write. Until the role declaration is
 * projected, a failure puts back exactly what this hire wrote: its role directory, its
 * `.project.json` agent, its registry row, its org.yaml membership and its desk. Entries belonging
 * to anyone else are never rewritten from a stale copy: each shared store is re-read (under the
 * registry lock for the fleet's two) and only this employee's entry changes.
 *
 * Outside the boundary, on purpose:
 *   - `~/.config/hermes-agent-template/config.toml` and `fleet.env`: shared host bootstrap, idempotent.
 *   - `.project.json` `ticket_provider`: a board already created at the provider stays recorded, so
 *     the retry binds to it instead of creating a second one.
 *   - Provider-side effects: the board, a stored Telegram token, the member gateway key.
 *   - Everything after the projection. A complete desk whose gateway key or audit failed is kept and
 *     finished with `flume onboard <role>`.
 *   - A hire over an occupied role (`--force`), and a process killed before it can roll back.
 */
export class HireTransaction {
  private constructor(
    private readonly agentId: string,
    private readonly targetDir: string,
    private readonly roleDir: string,
    private readonly desks: string[],
    private readonly registryPath: string,
    private readonly orgPath: string,
    private readonly before: {
      /** Placeholders and directories that were already there, relative to `targetDir`. */
      roleContents: Set<string>; parents: Set<string>; desks: Set<string>;
      manifest: { text: string; agents: boolean; entry: Entry } | undefined;
      registry: Entry; membership: Map<string, boolean>;
    },
  ) {}

  /** Undefined when there is nothing to protect (dry run) or no clean state to return to (occupied role). */
  static begin(ctx: HermesAgentContext): HireTransaction | undefined {
    if (ctx.dryRun || !ctx.agentId || !ctx.profileName) return undefined;
    const roleDir = join(ctx.targetDir, "agents", "hermes", normalizeAgentRole(ctx.role ?? "pm"));
    if (existingRoleDirectoryBlockers(roleDir).length) return undefined;
    const fleet = resolveFleetHomeDir();
    const registryPath = copierRegistryPath(process.env);
    const orgPath = process.env.HERMES_ORG_PATH ?? join(fleet, "org.yaml");
    // The template seats the profile under ~/.hermes, the projection under the fleet home: one place unless a host moved one.
    const desks = [...new Set([fleet, join(homedir(), ".hermes")].map((root) => join(root, "profiles", ctx.profileName!)))];
    const parents = ["agents", join("agents", "hermes"), relative(ctx.targetDir, roleDir)];
    const manifestPath = join(ctx.targetDir, ".project.json");
    const text = existsSync(manifestPath) ? readFileSync(manifestPath, "utf8") : undefined;
    const manifest = text === undefined ? undefined : JSON.parse(text) as Json;
    const registry = existsSync(registryPath) ? YAML.parse(readFileSync(registryPath, "utf8")) as Json | null : null;
    return new HireTransaction(ctx.agentId, ctx.targetDir, roleDir, desks, registryPath, orgPath, {
      roleContents: new Set(existsSync(roleDir) ? contents(roleDir) : []),
      parents: new Set(parents.filter((path) => existsSync(join(ctx.targetDir, path)))),
      desks: new Set(desks.filter(occupied)),
      manifest: text === undefined ? undefined : { text, agents: Object.hasOwn(manifest!, "agents"), entry: entryOf(manifest!.agents, ctx.agentId) },
      registry: entryOf(registry?.agents, ctx.agentId),
      membership: membershipOf(orgPath, ctx.agentId),
    });
  }

  /** Never throws: the hire's own failure stays the headline, and a part that would not undo is named. */
  async rollback(): Promise<HireRollback> {
    const result: HireRollback = { undone: [], left: [] };
    const attempt = async (what: string, undo: () => boolean | Promise<boolean>): Promise<void> => {
      try { if (await undo()) result.undone.push(what); }
      catch (error) { result.left.push(`${what}: ${error instanceof Error ? error.message : String(error)}`); }
    };
    // The records first: a leftover directory is visible, a row for nobody is a ghost employee.
    await attempt(`registry row ${this.agentId}`, () => withRegistryLock(this.registryPath, async () => this.restoreRow()));
    await attempt(`org.yaml membership of ${this.agentId}`, () => withRegistryLock(this.registryPath, async () => this.restoreMembership()));
    await attempt(`.project.json agent ${this.agentId}`, () => this.restoreManifest());
    for (const desk of this.desks) {
      if (this.before.desks.has(desk)) result.left.push(`desk ${desk} was there before this hire: kept, and it may have been updated`);
      else await attempt(`desk ${desk}`, () => {
        if (!occupied(desk)) return false;
        rmSync(desk, { recursive: true, force: true });
        return true;
      });
      // Skillex remembers the exact directory it filled and refuses a recreated one, so the record of a
      // removed desk would refuse the retry. Skillex retires its own receipt (and keeps a backup).
      if (!this.before.desks.has(desk) && !occupied(desk)) await attempt(`Skillex receipt of ${desk}`, () => retireReceipt(join(desk, "skills")));
    }
    await attempt(`role directory ${relative(this.targetDir, this.roleDir)}`, () => this.removeRole());
    return result;
  }

  private restoreRow(): boolean {
    const { registry } = this.before;
    if (!existsSync(this.registryPath)) return false;
    const live = YAML.parse(readFileSync(this.registryPath, "utf8")) as Json | null;
    if (sameEntry(entryOf(live?.agents, this.agentId), registry)) return false;
    return updateRegistryDocumentUnlocked(this.registryPath, (doc) => {
      const current = doc.toJS() as { agents: Json };
      const agents = { ...current.agents };
      if (registry.present) { doc.setIn(["agents", this.agentId], doc.createNode(registry.value)); agents[this.agentId] = registry.value; }
      else { doc.deleteIn(["agents", this.agentId]); delete agents[this.agentId]; }
      // Prove the surgery before it reaches disk: this one row, nothing else.
      if (!isDeepStrictEqual(YAML.parse(String(doc)), { ...current, agents })) throw new Error("refusing to write: undoing the row would have changed something else");
    });
  }

  private restoreMembership(): boolean {
    if (!existsSync(this.orgPath)) return false;
    // org.yaml is a symlink to a tracked file on the live fleet: edit the file, keep the link.
    const path = realpathSync(this.orgPath);
    const source = readFileSync(path, "utf8");
    const doc = YAML.parseDocument(source, { uniqueKeys: true });
    if (doc.errors.length) throw doc.errors[0];
    const departments = doc.get("departments", true);
    if (!YAML.isSeq(departments)) return false;
    let changed = false;
    for (const item of departments.items) {
      if (!YAML.isMap(item)) continue;
      const members = item.get("members", true);
      const was = this.before.membership.get(String(item.get("id"))) ?? false;
      const index = YAML.isSeq(members) ? members.items.findIndex((member) => String(member) === this.agentId) : -1;
      if (was === (index >= 0)) continue;
      if (was) item.addIn(["members"], this.agentId);
      else item.deleteIn(["members", index]);
      changed = true;
    }
    if (changed) replaceFile(path, String(doc));
    return changed;
  }

  private restoreManifest(): boolean {
    const path = join(this.targetDir, ".project.json");
    if (!existsSync(path)) return false;
    const text = readFileSync(path, "utf8");
    const manifest = JSON.parse(text) as Json;
    const { manifest: before } = this.before;
    const entry = before?.entry ?? { present: false };
    if (sameEntry(entryOf(manifest.agents, this.agentId), entry)) return false;
    const agents = manifest.agents as Json;
    if (entry.present) agents[this.agentId] = entry.value;
    else delete agents[this.agentId];
    if (!Object.keys(agents).length && !before?.agents) delete manifest.agents;
    // Nothing else changed meanwhile: give the file its own bytes back, not a reformatted copy.
    const own = before && isDeepStrictEqual(manifest, JSON.parse(before.text));
    replaceFile(path, own ? before.text : `${JSON.stringify(manifest, null, 2)}\n`);
    return true;
  }

  private removeRole(): boolean {
    let changed = false;
    if (existsSync(this.roleDir)) {
      for (const path of contents(this.roleDir)) {
        if (this.before.roleContents.has(path)) continue;
        rmSync(join(this.roleDir, path), { recursive: true, force: true });
        changed = true;
      }
    }
    // Then the directories this hire created, innermost first, and only while they are empty.
    for (const path of [relative(this.targetDir, this.roleDir), join("agents", "hermes"), "agents"]) {
      const directory = join(this.targetDir, path);
      if (this.before.parents.has(path)) break;
      if (!existsSync(directory)) continue; // Copier removes a directory it made itself when one of its tasks fails.
      if (readdirSync(directory).length) break;
      rmdirSync(directory);
      changed = true;
    }
    return changed;
  }
}

async function retireReceipt(skillsRoot: string): Promise<boolean> {
  const listed = await listReceipts({ namespace: "profiles" });
  if (!listed.ok || !listed.data) throw new Error(skillDiagnostics(listed.findings).join("; "));
  const ids = listed.data.receipts.filter((receipt) => receipt.activationRoot === skillsRoot).map((receipt) => receipt.id);
  if (!ids.length) return false;
  const retired = await retireReceipts({ targets: ids, apply: true });
  if (!retired.ok || retired.data?.retired.length !== ids.length) throw new Error(skillDiagnostics(retired.findings).join("; ") || "Skillex kept it");
  return true;
}

function membershipOf(orgPath: string, agentId: string): Map<string, boolean> {
  if (!existsSync(orgPath)) return new Map();
  const org = YAML.parse(readFileSync(orgPath, "utf8")) as { departments?: unknown } | null;
  return new Map((Array.isArray(org?.departments) ? org.departments : []).filter(isObject)
    .map((department) => [String(department.id), Array.isArray(department.members) && department.members.map(String).includes(agentId)]));
}
