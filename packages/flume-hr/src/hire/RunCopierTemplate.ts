import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join, dirname, relative } from "node:path";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as p from "@clack/prompts";
import { describeStepFailure, formatElapsed, runStep } from "../utils/run-step";
import YAML from "yaml";
import { Command, type InvokeResult } from "../engine/Command";
import { HERMES_AGENT_TEMPLATE, deriveAgentId, deriveProfileName, type HermesAgentContext } from "./types";
import { normalizeAgentRole, resolveContainedPath, resolveFlumeRoot } from "../kernel/paths";
import { composeSoul, projectBankFor, soulIsReplaceable, soulRolesDir } from "../parity/rules";
import { readRoleDeclaration } from "../workforce/role";
import { verifyTrustedCopierIdentity } from "../kernel/preflight";
import { existingRoleRefusal } from "./ValidateHermesOptions";
import { resolveHireTicketBinding } from "./PromptForAgentConfig";
import { copierRegistryPath, preserveCopierRegistryComments } from "./PreserveRegistryComments";

const TICKET_PROVIDER_CREDENTIAL_KEYS = new Set([
  "PLANE_API_KEY",
  "TRELLO_KEY",
  "TRELLO_TOKEN",
  "LINEAR_API_KEY",
]);

const INTERACTIVE_CHANNEL_CREDENTIAL_KEYS = new Set([
  "TELEGRAM_BOT_TOKEN",
  "SLACK_BOT_TOKEN",
  "SLACK_APP_TOKEN",
  "CF_EMAIL_ROUTING_TOKEN",
]);

export function scrubTicketProviderCredentials(env: NodeJS.ProcessEnv): void {
  for (const key of Object.keys(env)) {
    if (TICKET_PROVIDER_CREDENTIAL_KEYS.has(key) || /^PLANE_[A-Z0-9_]+_API_KEY$/.test(key)) {
      delete env[key];
    }
  }
}

export function scrubInteractiveChannelCredentials(env: NodeJS.ProcessEnv): void {
  for (const key of INTERACTIVE_CHANNEL_CREDENTIAL_KEYS) delete env[key];
  // MCP has no positive Slack grant. Remove ambient opt-in switches as well as
  // credentials so the non-interactive child cannot be armed indirectly.
  delete env.ENABLE_SLACK;
  delete env.WIRE_SLACK;
}

