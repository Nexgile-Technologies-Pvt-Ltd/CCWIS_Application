import { ValidationError } from '@ccwis/contracts';
import { caseContact } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, arrayContains, desc, eq, or } from 'drizzle-orm';
import {
  assertContactRequired,
  assertTimes,
  contactNoteSettings,
  type ContactNoteInput,
  noteNarrative,
} from '../../../common/contact-note.js';
import { contactNoteViews } from '../../../common/contact-note-view.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  addHours,
  DEFINITION_READER,
  type DefinitionReader,
  NUMBERING,
  type Numbering,
} from '../../workflow/workflow.api.js';
import { SERVICE_CASE_RECORD } from '../casework.api.js';
import {
  assertFamilyWorker,
  caseworkHours,
  loadCase,
  members,
  type ServiceCaseRow,
} from './casework.store.js';
import { activeRemovals, fieldError, parseInstant } from './removal.store.js';

const VISIT_TABLE = 'casework.contact-visit';

export interface ContactInput extends ContactNoteInput {
  readonly purpose?: string | undefined;
  /** Increment 122 (CJAMS contact notes, as on CPS cases). */
  readonly purposes?: readonly string[] | undefined;
  readonly occurredAt: string;
  readonly location?: string | undefined;
  readonly direction?: 'initiated' | 'received' | undefined;
  readonly childSeenAlone?: boolean | undefined;
  readonly inResidence?: boolean | undefined;
}

/** `YYYY-MM` of an instant in the agency's time zone. */
export function localMonth(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(at);
  return `${parts.find((p) => p.type === 'year')?.value}-${parts.find((p) => p.type === 'month')?.value}`;
}

/** The purposes sent: the list, or the single purpose older clients send. */
export const purposesOf = (input: ContactInput): string[] =>
  input.purposes?.length ? [...input.purposes] : input.purpose ? [input.purpose] : [];

/**
 * A contact recorded for this purpose: any of its purposes (increment 122; the CJAMS form ticks
 * CPS first, so `purpose`, the first one, is not enough), or the single purpose of older rows.
 */
export const contactHasPurpose = (purpose: string) =>
  or(eq(caseContact.purpose, purpose), arrayContains(caseContact.purposes, [purpose]));

/**
 * Contacts on a service case (data model §2 `contact`; increment 18). The author can correct a
 * contact within the configured window; later corrections are addenda, so the record stays as
 * written. Contacts never move a workflow; the monthly visit check reads them. Increment 150 (CJAMS
 * contact notes): required fields per `contacts.required-fields`, travel duration, other persons,
 * source, rich-text notes and a contact ID.
 */
