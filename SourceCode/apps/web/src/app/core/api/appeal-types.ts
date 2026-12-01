import type { FormResponse } from '@ccwis/engine-forms';

/** Increment 172: one recorded stage of an allegation's appeal (code table appeal-stage). */
export interface AppealStageRecord {
  readonly stage: string;
  readonly decision: string | null;
  readonly answers: FormResponse;
}

/**
 * Increment 172 (CJAMS "Appeal | Finalize" and EXPUNGEMENT grids): one alleged victim / maltreatment
 * type / alleged maltreator, its findings, finalization and expungement.
 */
export interface AllegationAppealRow {
  readonly allegationId: string;
  readonly type: string;
  readonly victimPersonId: string | null;
  readonly maltreatorPersonId: string | null;
  readonly finding: string;
  readonly expungementEligibleOn: string | null;
  readonly expunged: boolean;
  readonly investigationFinding: string;
  readonly modifiedFinding: string | null;
  readonly appealedFinding: string | null;
  readonly finalFinding: string | null;
  readonly finalizedOn: string | null;
  readonly finalizeComment: string | null;
  readonly finalizeStatus: string | null;
  readonly expungementAction: string | null;
  readonly doNotExpunge: boolean;
  readonly manualExpungementComplete: boolean;
  readonly maltreatorRemoved: boolean;
  readonly lawEnforcementResult: string | null;
  readonly expungementNarrative: string | null;
  readonly updatedAt: string | null;
  readonly stages: readonly AppealStageRecord[];
}

export interface CaseAppeals {
  /** The configured stages in order, each with its form and the field holding its decision. */
  readonly stages: readonly { key: string; formKey: string; decisionField: string }[];
  readonly rows: readonly AllegationAppealRow[];
}
