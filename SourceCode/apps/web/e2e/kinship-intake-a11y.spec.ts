import { expect, type Page, test } from '@playwright/test';
import { REPORT_DRAFT } from './fixtures-cps-ir';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/**
 * Increment 175 (CJAMS regression suite Kinship TC_Kinship_001 r7-14, r24): the Kinship Navigation
 * tab (I&R or Kinship Navigation Services, the I&R Sub Type, the CJAMS lists, Referral For Local
 * Dept Services and its reason) and the Decision tab's sub type. Zero WCAG 2.1 AA violations.
 */
const KIN_DRAFT = {
  ...REPORT_DRAFT,
  id: '0199c000-0000-7000-8000-0000000000k7',
  reportNumber: 'IR-26-00077',
  purpose: 'kinship-navigation',
  workflowKey: 'kin.report',
  sdm: null,
  allegations: [],
  screening: null,
  intake: {
    purposeLabel: 'Kinship navigation services',
    opensCase: true,
    screens: false,
    caseKind: 'service',
    detailsLabel: 'Kinship Navigation',
  },
  details: { formKey: 'kin.details', answers: { requestType: 'ir', irSubType: 'formal' } },
  decisionRows: [{ subType: 'formal', codeTable: 'kin-decision-subtype', recommendation: null }],
};
const FORM = {
  version: 2,
  definition: {
    key: 'kin.details',
    version: 2,
    sections: [
      {
        key: 'request',
        label: 'Kinship Navigation',
        fields: [
          {
            key: 'requestType',
            label: 'Type of request',
            type: 'radio',
            required: true,
            codeTable: 'kin-request-type',
          },
          {
            key: 'irSubType',
            label: 'I&R Sub Type',
            type: 'radio',
            required: true,
            codeTable: 'kin-ir-subtype',
            visibleWhen: { field: 'requestType', equals: 'ir' },
          },
          {
            key: 'serviceTypeRequested',
            label: 'Type of Service Requested',
            type: 'select',
            codeTable: 'service-type-requested',
          },
          {
            key: 'referralLocalDept',
            label: 'Referral For Local Dept Services',
            type: 'radio',
            codeTable: 'yes-no',
          },
          {
            key: 'reasonNotReferring',
            label: 'Reason for Not Referring Local Dept Services',
            type: 'textarea',
            visibleWhen: { field: 'referralLocalDept', equals: 'no' },
          },
        ],
      },
    ],
  },
};
const CODES: Record<string, { key: string; label: string }[]> = {
  'kin-request-type': [
    { key: 'ir', label: 'I&R' },
    { key: 'kinship-navigation-services', label: 'Kinship Navigation Services' },
  ],
  'kin-ir-subtype': [
    { key: 'formal', label: 'Formal' },
    { key: 'informal', label: 'Informal' },
  ],
  'kin-decision-subtype': [{ key: 'formal', label: 'I&R Formal' }],
  'service-type-requested': [{ key: 'kinship-care-services', label: 'Kinship Care Services' }],
  'yes-no': [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
  ],
};

async function routes(page: Page): Promise<void> {
  await mockApi(page);
  await page.route(`**/api/v1/intake/reports/${KIN_DRAFT.id}`, (r) => r.fulfill({ json: KIN_DRAFT }));
  await page.route('**/api/v1/work/forms/kin.details', (r) => r.fulfill({ json: FORM }));
  for (const [table, values] of Object.entries(CODES))
    await page.route(`**/api/v1/config/code-tables/${table}/values`, (r) => r.fulfill({ json: values }));
}

test('the Kinship Navigation tab: the I&R Sub Type and the local department referral', async ({ page }) => {
  await routes(page);
  await page.goto(`/app/intake/reports/${KIN_DRAFT.id}?step=request`);
  await expect(page.getByRole('heading', { name: /^[0-9]+[.] Kinship Navigation$/ })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Formal', exact: true })).toBeChecked();
  await page.getByRole('radio', { name: 'Kinship Navigation Services' }).check();
  await expect(page.getByRole('radio', { name: 'Formal', exact: true })).toHaveCount(0);
  await page.getByRole('radio', { name: 'No', exact: true }).check();
  await expect(page.getByLabel('Reason for Not Referring Local Dept Services')).toBeVisible();
  await expectAccessible(page);
});

test('the Decision tab names the kinship sub type', async ({ page }) => {
  await routes(page);
  await page.goto(`/app/intake/reports/${KIN_DRAFT.id}?step=review`);
  await expect(
    page.getByRole('region', { name: 'Intake decision grid' }).getByRole('cell', { name: 'I&R Formal' }),
  ).toBeVisible();
  await expectAccessible(page);
});
