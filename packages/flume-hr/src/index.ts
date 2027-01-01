#!/usr/bin/env node
/**
 * `flume` -- the workforce CLI.
 *
 * Hires, onboards and reviews the agents that do the work. This surface used to
 * be `pj hermes-agent` and `pj fleet *` inside pjangler; it is here now because
 * pjangler is a project bootstrapper and registry, and an employee is not a
 * project.
 */

import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Command, CommanderError } from "commander";
import { convertRoot, renderKDL } from "@usage-spec/commander";

import { guardBrokenPipe, writeStdout, exitAfterFlush } from "./utils/stdout";

// Workforce portable named agents API
export * from "./workforce/index";

import { registerOrgCli, isOrgJsonInvocation, orgParserFailureEnvelope } from "./org/cli";
import { fleetEnvelopeExitCode, renderFleetJson } from "./org/output";
import { recipeRegistry } from "./parity/catalog";
import { lifecycleContext, runAudit, runMigrationForRules } from "./parity/index";
import { formatAuditReport, formatMigrationReport, scopeEmployee, SCAFFOLD_SCRIPTS_ONLY_ENV, SCAFFOLD_SOUL_ONLY_ENV, SCAFFOLD_SOUL_POLICY_ENV, type MigrationReport } from "./parity/rules";
import { REGISTER_PROJECTS_ENV } from "./parity/reconcile";
import { SOUL_TONES, type HermesAgentContext } from "./hire/types";
import { offboardEmployee, formatOffboardResult } from "./hire/offboard";
import { rehireEmployee, formatRehireResult } from "./hire/rehire";
import { retireFromService, formatRetireResult } from "./hire/retire";
import { hostPlatform, isLaunchdHost } from "./kernel/host-platform";
import { EnsureTemplateConfig, renderHostConfig } from "./hire/EnsureTemplateConfig";
import { HOST_OVERLAY_ENV, LANE_BANDS, LANE_BANDS_NOTE, loadHostOverlay, type LaneBand, type OverlayLoad } from "./kernel/host-overlay";
import { defaultRoleYamls, formatLaneResolution, resolveRoleLanesAt } from "./workforce/lanes";
import { hireSpecialist, auditSpecialist, launchSpecialist } from "./workforce/specialist";
import { adoptNativeActor, bindProvider, enrollEmployee, rotateEmployeeCredential, setEmployeeStatus, showEmployeeIdentity } from "./workforce/company";
import { employeeVoice, formatVoiceResult } from "./workforce/voice";
import { refreshSchedulingPolicy } from "./workforce/policy-refresh";
import { updateEmployeePersona } from "./workforce/persona";
import { employeeContinuity, employeeCredentials, formatLifecycleResult, restoreEmployee, retireEmployee, suspendEmployee } from "./workforce/lifecycle";
import { accessReceipts } from "./workforce/receipts";
import { NO_GATEWAY_RELOAD_ENV } from "./workforce/plane-desk";
import { PROVISION_GROUPS, provisionEmployee, type ProvisionGroup } from "./workforce/provision";
import { identityReadiness } from "./workforce/readiness";
import { employeeManifest, formatManifestMarkdown, formatManifestResult, projectManifest } from "./workforce/manifest";
import { effectiveRecall, readRecency, touchProject } from "./workforce/recency";
import { channelList, channelOffline, channelOnline, channelVerify, formatChannelList, formatChannelResult, formatChannelVerify, channelRegistryPath } from "./workforce/channel";
import { accessConfigPath, accessRuntime, execWithGithubToken, githubInspect, loadAccessConfig, printableResult, requestAccess, requestMail, startAccessServer } from "./workforce/access";
import { readHermesRouting, ROUTING_PORT, ROUTING_TOKENS_ENV, routingTokenDigests, startRoutingServer } from "./workforce/routing-projection";
import { githubApiBase, githubEvidence } from "./workforce/github";
import { formatCommentResult, postComment, verifyComments } from "./workforce/comment";
import { formatPlaneCommentResult, verifyPlaneComments } from "./workforce/plane";
import { runEmployeeCommand } from "./workforce/launcher";
import { disableLaunch, enableLaunch, formatLaunchPlan, formatLaunchStatus, launchStatus } from "./workforce/launch";
import { reconcileAuthority, reconcileCoverage, reconcileTicketAuthority } from "./workforce/reconcile";
import { desksWithoutOwnKey, ensureGatewayKey, formatGatewayKeyResult, formatGatewayKeyStatus, gatewayKeyStatus, resolveDeskProfile, rotateGatewayKey, setGatewayKey, type GatewayKeyResult } from "./workforce/gateway-key";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import YAML from "yaml";
import { join } from "node:path";
import { resolveFlumeRoot } from "./kernel/paths";

const program = new Command();
const commandArgs = process.argv.slice(2);

// BEFORE any .command() call, and that is the whole point.
//
// Commander copies inherited settings into a subcommand when the subcommand is
// CREATED. Calling exitOverride() after the tree is built leaves every
// subcommand exiting the process itself, so the catch below never runs and a
// rejected `--json` invocation writes zero bytes -- the exact defect the
// envelope exists to prevent. Measured: `flume roster --json --bogus` printed
// nothing at all until this moved up here.
program.exitOverride();
program.configureOutput({
  writeErr: (text) => { if (!isOrgJsonInvocation(commandArgs)) process.stderr.write(text); },
});

program
  .name("flume")
  .description("The workforce: hire, onboard and review the agents that do the work")
  .version("1.0.0");

program
  .command("refresh-scheduling-policy")
  .description("Refresh only Flume-owned Candybar instruction sections; preview by default")
  .option("--apply", "Apply safe owned policy changes; never provision or rewrite personas")
  .option("--registry <file>", "Org chart path")
  .option("--fleet-home <dir>", "Hermes workforce root")
  .option("--json", "Output machine-parseable JSON")
  .action(async (options) => {
    try {
      const result = await refreshSchedulingPolicy({ apply: Boolean(options.apply), registry: options.registry, fleetHome: options.fleetHome });
      console.log(JSON.stringify(result, null, 2));
      process.exitCode = result.ok ? 0 : 1;
    } catch (error) {
      console.log(JSON.stringify({ ok: false, error: (error as Error).message })); process.exitCode = 2;
    }
  });

// ============================================================================
// HIRING
// ============================================================================

program
  .command("hire")
  .argument("[title]", "Job title to hire for", "pm")
  .description("Bring on a new employee for this repository, and prove they are seated")
  .option("--definition <file>", "Hire a portable specialist from its named definition")
  .option("--json", "Output machine-parseable JSON")
  .option("-y, --yes", "Non-interactive defaults; never overwrites an existing role without --force")
  .option("--target-repo <name>", "Target repo name (default: basename of cwd)")
  .option("--purpose <text>", "One-line purpose (default: \"pm agent for <repo>\")")
  .option(`--tone <tone>`, `Personality tone (default: direct; ${SOUL_TONES.join(" | ")})`)
  .option("--model-provider <name>", 'Inference provider override ("" = inherit the shared default)')
  .option("--model-name <name>", 'Model name override ("" = inherit the shared default)')
  .option("--model-base-url <url>", 'Inference API base URL override ("" = inherit the shared default)')
  .option("--model-api-mode <mode>", 'Inference API mode override ("" = inherit the shared default)')
  .option("--model-key-env <name>", "Environment variable name holding the scoped model credential")
  .option("--skip-telegram", "Skip the Telegram wire-up (no BotFather prompt)")
  .option("--email", "Unsupported by the pinned template; rejected before any mutation")
  .option("--skip-plane", "Skip creating or linking the ticket board")
  .option("--skip-systemd", "Skip installing systemd --user units")
  .option("--local", "Local-only: defer ticket-board creation and systemd")
  .option("--force-config", "Merge missing pinned-schema fields into the host config without replacing existing values")
  .option("--dry-run", "Preview what would run; don't execute copier")
  .option("-f, --force", "Re-render even if agents/hermes/<title>/role.yaml already exists")
  .action(async (title: string, options) => {
    if (options.definition) { await specialistResult(() => hireSpecialist(options.definition, false, options), options.json); return; }
    await runHire(title, options);
  });

program
  .command("onboard")
  .argument("[title]", "Job title to onboard", "pm")
  .description("Re-run the onboarding checklist for an existing employee; convergent by contract")
  .option("--definition <file>", "Refresh a portable specialist from a changed definition")
  .option("--employee <id>", "Refresh the owning workforce agent.yaml")
  .option("--json", "Output machine-parseable JSON")
  .option("-y, --yes", "Non-interactive defaults", true)
  .option("--target-repo <name>", "Target repo name (default: basename of cwd)")
  .option("--skip-telegram", "Skip the Telegram wire-up")
  .option("--skip-plane", "Skip creating or linking the ticket board")
  .option("--skip-systemd", "Skip installing systemd --user units")
  .option("--local", "Local-only: defer ticket-board creation and systemd")
  .option("--dry-run", "Preview what would run; don't execute copier")
  .action(async (title: string, options) => {
    if (options.definition || options.employee) {
      if (options.employee && !/^[a-z0-9][a-z0-9_-]{0,57}$/u.test(options.employee)) {
        await specialistResult(async () => { throw new Error("Unsafe employee identity"); }, options.json); return;
      }
      if (options.employee && options.definition) {
        await specialistResult(async () => { throw new Error("Choose --employee or --definition"); }, options.json); return;
      }
      const path = options.definition || join(process.env.HOME || homedir(), ".agents/workforce", options.employee, "agent.yaml");
      await specialistResult(() => hireSpecialist(path, true, { ...options, expectedEmployee: options.employee }), options.json); return;
    }
    // Onboarding IS hiring, run again. Every step is marker-guarded and the
    // registry write is an upsert, so a second pass is a no-op that proves the
    // first one held. `--force` is deliberately not offered: onboarding an
    // employee must never be a way to overwrite one.
    await runHire(title, { ...options, yes: true, force: false, onboard: true });
  });

async function specialistResult(action: () => Promise<unknown>, json: boolean): Promise<void> {
  guardBrokenPipe();
  try {
    const result = await action() as { ok: boolean };
    await writeStdout(`${JSON.stringify(result, null, json ? 2 : undefined)}\n`);
    process.exitCode = result.ok ? 0 : 1;
  } catch (error) {
    const result = { ok: false, standing: "unable to assess", error: (error as Error).message };
    await writeStdout(`${JSON.stringify(result, null, json ? 2 : undefined)}\n`);
    process.exitCode = 1;
  }
}

// `flume launch` has two faces. `flume launch status|enable|disable [repo]` wires a repo's PM mode
// pass (develop | launch | polish, declared in `.launch.yaml`); `flume launch <employee> [-- hermes
// args]` is the older portable-specialist launcher and stays the default subcommand, so every
// existing invocation works. `flume mode ...` below is the mode-first spelling of the same machinery.
const launchCommand = program.command("launch")
  .description("Project mode for a repo's PM (status | enable | disable), or launch a portable employee");

