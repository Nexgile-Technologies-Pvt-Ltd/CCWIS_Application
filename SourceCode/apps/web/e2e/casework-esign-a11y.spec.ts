import { expect, test } from '@playwright/test';
import { SERVICE_CASE_IN_CARE } from './fixtures-removal';
import { ESIGN_CERTIFICATE } from './fixtures-esign';
import { mockApi } from './mock-api';
import { expectAccessible } from './axe';

/** Service case documents and e-signature screens (moved from casework-a11y.spec.ts, 400-line limit). */

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('documents and signatures: a document, an envelope out for signature and the signature form (increment 70)', async ({
  page,
}) => {
  await page.goto(`/app/casework/cases/${SERVICE_CASE_IN_CARE.id}`);
  await page.getByRole('tab', { name: 'Documents and signatures' }).click();
  await expect(page.getByRole('heading', { name: 'Documents and signatures', exact: true })).toBeVisible();
  const form = page.getByRole('group', { name: 'Signature of SYN Morgan Fieldstone' });
  await expect(form).toBeVisible();
  await form.getByLabel('Drawn signature').check();
  await expect(
    page.getByRole('img', { name: 'Signature drawing area for SYN Morgan Fieldstone' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record the signature' })).toBeDisabled();
  await expect(page.getByRole('group', { name: 'Prepare a document for signature' })).toBeVisible();
  await expectAccessible(page);
});

test('signature certificate: the executed envelope, its hash and each signature, ready to print (increment 76)', async ({
  page,
}) => {
  await page.goto(`/app/esign/envelopes/${ESIGN_CERTIFICATE.envelopeId}/certificate`);
  await expect(page.getByRole('heading', { name: 'Certificate of electronic signature' })).toBeVisible();
  await expect(page.getByText('Unchanged since the envelope was made')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'SYN Morgan Fieldstone · Parent' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print the certificate' })).toBeVisible();
  await expectAccessible(page);
});
