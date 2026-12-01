import type { Condition, DecisionTable } from '@ccwis/engine-rules';
import type { FactRule, FieldDefinition, SectionDefinition } from '@ccwis/engine-forms';

const ANY: Condition = { any: true };
const YES: Condition = { eq: true };
const NO: Condition = { eq: false };

/**
 * SAFE-C section IV: the 18 danger influences, CJAMS wording (increment 146, CPS-IR training video
 * v1 @44m20s–47m24s; the plan grid shows each one in full).
 */
export const DANGERS: readonly string[] = [
  'Caregiver fails to protect the child from serious harm or threatened harm by others. (This may include failure to protect the child from physical abuse, sexual abuse, or neglect.)',
  'Caregiver made a plausible threat to cause serious physical harm to the child or HAS caused serious physical harm to the child as indicated by: verbal threat of serious injury OR serious injury to the child OR threat of retaliation against the child OR caregiver fears he/she will harm the child.',
  'There has been a current act of maltreatment since the last safety assessment, where excessive discipline or physical force against the child, in which a weapon or object (e.g., gun, knife, cord, hanger, etc.) was used to inflict or threaten harm to the child.',
  "Child sexual abuse is suspected and circumstances suggest that the child's safety may be of immediate concern.",
  'Caregiver describes the child in predominately negative terms or acts towards the child in negative ways that result in the child being a danger to self or others, acting out aggressively, or being severely withdrawn and/or suicidal.',
  "Caregiver's suspected or observed substance abuse/use seriously impairs his/her ability to supervise, protect or care for the child or child is a drug exposed newborn/infant and the caregiver is unable or unwilling to cooperate with treatment for substance abuse/use.",
  "Caregiver's emotional instability, developmental status, lack of knowledge, skills or motivation to parent, cognitive deficiency or behaviors resulting from mental or physical illness or disability, seriously impairs his/her current ability to supervise, protect or care for the child.",
  "Caregiver's explanation for an injury to the child is questionable or inconsistent with the type of injury and the nature of the injury suggests that the child's safety may be of immediate concern.",
  "Caregiver's justification or denial of his/her own harmful behavior or the harmful behavior of others, places the child in immediate danger.",
  "Caregiver does not or refuses to provide supervision to protect the child, based on the child's age and developmental needs and there is no substitute caregiver to adequately plan for the child's supervision, and this places the child in immediate danger.",
  'Domestic violence exists in the home and poses an imminent danger of serious physical and or emotional harm to the child. (A lethality assessment may be needed to protect other persons in the home.)',
  "Caregiver does not meet the child's current/imminent environmental needs for food or clothing or adequate shelter and there are no substitute caregivers who are capable of obtaining resources to meet the needs.",
  "The child's whereabouts are unknown, the family refuses access to the child or there is reason to believe that the family is about to flee.",
  "The child has special needs, behaviors or medical concerns and the caregiver does not meet the child's needs for current/immediate medical, dental or mental healthcare.",
  'The child is extremely anxious or fearful about the current home environment.',
  'The child is unable to protect self and conditions in the home indicate immediate danger.',
  "Previous services to the caregiver regarding similar harmful behaviors resulted in no change in the caregiver's behaviors towards the child(ren).",
  'There have been multiple reports from the community or since the last safety assessment regarding this family, where there were previous concerns about the safety of the child(ren).',
];

const dangerKeys = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `d${from + i}`);
const ALL_DANGERS = dangerKeys(1, 18);
const FILL = 'Please fill out this field.';
const check = (key: string, label: string): FieldDefinition => ({ key, label, type: 'checkbox' });

/**
 * What the SAFE-C decision table is evaluated with (increment 146): derived from the answers, not
 * asked. "Plan signed by all parties" comes from the signature grid; only a drawn signature counts
 * by default (Q-SP1/Q-SP3: add uploaded or unavailable to `counts`). Staffing done is the recorded
 * multidisciplinary team meeting date (Q-SP6).
 */
export const SAFE_C_FACTS: Readonly<Record<string, FactRule>> = {
  danger1to16: { anyOf: dangerKeys(1, 16), equals: 'yes' },
  danger17to18: { anyOf: dangerKeys(17, 18), equals: 'yes' },
  planSigned: {
    signedByAll: {
      grid: 'signers',
      signature: 'signature',
      notSigning: ['refused', 'unavailable', 'uploaded'],
      counts: [],
    },
  },
  staffingDone: { filled: 'mdtMeetingOn' },
  reasonNoPlan: { anyOf: ['unsafeNoPlan'], equals: true },
  reasonOutOfHome: { anyOf: ['outOfHomeUnsafe'], equals: true },
  reasonNotAgreed: { anyOf: ['caregiverNotAgreed'], equals: true },
  reasonCannotAddress: { anyOf: ['cannotAddress'], equals: true },
};

/** SAFE-C section VI: the decision shown live; the worker may choose only "Child is unsafe" and its reasons. */
export const SAFE_C_DECISION_SECTION: SectionDefinition = {
  key: 'decision',
  label: 'SECTION VI: Safety Decision',
  fields: [
    {
      key: 'safetyDecision',
      label: 'Danger Influences Identified:',
      type: 'decision',
      codeTable: 'safe-c-decision',
      decision: { table: 'assessment.safe-c-decision', output: 'decision', manual: ['unsafe'] },
    },
    check('unsafeNoPlan', 'Any Influences 1-18 was checked Yes and there is NO Safety Plan'),
    check(
      'outOfHomeUnsafe',
      'Child currently has an Out of Home Program Assignment and it is not safe for the child to return to this caregiver.',
    ),
    check('caregiverNotAgreed', 'Caregiver did not agree to a Safety Plan'),
    check('cannotAddress', 'Danger cannot be addressed via Safety Plan'),
  ],
};

