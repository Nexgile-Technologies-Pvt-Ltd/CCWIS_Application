import type { DecisionTable } from '@ccwis/engine-rules';
import type { FormDefinition } from '@ccwis/engine-forms';

/**
 * Increment 153 (CJAMS CPS-IR "Maltreatment allegation", "Investigation findings" and the
 * Status/Disposition pop-up; video 1 @62m00s–68m52s). Lists exactly as the video shows them; keys
 * are readable and permanent, agencies relabel or extend them through change packages.
 */

/** A readable key from a CJAMS label ("Drug Abuse - Child" → "drug-abuse-child"). */
export function codeKey(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const list = (labels: readonly string[]) => labels.map((label) => ({ key: codeKey(label), label }));

/**
 * CJAMS "Maltreatment Characteristics" multi-select, in the CJAMS order, as opened in video 1
 * (dense frames @62m24s–63m00s). The list scrolls past a few values between frames (after
 * "Emotional-Psychological Abuse - Double Binding", after "Poisoning", after "Ritual Abuse"); those
 * are not invented here (open question Q-153-1). CJAMS lists "Pedal(foot) Vaginal Penetration" twice;
 * it is listed once.
 */
export const MALTREATMENT_CHARACTERISTICS: readonly string[] = [
  'Alcohol Abuse - Child',
  'Alcohol Abuse - Caretaker',
  'Abandonment',
  'Age Inappropriate Sexual Behavior',
  'Anal Penetration through Intercourse',
  'Anal Penetration through Instrumentation',
  'Alcohol Use - Caretaker',
  'Bestiality',
  'Biting',
  'Bizarre Sex Practices',
  'Burning',
  'Child Critical - Near Fatality',
  'Child enticed to expose self',
  'Child enticed to masturbate',
  'Child Fatality',
  'Choking',
  'Confinement',
  'Cruel Restraint',
  'Cutting',
  'Drug Abuse - Child',
  'Drug Abuse - Caretaker',
  'Drug Affected Newborns',
  'Dirty House',
  'Diagnosed Mental Illness-Child',
  'Diagnosed Mental Illness-Caregiver',
  'Diagnosed Mental Retardation-Child',
  'Diagnosed Mental Retardation-Parent',
  'Drug Use - Child',
  'Domestic Violence',
  'Digital Vaginal Penetration',
  'Excessive Corporal Punishment',
  'Educational',
  'Emotional Neglect - Failure to Bond-Attach',
  'Emotional Neglect - Indifference',
  'Emotional Neglect - No Expectations',
  'Emotional Neglect - Unrealistic Expectations',
  'Emotional-Psychological Abuse - Aggression',
  'Emotional-Psychological Abuse - Condemnation',
  'Emotional-Psychological Abuse - Double Binding',
  'Inadequate Physical Care',
  'Inadequate treatment of serious illness or disease',
  'Kicking',
  'Limited Cognitive Capability-Child',
  'Limited Cognitive Capability-Caretaker',
  'Lack of Supervision',
  'Malnutrition',
  'Masturbation-Exposure - Caretaker',
  'Medical Neglect of Disabled Child (Baby Doe)',
  'Munchausen Syndrome by Proxy',
  'Non-accidental Trauma',
  'Nutritional Deprivation',
  'None Apparent',
  'Oral-Genital Contact',
  'Other',
  'Pedal(foot) Anal Penetration',
  'Physical Disability - Child',
  'Physical Disability - Parent',
  'Pinching',
  'Poisoning',
  'Previous Sexual Offenses toward a Child',
  'Refusal to Obtain Medical Attention',
  'Refusal to Obtain Psychiatric Attention',
  'Pushing',
  'Pedal(foot) Vaginal Penetration',
  'Ritual Abuse',
  'Sexual Abuse with Violence',
  'Scalding',
  'Self-mutilation',
  'Shaking',
  'Symptoms of Mental Disturbance-Illness - Child',
  'Symptoms of Mental Disturbance-Illness - Parent',
  'Serious Physical Injury',
  'Stabbing',
  'Substance Abuse',
  'Throwing',
  'Vicious Beating',
  'Venereal Disease',
  'Voyeurism',
  'Vaginal Penetration through Intercourse',
  'Vaginal Penetration through Instrumentation',
];

/**
 * CJAMS "Area of Injuries" and "Injury Characteristics" are drop-down lists that the video never
 * opens. PLACEHOLDER values until the agency's lists are known (open question Q-153-2).
 */
const INJURY_AREAS = [
  'Head',
  'Face',
  'Neck',
  'Chest',
  'Back',
  'Abdomen',
  'Buttocks',
  'Genital Area',
  'Arms',
  'Hands',
  'Legs',
  'Feet',
  'Multiple Areas',
  'Other',
];
const INJURY_CHARACTERISTICS = [
  'Abrasion',
  'Bite Mark',
  'Bruise',
  'Burn',
  'Cut-Laceration',
  'Fracture',
  'Internal Injury',
  'Welt',
  'None Apparent',
  'Other',
];

export const CPS_FINDINGS_CJAMS_CODE_TABLES: readonly {
  key: string;
  label: string;
  values: readonly { key: string; label: string }[];
}[] = [
  {
    key: 'maltreatment-characteristic',
    label: 'Maltreatment Characteristics',
    values: list(MALTREATMENT_CHARACTERISTICS),
  },
  { key: 'injury-area', label: 'Area of Injuries', values: list(INJURY_AREAS) },
  { key: 'injury-characteristic', label: 'Injury Characteristics', values: list(INJURY_CHARACTERISTICS) },
  // CJAMS "NEGLECT INDICATED" element 4 (v1 @65m58s): either or both.
  {
    key: 'finding-neglect-circumstance',
    label: 'Circumstances of the neglect',
    values: [
      { key: 'harm', label: 'Harm to a child' },
      { key: 'substantial-risk', label: 'During the incident, a substantial risk of harm to a child' },
    ],
  },
  // CJAMS Status/Disposition "Status *" (v1 @68m32s): only "Completed" is shown (open question Q-153-4).
  {
    key: 'cps-completion-status',
    label: 'Status (completion)',
    values: [{ key: 'completed', label: 'Completed' }],
  },
];

/**
 * CJAMS "NEGLECT INDICATED" pop-up (v1 @65m58s): the four elements of an indicated neglect finding.
 * The statute citation in CJAMS ("Maryland Code Ann., Fam. Law § 5-701(m), (s) and COMAR …") is
 * client-specific: an agency puts its citation in the guidance text through configuration. The video
 * saves the pop-up with every element empty, so none is required (open question Q-153-3).
 */
export const FINDING_NEGLECT_INDICATED: FormDefinition = {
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
        {
          key: 'failure',
          label:
            '1) A failure to provide proper care including leaving a child unattended (briefly describe the lack of proper care or attention)',
          type: 'textarea',
          maxLength: 8000,
        },
        {
          key: 'causedBy',
          label:
            '2) The failure was caused by a parent or caregiver (insert name and indicate whether the person is a parent OR caregiver)',
          type: 'textarea',
          maxLength: 4000,
        },
        {
          key: 'childBirthDate',
          label: "3) The victim was a child (child's DOB)",
          type: 'date',
          prefill: 'victim.birthDate',
          readOnly: true,
        },
        {
          key: 'circumstances',
          label:
            '4) Circumstances including the nature, extent, and cause of the alleged neglect indicate that there was (describe either OR both using a bulleted format or short narrative)',
          type: 'multiselect',
          codeTable: 'finding-neglect-circumstance',
        },
        {
          key: 'circumstancesNarrative',
          label: 'Describe the harm or the substantial risk of harm',
          type: 'textarea',
          maxLength: 8000,
        },
      ],
    },
  ],
};

/**
 * Which completion fields an investigation pathway requires (CJAMS CPS-IR Status/Disposition pop-up:
 * "Status *", "Disposition *"). Other pathways keep them optional until their videos are checked.
 */
export const COMPLETION_REQUIRED: DecisionTable = {
  key: 'investigation.completion-required',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['pathway', 'field'],
  outputs: ['required'],
  rules: [
    { id: 'ir-status', when: [{ eq: 'ir' }, { eq: 'status' }], then: { required: true } },
    { id: 'ir-disposition', when: [{ eq: 'ir' }, { eq: 'disposition' }], then: { required: true } },
    { id: 'other', when: [{ any: true }, { any: true }], then: { required: false } },
  ],
};
