import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Contacts on a service case (data model §2 `contact`; reference `progressnote`; increment 18).
 * Which contact types count as the monthly caseworker visit with a child in care (title IV-B
 * §424(e); CFSR) is a decision table, so an agency can add, for example, video visits where its
 * policy allows them.
 */
export const CONTACT_VISIT_RULES: DecisionTable = {
  key: 'casework.contact-visit',
  // v2 (increment 24, Q18-1): video calls are listed; they count only if an agency changes this row.
  version: 2,
  hitPolicy: 'FIRST',
  inputs: ['type'],
  outputs: ['countsAsVisit'],
  rules: [
    { id: 'in-person', when: [{ in: ['face-to-face', 'home-visit'] }], then: { countsAsVisit: true } },
    { id: 'video', when: [{ eq: 'video' }], then: { countsAsVisit: false } },
    { id: 'other', when: [{ any: true }], then: { countsAsVisit: false } },
  ],
};

export const CONTACT_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'contact-purpose',
    label: 'Purpose of the contact',
    values: [
      { key: 'case-management', label: 'Case management' },
      { key: 'caseworker-visit', label: 'Caseworker visit with the child' },
      { key: 'safety-check', label: 'Safety check' },
      { key: 'family-meeting', label: 'Family meeting' },
      { key: 'parent-child-visit', label: 'Parent and child visit' },
      { key: 'service-provider', label: 'Service provider follow-up' },
      { key: 'court-related', label: 'Court related' },
      { key: 'kinship-navigation', label: 'Kinship navigation services' },
      { key: 'post-placement-visit', label: 'Post-placement visit (adoption)' },
      // Increment 89: CJAMS values seen in the training videos (the full list is not in the sources).
      { key: 'cps', label: 'CPS' },
      { key: 'biological-family-visits', label: 'Biological family visits' },
      { key: 'apgrb-meeting', label: 'APGRB meeting' },
      { key: 'adoption-review-committee', label: 'Adoption review committee' },
      { key: 'adoption-subsidy', label: 'Adoption subsidy' },
      { key: 'advocacy', label: 'Advocacy' },
      { key: 'affidavit-of-disclosure', label: 'Affidavit of disclosure' },
      { key: 'appeal-conference', label: 'Appeal conference' },
      // Increment 150: more CJAMS values (v1 f1111 @37m00s, the Contact Purpose list opened).
      { key: 'assessment', label: 'Assessment' },
      { key: 'assessment-type', label: 'Assessment type' },
      { key: 'case-closure', label: 'Case closure' },
      { key: 'case-consultation', label: 'Case consultation' },
      { key: 'other', label: 'Other' },
    ],
  },
  {
    // Increment 89 (CJAMS contact location).
    key: 'contact-location',
    label: 'Where the contact took place',
    values: [
      { key: 'child-residence', label: 'Child residence' },
      { key: 'parent-residence', label: 'Parent residence' },
      { key: 'family-home', label: 'Family home' },
      { key: 'relative-home', label: 'Relative home' },
      { key: 'placement', label: 'Placement' },
      { key: 'school', label: 'School' },
      { key: 'hospital', label: 'Hospital or medical facility' },
      { key: 'agency-office', label: 'Agency office' },
      { key: 'community', label: 'Community' },
      // Increment 150: more CJAMS values (v1 f1246 @41m30s, the Contact Location list opened).
      { key: 'incident-location', label: 'Incident location' },
      { key: 'provider-location', label: "Provider's location" },
      { key: 'other', label: 'Other' },
    ],
  },
  {
    key: 'contact-direction',
    label: 'Initiated or received',
    values: [
      { key: 'initiated', label: 'Initiated' },
      { key: 'received', label: 'Received' },
    ],
  },
  {
    // Increment 150 (CJAMS Source, read-only on the note): where the note was written.
    key: 'contact-source',
    label: 'Source of the contact note',
    values: [
      { key: 'cps', label: 'CPS' },
      { key: 'service-case', label: 'Service case' },
    ],
  },
];

