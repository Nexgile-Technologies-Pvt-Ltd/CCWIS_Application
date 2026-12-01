import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 237 (spec part A OOH-41; part B B13 "Service log"): a service is either a vendor service
 * (paid, from a provider found by name or service type) or agency provided (unpaid). The source
 * names the service types and the end reasons but does not list them, so those two lists are
 * PLACEHOLDERS (Q237-2) for an agency to replace. A provider offers a service type when the provider
 * product sends that code in its search attributes (`serviceTypes`; provider interface).
 */
export const SERVICE_LOG_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    key: 'service-log-kind',
    label: 'Service kind',
    values: [
      { key: 'vendor', label: 'Vendor services (paid)' },
      { key: 'agency', label: 'Agency provided (unpaid)' },
    ],
  },
  {
    key: 'service-log-service-type',
    label: 'Service type',
    values: [
      { key: 'counseling', label: 'Counseling' },
      { key: 'parenting-education', label: 'Parenting education' },
      { key: 'substance-use-treatment', label: 'Substance use treatment' },
      { key: 'child-care', label: 'Child care' },
      { key: 'tutoring', label: 'Tutoring' },
      { key: 'transportation', label: 'Transportation' },
      { key: 'respite', label: 'Respite care' },
      { key: 'therapeutic-services', label: 'Therapeutic services' },
      { key: 'other', label: 'Other' },
    ],
  },
  {
    key: 'service-end-reason',
    label: 'Service end reason',
    values: [
      { key: 'completed', label: 'Service completed' },
      { key: 'goals-met', label: 'Goals met' },
      { key: 'client-declined', label: 'Client declined or stopped attending' },
      { key: 'no-longer-needed', label: 'No longer needed' },
      { key: 'provider-unavailable', label: 'Provider no longer available' },
      { key: 'case-closed', label: 'Case closed' },
      { key: 'other', label: 'Other' },
    ],
  },
];

/**
 * Which fields a new service needs, by kind (B13: Frequency*, Duration*, Estimated Begin Date*,
 * Estimated End Date*; OOH-41: a vendor service names its provider, service type and program name*).
 * `fields` is a comma list of body fields; `message` words each one's refusal (B13 for frequency and
 * duration). Estimated periods of one client's same service may not overlap (`noOverlap`).
 */
export const SERVICE_LOG_FIELDS: DecisionTable = {
  key: 'casework.service-log-fields',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['kind'],
  outputs: ['fields', 'noOverlap'],
  rules: [
    {
      id: 'vendor',
      when: [{ eq: 'vendor' }],
      then: {
        fields: 'providerId,serviceType,programAssignmentId,frequency,duration,estimatedStart,estimatedEnd',
        noOverlap: true,
      },
    },
    {
      id: 'agency',
      when: [{ any: true }],
      then: { fields: 'frequency,duration,estimatedStart,estimatedEnd', noOverlap: true },
    },
  ],
};

/** The refusal for each missing field (B13 wording for frequency and duration). */
export const SERVICE_LOG_MESSAGES: DecisionTable = {
  key: 'casework.service-log-messages',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['field'],
  outputs: ['message'],
  rules: [
    { id: 'frequency', when: [{ eq: 'frequency' }], then: { message: 'Please enter valid Frequency.' } },
    { id: 'duration', when: [{ eq: 'duration' }], then: { message: 'Please enter valid Duration.' } },
    {
      id: 'estimated-start',
      when: [{ eq: 'estimatedStart' }],
      then: { message: 'Please enter the Estimated Begin Date.' },
    },
    {
      id: 'estimated-end',
      when: [{ eq: 'estimatedEnd' }],
      then: { message: 'Please enter the Estimated End Date.' },
    },
    {
      id: 'provider',
      when: [{ eq: 'providerId' }],
      then: { message: 'Search for a provider and Select one.' },
    },
    { id: 'service-type', when: [{ eq: 'serviceType' }], then: { message: 'Choose the service type.' } },
    {
      id: 'program',
      when: [{ eq: 'programAssignmentId' }],
      then: { message: "Choose the program name (the client's program assignment)." },
    },
    {
      id: 'overlap',
      when: [{ eq: 'overlap' }],
      then: {
        message:
          'The estimated begin and end overlap another {service} service for this client ({from} to {to}). Choose dates and times that do not overlap.',
      },
    },
    { id: 'other', when: [{ any: true }], then: { message: 'This field is required.' } },
  ],
};

export const SERVICE_LOG_RULES = [SERVICE_LOG_FIELDS, SERVICE_LOG_MESSAGES] as const;