async function launchResult(action: () => unknown, format: (value: any) => string, json: boolean): Promise<void> {
  guardBrokenPipe();
  try {
    const result = action() as { ok: boolean };
    await writeStdout(json ? `${JSON.stringify(result, null, 2)}\n` : `${format(result)}\n`);
    await exitAfterFlush(result.ok ? 0 : 1);
  } catch (error) {
    await writeStdout(json ? `${JSON.stringify({ ok: false, error: (error as Error).message })}\n` : `\u2717 ${(error as Error).message}\n`);
    await exitAfterFlush(1);
  }
}

const modeStatusAction = (repo: string | undefined, options: { json?: boolean }): Promise<void> =>
  launchResult(() => launchStatus(repo), formatLaunchStatus, Boolean(options.json));
const modeEnableAction = (repo: string | undefined, options: { dryRun?: boolean; schedule?: string; timezone?: string; json?: boolean }): Promise<void> =>
  launchResult(
    () => enableLaunch(repo, { dryRun: Boolean(options.dryRun), ...(options.schedule ? { schedule: options.schedule } : {}), ...(options.timezone ? { timezone: options.timezone } : {}) }),
    formatLaunchPlan, Boolean(options.json));
const modeDisableAction = (repo: string | undefined, options: { dryRun?: boolean; json?: boolean }): Promise<void> =>
  launchResult(() => disableLaunch(repo, { dryRun: Boolean(options.dryRun) }), formatLaunchPlan, Boolean(options.json));

const reconcileCommand = program.command("reconcile")
  .description("Read-only owning-PM discovery and Pilot protected-proposal refusal; never installs or writes");
reconcileCommand.command("status").argument("[repo]").option("--json")
  .action((repo: string | undefined, opts) => launchResult(() => reconcileCoverage(repo), JSON.stringify, Boolean(opts.json)));
reconcileCommand.command("authority").argument("[repo]").option("--json")
  .action((repo: string | undefined, opts) => launchResult(() => reconcileAuthority(repo), JSON.stringify, Boolean(opts.json)));
reconcileCommand.command("route").argument("[repo]").requiredOption("--labels <json>", "Observed label names; not permission to mutate").option("--json")
  .action((repo: string | undefined, opts) => launchResult(() => reconcileTicketAuthority(repo, JSON.parse(opts.labels)), JSON.stringify, Boolean(opts.json)));
reconcileCommand.command("observe").argument("[repo]").option("--offset <n>", "Bounded detail window", "0").option("--json")
  .action((repo: string | undefined, opts) => launchResult(() => {
    const c = reconcileCoverage(repo);
    if (!c.ok || !c.driver || !c.employee) return { ok: false, reason: "owner policy or canonical observation driver unavailable", problems: c.problems };
    if (!/^\d+$/u.test(opts.offset)) return { ok: false, reason: "invalid offset" };
    const child = spawnSync("python3", [c.driver_path, "--observe", "--repo", c.repo, "--employee", c.employee, "--offset", opts.offset],
      { cwd: c.repo, encoding: "utf8", timeout: 27_000, maxBuffer: 2_000_000, env: { ...process.env, PILOT_READ_ONLY: "1" } });
    if (child.status !== 0) return { ok: false, reason: "observation unavailable; no eligibility inferred" };
    return { ok: true, observation: JSON.parse(child.stdout) };
  }, JSON.stringify, Boolean(opts.json)));

launchCommand.command("status")
  .argument("[repo]", "Repository (default: cwd)")
  .description("The declared mode, PM desk, wrappers, Hermes job, Candybar state and (in polish mode) the polish metrics for a repo's pass")
  .option("--json", "Output machine-parseable JSON")
  .action(modeStatusAction);

launchCommand.command("enable")
  .argument("[repo]", "Repository (default: cwd)")
  .description("Wire the active mode's pass: wrappers, external Hermes job, Candybar manifest, registered and enabled. Needs .launch.yaml `mode: launch` or `mode: polish` and a pm desk. Idempotent; adopts what exists")
  .option("--dry-run", "Print the plan and change nothing")
  .option("--schedule <cron>", "5-field cron for a new or re-scheduled pass (default: the declaration's polish.cadence, else the mode default \u2014 hourly 08-22 at a per-repo minute for launch, every 15m for polish; an adopted job keeps a hand-tuned schedule)")
  .option("--timezone <iana>", "IANA timezone for the schedule (default: the job's, else America/New_York)")
  .option("--json", "Output machine-parseable JSON")
  .action(modeEnableAction);

launchCommand.command("disable")
  .argument("[repo]", "Repository (default: cwd)")
  .description("Pause the repo's Candybar pass (manifest and Hermes job stay). Use when .launch.yaml goes develop or live")
  .option("--dry-run", "Print the plan and change nothing")
  .option("--json", "Output machine-parseable JSON")
  .action(modeDisableAction);

launchCommand.command("employee", { isDefault: true, hidden: true })
  .argument("<employee>", "Portable specialist identity")
  .argument("[hermesArgs...]", "Hermes CLI arguments following --")
  .option("--cwd <directory>", "Working directory (default: caller's current directory)")
  .description("Launch Hermes with a portable employee's charter, loadout and personal memory (the default: `flume launch <employee>`)")
  .action(async (employee: string, args: string[], options) => {
    try { process.exitCode = await launchSpecialist(employee, args, options.cwd); }
    catch (error) { console.error((error as Error).message); process.exitCode = 1; }
  });

// `flume mode` \u2014 the mode-first spelling of the same status|enable|disable machinery (a group of
// its own so `flume launch <employee>`, the specialist launcher, keeps the bare `launch` name).
const modeCommand = program.command("mode")
  .description("Project mode for a repo's PM (develop | launch | polish; docs/project-modes.md): status | enable | disable");

modeCommand.command("status")
  .argument("[repo]", "Repository (default: cwd)")
  .description("The declared mode, PM desk, pass wiring, Candybar state and (in polish mode) the polish metrics")
  .option("--json", "Output machine-parseable JSON")
  .action(modeStatusAction);

modeCommand.command("enable")
  .argument("[repo]", "Repository (default: cwd)")
  .description("Wire the active mode's pass: wrappers, external Hermes job, Candybar manifest, registered and enabled. Needs .launch.yaml `mode: launch` or `mode: polish` and a pm desk. Idempotent; adopts what exists")
  .option("--dry-run", "Print the plan and change nothing")
  .option("--schedule <cron>", "5-field cron for a new or re-scheduled pass (default: the declaration's polish.cadence, else the mode default \u2014 hourly 08-22 at a per-repo minute for launch, every 15m for polish; an adopted job keeps a hand-tuned schedule)")
  .option("--timezone <iana>", "IANA timezone for the schedule (default: the job's, else America/New_York)")
  .option("--json", "Output machine-parseable JSON")
  .action(modeEnableAction);

modeCommand.command("disable")
  .argument("[repo]", "Repository (default: cwd)")
  .description("Pause the repo's Candybar pass (manifest and Hermes job stay). Use when .launch.yaml goes develop or live")
  .option("--dry-run", "Print the plan and change nothing")
  .option("--json", "Output machine-parseable JSON")
  .action(modeDisableAction);

async function runHire(title: string, options: Record<string, unknown>): Promise<void> {
  const platform = hostPlatform();
  const isDarwin = isLaunchdHost(platform);
  const local = Boolean(options.local ?? false);
  const context: HermesAgentContext = {
    targetDir: process.cwd(),
    onboard: Boolean(options.onboard),
    force: Boolean(options.force ?? false),
    dryRun: Boolean(options.dryRun ?? false),
    yes: Boolean(options.yes ?? false),
    local,
    forceConfig: Boolean(options.forceConfig ?? false),
    targetRepo: options.targetRepo as string | undefined,
    role: title,
    agentPurpose: options.purpose as string | undefined,
    soulTone: options.tone as HermesAgentContext["soulTone"],
    modelProvider: options.modelProvider as string | undefined,
    modelName: options.modelName as string | undefined,
    modelBaseUrl: options.modelBaseUrl as string | undefined,
    modelApiMode: options.modelApiMode as string | undefined,
    modelKeyEnv: options.modelKeyEnv as string | undefined,
    skipTelegram: options.skipTelegram as boolean | undefined,
    // Email is opt-in only: `--email` wires it, otherwise it is never done.
    skipEmail: options.email ? false : undefined,
    skipPlane: (options.skipPlane as boolean | undefined) ?? local,
    // A launchd host has no systemd --user; the summary points at `hermes gateway install` instead.
    skipSystemd: (options.skipSystemd as boolean | undefined) ?? (local || isDarwin),
    hostPlatform: platform,
  };
  try {
    const ctx = lifecycleContext(context.targetDir, Boolean(context.dryRun), false, context);
    const result = await recipeRegistry.initRecipe("hire", ctx, context);
    for (const line of result.logs) console.log(line);
    for (const error of result.errors) console.error(`✗ ${error}`);
    if (!result.ok) process.exitCode = 1;
  } catch (err) {
    console.error("✗ hire failed:", err);
    process.exitCode = 1;
  }
}

program
  .command("offboard")
  .argument("<employee>", "Employee id, e.g. 33god-pm")
  .description("An employee leaves: out of service, identity retired, schedules archived, profile unserved, desk archived, role directory removed from its repo, record archived and the row removed (dry run unless --apply)")
  .option("--reason <text>", "Why; recorded on parked channels, the role-dir commit and the record archive")
  .option("--keep-role-dir", "Leave <repo>/agents/hermes/<role> in its repository")
  .option("--restart", "Finish with one hermes-gateway-restart (not needed when the profile could be unserved)")
  .option("--apply", "Write the change (default is a dry run)")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, options) => {
    guardBrokenPipe();
    const result = await offboardEmployee(employee, { apply: Boolean(options.apply), reason: options.reason, keepRoleDir: Boolean(options.keepRoleDir), restart: Boolean(options.restart) });
    await writeStdout(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${formatOffboardResult(result)}\n`);
    await exitAfterFlush(result.ok ? 0 : 1);
  });

program
  .command("rehire")
  .argument("<employee>", "Employee id of an offboarded employee, e.g. tolt-director")
  .description("Undo a flume offboard from its archives: role dir, desk and the exact archived row back; an identity this offboard retired is un-retired (tombstone moved to a recorded history, never deleted) and restored; its revoked gateway key minted again; the role dir committed (path-scoped) and pushed; the candybars it archived unarchived; the profile served. Reports what it would take to put it back in service (dry run unless --apply)")
  .option("--archive <path>", "The offboard archive to read (default: the newest ~/.hermes/agents-retired/<employee>-<stamp>.yaml)")
  .option("--reason <text>", "Why; recorded in the role-dir commit, the lifecycle ledger and the rehire receipt")
  .option("--no-serve", "Leave the profile unserved (the gateway picks the desk up at its next restart)")
  .option("--apply", "Write the change (default is a dry run)")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, options) => {
    guardBrokenPipe();
    const result = await rehireEmployee(employee, { apply: Boolean(options.apply), archive: options.archive, reason: options.reason, serve: options.serve !== false });
    await writeStdout(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${formatRehireResult(result)}\n`);
    await exitAfterFlush(result.ok ? 0 : 1);
  });

