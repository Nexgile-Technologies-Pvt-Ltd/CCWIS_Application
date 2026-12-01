import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

/** What labelling needs from the person directory and the people (no import of person.api: no cycle). */
interface RelationshipSource {
  relationshipsAmong(
    tx: Tx,
    ids: readonly string[],
  ): Promise<
    readonly { id: string; personAId: string; personBId: string; type: string; isCaregiver: boolean }[]
  >;
}
type Person = { readonly id: string; readonly sex: string | null };

/** A relationship between two people, labelled both ways (CJAMS Relationship tab). */
export interface LabelledRelationship {
  readonly id: string;
  readonly personAId: string;
  readonly personBId: string;
  /** "A is <type> of B" (relationship-type code). */
  readonly type: string;
  /** What A is to B, by A's sex ("Biological mother"); and what B is to A ("Biological child"). */
  readonly aToB: string;
  readonly bToA: string;
  /** A cares for B. */
  readonly isCaregiver: boolean;
}

/**
 * The relationships recorded among the people, with labels both ways by each person's sex
 * (person.relationship-label and person.relationship-inverse; increment 114, shared from 125 by
 * the intake and the service case). Relationships belong to the people, so ones recorded on an
 * earlier report or case show too.
 */
export async function labelledRelationships(
  tx: Tx,
  defs: DefinitionReader,
  persons: RelationshipSource,
  people: readonly Person[],
): Promise<LabelledRelationship[]> {
  const rows = await persons.relationshipsAmong(
    tx,
    people.map((p) => p.id),
  );
  const sexOf = (id: string) => people.find((p) => p.id === id)?.sex ?? '';
  const label = async (type: string, personId: string) =>
    String(
      (await defs.decide(tx, 'person.relationship-label', { type, sex: sexOf(personId) })).outputs[0]?.[
        'label'
      ] ?? type,
    );
  const out: LabelledRelationship[] = [];
  for (const r of rows) {
    const inverse = String(
      (await defs.decide(tx, 'person.relationship-inverse', { type: r.type })).outputs[0]?.['inverse'] ??
        r.type,
    );
    out.push({
      ...r,
      aToB: await label(r.type, r.personAId),
      bToA: await label(inverse, r.personBId),
    });
  }
  return out;
}
