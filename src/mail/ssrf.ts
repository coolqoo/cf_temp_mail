import { isDomain } from './types';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata.goog',
]);

const BLOCKED_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.intranet',
  '.home',
  '.corp',
  '.lan',
];

function parseIpv4(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    nums.push(n);
  }
  return nums;
}

function isPrivateIpv4([a, b, c]: number[]): boolean {
  return (
    a === 0 || // 0.0.0.0/8
    a === 10 || // 10.0.0.0/8 private
    a === 127 || // 127.0.0.0/8 loopback
    (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 CGNAT
    (a === 169 && b === 254) || // 169.254.0.0/16 link-local / metadata
    (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12 private
    (a === 192 && b === 0 && c === 0) || // 192.0.0.0/24 IETF protocol assignments
    (a === 192 && b === 0 && c === 2) || // 192.0.2.0/24 TEST-NET-1
    (a === 192 && b === 168) || // 192.168.0.0/16 private
    (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15 benchmarking
    (a === 198 && b === 51 && c === 100) || // 198.51.100.0/24 TEST-NET-2
    (a === 203 && b === 0 && c === 113) || // 203.0.113.0/24 TEST-NET-3
    a >= 224 // multicast + reserved
  );
}

function parseIpv6(host: string): number[] | null {
  let addr = host.toLowerCase();
  const v4Tail = addr.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Tail) {
    const v4 = parseIpv4(v4Tail[1]);
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    addr = addr.slice(0, addr.length - v4Tail[1].length) + hi + ':' + lo;
  }
  const halves = addr.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (halves.length === 1 && left.length !== 8) return null;
  if (left.length + right.length > 8) return null;
  const groups = [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  const nums = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return nums.some(Number.isNaN) ? null : nums;
}

function isPrivateIpv6(g: number[]): boolean {
  if (g.every((n) => n === 0)) return true; // ::
  if (g.slice(0, 7).every((n) => n === 0) && g[7] === 1) return true; // ::1
  // IPv4-mapped ::ffff:a.b.c.d and IPv4-compatible ::a.b.c.d
  if (g.slice(0, 5).every((n) => n === 0) && (g[5] === 0xffff || g[5] === 0)) {
    return isPrivateIpv4([g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff]);
  }
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // 2001:db8::/32 documentation
  if (g[0] === 0x2001 && g[1] === 0x0002 && g[2] === 0x0000) return true; // 2001:2::/48 benchmarking
  if (g[0] === 0x2001 && (g[1] & 0xfff0) === 0x0010) return true; // 2001:10::/28 ORCHID
  if (g[0] === 0x2001 && (g[1] & 0xfff0) === 0x0020) return true; // 2001:20::/28 ORCHIDv2
  if (g[0] === 0x0064 && g[1] === 0xff9b) return true; // 64:ff9b::/96 NAT64
  return false;
}

function isBlockedHostname(host: string): boolean {
  const normalized = host.toLowerCase().replace(/\.$/, '');
  if (!normalized) return true;
  if (BLOCKED_HOSTNAMES.has(normalized)) return true;
  return BLOCKED_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

function isNumericIpHost(bare: string): boolean {
  return /^(0x[0-9a-f]+|\d+)$/i.test(bare);
}

/**
 * SMTP hosts must be public DNS domain names so TLS certificate hostname verification holds.
 */
export function isPublicSmtpHost(host: string): boolean {
  const trimmed = host.trim();
  if (!isDomain(trimmed)) return false;
  const normalized = trimmed.toLowerCase();
  if (isBlockedHostname(normalized)) return false;
  if (parseIpv4(normalized) !== null) return false;
  if (normalized.includes(':')) return false;
  if (isNumericIpHost(normalized)) return false;
  return true;
}

/**
 * Custom gateway endpoints must be public https:// URLs without embedded credentials.
 * Returns normalized URL href if allowed, or null otherwise.
 */
export function validateCustomEndpoint(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const url = URL.parse(trimmed);
  if (!url || url.protocol !== 'https:' || url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (isBlockedHostname(host)) return null;
  const bare = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (!bare) return null;
  const v4 = parseIpv4(bare);
  if (v4) return isPrivateIpv4(v4) ? null : url.href;
  if (bare.includes(':')) {
    const v6 = parseIpv6(bare);
    if (!v6 || isPrivateIpv6(v6)) return null;
    return url.href;
  }
  if (isNumericIpHost(bare)) return null;
  return url.href;
}
