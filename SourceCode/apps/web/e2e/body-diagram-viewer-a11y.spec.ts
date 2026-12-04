import { expect, type Page, test } from '@playwright/test';
import { expectAccessible } from './axe';
import { CONTACT_SETTINGS, CPS_NOTES } from './fixtures-contacts';
import { CASE, PERSONS } from './fixtures-cps-ir';
import { FINDINGS_CASE } from './fixtures-findings';
import { mockApi } from './mock-api';

/**
 * MOB-BODY-12 and MOB-BODY-09 (C8): the read-only body-diagram viewer in a contact note's Notes
 * dialog, drawn on the app's own outline (child-all-front, version 1), and copying the diagram's
 * areas and types into the allegation, which the worker then reviews and saves. Synthetic data.
 */
const diagram = (contactId: string, childPersonId: string) => ({
  id: 'bd-1',
  contactId,
  childPersonId,
  noVisibleInjuries: false,
  capturedAt: '2026-12-02T15:30:00Z',
  previousId: null,
  replacedBy: null,
  markers: [
    {
      id: 'mk-1',
      outline: { id: 'child-all-front', version: 1 },
      view: 'front',
      x: 0.3,
      y: 0.45,
      region: 'arms',
      types: ['bruise'],
      lengthCm: 3,
      widthCm: 1.5,
      colour: 'Purple',
      pattern: null,
      count: 1,
      description: 'SYN bruise on the left forearm.',
      childStatement: null,
      caregiverExplanation: null,
      observedAt: '2026-12-02T15:20:00Z',
      observedByName: 'SYN Worker Cedar',
      photoIds: [],
    },
  ],
});

async function diagrams(page: Page, answer: { status: number; json?: unknown }) {
  await page.route('**/api/v1/mobile/body-diagrams?**', (route) => route.fulfill(answer));
}

test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.route(`**/api/v1/investigation/cases/${CASE.id}`, (route) =>
    route.fulfill({ json: { ...CASE, contactNotes: CPS_NOTES, contactSettings: CONTACT_SETTINGS } }),
  );
});

test('a note’s Notes dialog shows its body diagram on the app’s outline, with each marker (MOB-BODY-12)', async ({
  page,
}) => {
  await diagrams(page, { status: 200, json: { diagrams: [diagram(CPS_NOTES[0]!.id, PERSONS.child.id)] } });
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Contacts and visits' }).click();
  await page.getByRole('button', { name: 'Notes of contact CN-26-00001' }).click();
  const notes = page.getByRole('dialog', { name: 'Notes' });
  await expect(notes.getByRole('heading', { name: 'Body diagrams' })).toBeVisible();
  await expect(notes.getByRole('img', { name: 'Front view, 1 marker' })).toBeVisible();
  await expect(notes.getByText('Arms')).toBeVisible();
  await expect(notes.getByText(/Bruise\. 3 × 1\.5 cm, Purple, 1 mark/)).toBeVisible();
  await expect(notes.getByText('What was seen: SYN bruise on the left forearm.')).toBeVisible();
  await expectAccessible(page);
});

test('without the injury category the dialog shows no diagrams (MOB-BODY-12, D12)', async ({ page }) => {
  await diagrams(page, { status: 403, json: { code: 'FORBIDDEN', message: 'No access.', details: [] } });
  await page.goto(`/app/investigation/cases/${CASE.id}`);
  await page.getByRole('tab', { name: 'Contacts and visits' }).click();
  await page.getByRole('button', { name: 'Notes of contact CN-26-00001' }).click();
  const notes = page.getByRole('dialog', { name: 'Notes' });
  await expect(notes).toBeVisible();
  await expect(notes.getByRole('heading', { name: 'Body diagrams' })).toHaveCount(0);
});

test('the worker copies the diagram’s areas and types into the allegation, then reviews them (MOB-BODY-09)', async ({
  page,
}) => {
  const child = FINDINGS_CASE.allegations[0]!.victimPersonId!;
  await diagrams(page, { status: 200, json: { diagrams: [diagram('ct-x', child)] } });
  await page.goto(`/app/investigation/cases/${FINDINGS_CASE.id}`);
  await page.getByRole('tab', { name: 'Maltreatment allegation', exact: true }).click();
  await page.getByText('Record maltreatment').first().click();
  await page.getByRole('button', { name: 'Add the injuries from the body diagram' }).click();
  await expect(
    page.getByText(
      'Added from the body diagram. Area of Injuries: Arms. Injury Characteristics: Bruise. Review them and save.',
    ),
  ).toBeVisible();
  await expect(
    page.getByRole('group', { name: 'Area of Injuries' }).getByRole('checkbox', { name: 'Arms' }),
  ).toBeChecked();
  await expect(
    page.getByRole('group', { name: 'Injury Characteristics' }).getByRole('checkbox', { name: 'Bruise' }),
  ).toBeChecked();
  await expectAccessible(page);
});