/** SAFE-C section VII (CPS-IR video v1 @47m56s–50m42s): responses guidance, plan grid, signatures. */
export const SAFE_C_PLAN_SECTION: SectionDefinition = {
  key: 'plan',
  label: 'SECTION VII: Safety plan',
  fields: [
    {
      key: 'responses',
      label: 'F: DANGER INFLUENCE RESPONSES:',
      type: 'guidance',
      text: '(Identify an appropriate response when deciding what action is required to complete the Safety Plan. When using one of the following responses be very clear as to whom or what resource will be supporting the family.)',
      items: [
        'Use family resources, neighbors, or individuals in the community as safety resources (Protective Factors).',
        'Use community agencies or services as supportive resources.',
        'The alleged perpetrator will leave the home, either voluntarily or in response to legal action.',
        'The non-maltreating caregiver will move to a safe environment with the child.',
        'The caregiver(s) will place the child outside the home (formal voluntary placement). Note: Include explanation below regarding why responses 1-4 above could not be used to keep the child safe.',
        'Other: Please explain in Section I Action Required.',
      ],
    },
    {
      key: 'plan',
      label: 'Safety plan',
      type: 'grid',
      rowsFrom: {
        fields: ALL_DANGERS,
        equals: 'yes',
        label: 'DANGER INFLUENCE Number from the Safety Assessment',
      },
      columns: [
        {
          key: 'specific',
          label: 'Specific DANGER INFLUENCE (Specifically identify individuals and the issue.)',
          type: 'textarea',
          required: true,
          maxLength: 2000,
          requiredMessage: FILL,
        },
        {
          key: 'action',
          label:
            'Action Required (Clearly identify resources/individuals and/or actions that need to occur in order to help address the Danger Influences.)',
          type: 'textarea',
          required: true,
          maxLength: 4000,
          requiredMessage: FILL,
        },
        {
          key: 'completeBy',
          label: 'Date to be completed',
          type: 'date',
          required: true,
          requiredMessage: FILL,
        },
        {
          key: 'responsible',
          label: 'Responsible Parties',
          type: 'textarea',
          required: true,
          maxLength: 2000,
          requiredMessage: 'Please enter Responsible Parties',
        },
        {
          key: 'reevaluateOn',
          label: 'Re-evaluation Date',
          type: 'date',
          required: true,
          requiredMessage: FILL,
        },
      ],
    },
    {
      key: 'signers',
      label: 'Signatures',
      type: 'grid',
      addLabel: '+ ADD ANOTHER',
      minRows: 1,
      visibleWhen: { anyOf: ALL_DANGERS, equals: 'yes' },
      columns: [
        { key: 'name', label: 'Name', type: 'text', maxLength: 200 },
        { key: 'title', label: 'Title', type: 'text', maxLength: 200 },
        { key: 'signedOn', label: 'Date and Time', type: 'date' },
        {
          key: 'signature',
          label: 'Signature',
          type: 'signature',
          required: true,
          requiredMessage: FILL,
          // The video does not show these boxes in use (Q-SP1–Q-SP3): a row marked refused,
          // unavailable or uploaded needs no drawing, and does not count as signed (SAFE_C_FACTS).
          requiredUnless: ['refused', 'unavailable', 'uploaded'],
        },
        { key: 'refused', label: 'Refuse to Sign', type: 'checkbox' },
        { key: 'unavailable', label: 'Unavailable to Sign', type: 'checkbox' },
        { key: 'uploaded', label: 'Signature Uploaded', type: 'checkbox' },
      ],
    },
  ],
};

/**
 * The SAFE-C safety decision (CJAMS section VI) from the derived facts. A reason ticked under
 * "Child is unsafe" makes the child unsafe; dangers 1–16 need the plan signed by all parties,
 * dangers 17–18 the case staffing; otherwise conditionally safe, or safe when every danger is No.
 */
export const SAFE_C_DECISION: DecisionTable = {
  key: 'assessment.safe-c-decision',
  version: 2,
  hitPolicy: 'FIRST',
  inputs: [
    'danger1to16',
    'danger17to18',
    'planSigned',
    'staffingDone',
    'reasonNoPlan',
    'reasonOutOfHome',
    'reasonNotAgreed',
    'reasonCannotAddress',
  ],
  outputs: ['decision'],
  rules: [
    { id: 'reason-no-plan', when: [ANY, ANY, ANY, ANY, YES, ANY, ANY, ANY], then: { decision: 'unsafe' } },
    { id: 'out-of-home', when: [ANY, ANY, ANY, ANY, ANY, YES, ANY, ANY], then: { decision: 'unsafe' } },
    { id: 'not-agreed', when: [ANY, ANY, ANY, ANY, ANY, ANY, YES, ANY], then: { decision: 'unsafe' } },
    { id: 'cannot-address', when: [ANY, ANY, ANY, ANY, ANY, ANY, ANY, YES], then: { decision: 'unsafe' } },
    { id: 'no-plan', when: [YES, ANY, NO, ANY, ANY, ANY, ANY, ANY], then: { decision: 'unsafe' } },
    { id: 'no-staffing', when: [ANY, YES, ANY, NO, ANY, ANY, ANY, ANY], then: { decision: 'unsafe' } },
    {
      id: 'staffing',
      when: [ANY, YES, ANY, ANY, ANY, ANY, ANY, ANY],
      then: { decision: 'conditionally-safe-staffing' },
    },
    {
      id: 'plan',
      when: [YES, ANY, ANY, ANY, ANY, ANY, ANY, ANY],
      then: { decision: 'conditionally-safe-plan' },
    },
    { id: 'safe', when: [ANY, ANY, ANY, ANY, ANY, ANY, ANY, ANY], then: { decision: 'safe' } },
  ],
};
