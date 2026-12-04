import {
  bigint,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { softDelete, standardColumns } from './columns.js';
import { agency } from './platform.js';
import { agencyIdColumn, tenantIsolation } from './tenancy.js';

/**
 * Module `person`: the master person index (data model §2.3; ADR-0008). One person record per
 * human across all programmes; search-before-create is enforced by the API.
 */
export const personSchema = pgSchema('person');

export const person = personSchema
  .table(
    'person',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      personNumber: text('person_number').notNull(),
      givenName: text('given_name').notNull(),
      familyName: text('family_name').notNull(),
      birthDate: date('birth_date'),
      birthDateEstimated: boolean('birth_date_estimated').notNull().default(false),
      sex: text('sex'),
      phone: text('phone'),
      addressLine: text('address_line'),
      city: text('city'),
      county: text('county'),
      /** Demographics (data model §2.3; AFCARS race and ethnicity). Code values. */
      primaryLanguage: text('primary_language'),
      interpreterNeeded: boolean('interpreter_needed').notNull().default(false),
      races: text('races').array().notNull().default([]),
      ethnicity: text('ethnicity'),
      tribalAffiliation: text('tribal_affiliation'),
      deathDate: date('death_date'),
      /**
       * AFCARS 1355.44(b)(15)–(b)(16) (increment 36): a prior finalised adoption or legalised
       * guardianship of the child (yes | no | abandoned), the month it took effect, intercountry.
       */
      priorAdoption: text('prior_adoption'),
      priorAdoptionOn: date('prior_adoption_on'),
      priorAdoptionIntercountry: boolean('prior_adoption_intercountry'),
      priorGuardianship: text('prior_guardianship'),
      priorGuardianshipOn: date('prior_guardianship_on'),
      /** The birth identity of an adopted child, sealed when the link was broken (increment 29). */
      sealedAt: timestamp('sealed_at', { withTimezone: true }),
      /** Increment 88 (CJAMS person profile). Code values where coded. */
      namePrefix: text('name_prefix'),
      nameSuffix: text('name_suffix'),
      deathDateEstimated: boolean('death_date_estimated').notNull().default(false),
      secondaryLanguage: text('secondary_language'),
      /** marital-status; CJAMS requires it for a caregiver. */
      maritalStatus: text('marital_status'),
      maritalComment: text('marital_comment'),
      /** yes-no-unknown. */
      usCitizen: text('us_citizen'),
      citizenship: text('citizenship'),
      nationality: text('nationality'),
      religion: text('religion'),
      occupation: text('occupation'),
      /**
       * Height, weight, hair, eyes, skin, build, marks or tattoos, glasses (free text each, before
       * increment 149); from increment 149 coded: heightFeet, heightInches, weightPounds,
       * weightOunces, tattoo, glassesWorn, hairColor, hairTexture, eyeColor, skinTone, physicalBuild.
       */
      physical: jsonb('physical'),
      /** Increment 149 (CJAMS person profile, video 1 f0012–f0019). */
      middleName: text('middle_name'),
      /** mother-married-at-birth (AFCARS); a child only. */
      motherMarried: text('mother_married'),
      /** yes-no-unknown: "ICWA Status Inquiry?" and "Is child ICWA under definition". */
      icwaInquiry: text('icwa_inquiry'),
      icwaUnderDefinition: text('icwa_under_definition'),
      /**
       * Increment 179 (CJAMS Person Module r43–r47): when the inquiry is Yes, "Current member or
       * eligible for membership?" (yes-no-unknown) and "Name of Federally Recognized Tribe"; when the
       * child is ICWA under definition, "Indicate whether legal notice was sent to the tribe"
       * (yes-no-unknown) and, when Yes, "Date of Notification".
       */
      icwaMembership: text('icwa_membership'),
      icwaTribeName: text('icwa_tribe_name'),
      icwaLegalNotice: text('icwa_legal_notice'),
      icwaNotifiedOn: date('icwa_notified_on'),
      /** country: the second citizenship (the first is `citizenship`). */
      secondaryCitizenship: text('secondary_citizenship'),
      sexOffenderChecked: boolean('sex_offender_checked').notNull().default(false),
      judiciaryCaseSearch: boolean('judiciary_case_search').notNull().default(false),
      safeHavenBaby: boolean('safe_haven_baby').notNull().default(false),
      birthMatch: boolean('birth_match').notNull().default(false),
      substanceExposedNewborn: boolean('substance_exposed_newborn').notNull().default(false),
      /** Increment 173 (CJAMS "Select Substance Class"): code value sen-substance-class. */
      senSubstanceClass: text('sen_substance_class'),
      /** "SEN Change History": [{ value, on, by }] each time the flag changed. */
      senHistory: jsonb('sen_history').notNull().default([]),
      /**
       * Increment 158 (F5): a duplicate merged into another person. The record stays (history,
       * unmerge); searches leave it out and its page points to the survivor.
       */
      mergedIntoId: uuid('merged_into_id'),
      mergedAt: timestamp('merged_at', { withTimezone: true }),
      /**
       * Increment 214 (owner Q8, 2026-11-04): the "PersonNumber" shown on screen as "Person ID". A
       * sequence-generated whole number, unique per agency (the identity sequence is shared, so it
       * is unique across agencies too). `person_number` keeps its text value for extracts and history.
       */
      personNumberSeq: bigint('person_number_seq', { mode: 'number' })
        .notNull()
        .generatedByDefaultAsIdentity(),
      /** Increment 214 (Q10): the current photo, a document in the restricted `person-photo` category. */
      photoDocumentId: uuid('photo_document_id'),
      /** Increment 214 (C-2.1): the current living arrangement (person-living-arrangement) and its description. */
      livingArrangement: text('living_arrangement'),
      livingArrangementDescription: text('living_arrangement_description'),
    },
    (t) => [
      uniqueIndex('person_number_uq').on(t.agencyId, t.personNumber),
      uniqueIndex('person_number_seq_uq').on(t.agencyId, t.personNumberSeq),
      // Increment 182: name search candidates by lower-case name, equal or prefix (LIKE 'abc%').
      index('person_family_lower_idx').on(t.agencyId, sql`lower(${t.familyName}) text_pattern_ops`),
      index('person_given_lower_idx').on(t.agencyId, sql`lower(${t.givenName}) text_pattern_ops`),
      tenantIsolation('person'),
    ],
  )
  .enableRLS();

