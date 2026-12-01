import type { FormDefinition } from '@ccwis/engine-forms';
import { CASE, PERSONS } from './fixtures-cps-ir';

/**
 * Increment 147: compact synthetic MFIRA and SAFE-C forms as the server serves them (scoring and
 * decision tables attached), and a case with a draft MFIRA and a SAFE-C waiting for review.
 */
const ANY = { any: true } as const;

export const MFIRA_FORM: { definition: FormDefinition; version: number } = {
  version: 2,
  definition: {
    key: 'cps-ir.mfira',
    version: 2,
    facts: { policy: { anyOf: ['po1'], equals: 'yes' } },
    scoring: {
      points: 'assessment.mfira-points',
      columns: [
        { key: 'neglect', label: 'Neglect Score' },
        { key: 'abuse', label: 'Abuse Score' },
      ],
      items: [
        { key: 'currentReport', fields: ['currentReport'] },
        { key: 'priorCps', fields: ['priorCps'] },
        { key: 'substance', fields: ['substance', 'drugsStatus'] },
      ],
      level: 'assessment.mfira-level',
      fact: 'scored',
      resolved: {
        points: {
          key: 'assessment.mfira-points',
          version: 2,
          hitPolicy: 'FIRST',
          inputs: ['item', 'answer'],
          outputs: ['neglect', 'abuse'],
          rules: [
            { id: 'a', when: [{ eq: 'currentReport' }, { eq: 'neglect' }], then: { neglect: 1, abuse: 0 } },
            { id: 'b', when: [{ eq: 'priorCps' }, { eq: 'yes' }], then: { neglect: 1, abuse: 0 } },
            { id: 'c', when: [{ eq: 'drugsStatus' }, { eq: 'not-engaged' }], then: { neglect: 0, abuse: 1 } },
            { id: 'z', when: [ANY, ANY], then: { neglect: 0, abuse: 0 } },
          ],
        },
        level: {
          key: 'assessment.mfira-level',
          version: 1,
          hitPolicy: 'FIRST',
          inputs: ['neglect', 'abuse'],
          outputs: ['level'],
          rules: [
            { id: 'm', when: [{ gte: 2 }, ANY], then: { level: 'moderate' } },
            { id: 'l', when: [ANY, ANY], then: { level: 'low' } },
          ],
        },
      },
    },
    sections: [
      {
        key: 'household',
        label: 'Family and Household Composition',
        fields: [
          {
            key: 'initiatedOn',
            label: 'Date Time Assessment Initiated',
            type: 'datetime',
            required: true,
            prefill: 'now',
          },
          {
            key: 'headOfHousehold',
            label: 'Head Of Household Name',
            type: 'text',
            prefill: 'case.headOfHousehold',
            readOnly: true,
          },
          {
            key: 'caseId',
            label: 'CPS/Service Case ID',
            type: 'text',
            prefill: 'case.number',
            readOnly: true,
          },
          {
            key: 'members',
            label: 'Household members',
            type: 'grid',
            addLabel: 'ADD NEW MEMBER',
            prefillRows: 'case.members',
            columns: [
              { key: 'name', label: 'Name', type: 'text', required: true },
              { key: 'dob', label: 'DOB', type: 'date' },
              { key: 'relationship', label: 'Relationship', type: 'text' },
              { key: 'caregiver', label: 'Primary Caregiver', type: 'select', codeTable: 'mfira-caregiver' },
            ],
          },
        ],
      },
      {
        key: 'index',
        label: 'Neglect/Abuse Index',
        fields: [
          {
            key: 'currentReport',
            label: '1. Current Report is for',
            type: 'radio',
            codeTable: 'mfira-current-report',
          },
          { key: 'priorCps', label: '2. Prior CPS Response (IR/AR)', type: 'radio', codeTable: 'yes-no' },
          {
            key: 'substance',
            label: '12. Primary caregiver has past or current alcohol or substance abuse problem',
            type: 'radio',
            codeTable: 'yes-no',
          },
          {
            key: 'substanceKinds',
            label: 'Alcohol or drugs',
            type: 'multiselect',
            codeTable: 'mfira-substance',
            visibleWhen: { field: 'substance', equals: 'yes' },
          },
          {
            key: 'drugsStatus',
            label: 'Drugs (Select one)',
            type: 'radio',
            codeTable: 'mfira-treatment-status',
            visibleWhen: { field: 'substanceKinds', includes: 'drugs' },
          },
        ],
      },
      {
        key: 'overrides',
        label: 'Scoring and Overrides',
        fields: [
          {
            key: 'scoredLevels',
            label: 'SCORED RISK LEVEL',
            type: 'guidance',
            table: {
              columns: ['Neglect Score', 'Abuse Score', 'Risk Level'],
              rows: [
                ['0–1', '0–1', 'Low'],
                ['2–4', '2–4', 'Moderate'],
              ],
            },
          },
          { key: 'po1', label: '1. Synthetic policy override', type: 'radio', codeTable: 'yes-no' },
          {
            key: 'finalRiskLevel',
            label: 'FINAL RISK LEVEL',
            type: 'decision',
            codeTable: 'risk-level',
            decision: {
              table: 'assessment.mfira-final',
              output: 'level',
              manual: [],
              resolved: {
                key: 'assessment.mfira-final',
                version: 1,
                hitPolicy: 'FIRST',
                inputs: ['scored', 'policy'],
                outputs: ['level'],
                rules: [
                  { id: 'p', when: [ANY, { eq: true }], then: { level: 'very-high' } },
                  { id: 'm', when: [{ eq: 'moderate' }, ANY], then: { level: 'moderate' } },
                  { id: 'l', when: [ANY, ANY], then: { level: 'low' } },
                ],
              },
            },
          },
        ],
      },
      {
        key: 'approval',
        label: 'Approval',
        fields: [
          {
            key: 'workerName',
            label: 'Case Worker Name',
            type: 'text',
            prefill: 'user.name',
            readOnly: true,
          },
          { key: 'caseworkerSignature', label: 'Case Worker Signature', type: 'signature' },
        ],
      },
    ],
  },
};

