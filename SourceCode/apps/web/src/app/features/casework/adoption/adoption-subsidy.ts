import type { SectionMenuGroup } from '@ccwis/design/angular';
import type { AdoptionAgreementRow, AdoptionAgreementTerms } from '../../../core/api/adoption-subsidy-types';
import type { AgreementSigner } from '../../../core/api/subsidy-agreement-types';

/** Increment 282: the stop key and its tabs (ADP3-23: Subsidy agreement, Subsidy rates, Subsidy downloads). */
export const SUBSIDY_STOP = 'adoption-subsidy';
export type SubsidyTab = 'agreement' | 'rates' | 'downloads';
export const SUBSIDY_TABS: readonly SubsidyTab[] = ['agreement', 'rates', 'downloads'];

/** The adoption planning page at the subsidy stop's tab. */
export function subsidyTabRoute(caseId: string, adoptionId: string, tab: SubsidyTab): string[] {
  return ['/app/casework/cases', caseId, 'adoption', adoptionId, SUBSIDY_STOP, tab];
}

/** The tab from the route; anything else is the agreement. */
export function subsidyTab(sub: string): SubsidyTab {
  return (SUBSIDY_TABS as readonly string[]).includes(sub) ? (sub as SubsidyTab) : 'agreement';
}

/** The second-level menu: every tab has an icon; the agreement is ticked once approved. */
export function subsidyMenu(status: string | null): SectionMenuGroup[] {
  return [
    {
      items: [
        {
          id: 'agreement',
          label: 'Subsidy agreement',
          icon: 'contact_page',
          marks: status === 'approved' ? { done: true } : { state: status ? 'in-progress' : 'not-started' },
        },
        { id: 'rates', label: 'Subsidy rates', icon: 'attach_money' },
        { id: 'downloads', label: 'Subsidy downloads', icon: 'file_download' },
      ],
    },
  ];
}

const STATUS: Readonly<Record<string, string>> = {
  incomplete: 'Incomplete',
  review: 'Review',
  approved: 'Approved',
  denied: 'Rejected',
  ended: 'Ended',
};
/** The approval status in the video's words (Incomplete, Review, Approved; Rejected for denied). */
export const subsidyStatus = (s: string | null | undefined) => (s ? (STATUS[s] ?? s) : 'Not started');

/** The three signers in the video's order (ADP3-26): adoptive parent 1 and the director are required. */
export const ADOPTION_SIGNERS: readonly {
  key: AgreementSigner;
  label: string;
  date: 'signer1SignedOn' | 'signer2SignedOn' | 'directorSignedOn';
  required: boolean;
}[] = [
  { key: 'signer1', label: 'Adoptive parent 1', date: 'signer1SignedOn', required: true },
  { key: 'signer2', label: 'Adoptive parent 2', date: 'signer2SignedOn', required: false },
  { key: 'director', label: 'Agency director or designee', date: 'directorSignedOn', required: true },
];

export function blankTerms(): AdoptionAgreementTerms {
  return {
    agreementType: null,
    startOn: null,
    underAppeal: false,
    offered: false,
    offerAcceptedOn: null,
    provider1RefId: null,
    provider2RefId: null,
    singleParent: false,
    signer1SignedOn: null,
    signer2SignedOn: null,
    directorSignedOn: null,
    onlyIfSubsidyPaid: null,
    medicalOnly: false,
    comments: null,
    placedFrom: null,
    placedBy: null,
  };
}

/**
 * Increment 287 (found by the adoption live walk): a new agreement starts from what the form shows:
 * the first payment day and the adoptive family's provider (the child's pre-adoptive home), so that
 * sending it without a new provider search keeps the provider on the screen.
 */
export function newTerms(defaults: {
  readonly startOn: string;
  readonly provider: { readonly id: string } | null;
}): AdoptionAgreementTerms {
  return { ...blankTerms(), startOn: defaults.startOn, provider1RefId: defaults.provider?.id ?? null };
}

/** The saved agreement as the form edits it (the signatures are sent only when changed). */
export function termsOf(a: AdoptionAgreementRow): AdoptionAgreementTerms {
  return {
    agreementType: a.agreementType,
    startOn: a.startOn,
    underAppeal: a.underAppeal,
    offered: a.offered,
    offerAcceptedOn: a.offerAcceptedOn,
    provider1RefId: a.provider1?.id ?? null,
    provider2RefId: a.provider2?.id ?? null,
    singleParent: a.singleParent,
    signer1SignedOn: a.signer1SignedOn,
    signer2SignedOn: a.signer2SignedOn,
    directorSignedOn: a.directorSignedOn,
    onlyIfSubsidyPaid: a.onlyIfSubsidyPaid,
    medicalOnly: a.medicalOnly,
    comments: a.comments,
    placedFrom: a.placedFrom,
    placedBy: a.placedBy,
  };
}

/** Yes / No / not answered, for the read-only view. */
export function yesNo(v: boolean | null | undefined): string {
  return v === true ? 'Yes' : v === false ? 'No' : 'Not answered';
}