export const relationship = personSchema
  .table(
    'relationship',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      personAId: uuid('person_a_id')
        .notNull()
        .references(() => person.id),
      personBId: uuid('person_b_id')
        .notNull()
        .references(() => person.id),
      /** Code value from the `relationship-type` table, read as "A is <type> of B". */
      type: text('type').notNull(),
      /** Increment 88 (CJAMS "Is caregiver?"): A cares for B. */
      isCaregiver: boolean('is_caregiver').notNull().default(false),
    },
    () => [tenantIsolation('relationship')],
  )
  .enableRLS();

/**
 * Profile sections of a person (data model §2.3; increment 10). Every row has an agency, a person,
 * standard columns and soft delete ("entered in error"); history is kept with from/to dates.
 */
const section = () => ({
  ...standardColumns,
  ...softDelete,
  agencyId: agencyIdColumn().references(() => agency.id),
  personId: uuid('person_id')
    .notNull()
    .references(() => person.id),
  fromOn: date('from_on'),
  toOn: date('to_on'),
  note: text('note'),
});

/** Other names: alias, maiden, also known as (code value person-name-type). */
export const personName = personSchema
  .table(
    'person_name',
    {
      ...section(),
      type: text('type').notNull(),
      givenName: text('given_name').notNull(),
      familyName: text('family_name').notNull(),
    },
    () => [tenantIsolation('person_name')],
  )
  .enableRLS();

/** Identifiers (SSN, Medicaid, state id, tribal enrolment); the value is masked when shown. */
export const personIdentifier = personSchema
  .table(
    'person_identifier',
    {
      ...section(),
      type: text('type').notNull(),
      value: text('value').notNull(),
      verifiedOn: date('verified_on'),
      /** Increment 214 (C-2.1 "SSN verified"): the number was verified (the verified-on date stays optional). */
      verified: boolean('verified').notNull().default(false),
    },
    () => [tenantIsolation('person_identifier')],
  )
  .enableRLS();