program
  .command("retire")
  .argument("<employee>", "Employee id, e.g. 33god-pm")
  .description("Take an employee out of service but keep their record: bloodbank off, board claim removed, live channels parked, then who gets each ticket")
  .option("--reason <text>", "Why; recorded as offline_reason on any channel it parks")
  .option("--archive-desk", "Also move the desk to <fleet home>/profiles-retired/ so the shared gateway stops loading it (kept, never deleted)")
  .option("--apply", "Write the change (default is a dry run)")
  .option("--json", "Output machine-parseable JSON (the full record, including the removed plane block)")
  .action(async (employee: string, options) => {
    guardBrokenPipe();
    const result = await retireFromService(employee, { apply: Boolean(options.apply), reason: options.reason, archiveDesk: Boolean(options.archiveDesk) });
    await writeStdout(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${formatRetireResult(result)}\n`);
    await exitAfterFlush(result.ok ? 0 : 1);
  });

// ============================================================================
// COMPANY IDENTITY
// ============================================================================
//
// Who an employee is to the company: one subject and `<handle>@agents.delo.sh`
// on the definition the employee already owns. `enroll` and `status` preview
// unless `--apply`; a blocker writes nothing and exits 1.

const collect = (value: string, previous: string[] = []) => [...previous, value];

const identityCmd = program
  .command("identity")
  .description("Company identity: one subject and address per employee, on the definition they already own");

async function identityResult(action: () => Promise<{ ok: boolean }>, json: boolean, format: (result: Record<string, any>) => string = formatIdentityResult): Promise<void> {
  guardBrokenPipe();
  let result: { ok: boolean };
  try { result = await action(); }
  catch (error) { result = { ok: false, error: (error as Error).message } as { ok: boolean }; }
  await writeStdout(json ? `${JSON.stringify(result, null, 2)}\n` : format(result as Record<string, any>));
  await exitAfterFlush(result.ok ? 0 : 1);
}

function formatIdentityResult(result: Record<string, any>): string {
  const lines: string[] = [];
  if (result.error) lines.push(`✗ ${result.error}`);
  if (result.definition) lines.push(`${result.employee}: ${result.kind} definition ${result.definition}${result.person ? ` (person ${result.person})` : ""}`);
  if (result.from && typeof result.from === "object" && result.from.display_name !== undefined) {
    // FLUME-69 persona update: from/to are persona objects, not status strings.
    const { from, to } = result;
    lines.push(`  name ${from.display_name} -> ${to.display_name}${from.display_name === to.display_name ? "" : result.apply ? "" : " (preview)"}`);
    if (from.tone !== to.tone) lines.push(`  tone ${from.tone ?? "(none)"} -> ${to.tone}`);
    if (from.directives.length !== to.directives.length || JSON.stringify(from.directives) !== JSON.stringify(to.directives)) lines.push(`  directives ${from.directives.length} -> ${to.directives.length}`);
    for (const [key, value] of Object.entries(result.immutable ?? {})) lines.push(`  preserved ${key}${value === null || typeof value !== "object" ? `: ${JSON.stringify(value)}` : ""}`);
  } else {
    if (result.identity) lines.push(`  subject ${result.identity.subject}  ${result.identity.email}  ${result.identity.status}`);
    else if (result.enrolled === false && result.ok) lines.push("  not enrolled");
    if (result.from !== undefined) lines.push(`  status ${result.from ?? "none"} -> ${result.to}${result.apply ? "" : " (preview)"}`);
  }
  if (result.managed) lines.push(`  managed: agent.yaml ${result.managed.agent_yaml}; projection ${result.managed.projection?.length ? result.managed.projection.join(", ") : result.managed.projection}; registry ${result.managed.registry_row}`);
  if (result.recovery) lines.push(`  partial: definition retained; recover with ${result.recovery.next_action}`);
  if (result.rollback) {
    lines.push(`  rollback: definition_restored=${result.rollback.definition_restored} projection_converged_back=${result.rollback.projection_converged_back}`);
    if (result.rollback.converge_error) lines.push(`  ✗ rollback converge: ${result.rollback.converge_error}`);
    if (result.rollback.next_action) lines.push(`  ${result.rollback.next_action}`);
  }
  for (const surface of result.unmanaged ?? []) lines.push(`  unmanaged ${surface.surface}: ${surface.detail}`);
  if (result.changed !== undefined && result.ok) lines.push(`  ${result.changed ? (result.apply ? "written" : "would change (preview; pass --apply)") : "no change"}`);
  for (const write of result.writes ?? []) lines.push(`  wrote ${write}`);
  if (result.receipt) lines.push(`  receipt ${result.receipt}`);
  for (const board of result.boards ?? []) lines.push(`  board ${board.identifier} (${board.id}) verified by Pilot`);
  if (result.actor?.id && result.provider === "plane") lines.push(`  native user ${result.actor.id} (${result.actor.email}) evidence ${result.evidence}${result.credential ? `; static ${result.credential.type}, expiry not observable` : ""}`);
  for (const step of result.enrollment?.prerequisites ?? []) lines.push(`  enroll: ${step}`);
  if (result.credentials?.plane) lines.push(`  plane credential: static ${result.credentials.plane.type}, expiry observable ${String(result.credentials.plane.expiry?.observable)}, ${result.credentials.plane.verified ? "verified by Pilot" : "not verified"}`);
  for (const blocker of result.blockers ?? []) lines.push(`  ✗ ${blocker.code}: ${blocker.detail}${blocker.provider_code ? ` [px ${blocker.provider_code}${blocker.board ? ` on ${blocker.board}` : ""}]` : ""}`);
  for (const [name, cap] of Object.entries(result.capabilities ?? {}) as [string, any][]) lines.push(`  ${name}: ${cap.action} — ${cap.detail}`);
  for (const candidate of result.reconcile ?? []) lines.push(`  reconcile ${candidate.provider} ${candidate.principal} (${candidate.adoptable === false ? "not adoptable" : candidate.state}) ${candidate.description ?? ""}${candidate.adoptable === false && candidate.disposition ? ` — ${candidate.disposition}` : ""}`.trimEnd());
  for (const warning of result.warnings ?? []) lines.push(`  ! ${warning}`);
  for (const [name, check] of Object.entries(result.checks ?? {}) as [string, any][]) {
    lines.push(`${name}: ${check.status}, not ready — ${check.detail}`);
    for (const e of check.evidence) lines.push(`  GET ${e.path} -> ${e.http_status ?? "no response"} at ${e.observed_at}${e.error ? ` (${e.error})` : ` ${JSON.stringify(e.measured)}`}`);
  }
  for (const [name, state] of Object.entries(result.probes ?? {})) lines.push(`probe ${name}: ${state}`);
  if (result.note) lines.push(result.note);
  return `${lines.join("\n")}\n`;
}

identityCmd
  .command("enroll")
  .argument("<employee>", "Registry id, unhired specialist, or person name")
  .description("Give an existing employee one persistent subject and address on their own definition")
  .option("--handle <handle>", "Handle to enroll under (default: the person's name; immutable once enrolled)")
  .option("--as-post", "An unnamed post enrolls as itself: handle and address use its post id (no-op for a named person)")
  .option("--apply", "Write the enrollment (default is a preview)")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, options) => {
    await identityResult(() => enrollEmployee(employee, { apply: Boolean(options.apply), handle: options.handle, asPost: Boolean(options.asPost) }), options.json);
  });

identityCmd
  .command("show")
  .argument("<employee>", "Registry id, unhired specialist, or person name")
  .description("Read an employee's company identity; legacy definitions stay readable")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, options) => {
    await identityResult(async () => showEmployeeIdentity(employee), options.json);
  });

identityCmd
  .command("manifest")
  .argument("[employee]", "Registry id, unhired specialist, or person name; omitted, every agent the project at --project (default: cwd) declares, its PM first")
  .description("FLUME-93: which identity-manifest points the employee holds (vault item, gateway key, Plane, inbox, voice, avatar; Telegram optional), from local evidence only — no provider is asked")
  .option("--project <dir>", "With no employee: the project directory to read .project.json from (default: cwd, searching upward)")
  .option("--markdown", "Markdown, as an agent CLI's /identity shows it")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string | undefined, options) => {
    const name = employee?.trim();
    await identityResult(async () => name ? employeeManifest(name) : projectManifest(options.project ?? process.cwd()), options.json, options.markdown ? formatManifestMarkdown : formatManifestResult);
  });

identityCmd
  .command("voice")
  .argument("[employee]", "Registry id, unhired specialist, or person name (default: the desk this runs inside), or `project-pm`: the PM whose project_path contains --cwd")
  .description("The voice the employee speaks; --assign <voice> pins an existing Vox voice, --assign <new> --clone \"<who>\" clones one first (voxxy voice clone), --clear inherits the fleet default again (preview unless --apply)")
  .option("--assign <voice>", "Vox voice slug to pin on the employee's desk")
  .option("--clone <who>", "Clone a new Vox voice from a description first (\"Meg from Family Guy\"), saved as the --assign slug")
  .option("--pick <n>", "--clone only: take the Nth ranked clip (needed unattended for fictional characters)", (v: string) => Number.parseInt(v, 10))
  .option("--force", "--clone only: re-clone over an existing Vox voice of that name")
  .option("--clear", "Drop the desk's pin: speak the fleet default (~/.hermes/config.yaml tts.vox.voice)")
  .option("--cwd <directory>", "With `project-pm`: the directory to find the owning PM for (default: caller's current directory); no PM owns it = exit 1")
  .option("--apply", "Write (and clone); without it, preview only")
  .option("--no-reload", "Write but do not cycle the desk through the gateway")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string | undefined, options) => {
    await identityResult(async () => employeeVoice(employee, { assign: options.assign, clone: options.clone, pick: options.pick, force: Boolean(options.force), clear: Boolean(options.clear), apply: Boolean(options.apply), noReload: options.reload === false, cwd: options.cwd }), options.json, formatVoiceResult);
  });

identityCmd
  .command("status")
  .argument("<employee>", "Registry id, unhired specialist, or person name")
  .argument("<status>", "active | suspended (for retired use identity retire)")
  .description("Record local employment status; provider access is not revoked here; retirement requires identity retire")
  .option("--apply", "Write the change (default is a preview)")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, status: string, options) => {
    await identityResult(() => setEmployeeStatus(employee, status, { apply: Boolean(options.apply) }), options.json);
  });

identityCmd
  .command("update")
  .argument("<employee>", "Registry id, unhired specialist, or person name (portable specialists only today)")
  .description("FLUME-69: update an employee's persona — display name and charter tone/directives — on the definition they already own. Identity, company identity, bindings, memory banks, skills and desk are proven preserved. Provider display names, vault labels, mailbox and avatars are NOT changed (reported unmanaged). Preview unless --apply")
  .option("--name <name>", "New display name (the person's name; never derived personality)")
  .option("--tone <tone>", "New charter tone sentence")
  .option("--directives-file <path>", "YAML list (or one-per-line) of replacement charter directives")
  .option("--apply", "Write the definition and converge the projection (default is a preview)")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, options) => {
    await identityResult(() => updateEmployeePersona(employee, { apply: Boolean(options.apply), name: options.name, tone: options.tone, directivesFile: options.directivesFile }), options.json);
  });

identityCmd
  .command("provision")
  .argument("<employee>", "Registry id, unhired specialist, or person name")
  .description("FLUME-56/62: live accounts for an enrolled employee — Access service token, mailbox rule + allowlist, vault item, and the employee's own native Plane user (Pilot enrolls it; Flume binds, adopts and projects the key into the desk) (preview unless --apply)")
  .option("--apply", "Perform the provider mutations (default is a preview)")
  .option("--only <capability>", "Run only this capability group: access (Cloudflare, mailbox, vault) or plane (native Plane user, binding, adoption, desk key). Repeatable. Without it, plane runs only when the provisioning config has a plane: block", (value: string, previous: string[] = []) => [...previous, value], [] as string[])
  .option("--no-reload", "Plane desk projection: write and render the desk, do not cycle the running gateway profile")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, options) => {
    const only = (options.only ?? []) as string[];
    const unknown = only.filter(group => !(PROVISION_GROUPS as readonly string[]).includes(group));
    if (unknown.length) { console.error(`error: --only takes ${PROVISION_GROUPS.join(" or ")}, not ${unknown.join(", ")}`); process.exitCode = 2; return; }
    await identityResult(() => provisionEmployee(employee, { apply: Boolean(options.apply), only: only as ProvisionGroup[], noReload: options.reload === false }), options.json);
  });

identityCmd
  .command("bind")
  .argument("<employee>", "Registry id, unhired specialist, or person name")
  .argument("<provider>", "Provider key, e.g. github or plane")
  .description("FLUME-50/52: bind one provider principal to an enrolled employee, by reference only (preview unless --apply). github: principal = App ID, instance = installation ID, credential-ref = op://<vault>/<item-uuid>/<field-id> of the App private key. plane: principal = the native Plane user UUID, instance = https://<host>/<workspace>, credential-ref = the employee's own PAT by item UUID and field ID (to have the user and key created for you, use `identity provision --only plane`)")
  .option("--principal <id>", "Provider principal (github: the numeric App ID; plane: the native user UUID)")
  .option("--instance <id>", "Provider instance (github: the numeric installation ID; plane: https://<host>/<workspace-slug>)")
  .option("--credential-ref <ref>", "op:// reference to the credential; never a value")
  .option("--attribution-mode <mode>", "native | shared_bot_attributed")
  .option("--apply", "Write the binding (default is a preview)")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, provider: string, options) => {
    await identityResult(() => bindProvider(employee, provider, { principal: options.principal, instance: options.instance, credentialRef: options.credentialRef, attributionMode: options.attributionMode }, { apply: Boolean(options.apply) }), options.json);
  });

identityCmd
  .command("adopt-actor")
  .argument("<employee>", "Registry id, unhired specialist, or person name")
  .argument("<provider>", "Provider key; github or plane")
  .description("FLUME-51/52: record the native actor ID on the employee's binding, as the provider reports it (preview unless --apply). github: the bot user ID of the employee's own App. plane: the native user UUID, verified by Pilot (`px identity verify`) on every --board. Never mints a token")
  .option("--board <board>", "plane: board identifier or UUID to verify membership on; repeatable, every board must pass", collect)
  .option("--apply", "Write native_actor_id (default is a preview)")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, provider: string, options) => {
    await identityResult(() => adoptNativeActor(employee, provider, { apply: Boolean(options.apply), boards: options.board }), options.json);
  });

// ----------------------------------------------------------------------------
// LIFECYCLE (FLUME-53): suspend, restore, retire, rotate; prove the person is still the person
// ----------------------------------------------------------------------------
//
// Every one is a preview unless `--apply`; a preview reads providers and writes nothing. A blocker exits 1 before any
// provider call. `--apply` exits 1 while a step is unresolved; re-run the same command and it converges.

async function lifecycleResult(action: () => Promise<{ ok: boolean }>, json: boolean): Promise<void> {
  guardBrokenPipe();
  let result: { ok: boolean };
  try { result = await action(); }
  catch (error) { result = { ok: false, error: (error as Error).message } as { ok: boolean }; }
  await writeStdout(json ? `${JSON.stringify(result, null, 2)}\n` : formatLifecycleResult(result as Record<string, any>));
  await exitAfterFlush(result.ok ? 0 : 1);
}

const REVOKE_HELP = "Also revoke at this provider: cloudflare_access | github | gateway (repeatable)";

identityCmd
  .command("suspend")
  .argument("<employee>", "Registry id, unhired specialist, or person name")
  .description("FLUME-53: suspend an employee. Status first, then the mailbox allowlist (captured, deleted, verified), then only the --revoke adapters. Reports what is still usable (preview unless --apply)")
  .option("--revoke <adapter>", REVOKE_HELP, collect)
  .option("--apply", "Perform it (default is a preview that writes nothing)")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, options) => {
    await lifecycleResult(() => suspendEmployee(employee, { apply: Boolean(options.apply), revoke: options.revoke }), options.json);
  });

identityCmd
  .command("restore")
  .argument("<employee>", "Registry id, unhired specialist, or person name")
  .description("FLUME-53: return a suspended employee to service. Re-puts the captured allowlist record, un-suspends a GitHub installation only if this lifecycle suspended it, and writes status active LAST (preview unless --apply)")
  .option("--apply", "Perform it (default is a preview that writes nothing)")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, options) => {
    await lifecycleResult(() => restoreEmployee(employee, { apply: Boolean(options.apply) }), options.json);
  });

identityCmd
  .command("retire")
  .argument("<employee>", "Registry id, unhired specialist, or person name")
  .description("FLUME-53: retire an employee (terminal). Suspend plus the routing rule disabled and a tombstone that outlives `flume offboard`; --revoke all names every revocable adapter. Stored mail is kept (preview unless --apply)")
  .option("--revoke <adapter>", `${REVOKE_HELP}, or all`, collect)
  .option("--apply", "Perform it (default is a preview that writes nothing)")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, options) => {
    await lifecycleResult(() => retireEmployee(employee, { apply: Boolean(options.apply), revoke: options.revoke }), options.json);
  });

identityCmd
  .command("credentials")
  .argument("<employee>", "Registry id, unhired specialist, or person name")
  .description("FLUME-53: read-only. Every credential the employee holds, what each provider says about it, and complete_revocation (true only if all are revoked or never issued)")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, options) => {
    await lifecycleResult(() => employeeCredentials(employee), options.json);
  });

identityCmd
  .command("rotate")
  .argument("<employee>", "Registry id, unhired specialist, or person name")
  .argument("<provider>", "cloudflare_access | github | plane (gateway rotation is `flume gateway-key rotate`)")
  .description("FLUME-53: change a binding's credential_ref and nothing else; the principal, instance and native actor stay. The old key is reported manual-action-required, never assumed revoked (preview unless --apply)")
  .requiredOption("--credential-ref <ref>", "op:// reference to the new credential; never a value")
  .option("--principal <id>", "Must equal the current principal; a different one is a different identity")
  .option("--instance <id>", "Must equal the current instance")
  .option("--apply", "Write the new reference (default is a preview)")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, provider: string, options) => {
    await lifecycleResult(() => rotateEmployeeCredential(employee, provider, { credentialRef: options.credentialRef, principal: options.principal, instance: options.instance }, { apply: Boolean(options.apply) }), options.json);
  });

identityCmd
  .command("continuity")
  .argument("<employee>", "Registry id, unhired specialist, or person name")
  .description("FLUME-53: is history still pointing at the same person? Compares subject, handle, email, principal, native actor and mailbox prefix with the recorded baseline; rotation and a post move are reported, not broken")
  .option("--record", "Record the baseline (preview unless --apply)")
  .option("--comment <spec>", "Check provenance: <employee>:<uuid> (Plane receipts) or <employee>:<issue|review>:<id> (GitHub); repeatable", collect)
  .option("--apply", "With --record: write the baseline")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, options) => {
    await lifecycleResult(() => employeeContinuity(employee, { record: Boolean(options.record), apply: Boolean(options.apply), comments: options.comment }), options.json);
  });

identityCmd
  .command("readiness")
  .description("What is unproven about the accounts company identity needs; never ready, never free")
  .option("--probe <provider>", "Measure with read-only GET requests (cloudflare; token from CLOUDFLARE_API_TOKEN)", (value: string, previous: string[] = []) => [...previous, value])
  .option("--json", "Output machine-parseable JSON")
  .action(async (options) => {
    await identityResult(() => identityReadiness({ probe: options.probe }), options.json);
  });

identityCmd
  .command("recent")
  .argument("<employee>", "Registry id, unhired specialist, or person name (must be a NAMED person)")
  .description("The recall compass: the named agent's last 5 projects, most-recent-first")
  .option("--touch <project>", "Record an interaction with this project (preview unless --apply)")
  .option("--at <iso8601>", "Interaction timestamp (default: now)")
  .option("--source <label>", "Interaction source label", "manual")
  .option("--apply", "Write the touch (default is a preview)")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, options) => {
    if (options.touch) {
      await identityResult(() => touchProject(employee, options.touch, { apply: Boolean(options.apply), at: options.at, source: options.source }), options.json);
    } else {
      await identityResult(async () => readRecency(employee), options.json);
    }
  });

identityCmd
  .command("recall")
  .argument("<employee>", "Registry id, unhired specialist, or person name (must be a NAMED person)")
  .description("Effective personal recall list: write bank, then declared banks most-recently-interacted first")
  .option("--narrow", "Intersect the declared set with recent projects instead of re-ordering")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, options) => {
    await identityResult(async () => effectiveRecall(employee, { narrow: Boolean(options.narrow) }), options.json);
  });

// ============================================================================
// HERMES ROUTING PROJECTION
// ============================================================================

const routingCmd = program
  .command("routing")
  .description("The routing claims of the Hermes registry (who answers for a repo, which boards they claim), without the rest of it");

routingCmd
  .command("show")
  .description("Print the routing projection of this host's registry (contracts/hermes-routing.schema.json); read-only")
  .option("--registry <path>", "Registry file (default: HERMES_AGENTS_REGISTRY, HERMES_FLEET_REGISTRY_FILE or ~/.hermes/agents-registry.yaml)")
  .action(async (options) => {
    try { await writeStdout(`${JSON.stringify(await readHermesRouting(options.registry ?? channelRegistryPath()), null, 2)}\n`); }
    catch (error) { console.error((error as Error).message); await exitAfterFlush(1); }
  });

routingCmd
  .command("serve")
  .description(`Serve the projection at GET /v1/hermes-routing to callers whose bearer token matches ${ROUTING_TOKENS_ENV} (one or two SHA-256 digests, never the token)`)
  .option("--registry <path>", "Registry file (default: as for show)")
  .option("--host <host>", "Listen host (default: 127.0.0.1)")
  .option("--port <port>", `Listen port (default: ${ROUTING_PORT})`, (value: string) => Number(value))
  .action(async (options) => {
    try {
      const digests = routingTokenDigests(process.env[ROUTING_TOKENS_ENV]);
      const { server, url } = await startRoutingServer({ registry: options.registry ?? channelRegistryPath(), digests, host: options.host, port: options.port });
      await writeStdout(`${JSON.stringify({ event: "listening", url })}\n`);
      const stop = () => { server.close(() => process.exit(0)); server.closeAllConnections(); };
      process.once("SIGTERM", stop);
      process.once("SIGINT", stop);
    } catch (error) {
      console.error((error as Error).message);
      await exitAfterFlush(1);
    }
  });

// ============================================================================
// EMPLOYEE ACCESS
// ============================================================================
//
// Authenticate who is asking, independently of the harness. `serve` is the
// facade; `run` and `launch` are the trusted launchers; `request` is the plain
// client. Fixture grants for every service but github, which mints a real
// single-repository installation token for the employee's own App.

const accessCmd = program
  .command("access")
  .description("Employee access: authenticate requests by Cloudflare Access assertion plus a launcher-signed run");

accessCmd
  .command("serve")
  .description("Run the access facade (fixture grants; GitHub App installation tokens for service github; POST /v1/mail/authorize for the agents-facade Worker's mailbox reads); put Cloudflare Access in front of it")
  .option("--config <path>", "Access configuration (default: FLUME_ACCESS_CONFIG or ~/.config/flume/employee-access.yaml)")
  .option("--host <host>", "Listen host (default: config listen.host or 127.0.0.1)")
  .option("--port <port>", "Listen port (default: config listen.port or 8787)", (value: string) => Number(value))
  .action(async (options) => {
    try {
      const configPath = options.config ?? accessConfigPath();
      const { server, url } = await startAccessServer(loadAccessConfig(configPath), { host: options.host, port: options.port, configPath });
      await writeStdout(`${JSON.stringify({ event: "listening", url, github_api_base: githubApiBase(), runtime: accessRuntime() })}\n`);
      const stop = () => server.close(() => process.exit(0));
      process.once("SIGTERM", stop);
      process.once("SIGINT", stop);
    } catch (error) {
      console.error((error as Error).message);
      await exitAfterFlush(1);
    }
  });

accessCmd
  .command("run")
  .argument("<employee>", "Enrolled employee (registry id, desk name or person)")
  .argument("<command...>", "Command to run, after --")
  .option("--cwd <directory>", "Working directory (default: caller's current directory)")
  .description("Run any command as an enrolled employee with only that employee's access (trusted launcher)")
  .action(async (employee: string, command: string[], options) => {
    try { process.exitCode = await runEmployeeCommand(employee, command, options.cwd); }
    catch (error) { console.error((error as Error).message); process.exitCode = 1; }
  });

accessCmd
  .command("as")
  .argument("<employee>", "Enrolled employee (registry id, desk name or person), or `project-pm`: the PM whose project_path contains --cwd")
  .argument("<command...>", "Command to run, after --")
  .option("--cwd <directory>", "Working directory (default: caller's current directory)")
  .description("Run a command whose Plane writes (px) are attributed to <employee>: PLANE_API_KEY = its own adopted key reference; nothing else changes. For jobs, workers and scripts acting for an employee outside its desk")
  .action(async (employee: string, command: string[], options) => {
    try {
      const { employeePlaneKeyRef, projectOwnerOf } = await import("./workforce/plane-desk");
      if (employee === "project-pm") employee = projectOwnerOf(options.cwd ?? process.cwd());
      const ref = employeePlaneKeyRef(employee);
      const { spawn } = await import("node:child_process");
      const { resolve } = await import("node:path");
      process.exitCode = await new Promise<number>((done, fail) => {
        const child = spawn(command[0]!, command.slice(1), { cwd: resolve(options.cwd ?? process.cwd()), stdio: "inherit",
          env: { ...process.env, PLANE_API_KEY: ref, FLUME_PLANE_AS: employee } });
        child.once("error", error => fail(new Error(`Cannot run ${command[0]}: ${error.message}`)));
        child.once("close", (code, signal) => done(code ?? (signal ? 1 : 0)));
      });
    } catch (error) { console.error((error as Error).message); process.exitCode = 1; }
  });

accessCmd
  .command("request")
  .argument("[command...]", "With --exec: the consumer to run, after --")
  .description("Request access as the launched employee; identity comes from the launcher's environment, never a flag")
  .requiredOption("--service <service>", "Service the access is for")
  .requiredOption("--resource <resource>", "Resource within the service (github: owner/repo)")
  .requiredOption("--permission <permission>", "Permission wanted (repeatable; github: <name>:<read|write>)", (value: string, previous: string[] = []) => [...previous, value])
  .option("--lifetime <seconds>", "Requested lifetime in seconds (not supported for github)", (value: string) => Number(value))
  .option("--request-id <id>", "Idempotency key (default: a fresh one)")
  .option("--employee <employee>", "May only repeat the authenticated employee; anything else is denied")
  .option("--exec", "Run the consumer after -- with the granted GitHub token as GH_TOKEN/GITHUB_TOKEN; the token is never printed")
  .action(async (command: string[], options) => {
    guardBrokenPipe();
    try {
      const github = options.service === "github";
      if (github && !options.exec) throw new Error("service github delivers its token only with --exec -- <consumer>; a GitHub token is never printed");
      if (options.exec && !github) throw new Error("--exec delivers a GitHub installation token; use it with --service github");
      if (options.exec && !command.length) throw new Error("--exec needs a consumer after --");
      if (!options.exec && command.length) throw new Error("A command after -- needs --exec");
      const result = await requestAccess({ service: options.service, resource: options.resource, permissions: options.permission, lifetimeSeconds: options.lifetime, requestId: options.requestId, employee: options.employee });
      if (options.exec && result.body.status === "granted") {
        // stdout belongs to the consumer: the redacted receipt goes to stderr.
        process.stderr.write(`${JSON.stringify(printableResult(result.body), null, 2)}\n`);
        await exitAfterFlush(await execWithGithubToken(result.body, command));
        return;
      }
      await writeStdout(`${JSON.stringify(printableResult(result.body), null, 2)}\n`);
      await exitAfterFlush(result.body.status === "granted" ? 0 : 1);
    } catch (error) {
      await writeStdout(`${JSON.stringify({ ok: false, status: "error", error: (error as Error).message }, null, 2)}\n`);
      await exitAfterFlush(1);
    }
  });

accessCmd
  .command("receipts")
  .description("FLUME-53: read-only. Join the facade's request, mail, denial and lifecycle records for one employee or run by subject, run_id and operation_id; whitelisted fields only")
  .option("--employee <employee>", "The employee (registry id, desk name or person)")
  .option("--run <run id>", "One run; adds that subject's lifecycle operations inside the run window")
  .option("--since <iso8601>", "Only records at or after this time")
  .option("--gateway-proof <file>", "Output of gateway-proof.py check; verified only if verified:true and every token_name is the employee's own consumer")
  .option("--json", "Output machine-parseable JSON")
  .action(async (options) => {
    guardBrokenPipe();
    let report: Record<string, any>;
    try { report = accessReceipts({ employee: options.employee, run: options.run, since: options.since, gatewayProof: options.gatewayProof }); }
    catch (error) { report = { ok: false, blockers: [{ code: "receipts-failed", detail: (error as Error).message.split("\n")[0] }] }; }
    const lines = report.ok
      ? [`${report.employee ?? report.handle}: subject ${report.subject}, ${report.run_ids.length} run(s), ${report.operations.length} lifecycle operation(s), ${report.rows.length} record(s)`,
        ...report.runs.map((run: any) => `  run ${run.run_id} ${run.harness ?? "?"}: ${run.requests} request(s), ${run.grants} grant(s), ${run.mail_authorizations} mail, ${run.denials} denied`),
        ...report.operations.map((op: any) => `  operation ${op.operation_id} ${op.command}: ${op.steps.map((step: any) => `${step.step}=${step.outcome}`).join(", ")}`),
        `  gateway ${report.gateway.owner_ticket} evidence ${report.gateway.evidence_status}${report.gateway.proof ? `; proof ${report.gateway.proof.status}` : ""}`]
      : (report.blockers ?? []).map((blocker: any) => `✗ ${blocker.code}: ${blocker.detail}`);
    await writeStdout(options.json ? `${JSON.stringify(report, null, 2)}\n` : `${lines.join("\n")}\n`);
    await exitAfterFlush(report.ok ? 0 : 1);
  });

accessCmd
  .command("github-inspect")
  .description("Read-only discovery of a GitHub App and its installations (app-JWT GETs only; never mints, writes or adopts)")
  .option("--employee <employee>", "Inspect the App in this employee's github binding")
  .option("--app-id <id>", "Inspect this App (with --key-ref)")
  .option("--key-ref <ref>", "op:// reference to the App private key (with --app-id)")
  .option("--json", "Output machine-parseable JSON")
  .action(async (options) => {
    guardBrokenPipe();
    let report: Awaited<ReturnType<typeof githubInspect>>;
    try { report = await githubInspect({ employee: options.employee, appId: options.appId, keyRef: options.keyRef }); }
    catch (error) { report = { ok: false, observed_at: new Date().toISOString(), evidence: githubEvidence(), error: (error as Error).message }; }
    const lines = report.ok && report.app
      ? [`app ${report.app.id} ${report.app.slug} (client ${report.app.client_id ?? "?"}) owned by ${report.app.owner.login ?? "?"}`, `bot_login ${report.bot_login}`, ...(report.installations ?? []).map(i => `installation ${i.id}: ${i.account ?? "?"} (${i.repository_selection ?? "?"}) ${i.suspended ? "SUSPENDED " : ""}${Object.entries(i.permissions).map(([k, v]) => `${k}:${v}`).join(",")}`), ...(report.truncated ? ["(installation list truncated)"] : []), `observed_at ${report.observed_at} evidence ${report.evidence}`]
      : [`✗ ${report.error}`];
    await writeStdout(options.json ? `${JSON.stringify(report, null, 2)}\n` : `${lines.join("\n")}\n`);
    await exitAfterFlush(report.ok ? 0 : 1);
  });

// ============================================================================
// EMPLOYEE MAIL (FLUME-53)
// ============================================================================
//
// A plain client, like `access request`: it reads only what the launcher put in the environment, so it has no identity
// flag, and there is no send path. Run it as `flume access run <employee> -- flume mail list`.

const mailCmd = program
  .command("mail")
  .description("Read the launched employee's own mailbox through the agents-facade Worker; no identity flag, no send");

async function mailResult(action: () => Promise<{ http_status: number; body: Record<string, unknown> }>): Promise<void> {
  guardBrokenPipe();
  try {
    const result = await action();
    await writeStdout(`${JSON.stringify(result.body, null, 2)}\n`);
    await exitAfterFlush(result.body.ok === true ? 0 : 1);
  } catch (error) {
    await writeStdout(`${JSON.stringify({ ok: false, status: "error", error: (error as Error).message }, null, 2)}\n`);
    await exitAfterFlush(1);
  }
}

mailCmd
  .command("list")
  .description("List the launched employee's messages (id, size, received, from, subject)")
  .action(async () => { await mailResult(() => requestMail({ operation: "list" })); });

mailCmd
  .command("read")
  .argument("<id>", "Message id: the 64-hex content hash from `mail list`")
  .description("Read one of the launched employee's messages (raw)")
  .action(async (id: string) => { await mailResult(() => requestMail({ operation: "read", message_id: id })); });

// ============================================================================
// REVIEW COMMENTS WITH VERIFIED AUTHORSHIP (FLUME-51)
// ============================================================================
//
// Consumers of the FLUME-50 installation token: run them as
//   flume access run <e> -- flume access request --service github --resource o/r --permission ... --exec -- flume comment post ...
// They need the GH_TOKEN and FLUME_* environment `--exec` sets, and nothing else.

const commentCmd = program
  .command("comment")
  .description("Leave and verify GitHub comments as the launched employee; authorship is whatever GitHub reads back, never text");

commentCmd
  .command("post")
  .argument("<repository>", "owner/repo (must be the repository the token was granted for)")
  .argument("<number>", "Pull request or issue number")
  .description("Post one marked comment (conversation, or a single-line inline review comment with --review) and read it back from GitHub; at most one POST per invocation")
  .option("--body <text>", "Comment text")
  .option("--body-file <path>", "Read the comment text from a file")
  .option("--marker <key>", "Idempotency marker, 8-128 of [A-Za-z0-9._-] (default: a fresh UUID); re-run with the same one after comment-ambiguous")
  .option("--review", "Post an inline review comment on the PR head instead of a conversation comment")
  .option("--commit <sha>", "With --review: the full head SHA being reviewed")
  .option("--path <file>", "With --review: the file path")
  .option("--line <n>", "With --review: the single line")
  .option("--side <side>", "With --review: RIGHT (default) or LEFT")
  .option("--start-line <n>", "Refused: multi-line ranges are unsupported")
  .option("--position <n>", "Refused: diff positions are unsupported")
  .option("--subject-type <type>", "Refused: file-level comments are unsupported")
  .option("--event <event>", "Refused: review events are unsupported")
  .option("--json", "Output machine-parseable JSON")
  .action(async (repository: string, number: string, options) => {
    guardBrokenPipe();
    const unsupported = [["startLine", "--start-line"], ["position", "--position"], ["subjectType", "--subject-type"], ["event", "--event"]].filter(([key]) => options[key!] !== undefined).map(([, flag]) => flag!);
    const result = await postComment({ repository, number, body: options.body, bodyFile: options.bodyFile, marker: options.marker, review: Boolean(options.review), commit: options.commit, path: options.path, line: options.line, side: options.side, unsupported });
    await writeStdout(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${formatCommentResult(result)}\n`);
    await exitAfterFlush(result.ok ? 0 : 1);
  });

