import { describe, expect, it } from 'vitest';
import {
  generateApiKey,
  parseApiKey,
  verifyApiKeySecret,
} from '../src/domain/auth/api-key.js';

describe('API key security primitives', () => {
  it.each(['TEST', 'LIVE'] as const)('generates recognizable, high-entropy %s keys', async (mode) => {
    const generated = await generateApiKey(mode);
    const label = mode.toLowerCase();
    expect(generated.fullKey).toMatch(new RegExp(`^lp_${label}_[A-Za-z0-9_-]{16}_[A-Za-z0-9_-]{43}$`));
    expect(parseApiKey(generated.fullKey)).toMatchObject({ mode, keyPrefix: generated.keyPrefix });
  });

  it('verifies the correct secret and rejects a different secret', async () => {
    const generated = await generateApiKey('TEST');
    const parsed = parseApiKey(generated.fullKey);
    if (!parsed) throw new Error('Generated key did not parse');
    expect(await verifyApiKeySecret(parsed.secret, generated.secretHash, generated.secretSalt)).toBe(true);
    const replacement = parsed.secret.endsWith('A') ? 'B' : 'A';
    expect(await verifyApiKeySecret(`${parsed.secret.slice(0, -1)}${replacement}`, generated.secretHash, generated.secretSalt)).toBe(false);
  });

  it('does not place the plaintext secret in stored credential material', async () => {
    const generated = await generateApiKey('LIVE');
    const parsed = parseApiKey(generated.fullKey);
    if (!parsed) throw new Error('Generated key did not parse');
    expect(generated.secretHash).not.toContain(parsed.secret);
    expect(generated.secretSalt).not.toContain(parsed.secret);
    expect(generated).not.toHaveProperty('secret');
  });

  it.each(['', 'lp_test_short', 'Bearer lp_test_bad', 'lp_prod_abc_secret'])('rejects malformed key %j', (value) => {
    expect(parseApiKey(value)).toBeNull();
  });
});
