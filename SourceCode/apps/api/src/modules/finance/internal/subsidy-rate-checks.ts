import { ValidationError } from '@ccwis/contracts';
import { subsidyAgreement, subsidyRatePeriod } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  ADOPTION_SUBSIDY_GATE,
  type AdoptionSubsidyGate,
  SERVICE_CASES,
  type ServiceCases,
} from '../../casework/casework.api.js';
import { assertCodes, CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { ageOn, PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import { FINANCE_TABLES } from '../finance.api.js';
import { localDate } from './months.js';
import { readRateCapRule, readSubsidyParameters } from './subsidy-parameters.js';
import {
  boardRateMonthlyCents,
  checkRateCap,
  effectiveAgreementEnd,
  type SubsidyProgram,
  type SubsidyRecordStatus,
  type SubsidyViolation,
  validateRatePeriod,
} from './subsidy-rates.js';

export type AgreementRow = typeof subsidyAgreement.$inferSelect;
export type RatePeriodRow = typeof subsidyRatePeriod.$inferSelect;

/** What the worker enters in "Add subsidy review/rates" (GAP3-11, ADP3-36). */
export interface RatePeriodInput {
  readonly providerRefId?: string | null | undefined;
  readonly rateType?: string | null | undefined;
  readonly transactionOn?: string | null | undefined;
  readonly beginOn: string;
  readonly endOn: string;
  readonly monthlyCents: number;
  readonly negotiatedOn?: string | null | undefined;
  readonly stateOfficeApproved?: boolean | null | undefined;
  readonly stateOfficeApprovedOn?: string | null | undefined;
  readonly specialNeeds?: boolean | null | undefined;
  readonly specialNeedsBasis?: string | null | undefined;
  readonly relationship?: string | null | undefined;
  readonly notes?: string | null | undefined;
}

/** The violations of the pure rules as one 422 with a detail per rule. */
export function refuse(violations: readonly SubsidyViolation[], field = 'period'): never {
  throw new ValidationError(
    violations.map((v) => v.message).join(' '),
    violations.map((v) => ({ field, code: v.code, message: v.message })),
  );
}

/**
 * Increment 275: the reads and checks of the rate periods (guards `period-valid` and `rate-cap`),
 * shared by the writes (subsidy-rate-periods.ts) and the view (subsidy-rate-view.ts).
 */
@Injectable()
export class SubsidyRateChecks {
  constructor(
    @Inject(SERVICE_CASES) private readonly cases: ServiceCases,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
    @Inject(ADOPTION_SUBSIDY_GATE) private readonly adoptions: AdoptionSubsidyGate,
  ) {}

  /** The child's latest agreement of the program on the case that is not denied. */
  async agreementFor(
    tx: Tx,
    caseId: string,
    childPersonId: string,
    program: SubsidyProgram,
  ): Promise<AgreementRow | null> {
    const [row] = await tx.db
      .select()
      .from(subsidyAgreement)
      .where(
        and(
          eq(subsidyAgreement.caseId, caseId),
          eq(subsidyAgreement.childPersonId, childPersonId),
          eq(subsidyAgreement.program, program),
          inArray(subsidyAgreement.status, ['incomplete', 'review', 'approved', 'ended']),
        ),
      )
      .orderBy(desc(subsidyAgreement.createdAt))
      .limit(1);
    return row ?? null;
  }

  periods(tx: Tx, agreementId: string): Promise<RatePeriodRow[]> {
    return tx.db
      .select()
      .from(subsidyRatePeriod)
      .where(eq(subsidyRatePeriod.agreementId, agreementId))
      .orderBy(asc(subsidyRatePeriod.beginOn), asc(subsidyRatePeriod.createdAt));
  }

  /**
   * Q10: the cap is the monthly board rate (`finance.board-rate`) of the child's last approved or
   * ended placement on the case, for its setting and the child's age on its last day. Null when the
   * child has no such placement or the setting is not paid by the board rate.
   */
  async cap(tx: Tx, a: AgreementRow) {
    const rule = await readRateCapRule(this.defs, tx, a.program as SubsidyProgram);
    const none = { capCents: null as number | null, rule };
    if (rule.capSource !== 'last-placement-board-rate') return none;
    const from = await this.placementRecord(tx, a);
    const last = (await this.cases.assistanceFacts(tx, from.caseId, from.childPersonId)).lastPlacement;
    if (!last) return none;
    const onDay = localDate(last.endAt ?? tx.now, await this.calendar.timeZone(tx));
    const [child] = await this.persons.summaries(tx, [from.childPersonId]);
    const age = child?.birthDate ? ageOn(child.birthDate, onDay) : 0;
    const out = (
      await this.defs.decide(tx, FINANCE_TABLES.boardRate, {
        setting: last.setting,
        age,
        serviceDate: Number(onDay.replaceAll('-', '')),
      })
    ).outputs[0];
    const daily = Number(out?.['dailyRateCents'] ?? 0);
    if (!daily) return none;
    const monthly = out?.['monthlyRateCents'];
    const params = await readSubsidyParameters(this.defs, tx);
    return {
      capCents: boardRateMonthlyCents(
        { monthlyRateCents: typeof monthly === 'number' ? monthly : null, dailyRateCents: daily },
        params,
      ),
      rule,
    };
  }

  /**
   * Increment 282 (Q10; 275 open point 1): where the child's foster care placements are. An agreement
   * moved to the adoption case by break the link belongs to the new person record, which has no
   * placements: the cap is read from the case it came from (`origin_case_id`) and the birth record.
   */
  private async placementRecord(tx: Tx, a: AgreementRow): Promise<{ caseId: string; childPersonId: string }> {
    if (!a.originCaseId) return { caseId: a.caseId, childPersonId: a.childPersonId };
    const birth = await this.adoptions.birthRecordOf(tx, a.caseId, a.childPersonId);
    return birth && birth.caseId === a.originCaseId
      ? birth
      : { caseId: a.caseId, childPersonId: a.childPersonId };
  }

  /** Validates the period and the cap; returns the columns to write. */
  async checked(tx: Tx, a: AgreementRow, id: string | null, input: RatePeriodInput) {
    const program = a.program as SubsidyProgram;
    if (!Number.isSafeInteger(input.monthlyCents) || input.monthlyCents <= 0)
      refuse([{ code: 'rate-amount-required', message: 'Enter the monthly amount.' }], 'monthlyCents');
    const params = await readSubsidyParameters(this.defs, tx);
    const periods = (await this.periods(tx, a.id)).map((p) => ({
      ...p,
      status: p.status as SubsidyRecordStatus,
    }));
    const violations = validateRatePeriod(
      { id, beginOn: input.beginOn, endOn: input.endOn },
      { agreementStartOn: a.startOn, agreementEndOn: effectiveAgreementEnd(a), periods },
      params,
    );
    if (violations.length) refuse(violations);
    const adoption = program === 'adoption';
    if (adoption && input.stateOfficeApproved && !input.stateOfficeApprovedOn)
      refuse(
        [{ code: 'state-office-date-required', message: 'Enter the state office approval date.' }],
        'stateOfficeApprovedOn',
      );
    if (adoption && input.specialNeeds && !input.specialNeedsBasis)
      refuse(
        [{ code: 'special-needs-basis-required', message: 'Choose the primary basis for special needs.' }],
        'specialNeedsBasis',
      );
    await assertCodes(tx, this.codes, [
      { field: 'rateType', table: 'subsidy-rate-type', value: input.rateType ?? null },
      {
        field: 'specialNeedsBasis',
        table: 'subsidy-special-needs-basis',
        value: adoption ? (input.specialNeedsBasis ?? null) : null,
      },
    ]);
    const payees = [a.provider1RefId, a.provider2RefId].filter((x): x is string => Boolean(x));
    const providerRefId = input.providerRefId ?? a.provider1RefId;
    if (providerRefId && !payees.includes(providerRefId))
      refuse(
        [
          {
            code: 'rate-payee',
            message: 'The payee must be one of the agreement’s guardians or adoptive parents.',
          },
        ],
        'providerRefId',
      );
    const { capCents, rule } = await this.cap(tx, a);
    const cap = checkRateCap(
      {
        monthlyCents: input.monthlyCents,
        capCents,
        stateOfficeApproved: adoption ? (input.stateOfficeApproved ?? null) : null,
        stateOfficeApprovedOn: adoption ? (input.stateOfficeApprovedOn ?? null) : null,
      },
      rule,
    );
    if (cap.violation) refuse([cap.violation], 'monthlyCents');
    return {
      providerRefId: providerRefId ?? null,
      rateType: input.rateType ?? null,
      transactionOn: input.transactionOn ?? null,
      beginOn: input.beginOn,
      endOn: input.endOn,
      monthlyCents: input.monthlyCents,
      negotiatedOn: program === 'guardianship' ? (input.negotiatedOn ?? null) : null,
      stateOfficeApproved: adoption ? (input.stateOfficeApproved ?? null) : null,
      stateOfficeApprovedOn:
        adoption && input.stateOfficeApproved ? (input.stateOfficeApprovedOn ?? null) : null,
      specialNeeds: adoption ? (input.specialNeeds ?? null) : null,
      specialNeedsBasis: adoption && input.specialNeeds ? (input.specialNeedsBasis ?? null) : null,
      relationship: adoption ? input.relationship?.trim() || null : null,
      notes: input.notes?.trim() || null,
      capCents,
      capRuleVersion: rule.tableVersion,
      rateOverride: cap.override,
    };
  }
}
