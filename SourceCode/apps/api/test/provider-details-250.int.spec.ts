import { PROVIDER_INTERFACE_GRANTS, ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ago, approvedRemoval, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 250 (spec part B, B6; OOH-28, 29): the provider interface sends the provider details
 * (phone, organization, primary worker, program, preferred, category, kinship children); the
 * Search Provider filters on placement structure, agency office and one age and returns the B6
 * result columns; the Add Provider details carry the vacancy and kinship messages, and Send for
 * approval refuses with them. Synthetic data only (SYN names, 555-01xx phones).
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };

const VACANCY =
  'Selected provider "SYN Foster Home Full" doesn\'t have enough vacancy to accommodate the child/children. Please check with the provider resource worker for any additional question';
const KIN_NOT_APPROVED =
  'This is a Kinship Provider, and the child you have selected is not approved to be placed here. Please search again and select a different provider.';
const KIN_NO_CHILDREN =
  'No child records found. Please contact Provider resource worker to assign appropriate children for Kinship specific placement.';

interface Row {
  providerId: string;
  externalId: string;
  name: string;
  selectable: boolean;
  vacancy: number;
  conditions: { condition: string; message: string }[];
  [key: string]: unknown;
}

describe.skipIf(!url)('Increment 250: provider details for placement search', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const id: Record<string, string> = {};
  const sync = async (
    externalId: string,
    body: Record<string, unknown>,
    user = 'interface',
    expected = 200,
  ) =>
    api()
      .put(`/api/v1/provider/providers/by-external-id/${externalId}`)
      .set({ ...(await as(user)), 'If-Match': '0' })
      .send({ county: 'Demo County', capacity: 2, licenceStatus: 'licensed', type: 'foster-home', ...body })
      .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(expected));
  const search = async (q: Record<string, string> = {}) =>
    (
      await api()
        .get(`/api/v1/casework/removals/${s['removal']}/provider-search`)
        .query(q)
        .set(await as('caseworker'))
        .expect(200)
    ).body as Row[];
  const details = async (name: string) =>
    (
      await api()
        .get(`/api/v1/casework/removals/${s['removal']}/provider-search/${id[name]}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body as Row;

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
        'provider-interface': PROVIDER_INTERFACE_GRANTS,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        interface: ['provider-interface'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Rowanfield');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
    s['removal'] = await approvedRemoval(api, as, s['case']!, s['child']!);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('the provider interface sends the details; the read API returns them', async () => {
    const created = (
      await sync('SYN-PRV-D1', {
        name: 'SYN Foster Home Hazel',
        phone: '555-0150',
        organizationName: 'SYN Family Services',
        primaryWorker: 'SYN Coordinator Lee',
        programName: 'SYN Treatment Program',
        preferred: true,
        category: 'treatment-foster-home',
        searchAttributes: {
          sector: 'private',
          agencyOffice: 'North Office',
          placementStructures: ['regular-foster-care'],
          youngestAge: 4,
          oldestAge: 12,
        },
      })
    ).body;
    id['Hazel'] = created.id;
    const view = (
      await api()
        .get(`/api/v1/provider/providers/${created.id}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    expect(view).toMatchObject({
      externalId: 'SYN-PRV-D1',
      phone: '555-0150',
      organizationName: 'SYN Family Services',
      primaryWorker: 'SYN Coordinator Lee',
      programName: 'SYN Treatment Program',
      preferred: true,
      category: 'treatment-foster-home',
      sector: 'private',
      agencyOffice: 'North Office',
      placementStructures: ['regular-foster-care'],
      kin: false,
    });
    expect(view).not.toHaveProperty('kinshipChildPersonIds');
    // Codes are checked; a malformed phone is refused; only the interface may send.
    await sync('SYN-PRV-D9', { name: 'SYN Foster Home Bad', category: 'not-a-category' }, 'interface', 422);
    await sync('SYN-PRV-D9', { name: 'SYN Foster Home Bad', phone: 'call the office' }, 'interface', 422);
    await sync(
      'SYN-PRV-D9',
      { name: 'SYN Foster Home Bad', searchAttributes: { placementStructures: ['not-a-structure'] } },
      'interface',
      422,
    );
    await sync('SYN-PRV-D9', { name: 'SYN Foster Home Bad' }, 'caseworker', 403);
    // A provider sent without the details reads as not sent.
    id['Plain'] = (await sync('SYN-PRV-D2', { name: 'SYN Foster Home Aspen' })).body.id;
    expect(
      (
        await api()
          .get(`/api/v1/provider/providers/${id['Plain']}`)
          .set(await as('caseworker'))
          .expect(200)
      ).body,
    ).toMatchObject({
      phone: null,
      organizationName: null,
      preferred: false,
      category: null,
      placementStructures: [],
    });
  });

  it('Search Provider filters on placement structure, agency office and Choose Age, preferred first', async () => {
    id['Full'] = (await sync('SYN-PRV-D3', { name: 'SYN Foster Home Full', capacity: 0 })).body.id;
    const all = await search();
    // Hazel is preferred: ahead of Aspen, which comes first by name.
    expect(all.map((r) => r.name)).toEqual([
      'SYN Foster Home Hazel',
      'SYN Foster Home Aspen',
      'SYN Foster Home Full',
    ]);
    expect(all[0]).toMatchObject({
      externalId: 'SYN-PRV-D1',
      programName: 'SYN Treatment Program',
      preferred: true,
      vacancy: 2,
      placementStructures: ['regular-foster-care'],
      category: 'treatment-foster-home',
      sector: 'private',
      phone: '555-0150',
      organizationName: 'SYN Family Services',
      primaryWorker: 'SYN Coordinator Lee',
    });
    const names = async (q: Record<string, string>) => (await search(q)).map((r) => r.name);
    expect(await names({ placementStructure: 'regular-foster-care' })).toEqual(['SYN Foster Home Hazel']);
    expect(await names({ agencyOffice: 'north office' })).toEqual(['SYN Foster Home Hazel']);
    // Without an office from the provider product, the county stands in.
    expect(await names({ agencyOffice: 'Demo County' })).toEqual([
      'SYN Foster Home Aspen',
      'SYN Foster Home Full',
    ]);
    expect(await names({ age: '3' })).not.toContain('SYN Foster Home Hazel');
    expect(await names({ age: '8' })).toContain('SYN Foster Home Hazel');
    await api()
      .get(`/api/v1/casework/removals/${s['removal']}/provider-search`)
      .query({ age: '30' })
      .set(await as('caseworker'))
      .expect(422);
  });

  it('the vacancy message names the provider, and Send for approval refuses with it', async () => {
    const full = await details('Full');
    expect(full).toMatchObject({ vacancy: 0, selectable: false });
    expect(full.conditions).toEqual([
      expect.objectContaining({ condition: 'no-capacity', message: VACANCY }),
    ]);
    const refused = await api()
      .post(`/api/v1/casework/removals/${s['removal']}/placements`)
      .set(await as('caseworker'))
      .send({
        providerId: id['Full'],
        setting: 'foster-family-non-relative',
        startAt: ago(2),
        justification: 'SYN: the most family-like home with a place today.',
      })
      .expect(422);
    expect(refused.body.message).toBe(VACANCY);
    expect(refused.body.details[0]).toMatchObject({
      field: 'providerId',
      code: 'NO_CAPACITY',
      message: VACANCY,
    });
  });

  it('a kinship home takes only the children approved for it, with the B6 messages', async () => {
    const kin = async (ext: string, name: string, children: string[] | null) =>
      (id[name] = (
        await sync(ext, {
          name: `SYN Kinship Home ${name}`,
          type: 'kin-home',
          kinshipChildPersonIds: children,
        })
      ).body.id);
    await kin('SYN-PRV-K1', 'Empty', []);
    await kin('SYN-PRV-K2', 'Other', [s['parent']!]);
    await kin('SYN-PRV-K3', 'Approved', [s['child']!]);
    await kin('SYN-PRV-K4', 'Unsent', null);
    expect((await details('Empty')).conditions).toEqual([
      expect.objectContaining({ condition: 'kinship-no-children', message: KIN_NO_CHILDREN }),
    ]);
    expect((await details('Other')).conditions).toEqual([
      expect.objectContaining({ condition: 'kinship-child-not-approved', message: KIN_NOT_APPROVED }),
    ]);
    expect(await details('Approved')).toMatchObject({ selectable: true, conditions: [] });
    // Not sent by the provider product: not checked (Q250-2).
    expect(await details('Unsent')).toMatchObject({ selectable: true, conditions: [] });
    const rows = await search({ structure: 'kin-home' });
    expect(rows.find((r) => r.name.endsWith('Other'))).toMatchObject({ selectable: false, kin: true });
    const place = (provider: string, status: number) =>
      as('caseworker').then((h) =>
        api()
          .post(`/api/v1/casework/removals/${s['removal']}/placements`)
          .set(h)
          .send({
            providerId: id[provider],
            setting: 'foster-family-relative',
            startAt: ago(2),
            justification: 'SYN: the relative home keeps the child with family and school.',
          })
          .expect((r) => expect(r.status, JSON.stringify(r.body)).toBe(status)),
      );
    const other = await place('Other', 422);
    expect(other.body.message).toBe(KIN_NOT_APPROVED);
    expect(other.body.details[0].code).toBe('KINSHIP_CHILD_NOT_APPROVED');
    expect((await place('Empty', 422)).body.details[0].code).toBe('KINSHIP_NO_CHILDREN');
    await place('Approved', 201);
  });
});