/** Increment 89: which contact types meet the CPS response (face-to-face) timer when they include a victim. */
export const FACE_TO_FACE_TYPES: DecisionTable = {
  key: 'investigation.face-to-face-types',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['type'],
  outputs: ['meetsResponse'],
  rules: [
    { id: 'initial', when: [{ eq: 'initial-face-to-face' }], then: { meetsResponse: true } },
    { id: 'face-to-face', when: [{ eq: 'face-to-face' }], then: { meetsResponse: true } },
    { id: 'home-visit', when: [{ eq: 'home-visit' }], then: { meetsResponse: true } },
    { id: 'other', when: [{ any: true }], then: { meetsResponse: false } },
  ],
};

/**
 * Increment 121 (CJAMS CPS-IR and CPS-AR): who must be seen face to face to meet the response, beyond
 * the alleged victims. CJAMS: the initial contact caregiver and all other children in the household.
 */
export const FACE_TO_FACE_SCOPE: DecisionTable = {
  key: 'investigation.face-to-face-scope',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'caregiver', when: [{ eq: 'initial-contact-caregiver' }], then: { value: true } },
    { id: 'household', when: [{ eq: 'household-children' }], then: { value: true } },
    { id: 'other', when: [{ any: true }], then: { value: false } },
  ],
};

/**
 * Increment 127: which contact purposes a CPS case offers. Adoption and out-of-home purposes belong
 * to service cases; an agency changes these rows to show or hide a purpose on a CPS case.
 */
export const CPS_CONTACT_PURPOSES: DecisionTable = {
  key: 'investigation.contact-purposes',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['purpose'],
  outputs: ['offered'],
  rules: [
    {
      id: 'service-case-only',
      when: [
        {
          in: [
            'post-placement-visit',
            'biological-family-visits',
            'apgrb-meeting',
            'adoption-review-committee',
            'adoption-subsidy',
            'affidavit-of-disclosure',
          ],
        },
      ],
      then: { offered: false },
    },
    { id: 'other', when: [{ any: true }], then: { offered: true } },
  ],
};

/**
 * Increment 150 (CJAMS Add Notes, v1 f0132 @38m20s; v3 f0096): which contact note fields are
 * required. CJAMS marks all of these with an asterisk; an agency may relax one by changing its row.
 * Fields: purposes, type, location, end-time, participants, direction (initiated or received),
 * outcome (attempted or completed), subjects, notes.
 */
export const CONTACT_REQUIRED_FIELDS: DecisionTable = {
  key: 'contacts.required-fields',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['field'],
  outputs: ['required'],
  rules: [
    {
      id: 'cjams-required',
      when: [
        {
          in: [
            'purposes',
            'type',
            'location',
            'end-time',
            'participants',
            'direction',
            'outcome',
            'subjects',
            'notes',
          ],
        },
      ],
      then: { required: true },
    },
    { id: 'other', when: [{ any: true }], then: { required: false } },
  ],
};

/**
 * Increment 150 (CJAMS "Contact Notes last saved successfully at ..."): how often an open, saved
 * note is saved again while the worker edits it, and how many notes a list page shows.
 */
export const CONTACT_NOTE_SETTINGS: DecisionTable = {
  key: 'contacts.settings',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [
    { id: 'autosave', when: [{ eq: 'autosave-seconds' }], then: { value: 30 } },
    { id: 'page-size', when: [{ eq: 'page-size' }], then: { value: 10 } },
    { id: 'other', when: [{ any: true }], then: { value: 0 } },
  ],
};

/**
 * Increment 189 (ADP-41, FD 07 ¶176): whose monthly caseworker visit a case type tracks. A service
 * case tracks its children in care; an adoption case (opened by Break the Link) tracks every child on
 * it, since the worker visits the adoptive family at least monthly until finalisation. FD 07 calls
 * this a Maryland requirement, so it is a product default an agency may turn off (Q189-4).
 */
export const CONTACT_VISIT_STANDARD: DecisionTable = {
  key: 'casework.visit-standard',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['caseType'],
  outputs: ['children'],
  rules: [
    { id: 'adoption', when: [{ eq: 'adoption' }], then: { children: 'all' } },
    { id: 'other', when: [{ any: true }], then: { children: 'in-care' } },
  ],
};

export const CONTACT_RULES = [
  CONTACT_VISIT_RULES,
  CONTACT_VISIT_STANDARD,
  FACE_TO_FACE_TYPES,
  FACE_TO_FACE_SCOPE,
  CPS_CONTACT_PURPOSES,
  CONTACT_REQUIRED_FIELDS,
  CONTACT_NOTE_SETTINGS,
] as const;
