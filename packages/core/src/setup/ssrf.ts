import { lookup as dnsLookup } from "node:dns/promises";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { SetupError } from "../errors";

const BLOCKED_HOSTNAMES = new Set(["metadata.google.internal", "metadata.goog"]);

export type DnsLookupFn = (
  hostname: string,
  options: { all: true; verbatim: true },
) => Promise<{ address: string; family: number }[]>;

const blocked = new BlockList();
blocked.addSubnet("169.254.0.0", 16);
blocked.addAddress("100.100.100.200");
blocked.addSubnet("fe80::", 10, "ipv6");
blocked.addAddress("fd00:ec2::254", "ipv6");
// BlockList also checks mapped IPv4. Add translated and NAT64 /96 embeddings.
for (const prefix of ["::ffff:0:", "64:ff9b::", "64:ff9b:1::"]) {
  blocked.addSubnet(`${prefix}169.254.0.0`, 112, "ipv6");
  blocked.addAddress(`${prefix}100.100.100.200`, "ipv6");
}
// RFC 6052 /48 splits IPv4 around the reserved octet at bit 64.
blocked.addSubnet("64:ff9b:1:a9fe::", 64, "ipv6");
blocked.addSubnet("64:ff9b:1:6464:64:c800::", 88, "ipv6");

export function isBlockedSetupIp(ip: string) {
  const address = ip
    .trim()
    .replace(/^\[|\]$/g, "")
    .split("%")[0]!;
  return blocked.check(address, isIP(address) === 6 ? "ipv6" : "ipv4");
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
    return parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  } catch {
    throw new SetupError("invalid_config", 422, "Invalid host format");
  }
}

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.replace(/\.+$/, "");
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  for (const blocked of BLOCKED_HOSTNAMES) {
    if (host.endsWith(`.${blocked}`)) return true;
  }
  return false;
}

// Literal addresses bypass Node's lookup callback.
export function safeSetupHost(rawHost: string) {
  const host = canonicalizeHost(rawHost);
  if (isBlockedHostname(host) || isBlockedSetupIp(host)) {
    throw new SetupError("blocked_host", 403, "Target host is blocked by security policy");
  }
  return host;
}

async function resolveSafe(host: string, lookup: DnsLookupFn = dnsLookup) {
  const records = await lookup(host, { all: true, verbatim: true }).catch(() => []);
  if (!records.length || records.some((r) => !isIP(r.address) || isIP(r.address) !== r.family))
    throw new SetupError("probe_failed", 502, "Unable to resolve target hostname");
  if (records.some((r) => isBlockedSetupIp(r.address)))
    throw new SetupError("blocked_host", 403, "Target address is blocked by security policy");
  return records;
}

export function createSafeLookup(lookup?: DnsLookupFn): LookupFunction {
  return (host, options, callback) => {
    resolveSafe(host, lookup).then(
      (records) => {
        const family =
          options.family === "IPv4" ? 4 : options.family === "IPv6" ? 6 : options.family;
        const matches = family ? records.filter((r) => r.family === family) : records;
        const first = matches[0];
        if (!first) return callback(new SetupError("probe_failed", 502, "No matching address"), "");
        if (options.all) callback(null, matches);
        else callback(null, first.address, first.family);
      },
      (error) => callback(error, ""),
    );
  };
}

export async function assertSafeSetupHost(rawHost: string, options: { lookup?: DnsLookupFn } = {}) {
  const host = safeSetupHost(rawHost);
  if (!isIP(host)) await resolveSafe(host, options.lookup);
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
