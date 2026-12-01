import type { DecisionTable } from '@ccwis/engine-rules';
import type { FieldDefinition, FormDefinition } from '@ccwis/engine-forms';
import { prefilled } from './assessments-common.js';

/**
 * Increment 211d: the out-of-home placement safety assessment, per child, as the reference video
 * shows it (docs/briefs/instruments/211.md): the child and the placement or living arrangement (the
 * resource name and address pre-filled from the child's current placement through the increment 204
 * context, still editable for a potential resource), the time-frame, the 12 safety influences, the
 * safety decision with the unsafe context, and sign-off. It replaces the increment 107 form
 * (`cps-ir.safe-c-ohp`, the in-home form with the out-of-home time-frame) for new instances of the
 * `safe-c-ohp` template; that form keeps shipping, so instances given on it still view with it.
 *
 * Rules are data (`assessment.safety-out-of-home-decision`): Safe when influences 1–12 are all YES,
 * Unsafe when any is NO; the unsafe context (a, b or c) is then required.
 */

const yesNo = (key: string, label: string): FieldDefinition => ({
  key,
  label,
  type: 'radio',
  codeTable: 'yes-no',
  required: true,
  requiredMessage: 'Please select a value',
});
const check = (key: string, label: string): FieldDefinition => ({ key, label, type: 'checkbox' });

/** Section 3: the 12 safety influences (video wording). */
export const OUT_OF_HOME_INFLUENCES: readonly string[] = [
  "This child's immediate health needs are being or will be met in a manner that will prevent immediate danger to self or others.",
  'If the child was on medication, the medication is or will be secured and managed in a manner that prevents immediate danger to self or others.',
  'If the child had a history of suicidal or self-destructive behavior, their emotional or psychological needs are being or will be addressed and managed to prevent immediate danger to self or others.',
  'If the child had a history of aggressive or violent behavior, their needs are being or will be addressed and managed to prevent immediate danger to self or others.',
  'If the child had a history of sexual behaviors, their needs are being or will be addressed and managed to prevent immediate danger to self or others.',
  'If the child had a history of drug or alcohol abuse, their needs are being or will be addressed and managed to prevent immediate danger to self or others.',
  "This child's sleeping arrangements have been observed by caseworker and are appropriate.",
  'This child is or will be protected from visits/visitation placing the child in immediate danger.',
  'This child does not express specific fears of other children, providers, or the environment that suggest that the child is in immediate danger.',
  'Provider appears competent, coherent, and currently able to carry out his/her responsibilities and poses no immediate danger to the child.',
  'Any injuries to the child in this placement/living arrangement have been appropriately explained and documented and suggest no immediate danger to the child.',
  "This child's whereabouts are known.",
];

const INFLUENCE_KEYS = OUT_OF_HOME_INFLUENCES.map((_, i) => `s${i + 1}`);
const ANY_NO = { anyOf: INFLUENCE_KEYS, equals: 'no' } as const;
const CHILD_INFO = 'Please select the child';

