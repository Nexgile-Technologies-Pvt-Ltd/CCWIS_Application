import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * Form definitions (engineering-standard §5.4, PR9, P2-Q5). The same validation runs in the Angular
 * renderer and on the server, so a response is valid in both places or in neither.
 */
export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'date'
  | 'currency'
  | 'select'
  | 'radio'
  | 'checkbox'
  | 'phone'
  | 'ssn'
  /** Increment 87: several options of a code table (a list of keys), e.g. CJAMS request-for-services types. */
  | 'multiselect'
  /** Increment 146: text shown on the form (a heading, a paragraph and a numbered list); no answer. */
  | 'guidance'
  /** Increment 146: a table of rows (a list of row objects), e.g. the SAFE-C safety plan and its signers. */
  | 'grid'
  /** Increment 146: a signature drawn on a pad (a PNG data URL); used as a grid column. */
  | 'signature'
  /**
   * Increment 146: a decision the form works out live from its facts with a decision table; the
   * options come from a code table, only the `manual` ones can be chosen by the worker.
   */
  | 'decision'
  /** Increment 147: a date and time of day, `YYYY-MM-DDTHH:mm` in the agency's time (CJAMS "Date Time"). */
  | 'datetime'
  /**
   * Increment 203: one point on a rating scale (`scale.anchors`), e.g. 0–3 or a 5-point No … Yes;
   * the answer is the anchor's number. Rendered as a radio group.
   */
  | 'rating'
  /**
   * Increment 203: a required-documents checklist (`documents`); the answer is one row per document
   * (`source` = the document key, `received`, and the host's `document` id after an upload).
   */
  | 'checklist';

/** A grid cell: text, a date, a drawn signature, a checkbox (increment 203: a rating's number). */
export type CellValue = string | number | boolean | null;
/** A grid row; a row generated from another field's answers names it in `source`. */
export type GridRow = Readonly<Record<string, CellValue>>;

export type FieldValue = string | number | boolean | null | readonly string[] | readonly GridRow[];

export type VisibleWhen =
  | { readonly field: string; readonly equals: FieldValue }
  | { readonly field: string; readonly includes: string }
  /** Increment 146: visible when any of the fields equals the value. */
  | { readonly anyOf: readonly string[]; readonly equals: FieldValue }
  /** Increment 203: the field's answer is one of the values. */
  | { readonly field: string; readonly in: readonly (string | number | boolean)[] }
  /** Increment 203: the field's answer is a number from `between[0]` to `between[1]` (inclusive). */
  | { readonly field: string; readonly between: readonly [number, number] }
  /** Increment 203: every condition holds. */
  | { readonly all: readonly VisibleWhen[] }
  /** Increment 203: at least one condition holds. */
  | { readonly any: readonly VisibleWhen[] };

/** Increment 203: the condition vocabulary of `visibleWhen` and `requiredWhen`. */
export type FieldCondition = VisibleWhen;

/** Increment 203: one point of a rating scale. */
export interface RatingAnchor {
  readonly value: number;
  readonly label: string;
  /** Optional words under the label (e.g. "act immediately"). */
  readonly hint?: string;
}

/** Increment 203: one document of a required-documents checklist. */
export interface ChecklistDocument {
  readonly key: string;
  readonly label: string;
  /** Must be ticked received before the form is submitted (default: the field's `required`). */
  readonly required?: boolean;
}

/**
 * Increment 203 (A-15): a section that repeats once per person. The answer, under the section key,
 * is a list of rows: the chosen person under `personKey`, then the section's fields. The people are
 * the host's option list `persons` (as `optionsFrom`); a field with
 * `fillFrom: { column: <personKey>, attribute: 'dob' }` is filled from the chosen person's
 * attributes (the host's `context.attributes`). Fields of a repeating section hold one value each
 * (no grids, checklists or multi-selects), and their conditions name fields of the same person.
 */
