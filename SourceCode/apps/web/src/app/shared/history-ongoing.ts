import type { Describe } from './history-casework';

const d = (title: string, category: string, icon: string, tone: Describe['tone'] = 'info'): Describe => ({
  title,
  category,
  icon,
  tone,
});

/**
 * Timeline titles for the ongoing-case events added in increments 12–19: permanency, ICWA, IV-E,
 * payments, Plan of Safe Care, contacts and program changes.
 */
export const ONGOING_HISTORY: Record<string, Describe> = {
  'casework.permanency-drafted': d('Permanency plan drafted', 'Plan', 'edit'),
  'casework.permanency-submitted': d('Permanency plan sent to the supervisor', 'Approvals', 'send'),
  'casework.permanency-approved': d('Permanency plan approved', 'Approvals', 'verified', 'success'),
  'casework.permanency-returned': d('Permanency plan returned', 'Approvals', 'undo', 'warning'),
  'casework.permanency-reviewed': d('Permanency plan reviewed', 'Plan', 'check_circle'),
  'casework.permanency-ended': d('Permanency plan ended', 'Plan', 'flag', 'neutral'),
  'casework.safe-care-plan-started': d('Plan of Safe Care started', 'Plan', 'edit'),
  'casework.safe-care-pads-saved': d('Caregiver substance use screening saved', 'Plan', 'assessment'),
  'casework.safe-care-plan-saved': d('Plan of Safe Care saved', 'Plan', 'edit'),
  'casework.safe-care-plan-submitted': d('Plan of Safe Care sent to the supervisor', 'Approvals', 'send'),
  'casework.safe-care-plan-approved': d('Plan of Safe Care approved', 'Approvals', 'verified', 'success'),
  'casework.safe-care-plan-returned': d('Plan of Safe Care returned', 'Approvals', 'undo', 'warning'),
  'casework.contact-recorded': d('Contact recorded', 'Contacts', 'connect_without_contact'),
  'casework.contact-edited': d('Contact corrected', 'Contacts', 'edit', 'neutral'),
  'casework.contact-addendum': d('Contact addendum added', 'Contacts', 'comment', 'neutral'),
  'casework.program-changed': d('Program changed', 'Case', 'autorenew'),
  'icwa.inquiry-recorded': d('ICWA inquiry recorded', 'ICWA', 'help'),
  'icwa.affiliation-recorded': d('Tribal affiliation recorded', 'ICWA', 'groups'),
  'icwa.determination-recorded': d('ICWA determination recorded', 'ICWA', 'account_balance'),
  'icwa.determination-submitted': d('ICWA determination sent to the supervisor', 'Approvals', 'send'),
  'icwa.notice-prepared': d('ICWA notice prepared', 'ICWA', 'mail'),
  'icwa.notice-sent': d('ICWA notice sent', 'ICWA', 'send'),
  'icwa.recipient-updated': d('ICWA notice response recorded', 'ICWA', 'mail_outline', 'neutral'),
  'eligibility.ive-opened': d('IV-E determination opened', 'Eligibility', 'folder_open'),
  'eligibility.ive-assigned': d('IV-E specialist assigned', 'Eligibility', 'person', 'success'),
  'eligibility.ive-worksheet-saved': d('IV-E worksheet saved', 'Eligibility', 'edit', 'neutral'),
  'eligibility.ive-determined': d('IV-E determination run', 'Eligibility', 'check_circle'),
  'eligibility.ive-submitted': d('IV-E determination sent to the supervisor', 'Approvals', 'send'),
  'eligibility.ive-approved': d('IV-E determination approved', 'Approvals', 'verified', 'success'),
  'eligibility.ive-returned': d('IV-E determination returned', 'Approvals', 'undo', 'warning'),
  'eligibility.ive-period-opened': d('IV-E redetermination period opened', 'Eligibility', 'event'),
  'eligibility.ive-period-changed': d('IV-E review period dates changed', 'Eligibility', 'event'),
  'eligibility.ive-episode-ended': d('IV-E episode ended', 'Eligibility', 'flag', 'neutral'),
  'finance.validations-generated': d('Placement months to validate generated', 'Payments', 'event'),
  'finance.placement-validated': d('Placement month validated', 'Payments', 'check_circle', 'success'),
  'finance.run-created': d('Payment run created', 'Payments', 'attach_money'),
  'finance.run-submitted': d('Payment run sent for approval', 'Approvals', 'send'),
  'finance.run-approved': d('Payment run approved', 'Approvals', 'verified', 'success'),
  'finance.run-returned': d('Payment run returned', 'Approvals', 'undo', 'warning'),
  'finance.run-cancelled': d('Payment run cancelled', 'Payments', 'cancel', 'neutral'),
};

/** A readable title for an event without one ("casework.program-changed" → "Program changed"). */
export function fallbackTitle(action: string): string {
  const name = action.includes('.') ? action.slice(action.indexOf('.') + 1) : action;
  const words = name.replace(/-/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : action;
}