export const SAFE_C_GRID_FORM: { definition: FormDefinition; version: number } = {
  version: 2,
  definition: {
    key: 'cps-ir.safe-c',
    version: 2,
    sections: [
      {
        key: 'header',
        label: 'SAFETY ASSESSMENT',
        fields: [
          {
            key: 'children',
            label: 'Children assessed',
            type: 'grid',
            addLabel: '+ ADD ANOTHER',
            minRows: 1,
            requiredMessage: 'Please enter valid child info',
            columns: [
              {
                key: 'child',
                label: 'Child Name',
                type: 'select',
                optionsFrom: 'case.children',
                subject: true,
                required: true,
              },
              { key: 'age', label: 'Age', type: 'text', fillFrom: { column: 'child', attribute: 'age' } },
              {
                key: 'clientId',
                label: 'Client ID',
                type: 'text',
                fillFrom: { column: 'child', attribute: 'clientId' },
              },
            ],
          },
          {
            key: 'initiatedOn',
            label: 'Date Time Assessment Initiated',
            type: 'datetime',
            required: true,
            prefill: 'now',
          },
          { key: 'caseId', label: 'CPS/Case ID', type: 'text', prefill: 'case.number', readOnly: true },
          {
            key: 'relationship',
            label: 'Relationship',
            type: 'text',
            prefill: 'case.headOfHouseholdRelationship',
            readOnly: true,
          },
          { key: 'caregivers', label: 'Caregiver(S)', type: 'multiselect', optionsFrom: 'case.persons' },
        ],
      },
    ],
  },
};

export const ASSESSMENT_CODES: Record<string, { key: string; label: string }[]> = {
  'yes-no': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
  ],
  'mfira-current-report': [
    { key: 'neglect', label: 'Neglect' },
    { key: 'abuse', label: 'Abuse' },
  ],
  'mfira-substance': [
    { key: 'alcohol', label: 'Alcohol' },
    { key: 'drugs', label: 'Drugs' },
  ],
  'mfira-treatment-status': [
    { key: 'in-treatment', label: 'Currently in treatment' },
    { key: 'not-engaged', label: 'Not engaged in treatment' },
    { key: 'unknown', label: 'Unknown treatment status' },
  ],
  'mfira-caregiver': [
    { key: 'primary', label: 'Primary caregiver' },
    { key: 'secondary', label: 'Secondary caregiver' },
  ],
  'risk-level': [
    { key: 'low', label: 'Low' },
    { key: 'moderate', label: 'Moderate' },
    { key: 'high', label: 'High' },
    { key: 'very-high', label: 'Very high' },
  ],
  'relationship-type': [{ key: 'parent', label: 'Mother' }],
  'assessment-type': [
    { key: 'safe-c', label: 'Safety Assessment' },
    { key: 'mfira', label: 'Family Risk Assessment' },
    { key: 'safety', label: 'Safety Assessment: CPS Response' },
    { key: 'risk', label: 'Risk Assessment: CPS Response' },
  ],
};

/** The case with a draft MFIRA and a SAFE-C another worker sent, waiting for review. */
export const ASSESSMENT_CASE = {
  ...CASE,
  intakeSummary: { ...CASE.intakeSummary, headOfHouseholdPersonId: PERSONS.parent.id },
  assessmentCatalogue: CASE.assessmentCatalogue.map((e) =>
    e.template === 'mfira' ? { ...e, reviewedDate: true } : e,
  ),
  assessments: [
    {
      id: 'as-mfira',
      type: 'mfira',
      childPersonId: null,
      childPersonIds: [],
      result: null,
      status: 'draft',
      version: 1,
      createdAt: CASE.assessments[0]!.createdAt,
      updatedAt: CASE.assessments[0]!.createdAt,
      createdBy: 'syn-user-0001',
      createdByName: 'SYN Case Worker',
      submittedAt: null,
      formKey: 'cps-ir.mfira',
      answers: { currentReport: 'neglect' },
      history: [{ at: CASE.assessments[0]!.createdAt, by: 'SYN Case Worker', status: 'drafted' }],
    },
    {
      id: 'as-safe-c',
      type: 'safe-c',
      childPersonId: PERSONS.child.id,
      childPersonIds: [PERSONS.child.id],
      result: 'safe',
      status: 'submitted',
      version: 2,
      createdAt: CASE.assessments[0]!.createdAt,
      updatedAt: CASE.assessments[0]!.createdAt,
      createdBy: 'syn-user-0002',
      createdByName: 'SYN Other Worker',
      submittedAt: CASE.assessments[0]!.createdAt,
      routedTo: 'syn-user-0001',
      routedToName: 'SYN Admin One',
      formKey: 'cps-ir.safe-c',
      answers: {
        children: [{ child: PERSONS.child.id, age: '2', clientId: 'P-26-00001' }],
        caseId: 'CPS-26-00001',
      },
      history: [
        { at: CASE.assessments[0]!.createdAt, by: 'SYN Other Worker', status: 'drafted' },
        { at: CASE.assessments[0]!.createdAt, by: 'SYN Other Worker', status: 'submitted' },
      ],
    },
  ],
};
