import { calendarDateIn, NotFoundError, ValidationError } from '@ccwis/contracts';
import { person, programAssignment } from '@ccwis/db';
import { Body, Controller, Get, Inject, Injectable, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { parseBody } from '../../../common/zod-body.js';
import { type ActorContext, type Tx, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { RequirePermission, USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { CurrentActor, TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import type { OpenProgramAssignments, ProgramAssignments } from '../person.api.js';
import {
  assertManualEntry,
  assertOpenBeside,
  assertSubArea,
  assignmentSettings,
  startsActive,
} from './program-assignment-rules.js';
import { AddBody, type AddInput, EndBody, ListQuery, MoveBody } from './program-assignment-bodies.js';
import { type EndForInput, openToEnd } from './program-assignment-end.js';

const RECORD = 'person.program-assignment';

/**
 * Program assignments (increment 88; CJAMS "Program Assignments" on the person card): the program a
 * person is served under on a CPS or service case. Cases open them for their members when
 * `casework.persons-start-active` says so (increment 143); otherwise people start inactive and the
 * worker adds one ("Identify Active Persons"). A worker adds, ends or moves one (moving ends the
 * current assignment and starts the next on the same day). An assignment is open until its end date
 * has passed (an end date entered on Add is a planned end); a person on a case with no open
 * assignment is inactive there.
 */
@Injectable()
export class ProgramAssignmentService implements ProgramAssignments {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
  ) {}

  /** Opens assignments for people who have none open on the record (case opening, a person added). */
  async open(tx: Tx, input: OpenProgramAssignments): Promise<void> {
    // Increment 143 (CJAMS "Identify Active Persons"): configuration decides whether they start active.
    if (!(await startsActive(tx, this.defs, input.recordType))) return;
    const startOn = await this.today(tx);
    const current = await this.openOn(tx, input.recordType, input.recordId);
    for (const personId of new Set(input.personIds)) {
      if (current.some((a) => a.personId === personId)) continue;
      await tx.db.insert(programAssignment).values({
        agencyId: tx.actor.agencyId,
        personId,
        recordType: input.recordType,
        recordId: input.recordId,
        programArea: input.programArea,
        subProgramArea: input.subProgramArea ?? null,
        startOn,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      });
    }
  }

  /** Increment 176: one program for one person from a date (the removal's Out of Home program). */
  async startFor(
    tx: Tx,
    input: {
      recordType: string;
      recordId: string;
      personId: string;
      programArea: string;
      subProgramArea: string | null;
      startOn: string;
    },
  ): Promise<boolean> {
    const [open] = await tx.db
      .select({ id: programAssignment.id })
      .from(programAssignment)
      .where(
        and(
          eq(programAssignment.recordType, input.recordType),
          eq(programAssignment.recordId, input.recordId),
          eq(programAssignment.personId, input.personId),
          eq(programAssignment.programArea, input.programArea),
          or(isNull(programAssignment.endOn), gt(programAssignment.endOn, input.startOn)),
          isNull(programAssignment.deletedAt),
        ),
      );
    if (open) return false;
    await tx.db.insert(programAssignment).values({
      agencyId: tx.actor.agencyId,
      personId: input.personId,
      recordType: input.recordType,
      recordId: input.recordId,
      programArea: input.programArea,
      subProgramArea: input.subProgramArea,
      startOn: input.startOn,
      createdBy: tx.actor.userId,
      updatedBy: tx.actor.userId,
    });
    return true;
  }

  /** Increment 266 (GAP2-31, ADP4-12): ends one person's open assignments in one program (see openToEnd). */
  async endFor(tx: Tx, input: EndForInput): Promise<string[]> {
    const open = await openToEnd(tx, input, await this.today(tx));
    for (const a of open) await this.close(tx, a.id, a.endOn, input.endReason);
    return open.map((a) => a.id);
  }

  async moveAll(
    tx: Tx,
    input: {
      recordType: string;
      recordId: string;
      programArea: string;
      subProgramArea?: string | null | undefined;
    },
  ): Promise<number> {
    const today = await this.today(tx);
    const current = await this.openOn(tx, input.recordType, input.recordId);
    for (const a of current) {
      const from = await this.close(tx, a.id, today, 'moved-program');
      await tx.db.insert(programAssignment).values({
        agencyId: tx.actor.agencyId,
        personId: from.personId,
        recordType: from.recordType,
        recordId: from.recordId,
        programArea: input.programArea,
        subProgramArea: input.subProgramArea ?? null,
        startOn: today,
        ifpsAtRisk: from.ifpsAtRisk,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      });
    }
    return current.length;
  }

  async setOpening(
    tx: Tx,
    input: { recordType: string; recordId: string; programArea: string; subProgramArea: string | null },
  ): Promise<number> {
    await this.codesValid(tx, input.programArea, input.subProgramArea ?? undefined);
    const today = calendarDateIn(tx.now, await this.calendar.timeZone(tx));
    const changed = await tx.db
      .update(programAssignment)
      .set({
        programArea: input.programArea,
        subProgramArea: input.subProgramArea,
        updatedBy: tx.actor.userId,
        updatedAt: tx.now,
        version: sql`${programAssignment.version} + 1`,
      })
      .where(
        and(
          eq(programAssignment.recordType, input.recordType),
          eq(programAssignment.recordId, input.recordId),
          eq(programAssignment.startOn, today),
          isNull(programAssignment.endOn),
          isNull(programAssignment.deletedAt),
        ),
      )
      .returning({ id: programAssignment.id });
    for (const r of changed)
      await tx.audit({
        action: 'program-assignment.program-set',
        entityType: RECORD,
        entityId: r.id,
        after: { programArea: input.programArea, subProgramArea: input.subProgramArea },
      });
    return changed.length;
  }

  async endAll(tx: Tx, input: { recordType: string; recordId: string; endReason: string }): Promise<number> {
    const today = await this.today(tx);
    const current = await this.openOn(tx, input.recordType, input.recordId);
    for (const a of current) await this.close(tx, a.id, today, input.endReason);
    return current.length;
  }

  list(actor: ActorContext, recordType: string, recordId: string) {
    return this.uow.run(actor, async (tx) => {
      const today = await this.today(tx);
      const rows = await tx.db
        .select({
          id: programAssignment.id,
          personId: programAssignment.personId,
          givenName: person.givenName,
          familyName: person.familyName,
          programArea: programAssignment.programArea,
          subProgramArea: programAssignment.subProgramArea,
          startOn: programAssignment.startOn,
          endOn: programAssignment.endOn,
          endReason: programAssignment.endReason,
          ifpsAtRisk: programAssignment.ifpsAtRisk,
          updatedBy: programAssignment.updatedBy,
        })
        .from(programAssignment)
        .innerJoin(person, eq(person.id, programAssignment.personId))
        .where(
          and(
            eq(programAssignment.recordType, recordType),
            eq(programAssignment.recordId, recordId),
            isNull(programAssignment.deletedAt),
          ),
        )
        .orderBy(asc(programAssignment.startOn));
      // Increment 234 (spec part B §B5 "UPDATED BY"): the user's name beside the id.
      const names = await this.users.names(tx, [...new Set(rows.map((r) => r.updatedBy))]);
      return rows.map((r) => ({
        ...r,
        updatedByName: names[r.updatedBy] ?? null,
        active: r.endOn === null || r.endOn > today,
      }));
    });
  }

  /** Increment 143: sub areas per program area and the collateral roles, for the person screens. */
  settings(actor: ActorContext) {
    return this.uow.run(actor, (tx) => assignmentSettings(tx, this.defs, this.codes));
  }

  add(actor: ActorContext, input: AddInput) {
    return this.uow.run(actor, async (tx) => {
      await this.codesValid(tx, input.programArea, input.subProgramArea);
      // Increment 234 (OOH-25): Out of Home comes only from an approved removal.
      await assertManualEntry(tx, this.defs, input.programArea);
      if (input.endOn && input.endOn < input.startOn) {
        const message = 'The end date cannot be before the start date.';
        throw new ValidationError(message, [{ field: 'endOn', code: 'BEFORE_START', message }]);
      }
      const open = (await this.openOn(tx, input.recordType, input.recordId)).filter(
        (a) => a.personId === input.personId,
      );
      assertOpenBeside(open, input.programArea, input.confirmOpen === true);
      const [row] = await tx.db
        .insert(programAssignment)
        .values({
          agencyId: actor.agencyId,
          personId: input.personId,
          recordType: input.recordType,
          recordId: input.recordId,
          programArea: input.programArea,
          subProgramArea: input.subProgramArea ?? null,
          startOn: input.startOn,
          endOn: input.endOn ?? null,
          ifpsAtRisk: input.ifpsAtRisk ?? false,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await tx.audit({
        action: 'program-assignment.added',
        entityType: RECORD,
        entityId: row!.id,
        after: { ...input, confirmedOpen: open.length > 0 },
      });
      return row!;
    });
  }

  end(actor: ActorContext, id: string, endOn: string, endReason: string) {
    return this.uow.run(actor, async (tx) => this.close(tx, id, endOn, endReason));
  }

  /** CJAMS MOVE: the current assignment ends today and the new program starts the same day. */
  move(actor: ActorContext, id: string, input: { programArea: string; subProgramArea?: string | undefined }) {
    return this.uow.run(actor, async (tx) => {
      await this.codesValid(tx, input.programArea, input.subProgramArea);
      await assertManualEntry(tx, this.defs, input.programArea); // increment 234
      const today = await this.today(tx);
      const from = await this.close(tx, id, today, 'moved-program');
      const [row] = await tx.db
        .insert(programAssignment)
        .values({
          agencyId: actor.agencyId,
          personId: from.personId,
          recordType: from.recordType,
          recordId: from.recordId,
          programArea: input.programArea,
          subProgramArea: input.subProgramArea ?? null,
          startOn: today,
          ifpsAtRisk: from.ifpsAtRisk,
          createdBy: actor.userId,
          updatedBy: actor.userId,
        })
        .returning();
      await tx.audit({
        action: 'program-assignment.moved',
        entityType: RECORD,
        entityId: row!.id,
        before: { programArea: from.programArea, subProgramArea: from.subProgramArea },
        after: input,
      });
      return row!;
    });
  }

  private async close(tx: Tx, id: string, endOn: string, endReason: string) {
    await assertCodes(tx, this.codes, [
      { field: 'endReason', table: 'program-end-reason', value: endReason },
    ]);
    const [row] = await tx.db
      .select()
      .from(programAssignment)
      .where(and(eq(programAssignment.id, id), isNull(programAssignment.deletedAt)));
    if (!row) throw new NotFoundError('Program assignment not found');
    // A planned end date that has not passed yet can still be replaced (increment 143).
    if (row.endOn && row.endOn <= (await this.today(tx)))
      throw new ValidationError('This program assignment has already ended.');
    if (endOn < row.startOn) {
      const message = 'The end date cannot be before the start date.';
      throw new ValidationError(message, [{ field: 'endOn', code: 'BEFORE_START', message }]);
    }
    await tx.db
      .update(programAssignment)
      .set({ endOn, endReason, updatedBy: tx.actor.userId, updatedAt: tx.now, version: row.version + 1 })
      .where(eq(programAssignment.id, id));
    await tx.audit({
      action: 'program-assignment.ended',
      entityType: RECORD,
      entityId: id,
      after: { endOn, endReason },
    });
    return row;
  }

  private async today(tx: Tx): Promise<string> {
    return calendarDateIn(tx.now, await this.calendar.timeZone(tx));
  }

  /** Assignments still open today: no end date, or a planned end date still ahead. */
  private async openOn(tx: Tx, recordType: string, recordId: string) {
    const today = await this.today(tx);
    return tx.db
      .select({
        id: programAssignment.id,
        personId: programAssignment.personId,
        programArea: programAssignment.programArea,
      })
      .from(programAssignment)
      .where(
        and(
          eq(programAssignment.recordType, recordType),
          eq(programAssignment.recordId, recordId),
          or(isNull(programAssignment.endOn), gt(programAssignment.endOn, today)),
          isNull(programAssignment.deletedAt),
        ),
      );
  }

  private async codesValid(tx: Tx, programArea: string, subProgramArea?: string) {
    await assertCodes(tx, this.codes, [
      { field: 'programArea', table: 'program-area', value: programArea },
      { field: 'subProgramArea', table: 'sub-program-area', value: subProgramArea },
    ]);
    // Increment 143 (CJAMS video 3 f0071): the sub area belongs to the area and is required there.
    await assertSubArea(tx, this.defs, programArea, subProgramArea);
  }

  /** Increment 201: the program areas of the record's open assignments, distinct (assessment gating). */
  async areasOn(tx: Tx, recordType: string, recordId: string): Promise<string[]> {
    const today = await this.today(tx);
    const rows = await tx.db
      .selectDistinct({ area: programAssignment.programArea })
      .from(programAssignment)
      .where(
        and(
          eq(programAssignment.recordType, recordType),
          eq(programAssignment.recordId, recordId),
          or(isNull(programAssignment.endOn), gt(programAssignment.endOn, today)),
          isNull(programAssignment.deletedAt),
        ),
      );
    return rows.map((r) => r.area);
  }

  /** Increment 234: the areas each person is open in on the record today. */
  async openAreasOf(tx: Tx, recordType: string, recordId: string, personIds: readonly string[]) {
    const out = new Map<string, string[]>();
    if (!personIds.length) return out;
    const wanted = new Set(personIds);
    for (const a of await this.openOn(tx, recordType, recordId)) {
      if (!wanted.has(a.personId)) continue;
      out.set(a.personId, [...(out.get(a.personId) ?? []), a.programArea]);
    }
    return out;
  }

  /** Which of the people have an open assignment on the record (CJAMS active vs inactive). */
  async activeOn(tx: Tx, recordType: string, recordId: string, personIds: readonly string[]) {
    if (!personIds.length) return new Set<string>();
    const today = await this.today(tx);
    const rows = await tx.db
      .select({ personId: programAssignment.personId })
      .from(programAssignment)
      .where(
        and(
          eq(programAssignment.recordType, recordType),
          eq(programAssignment.recordId, recordId),
          inArray(programAssignment.personId, [...personIds]),
          or(isNull(programAssignment.endOn), gt(programAssignment.endOn, today)),
          isNull(programAssignment.deletedAt),
        ),
      );
    return new Set(rows.map((r) => r.personId));
  }
}

/** Program assignments of the people on a CPS or service case (increment 88). */
@Controller('person/program-assignments')
export class ProgramAssignmentController {
  constructor(private readonly assignments: ProgramAssignmentService) {}

  @Get()
  @RequirePermission('person.person.read', 'read')
  list(@Query() q: unknown, @CurrentActor() a: ActorContext) {
    const { recordType, recordId } = parseBody(ListQuery, q);
    return this.assignments.list(a, recordType, recordId);
  }

  /** Increment 143: Program Sub Area lists per Program Area, and the roles that make a person collateral. */
  @Get('settings')
  @RequirePermission('person.person.read', 'read')
  settings(@CurrentActor() a: ActorContext) {
    return this.assignments.settings(a);
  }

  @Post()
  @RequirePermission('person.person.use', 'use')
  add(@Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.assignments.add(a, parseBody(AddBody, b));
  }

  @Post(':id/end')
  @RequirePermission('person.person.use', 'use')
  end(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    const body = parseBody(EndBody, b);
    return this.assignments.end(a, id, body.endOn, body.endReason);
  }

  @Post(':id/move')
  @RequirePermission('person.person.use', 'use')
  move(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentActor() a: ActorContext) {
    return this.assignments.move(a, id, parseBody(MoveBody, b));
  }
}
