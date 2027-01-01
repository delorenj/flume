/**
 * Is this employee out of service? Read from the registry row alone, and asked by every audit and scaffold refresh:
 * a retired employee's desk is a record, not a desk that fell behind.
 *
 * `flume retire` leaves no marker of its own (the registry contract declares none), so the answer is what the row does:
 * off the bus, no board claim, and nothing that says somebody still works there. The last part matters. An advisory
 * desk and a portable specialist can both run with bloodbank off and no `plane` block, and skipping one of those hides
 * every finding about a desk that is serving people.
 */

import type { Row } from "./board-routing";
import type { ChannelPlatform } from "./channel";

/** Typed by `ChannelPlatform`, so a new platform does not compile until it is listed here. */
const PLATFORMS: Record<ChannelPlatform, true> = { telegram: true, slack: true };

/** A channel in one of these is not live: nothing to park. Anything else with a block is. */
const NOT_LIVE_STATUSES = new Set(["deferred", "disabled", "offline", "retired"]);

const mapping = (value: unknown): Row | undefined => (value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Row) : undefined);

/** The platforms whose channel is live: a non-empty block whose status is not deferred/offline/retired. */
export function liveChannels(row: Row): ChannelPlatform[] {
  return (Object.keys(PLATFORMS) as ChannelPlatform[]).filter((platform) => {
    const block = mapping(row[platform]);
    if (!block || Object.keys(block).length === 0) return false;
    return !(typeof block.provisioning_status === "string" && NOT_LIVE_STATUSES.has(block.provisioning_status));
  });
}

/** The company identity still in force on a row: `active` or `suspended`. Only `flume identity retire` ends one. */
export function standingIdentity(row: Row): "active" | "suspended" | undefined {
  const status = mapping(row.company_identity)?.status;
  return status === "active" || status === "suspended" ? status : undefined;
}

/**
 * Retired: routing switched off, no board claim, no live channel and no company identity in force. A portable
 * specialist never had routing or a board, so only a retired company identity says that one left.
 * A quarantined desk (`bloodbank.enabled: false` with its `plane` block still there) is not retired: it is coming
 * back, and stays managed. No row is not retired either: an unregistered desk is still a finding.
 */
export function isRetiredRow(value: unknown): boolean {
  const row = mapping(value);
  if (!row || mapping(row.bloodbank)?.enabled !== false || Object.hasOwn(row, "plane")) return false;
  if (standingIdentity(row) || liveChannels(row).length) return false;
  return row.employment !== "portable-specialist" || mapping(row.company_identity)?.status === "retired";
}
