import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { approvedRemoval, openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 234 (OOH-25; spec part B §B4, §B5): after a removal is approved the child has the
 * system's Out of Home assignment, which nobody can add or move into by hand; each parent is
 * offered Auxiliary services / "Parent or guardian of a child in out-of-home placement" from the
 * removal date; a second open assignment needs the Program Assignment Alert's CONTINUE
 * (`confirmOpen`), recorded in the audit entry; the list carries the updater's name. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');
type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Increment 234: program assignments after a removal', () => {
  let t: T;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const s: Record<string, string> = {};
  const assignments = async () =>
    (
      await api()
        .get(`/api/v1/person/program-assignments?recordType=casework.service-case&recordId=${s['case']}`)
        .set(await as('caseworker'))
        .expect(200)
    ).body as {
      id: string;
      personId: string;
      programArea: string;
      subProgramArea: string | null;
      startOn: string;
      active: boolean;
      updatedByName: string | null;
    }[];
  const prompts = async (who = 'caseworker', status = 200) =>
    (
      await api()
        .get(`/api/v1/casework/cases/${s['case']}/removal-parent-programs`)
        .set(await as(who))
        .expect(status)
    ).body;

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
        director: ROLE_GRANTS['director']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        caseworker: ['caseworker'],
        director: ['director'],
        otherWorker: ['caseworker'],
      },
      { productDefaults: true },
    )) as T;
    const opened = await openCase(api, as, t.users, 'Auxfield');
    Object.assign(s, { case: opened.caseId, child: opened.child, parent: opened.parent });
  });

  afterAll(async () => {
    await t?.close();
  });

  const post = async (body: object, expected: number) =>
    api()
      .post('/api/v1/person/program-assignments')
      .set(await as('caseworker'))
      .send({ recordType: 'casework.service-case', recordId: s['case'], ...body })
      .expect(expected);

  it('settings name the system-only areas; Out of Home cannot be added or moved into by hand', async () => {
    const settings = (
      await api()
        .get('/api/v1/person/program-assignments/settings')
        .set(await as('caseworker'))
        .expect(200)
    ).body;
    // Increment 276: guardianship assistance is system-only too (opened when a guardianship becomes active).
    expect(settings.systemOnly).toEqual(['out-of-home', 'guardianship-assistance']);
    expect(settings.subAreas['auxiliary-services']).toEqual({
      subAreas: ['parent-guardian-out-of-home'],
      disabled: [],
    });
    const refused = await post(
      { personId: s['child'], programArea: 'out-of-home', startOn: '2026-01-05' },
      422,
    );
    expect(refused.body.details[0]).toMatchObject({ field: 'programArea', code: 'SYSTEM_ONLY' });
    // No removal yet: nobody is offered the parents' program.
    expect(await prompts()).toEqual([]);
  });

  it('approval opens Out of Home for the child and offers the parent Auxiliary services', async () => {
    // The parent is already served under in-home services on the case.
    const first = await post(
      {
        personId: s['parent'],
        programArea: 'in-home-services',
        subProgramArea: 'consolidated-services',
        startOn: '2026-01-05',
      },
      201,
    );
    s['parentInHome'] = first.body.id;
    s['removal'] = await approvedRemoval(api, as, s['case']!, s['child']!);
    const rows = await assignments();
    const child = rows.filter((r) => r.personId === s['child']);
    expect(child).toHaveLength(1);
    expect(child[0]).toMatchObject({ programArea: 'out-of-home', active: true });

    const [removal] = await tenantQuery<{ day: string }>(
      t.pool,
      t.agencyId,
      `SELECT to_char(removed_at AT TIME ZONE 'America/Chicago', 'YYYY-MM-DD') AS day
         FROM casework.removal_episode WHERE id = $1`,
      [s['removal']],
    );
    const offered = await prompts();
    expect(offered).toEqual([
      expect.objectContaining({
        personId: s['parent'],
        programArea: 'auxiliary-services',
        subProgramArea: 'parent-guardian-out-of-home',
        startOn: removal!.day,
        hasOpenAssignment: true,
      }),
    ]);
    // Another worker with no part in the case cannot read it.
    await prompts('otherWorker', 403);
    // Moving the child's assignment into Out of Home by hand is refused too.
    const moved = await api()
      .post(`/api/v1/person/program-assignments/${s['parentInHome']}/move`)
      .set(await as('caseworker'))
      .send({ programArea: 'out-of-home' })
      .expect(422);
    expect(moved.body.details[0]).toMatchObject({ code: 'SYSTEM_ONLY' });
  });

  it('the Program Assignment Alert: CONTINUE adds the second assignment and is audited', async () => {
    const body = {
      personId: s['parent'],
      programArea: 'auxiliary-services',
      subProgramArea: 'parent-guardian-out-of-home',
      startOn: (await prompts())[0].startOn,
    };
    const alert = await post(body, 422);
    expect(alert.body.details[0]).toMatchObject({ field: 'confirmOpen', code: 'OPEN_ASSIGNMENT' });
    expect(alert.body.details[0].message).toBe(
      'There is an already existing Program Assignment that has not ended. Would you like to continue to add Program Assignment?',
    );
    // The sub program area is required under Auxiliary services.
    const noSub = await post({ ...body, subProgramArea: undefined, confirmOpen: true }, 422);
    expect(noSub.body.details[0]).toMatchObject({ field: 'subProgramArea', code: 'REQUIRED' });
    const saved = await post({ ...body, confirmOpen: true }, 201);
    const parent = (await assignments()).filter((r) => r.personId === s['parent'] && r.active);
    expect(parent.map((r) => r.programArea).sort()).toEqual(['auxiliary-services', 'in-home-services']);
    expect(parent[0]!.updatedByName).toBeTruthy();
    // A second one in the same area is refused even with CONTINUE.
    const again = await post({ ...body, confirmOpen: true }, 422);
    expect(again.body.details[0]).toMatchObject({ code: 'ALREADY_OPEN' });
    // Done: the parent is no longer offered the program.
    expect(await prompts()).toEqual([]);
    const audit = await tenantQuery<{ after: { confirmedOpen: boolean; confirmOpen: boolean } }>(
      t.pool,
      t.agencyId,
      `SELECT after FROM audit.audit_event WHERE action = 'program-assignment.added' AND entity_id = $1`,
      [saved.body.id],
    );
    expect(audit[0]!.after).toMatchObject({ confirmedOpen: true, confirmOpen: true });
  });
});
