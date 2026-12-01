import { ValidationError } from '@ccwis/contracts';
import { investigationParticipant } from '@ccwis/db';
import { Controller, Inject, Injectable, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import type { ActorContext, Tx } from '../../../infrastructure/unit-of-work.js';
import {
  capabilitiesOf,
  RequirePermission,
  USER_DIRECTORY,
  type UserDirectory,
} from '../../authz/authz.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { CurrentActor, CurrentPrincipal, type Principal } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { SERVICE_CASES, type ServiceCases } from '../../casework/casework.api.js';
import { INVESTIGATION_RECORD } from '../investigation.api.js';
import { InvestigationService } from './investigation.service.js';
import { type InvestigationRow, participants } from './investigation.store.js';

/** CJAMS completion checklist: "All persons are confirmed" (when the agency requires it). */
export async function personsConfirmedCheck(tx: Tx, defs: DefinitionReader, row: InvestigationRow) {
  const required =
    (await defs.decide(tx, 'investigation.completion-settings', { setting: 'persons-confirmed' }))
      .outputs[0]?.['value'] !== false;
  const people = await participants(tx, row.id);
  const confirmed = people.filter((p) => p.confirmedAt).length;
  return {
    key: 'persons-confirmed',
    label: 'Everyone on the case is confirmed',
    met: !required || confirmed === people.length,
    detail: required ? `${confirmed} of ${people.length} confirmed` : 'Not required',
  };
}

/**
 * Completion choices (increment 90; CJAMS Status/Disposition pop-up): the recommendation, which may
 * need a connected service case (cps.recommendation-effect: "Recommend for transfer"), and the
 * supervisor the request goes to (one who approves CPS cases, not the worker).
 */
@Injectable()
export class CompletionChoices {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(SERVICE_CASES) private readonly serviceCases: ServiceCases,
  ) {}

  async check(
    tx: Tx,
    row: InvestigationRow,
    actorId: string,
    input: {
      recommendation?: string | undefined;
      status?: string | undefined;
      supervisorId?: string | undefined;
    },
  ): Promise<void> {
    // Increment 153 (CJAMS CPS-IR "Status *", "Disposition *"): required where the pathway says so.
    const missing = [];
    for (const [field, value, message] of [
      ['status', input.status, 'Select the Status.'],
      ['disposition', input.recommendation, 'Select the Disposition.'],
    ] as const) {
      const out = (
        await this.defs
          .decide(tx, 'investigation.completion-required', { pathway: row.pathway, field })
          .catch(() => ({ outputs: [] as Record<string, unknown>[] }))
      ).outputs[0];
      if (out?.['required'] === true && !value)
        missing.push({
          field: field === 'disposition' ? 'recommendation' : field,
          code: 'REQUIRED',
          message,
        });
    }
    if (missing.length) throw new ValidationError(missing.map((m) => m.message).join(' '), missing);
    if (input.status)
      await assertCodes(tx, this.codes, [
        { field: 'status', table: 'cps-completion-status', value: input.status },
      ]);
    if (input.recommendation) {
      await assertCodes(tx, this.codes, [
        { field: 'recommendation', table: 'cps-recommendation', value: input.recommendation },
      ]);
      const effect = (
        await this.defs.decide(tx, 'cps.recommendation-effect', { recommendation: input.recommendation })
      ).outputs[0];
      if (
        effect?.['requiresServiceCase'] === true &&
        !(await this.serviceCases.forReport(tx, row.reportId))
      ) {
        const message = 'Connect the case to a service case first (Supervisor requests, service connection).';
        throw new ValidationError(message, [{ field: 'recommendation', code: 'NO_SERVICE_CASE', message }]);
      }
    }
    if (input.supervisorId) {
      const approvers = await this.users.withCapability(tx, 'investigation.case.approve');
      if (input.supervisorId === actorId || !approvers.some((u) => u.id === input.supervisorId)) {
        const message = 'Choose a supervisor who approves CPS cases.';
        throw new ValidationError(message, [{ field: 'supervisorId', code: 'INVALID', message }]);
      }
    }
  }
}

/** Confirming the people on a CPS case (CJAMS "Confirmed"): the worker has verified who they are. */
@Injectable()
export class CasePersonsService {
  constructor(private readonly cases: InvestigationService) {}

  confirm(actor: ActorContext, id: string, personId: string, caps: readonly string[]) {
    return this.cases.work(actor, id, caps, async (tx, row) => {
      const [p] = await tx.db
        .select()
        .from(investigationParticipant)
        .where(
          and(
            eq(investigationParticipant.investigationId, id),
            eq(investigationParticipant.personId, personId),
            isNull(investigationParticipant.deletedAt),
          ),
        );
      if (!p) throw new ValidationError('That person is not on this case.');
      if (p.confirmedAt) return;
      await tx.db
        .update(investigationParticipant)
        .set({ confirmedAt: tx.now, confirmedBy: actor.userId, updatedBy: actor.userId, updatedAt: tx.now })
        .where(eq(investigationParticipant.id, p.id));
      await tx.audit({
        action: 'investigation.person-confirmed',
        entityType: INVESTIGATION_RECORD,
        entityId: row.id,
        after: { personId },
      });
    });
  }
}

@Controller('investigation/cases')
export class CasePersonsController {
  constructor(private readonly persons: CasePersonsService) {}

  @Post(':id/participants/:personId/confirm')
  @RequirePermission('investigation.case.use', 'use')
  confirm(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('personId', ParseUUIDPipe) personId: string,
    @CurrentActor() a: ActorContext,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.persons.confirm(a, id, personId, capabilitiesOf(p.permissions));
  }
}
