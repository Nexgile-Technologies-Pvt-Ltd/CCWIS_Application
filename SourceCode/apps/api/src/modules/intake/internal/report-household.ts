import { assertVersion } from '../../../common/zod-body.js';
import { NotFoundError, ValidationError } from '@ccwis/contracts';
import { reportParticipant } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { allegationsOf, loadReport, participantsOf, saveReport } from './report.store.js';
import { assertReportEditable } from './report-editable.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { APPROVAL_QUEUE, type ApprovalQueue } from '../../workflow/workflow.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';

const RECORD_TYPE = 'intake.report';

/** Increment 87 (CJAMS intake): the report's head of household. */
@Injectable()
export class ReportHouseholdService {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
  ) {}

  /** Increment 87: one head of household per report (null clears it). */
  setHeadOfHousehold(actor: ActorContext, id: string, participantId: string | null, expectedVersion: number) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadReport(tx, id);
      assertVersion(row.version, expectedVersion, 'report'); // increment 142 (F4 phase 2)
      await assertReportEditable(tx, row, this.approvals, this.users);
      const participants = await participantsOf(tx, id);
      if (participantId && !participants.some((p) => p.id === participantId)) {
        const message = 'Choose a person on this report.';
        throw new ValidationError(message, [{ field: 'participantId', code: 'INVALID', message }]);
      }
      await tx.db
        .update(reportParticipant)
        .set({ headOfHousehold: false, updatedBy: actor.userId, updatedAt: tx.now })
        .where(and(eq(reportParticipant.reportId, id), eq(reportParticipant.headOfHousehold, true)));
      if (participantId)
        await tx.db
          .update(reportParticipant)
          .set({ headOfHousehold: true, updatedBy: actor.userId, updatedAt: tx.now })
          .where(eq(reportParticipant.id, participantId));
      const updated = await saveReport(tx, row, {});
      await tx.audit({
        action: 'report.head-of-household',
        entityType: RECORD_TYPE,
        entityId: id,
        after: { participantId },
      });
      return updated;
    });
  }

  /** Increment 143 (CJAMS EDIT PERSON INVOLVED, "Person Role*"): in the household or other. */
  setPersonRole(
    actor: ActorContext,
    id: string,
    participantId: string,
    personRole: string,
    expectedVersion: number,
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadReport(tx, id);
      assertVersion(row.version, expectedVersion, 'report');
      await assertReportEditable(tx, row, this.approvals, this.users);
      await assertCodes(tx, this.codes, [{ field: 'personRole', table: 'person-role', value: personRole }]);
      const participant = (await participantsOf(tx, id)).find((p) => p.id === participantId);
      if (!participant) throw new NotFoundError('Person not found on this report');
      await tx.db
        .update(reportParticipant)
        .set({ personRole, updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(reportParticipant.id, participantId));
      const updated = await saveReport(tx, row, {});
      await tx.audit({
        action: 'report.person-role',
        entityType: RECORD_TYPE,
        entityId: id,
        before: { participantId, personRole: participant.personRole },
        after: { participantId, personRole },
      });
      return updated;
    });
  }

  /**
   * CPS-005 (client defects 2026-11): a person on the report can hold several roles (alleged victim
   * and child, alleged maltreator and parent, ...); the worker changes them after adding the person.
   * A role an allegation still depends on (the allegation's alleged victim or alleged maltreator)
   * cannot be taken away until that allegation is removed.
   */
  setRoles(actor: ActorContext, id: string, participantId: string, roles: string[], expectedVersion: number) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadReport(tx, id);
      assertVersion(row.version, expectedVersion, 'report');
      await assertReportEditable(tx, row, this.approvals, this.users);
      await assertCodes(tx, this.codes, [{ field: 'roles', table: 'participant-role', value: roles }]);
      const participant = (await participantsOf(tx, id)).find((p) => p.id === participantId);
      if (!participant) throw new NotFoundError('Person not found on this report');
      const allegations = await allegationsOf(tx, id);
      const needed = (role: string, on: 'victimParticipantId' | 'maltreatorParticipantId') =>
        !roles.includes(role) && allegations.some((a) => a[on] === participantId);
      if (
        needed('alleged-victim', 'victimParticipantId') ||
        needed('alleged-maltreator', 'maltreatorParticipantId')
      ) {
        const message =
          'An allegation names this person in that role. Remove the allegation first, then change the role.';
        throw new ValidationError(message, [{ field: 'roles', code: 'INVALID', message }]);
      }
      const unique = [...new Set(roles)];
      await tx.db
        .update(reportParticipant)
        .set({ roles: unique, updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(reportParticipant.id, participantId));
      const updated = await saveReport(tx, row, {});
      await tx.audit({
        action: 'report.participant-roles',
        entityType: RECORD_TYPE,
        entityId: id,
        before: { participantId, roles: participant.roles },
        after: { participantId, roles: unique },
      });
      return updated;
    });
  }

  /** The person joins the report (moved here from ReportService in increment 143). */
  addParticipant(
    actor: ActorContext,
    id: string,
    input: {
      personId: string;
      roles: string[];
      /** Increment 143 (CJAMS "Person Role*", required): in-household or other. */
      personRole: string;
      relationshipToVictim?: string | undefined;
    },
  ) {
    return this.uow.run(actor, async (tx) => {
      const row = await loadReport(tx, id);
      await assertReportEditable(tx, row, this.approvals, this.users);
      await assertCodes(tx, this.codes, [
        { field: 'roles', table: 'participant-role', value: input.roles },
        { field: 'personRole', table: 'person-role', value: input.personRole },
        { field: 'relationshipToVictim', table: 'relationship-type', value: input.relationshipToVictim },
      ]);
      const existing = (await participantsOf(tx, id)).find((p) => p.personId === input.personId);
      if (existing)
        throw new ValidationError('This person is already on the report; change their roles instead.');
      await tx.db.insert(reportParticipant).values({
        agencyId: actor.agencyId,
        reportId: id,
        personId: input.personId,
        roles: input.roles,
        personRole: input.personRole,
        relationshipToVictim: input.relationshipToVictim ?? null,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      });
      await saveReport(tx, row, {});
      await tx.audit({
        action: 'report.participant-added',
        entityType: RECORD_TYPE,
        entityId: id,
        after: input,
      });
    });
  }
}
