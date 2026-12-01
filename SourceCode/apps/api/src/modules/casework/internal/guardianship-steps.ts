import { InvalidTransitionError, NotFoundError } from '@ccwis/contracts';
import { guardianship, permanencyPlan } from '@ccwis/db';
import { GAP_STEP_KEYS } from '@ccwis/model';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { USER_DIRECTORY, type UserDirectory } from '../../authz/authz.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { ageOn, PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  APPROVAL_QUEUE,
  type ApprovalQueue,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import type { GapStepGuard, SubsidyAgreementFact } from '../casework.api.js';
import type { GapGuardianshipFact, GapStepGate } from './gap-step-ports.js';
import { CourtLink } from './court-link.js';
import { guardianPlacement, monthsBetween } from './guardianship-placement.js';
import { RemovalListeners } from './removal-listeners.js';
import {
  documentStepStatus,
  type GapStepKey,
  type GapStepRule,
  type GapStepStatus,
  type GapStepView,
  gapSteps,
} from './guardianship-step-order.js';

type Row = typeof guardianship.$inferSelect;
const ORDER = 'casework.gap-step-order';
const REQUIREMENTS = 'casework.guardianship-requirements';
/** The approval kinds of the steps that go to the supervisor in this release. */
const KIND_STEP: Readonly<Record<string, GapStepKey>> = {
  'casework.gap-application': 'application',
  'casework.gap-disclosure': 'disclosure',
  // Increment 274: the guardianship agreement (finance), subject = the agreement.
  'finance.subsidy-agreement': 'agreement',
};
/** Increment 274: the agreement step's status from the subsidy agreement's (finance) status. */
const AGREEMENT_STEP: Readonly<Record<string, GapStepStatus>> = {
  incomplete: 'in-progress',
  review: 'review',
  denied: 'returned',
  approved: 'approved',
  ended: 'approved',
};
const FORM_STEP: Readonly<Record<string, GapStepKey>> = {
  'casework.gap-application': 'application',
  'casework.gap-disclosure': 'disclosure',
};

/** The day a person born on `birth` turns `years` (29 February: 1 March in a common year). */
export function birthday(birth: string, years: number): string {
  const y = Number(birth.slice(0, 4)) + years;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return birth.slice(5) === '02-29' && !leap ? `${y}-03-01` : `${y}${birth.slice(4)}`;
}

/** The planning page's right rail, from the records only (the look kit's one rule). */
export interface GapRail {
  readonly child: {
    readonly name: string;
    readonly personNumber: string | null;
    readonly birthDate: string | null;
    readonly sex: string | null;
    readonly age: number | null;
    readonly turns18On: string | null;
  } | null;
  readonly planApprovedOn: string | null;
  readonly withGuardianSince: string | null;
  readonly monthsWithGuardian: number | null;
  readonly monthsRequired: number;
  readonly courtOrderOn: string | null;
  /** Increment 274: the guardianship agreement's status and dates, when there is one. */
  readonly agreement: {
    readonly id: string;
    readonly status: string;
    readonly startOn: string | null;
    readonly endOn: string | null;
    readonly agreementType: string | null;
  } | null;
  readonly pending: readonly {
    step: GapStepKey;
    label: string;
    submittedAt: string;
    assignedTo: string | null;
  }[];
  readonly activity: readonly { at: string; step: GapStepKey; event: string; by: string | null }[];
  /** Increment 269: the supervisor's decisions on this guardianship's steps, newest first. */
  readonly decisions: readonly {
    step: GapStepKey;
    label: string;
    outcome: 'approved' | 'denied';
    at: string;
    by: string | null;
    note: string | null;
  }[];
}

export interface GapStepsView {
  readonly guardianshipId: string;
  readonly caseId: string;
  readonly childPersonId: string;
  readonly status: string;
  /** Increment 276 (GAP3-18…3-20): the day the guardianship became active, else null. */
  readonly activeOn: string | null;
  readonly steps: readonly GapStepView[];
  readonly rail: GapRail;
}

/**
 * Increment 268 (GAP1-18, GAP1-27, GAP2-7): the guardianship planning steps. The status of each
 * step comes from the guardianship record, the order and the lock from `casework.gap-step-order`;
 * the steps of the subsidy model (agreement, rate, annual review, suspension) are not available
 * until increments 274-278 give them a record. The server refuses a locked step's save (PR1).
 */
@Injectable()
export class GuardianshipSteps implements GapStepGuard, GapStepGate {
  constructor(
    private readonly court: CourtLink,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(APPROVAL_QUEUE) private readonly approvals: ApprovalQueue,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(USER_DIRECTORY) private readonly users: UserDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    private readonly sources: RemovalListeners,
  ) {}

  async rules(tx: Tx): Promise<GapStepRule[]> {
    const out: GapStepRule[] = [];
    for (const key of GAP_STEP_KEYS) {
      const o = (await this.defs.decide(tx, ORDER, { step: key })).outputs[0];
      if (!o) continue;
      out.push({
        key,
        order: Number(o['order'] ?? 0),
        label: String(o['label'] ?? key),
        after: String(o['after'] ?? ''),
        needs: String(o['needs'] ?? ''),
        firstMessage: String(o['firstMessage'] ?? ''),
      });
    }
    return out;
  }

