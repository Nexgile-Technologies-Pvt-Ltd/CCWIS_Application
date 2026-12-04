import { faceToFaceRequired, faceToFaceSeen } from './face-to-face.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { INTAKE_READER, type IntakeReader } from '../../intake/intake.api.js';
import { ValidationError } from '@ccwis/contracts';
import { contact } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import {
  assertContactRequired,
  assertTimes,
  type ContactNoteInput,
  noteNarrative,
} from '../../../common/contact-note.js';
import type { ActorContext, Tx } from '../../../infrastructure/unit-of-work.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import {
  DEFINITION_READER,
  type DefinitionReader,
  NUMBERING,
  type Numbering,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { INVESTIGATION_EVENTS, INVESTIGATION_RECORD } from '../investigation.api.js';
import { addHours, hoursFor } from './case-timers.js';
import { participants, type InvestigationRow } from './investigation.store.js';
import { InvestigationService } from './investigation.service.js';

export interface ContactInput extends ContactNoteInput {
  readonly occurredAt: string;
  readonly location?: string | undefined;
  readonly participantPersonIds: string[];
  readonly childSeenAlone?: boolean | undefined;
  /** Increment 89 (CJAMS contact notes). */
  readonly purposes?: string[] | undefined;
  readonly subjectPersonIds?: string[] | undefined;
}

/**
 * Contacts on a CPS case (CPS-IR stage 4; increment 89 adds the CJAMS contact note: purposes,
 * location, start and end time, initiated or received, completed, and who the contact is about;
 * increment 150: required fields per `contacts.required-fields`, travel duration, other persons,
 * source, rich-text notes and a contact ID). A completed contact of a type that meets the response
 * (investigation.face-to-face-types) with everyone who must be seen satisfies the face-to-face
 * timer. Notes are editable by the author for 24 hours, then addenda.
 */
@Injectable()
export class InvestigationContactsService {
  constructor(
    private readonly cases: InvestigationService,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(INTAKE_READER) private readonly intake: IntakeReader,
    @Inject(NUMBERING) private readonly numbering: Numbering,
  ) {}

  /** Checks a note against the code tables, the required fields, the case's people and its dates. */
  async validate(tx: Tx, row: InvestigationRow, input: ContactInput): Promise<void> {
    await assertCodes(tx, this.codes, [
      { field: 'type', table: 'contact-type', value: input.type },
      { field: 'purposes', table: 'contact-purpose', value: input.purposes },
      { field: 'locationCode', table: 'contact-location', value: input.locationCode },
      { field: 'direction', table: 'contact-direction', value: input.direction },
    ]);
    await assertContactRequired(tx, this.defs, input);
    const occurred = new Date(input.occurredAt);
    assertTimes(occurred, input.endedAt ? new Date(input.endedAt) : null);
    // Increment 127: a contact happens between the report and now (a contact dated a week before
    // the report was accepted). Five minutes of slack for the browser clock.
    if (occurred.getTime() > tx.now.getTime() + 5 * 60_000) {
      const message = 'The contact cannot be in the future.';
      throw new ValidationError(message, [{ field: 'occurredAt', code: 'IN_FUTURE', message }]);
    }
    const { receivedAt } = await this.intake.summary(tx, row.reportId);
    if (occurred < new Date(receivedAt)) {
      const message = 'The contact cannot be before the report was received.';
      throw new ValidationError(message, [{ field: 'occurredAt', code: 'BEFORE_REPORT', message }]);
    }
    const onCase = new Set((await participants(tx, row.id)).map((p) => p.personId));
    const subjects = input.subjectPersonIds ?? [];
    if ([...input.participantPersonIds, ...subjects].some((p) => !onCase.has(p)))
      throw new ValidationError('Choose people who are on the case.');
  }

  /** The note's columns from the input (shared by record and update). */
  static columns(input: ContactInput) {
    return {
      type: input.type,
      occurredAt: new Date(input.occurredAt),
      endedAt: input.endedAt ? new Date(input.endedAt) : null,
      location: input.location ?? null,
      locationCode: input.locationCode ?? null,
      purposes: input.purposes ?? [],
      direction: input.direction ?? null,
      completed: input.completed ?? true,
      subjectPersonIds: input.subjectPersonIds ?? [],
      participantPersonIds: input.participantPersonIds,
      childSeenAlone: input.childSeenAlone ?? false,
      travelMinutes: input.travelMinutes ?? null,
      otherPersons: (input.otherPersons ?? []).map((o) => ({
        name: o.name,
        ...(o.role ? { role: o.role } : {}),
      })),
      notesRich: input.notes ?? null,
      narrative: noteNarrative(input),
    };
  }

