import type { DecisionTable } from '@ccwis/engine-rules';

/**
 * Increment 267 (ADP1-27, ADP4-7, ADP4-8, GAP2-32, GAP2-33; video defect D12): who holds each legal
 * custody (code table `custodian-type`). `agency` and `other-agency` custody is held by an agency,
 * so the custody form takes no person; `person` custody is held by the person named on the record
 * (a person on the case or a typed name) and the grid shows that name, never the agency;
 * `nameRequired` refuses a person custody saved without the custodian. The generic values kept
 * from earlier increments (parent, relative, guardian) take a name but do not require one.
 */
const holder = (keys: readonly string[], kind: string, nameRequired: boolean) => ({
  id: `${kind}-${nameRequired ? 'named' : 'open'}`,
  when: [{ in: [...keys] }],
  then: { holder: kind, nameRequired },
});
export const CUSTODIAN_HOLDER: DecisionTable = {
  key: 'court.custodian-holder',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['custodian'],
  outputs: ['holder', 'nameRequired'],
  rules: [
    holder(['agency', 'guardianship-to-agency', 'shelter-care-agency', 'committed-agency'], 'agency', false),
    holder(
      [
        'co-committed-disability',
        'co-committed-health',
        'co-committed-juvenile',
        'co-committed-juvenile-health',
      ],
      'agency',
      false,
    ),
    holder(
      ['other-agency', 'committed-other-state-agency', 'committed-disability', 'committed-juvenile'],
      'other-agency',
      false,
    ),
    holder(['emancipated'], 'none', false),
    holder(
      [
        'caretaker-guardianship',
        'caretaker-non-relative-custody',
        'caretaker-non-relative-guardianship',
        'custody-guardianship-relative',
        'custody-guardianship-non-relative',
        'custody-father',
        'custody-mother',
        'custody-relative',
        'final-decree-adoption',
      ],
      'person',
      true,
    ),
    { id: 'other', when: [{ any: true }], then: { holder: 'person', nameRequired: false } },
  ],
};

/**
 * Increment 267 (ADP1-24): saving a court order with one of these hearing outcomes opens the
 * Termination of Parental Rights detail for each parent, with the decision pre-set.
 */
export const TPR_DETAIL_PROMPT: DecisionTable = {
  key: 'court.tpr-detail-prompt',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['outcome'],
  outputs: ['decision'],
  rules: [
    { id: 'granted', when: [{ eq: 'tpr-granted' }], then: { decision: 'granted' } },
    { id: 'denied', when: [{ eq: 'tpr-denied' }], then: { decision: 'denied' } },
    { id: 'other', when: [{ any: true }], then: { decision: '' } },
  ],
};

/**
 * Increment 267 (ADP1-17, ADP1-24): whether the TPR was contested, from the type of the hearing that
 * gave the order ("TPR/Guardianship - Uncontested" pre-selects Uncontested).
 */
export const TPR_CONTESTED: DecisionTable = {
  key: 'court.tpr-contested',
  version: 1,
  hitPolicy: 'FIRST',
  inputs: ['hearingType'],
  outputs: ['contested'],
  rules: [
    { id: 'contested', when: [{ eq: 'tpr-guardianship-contested' }], then: { contested: 'yes' } },
    { id: 'uncontested', when: [{ eq: 'tpr-guardianship-uncontested' }], then: { contested: 'no' } },
    { id: 'other', when: [{ any: true }], then: { contested: '' } },
  ],
};

export const COURT_267_RULES = [CUSTODIAN_HOLDER, TPR_DETAIL_PROMPT, TPR_CONTESTED] as const;
