/**
 * The routing half of the Hermes registry, for a reader that must not see the rest (FLUME-129).
 *
 * The n8n Bloodbank node reads ~/.hermes/agents-registry.yaml off the host. In a container it cannot, and it should
 * not: the registry also holds checkout paths, vault references, chat ids and identities. This module answers the
 * three questions routing needs (who answers for this repo, may fleet commands reach them, which boards do they
 * claim) as one closed document (contracts/hermes-routing.schema.json), and serves it to callers holding a token.
 *
 * It owns no second opinion: eligibility, board ids and scope labels come from board-routing.ts, the same rules the
 * node applies, and where the node's two resolvers differ the gateway's own exact check decides. A registry it cannot read whole gives no answer at all, never a partial or an older one; keeping the
 * last good answer through an outage is the reader's job, because only the reader knows how old its copy is.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import YAML from "yaml";
import { claimedBoards, fleetEligibility, scopeLabelsOf, type EligibilityCode, type Row } from "./board-routing";
import { hermesRoutingProblems } from "./validator";

export const ROUTING_CONTRACT = "flume.hermes-routing.v1";
export const ROUTING_PATH = "/v1/hermes-routing";
export const ROUTING_PORT = 8797;
/** The SHA-256 digests (hex) of the one or two tokens that may read: two only while a token is being replaced. */
export const ROUTING_TOKENS_ENV = "FLUME_ROUTING_TOKEN_SHA256";
/** A shorter token is refused even when its digest is configured, so a guessable one can never be put into service. */
export const ROUTING_TOKEN_MIN = 32;

const AGENT_ID = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u;

export interface RoutingAgent {
  agent_id: string;
  repo: string | null;
  fleet: { eligible: boolean; reason: EligibilityCode };
  board: { ids: string[]; workspace?: string; identifier?: string; scope_labels: string[]; scope_default: boolean } | null;
}
export interface HermesRouting {
  contract: typeof ROUTING_CONTRACT;
  provenance: { owner: "flume"; source: "hermes-agents-registry"; source_schema_version: 1; source_sha256: string; read_at: string };
  precedence: { fleet_activation: "canonical"; board_claims: "fallback"; board_claims_yield_to: "pjangler-project-registry" };
  agents: RoutingAgent[];
}

export type RoutingErrorCode = "registry-unavailable" | "registry-malformed";
/** `message` may name a row and a field, never a value or a path: it reaches the service log, and only `code` a caller. */
export class RoutingProjectionError extends Error {
  constructor(readonly code: RoutingErrorCode, message: string) { super(message); this.name = "RoutingProjectionError"; }
}
const malformed = (message: string) => new RoutingProjectionError("registry-malformed", message);

const mapping = (value: unknown): Row | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Row) : undefined;
/** A scalar the node reads as text: a blank one is absent, and a number (an unquoted `identifier: 33`) is its digits. */
const text = (value: unknown): string | undefined =>
  (typeof value === "string" || (typeof value === "number" && Number.isFinite(value))) && String(value).trim() ? String(value).trim() : undefined;
const isText = (value: unknown) => value === undefined || value === null || typeof value === "string" || (typeof value === "number" && Number.isFinite(value));

/** The row's `plane` block. A claim written in a shape nobody reads would look like no claim at all, so it is refused. */
function planeOf(id: string, row: Row): Row | undefined {
  if (row.plane === undefined || row.plane === null) return undefined;
  const plane = mapping(row.plane);
  if (!plane) throw malformed(`the plane block of ${id} is not a mapping`);
  for (const field of ["project_id", "board_id", "workspace", "identifier"]) {
    if (!isText(plane[field])) throw malformed(`plane.${field} of ${id} is not text`);
  }
  const labels = plane.scope_label ?? plane.scope_labels ?? [];
  if (!(Array.isArray(labels) ? labels : [labels]).every((label) => typeof label === "string")) throw malformed(`a scope label of ${id} is not text`);
  if (plane.scope_default !== undefined && plane.scope_default !== null && typeof plane.scope_default !== "boolean") throw malformed(`plane.scope_default of ${id} is not true or false`);
  return plane;
}

/**
 * The board rules forgive a padded target and a numeric profile; the repo rules and the gateway, which has the last
 * word on every command, do not. One verdict has to hold for all three, so it is the gateway's.
 */
function fleetVerdict(id: string, row: Row): RoutingAgent["fleet"] {
  const { eligible, code } = fleetEligibility(id, row);
  if (eligible && typeof row.profile_name !== "string") return { eligible: false, reason: "no-profile" };
  if (eligible && mapping(row.bloodbank)?.target_agent_id !== id) return { eligible: false, reason: "target-mismatch" };
  return { eligible, reason: code };
}

