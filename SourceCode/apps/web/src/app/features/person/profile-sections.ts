/** Client description of the person profile sections (mirrors the API registry; increment 10). */
export interface FieldDef {
  readonly key: string;
  readonly label: string;
  readonly kind: 'text' | 'date' | 'code' | 'bool' | 'money' | 'textarea' | 'number';
  readonly table?: string;
  readonly required?: boolean;
  readonly hint?: string;
  /** Increment 149: code values this field does not offer (the phone grid leaves out e-mail). */
  readonly exclude?: readonly string[];
  readonly maxLength?: number;
  /** Increment 181: what a ticked checkbox reads as in the entry's summary line (default its label). */
  readonly summaryLabel?: string;
}

export interface SectionDef {
  /** Address lookup: the form offers an address search that fills line1, city, state, county and zip. */
  readonly addressLookup?: boolean;
  readonly key: string;
  readonly title: string;
  readonly item: string;
  readonly sensitive: boolean;
  readonly fields: readonly FieldDef[];
  /** Increment 149: the API section when it differs from the key (phones and e-mails share contacts). */
  readonly apiKey?: string;
  /** The entries of the API section this one lists. */
  readonly filter?: (item: Record<string, unknown>) => boolean;
  /** Values every entry of this section is saved with. */
  readonly fixed?: Record<string, string>;
}

const period: FieldDef[] = [
  { key: 'fromOn', label: 'From', kind: 'date' },
  { key: 'toOn', label: 'To', kind: 'date', hint: 'Leave empty while it is still true.' },
  { key: 'note', label: 'Note', kind: 'textarea' },
];