  /** Increment 274: the child's newest guardianship agreement on this case (finance), if any. */
  async agreementOf(tx: Tx, row: Row): Promise<SubsidyAgreementFact | null> {
    const facts = (await this.sources.subsidyAgreements(tx, [row.childPersonId])) ?? [];
    return facts.find((a) => a.program === 'guardianship' && a.caseId === row.caseId) ?? null;
  }

  /**
   * The status of each step from the record; increment 275: a step another module owns (the subsidy
   * rate) from its registered source (`owned`), else not yet available; increment 274: the agreement
   * step from the guardianship agreement (finance) when it is given.
   */
  status(
    row: Row,
    owned: ReadonlyMap<string, GapStepStatus> = new Map(),
    agreement?: SubsidyAgreementFact | null,
  ): (key: GapStepKey) => GapStepStatus {
    return (key) => {
      if (key === 'agreement' && agreement !== undefined)
        return agreement ? (AGREEMENT_STEP[agreement.status] ?? 'in-progress') : 'not-started';
      if (key === 'application')
        return documentStepStatus(row.applicationStatus, Boolean(row.applicationResponseId));
      if (key === 'disclosure')
        return documentStepStatus(row.disclosureStatus, Boolean(row.disclosureResponseId));
      if (key === 'closing') return row.closingCompletedOn ? 'saved' : 'not-started';
      return owned.get(key) ?? 'not-available';
    };
  }

  async steps(tx: Tx, row: Row, agreement?: SubsidyAgreementFact | null): Promise<GapStepView[]> {
    const owned = await this.sources.gapStepStatuses(tx, row);
    const a = agreement === undefined ? await this.agreementOf(tx, row) : agreement;
    return gapSteps(await this.rules(tx), this.status(row, owned, a));
  }

  /** Increment 274 (GapStepGate): the guardianship as the agreement step (finance) sees it. */
  async guardianship(tx: Tx, guardianshipId: string): Promise<GapGuardianshipFact> {
    const [row] = await tx.db.select().from(guardianship).where(eq(guardianship.id, guardianshipId));
    if (!row) throw new NotFoundError('Guardianship not found');
    return {
      id: row.id,
      caseId: row.caseId,
      childPersonId: row.childPersonId,
      status: row.status,
      guardianProviderId: row.guardianProviderId,
    };
  }

  /** Increment 274 (GapStepGate): refuses a locked step, or a guardianship no longer in planning. */
  async openStep(tx: Tx, guardianshipId: string, step: string): Promise<GapGuardianshipFact> {
    const fact = await this.guardianship(tx, guardianshipId);
    if (fact.status !== 'planning')
      throw new InvalidTransitionError('This guardianship is no longer being planned.');
    const [row] = await tx.db.select().from(guardianship).where(eq(guardianship.id, guardianshipId));
    await this.assertOpen(tx, row!, step as GapStepKey);
    return fact;
  }

  /** Refuses a change to a step that waits for an earlier one ("Complete the … first."). */
  async assertOpen(tx: Tx, row: Row, key: GapStepKey): Promise<void> {
    const step = (await this.steps(tx, row)).find((s) => s.key === key);
    if (step?.locked)
      throw new InvalidTransitionError(step.lockedReason ?? 'Complete the earlier steps first.');
  }

  /**
   * Increment 275 (`GapStepGuard`): the step order for a step another module owns (the subsidy
   * rate): the child's guardianship on the case (not withdrawn, latest first) must have the step open.
   */
  async assertStepOpen(tx: Tx, caseId: string, childPersonId: string, step: string): Promise<void> {
    const [row] = await tx.db
      .select()
      .from(guardianship)
      .where(
        and(
          eq(guardianship.caseId, caseId),
          eq(guardianship.childPersonId, childPersonId),
          inArray(guardianship.status, ['planning', 'finalised']),
        ),
      )
      .orderBy(desc(guardianship.createdAt))
      .limit(1);
    if (!row) throw new InvalidTransitionError('Start guardianship planning for this child first.');
    if (!(GAP_STEP_KEYS as readonly string[]).includes(step))
      throw new InvalidTransitionError(`Unknown guardianship step "${step}".`);
    await this.assertOpen(tx, row, step as GapStepKey);
  }

  async view(tx: Tx, row: Row): Promise<GapStepsView> {
    const agreement = await this.agreementOf(tx, row);
    const steps = await this.steps(tx, row, agreement);
    return {
      guardianshipId: row.id,
      caseId: row.caseId,
      childPersonId: row.childPersonId,
      status: row.status,
      activeOn: row.activeOn,
      steps,
      rail: await this.rail(tx, row, steps, agreement),
    };
  }

