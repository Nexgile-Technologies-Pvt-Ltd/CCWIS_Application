import { IVE_VIEW, IVE_WORKSHEET_FORM } from './fixtures-ive';

/**
 * Increment 183 (rows IVE-FC-46, FC-47, FC-52, FC-42/43, FC-50): a determination with the CJAMS
 * "Placements & Living Arrangements" rows, a household whose income and asset carry the server's
 * entry stamp, the data source and the asset's address, and the worksheet v4 grid columns.
 */
const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
type Field = { key: string; columns?: Record<string, unknown>[] };
type Section = { key: string; fields: Field[] };

export const IVE_FC_183_VIEW = {
  ...IVE_VIEW,
  id: '0199c000-0000-7000-8000-000000000183',
  inherited: {
    ...IVE_VIEW.inherited,
    placements: [
      {
        kind: 'placement',
        provider: 'SYN Foster Home',
        providerNumber: 'SYN-PRV-002',
        providerAddress: '2 SYN Provider Way, Synville, MN-55001',
        sameAsPlacement: false,
        setting: 'foster-family-relative',
        status: 'approved',
        startOn: day(-5),
        endOn: null,
        reimbursable: true,
      },
      {
        kind: 'living',
        provider: '',
        providerNumber: null,
        providerAddress: '5 SYN Respite Lane, Synville, MN-55002',
        sameAsPlacement: false,
        setting: 'respite',
        status: 'active',
        startOn: day(-2),
        endOn: day(-1),
        reimbursable: false,
      },
    ],
  },
  household: {
    month: day(-5).slice(0, 7),
    members: [
      {
        key: 'mother',
        label: 'SYN mother',
        role: 'parent',
        inUnit: true,
        incomes: [
          {
            source: 'employment',
            earned: true,
            frequency: 'monthly',
            amountCents: 40_000,
            verification: 'client-reported',
            enteredOn: day(-1),
            enteredBy: 'SYN IV-E Specialist',
            dataSource: 'person-finance',
          },
        ],
        assets: [
          {
            type: 'cash',
            verification: 'client-reported',
            marketValueCents: 10_000,
            accountNumber: 'SYN-ACCT-1',
            beneficiary: 'SYN Beneficiary',
            address1: '1 SYN Bank Street',
            city: 'Synville',
            state: 'MN',
            county: 'Demo County',
            zip: '55001',
            enteredOn: day(-1),
            enteredBy: 'SYN IV-E Specialist',
          },
        ],
      },
    ],
  },
};

/** The worksheet v4: deprivation cells per factor, the relative's address filled from the person. */
export const IVE_WORKSHEET_FORM_V4 = {
  version: 4,
  definition: {
    ...IVE_WORKSHEET_FORM.definition,
    version: 4,
    sections: (IVE_WORKSHEET_FORM.definition.sections as Section[]).map((s) => ({
      ...s,
      fields: s.fields.map((f) =>
        f.key === 'deprivation'
          ? {
              ...f,
              columns: [
                ...(f.columns ?? []).map((c) =>
                  c['key'] === 'absenceReason'
                    ? { ...c, visibleWhen: { field: 'factor', equals: 'absence' } }
                    : c['key'] === 'deathOn'
                      ? { ...c, visibleWhen: { field: 'factor', equals: 'death' } }
                      : c,
                ),
                {
                  key: 'incarceratedOn',
                  label: 'Incarceration date',
                  type: 'date',
                  visibleWhen: { field: 'absenceReason', equals: 'incarceration' },
                },
              ],
            }
          : f.key === 'specifiedRelatives'
            ? {
                ...f,
                columns: [
                  ...(f.columns ?? []),
                  {
                    key: 'address',
                    label: 'Specified Relative Physical Address',
                    type: 'text',
                    maxLength: 300,
                    fillFrom: { column: 'person', attribute: 'address', editable: true },
                  },
                ],
              }
            : f,
      ),
    })),
  },
};

export const IVE_FC_183_CODES: Record<string, { key: string; label: string }[]> = {
  'ive-income-data-source': [
    { key: 'ccwis', label: 'CCWIS (entered on the worksheet)' },
    { key: 'person-finance', label: 'Person › Finance income' },
  ],
  'us-state': [{ key: 'MN', label: 'Minnesota' }],
  'living-arrangement-type': [{ key: 'respite', label: 'Respite care' }],
};
