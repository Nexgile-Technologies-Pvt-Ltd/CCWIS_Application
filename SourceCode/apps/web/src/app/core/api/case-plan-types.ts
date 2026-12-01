import type { FormDefinition } from '@ccwis/engine-forms';

/** Increment 239 (OOH-45, OOH-46): the Case Plan tab (`GET casework/cases/:id/case-plans`). */

export interface CasePlanTimeFrame {
  readonly frame: string;
  readonly label: string;
  readonly order: number;
  readonly fromDay: number;
  readonly toDay: number | null;
}

export interface CasePlanItem {
  readonly label: string;
  readonly on: string | null;
  readonly until: string | null;
  readonly detail: string | null;
  readonly recordId: string | null;
}

/** ok | empty | not-tracked | no-access | not-applicable */
export type CasePlanFieldStatus = 'ok' | 'empty' | 'not-tracked' | 'no-access' | 'not-applicable';

export interface CasePlanField {
  readonly field: string;
  readonly label: string;
  readonly source: string;
  /** What the field's info icon shows: where the value comes from. */
  readonly sourceLabel: string;
  readonly status: CasePlanFieldStatus;
  readonly text: string | null;
  readonly items: readonly CasePlanItem[];
}

export interface CasePlanCheck {
  readonly key: string;
  readonly label: string;
  readonly met: boolean;
  readonly detail: string;
}

export interface CasePlanVersion {
  readonly id: string;
  readonly version: number;
  readonly versionNo: number;
  readonly childPersonId: string;
  readonly childName: string;
  readonly timeFrame: string;
  readonly timeFrameLabel: string;
  readonly periodFrom: string | null;
  readonly periodTo: string | null;
  /** draft | submitted | returned | approved | superseded */
  readonly status: string;
  readonly statusLabel: string;
  readonly editable: boolean;
  readonly answers: Readonly<Record<string, unknown>>;
  readonly formVersion: number | null;
  /** The automatic sections by section key. */
  readonly sections: Readonly<Record<string, readonly CasePlanField[]>>;
  readonly snapshotOn: string | null;
  readonly childAge: number | null;
  readonly submittedByName: string | null;
  readonly submittedOn: string | null;
  readonly decidedByName: string | null;
  readonly decidedOn: string | null;
  readonly decisionNote: string | null;
  readonly reviewDueOn: string | null;
  readonly reviewStatus: 'due' | 'overdue' | null;
  readonly checks: readonly CasePlanCheck[];
  /** Set when the signed-in supervisor may decide the version. */
  readonly approval: { readonly id: string; readonly version: number } | null;
}

export interface CasePlansView {
  readonly today: string;
  readonly timeFrames: readonly CasePlanTimeFrame[];
  readonly sections: readonly { readonly key: string; readonly label: string }[];
  readonly questions: FormDefinition;
  readonly children: readonly {
    readonly personId: string;
    readonly name: string;
    readonly inCare: boolean;
    readonly removalOn: string | null;
  }[];
  readonly versions: readonly CasePlanVersion[];
}
