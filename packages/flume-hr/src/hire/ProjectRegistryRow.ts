import { Command, type InvokeResult } from "../engine/Command";
import { resolveAgentRegistryPath } from "../kernel/fleet-paths";
import type { LifecycleContext } from "../engine/types";
import { projectRegistryRow } from "../parity/rules";
import type { HermesAgentContext } from "./types";

/**
 * Onboarding an existing desk: the registry row takes what role.yaml says now.
 *
 * A converted desk (em to pm) kept its old title in the registry until somebody ran `.scripts/80-registry.sh` by
 * hand, and that script rewrites the whole row from the desk, so it also blanked a PM's `plane.project_id`. This
 * merges the declared values onto the row and leaves the rest of it alone. A new hire does not run it: its
 * template's own registry step writes the first row.
 */
export class ProjectRegistryRow extends Command {
  async invoke(): Promise<InvokeResult> {
    const ctx = this.context as HermesAgentContext & Pick<LifecycleContext, "homeDir">;
    try {
      const registryPath = resolveAgentRegistryPath(process.env, ctx.homeDir);
      const result = await projectRegistryRow({ repoRoot: ctx.targetDir, roleDir: ctx.roleDir!, registryPath, dryRun: Boolean(ctx.dryRun) });
      if (result.state === "absent") return { success: true, outcome: "unchanged", message: `Registry row: ${result.agentId} has none yet` };
      if (result.state === "unchanged") return { success: true, outcome: "unchanged", message: `Registry row: ${result.agentId} matches role.yaml` };
      return { success: true, outcome: ctx.dryRun ? "planned" : "changed", message: `Registry row: ${result.changes.join("; ")}` };
    } catch (error) {
      return { success: false, outcome: "failed", message: `Registry row: ${(error as Error).message}` };
    }
  }
}