export function registerRenderedAgent(ctx: HermesAgentContext, roleDir: string, role: string, renderedAgentId: unknown): void {
  const manifestPath = join(ctx.targetDir, ".project.json");
  if (!existsSync(manifestPath)) return;
  const expectedAgentId = ctx.agentId ?? deriveAgentId(ctx.targetRepo!, role);
  if (typeof renderedAgentId !== "string" || !renderedAgentId || renderedAgentId !== expectedAgentId) {
    throw new Error(`${roleDir}/role.yaml agent_id must match ${expectedAgentId} before project registration`);
  }

  const current = readFileSync(manifestPath, "utf8");
  const parsed = JSON.parse(current) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${manifestPath} must contain a JSON object`);
  }
  const manifest = parsed as Record<string, unknown>;
  const rawAgents = manifest.agents;
  if (rawAgents !== undefined && (!rawAgents || typeof rawAgents !== "object" || Array.isArray(rawAgents))) {
    throw new Error(`${manifestPath} agents must contain a JSON object`);
  }
  const agents = (rawAgents ?? {}) as Record<string, unknown>;
  Object.defineProperty(agents, expectedAgentId, {
    value: {
      role,
      role_dir: relative(ctx.targetDir, roleDir),
      provisioning_state: "provisioned",
    },
    configurable: true,
    enumerable: true,
    writable: true,
  });
  manifest.agents = agents;
  const next = `${JSON.stringify(manifest, null, 2)}\n`;
  if (next !== current) writeFileSync(manifestPath, next, "utf8");
}

/**
 * Resolve a vendored copier template that ships with pjangler as a git
 * submodule under templates/<name>/. Walks up from this module's directory so
 * it works both when run from source (src/commands/hermes/) and from a repo
 * checkout. Returns undefined when not found (e.g. a bundled single-file
 * install), letting callers fall back to ~/code or the published gh: template.
 */
function resolveVendoredTemplate(name: string): string | undefined {
  let dir: string;
  try {
    dir = dirname(fileURLToPath(import.meta.url));
  } catch {
    return undefined;
  }
  for (let i = 0; i < 8; i++) {
    const candidate = join(dir, "templates", name);
    if (existsSync(join(candidate, "copier.yml"))) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

/**
 * Invokes Copier against the pinned vendored template (with explicit fallbacks)
 * and the collected --data flags. Telegram and email steps are always skipped
 * in the template process; the recipe handles Telegram afterward and rejects
 * unsupported email requests before reaching this command.
 *
 * Honors dryRun: prints what would run, doesn't execute copier.
 */
export class RunCopierTemplate extends Command {
  async invoke(): Promise<InvokeResult> {
    const ctx = this.context as HermesAgentContext;
    const {
      targetRepo,
      role,
      agentPurpose,
      soulTone,
      modelProvider,
      modelName,
      modelBaseUrl,
      modelApiMode,
      modelKeyEnv,
    } = ctx;
    let ticketProvider;
    try {
      const binding = resolveHireTicketBinding(ctx.targetDir, ctx.ticketProvider);
      ticketProvider = binding.provider;
      if (binding.skipProvisioning) ctx.skipPlane = true;
    } catch (error) {
      return { success: false, outcome: "failed", message: (error as Error).message };
    }
    const profileName =
      ctx.profileName ?? (targetRepo && role ? deriveProfileName(targetRepo, role) : undefined);

    if (!targetRepo || !role) {
      return {
        success: false,
        message: "PromptForAgentConfig must run before RunCopierTemplate (targetRepo/role unset)",
      };
    }

    const safeRole = normalizeAgentRole(role);
    const advisory = readRoleDeclaration(process.env.FLUME_ROLES_ROOT ?? resolveFlumeRoot(), safeRole,
      ctx.agentId ?? deriveAgentId(targetRepo, safeRole), profileName ?? "").board_scope === "advisory";
    ctx.role = safeRole;
    const roleDir = resolveContainedPath(
      ctx.targetDir,
      join(ctx.targetDir, "agents", "hermes", safeRole),
      "Hermes role directory",
    );
    ctx.roleDir = roleDir;
    if (ctx.onboard && existsSync(join(roleDir, "role.yaml"))) {
      return { success: true, outcome: "unchanged", message: `Onboarding existing role at ${roleDir}; Copier not re-run` };
    }
    const nonInteractiveRefusal = (ctx.yes || ctx.quiet) && !ctx.force
      ? existingRoleRefusal(roleDir)
      : undefined;
    if (nonInteractiveRefusal) {
      return { success: false, outcome: "failed", message: nonInteractiveRefusal };
    }
    const trustedCopierRequired = Boolean(ctx.deferredExternalEffects && !ctx.dryRun);
    if (trustedCopierRequired && !ctx.trustedCopier) {
      return {
        success: false,
        outcome: "failed",
        message: "MCP Hermes apply requires a preflight-attested Copier identity",
      };
    }
    // Interactive CLI callers retain their historical PATH behavior. MCP
    // apply has an identity and therefore must not execute `which` or resolve
    // PATH again after the handler's read-only preflight.
    if (!ctx.trustedCopier) {
      const which = spawnSync("which", ["copier"], { encoding: "utf8" });
      if (which.status !== 0) {
        return {
          success: false,
          outcome: "failed",
          message:
            "✗ copier not found on PATH.  Install with: `uv tool install copier` or `pip install copier`",
        };
      }
    }

    // Idempotency: non-interactive mode never turns consent to defaults into
    // consent to overwrite an existing role. ValidateHermesOptions normally
    // rejects this before config bootstrap; retain the guard here for direct
    // command callers and only prompt interactive callers.
    if (existsSync(join(roleDir, "role.yaml")) && !ctx.force) {
      if (!ctx.yes && !ctx.quiet) {
        const proceed = await p.confirm({
          message: `${safeRole}/role.yaml already exists — re-render with --overwrite?`,
          initialValue: false,
        });
        if (p.isCancel(proceed) || !proceed) {
          return {
            success: false,
            outcome: "cancelled",
            message: `Skipped: ${roleDir} already provisioned (use --force to re-render)`,
          };
        }
        ctx.force = true;
      }
    }

    // Set every lifecycle gate explicitly so template subprocess behavior is
    // independent of inherited operator environment.
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      SKIP_TELEGRAM: "1",
      SKIP_EMAIL: "1",
      SKIP_SLACK: ctx.deferredExternalEffects ? "1" : "0",
      // Fresh project targets do not have their own .git directory until the
      // project transaction's final phase. Pin scripts to the caller-resolved
      // root so they can never climb into an enclosing checkout.
      PJANGLER_PROJECT_ROOT: ctx.targetDir,
      // Config, fleet env/profile, and registry are host-global state. MCP
      // renders repo-local files first and executes those scripts only after a
      // structural lifecycle gate has accepted the render.
      SKIP_HOST_STATE: ctx.deferredExternalEffects ? "1" : "0",
      // The legacy script/env name now owns only ignored role-local runtime
      // setup. Structured transactions defer it until rendered eligibility;
      // ordinary CLI deploys always run it and no flag can create a remote repo.
      SKIP_RUNTIME_REPO: ctx.deferredExternalEffects ? "1" : "0",
      SKIP_PLANE: ctx.deferredExternalEffects ? "1" : ctx.skipPlane ? "1" : "0",
      SKIP_BLOODBANK: "1",
      SKIP_SYSTEMD: ctx.deferredExternalEffects ? "1" : ctx.skipSystemd ? "1" : "0",
      // Hiring into a repo is the operator's explicit choice of that repo, so its
      // own mise config is trusted for the template's scripts. Without this, a
      // repo nobody had `mise trust`ed failed the hire at the profile step
      // (naipkins, 2026-11-28: "Config files in mise.toml are not trusted").
      MISE_TRUSTED_CONFIG_PATHS: [process.env.MISE_TRUSTED_CONFIG_PATHS, ctx.targetDir].filter(Boolean).join(":"),
    };
    // The template reads board_scope from role.yaml at its registry step;
    // this env pin also guards scripts run during the Copier task sequence.
    if (advisory) env.BOARD_SCOPE = "advisory";
    if (ctx.deferredExternalEffects) scrubInteractiveChannelCredentials(env);
    if (ctx.deferredExternalEffects || ctx.skipPlane) scrubTicketProviderCredentials(env);
    if (ctx.trustedCopier) {
      // The attested UV interpreter must resolve packages from its own venv;
      // ambient Python path injection would otherwise bypass package hashes.
      delete env.PYTHONHOME;
      delete env.PYTHONPATH;
      env.PYTHONNOUSERSITE = "1";
      env.PYTHONSAFEPATH = "1";
    }

    // Prefer a local template checkout (if present) so fixes propagate
    // immediately without waiting for a GitHub push. Resolve against $HOME so
    // this works on any operator's machine (e.g. a friend's Mac), not just the
    // box this was authored on. PJANGLER_HERMES_TEMPLATE overrides; otherwise
    // fall back to the published gh: template.
    // Resolution order: explicit env override → vendored submodule (the
    // version-locked default) → a ~/code dev checkout → the published gh:
    // template. PJANGLER_HERMES_TEMPLATE stays the escape hatch for pointing at
    // a live ~/code checkout during template development.
    const LOCAL_TEMPLATE = join(homedir(), "code", "hermes-agent-template");
    const vendored = resolveVendoredTemplate("hermes-agent");
    const templateSrc =
      process.env.PJANGLER_HERMES_TEMPLATE ||
      vendored ||
      (existsSync(join(LOCAL_TEMPLATE, "copier.yml")) ? LOCAL_TEMPLATE : HERMES_AGENT_TEMPLATE);

    const args = [
      "copy",
      templateSrc,
      roleDir,
      "--data", `target_repo=${targetRepo}`,
      "--data", `role=${safeRole}`,
      "--data", `agent_purpose=${agentPurpose ?? ""}`,
      "--data", `model_provider=${modelProvider ?? ""}`,
      "--data", `model_name=${modelName ?? ""}`,
      "--data", `model_base_url=${modelBaseUrl ?? ""}`,
      "--data", `model_api_mode=${modelApiMode ?? ""}`,
      "--data", `model_key_env=${modelKeyEnv ?? ""}`,
      "--data", `profile_name=${profileName ?? ""}`,
      "--data", `soul_tone=${soulTone ?? "direct"}`,
      "--data", `ticket_provider=${ticketProvider}`,
      // Copier runs 80-registry inside its task list. Tell the template BEFORE
      // any tasks start; a later registry cleanup would already have stolen a ticket.
      "--data", `board_scope=${advisory ? "advisory" : "owner"}`,
      ...(advisory ? ["--data", "reconcile_enabled=false"] : []),
      "--trust",
      "--vcs-ref=HEAD",
    ];
    if (ctx.yes || ctx.quiet) args.push("--defaults");
    if (ctx.force) args.push("--overwrite");

    if (ctx.dryRun) {
      return {
        success: true,
        outcome: "planned",
        filePath: roleDir,
        message: this.formatMessage(`Would run: ${ctx.trustedCopier?.executable ?? "copier"} ${args.join(" ")}\n  then compose SOUL.md from ${soulRolesDir(resolveFlumeRoot())}/${safeRole}.md`),
      };
    }

    // Revalidate at the last effect-free boundary. A launcher, interpreter,
    // receipt, RECORD, metadata, or package replacement after MCP preflight is
    // rejected before mkdir, config, provider, systemd, or any subprocess.
    if (ctx.trustedCopier) {
      const verified = verifyTrustedCopierIdentity(ctx.trustedCopier);
      if (!verified.ok) {
        return {
          success: false,
          outcome: "failed",
          message: `Copier provenance revalidation failed: ${verified.error ?? "unknown identity failure"}`,
        };
      }
    }

    const copierLabel = `copier copy (agents/hermes/${safeRole})`;
    if (!ctx.quiet) p.log.step(`Running ${copierLabel}`);
    const copierExecutable = ctx.trustedCopier?.executable ?? "copier";
    let restoreRegistryComments: (() => Promise<void>) | undefined;
    try {
      if (!ctx.deferredExternalEffects) {
        env.REGISTRY_FILE = copierRegistryPath(env);
        restoreRegistryComments = await preserveCopierRegistryComments(env.REGISTRY_FILE);
      }
    } catch (error) {
      if (!ctx.quiet) p.log.error("✗ registry preflight failed");
      return { success: false, outcome: "failed", message: `Registry preflight: ${error instanceof Error ? error.message : String(error)}` };
    }
    // Invalid fleet data must be refused before creating any render directory.
    mkdirSync(join(ctx.targetDir, "agents", "hermes"), { recursive: true });
    // Without --defaults Copier asks its questions on this terminal, so the
    // human sets the pace. Otherwise its tasks (profile, board, systemd) run
    // unattended: they get a heartbeat and a bound instead of a frozen spinner.
    const result = await runStep(copierExecutable, args, {
      label: copierLabel,
      env,
      cwd: ctx.targetDir,
      capture: ctx.quiet,
      interactive: !(ctx.yes || ctx.quiet),
      heartbeat: ctx.quiet ? null : undefined,
    });
    if (!ctx.quiet) {
      if (result.status === 0) p.log.success(`✓ copier run complete (${formatElapsed(result.elapsedMs)})`);
      else p.log.error(`✗ copier ${describeStepFailure(result)}`);
    }

    try {
      await restoreRegistryComments?.();
    } catch (error) {
      return { success: false, outcome: "failed", message: `Registry comments: ${error instanceof Error ? error.message : String(error)}` };
    }

    if (result.status !== 0) {
      return {
        success: false,
        outcome: "failed",
        message: `copier ${describeStepFailure(result)}.${ctx.quiet && String(result.stderr ?? "").trim() ? ` ${String(result.stderr).trim()}` : " Check the output above; re-run with the same flags after fixing."}`,
      };
    }

    const roleManifest = join(roleDir, "role.yaml");
    try {
      const current = readFileSync(roleManifest, "utf8");
      const document = YAML.parseDocument(current);
      if (document.errors.length) throw document.errors[0];
      document.setIn(["deployment", "local_only"], ctx.deferredExternalEffects ? true : Boolean(ctx.local));
      document.setIn(["deployment", "systemd"], ctx.deferredExternalEffects ? "deferred" : ctx.skipSystemd ? "deferred" : "required");
      const next = String(document);
      if (next !== current) writeFileSync(roleManifest, next, "utf8");
      registerRenderedAgent(ctx, roleDir, safeRole, document.get("agent_id"));
    } catch (error) {
      return {
        success: false,
        outcome: "failed",
        message: `Failed to record Hermes deployment mode or project registration (${roleManifest}, ${join(ctx.targetDir, ".project.json")}): ${error instanceof Error ? error.message : String(error)}`,
      };
    }

    // ONE composer, on every path.
    //
    // The copier template no longer renders a soul: `SOUL.md.jinja` renders an
    // unmistakable placeholder, because a jinja `{% if role == "pm" %}` ladder
    // inside a submodule and a hand-maintained TypeScript duplicate in
    // `parity/rules.ts` had already stamped three different generations onto
    // the live fleet. The role prose is `<flume>/roles/<role>.md` now.
    //
    // The template's own scripts copy the placeholder onward while copier is
    // still running (`20-runtime-repo.sh` into `runtime/`, `10-hermes-profile.sh`
    // into the profile), so overwrite every copy they made -- above all the
    // runtime one, which is the file Hermes actually loads.
    const flumeRoot = resolveFlumeRoot();
    if (existsSync(soulRolesDir(flumeRoot))) {
      const composed = (() => {
        try {
          const manifest = (YAML.parse(readFileSync(roleManifest, "utf8")) ?? {}) as Record<string, unknown>;
          const telegram = (manifest.telegram ?? {}) as Record<string, unknown>;
          return composeSoul(flumeRoot, {
            agentId: String(manifest.agent_id ?? ""),
            role: safeRole,
            repo: String(manifest.repo ?? targetRepo),
            displayName: String(manifest.display_name ?? ""),
            profileName: String(manifest.profile ?? profileName ?? ""),
            purpose: String(manifest.purpose ?? ""),
            botHandle: String(telegram.bot_username ?? ""),
            soulTone: String(manifest.soul_tone ?? soulTone ?? ""),
            projectBank: projectBankFor(dirname(roleManifest), String(manifest.repo ?? targetRepo)),
          });
        } catch (error) {
          return error instanceof Error ? error : new Error(String(error));
        }
      })();
      if (composed instanceof Error) {
        return {
          success: false,
          outcome: "failed",
          message: `Failed to compose SOUL.md from ${soulRolesDir(flumeRoot)}: ${composed.message}`,
        };
      }
      const targets = [join(roleDir, "SOUL.md")];
      if (existsSync(join(roleDir, "runtime"))) targets.push(join(roleDir, "runtime", "SOUL.md"));
      // A profile SOUL.md that is already a symlink points into the runtime copy
      // written just above; only the real-file copy `10-hermes-profile.sh` makes
      // needs rewriting, and only for the role being provisioned right now.
      if (profileName) {
        const profileSoul = join(homedir(), ".hermes", "profiles", profileName, "SOUL.md");
        try {
          if (!lstatSync(profileSoul).isSymbolicLink()) targets.push(profileSoul);
        } catch {
          // no profile copy to repair
        }
      }
      for (const target of targets) {
        try {
          const current = readFileSync(target, "utf8");
          if (current === composed.text) continue;
          // `hire --force` re-renders a provisioned role. A soul somebody wrote
          // by hand is not the template's to replace -- `james-brennan-pm` is a
          // real one -- so leave it and let the audit name it.
          if (!soulIsReplaceable(current)) continue;
        } catch {
          // absent or unreadable -- write it
        }
        try {
          writeFileSync(target, composed.text, "utf8");
        } catch (error) {
          return {
            success: false,
            outcome: "failed",
            message: `Failed to write composed SOUL to ${target}: ${error instanceof Error ? error.message : String(error)}`,
          };
        }
      }
    }

    return {
      success: true,
      outcome: "changed",
      message: `Rendered Hermes role at ${roleDir}; lifecycle postconditions are pending`,
    };
  }
}
