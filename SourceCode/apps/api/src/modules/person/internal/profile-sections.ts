import {
  contactMethod,
  educationRecord,
  healthRecord,
  incomeRecord,
  personAddress,
  personIdentifier,
  personName,
  workerSafety,
} from '@ccwis/db';
import { ForbiddenError } from '@ccwis/contracts';
import { z } from 'zod';
import { EDUCATION_CODES, EducationBody } from './profile-education.js';
import { HealthDetailsBody } from './health-details.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const code = z.string().trim().min(1).max(64);
const text = (max: number) => z.string().trim().min(1).max(max);
const optional = (max: number) => z.string().trim().max(max).optional();

/** Fields every section shares: the period it was true and a note. */
const common = {
  fromOn: isoDate.nullish(),
  toOn: isoDate.nullish(),
  note: optional(2000),
};

/**
 * The profile sections of a person (data model §2.3; increment 10), as data: table, request body,
 * coded fields and sensitivity. One service and one controller serve all of them.
 */
export const SECTIONS = {
  names: {
    table: personName,
    label: 'Other name',
    sensitive: false,
    body: z.object({ ...common, type: code, givenName: text(80), familyName: text(80) }),
    codes: { type: 'person-name-type' },
  },
  identifiers: {
    table: personIdentifier,
    label: 'Identifier',
    sensitive: false,
    // Increment 214 (C-2.1): the verified flag (e.g. "SSN verified"); the date stays optional.
    body: z.object({
      ...common,
      type: code,
      value: text(40),
      verifiedOn: isoDate.nullish(),
      verified: z.boolean().optional(),
    }),
    codes: { type: 'identifier-type' },
  },
  addresses: {
    table: personAddress,
    label: 'Address',
    sensitive: false,
    body: z.object({
      ...common,
      type: code,
      line1: text(200),
      line2: optional(200),
      city: text(80),
      // Increment 149 (CJAMS Add New Address, video 1 f0871): State* (list), Zip Code*, County
      // (list), "Is this a household member", "Known danger at address?*", approximate duration
      // (25 characters) and the current address.
      state: code,
      postalCode: text(10),
      county: code.optional(),
      confidential: z.boolean().optional(),
      householdMember: z.boolean().optional(),
      knownDanger: code,
      approximateDuration: optional(25),
      isCurrent: z.boolean().optional(),
    }),
    codes: { type: 'address-type', state: 'us-state', county: 'county', knownDanger: 'known-danger' },
  },
  contacts: {
    table: contactMethod,
    label: 'Contact method',
    sensitive: false,
    body: z.object({
      ...common,
      type: code,
      value: text(120),
      preferred: z.boolean().optional(),
      safeToContact: z.boolean().optional(),
      /** Increment 149 (CJAMS Add New Email "Type*"): required for an e-mail address. */
      emailType: code.optional(),
      /** Video 10 (C-2.4): the worker confirmed replacing the current primary (never stored). */
      replacePrimary: z.boolean().optional(),
    }),
    codes: { type: 'contact-method-type', emailType: 'email-type' },
  },
  // Increment 155: the CJAMS Education Details (profile-education.ts).
  education: {
    table: educationRecord,
    label: 'Education record',
    sensitive: false,
    body: EducationBody,
    codes: EDUCATION_CODES,
  },
  health: {
    table: healthRecord,
    label: 'Health record',
    sensitive: true,
    body: z.object({
      ...common,
      type: code,
      // Increment 230: optional only when hospitalization details describe the record (health-details.ts).
      description: text(500).optional(),
      psychotropic: z.boolean().optional(),
      provider: optional(200),
      afcarsCondition: code.optional(),
      /** Increment 190 (SEN-44): CJAMS "Medical Conditions for Children" (prematurity, SEN signs). */
      medicalCondition: code.optional(),
      /** Increment 230 (OOH-D-46): structured details, e.g. the Health › Hospitalization fields. */
      details: HealthDetailsBody.optional(),
    }),
    codes: {
      type: 'health-record-type',
      afcarsCondition: 'afcars-condition',
      medicalCondition: 'child-medical-condition',
    },
  },
  income: {
    table: incomeRecord,
    label: 'Income record',
    sensitive: true,
    body: z.object({
      ...common,
      source: code,
      employer: optional(200),
      amountCents: z.number().int().min(0).max(100_000_000),
      frequency: code,
      verifiedOn: isoDate.nullish(),
      /** Increment 97 (CJAMS 18-21): hours worked a month. */
      hoursPerMonth: z.number().int().min(0).max(744).nullish(),
    }),
    codes: { source: 'income-source', frequency: 'income-frequency' },
  },
  /** Increment 88 (CJAMS person profile): worker-safety questions, each with an answer and a reason. */
  safety: {
    table: workerSafety,
    label: 'Worker safety answer',
    sensitive: false,
    body: z.object({ ...common, question: code, answer: code, reason: optional(500) }),
    codes: { question: 'worker-safety-question', answer: 'yes-no-unknown' },
  },
} as const;

export type SectionKey = keyof typeof SECTIONS;
export const SECTION_KEYS = Object.keys(SECTIONS) as SectionKey[];
export const sectionKey = z.enum(SECTION_KEYS as [SectionKey, ...SectionKey[]]);

/** Permission that shows health and income, reveals identifiers and confidential addresses. */
export const SENSITIVE_READ = 'person.sensitive.read';
/** Reads sealed records: an adopted child's birth identity and case (Q29-2; increment 29). */
export const SEALED_READ = 'casework.sealed.read';
/** Decision table: whether a birth parent's relationships show the sealed child (Q29-4). */
export const SEALED_RECORDS_TABLE = 'person.sealed-records';

/** `SYN000123` → `•••• 0123`: identifiers are never shown in full without a reveal. */
export function maskIdentifier(value: string): string {
  return `•••• ${value.slice(-4)}`;
}

/** Health and income are written, as well as read, only with the sensitive permission. */
export function assertSectionAccess(key: SectionKey, caps: readonly string[]): void {
  if (SECTIONS[key].sensitive && !caps.includes(SENSITIVE_READ))
    throw new ForbiddenError(`You cannot change ${SECTIONS[key].label.toLowerCase()}s.`);
}
