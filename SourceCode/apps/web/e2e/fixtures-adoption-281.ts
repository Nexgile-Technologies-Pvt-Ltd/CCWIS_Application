import { ADOPTION_STEPPER_RECOMMENDED } from './fixtures-adoption';

/** Increment 281: the planning sub-steps of ADOPTION_PLACED, the worker's view (nothing saved yet). */
const subStep = (key: string, order: number, label: string, required: boolean, complete: boolean) => ({
  key,
  order,
  label,
  required,
  complete,
});
export const ADOPTION_STEPPER_PLANNING = {
  ...ADOPTION_STEPPER_RECOMMENDED,
  disclosureStatus: 'none',
  pendingApprovals: [],
  planning: {
    answers: {},
    disclosure: null,
    disclosureMissing: 3,
    subSteps: [
      subStep('efforts', 1, 'Adoption efforts', true, false),
      subStep('ties', 2, 'Emotional ties', true, false),
      subStep('narrative', 3, 'Narrative', true, false),
      subStep('aca', 4, 'Applicable child assessment', false, true),
      subStep('disclosure', 5, 'Disclosure checklist', true, false),
    ],
    notices: [
      {
        key: 'resource-home',
        message:
          'Please verify that the child is in a resource home. If not, complete the placement referral and send it to the placement unit.',
      },
      {
        key: 'reasonable-efforts',
        message: "Please complete the 'Reasonable efforts' section of the family planning document.",
      },
    ],
    aca: {
      id: '0199c000-0000-7000-8000-0000000000c1',
      status: 'approved',
      statusLabel: 'Approved',
      decision: 'non-applicable',
      decisionLabel: 'Non-applicable child',
      approvedBy: '0199c000-0000-7000-8000-0000000000f9',
      approvedByName: 'SYN IV-E Supervisor',
      approvedAt: '2026-11-04T16:00:00Z',
    },
    approval: {
      status: 'none',
      submittedByName: null,
      submittedAt: null,
      decidedByName: null,
      decidedAt: null,
      note: null,
    },
    editable: true,
    decision: null,
  },
};

/** The same planning with the supervisor: submitted, read-only, the approval to decide on the page. */
export const ADOPTION_STEPPER_PLANNING_REVIEW = {
  ...ADOPTION_STEPPER_PLANNING,
  canWork: false,
  disclosureStatus: 'submitted',
  pendingApprovals: [
    { kind: 'casework.adoption-disclosure', label: 'Adoption checklist review', stop: 'adoption-planning' },
  ],
  planning: {
    ...ADOPTION_STEPPER_PLANNING.planning,
    disclosure: { disclosedOn: '2026-11-01', disclosedTo: 'SYN prospective adoptive parents', undiagnosed: 'yes' },
    disclosureMissing: 0,
    approval: {
      status: 'submitted',
      submittedByName: 'SYN Worker Lee',
      submittedAt: '2026-11-06T17:21:47Z',
      decidedByName: null,
      decidedAt: null,
      note: null,
    },
    editable: false,
    decision: { id: '0199c000-0000-7000-8000-0000000000d7', version: 1 },
  },
};

/** Increment 281: a small disclosure checklist v3 for the mocked page (the real one has 20 items). */
export const ADOPTION_DISCLOSURE_FORM_V3 = {
  definition: {
    key: 'casework.adoption-disclosure',
    version: 3,
    sections: [
      {
        key: 'disclosure',
        label: 'Disclosure details',
        fields: [
          { key: 'disclosedOn', label: 'Disclosure creation date', type: 'date', required: true },
          { key: 'disclosedTo', label: 'Person(s) information disclosed to', type: 'textarea', required: true },
        ],
      },
      {
        key: 'checklist',
        label: 'Disclosed checklist items',
        fields: [
          {
            key: 'undiagnosed',
            label:
              'Explain to the family that the child being placed may have undiagnosed mental, physical, or emotional problem',
            type: 'radio',
            codeTable: 'yes-no',
            required: true,
            requiredMessage: 'Please select Yes/No',
          },
          {
            key: 'nonIdentifying',
            label:
              'Provided the family with all available non identifying information on the birth of the child (in writing)',
            type: 'radio',
            codeTable: 'yes-no',
            required: true,
            requiredMessage: 'Please select Yes/No',
          },
        ],
      },
      {
        key: 'siblings',
        label: 'Siblings and documents',
        fields: [
          { key: 'siblingCount', label: 'Number of siblings', type: 'number', min: 0, max: 30 },
          {
            key: 'documentsList',
            label:
              'Please provide the list of documents pertaining to the child and the biological family uploaded to the documents',
            type: 'textarea',
          },
        ],
      },
    ],
  },
  version: 3,
};