export interface RepeatConfig {
  /** The host option list of people to pick from (e.g. `case.persons`, `case.children`). */
  readonly persons: string;
  /** The label of the person picker and of each entry ("Client" → "Client 1"). */
  readonly personLabel: string;
  /** The add button's text (e.g. "Add another client"). */
  readonly addLabel: string;
  /** The key of the person picker in each row (default `person`). */
  readonly personKey?: string;
  /** The fewest entries (default 1 when the section is `required`, else 0). */
  readonly minRows?: number;
  /** The host context rows a new response starts with (as a grid's `prefillRows`). */
  readonly prefillRows?: string;
}

/** Increment 146: how a decision field is worked out. */
export interface DecisionConfig {
  /** The decision table (configuration) evaluated with the form's facts. */
  readonly table: string;
  /** The table output that holds the decision (a key of the field's code table). */
  readonly output: string;
  /** The options the worker may choose; every other option is set by the table and shown greyed. */
  readonly manual: readonly string[];
  /** The effective table, attached by the server when it serves the form (for the live display). */
  readonly resolved?: DecisionTable;
}

export interface FieldDefinition {
  readonly key: string;
  readonly label: string;
  readonly type: FieldType;
  readonly required?: boolean;
  readonly min?: number;
  readonly max?: number;
  readonly maxLength?: number;
  /** Code table key whose active values are the allowed options (select, radio, decision). */
  readonly codeTable?: string;
  /**
   * Progressive disclosure: the field applies only when another field equals a value, or (increment
   * 87) when another multiselect field includes a value, or (increment 146) any of several fields does.
   * On a grid column (increment 183) it names another column of the same row.
   */
  readonly visibleWhen?: VisibleWhen;
  /** DM10: sensitivity tag drives masking in the serialiser. */
  readonly sensitivity?: 'pii' | 'health' | 'income';
  /** Increment 146: the message when a required value is missing (default "<label> is required"). */
  readonly requiredMessage?: string;
  /** guidance: the paragraph shown after the label. */
  readonly text?: string;
  /** guidance: the numbered list shown after the paragraph. */
  readonly items?: readonly string[];
  /** grid: the columns of each row. */
  readonly columns?: readonly FieldDefinition[];
  /**
   * grid: one row per listed field whose answer equals the value, in the listed order; the row's
   * `source` names that field, shown read-only (its label) in a first column headed `label`.
   */
  readonly rowsFrom?: {
    readonly fields: readonly string[];
    readonly equals: FieldValue;
    readonly label: string;
  };
  /** grid: the worker adds and removes rows; the add button's text. */
  readonly addLabel?: string;
  /** grid: the fewest rows a worker-built grid may have. */
  readonly minRows?: number;
  /**
   * grid column: not required on a row where any of these checkbox columns is ticked. Demo
   * validation, video 9 (B-6 "Type of Facilitated Meeting*"): on any other field, not required while
   * any of these checkboxes of the form is ticked — with `required` on the first box of a group, "at
   * least one of these boxes". A required checkbox must be ticked.
   */
  readonly requiredUnless?: readonly string[];
  /** decision: the decision table and the options the worker may choose. */
  readonly decision?: DecisionConfig;
  /**
   * Increment 147: the value comes from the record the form is about (the host supplies a context
   * value of this name, e.g. `case.number`, `case.headOfHousehold`, `now`); filled when empty.
   */
  readonly prefill?: string;
  /** Increment 147: shown, not changed by the worker (e.g. a prefilled case id). */
  readonly readOnly?: boolean;
  /**
   * Increment 147: the options are people on the record (`case.persons`, `case.children`), supplied by
   * the host under this name instead of a code table; the server checks them the same way.
   */
  readonly optionsFrom?: string;
  /** Increment 147, grid column: the people the response is about (e.g. the SAFE-C child grid). */
  readonly subject?: boolean;
  /**
   * Increment 147, grid column: read-only, shown from an attribute of the person chosen in another
   * column of the row (the host supplies `age`, `clientId`, …). Increment 183: `editable` keeps the
   * cell editable — the chosen person's value fills it, and the user may change or enter it.
   */
  readonly fillFrom?: { readonly column: string; readonly attribute: string; readonly editable?: boolean };
  /** Increment 147, grid: the rows a new response starts with, from a host context list (`case.members`). */
  readonly prefillRows?: string;
  /** Increment 147, guidance: a reference table (e.g. the MFIRA scored risk levels). */
  readonly table?: { readonly columns: readonly string[]; readonly rows: readonly (readonly string[])[] };
  /**
   * Increment 183, guidance: a live read-only summary of the answers in these sections (CJAMS Plan
   * of Safe Care Section V "the details entered in Sections I to IV").
   */
  readonly summaryOf?: readonly string[];
  /**
   * Increment 203: required only while the condition holds (e.g. a comment when its rating is 1–3:
   * `{ field: 'item1', between: [1, 3] }`). On a grid column or a repeating section's field the
   * condition names fields of the same row.
   */
  readonly requiredWhen?: FieldCondition;
  /** Increment 203, rating: the points of the scale, in order. */
  readonly scale?: {
    readonly anchors: readonly RatingAnchor[];
    /** Show each point's number with its label (a 0–3 scale); words only when false (No … Yes). */
    readonly showValues?: boolean;
  };
  /** Increment 203, checklist: the documents. */
  readonly documents?: readonly ChecklistDocument[];
  /** Increment 203, checklist: each document offers an upload (the renderer asks the host). */
  readonly uploads?: boolean;
  /** Increment 212: the answer a new response starts with (a CANS strength row starts at 3). */
  readonly default?: FieldValue;
  /** Increment 212: shown indented under the row before it (a CANS sub-item, e.g. under Runaway). */
  readonly indent?: boolean;
  /**
   * 2026-11-06 (record mockup): presentation only. Forms lay their fields out in two columns at wide
   * widths; `'full'` makes this field span both (long text, grids and repeaters always do).
   */
  readonly width?: 'full';
}

