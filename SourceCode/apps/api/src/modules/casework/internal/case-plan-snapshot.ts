import { permanencyPlan } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { FORM_RESPONSES, type FormResponses } from '../../forms/forms.api.js';
import { PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import {
  type CasePlanField,
  type CasePlanSourceContext,
  parseFieldRows,
  resolveField,
} from './case-plan-sources.js';
import { type OohFact, type OohFactScope } from './ooh-fact-port.js';
import { OohFactSources } from './ooh-fact-sources.js';
import { ageAt } from './ooh-requirements.js';

export const CASE_PLAN_FIELDS_TABLE = 'casework.case-plan-fields';
export const CASE_PLAN_SECTION_TABLE = 'case-plan-section';
const SOCIAL_HISTORY_FORM = 'casework.social-history';
const CASE_RECORD_SUBJECT = 'casework.service-case.record';
/** The fact the case plan itself reports (its own source is left out of its snapshot). */
const OWN_SOURCE = 'case-plan';

/** The automatic sections of a version as stored (`casework.case_plan.snapshot`). */
export interface CasePlanSnapshot {
  readonly takenOn: string;
  readonly age: number | null;
  readonly sections: Readonly<Record<string, readonly CasePlanField[]>>;
}

/**
 * Increment 239 (OOH-46): reads the automatic sections of a child's case plan from the whole case
 * record: the child's current social history (247, `answers.child`), the current permanency plan,
 * and the facts 233's registered sources report (placements, assessments, court custody, service
 * plan, visitation plans, service log, and later the youth transition plan from 240). Sources the
 * author may not read are left out and shown as "no access".
 */
@Injectable()
export class CasePlanSnapshots {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(FORM_RESPONSES) private readonly responses: FormResponses,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    private readonly sources: OohFactSources,
  ) {}

  /** The sub-tab keys, in order, and their labels (code table case-plan-section). */
  async sections(tx: Tx): Promise<{ key: string; label: string }[]> {
    return (await this.codes.values(tx, CASE_PLAN_SECTION_TABLE)).map((v) => ({
      key: v.key,
      label: v.label,
    }));
  }

  async take(
    tx: Tx,
    input: { caseId: string; childPersonId: string; today: string; timeZone: string },
    permissions: ReadonlySet<string>,
  ): Promise<CasePlanSnapshot> {
    const ctx = await this.context(tx, input, permissions);
    const sections: Record<string, CasePlanField[]> = {};
    for (const { key } of await this.sections(tx)) {
      const decided = await this.defs.decide(tx, CASE_PLAN_FIELDS_TABLE, { section: key });
      const rows = parseFieldRows(key, decided.outputs);
      if (rows.length) sections[key] = rows.map((r) => resolveField(r, ctx));
    }
    return { takenOn: input.today, age: ctx.age, sections };
  }

  private async context(
    tx: Tx,
    input: { caseId: string; childPersonId: string; today: string; timeZone: string },
    permissions: ReadonlySet<string>,
  ): Promise<CasePlanSourceContext> {
    const { caseId, childPersonId, today, timeZone } = input;
    const scope: OohFactScope = { caseId, childPersonIds: [childPersonId], timeZone, today };
    const all = this.sources.all().filter((s) => s.key !== OWN_SOURCE);
    const visible = all.filter((s) => !s.readPermission || permissions.has(s.readPermission));
    const facts: OohFact[] = [];
    for (const s of visible)
      for (const f of await s.collect(tx, scope))
        if (f.childPersonId === childPersonId || f.childPersonId === null) facts.push(f);
    const [child] = await this.persons.summaries(tx, [childPersonId]);
    return {
      today,
      age: child?.birthDate ? ageAt(child.birthDate, today) : null,
      facts,
      tracked: (fact) => all.some((s) => s.provides(fact)),
      visible: (fact) => visible.some((s) => s.provides(fact)),
      permissionOf: (fact) => all.find((s) => s.provides(fact) && s.readPermission)?.readPermission ?? null,
      socialHistory: await this.socialHistory(tx, caseId, childPersonId, timeZone),
      permanency: await this.permanency(tx, caseId, childPersonId),
    };
  }

  /** The child's current social history: the latest record whose `child` answer is the child. */
  private async socialHistory(tx: Tx, caseId: string, childPersonId: string, timeZone: string) {
    const records = (await this.responses.list(tx, CASE_RECORD_SUBJECT, caseId)).filter(
      (r) => r.formKey === SOCIAL_HISTORY_FORM && r.answers['child'] === childPersonId,
    );
    const latest = records.at(-1);
    if (!latest) return null;
    const on = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(latest.completedAt));
    return { answers: latest.answers as Record<string, unknown>, on, id: latest.id };
  }

  /** The child's current permanency plan (the approved one, else the latest version), with labels. */
  private async permanency(tx: Tx, caseId: string, childPersonId: string) {
    const plans = await tx.db
      .select()
      .from(permanencyPlan)
      .where(and(eq(permanencyPlan.caseId, caseId), eq(permanencyPlan.childPersonId, childPersonId)))
      .orderBy(desc(permanencyPlan.versionNo));
    const plan = plans.find((p) => p.status === 'approved') ?? plans[0];
    if (!plan) return null;
    const goal = async (key: string | null) =>
      key ? ((await this.codes.labelOf(tx, 'permanency-goal', key)) ?? key) : null;
    const workflow = await this.defs.workflowAt(tx, 'casework.permanency-plan', plan.workflowVersion);
    return {
      id: plan.id,
      primaryGoal: await goal(plan.primaryGoal),
      concurrentGoal: await goal(plan.concurrentGoal),
      goalSetOn: plan.goalSetOn,
      targetOn: plan.targetOn,
      status: `${workflow.states.find((s) => s.key === plan.status)?.label ?? plan.status} (version ${plan.versionNo})`,
    };
  }
}
