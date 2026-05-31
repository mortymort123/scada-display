import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { _resetEnvCache } from '@/lib/env';

const ORIG = { ...process.env };

beforeEach(() => {
  process.env = { ...ORIG };
  process.env.DATA_SOURCE_SECRET = Buffer.from('a'.repeat(32)).toString('base64');
  _resetEnvCache();
});

afterEach(() => {
  process.env = { ...ORIG };
  _resetEnvCache();
});

describe('encrypt / decrypt', () => {
  it('round-trips a plaintext string', async () => {
    const { encrypt, decrypt } = await import('@/lib/crypto');
    const ct = encrypt('s3cr3t-password');
    expect(ct).not.toBe('s3cr3t-password');
    expect(decrypt(ct)).toBe('s3cr3t-password');
  });

  it('produces different ciphertext each call (random IV)', async () => {
    const { encrypt } = await import('@/lib/crypto');
    const ct1 = encrypt('same');
    const ct2 = encrypt('same');
    expect(ct1).not.toBe(ct2);
  });

  it('throws on tampered ciphertext', async () => {
    const { encrypt, decrypt } = await import('@/lib/crypto');
    const parts = encrypt('hello').split('.');
    parts[2] = Buffer.from('tampered').toString('base64');
    expect(() => decrypt(parts.join('.'))).toThrow();
  });

  it('throws on invalid format', async () => {
    const { decrypt } = await import('@/lib/crypto');
    expect(() => decrypt('notvalid')).toThrow('invalid ciphertext format');
  });
});
