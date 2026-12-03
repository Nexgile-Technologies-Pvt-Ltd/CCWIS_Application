import type { StoredCase } from '@/core/db/repos/briefcase';
import type { UnlockedSession } from '@/runtime/session';
import { boundMedia } from './context';
import { mediaFeature } from './index';

describe('media feature module', () => {
  it('binds the unlocked session with its vault', async () => {
    const ctx = { userId: 'u-1' };
    const vault = { put: jest.fn() };
    await mediaFeature.onUnlocked!({ ctx, vault } as unknown as UnlockedSession);
    expect(boundMedia()).toMatchObject({ userId: 'u-1', vault });
    // Kept while locked: background uploads continue behind the lock screen.
    expect(mediaFeature.onLocked).toBeUndefined();
  });

  it('puts "Photos and files" and "Documents" buttons on the case summary', () => {
    const actions = mediaFeature.caseActions!({ kind: 'service', id: 'case 7' } as StoredCase);
    expect(actions).toEqual([
      expect.objectContaining({ label: 'Photos and files', href: '/media?kind=service&caseId=case%207&ownerType=case&ownerId=case%207' }),
      expect.objectContaining({ label: 'Documents', href: '/media/documents?kind=service&caseId=case%207' }),
    ]);
  });

  it('counts files not yet complete in CCWIS as unsent', async () => {
    const db = { get: jest.fn().mockResolvedValue({ n: 2 }) };
    await expect(mediaFeature.unsentCount!(db as never)).resolves.toBe(2);
    expect(db.get.mock.calls[0][0]).toMatch(/state <> 'complete'/);
  });
});
