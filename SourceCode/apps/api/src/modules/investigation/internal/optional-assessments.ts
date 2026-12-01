import { assessment } from '@ccwis/db';
import { and, eq, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CodeTableReader } from '../../config/config.api.js';
import { catalogueEntry, type DefinitionReader } from '../../workflow/workflow.api.js';
import type { Prerequisite } from '../investigation.api.js';

/**
 * Increment 154 (CJAMS Review Checklist "Approved CANS-F", video v1 @68m12s): assessments the
 * completion checklist shows without requiring them (no asterisk; shown unchecked). Which templates
 * is configuration (`investigation.completion-settings`, setting `optional-assessments`, a
 * comma-separated list); a template is shown only when the case type offers it and the agency has
 * enabled it in the catalogue (CANS-F is licensed: off until the agency enables it).
 */
export async function optionalAssessmentChecks(
  tx: Tx,
  defs: DefinitionReader,
  codes: CodeTableReader,
  caseId: string,
): Promise<Prerequisite[]> {
  const setting = (
    await defs.decide(tx, 'investigation.completion-settings', { setting: 'optional-assessments' })
  ).outputs[0]?.['value'];
  const templates = typeof setting === 'string' ? setting.split(',').map((t) => t.trim()) : [];
  if (!templates.length) return [];
  const offered = new Set(await codes.keys(tx, 'assessment-type'));
  const out: Prerequisite[] = [];
  for (const template of templates.filter((t) => offered.has(t))) {
    const entry = await catalogueEntry(tx, defs, template).catch(() => null);
    if (!entry?.enabled || entry.legacy) continue;
    const approved = await tx.db
      .select({ id: assessment.id })
      .from(assessment)
      .where(
        and(
          eq(assessment.investigationId, caseId),
          eq(assessment.type, template),
          eq(assessment.status, 'approved'),
          isNull(assessment.deletedAt),
        ),
      )
      .limit(1);
    out.push({
      key: `optional-assessment:${template}`,
      label: `Approved ${(await codes.labelOf(tx, 'assessment-type', template)) ?? template}`,
      met: approved.length > 0,
      detail: approved.length ? 'Approved' : 'None approved',
      optional: true,
    });
  }
  return out;
}
