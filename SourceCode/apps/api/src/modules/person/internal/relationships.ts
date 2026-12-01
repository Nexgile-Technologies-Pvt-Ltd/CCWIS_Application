import { person, relationship } from '@ccwis/db';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { SEALED_READ, SEALED_RECORDS_TABLE } from './profile-sections.js';
import { latestPerPair } from './relationship-pairs.js';

/**
 * Relationships in both directions, with the other person's name. A sealed person (an adopted
 * child's birth identity) is left out unless the agency shows the link and the viewer may read
 * sealed records (person.sealed-records birth-parent-link; Q29-4).
 */
export async function relationships(tx: Tx, defs: DefinitionReader, id: string, caps: readonly string[]) {
  // CW-ASMT-003: one relationship per pair of people (the latest), each shown once.
  const all = await tx.db
    .select()
    .from(relationship)
    .where(
      and(isNull(relationship.deletedAt), or(eq(relationship.personAId, id), eq(relationship.personBId, id))),
    );
  const rows = latestPerPair(all);
  const others = rows.map((r) => (r.personAId === id ? r.personBId : r.personAId));
  const people = others.length
    ? await tx.db
        .select({
          id: person.id,
          givenName: person.givenName,
          familyName: person.familyName,
          sealedAt: person.sealedAt,
          sex: person.sex,
        })
        .from(person)
        .where(inArray(person.id, others))
    : [];
  const link = (await defs.decide(tx, SEALED_RECORDS_TABLE, { setting: 'birth-parent-link' })).outputs[0]?.[
    'value'
  ];
  const showSealed = link === 'show' && caps.includes(SEALED_READ);
  const hidden = new Set(people.filter((p) => p.sealedAt && !showSealed).map((p) => p.id));
  const shown = rows.filter((r) => !hidden.has(r.personAId === id ? r.personBId : r.personAId));
  const out = [];
  for (const r of shown) {
    const otherId = r.personAId === id ? r.personBId : r.personAId;
    const other = people.find((p) => p.id === otherId);
    // Increment 88 (CJAMS): what the other person is to this one — the inverse when this person is A —
    // labelled by the other person's sex ("Biological mother", "Brother").
    const otherType =
      r.personAId === id
        ? String(
            (await defs.decide(tx, 'person.relationship-inverse', { type: r.type })).outputs[0]?.[
              'inverse'
            ] ?? r.type,
          )
        : r.type;
    const otherRole = String(
      (await defs.decide(tx, 'person.relationship-label', { type: otherType, sex: other?.sex ?? '' }))
        .outputs[0]?.['label'] ?? otherType,
    );
    out.push({
      id: r.id,
      type: r.type,
      direction: r.personAId === id ? 'of' : 'is',
      otherPersonId: otherId,
      otherName: other ? `${other.givenName} ${other.familyName}` : 'Unknown person',
      otherRole,
      /** This person cares for the other (A is caregiver of B) or the other cares for this person. */
      caregiver: r.isCaregiver ? (r.personAId === id ? 'this' : 'other') : null,
    });
  }
  return out;
}
