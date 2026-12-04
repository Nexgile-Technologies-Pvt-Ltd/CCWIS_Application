import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 161: index fields per document category (model2.json `docs-document-detail` Metadata:
 * document type, document date, source, related person; MN RFP "keyword and metadata search").
 * Hit policy COLLECT, input `category`: one rule per field; `any` gives the field to every
 * category. Types: date, text, code (with `codeTable`), persons (people the document is about; a
 * person's legal hold covers it), keywords. An agency adds, removes or requires fields by change
 * package.
 */
export const DOCUMENT_INDEX_FIELDS: DecisionTable = {
  key: 'documents.index-fields',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['category'],
  outputs: ['field', 'label', 'type', 'required', 'codeTable'],
  rules: [
    {
      id: 'document-date',
      when: [{ any: true }],
      then: {
        field: 'document-date',
        label: 'Document date',
        type: 'date',
        required: false,
        codeTable: null,
      },
    },
    ...(
      [
        ['case-records', 'document-type-case-records'],
        ['signed-agreements', 'document-type-signed-agreements'],
        ['court', 'document-type-court'],
        ['medical', 'document-type-medical'],
        ['education', 'document-type-education'],
      ] as const
    ).map(([category, codeTable]) => ({
      id: `document-type-${category}`,
      when: [{ eq: category }],
      then: { field: 'document-type', label: 'Document type', type: 'code', required: false, codeTable },
    })),
    // CCWIS Field mobile app (technical documentation §11.2): an injury photo names its marker, a
    // body diagram's PDF its diagram (ids the device made; mobile.body_marker, mobile.body_diagram).
    ...(
      [
        ['body-diagram-id', 'Body diagram'],
        ['marker-id', 'Body diagram marker'],
      ] as const
    ).map(([field, label]) => ({
      id: `injury-media-${field}`,
      when: [{ eq: 'injury-media' }],
      then: { field, label, type: 'text', required: false, codeTable: null },
    })),
    {
      id: 'received-from',
      when: [{ any: true }],
      then: {
        field: 'received-from',
        label: 'Received from',
        type: 'text',
        required: false,
        codeTable: null,
      },
    },
    {
      id: 'persons',
      when: [{ any: true }],
      then: {
        field: 'persons',
        label: 'People the document is about',
        type: 'persons',
        required: false,
        codeTable: null,
      },
    },
    {
      id: 'keywords',
      when: [{ any: true }],
      then: { field: 'keywords', label: 'Keywords', type: 'keywords', required: false, codeTable: null },
    },
  ],
};

/**
 * Increment 161: years to keep a document by its category's retention class, from its upload; the
 * daily job `documents.retention-purge` purges older ones unless a legal hold covers them. Product
 * default: keep every class (years null); the agency's records schedule sets the years.
 */
export const DOCUMENT_RETENTION: DecisionTable = {
  key: 'documents.retention',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['retentionClass'],
  outputs: ['years'],
  rules: [{ id: 'keep', when: [{ any: true }], then: { years: null } }],
};

const types = (category: string, label: string, values: [string, string][]): CodeTableDefault => ({
  key: `document-type-${category}`,
  label: `Document type (${label})`,
  values: values.map(([key, l]) => ({ key, label: l })),
});

export const DOCUMENT_CODE_TABLES: readonly CodeTableDefault[] = [
  types('case-records', 'case records', [
    ['letter', 'Letter or correspondence'],
    ['report', 'Report'],
    ['form', 'Completed form'],
    ['photo', 'Photograph'],
    ['other', 'Other'],
  ]),
  types('signed-agreements', 'signed agreements', [
    ['placement-agreement', 'Placement agreement'],
    ['case-plan', 'Case plan'],
    ['safety-plan', 'Safety plan'],
    ['release', 'Release of information'],
    ['other', 'Other'],
  ]),
  types('court', 'court', [
    ['petition', 'Petition'],
    ['order', 'Court order'],
    ['court-report', 'Report to the court'],
    ['notice', 'Notice of hearing'],
    ['other', 'Other'],
  ]),
  types('medical', 'medical', [
    ['exam', 'Medical examination'],
    ['immunization', 'Immunization record'],
    ['dental', 'Dental record'],
    ['mental-health', 'Mental health record'],
    // Video 10 validation (C-2.5 medication): the psychotropic informed consent and prescriptions.
    ['consent', 'Informed consent'],
    ['prescription', 'Prescription or medication record'],
    ['other', 'Other'],
  ]),
  types('education', 'education', [
    ['report-card', 'Report card'],
    ['iep', 'Individualized education program'],
    ['attendance', 'Attendance record'],
    ['other', 'Other'],
  ]),
];

export const DOCUMENT_RULES = [DOCUMENT_INDEX_FIELDS, DOCUMENT_RETENTION] as const;

/** Increment 161: supervisors place and release legal holds on documents. */
export const DOCUMENT_SUPERVISOR_GRANTS: readonly [string, 'read' | 'use'][] = [
  ['documents.legal-hold.use', 'use'],
];
