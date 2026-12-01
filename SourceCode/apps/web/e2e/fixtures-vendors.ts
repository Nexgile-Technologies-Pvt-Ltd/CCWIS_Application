/** Increment 71: a vendor waiting for its statewide number (synthetic). */
export const VENDORS: {
  id: string;
  legalName: string;
  tinType: string;
  tinMasked: string;
  address: string;
  remittance: string | null;
  vendorNumber: string | null;
  status: string;
  inactiveReason: string | null;
  providerName: string | null;
  reportable1099: boolean;
  type1099: string;
  categories: string[];
}[] = [
  {
    id: '0199c000-0000-7000-8000-0000000071v1',
    legalName: 'SYN Learning Center, LLC',
    tinType: 'ein',
    tinMasked: '•••-••-0001',
    reportable1099: false,
    type1099: 'not-applicable',
    categories: ['vendor'],
    address: 'SYN 1 Main St, Demo County',
    remittance: null,
    vendorNumber: null,
    status: 'pending-number',
    inactiveReason: null,
    providerName: null,
  },
];

/** Increment 66: a removal still on a retired reason (synthetic). */
export const RETIRED_REASONS = [
  {
    removalId: '0199c000-0000-7000-8000-0000000066r1',
    caseNumber: 'SVC-26-00002',
    childName: 'SYN Rowan Removalfield',
    removedAt: '2026-08-01T15:00:00.000Z',
    status: 'in-care',
    retired: ['prenatal-exposure'],
  },
];

/** Increment 72: an active vendor to pay a purchase invoice. */
export const ACTIVE_VENDOR = {
  ...VENDORS[0]!,
  id: '0199c000-0000-7000-8000-0000000072v1',
  status: 'active',
  vendorNumber: 'SYN-V-0072',
  legalName: 'SYN Family Services Co',
  tinMasked: '•••-••-0072',
  reportable1099: true,
  type1099: 'nec',
  categories: ['vendor', 'placement'],
  providerName: 'SYN Kinship Home Aspen',
};

/** Increment 77: placement providers a vendor can be linked to. */
export const VENDOR_PROVIDERS = [
  { id: '0199c000-0000-7000-8000-0000000060p1', name: 'SYN Kinship Home Aspen' },
];
