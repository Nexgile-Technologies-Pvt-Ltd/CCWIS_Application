// Stand-in CCWIS handlers for the visits feature (registerCommand from ../commands).
import { ValidationError } from '../../../../src/core/shared';
import { ContactReviseBody } from '../../../../src/core/domain/contact-note-schema';
import { toZonedIso } from '../../../../src/core/util/time';
import { randomUuid, registerCommand } from '../commands';
import type { StandInContact } from '../state';

/**
 * contact.revise (MOB-VIS-07): a correction inside the edit window, an addendum after it. This
 * registration replaces the general one in commands.ts so each case type follows its own CCWIS
 * service exactly:
 * - service case: ContactService.revise, SourceCode/apps/api/src/modules/casework/internal/contact.service.ts:155–209.
 *   Unknown note: 422 field error NOT_FOUND; an addendum cannot be revised (ADDENDUM); the addendum
 *   keeps the note's visit time.
 * - CPS case: InvestigationContacts.edit, SourceCode/apps/api/src/modules/investigation/internal/investigation-contacts.ts:170–226.
 *   Unknown note: 422 "Contact not found on this case." with no detail; the addendum's occurredAt is
 *   the time it was written.
 * Both: the author's correction inside the window replaces the narrative and drops the rich note.
 */
registerCommand('contact.revise', (ctx, env, c) => {
  if (!c) throw new ValidationError('A contact needs a case.');
  const parsed = ContactReviseBody.safeParse(env.payload);
  if (!parsed.success)
    throw new ValidationError(
      'The addendum is not valid.',
      parsed.error.issues.map((i) => ({ field: String(i.path[0] ?? 'narrative'), code: 'INVALID', message: i.message })),
    );
  const s = ctx.state;
  const row = s.contacts.find((x) => x.id === env.recordId && x.caseKind === c.kind && x.caseId === c.id && !x.deleted);
  if (!row) {
    if (c.kind === 'service') throw new ValidationError('Contact not found on this case.', [{ field: 'contactId', code: 'NOT_FOUND', message: 'Contact not found on this case.' }]);
    throw new ValidationError('Contact not found on this case.');
  }
  if (c.kind === 'service' && row.addendumOf)
    throw new ValidationError('Add to the original contact instead.', [{ field: 'contactId', code: 'ADDENDUM', message: 'Add to the original contact instead.' }]);
  const at = toZonedIso(ctx.now, s.timeZone);
  if (Date.parse(row.editableUntil) > ctx.now && row.createdBy === ctx.user.id) {
    Object.assign(row, { narrative: parsed.data.narrative, notes: null, updatedAt: at, version: row.version + 1 });
    c.version += 1;
    return { id: row.id, version: row.version, mode: 'edited' };
  }
  const addendum: StandInContact = {
    ...row,
    id: randomUuid(),
    contactNumber: null,
    notes: null,
    pinned: false,
    narrative: parsed.data.narrative,
    ...(c.kind === 'cps' ? { occurredAt: at } : {}),
    editableUntil: at,
    addendumOf: row.id,
    createdBy: ctx.user.id,
    createdAt: at,
    updatedAt: at,
    version: 0,
  };
  s.contacts.push(addendum);
  // The parent note's view lists its addenda, so its version moves for the changes feed.
  row.version += 1;
  c.version += 1;
  return { id: row.id, version: row.version, mode: 'addendum', addendumId: addendum.id };
});