export interface SectionDefinition {
  readonly key: string;
  readonly label: string;
  readonly fields: readonly FieldDefinition[];
  /**
   * Increment 203: the step's icon (a USWDS sprite name) in a stepper form. Required on every
   * section of a stepper form (product owner: every menu item has an icon).
   */
  readonly icon?: string;
  /** Increment 203: the Approval step; in a stepper form it can only be the last section. */
  readonly approval?: boolean;
  /** Increment 203: the section repeats once per person (A-15). */
  readonly repeat?: RepeatConfig;
  /** Increment 203: a repeating section needs at least one entry. */
  readonly required?: boolean;
  /**
   * Increment 212: a required repeating section needs no entry while any of these checkboxes of
   * the form is ticked (CANS "No caregiver to identify").
   */
  readonly requiredUnless?: readonly string[];
}

/**
 * Increment 146: a fact the form derives from its answers for a decision table (rules are data):
 * - anyOf: true when any of the fields equals the value;
 * - filled: true when the field has an answer;
 * - signedByAll: true when the grid has a row and every row is signed — a drawn signature, a row
 *   still to be signed (no `notSigning` box ticked; the required check stops it being submitted
 *   unsigned), or a ticked `counts` box (configuration: which of refused / unavailable / uploaded
 *   counts as signed; none by default, so only a drawn signature counts).
 */
export type FactRule =
  | { readonly anyOf: readonly string[]; readonly equals: FieldValue }
  | { readonly filled: string }
  | {
      readonly signedByAll: {
        readonly grid: string;
        readonly signature: string;
        readonly notSigning: readonly string[];
        readonly counts: readonly string[];
      };
    };

