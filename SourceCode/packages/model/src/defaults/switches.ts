import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * Agency switches decided on 9 October 2026 (docs/briefs/po-decisions-2026-10-09.md; increment 24):
 * policy choices are configuration, with the product's previous behaviour as the default.
 */

/** Which address fields a confidential address hides from staff without the sensitive permission (Q10-3). */
export const CONFIDENTIAL_ADDRESS: DecisionTable = {
  key: 'person.confidential-address',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['field'],
  outputs: ['hidden'],
  rules: [
    { id: 'line1', when: [{ eq: 'line1' }], then: { hidden: true } },
    { id: 'line2', when: [{ eq: 'line2' }], then: { hidden: true } },
    { id: 'city', when: [{ eq: 'city' }], then: { hidden: true } },
    { id: 'postal', when: [{ eq: 'postalCode' }], then: { hidden: true } },
    { id: 'county', when: [{ eq: 'county' }], then: { hidden: false } },
    { id: 'state', when: [{ eq: 'state' }], then: { hidden: false } },
  ],
};

/** Which approvals the after-hours rule covers (Q9-2; the after-hours permission is RBAC). */
export const AFTER_HOURS_APPROVALS: DecisionTable = {
  key: 'casework.after-hours-approvals',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['kind'],
  outputs: ['applies'],
  rules: [
    { id: 'removal', when: [{ eq: 'casework.removal' }], then: { applies: true } },
    { id: 'placement', when: [{ eq: 'casework.placement' }], then: { applies: false } },
    { id: 'exit', when: [{ eq: 'casework.removal-exit' }], then: { applies: false } },
    { id: 'other', when: [{ any: true }], then: { applies: false } },
  ],
};

/** The day of the month from which a child in care without this month's visit is flagged (Q18-3). */
export const VISIT_ALERT: DecisionTable = {
  key: 'casework.visit-alert',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [{ id: 'alert-day', when: [{ eq: 'alert-day' }], then: { value: 20 } }],
};

/** Badges on the case header and in case lists (Q16-3). */
export const CASE_BADGES: DecisionTable = {
  key: 'casework.case-badges',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['badge'],
  outputs: ['shown'],
  rules: [
    { id: 'icwa', when: [{ eq: 'icwa' }], then: { shown: true } },
    { id: 'other', when: [{ any: true }], then: { shown: false } },
  ],
};

/** Identifier types a child in care should have on record; a missing one shows an icon (Q10-2). */
export const REQUIRED_IDENTIFIERS: DecisionTable = {
  key: 'person.required-identifiers',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['context'],
  outputs: ['types'],
  rules: [
    { id: 'in-care', when: [{ eq: 'child-in-care' }], then: { types: 'ssn,medicaid' } },
    { id: 'other', when: [{ any: true }], then: { types: '' } },
  ],
};

/**
 * Screen layout (increment 116; product owner 2026-10-21): how record pages show their sections.
 * 'vertical' is a menu down the left-hand side (the default); 'horizontal' is a row of tabs.
 */
export const UI_LAYOUT: DecisionTable = {
  key: 'ui.layout',
  // v2 (increment 126, CJAMS session timeout warning): minutes without activity before the user is
  // signed out, and how many minutes before that the warning shows. v3 (increment 145, CJAMS
  // Supervisor List "AGENCY"): the agency's short name; empty = the initials of the agency name.
  // v4 (increment 157, CJAMS "Contact Support" tab on every page): the agency's help desk e-mail,
  // telephone and hours. Empty by default: each agency records its own help desk.
  // v5 (Missouri RFP, 2026-11-10): the agency's default colour theme (a theme id, e.g. missouri),
  // used until a user picks one; empty = the product default (blue). Set by a client pack.
  version: 5,
  hitPolicy: 'FIRST',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'section-menu', when: [{ eq: 'section-menu' }], then: { value: 'vertical' } },
    { id: 'idle-minutes', when: [{ eq: 'idle-minutes' }], then: { value: 30 } },
    { id: 'idle-warning-minutes', when: [{ eq: 'idle-warning-minutes' }], then: { value: 2 } },
    { id: 'agency-short-name', when: [{ eq: 'agency-short-name' }], then: { value: '' } },
    { id: 'support-email', when: [{ eq: 'support-email' }], then: { value: '' } },
    { id: 'support-phone', when: [{ eq: 'support-phone' }], then: { value: '' } },
    { id: 'support-hours', when: [{ eq: 'support-hours' }], then: { value: '' } },
    { id: 'default-theme', when: [{ eq: 'default-theme' }], then: { value: '' } },
    { id: 'other', when: [{ any: true }], then: { value: '' } },
  ],
};

/**
 * Increment 157 (CJAMS header HELP drop-down, video 1 f0004): the entries of the HELP menu, one rule
 * per entry in menu order, each with a label and a link (https or a path in the application). The
 * video never opens the menu, so the product ships no entries; each agency adds its own (user
 * guides, training, policy manuals) through a change package.
 */
export const UI_HELP_LINKS: DecisionTable = {
  key: 'ui.help-links',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['menu'],
  outputs: ['label', 'url'],
  rules: [],
};

/**
 * Increment 224 (intake redesign, docs/design/intake-mockups-2026-11-05.md): the "Useful links" card
 * on the right rail of the Workspace and the intake list. One rule per link in order, each with a
 * label, a link (https or a path in the application) and an icon of the USWDS sprite (anything
 * else shows the link icon). Empty by default, so the card is hidden; each agency adds its own
 * (screening guidelines, policy, forms, training) through a change package, like the Help menu.
 */
export const UI_USEFUL_LINKS: DecisionTable = {
  key: 'ui.useful-links',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['card'],
  outputs: ['label', 'url', 'icon'],
  rules: [],
};

/**
 * Mockups 2026-11-06 (caseworker Workspace): the High / Medium / Low pill on a work queue row. The
 * queue's tasks carry no priority of their own, so it comes from the days until the due date:
 * fewer than `high-below-days` (0: already overdue) is High, up to `medium-within-days` (14) is
 * Medium, and later is Low. A row without a due date has no pill. Defaults to confirm with the
 * product owner (question raised 2026-11-06); each agency may change them through a change package.
 */
export const UI_TASK_PRIORITY: DecisionTable = {
  key: 'ui.task-priority',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'high-below-days', when: [{ eq: 'high-below-days' }], then: { value: 0 } },
    { id: 'medium-within-days', when: [{ eq: 'medium-within-days' }], then: { value: 14 } },
    { id: 'other', when: [{ any: true }], then: { value: '' } },
  ],
};

export const SWITCH_RULES = [
  UI_LAYOUT,
  UI_HELP_LINKS,
  UI_USEFUL_LINKS,
  UI_TASK_PRIORITY,
  CONFIDENTIAL_ADDRESS,
  AFTER_HOURS_APPROVALS,
  VISIT_ALERT,
  CASE_BADGES,
  REQUIRED_IDENTIFIERS,
] as const;
