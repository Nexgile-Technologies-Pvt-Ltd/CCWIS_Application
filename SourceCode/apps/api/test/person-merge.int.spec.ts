import * as schema from '@ccwis/db';
import { ROLE_GRANTS } from '@ccwis/model';
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PersonMergeService } from '../src/modules/person/internal/person-merge.service.js';
import { type Duplicates, duplicatesAcrossModules, mergeState } from './person-merge-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 158 (F5): person merge and unmerge. Two records of one synthetic child, present across
 * intake, investigation, the service case, finance, ICWA and the person index, are merged: every
 * row moves to the survivor, duplicates the survivor already has are retired, a unique collision
 * refuses the merge, and an unmerge restores exactly what moved. A caseworker requests a merge
 * that a supervisor approves in the inbox. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };

describe.skipIf(!url)('Person merge and unmerge (increment 158)', () => {
  let t: T;
  let d: Duplicates;
  const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
  const api = () => request(t.app.getHttpServer());
  const sql = <R extends Record<string, unknown>>(q: string, p: unknown[] = []) =>
    tenantQuery<R>(t.pool, t.agencyId, q, p);
  const approve = async (kind: string, decision: 'approve' | 'return' = 'approve', who = 'supervisor') => {
    const list = await api()
      .get('/api/v1/work/approvals')
      .set(await as(who))
      .expect(200);
    const item = list.body.find((a: { kind: string }) => a.kind === kind);
    expect(item, `pending ${kind}`).toBeTruthy();
    return api()
      .post(`/api/v1/work/approvals/${item.id}/decide`)
      .set(await as(who))
      .set('If-Match', String(item.version))
      .send({ decision, note: 'SYN review note' });
  };
  const person = async (givenName: string, familyName: string, reason?: string) =>
    (
      await api()
        .post('/api/v1/persons')
        .set(await as('intakeWorker'))
        .send({
          givenName,
          familyName,
          birthDate: '2015-05-05',
          ...(reason ? { duplicateReason: reason } : {}),
        })
        .expect(201)
    ).body.id as string;

  beforeAll(async () => {
    t = (await startTenant(
      {
        intake: ROLE_GRANTS['intake']!,
        casesup: ROLE_GRANTS['casesup']!,
        caseworker: ROLE_GRANTS['caseworker']!,
      },
      {
        intakeWorker: ['intake'],
        supervisor: ['casesup'],
        otherSupervisor: ['casesup'],
        caseworker: ['caseworker'],
      },
      { productDefaults: true },
    )) as T;
    d = await duplicatesAcrossModules(
      api,
      as,
      sql,
      { caseworker: t.users['caseworker']!.id, supervisor: t.users['supervisor']!.id },
      async (kind) => {
        expect((await approve(kind)).status).toBe(201);
      },
    );
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('covers every person column of every module, except federal snapshots', async () => {
    const covered = new Set(t.app.get(PersonMergeService).covered());
    // The schema of this build (the shared dev database may hold other branches' columns too).
    const tables = (Object.values(schema) as unknown[]).filter((x): x is PgTable => is(x, PgTable));
    const columns = tables

      .flatMap((table) => {
        const c = getTableConfig(table);
        return c.columns
          .filter((col) => col.getSQLType().startsWith('uuid'))
          .map((col) => `${c.schema}.${c.name}.${col.name}`);
      })
      .filter((c) => /\.((\w+_)?person(_[ab])?_ids?|family_member_ids|collateral_ids)$/.test(c));
    expect(columns.length).toBeGreaterThan(60);
    // Submitted federal extracts are snapshots of what was reported; they keep the ids they had.
    const snapshots = ['reporting.afcars_record.child_person_id', 'reporting.nytd_record.person_id'];
    const missing = columns.filter((c) => !covered.has(c) && !snapshots.includes(c));
    expect(missing).toEqual([]);
    expect(covered).toContain('documents.document.subject_id');
    expect(covered).toContain('forms.form_response.subject_id');
  });

  it('offers the duplicate on the person page and refuses a caseworker merging directly', async () => {
    const dups = await api()
      .get(`/api/v1/persons/${d.survivor}/duplicates`)
      .set(await as('caseworker'))
      .expect(200);
    expect(dups.body.map((m: { id: string }) => m.id)).toContain(d.merged);
    expect(dups.body.map((m: { id: string }) => m.id)).not.toContain(d.survivor);
    await api()
      .post('/api/v1/persons/merges')
      .set(await as('caseworker'))
      .send({ survivorId: d.survivor, mergedId: d.merged, reason: 'SYN: same child' })
      .expect(403);
  });

  it('refuses a merge that would give the survivor two removal episodes 1 on one case', async () => {
    const res = await api()
      .post('/api/v1/persons/merges')
      .set(await as('supervisor'))
      .send({ survivorId: d.survivor, mergedId: d.merged, reason: 'SYN: same child' })
      .expect(422);
    expect(res.body.message).toMatch(/removal episode/);
    // Nothing moved: the transaction rolled back.
    const [p] = await sql<{ merged_into_id: string | null }>(
      'SELECT merged_into_id FROM person.person WHERE id = $1',
      [d.merged],
    );
    expect(p!.merged_into_id).toBeNull();
    await sql('UPDATE casework.removal_episode SET episode_no = 2 WHERE id = $1', [d.copies['removal']]);
  });

  it('merges: every row moves, duplicates are retired, and an unmerge restores them exactly', async () => {
    const before = await mergeState(sql, d);
    const merged = await api()
      .post('/api/v1/persons/merges')
      .set(await as('supervisor'))
      .send({ survivorId: d.survivor, mergedId: d.merged, reason: 'SYN: same child typed twice' })
      .expect(201);
    expect(merged.body.status).toBe('merged');
    const c = d.copies;
    const one = async (q: string, p: unknown[]) => (await sql<Record<string, unknown>>(q, p))[0]!;
    // Retired: the merged child's rows on the report, CPS case and service case the survivor is on.
    for (const [table, id] of [
      ['intake.report_participant', c['participant']],
      ['investigation.participant', c['invParticipant']],
      ['casework.case_member', c['member']],
      ['person.relationship', c['relMergedParent']],
      ['person.relationship', c['relBetween']],
    ] as const)
      expect(
        (await one(`SELECT deleted_at FROM ${table} WHERE id = $1`, [id]))['deleted_at'],
        table,
      ).not.toBeNull();
    const survivorParticipant = await one(
      'SELECT id, roles FROM intake.report_participant WHERE report_id = $1 AND person_id = $2 AND deleted_at IS NULL',
      [d.report, d.survivor],
    );
    expect(survivorParticipant['roles']).toEqual(['alleged-victim', 'household-member']);
    expect(
      (await one('SELECT victim_participant_id v FROM intake.allegation WHERE id = $1', [c['allegation']]))[
        'v'
      ],
    ).toBe(survivorParticipant['id']);
    expect(
      (await one('SELECT participant_ids p FROM intake.intake_contact WHERE id = $1', [c['contactBoth']]))[
        'p'
      ],
    ).toEqual([survivorParticipant['id']]);
    expect(
      (await one('SELECT participant_ids p FROM intake.intake_contact WHERE id = $1', [c['contactMerged']]))[
        'p'
      ],
    ).toEqual([survivorParticipant['id']]);
    expect(
      (
        await one(
          'SELECT roles FROM casework.case_member WHERE case_id = $1 AND person_id = $2 AND deleted_at IS NULL',
          [d.case, d.survivor],
        )
      )['roles'],
    ).toContain('sibling-in-home');
    // Moved: the second report, the removal, finance, ICWA, the identifier and the other relationship.
    expect(
      (await one('SELECT person_id p FROM intake.report_participant WHERE report_id = $1', [d.secondReport]))[
        'p'
      ],
    ).toBe(d.survivor);
    for (const [table, column, id] of [
      ['casework.removal_episode', 'child_person_id', c['removal']],
      ['finance.purchase_authorization', 'child_person_id', c['purchase']],
      ['icwa.inquiry', 'child_person_id', c['inquiry']],
      ['person.person_identifier', 'person_id', c['identifier']],
      ['person.relationship', 'person_a_id', c['relOther']],
    ] as const)
      expect((await one(`SELECT ${column} p FROM ${table} WHERE id = $1`, [id]))['p'], table).toBe(
        d.survivor,
      );

    // The merged record stays, points to the survivor and is not offered by a search.
    const page = await api()
      .get(`/api/v1/persons/${d.merged}/profile`)
      .set(await as('caseworker'))
      .expect(200);
    expect(page.body.mergedIntoId).toBe(d.survivor);
    expect(page.body.mergedInto.id).toBe(d.survivor);
    const found = await api()
      .get('/api/v1/persons/search?givenName=Rowan&familyName=Mergefield&birthDate=2019-03-03')
      .set(await as('caseworker'))
      .expect(200);
    expect(found.body.map((m: { id: string }) => m.id)).toContain(d.survivor);
    expect(found.body.map((m: { id: string }) => m.id)).not.toContain(d.merged);
    const history = await api()
      .get(`/api/v1/persons/${d.survivor}/merges`)
      .set(await as('caseworker'))
      .expect(200);
    expect(history.body[0].status).toBe('merged');
    const modules = new Set(history.body[0].moves.map((m: { module: string }) => m.module));
    for (const m of ['person', 'intake', 'investigation', 'casework', 'finance', 'icwa'])
      expect(modules).toContain(m);

    // Unmerge: reason and If-Match required; caseworkers cannot.
    const unmergeUrl = `/api/v1/persons/merges/${merged.body.id}/unmerge`;
    await api()
      .post(unmergeUrl)
      .set(await as('caseworker'))
      .set('If-Match', String(merged.body.version))
      .send({ reason: 'SYN' })
      .expect(403);
    await api()
      .post(unmergeUrl)
      .set(await as('supervisor'))
      .send({ reason: 'SYN: two children' })
      .expect(422);
    const undone = await api()
      .post(unmergeUrl)
      .set(await as('supervisor'))
      .set('If-Match', String(merged.body.version))
      .send({ reason: 'SYN: they are twins' })
      .expect(201);
    expect(undone.body.status).toBe('unmerged');
    expect(await mergeState(sql, d)).toEqual(before);
  });

  it('a caseworker requests a merge; the chosen supervisor approves it in the inbox', async () => {
    const survivor = await person('Morgan', 'Requestfield');
    const merged = await person('Morgan', 'Requestfield', 'SYN: second record');
    const body = { survivorId: survivor, mergedId: merged, reason: 'SYN: same person' };
    await api()
      .post('/api/v1/persons/merge-requests')
      .set(await as('caseworker'))
      .send({ ...body, supervisorId: t.users['caseworker']!.id })
      .expect(422);
    const req = await api()
      .post('/api/v1/persons/merge-requests')
      .set(await as('caseworker'))
      .send({ ...body, supervisorId: t.users['supervisor']!.id })
      .expect(201);
    expect(req.body.status).toBe('requested');
    // A second request while one waits is refused.
    await api()
      .post('/api/v1/persons/merge-requests')
      .set(await as('caseworker'))
      .send(body)
      .expect(422);
    expect((await approve('person.merge')).status).toBe(201);
    const page = await api()
      .get(`/api/v1/persons/${merged}`)
      .set(await as('caseworker'))
      .expect(200);
    expect(page.body.mergedIntoId).toBe(survivor);
    const history = await api()
      .get(`/api/v1/persons/${merged}/merges`)
      .set(await as('caseworker'))
      .expect(200);
    expect(history.body[0]).toMatchObject({ status: 'merged', requestedTo: t.users['supervisor']!.id });
    // A merged record is read-only.
    const refused = await api()
      .post(`/api/v1/persons/${merged}/sections/names`)
      .set(await as('caseworker'))
      .send({ type: 'alias', givenName: 'Morgan', familyName: 'Requestfield' })
      .expect(422);
    expect(refused.body.message).toMatch(/merged/);
  });

  it('a requester who holds the merge permission cannot approve their own request (increment 167)', async () => {
    const survivor = await person('Riley', 'Selffield');
    const merged = await person('Riley', 'Selffield', 'SYN: second record');
    await api()
      .post('/api/v1/persons/merge-requests')
      .set(await as('supervisor'))
      .send({
        survivorId: survivor,
        mergedId: merged,
        reason: 'SYN: same person',
      })
      .expect(201);
    // Sent to no one in particular, so any supervisor may decide it: the requester holds
    // person.person.merge and workflow.approval.decide, and still may not approve their own request.
    const own = await approve('person.merge', 'approve', 'supervisor');
    expect(own.status).toBe(403);
    expect(own.body.message).toMatch(/you submitted/);
    const [still] = await sql<{ merged_into_id: string | null }>(
      'SELECT merged_into_id FROM person.person WHERE id = $1',
      [merged],
    );
    expect(still!.merged_into_id).toBeNull();
    expect((await approve('person.merge', 'approve', 'otherSupervisor')).status).toBe(201);
    const [done] = await sql<{ merged_into_id: string | null }>(
      'SELECT merged_into_id FROM person.person WHERE id = $1',
      [merged],
    );
    expect(done!.merged_into_id).toBe(survivor);
  });

  it('a returned request merges nothing; a sealed record cannot be merged', async () => {
    const survivor = await person('Jordan', 'Returnfield');
    const merged = await person('Jordan', 'Returnfield', 'SYN: second record');
    await api()
      .post('/api/v1/persons/merge-requests')
      .set(await as('caseworker'))
      .send({ survivorId: survivor, mergedId: merged, reason: 'SYN: maybe the same' })
      .expect(201);
    expect((await approve('person.merge', 'return')).status).toBe(201);
    const [m] = await sql<{ status: string; decision_note: string }>(
      'SELECT status, decision_note FROM person.person_merge WHERE merged_id = $1',
      [merged],
    );
    expect(m).toEqual({ status: 'returned', decision_note: 'SYN review note' });
    await sql('UPDATE person.person SET sealed_at = now() WHERE id = $1', [merged]);
    const res = await api()
      .post('/api/v1/persons/merges')
      .set(await as('supervisor'))
      .send({ survivorId: survivor, mergedId: merged, reason: 'SYN' })
      .expect(422);
    expect(res.body.message).toMatch(/sealed/);
  });
});