commentCmd
  .command("verify")
  .argument("<repository>", "owner/repo (must be the repository the token was granted for)")
  .description("Read each comment from GitHub and report whether the named employees' own distinct bots wrote them (read-only; native-distinct-verified or not-native-distinct)")
  .requiredOption("--comment <employee:kind:id>", "<employee>:<issue|review>:<comment id>, repeatable; any other kind (commit, ...) is unsupported-evidence", collect)
  .option("--json", "Output machine-parseable JSON")
  .action(async (repository: string, options) => {
    guardBrokenPipe();
    const result = await verifyComments({ repository, comments: options.comment });
    await writeStdout(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${formatCommentResult(result)}\n`);
    await exitAfterFlush(result.ok ? 0 : 1);
  });

commentCmd
  .command("verify-plane")
  .argument("<ref>", "ticket ref, e.g. TEST-14")
  .description("FLUME-52: read a ticket's comments through Pilot (`px show`) and report whether the named employees' own distinct native Plane users wrote them (read-only on Plane; receipt only with --apply)")
  .requiredOption("--comment <employee:comment-id>", "<employee>:<comment uuid>, repeatable", collect)
  .option("--apply", "Append a receipt to plane-verifications.jsonl (default is read-only)")
  .option("--json", "Output machine-parseable JSON")
  .action(async (ref: string, options) => {
    guardBrokenPipe();
    const result = verifyPlaneComments({ ref, comments: options.comment, apply: Boolean(options.apply) });
    await writeStdout(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${formatPlaneCommentResult(result)}\n`);
    await exitAfterFlush(result.ok ? 0 : 1);
  });

