import { ForbiddenError, InvalidTransitionError, NotFoundError, ValidationError } from '@ccwis/contracts';
import { contact } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { contactNoteHistory } from '../../../common/contact-note-view.js';
import { assertVersion } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { ROW_HISTORY, type RowHistory } from '../../audit/audit.api.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import type { Permissions } from '../../documents/documents.api.js';
import { INVESTIGATION_RECORD } from '../investigation.api.js';
import { type ContactInput, InvestigationContactsService } from './investigation-contacts.js';
import { InvestigationSubjectAccess } from './investigation-subject-access.js';
import { assertCanSee, type InvestigationRow, loadInvestigation } from './investigation.store.js';

/**
 * Increment 150 (CJAMS contact notes on the CPS case): the author changes a saved note while it is
 * open (SAVE and the autosave, "Contact Notes last saved successfully at ..."), anyone working the
 * case pins a note to the top of the list, and anyone who may read the case sees a note's history.
 * A note's own version guards the change (If-Match); the case version does not move, so the
 * autosave does not disturb other forms on the case page.
 */
@Injectable()
export class InvestigationContactNotes {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly contacts: InvestigationContactsService,
    private readonly access: InvestigationSubjectAccess,
    @Inject(ROW_HISTORY) private readonly history: RowHistory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  /** The checks of casework on the case (open, assigned or overseeing, can work), without a case save. */
  private work<T>(
    actor: ActorContext,
    id: string,
    capabilities: readonly string[],
    fn: (tx: Tx, row: InvestigationRow) => Promise<T>,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadInvestigation(tx, id);
      assertCanSee(row, actor, capabilities);
      if (row.status !== 'open') throw new InvalidTransitionError('This case is not open for casework.');
      if (!capabilities.includes('investigation.case.use'))
        throw new ForbiddenError('You can view this case but not work on it.');
      return fn(tx, row);
    });
  }

  private async note(tx: Tx, id: string, contactId: string) {
    const [row] = await tx.db
      .select()
      .from(contact)
      .where(and(eq(contact.id, contactId), eq(contact.investigationId, id)));
    if (!row || row.addendumOf) throw new NotFoundError('Contact note not found on this case.');
    return row;
  }

  update(
    actor: ActorContext,
    id: string,
    contactId: string,
    input: ContactInput,
    expected: number,
    capabilities: readonly string[],
  ) {
    return this.work(actor, id, capabilities, async (tx, row) => {
      const existing = await this.note(tx, id, contactId);
      assertVersion(existing.version, expected, 'contact note');
      if (existing.createdBy !== actor.userId || existing.editableUntil <= tx.now)
        throw new ValidationError('This note can no longer be changed. Add an addendum instead.', [
          { field: 'contactId', code: 'NOT_EDITABLE', message: 'Add an addendum instead.' },
        ]);
      await this.contacts.validate(tx, row, input);
      const columns = InvestigationContactsService.columns(input);
      const [saved] = await tx.db
        .update(contact)
        .set({ ...columns, updatedBy: actor.userId, updatedAt: tx.now, version: existing.version + 1 })
        .where(and(eq(contact.id, contactId), eq(contact.version, existing.version)))
        .returning({ version: contact.version, updatedAt: contact.updatedAt });
      if (!saved) assertVersion(existing.version + 1, existing.version, 'contact note');
      await this.contacts.meetResponse(tx, id, columns.completed);
      await tx.audit({
        action: 'investigation.contact-edited',
        entityType: INVESTIGATION_RECORD,
        entityId: row.id,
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

  pin(actor: ActorContext, id: string, contactId: string, pinned: boolean, capabilities: readonly string[]) {
    return this.work(actor, id, capabilities, async (tx, row) => {
      await this.note(tx, id, contactId);
      await tx.db
        .update(contact)
        .set({ pinnedAt: pinned ? tx.now : null, pinnedBy: pinned ? actor.userId : null })
        .where(eq(contact.id, contactId));
      await tx.audit({
        action: pinned ? 'investigation.contact-pinned' : 'investigation.contact-unpinned',
        entityType: INVESTIGATION_RECORD,
        entityId: row.id,
        after: { contactId },
      });
      return { id: contactId, pinned };
    });
  }

  noteHistory(actor: ActorContext, id: string, contactId: string, permissions: Permissions) {
    return this.uow.run(actor, async (tx) => {
      await this.access.assertCanRead(tx, id, permissions);
      await this.note(tx, id, contactId);
      const addenda = await tx.db
        .select({ id: contact.id })
        .from(contact)
        .where(and(eq(contact.investigationId, id), eq(contact.addendumOf, contactId)));
      return contactNoteHistory(
        tx,
        { history: this.history, users: this.users },
        'investigation.contact',
        contactId,
        addenda.map((a) => a.id),
      );
    });
  }
}
