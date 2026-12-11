import { ensureGatewayKey, type GatewayKeyOutcome } from "../workforce/gateway-key";

export interface MemberCredentialOutcome {
  profile: string;
  consumer: string;
  reference: string;
  token: string;
  delta: string;
  render: string;
  ok: boolean;
  error?: string;
}

/**
 * The provisioning leg of `flume gateway-key create`: hire, onboard, rehire and specialist hires give every desk its own
 * gateway consumer through the same module the command runs (workforce/gateway-key.ts), never a hand-edited delta.
 */
export function provisionMemberCredential(profile: string, options: { home?: string; apply?: boolean; group?: string } = {}): MemberCredentialOutcome {
  const result = ensureGatewayKey([profile], { apply: options.apply !== false, group: options.group, home: options.home, restart: false });
  const outcome: GatewayKeyOutcome | undefined = result.members.find((member) => member.profile === profile);
  if (!outcome || !result.ok || !outcome.ok) {
    const safe = outcome && { ...outcome, error: outcome.error ?? "provisioning-failed", ok: false };
    throw new Error(`Member gateway credential not verified: ${safe ? `token=${safe.token} delta=${safe.delta} render=${safe.render} ${safe.error}` : "authority-unavailable"}`);
  }
  return { ...outcome, consumer: outcome.consumer ?? "", reference: outcome.reference ?? "" };
}
