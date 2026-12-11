import {Command,type InvokeResult} from "../engine/Command";
import {resolveFlumeRoot} from "../kernel/paths";
import { projectRoleDeclaration, readRoleDeclaration } from "../workforce/role";
import type {HermesAgentContext} from "./types";

// No hire narrows an employee's Bloodbank tools. Until 2026-12-11 a non-delegating
// hire had delegation, terminal and file patched off its unattended turns; Jarad
// removed that ("I can't imagine why I would want to force an employee to never
// delegate"): every employee inherits the fleet base list. A deliberate narrowing
// is an operator's explicit delta pin, which hire and onboard preserve and the
// hermes.bloodbank-toolsets audit holds to.

/** Role-owned projection, after the existing template has established the desk. */
export class ProjectRoleDeclaration extends Command {
  async invoke():Promise<InvokeResult> {
    const ctx=this.context as HermesAgentContext;
    try {
      const root=process.env.FLUME_ROLES_ROOT ?? resolveFlumeRoot();
      const role=readRoleDeclaration(root,ctx.role??"pm",ctx.agentId??"",ctx.profileName??"");
      // Charter-only legacy roles keep their established provisioning path.
      if(!role.skills&&!role.chain&&!role.department&&!role.reports_to) return {success:true,outcome:"unchanged",message:"Charter-only role: no deployment declaration"};
      const result=await projectRoleDeclaration(role,ctx.agentId!,ctx.profileName!,{dryRun:ctx.dryRun});
      return {success:true,outcome:ctx.dryRun?"planned":"changed",message:`Role declaration projected: ${JSON.stringify(result)}`};
    } catch(error) {return {success:false,outcome:"failed",message:`Role declaration: ${(error as Error).message}`};}
  }
}
