import { describe, expect, it } from 'vitest';
import { ipAllowed, parseIpRule } from '../src/domain/auth/ip-allowlist.js';

describe('API key IP allow-list', () => {
  it('parses single addresses and CIDR ranges, and rejects junk', () => {
    expect(parseIpRule('203.0.113.7')).toMatchObject({ family: 'ipv4' });
    expect(parseIpRule('203.0.113.0/24')).toMatchObject({ prefix: 24 });
    expect(parseIpRule('2001:db8::/32')).toMatchObject({ family: 'ipv6', prefix: 32 });
    for (const bad of ['example.com', '10.0.0.0/33', '10.0.0.1/8/1', '300.1.1.1', '10.0.0.0/x']) expect(parseIpRule(bad)).toBeNull();
  });

  it('allows everything when empty and matches addresses and ranges otherwise', () => {
    expect(ipAllowed([], undefined)).toBe(true);
    expect(ipAllowed(['203.0.113.0/24'], '203.0.113.99')).toBe(true);
    expect(ipAllowed(['203.0.113.0/24'], '203.0.114.1')).toBe(false);
    expect(ipAllowed(['203.0.113.7'], '::ffff:203.0.113.7')).toBe(true);
    expect(ipAllowed(['2001:db8::/32'], '2001:db8::1')).toBe(true);
    expect(ipAllowed(['203.0.113.7'], undefined)).toBe(false);
  });
});
