import { allegationAppeal, appealStage } from '@ccwis/db';
import type { FormResponse } from '@ccwis/engine-forms';
import { asc, eq } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { CodeTableReader } from '../../config/config.api.js';
import type { FormResponses } from '../../forms/forms.api.js';
import type { ReportFacts } from '../../intake/intake.api.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import { EXPUNGED_READ, findings, type InvestigationRow } from './investigation.store.js';

export type AllegationAppealRow = typeof allegationAppeal.$inferSelect;
type FindingRow = Awaited<ReturnType<typeof findings>>[number];

export function appealsOf(tx: Tx, investigationId: string): Promise<AllegationAppealRow[]> {
  return tx.db.select().from(allegationAppeal).where(eq(allegationAppeal.investigationId, investigationId));
}

/**
 * Increment 172 (CJAMS SuperUserExpungement TC001–TC002): the allegations a viewer may not see. An
 * expunged allegation (retention ended, or its maltreator removed by court order) is hidden from
 * regular users; holders of `investigation.expunged.read` see only the types the agency keeps after
 * expungement (cps-ir.expunged-retained-types; none by default, Maryland keeps sexual abuse).
 */
export async function hiddenAllegations(
  tx: Tx,
  defs: DefinitionReader,
  facts: Pick<ReportFacts, 'allegations'>,
  found: readonly Pick<FindingRow, 'allegationId' | 'expungedAt'>[],
  caps: readonly string[],
): Promise<Set<string>> {
  const hidden = new Set<string>();
  for (const f of found) {
    if (!f.expungedAt) continue;
    const type = facts.allegations.find((a) => a.id === f.allegationId)?.type ?? '';
    const kept =
      caps.includes(EXPUNGED_READ) &&
      (await defs.decide(tx, 'cps-ir.expunged-retained-types', { type })).outputs[0]?.['retained'] === true;
    if (!kept) hidden.add(f.allegationId);
  }
  return hidden;
}

/**
 * The person who stands as each allegation's alleged maltreator: the unnamed person card once a
 * court-ordered expungement replaced the named maltreator, nobody once the maltreator was removed.
 */
export function maltreatorOf(
  facts: Pick<ReportFacts, 'allegations' | 'participants'>,
  appeals: readonly AllegationAppealRow[],
): Map<string, string | null> {
  const byParticipant = new Map(facts.participants.map((p) => [p.id, p.personId]));
  return new Map(
    facts.allegations.map((a) => {
      const appeal = appeals.find((x) => x.allegationId === a.id);
      if (appeal?.maltreatorRemoved) return [a.id, null];
      return [a.id, appeal?.unnamedPersonId ?? byParticipant.get(a.maltreatorParticipantId) ?? null];
    }),
  );
}

/**
 * The roles a viewer sees for a person on the case: the alleged-maltreator role is left off a
 * person who is the maltreator of no allegation the viewer can see (TC002: "Maltreator role for the
 * Maltreator 1 should be removed" for regular users, kept for the special user).
 */
export function visibleRoles(
  personId: string,
  roles: readonly string[],
  maltreators: ReadonlyMap<string, string | null>,
  hidden: ReadonlySet<string>,
): string[] {
  if (!roles.includes('alleged-maltreator')) return [...roles];
  const named = [...maltreators].some(([allegationId, p]) => p === personId && !hidden.has(allegationId));
  return named ? [...roles] : roles.filter((r) => r !== 'alleged-maltreator');
}

export interface AppealViewDeps {
  readonly defs: DefinitionReader;
  readonly codes: CodeTableReader;
  readonly responses: FormResponses;
}

/**
 * The CJAMS Appeal | Finalize and EXPUNGEMENT grid of a completed investigation: per visible
 * allegation, its findings (investigation, modified, appealed, final), approval status, the stages
 * recorded with their answers, and the expungement recorded; and the configured stages and forms.
 */
export async function appealView(
  tx: Tx,
  deps: AppealViewDeps,
  row: InvestigationRow,
  facts: ReportFacts,
  hidden: ReadonlySet<string>,
) {
  const appeals = await appealsOf(tx, row.id);
  const found = await findings(tx, row.id);
  const stageRows = await tx.db
    .select()
    .from(appealStage)
    .where(eq(appealStage.investigationId, row.id))
    .orderBy(asc(appealStage.createdAt));
  const stages = [];
  for (const key of await deps.codes.keys(tx, 'appeal-stage')) {
    const out = (await deps.defs.decide(tx, 'cps-ir.appeal-stages', { stage: key })).outputs[0];
    if (out?.['form'])
      stages.push({ key, formKey: String(out['form']), decisionField: String(out['decisionField'] ?? '') });
  }
  const maltreators = maltreatorOf(facts, appeals);
  const byParticipant = new Map(facts.participants.map((p) => [p.id, p.personId]));
  const rows = [];
  for (const a of facts.allegations) {
    const finding = found.find((f) => f.allegationId === a.id);
    if (!finding || hidden.has(a.id)) continue;
    const appeal = appeals.find((x) => x.allegationId === a.id) ?? null;
    const recorded = [];
    for (const s of appeal ? stageRows.filter((x) => x.allegationAppealId === appeal.id) : [])
      recorded.push({
        stage: s.stage,
        decision: s.decision,
        answers: (await deps.responses.get(tx, s.formResponseId)).answers as FormResponse,
      });
    rows.push({
      allegationId: a.id,
      type: a.type,
      victimPersonId: byParticipant.get(a.victimParticipantId) ?? null,
      maltreatorPersonId: maltreators.get(a.id) ?? null,
      finding: finding.finding,
      expungementEligibleOn: finding.expungementEligibleOn ?? row.expungementEligibleOn,
      expunged: Boolean(finding.expungedAt),
      investigationFinding: appeal?.investigationFinding ?? finding.finding,
      modifiedFinding: appeal?.modifiedFinding ?? null,
      appealedFinding: appeal?.appealedFinding ?? null,
      finalFinding: appeal?.finalFinding ?? null,
      finalizedOn: appeal?.finalizedOn ?? null,
      finalizeComment: appeal?.finalizeComment ?? null,
      finalizeStatus: appeal?.finalizeStatus ?? null,
      expungementAction: appeal?.expungementAction ?? null,
      doNotExpunge: appeal?.doNotExpunge ?? false,
      manualExpungementComplete: appeal?.manualExpungementComplete ?? false,
      maltreatorRemoved: appeal?.maltreatorRemoved ?? false,
      lawEnforcementResult: appeal?.lawEnforcementResult ?? null,
      expungementNarrative: appeal?.expungementNarrative ?? null,
      updatedAt: appeal?.updatedAt.toISOString() ?? null,
      stages: recorded,
    });
  }
  return { stages, rows, maltreators };
}
