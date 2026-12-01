import { expect } from 'vitest';
import { ok, type RfsSteps } from './rfs-steps-base.js';

/**
 * Increment 154 (CJAMS in-home "Assessment Template" grid, video v3 @37m42s–39m06s, @44m42s): the
 * in-home templates are offered, legacy ones are listed but refused, CANS-F is on (increment 212),
 * the Maryland family risk reassessment is not due on an in-home case, and a placeholder form asks
 * the generic header.
 */
export async function inHomeTemplateCatalogue({ caseUrl, api, as, caseView }: RfsSteps): Promise<void> {
  const a = (await caseView('caseworker')).assessments;
  const keys = a.templates.map((x: { template: string }) => x.template);
  expect(keys).toEqual(
    expect.arrayContaining([
      'pads',
      'facilitated-meeting-referral',
      'md-family-risk-reassessment',
      'placement-request-attachment-a',
      'sila',
      'transportation-plan-school-of-origin',
    ]),
  );
  // Increment 212 (Q5): CANS-F is on, with its own form; NCFAS stays legacy (listed only with instances).
  expect(keys).toContain('cans-f');
  expect(keys).not.toContain('ncfas');
  // Increment 201 (A-17): a legacy type is listed only when the case already has an instance of it.
  expect(
    a.templates.find((x: { template: string }) => x.template === 'qi-assessment-attachment-b'),
  ).toBeUndefined();
  const due = a.due.map((d: { template: string }) => d.template);
  expect(due).not.toContain('md-family-risk-reassessment');
  expect(due).not.toContain('safe-c-ohp');
  const post = async (body: Record<string, unknown>, expected: number) =>
    api()
      .post(`${caseUrl}/assessments`)
      .set(await as('caseworker'))
      .send(body)
      .expect(ok(expected));
  const legacy = await post({ template: 'qi-assessment-attachment-b', answers: {} }, 422);
  expect(legacy.body.details[0]).toMatchObject({ code: 'LEGACY_TEMPLATE' });
  // Increments 207-208: sila has its own form; another template keeps the placeholder.
  const placeholder = 'shelter-care-authorization';
  const sila = await post({ template: placeholder, answers: { completedOn: '2026-10-20' } }, 422);
  expect(sila.body.details.map((d: { message: string }) => d.message)).toContain('Please enter Summary');
  await post(
    { template: placeholder, answers: { completedOn: '2026-10-20', summary: 'SYN', attachment: 'x' } },
    422,
  );
}
