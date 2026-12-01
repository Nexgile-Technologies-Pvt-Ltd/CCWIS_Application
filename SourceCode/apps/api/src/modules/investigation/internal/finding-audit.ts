import { allegationDetail, allegationFinding } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { FormResponses } from '../../forms/forms.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { asText, type ChangeEntry, changeEntries, type ChangeHistoryDeps } from './change-history.js';

export interface FindingAuditDeps extends ChangeHistoryDeps {
  readonly responses: Pick<FormResponses, 'get'>;
  readonly defs: Pick<DefinitionReader, 'form'>;
}

/**
 * Increment 153 (CJAMS findings audit grid, v1 @67m56s: UPDATED ON / UPDATED BY / CURRENT INFO /
 * PREVIOUS INFO; "No Items!" when nothing was changed): per allegation, each changed value of its
 * panel — the finding, the finding's elements and the explanation narratives — newest first. Values
 * entered for the first time are not changes.
 */
export async function findingAudit(
  tx: Tx,
  deps: FindingAuditDeps,
  investigationId: string,
): Promise<Record<string, ChangeEntry[]>> {
  const findings = await tx.db
    .select({ id: allegationFinding.id, allegationId: allegationFinding.allegationId })
    .from(allegationFinding)
    .where(eq(allegationFinding.investigationId, investigationId));
  const details = await tx.db
    .select({ id: allegationDetail.id, allegationId: allegationDetail.allegationId })
    .from(allegationDetail)
    .where(eq(allegationDetail.investigationId, investigationId));
  const out: Record<string, ChangeEntry[]> = {};
  const add = (allegationId: string, entries: ChangeEntry[]) =>
    (out[allegationId] = [...(out[allegationId] ?? []), ...entries].sort((a, b) =>
      b.updatedOn.localeCompare(a.updatedOn),
    ));
  for (const f of findings)
    add(
      f.allegationId,
      await changeEntries(
        tx,
        deps,
        'investigation.allegation_finding',
        [f.id],
        { finding: { label: 'Findings', codeTable: 'finding' } },
        {
          replacedOnly: true,
          extra: async (c) =>
            responseChanges(
              tx,
              deps,
              c.occurredAt,
              c.before?.['elements_response_id'],
              c.after?.['elements_response_id'],
            ),
        },
      ),
    );
  for (const d of details)
    add(
      d.allegationId,
      await changeEntries(
        tx,
        deps,
        'investigation.allegation_detail',
        [d.id],
        {},
        {
          replacedOnly: true,
          extra: async (c) =>
            c.after && 'explanations_response_id' in c.after
              ? responseChanges(
                  tx,
                  deps,
                  c.occurredAt,
                  c.before?.['explanations_response_id'],
                  c.after['explanations_response_id'],
                )
              : [],
        },
      ),
    );
  return out;
}

/** The answers that changed between two saved responses of a form, by the form's field labels. */
async function responseChanges(
  tx: Tx,
  deps: FindingAuditDeps,
  updatedOn: string,
  beforeId: unknown,
  afterId: unknown,
): Promise<Omit<ChangeEntry, 'updatedBy'>[]> {
  if (typeof beforeId !== 'string' || typeof afterId !== 'string' || beforeId === afterId) return [];
  const before = await deps.responses.get(tx, beforeId).catch(() => null);
  const after = await deps.responses.get(tx, afterId).catch(() => null);
  if (!before || !after) return [];
  const { definition } = await deps.defs.form(tx, after.formKey);
  const out: Omit<ChangeEntry, 'updatedBy'>[] = [];
  for (const field of definition.sections.flatMap((s) => s.fields)) {
    if (field.type === 'guidance') continue;
    const read = (a: FormResponse) =>
      asText(
        tx,
        deps,
        { label: field.label, ...(field.codeTable ? { codeTable: field.codeTable } : {}) },
        a[field.key],
      );
    const previous = await read(before.answers);
    const current = await read(after.answers);
    if (!previous || previous === current) continue;
    out.push({ updatedOn, field: field.label, current, previous });
  }
  return out;
}
