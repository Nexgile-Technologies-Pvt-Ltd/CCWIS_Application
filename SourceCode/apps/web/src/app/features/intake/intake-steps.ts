import { type IconName, type SectionMenuGroup, ungrouped } from '@ccwis/design/menu';
import { relationshipMissing } from './relationship-reminder';

export interface IntakeTab {
  readonly key: string;
  readonly label: string;
}

export const CPS_STEPS: IntakeTab[] = [
  { key: 'received', label: 'Report details' },
  { key: 'people', label: 'Persons involved' },
  // CPS-008 (client defects 2026-11): the narrative moved to Report details; this step holds the
  // incident details and the allegations.
  { key: 'happened', label: 'Allegations' },
  { key: 'safety', label: 'Safety' },
  { key: 'screening', label: 'Screening tool' },
  { key: 'review', label: 'Decision' },
];

/** Increment 114 (CJAMS intake Relationship tab), shown after Persons involved. */
export const RELATIONSHIP_TAB: IntakeTab = { key: 'relationships', label: 'Relationships' };

/** Increment 113 (CJAMS intake tabs Contact, Document): sections open at any time, before Decision. */
export const EXTRA_TABS: IntakeTab[] = [
  { key: 'contacts', label: 'Contacts' },
  { key: 'documents', label: 'Documents' },
  { key: 'history', label: 'History clearance' },
];

/** Purposes that open no case (information and referral): no allegations, no safety or screening. */
export const REQUEST_STEPS: IntakeTab[] = [
  { key: 'received', label: 'Report details' },
  { key: 'people', label: 'Persons involved (optional)' },
  { key: 'request', label: 'The request' },
  { key: 'review', label: 'Decision' },
];

/** The steps with Relationships after Persons involved and Contacts, Documents and History clearance before Decision. */
export function intakeTabs(steps: readonly IntakeTab[]): IntakeTab[] {
  const at = steps.findIndex((s) => s.key === 'people') + 1;
  const core = [...steps.slice(0, at), RELATIONSHIP_TAB, ...steps.slice(at, -1)];
  return [...core, ...EXTRA_TABS, steps[steps.length - 1]!];
}

/** Increment 137: History (submission history, comments, timeline), after Decision. */
export const RECORD_HISTORY_TAB: IntakeTab = { key: 'record-history', label: 'History' };

/**
 * Increment 137: the record's sections in the CJAMS order, with History last and counts on the
 * sections that hold a list ("Persons involved (3)"). The same list serves the draft and the
 * decided report, so both pages read alike.
 */
export function recordTabs(
  steps: readonly IntakeTab[],
  counts: Readonly<Record<string, number>>,
): IntakeTab[] {
  return [...intakeTabs(steps), RECORD_HISTORY_TAB].map((t) =>
    counts[t.key] === undefined ? t : { ...t, label: `${t.label} (${counts[t.key]})` },
  );
}

/** The counts shown on the tabs of a report. */
export function reportCounts(r: {
  participants: readonly unknown[];
  allegations: readonly unknown[];
  intake: { screens: boolean };
}): Record<string, number> {
  return {
    people: r.participants.length,
    ...(r.intake.screens ? { happened: r.allegations.length } : {}),
  };
}

/**
 * The steps a report walks (increment 137: shared by the draft and the decided report): screened
 * purposes the CPS steps, plus Request details when the purpose has a details form (ROA-CPS);
 * unscreened purposes (I&R, request for services) the request steps.
 */
export function stepsFor(r: {
  intake: { screens: boolean; detailsLabel?: string };
  details?: unknown;
  sdm?: unknown;
}): IntakeTab[] {
  // Increment 173: the purpose names its details tab (CJAMS "ROA CPS").
  const label = r.intake.detailsLabel;
  if (!r.intake.screens)
    return label ? REQUEST_STEPS.map((s) => (s.key === 'request' ? { ...s, label } : s)) : REQUEST_STEPS;
  // Increment 144 (CJAMS): with a screening tool, its response time decision holds the immediate
  // criteria and its mandatory questions the fatality, trafficking and provider answers: no Safety step.
  const cps = r.sdm ? CPS_STEPS.filter((s) => s.key !== 'safety') : CPS_STEPS;
  if (!r.details) return cps;
  const [first, ...rest] = cps;
  return [first!, { key: 'request', label: 'Request details' }, ...rest];
}

