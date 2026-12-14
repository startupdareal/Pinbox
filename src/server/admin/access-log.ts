// The admin access log (PRD 0006 req. 3, D161): every look at the admin area leaves a row,
// written before any data goes back. IPs are truncated before they're stored.

import { isIP } from "node:net";
import type { PrismaClient } from "@/generated/prisma/client";
import type { AdminAction } from "@/generated/prisma/enums";

type Db = Pick<PrismaClient, "adminAccessLog">;

export type AccessEntry = {
  staffUserId: string;
  action: AdminAction;
  targetUserId?: string | null;
  /** The request's IP as received; stored truncated. */
  ip?: string | null;
  /** SET_FEATURE only: "FOLLOW_UP_NUDGE=off" (PRD 0010 req. 4). */
  detail?: string | null;
};

/**
 * /24 for IPv4 ("203.0.113.0"), /48 for IPv6 ("2001:db8:85a3::"). An IPv4 address mapped
 * into IPv6 ("::ffff:203.0.113.9") is treated as IPv4. Anything else is null.
 */
export function truncateIp(raw: string | null | undefined): string | null {
  const ip = raw
    ?.trim()
    .replace(/^\[|\]$/g, "")
    .replace(/%.*$/, "");
  if (!ip) return null;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  const v4 = mapped ? mapped[1] : ip;
  if (isIP(v4) === 4) return `${v4.split(".").slice(0, 3).join(".")}.0`;
  if (isIP(ip) !== 6) return null;
  return `${expandIpv6(ip).slice(0, 3).join(":")}::`;
}

/** The eight hextets of an IPv6 address, without leading zeros. */
function expandIpv6(ip: string): string[] {
  const [head, tail] = ip.includes("::") ? ip.split("::") : [ip, undefined];
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const middle = tail === undefined ? [] : Array(8 - left.length - right.length).fill("0");
  return [...left, ...middle, ...right].map((part) => (parseInt(part, 16) || 0).toString(16));
}

/** The client's IP from the request headers: the first `x-forwarded-for` hop, or `x-real-ip`. */
export function clientIp(headers: Pick<Headers, "get">): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || null;
}

export async function logAccess(db: Db, entry: AccessEntry): Promise<void> {
  await db.adminAccessLog.create({
    data: {
      staffUserId: entry.staffUserId,
      action: entry.action,
      targetUserId: entry.targetUserId ?? null,
      ip: truncateIp(entry.ip),
      detail: entry.detail ?? null,
    },
  });
}

/** Writes the log row, and only then runs `load`: nothing is read for staff before the row exists. */
export async function withAccessLog<T>(
  db: Db,
  entry: AccessEntry,
  load: () => Promise<T>,
): Promise<T> {
  await logAccess(db, entry);
  return load();
}
