/**
 * The SDM screening catalogue (increment 86): CJAMS "Structured Decision Making® child abuse and
 * neglect screening and response time assessment", taken from the CJAMS CPS-IR and CPS-AR functional
 * documents (SDM tab screenshots) and the CJAMS screen-to-column mapping. Shipped as an editable
 * product default (PO Q73: the prototype/CJAMS list is fine for now); an agency with a licensed
 * instrument replaces it through configuration.
 *
 * Each item: key, label, effect (ir | ar | roh | sen | none), response hours. Effects and hours become
 * rows of `cps-ir.sdm-item`, so an agency changes them there without touching the form.
 */

export type SdmItem = readonly [key: string, label: string, effect: string, hours: number];

export interface SdmGroup {
  readonly key: string;
  readonly label: string;
  /** Allegation types (maltreatment-type) that open the group; its items are their sub-types. */
  readonly types: readonly string[];
  readonly items: readonly SdmItem[];
}

/** Section 1, maltreatment type. Abuse responds within 24 hours, neglect and mental injury within 5 days. */
export const SDM_GROUPS_CATALOGUE: readonly SdmGroup[] = [
  {
    key: 'physical-abuse',
    label: 'Physical abuse',
    types: ['physical-abuse'],
    items: [
      ['pa-suspicious-death', 'Suspicious death of a child due to abuse', 'ir', 24],
      ['pa-non-accidental-injury', 'Non-accidental physical injury', 'ar', 24],
      ['pa-inconsistent-explanation', 'Injury inconsistent with explanation', 'ar', 24],
      ['pa-suspicious-injury', 'Injury that appears suspicious', 'ar', 24],
      ['pa-toxic-substances', 'Giving child toxic chemicals, alcohol, or drugs', 'ar', 24],
      ['pa-caregiver-action', 'Caregiver action that likely caused injury', 'ar', 24],
    ],
  },
  {
    key: 'sexual-abuse',
    label: 'Sexual abuse',
    types: ['sexual-abuse', 'trafficking'],
    items: [
      [
        'sa-molestation',
        'Sexual molestation of a child by an adult caregiver, family member, or household member',
        'ir',
        24,
      ],
      [
        'sa-among-children',
        'Sexual act(s) among siblings or other children living in the home that is outside of normal exploration',
        'ir',
        24,
      ],
      [
        'sa-exploitation',
        'Sexual exploitation of a child by an adult caregiver, family member, or household member',
        'ir',
        24,
      ],
      [
        'sa-indicators',
        'Physical, behavioral, or suspicious indicators consistent with sexual abuse',
        'ir',
        24,
      ],
      ['sa-sex-trafficking', 'Risk of Sex Trafficking', 'ir', 24],
    ],
  },
  {
    key: 'general-neglect',
    label: 'General neglect',
    types: ['neglect'],
    items: [
      ['gn-suspicious-death', 'Suspicious death of a child due to neglect', 'ir', 24],
      ['gn-failure-to-thrive', 'Signs or diagnosis of non-organic failure to thrive', 'ir', 120],
      ['gn-food', 'Inadequate food/nutrition or signs of malnutrition', 'ar', 120],
      [
        'gn-discharge-planning',
        'A child is being discharged from a facility and parents refuse to participate in planning for the child',
        'ar',
        120,
      ],
      ['gn-unsafe-conditions', 'Exposure to unsafe conditions in the home', 'ar', 120],
      ['gn-clothing-hygiene', 'Inadequate clothing or hygiene', 'ar', 120],
      ['gn-supervision', 'Inadequate supervision', 'ar', 120],
      [
        'gn-physical-treatment',
        'Physical treatment of the child poses a significant risk to child health or welfare',
        'ar',
        120,
      ],
    ],
  },
  {
    key: 'failure-to-protect',
    label: 'Failure to protect',
    types: ['neglect'],
    items: [
      [
        'ftp-no-intervention',
        'The caregiver does not intervene despite knowledge (or reasonable expectation that the caregiver should have knowledge) that the child is being harmed (includes physical or sexual abuse, neglect, or mental injury)',
        'ar',
        120,
      ],
    ],
  },
  {
    key: 'abandonment',
    label: 'Abandonment',
    types: ['neglect'],
    items: [['ab-abandoned', 'A child of any age has been abandoned', 'ar', 120]],
  },
  {
    key: 'unattended-child',
    label: 'Unattended child',
    types: ['neglect'],
    items: [
      [
        'uc-disabled',
        'A child of any age who is physically, intellectually, or cognitively disabled is left unsupervised or with responsibilities beyond his or her capabilities',
        'ar',
        120,
      ],
      [
        'uc-under-8',
        'A child under the age of 8 has been left alone or in the care of an inappropriate caregiver',
        'ar',
        120,
      ],
      [
        'uc-over-8',
        'A child over the age of 8 has been left alone without support systems for long periods of time or with responsibilities beyond his or her capabilities',
        'ar',
        120,
      ],
    ],
  },
  {
    key: 'medical-neglect',
    label: 'Medical neglect',
    types: ['medical-neglect', 'neglect'],
    items: [
      [
        'mn-care',
        'The unreasonable delay, refusal, or failure on the part of the caregiver to seek, obtain, and/or maintain necessary medical, dental, or mental health care',
        'ar',
        120,
      ],
    ],
  },
  {
    key: 'mental-injury',
    label: 'Mental injury',
    types: ['mental-injury'],
    items: [
      [
        'mi-act',
        'Abuse: a child has an observable, identifiable, and substantial impairment of his/her mental or psychological ability to function as a result of an act of a parent, permanent or temporary caregiver, or household or family member',
        'ir',
        120,
      ],
      [
        'mi-failure-to-act',
        'Neglect: a child has an observable, identifiable, and substantial impairment of his/her mental or psychological ability to function as a result of failure to act by a parent, permanent or temporary caregiver, or household or family member',
        'ir',
        120,
      ],
    ],
  },
  {
    key: 'risk-of-harm',
    label: 'Risk of harm',
    types: ['neglect', 'risk-of-harm'],
    // CJAMS response time decision: a substance-exposed newborn within 48 hours; other risk of harm within 5 days.
    items: [
      ['roh-prior-fatality', 'Prior child fatality and a new child in the home', 'roh', 120],
      ['roh-sen', 'Substance Exposed Newborn', 'sen', 48],
      [
        'roh-basic-needs',
        "Child's basic needs are likely to be unmet due to caregiver impairment",
        'roh',
        120,
      ],
      ['roh-sex-offender', 'Risk of Sex Abuse by Registered Sex Offender', 'roh', 120],
      ['roh-domestic-violence', 'Risk of Domestic Violence', 'roh', 120],
      ['roh-sex-trafficking', 'Risk of Sex Trafficking', 'roh', 120],
      [
        'roh-previous-fatality',
        'Previous Fatality or Serious Injury of a Child due to Child Abuse or Neglect',
        'roh',
        120,
      ],
      ['roh-prior-finding', 'Prior Indicated or Unsub Finding and Child under age 5', 'roh', 120],
      ['roh-adult-survivor', 'Adult Survivor of Child Maltreatment', 'roh', 120],
      ['roh-birth-match', 'Birth Match', 'roh', 120],
    ],
  },
];

