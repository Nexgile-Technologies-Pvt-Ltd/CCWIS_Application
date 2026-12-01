import type { Tx } from '../infrastructure/unit-of-work.js';
import type { RowHistory } from '../modules/audit/audit.api.js';
import type { UserDirectory } from '../modules/authz/authz.api.js';

/** The columns both contact tables share (investigation.contact, casework.case_contact). */
export interface ContactRow {
  readonly id: string;
  readonly type: string;
  readonly purposes: string[];
  readonly occurredAt: Date;
  readonly endedAt: Date | null;
  readonly location: string | null;
  readonly locationCode: string | null;
  readonly direction: string | null;
  readonly completed: boolean;
  readonly subjectPersonIds: string[];
  readonly participantPersonIds: string[];
  readonly childSeenAlone: boolean;
  readonly narrative: string;
  readonly contactNumber: string | null;
  readonly travelMinutes: number | null;
  readonly otherPersons: { name: string; role?: string }[];
  readonly source: string;
  readonly notesRich: unknown;
  readonly pinnedAt: Date | null;
  readonly createdAt: Date;
  readonly createdBy: string;
  readonly updatedAt: Date;
  readonly version: number;
  readonly editableUntil: Date;
  readonly addendumOf: string | null;
}

/**
 * Increment 150 (CJAMS notes grid, v1 f0136 @40m04s): each note with its contact ID, date of entry,
 * who entered it (with unit and role), last saved date, pin, whether the author may still change it,
 * and its addenda. Notes recorded before increment 150 have no contact ID; the short id stands in.
 */
export async function contactNoteViews<R extends ContactRow>(
  tx: Tx,
  users: Pick<UserDirectory, 'profiles'>,
  rows: readonly R[],
  extra: (r: R) => Record<string, unknown> = () => ({}),
) {
  const profiles = await users.profiles(
    tx,
    rows.map((r) => r.createdBy),
  );
  const author = (id: string) => profiles[id] ?? { name: '', unit: null, roles: [] };
  return rows
    .filter((r) => !r.addendumOf)
    .map((r) => ({
      id: r.id,
      contactId: r.contactNumber ?? r.id.slice(-8).toUpperCase(),
      type: r.type,
      purposes: r.purposes,
      occurredAt: r.occurredAt.toISOString(),
      endedAt: r.endedAt?.toISOString() ?? null,
      location: r.location,
      locationCode: r.locationCode,
      direction: r.direction,
      completed: r.completed,
      travelMinutes: r.travelMinutes,
      subjectPersonIds: r.subjectPersonIds,
      participantPersonIds: r.participantPersonIds,
      otherPersons: r.otherPersons,
      childSeenAlone: r.childSeenAlone,
      narrative: r.narrative,
      notes: r.notesRich ?? null,
      source: r.source,
      pinned: r.pinnedAt !== null,
      createdAt: r.createdAt.toISOString(),
      createdBy: r.createdBy,
      updatedAt: r.updatedAt.toISOString(),
      version: r.version,
      author: author(r.createdBy),
      editable: r.createdBy === tx.actor.userId && r.editableUntil > tx.now,
      addenda: rows
        .filter((a) => a.addendumOf === r.id)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((a) => ({
          id: a.id,
          narrative: a.narrative,
          createdAt: a.createdAt.toISOString(),
          createdBy: a.createdBy,
          authorName: author(a.createdBy).name,
        })),
      /** Module-specific columns (the service case's single purpose and in-residence flag). */
      ...extra(r),
    }));
}

/** Column → what the History dialog calls it; columns not listed are not shown. */
const LABELS: Record<string, string> = {
  type: 'Contact type',
  purposes: 'Contact purpose',
  occurred_at: 'Contact date and start time',
  ended_at: 'End time',
  location_code: 'Contact location',
  location: 'Contact location details',
  direction: 'Initiated or received',
  completed: 'Attempted or completed',
  travel_minutes: 'Travel duration',
  participant_person_ids: 'Involved persons',
  other_persons: 'Other persons',
  subject_person_ids: 'Who is the subject of the contact',
  child_seen_alone: 'Child seen alone',
  in_residence: 'Visit where the child lives',
  narrative: 'Notes',
  notes_rich: 'Notes',
};

/**
 * Increment 150 (CJAMS History icon on each note): who created, changed, pinned or added to the note
 * and when, with the names of the fields changed (values stay in the audit store). The caller has
 * checked that the user may read the case.
 */
export async function contactNoteHistory(
  tx: Tx,
  deps: { history: RowHistory; users: Pick<UserDirectory, 'names'> },
  table: string,
  noteId: string,
  addendumIds: readonly string[],
) {
  const changes = await deps.history.changes(tx, table, [noteId, ...addendumIds]);
  const names = await deps.users.names(
    tx,
    changes.map((c) => c.actorId ?? ''),
  );
  return changes.flatMap((c) => {
    const keys = Object.keys(c.after ?? c.before ?? {});
    const fields = [...new Set(keys.map((k) => LABELS[k]).filter((l): l is string => Boolean(l)))];
    let event: string;
    if (c.rowId !== noteId) event = 'addendum';
    else if (c.action === 'insert') event = 'created';
    else if (keys.includes('pinned_at') && fields.length === 0)
      event = c.after?.['pinned_at'] ? 'pinned' : 'unpinned';
    else if (fields.length) event = 'changed';
    else return [];
    return [
      {
        event,
        at: c.occurredAt,
        by: names[c.actorId ?? ''] ?? '',
        fields: event === 'changed' ? fields : [],
      },
    ];
  });
}
