import { expect, type Page } from '@playwright/test';
import { PERSON_PROFILE } from './fixtures-person';
import { mockApi } from './mock-api';

/**
 * Video 10 validation (increments 216–218; spec C-2.5, part B §B9): the mocked API the Health
 * sub-section specs share: a profile whose viewer may see health, one examination and one
 * medication with a refill, the code lists the forms read, a child in out-of-home care with an
 * overdue 5-day physical, and the writes captured. Synthetic data only.
 */
export const at = (id: string, fields: Record<string, unknown>) => ({
  id,
  version: 1,
  fromOn: null,
  toOn: null,
  note: null,
  updatedAt: '2026-10-01T00:00:00.000Z',
  psychotropic: false,
  provider: null,
  afcarsCondition: null,
  medicalCondition: null,
  details: {},
  ...fields,
});

export const HEALTH = {
  restricted: false,
  items: [
    ...PERSON_PROFILE.sections.health.items,
    at('SYN-exam-1', {
      type: 'assessment',
      fromOn: '2026-10-01',
      provider: 'SYN Pediatric Clinic',
      description: 'Examination: Dental exam',
      details: { examination: { natureOfExam: 'dental', nextAppointmentOn: '2027-04-01' } },
    }),
    at('SYN-med-1', {
      type: 'medication',
      fromOn: '2026-10-02',
      description: 'Medication: SYN-med A',
      details: {
        medication: {
          medicationName: 'SYN-med A',
          dosage: '5 mg',
          frequency: 'once-daily',
          prescribedOn: '2026-10-01',
          refills: [{ refilledOn: '2026-10-20', quantity: 30 }],
        },
      },
    }),
  ],
};

export const CODES: Record<string, { key: string; label: string }[]> = {
  'health-exam-nature': [
    { key: 'five-day-physical', label: '5-day physical (initial health screening)' },
    { key: 'dental', label: 'Dental exam' },
  ],
  'medication-frequency': [{ key: 'once-daily', label: 'Once a day' }],
  'psychotropic-consent-by': [{ key: 'parent', label: 'Parent' }],
  'health-insurance-type': [{ key: 'medical-assistance', label: 'Medical Assistance (Medicaid)' }],
  'medication-stop-reason': [{ key: 'changed', label: 'Medication changed' }],
  vaccine: [{ key: 'dtap', label: 'Diphtheria, tetanus, pertussis (DTaP)' }],
  'vaccine-schedule': [{ key: 'dtap', label: '5 doses: 2, 4, 6, 15–18 months, 4–6 years' }],
  'immunization-source': [{ key: 'provider-record', label: 'Provider record' }],
  'immunization-status': [{ key: 'completed', label: 'Completed' }],
  'behavioral-health-concern': [{ key: 'anxiety', label: 'Anxiety' }],
  'afcars-condition': [{ key: 'hearing', label: 'Hearing Impairment and Deafness' }],
  'diet-type': [{ key: 'formula', label: 'Formula' }],
  'health-provider-specialty': [{ key: 'dentist', label: 'Dentist' }],
  'mobility-level': [{ key: 'walks', label: 'Walks on their own' }],
  'speech-level': [{ key: 'single-words', label: 'Single words' }],
  'toilet-training': [{ key: 'diapers', label: 'Diapers' }],
};
export const CASE = '01900000-0000-7000-8000-00000000c010';

export async function healthApi(page: Page, items = HEALTH.items) {
  const sent: { url: string; body: unknown }[] = [];
  await mockApi(page);
  for (const [table, values] of Object.entries(CODES))
    await page.route(`**/api/v1/config/code-tables/${table}/values`, (route) =>
      route.fulfill({ json: values }),
    );
  await page.route(`**/api/v1/persons/${PERSON_PROFILE.id}/profile`, (route) =>
    route.fulfill({
      json: {
        ...PERSON_PROFILE,
        canSeeSensitive: true,
        sections: { ...PERSON_PROFILE.sections, health: { restricted: false, items } },
      },
    }),
  );
  await page.route(`**/api/v1/casework/persons/${PERSON_PROFILE.id}/out-of-home-history`, (route) =>
    route.fulfill({
      json: {
        removals: [
          {
            id: 'SYN-rem',
            caseId: CASE,
            caseNumber: 'SVC-26-00010',
            episodeNo: 1,
            status: 'in-care',
            manner: 'court-ordered',
            reasons: [],
            removedAt: '2026-10-01T15:00:00.000Z',
            exitAt: null,
            exitReason: null,
          },
        ],
        placements: [],
      },
    }),
  );
  await page.route(`**/api/v1/casework/cases/${CASE}/out-of-home/requirements*`, (route) =>
    route.fulfill({
      json: {
        caseId: CASE,
        today: '2026-11-06',
        table: { key: 'casework.ooh-requirements', version: 1 },
        sources: [],
        children: [
          {
            childPersonId: PERSON_PROFILE.id,
            child: null,
            removalId: 'SYN-rem',
            removalOn: '2026-10-01',
            inCare: true,
            placementOn: null,
            checklists: {
              entry: [
                {
                  phase: 'entry',
                  item: 'physical-5-day',
                  label: '5-day physical',
                  order: 1,
                  link: 'person/health',
                  status: 'overdue',
                  dueOn: '2026-10-06',
                  dueSoon: false,
                  completedOn: null,
                  evidence: null,
                  recurrenceMonths: 0,
                  detail: '',
                },
              ],
              first60: [],
              ongoing: [],
              nextSteps: [],
            },
            tallies: {},
          },
        ],
      },
    }),
  );
  await page.route(`**/api/v1/casework/cases/${CASE}/health-passports`, (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route(`**/api/v1/persons/${PERSON_PROFILE.id}/sections/health`, (route) => {
    sent.push({ url: route.request().url(), body: route.request().postDataJSON() });
    return route.fulfill({ status: 201, json: { id: 'SYN-new' } });
  });
  await page.route(`**/api/v1/persons/${PERSON_PROFILE.id}/health/medications/SYN-med-1/audit-log`, (route) =>
    route.fulfill({
      json: [
        {
          at: '2026-10-20T15:00:00.000Z',
          by: 'SYN Worker',
          action: 'update',
          changes: [{ field: 'Dosage', from: '2 mg', to: '5 mg' }],
        },
        { at: '2026-10-02T15:00:00.000Z', by: 'SYN Worker', action: 'insert', changes: [] },
      ],
    }),
  );
  return sent;
}

export async function openHealth(page: Page) {
  await page.goto(`/app/persons/${PERSON_PROFILE.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page
    .getByRole('tablist', { name: 'Person profile' })
    .getByRole('tab', { name: 'Health', exact: true })
    .click();
  await expect(page.getByRole('heading', { level: 2, name: 'Person Health Summary' })).toBeVisible();
}

/** The Health sub-menu (a vertical tablist). */
export const sub = (page: Page) => page.getByRole('tablist', { name: 'Health sub-sections' });
