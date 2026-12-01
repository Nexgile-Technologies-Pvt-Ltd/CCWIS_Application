import type { FormResponse } from '@ccwis/engine-forms';

/**
 * Increment 201 (A-7): one status vocabulary for assessments on both cases (code table
 * `assessment-status`, generic product default; these are its fallback labels).
 */
export const ASSESSMENT_STATUS: Readonly<Record<string, string>> = {
  draft: 'Draft',
  // Demo validation, video 9: the record's History lists the same words (its first event is "drafted").
  drafted: 'Draft',
  submitted: 'Review',
  approved: 'Approved',
  returned: 'Rejected',
  completed: 'Completed',
};
export const statusLabel = (status: string | null | undefined, label?: (key: string) => string) => {
  if (!status) return '—';
  const configured = label?.(status);
  return configured && configured !== status ? configured : (ASSESSMENT_STATUS[status] ?? status);
};
export const isEditable = (status: string) => status === 'draft' || status === 'returned';

/** An assessment instance as both case pages show it (the record of A-8 and A-10). */
export interface AssessmentInstance {
  readonly id: string;
  readonly version: number;
  readonly template: string;
  readonly status: string;
  readonly result: string | null;
  readonly childPersonId: string | null;
  readonly childPersonIds: readonly string[];
  readonly createdBy: string | null;
  readonly createdByName: string | null;
  readonly updatedAt: string | null;
  readonly submittedAt: string | null;
  readonly decidedAt: string | null;
  readonly decidedByName: string | null;
  readonly routedTo: string | null;
  readonly routedToName: string | null;
  readonly decisionNote: string | null;
  readonly supervisorSignature: string | null;
  readonly reviewedOn: string | null;
  readonly copiedFrom: string | null;
  readonly documentIds: readonly string[];
  readonly formKey: string | null;
  readonly answers: FormResponse | null;
  readonly history: readonly { at: string; by: string; status: string }[];
}

type Raw = Partial<Omit<AssessmentInstance, 'template' | 'childPersonIds' | 'documentIds' | 'history'>> & {
  id: string;
  status: string;
  template?: string;
  type?: string;
  createdAt?: string;
  childPersonIds?: readonly string[];
  documentIds?: readonly string[];
  history?: readonly { at: string; by: string; status: string }[];
};

/** The CPS item (`type`) and the service-case item (`template`) as one instance. */
export function instanceOf(r: Raw): AssessmentInstance {
  return {
    id: r.id,
    version: r.version ?? 0,
    template: r.template ?? r.type ?? '',
    status: r.status,
    result: r.result ?? null,
    childPersonId: r.childPersonId ?? null,
    childPersonIds: r.childPersonIds?.length ? r.childPersonIds : r.childPersonId ? [r.childPersonId] : [],
    createdBy: r.createdBy ?? null,
    createdByName: r.createdByName ?? null,
    updatedAt: r.updatedAt ?? r.createdAt ?? null,
    submittedAt: r.submittedAt ?? null,
    decidedAt: r.decidedAt ?? null,
    decidedByName: r.decidedByName ?? null,
    routedTo: r.routedTo ?? null,
    routedToName: r.routedToName ?? null,
    decisionNote: r.decisionNote ?? null,
    supervisorSignature: r.supervisorSignature ?? null,
    reviewedOn: r.reviewedOn ?? null,
    copiedFrom: r.copiedFrom ?? null,
    documentIds: r.documentIds ?? [],
    formKey: r.formKey ?? null,
    answers: r.answers ?? null,
    history: r.history ?? [],
  };
}

/** A-6, A-3: why a listed template has no Start button on this case. */
export function notOfferedReason(
  t: { legacy?: boolean; offered?: boolean; programAreas?: readonly string[] },
  areaLabel: (key: string) => string,
): string {
  if (t.legacy) return 'View only (legacy)';
  if (t.offered === false && t.programAreas?.length)
    return `Needs a program assignment: ${t.programAreas.map(areaLabel).join(' or ')}`;
  return t.offered === false ? 'Not offered on this case' : '';
}

/** Increment 209 (209.md): the reference's confirmation before an assessment is copied. */
export const confirmRevision = (form: string) =>
  `Confirm Revision — Are you sure you want to create another copy of ${form}?`;
