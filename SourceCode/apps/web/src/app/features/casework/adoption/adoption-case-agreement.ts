import type { SectionMenuGroup } from '@ccwis/design/angular';
import type { CcwisApi, ServiceCaseView } from '../../../core/api/ccwis-api';

/**
 * Increment 284 (ADP4-38): the adoption case's "Agreement documents" tab and its second-level tabs —
 * the moved adoption subsidy agreement (read only), its rates, annual reviews, suspensions of
 * payments, agreement changes (switch the adoptive parent, extension to 21) and downloads.
 */
export const AGREEMENT_DOCUMENTS_TAB = 'agreement-documents';
export type AgreementDocumentsSub =
  'agreement' | 'rates' | 'reviews' | 'suspensions' | 'changes' | 'downloads';
export const AGREEMENT_DOCUMENTS_SUBS: readonly AgreementDocumentsSub[] = [
  'agreement',
  'rates',
  'reviews',
  'suspensions',
  'changes',
  'downloads',
];

/** The sub-tab from the address; anything else is the agreement. */
export function agreementDocumentsSub(sub: string | null | undefined): AgreementDocumentsSub {
  return (AGREEMENT_DOCUMENTS_SUBS as readonly string[]).includes(sub ?? '')
    ? (sub as AgreementDocumentsSub)
    : 'agreement';
}

/** The second-level menu (an icon on every item). */
export function agreementDocumentsMenu(): SectionMenuGroup[] {
  return [
    {
      items: [
        { id: 'agreement', label: 'Subsidy agreement', icon: 'contact_page' },
        { id: 'rates', label: 'Subsidy rates', icon: 'attach_money' },
        { id: 'reviews', label: 'Annual reviews', icon: 'event' },
        { id: 'suspensions', label: 'Suspension of payments', icon: 'do_not_disturb' },
        { id: 'changes', label: 'Agreement changes', icon: 'autorenew' },
        { id: 'downloads', label: 'Subsidy downloads', icon: 'file_download' },
      ],
    },
  ];
}

/** The case page at the Agreement documents tab and sub-tab. */
export function agreementDocumentsLink(
  caseId: string,
  sub: AgreementDocumentsSub,
): { commands: string[]; queryParams: { tab: string; sub: AgreementDocumentsSub } } {
  return { commands: ['/app/casework/cases', caseId], queryParams: { tab: AGREEMENT_DOCUMENTS_TAB, sub } };
}

/** An adoption case: the case type's program area (the case created at break the link). */
export const isAdoptionCase = (c: Pick<ServiceCaseView, 'programArea'> | null | undefined): boolean =>
  c?.programArea === 'adoption';

/** The adoption case's child (the new identity, the case's one child). */
export function adoptionCaseChild(c: Pick<ServiceCaseView, 'members'>): string | null {
  return c.members.find((m) => m.roles.includes('child'))?.personId ?? null;
}

/**
 * The inbox's deep links (rates, annual reviews, suspensions, changes): an adoption record whose
 * agreement now sits on an adoption case opens that case's Agreement documents tab. `caseId` is the
 * agreement's current case (the record's `locate`), not the case the inbox item was sent from.
 * Null when the case is not an adoption case (the agreement has not moved yet).
 */
export async function adoptionCaseDestination(
  api: Pick<CcwisApi, 'serviceCase'>,
  caseId: string,
  sub: AgreementDocumentsSub,
): Promise<ReturnType<typeof agreementDocumentsLink> | null> {
  const c = await api.serviceCase(caseId);
  return isAdoptionCase(c) ? agreementDocumentsLink(caseId, sub) : null;
}

/** The adoption case rail: an adoption case, for a user who reads subsidy agreements. */
export function adoptionRailShown(
  c: Pick<ServiceCaseView, 'programArea'> | null,
  session: { can(permission: string, level: 'read'): boolean },
): boolean {
  return isAdoptionCase(c) && session.can('finance.agreement.read', 'read');
}
