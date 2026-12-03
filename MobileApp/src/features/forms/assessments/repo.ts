import type { Sql } from '@/core/db/driver';
import type { CaseKind } from '@/core/api/types';
import type { ErrorDetail, FormResponse } from '@/core/shared';

/**
 * Assessments on the device, from a draft to CCWIS's answer (Spec, tech §4.3 `assessment`; MOB-FORM-01).
 * `state` is the device's: draft (being filled in, nothing queued), queued (a save or submit is in the
 * outbox), synced (CCWIS holds the latest), attention (CCWIS refused it; the worker fixes it).
 * `serverStatus` is CCWIS's: draft, submitted, returned, approved, completed.
 */
export type AssessmentState = 'draft' | 'queued' | 'synced' | 'attention';
export type ServerStatus = 'draft' | 'submitted' | 'returned' | 'approved' | 'completed';

export interface AssessmentRecord {
  id: string;
  caseKind: CaseKind;
  caseId: string;
  template: string | null;
  formKey: string;
  formVersion: number;
  label: string;
  state: AssessmentState;
  answers: FormResponse;
  baseAnswers: FormResponse | null;
  origin: 'device' | 'server';
  serverStatus: ServerStatus | null;
  serverVersion: number | null;
  childPersonId: string | null;
  supervisorId: string | null;
  result: string | null;
  decisionNote: string | null;
  createdAt: string | null;
  updatedAt: string;
  submittedAt: string | null;
  syncedAt: string | null;
  errors: ErrorDetail[] | null;
}

interface Row {
  id: string;
  case_kind: CaseKind;
  case_id: string;
  template: string | null;
  form_key: string;
  form_version: number;
  label: string;
  state: AssessmentState;
  answers: string;
  base_answers: string | null;
  origin: 'device' | 'server';
  server_status: ServerStatus | null;
  server_version: number | null;
  child_person_id: string | null;
  supervisor_id: string | null;
  result: string | null;
  decision_note: string | null;
  created_at: string | null;
  updated_at: string;
  submitted_at: string | null;
  synced_at: string | null;
  errors: string | null;
}

const toRecord = (r: Row): AssessmentRecord => ({
  id: r.id,
  caseKind: r.case_kind,
  caseId: r.case_id,
  template: r.template,
  formKey: r.form_key,
  formVersion: r.form_version,
  label: r.label,
  state: r.state,
  answers: JSON.parse(r.answers) as FormResponse,
  baseAnswers: r.base_answers ? (JSON.parse(r.base_answers) as FormResponse) : null,
  origin: r.origin,
  serverStatus: r.server_status,
  serverVersion: r.server_version,
  childPersonId: r.child_person_id,
  supervisorId: r.supervisor_id,
  result: r.result,
  decisionNote: r.decision_note,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  submittedAt: r.submitted_at,
  syncedAt: r.synced_at,
  errors: r.errors ? (JSON.parse(r.errors) as ErrorDetail[]) : null,
});

export async function getAssessment(db: Sql, id: string): Promise<AssessmentRecord | null> {
  const r = await db.get<Row>('SELECT * FROM assessment WHERE id = ?', [id]);
  return r ? toRecord(r) : null;
}

export async function listAssessments(db: Sql, kind: CaseKind, caseId: string): Promise<AssessmentRecord[]> {
  const rows = await db.all<Row>('SELECT * FROM assessment WHERE case_kind = ? AND case_id = ? ORDER BY updated_at DESC', [kind, caseId]);
  return rows.map(toRecord);
}

export async function listAllAssessments(db: Sql): Promise<AssessmentRecord[]> {
  const rows = await db.all<Row>('SELECT * FROM assessment ORDER BY updated_at DESC');
  return rows.map(toRecord);
}

export interface NewAssessment {
  id: string;
  caseKind: CaseKind;
  caseId: string;
  template: string | null;
  formKey: string;
  formVersion: number;
  label: string;
  state: AssessmentState;
  answers: FormResponse;
  baseAnswers: FormResponse | null;
  origin: 'device' | 'server';
  serverStatus: ServerStatus | null;
  serverVersion: number | null;
  childPersonId: string | null;
  result?: string | null;
  decisionNote?: string | null;
  createdAt: string;
  submittedAt?: string | null;
  syncedAt?: string | null;
  now: string;
}