// ============================================================================
// CHANNELS: park a chat bot on purpose, and bring it back
// ============================================================================

const channelCmd = program
  .command("channel")
  .description("An employee's chat channels: park one offline (token rotated out, Telegram's active-bot cap) and bring it back");

async function channelResult<T extends { ok: boolean }>(action: () => Promise<T>, json: boolean, format: (result: T) => string): Promise<void> {
  guardBrokenPipe();
  let result: T;
  try { result = await action(); }
  catch (error) { result = { ok: false, blockers: [{ code: "channel-failed", detail: (error as Error).message }] } as unknown as T; }
  const failed = result as unknown as { blockers?: Array<{ code: string; detail: string }> };
  await writeStdout(json ? `${JSON.stringify(result, null, 2)}\n`
    : (result as { employee?: string }).employee || Array.isArray((result as { rows?: unknown }).rows) || !failed.blockers?.length ? format(result)
      : `${failed.blockers.map((blocker) => `✗ ${blocker.code}: ${blocker.detail}`).join("\n")}\n`);
  await exitAfterFlush(result.ok ? 0 : 1);
}

channelCmd
  .command("offline")
  .argument("<employee>", "Registry id (or profile name)")
  .description("Park a channel: keep the credential reference, pin the platform disabled, record why. Preview unless --apply")
  .option("--platform <platform>", "telegram or slack", "telegram")
  .option("--reason <text>", "Why it is parked; recorded as offline_reason")
  .option("--apply", "Write it (default is a preview)")
  .option("--no-reload", "Do not touch the running gateway; the change is written but not picked up")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, options) => {
    await channelResult(() => channelOffline(employee, { platform: options.platform, reason: options.reason, apply: Boolean(options.apply), noReload: options.reload === false }), options.json, formatChannelResult);
  });

