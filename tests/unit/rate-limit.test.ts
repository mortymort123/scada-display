import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createRateLimiter } from '@/lib/rate-limit';

describe('createRateLimiter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  });

  it('allows up to N attempts in the window', () => {
    const rl = createRateLimiter({ max: 3, windowMs: 60_000 });
    expect(rl.tryConsume('a')).toBe(true);
    expect(rl.tryConsume('a')).toBe(true);
    expect(rl.tryConsume('a')).toBe(true);
    expect(rl.tryConsume('a')).toBe(false);
  });

  it('resets after the window passes', () => {
    const rl = createRateLimiter({ max: 2, windowMs: 60_000 });
    expect(rl.tryConsume('x')).toBe(true);
    expect(rl.tryConsume('x')).toBe(true);
    expect(rl.tryConsume('x')).toBe(false);
    vi.advanceTimersByTime(60_001);
    expect(rl.tryConsume('x')).toBe(true);
  });

  it('keys are independent', () => {
    const rl = createRateLimiter({ max: 1, windowMs: 60_000 });
    expect(rl.tryConsume('a')).toBe(true);
    expect(rl.tryConsume('b')).toBe(true);
  });

  it('null key shares a single bucket', () => {
    const rl = createRateLimiter({ max: 2, windowMs: 60_000 });
    expect(rl.tryConsume(null)).toBe(true);
    expect(rl.tryConsume(null)).toBe(true);
    expect(rl.tryConsume(null)).toBe(false);
  });
});