/** Addresses with history; a confidential address is shown only to staff working the person's cases. */
export const personAddress = personSchema
  .table(
    'person_address',
    {
      ...section(),
      type: text('type').notNull(),
      line1: text('line1').notNull(),
      line2: text('line2'),
      city: text('city').notNull(),
      state: text('state'),
      postalCode: text('postal_code'),
      county: text('county'),
      confidential: boolean('confidential').notNull().default(false),
      /** Increment 149 (CJAMS Add New Address, video 1 f0871; video 3 f0075, f0076). */
      householdMember: boolean('household_member').notNull().default(false),
      /** known-danger: yes | no | unknown. */
      knownDanger: text('known_danger'),
      approximateDuration: text('approximate_duration'),
      /** The address the worker marked "Current Address" (one per person). */
      isCurrent: boolean('is_current').notNull().default(false),
      /**
       * C19 (CCWIS Field mobile app, MOB-GEO-02, MOB-GEO-03): where the address is, from the address
       * provider (platform address lookup), when the agency turns geocoding on. `geocodedAddress` is
       * the address text that was looked up: when the address changes, the coordinates no longer
       * apply and are looked up again. Null coordinates with a geocodedAddress: the provider found
       * no place for it. A confidential address is never sent to the provider.
       */
      latitude: doublePrecision('latitude'),
      longitude: doublePrecision('longitude'),
      geocodedAddress: text('geocoded_address'),
      geocodedAt: timestamp('geocoded_at', { withTimezone: true }),
    },
    () => [tenantIsolation('person_address')],
  )
  .enableRLS();

/** Phone numbers and email, with whether it is safe to contact the person there. */
export const contactMethod = personSchema
  .table(
    'contact_method',
    {
      ...section(),
      type: text('type').notNull(),
      value: text('value').notNull(),
      preferred: boolean('preferred').notNull().default(false),
      safeToContact: boolean('safe_to_contact').notNull().default(true),
      /** Increment 149 (CJAMS Add New Email "Type*"): email-type, for an e-mail address. */
      emailType: text('email_type'),
    },
    () => [tenantIsolation('contact_method')],
  )
  .enableRLS();

/** Schooling: school, grade, IEP or 504 plan. */
export const educationRecord = personSchema
  .table(
    'education_record',
    {
      ...section(),
      school: text('school').notNull(),
      grade: text('grade'),
      iep: boolean('iep').notNull().default(false),
      plan504: boolean('plan_504').notNull().default(false),
      /** AFCARS 1355.44(b)(11)–(b)(12) (increment 36): code values school-enrollment, education-level. */
      enrollment: text('enrollment'),
      level: text('level'),
      /**
       * Increment 155 (CJAMS Education Details, video 1 f0095; video 3 f0089): the directory school
       * (code table `school`), Enrollment Date, the CJAMS lists, the school contact and office number,
       * absences, Current Grade (education-level), Special Education? (yes-no) with the IEP and IFSP
       * start dates, and the school address filled from the directory. `fromOn`/`toOn` are the
       * attendance start and end dates; `level` is Highest Grade Completed (AFCARS (b)(12)).
       */
      schoolCode: text('school_code'),
      enrolledOn: date('enrolled_on'),
      enrollmentDelay: text('enrollment_delay'),
      educationProgram: text('education_program'),
      schoolSetting: text('school_setting'),
      transportation: text('transportation'),
      exitReason: text('exit_reason'),
      sasid: text('sasid'),
      noNewEnrollment: boolean('no_new_enrollment').notNull().default(false),
      contactName: text('contact_name'),
      officePhone: text('office_phone'),
      officePhoneExt: text('office_phone_ext'),
      schoolSchedule: text('school_schedule'),
      schoolAdjustment: text('school_adjustment'),
      daysAbsent: integer('days_absent'),
      absenceStatus: text('absence_status'),
      extracurricular: text('extracurricular'),
      disciplinaryAction: text('disciplinary_action'),
      summerSchool: text('summer_school'),
      currentGrade: text('current_grade'),
      specialEducation: text('special_education'),
      iepStartOn: date('iep_start_on'),
      ifspStartOn: date('ifsp_start_on'),
      addressLine1: text('address_line1'),
      addressLine2: text('address_line2'),
      city: text('city'),
      state: text('state'),
      county: text('county'),
      postalCode: text('postal_code'),
      /** Attendance Information grid: each change of the attendance dates or exit reason, stamped. */
      attendanceHistory: jsonb('attendance_history').notNull().default([]),
      /** Best Interest Determination (BID) entries, saved with the education record (CJAMS UPDATE note). */
      bestInterest: jsonb('best_interest').notNull().default([]),
      /** Education Alerts: action type, start and end, stamped with who changed them and when. */
      alerts: jsonb('alerts').notNull().default([]),
    },
    () => [tenantIsolation('education_record')],
  )
  .enableRLS();

