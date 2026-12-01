import type { courtOrder } from '@ccwis/db';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { addBusinessDays } from '../../../common/business-days.js';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  adoptionMatchingTimerKey,
  PERMANENCY_GOAL_TABLE,
  REMOVAL_LISTENER_BINDING,
  type RemovalFacts,
  type RemovalListenerBinding,
  SERVICE_CASE_RECORD,
  SERVICE_CASES,
  type ServiceCaseContext,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { agencyHolidays, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import {
  addHours,
  DEFINITION_READER,
  type DefinitionReader,
  TIMERS,
  type Timers,
} from '../../workflow/workflow.api.js';
import { COURT_TIMERS_TABLE } from '../court.api.js';

type OrderRow = typeof courtOrder.$inferSelect;

/** Increment 189 (OOH-55): the petition that answers a removal, and the orders that end shelter care. */
const DEPENDENCY_PETITION = 'cina';
const ENDS_SHELTER_CARE = new Set(['cina-finding', 'disposition', 'return-home', 'dismissed']);

/**
 * Court timeframes (model2.json `court` timers; the reference had none in code, pass08 §1):
 * adjudication after the shelter hearing, a permanency hearing every six months, the reasonable
 * efforts to finalise the permanency plan finding every twelve months (IV-E), and a QRTP move after
 * the court disapproves the placement, and a guardianship review hearing every year after the order
 * of custody and guardianship (increment 44). Durations and labels come from `court.timer-durations`.
 * Increment 189: the dependency petition the next court day after a court-ordered removal, the
 * 30-day limit of a shelter care order (OOH-55), and the adoption matching review 15 working days
 * after an order changes the plan to adoption (ADP-6); `workingDays` counts the agency's calendar.
 */
@Injectable()
export class CourtTimers implements OnModuleInit {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TIMERS) private readonly timers: Timers,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(REMOVAL_LISTENER_BINDING) private readonly removals: RemovalListenerBinding,
  ) {}

  onModuleInit(): void {
    this.removals.addRemovalListener({ removalApproved: (tx, facts) => this.removed(tx, facts) });
  }

  /** A removal that is not a voluntary placement needs the dependency petition (FD 15 ¶23). */
  private async removed(tx: Tx, facts: RemovalFacts): Promise<void> {
    if (facts.manner === 'voluntary') return;
    const ctx = await this.cases.context(tx, facts.caseId);
    await this.restart(tx, ctx, facts.childPersonId, 'cina-petition-due', facts.removedAt);
  }

  async petitionFiled(tx: Tx, ctx: ServiceCaseContext, childId: string, type: string): Promise<void> {
    if (type === DEPENDENCY_PETITION) await this.satisfy(tx, ctx, childId, 'cina-petition-due');
  }

  async hearingHeld(
    tx: Tx,
    ctx: ServiceCaseContext,
    childId: string,
    type: string,
    heldAt: Date,
  ): Promise<void> {
    if (type === 'shelter') {
      await this.restart(tx, ctx, childId, 'adjudication-due', heldAt);
      await this.restart(tx, ctx, childId, 'shelter-care-ends', heldAt);
    }
    if (type === 'adjudicatory') {
      await this.satisfy(tx, ctx, childId, 'adjudication-due');
      await this.satisfy(tx, ctx, childId, 'shelter-care-ends');
    }
    if (type === 'disposition' || type === 'permanency')
      await this.restart(tx, ctx, childId, 'permanency-hearing-due', heldAt);
    // Increment 44 (FD 06): each guardianship review hearing starts the next year's.
    if (type === 'guardianship-review')
      await this.restart(tx, ctx, childId, 'guardianship-review-due', heldAt);
  }

  async orderRecorded(tx: Tx, ctx: ServiceCaseContext, childId: string, order: OrderRow): Promise<void> {
    const on = new Date(`${order.orderedOn}T12:00:00Z`);
    if (order.reasonableEffortsPermanency === true) await this.restart(tx, ctx, childId, 'refpp-due', on);
    if (order.qrtpDecision === 'disapproved') await this.restart(tx, ctx, childId, 'qrtp-move', on);
    if (order.qrtpDecision === 'approved') await this.satisfy(tx, ctx, childId, 'qrtp-move');
    if (ENDS_SHELTER_CARE.has(order.type)) await this.satisfy(tx, ctx, childId, 'shelter-care-ends');
    // Increment 44: the order of custody and guardianship starts the yearly review hearing; the
    // child is leaving care, so the permanency hearing timeframe stops.
    if (order.type === 'guardianship-granted') {
      await this.satisfy(tx, ctx, childId, 'permanency-hearing-due');
      await this.restart(tx, ctx, childId, 'guardianship-review-due', on);
    }
    // Increment 189 (ADP-6): the court changes the plan to an adoption goal.
    const goal = order.permanencyGoal;
    if (
      goal &&
      (await this.defs.decide(tx, PERMANENCY_GOAL_TABLE, { goal })).outputs[0]?.['family'] === 'adoption'
    )
      await this.restart(tx, ctx, childId, 'adoption-matching-review', on, adoptionMatchingTimerKey(childId));
  }

  private async restart(
    tx: Tx,
    ctx: ServiceCaseContext,
    childId: string,
    timer: string,
    from: Date,
    timerKey = key(timer, childId),
  ) {
    await this.timers.satisfy(tx, ctx.id, timerKey);
    const out = (await this.defs.decide(tx, COURT_TIMERS_TABLE, { timer })).outputs[0];
    const hours = Number(out?.['hours'] ?? 0);
    const workingDays = Number(out?.['workingDays'] ?? 0);
    if (!hours && !workingDays) return;
    const dueAt = workingDays
      ? addBusinessDays(
          from,
          workingDays,
          await this.calendar.timeZone(tx),
          await agencyHolidays(tx, this.codes),
        )
      : addHours(from, hours);
    const [child] = await this.persons.summaries(tx, [childId]);
    const name = child ? `${child.givenName} ${child.familyName}` : 'child';
    await this.timers.start(tx, {
      recordType: SERVICE_CASE_RECORD,
      recordId: ctx.id,
      key: timerKey,
      label: `${String(out?.['label'] ?? timer)} · ${name} · ${ctx.caseNumber}`,
      dueAt,
      ownerUserId: ctx.familyWorkerId ?? ctx.supervisorId,
      ruleRef: `${COURT_TIMERS_TABLE}#${timer}`,
    });
  }

  private satisfy(tx: Tx, ctx: ServiceCaseContext, childId: string, timer: string) {
    return this.timers.satisfy(tx, ctx.id, key(timer, childId));
  }
}

const key = (timer: string, childId: string) => `${timer}:${childId}`;
