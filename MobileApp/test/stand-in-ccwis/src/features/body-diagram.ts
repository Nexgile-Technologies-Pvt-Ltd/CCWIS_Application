// Stand-in CCWIS handlers for the body-diagram feature (tech §11; server change C8, proposed).
import { ConcurrencyConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../../../src/core/shared';
import { toZonedIso } from '../../../../src/core/util/time';
import { INJURY_CATEGORY_PERMISSION } from '../../../../src/features/body-diagram/model';
import { DiagramBody, validateDiagram } from '../../../../src/features/body-diagram/schema';
import { satisfies } from '../../../../src/features/body-diagram/access';
import { registerCommand } from '../commands';
import { registerSeed } from '../seed';
import type { StandInState } from '../state';

/** A body diagram as the stand-in CCWIS keeps it (tech §11.2 body_diagram and body_marker). */
export interface StandInBodyDiagram extends DiagramBody {
  caseKind: 'cps' | 'service';
  caseId: string;
  status: 'submitted';
  version: number;
  createdBy: string;
  createdAt: string;
  deviceId: string | null;
}

export const COLLECTION = 'body-diagrams';

export function bodyDiagrams(s: StandInState): Record<string, StandInBodyDiagram> {
  return (s.records[COLLECTION] ??= {}) as Record<string, StandInBodyDiagram>;
}

/**
 * The restricted injury category is new (C7), so no seeded role holds it. The synthetic users get it
 * here; a test removes it to check the refusal (MOB-BODY-10).
 */
registerSeed((s) => {
  for (const u of s.users) u.permissions[INJURY_CATEGORY_PERMISSION] = 'use';
});

/**
 * body-diagram.save (tech §11.5): "The server validates codes against the current code tables,
 * checks that the child is on the case, and applies the case's write rules." The runner has already
 * checked the case and the user's write access (commands.ts). A correction names the version it
 * replaces; both are kept (MOB-BODY-08), and a second correction of the same version is a conflict.
 */
registerCommand('body-diagram.save', (ctx, env, c) => {
  if (!c || !env.caseRef) throw new ValidationError('A body diagram needs a case.');
  if (!satisfies(ctx.user.permissions[INJURY_CATEGORY_PERMISSION], 'use')) throw new ForbiddenError('You do not have access to body diagrams.');
  const parsed = DiagramBody.safeParse(env.payload);
  if (!parsed.success)
    throw new ValidationError(
      'The body diagram is not valid.',
      parsed.error.issues.map((i) => ({ field: i.path.join('.') || 'payload', code: 'INVALID', message: i.message })),
    );
  const body = parsed.data;
  if (env.recordId !== body.id) throw new ValidationError('The record id does not match the diagram.');
  const s = ctx.state;
  const all = bodyDiagrams(s);
  if (all[body.id]) throw new ValidationError('A body diagram with this id already exists.');
  const note = s.contacts.find((x) => x.id === body.contactId && x.caseKind === c.kind && x.caseId === c.id && !x.deleted && !x.addendumOf);
  if (!note) throw new NotFoundError('Contact note not found on this case.');

  const codes = (key: string) => s.referenceData.find((t) => t.key === key)?.values.map((v) => v.key) ?? [];
  const errors = validateDiagram(body, {
    memberIds: new Set(c.people.map((p) => p.personId)),
    injuryAreas: codes('injury-area'),
    injuryCharacteristics: codes('injury-characteristic'),
  });
  if (errors.length) throw new ValidationError('The body diagram is not valid.', errors);

  if (body.previousId) {
    const prev = all[body.previousId];
    if (!prev || prev.contactId !== body.contactId || prev.childPersonId !== body.childPersonId)
      throw new NotFoundError('The body diagram this corrects was not found.');
    if (Object.values(all).some((d) => d.previousId === prev.id))
      throw new ConcurrencyConflictError('This body diagram was already corrected. Reload and try again.', [
        { field: 'previousId', code: 'STALE_VERSION', message: 'A newer version of this diagram exists.' },
      ]);
  }
  const row: StandInBodyDiagram = {
    ...body,
    caseKind: c.kind,
    caseId: c.id,
    status: 'submitted',
    version: 0,
    createdBy: ctx.user.id,
    createdAt: toZonedIso(ctx.now, s.timeZone),
    deviceId: ctx.deviceId,
  };
  all[body.id] = row;
  return { id: row.id, version: row.version };
});
