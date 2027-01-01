/**
 * The Bloodbank gate in a role's own `role.yaml`: one strict reader and one writer.
 *
 * `role.yaml` decides what the registry row says: `80-registry.sh` projects it, and `hermes.registry-parity` holds the
 * row to it. A command that switches a row off without switching this off leaves the two disagreeing, and the next
 * provision or remediation switches the employee back on.
 */

import { chmodSync, lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import YAML from "yaml";

/**
 * A role's `bloodbank.enabled`, read by a YAML parser exactly as the
 * template's 80-registry.sh reads it (StrictRoleLoader), so flume and the
 * registry writer cannot disagree:
 *
 * - absent `bloodbank` block, a null block, or no `enabled` key -> "" (the
 *   no-key-means-enabled default);
 * - the plain YAML booleans `true` / `false` -> themselves;
 * - ANY other present value -> "invalid": a quoted "false", `""`, a bare
 *   `enabled:` (null), `yes`/`True` (YAML 1.1/1.2 coercions the template
 *   refuses), a non-mapping block, a duplicated key, or a role.yaml that is not
 *   valid YAML. Callers treat "invalid" as a malformed gate, which blocks
 *   remediation and routes nothing -- the gateway's fail-closed reading.
 *
 * The line scanner stripped quotes, so `enabled: "false"` quarantined while
 * `enabled: ""` and a bare `enabled:` read as enabled; 80-registry.sh refuses
 * all three.
 */
export function roleBloodbankEnabledText(text: string): string {
  let doc: ReturnType<typeof YAML.parseDocument>;
  try {
    doc = YAML.parseDocument(text, { uniqueKeys: true });
  } catch {
    return "invalid";
  }
  if (doc.errors.length > 0) return "invalid";
  const root = doc.contents;
  if (root === null) return "";
  if (!YAML.isMap(root)) return "invalid";
  const block = root.get("bloodbank", true);
  if (block === undefined || block === null) return "";
  if (YAML.isScalar(block) && block.value === null) return "";
  if (!YAML.isMap(block)) return "invalid";
  if (!block.has("enabled")) return "";
  const node = block.get("enabled", true);
  if (
    YAML.isScalar(node) &&
    node.type === "PLAIN" &&
    typeof node.value === "boolean" &&
    (node.source === "true" || node.source === "false")
  ) {
    return node.source;
  }
  return "invalid";
}

const isMapping = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * `text` with `bloodbank.enabled` set to `enabled`, every other byte kept (a role.yaml is hand-commented). Returns
 * `text` itself when it already says so, counting an absent key as the `true` it means. Throws on a malformed gate,
 * which is a person's to fix, and when the edit would have changed anything else.
 */
export function withRoleGate(text: string, enabled: boolean): string {
  const current = roleBloodbankEnabledText(text);
  if (current === "invalid") throw new Error("bloodbank.enabled is not the strict YAML boolean true or false");
  if ((current === "" ? "true" : current) === String(enabled)) return text;
  const doc = YAML.parseDocument(text, { uniqueKeys: true });
  const before: unknown = doc.toJS();
  const block = YAML.isMap(doc.contents) ? doc.contents.get("bloodbank", true) : undefined;
  const scalar = YAML.isMap(block) ? block.get("enabled", true) : undefined;
  let next: string;
  if (YAML.isScalar(scalar) && scalar.range) {
    next = `${text.slice(0, scalar.range[0])}${enabled}${text.slice(scalar.range[1])}`;
  } else if (YAML.isMap(block) && block.range && block.flow) {
    next = `${text.slice(0, block.range[0] + 1)}enabled: ${enabled}${block.items.length ? ", " : ""}${text.slice(block.range[0] + 1)}`;
  } else if (YAML.isMap(block) && block.range) {
    const line = text.lastIndexOf("\n", block.range[0] - 1) + 1;
    next = `${text.slice(0, line)}${text.slice(line, block.range[0])}enabled: ${enabled}\n${text.slice(line)}`;
  } else if (block === undefined) {
    next = `${text}${text === "" || text.endsWith("\n") ? "" : "\n"}bloodbank:\n  enabled: ${enabled}\n`;
  } else {
    doc.set("bloodbank", doc.createNode({ enabled }));
    next = String(doc);
  }
  const root = isMapping(before) ? before : {};
  const expected = { ...root, bloodbank: { ...(isMapping(root.bloodbank) ? root.bloodbank : {}), enabled } };
  const proven = YAML.parseDocument(next, { uniqueKeys: true });
  if (proven.errors.length || !isDeepStrictEqual(proven.toJS(), expected)) throw new Error("setting bloodbank.enabled would have changed something else");
  return next;
}

/**
 * Set the gate in the role.yaml at `path`: a regular file only, replaced whole, mode kept. Returns what the file says
 * now. People and other sessions edit this file while flume runs, so it is read again right before the replace, and
 * an edit that landed in between is carried over instead of overwritten.
 */
export function writeRoleGate(path: string, enabled: boolean): string {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const stat = lstatSync(path);
    if (!stat.isFile()) throw new Error(`${path} is not a regular file`);
    const text = readFileSync(path, "utf8");
    const next = withRoleGate(text, enabled);
    if (next === text) return text;
    const temporary = join(dirname(path), `.${basename(path)}.gate-${randomUUID()}.tmp`);
    try {
      writeFileSync(temporary, next, { flag: "wx" });
      chmodSync(temporary, stat.mode & 0o777);
      if (lstatSync(path).ino !== stat.ino || readFileSync(path, "utf8") !== text) continue;
      renameSync(temporary, path);
      return next;
    } finally {
      rmSync(temporary, { force: true });
    }
  }
  throw new Error(`${path} keeps changing while it is being written; run this again when nobody is editing it`);
}
