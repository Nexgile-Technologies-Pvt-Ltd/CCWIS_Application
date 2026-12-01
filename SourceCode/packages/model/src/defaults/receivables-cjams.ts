import type { DecisionTable } from '@ccwis/engine-rules';
import type { CodeTableDefault } from './cps-ir.code-tables.js';

/**
 * Increment 169 (finance fidelity, tier 2: receivables completeness). Sources: Stage 1 regression
 * suite sheet Finance (S1) Fin016–Fin022 and Functional Document 14 (FD 14) images 2, 5, 9, 14, 16.
 */
export const RECEIVABLE_CJAMS_CODE_TABLES: readonly CodeTableDefault[] = [
  {
    // S1 r165 (receipt Payment Type*) and FD 14 image 14 (Receivable Type of the original payment).
    key: 'receivable-payment-type',
    label: 'Payment type',
    values: [
      { key: 'ancillary-payment', label: 'Ancillary Payment' },
      { key: 'foster-care', label: 'Foster Care' },
      { key: 'service-log', label: 'Service Log' },
      { key: 'service-plan', label: 'Service Plan' },
      { key: 'subsidy-gap', label: 'Subsidy/GAP' },
    ],
  },
  {
    // S1 r147: Select, Outstanding, Write-Off Request (the A/R status shown on a receivable).
    // Increment 185: Collected and Written Off are shown (never selected) once the balance is zero.
    // The sources do not name them: PRODUCT DEFAULTS (open question Q185-1).
    key: 'ar-status',
    label: 'A/R status',
    values: [
      { key: 'outstanding', label: 'Outstanding' },
      { key: 'write-off-request', label: 'Write-Off Request' },
      { key: 'collected', label: 'Collected' },
      { key: 'written-off', label: 'Written Off' },
    ],
  },
  {
    // FD 14 image 16 (the list scrolls; the visible values, open question Q169-1).
    key: 'collection-status',
    label: 'Collection status',
    values: [
      { key: 'ar-balance-notice', label: 'AR Balance Notice' },
      { key: 'notice-1-sent', label: 'Notice 1 Sent' },
      { key: 'notice-2-sent', label: 'Notice 2 Sent' },
      { key: 'notice-3-sent', label: 'Notice 3 Sent' },
      { key: 'offset', label: 'Offset' },
      { key: 'recovery', label: 'Recovery' },
    ],
  },
];

/**
 * The collection notices (FD 14 image 5 "Generate Notices": Recovery, Offset, Debt Referral Notice,
 * A/R Balance Notice, Overpayment Notice 1, 2, 3) and the one that goes with a collection status (FD
 * 14: "generated ... based on the Collection Status"). The sources give the notice names but not
 * their wording: the texts below are PRODUCT DEFAULTS for the agency to replace (Q169-4).
 * Templates use {{providerName}}, {{receivableNumber}}, {{balance}}, {{owed}}, {{identifiedOn}},
 * {{serviceFrom}}, {{serviceTo}} and {{today}}.
 */
export const COLLECTION_NOTICE_FOR_STATUS: DecisionTable = {
  key: 'finance.collection-notice-for-status',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['collectionStatus'],
  outputs: ['template'],
  rules: [
    { id: 'ar-balance', when: [{ eq: 'ar-balance-notice' }], then: { template: 'ar-balance-notice' } },
    { id: 'notice-1', when: [{ eq: 'notice-1-sent' }], then: { template: 'overpayment-notice-1' } },
    { id: 'notice-2', when: [{ eq: 'notice-2-sent' }], then: { template: 'overpayment-notice-2' } },
    { id: 'notice-3', when: [{ eq: 'notice-3-sent' }], then: { template: 'overpayment-notice-3' } },
    { id: 'offset', when: [{ eq: 'offset' }], then: { template: 'offset-notice' } },
    { id: 'recovery', when: [{ eq: 'recovery' }], then: { template: 'recovery-notice' } },
  ],
};

const notice = (id: string, title: string, lines: readonly string[]) => ({
  id,
  when: [{ eq: id }],
  then: { title, body: lines.join('\n\n') },
});
const OPENING = 'Dear {{providerName}},';
const AMOUNT =
  'Our records show an overpayment {{receivableNumber}} of {{owed}} for services from {{serviceFrom}} to {{serviceTo}}, identified on {{identifiedOn}}. The balance due is {{balance}}.';
const CONTACT = 'If you have questions about this notice, contact the agency finance unit.';

export const COLLECTION_NOTICE_TEMPLATES: DecisionTable = {
  key: 'finance.collection-notice-templates',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['template'],
  outputs: ['title', 'body'],
  rules: [
    notice('recovery-notice', 'Recovery notice', [
      OPENING,
      AMOUNT,
      'Please repay the balance due. Payments received are applied to this overpayment.',
      CONTACT,
    ]),
    notice('offset-notice', 'Offset notice', [
      OPENING,
      AMOUNT,
      'The agency will take the balance due from future payments to you until it is repaid.',
      CONTACT,
    ]),
    notice('debt-referral-notice', 'Debt referral notice', [
      OPENING,
      AMOUNT,
      'Because the balance has not been repaid, the agency may refer it for collection.',
      CONTACT,
    ]),
    notice('ar-balance-notice', 'A/R balance notice', [
      OPENING,
      AMOUNT,
      'This notice is a statement of the balance as of {{today}}.',
      CONTACT,
    ]),
    notice('overpayment-notice-1', 'Overpayment notice 1', [
      OPENING,
      AMOUNT,
      'Please repay the balance due or contact the agency to agree a payment plan.',
      CONTACT,
    ]),
    notice('overpayment-notice-2', 'Overpayment notice 2', [
      OPENING,
      AMOUNT,
      'This is a second notice. The balance due has not been repaid.',
      CONTACT,
    ]),
    notice('overpayment-notice-3', 'Overpayment notice 3', [
      OPENING,
      AMOUNT,
      'This is a final notice. If the balance is not repaid, the agency may offset it or refer it for collection.',
      CONTACT,
    ]),
  ],
};

export const RECEIVABLE_CJAMS_RULES = [COLLECTION_NOTICE_FOR_STATUS, COLLECTION_NOTICE_TEMPLATES] as const;
