import type request from 'supertest';
import { expect } from 'vitest';

type Api = () => ReturnType<typeof request>;
type As = (user: string) => Promise<Record<string, string>>;
type View = (who?: string) => Promise<Record<string, unknown>>;

/** A drawn signature (a 1×1 PNG), synthetic. */
export const SIGNATURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/**
 * Increment 170: worksheet v3 (CJAMS steps) with the parent as the subject of the CTW finding,
 * deprived by absence and the specified relative. The household size, income and assets stay on the
 * answers as a worksheet saved before increment 170 had them (the evaluator's fallback until the
 * household is recorded, increment 160).
 */
export function worksheetV3(parent: string, lastLivedWithOn: string): Record<string, unknown> {
  return {
    householdSize: 3,
    monthlyIncome: 400,
    countableAssets: 500,
    agencyResponsible: 'yes',
    citizenshipVerified: 'SYN birth certificate',
    ageVerified: 'SYN birth certificate',
    assetVerified: 'SYN client reported',
    ssiVerified: 'SYN not receiving',
    financialInfo: 'yes',
    financialVerified: 'SYN case record',
    ctwSubject: parent,
    deprivation: [{ parent, deprived: 'yes', factor: 'absence', absenceReason: 'desertion' }],
    specifiedRelatives: [{ person: parent, lastLivedWithOn }],
  };
}

/** Increment 170: the CJAMS steps' inherited facts and the review period grid of a new initial. */
export function iveInheritedChecks(
  v: {
    inherited: { legal: object; child: object; people: Record<string, { key: string }[]> };
    periods: unknown;
    formKey: unknown;
  },
  parent: string,
) {
  expect(v.inherited.legal).toMatchObject({ manner: 'court-ordered', safeHaven: false });
  expect(v.inherited.child).toMatchObject({ usCitizen: 'yes' });
  expect(v.inherited.people['ive.household']?.map((p) => p.key)).toContain(parent);
  expect(v.periods).toEqual([expect.objectContaining({ periodNo: 0, period: 'Initial' })]);
  expect(v.formKey).toBe('ive.worksheet');
}

/**
 * Increment 170: the Supporting Document is required (FD 11 img22) and the subject of the CTW
 * finding must be a household member of the case (not the child).
 */
export async function iveWorksheetChecks(o: {
  api: Api;
  as: As;
  id: string;
  version: number;
  worksheet: Record<string, unknown>;
  child: string;
}) {
  const bad = await o
    .api()
    .put(`/api/v1/eligibility/determinations/${o.id}/worksheet`)
    .set(await o.as('ivespec'))
    .set('If-Match', String(o.version))
    .send({ answers: { ...o.worksheet, financialVerified: null, ctwSubject: o.child } })
    .expect(422);
  expect(bad.body.details.map((d: { field: string }) => d.field)).toEqual(
    expect.arrayContaining(['financialVerified', 'ctwSubject']),
  );
}

/**
 * Increment 170 (FD 11 img17, img43, img15, img27), on a determined IV-E determination: the
 * specialist sends with the narrative, signature and date (both required); the approval inbox alone
 * cannot approve; the IV-E supervisor signs and approves on the determination. Ends approved.
 */
export async function iveSignatureChecks({
  api,
  as,
  id,
  view,
  today,
}: {
  api: Api;
  as: As;
  id: string;
  view: View;
  today: string;
}) {
  const send = async (body: object, status: number) =>
    api()
      .post(`/api/v1/eligibility/determinations/${id}/transitions/submit`)
      .set(await as('ivespec'))
      .send({ narrative: 'SYN: all components met; licensed foster home.', ...body })
      .expect(status);
  expect((await send({}, 422)).body.details.map((d: { field: string }) => d.field)).toEqual([
    'signature',
    'signedOn',
  ]);
  await send({ signature: SIGNATURE, signedOn: today }, 201);
  expect(await view('ivesup')).toMatchObject({ canReview: true, specialistSignature: SIGNATURE });
  const list = await api()
    .get('/api/v1/work/approvals')
    .set(await as('ivesup'))
    .expect(200);
  const item = list.body.find((x: { kind: string }) => x.kind === 'eligibility.ive-determination');
  await api()
    .post(`/api/v1/work/approvals/${item.id}/decide`)
    .set(await as('ivesup'))
    .set('If-Match', String(item.version))
    .send({ decision: 'approve' })
    .expect(422);
  const review = async (who: string, body: object, status: number) =>
    api()
      .post(`/api/v1/eligibility/determinations/${id}/review`)
      .set(await as(who))
      .send({ decision: 'approve', ...body })
      .expect(status);
  await review('ivespec', {}, 403);
  await review('ivesup', {}, 422);
  await review('ivesup', { comments: 'SYN: reviewed', signature: SIGNATURE, signedOn: today }, 201);
}
