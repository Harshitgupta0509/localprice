import { BlockList, isIP } from 'node:net';

export const MAX_ALLOWED_IPS = 20;

// Accepts a single IPv4/IPv6 address or a CIDR range such as 203.0.113.0/24.
export const parseIpRule = (rule: string): { address: string; prefix?: number; family: 'ipv4' | 'ipv6' } | null => {
  const [address = '', prefixText, extra] = rule.trim().split('/');
  if (extra !== undefined) return null;
  const version = isIP(address);
  if (version === 0) return null;
  const family = version === 4 ? 'ipv4' : 'ipv6';
  if (prefixText === undefined) return { address, family };
  if (!/^\d{1,3}$/.test(prefixText)) return null;
  const prefix = Number(prefixText);
  if (prefix > (family === 'ipv4' ? 32 : 128)) return null;
  return { address, prefix, family };
};

// IPv4 clients behind a dual-stack proxy arrive as ::ffff:1.2.3.4.
const normalize = (ip: string) => ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip;

export const ipAllowed = (rules: readonly string[], clientIp: string | undefined): boolean => {
  if (rules.length === 0) return true;
  if (!clientIp) return false;
  const ip = normalize(clientIp);
  const family = isIP(ip) === 4 ? 'ipv4' : isIP(ip) === 6 ? 'ipv6' : null;
  if (!family) return false;
  const list = new BlockList();
  for (const rule of rules) {
    const parsed = parseIpRule(rule);
    if (!parsed) continue;
    if (parsed.prefix === undefined) list.addAddress(parsed.address, parsed.family);
    else list.addSubnet(parsed.address, parsed.prefix, parsed.family);
  }
  return list.check(ip, family);
};