channelCmd
  .command("online")
  .argument("<employee>", "Registry id (or profile name)")
  .description("Bring a channel back. With --credential-ref this is the rotation path: the new bot is verified with its platform (getMe) first. Preview unless --apply")
  .option("--platform <platform>", "telegram or slack", "telegram")
  .option("--credential-ref <ref>", "op://<vault>/<item-uuid>/<field> of the NEW bot token (default: re-enable the reference already in the delta)")
  .option("--app-token-ref <ref>", "slack only: op:// reference of the app-level token")
  .option("--apply", "Verify, write and re-enable (default is a preview)")
  .option("--no-reload", "Do not touch the running gateway; the change is written but not picked up")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string, options) => {
    await channelResult(() => channelOnline(employee, { platform: options.platform, credentialRef: options.credentialRef, appTokenRef: options.appTokenRef, apply: Boolean(options.apply), noReload: options.reload === false }), options.json, formatChannelResult);
  });

channelCmd
  .command("list")
  .description("Every employee x platform: registry status, delta enabled, credential reference present (names only), live gateway state, and how many Telegram bots are active")
  .option("--employee <id>", "Only this employee")
  .option("--all", "Also list deferred channels nobody wired")
  .option("--json", "Output machine-parseable JSON")
  .action(async (options) => {
    await channelResult(async () => channelList(options.employee, { all: Boolean(options.all) }), options.json, formatChannelList);
  });

channelCmd
  .command("verify")
  .argument("[employee]", "Only this employee (registry id or profile name); default every employee")
  .description("Ask each platform whether every wired bot still exists (Telegram getMe, Slack auth.test; tokens resolved with op, never shown). With --park-rejected, park every live channel whose bot is rejected (deleted in BotFather, revoked). Preview unless --apply")
  .option("--platform <platform>", "telegram or slack (default both)")
  .option("--park-rejected", "Park (flume channel offline) every live channel the platform rejects; an unreachable platform is never a reason to park")
  .option("--reason <text>", "offline_reason for the channels it parks (default: '<Platform> rejected the token on <date> ...')")
  .option("--apply", "Write the parks (default is a preview)")
  .option("--no-reload", "Do not touch the running gateway; the change is written but not picked up")
  .option("--json", "Output machine-parseable JSON")
  .action(async (employee: string | undefined, options) => {
    await channelResult(() => channelVerify(employee, { platform: options.platform, parkRejected: Boolean(options.parkRejected), reason: options.reason, apply: Boolean(options.apply), noReload: options.reload === false }), options.json, formatChannelVerify);
  });

// ============================================================================
// GATEWAY KEYS: every desk on its own AutomaticAI gateway consumer
// ============================================================================

const gatewayKeyCmd = program
  .command("gateway-key")
  .description("Each Hermes desk's own AutomaticAI gateway key: status, create (what every hire runs), set, rotate");

async function gatewayKeyOutput<T extends { ok: boolean }>(action: () => T, json: boolean, format: (result: T) => string): Promise<void> {
  guardBrokenPipe();
  let result: T;
  try { result = action(); }
  catch (error) { result = { ok: false, error: (error as Error).message } as unknown as T; }
  const failed = result as unknown as { error?: string; rows?: unknown; members?: unknown };
  await writeStdout(json ? `${JSON.stringify(result, null, 2)}\n`
    : failed.rows || failed.members ? format(result) : `✗ ${failed.error ?? "failed"}\n`);
  await exitAfterFlush(result.ok ? 0 : 1);
}