  private async rail(
    tx: Tx,
    row: Row,
    steps: readonly GapStepView[],
    agreement: SubsidyAgreementFact | null,
  ): Promise<GapRail> {
    const today = await this.calendar.today(tx);
    const label = (k: GapStepKey) => steps.find((s) => s.key === k)?.label ?? k;
    const [child] = await this.persons.summaries(tx, [row.childPersonId]);
    const months = Number(
      (await this.defs.decide(tx, REQUIREMENTS, { requirement: 'months-with-relative' })).outputs[0]?.[
        'value'
      ] ?? 0,
    );
    // Increment 270: the guardian's placement, current or ended by the exit before the closing checklist.
    const placement = await guardianPlacement(tx, row);
    const since = placement?.startAt ?? null;
    const order = (await this.court.ordersForChild(tx, row.caseId, row.childPersonId)).find(
      (o) => o.type === 'guardianship-granted',
    );
    const history = await this.approvals.historyFor(tx, [row.caseId]);
    const [plan] = await tx.db
      .select({ id: permanencyPlan.id })
      .from(permanencyPlan)
      .where(
        and(
          eq(permanencyPlan.caseId, row.caseId),
          eq(permanencyPlan.childPersonId, row.childPersonId),
          eq(permanencyPlan.status, 'approved'),
        ),
      );
    const planApproval = plan
      ? history.find(
          (h) => h.kind === 'casework.permanency-plan' && h.subjectId === plan.id && h.status === 'approved',
        )
      : undefined;
    const subjects = new Set([row.id, ...(agreement ? [agreement.id] : [])]);
    const mine = history.filter((h) => subjects.has(h.subjectId ?? '') && KIND_STEP[h.kind]);
    const saves = (await this.responses.list(tx, 'casework.guardianship', row.id)).filter(
      (s) => FORM_STEP[s.formKey],
    );
    const names = await this.users.names(tx, [
      ...new Set(
        [
          ...mine.flatMap((h) => [h.submittedBy, h.decidedBy, h.assignedTo]),
          ...saves.map((s) => s.completedBy),
        ].filter((x): x is string => Boolean(x)),
      ),
    ]);
    const who = (id: string | null) => (id ? (names[id] ?? 'Unknown user') : null);
    const activity = [
      ...saves.map((s) => ({
        at: s.completedAt,
        step: FORM_STEP[s.formKey]!,
        event: `${label(FORM_STEP[s.formKey]!)} saved`,
        by: who(s.completedBy),
      })),
      ...mine.flatMap((h) => {
        const step = KIND_STEP[h.kind]!;
        const decided =
          h.decidedAt && (h.status === 'approved' || h.status === 'returned')
            ? [
                {
                  at: h.decidedAt,
                  step,
                  event: `${label(step)} ${h.status === 'approved' ? 'approved' : 'returned'}`,
                  by: who(h.decidedBy),
                },
              ]
            : [];
        return [
          { at: h.submittedAt, step, event: `${label(step)} sent for approval`, by: who(h.submittedBy) },
          ...decided,
        ];
      }),
      ...(row.closingCompletedOn
        ? [
            {
              at: row.closingCompletedOn,
              step: 'closing' as const,
              event: `${label('closing')} saved`,
              by: null,
            },
          ]
        : []),
    ]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 6);
    const birth = child?.birthDate ?? null;
    return {
      child: child
        ? {
            name: [child.givenName, child.familyName].filter(Boolean).join(' '),
            personNumber: child.personNumber ?? null,
            birthDate: birth,
            sex: child.sex,
            age: birth ? ageOn(birth, today) : null,
            turns18On: birth ? birthday(birth, 18) : null,
          }
        : null,
      planApprovedOn: planApproval?.decidedAt?.slice(0, 10) ?? null,
      withGuardianSince: since ? since.toISOString().slice(0, 10) : null,
      monthsWithGuardian: placement ? monthsBetween(placement.startAt, placement.endAt ?? tx.now) : null,
      monthsRequired: months,
      courtOrderOn: order?.orderedOn ?? null,
      agreement: agreement
        ? {
            id: agreement.id,
            status: agreement.status,
            startOn: agreement.startOn,
            endOn: agreement.endOn,
            agreementType: agreement.agreementType,
          }
        : null,
      pending: mine
        .filter((h) => h.status === 'pending')
        .map((h) => ({
          step: KIND_STEP[h.kind]!,
          label: `Guardianship ${label(KIND_STEP[h.kind]!).toLowerCase()} review`,
          submittedAt: h.submittedAt,
          assignedTo: who(h.assignedTo),
        })),
      activity,
      decisions: mine
        .filter((h) => h.decidedAt && (h.status === 'approved' || h.status === 'returned'))
        .sort((a, b) => b.decidedAt!.localeCompare(a.decidedAt!))
        .slice(0, 6)
        .map((h) => ({
          step: KIND_STEP[h.kind]!,
          label: label(KIND_STEP[h.kind]!),
          outcome: h.status === 'approved' ? ('approved' as const) : ('denied' as const),
          at: h.decidedAt!,
          by: who(h.decidedBy),
          note: h.note,
        })),
    };
  }
}
