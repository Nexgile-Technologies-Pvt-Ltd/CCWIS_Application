import { ForbiddenError } from '@ccwis/contracts';
import type { Actor } from '@ccwis/engine-workflow';
import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import {
  AFTER_HOURS_REMOVAL_APPROVAL,
  type CaseworkCheck,
  OFFICE_HOURS_TABLE,
  REMOVAL_PREREQUISITES_TABLE,
} from '../casework.api.js';
import { CaseSafety, type SafetyRecommendation } from './case-safety.js';
import type { RemovalRow } from './removal.store.js';
import { RemovalStartChecklist } from './removal-start-checklist.js';

/** Increment 226 (OOH-D-8): the check's detail names the source of the unsafe decision. */
export function unsafeDetail(d: Pick<SafetyRecommendation, 'source' | 'decidedOn'>): string {
  if (d.source === 'cps') return 'Unsafe safety decision on the CPS case';
  return d.decidedOn
    ? `Unsafe safety assessment on this case, accepted on ${d.decidedOn}`
    : 'Unsafe safety assessment on this case';
}

/** Weekday (1 = Monday … 7 = Sunday) and hour of an instant in an IANA time zone. */
const AFTER_HOURS_TABLE = 'casework.after-hours-approvals';

export function localWeekdayHour(at: Date, timeZone: string): { weekday: number; hour: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(at);
  const day = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  return { weekday: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(day) + 1, hour };
}

/**
 * Configured rules around a removal (increment 9): the unsafe-decision prerequisite (Q8-4) and
 * who may approve outside office hours (Q8-5). Both are decision tables (PR5).
 */
@Injectable()
export class RemovalRules {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    private readonly safety: CaseSafety,
    private readonly startChecklist: RemovalStartChecklist,
  ) {}

  /** Live prerequisites of a removal, enforced as workflow guards. */
  async checks(tx: Tx, removal: RemovalRow): Promise<CaseworkCheck[]> {
    // Increment 176: when the CJAMS answers are used, every circumstance is answered.
    const answered = await this.allAnswered(tx, removal);
    const recorded = removal.reasons.length > 0 && removal.circumstances.trim().length > 0 && answered;
    // Increment 226 (OOH-D-8): an unsafe decision on the CPS case, or a completed unsafe safety
    // assessment on this service case (a request-for-services case has no CPS case at all).
    const decision = await this.safety.unsafeFor(tx, removal.caseId, removal.childPersonId);
    const unsafe = decision !== null;
    const out = (await this.defs.decide(tx, REMOVAL_PREREQUISITES_TABLE, { check: 'unsafe-decision' }))
      .outputs[0];
    const blocking = out?.['blocking'] === true;
    const reason = (removal.noUnsafeReason ?? '').trim();
    const met = unsafe || (!blocking && reason.length >= 10);
    const start = await this.startChecklist.checks(tx, removal);
    return [
      {
        key: 'removal-recorded',
        label: 'Removal circumstances recorded',
        met: recorded,
        detail: recorded
          ? 'Recorded'
          : answered
            ? 'Add at least one circumstance and a description'
            : 'Answer Applies or Does not Apply for every circumstance',
      },
      ...start,
      {
        key: 'start-checklist',
        label: 'Removal Start Date Checklist complete',
        met: start.every((c) => c.met || c.advisory),
        detail: start.every((c) => c.met || c.advisory) ? 'Complete' : 'Complete the unchecked items above',
        advisory: true,
      },
      {
        key: 'unsafe-or-reason',
        label: blocking
          ? 'An unsafe safety decision for this child'
          : 'An unsafe safety decision for this child, or the reason there is none',
        met,
        detail: decision
          ? unsafeDetail(decision)
          : blocking
            ? 'Record the safety assessment first (agency rule)'
            : reason
              ? 'Reason recorded'
              : 'No unsafe safety decision: give the reason',
      },
    ];
  }

  /**
   * Outside office hours, only holders of the after-hours permission approve (Q8-5); which approvals
   * this covers is `casework.after-hours-approvals` (Q9-2).
   */
  async assertCanApproveNow(tx: Tx, actor: Actor, kind = 'casework.removal'): Promise<void> {
    if (actor.roles.includes(AFTER_HOURS_REMOVAL_APPROVAL)) return;
    const covered =
      (await this.defs.decide(tx, AFTER_HOURS_TABLE, { kind })).outputs[0]?.['applies'] === true;
    if (!covered || (await this.officeHours(tx))) return;
    throw new ForbiddenError(
      'Outside office hours, this is approved by a supervisor or director with after-hours approval permission.',
    );
  }

  /** Every current circumstance answered, when the removal uses the CJAMS answers (increment 176). */
  private async allAnswered(tx: Tx, removal: RemovalRow): Promise<boolean> {
    const answers = removal.circumstanceAnswers ?? {};
    if (Object.keys(answers).length === 0) return true;
    const keys = await this.codes.keys(tx, 'removal-reason');
    return keys.every((k) => answers[k] === 'applies' || answers[k] === 'does-not-apply');
  }

  async officeHours(tx: Tx): Promise<boolean> {
    const { weekday, hour } = localWeekdayHour(tx.now, await this.calendar.timeZone(tx));
    const out = (await this.defs.decide(tx, OFFICE_HOURS_TABLE, { weekday, hour })).outputs[0];
    return out?.['officeHours'] !== false;
  }
}
