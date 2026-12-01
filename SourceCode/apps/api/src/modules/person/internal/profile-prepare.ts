import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { UserDirectory } from '../../authz/authz.api.js';
import { assertCodes, type CodeTableReader } from '../../config/config.api.js';
import type { DocumentDirectory } from '../../documents/documents.api.js';
import type { TenantCalendar } from '../../platform/platform.api.js';
import { prepareHealth } from './health-details.js';
import { replacePrimary } from './profile-addresses.js';
import { educationRowCodes, prepareEducation } from './profile-education.js';
import type { SectionKey } from './profile-sections.js';

/** What the profile service lends the checks (its injected ports). */
export interface PrepareDeps {
  readonly codes: CodeTableReader;
  readonly calendar: TenantCalendar;
  readonly users: UserDirectory;
  readonly documents: DocumentDirectory;
}

/**
 * The values a profile section entry is stored with (split from profile.service.ts for its size):
 * - education (increment 155): dates, BID and alert rows stamped, attendance history;
 * - health (increment 230, video 10 validation 216–218): hospitalization details, and a Health
 *   sub-section's details checked against its definition, with uploads checked for this person.
 */
export async function prepareSection(
  tx: Tx,
  deps: PrepareDeps,
  key: SectionKey,
  body: Record<string, unknown>,
  current: Record<string, unknown> | undefined,
  personId: string,
): Promise<Record<string, unknown>> {
  if (key === 'health')
    return prepareHealth(tx, deps.codes, body, await deps.calendar.today(tx), current, {
      personId,
      documents: (t, id) => deps.documents.facts(t, id),
    });
  // Video 10 (C-2.4): a second primary asks first; the old primary number is end-dated.
  if (key === 'contacts') return replacePrimary(tx, body, current, personId, await deps.calendar.today(tx));
  if (key !== 'education') return body;
  await assertCodes(tx, deps.codes, educationRowCodes(body));
  const today = await deps.calendar.today(tx);
  return prepareEducation(tx, body, current as never, today, (t, ids) => deps.users.names(t, ids));
}
