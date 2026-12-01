import type { ProviderInformation } from './provider-info.component';

/** Increment 169: one receivable as the provider's account lists it (S1 r145). */
export interface Overpayment {
  id: string;
  receivableNumber: string | null;
  clientNumber: string | null;
  clientName: string | null;
  originalPaymentType: string | null;
  /** FIN-AR-15: the original payment's short id, or null when not linked to a payment. */
  originalPaymentRef: string | null;
  identifiedOn: string;
  overpaymentCents: number;
  approvalStatus: string;
  serviceFrom: string | null;
  serviceTo: string | null;
  agingDays: number | null;
  balanceCents: number;
  collectedCents: number;
  arStatus: string | null;
  collectionStatus: string | null;
  collectionStatusOn: string | null;
  writeOffCents: number;
  writeOffStatus: string | null;
  status: string;
  note: string;
}

export interface AccountView {
  provider: { id: string; externalId: string; name: string; county: string | null };
  /** Increment 187 (FD 14 image 2 Provider Information). */
  information: ProviderInformation;
  summary: {
    totalOverpaymentCents: number;
    totalBalanceCents: number;
    pendingApprovalCents: number;
    byType: { type: string; balanceCents: number }[];
  };
  overpayments: Overpayment[];
  collections: {
    id: string;
    receivableId: string;
    receivableNumber: string | null;
    kind: string;
    amountCents: number;
    receivedOn: string;
    method: string;
    reference: string | null;
    paymentType: string | null;
    status: string;
    enteredBy: string | null;
  }[];
  writeOffs: {
    id: string;
    receivableId: string;
    submittedBy: string | null;
    submittedOn: string;
    approvedBy: string | null;
    approvedOn: string | null;
    amountCents: number;
    status: string;
  }[];
  paymentPlans: {
    id: string;
    receivableId: string;
    option: string;
    percent: number;
    monthlyCents: number;
    months: number;
    startOn: string;
    endOn: string;
    reasons: string | null;
    status: string;
    enteredBy: string | null;
  }[];
}

export interface Notice {
  template: string;
  title: string;
  body: string;
  forCollectionStatus: boolean;
}

export interface TrailEntry {
  at: string;
  by: string;
  record: string;
  action: string;
  changes: { field: string; from: string; to: string }[];
}
