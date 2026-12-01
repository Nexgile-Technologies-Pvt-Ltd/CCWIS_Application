import { Inject, Injectable } from '@nestjs/common';
import { ValidationError } from '@ccwis/contracts';
import { type FormDefinition, type FormResponse, subjectIds } from '@ccwis/engine-forms';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { ageOn, PERSON_DIRECTORY, type PersonDirectory } from '../../person/person.api.js';
import { TENANT_CALENDAR, type TenantCalendar } from '../../platform/platform.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';

const YOUTH_AGES = 'assessment.youth-ages';
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The age range a template is for (rule `assessment.youth-ages`), or null when it has none. */
export async function youthAgesOf(
  tx: Tx,
  defs: DefinitionReader,
  template: string,
): Promise<{ min: number | null; max: number | null } | null> {
  const hit = await defs.decide(tx, YOUTH_AGES, { template }).catch(() => null);
  const out = hit?.outputs[0];
  if (!out) return null;
  const range = { min: num(out['minAge']), max: num(out['maxAge']) };
  return range.min === null && range.max === null ? null : range;
}

const rangeText = (r: { min: number | null; max: number | null }) =>
  r.max === null
    ? `aged ${r.min} and over`
    : r.min === null
      ? `up to age ${r.max}`
      : `aged ${r.min} to ${r.max}`;

/**
 * Demo validation, video 9 (B-5 "for youth aged 14+", B-18 "ages 16–21"): a youth-only template is
 * refused on submission for a youth outside the ages of `assessment.youth-ages` on the agency's
 * today (a youth with no date of birth cannot be checked and is refused too). A draft is not checked.
 */
export async function assertYouthAges(
  tx: Tx,
  deps: { defs: DefinitionReader; persons: PersonDirectory },
  input: {
    template: string;
    label: string;
    definition: FormDefinition;
    answers: FormResponse;
    today: string;
  },
): Promise<void> {
  const range = await youthAgesOf(tx, deps.defs, input.template);
  if (!range) return;
  const ids = subjectIds(input.definition, input.answers);
  if (!ids.length) return;
  for (const p of await deps.persons.summaries(tx, ids)) {
    const age = p.birthDate ? ageOn(p.birthDate, input.today) : null;
    if (age !== null && (range.min === null || age >= range.min) && (range.max === null || age <= range.max))
      continue;
    const who = `${p.givenName} ${p.familyName}`.trim();
    const message =
      age === null
        ? `The ${input.label} is for youth ${rangeText(range)}; record ${who}'s date of birth first.`
        : `The ${input.label} is for youth ${rangeText(range)}; ${who} is ${age}.`;
    throw new ValidationError(message, [{ field: 'answers', code: 'AGE_RANGE', message }]);
  }
}

/**
 * The service case's age check on send (B-5, B-18): the template's label, the agency's today and
 * the youth ages rule, in one provider so the assessment service needs one dependency for it.
 */
@Injectable()
export class YouthAgeCheck {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(TENANT_CALENDAR) private readonly calendar: TenantCalendar,
  ) {}

  async assert(tx: Tx, template: string, definition: FormDefinition, answers: FormResponse): Promise<void> {
    const label = (await this.codes.labelOf(tx, 'inhome-assessment-type', template)) ?? 'assessment';
    const today = await this.calendar.today(tx);
    const deps = { defs: this.defs, persons: this.persons };
    await assertYouthAges(tx, deps, { template, label, definition, answers, today });
  }
}
