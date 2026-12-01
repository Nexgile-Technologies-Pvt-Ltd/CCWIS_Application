import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { ageOn, type PersonDirectory } from '../../person/person.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { contacts, participants } from './investigation.store.js';

type People = Awaited<ReturnType<typeof participants>>;

/**
 * Increment 121 (CJAMS CPS-IR and CPS-AR: the response is met by face-to-face contact with the
 * alleged victim, the initial contact caregiver and all other children in the household). Who must
 * be seen is configuration (`investigation.face-to-face-scope`): each extra group can be switched off.
 */
export async function faceToFaceRequired(
  tx: Tx,
  defs: DefinitionReader,
  persons: Pick<PersonDirectory, 'summaries'>,
  today: string,
  people: People,
): Promise<string[]> {
  const on = async (setting: string) =>
    (await defs.decide(tx, 'investigation.face-to-face-scope', { setting })).outputs[0]?.['value'] !== false;
  const victims = people.filter((p) => p.roles.includes('alleged-victim')).map((p) => p.personId);
  const required = new Set(victims);
  if (await on('initial-contact-caregiver'))
    for (const p of people) if (p.roles.includes('initial-contact-caregiver')) required.add(p.personId);
  if (await on('household-children')) {
    const members = people.filter((p) => p.roles.includes('household-member')).map((p) => p.personId);
    for (const p of await persons.summaries(tx, members))
      if (p.birthDate !== null && ageOn(p.birthDate, today) < 18) required.add(p.id);
  }
  return [...required];
}

/** The people seen in completed contacts of a type that meets the response (investigation.face-to-face-types). */
export async function faceToFaceSeen(tx: Tx, defs: DefinitionReader, caseId: string): Promise<Set<string>> {
  const seen = new Set<string>();
  for (const c of await contacts(tx, caseId)) {
    if (!c.completed) continue;
    const out = (await defs.decide(tx, 'investigation.face-to-face-types', { type: c.type })).outputs[0];
    if (out?.['meetsResponse'] === true) for (const p of c.participantPersonIds) seen.add(p);
  }
  return seen;
}

/** Video 1 f0144 (CJAMS Response Timer chip once met): when the first completed face-to-face contact took place. */
export async function firstFaceToFaceAt(tx: Tx, defs: DefinitionReader, caseId: string): Promise<string | null> {
  for (const c of await contacts(tx, caseId)) {
    if (!c.completed) continue;
    const out = (await defs.decide(tx, 'investigation.face-to-face-types', { type: c.type })).outputs[0];
    if (out?.['meetsResponse'] === true) return c.occurredAt.toISOString();
  }
  return null;
}
