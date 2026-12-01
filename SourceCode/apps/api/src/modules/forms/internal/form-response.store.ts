import { NotFoundError } from '@ccwis/contracts';
import { formResponse, formResponseItem } from '@ccwis/db';
import {
  type FieldValue,
  type FormDefinition,
  type FormResponse,
  normaliseResponse,
} from '@ccwis/engine-forms';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import { DEFINITION_READER, type DefinitionReader } from '../../workflow/workflow.api.js';
import type { FormResponses, StoredResponse } from '../forms.api.js';

type Item = typeof formResponseItem.$inferInsert;

type NewItem = Omit<Item, 'agencyId' | 'responseId' | 'createdBy' | 'updatedBy'>;

function typed(fieldKey: string, v: unknown): NewItem {
  if (typeof v === 'boolean') return { fieldKey, valueBool: v };
  if (typeof v === 'number') return { fieldKey, valueNumber: String(v) };
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return { fieldKey, valueDate: String(v) };
  return { fieldKey, valueText: String(v) };
}

/** A grid cell's item key: grid.row.column (row = the source field of a generated row, or its index). */
const CELL = /^([^.]+)\.([^.]+)\.([^.]+)$/;

/**
 * One typed row per answered field; multi-value answers become one row per value. Increment 146: a
 * grid (the SAFE-C safety plan and signers) becomes one typed row per answered cell, keyed
 * grid.row.column — still no JSON blob (DM6).
 */
function toItems(answers: FormResponse): NewItem[] {
  const items: NewItem[] = [];
  for (const [fieldKey, value] of Object.entries(answers)) {
    if (value === undefined || value === null || value === '') continue;
    const values: readonly unknown[] = Array.isArray(value) ? value : [value];
    values.forEach((v, i) => {
      if (typeof v !== 'object' || v === null) return void items.push(typed(fieldKey, v));
      const row = v as Readonly<Record<string, unknown>>;
      const id = typeof row['source'] === 'string' ? row['source'] : String(i);
      for (const [column, cell] of Object.entries(row))
        if (column !== 'source' && cell !== null && cell !== undefined && cell !== '')
          items.push(typed(`${fieldKey}.${id}.${column}`, cell));
    });
  }
  return items;
}

function fromItems(rows: (typeof formResponseItem.$inferSelect)[]): FormResponse {
  const out: Record<string, FieldValue> = {};
  const grids = new Map<string, Map<string, Record<string, string | boolean | null>>>();
  for (const r of rows) {
    const v: FieldValue =
      r.valueBool ?? (r.valueNumber !== null ? Number(r.valueNumber) : (r.valueDate ?? r.valueText ?? null));
    const cell = CELL.exec(r.fieldKey);
    if (cell) {
      const [, grid = '', id = '', column = ''] = cell;
      const byRow = grids.get(grid) ?? new Map<string, Record<string, string | boolean | null>>();
      const row = byRow.get(id) ?? (/^\d+$/.test(id) ? {} : { source: id });
      row[column] = typeof v === 'boolean' || v === null ? v : String(v);
      byRow.set(id, row);
      grids.set(grid, byRow);
      continue;
    }
    const prev = out[r.fieldKey];
    out[r.fieldKey] =
      prev === undefined ? v : [...(Array.isArray(prev) ? (prev as string[]) : [String(prev)]), String(v)];
  }
  for (const [grid, byRow] of grids) {
    const ids = [...byRow.keys()];
    // Added rows keep their order; generated rows follow the order they were saved in.
    if (ids.every((id) => /^\d+$/.test(id))) ids.sort((a, b) => Number(a) - Number(b));
    out[grid] = ids.map((id) => byRow.get(id)!);
  }
  return out;
}

@Injectable()
export class DbFormResponses implements FormResponses {
  /** Bound form versions are immutable: cached per agency, key and version (null = not configured). */
  private readonly shapes = new Map<string, FormDefinition | null>();

  constructor(@Inject(DEFINITION_READER) private readonly defs: DefinitionReader) {}

