import { assistanceDetermination } from '@ccwis/db';
import { Injectable } from '@nestjs/common';
import { and, eq, inArray, or } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import type { SubsidyIveEligibility, SubsidyIveQuery } from '../eligibility.api.js';

/** The outcome that makes a determination claimable (the same rule as foster care, `fundingFor`). */
const ELIGIBLE = 'eligible-reimbursable';

const monthBounds = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { first: `${month}-01`, last };
};

/**
 * Increment 273 (Q8): an agreement's month is IV-E eligible when an approved determination with the
 * eligible (reimbursable) outcome covers it: the determination the agreement links, else (until the
 * link is set) the child's initial determination of the program; a redetermination (18–21) of the
 * child and program covers the months of its own period.
 *
 * TODO(increment 272/274 integrator): once approving the agreement opens and links the IV-E
 * determination (`subsidy_agreement.ive_determination_id`, Q8), the fallback by child and program can
 * be dropped if the product owner wants the link to be the only source.
 */
@Injectable()
export class IveSubsidyFunding implements SubsidyIveEligibility {
  async eligibleAgreements(
    tx: Tx,
    agreements: readonly SubsidyIveQuery[],
    month: string,
  ): Promise<Set<string>> {
    const out = new Set<string>();
    if (!agreements.length) return out;
    const { first, last } = monthBounds(month);
    const linked = agreements.flatMap((a) => (a.iveDeterminationId ? [a.iveDeterminationId] : []));
    const children = [...new Set(agreements.map((a) => a.childPersonId))];
    const rows = await tx.db
      .select({
        id: assistanceDetermination.id,
        childPersonId: assistanceDetermination.childPersonId,
        program: assistanceDetermination.program,
        kind: assistanceDetermination.kind,
        periodStart: assistanceDetermination.periodStart,
        periodEnd: assistanceDetermination.periodEnd,
      })
      .from(assistanceDetermination)
      .where(
        and(
          eq(assistanceDetermination.status, 'approved'),
          eq(assistanceDetermination.outcome, ELIGIBLE),
          inArray(assistanceDetermination.kind, ['initial', 'redetermination']),
          linked.length
            ? or(
                inArray(assistanceDetermination.id, linked),
                inArray(assistanceDetermination.childPersonId, children),
              )
            : inArray(assistanceDetermination.childPersonId, children),
        ),
      );
    const covers = (r: (typeof rows)[number]) =>
      (!r.periodStart || r.periodStart <= last) && (!r.periodEnd || r.periodEnd >= first);
    for (const a of agreements) {
      const ok = rows.some(
        (r) =>
          covers(r) &&
          (a.iveDeterminationId
            ? r.id === a.iveDeterminationId ||
              (r.kind === 'redetermination' && r.childPersonId === a.childPersonId && r.program === a.program)
            : r.childPersonId === a.childPersonId && r.program === a.program),
      );
      if (ok) out.add(a.agreementId);
    }
    return out;
  }
}