export interface SdmChecklist {
  readonly key: string;
  readonly label: string;
  readonly hint?: string;
  readonly effect: string;
  readonly items: readonly (readonly [key: string, label: string])[];
  /** The key of the "Other (specify)" item that asks for a reason, if any. */
  readonly specify?: string;
  /**
   * Increment 97: the reasons are an admin code table instead of fixed items. The section is one
   * multiselect field named after the checklist; choosing any reason has the checklist's effect.
   */
  readonly codeTable?: string;
}

/** Section 2, overrides (CJAMS "Recommendation and overrides"). */
export const SDM_OVERRIDES: readonly SdmChecklist[] = [
  {
    key: 'screen-out-override',
    label: 'Screen-out override',
    hint: 'One or more maltreatment types are marked, but the referral will be screened out (mark all that apply).',
    effect: 'screen-out-override',
    items: [
      ['so-cannot-locate', 'Insufficient information to locate child/family'],
      ['so-other-jurisdiction', 'Information forwarded to another jurisdiction'],
      [
        'so-historical',
        'Historical information, victim is now an adult, and no children are in the care of alleged perpetrator',
      ],
      ['so-duplicate', 'Duplicate report'],
      ['so-other', 'Other (specify)'],
    ],
    specify: 'so-other',
  },
  {
    key: 'screen-in-override',
    label: 'Screen-in override',
    hint: 'No maltreatment type is marked, but the referral will be opened and assigned for a CPS investigation. Choose the reasons (the agency keeps this list).',
    effect: 'screen-in-override',
    items: [],
    // Increment 97 (Revathi, 18 Oct): a configurable admin list; CJAMS has none.
    codeTable: 'screen-in-override-reason',
  },
];