/**
 * Increment 200: each intake step's icon (every menu item has one; standing rule 2026-11-04). The
 * unit test checks that every step key has one and that each is in the sprite.
 */
export const STEP_ICONS: Readonly<Record<string, IconName>> = {
  received: 'info',
  request: 'mail_outline',
  people: 'people',
  relationships: 'groups',
  happened: 'report',
  safety: 'shield',
  screening: 'filter_alt',
  contacts: 'connect_without_contact',
  documents: 'file_present',
  history: 'search',
  review: 'verified',
  'record-history': 'history',
};

/** Which step a submit check belongs to (the "Ready to submit" checklist links and the step marks). */
export const CHECK_SECTION: Readonly<Record<string, string>> = {
  'has-person': 'people',
  'has-victim-and-maltreator': 'people',
  'has-allegation': 'happened',
  // CPS-008: the narrative is on Report details (a purpose without allegations: on the request step).
  'narrative-recorded': 'received',
  'incident-recorded': 'happened',
  'sdm-completed': 'screening',
  'reporter-recorded': 'received',
  'details-recorded': 'request',
  // CPS-022: the History Clearance Information is on the History clearance tab.
  'history-clearance-recorded': 'history',
  'delay-reason-when-late': 'review',
};

/**
 * The section a submit check belongs to among these tabs. CPS-008: a purpose without allegations
 * (information and referral, request for services) records its narrative on the request step.
 */
export function checkSection(key: string, tabs: readonly { key: string }[]): string | undefined {
  if (key === 'narrative-recorded' && !tabs.some((t) => t.key === 'happened'))
    return tabs.some((t) => t.key === 'request') ? 'request' : 'received';
  return CHECK_SECTION[key];
}

/**
 * Increment 200: the intake's numbered steps for `ds-section-menu`, one group without a heading.
 * A step shows a done tick when the page counts it complete, otherwise a missing-required mark
 * when one of the server's submit checks for that step is not met. Nothing else is fetched.
 */
export function intakeMenu(
  tabs: readonly IntakeTab[],
  done: readonly string[],
  checks: readonly { key: string; met: boolean }[],
): SectionMenuGroup[] {
  const missing = new Set(checks.filter((c) => !c.met).map((c) => checkSection(c.key, tabs)));
  // UI refresh 2026-11: a step with a submit check is mandatory (a red asterisk in the menu).
  const required = new Set(checks.map((c) => checkSection(c.key, tabs)));
  return ungrouped(
    tabs.map((t) => ({
      id: t.key,
      label: t.label,
      icon: STEP_ICONS[t.key] ?? 'list',
      ...(done.includes(t.key)
        ? { marks: { done: true, ...(required.has(t.key) ? { required: true } : {}) } }
        : missing.has(t.key)
          ? { marks: { missing: true } }
          : required.has(t.key)
            ? { marks: { required: true } }
            : {}),
    })),
  );
}

/**
 * CPS-006: the Relationships section is complete when at least two people are on the report, a
 * relationship is recorded among them, and every alleged victim is related to every alleged
 * maltreator (the reminder on Persons involved asks for exactly that).
 */
export function relationshipsDone(r: {
  readonly participants: readonly { readonly personId: string; readonly roles: readonly string[] }[];
  readonly relationships?: readonly { readonly personAId: string; readonly personBId: string }[];
}): boolean {
  const ids = new Set(r.participants.map((p) => p.personId));
  const among = (r.relationships ?? []).some((x) => ids.has(x.personAId) && ids.has(x.personBId));
  return ids.size > 1 && among && !relationshipMissing(r);
}
