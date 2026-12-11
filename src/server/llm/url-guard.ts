// URL guard for LLM servers whose address the user types in (PRD §7, task 3.5):
// Azure OpenAI, Ollama and "OpenAI-compatible" servers.
//
// Without it, a user could point Pinbox at an address inside its own network (the cloud
// metadata service at 169.254.169.254, a database, an admin page) and use the LLM call to
// reach it (server-side request forgery). Unless LLM_ALLOW_PRIVATE_HOSTS=true (local
// development with Ollama), requests may only go to public addresses.
//
// Checked twice:
// 1. assertAllowedUrl(): before the request, on IP literals and on every DNS answer.
// 2. guardedFetch: at connect time, on the address actually dialed. A hostname that
//    resolves to a public address for the first check and a private one a moment later
//    (DNS rebinding) is still refused.

import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from "node:dns";
import { lookup as dnsLookupAsync } from "node:dns/promises";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";

export type BlockReason =
  /** Not an http(s) URL, or one with a user/password. */
  | "INVALID_URL"
  /** Resolves to (or is) a private, loopback, link-local or otherwise non-public address. */
  | "PRIVATE_ADDRESS"
  /** The hostname doesn't resolve. */
  | "UNRESOLVABLE";

export class BlockedAddressError extends Error {
  constructor(readonly reason: BlockReason) {
    super(`LLM server address not allowed (${reason}).`);
    this.name = "BlockedAddressError";
  }
}

// Non-public ranges (IANA special-purpose registries).
const v4 = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, incl. cloud metadata 169.254.169.254
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24], // 6to4 relay
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, incl. broadcast
] as const) {
  v4.addSubnet(network, prefix, "ipv4");
}

const v6 = new BlockList();
for (const [network, prefix] of [
  ["::", 128], // unspecified
  ["::1", 128], // loopback
  ["100::", 64], // discard
  ["2001:db8::", 32], // documentation
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["fec0::", 10], // old site-local
  ["ff00::", 8], // multicast
] as const) {
  v6.addSubnet(network, prefix, "ipv6");
}

/** Expands an IPv6 address to 8 groups of 16 bits. */
function ipv6Groups(address: string): number[] {
  let text = address.toLowerCase().split("%")[0];
  // A trailing dotted IPv4 (::ffff:1.2.3.4) becomes two hex groups.
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (dotted) {
    const [a, b, c, d] = dotted[1].split(".").map(Number);
    text =
      text.slice(0, -dotted[1].length) +
      `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = text.split("::");
  const left = head ? head.split(":") : [];
  const right = tail !== undefined && tail ? tail.split(":") : [];
  const fill = tail !== undefined ? new Array(8 - left.length - right.length).fill("0") : [];
  return [...left, ...fill, ...right].map((group) => parseInt(group, 16));
}

/** The IPv4 address inside an IPv4-mapped (::ffff:0:0/96) or NAT64 (64:ff9b::/96) address. */
function embeddedIpv4(address: string): string | null {
  const g = ipv6Groups(address);
  const mapped = g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff;
  const nat64 = g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0);
  if (!mapped && !nat64) return null;
  return [g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff].join(".");
}

/** True for any address that isn't a normal public unicast address. */
export function isBlockedIp(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return v4.check(address, "ipv4");
  if (family === 6) {
    const inner = embeddedIpv4(address);
    if (inner) return v4.check(inner, "ipv4");
    return v6.check(address.split("%")[0], "ipv6");
  }
  return true; // not an IP at all
}

/** Parses and checks the URL's form, before any network access. */
export function parseLlmUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new BlockedAddressError("INVALID_URL");
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) {
    throw new BlockedAddressError("INVALID_URL");
  }
  return url;
}

export type Resolver = (hostname: string) => Promise<{ address: string }[]>;
const systemResolver: Resolver = (hostname) => dnsLookupAsync(hostname, { all: true });

/**
 * Throws BlockedAddressError unless the URL is http(s) and every address its host
 * resolves to is public. With allowPrivate, only the URL's form is checked.
 */
export async function assertAllowedUrl(
  value: string,
  options: { allowPrivate: boolean; resolve?: Resolver },
): Promise<URL> {
  const url = parseLlmUrl(value);
  if (options.allowPrivate) return url;

  const host = url.hostname.replace(/^\[|\]$/g, ""); // [::1] → ::1
  if (isIP(host)) {
    if (isBlockedIp(host)) throw new BlockedAddressError("PRIVATE_ADDRESS");
    return url;
  }
  let addresses: { address: string }[];
  try {
    addresses = await (options.resolve ?? systemResolver)(host);
  } catch {
    throw new BlockedAddressError("UNRESOLVABLE");
  }
  if (addresses.length === 0) throw new BlockedAddressError("UNRESOLVABLE");
  // Every answer must be public: the connection may use any of them.
  if (addresses.some(({ address }) => isBlockedIp(address))) {
    throw new BlockedAddressError("PRIVATE_ADDRESS");
  }
  return url;
}

/** DNS lookup for the connection itself: refuses non-public answers at connect time. */
export const publicOnlyLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...(options as LookupOptions), all: true }, (error, addresses) => {
    if (error) return callback(error, "", 4);
    const list = addresses as LookupAddress[];
    if (list.length === 0 || list.some(({ address }) => isBlockedIp(address))) {
      return callback(new BlockedAddressError("PRIVATE_ADDRESS"), "", 4);
    }
    if ((options as LookupOptions).all) return callback(null, list as never);
    return callback(null, list[0].address, list[0].family);
  });
};

let publicAgent: Agent | undefined;

/**
 * fetch for user-supplied LLM addresses. With allowPrivate it's a plain fetch; otherwise
 * the URL is checked first and every connection's address is checked again when dialed.
 */
export function createGuardedFetch(allowPrivate: () => boolean): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (allowPrivate()) {
      parseLlmUrl(url);
      return globalThis.fetch(input, init);
    }
    await assertAllowedUrl(url, { allowPrivate: false });
    publicAgent ??= new Agent({ connect: { lookup: publicOnlyLookup } });
    return undiciFetch(url, {
      ...(init as object),
      dispatcher: publicAgent,
    }) as unknown as Response;
  }) as typeof fetch;
}

/** True when the error (or its cause, as fetch wraps connection errors) is a blocked address. */
export function isBlockedAddressError(error: unknown): error is BlockedAddressError {
  for (let e: unknown = error, depth = 0; e && depth < 5; depth++) {
    if (e instanceof BlockedAddressError) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}
