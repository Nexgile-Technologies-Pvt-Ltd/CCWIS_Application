import { CASE, PERSONS } from './fixtures-cps-ir';

/**
 * Increment 153 (CJAMS CPS-IR allegations and findings, video 1 @62m00s–68m52s): a neglect case with
 * a recorded allegation, an indicated finding with its elements, explanations, an audit grid and the
 * code tables and forms the screens use. Synthetic data only.
 */
const ALLEGATION = {
  id: 'al-153',
  victimParticipantId: 'pa-1',
  maltreatorParticipantId: 'pa-2',
  type: 'neglect',
  incidentDate: '2026-10-07',
  victimPersonId: PERSONS.child.id,
  maltreatorPersonId: PERSONS.parent.id,
  finding: { finding: 'indicated', rationale: '', findingDate: '2026-10-08' },
  detail: {
    version: 2,
    notApplicable: false,
    location: "SYN: the child's residence",
    otherJurisdiction: false,
    incidentStart: '2026-10-07',
    incidentEnd: null,
    incidentTime: null,
    approximate: false,
    injuryAreas: [],
    maltreatmentCharacteristics: ['lack-of-supervision', 'nutritional-deprivation'],
    injuryCharacteristics: [],
    injuryComment: null,
    characteristicsComment: null,
    providerInvolved: false,
    fatalityContributing: false,
  },
};

const ENTRY = {
  updatedOn: '2026-10-08T18:04:00.000Z',
  updatedBy: 'SYN Case Worker',
  field: 'Findings',
  current: 'Indicated',
  previous: 'Unsubstantiated',
};

export const FINDINGS_CASE = {
  ...CASE,
  id: '0199c000-0000-7000-8000-0000000153c1',
  caseNumber: 'CPS-26-00153',
  relationships: [
    {
      id: 'rel-153',
      personAId: PERSONS.parent.id,
      personBId: PERSONS.child.id,
      type: 'parent',
      aToB: 'Biological Mother',
      bToA: 'Biological Child',
    },
  ],
  allegations: [ALLEGATION],
  findingForms: {
    elements: {
      [ALLEGATION.id]: {
        formKey: 'cps-ir.finding-neglect-indicated',
        answers: { failure: 'SYN: left alone for long periods.', circumstances: ['harm'] },
      },
    },
    explanations: { formKey: 'cps-ir.findings-explanations', answers: null },
    byAllegation: { [ALLEGATION.id]: { victims: 'SYN: the child said no one came home.' } },
    audit: { [ALLEGATION.id]: [ENTRY] },
    choices: {
      [ALLEGATION.id]: {
        indicated: 'cps-ir.finding-neglect-indicated',
        unsubstantiated: 'cps-ir.finding-elements',
        'ruled-out': '',
      },
    },
  },
  recommendation: null,
  completionStatus: null,
};

export const ALLEGATION_HISTORY = [
  {
    updatedOn: '2026-10-08T17:55:00.000Z',
    updatedBy: 'SYN Case Worker',
    field: 'Maltreatment Characteristics',
    current: 'Lack of Supervision, Nutritional Deprivation',
    previous: 'Lack of Supervision',
  },
];

export const FINDINGS_CODES: Record<string, { key: string; label: string }[]> = {
  'maltreatment-characteristic': [
    { key: 'confinement', label: 'Confinement' },
    { key: 'lack-of-supervision', label: 'Lack of Supervision' },
    { key: 'nutritional-deprivation', label: 'Nutritional Deprivation' },
  ],
  'injury-area': [
    { key: 'head', label: 'Head' },
    { key: 'arms', label: 'Arms' },
  ],
  'injury-characteristic': [
    { key: 'bruise', label: 'Bruise' },
    { key: 'none-apparent', label: 'None Apparent' },
  ],
  'finding-neglect-circumstance': [
    { key: 'harm', label: 'Harm to a child' },
    { key: 'substantial-risk', label: 'During the incident, a substantial risk of harm to a child' },
  ],
  'cps-completion-status': [{ key: 'completed', label: 'Completed' }],
  'cps-recommendation': [
    { key: 'recommend-for-closure', label: 'Recommend for closure' },
    { key: 'recommend-for-transfer', label: 'Recommend for Transfer' },
  ],
};

const text = (key: string, label: string) => ({ key, label, type: 'textarea', maxLength: 8000 });

export const FINDINGS_FORMS: Record<string, unknown> = {
  '/work/forms/cps-ir.finding-neglect-indicated': {
    version: 1,
    definition: {
      key: 'cps-ir.finding-neglect-indicated',
      version: 1,
      sections: [
        {
          key: 'elements',
          label: 'Neglect indicated',
          fields: [
            {
              key: 'intro',
              label: '',
              type: 'guidance',
              text: 'It is the professional assessment of this worker that neglect occurred because the evidence supports all of the following elements:',
            },
            text('failure', '1) A failure to provide proper care including leaving a child unattended'),
            text('causedBy', '2) The failure was caused by a parent or caregiver'),
            {
              key: 'childBirthDate',
              label: "3) The victim was a child (child's DOB)",
              type: 'date',
              prefill: 'victim.birthDate',
              readOnly: true,
            },
            {
              key: 'circumstances',
              label: '4) Circumstances including the nature, extent, and cause of the alleged neglect',
              type: 'multiselect',
              codeTable: 'finding-neglect-circumstance',
            },
            text('circumstancesNarrative', 'Describe the harm or the substantial risk of harm'),
          ],
        },
      ],
    },
  },
  '/work/forms/cps-ir.findings-explanations': {
    version: 2,
    definition: {
      key: 'cps-ir.findings-explanations',
      version: 2,
      sections: [
        {
          key: 'explanations',
          label: 'Explanations',
          fields: [
            text('victims', 'Alleged Victim(s) Explanation: (account of what occurred)'),
            text('siblings', 'Sibling(s) Explanation: (account of what occurred)'),
            text('collateral', 'Collateral Interviews (… All interviews must be documented in Contacts)'),
          ],
        },
      ],
    },
  },
};

export const FINDINGS_ROUTES: Record<string, unknown> = {
  [`/investigation/cases/${FINDINGS_CASE.id}`]: FINDINGS_CASE,
  [`/investigation/cases/${FINDINGS_CASE.id}/allegations/${ALLEGATION.id}/history`]: ALLEGATION_HISTORY,
  ...FINDINGS_FORMS,
};
