import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { ServicePlanRow } from './casework.store.js';
import { planSignaturesOf } from './plan-signatures.js';

/**
 * The plan versions grid (increment 123), newest first. Increment 151 (CJAMS Service Plan Versions,
 * v3 32m48s): each version's persons benefiting, when it was created (its "SPLAN-" name) and the
 * signatures captured on it.
 */
export async function planVersionsOf(
  tx: Tx,
  versions: readonly ServicePlanRow[],
  names: Readonly<Record<string, string>>,
) {
  const who = (id: string | null) => (id ? (names[id] ?? '') : null);
  return Promise.all(
    versions.map(async (v) => ({
      id: v.id,
      versionNo: v.versionNo,
      status: v.status,
      submittedAt: v.submittedAt?.toISOString() ?? null,
      decidedAt: v.decidedAt?.toISOString() ?? null,
      name: v.name,
      startOn: v.startOn,
      endOn: v.endOn,
      submittedBy: who(v.submittedBy),
      decidedBy: who(v.decidedBy),
      createdAt: v.createdAt.toISOString(),
      beneficiaryPersonIds: v.beneficiaryPersonIds,
      signatures: await planSignaturesOf(tx, v.id),
    })),
  );
}
