import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { PersonDirectory, PersonSummary } from '../../person/person.api.js';

/**
 * Increment 173 (CJAMS regression suite "Risk of Harm" TC_001 r31): the people on the case flagged
 * as Active substance-exposed newborns. The case page shows "<name> is added as a Active Substance
 * New Born Client in this Case" with "Do Not Notify Me Again" and OK.
 */
export async function activeSenMembers(
  tx: Tx,
  persons: PersonDirectory,
  members: readonly PersonSummary[],
): Promise<{ personId: string; name: string }[]> {
  const statuses = await persons.senStatus(
    tx,
    members.map((m) => m.id),
  );
  return members
    .filter((m) => statuses.get(m.id)?.status === 'active')
    .map((m) => ({ personId: m.id, name: [m.givenName, m.familyName].filter(Boolean).join(' ') }));
}