export const SAFETY_OUT_OF_HOME: FormDefinition = {
  key: 'assessment.safety-out-of-home',
  version: 1,
  facts: { anyNo: ANY_NO },
  sections: [
    {
      key: 'header',
      label: 'Safety Assessment: Out-of-Home Placement',
      fields: [
        {
          key: 'initiatedOn',
          label: 'Date Assessment Initiated',
          type: 'datetime',
          prefill: 'now',
          readOnly: true,
        },
        prefilled('caseId', 'Case ID', 'case.number'),
        prefilled('headOfHousehold', 'Head of Household', 'case.headOfHousehold'),
      ],
    },
    {
      key: 'placement',
      label: 'SECTION 1: Placement/Living Arrangement',
      fields: [
        {
          key: 'children',
          label: 'Child and placement resource',
          type: 'grid',
          addLabel: 'ADD CHILD',
          minRows: 1,
          requiredMessage: CHILD_INFO,
          columns: [
            {
              key: 'child',
              label: 'Child Name',
              type: 'select',
              optionsFrom: 'case.children',
              subject: true,
              required: true,
              requiredMessage: CHILD_INFO,
            },
            {
              key: 'resource',
              label: 'Name of Placement Resource',
              type: 'text',
              maxLength: 200,
              fillFrom: { column: 'child', attribute: 'placement', editable: true },
            },
            {
              key: 'address',
              label: 'Address',
              type: 'text',
              maxLength: 300,
              fillFrom: { column: 'child', attribute: 'placementAddress', editable: true },
            },
          ],
        },
        {
          key: 'placementContext',
          label: 'Placement context',
          type: 'radio',
          codeTable: 'placement-context',
          required: true,
          requiredMessage: 'Please select a value',
        },
        { key: 'addressLine2', label: 'Address line 2', type: 'text', maxLength: 200 },
        { key: 'cityState', label: 'City/State', type: 'text', maxLength: 200 },
        { key: 'zip', label: 'ZIP', type: 'text', maxLength: 10 },
        { key: 'contactWork', label: 'Contact: Work', type: 'phone' },
        { key: 'contactExt', label: 'Contact: Ext', type: 'text', maxLength: 10 },
        { key: 'contactFax', label: 'Contact: Fax', type: 'phone' },
        {
          key: 'staffInterviewed',
          label: 'Staff Member Interviewed/Comments',
          type: 'textarea',
          maxLength: 4000,
        },
      ],
    },
    {
      key: 'timeframe',
      label: 'SECTION 2: Time-frame for Completion',
      fields: [
        check('tfPlacement', 'Initial/Replacement placements'),
        check('tfJeopardy', "When circumstances suggest that the child's/youth's safety may be jeopardized"),
      ],
    },
    {
      key: 'influences',
      label: 'SECTION 3: Safety Influences',
      fields: OUT_OF_HOME_INFLUENCES.map((label, i) => yesNo(`s${i + 1}`, `${i + 1}. ${label}`)),
    },
    {
      key: 'decision',
      label: 'SECTION 4: Safety Decision',
      fields: [
        {
          key: 'safetyDecision',
          label: 'Unsafe Influences Identified',
          type: 'decision',
          codeTable: 'out-of-home-safety-decision',
          decision: { table: 'assessment.safety-out-of-home-decision', output: 'decision', manual: [] },
        },
        {
          key: 'unsafeContext',
          label: 'If unsafe, choose one',
          type: 'radio',
          codeTable: 'out-of-home-unsafe-context',
          visibleWhen: ANY_NO,
          requiredWhen: ANY_NO,
          requiredMessage: 'Please select a value',
        },
      ],
    },
    {
      key: 'signoff',
      label: 'SECTION 5: Comments and Sign-off',
      fields: [
        { key: 'comments', label: 'Comments', type: 'textarea', maxLength: 4000 },
        { key: 'signatureObtained', label: 'Signature Obtained', type: 'radio', codeTable: 'yes-no' },
        {
          key: 'signatureObtainedOn',
          label: 'Signature Obtained Date',
          type: 'date',
          required: true,
          requiredMessage: 'Please select Signature Obtained Date',
        },
        { key: 'resourceSignature', label: 'Signature', type: 'signature' },
        { key: 'representative', label: 'Representative/Title', type: 'text', maxLength: 200 },
        prefilled('office', 'Office', 'case.ldss'),
        prefilled('workerName', 'Caseworker', 'user.name'),
        prefilled('supervisorName', 'Supervisor Name', 'case.supervisor'),
        {
          key: 'completedOn',
          label: 'Safety Assessment Completion Date Time',
          type: 'datetime',
          required: true,
          requiredMessage: 'Please select Safety Assessment Completion Date Time.',
        },
      ],
    },
  ],
};

/** Safe when every influence is YES; any NO makes the child unsafe. */
export const SAFETY_OUT_OF_HOME_DECISION: DecisionTable = {
  key: 'assessment.safety-out-of-home-decision',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['anyNo'],
  outputs: ['decision'],
  rules: [
    { id: 'unsafe', when: [{ eq: true }], then: { decision: 'unsafe' } },
    { id: 'safe', when: [{ any: true }], then: { decision: 'safe' } },
  ],
};
