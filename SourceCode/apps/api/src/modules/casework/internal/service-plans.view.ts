import { removalEpisode } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { isoDateIn } from '../../../common/assessment-pdf/pdf-format.js';
import type { ActorContext, Tx } from '../../../infrastructure/unit-of-work.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import type { PersonSummary } from '../../person/person.api.js';
import { ageReason } from './plan-candidacy-rules.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { items, members, type ServiceCaseRow, type ServicePlanRow } from './casework.store.js';
import { addMonths, OOH_REQUIREMENTS_TABLE } from './ooh-requirements.js';
import { mayDecide } from './permanency-plan-facts.js';
import { planSignaturesOf, supervisorMaySign } from './plan-signatures.js';
import { planVersionsOf } from './plan-view.js';
import { candidaciesOf } from './service-plan-rules.js';
import { ServicePlanService } from './service-plan.service.js';
import {
  documentsOf,
  groupSeries,
  isClosedPlan,
  planProgress,
  seriesKey,
  versionsOfSeries,
} from './service-plans-facts.js';

/** Removals that hold a child in out-of-home care now. */
const IN_CARE = ['in-care', 'exit-requested'];

/**
 * Increment 236 (out-of-home spec part B, B12): the read model of a case's service plans — the plans
 * grid (one row per plan), the plan block of one plan's latest version (the plan card, candidacy,
 * goals, objectives and actions) and that plan's versions grid. The case page shows the latest plan;
 * SELECT PLAN reads another one (`GET casework/plans/:id/view`).
 */
@Injectable()
export class ServicePlansView {
  constructor(
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    private readonly plansService: ServicePlanService,
  ) {}

  /** The plans grid: SERVICE PLAN, EFFECTIVE DATE, END DATE, SUPERVISOR APPROVAL DATE, its progress. */
  async plansGrid(tx: Tx, versions: readonly ServicePlanRow[]) {
    const today = await this.calendar.today(tx);
    return Promise.all(
      groupSeries(versions).map(async (group) => {
        const latest = group[0]!;
        const approved = group.find((v) => v.status === 'approved');
        return {
          seriesId: seriesKey(latest),
          currentVersionId: latest.id,
          versionNo: latest.versionNo,
          status: latest.status,
          name: latest.name,
          startOn: latest.startOn,
          endOn: latest.endOn,
          approvedOn: approved?.decidedAt?.toISOString() ?? null,
          versions: group.length,
          closed: isClosedPlan(group, today),
          progress: planProgress(await items(tx, latest.id)),
        };
      }),
    );
  }

  /** The plan block of one version (the case view's `plan`), with what 236 adds. */
  async block(
    tx: Tx,
    row: ServiceCaseRow,
    current: ServicePlanRow,
    versions: readonly ServicePlanRow[],
    names: Readonly<Record<string, string>>,
    actor: ActorContext,
    caps: readonly string[],
    people: readonly PersonSummary[],
  ) {
    const response = current.candidacyResponseId
      ? (await this.responses.get(tx, current.candidacyResponseId)).answers
      : null;
    const list = await items(tx, current.id);
    const series = versionsOfSeries(versions, seriesKey(current));
    return {
      id: current.id,
      version: current.version, // Increment 132: sent back as If-Match.
      versionNo: current.versionNo,
      status: current.status,
      decisionNote: current.decisionNote,
      decidedBy: current.decidedBy ? (names[current.decidedBy] ?? '') : null,
      // Increment 92 (CJAMS plan grid and candidacy).
      name: current.name,
      startOn: current.startOn,
      endOn: current.endOn,
      approvedOn: current.status === 'approved' ? (current.decidedAt?.toISOString() ?? null) : null,
      candidacies: await candidaciesOf(tx, current.id),
      signatures: await planSignaturesOf(tx, current.id),
      // Increment 151 (CJAMS versions): persons benefiting, created (SPLAN name), supervisor signing.
      beneficiaryPersonIds: current.beneficiaryPersonIds,
      createdAt: current.createdAt.toISOString(),
      supervisorMaySign: await supervisorMaySign(tx, this.approvals, row, current, actor.userId, caps),
      items: list,
      candidacy: response,
      checks: await this.plansService.submitChecks(tx, current),
      // Increment 236 (B12).
      seriesId: seriesKey(current),
      restricted: current.restricted,
      progress: planProgress(list),
      ageReasons: await this.ageReasons(tx, current, people),
      reviewDueOn: await this.reviewDueOn(tx, series),
    };
  }

  /** The versions grid of one plan, with the documents, Restricted and the supervisor's decision. */
  async versionsGrid(
    tx: Tx,
    row: ServiceCaseRow,
    series: readonly ServicePlanRow[],
    names: Readonly<Record<string, string>>,
    actor: ActorContext,
    caps: readonly string[],
  ) {
    const documents = await this.documents(tx, row.id);
    const base = await planVersionsOf(tx, series, names);
    return Promise.all(
      base.map(async (v, i) => {
        const plan = series[i]!;
        const pending = plan.status === 'submitted' ? await this.approvals.pendingFor(tx, plan.id) : null;
        return {
          ...v,
          seriesId: seriesKey(plan),
          restricted: plan.restricted,
          documents,
          approval:
            pending && mayDecide(pending, { userId: actor.userId, caps })
              ? { id: pending.id, version: pending.version }
              : null,
        };
      }),
    );
  }

  /** The documents a version offers: the In-Home one, and the Out-of-Home one with a child in care. */
  async documents(tx: Tx, caseId: string) {
    const inCare = await tx.db
      .select({ id: removalEpisode.id })
      .from(removalEpisode)
      .where(and(eq(removalEpisode.caseId, caseId), inArray(removalEpisode.status, IN_CARE)))
      .limit(1);
    const rule = (
      await this.defs.decide(tx, 'casework.service-plan-documents', { outOfHome: inCare.length > 0 })
    ).outputs[0];
    return documentsOf(rule?.['documents']);
  }

  /**
   * B12 "Youth Not Eligibility based on Age": the reason casework.candidacy-age-reason gives each
   * child on the case, from the child's age on the plan start (or today).
   */
  async ageReasons(tx: Tx, plan: ServicePlanRow, people: readonly PersonSummary[]) {
    const on = plan.startOn ?? (await this.calendar.today(tx));
    const children = (await members(tx, plan.caseId)).filter((m) => m.roles.includes('child'));
    const out: Record<string, string> = {};
    for (const c of children) {
      const reason = await ageReason(tx, this.defs, people.find((p) => p.id === c.personId)?.birthDate, on);
      if (reason) out[c.personId] = reason;
    }
    return out;
  }

  /**
   * The next 6-monthly review (B12): the latest approval of the plan plus the recurrence of the
   * `service-plan-review` row of casework.ooh-requirements (the same table as the right rail).
   */
  async reviewDueOn(tx: Tx, series: readonly ServicePlanRow[]): Promise<string | null> {
    const approved = series.find((v) => v.status === 'approved' && v.decidedAt);
    if (!approved?.decidedAt) return null;
    const rows = (await this.defs.decide(tx, OOH_REQUIREMENTS_TABLE, { phase: 'ongoing' })).outputs;
    const months = Number(rows.find((r) => r['item'] === 'service-plan-review')?.['recurrenceMonths'] ?? 0);
    if (!months) return null;
    const timeZone = await this.calendar.timeZone(tx);
    return addMonths(isoDateIn(approved.decidedAt, timeZone), months);
  }
}
