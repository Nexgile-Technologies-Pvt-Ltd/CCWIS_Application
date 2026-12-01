import type { KitTone } from './look';

/**
 * Increment 251 (look kit): the data shapes of `ds-work-queue`, the work queue card of increment
 * 224's Workspace. The card is generic over the row data: the page gives its rows (already
 * filtered and sorted for the chosen tab, chip and sort), the groups they fall in and one function
 * that says how a row reads. The card draws tabs, chips, sort, groups, rows and pages the same way
 * on every module.
 */

/** A tab of the card (WAI-ARIA tabs). */
export interface QueueTab {
  readonly key: string;
  readonly label: string;
  readonly icon: string;
}

/** A filter chip with its count (`aria-pressed`). */
export interface QueueFilterChip {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  /**
   * Mockups 2026-11-06 (append): a tone for the chip's frame and words while it is not chosen
   * (Overdue in the error tone). The words carry the meaning; none draws the neutral chip.
   */
  readonly tone?: KitTone;
}

/** A "Sort by" choice. */
export interface QueueSortOption {
  readonly value: string;
  readonly label: string;
}

/**
 * A collapsible group of rows. `error` draws on a pink band (Overdue), `info` on a blue band
 * (Coming up) and `success` on a green band (Recently completed).
 */
export interface QueueGroup<T> {
  readonly key: string;
  readonly label: string;
  readonly tone: KitTone;
  /** The status icon of the group's rows. */
  readonly icon: string;
  readonly match: (row: T) => boolean;
}

/** A pill on a row: a status, or a due date ("3 days overdue", "Due today"). */
export interface QueuePill {
  readonly label: string;
  readonly tone: KitTone;
  /**
   * Mockups 2026-11-06 (append): words read before the label by assistive technology only, when
   * the label alone is ambiguous ("Priority:" before "High").
   */
  readonly hint?: string;
}

/** How one row reads. */
export interface QueueRowView {
  /** A stable key for the row. */
  readonly key: string;
  /** The record id, as a link (e.g. a report number). */
  /** `name` is the link's accessible name when the label alone is not enough (e.g. the full item title). */
  readonly id?: {
    readonly label: string;
    readonly link: string | readonly unknown[];
    readonly name?: string;
  };
  /** The task or record title, in bold. */
  readonly title?: string;
  /** The second line, e.g. "Phone report • Received Nov 2, 2026". */
  readonly detail?: string;
  readonly pills: readonly QueuePill[];
  /**
   * The row's button: its words ("Open", "Review", "View"), where it goes and what it opens.
   * Increment 257 (append): optional, for a row whose buttons are all `actions`.
   */
  readonly open?: {
    readonly label: string;
    readonly link: string | readonly unknown[];
    /** Spoken after the words, so each button has its own name ("Open IR-26-0100"). */
    readonly name: string;
  };
  /** The status icon when the row is not in a group (a flat list); the group's icon otherwise. */
  readonly icon?: string;
  /** Increment 257 (append): buttons that act in place, after the Open button. */
  readonly actions?: readonly QueueRowAction[];
}

/**
 * Increment 257 (append): a button on a row that acts in place (a decision dialog) instead of
 * going somewhere. The card emits `acted` with the row's and the action's keys.
 */
export interface QueueRowAction {
  readonly key: string;
  /** The words on the button ("Approve", "Return"). */
  readonly label: string;
  /** The whole accessible name, starting with the words ("Approve Safety assessment · CPS-26-00001"). */
  readonly name: string;
  /** The navy primary button; outlined otherwise. */
  readonly primary?: boolean;
  readonly disabled?: boolean;
}

/** Increment 257 (append): which action was chosen on which row. */
export interface QueueActionEvent {
  readonly row: string;
  readonly action: string;
}