gatewayKeyCmd
  .command("status")
  .argument("[desks...]", "Profile names or registry ids (default every desk)")
  .description("Read-only: the gateway consumer each desk runs on (own | shared | none | unreadable). No secret is read. Exits 1 while any desk lacks its own key")
  .option("--json", "Output machine-parseable JSON")
  .action(async (desks: string[], options) => {
    await gatewayKeyOutput(() => gatewayKeyStatus(desks), options.json, formatGatewayKeyStatus);
  });

gatewayKeyCmd
  .command("create")
  .argument("[desks...]", "Profile names or registry ids")
  .description("Mint (or confirm) each desk's own consumer hermes-<profile>, map it into its delta and re-render (flume hire runs this). Moves a desk off the shared consumer; refuses any other mapping. Preview unless --apply")
  .option("--shared", "Every desk running on the shared consumer or on none")
  .option("--group <group>", "Gateway owner group", "aai-personal")
  .option("--apply", "Mint, map and render (default is a preview)")
  .option("--restart", "Restart the host gateway once afterwards (hermes-gateway-restart) so the desks run their new key now")
  .option("--json", "Output machine-parseable JSON")
  .action(async (desks: string[], options) => {
    await gatewayKeyOutput(() => {
      const profiles = [...new Set([...desks.map((desk) => resolveDeskProfile(desk)), ...(options.shared ? desksWithoutOwnKey() : [])])];
      if (!profiles.length) {
        if (options.shared) return { ok: true, mode: "ensure", apply: Boolean(options.apply), members: [], restart: { state: "not-needed", command: "" } } as GatewayKeyResult;
        throw new Error("name at least one desk, or --shared");
      }
      return ensureGatewayKey(profiles, { apply: Boolean(options.apply), group: options.group, restart: Boolean(options.restart) });
    }, options.json, formatGatewayKeyResult);
  });

gatewayKeyCmd
  .command("set")
  .argument("<desk>", "Profile name or registry id")
  .description("Map an EXISTING consumer's vault reference into the desk, replacing what it maps. Nothing is minted; the reference must read back. Preview unless --apply")
  .requiredOption("--consumer <name>", "The consumer to map (never the shared `hermes`)")
  .option("--group <group>", "Gateway owner group", "aai-personal")
  .option("--apply", "Map and render (default is a preview)")
  .option("--restart", "Restart the host gateway afterwards so the desk runs the key now")
  .option("--json", "Output machine-parseable JSON")
  .action(async (desk: string, options) => {
    await gatewayKeyOutput(() => setGatewayKey(resolveDeskProfile(desk), options.consumer, { apply: Boolean(options.apply), group: options.group, restart: Boolean(options.restart) }), options.json, formatGatewayKeyResult);
  });

gatewayKeyCmd
  .command("rotate")
  .argument("<desks...>", "Profile names or registry ids")
  .description("Rotate each desk's own consumer: a new key is saved, then the old one is revoked, then the host gateway restarts once. Never rotates the shared consumer. Preview unless --apply")
  .option("--group <group>", "Gateway owner group", "aai-personal")
  .option("--apply", "Rotate (default is a preview)")
  .option("--no-restart", "Do not restart the host gateway (the desks fail with the revoked key until it restarts)")
  .option("--json", "Output machine-parseable JSON")
  .action(async (desks: string[], options) => {
    await gatewayKeyOutput(() => rotateGatewayKey([...new Set(desks.map((desk) => resolveDeskProfile(desk)))], { apply: Boolean(options.apply), group: options.group, restart: options.restart !== false }), options.json, formatGatewayKeyResult);
  });

// ============================================================================
// GATEWAY ROUTING STRATEGY: the whole Hermes fleet on automaticai/auto or a strategy (automaticai/<name>/auto)
// ============================================================================

const gatewayCmd = program
  .command("gateway")
  .description("The fleet's AutomaticAI gateway routing (keys are `flume gateway-key`; strategies themselves are `tokies strategy`)");

