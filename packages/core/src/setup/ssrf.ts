import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { SetupError } from "../errors";

const BLOCKED_HOSTNAMES = new Set(["metadata.google.internal", "metadata.goog"]);

export type DnsLookupFn = (
  hostname: string,
  options: { all: true; verbatim: true },
) => Promise<{ address: string; family: number }[]>;

function isBlockedIpv4Octets(a: number, b: number, c: number, d: number): boolean {
  // Cloud metadata link-local range: 169.254.0.0/16 (AWS/GCP/Azure/OpenStack/DO)
  if (a === 169 && b === 254) return true;
  // Alibaba Cloud ECS metadata endpoint (explicitly carved out from Tailscale 100.64.0.0/10)
  if (a === 100 && b === 100 && c === 100 && d === 200) return true;
  return false;
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

function expandIpv6(ip: string): number[] | null {
  let working = ip.toLowerCase();
  // Convert trailing dotted-quad IPv4-mapped form (e.g. ::ffff:169.254.169.254) into two 16-bit hex groups.
  const lastColon = working.lastIndexOf(":");
  if (lastColon !== -1 && working.includes(".")) {
    const octets = parseIpv4Octets(working.slice(lastColon + 1));
    if (!octets) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    working = `${working.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = working.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves[1] ? halves[1].split(":").filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 0) return null;

  const full = [...left, ...Array<string>(Math.max(0, missing)).fill("0"), ...right];
  if (full.length !== 8) return null;
  const groups = full.map((g) => Number.parseInt(g, 16));
  if (groups.some((n) => !Number.isInteger(n) || n < 0 || n > 0xffff)) return null;
  return groups;
}

export function isBlockedSetupIp(ip: string): boolean {
  const cleaned =
    ip
      .trim()
      .toLowerCase()
      .replace(/^\[|\]$/g, "")
      .split("%")[0] ?? "";
  const version = isIP(cleaned);
  if (version === 4) {
    const octets = parseIpv4Octets(cleaned);
    return octets ? isBlockedIpv4Octets(...octets) : false;
  }
  if (version === 6) {
    const groups = expandIpv6(cleaned);
    if (!groups) return false;
    // IPv4-mapped (::ffff:0:0/96), IPv4-translated (::ffff:0:0:0/96), and NAT64 prefixes (64:ff9b::/96, 64:ff9b:1::/48)
    const isIpv4Mapped =
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0xffff;
    const isIpv4Translated =
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0xffff &&
      groups[5] === 0;
    const isNat64 =
      groups[0] === 0x0064 &&
      groups[1] === 0xff9b &&
      ((groups[2] === 0 && groups[3] === 0 && groups[4] === 0 && groups[5] === 0) ||
        groups[2] === 0x0001);
    if (isIpv4Mapped || isIpv4Translated || isNat64) {
      const a = (groups[6]! >> 8) & 0xff;
      const b = groups[6]! & 0xff;
      const c = (groups[7]! >> 8) & 0xff;
      const d = groups[7]! & 0xff;
      if (isBlockedIpv4Octets(a, b, c, d)) return true;
    }
    // IPv6 link-local: fe80::/10
    if ((groups[0]! & 0xffc0) === 0xfe80) return true;
    // AWS IPv6 IMDS endpoint: fd00:ec2::254
    if (
      groups[0] === 0xfd00 &&
      groups[1] === 0x0ec2 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0 &&
      groups[6] === 0 &&
      groups[7] === 0x0254
    ) {
      return true;
    }
    return false;
  }
  return false;
}

function canonicalizeHost(rawHost: string): string {
  const trimmed = rawHost.trim().replace(/^\[|\]$/g, "");
  if (!trimmed) {
    throw new SetupError("invalid_config", 422, "Host is required");
  }
  // Use WHATWG URL parsing to normalize decimal/octal/hex/shorthand IPv4 and punycode hosts.
  const bracketed = trimmed.includes(":") ? `[${trimmed}]` : trimmed;
  try {
    const parsed = new URL(`http://${bracketed}`);
    return parsed.hostname
      .replace(/^\[|\]$/g, "")
      .replace(/\.+$/, "")
      .toLowerCase();
  } catch {
    throw new SetupError("invalid_config", 422, "Invalid host format");
  }
}

function isBlockedHostname(host: string): boolean {
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  for (const blocked of BLOCKED_HOSTNAMES) {
    if (host.endsWith(`.${blocked}`)) return true;
  }
  return false;
}

export async function assertSafeSetupHost(
  rawHost: string,
  options: { lookup?: DnsLookupFn } = {},
): Promise<string> {
  const host = canonicalizeHost(rawHost);
  if (isBlockedHostname(host)) {
    throw new SetupError("blocked_host", 403, "Target host is blocked by security policy");
  }
  if (isIP(host)) {
    if (isBlockedSetupIp(host)) {
      throw new SetupError("blocked_host", 403, "Target address is blocked by security policy");
    }
    return host;
  }
  const resolveDns: DnsLookupFn = options.lookup ?? ((hostname, opts) => dnsLookup(hostname, opts));
  let records: { address: string; family: number }[];
  try {
    records = await resolveDns(host, { all: true, verbatim: true });
  } catch {
    throw new SetupError("probe_failed", 502, "Unable to resolve target hostname");
  }
  if (records.length === 0) {
    throw new SetupError("probe_failed", 502, "Unable to resolve target hostname");
  }
  for (const record of records) {
    if (isBlockedSetupIp(record.address)) {
      throw new SetupError("blocked_host", 403, "Target address is blocked by security policy");
    }
  }
  return host;
}

export async function assertSafeSetupTarget(
  rawUrl: string,
  allowedProtocols: readonly string[],
  options: { lookup?: DnsLookupFn } = {},
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new SetupError("invalid_config", 422, "Invalid connection URL");
  }
  if (!allowedProtocols.includes(parsed.protocol) || !parsed.hostname) {
    throw new SetupError("invalid_config", 422, "Unsupported connection URL protocol");
  }
  await assertSafeSetupHost(parsed.hostname, options);
  return parsed;
}
