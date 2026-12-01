import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  labelledRelationships,
  PERSON_SENSITIVE_READ,
  type PersonDirectory,
  type PersonPrefillReader,
  type PersonSummary,
} from '../../person/person.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';

/**
 * Increment 227 (OOH-D-12): what the legal custody form pre-fills when the worker chooses the
 * custodian from the people on the case: the current address on one line, the phones and, per
 * child, what the person is to the child ("Biological mother"). The worker can change each value
 * before saving; a confidential address is given only with `person.sensitive.read`.
 */
export interface CustodianPrefill {
  readonly personId: string;
  readonly address: string | null;
  readonly homePhone: string | null;
  readonly workPhone: string | null;
  /** What this person is to each child of the case, from the recorded relationships. */
  readonly relationships: readonly { childPersonId: string; label: string }[];
}

export async function custodianPrefill(
  tx: Tx,
  deps: { persons: PersonDirectory; prefill: PersonPrefillReader; defs: DefinitionReader },
  people: readonly PersonSummary[],
  childIds: readonly string[],
  caps: readonly string[],
): Promise<CustodianPrefill[]> {
  /** Everyone on the case but the children can be chosen; the children are needed for the labels. */
  const ids = people.map((p) => p.id).filter((id) => !childIds.includes(id));
  if (ids.length === 0) return [];
  const facts = await deps.prefill.prefill(tx, ids, {
    health: false,
    confidentialAddress: caps.includes(PERSON_SENSITIVE_READ),
  });
  const links = await labelledRelationships(tx, deps.defs, deps.persons, people);
  return ids.map((personId) => {
    const f = facts.find((x) => x.personId === personId);
    const a = f?.address;
    const phone = f?.phone ?? null;
    return {
      personId,
      address: a
        ? [a.line1, a.line2, a.city, [a.state, a.postalCode].filter(Boolean).join(' ')]
            .filter(Boolean)
            .join(', ')
        : null,
      homePhone: phone && phone.type !== 'work-phone' ? phone.value : null,
      workPhone: phone?.type === 'work-phone' ? phone.value : null,
      relationships: childIds.flatMap((childPersonId) => {
        const l = links.find(
          (r) =>
            (r.personAId === personId && r.personBId === childPersonId) ||
            (r.personBId === personId && r.personAId === childPersonId),
        );
        if (!l) return [];
        return [{ childPersonId, label: l.personAId === personId ? l.aToB : l.bToA }];
      }),
    };
  });
}
