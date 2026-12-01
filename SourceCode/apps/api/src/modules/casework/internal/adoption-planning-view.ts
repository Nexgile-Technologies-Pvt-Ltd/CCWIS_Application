import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { type AdoptionRow, currentPlacement } from './adoption-checks.js';
import { planningNotices, planningState } from './adoption-planning-steps.js';
import { mayDecide } from './permanency-plan-facts.js';
import { RemovalListeners } from './removal-listeners.js';

/**
 * Increment 281: the adoption planning stop's sub-steps for the stepper read (ADP1-35…ADP3-19): the
 * planning and the disclosure answers, each sub-step's completeness, the notices that apply (D15),
 * the applicable child assessment's status (ADP2-30, ADP3-12), the approval footer (Approval status,
 * Submitted by and on, Approved by and on; ADP3-14, ADP3-18, ADP3-19) and, for the supervisor it
 * waits for, the approval to decide on the page.
 */
@Injectable()
export class AdoptionPlanningView {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    private readonly listeners: RemovalListeners,
  ) {}

  async view(tx: Tx, row: AdoptionRow, canWork: boolean, who: { userId: string; caps: readonly string[] }) {
    const state = await planningState(
      tx,
      {
        defs: this.defs,
        responses: this.responses,
        aca: (t, caseId, child) => this.listeners.acaStatus(t, caseId, child),
      },
      row,
    );
    const placement = await currentPlacement(tx, row.caseId, row.childPersonId);
    const request = (await this.approvals.historyFor(tx, [row.caseId])).find(
      (h) => h.kind === 'casework.adoption-disclosure' && h.subjectId === row.id,
    );
    const pending = row.disclosureStatus === 'submitted' ? await this.approvals.pendingFor(tx, row.id) : null;
    const userIds = [request?.submittedBy, request?.decidedBy, state.aca?.approvedBy].filter(
      (x): x is string => Boolean(x),
    );
    const names = userIds.length ? await this.users.names(tx, [...new Set(userIds)]) : {};
    const nameOf = (id: string | null | undefined) => (id ? (names[id] ?? 'Unknown user') : null);
    const decided = request && request.status !== 'pending' && request.status !== 'cancelled';
    return {
      answers: state.answers,
      disclosure: state.disclosure,
      disclosureMissing: state.disclosureMissing,
      subSteps: state.subSteps,
      notices: await planningNotices(tx, this.defs, placement?.setting ?? null, state.subSteps),
      aca: state.aca ? { ...state.aca, approvedByName: nameOf(state.aca.approvedBy) } : null,
      approval: {
        status: row.disclosureStatus,
        submittedByName: nameOf(request?.submittedBy),
        submittedAt: request?.submittedAt ?? null,
        decidedByName: decided ? nameOf(request?.decidedBy) : null,
        decidedAt: decided ? (request?.decidedAt ?? null) : null,
        note: row.disclosureNote,
      },
      editable: canWork && !['submitted', 'approved'].includes(row.disclosureStatus),
      decision: pending && mayDecide(pending, who) ? { id: pending.id, version: pending.version } : null,
    };
  }
}