  /**
   * Increment 181: answers in the shape of their form version. A multi-select of one value is stored
   * as one row and read back as a list; responses stored before are repaired on read (no backfill).
   */
  private async shaped(tx: Tx, formKey: string, formVersion: number, answers: FormResponse) {
    const cacheKey = `${tx.actor.agencyId}:${formKey}:${formVersion}`;
    if (!this.shapes.has(cacheKey))
      this.shapes.set(cacheKey, await this.defs.formAt(tx, formKey, formVersion).catch(() => null));
    const def = this.shapes.get(cacheKey);
    return def ? normaliseResponse(def, answers) : answers;
  }

  async save(
    tx: Tx,
    input: {
      formKey: string;
      formVersion: number;
      subjectType: string;
      subjectId: string;
      answers: FormResponse;
    },
  ): Promise<string> {
    const [row] = await tx.db
      .insert(formResponse)
      .values({
        agencyId: tx.actor.agencyId,
        formKey: input.formKey,
        formVersion: input.formVersion,
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        completedBy: tx.actor.userId,
        completedAt: tx.now,
        createdBy: tx.actor.userId,
        updatedBy: tx.actor.userId,
      })
      .returning({ id: formResponse.id });
    if (!row) throw new Error('Insert returned nothing');
    const items = toItems(input.answers).map((i) => ({
      ...i,
      agencyId: tx.actor.agencyId,
      responseId: row.id,
      createdBy: tx.actor.userId,
      updatedBy: tx.actor.userId,
    }));
    if (items.length) await tx.db.insert(formResponseItem).values(items);
    return row.id;
  }

  async get(tx: Tx, id: string): Promise<StoredResponse> {
    const [row] = await tx.db.select().from(formResponse).where(eq(formResponse.id, id));
    if (!row) throw new NotFoundError('Form response not found');
    const items = await tx.db.select().from(formResponseItem).where(eq(formResponseItem.responseId, id));
    const answers = await this.shaped(tx, row.formKey, row.formVersion, fromItems(items));
    return { id: row.id, formKey: row.formKey, formVersion: row.formVersion, answers };
  }

  async list(tx: Tx, subjectType: string, subjectId: string) {
    return this.withItems(
      tx,
      await tx.db
        .select()
        .from(formResponse)
        .where(and(eq(formResponse.subjectType, subjectType), eq(formResponse.subjectId, subjectId)))
        .orderBy(asc(formResponse.completedAt)),
    );
  }

  async listByForms(tx: Tx, subjectType: string, formKeys: readonly string[]) {
    if (!formKeys.length) return [];
    return this.withItems(
      tx,
      await tx.db
        .select()
        .from(formResponse)
        .where(and(eq(formResponse.subjectType, subjectType), inArray(formResponse.formKey, [...formKeys])))
        .orderBy(asc(formResponse.completedAt)),
    );
  }

  async refile(tx: Tx, id: string, subjectType: string, expectedVersion: number): Promise<boolean> {
    const updated = await tx.db
      .update(formResponse)
      .set({ subjectType, version: expectedVersion + 1, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(and(eq(formResponse.id, id), eq(formResponse.version, expectedVersion)))
      .returning({ id: formResponse.id });
    return updated.length === 1;
  }

  async versionOf(tx: Tx, id: string) {
    const [row] = await tx.db
      .select({
        version: formResponse.version,
        subjectType: formResponse.subjectType,
        subjectId: formResponse.subjectId,
      })
      .from(formResponse)
      .where(eq(formResponse.id, id));
    return row ?? null;
  }

  private async withItems(tx: Tx, rows: (typeof formResponse.$inferSelect)[]) {
    if (!rows.length) return [];
    const items = await tx.db
      .select()
      .from(formResponseItem)
      .where(
        inArray(
          formResponseItem.responseId,
          rows.map((r) => r.id),
        ),
      );
    const out = [];
    for (const r of rows) {
      const answers = fromItems(items.filter((i) => i.responseId === r.id));
      out.push({
        id: r.id,
        formKey: r.formKey,
        formVersion: r.formVersion,
        subjectId: r.subjectId,
        version: r.version,
        answers: await this.shaped(tx, r.formKey, r.formVersion, answers),
        completedAt: (r.completedAt ?? r.createdAt).toISOString(),
        completedBy: r.completedBy ?? r.createdBy,
      });
    }
    return out;
  }
}