/**
 * Section 3, CPS response type (CJAMS "CPS Response Type": IR or AR). Any mandatory criterion
 * disqualifies the report from AR; a discretionary factor lets the worker choose IR. Five of the
 * mandatory criteria follow from section 1 (sexual abuse, out-of-home placement, death or serious
 * injury, mental injury, failure to thrive): increment 144 shows them, in the CJAMS order, greyed and
 * ticked from the answers (`cps-ir.sdm-derived`); the worker does not tick them.
 */
export const SDM_RESPONSE_TYPE: readonly SdmChecklist[] = [
  {
    key: 'response-mandatory',
    label: 'Mandatory disqualifying criteria',
    hint: 'Any of these means an investigation (CPS-IR). The greyed criteria follow from your answers above.',
    effect: 'pathway-ir',
    items: [
      ['md-sexual-abuse', 'Sexual Abuse'],
      [
        'md-out-of-home',
        'Abuse or neglect that occurs in an out-of-home placement (resource home, Child Placement Agency (CPA), group home)',
      ],
      ['md-death-serious-injury', 'Abuse or neglect resulting in death or serious physical or mental injury'],
      ['md-severity', 'Level of case severity/risk is moderate to high'],
      ['md-mental-injury', 'Report meets criteria for Mental Injury Investigation'],
      ['md-failure-to-thrive', 'Signs or Diagnosis of failure to thrive'],
      [
        'md-prior-3-years',
        'The individual suspected of child maltreatment has been identified as responsible for abuse or neglect in the previous 3 year period as documented in agency case record',
      ],
      [
        'md-ar-12-months',
        'The individual suspected of abuse or neglect has had one report assigned to alternative response within the prior 12 months',
      ],
      [
        'md-ar-24-months',
        'The individual suspected of abuse or neglect has had two reports assigned to alternative response within the prior 24 months',
      ],
      ['md-active', 'An active investigation or alternative response is in progress'],
    ],
  },
  {
    key: 'response-discretionary',
    label: 'Discretionary disqualifying factors',
    hint: 'Mark any that apply; each one leads to an investigation (CPS-IR).',
    effect: 'pathway-ir',
    items: [
      [
        'df-refused-ar',
        "Reported history of a family's inability or refusal to participate in the Alternative Response assessment (refuses worker access to a child, refuses to discuss allegations, refuses to cooperate where risk and safety are a concern, or rejects services needed for immediate safety)",
      ],
      ['df-multiple-reports', 'Multiple similar reports (within 120 days)'],
      [
        'df-domestic-violence',
        'Allegations that the maltreater is responsible for domestic violence currently occurring in the home',
      ],
      ['df-criminal-history', 'Criminal history bearing on child safety'],
      ['df-threat', 'A current expressed threat of serious harm to child'],
      ['df-law-enforcement', 'A need for law enforcement assistance'],
      ['df-court-ordered', 'Court ordered investigation'],
    ],
  },
];
