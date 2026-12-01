import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 88 (CJAMS person record, from the training videos): more profile fields, worker-safety
 * answers, relationships seen from either side with gendered labels and the caregiver flag, and
 * program assignments opened with the case, moved and ended. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Person record and program assignments (CJAMS parity)', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const status = (r: { status: number; body: unknown }, expected: number) =>
    expect(r.status, JSON.stringify(r.body)).toBe(expected);
  const profile = async (id: string) =>
    (
      await api()
        .get(`/api/v1/persons/${id}/profile`)
        .set(await as('caseworker'))
        .expect(200)
    ).body;

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      { intakeWorker: ['intake'], supervisor: ['casesup'], caseworker: ['caseworker'] },
      { productDefaults: true },
    )) as T;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('records profile details, safety answers, relationships and program assignments', async () => {
    const { child, parent, investigationId } = await screenedInNeglectReport(
      api,
      as,
      t.users['caseworker']!.id,
    );

    // More about the parent (CJAMS: marital status is asked of a caregiver).
    const before = await profile(parent);
    const details = async (body: object, expected: number) => {
      const version = String((await profile(parent)).version);
      return api()
        .put(`/api/v1/persons/${parent}/details`)
        .set(await as('caseworker'))
        .set('If-Match', version)
        .send(body)
        .expect((r) => status(r, expected));
    };
    await details({ maritalStatus: 'not-a-status' }, 422);
    await details(
      {
        namePrefix: 'Ms.',
        maritalStatus: 'single',
        usCitizen: 'yes',
        occupation: 'SYN occupation',
        physical: { height: '5\'6"', eyes: 'Brown' },
      },
      200,
    );
    expect(await profile(parent)).toMatchObject({
      namePrefix: 'Ms.',
      maritalStatus: 'single',
      usCitizen: 'yes',
      physical: { eyes: 'Brown' },
      version: before.version + 1,
    });

    // Worker safety, as a profile section with history.
    await api()
      .post(`/api/v1/persons/${parent}/sections/safety`)
      .set(await as('caseworker'))
      .send({ question: 'danger-to-worker', answer: 'no', reason: 'SYN: calm at the first visit' })
      .expect((r) => status(r, 201));
    const safety = (await profile(parent)).sections.safety.items;
    expect(safety[0]).toMatchObject({ question: 'danger-to-worker', answer: 'no' });

    // The caseworker accepts the case before working it.
    const caseVersion = (
      await api()
        .get(`/api/v1/investigation/cases/${investigationId}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body.version as number;
    await api()
      .post(`/api/v1/investigation/cases/${investigationId}/transitions/accept`)
      .set(await as('caseworker'))
      .set('If-Match', String(caseVersion))
      .send({})
      .expect((r) => status(r, 201));

    // A relationship recorded once reads from both sides, labelled by sex; the caregiver flag shows.
    await api()
      .post(`/api/v1/investigation/cases/${investigationId}/relationships`)
      .set(await as('caseworker'))
      .send({ personAId: parent, personBId: child, type: 'biological-parent', isCaregiver: true })
      .expect((r) => status(r, 201));
    const parentView = (await profile(parent)).relationships.find(
      (r: { otherPersonId: string }) => r.otherPersonId === child,
    );
    const childView = (await profile(child)).relationships.find(
      (r: { otherPersonId: string }) => r.otherPersonId === parent,
    );
    expect(parentView).toMatchObject({
      otherRole: expect.stringMatching(/^Biological (child|son|daughter)$/),
      caregiver: 'this',
    });
    expect(childView).toMatchObject({
      otherRole: expect.stringMatching(/^Biological (parent|mother|father)$/),
      caregiver: 'other',
    });

    // Program assignments: everyone on the CPS case is served under CPS and its pathway.
    const list = async () =>
      (
        await api()
          .get(`/api/v1/person/program-assignments?recordType=investigation.case&recordId=${investigationId}`)
          .set(await as('caseworker'))
          .expect(200)
      ).body as {
        id: string;
        personId: string;
        programArea: string;
        subProgramArea: string;
        active: boolean;
      }[];
    const opened = await list();
    expect(opened.map((a) => a.personId).sort()).toEqual([child, parent].sort());
    expect(opened[0]).toMatchObject({
      programArea: 'child-protection',
      subProgramArea: 'cps-ir',
      active: true,
    });

    // A second open assignment is refused; moving ends one and starts the next; ending makes the person inactive.
    await api()
      .post('/api/v1/person/program-assignments')
      .set(await as('caseworker'))
      .send({
        personId: child,
        recordType: 'investigation.case',
        recordId: investigationId,
        programArea: 'child-protection',
        startOn: '2026-01-01',
      })
      .expect((r) => status(r, 422));
    const childAssignment = opened.find((a) => a.personId === child)!;
    await api()
      .post(`/api/v1/person/program-assignments/${childAssignment.id}/move`)
      .set(await as('caseworker'))
      .send({ programArea: 'in-home-services', subProgramArea: 'family-preservation' })
      .expect((r) => status(r, 201));
    const moved = (await list()).filter((a) => a.personId === child);
    expect(moved.map((a) => a.active)).toEqual([false, true]);
    const parentAssignment = opened.find((a) => a.personId === parent)!;
    await api()
      .post(`/api/v1/person/program-assignments/${parentAssignment.id}/end`)
      .set(await as('caseworker'))
      .send({ endOn: '2020-01-01', endReason: 'left-household' })
      .expect((r) => status(r, 422));
    const today = (await list()).find((a) => a.id === parentAssignment.id)!;
    expect(today.active).toBe(true);
  });
});
