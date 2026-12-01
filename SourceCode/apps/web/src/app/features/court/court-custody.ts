import type { CourtView, CustodyHolder, CustodyView } from './court-types';

/**
 * Increment 267 (GAP2-33, ADP4-8; defect D12): the Legal custodian of a record follows who holds the
 * custody (`court.custodian-holder`): the agency for an agency custody, the named person for a custody
 * a person holds (never the agency), "Not named" when that person is missing.
 */
export function custodianLabel(
  x: Pick<CustodyView, 'custodian' | 'custodianName' | 'custodianPersonName'>,
  holder: CustodyHolder | undefined,
  typeLabel: (key: string) => string,
): string {
  const named = x.custodianPersonName || x.custodianName;
  switch (holder?.holder) {
    case 'agency':
      return 'The agency';
    case 'other-agency':
      return named || typeLabel(x.custodian);
    case 'none':
      return 'No custodian';
    case 'person':
      return named || 'Not named';
    default:
      return named || typeLabel(x.custodian);
  }
}

/** A notice of the custody form. */
export interface CustodyNotice {
  readonly tone: 'info' | 'warning';
  readonly text: string;
}

/** What the custody form is about to save, for the notices below. */
export interface CustodyDraft {
  readonly childPersonId: string;
  readonly custodian: string;
  readonly fromOn: string;
  readonly toOn: string;
}

const END = '9999-12-31';
const overlap = (a: { fromOn: string; toOn: string | null }, b: { fromOn: string; toOn: string | null }) =>
  a.fromOn < (b.toOn ?? END) && b.fromOn < (a.toOn ?? END);

/**
 * Increment 267 (D12): before saving, what the new or changed period does to the child's other
 * periods on the case. A new open period that starts after the open one ends it (the server does
 * so, and the worker sees it first); any other overlap is refused on saving, so it shows as a warning.
 */
export function custodyNotices(
  draft: CustodyDraft,
  rows: readonly CustodyView[],
  editingId: string | null,
  typeLabel: (key: string) => string,
  date: (iso: string) => string,
): CustodyNotice[] {
  if (!draft.childPersonId || !draft.fromOn) return [];
  const mine = { fromOn: draft.fromOn, toOn: draft.toOn || null };
  const others = rows.filter((r) => r.childPersonId === draft.childPersonId && r.id !== editingId);
  return others.flatMap((r): CustodyNotice[] => {
    const name = `“${typeLabel(r.custodian)}” from ${date(r.fromOn)}`;
    if (!editingId && !r.toOn && !mine.toOn && mine.fromOn > r.fromOn)
      return [{ tone: 'info', text: `Saving ends ${name} on ${date(mine.fromOn)}.` }];
    if (overlap(mine, r))
      return [
        {
          tone: 'warning' as const,
          text: `This period overlaps ${name}${r.toOn ? ` to ${date(r.toOn)}` : ' (still open)'}. Change the dates or end that record first.`,
        },
      ];
    return [];
  });
}

/**
 * Increment 267 (D12): the warnings of the Legal Custody section for the chosen child: records on
 * the case that overlap (kept from before the check), and custody on another case of the agency.
 */
export function custodyWarnings(
  court: CourtView,
  childPersonId: string,
  typeLabel: (key: string) => string,
  date: (iso: string) => string,
): string[] {
  if (!childPersonId) return [];
  const here = court.custody.filter((x) => x.childPersonId === childPersonId && x.overlaps?.length);
  const out = here.length
    ? [
        `Custody records of this child overlap (${here
          .map((x) => `“${typeLabel(x.custodian)}” from ${date(x.fromOn)}`)
          .join(', ')}). End or correct them so that only one custody is in force on a day.`,
      ]
    : [];
  for (const e of court.custodyElsewhere ?? [])
    if (e.childPersonId === childPersonId)
      out.push(
        `Another case of the agency records custody of ${e.childName} as “${typeLabel(e.custodian)}” from ${date(e.fromOn)}${e.toOn ? ` to ${date(e.toOn)}` : ' (still open)'}. Check that the records do not overlap.`,
      );
  return out;
}
