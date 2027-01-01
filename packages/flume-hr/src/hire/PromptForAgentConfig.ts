import { basename, join } from "node:path";
import { readFileSync } from "node:fs";
import * as p from "@clack/prompts";
import { Command, type InvokeResult } from "../engine/Command";
import { normalizeAgentRole, resolveFlumeRoot } from "../kernel/paths";
import { retiredRole } from "../workforce/role";
import type { HermesAgentContext, TicketProvider } from "./types";
import { deriveAgentId, deriveProfileName } from "./types";

/** A retired title (launch-director, paired-launch-director, em) never seats a new employee. */
export function retiredTitleRefusal(role: string): string | undefined {
  return retiredRole(process.env.FLUME_ROLES_ROOT ?? resolveFlumeRoot(), normalizeAgentRole(role))?.message;
}

/** Resolve identity and the canonical negative grant before prompts or effects. */
export function resolveHireTicketBinding(targetDir: string, requested?: TicketProvider): { provider: TicketProvider; skipProvisioning: boolean } {
  if (requested !== undefined && requested !== "plane" && requested !== "trello") {
    throw new Error(`Unsupported ticket provider: ${requested}; supported: plane, trello`);
  }
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(join(targetDir, ".project.json"), "utf8"));
  } catch (error) {
    if ((error as { code?: unknown }).code === "ENOENT") return { provider: requested ?? "plane", skipProvisioning: false };
    throw new Error("Cannot read canonical .project.json ticket provider; resolve it before hiring");
  }
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new Error("Canonical .project.json must contain an object");
  }
  const binding = (manifest as Record<string, unknown>).ticket_provider;
  if (binding !== undefined && (!binding || typeof binding !== "object" || Array.isArray(binding))) {
    throw new Error("Canonical ticket_provider must contain an object");
  }
  const fields = (binding ?? {}) as Record<string, unknown>;
  // Provider identity does not make malformed native identity fields safe.
  for (const field of ["board_id", "workspace"]) {
    if (fields[field] !== undefined && typeof fields[field] !== "string") {
      throw new Error(`Canonical ticket_provider.${field} must be a string`);
    }
  }
  const { type, board_id: board, state } = fields;
  if (type !== undefined && type !== "" && type !== "none" && type !== "plane" && type !== "trello") {
    throw new Error(`Unsupported canonical ticket provider: ${String(type)}; supported: plane, trello`);
  }
  if (type === "plane" || type === "trello") {
    if (requested !== undefined && requested !== type) {
      throw new Error(`Requested ${requested} conflicts with canonical ticket provider ${type}`);
    }
    return { provider: type, skipProvisioning: state === "skipped" };
  }
  if (board !== undefined && board !== "") {
    throw new Error("Canonical board has no supported ticket provider; resolve its binding before hiring");
  }
  if (requested) return { provider: requested, skipProvisioning: false };
  throw new Error("Canonical ticket provider is unbound/skipped; select plane or trello explicitly before hiring");
}

export function resolveHireTicketProvider(targetDir: string, requested?: TicketProvider): TicketProvider {
  return resolveHireTicketBinding(targetDir, requested).provider;
}

/**
 * First step of the hermes-agent recipe.
 *
 * A Hermes agent is, by design, always a single PM per repo named `<repo>-pm`
 * (see the unified single-PM fleet model). There is therefore nothing to
 * choose: repo, role, board, purpose, tone, and model all have one correct
 * default. This command applies those defaults unconditionally and — in
 * interactive mode — asks exactly ONE question: whether to wire the Telegram
 * bot now. The compatibility `--email` flag is rejected by the next effect-free
 * validation step because the pinned template has no email provisioner.
 *
 * Any field pre-supplied via a CLI flag (or by the MCP layer) is preserved;
 * we only fill in what's missing. Downstream commands read the mutated context.
 */
export class PromptForAgentConfig extends Command {
  async invoke(): Promise<InvokeResult> {
    const ctx = this.context as HermesAgentContext;

    // Default target_repo from the current working dir. Lowercase so the value
    // is a valid Hermes profile name, Telegram handle prefix, and systemd unit
    // slug — all of which reject uppercase.
    const defaultRepo = basename(ctx.targetDir).toLowerCase();

    // --- Defaults for everything (the PM-only, one-agent-per-repo model) ---
    ctx.targetRepo = (ctx.targetRepo ?? defaultRepo).toLowerCase();
    ctx.role ??= "pm"; // PM-only fleet: no other roles are offered.
    ctx.agentPurpose ??= `${ctx.role} agent for ${ctx.targetRepo}`;
    ctx.soulTone ??= "direct";
    ctx.modelProvider ??= ""; // inherit shared default profile
    ctx.modelName ??= ""; // inherit shared default profile
    ctx.modelBaseUrl ??= ""; // inherit shared default profile
    ctx.modelApiMode ??= ""; // inherit shared default profile
    ctx.modelKeyEnv ??= ""; // no profile-scoped credential override
    try {
      // Before the board: binding a provider first would be a wasted errand for a title nobody can hold.
      const retired = retiredTitleRefusal(ctx.role);
      if (retired) return { success: false, outcome: "failed", message: retired };
      const binding = resolveHireTicketBinding(ctx.targetDir, ctx.ticketProvider);
      ctx.ticketProvider = binding.provider;
      if (binding.skipProvisioning) ctx.skipPlane = true;
    } catch (error) {
      return { success: false, outcome: "failed", message: (error as Error).message };
    }
    // The default remains skipped; explicit --email is rejected before effects.
    ctx.skipEmail ??= true;

    ctx.agentId = deriveAgentId(ctx.targetRepo!, ctx.role!);
    ctx.profileName = deriveProfileName(ctx.targetRepo!, ctx.role!);

    if (ctx.quiet && !ctx.yes) {
      return {
        success: false,
        outcome: "failed",
        message: "Quiet Hermes execution must also set yes=true; interactive prompts are unavailable to structured callers",
      };
    }

    // --- Non-interactive: also skip the one human-input step (Telegram) ---
    if (ctx.yes) {
      ctx.skipTelegram ??= true;
      return {
        success: true,
        message: this.formatMessage(
          `✓ Non-interactive mode — using defaults  (repo=${ctx.targetRepo}, role=${ctx.role}, profile=${ctx.profileName})`
        ),
      };
    }

    // --- Interactive: the ONE and ONLY question is the Telegram wire-up ---
    p.intro("⚕  hermes-agent  ·  provision the PM agent for this repo");
    p.log.info(
      `agent ${ctx.agentId}   ·   board ${ctx.ticketProvider}   ·   tone ${ctx.soulTone}`
    );

    if (ctx.skipTelegram === undefined) {
      const botHandle = `${ctx.targetRepo!.replace(/-/g, "_")}_${ctx.role}_bot`;
      const wire = await p.confirm({
        message: `Wire up the Telegram bot (@${botHandle}) now?`,
        initialValue: true,
      });
      if (p.isCancel(wire)) return this.cancelled();
      ctx.skipTelegram = !wire;
    }

    return {
      success: true,
      message: this.formatMessage(
        `✓ Collected agent config  (agent_id=${ctx.agentId}, profile=${ctx.profileName})`
      ),
    };
  }

  private cancelled(): InvokeResult {
    p.cancel("Aborted by user.");
    return { success: false, message: "Aborted by user." };
  }
}
