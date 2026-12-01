import { NotFoundError } from '@ccwis/contracts';
import { contactMethod, person, personAddress, programAssignment, quickPersonLog } from '@ccwis/db';
import { Controller, Get, Inject, Injectable, Param, ParseUUIDPipe } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import {
  CurrentActor,
  CurrentPrincipal,
  type Principal,
  TENANT_CALENDAR,
  type TenantCalendar,
} from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import type {
  CardMember,
  PersonCardFacts,
  PersonCards,
  QuickPersonLog,
  QuickPersonLogEntry,
  QuickPersonLogRow,
  RecordRef,
} from './person-cards-port.js';
import { personGroup } from './person-groups.js';
import { photoOf } from './person-photo.js';
import { COLLATERAL_ROLES_TABLE } from './program-assignment-rules.js';
import { SEALED_READ, SENSITIVE_READ } from './profile-sections.js';

const live = <T extends { deletedAt: unknown }>(t: T) => isNull(t.deletedAt as never);
const openOn = (toOn: typeof contactMethod.toOn | typeof personAddress.toOn, today: string) =>
  or(isNull(toOn), sql`${toOn} >= ${today}`);

/**
 * Increment 213 (C-1.2, C-1.3): the person module's part of the shared person card on the CPS case
 * and the service case, the group each person is in, every program assignment a person has had
 * (the program-area pop-up) and the quick person history log. The case modules check that the
 * viewer may read the case before they ask; the person module hides what the viewer's permissions
 * do not cover (a sealed birth identity, a confidential address).
 */
@Injectable()
export class PersonCardsService implements PersonCards, QuickPersonLog {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  async cards(
    tx: Tx,
    input: { recordType: string; recordId: string; members: readonly CardMember[] },
    caps: readonly string[],
  ): Promise<PersonCardFacts[]> {
    const ids = [...new Set(input.members.map((m) => m.personId))];
    if (!ids.length) return [];
    const today = await this.calendar.today(tx);
    const people = new Map(
      (await tx.db.select().from(person).where(inArray(person.id, ids))).map((p) => [p.id, p]),
    );
    const assignments = await tx.db
      .select()
      .from(programAssignment)
      .where(and(inArray(programAssignment.personId, ids), live(programAssignment)))
      .orderBy(asc(programAssignment.startOn));
    const here = (a: (typeof assignments)[number]) =>
      a.recordType === input.recordType && a.recordId === input.recordId;
    const isOpen = (a: (typeof assignments)[number]) => a.endOn === null || a.endOn > today;
    const collateralRoles = await this.listSetting(tx, COLLATERAL_ROLES_TABLE, { setting: 'roles' }, 'roles');
    const phones = await this.phones(tx, ids, today);
    const addresses = await this.addresses(tx, ids, today);
    const sensitive = caps.includes(SENSITIVE_READ);
    return input.members.map((m) => {
      const p = people.get(m.personId);
      const mine = assignments.filter((a) => a.personId === m.personId);
      const onRecord = mine.filter(here);
      const group = personGroup(
        {
          roles: m.roles,
          personRole: m.personRole,
          hasPersonId: Boolean(p?.personNumber),
          active: onRecord.some(isOpen),
          everAssigned: onRecord.length > 0,
        },
        collateralRoles,
      );
      const hidden = !p || (p.sealedAt !== null && !caps.includes(SEALED_READ));
      const address = addresses.get(m.personId);
      const confidential = address?.confidential ?? false;
      return {
        personId: m.personId,
        personNumber: hidden ? null : p.personNumber,
        // Increment 214 (Q8, Q10): the on-screen Person ID and the photo (only with the photo category).
        personNumberSeq: hidden ? null : p.personNumberSeq,
        photoDocumentId: hidden ? null : photoOf(p, caps),
        birthDate: hidden ? null : p.birthDate,
        birthDateEstimated: hidden ? false : p.birthDateEstimated,
        sex: hidden ? null : p.sex,
        phones: hidden ? [] : this.phoneList(phones.get(m.personId) ?? [], p.phone),
        address:
          hidden || (confidential && !sensitive)
            ? null
            : (address?.text ?? ([p.addressLine, p.city].filter(Boolean).join(', ') || null)),
        addressConfidential: !hidden && confidential,
        programs: onRecord
          .filter(isOpen)
          .map((a) => ({ programArea: a.programArea, subProgramArea: a.subProgramArea, startOn: a.startOn })),
        programHistoryCount: hidden ? 0 : mine.length,
        group,
      };
    });
  }