export async function insertAssessment(db: Sql, a: NewAssessment): Promise<void> {
  await db.run(
    `INSERT INTO assessment (id, case_kind, case_id, template, form_key, form_version, label, state, answers, base_answers, origin,
       server_status, server_version, child_person_id, result, decision_note, created_at, updated_at, submitted_at, synced_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      a.id,
      a.caseKind,
      a.caseId,
      a.template,
      a.formKey,
      a.formVersion,
      a.label,
      a.state,
      JSON.stringify(a.answers),
      a.baseAnswers ? JSON.stringify(a.baseAnswers) : null,
      a.origin,
      a.serverStatus,
      a.serverVersion,
      a.childPersonId,
      a.result ?? null,
      a.decisionNote ?? null,
      a.createdAt,
      a.now,
      a.submittedAt ?? null,
      a.syncedAt ?? null,
    ],
  );
}

/** MOB-VIS-03 applied to assessments: every change is written to the encrypted store at once. */
export async function updateAnswers(
  db: Sql,
  id: string,
  answers: FormResponse,
  childPersonId: string | null,
  now: string,
): Promise<void> {
  await db.run('UPDATE assessment SET answers = ?, child_person_id = ?, updated_at = ? WHERE id = ?', [
    JSON.stringify(answers),
    childPersonId,
    now,
    id,
  ]);
}

export async function setState(
  db: Sql,
  id: string,
  state: AssessmentState,
  now: string,
  extra: { errors?: ErrorDetail[] | null; submittedAt?: string | null; supervisorId?: string | null } = {},
): Promise<void> {
  const sets = ['state = ?', 'updated_at = ?'];
  const params: (string | null)[] = [state, now];
  if (extra.errors !== undefined) {
    sets.push('errors = ?');
    params.push(extra.errors ? JSON.stringify(extra.errors) : null);
  }
  if (extra.submittedAt !== undefined) {
    sets.push('submitted_at = ?');
    params.push(extra.submittedAt);
  }
  if (extra.supervisorId !== undefined) {
    sets.push('supervisor_id = ?');
    params.push(extra.supervisorId);
  }
  await db.run(`UPDATE assessment SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

/** CCWIS applied a save or a submit: it now holds this version (and, after a submit, its status). */
export async function markApplied(
  db: Sql,
  id: string,
  r: { version: number; status: ServerStatus | null; result: string | null; sentAnswers: FormResponse | null; settled: boolean },
  now: string,
): Promise<void> {
  await db.run(
    `UPDATE assessment SET origin = 'server', server_version = ?, server_status = COALESCE(?, server_status),
       result = COALESCE(?, result), base_answers = COALESCE(?, base_answers), synced_at = ?,
       state = CASE WHEN ? = 1 THEN 'synced' ELSE state END,
       errors = CASE WHEN ? = 1 THEN NULL ELSE errors END, updated_at = ?
     WHERE id = ?`,
    [
      r.version,
      r.status,
      r.result,
      r.sentAnswers ? JSON.stringify(r.sentAnswers) : null,
      now,
      r.settled ? 1 : 0,
      r.settled ? 1 : 0,
      now,
      id,
    ],
  );
}

/** Takes CCWIS's copy from the briefcase (a newer version, or the worker's choice after a conflict). */
export async function adoptServerCopy(
  db: Sql,
  id: string,
  s: {
    answers: FormResponse;
    version: number;
    status: ServerStatus;
    formKey: string;
    formVersion: number;
    label: string;
    result: string | null;
    decisionNote: string | null;
    childPersonId: string | null;
  },
  now: string,
): Promise<void> {
  await db.run(
    `UPDATE assessment SET answers = ?, base_answers = ?, server_version = ?, server_status = ?, form_key = ?, form_version = ?,
       label = ?, result = ?, decision_note = ?, child_person_id = ?, origin = 'server', state = 'synced', errors = NULL,
       synced_at = ?, updated_at = ?
     WHERE id = ?`,
    [
      JSON.stringify(s.answers),
      JSON.stringify(s.answers),
      s.version,
      s.status,
      s.formKey,
      s.formVersion,
      s.label,
      s.result,
      s.decisionNote,
      s.childPersonId,
      now,
      now,
      id,
    ],
  );
}

export async function deleteAssessment(db: Sql, id: string): Promise<void> {
  await db.run('DELETE FROM assessment WHERE id = ?', [id]);
}

/**
 * Settled assessments of cases no longer on the device (MOB-BRF-05: a case leaves the device once its
 * unsynced work has gone). Work the outbox still holds is never deleted.
 */
export async function pruneSettledWithoutCase(db: Sql): Promise<number> {
  const r = await db.run(
    `DELETE FROM assessment WHERE state = 'synced' AND origin = 'server'
       AND NOT EXISTS (SELECT 1 FROM case_record c WHERE c.kind = assessment.case_kind AND c.id = assessment.case_id)
       AND NOT EXISTS (SELECT 1 FROM outbox o WHERE o.record_id = assessment.id AND o.state IN ('queued', 'sending', 'attention'))`,
  );
  return r.changes;
}
