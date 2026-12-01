/** Placement validations and maintenance payment runs (increment 14). Money is integer cents. */
export interface ValidationRow {
  readonly id: string;
  readonly version: number;
  readonly caseId: string;
  readonly caseNumber: string;
  readonly childName: string;
  readonly providerName: string;
  readonly status: 'pending' | 'validated' | 'exception';
  readonly serviceFrom: string;
  readonly serviceTo: string;
  readonly days: number;
  readonly exceptions: { rule: string; message: string }[];
}

export interface PaymentRunRow {
  readonly id: string;
  readonly version: number;
  readonly periodMonth: string;
  readonly type: string;
  readonly status: string;
  readonly paymentCount: number;
  readonly totalCents: number;
  readonly iveCents: number;
  /** Increment 60: receivables offset from what the run pays, and recoveries raised as receivables. */
  readonly offsetCents?: number;
  readonly receivableCents?: number;
  readonly receivables?: RunReceivables;
  readonly decisionNote: string | null;
  readonly createdAt: string;
}

export interface PaymentRunView extends PaymentRunRow {
  /** Rows of restricted, sealed or out-of-scope cases left out of the lists (increment 141). */
  hidden?: { payments: number; other: number };
  readonly payments: {
    id: string;
    childName: string;
    providerName: string;
    serviceFrom: string;
    serviceTo: string;
    days: number;
    dailyRateCents: number;
    amountCents: number;
    fundingSource: string;
    status: string;
  }[];
  /** Increment 273: guardianship and adoption subsidy lines of a subsidy run. */
  readonly subsidyPayments?: SubsidyRunLine[];
  /** Vendor invoices against purchase authorizations, in a vendor run (increment 46). */
  readonly vendorPayments?: {
    id: string;
    vendor: string;
    invoiceNumber: string;
    serviceOn: string;
    amountCents: number;
    status: string;
    authorizationNumber: string | null;
  }[];
  /** Increment 59: adjustments of earlier maintenance payments, settled by this run. */
  readonly maintenanceAdjustments?: {
    id: string;
    providerName: string;
    serviceFrom: string;
    serviceTo: string;
    fundingSource: string;
    reason: string;
    amountCents: number;
    status: string;
  }[];
  /** Adjustments in an ancillary run (increment 48; a recovery is negative). */
  readonly ancillaryAdjustments?: {
    id: string;
    providerName: string;
    reason: string;
    amountCents: number;
    status: string;
  }[];
  /** Ancillary payments in an ancillary run (increment 47). */
  readonly ancillaryPayments?: {
    id: string;
    providerName: string;
    paymentType: string;
    fromOn: string;
    toOn: string;
    amountCents: number;
    status: string;
  }[];
}

/** Receivables on a payment run (increment 60). */
export interface RunReceivables {
  readonly raised: readonly {
    id: string;
    receivableNumber: string | null;
    providerName: string;
    amountCents: number;
    status: string;
  }[];
  readonly offsets: readonly {
    id: string;
    receivableNumber: string | null;
    providerName: string;
    amountCents: number;
    status: string;
  }[];
}

/** Increment 273: one subsidy payment line of a run (the part of a month one rate period pays). */
export interface SubsidyRunLine {
  readonly id: string;
  readonly agreementId: string;
  readonly program: 'guardianship' | 'adoption';
  readonly childName: string;
  readonly providerName: string;
  readonly paymentNumber: string | null;
  readonly detailNumber: string | null;
  readonly periodMonth: string;
  readonly serviceFrom: string;
  readonly serviceTo: string;
  readonly days: number;
  readonly monthlyCents: number;
  readonly dailyRateCents: number;
  readonly amountCents: number;
  readonly fundingSource: string;
  readonly status: string;
}

/** Increment 273 (ADP4-39): a case's subsidy payments and, per agreement, the rail facts. */
export interface CaseSubsidyPayments {
  readonly caseId: string;
  readonly caseNumber: string;
  readonly today: string;
  readonly children: readonly {
    personId: string;
    name: string;
    personNumber: string;
    birthDate: string | null;
    age: number | null;
    sex: string | null;
  }[];
  readonly agreements: readonly CaseSubsidyAgreement[];
  readonly payments: readonly CaseSubsidyPayment[];
}

export interface CaseSubsidyAgreement {
  readonly id: string;
  readonly program: 'guardianship' | 'adoption';
  readonly agreementType: string | null;
  readonly status: string;
  readonly childPersonId: string;
  readonly startOn: string | null;
  readonly endOn: string | null;
  readonly currentRate: {
    ratePeriodId: string;
    beginOn: string;
    endOn: string | null;
    monthlyCents: number;
    dailyRateCents: number;
    payeeName: string | null;
  } | null;
  readonly suspension: {
    state: 'suspended' | 'pending';
    fromOn: string | null;
    toOn: string | null;
    reason: string;
  } | null;
  readonly lastPayment: { paymentDate: string | null; periodMonth: string; amountCents: number } | null;
  readonly nextPaymentMonth: string | null;
}

export interface CaseSubsidyPayment {
  readonly id: string;
  readonly agreementId: string;
  readonly childPersonId: string;
  readonly paymentNumber: string | null;
  readonly detailNumber: string | null;
  readonly paymentDate: string | null;
  readonly program: 'guardianship' | 'adoption';
  readonly status: 'paid' | 'pending';
  readonly periodMonth: string;
  readonly serviceFrom: string;
  readonly serviceTo: string;
  readonly days: number;
  readonly amountCents: number;
  readonly fundingSource: string;
  readonly payeeName: string | null;
}
