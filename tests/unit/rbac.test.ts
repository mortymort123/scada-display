import { describe, it, expect } from 'vitest';
import { hasRole, ROLES } from '@/lib/rbac';

describe('hasRole', () => {
  it('admin satisfies all roles', () => {
    expect(hasRole('admin', 'admin')).toBe(true);
    expect(hasRole('admin', 'designer')).toBe(true);
    expect(hasRole('admin', 'viewer')).toBe(true);
  });

  it('designer satisfies designer and viewer, not admin', () => {
    expect(hasRole('designer', 'admin')).toBe(false);
    expect(hasRole('designer', 'designer')).toBe(true);
    expect(hasRole('designer', 'viewer')).toBe(true);
  });

  it('viewer satisfies only viewer', () => {
    expect(hasRole('viewer', 'admin')).toBe(false);
    expect(hasRole('viewer', 'designer')).toBe(false);
    expect(hasRole('viewer', 'viewer')).toBe(true);
  });

  it('ROLES exports the canonical list', () => {
    expect(ROLES).toEqual(['admin', 'designer', 'viewer']);
  });
});