export const PROFILE_SECTIONS: readonly SectionDef[] = [
  {
    key: 'names',
    title: 'Other names',
    item: 'other name',
    sensitive: false,
    fields: [
      { key: 'type', label: 'Type', kind: 'code', table: 'person-name-type', required: true },
      { key: 'givenName', label: 'Given name', kind: 'text', required: true },
      { key: 'familyName', label: 'Family name', kind: 'text', required: true },
      ...period,
    ],
  },
  {
    key: 'identifiers',
    title: 'Identifiers',
    item: 'identifier',
    sensitive: false,
    fields: [
      { key: 'type', label: 'Type', kind: 'code', table: 'identifier-type', required: true },
      { key: 'value', label: 'Number', kind: 'text', required: true, hint: 'Shown masked after saving.' },
      { key: 'verifiedOn', label: 'Verified on', kind: 'date' },
      // Increment 214 (C-2.1 "SSN verified"): the verified flag, for any identifier type.
      { key: 'verified', label: 'Verified', kind: 'bool' },
      ...period,
    ],
  },
  // Increment 149 (CJAMS Add New Address, video 1 f0871–f0886; video 3 f0075): household member,
  // the CJAMS address types, State* and County lists, Zip Code*, approximate duration and the
  // required "Known danger at address?".
  {
    key: 'addresses',
    title: 'Addresses',
    item: 'address',
    addressLookup: true,
    sensitive: false,
    fields: [
      {
        key: 'householdMember',
        label: 'Is this a household member',
        kind: 'bool',
        summaryLabel: 'Household member',
      },
      { key: 'type', label: 'Address type', kind: 'code', table: 'address-type', required: true },
      { key: 'line1', label: 'Address line 1', kind: 'text', required: true },
      { key: 'line2', label: 'Address line 2', kind: 'text' },
      { key: 'state', label: 'State', kind: 'code', table: 'us-state', required: true },
      { key: 'city', label: 'City', kind: 'text', required: true },
      { key: 'county', label: 'County', kind: 'code', table: 'county' },
      { key: 'postalCode', label: 'Zip code', kind: 'text', required: true },
      { key: 'fromOn', label: 'Start date', kind: 'date' },
      { key: 'toOn', label: 'End date', kind: 'date', hint: 'Leave empty while it is still true.' },
      {
        key: 'approximateDuration',
        label: 'Approximate duration of stay',
        kind: 'text',
        hint: 'Up to 25 characters.',
        maxLength: 25,
      },
      {
        key: 'knownDanger',
        label: 'Known danger at address?',
        kind: 'code',
        table: 'known-danger',
        required: true,
      },
      {
        key: 'confidential',
        label: 'Confidential address (for example, domestic violence shelter)',
        kind: 'bool',
        summaryLabel: 'Confidential address',
      },
      { key: 'note', label: 'Note', kind: 'textarea' },
    ],
  },
  // Increment 149 (CJAMS Contact Info, video 1 f0113–f0116; video 3 f0078–f0081): a phone grid and an
  // e-mail grid, each with its own primary.
  {
    key: 'phones',
    apiKey: 'contacts',
    title: 'Phone',
    item: 'phone number',
    sensitive: false,
    filter: (i) => i['type'] !== 'email',
    fields: [
      { key: 'value', label: 'Phone number', kind: 'text', required: true },
      {
        key: 'type',
        label: 'Type',
        kind: 'code',
        table: 'contact-method-type',
        required: true,
        exclude: ['email'],
      },
      { key: 'preferred', label: 'Primary phone number', kind: 'bool' },
      { key: 'safeToContact', label: 'Safe to contact here', kind: 'bool' },
      { key: 'fromOn', label: 'Start date', kind: 'date' },
      { key: 'toOn', label: 'End date', kind: 'date' },
      { key: 'note', label: 'Comments', kind: 'textarea' },
    ],
  },
  {
    key: 'emails',
    apiKey: 'contacts',
    title: 'E-mail',
    item: 'e-mail address',
    sensitive: false,
    filter: (i) => i['type'] === 'email',
    fixed: { type: 'email' },
    fields: [
      { key: 'value', label: 'E-mail', kind: 'text', required: true },
      { key: 'emailType', label: 'Type', kind: 'code', table: 'email-type', required: true },
      { key: 'preferred', label: 'Primary e-mail', kind: 'bool' },
      { key: 'safeToContact', label: 'Safe to contact here', kind: 'bool' },
      { key: 'fromOn', label: 'Start date', kind: 'date' },
      { key: 'toOn', label: 'End date', kind: 'date' },
      { key: 'note', label: 'Comments', kind: 'textarea' },
    ],
  },
  // Increment 155: Education is its own CJAMS tab (education/education-tab.component.ts).
  {
    key: 'health',
    title: 'Health',
    item: 'health record',
    sensitive: true,
    fields: [
      { key: 'type', label: 'Type', kind: 'code', table: 'health-record-type', required: true },
      { key: 'description', label: 'Description', kind: 'text', required: true },
      { key: 'psychotropic', label: 'Psychotropic medication', kind: 'bool' },
      { key: 'provider', label: 'Provider', kind: 'text' },
      {
        key: 'afcarsCondition',
        label: 'Category of the diagnosed condition',
        kind: 'code',
        table: 'afcars-condition',
        hint: 'For a diagnosis: the federal reporting category.',
      },
      // Increment 190 (SEN-44): CJAMS Health / Birth / Neonatal "Medical Conditions for Children".
      {
        key: 'medicalCondition',
        label: 'Medical condition for children',
        kind: 'code',
        table: 'child-medical-condition',
      },
      ...period,
    ],
  },
  {
    key: 'income',
    title: 'Employment and income',
    item: 'income record',
    sensitive: true,
    fields: [
      { key: 'source', label: 'Source', kind: 'code', table: 'income-source', required: true },
      { key: 'employer', label: 'Employer or payer', kind: 'text' },
      { key: 'amountCents', label: 'Amount (dollars)', kind: 'money', required: true },
      { key: 'frequency', label: 'How often', kind: 'code', table: 'income-frequency', required: true },
      // Increment 97 (CJAMS 18-21): 80 hours a month or more meets an extended care condition.
      { key: 'hoursPerMonth', label: 'Hours worked a month', kind: 'number' },
      { key: 'verifiedOn', label: 'Verified on', kind: 'date' },
      ...period,
    ],
  },
];

/** Increment 88 (CJAMS person profile): worker-safety answers. */
const SAFETY: SectionDef = {
  key: 'safety',
  title: 'Worker safety',
  item: 'worker safety answer',
  sensitive: false,
  fields: [
    { key: 'question', label: 'Question', kind: 'code', table: 'worker-safety-question', required: true },
    { key: 'answer', label: 'Answer', kind: 'code', table: 'yes-no-unknown', required: true },
    { key: 'reason', label: 'Reason', kind: 'textarea' },
    ...period,
  ],
};
export const ALL_PROFILE_SECTIONS: readonly SectionDef[] = [...PROFILE_SECTIONS, SAFETY];

export const PROFILE_CODE_TABLES = [
  'extended-care-condition',
  'sex',
  'race',
  'ethnicity',
  'language',
  'relationship-type',
  'prior-permanency',
  ...new Set(ALL_PROFILE_SECTIONS.flatMap((s) => s.fields.flatMap((f) => (f.table ? [f.table] : [])))),
];
