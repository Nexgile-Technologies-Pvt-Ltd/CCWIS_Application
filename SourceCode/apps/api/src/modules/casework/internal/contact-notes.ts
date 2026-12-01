import { NotFoundError, ValidationError } from '@ccwis/contracts';
import { caseContact } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { contactNoteHistory } from '../../../common/contact-note-view.js';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { ROW_HISTORY, type RowHistory } from '../../audit/audit.api.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import { assertCanRead, assertFamilyWorker, loadCase } from './casework.store.js';
import { type ContactInput, ContactService } from './contact.service.js';

/**
 * Increment 150 (CJAMS contact notes on the service case): the author changes a saved note while it
 * is open (SAVE and the autosave, "Contact Notes last saved successfully at ..."), the family worker
 * pins a note to the top of the list, and anyone who may read the case sees a note's history. The
 * note's own version guards the change (If-Match).
 */
@Injectable()
export class CaseContactNotes {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly contacts: ContactService,
    @Inject(ROW_HISTORY) private readonly history: RowHistory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  private async note(tx: Tx, caseId: string, contactId: string) {
    const [row] = await tx.db
      .select()
      .from(caseContact)
      .where(and(eq(caseContact.id, contactId), eq(caseContact.caseId, caseId)));
    if (!row || row.addendumOf) throw new NotFoundError('Contact note not found on this case.');
    return row;
  }

  update(
    actor: ActorContext,
    caseId: string,
    contactId: string,
    input: ContactInput,
    expected: number,
    caps: readonly string[],
  ) {
    return this.uow.run(actor, async (tx) => {
      assertFamilyWorker(await loadCase(tx, caseId), actor.userId, caps);
      const existing = await this.note(tx, caseId, contactId);
      assertVersion(existing.version, expected, 'contact note');
      if (existing.createdBy !== actor.userId || existing.editableUntil <= tx.now)
        throw new ValidationError('This note can no longer be changed. Add an addendum instead.', [
          { field: 'contactId', code: 'NOT_EDITABLE', message: 'Add an addendum instead.' },
        ]);
      const columns = await this.contacts.validate(tx, caseId, input);
      const [saved] = await tx.db
        .update(caseContact)
        .set({ ...columns, updatedBy: actor.userId, updatedAt: tx.now, version: existing.version + 1 })
        .where(and(eq(caseContact.id, contactId), eq(caseContact.version, existing.version)))
        .returning({ version: caseContact.version });
      if (!saved) assertVersion(existing.version + 1, existing.version, 'contact note');
      await tx.audit({
        action: 'casework.contact-edited',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        before: { contactId, version: existing.version },
        after: { contactId, type: input.type, completed: columns.completed },
      });
      return {
        id: contactId,
        version: saved?.version ?? existing.version + 1,
        updatedAt: tx.now.toISOString(),
      };
    });
  }

  pin(actor: ActorContext, caseId: string, contactId: string, pinned: boolean, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      assertFamilyWorker(await loadCase(tx, caseId), actor.userId, caps);
      await this.note(tx, caseId, contactId);
      await tx.db
        .update(caseContact)
        .set({ pinnedAt: pinned ? tx.now : null, pinnedBy: pinned ? actor.userId : null })
        .where(eq(caseContact.id, contactId));
      await tx.audit({
        action: pinned ? 'casework.contact-pinned' : 'casework.contact-unpinned',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: { contactId },
      });
      return { id: contactId, pinned };
    });
  }

  noteHistory(actor: ActorContext, caseId: string, contactId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      await assertCanRead(tx, await loadCase(tx, caseId), actor, caps);
      await this.note(tx, caseId, contactId);
      const addenda = await tx.db
        .select({ id: caseContact.id })
        .from(caseContact)
        .where(and(eq(caseContact.caseId, caseId), eq(caseContact.addendumOf, contactId)));
      return contactNoteHistory(
        tx,
        { history: this.history, users: this.users },
        'casework.case_contact',
        contactId,
        addenda.map((a) => a.id),
      );
    });
  }
}
