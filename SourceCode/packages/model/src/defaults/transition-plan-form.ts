import type { FormDefinition, SectionDefinition } from '@ccwis/engine-forms';
import {
  actions,
  area,
  col,
  day,
  DOCUMENTATION,
  EDUCATION,
  EMPLOYMENT,
  FINANCIAL,
  grid,
  heading,
  radio,
  SUMMARY,
  text,
  TRANSPORTATION,
  YES_NO,
  YES_NO_UNSURE,
} from './transition-plan-form-a.js';

export { OFFICIAL_DOCUMENTS_GRID } from './transition-plan-form-a.js';

/** Increment 240 (B14): the last five pages of the youth transition plan, and the form itself. */

const HOUSING: SectionDefinition = {
  key: 'housing',
  label: 'SAFE & STABLE Housing',
  icon: 'home',
  fields: [
    area('goal', 'Safe Housing Goal'),
    area('plan', 'Housing plan for after exit foster care'),
    day('rentalApplicationOn', 'Date Sample Rental Application Completed'),
    text('contact', 'Phone and/or email'),
    area('progress', 'Progress on Housing Goals'),
  ],
};

const COMMUNITY: SectionDefinition = {
  key: 'community',
  label: 'Community, Culture & Social Life',
  icon: 'groups',
  fields: [
    area('goal', 'Goal'),
    grid('connections', 'COMMUNITY CONNECTIONS', [
      col('connection', 'COMMUNITY CONNECTIONS', { required: true }),
      col('contactPerson', 'CONTACT PERSON'),
      col('phone', 'PHONE'),
    ]),
    area('progress', 'Progress'),
  ],
};

/** The insurance grid: one row per kind of coverage (code table `ytp-insurance-kind`). */
export const INSURANCE_GRID = 'insurance';

const SELF_CARE: SectionDefinition = {
  key: 'self-care',
  label: 'SELF-CARE & HEALTH',
  icon: 'medical_services',
  fields: [
    area('goal', 'Self-Care & Health Goal'),
    area('healthInformation', 'Health information'),
    area('insuranceOnRecord', 'Health insurance on record'),
    {
      key: INSURANCE_GRID,
      label: 'Insurance',
      type: 'grid',
      columns: [
        col('kind', 'Insurance', { readOnly: true }),
        col('coverage', 'coverage (name of company/plan)'),
        col('policy', 'Policy #', { maxLength: 100 }),
        {
          key: 'continues',
          label: 'Does current plan continue after leaving foster care?',
          type: 'select',
          codeTable: YES_NO_UNSURE,
        },
        day('endOn', 'Anticipated end date of coverage', {
          requiredWhen: { field: 'continues', equals: 'no' },
          requiredMessage: 'Please Select Anticipated end date of coverage',
        }),
      ],
    },
    text('primaryDoctor', 'Current Primary Doctor/Clinic'),
    text('primaryDoctorAddress', 'Office Address'),
    { key: 'primaryDoctorPhone', label: 'Phone', type: 'phone' },
    area('otherProviders', 'Other Medical Providers'),
    text('otherProvidersAddress', 'Address'),
    area('healthNeeds', 'Health Needs'),
    text('eyeDoctor', 'Current Eye Doctor/Vision Center'),
    { key: 'eyeDoctorPhone', label: 'Phone', type: 'phone' },
    text('counselor', 'Current Counselor or Therapist'),
    text('counselorAddress', 'Office Address'),
    { key: 'counselorPhone', label: 'Phone', type: 'phone' },
    text('dentist', 'Current Primary Dentist'),
    text('dentistAddress', 'Office Address'),
    { key: 'dentistPhone', label: 'Phone', type: 'phone' },
    area('prescriptions', 'Prescriptions'),
    area('allergies', 'Known Allergies'),
    text('allergySpecialist', 'Allergy Specialist'),
    radio('immunizations', 'Immunizations Up to Date', YES_NO_UNSURE),
    radio('immunizationSchedule', 'Have copy of Immunization Schedule', YES_NO),
    radio('glasses', 'Glasses?', YES_NO),
    radio('contactLenses', 'Contacts?', YES_NO),
    text('otherNeeds', 'Other Needs'),
    radio('eyeMedicine', 'Eye Medicine?', YES_NO),
    area('behavioralNeeds', 'Behavioral Health Needs'),
    area('dentalNeeds', 'Dental Needs'),
    day('lastAppointmentOn', 'Date of last appointment', { required: true }),
    actions('selfCare'),
    area('progress', 'Progress on Health Goals'),
  ],
};