  /** Increment 121 (CJAMS): the response is met once everyone who must be seen has been seen face to face. */
  async meetResponse(tx: Tx, id: string, completed: boolean): Promise<void> {
    const required = await faceToFaceRequired(
      tx,
      this.defs,
      this.persons,
      await this.calendar.today(tx),
      await participants(tx, id),
    );
    const seen = await faceToFaceSeen(tx, this.defs, id);
    if (completed && required.length && required.every((p) => seen.has(p)))
      await this.timers.satisfy(tx, id, 'face-to-face');
  }

  /**
   * Records a contact. The mobile app passes the id it made on the device (technical documentation
   * C4), so a note sent again after a lost response can never become a second note.
   */
  async record(
    actor: ActorContext,
    id: string,
    input: ContactInput,
    capabilities: readonly string[],
    clientId?: string,
  ) {
    let contactId = '';
    const done = await this.cases.work(actor, id, capabilities, async (tx, row) => {
      if (clientId) {
        const [taken] = await tx.db.select({ id: contact.id }).from(contact).where(eq(contact.id, clientId));
        if (taken) throw new ValidationError('A contact with this id already exists.', []);
      }
      await this.validate(tx, row, input);
      const edit = await hoursFor(tx, this.defs, 'contact-edit-window');
      const columns = InvestigationContactsService.columns(input);
      const [created] = await tx.db
        .insert(contact)
        .values({
          ...(clientId ? { id: clientId } : {}),
          ...columns,
          agencyId: actor.agencyId,
          investigationId: id,
          contactNumber: await this.numbering.next(tx, 'contact'),
          source: 'cps',
          editableUntil: addHours(tx.now, edit.hours),
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning({ id: contact.id });
      contactId = created?.id ?? '';
      await this.meetResponse(tx, id, columns.completed);
      await tx.audit({
        action: 'investigation.contact-recorded',
        entityType: INVESTIGATION_RECORD,
        entityId: row.id,
        after: {
          contactId,
          type: input.type,
          occurredAt: input.occurredAt,
          childSeenAlone: input.childSeenAlone ?? false,
          completed: columns.completed,
        },
      });
      await tx.publish({
        name: INVESTIGATION_EVENTS.contactRecorded,
        aggregateId: id,
        payload: { type: input.type },
      });
    });
    return { ...done, contactId, version: 0 };
  }

  /** Saved contacts are editable for 24 hours; later changes are addenda (prototype timer). */
  edit(
    actor: ActorContext,
    id: string,
    contactId: string,
    narrative: string,
    capabilities: readonly string[],
  ) {
    return this.cases.work(actor, id, capabilities, async (tx, row) => {
      const [existing] = await tx.db
        .select()
        .from(contact)
        .where(and(eq(contact.id, contactId), eq(contact.investigationId, id)));
      if (!existing) throw new ValidationError('Contact not found on this case.');
      if (existing.editableUntil > tx.now && existing.createdBy === actor.userId) {
        await tx.db
          .update(contact)
          .set({
            narrative,
            // Increment 150: a plain correction replaces the rich note with its text.
            notesRich: null,
            updatedBy: actor.userId,
            updatedAt: tx.now,
            version: existing.version + 1,
          })
          .where(eq(contact.id, contactId));
        await tx.audit({
          action: 'investigation.contact-edited',
          entityType: INVESTIGATION_RECORD,
          entityId: row.id,
          before: { narrative: existing.narrative },
          after: { contactId, narrative },
        });
        return;
      }
      await tx.db.insert(contact).values({
        ...existing,
        id: undefined,
        narrative,
        notesRich: null,
        pinnedAt: null,
        pinnedBy: null,
        addendumOf: contactId,
        occurredAt: tx.now,
        editableUntil: tx.now,
        createdBy: actor.userId,
        updatedBy: actor.userId,
        createdAt: tx.now,
        updatedAt: tx.now,
        version: 0,
      });
      await tx.audit({
        action: 'investigation.contact-addendum',
        entityType: INVESTIGATION_RECORD,
        entityId: row.id,
        after: { addendumOf: contactId },
      });
    });
  }
}
