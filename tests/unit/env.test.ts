import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { loadEnv } from '@/lib/env';

const ORIG = { ...process.env };

describe('loadEnv', () => {
  beforeEach(() => {
    process.env = { ...ORIG };
  });
  afterEach(() => {
    process.env = { ...ORIG };
  });

  it('throws when DATABASE_URL is missing', () => {
    delete process.env.DATABASE_URL;
    process.env.NEXTAUTH_SECRET = 'a'.repeat(48);
    process.env.NEXTAUTH_URL = 'http://localhost:3000';
    expect(() => loadEnv()).toThrow(/DATABASE_URL/);
  });

  it('throws when NEXTAUTH_SECRET is shorter than 32 bytes', () => {
    process.env.DATABASE_URL = 'postgres://u:p@h:5432/d';
    process.env.NEXTAUTH_SECRET = 'short';
    process.env.NEXTAUTH_URL = 'http://localhost:3000';
    expect(() => loadEnv()).toThrow(/NEXTAUTH_SECRET/);
  });

  it('throws when NEXTAUTH_URL is not a URL', () => {
    process.env.DATABASE_URL = 'postgres://u:p@h:5432/d';
    process.env.NEXTAUTH_SECRET = 'a'.repeat(48);
    process.env.NEXTAUTH_URL = 'not-a-url';
    expect(() => loadEnv()).toThrow(/NEXTAUTH_URL/);
  });

  it('returns parsed env on success', () => {
    process.env.DATABASE_URL = 'postgres://u:p@h:5432/d';
    process.env.NEXTAUTH_SECRET = 'a'.repeat(48);
    process.env.NEXTAUTH_URL = 'http://localhost:3000';
    process.env.PORT = '4000';
    delete process.env.LOG_LEVEL; // ensure default is tested, not the test-suite override
    const env = loadEnv();
    expect(env.PORT).toBe(4000);
    expect(env.LOG_LEVEL).toBe('info');
  });

  it('throws when DATA_SOURCE_SECRET is missing', () => {
    process.env.DATABASE_URL = 'postgres://u:p@h:5432/d';
    process.env.NEXTAUTH_SECRET = 'a'.repeat(48);
    process.env.NEXTAUTH_URL = 'http://localhost:3000';
    delete process.env.DATA_SOURCE_SECRET;
    expect(() => loadEnv()).toThrow(/DATA_SOURCE_SECRET/);
  });

  it('throws when DATA_SOURCE_SECRET decodes to fewer than 32 bytes', () => {
    process.env.DATABASE_URL = 'postgres://u:p@h:5432/d';
    process.env.NEXTAUTH_SECRET = 'a'.repeat(48);
    process.env.NEXTAUTH_URL = 'http://localhost:3000';
    // 10 bytes base64-encoded
    process.env.DATA_SOURCE_SECRET = Buffer.from('a'.repeat(10)).toString('base64');
    expect(() => loadEnv()).toThrow(/DATA_SOURCE_SECRET/);
  });
});
