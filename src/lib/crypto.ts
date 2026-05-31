import crypto from 'node:crypto';
import { env } from './env';

const ALGO = 'aes-256-gcm' as const;

function key(): Buffer {
  return Buffer.from(env().DATA_SOURCE_SECRET, 'base64').subarray(0, 32);
}

export function encrypt(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key(), iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ct].map((b) => b.toString('base64')).join('.');
}

export function decrypt(stored: string): string {
  const parts = stored.split('.');
  if (parts.length !== 3) throw new Error('invalid ciphertext format');
  const [iv, tag, ct] = parts.map((s) => Buffer.from(s, 'base64'));
  const decipher = crypto.createDecipheriv(ALGO, key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}
