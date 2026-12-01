import type { WorkflowDefinition } from '@ccwis/engine-workflow';

/**
 * Increment 190 (ROH-27; CJAMS Risk of Harm document, Note under image7: "New case members can be
 * added via the person tab if they weren't included during intake. You can also add demographic
 * details to a quick card person for confirmation. Quick card persons can be removed with
 * supervisor approval if they are incorrect"). An intake quick person card carried to the service
 * case: the worker completes it (the person found or added joins the case) or asks to remove it;
 * the supervisor approves or rejects the removal.
 */
export const CASE_QUICK_PERSON: WorkflowDefinition = {
  key: 'casework.quick-person',
  version: 1,
  initial: 'open',
  states: [
    { key: 'open', label: 'To complete' },
    { key: 'removal-requested', label: 'Removal waiting for the supervisor' },
    { key: 'completed', label: 'Completed', terminal: true },
    { key: 'removed', label: 'Removed', terminal: true },
  ],
  transitions: [
    { action: 'complete', from: ['open'], to: 'completed', roles: ['casework.case.use'] },
    { action: 'request-removal', from: ['open'], to: 'removal-requested', roles: ['casework.case.use'] },
    {
      action: 'approve-removal',
      from: ['removal-requested'],
      to: 'removed',
      approval: { approverRoles: ['casework.case.approve'] },
    },
    { action: 'reject-removal', from: ['removal-requested'], to: 'open', roles: ['casework.case.approve'] },
  ],
};

export const CASE_QUICK_PERSON_WORKFLOWS = [CASE_QUICK_PERSON] as const;
