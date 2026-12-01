import { shortDate } from '@ccwis/design/angular';
import type { ServiceAgreementView, ServiceCaseView } from '../../core/api/casework-types';
import { personName } from '../../shared/labels';

/**
 * Increment 156 (CJAMS approval status wording, v3 36m40s–37m20s): Review while the supervisor has
 * it, Approved after. Draft and Returned are the product's own states (CJAMS sends in one step and
 * the video does not show a rejection).
 */
export function agreementStatus(s: string): string {
  return { draft: 'Draft', submitted: 'Review', approved: 'Approved', returned: 'Returned' }[s] ?? s;
}

/** Names of the case's people, by id, joined with commas. */
export function namesOf(c: ServiceCaseView, ids: readonly string[] | undefined): string {
  return (ids ?? []).map((id) => personName(c.members.find((m) => m.personId === id)?.person)).join(', ');
}

/** The head of household's name (the intake's), or a dash. */
export function headOfHousehold(c: ServiceCaseView): string {
  const id = c.intakeSummary?.headOfHouseholdPersonId;
  const m = id ? c.members.find((x) => x.personId === id) : undefined;
  return m ? personName(m.person) : '—';
}

/** Increment 156 (CJAMS row action ⬇, v3 36m40s): the agreement as a plain-text file. */
export function agreementAsText(c: ServiceCaseView, a: ServiceAgreementView): string {
  const line = (label: string, value: string | null | undefined) => `${label}: ${value || '—'}`;
  return [
    `Service agreement · case ${c.caseNumber}`,
    '',
    line('Agreement date', shortDate(a.agreementOn)),
    line('Signature obtained', a.signatureObtained ? 'Yes' : 'No'),
    line('Signed date', a.signedOn ? shortDate(a.signedOn) : null),
    line('Family members', namesOf(c, a.familyMemberIds)),
    line('Collaterals', [namesOf(c, a.collateralIds), a.collateral ?? ''].filter(Boolean).join(', ')),
    line('Head of household', headOfHousehold(c)),
    line('Worker', a.workerName),
    line('Case associate', a.caseAssociateName),
    line('Approval status', agreementStatus(a.status)),
    line('Approved date', a.approvedOn ? shortDate(a.approvedOn) : null),
    '',
    'Why the family came to the attention of the agency:',
    a.reason,
    '',
  ].join('\n');
}

/** Saves text as a file in the browser. */
export function downloadText(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
