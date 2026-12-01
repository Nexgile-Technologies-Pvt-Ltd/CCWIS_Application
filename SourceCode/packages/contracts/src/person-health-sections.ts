import type { HealthSubsectionDef } from './person-health-types.js';
import { comments, dated } from './person-health-fields.js';
import { HEALTH_SUBSECTIONS_2 } from './person-health-sections-2.js';

/**
 * The Health sub-sections of the person profile in the reference's sub-menu order (part B §B9):
 * Person Health Summary, Examination, Birth/Neonatal Information, Reproductive Health,
 * Hospitalization, Immunization, Behavioral Health/Substance Use, Disabilities/Special Needs, Family
 * History, Feeding Information, Insurance Information, Conditions/Disorders, Medication Including
 * Psychotropic, Provider Information, Mobility/Speech, Sleeping, Elimination, Health Passport. The
 * summary, hospitalization (increment 230) and health passport (229) have their own components;
 * the rest are defined here. The grid headers are the reference's columns (B9); where the reference
 * gives no field list, the fields are standard CCWIS health fields (defaults to confirm, listed in
 * docs/briefs/demo-validation-video10-person-card.md).
 */
const HEALTH_SUBSECTIONS_1: readonly HealthSubsectionDef[] = [
  {
    kind: 'examination',
    label: 'Examination',
    icon: 'medical_services',
    item: 'examination',
    type: 'assessment',
    types: ['assessment'],
    intro:
      'Exams and screenings. In out-of-home care: a physical within 5 days, then the comprehensive medical, dental and vision exams, and the recurring schedule.',
    columns: [
      { header: 'NATURE OF EXAM', field: 'natureOfExam' },
      { header: 'APPOINTMENT DATE', field: 'appointmentOn' },
      { header: 'NEXT APPOINTMENT DATE', field: 'nextAppointmentOn' },
      { header: 'SPECIALTY EXAM', field: 'specialtyExam' },
      { header: 'PROVIDER INFO', field: 'providerInfo' },
    ],
    fields: [
      {
        key: 'natureOfExam',
        label: 'Nature of exam',
        kind: 'code',
        table: 'health-exam-nature',
        required: true,
      },
      {
        key: 'appointmentOn',
        label: 'Appointment date',
        kind: 'date',
        column: 'fromOn',
        required: true,
        future: true,
      },
      { key: 'nextAppointmentOn', label: 'Next appointment date', kind: 'date', future: true },
      { key: 'specialtyExam', label: 'Specialty exam', kind: 'code', table: 'health-specialty-exam' },
      { key: 'providerInfo', label: 'Provider info', kind: 'text', column: 'provider', required: true },
      { key: 'providerPhone', label: 'Provider phone', kind: 'text' },
      { key: 'results', label: 'Results and recommendations', kind: 'textarea' },
      { key: 'followUpNeeded', label: 'Follow-up needed', kind: 'yes-no' },
      comments,
    ],
  },
  {
    kind: 'birth',
    label: 'Birth/Neonatal Information',
    icon: 'favorite',
    item: 'birth information',
    type: 'birth-neonatal',
    types: ['birth-neonatal'],
    under5: true,
    columns: [
      { header: 'BIRTH WEIGHT (LB)', field: 'birthWeightLb' },
      { header: 'GESTATION (WEEKS)', field: 'gestationWeeks' },
      { header: 'DELIVERY TYPE', field: 'deliveryType' },
      { header: 'SUBSTANCE EXPOSED', field: 'substanceExposed' },
      { header: 'NICU STAY', field: 'nicuStay' },
    ],
    fields: [
      dated('Date recorded'),
      { key: 'birthPlace', label: 'Place of birth (hospital)', kind: 'text', column: 'provider' },
      { key: 'birthWeightLb', label: 'Birth weight (lb)', kind: 'number' },
      { key: 'birthWeightOz', label: 'Birth weight (oz)', kind: 'number' },
      { key: 'birthLengthIn', label: 'Birth length (in)', kind: 'number' },
      { key: 'gestationWeeks', label: 'Gestation (weeks)', kind: 'number' },
      { key: 'deliveryType', label: 'Delivery type', kind: 'code', table: 'health-delivery-type' },
      { key: 'apgarScore', label: 'Apgar score', kind: 'text' },
      {
        key: 'medicalCondition',
        label: 'Medical condition for children',
        kind: 'code',
        table: 'child-medical-condition',
        column: 'medicalCondition',
      },
      {
        key: 'substanceExposed',
        label: 'Prenatally exposed to substances',
        kind: 'yes-no-unknown',
        required: true,
      },
      { key: 'nicuStay', label: 'NICU stay', kind: 'yes-no' },
      {
        key: 'nicuDays',
        label: 'Days in the NICU',
        kind: 'number',
        shownWhen: { field: 'nicuStay', equals: 'yes' },
      },
      { key: 'complications', label: 'Complications at birth', kind: 'textarea' },
      comments,
    ],
  },
  {
    kind: 'reproductive',
    label: 'Reproductive Health',
    icon: 'favorite_border',
    item: 'reproductive health record',
    type: 'reproductive-health',
    types: ['reproductive-health', 'pregnancy'],
    typeWhen: { field: 'currentlyPregnant', equals: 'yes', type: 'pregnancy' },
    columns: [
      { header: 'DATE', field: 'recordedOn' },
      { header: 'CURRENTLY PREGNANT', field: 'currentlyPregnant' },
      { header: 'EXPECTED DUE DATE', field: 'dueOn' },
      { header: 'PRENATAL CARE', field: 'prenatalCare' },
      { header: 'PARENTING', field: 'parenting' },
    ],
    fields: [
      dated(),
      { key: 'currentlyPregnant', label: 'Currently pregnant', kind: 'yes-no-unknown', required: true },
      {
        key: 'dueOn',
        label: 'Expected due date',
        kind: 'date',
        future: true,
        shownWhen: { field: 'currentlyPregnant', equals: 'yes' },
      },
      {
        key: 'prenatalCare',
        label: 'Receiving prenatal care',
        kind: 'yes-no',
        shownWhen: { field: 'currentlyPregnant', equals: 'yes' },
      },
      { key: 'parenting', label: 'Is a parent', kind: 'yes-no' },
      {
        key: 'numberOfChildren',
        label: 'Number of children',
        kind: 'number',
        shownWhen: { field: 'parenting', equals: 'yes' },
      },
      { key: 'familyPlanning', label: 'Family planning services offered', kind: 'yes-no' },
      { key: 'endedOn', label: 'End date', kind: 'date', column: 'toOn' },
      comments,
    ],
  },
  {
    kind: 'immunization',
    label: 'Immunization',
    icon: 'sanitizer',
    item: 'immunization',
    type: 'immunisation',
    types: ['immunisation'],
    intro: 'Grouped by vaccine, with the recommended schedule.',
    columns: [
      { header: 'VACCINE', field: 'vaccine' },
      { header: 'DOSE', field: 'dose' },
      { header: 'DATE', field: 'vaccinatedOn' },
      { header: 'AGE AT VACCINATION', field: 'ageAt' },
      { header: 'SOURCE', field: 'source' },
      { header: 'STATUS', field: 'status' },
      { header: 'UPDATED ON', field: 'updatedAt' },
    ],
    fields: [
      { key: 'vaccine', label: 'Vaccine', kind: 'code', table: 'vaccine', required: true },
      { key: 'dose', label: 'Dose number', kind: 'number' },
      { key: 'vaccinatedOn', label: 'Date', kind: 'date', column: 'fromOn', required: true },
      { key: 'source', label: 'Source', kind: 'code', table: 'immunization-source', required: true },
      { key: 'status', label: 'Status', kind: 'code', table: 'immunization-status', required: true },
      { key: 'givenBy', label: 'Given by', kind: 'text', column: 'provider' },
      comments,
    ],
  },
  {
    kind: 'behavioral',
    label: 'Behavioral Health/Substance Use',
    icon: 'sentiment_neutral',
    item: 'behavioral health record',
    type: 'behavioural-health',
    types: ['behavioural-health'],
    intro: 'Saving a behavioral health record reminds the worker to complete the CANS.',
    columns: [
      { header: 'BEHAVIORAL HEALTH', field: 'behavioralHealth' },
      { header: 'TOBACCO', field: 'tobaccoUse' },
      { header: 'DRUG', field: 'drugUse' },
      { header: 'ALCOHOL USE', field: 'alcoholUse' },
    ],
    fields: [
      {
        key: 'behavioralHealth',
        label: 'Behavioral health',
        kind: 'code',
        table: 'behavioral-health-concern',
        required: true,
      },
      { key: 'tobaccoUse', label: 'Tobacco', kind: 'yes-no-unknown', required: true },
      { key: 'drugUse', label: 'Drug', kind: 'yes-no-unknown', required: true },
      { key: 'alcoholUse', label: 'Alcohol use', kind: 'yes-no-unknown', required: true },
      { key: 'treatmentType', label: 'Treatment type', kind: 'code', table: 'behavioral-treatment-type' },
      { key: 'evaluationOn', label: 'Evaluation date', kind: 'date', column: 'fromOn' },
      { key: 'providerName', label: 'Provider', kind: 'text', column: 'provider' },
      { key: 'providerAddress', label: 'Provider address', kind: 'text' },
      comments,
    ],
  },
  {
    kind: 'disabilities',
    label: 'Disabilities/Special Needs',
    icon: 'accessible_forward',
    item: 'disability or special need',
    type: 'condition',
    types: ['condition'],
    match: 'afcars',
    intro: 'Also written by the child removal’s Disability details (Yes adds a disability, No ends it).',
    columns: [
      { header: 'DISABILITY', field: 'afcarsCondition' },
      { header: 'DIAGNOSED ON', field: 'diagnosedOn' },
      { header: 'DIAGNOSED BY', field: 'diagnosedBy' },
      { header: 'END DATE', field: 'endedOn' },
    ],
    fields: [
      {
        key: 'afcarsCondition',
        label: 'Disability or special need',
        kind: 'code',
        table: 'afcars-condition',
        column: 'afcarsCondition',
        required: true,
      },
      { key: 'diagnosedOn', label: 'Diagnosed on', kind: 'date', column: 'fromOn' },
      { key: 'diagnosedBy', label: 'Diagnosed by', kind: 'text', column: 'provider' },
      { key: 'supports', label: 'Special needs and supports', kind: 'textarea' },
      { key: 'endedOn', label: 'End date', kind: 'date', column: 'toOn' },
      comments,
    ],
  },
];

export const HEALTH_SUBSECTIONS: readonly HealthSubsectionDef[] = [
  ...HEALTH_SUBSECTIONS_1,
  ...HEALTH_SUBSECTIONS_2,
];

/** The definition of one kind, if there is one. */
export function healthSubsection(kind: string): HealthSubsectionDef | undefined {
  return HEALTH_SUBSECTIONS.find((s) => s.kind === kind);
}