/**
 * Increment 147 (CJAMS MFIRA neglect/abuse index): each item's points come from a decision table
 * (inputs item, answer; one output per score column), summed per column; the totals give a level from
 * a second table (inputs: the column keys). The level is a form fact named `fact`, so a decision field
 * (the final risk level) can use it. Hidden fields score nothing.
 */
export interface ScoringConfig {
  /** Points table key: inputs ['item', 'answer'], outputs the column keys. */
  readonly points: string;
  /**
   * Increment 208: `average` makes the column's total the mean of the answers that score in it
   * (points above 0), to one decimal: a per-domain average (Life Skills) instead of a sum.
   */
  readonly columns: readonly { readonly key: string; readonly label: string; readonly average?: boolean }[];
  /** The scored items: the field the row is shown with, and the fields whose answers count. */
  readonly items: readonly { readonly key: string; readonly fields: readonly string[] }[];
  /** Level table key: inputs = the column keys, output `level`. */
  readonly level: string;
  /** The fact name the level is given to the form's decision table as. */
  readonly fact: string;
  /** The effective tables, attached by the server when it serves the form (for the live display). */
  readonly resolved?: { readonly points?: DecisionTable; readonly level?: DecisionTable };
}

export interface FormDefinition {
  readonly key: string;
  readonly version: number;
  readonly sections: readonly SectionDefinition[];
  /** Increment 146: the facts a decision field's table is evaluated with. */
  readonly facts?: Readonly<Record<string, FactRule>>;
  /** Increment 147: live item scores, totals and a scored level. */
  readonly scoring?: ScoringConfig;
  /**
   * Increment 203 (A-9): the sections are steps — a vertical step list with icons, one section at a
   * time, a draft save per step and a sticky action bar. Every section then needs an `icon`.
   */
  readonly stepper?: boolean;
  /** Increment 212: a read-only summary of the rated answers (the CANS Summary Sheet). */
  readonly ratingSummary?: RatingSummaryConfig;
}

/** Increment 212: where a summary row's rated answers come from. */
export interface RatingSummarySource {
  /** The rating fields (of the form, or of each entry of `section`). */
  readonly fields: readonly string[];
  /** A repeating section: each entry's ratings count, labelled with `suffix`. */
  readonly section?: string;
  /** Added to the item's label (" - CCG"); `{n}` is the entry's number (" - PP{n}"). */
  readonly suffix?: string;
}

/** Increment 212: one row of a rating summary — the rated items whose rating is one of `values`. */
export interface RatingSummaryRow {
  readonly key: string;
  readonly label: string;
  /** The heading the row is shown under (e.g. "Actionable Needs"). */
  readonly group: string;
  readonly values: readonly number[];
  readonly sources: readonly RatingSummarySource[];
  /** The row counts towards the actionable needs (2 = action, 3 = immediate). */
  readonly actionable?: 'action' | 'immediate';
}

/** Increment 212: an output of the summary's rule, with the form field a person may enter instead. */
export interface RatingSummaryOutput {
  readonly key: string;
  readonly label: string;
  /** The code table that labels the value. */
  readonly codeTable: string;
  /** The form field whose answer, when given, is used instead of the rule's value (manual entry). */
  readonly manual: string;
}

/** Increment 212: the rating summary's rows and its optional rule box (the CANS QI box). */
export interface RatingSummaryConfig {
  readonly rows: readonly RatingSummaryRow[];
  readonly rule?: {
    readonly label: string;
    /** Decision table key: inputs are row keys (the number of items each lists); outputs as below. */
    readonly table: string;
    readonly outputs: readonly RatingSummaryOutput[];
    /** The effective table, attached by the server when it serves the form. */
    readonly resolved?: DecisionTable;
  };
}

export type FormResponse = Readonly<Record<string, FieldValue | undefined>>;

/** Resolves allowed option keys for a code table; supplied by the host (config module or cache). */
export type OptionResolver = (codeTable: string) => readonly string[];
