/** Increment 161: the documents API's shapes (documents.api.ts, document-versions.controller.ts). */
export interface IndexField {
  readonly field: string;
  readonly label: string;
  readonly type: 'date' | 'text' | 'code' | 'persons' | 'keywords';
  readonly required: boolean;
  readonly codeTable: string | null;
}

export interface LegalHold {
  readonly id: string;
  readonly version: number;
  readonly scope: 'document' | 'subject';
  readonly documentId: string | null;
  readonly subjectType: string | null;
  readonly subjectId: string | null;
  /** Only for those who may place and release holds. */
  readonly reason: string | null;
  readonly placedAt: string;
}

export interface DocumentRow {
  readonly id: string;
  readonly version: number;
  readonly title: string;
  readonly categoryKey: string;
  readonly contentType: string;
  readonly createdAt: string;
  readonly completed: boolean;
  readonly scanStatus: string;
  readonly currentVersion?: number;
  readonly indexFields?: Readonly<Record<string, unknown>>;
  readonly holds?: readonly LegalHold[];
}

export interface DocumentVersionRow {
  readonly number: number;
  readonly current: boolean;
  readonly sizeBytes: number | null;
  readonly sha256: string | null;
  readonly scanStatus: string;
  readonly completed: boolean;
  readonly uploadedAt: string;
  readonly uploadedBy: string;
  readonly changeNote: string | null;
}

/** People a document can be about (the record's participants), for the `persons` index field. */
export interface PersonOption {
  readonly key: string;
  readonly label: string;
}

export type IndexValues = Record<string, string | string[]>;

/** The values as the form edits them: lists stay lists, keywords are edited as one line. */
export function toFormValues(
  fields: readonly IndexField[],
  v: Readonly<Record<string, unknown>> = {},
): IndexValues {
  const out: IndexValues = {};
  for (const f of fields) {
    const x = v[f.field];
    if (f.type === 'persons') out[f.field] = Array.isArray(x) ? x.map(String) : [];
    else if (f.type === 'keywords') out[f.field] = Array.isArray(x) ? x.join(', ') : '';
    else out[f.field] = typeof x === 'string' ? x : '';
  }
  return out;
}

/** The values as the API takes them (keywords split on commas; empty values left out). */
export function toApiValues(fields: readonly IndexField[], v: IndexValues): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const x = v[f.field];
    if (f.type === 'keywords') {
      const words = String(x ?? '')
        .split(',')
        .map((w) => w.trim())
        .filter(Boolean);
      if (words.length) out[f.field] = words;
    } else if (Array.isArray(x)) {
      if (x.length) out[f.field] = x;
    } else if (x) out[f.field] = x;
  }
  return out;
}
