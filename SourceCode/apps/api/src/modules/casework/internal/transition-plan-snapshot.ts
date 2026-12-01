import { permanencyPlan } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import {
  ageOn,
  PERSON_DIRECTORY,
  PERSON_HEALTH,
  PERSON_PREFILL,
  PERSON_SENSITIVE_READ,
  type PersonDirectory,
  type PersonHealthReader,
  type PersonPrefillReader,
} from '../../person/person.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import {
  healthTypes,
  type HealthLine,
  parseFieldRows,
  resolveField,
  type TransitionPlanField,
  type TransitionPlanFieldRow,
} from './transition-plan-sources.js';

export const TRANSITION_PLAN_FORM = 'casework.transition-plan';
export const TRANSITION_PLAN_FIELDS_TABLE = 'casework.transition-plan-fields';
export const TRANSITION_PLAN_MENU_TABLE = 'casework.transition-plan-menu';
export const TRANSITION_PLAN_PERMANENCY_TABLE = 'casework.transition-plan-permanency';
const HEALTH_PURPOSE = 'youth-transition-plan';

/** The automatic fields of a version as stored (`casework.transition_plan.snapshot`). */
export interface TransitionPlanSnapshot {
  readonly takenOn: string;
  readonly age: number | null;
  readonly sections: Readonly<Record<string, readonly TransitionPlanField[]>>;
}

/** One page of the left domain menu (`casework.transition-plan-menu` and the form's section). */
export interface TransitionPlanMenuItem {
  readonly section: string;
  readonly label: string;
  /** The heading it sits under; empty for none. */
  readonly group: string;
  readonly icon: string;
  readonly savedMessage: string;
}

/**
 * Increment 240 (OOH-48): reads the youth transition plan's automatic fields from the record: the
 * youth's person record (name, age, date of birth, gender, current school), the version's own range,
 * the youth's current health records (only with the sensitive read, audited) and the current
 * permanency plan. The rows of `casework.transition-plan-fields` say which field reads what.
 */
@Injectable()
export class TransitionPlanSnapshots {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(PERSON_PREFILL) private readonly prefill: PersonPrefillReader,
    @Inject(PERSON_HEALTH) private readonly health: PersonHealthReader,
  ) {}

  /** The left domain menu, in order, with each page's label and icon from the form. */
  async menu(tx: Tx): Promise<TransitionPlanMenuItem[]> {
    const form = (await this.defs.form(tx, TRANSITION_PLAN_FORM)).definition;
    const decided = await this.defs.decide(tx, TRANSITION_PLAN_MENU_TABLE, { plan: 'transition-plan' });
    return decided.outputs
      .slice()
      .sort((a, b) => Number(a['order'] ?? 0) - Number(b['order'] ?? 0))
      .flatMap((o) => {
        const s = form.sections.find((x) => x.key === String(o['section']));
        return s
          ? [
              {
                section: s.key,
                label: s.label,
                group: String(o['group'] ?? ''),
                icon: s.icon ?? 'list',
                savedMessage: String(o['savedMessage'] ?? 'Details entered successfully'),
              },
            ]
          : [];
      });
  }

  /** Every automatic field row, by section. */
  async rows(tx: Tx): Promise<Record<string, TransitionPlanFieldRow[]>> {
    const form = (await this.defs.form(tx, TRANSITION_PLAN_FORM)).definition;
    const out: Record<string, TransitionPlanFieldRow[]> = {};
    for (const s of form.sections) {
      const decided = await this.defs.decide(tx, TRANSITION_PLAN_FIELDS_TABLE, { section: s.key });
      const rows = parseFieldRows(s.key, decided.outputs).filter((r) =>
        s.fields.some((f) => f.key === r.field),
      );
      if (rows.length) out[s.key] = rows;
    }
    return out;
  }

  async take(
    tx: Tx,
    input: { caseId: string; youthPersonId: string; today: string; timeFrame: string },
    permissions: ReadonlySet<string>,
  ): Promise<TransitionPlanSnapshot> {
    const rows = await this.rows(tx);
    const all = Object.values(rows).flat();
    const [youth] = await this.persons.summaries(tx, [input.youthPersonId]);
    const [pre] = await this.prefill.prefill(tx, [input.youthPersonId], {
      health: false,
      confidentialAddress: false,
    });
    const types = healthTypes(all);
    const mayReadHealth = permissions.has(PERSON_SENSITIVE_READ);
    let health: Record<string, HealthLine[]> | null = null;
    if (mayReadHealth) {
      health = {};
      for (const r of types.length
        ? await this.health.current(tx, input.youthPersonId, types, HEALTH_PURPOSE)
        : [])
        (health[r.type] ??= []).push(r);
    }
    const age = youth?.birthDate ? ageOn(youth.birthDate, input.today) : null;
    const ctx = {
      name: youth ? `${youth.givenName} ${youth.familyName}` : null,
      age,
      birthDate: youth?.birthDate ?? null,
      gender: youth?.sex ? ((await this.codes.labelOf(tx, 'sex', youth.sex)) ?? youth.sex) : null,
      school: pre?.school?.name ?? null,
      timeFrame: input.timeFrame,
      health,
      healthPermission: PERSON_SENSITIVE_READ,
      permanency: await this.permanency(tx, input.caseId, input.youthPersonId),
    };
    const sections: Record<string, TransitionPlanField[]> = {};
    for (const [key, list] of Object.entries(rows)) sections[key] = list.map((r) => resolveField(r, ctx));
    return { takenOn: input.today, age, sections };
  }

  /** The current permanency plan's primary goal (approved, else the latest), as the YTP's value. */
  private async permanency(tx: Tx, caseId: string, youthPersonId: string) {
    const plans = await tx.db
      .select()
      .from(permanencyPlan)
      .where(and(eq(permanencyPlan.caseId, caseId), eq(permanencyPlan.childPersonId, youthPersonId)))
      .orderBy(desc(permanencyPlan.versionNo));
    const plan = plans.find((p) => p.status === 'approved') ?? plans[0];
    if (!plan?.primaryGoal) return null;
    const mapped = await this.defs.decide(tx, TRANSITION_PLAN_PERMANENCY_TABLE, { goal: plan.primaryGoal });
    const key = mapped.outputs[0]?.['plan'];
    const label =
      (typeof key === 'string' ? await this.codes.labelOf(tx, 'ytp-permanency-plan', key) : null) ??
      (await this.codes.labelOf(tx, 'permanency-goal', plan.primaryGoal)) ??
      plan.primaryGoal;
    return { primaryGoal: label };
  }
}
