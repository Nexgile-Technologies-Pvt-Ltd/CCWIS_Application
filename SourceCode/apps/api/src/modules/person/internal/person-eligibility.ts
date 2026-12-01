import { incomeRecord, person, personAddress } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, inArray, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import type { PersonEligibilityFacts, PersonEligibilityReader } from '../person.api.js';
import { extendedCare } from './extended-care.js';

/**
 * Increment 170: what Title IV-E eligibility inherits from the person record (FD 11 "inherited from
 * Person › Profile"): citizenship, the safe haven flag, the current physical address (a confidential
 * address is not given out) and the Finance › Income records, amounts in integer cents. Increment
 * 171: the 18–21 conditions for the adoption and guardianship redeterminations.
 */
@Injectable()
export class PersonEligibilityService implements PersonEligibilityReader {
  constructor(@Inject(DEFINITION_READER) private readonly defs: DefinitionReader) {}

  async eligibilityFacts(tx: Tx, ids: readonly string[]): Promise<PersonEligibilityFacts[]> {
    if (!ids.length) return [];
    const people = await tx.db
      .select({ id: person.id, usCitizen: person.usCitizen, safeHavenBaby: person.safeHavenBaby })
      .from(person)
      .where(inArray(person.id, [...ids]));
    const addresses = await tx.db
      .select()
      .from(personAddress)
      .where(and(inArray(personAddress.personId, [...ids]), isNull(personAddress.deletedAt)))
      .orderBy(asc(personAddress.createdAt));
    const incomes = await tx.db
      .select()
      .from(incomeRecord)
      .where(and(inArray(incomeRecord.personId, [...ids]), isNull(incomeRecord.deletedAt)))
      .orderBy(asc(incomeRecord.createdAt));
    return people.map((p) => {
      const mine = addresses.filter((a) => a.personId === p.id && !a.toOn);
      const a = mine.find((x) => x.isCurrent) ?? mine[mine.length - 1];
      return {
        id: p.id,
        usCitizen: p.usCitizen,
        safeHavenBaby: p.safeHavenBaby,
        address: !a
          ? null
          : a.confidential
            ? 'Confidential address on file'
            : [a.line1, a.line2, a.city, a.state, a.postalCode].filter(Boolean).join(', '),
        incomes: incomes
          .filter((i) => i.personId === p.id)
          .map((i) => ({
            source: i.source,
            employer: i.employer,
            amountCents: i.amountCents,
            frequency: i.frequency,
            fromOn: i.fromOn,
            toOn: i.toOn,
            verifiedOn: i.verifiedOn,
          })),
      };
    });
  }

  async extendedConditions(tx: Tx, personId: string, birthDate: string | null, today: string) {
    const view = await extendedCare(tx, this.defs, personId, birthDate, today);
    return view ? { anyMet: view.anyMet, conditions: view.conditions, details: view.details } : null;
  }
}
