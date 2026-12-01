import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { DefinitionReader } from '../../workflow/workflow.api.js';
import type { ServiceCasePort } from '../intake.api.js';
import type { ReportRow } from './report.store.js';
import { participantsOf } from './report.store.js';
import type { ReportSdmService } from './report-sdm.js';

/**
 * Increment 174 (CJAMS Risk of Harm and SEN documents; application overview: Risk of Harm → Non-CPS
 * service case): a CPS intake screened in on a pathway that `cps.pathway-routing` sends to a service
 * case (risk of harm; with "Substance Exposed Newborn" ticked, the SEN service case) opens it in the
 * casework module. Returns null when the pathway keeps its CPS case.
 */
export async function serviceCaseForPathway(
  tx: Tx,
  deps: { defs: DefinitionReader; sdm: ReportSdmService; port: () => ServiceCasePort },
  row: ReportRow,
  input: { pathway: string; responseHours: number; supervisorId: string; workerId: string | undefined },
): Promise<{ id: string } | null> {
  const sen = (await deps.sdm.answers(tx, row))?.['roh-sen'] === true;
  const route = (
    await deps.defs.decide(tx, 'cps.pathway-routing', { pathway: input.pathway, sen }).catch(() => null)
  )?.outputs[0];
  if (route?.['caseKind'] !== 'service') return null;
  const participants = await participantsOf(tx, row.id);
  return deps.port().open(tx, {
    reportId: row.id,
    caseType: String(route['caseType'] || 'roh'),
    supervisorId: input.supervisorId,
    workerId: input.workerId,
    responseHours: input.responseHours,
    participants: participants.map((p) => ({
      personId: p.personId,
      roles: p.roles,
      personRole: p.personRole,
    })),
  });
}