/** scripts/gateway-strategy.py with the terminal's stdio: it grants through tokies, edits the base and deltas, renders. */
function runGatewayStrategy(args: string[]): never {
  guardBrokenPipe();
  const engine = process.env.FLUME_GATEWAY_STRATEGY?.trim() || join(resolveFlumeRoot(), "scripts/gateway-strategy.py");
  const run = spawnSync("python3", [engine, ...args], { stdio: "inherit", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
  process.exit(run.error ? 1 : run.status ?? 1);
}

const gatewayStrategyCmd = gatewayCmd
  .command("strategy")
  .description("Switch the Hermes fleet (Telegram desks, the Bloodbank lane, delegated workers) between automaticai/auto and a routing strategy such as metered");

gatewayStrategyCmd
  .command("show")
  .description("Read-only: the strategy the fleet base and each desk run on")
  .option("--desk <desk...>", "Only these desks")
  .option("--json", "Output machine-parseable JSON")
  .action((options) => {
    const desks: string[] = (options.desk ?? []).map((desk: string) => resolveDeskProfile(desk));
    runGatewayStrategy(["show", ...desks.flatMap((desk) => ["--desk", desk]), ...(options.json ? ["--json"] : [])]);
  });

gatewayStrategyCmd
  .command("use")
  .argument("<name>", "A compiled routing strategy (tokies strategy list), or auto")
  .description("Grant it to every desk consumer (tokies strategy grant), then move every auto-family model in the fleet base and the deltas onto it and re-render. --desk is a canary: the base only gains the picker names. No restart. Preview unless --apply")
  .option("--desk <desk...>", "Only these desks (a canary)")
  .option("--apply", "Grant, write and render (default is a preview)")
  .option("--check-grants", "Preview: also dry-run the grants")
  .option("--json", "Output machine-parseable JSON")
  .action((name: string, options) => {
    const desks: string[] = (options.desk ?? []).map((desk: string) => resolveDeskProfile(desk));
    runGatewayStrategy(["use", name, ...desks.flatMap((desk) => ["--desk", desk]),
      ...(options.apply ? ["--apply"] : []), ...(options.checkGrants ? ["--check-grants"] : []), ...(options.json ? ["--json"] : [])]);
  });

// ============================================================================
// THE ORG CHART, RECORDS, REVIEWS, THE HANDBOOK
// ============================================================================

registerOrgCli(program);

// `handbook bootstrap` hangs off the namespace registerOrgCli created.
//
// It is not optional politeness: EnsureTemplateConfig writes "Bootstrapped by
// `flume handbook bootstrap`" into the header of the host config it generates,
// so the file names this command. It was `pj config bootstrap`.
const handbookCmd = program.commands.find((command) => command.name() === "handbook");
if (!handbookCmd) throw new Error("registerOrgCli did not register the handbook namespace");
handbookCmd
  .command("bootstrap")
  .description("Create ~/.config/hermes-agent-template/config.toml with host-correct defaults if missing")
  .option("--force", "Merge missing pinned-schema fields without replacing existing values")
  .option("--dry-run", "Show what would be written without writing")
  .action(async (options) => {
    const ctx: HermesAgentContext = {
      targetDir: process.cwd(),
      dryRun: Boolean(options.dryRun ?? false),
      forceConfig: Boolean(options.force ?? false),
    };
    const result = await new EnsureTemplateConfig(ctx).invoke();
    if (result.message) (result.success ? console.log : console.error)(result.message);
    if (!result.success) process.exitCode = 1;
  });

// ============================================================================
// THE HOST OVERLAY: what differs per machine (vault refs, gateway routes, host config, lane names)
// ============================================================================

function overlaySummary(loaded: OverlayLoad): Record<string, unknown> {
  if (loaded.status !== "ok") return { path: loaded.path, status: loaded.status, ...(loaded.status === "invalid" ? { errors: loaded.errors } : {}) };
  const overlay = loaded.overlay;
  return {
    path: loaded.path,
    status: "ok",
    version: overlay.version,
    ...(overlay.host ? { host: overlay.host } : {}),
    host_config: Object.fromEntries(Object.entries(overlay.hostConfig).map(([section, keys]) => [section, Object.keys(keys)])),
    vault: { name: overlay.vault.name ?? "(default)", gateway_tokens_item: overlay.vault.gatewayTokensItem ?? "(default)" },
    gateway: overlay.gateway ? { provider: overlay.gateway.provider, host: overlay.gateway.host, label: overlay.gateway.label, models: overlay.gateway.models.length } : "(default)",
    lanes: overlay.lanes.map((rule) => ({ match: rule.match, replace: rule.replace, bands: Object.keys(rule.states) })),
  };
}

function useOverlayFile(file: string | undefined): void {
  if (file) process.env[HOST_OVERLAY_ENV] = resolve(file);
}

const overlayCmd = program
  .command("overlay")
  .description("The per-host overlay: values that differ between flume hosts (vault, gateway routes, host config, lane names)");
overlayCmd
  .command("show")
  .description("Validate and summarize this host's overlay (absent means every default, i.e. big-chungus's values)")
  .option("--file <path>", `Check this overlay file instead of ${HOST_OVERLAY_ENV} or ~/.config/flume/host-overlay.yaml`)
  .option("--json", "Output machine-parseable JSON")
  .action(async (options) => {
    useOverlayFile(options.file);
    const loaded = loadHostOverlay(process.env, homedir());
    const summary = overlaySummary(loaded);
    if (options.json) await writeStdout(`${JSON.stringify(summary, null, 2)}\n`);
    else if (loaded.status === "absent") await writeStdout(`No host overlay at ${loaded.path}: every value is the default (big-chungus's).\n`);
    else if (loaded.status === "invalid") await writeStdout(`Host overlay ${loaded.path} is INVALID:\n${loaded.errors.map((error) => `  - ${error}`).join("\n")}\n`);
    else await writeStdout(`Host overlay ${loaded.path} is valid.\n${YAML.stringify(summary)}`);
    if (loaded.status === "invalid") process.exitCode = 1;
  });
overlayCmd
  .command("render-config")
  .description("Print the host template config (~/.config/hermes-agent-template/config.toml) this host would be bootstrapped with")
  .option("--file <path>", `Render with this overlay file instead of ${HOST_OVERLAY_ENV} or the default location`)
  .action(async (options) => {
    useOverlayFile(options.file);
    try {
      await writeStdout(renderHostConfig());
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  });

const lanesCmd = program
  .command("lanes")
  .description("The ticket lane names a transition lands in on THIS host: a role.yaml's tracked map under the host overlay");
lanesCmd
  .command("show")
  .argument("[role-yaml...]", "role.yaml files (default: agents/hermes/*/role.yaml of the current repo)")
  .description("Show the tracked and effective lane map of each role.yaml")
  .option("--file <path>", `Resolve with this overlay file instead of ${HOST_OVERLAY_ENV} or the default location`)
  .option("--json", "Output machine-parseable JSON")
  .action(async (roleYamls: string[], options) => {
    useOverlayFile(options.file);
    const paths = (roleYamls.length ? roleYamls : defaultRoleYamls(process.cwd())).map((path) => resolve(path));
    if (!paths.length) {
      console.error("No role.yaml given and none found under ./agents/hermes/*/role.yaml");
      process.exitCode = 1;
      return;
    }
    const loaded = loadHostOverlay(process.env, homedir());
    try {
      const rows = paths.map((path) => ({ path, resolution: resolveRoleLanesAt(path, loaded) }));
      await writeStdout(options.json
        ? `${JSON.stringify(rows.map(({ path, resolution }) => ({ path, ...resolution })), null, 2)}\n`
        : `${rows.map(({ path, resolution }) => formatLaneResolution(path, resolution)).join("\n\n")}\n`);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  });
lanesCmd
  .command("get")
  .argument("<role-yaml>", "The role.yaml whose ticket_provider block names the board")
  .argument("<band>", `One of: ${LANE_BANDS.join(", ")}`)
  .description("Print one effective lane name (empty when the adapter default applies): the drop-in for a role.yaml `tp_cfg <band>` read")
  .option("--file <path>", `Resolve with this overlay file instead of ${HOST_OVERLAY_ENV} or the default location`)
  .action(async (roleYaml: string, band: string, options) => {
    useOverlayFile(options.file);
    if (!(LANE_BANDS as readonly string[]).includes(band)) {
      console.error(`Unknown band "${band}" (allowed: ${LANE_BANDS.join(", ")}; ${LANE_BANDS_NOTE})`);
      process.exitCode = 2;
      return;
    }
    try {
      const resolution = resolveRoleLanesAt(resolve(roleYaml));
      await writeStdout(`${resolution.effective[band as LaneBand] ?? ""}\n`);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  });

// ============================================================================
// COMPLIANCE
// ============================================================================

program
  .command("audit")
  .argument("[repo]", "Repository to audit (default: cwd)")
  .description("Compliance audit: every employee invariant this repository is subject to")
  .option("--employee <id>", "Audit an owned portable specialist without a repository")
  .option("--agent <id>", "Narrow supported repository checks to one provisioned employee; requires explicit --rules")
  .option("--rules <ids>", "Comma-separated rule ids; report only these")
  .option("--json", "Output machine-parseable JSON")
  // `guardBrokenPipe` BEFORE the first write, and `writeStdout` + a flushing
  // exit after it. Neither is decoration.
  //
  // On Linux `process.stdout` is asynchronous for a PIPE, so a bare write
  // followed by an exit discards whatever is still queued -- and still exits 0.
  // A small report hides it by fitting the pipe buffer; a multi-megabyte one
  // does not. And `flume audit --json | head -c 10` closes the pipe mid-write,
  // which without the guard reaches the process as an unhandled 'error' event
  // and a stack trace. This is the exact defect the fleet epic was written to
  // stop reproducing, and it was reintroduced here by a plain
  // `process.stdout.write`.
  .action(async (repo: string | undefined, options) => {
    if (options.employee) { await specialistResult(() => auditSpecialist(options.employee), options.json); return; }
    guardBrokenPipe();
    const ruleIds = String(options.rules ?? "").split(",").map((id: string) => id.trim()).filter(Boolean);
    if (options.agent) scopeEmployee(resolve(repo ?? process.cwd()), options.agent, ruleIds);
    const report = await runAudit(repo, undefined, ruleIds);
    await writeStdout(options.json ? `${JSON.stringify(report, null, 2)}\n` : `${formatAuditReport(report)}\n`);
    await exitAfterFlush(report.ok ? 0 : 1);
  });

/**
 * Every failing rule this run is allowed to correct, and an account of the ones
 * it is not.
 *
 * `RecipeRegistry.migrateAll` has been complete since PJAN-75 and had ZERO
 * callers: it audits, migrates every fixable fail/warn, then RE-AUDITS the
 * non-fixable ones so a rule nobody was allowed to touch is reported rather
 * than silently dropped. Wiring it is what turns a report into a repair.
 */
async function runFullRemediation(repo: string | undefined, dryRun: boolean): Promise<MigrationReport> {
  const report = await recipeRegistry.migrateAll(lifecycleContext(repo, dryRun));
  // `recipeId` is internal routing -- which recipe owns a rule -- and
  // `parity/index.ts` strips it from every other report that goes on the wire.
  // This one must not be the exception.
  return { ...report, results: report.results.map(({ recipeId: _recipeId, ...result }) => result) } as MigrationReport;
}

program
  .command("remediate")
  // `migrate` is a FROZEN compatibility alias, not a nicety.
  //
  // `20-runtime-repo.sh` runs `<bin> migrate hermes.runtime-singleton <path>
  // [--dry-run] --json`, and a copy of that script is baked into 74 role
  // directories on this machine -- against 25 rows in the registry, which is
  // all `fleet-sync.sh` iterates. Redirecting them is a one-line config change
  // (`fleet.flume_bin`), but only if this argv keeps working. Renaming the verb
  // without keeping the alias strands roughly fifty deployed copies.
  //
  // `<finding>` became `[finding]` for `--all`, which is additive: every
  // deployed invocation still passes a rule id and a path, and still lands in
  // exactly the same call. Adding flags is safe; reshaping the argv is not.
  .alias("migrate")
  .argument("[finding]", "Rule id to correct, e.g. hermes.runtime-singleton")
  .argument("[repo]", "Repository to correct (default: cwd)")
  .description("Correct a finding, or every finding this run can correct (--all)")
  .option("--agent <id>", "Narrow supported repository remediation to one provisioned employee")
  .option("--all", "Correct every fixable failing rule, and report each one it may not touch")
  .option("--register-projects", "Authorize org.project-records to create the project records it reports; without it that rule only says what it would register")
  .option("--soul-only", "hermes.pm-scaffold only: compose existing eligible SOUL files without changing the scaffold")
  .option("--policy <key>", "with --soul-only: update only proportionate-verification")
  .option("--scripts-only", "hermes.pm-scaffold only: refresh the role's .scripts/ and nothing else (no SOUL compose, wrapper, .gitignore, runtime seed, profile metadata or registry row)")
  .option("--no-reload", "org.plane-credential only: write and render the desks, do not cycle the running gateway profiles (then run hermes-gateway-restart --reason ... once)")
  .option("--dry-run", "Report what would change without changing it")
  .option("--json", "Output machine-parseable JSON")
  .action(async (finding: string | undefined, repo: string | undefined, options) => {
    guardBrokenPipe();
    const usage = options.policy !== undefined && (!options.soulOnly || options.all || finding !== "hermes.pm-scaffold" || options.policy !== "proportionate-verification")
      ? "--policy proportionate-verification requires --soul-only and the named hermes.pm-scaffold rule"
      : options.soulOnly && options.scriptsOnly
      ? "--soul-only and --scripts-only are mutually exclusive"
      : options.soulOnly && (options.all || finding !== "hermes.pm-scaffold")
        ? "--soul-only narrows hermes.pm-scaffold only; name that rule and drop --all"
        : options.all && finding
      ? "--all corrects every rule; drop the rule id, or drop --all"
      : !options.all && !finding
        ? "name a rule id to correct, or pass --all"
        : options.scriptsOnly && finding !== "hermes.pm-scaffold"
          ? "--scripts-only narrows hermes.pm-scaffold only; name that rule and drop --all"
          : null;
    if (usage) {
      await writeStdout(options.json ? `${JSON.stringify({ ok: false, error: usage }, null, 2)}\n` : "");
      console.error(`\u2717 ${usage}`);
      await exitAfterFlush(1);
      return;
    }
    // Set BEFORE the migration reads it. The gate lives in an environment key
    // rather than the lifecycle context because the context is the engine's
    // shape, shared by every recipe, and this authorization belongs to one rule.
    if (options.registerProjects) process.env[REGISTER_PROJECTS_ENV] = "1";
    if (options.scriptsOnly) process.env[SCAFFOLD_SCRIPTS_ONLY_ENV] = "1";
    if (options.soulOnly) process.env[SCAFFOLD_SOUL_ONLY_ENV] = "1";
    if (options.policy !== undefined) process.env[SCAFFOLD_SOUL_POLICY_ENV] = options.policy;
    else delete process.env[SCAFFOLD_SOUL_POLICY_ENV];
    if (options.reload === false) process.env[NO_GATEWAY_RELOAD_ENV] = "1";
    if (options.agent) scopeEmployee(resolve(repo ?? process.cwd()), options.agent, options.all ? [] : [finding!]);
    const report = options.all
      ? await runFullRemediation(repo, Boolean(options.dryRun))
      : await runMigrationForRules([finding!], repo, Boolean(options.dryRun));
    await writeStdout(options.json ? `${JSON.stringify(report, null, 2)}\n` : `${formatMigrationReport(report)}\n`);
    await exitAfterFlush(report.ok ? 0 : 1);
  });

// ============================================================================

const thisFile = resolve(fileURLToPath(import.meta.url));
const thisDir = dirname(thisFile);
const pkgRoot = resolve(thisDir, "..");
const validEntries = new Set([
  thisFile,
  resolve(pkgRoot, "dist", "index.js"),
  resolve(pkgRoot, "src", "index.ts"),
]);
const arg1 = process.argv[1] ? resolve(process.argv[1]) : "";
const arg1Base = arg1 ? basename(arg1) : "";
const isCliEntry = Boolean(
  arg1 && (
    validEntries.has(arg1) ||
    arg1Base === "flume" ||
    arg1Base === "fl"
  )
);

if (isCliEntry) {
  if (commandArgs.includes("--usage-spec") && !commandArgs.slice(0, commandArgs.indexOf("--usage-spec")).includes("--")) {
    process.stdout.write(renderKDL(convertRoot(program)));
    process.exit(0);
  }
  try {
    await program.parseAsync(process.argv);
  } catch (error) {
    if (error instanceof CommanderError
        && (error.code === "commander.helpDisplayed" || error.code === "commander.version")) {
      process.exitCode = error.exitCode;
    } else if (isOrgJsonInvocation(commandArgs)) {
      // A caller that asked for --json gets JSON even when Commander is the one
      // refusing. Without this the org commands answered a rejected argument list
      // with zero bytes and exit 1 -- outside their own exit taxonomy.
      const envelope = orgParserFailureEnvelope(commandArgs);
      process.stdout.write(renderFleetJson(envelope));
      process.exitCode = fleetEnvelopeExitCode(envelope);
    } else if (error instanceof CommanderError) {
      process.exitCode = error.exitCode;
    } else {
      throw error;
    }
  }
}
