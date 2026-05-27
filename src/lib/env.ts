import { z } from 'zod';

const Schema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  NEXTAUTH_SECRET: z.string().min(32, 'NEXTAUTH_SECRET must be at least 32 bytes'),
  NEXTAUTH_URL: z.string().url('NEXTAUTH_URL must be a valid URL'),
  ADMIN_PASSWORD: z.string().optional(),
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  PROCESS_DATABASE_URL: z.string().optional(),
  DATA_SOURCE_SECRET: z
    .string()
    .refine(
      (v) => Buffer.from(v, 'base64').length >= 32,
      'DATA_SOURCE_SECRET must decode to at least 32 bytes',
    ),
});

export type Env = z.infer<typeof Schema>;

let cached: Env | null = null;

export function loadEnv(): Env {
  const parsed = Schema.safeParse(process.env);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`${issue.path.join('.')}: ${issue.message}`);
  }
  cached = parsed.data;
  return cached;
}

export function env(): Env {
  return cached ?? loadEnv();
}

/** For test use only — clears the cached env so the next call re-parses process.env. */
export function _resetEnvCache(): void {
  cached = null;
}
