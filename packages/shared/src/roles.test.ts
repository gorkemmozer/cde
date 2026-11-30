import { describe, expect, it } from 'vitest';
import { hasAtLeastRole, projectRoleSchema } from './roles.js';

describe('hasAtLeastRole', () => {
  it('admin her şeyi yapabilir', () => {
    expect(hasAtLeastRole('admin', 'viewer')).toBe(true);
    expect(hasAtLeastRole('admin', 'admin')).toBe(true);
  });

  it('viewer düzenleyici yetkisine sahip değildir', () => {
    expect(hasAtLeastRole('viewer', 'editor')).toBe(false);
  });

  it('bilinmeyen rolü reddeder', () => {
    expect(projectRoleSchema.safeParse('owner').success).toBe(false);
  });
});
