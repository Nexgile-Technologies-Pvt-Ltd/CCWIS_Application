import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';

/**
 * Increment 240 (OOH-47, OOH-48, OOH-49; B14): the youth transition plan under the Services tab
 * (`GET casework/cases/:id/transition-plans`).
 */

export interface TransitionPlanOption {
  readonly key: string;
  readonly label: string;
}

export interface TransitionPlanTimeFrame {
  readonly frame: string;
  readonly label: string;
  readonly order: number;
  readonly fromDay: number;
  readonly toDay: number | null;
}

/** One page of the left domain menu. */
export interface TransitionPlanMenuItem {
  readonly section: string;
  readonly label: string;
  /** The heading it sits under (EDUCATION & EMPLOYMENT, WELL-BEING & CIVIC ENGAGEMENT); empty for none. */
  readonly group: string;
  readonly icon: string;
  /** The message the page's Save shows. */
  readonly savedMessage: string;
}

/** ok | empty | no-access */
export type TransitionPlanFieldStatus = 'ok' | 'empty' | 'no-access';

/** An automatic field, filled from the record. */
export interface TransitionPlanField {
  readonly field: string;
  readonly source: string;
  /** What the field's info icon shows. */
  readonly sourceLabel: string;
  readonly status: TransitionPlanFieldStatus;
  readonly text: string | null;
}

export interface TransitionPlanYouth {
  readonly personId: string;
  readonly name: string;
  readonly age: number | null;
  /** 14 or over (the agency's table). */
  readonly eligible: boolean;
  readonly removalOn: string | null;
}

export interface TransitionPlanDocument {
  readonly documentId: string;
  readonly name: string;
  readonly title: string;
  readonly date: string;
  readonly category: string;
  readonly categoryLabel: string;
  readonly subcategory: string;
  readonly subcategoryLabel: string;
}

export interface TransitionPlanCheck {
  readonly key: string;
  readonly label: string;
  readonly met: boolean;
  readonly detail: string;
}

export interface TransitionPlanVersion {
  readonly id: string;
  readonly version: number;
  readonly versionNo: number;
  readonly youthPersonId: string;
  readonly youthName: string;
  readonly rangeType: 'period' | 'date';
  readonly rangeLabel: string;
  readonly timeFrame: string | null;
  readonly periodFrom: string;
  readonly periodTo: string | null;
  readonly createdOn: string;
  /** draft | submitted | returned | approved | superseded */
  readonly status: string;
  readonly statusLabel: string;
  readonly editable: boolean;
  /** The user input of each page, by section key. */
  readonly sections: Readonly<Record<string, FormResponse>>;
  /** Each page's starting answers (the saved ones, with the fixed grids' rows). */
  readonly initial: Readonly<Record<string, FormResponse>>;
  /** The pages whose required answers are all given. */
  readonly done: readonly string[];
  /** The automatic fields of each page. */
  readonly automatic: Readonly<Record<string, readonly TransitionPlanField[]>>;
  readonly snapshotOn: string | null;
  readonly documents: readonly TransitionPlanDocument[];
  readonly copiedFromVersionNo: number | null;
  readonly supervisorName: string | null;
  readonly submittedByName: string | null;
  /** Submission Date. */
  readonly submittedOn: string | null;
  readonly decidedByName: string | null;
  readonly decidedOn: string | null;
  /** Approval Date. */
  readonly approvedOn: string | null;
  readonly decisionNote: string | null;
  readonly checks: readonly TransitionPlanCheck[];
  readonly canCopy: boolean;
  /** Set when the signed-in supervisor may decide this version. */
  readonly approval: { readonly id: string; readonly version: number } | null;
}

export interface TransitionPlansView {
  readonly today: string;
  readonly minAge: number;
  readonly rangeTypes: readonly TransitionPlanOption[];
  readonly timeFrames: readonly TransitionPlanTimeFrame[];
  readonly subcategories: readonly TransitionPlanOption[];
  readonly menu: readonly TransitionPlanMenuItem[];
  readonly form: FormDefinition;
  /** The automatic fields of each page (their info text); every other field is user input. */
  readonly automatic: Readonly<Record<string, readonly { field: string; sourceLabel: string }[]>>;
  readonly youths: readonly TransitionPlanYouth[];
  readonly versions: readonly TransitionPlanVersion[];
}
