import type { DecisionRule, DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Person profile › Health sub-sections (spec C-2.5, part B §B9; increments 216–218, built for the
 * video 10 validation): the code tables the sub-section forms use and the rule that tells the
 * out-of-home checklists (increment 233) which health records meet which items. The sub-section
 * fields themselves are in `@ccwis/contracts` (person-health-sections.ts). Every list is a product
 * default an agency changes by change package; where the reference video gives no list, the values
 * are standard CCWIS health values to confirm (docs/briefs/demo-validation-video10-person-card.md).
 */
const table = (key: string, label: string, values: readonly [string, string][]): CodeTableDefault => ({
  key,
  label,
  values: values.map(([k, l]) => ({ key: k, label: l })),
});

/** The vaccines and, under the same keys, the recommended schedule shown above each vaccine group. */
const VACCINES: readonly [string, string, string][] = [
  ['hep-b', 'Hepatitis B (HepB)', '3 doses: birth, 1–2 months, 6–18 months'],
  ['rotavirus', 'Rotavirus (RV)', '2–3 doses: 2, 4 (and 6) months'],
  ['dtap', 'Diphtheria, tetanus, pertussis (DTaP)', '5 doses: 2, 4, 6, 15–18 months, 4–6 years'],
  ['hib', 'Haemophilus influenzae type b (Hib)', '3–4 doses: 2, 4, (6), 12–15 months'],
  ['pcv', 'Pneumococcal conjugate (PCV)', '4 doses: 2, 4, 6, 12–15 months'],
  ['ipv', 'Polio (IPV)', '4 doses: 2, 4, 6–18 months, 4–6 years'],
  ['influenza', 'Influenza', 'Every year from 6 months'],
  ['covid-19', 'COVID-19', 'As recommended for the age'],
  ['mmr', 'Measles, mumps, rubella (MMR)', '2 doses: 12–15 months, 4–6 years'],
  ['varicella', 'Varicella (VAR)', '2 doses: 12–15 months, 4–6 years'],
  ['hep-a', 'Hepatitis A (HepA)', '2 doses: 12–23 months, 6 months apart'],
  ['tdap', 'Tetanus, diphtheria, pertussis (Tdap)', '1 dose: 11–12 years'],
  ['hpv', 'Human papillomavirus (HPV)', '2–3 doses from 11–12 years'],
  ['menacwy', 'Meningococcal (MenACWY)', '2 doses: 11–12 years, 16 years'],
  ['other', 'Other vaccine', 'As prescribed'],
];

export const PERSON_HEALTH_CODE_TABLES: readonly CodeTableDefault[] = [
  table('health-exam-nature', 'Nature of exam', [
    ['five-day-physical', '5-day physical (initial health screening)'],
    ['comprehensive-medical', 'Comprehensive medical exam'],
    ['annual-physical', 'Annual physical'],
    ['well-child', 'Well-child check'],
    ['dental', 'Dental exam'],
    ['vision', 'Vision exam'],
    ['hearing', 'Hearing exam'],
    ['developmental', 'Developmental screening'],
    ['mental-health', 'Mental health screening'],
    ['specialty', 'Specialty exam'],
    ['other', 'Other exam'],
  ]),
  table('health-specialty-exam', 'Specialty exam', [
    ['cardiology', 'Cardiology'],
    ['dermatology', 'Dermatology'],
    ['endocrinology', 'Endocrinology'],
    ['neurology', 'Neurology'],
    ['orthopedics', 'Orthopedics'],
    ['audiology', 'Audiology'],
    ['psychiatry', 'Psychiatry'],
    ['psychology', 'Psychology'],
    ['other', 'Other'],
  ]),
  table('health-delivery-type', 'Delivery type', [
    ['vaginal', 'Vaginal'],
    ['c-section', 'Cesarean section'],
    ['unknown', 'Unknown'],
  ]),
  table(
    'vaccine',
    'Vaccine',
    VACCINES.map(([k, l]) => [k, l]),
  ),
  table(
    'vaccine-schedule',
    'Recommended vaccine schedule',
    VACCINES.map(([k, , s]) => [k, s]),
  ),
  table('immunization-source', 'Immunization source', [
    ['provider-record', 'Provider record'],
    ['registry', 'Immunization registry'],
    ['school-record', 'School record'],
    ['parent-report', 'Parent or caregiver report'],
    ['other', 'Other'],
  ]),
  table('immunization-status', 'Immunization status', [
    ['completed', 'Completed'],
    ['scheduled', 'Scheduled'],
    ['deferred', 'Deferred'],
    ['refused', 'Refused'],
    ['contraindicated', 'Contraindicated'],
  ]),
  table('behavioral-health-concern', 'Behavioral health', [
    ['none', 'No concern identified'],
    ['anxiety', 'Anxiety'],
    ['depression', 'Depression'],
    ['trauma', 'Trauma-related'],
    ['attention', 'Attention or hyperactivity'],
    ['conduct', 'Conduct or behavior'],
    ['substance-use', 'Substance use'],
    ['other', 'Other'],
  ]),
  table('behavioral-treatment-type', 'Treatment type', [
    ['outpatient', 'Outpatient therapy'],
    ['intensive-in-home', 'Intensive in-home services'],
    ['day-treatment', 'Day treatment'],
    ['residential', 'Residential treatment'],
    ['inpatient', 'Inpatient'],
    ['medication-management', 'Medication management'],
    ['substance-use-treatment', 'Substance use treatment'],
    ['none', 'None'],
  ]),
  table('family-history-relationship', 'Relationship', [
    ['mother', 'Mother'],
    ['father', 'Father'],
    ['sibling', 'Sibling'],
    ['grandparent', 'Grandparent'],
    ['aunt-uncle', 'Aunt or uncle'],
    ['other', 'Other relative'],
  ]),
  table('feeding-position', 'Feeding position', [
    ['held', 'Held'],
    ['infant-seat', 'Infant seat'],
    ['high-chair', 'High chair'],
    ['sits-at-table', 'Sits at the table'],
    ['tube', 'Tube fed'],
    ['other', 'Other'],
  ]),
  table('diet-type', 'Diet type', [
    ['breast-milk', 'Breast milk'],
    ['formula', 'Formula'],
    ['pureed', 'Pureed foods'],
    ['soft', 'Soft foods'],
    ['regular', 'Regular diet'],
    ['special', 'Special diet'],
  ]),
  table('eater-type', 'Eater type', [
    ['good', 'Good eater'],
    ['picky', 'Picky eater'],
    ['slow', 'Slow eater'],
    ['overeats', 'Overeats'],
    ['needs-help', 'Needs help to eat'],
  ]),
  table('health-insurance-type', 'Insurance type', [
    ['medical-assistance', 'Medical Assistance (Medicaid)'],
    ['chip', 'Children’s health insurance program'],
    ['private', 'Private insurance'],
    ['tribal', 'Tribal or Indian Health Service'],
    ['military', 'Military health coverage'],
    ['none', 'No insurance'],
    ['other', 'Other'],
  ]),
  table('medication-frequency', 'Frequency', [
    ['once-daily', 'Once a day'],
    ['twice-daily', 'Twice a day'],
    ['three-times-daily', 'Three times a day'],
    ['four-times-daily', 'Four times a day'],
    ['bedtime', 'At bedtime'],
    ['as-needed', 'As needed'],
    ['weekly', 'Weekly'],
    ['other', 'Other'],
  ]),
  table('psychotropic-consent-by', 'Informed consent given by', [
    ['parent', 'Parent'],
    ['legal-guardian', 'Legal guardian'],
    ['agency', 'Agency (custodian)'],
    ['court', 'Court order'],
    ['youth', 'Youth (of consenting age)'],
  ]),
  table('medication-stop-reason', 'Why the medication stopped', [
    ['changed', 'Medication changed'],
    ['completed', 'Course completed'],
    ['side-effects', 'Side effects'],
    ['prescriber', 'Stopped by the prescriber'],
    ['other', 'Other'],
  ]),
  table('health-provider-specialty', 'Specialty', [
    ['primary-care', 'Primary care'],
    ['pediatrics', 'Pediatrics'],
    ['dentist', 'Dentist'],
    ['vision', 'Eye care'],
    ['mental-health', 'Mental health'],
    ['psychiatry', 'Psychiatry'],
    ['specialist', 'Medical specialist'],
    ['therapy', 'Physical, occupational or speech therapy'],
    ['other', 'Other'],
  ]),
  table('mobility-level', 'Mobility', [
    ['age-appropriate', 'Age appropriate'],
    ['rolls', 'Rolls over'],
    ['crawls', 'Crawls'],
    ['walks-with-support', 'Walks with support'],
    ['walks', 'Walks on their own'],
    ['mobility-aid', 'Uses a mobility aid'],
    ['non-ambulatory', 'Non-ambulatory'],
  ]),
  table('speech-level', 'Speech', [
    ['age-appropriate', 'Age appropriate'],
    ['babbles', 'Babbles'],
    ['single-words', 'Single words'],
    ['short-phrases', 'Short phrases'],
    ['sentences', 'Sentences'],
    ['delayed', 'Delayed'],
    ['non-verbal', 'Non-verbal'],
  ]),
  table('sleep-arrangement', 'Sleep arrangement', [
    ['crib', 'Crib'],
    ['toddler-bed', 'Toddler bed'],
    ['bed', 'Bed'],
    ['own-room', 'Own room'],
    ['shared-room', 'Shares a room'],
    ['other', 'Other'],
  ]),
  table('toilet-training', 'Toilet training', [
    ['diapers', 'Diapers'],
    ['in-training', 'In training'],
    ['trained-day', 'Trained during the day'],
    ['trained', 'Fully trained'],
  ]),
];

/** The health record types the sub-sections add (appended to `health-record-type`). */
export const HEALTH_SUBSECTION_RECORD_TYPES: readonly { key: string; label: string }[] = [
  { key: 'birth-neonatal', label: 'Birth and neonatal information' },
  { key: 'reproductive-health', label: 'Reproductive health' },
  { key: 'family-history', label: 'Family health history' },
  { key: 'feeding', label: 'Feeding information' },
  { key: 'mobility-speech', label: 'Mobility and speech' },
  { key: 'sleeping', label: 'Sleeping' },
  { key: 'elimination', label: 'Elimination' },
];

/**
 * Which out-of-home checklist facts (increment 233, `casework.ooh-requirements`) a health record
 * gives. Hit policy COLLECT, inputs `type` (the record type) and `nature` (an exam's nature of
 * exam, empty otherwise); output `fact`. A record can give several facts: a comprehensive medical
 * exam meets the comprehensive medical item, the yearly physical and the periodic exams.
 */
const fact = (id: string, type: string, nature: string | null, out: string): DecisionRule => ({
  id,
  when: [{ eq: type }, nature === null ? { any: true } : { eq: nature }],
  then: { fact: out },
});

export const HEALTH_OOH_FACTS: DecisionTable = {
  key: 'person.health-ooh-facts',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['type', 'nature'],
  outputs: ['fact'],
  rules: [
    fact('five-day', 'assessment', 'five-day-physical', 'health.exam-5-day'),
    fact('five-day-physical', 'assessment', 'five-day-physical', 'health.exam-physical'),
    fact('medical', 'assessment', 'comprehensive-medical', 'health.exam-medical'),
    fact('medical-physical', 'assessment', 'comprehensive-medical', 'health.exam-physical'),
    fact('annual-physical', 'assessment', 'annual-physical', 'health.exam-physical'),
    fact('well-child', 'assessment', 'well-child', 'health.exam-physical'),
    fact('dental', 'assessment', 'dental', 'health.exam-dental'),
    fact('vision', 'assessment', 'vision', 'health.exam-vision'),
    fact('periodic', 'assessment', null, 'health.exam-periodic'),
    fact('medication', 'medication', null, 'health.medication'),
  ],
};

export const PERSON_HEALTH_RULES: readonly DecisionTable[] = [HEALTH_OOH_FACTS];
