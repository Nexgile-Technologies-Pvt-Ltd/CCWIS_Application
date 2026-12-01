import { caseAssessment } from '@ccwis/db';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';
import {
  ASSESSMENT_FINISHED,
  categories,
  DEFINITION_READER,
  type DefinitionReader,
} from '../../workflow/workflow.api.js';
import { loadCase } from './casework.store.js';
import { InvestigationLink } from './investigation-link.js';

const RECOMMENDATION_TABLE = 'casework.safety-recommendation';
/** The catalogue category of the safety templates (`assessment.catalogue`). */
const SAFETY_CATEGORY = 'safety';

/** A child's latest safety recommendation and where it comes from (increment 226, OOH-D-8 / 9). */
export interface SafetyRecommendation {
  /** unsafe | conditionally-safe | safe (`casework.safety-recommendation`). */
  readonly recommendation: string;
  readonly label: string;
  /** It meets the removal's "unsafe safety decision" prerequisite. */
  readonly unsafe: boolean;
  /** case: a completed safety assessment on this service case; cps: the connected CPS case. */
  readonly source: 'case' | 'cps';
  /** The service-case assessment; null for the CPS source. */
  readonly assessmentId: string | null;
  /** The day the supervisor accepted it (or it was completed); null for the CPS source. */
  readonly decidedOn: string | null;
}

interface Finished {
  readonly id: string;
  readonly template: string;
  readonly result: string | null;
  readonly childPersonId: string | null;
  readonly childPersonIds: string[];
  readonly at: Date;
}

/**
 * Increment 226 (OOH-D-8, OOH-D-9): the safety recommendation of each child of a service case.
 * The case's own completed (approved, or completed without approval) safety assessments come
 * first: the latest one per child. Without one, an unsafe decision on the CPS case the service case
 * came from stands (read through the investigation port, no cross-schema SQL). What each result
 * means is `casework.safety-recommendation` (PR5).
 */
@Injectable()
export class CaseSafety {
  constructor(
    @Inject(DEFINITION_READER) private readonly defs: DefinitionReader,
    private readonly investigations: InvestigationLink,
  ) {}

  /** The recommendation per child id; a child with no safety assessment from either source is absent. */
  async byChild(tx: Tx, caseId: string): Promise<Map<string, SafetyRecommendation>> {
    const out = new Map<string, SafetyRecommendation>();
    for (const [childId, a] of await this.latestOnCase(tx, caseId)) {
      const meaning = await this.meaning(tx, a.result ?? '');
      if (!meaning.recommendation) continue;
      out.set(childId, {
        ...meaning,
        source: 'case',
        assessmentId: a.id,
        decidedOn: a.at.toISOString().slice(0, 10),
      });
    }
    const row = await loadCase(tx, caseId);
    if (row.reportId) {
      const meaning = await this.meaning(tx, 'unsafe');
      for (const childId of await this.investigations.unsafeChildren(tx, row.reportId))
        if (!out.has(childId))
          out.set(childId, { ...meaning, source: 'cps', assessmentId: null, decidedOn: null });
    }
    return out;
  }

  /**
   * Whether an unsafe decision for the child stands on either source (the removal's
   * `unsafe-or-reason` prerequisite), and which one.
   */
  async unsafeFor(tx: Tx, caseId: string, childPersonId: string): Promise<SafetyRecommendation | null> {
    const own = (await this.byChild(tx, caseId)).get(childPersonId);
    if (own?.unsafe) return own;
    // The case's latest assessment may say safe while the CPS case's decision was unsafe: either
    // source meets the prerequisite (gap brief OOH-D-8).
    const row = await loadCase(tx, caseId);
    if (row.reportId && (await this.investigations.unsafeChildren(tx, row.reportId)).includes(childPersonId))
      return { ...(await this.meaning(tx, 'unsafe')), source: 'cps', assessmentId: null, decidedOn: null };
    return null;
  }

  /** The latest finished safety assessment per child on the case. */
  private async latestOnCase(tx: Tx, caseId: string): Promise<Map<string, Finished>> {
    const rows = await tx.db
      .select({
        id: caseAssessment.id,
        template: caseAssessment.template,
        result: caseAssessment.result,
        childPersonId: caseAssessment.childPersonId,
        childPersonIds: caseAssessment.childPersonIds,
        decidedAt: caseAssessment.decidedAt,
        submittedAt: caseAssessment.submittedAt,
        updatedAt: caseAssessment.updatedAt,
      })
      .from(caseAssessment)
      .where(
        and(
          eq(caseAssessment.caseId, caseId),
          inArray(caseAssessment.status, [...ASSESSMENT_FINISHED]),
          isNull(caseAssessment.deletedAt),
        ),
      );
    const kinds = await categories(
      tx,
      this.defs,
      rows.map((r) => r.template),
    );
    const latest = new Map<string, Finished>();
    for (const r of rows) {
      if (kinds.get(r.template) !== SAFETY_CATEGORY) continue;
      const at = r.decidedAt ?? r.submittedAt ?? r.updatedAt;
      const children = r.childPersonIds.length ? r.childPersonIds : r.childPersonId ? [r.childPersonId] : [];
      for (const childId of children) {
        const seen = latest.get(childId);
        if (!seen || seen.at < at) latest.set(childId, { ...r, at });
      }
    }
    return latest;
  }

  private async meaning(tx: Tx, result: string) {
    const out = (await this.defs.decide(tx, RECOMMENDATION_TABLE, { result })).outputs[0] ?? {};
    return {
      recommendation: String(out['recommendation'] ?? ''),
      label: String(out['label'] ?? ''),
      unsafe: out['unsafe'] === true,
    };
  }
}
