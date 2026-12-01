import { ValidationError } from '@ccwis/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { CODE_TABLE_READER, type CodeTableReader } from '../../config/config.api.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import {
  DOCUMENT_SUBJECTS,
  INDEX_FIELDS_TABLE,
  type IndexFieldDefinition,
  type Permissions,
} from '../documents.api.js';
import { SubjectAccessService } from './subject-access.js';

const TYPES = ['date', 'text', 'code', 'persons', 'keywords'] as const;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TEXT = 200;
const MAX_KEYWORDS = 20;
const MAX_KEYWORD = 40;
const MAX_PERSONS = 30;

export interface CleanIndex {
  readonly values: Record<string, unknown>;
  /** The people the `persons` fields name (a person's legal hold covers the document). */
  readonly personIds: string[];
}

/**
 * Increment 161: index fields per document category, as configuration (decision table
 * `documents.index-fields`, hit policy COLLECT, input `category`; one rule per field, `any` for
 * every category). The upload and the index edit are checked against the category's fields: no
 * unknown field, required ones present, dates as dates, code values from their code table, and the
 * people named readable by the user (person read rule, increment 140).
 */
@Injectable()
export class IndexFieldService {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    @Inject(CODE_TABLE_READER) private readonly codes: CodeTableReader,
    private readonly subjects: SubjectAccessService,
  ) {}

  /** The category's index fields, in table order; none when the agency configured none. */
  async definitions(tx: Tx, categoryKey: string): Promise<IndexFieldDefinition[]> {
    const result = await this.defs
      .decide(tx, INDEX_FIELDS_TABLE, { category: categoryKey })
      .catch(() => null);
    const seen = new Set<string>();
    const out: IndexFieldDefinition[] = [];
    for (const o of result?.outputs ?? []) {
      const field = String(o['field'] ?? '');
      const type = String(o['type'] ?? '') as IndexFieldDefinition['type'];
      if (!/^[a-z][a-z0-9-]*$/.test(field) || !TYPES.includes(type) || seen.has(field)) continue;
      seen.add(field);
      out.push({
        field,
        label: String(o['label'] ?? field),
        type,
        required: o['required'] === true,
        codeTable: typeof o['codeTable'] === 'string' && o['codeTable'] ? o['codeTable'] : null,
      });
    }
    return out;
  }

  /** The values, checked and normalised; throws a 422 naming each field at fault. */
  async clean(
    tx: Tx,
    categoryKey: string,
    input: Readonly<Record<string, unknown>> | undefined,
    permissions: Permissions,
  ): Promise<CleanIndex> {
    const fields = await this.definitions(tx, categoryKey);
    const values: Record<string, unknown> = {};
    const personIds: string[] = [];
    const problems: { field: string; code: string; message: string }[] = [];
    const bad = (field: string, message: string) =>
      problems.push({ field: `indexFields.${field}`, code: 'INVALID', message });
    const raw = input ?? {};
    for (const key of Object.keys(raw))
      if (!fields.some((f) => f.field === key)) bad(key, 'This category has no such index field.');
    for (const f of fields) {
      const v = raw[f.field];
      const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
      if (empty) {
        if (f.required) bad(f.field, `${f.label} is required.`);
        continue;
      }
      if (f.type === 'date') {
        if (typeof v !== 'string' || !ISO_DATE.test(v) || Number.isNaN(Date.parse(v)))
          bad(f.field, `${f.label} must be a date.`);
        else values[f.field] = v;
      } else if (f.type === 'text') {
        if (typeof v !== 'string' || v.trim().length > MAX_TEXT)
          bad(f.field, `${f.label} must be text of up to ${MAX_TEXT} characters.`);
        else values[f.field] = v.trim();
      } else if (f.type === 'code') {
        const allowed = f.codeTable ? (await this.codes.values(tx, f.codeTable)).map((c) => c.key) : [];
        if (typeof v !== 'string' || !allowed.includes(v)) bad(f.field, `Choose a ${f.label.toLowerCase()}.`);
        else values[f.field] = v;
      } else if (f.type === 'keywords') {
        const list = Array.isArray(v) ? v : [];
        const words = [...new Set(list.map((w) => (typeof w === 'string' ? w.trim() : '')))].filter(Boolean);
        if (!Array.isArray(v) || words.length > MAX_KEYWORDS || words.some((w) => w.length > MAX_KEYWORD))
          bad(f.field, `Up to ${MAX_KEYWORDS} keywords of up to ${MAX_KEYWORD} characters.`);
        else values[f.field] = words;
      } else {
        const ids = Array.isArray(v) ? [...new Set(v)] : [];
        if (
          !Array.isArray(v) ||
          ids.length > MAX_PERSONS ||
          ids.some((id) => typeof id !== 'string' || !UUID.test(id))
        )
          bad(f.field, `Choose up to ${MAX_PERSONS} people.`);
        else {
          // Naming a person reveals them; only people the user may read (increment 140).
          for (const id of ids as string[])
            if (!(await this.subjects.canRead(tx, DOCUMENT_SUBJECTS.person, id, permissions)))
              bad(f.field, 'You cannot name a person you do not have access to.');
          values[f.field] = ids;
          personIds.push(...(ids as string[]));
        }
      }
    }
    if (problems.length) throw new ValidationError('Check the index fields.', problems);
    return { values, personIds: [...new Set(personIds)] };
  }
}
