import { AFCARS_AGENCY } from '@ccwis/model';
import type request from 'supertest';
import { expect } from 'vitest';
import { overrideRule } from './config-override.js';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<{ Authorization: string }>;

/**
 * Increment 57: the AFCARS file in the Children's Bureau XML format. The export needs the agency's
 * codes first; the file carries the encrypted record number; the data lead can find the child behind
 * a record number, a caseworker cannot. Synthetic codes (state 27, county 999).
 */
export async function checkXmlExport(api: Api, as: As, runId: string, recordNumber: string, childId: string) {
  await api()
    .get(`/api/v1/reporting/afcars/runs/${runId}/xml`)
    .set(await as('dataLead'))
    .expect(422);
  await overrideRule(api, as, ['adminOne', 'adminTwo'], {
    key: 'reporting.afcars-agency',
    payload: {
      ...AFCARS_AGENCY,
      version: AFCARS_AGENCY.version + 1,
      rules: [
        { id: 'agency-code', when: [{ eq: 'agency-code' }], then: { value: '27' } },
        { id: 'local-agency', when: [{ eq: 'local-agency' }], then: { value: '27999' } },
      ],
    },
  });
  const file = (
    await api()
      .get(`/api/v1/reporting/afcars/runs/${runId}/xml`)
      .set(await as('dataLead'))
      .expect(200)
  ).body;
  expect(file.fileName).toMatch(/^AFCARS_OOH_27_\d{6}\.xml$/);
  expect(file.xml).toContain('<acf:data xmlns:acf="http://www.acf.hhs.gov">');
  expect(file.xml).toContain('<E1_title_iv_agency>27</E1_title_iv_agency>');
  expect(file.xml).toContain(`<E4_child_record_number>${recordNumber}</E4_child_record_number>`);
  expect(file.xml).toContain('<E3_local_agency>27999</E3_local_agency>');
  expect(file.xml).toContain('<E117_relative_foster_family>1</E117_relative_foster_family>');
  // (b)(17) is not derived yet: the file lists it so the data lead sees it before sending.
  expect(file.problems.map((p: { tag: string }) => p.tag)).toContain('E46_support_assistance');

  const revealed = (
    await api()
      .get(`/api/v1/reporting/afcars/record-numbers/${recordNumber}`)
      .set(await as('dataLead'))
      .expect(200)
  ).body;
  expect(revealed.personId).toBe(childId);
  await api()
    .get(`/api/v1/reporting/afcars/record-numbers/${recordNumber}`)
    .set(await as('caseworker'))
    .expect(403);
}

/**
 * Increment 66 (Q55-1): a removal still on the retired "prenatal exposure" reason is listed for the
 * data lead, with the retired value; the caseworker's role cannot read the list.
 */
export async function checkRetiredReasons(
  api: Api,
  as: As,
  setReasons: (reasons: string[]) => Promise<void>,
  removalId: string,
) {
  await setReasons(['neglect', 'prenatal-exposure']);
  const list = (
    await api()
      .get('/api/v1/reporting/afcars/retired-reasons')
      .set(await as('dataLead'))
      .expect(200)
  ).body;
  expect(list).toEqual([
    expect.objectContaining({
      removalId,
      retired: ['prenatal-exposure'],
      caseNumber: expect.stringMatching(/^SVC-/),
    }),
  ]);
  await api()
    .get('/api/v1/reporting/afcars/retired-reasons')
    .set(await as('caseworker'))
    .expect(403);
  await setReasons(['neglect']);
  expect(
    (
      await api()
        .get('/api/v1/reporting/afcars/retired-reasons')
        .set(await as('dataLead'))
        .expect(200)
    ).body,
  ).toEqual([]);
}