/** Health: condition, medication (psychotropic flag), immunisation, provider, insurance, allergy. Sensitive. */
export const healthRecord = personSchema
  .table(
    'health_record',
    {
      ...section(),
      type: text('type').notNull(),
      description: text('description').notNull(),
      psychotropic: boolean('psychotropic').notNull().default(false),
      provider: text('provider'),
      /** AFCARS 1355.44(b)(10) category of a diagnosed condition (code value afcars-condition; increment 36). */
      afcarsCondition: text('afcars_condition'),
      /** Increment 190 (SEN-44): CJAMS "Medical Conditions for Children" (code child-medical-condition). */
      medicalCondition: text('medical_condition'),
      /**
       * Increment 230 (OOH-D-46): structured details by kind. `{ hospitalization: { erVisitOn,
       * admittedOn, hospitalName, hospitalizationType, overstay, dischargedOn, … } }` for a
       * hospitalization (see docs/briefs/increment-230.md); `{}` for every other record.
       */
      details: jsonb('details').notNull().default({}),
    },
    () => [tenantIsolation('health_record')],
  )
  .enableRLS();

/** Employment and income; amounts in integer cents. Sensitive. */
export const incomeRecord = personSchema
  .table(
    'income_record',
    {
      ...section(),
      source: text('source').notNull(),
      employer: text('employer'),
      amountCents: integer('amount_cents').notNull(),
      frequency: text('frequency').notNull(),
      verifiedOn: date('verified_on'),
      /** Increment 97 (CJAMS 18-21): hours worked a month, for the 80-hour extended care condition. */
      hoursPerMonth: integer('hours_per_month'),
    },
    () => [tenantIsolation('income_record')],
  )
  .enableRLS();

/** Increment 88 (CJAMS person profile): the four worker-safety questions, each answered with a reason. */
export const workerSafety = personSchema
  .table(
    'worker_safety',
    {
      ...section(),
      /** Code value worker-safety-question. */
      question: text('question').notNull(),
      /** Code value yes-no-unknown. */
      answer: text('answer').notNull(),
      reason: text('reason'),
    },
    () => [tenantIsolation('worker_safety')],
  )
  .enableRLS();

/**
 * Increment 88 (CJAMS program assignments): which program a person is served under on a CPS or
 * service case, from when to when. A person with an open assignment is active on the case; moving
 * ends one assignment and starts the next.
 */
export const programAssignment = personSchema
  .table(
    'program_assignment',
    {
      ...standardColumns,
      ...softDelete,
      agencyId: agencyIdColumn().references(() => agency.id),
      personId: uuid('person_id')
        .notNull()
        .references(() => person.id),
      /** investigation.case or casework.service-case. */
      recordType: text('record_type').notNull(),
      recordId: uuid('record_id').notNull(),
      /** Code values program-area and sub-program-area. */
      programArea: text('program_area').notNull(),
      subProgramArea: text('sub_program_area'),
      startOn: date('start_on').notNull(),
      endOn: date('end_on'),
      /** Code value program-end-reason. */
      endReason: text('end_reason'),
      /** CJAMS "IFPS at-risk child?" for in-home family preservation. */
      ifpsAtRisk: boolean('ifps_at_risk').notNull().default(false),
    },
    () => [tenantIsolation('program_assignment')],
  )
  .enableRLS();