@Injectable()
export class ContactService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(NUMBERING) private readonly numbering: Numbering,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  /** Checks a note against the code tables, the required fields, the case members and its times. */
  async validate(tx: Tx, caseId: string, input: ContactInput) {
    const purposes = purposesOf(input);
    await assertCodes(tx, this.codes, [
      { field: 'type', table: 'contact-type', value: input.type },
      { field: 'purposes', table: 'contact-purpose', value: purposes },
      { field: 'locationCode', table: 'contact-location', value: input.locationCode },
    ]);
    await assertContactRequired(tx, this.defs, { ...input, purposes });
    const occurredAt = parseInstant(input.occurredAt, 'occurredAt');
    if (occurredAt > tx.now)
      throw fieldError('occurredAt', 'IN_FUTURE', 'A contact cannot be recorded before it happens.');
    const endedAt = input.endedAt ? parseInstant(input.endedAt, 'endedAt') : null;
    assertTimes(occurredAt, endedAt);
    const caseMembers = new Set((await members(tx, caseId)).map((m) => m.personId));
    if (![...input.participantPersonIds, ...(input.subjectPersonIds ?? [])].every((p) => caseMembers.has(p)))
      throw fieldError('participantPersonIds', 'NOT_A_MEMBER', 'Choose people who are members of this case.');
    return {
      type: input.type,
      purpose: purposes[0] as string,
      purposes,
      occurredAt,
      endedAt,
      location: input.location ?? null,
      locationCode: input.locationCode ?? null,
      direction: input.direction ?? null,
      completed: input.completed ?? true,
      subjectPersonIds: [...(input.subjectPersonIds ?? [])],
      participantPersonIds: [...input.participantPersonIds],
      childSeenAlone: input.childSeenAlone ?? false,
      inResidence: input.inResidence ?? false,
      travelMinutes: input.travelMinutes ?? null,
      otherPersons: (input.otherPersons ?? []).map((o) => ({
        name: o.name,
        ...(o.role ? { role: o.role } : {}),
      })),
      notesRich: input.notes ?? null,
      narrative: noteNarrative(input),
    };
  }

  /**
   * Records a contact. The mobile app passes the id it made on the device (technical documentation
   * C4), so a note sent again after a lost response can never become a second note.
   */
  record(
    actor: ActorContext,
    caseId: string,
    input: ContactInput,
    caps: readonly string[],
    clientId?: string,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadCase(tx, caseId);
      assertFamilyWorker(row, actor.userId, caps);
      if (clientId) {
        const [taken] = await tx.db
          .select({ id: caseContact.id })
          .from(caseContact)
          .where(eq(caseContact.id, clientId));
        if (taken) throw new ValidationError('A contact with this id already exists.', []);
      }
      const columns = await this.validate(tx, caseId, input);
      const edit = await caseworkHours(tx, this.defs, 'contact-edit-window');
      const [created] = await tx.db
        .insert(caseContact)
        .values({
          ...(clientId ? { id: clientId } : {}),
          ...columns,
          agencyId: actor.agencyId,
          caseId,
          contactNumber: await this.numbering.next(tx, 'contact'),
          source: 'service-case',
          editableUntil: addHours(tx.now, edit.hours),
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await tx.audit({
        action: 'casework.contact-recorded',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: {
          contactId: created?.id,
          type: input.type,
          purposes: columns.purposes,
          occurredAt: input.occurredAt,
          completed: columns.completed,
        },
      });
      return created;
    });
  }

  /** The author corrects the narrative within the window; after it, the family worker adds an addendum. */
  revise(actor: ActorContext, caseId: string, contactId: string, narrative: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      assertFamilyWorker(await loadCase(tx, caseId), actor.userId, caps);
      const [existing] = await tx.db
        .select()
        .from(caseContact)
        .where(and(eq(caseContact.id, contactId), eq(caseContact.caseId, caseId)));
      if (!existing) throw fieldError('contactId', 'NOT_FOUND', 'Contact not found on this case.');
      if (existing.addendumOf)
        throw fieldError('contactId', 'ADDENDUM', 'Add to the original contact instead.');
      if (existing.editableUntil > tx.now && existing.createdBy === actor.userId) {
        await tx.db
          .update(caseContact)
          .set({
            narrative,
            // Increment 150: a plain correction replaces the rich note with its text.
            notesRich: null,
            updatedBy: actor.userId,
            updatedAt: tx.now,
            version: existing.version + 1,
          })
          .where(eq(caseContact.id, contactId));
        await tx.audit({
          action: 'casework.contact-edited',
          entityType: SERVICE_CASE_RECORD,
          entityId: caseId,
          before: { narrative: existing.narrative },
          after: { contactId, narrative },
        });
        return { mode: 'edited' as const };
      }
      await tx.db.insert(caseContact).values({
        ...existing,
        id: undefined,
        contactNumber: null,
        notesRich: null,
        pinnedAt: null,
        pinnedBy: null,
        narrative,
        editableUntil: tx.now,
        addendumOf: contactId,
        createdBy: actor.userId,
        updatedBy: actor.userId,
        createdAt: tx.now,
        updatedAt: tx.now,
        version: 0,
      });
      await tx.audit({
        action: 'casework.contact-addendum',
        entityType: SERVICE_CASE_RECORD,
        entityId: caseId,
        after: { contactId, narrative },
      });
      return { mode: 'addendum' as const };
    });
  }

  /** Contacts of a case, newest first, each with its author and addenda (increment 150 notes grid). */
  /**
   * The case's notes, monthly caseworker visits and note settings, as GET /casework/cases/:id/contacts
   * returns them and the mobile briefcase holds them. The caller has checked that the user may read
   * the case.
   */
  async caseContacts(tx: Tx, row: ServiceCaseRow) {
    let inCare = (await activeRemovals(tx, row.id))
      .filter((r) => r.status !== 'submitted')
      .map((r) => r.childPersonId);
    // Increment 189 (ADP-41, FD 07 ¶176): an adoption case visits every child on it monthly.
    const standard = await this.defs.decide(tx, 'casework.visit-standard', { caseType: row.caseType });
    if (standard.outputs[0]?.['children'] === 'all')
      inCare = [
        ...new Set([
          ...inCare,
          ...(await members(tx, row.id)).filter((m) => m.roles.includes('child')).map((m) => m.personId),
        ]),
      ];
    return {
      contacts: await this.list(tx, row.id),
      visits: await this.monthlyVisits(tx, row.id, inCare),
      settings: await contactNoteSettings(tx, this.defs),
    };
  }

  async list(tx: Tx, caseId: string) {
    const rows = await tx.db
      .select()
      .from(caseContact)
      .where(eq(caseContact.caseId, caseId))
      .orderBy(desc(caseContact.occurredAt), desc(caseContact.createdAt));
    return contactNoteViews(tx, this.users, rows, (r) => ({
      // Increment 122: contacts recorded before it have one purpose only.
      purpose: r.purpose,
      purposes: r.purposes.length ? r.purposes : [r.purpose],
      inResidence: r.inResidence,
    }));
  }

  /**
   * The monthly caseworker visit for each child in care: whether a contact that counts as a visit
   * (`casework.contact-visit`) included the child this month, and whether it was in the residence.
   */
  async monthlyVisits(tx: Tx, caseId: string, childrenInCare: readonly string[]) {
    if (childrenInCare.length === 0) return [];
    const timeZone = await this.calendar.timeZone(tx);
    const month = localMonth(tx.now, timeZone);
    const alertDay = Number(
      (await this.defs.decide(tx, 'casework.visit-alert', { setting: 'alert-day' })).outputs[0]?.['value'] ??
        0,
    );
    const day = Number(new Intl.DateTimeFormat('en-CA', { timeZone, day: 'numeric' }).format(tx.now));
    const rows = (await tx.db.select().from(caseContact).where(eq(caseContact.caseId, caseId))).filter(
      (r) => !r.addendumOf,
    );
    const counts = new Map<string, boolean>();
    for (const type of new Set(rows.map((r) => r.type))) {
      const out = (await this.defs.decide(tx, VISIT_TABLE, { type })).outputs[0];
      counts.set(type, out?.['countsAsVisit'] === true);
    }
    return childrenInCare.map((personId) => {
      const visits = rows
        .filter((r) => r.completed && counts.get(r.type) && r.participantPersonIds.includes(personId))
        .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
      const thisMonth = visits.filter((v) => localMonth(v.occurredAt, timeZone) === month);
      return {
        personId,
        month,
        visitedThisMonth: thisMonth.length > 0,
        alert: thisMonth.length === 0 && alertDay > 0 && day >= alertDay,
        inResidenceThisMonth: thisMonth.some((v) => v.inResidence),
        lastVisitAt: visits[0]?.occurredAt.toISOString() ?? null,
      };
    });
  }
}
