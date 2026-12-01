import { ValidationError } from '@ccwis/contracts';
import type { FormDefinition } from '@ccwis/engine-forms';
import { LIFE_SKILLS, SILA_APPLICATION, YOUTH_AGES } from '@ccwis/model';
import { evaluate, type Scalar } from '@ccwis/engine-rules';
import { describe, expect, it } from 'vitest';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { PersonDirectory } from '../../person/person.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { assertYouthAges } from './case-assessment-ages.js';

const tx = {} as Tx;
const defs = {
  decide: async (_tx: Tx, key: string, input: Readonly<Record<string, Scalar>>) => {
    if (key !== YOUTH_AGES.key) throw new Error('no table');
    return evaluate(YOUTH_AGES, input);
  },
} as unknown as DefinitionReader;
const people: Record<string, string | null> = {
  'SYN-p13': '2013-06-01',
  'SYN-p15': '2011-02-02',
  'SYN-p22': '2004-01-01',
  'SYN-nodob': null,
};
const persons = {
  summaries: async (_tx: Tx, ids: readonly string[]) =>
    ids.map((id) => ({ id, givenName: 'SYN', familyName: id, birthDate: people[id] ?? null })),
} as unknown as PersonDirectory;

/** The subject grid's first column is the person picker (`subject: true`). */
function answersFor(form: FormDefinition, personId: string) {
  for (const s of form.sections)
    for (const f of s.fields)
      if (f.type === 'grid' && f.columns?.some((c) => c.subject)) {
        const col = f.columns.find((c) => c.subject)!.key;
        return { [f.key]: [{ [col]: personId }] };
      }
  throw new Error(`${form.key} has no subject grid`);
}

const check = (template: string, form: FormDefinition, personId: string) =>
  assertYouthAges(
    tx,
    { defs, persons },
    { template, label: template, definition: form, answers: answersFor(form, personId), today: '2026-11-06' },
  );

describe('assertYouthAges (video 9, B-5 and B-18)', () => {
  it('life skills is for youth aged 14 and over', async () => {
    await expect(check('life-skills', LIFE_SKILLS, 'SYN-p15')).resolves.toBeUndefined();
    await expect(check('life-skills', LIFE_SKILLS, 'SYN-p22')).resolves.toBeUndefined();
    await expect(check('life-skills', LIFE_SKILLS, 'SYN-p13')).rejects.toThrow(
      /aged 14 and over; SYN SYN-p13 is 13/,
    );
  });

  it('the independent living application is for ages 16 to 21', async () => {
    await expect(check('sila', SILA_APPLICATION, 'SYN-p15')).rejects.toBeInstanceOf(ValidationError);
    await expect(check('sila', SILA_APPLICATION, 'SYN-p22')).rejects.toThrow(
      /aged 16 to 21; SYN SYN-p22 is 22/,
    );
  });

  it('a youth without a date of birth is refused; a template without ages is not checked', async () => {
    await expect(check('life-skills', LIFE_SKILLS, 'SYN-nodob')).rejects.toThrow(/date of birth/);
    await expect(check('qyit', LIFE_SKILLS, 'SYN-p13')).resolves.toBeUndefined();
  });
});
