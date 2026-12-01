import type { FormDefinition } from '@ccwis/engine-forms';
import { CASE, PERSONS } from './fixtures-cps-ir';

/**
 * Increment 146: a compact synthetic SAFE-C (two danger influences) with the section VI decision,
 * the section VII guidance, the safety plan grid and the signature grid, as the server serves it
 * (the decision field carries its effective table).
 */
const D = ['d1', 'd2'];
export const SAFE_C_FORM: { definition: FormDefinition; version: number } = {
  version: 2,
  definition: {
    key: 'cps-ir.safe-c',
    version: 2,
    facts: {
      danger1to16: { anyOf: D, equals: 'yes' },
      planSigned: {
        signedByAll: {
          grid: 'signers',
          signature: 'signature',
          notSigning: ['refused', 'unavailable', 'uploaded'],
          counts: [],
        },
      },
      reasonCannotAddress: { anyOf: ['cannotAddress'], equals: true },
    },
    sections: [
      {
        key: 'dangers',
        label: 'IV. Danger influences',
        fields: [
          { key: 'd1', label: '1. Synthetic danger influence one.', type: 'radio', codeTable: 'yes-no' },
          { key: 'd2', label: '2. Synthetic danger influence two.', type: 'radio', codeTable: 'yes-no' },
        ],
      },
      {
        key: 'decision',
        label: 'VI. Safety decision',
        fields: [
          {
            key: 'safetyDecision',
            label: 'Danger Influences Identified:',
            type: 'decision',
            codeTable: 'safe-c-decision',
            decision: {
              table: 'assessment.safe-c-decision',
              output: 'decision',
              manual: ['unsafe'],
              resolved: {
                key: 'assessment.safe-c-decision',
                version: 2,
                hitPolicy: 'FIRST',
                inputs: ['danger1to16', 'planSigned', 'reasonCannotAddress'],
                outputs: ['decision'],
                rules: [
                  {
                    id: 'r',
                    when: [{ any: true }, { any: true }, { eq: true }],
                    then: { decision: 'unsafe' },
                  },
                  {
                    id: 'n',
                    when: [{ eq: true }, { eq: false }, { any: true }],
                    then: { decision: 'unsafe' },
                  },
                  {
                    id: 'p',
                    when: [{ eq: true }, { any: true }, { any: true }],
                    then: { decision: 'conditionally-safe-plan' },
                  },
                  {
                    id: 's',
                    when: [{ any: true }, { any: true }, { any: true }],
                    then: { decision: 'safe' },
                  },
                ],
              },
            },
          },
          { key: 'cannotAddress', label: 'Danger cannot be addressed via Safety Plan', type: 'checkbox' },
        ],
      },
      {
        key: 'plan',
        label: 'VII. Safety plan',
        fields: [
          {
            key: 'responses',
            label: 'F: DANGER INFLUENCE RESPONSES:',
            type: 'guidance',
            text: '(Identify an appropriate response when deciding what action is required to complete the Safety Plan.)',
            items: ['Use community agencies or services as supportive resources.'],
          },
          {
            key: 'plan',
            label: 'Safety plan',
            type: 'grid',
            rowsFrom: {
              fields: D,
              equals: 'yes',
              label: 'DANGER INFLUENCE Number from the Safety Assessment',
            },
            columns: [
              {
                key: 'action',
                label: 'Action Required',
                type: 'textarea',
                required: true,
                requiredMessage: 'Please fill out this field.',
              },
              { key: 'completeBy', label: 'Date to be completed', type: 'date', required: true },
              {
                key: 'responsible',
                label: 'Responsible Parties',
                type: 'textarea',
                required: true,
                requiredMessage: 'Please enter Responsible Parties',
              },
            ],
          },
          {
            key: 'signers',
            label: 'Signatures',
            type: 'grid',
            addLabel: '+ ADD ANOTHER',
            minRows: 1,
            visibleWhen: { anyOf: D, equals: 'yes' },
            columns: [
              { key: 'name', label: 'Name', type: 'text' },
              { key: 'title', label: 'Title', type: 'text' },
              { key: 'signedOn', label: 'Date and Time', type: 'date' },
              {
                key: 'signature',
                label: 'Signature',
                type: 'signature',
                required: true,
                requiredUnless: ['refused', 'unavailable', 'uploaded'],
              },
              { key: 'refused', label: 'Refuse to Sign', type: 'checkbox' },
              { key: 'unavailable', label: 'Unavailable to Sign', type: 'checkbox' },
              { key: 'uploaded', label: 'Signature Uploaded', type: 'checkbox' },
            ],
          },
        ],
      },
    ],
  },
};

export const SAFE_C_CODES: Record<string, { key: string; label: string }[]> = {
  'yes-no': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
  ],
  'safe-c-decision': [
    { key: 'safe', label: 'Child Is Safe (Influences 1-18 Marked No)' },
    {
      key: 'conditionally-safe-plan',
      label:
        'Child Is Conditionally Safe (Any Influences 1-16 Is Checked And There Is A Completed Safety Plan That Is Signed By All Parties)',
    },
    { key: 'unsafe', label: 'Child Is Unsafe' },
  ],
};

/** A 1×1 PNG standing in for a drawn signature. */
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/** The case with the parent as head of household and a submitted SAFE-C with a plan and a signature. */
export const SAFE_C_CASE = {
  ...CASE,
  intakeSummary: { ...CASE.intakeSummary, headOfHouseholdPersonId: PERSONS.parent.id },
  assessments: [
    {
      id: 'as-safe-c',
      type: 'safe-c',
      childPersonId: PERSONS.child.id,
      result: 'conditionally-safe-plan',
      status: 'submitted',
      createdAt: CASE.assessments[0]!.createdAt,
      formKey: 'cps-ir.safe-c',
      answers: {
        d1: 'no',
        d2: 'yes',
        plan: [{ source: 'd2', action: 'SYN action', completeBy: '2026-11-30', responsible: 'SYN parent' }],
        signers: [
          { name: 'SYN Parent', title: 'Alleged maltreator', signedOn: '2026-11-01', signature: PNG },
        ],
      },
    },
  ],
};
