import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { PERSON_DIRECTORY, PERSON_SENSITIVE_READ, type PersonDirectory } from '../../person/person.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import {
  OOH_FACT_SOURCES,
  type OohFact,
  type OohFactRegistry,
  type OohFactScope,
  type OohFactSource,
  providesAny,
} from './ooh-fact-port.js';

/** Which facts a health record gives (product default `person.health-ooh-facts`, COLLECT). */
export const HEALTH_OOH_FACTS_TABLE = 'person.health-ooh-facts';

const LABELS: Record<string, string> = {
  'health.exam-5-day': '5-day physical',
  'health.exam-medical': 'Comprehensive medical exam',
  'health.exam-physical': 'Physical exam',
  'health.exam-dental': 'Dental exam',
  'health.exam-vision': 'Vision exam',
  'health.exam-periodic': 'Health exam',
  'health.medication': 'Medication',
};

/**
 * Video 10 validation (increments 216 and 217 for 233's keys): the child's Health › Examination and
 * Medication records, so the out-of-home checklists tick from real data: the 5-day physical, the
 * comprehensive medical, dental and vision exams, the yearly physical, dental twice a year and
 * yearly vision, the periodic exams and the medications. Which record gives which fact is the
 * decision table `person.health-ooh-facts` (inputs: record type and nature of exam). Health is
 * sensitive: a viewer without `person.sensitive.read` sees "no access" on these items; only the dates
 * leave the person module.
 */
@Injectable()
export class OohHealthDetailFacts implements OohFactSource, OnModuleInit {
  readonly key = 'person-health-details';
  readonly readPermission = PERSON_SENSITIVE_READ;
  readonly provides = providesAny(Object.keys(LABELS));

  constructor(
    @Inject(OOH_FACT_SOURCES) private readonly registry: OohFactRegistry,
    @Inject(PERSON_DIRECTORY) private readonly persons: PersonDirectory,
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async collect(tx: Tx, scope: OohFactScope): Promise<OohFact[]> {
    if (!scope.childPersonIds.length) return [];
    const out: OohFact[] = [];
    const memo = new Map<string, string[]>();
    for (const w of await this.persons.wellbeing(tx, scope.childPersonIds))
      for (const h of w.health) {
        if (h.type !== 'assessment' && h.type !== 'medication') continue;
        const nature = h.examNature ?? '';
        const key = `${h.type}|${nature}`;
        let facts = memo.get(key);
        if (!facts) {
          // A tenant without the table yet (release not loaded) gets no facts, not a broken summary.
          const decided = await this.defs
            .decide(tx, HEALTH_OOH_FACTS_TABLE, { type: h.type, nature })
            .catch(() => ({ outputs: [] as readonly Record<string, unknown>[] }));
          facts = decided.outputs.map((o) => String(o['fact'])).filter((f) => f in LABELS);
          memo.set(key, facts);
        }
        for (const fact of facts)
          out.push({
            fact,
            childPersonId: w.id,
            on: h.fromOn,
            label: LABELS[fact] ?? 'Health record',
            ...(h.id ? { recordId: h.id } : {}),
          });
      }
    return out;
  }
}
