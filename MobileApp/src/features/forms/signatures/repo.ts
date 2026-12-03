import type { Sql } from '@/core/db/driver';
import type { CaseKind } from '@/core/api/types';
import type { ErrorDetail } from '@/core/shared';

/**
 * In-person signatures captured on the device (MOB-SIG-01, MOB-SIG-02). One row per envelope signer;
 * the drawn image stays in the encrypted store and is never logged (MOB-SEC-05).
 */
export type CaptureState = 'queued' | 'synced' | 'attention';

export interface SignatureCapture {
  signerId: string;
  envelopeId: string;
  caseKind: CaseKind;
  caseId: string;
  method: 'typed' | 'drawn';
  typedName: string;
  drawnImage: string | null;
  identityCheck: string;
  attested: boolean;
  documentSha256: string;
  commandId: string;
  state: CaptureState;
  capturedAt: string;
  syncedAt: string | null;
  updatedAt: string;
  errors: ErrorDetail[] | null;
}

interface Row {
  signer_id: string;
  envelope_id: string;
  case_kind: CaseKind;
  case_id: string;
  method: 'typed' | 'drawn';
  typed_name: string;
  drawn_image: string | null;
  identity_check: string;
  attested: number;
  document_sha256: string;
  command_id: string;
  state: CaptureState;
  captured_at: string;
  synced_at: string | null;
  updated_at: string;
  errors: string | null;
}

const toCapture = (r: Row): SignatureCapture => ({
  signerId: r.signer_id,
  envelopeId: r.envelope_id,
  caseKind: r.case_kind,
  caseId: r.case_id,
  method: r.method,
  typedName: r.typed_name,
  drawnImage: r.drawn_image,
  identityCheck: r.identity_check,
  attested: r.attested === 1,
  documentSha256: r.document_sha256,
  commandId: r.command_id,
  state: r.state,
  capturedAt: r.captured_at,
  syncedAt: r.synced_at,
  updatedAt: r.updated_at,
  errors: r.errors ? (JSON.parse(r.errors) as ErrorDetail[]) : null,
});

export async function getCapture(db: Sql, signerId: string): Promise<SignatureCapture | null> {
  const r = await db.get<Row>('SELECT * FROM signature_capture WHERE signer_id = ?', [signerId]);
  return r ? toCapture(r) : null;
}

export async function listForCase(db: Sql, kind: CaseKind, caseId: string): Promise<SignatureCapture[]> {
  const rows = await db.all<Row>('SELECT * FROM signature_capture WHERE case_kind = ? AND case_id = ? ORDER BY captured_at', [kind, caseId]);
  return rows.map(toCapture);
}

/** A new capture, or a fresh one after CCWIS refused the last (the refused command stays, superseded). */
export async function saveCapture(db: Sql, c: Omit<SignatureCapture, 'syncedAt' | 'updatedAt' | 'errors' | 'state'>, now: string): Promise<void> {
  await db.run(
    `INSERT INTO signature_capture (signer_id, envelope_id, case_kind, case_id, method, typed_name, drawn_image, identity_check,
       attested, document_sha256, command_id, state, captured_at, synced_at, updated_at, errors)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, NULL, ?, NULL)
     ON CONFLICT(signer_id) DO UPDATE SET method = excluded.method, typed_name = excluded.typed_name,
       drawn_image = excluded.drawn_image, identity_check = excluded.identity_check, attested = excluded.attested,
       document_sha256 = excluded.document_sha256, command_id = excluded.command_id, state = 'queued',
       captured_at = excluded.captured_at, synced_at = NULL, updated_at = excluded.updated_at, errors = NULL`,
    [
      c.signerId,
      c.envelopeId,
      c.caseKind,
      c.caseId,
      c.method,
      c.typedName,
      c.drawnImage,
      c.identityCheck,
      c.attested ? 1 : 0,
      c.documentSha256,
      c.commandId,
      c.capturedAt,
      now,
    ],
  );
}

/** CCWIS recorded the signature. Only the command the capture carries now settles it. */
export async function markSynced(db: Sql, signerId: string, commandId: string, now: string): Promise<void> {
  await db.run(
    `UPDATE signature_capture SET state = 'synced', synced_at = ?, errors = NULL, updated_at = ? WHERE signer_id = ? AND command_id = ?`,
    [now, now, signerId, commandId],
  );
}

export async function markAttention(db: Sql, signerId: string, commandId: string, errors: ErrorDetail[], now: string): Promise<void> {
  await db.run(`UPDATE signature_capture SET state = 'attention', errors = ?, updated_at = ? WHERE signer_id = ? AND command_id = ?`, [
    JSON.stringify(errors),
    now,
    signerId,
    commandId,
  ]);
}

/** Once CCWIS holds the signature and the briefcase shows it signed, the drawn image leaves the device. */
export async function forgetSyncedImage(db: Sql, signerId: string, now: string): Promise<void> {
  await db.run(`UPDATE signature_capture SET drawn_image = NULL, updated_at = ? WHERE signer_id = ? AND state = 'synced'`, [now, signerId]);
}

/** Signatures CCWIS holds whose case is no longer on the device (MOB-BRF-05). Unsent or refused captures stay. */
export async function pruneSyncedWithoutCase(db: Sql): Promise<number> {
  const r = await db.run(
    `DELETE FROM signature_capture WHERE state = 'synced'
       AND NOT EXISTS (SELECT 1 FROM case_record c WHERE c.kind = signature_capture.case_kind AND c.id = signature_capture.case_id)`,
  );
  return r.changes;
}

/** Synced captures that still hold a drawn image, to check against the briefcase after a pull. */
export async function listSyncedWithImage(db: Sql): Promise<Pick<SignatureCapture, 'signerId' | 'envelopeId' | 'caseKind' | 'caseId'>[]> {
  const rows = await db.all<Pick<Row, 'signer_id' | 'envelope_id' | 'case_kind' | 'case_id'>>(
    `SELECT signer_id, envelope_id, case_kind, case_id FROM signature_capture WHERE state = 'synced' AND drawn_image IS NOT NULL`,
  );
  return rows.map((r) => ({ signerId: r.signer_id, envelopeId: r.envelope_id, caseKind: r.case_kind, caseId: r.case_id }));
}