const CONNECTIONS: SectionDefinition = {
  key: 'connections',
  label: 'PERMANENT & SUPPORTIVE CONNECTIONS',
  icon: 'people',
  fields: [
    area('goal', 'Legal Permanence and Natural Supports Goal'),
    text('permanencyPlan', 'My Primary Permanency Plan'),
    area('notes', 'Notes'),
    grid('family', 'RELATIONSHIP WITH FAMILY', [
      col('name', 'NAME OF SIBLINGS, CHILD(REN) AND OTHERS', { required: true }),
      col('relationship', 'RELATIONSHIP'),
      col('availability', 'AVAILABILITY'),
      col('contactMethod', 'CONTACT METHOD'),
    ]),
    grid('supports', 'SUPPORTIVE PEOPLE (NATURAL SUPPORTS) IN MY LIFE', [
      col('name', 'NAME', { required: true }),
      col('phone', 'PHONE'),
      col('address', 'ADDRESS'),
      col('email', 'EMAIL'),
      col('relationship', 'RELATIONSHIP'),
      col('supports', 'SUPPORTS PROVIDED'),
    ]),
    actions('connections'),
    area('progress', 'Progress on Permanency Goals'),
  ],
};

const MEETING: SectionDefinition = {
  key: 'meeting',
  label: 'YTP MEETING',
  icon: 'event',
  fields: [
    grid('parkingLot', 'Parking Lot', [
      col('item', 'PARKING LOT ITEM', { required: true }),
      col('followUp', 'PLAN FOR FOLLOW-UP AND BY WHO'),
    ]),
    radio('nextScheduled', 'Was next YTP Meeting Scheduled?', YES_NO),
    {
      key: 'nextOn',
      label: 'Date of the Next YTP Meeting',
      type: 'date',
      visibleWhen: { field: 'nextScheduled', equals: 'yes' },
    },
    text('nextTime', 'Time of the Next YTP Meeting', {
      maxLength: 20,
      visibleWhen: { field: 'nextScheduled', equals: 'yes' },
    }),
    text('nextLocation', 'Location of the Next YTP Meeting', {
      visibleWhen: { field: 'nextScheduled', equals: 'yes' },
    }),
    text('facilitatedBy', 'YTP Meeting Facilitated By'),
    text('notesBy', 'YTP Meeting Notes Completed By'),
    grid('participants', 'Participants', [col('name', 'Name', { required: true }), day('on', 'Date')]),
    heading('signatures', 'Signatures'),
    {
      key: 'youthSignedOriginal',
      label: "Youth's Signature obtained on original document",
      type: 'checkbox',
    },
    {
      key: 'youthSignature',
      label: 'Signature',
      type: 'signature',
      requiredWhen: { field: 'youthSignedOriginal', in: [false] },
    },
    day('youthSignedOn', 'Youth Sign Date', {
      required: true,
      requiredMessage: 'Please enter valid Youth Sign Date',
    }),
    { key: 'caseworkerSignature', label: 'Caseworker Signature', type: 'signature', required: true },
    day('caseworkerSignedOn', 'Caseworker Sign Date', {
      required: true,
      requiredMessage: 'Please enter valid Caseworker Sign Date',
    }),
  ],
};

export const TRANSITION_PLAN_SECTIONS = [
  'summary',
  'education',
  'employment',
  'transportation',
  'documentation',
  'financial',
  'housing',
  'community',
  'self-care',
  'connections',
  'meeting',
] as const;

/**
 * The plan's answers, v1, one section per page. Each page's Save checks only its own section
 * (required answers included); Send For Approval needs every required answer of the form. The
 * automatic fields (`casework.transition-plan-fields`) are filled by the system and never typed.
 */
export const TRANSITION_PLAN_FORM: FormDefinition = {
  key: 'casework.transition-plan',
  version: 1,
  sections: [
    SUMMARY,
    EDUCATION,
    EMPLOYMENT,
    TRANSPORTATION,
    DOCUMENTATION,
    FINANCIAL,
    HOUSING,
    COMMUNITY,
    SELF_CARE,
    CONNECTIONS,
    MEETING,
  ],
};
