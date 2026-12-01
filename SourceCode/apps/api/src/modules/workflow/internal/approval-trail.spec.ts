import { ForbiddenError, NotFoundError } from '@ccwis/contracts';
import { describe, expect, it, vi } from 'vitest';
import type { ActorContext, Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import type { UserDirectory } from '../../authz/authz.api.js';
import type { ApprovalHandler, DefinitionReader } from '../workflow.api.js';
import { ApprovalService } from './approval.service.js';

/**
 * Increment 231 (OOH-D-32): the approval trail is guarded by the subject module's `canReadSubject`;
 * a subject type nobody guards has no trail, and a refusal stops before any approval row is read.
 * The rows themselves are covered by test/approval-trail.int.spec.ts. Synthetic data only.
 */
const actor = { userId: 'SYN-USER-1', agencyId: 'SYN-AGENCY' } as unknown as ActorContext;
const SUBJECT = '00000000-0000-4000-8000-000000000231';

function service(select = vi.fn()) {
  const tx = { db: { select }, actor } as unknown as Tx;
  const uow = { run: (_a: ActorContext, fn: (t: Tx) => unknown) => fn(tx) } as unknown as UnitOfWork;
  const users = { names: async () => ({}) } as unknown as UserDirectory;
  return new ApprovalService(uow, {} as DefinitionReader, users);
}
const handler = (over: Partial<ApprovalHandler>): ApprovalHandler => ({
  kinds: ['casework.placement'],
  decide: async () => undefined,
  ...over,
});

describe('approval trail guard (increment 231)', () => {
  it('refuses to register a guard without the subject types it guards', () => {
    expect(() => service().register(handler({ canReadSubject: async () => true }))).toThrow(
      /needs subjectTypes/,
    );
  });

  it('has no trail for a subject type no handler guards (fail closed)', async () => {
    const s = service();
    s.register(handler({}));
    await expect(s.trail(actor, 'casework.placement', SUBJECT, new Map())).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('refuses when the subject module says the user cannot read the subject, before reading rows', async () => {
    const select = vi.fn();
    const s = service(select);
    const canReadSubject = vi.fn(async () => false);
    s.register(handler({ subjectTypes: ['casework.placement'], canReadSubject }));
    const permissions = new Map([['workflow.queue.read', 'read' as const]]);
    await expect(s.trail(actor, 'casework.placement', SUBJECT, permissions)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(canReadSubject).toHaveBeenCalledWith(
      expect.anything(),
      { subjectType: 'casework.placement', subjectId: SUBJECT },
      permissions,
    );
    expect(select).not.toHaveBeenCalled();
  });

  it('needs every guard of the subject type to agree', async () => {
    const select = vi.fn();
    const s = service(select);
    s.register(handler({ subjectTypes: ['casework.placement'], canReadSubject: async () => true }));
    s.register(
      handler({
        kinds: ['casework.placement-exit'],
        subjectTypes: ['casework.placement'],
        canReadSubject: async () => false,
      }),
    );
    await expect(s.trail(actor, 'casework.placement', SUBJECT, new Map())).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(select).not.toHaveBeenCalled();
  });
});