  /** Every program assignment the person has had, on any record (the program-area pop-up). */
  programHistory(actor: ActorContext, personId: string, caps: readonly string[]) {
    return this.uow.run(actor, async (tx) => {
      const [p] = await tx.db
        .select({ sealedAt: person.sealedAt })
        .from(person)
        .where(and(eq(person.id, personId), live(person)));
      if (!p || (p.sealedAt && !caps.includes(SEALED_READ))) throw new NotFoundError('Person not found');
      const today = await this.calendar.today(tx);
      const rows = await tx.db
        .select()
        .from(programAssignment)
        .where(and(eq(programAssignment.personId, personId), live(programAssignment)))
        .orderBy(desc(programAssignment.startOn));
      return rows.map((a) => ({
        id: a.id,
        recordType: a.recordType,
        programArea: a.programArea,
        subProgramArea: a.subProgramArea,
        startOn: a.startOn,
        endOn: a.endOn,
        endReason: a.endReason,
        active: a.endOn === null || a.endOn > today,
      }));
    });
  }

  async record(tx: Tx, entry: QuickPersonLogEntry): Promise<void> {
    await tx.db.insert(quickPersonLog).values({
      agencyId: tx.actor.agencyId,
      recordType: entry.recordType,
      recordId: entry.recordId,
      cardId: entry.cardId,
      givenName: entry.givenName,
      familyName: entry.familyName,
      personId: entry.personId,
      activity: entry.activity,
      createdAt: tx.now,
      updatedAt: tx.now,
      createdBy: tx.actor.userId,
      updatedBy: tx.actor.userId,
    });
  }

  async list(tx: Tx, records: readonly RecordRef[]): Promise<QuickPersonLogRow[]> {
    if (!records.length) return [];
    const rows = await tx.db
      .select()
      .from(quickPersonLog)
      .where(
        and(
          live(quickPersonLog),
          or(
            ...records.map((r) =>
              and(eq(quickPersonLog.recordType, r.recordType), eq(quickPersonLog.recordId, r.recordId)),
            ),
          ),
        ),
      )
      .orderBy(desc(quickPersonLog.createdAt), desc(quickPersonLog.id));
    const names = await this.users.names(tx, [...new Set(rows.map((r) => r.createdBy))]);
    return rows.map((r) => ({
      id: r.id,
      recordType: r.recordType,
      recordId: r.recordId,
      cardId: r.cardId,
      givenName: r.givenName,
      familyName: r.familyName,
      personId: r.personId,
      activity: r.activity as QuickPersonLogRow['activity'],
      at: r.createdAt.toISOString(),
      userId: r.createdBy,
      userName: names[r.createdBy] ?? '',
    }));
  }

  private async listSetting(tx: Tx, table: string, facts: Record<string, string>, field: string) {
    const out = (
      await this.defs.decide(tx, table, facts).catch(() => ({ outputs: [] as Record<string, unknown>[] }))
    ).outputs[0];
    return String(out?.[field] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  private async phones(tx: Tx, ids: readonly string[], today: string) {
    const rows = await tx.db
      .select()
      .from(contactMethod)
      .where(
        and(
          inArray(contactMethod.personId, [...ids]),
          live(contactMethod),
          sql`${contactMethod.type} <> 'email'`,
          openOn(contactMethod.toOn, today),
        ),
      )
      .orderBy(desc(contactMethod.preferred), asc(contactMethod.createdAt));
    const out = new Map<string, typeof rows>();
    for (const r of rows) out.set(r.personId, [...(out.get(r.personId) ?? []), r]);
    return out;
  }

  private phoneList(rows: readonly (typeof contactMethod.$inferSelect)[], legacy: string | null) {
    const list: { type: string | null; value: string; preferred: boolean }[] = rows.map((r) => ({
      type: r.type,
      value: r.value,
      preferred: r.preferred,
    }));
    if (legacy && !list.some((p) => p.value === legacy))
      list.push({ type: null, value: legacy, preferred: false });
    return list;
  }

  /** The current address (marked current, else the latest open one), on one line. */
  private async addresses(tx: Tx, ids: readonly string[], today: string) {
    const rows = await tx.db
      .select()
      .from(personAddress)
      .where(
        and(
          inArray(personAddress.personId, [...ids]),
          live(personAddress),
          openOn(personAddress.toOn, today),
        ),
      )
      .orderBy(desc(personAddress.isCurrent), desc(personAddress.fromOn), desc(personAddress.createdAt));
    const out = new Map<string, { text: string; confidential: boolean }>();
    for (const a of rows) {
      if (out.has(a.personId)) continue;
      const text = [a.line1, a.line2, a.city, [a.state, a.postalCode].filter(Boolean).join(' ')]
        .filter(Boolean)
        .join(', ');
      out.set(a.personId, { text, confidential: a.confidential });
    }
    return out;
  }
}

/** Increment 213 (C-1.3): every program assignment of a person, for the program-area pop-up. */
@Controller('persons')
export class PersonCardsController {
  constructor(private readonly cards: PersonCardsService) {}

  @Get(':id/program-history')
  @RequirePermission('person.person.read', 'read')
  programHistory(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.cards.programHistory(a, id, capabilitiesOf(p.permissions));
  }
}