/** Project exact registry bytes. Throws rather than answer from a registry any part of which it does not understand. */
export function projectHermesRouting(source: string | Buffer, now = new Date()): HermesRouting {
  let parsed: unknown;
  // The parser quotes the offending line in its message, so that message goes nowhere.
  try { parsed = YAML.parse(source.toString()); } catch { throw malformed("the registry is not valid YAML"); }
  const root = mapping(parsed);
  if (!root) throw malformed("the registry root is not a mapping");
  if (root.schema_version !== 1) throw malformed("the registry schema_version is not 1");
  const rows = mapping(root.agents);
  if (!rows) throw malformed("the registry has no agents mapping");

  const agents: RoutingAgent[] = [];
  for (const [id, raw] of Object.entries(rows)) {
    if (!AGENT_ID.test(id)) throw malformed("an agent id is not a canonical lowercase slug");
    const row = mapping(raw);
    if (!row) throw malformed(`the row of ${id} is not a mapping`);
    if (row.repo !== undefined && row.repo !== null && typeof row.repo !== "string") throw malformed(`the repo of ${id} is not text`);
    const repo = text(row.repo) ?? null;
    const plane = planeOf(id, row);
    const ids = claimedBoards(row);
    const workspace = text(plane?.workspace), identifier = text(plane?.identifier);
    // A row is found by its repo, by a board it claims, or by being called <repo>-pm. Nothing looks up any other.
    if (!repo && !ids.length && !id.endsWith("-pm")) continue;
    agents.push({
      agent_id: id,
      repo,
      fleet: fleetVerdict(id, row),
      board: plane && (ids.length || workspace || identifier)
        ? { ids, ...(workspace ? { workspace } : {}), ...(identifier ? { identifier } : {}), scope_labels: scopeLabelsOf(plane), scope_default: plane.scope_default === true }
        : null,
    });
  }
  agents.sort((a, b) => (a.agent_id < b.agent_id ? -1 : a.agent_id > b.agent_id ? 1 : 0));
  const projection: HermesRouting = {
    contract: ROUTING_CONTRACT,
    provenance: {
      owner: "flume", source: "hermes-agents-registry", source_schema_version: 1,
      source_sha256: createHash("sha256").update(source).digest("hex"), read_at: now.toISOString(),
    },
    precedence: { fleet_activation: "canonical", board_claims: "fallback", board_claims_yield_to: "pjangler-project-registry" },
    agents,
  };
  // The shapes are the second filter: a path or a vault reference written into a projected field is refused here.
  const problems = hermesRoutingProblems(projection);
  if (problems.length) throw malformed(`a projected field is not in the contract's shape: ${problems.slice(0, 5).join("; ")}`);
  return projection;
}

export async function readHermesRouting(registry: string): Promise<HermesRouting> {
  let bytes: Buffer;
  try { bytes = await readFile(registry); }
  catch (error) { throw new RoutingProjectionError("registry-unavailable", `the registry cannot be read (${(error as NodeJS.ErrnoException).code ?? "unknown"})`); }
  return projectHermesRouting(bytes);
}

/** The digests from the environment. None, a third one or anything that is not a digest stops the service from starting. */
export function routingTokenDigests(value: string | undefined): Buffer[] {
  const digests = (value ?? "").split(",").map((part) => part.trim()).filter(Boolean);
  if (!digests.length) throw new Error(`${ROUTING_TOKENS_ENV} is not set: it holds the SHA-256 (hex) of the token a reader must send`);
  if (digests.length > 2) throw new Error(`${ROUTING_TOKENS_ENV} holds more than two digests; two is for replacing a token`);
  if (digests.some((digest) => !/^[0-9a-f]{64}$/u.test(digest))) throw new Error(`${ROUTING_TOKENS_ENV} holds something that is not a lowercase SHA-256 in hex (it takes the digest, never the token)`);
  return digests.map((digest) => Buffer.from(digest, "hex"));
}

function authorized(header: string | undefined, digests: readonly Buffer[]): boolean {
  const token = /^Bearer ([^\s]+)$/iu.exec(header ?? "")?.[1];
  if (!token || token.length < ROUTING_TOKEN_MIN) return false;
  const given = createHash("sha256").update(token).digest();
  // Every digest is compared, so the time taken does not say which one matched.
  return digests.map((digest) => timingSafeEqual(digest, given)).some(Boolean);
}

/** Serve the projection, read again for every request. Loopback unless told otherwise. */
export async function startRoutingServer(options: { registry: string; digests: readonly Buffer[]; host?: string; port?: number; log?: (line: string) => void }): Promise<{ server: Server; url: string }> {
  const log = options.log ?? ((line: string) => { console.error(line); });
  const server = createServer(async (request, response) => {
    const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers });
      response.end(`${JSON.stringify(body)}\n`);
    };
    const refuse = (status: number, code: string, headers?: Record<string, string>) => send(status, { ok: false, code }, headers);
    try {
      request.resume();
      // Before the path and the method: a caller without a token learns nothing about what is here.
      if (!authorized(request.headers.authorization, options.digests)) return refuse(401, "unauthorized", { "www-authenticate": "Bearer" });
      if ((request.url ?? "").split("?")[0] !== ROUTING_PATH) return refuse(404, "not-found");
      if (request.method !== "GET") return refuse(405, "method-not-allowed", { allow: "GET" });
      send(200, await readHermesRouting(options.registry));
    } catch (error) {
      const known = error instanceof RoutingProjectionError;
      log(`flume routing: ${known ? `${error.code}: ${error.message}` : "internal-error"}`);
      if (response.headersSent) response.destroy();
      else if (known) refuse(503, error.code);
      else refuse(500, "internal-error");
    }
  });
  const host = options.host ?? "127.0.0.1";
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(options.port ?? ROUTING_PORT, host, resolve); });
  const address = server.address();
  return { server, url: `http://${host.includes(":") ? `[${host}]` : host}:${typeof address === "object" && address ? address.port : options.port}${ROUTING_PATH}` };
}
