import { evaluate } from '@ccwis/engine-rules';
import { PRODUCT_DEFAULTS } from '@ccwis/model';
import { describe, expect, it } from 'vitest';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { PersonDirectory } from '../../person/person.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { HEALTH_OOH_FACTS_TABLE, OohHealthDetailFacts } from './ooh-health-facts.js';
import type { OohFactRegistry } from './ooh-fact-port.js';

const table = PRODUCT_DEFAULTS.rules.find((r) => r.key === HEALTH_OOH_FACTS_TABLE)!;
const defs = {
  decide: async (_tx: Tx, _key: string, facts: Record<string, string>) => evaluate(table, facts),
} as unknown as DefinitionReader;
const h = (type: string, examNature: string | null, fromOn: string) => ({
  id: `SYN-${type}-${examNature}`,
  type,
  afcarsCondition: null,
  fromOn,
  toOn: null,
  examNature,
});
const persons = {
  wellbeing: async () => [
    {
      id: 'SYN-CHILD',
      health: [
        h('assessment', 'five-day-physical', '2026-10-03'),
        h('assessment', 'comprehensive-medical', '2026-10-20'),
        h('assessment', 'dental', '2026-10-21'),
        h('medication', null, '2026-10-05'),
        h('condition', null, '2026-01-01'),
      ],
      education: [],
    },
  ],
} as unknown as PersonDirectory;
const registry: OohFactRegistry = { register: () => undefined };

describe('out-of-home facts from Health › Examination and Medication (video 10, 216/217)', () => {
  it('maps each record to the 233 checklist facts by the decision table', async () => {
    const source = new OohHealthDetailFacts(registry, persons, defs);
    expect(source.readPermission).toBe('person.sensitive.read');
    const facts = await source.collect(
      {} as Tx,
      {
        caseId: 'SYN-CASE',
        childPersonIds: ['SYN-CHILD'],
        timeZone: 'America/Chicago',
      } as never,
    );
    const keys = facts.map((f) => `${f.fact}@${f.on}`).sort();
    expect(keys).toEqual(
      [
        'health.exam-5-day@2026-10-03',
        'health.exam-physical@2026-10-03',
        'health.exam-periodic@2026-10-03',
        'health.exam-medical@2026-10-20',
        'health.exam-physical@2026-10-20',
        'health.exam-periodic@2026-10-20',
        'health.exam-dental@2026-10-21',
        'health.exam-periodic@2026-10-21',
        'health.medication@2026-10-05',
      ].sort(),
    );
    for (const k of [
      'health.exam-5-day',
      'health.exam-medical',
      'health.exam-dental',
      'health.exam-vision',
      'health.medication',
    ])
      expect(source.provides(k)).toBe(true);
  });
});
