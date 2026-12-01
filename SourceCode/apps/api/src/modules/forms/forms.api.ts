import type { FormResponse } from '@ccwis/engine-forms';
import type { Tx } from '../../infrastructure/unit-of-work.js';
import { type PersonMergeHandler, repointHandler } from '../../common/person-repoint.js';

/** Public contract of the `forms` module: typed answers under a form version (DM6, PR9). */
export interface StoredResponse {
  readonly id: string;
  readonly formKey: string;
  readonly formVersion: number;
  readonly answers: FormResponse;
}

export interface FormResponses {
  save(
    tx: Tx,
    input: {
      formKey: string;
      formVersion: number;
      subjectType: string;
      subjectId: string;
      answers: FormResponse;
    },
  ): Promise<string>;
  get(tx: Tx, id: string): Promise<StoredResponse>;
  /** Increment 104: every response filed against a subject, oldest first (case records). */
  list(
    tx: Tx,
    subjectType: string,
    subjectId: string,
  ): Promise<(StoredResponse & { completedAt: string; completedBy: string; version?: number })[]>;
  /**
   * Increment 159 (NYTD): every response of these forms filed against any subject of the type,
   * oldest first, for a federal extract that reads one kind of record across people.
   */
  listByForms(
    tx: Tx,
    subjectType: string,
    formKeys: readonly string[],
  ): Promise<(StoredResponse & { subjectId: string; completedAt: string })[]>;
  /**
   * Video 10 validation (C-2.3): files a response under another subject type of the same subject
   * (a person record replaced by its edit, or entered in error), so it leaves the subject's list but
   * is never deleted. Checks the expected row version; returns false when it changed.
   */
  refile(tx: Tx, id: string, subjectType: string, expectedVersion: number): Promise<boolean>;
  /** Video 10 validation (C-2.3): a response's row version (for If-Match), or null when not found. */
  versionOf(tx: Tx, id: string): Promise<{ version: number; subjectType: string; subjectId: string } | null>;
}
export const FORM_RESPONSES = Symbol('FORM_RESPONSES');

/**
 * Increment 158 (F5, person merge): responses filed against a person (`subjectTypes`, e.g. the
 * person records of increment 104) move to the survivor. The person module registers it; the
 * re-point runs on this module's own table.
 */
export const formSubjectMergeHandler = (subjectTypes: readonly string[]): PersonMergeHandler =>
  repointHandler(
    'forms',
    subjectTypes.map((subjectType) => ({
      table: 'forms.form_response',
      column: 'subject_id',
      label: 'form response',
      where: { subject_type: subjectType },
    })),
  );
