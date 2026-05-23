export interface RateLimiter {
  tryConsume(key: string | null): boolean;
}

export function createRateLimiter(opts: { max: number; windowMs: number }): RateLimiter {
  const buckets = new Map<string, number[]>();
  const ANON = '__anon__';

  return {
    tryConsume(key: string | null) {
      const k = key ?? ANON;
      const now = Date.now();
      const cutoff = now - opts.windowMs;
      const arr = (buckets.get(k) ?? []).filter((t) => t > cutoff);

      if (arr.length >= opts.max) {
        buckets.set(k, arr);
        return false;
      }

      arr.push(now);
      buckets.set(k, arr);
      return true;
    },
  };
}

export const loginRateLimiter = createRateLimiter({
  max: 10,
  windowMs: 15 * 60_000,
});
