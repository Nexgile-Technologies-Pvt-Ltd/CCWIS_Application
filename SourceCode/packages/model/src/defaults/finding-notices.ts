import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * Finding notices (increment 101): after a CPS investigation is completed, the letters the agency
 * sends — to each person named as maltreator on an indicated or unsubstantiated finding, with their
 * appeal rights, and to a mandated reporter, telling them the investigation is closed. CJAMS FD 01
 * says a finding can be appealed but gives neither the letters nor the deadline (Q82): the texts and
 * the appeal period below are PRODUCT DEFAULTS for the agency to replace.
 *
 * Templates use {{name}}, {{caseNumber}}, {{reportNumber}}, {{completedOn}}, {{findings}} and {{appealBy}}.
 */

/** Which letter a recipient gets for a finding (COLLECT: one notice per recipient and template). */
export const FINDING_NOTICES: DecisionTable = {
  key: 'investigation.finding-notices',
  version: 1,
  hitPolicy: 'COLLECT',
  inputs: ['recipient', 'finding'],
  outputs: ['template'],
  rules: [
    {
      id: 'maltreator-finding',
      when: [{ eq: 'maltreator' }, { in: ['indicated', 'unsubstantiated'] }],
      then: { template: 'finding-maltreator' },
    },
    {
      id: 'mandated-reporter',
      when: [{ eq: 'mandated-reporter' }, { any: true }],
      then: { template: 'reporter-closed' },
    },
  ],
};

/** Agency settings: how long a maltreator has to ask for an appeal (default, to confirm: Q82). */
export const NOTICE_SETTINGS: DecisionTable = {
  key: 'investigation.notice-settings',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['setting'],
  outputs: ['value'],
  rules: [{ id: 'appeal-days', when: [{ eq: 'appeal-days' }], then: { value: 60 } }],
};

/** The letter texts (product defaults; the agency's own wording replaces them). */
export const NOTICE_TEMPLATES: DecisionTable = {
  key: 'investigation.notice-templates',
  version: 1,
  hitPolicy: 'UNIQUE',
  inputs: ['template'],
  outputs: ['title', 'body'],
  rules: [
    {
      id: 'finding-maltreator',
      when: [{ eq: 'finding-maltreator' }],
      then: {
        title: 'Notice of child protective services finding',
        body: [
          'Dear {{name}},',
          'The local department has completed its investigation {{caseNumber}} of report {{reportNumber}} on {{completedOn}}.',
          'The finding about you is: {{findings}}.',
          'You have the right to appeal this finding. To appeal, send a written request to the local department by {{appealBy}}. You may ask for a copy of the information the finding is based on, except information the law keeps confidential.',
          'Sincerely, the local agency',
        ].join('\n\n'),
      },
    },
    {
      id: 'reporter-closed',
      when: [{ eq: 'reporter-closed' }],
      then: {
        title: 'Notice to reporter: investigation completed',
        body: [
          'Dear {{name}},',
          'Thank you for your report {{reportNumber}}. The local department has completed its investigation on {{completedOn}}.',
          'The law keeps the details of the investigation confidential.',
          'Sincerely, the local agency',
        ].join('\n\n'),
      },
    },
  ],
};

export const FINDING_NOTICE_RULES = [FINDING_NOTICES, NOTICE_SETTINGS, NOTICE_TEMPLATES] as const;

export const FINDING_NOTICE_CODE_TABLES: readonly {
  key: string;
  label: string;
  values: readonly { key: string; label: string }[];
}[] = [
  {
    key: 'finding-notice-method',
    label: 'How the finding notice was sent',
    values: [
      { key: 'mail', label: 'First-class mail' },
      { key: 'certified-mail', label: 'Certified mail' },
      { key: 'email', label: 'Email' },
      { key: 'hand-delivered', label: 'Hand delivered' },
    ],
  },
];
