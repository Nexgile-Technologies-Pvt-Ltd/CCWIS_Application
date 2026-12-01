import type { CcwisApi } from '../../core/api/ccwis-api';
import type { SessionService } from '../../core/session/session.service';
import { personIdOf } from '../../shared/person-id';

/** One search result row (global search hit or fallback match). */
export interface SearchRow {
  readonly type: 'person' | 'report' | 'case' | 'provider' | 'document';
  readonly title: string;
  readonly detail: string;
  readonly link: string;
  readonly status: string;
}

export const TYPE_LABEL: Record<SearchRow['type'], string> = {
  person: 'Person',
  report: 'Intake',
  case: 'Case',
  provider: 'Provider',
  document: 'Document',
};

/** Increment 164: the type filters of the results page ('' = all types). */
export const TYPE_FILTERS: readonly { readonly value: '' | SearchRow['type']; readonly label: string }[] = [
  { value: '', label: 'All' },
  { value: 'person', label: 'People' },
  { value: 'report', label: 'Intakes' },
  { value: 'case', label: 'Cases' },
  { value: 'provider', label: 'Providers' },
  { value: 'document', label: 'Documents' },
];

const has = (text: string | null | undefined, q: string) => (text ?? '').toLowerCase().includes(q);

/**
 * Increment 157: search without the search index, through the module APIs the user may already
 * call (the server applies each list's own access rules). People by name (the person search: one
 * word is a last name, two or more are first and last name); intakes and cases whose number, head
 * of household or focus child contains the text. Increment 191 (APX-23): "Show expunged cases" is
 * passed to the CPS case list for holders of `investigation.expunged.read` (the server checks again).
 */
export async function fallbackSearch(
  api: Pick<CcwisApi, 'searchPersons' | 'reports' | 'cases' | 'serviceCases'>,
  session: Pick<SessionService, 'can'>,
  raw: string,
  expunged = false,
): Promise<SearchRow[]> {
  const q = raw.toLowerCase();
  const withExpunged = expunged && session.can('investigation.expunged.read', 'read');
  const words = raw.split(/\s+/).filter(Boolean);
  const [persons, reports, cases, services] = await Promise.all([
    session.can('person.person.read', 'read') && !/\d/.test(raw)
      ? api
          .searchPersons({
            givenName: words.length > 1 ? words[0]! : '',
            familyName: words.length > 1 ? words.slice(1).join(' ') : words[0]!,
          })
          .catch(() => [])
      : Promise.resolve([]),
    session.can('intake.report.read', 'read') ? api.reports('recent').catch(() => []) : Promise.resolve([]),
    session.can('investigation.case.read', 'read')
      ? api.cases('team', withExpunged).catch(() => [])
      : Promise.resolve([]),
    session.can('casework.case.read', 'read')
      ? api.serviceCases('team').catch(() => [])
      : Promise.resolve([]),
  ]);
  return [
    ...persons.map((p) => ({
      type: 'person' as const,
      title: `${p.givenName} ${p.familyName}`.trim(),
      detail: [p.personNumber ? `Person ID ${personIdOf(p)}` : '', p.birthDate ? `born ${p.birthDate}` : '']
        .filter(Boolean)
        .join(' · '),
      link: `/app/persons/${p.id}`,
      status: '',
    })),
    ...reports
      .filter((r) => has(r.reportNumber, q) || has(r.headOfHousehold, q))
      .map((r) => ({
        type: 'report' as const,
        title: r.reportNumber,
        detail: r.headOfHousehold ? `Head of household ${r.headOfHousehold}` : '',
        link: `/app/intake/reports/${r.id}`,
        status: r.status,
      })),
    ...cases
      .filter((c) => has(c.caseNumber, q) || has(c.focus, q) || has(c.headOfHousehold, q))
      .map((c) => ({
        type: 'case' as const,
        title: c.caseNumber,
        detail: [c.caseLabel, c.focus].filter(Boolean).join(' · '),
        link: `/app/investigation/cases/${c.id}`,
        status: c.status,
      })),
    ...services
      .filter((c) => has(c.caseNumber, q) || has(c.focus, q) || has(c.headOfHousehold, q))
      .map((c) => ({
        type: 'case' as const,
        title: c.caseNumber,
        detail: ['Service case', c.focus].filter(Boolean).join(' · '),
        link: `/app/casework/cases/${c.id}`,
        status: c.status,
      })),
  ];
}
