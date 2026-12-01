import { CASE, PERSONS } from './fixtures-cps-ir';
import { SESSION } from './fixtures-session';

/**
 * Increment 172: a CPS-IR case under appeal, assigned to the signed-in user, with one allegation
 * appealed at the administrative hearing and finalized, and the configured stages. The stage forms
 * here are trimmed copies of the product defaults (packages/model cps-appeals.ts). Synthetic only.
 */
const v = (key: string, label: string) => ({ key, label });

export const APPEAL_CODES: Record<string, unknown[]> = {
  'appeal-stage': [
    v('supervisory-conference', 'Supervisory Conference'),
    v('administrative-hearing', 'Administrative hearing'),
    v('circuit-court', 'Circuit Court (trial court)'),
    v('intermediate-appellate-court', 'Intermediate appellate court'),
    v('highest-court', 'Highest state court'),
  ],
  'appeal-stage-decision': [
    v('upheld', 'Upheld (finding unchanged)'),
    v('indicated', 'Indicated'),
    v('unsubstantiated', 'Unsubstantiated'),
    v('ruled-out', 'Ruled Out'),
  ],
  'appeal-not-held-reason': [v('syn-withdrawn', 'Appeal withdrawn (SYN placeholder)')],
  'appeal-finalize-status': [v('saved', 'Saved'), v('approved', 'Approved')],
  'appeal-decision': [v('upheld', 'Finding upheld'), v('modified', 'Finding modified')],
  'appeal-motion-status': [v('denied', 'Motion denied'), v('granted', 'Motion granted')],
  'expungement-action': [
    v('change-to-unsubstantiated', 'Change finding to unsubstantiated unnamed'),
    v('change-to-indicated-unnamed', 'Change finding to indicated unnamed'),
    v('remove-maltreator', 'Remove maltreator from investigation'),
    v('do-not-expunge', 'Do not expunge'),
    v('retention-period-ended', 'Retention period ended (no later report)'),
  ],
  'yes-no': [v('yes', 'Yes'), v('no', 'No')],
};

const stageForm = (stage: string, fields: unknown[]) => ({
  definition: {
    key: `cps-ir.appeal-stage.${stage}`,
    version: 1,
    sections: [{ key: stage, label: 'Appeal', fields }],
  },
  version: 1,
});

export const APPEAL_FORMS: Record<string, unknown> = {
  'cps-ir.appeal-stage.supervisory-conference': stageForm('supervisory-conference', [
    { key: 'noticeSentOn', label: 'Date Notice Sent Out', type: 'date' },
    { key: 'conferenceHeld', label: 'Conference Held', type: 'checkbox' },
    { key: 'decision', label: 'Conference Decision', type: 'select', codeTable: 'appeal-stage-decision' },
    { key: 'narrative', label: 'Narrative', type: 'textarea' },
  ]),
  'cps-ir.appeal-stage.administrative-hearing': stageForm('administrative-hearing', [
    { key: 'noticeOn', label: 'Date on Administrative Hearing Notice', type: 'date' },
    { key: 'hearingHeld', label: 'Hearing Held', type: 'radio', codeTable: 'yes-no' },
    {
      key: 'notHeldReason',
      label: 'Reason',
      type: 'select',
      codeTable: 'appeal-not-held-reason',
      visibleWhen: { field: 'hearingHeld', equals: 'no' },
    },
    {
      key: 'hearingOn',
      label: 'Scheduled Hearing Date',
      type: 'date',
      visibleWhen: { field: 'hearingHeld', equals: 'yes' },
    },
    {
      key: 'decision',
      label: 'Administrative Hearing Decision',
      type: 'select',
      codeTable: 'appeal-stage-decision',
    },
    { key: 'motionFiled', label: 'Motion for Summary Decision Filed', type: 'checkbox' },
    {
      key: 'motion',
      label: 'Motion',
      type: 'radio',
      codeTable: 'appeal-motion-status',
      visibleWhen: { field: 'motionFiled', equals: true },
    },
    { key: 'narrative', label: 'Narrative', type: 'textarea' },
  ]),
  'cps-ir.appeal-stage.circuit-court': stageForm('circuit-court', [
    { key: 'courtOn', label: 'Court Date', type: 'date' },
    { key: 'decision', label: 'Decision', type: 'select', codeTable: 'appeal-stage-decision' },
  ]),
  'cps-ir.appeal-stage.intermediate-appellate-court': stageForm('intermediate-appellate-court', [
    { key: 'courtOn', label: 'Argument Date', type: 'date' },
    { key: 'decision', label: 'Decision', type: 'select', codeTable: 'appeal-stage-decision' },
  ]),
  'cps-ir.appeal-stage.highest-court': stageForm('highest-court', [
    { key: 'certiorariDeniedOn', label: 'Certiorari Denied Date', type: 'date' },
  ]),
};

const STAGES = Object.keys(APPEAL_FORMS).map((formKey) => ({
  key: formKey.replace('cps-ir.appeal-stage.', ''),
  formKey,
  decisionField: 'decision',
}));

const row = {
  allegationId: 'al-1',
  type: 'physical-abuse',
  victimPersonId: PERSONS.child.id,
  maltreatorPersonId: PERSONS.parent.id,
  finding: 'unsubstantiated',
  expungementEligibleOn: '2031-10-01',
  expunged: false,
  investigationFinding: 'indicated',
  modifiedFinding: null,
  appealedFinding: 'unsubstantiated',
  finalFinding: null,
  finalizedOn: null,
  finalizeComment: null,
  finalizeStatus: null,
  expungementAction: null,
  doNotExpunge: false,
  manualExpungementComplete: false,
  maltreatorRemoved: false,
  lawEnforcementResult: null,
  expungementNarrative: null,
  updatedAt: '2026-10-20T15:00:00.000Z',
  stages: [
    {
      stage: 'administrative-hearing',
      decision: 'unsubstantiated',
      answers: { hearingHeld: 'yes', hearingOn: '2026-10-20', decision: 'unsubstantiated' },
    },
  ],
};

export const APPEAL_CASE = {
  ...CASE,
  id: '0199c000-0000-7000-8000-0000000000a7',
  caseNumber: 'CPS-26-00172',
  status: 'appeal',
  statusLabel: 'Under appeal',
  disposition: 'unsubstantiated',
  completedAt: '2026-10-10T15:00:00.000Z',
  expungementEligibleOn: '2031-10-01',
  prerequisites: [],
  timers: [],
  availableActions: ['decide-appeal'],
  appealWorker: { id: SESSION.userId, name: SESSION.displayName },
  appeal: {
    status: 'under-review',
    appellant: 'SYN Appellant',
    receivedOn: '2026-10-12',
    grounds: 'SYN disputes the finding',
    decision: null,
    decisionNote: null,
    expungementAction: null,
  },
  appeals: { stages: STAGES, rows: [row] },
};
