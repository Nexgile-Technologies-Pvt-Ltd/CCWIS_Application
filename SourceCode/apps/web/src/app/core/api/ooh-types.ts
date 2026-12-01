import type { PersonSummary } from './common-types';

/**
 * Increment 233: the out-of-home requirements and right-rail summary of a service case
 * (`GET /casework/cases/:id/out-of-home/requirements` and `/summary`). Increment 244 draws them.
 * Dates are `YYYY-MM-DD` in the agency's time zone.
 */

export type OohPhase = 'entry' | 'first-60' | 'ongoing' | 'next-step';

/**
 * done: met (a recurring item: met and not yet due again); due: still to do; overdue: past its due
 * date; not-applicable: the table's age conditions leave it out; not-tracked: no record source
 * exists yet ("Not tracked yet"); no-access: the viewer may not read the records it needs.
 */
export type OohItemStatus = 'done' | 'due' | 'overdue' | 'not-applicable' | 'not-tracked' | 'no-access';

export interface OohRequirementItem {
  readonly phase: OohPhase;
  readonly item: string;
  readonly label: string;
  readonly order: number;
  /** `case/<tab>` (a service case tab) or `person/<section>` (the child's profile). */
  readonly link: string;
  readonly status: OohItemStatus;
  /** The due date (a recurring item: the next one), or null. */
  readonly dueOn: string | null;
  readonly dueSoon: boolean;
  readonly completedOn: string | null;
  readonly evidence: {
    readonly label: string;
    readonly on: string | null;
    readonly recordId: string | null;
  } | null;
  /** 0 = once. */
  readonly recurrenceMonths: number;
  readonly detail: string;
}

export interface OohTally {
  readonly total: number;
  readonly done: number;
  readonly due: number;
  readonly overdue: number;
  readonly notApplicable: number;
  readonly notTracked: number;
  readonly noAccess: number;
}

export interface OohChecklists {
  readonly entry: readonly OohRequirementItem[];
  readonly first60: readonly OohRequirementItem[];
  readonly ongoing: readonly OohRequirementItem[];
  /** The placement next steps; empty until the child has a placement. */
  readonly nextSteps: readonly OohRequirementItem[];
}

export interface OohChildRequirements {
  readonly childPersonId: string;
  readonly child: PersonSummary | null;
  readonly removalId: string;
  readonly removalOn: string;
  readonly inCare: boolean;
  readonly placementOn: string | null;
  readonly checklists: OohChecklists;
  readonly tallies: Readonly<Record<keyof OohChecklists, OohTally>>;
}

export interface OohRequirementsView {
  readonly caseId: string;
  readonly today: string;
  readonly table: { readonly key: string; readonly version: number };
  readonly sources: readonly { readonly key: string; readonly visible: boolean }[];
  readonly children: readonly OohChildRequirements[];
}

export interface OohChildKpis {
  readonly childPersonId: string;
  readonly daysInCare: number | null;
  readonly currentPlacement: {
    readonly kind: 'placement' | 'living-arrangement';
    readonly name: string;
    readonly detail: string | null;
    readonly startOn: string | null;
    readonly recordId: string | null;
  } | null;
  readonly legalStatus: {
    readonly label: string;
    readonly detail: string | null;
    readonly fromOn: string | null;
    readonly recordId: string | null;
  } | null;
}

export type OohTimelineKind =
  'removal' | 'placement' | 'living-arrangement' | 'custody' | 'petition' | 'hearing' | 'order';

export interface OohTimelineEntry {
  readonly kind: OohTimelineKind;
  readonly childPersonId: string | null;
  readonly on: string | null;
  readonly until: string | null;
  readonly label: string;
  readonly detail: string | null;
  /** A hearing: held or scheduled; a petition: its status. */
  readonly status: string | null;
  readonly recordId: string | null;
}

export interface OohNextStep {
  readonly childPersonId: string;
  readonly source: 'placement' | 'checklist';
  readonly phase: OohPhase;
  readonly item: string;
  readonly label: string;
  readonly link: string;
  readonly status: OohItemStatus;
  readonly dueOn: string | null;
}

export interface OohSummaryView extends OohRequirementsView {
  readonly kpis: {
    readonly children: readonly OohChildKpis[];
    readonly nextHearing: {
      readonly on: string;
      readonly label: string;
      readonly childPersonId: string | null;
      readonly recordId: string | null;
    } | null;
    readonly nextDue: readonly (OohRequirementItem & { readonly childPersonId: string })[];
    readonly courtVisible: boolean;
  };
  /** Newest first. */
  readonly timeline: readonly OohTimelineEntry[];
  readonly nextSteps: readonly OohNextStep[];
}
