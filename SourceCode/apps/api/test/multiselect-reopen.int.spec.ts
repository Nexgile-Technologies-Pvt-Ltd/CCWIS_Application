import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MFIRA } from './assessment-answers.js';
import { screenedInNeglectReport } from './removal-flow.js';
import { startTenant, type SyntheticUser, type TestTenant } from './support.js';

/**
 * Increment 181 (video re-check B:70, B:131, B:150, B:168): a multi-select answer with one value is a
 * list when it is read back. A SAFE-C draft with one caregiver is reopened (its answers sent back as
 * read) and submitted; a rejected MFIRA (items 7, 8, 10, 16 with one value each) is changed and sent
 * again. Before the fix both were refused "… must be a list of options". Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
const SIGNATURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const NO_DANGERS = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [`d${i + 1}`, 'no']));

type Assessment = {
  id: string;
  type: string;
  version: number;
  status: string;
  answers: Record<string, unknown>;
};

describe.skipIf(!url)(
  'one-value multi-select answers stay lists (increment 181)',
  { timeout: 120_000 },
  () => {
    let t: T;
    const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
    const api = () => request(t.app.getHttpServer());
    const status = (r: { status: number; body: unknown }, expected: number) =>
      expect(r.status, JSON.stringify(r.body)).toBe(expected);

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

    it('reopens a SAFE-C draft with one caregiver and submits it; resends a rejected MFIRA', async () => {
      const { child, investigationId } = await screenedInNeglectReport(
        api,
        as,
        t.users['caseworker']!.id,
        'Reopenfam',
      );
      const base = `/api/v1/investigation/cases/${investigationId}`;
      const view = async () =>
        (
          await api()
            .get(base)
            .set(await as('caseworker'))
            .expect(200)
        ).body;
      const v0 = await view();
      await api()
        .post(`${base}/transitions/accept`)
        .set(await as('caseworker'))
        .set('If-Match', String(v0.version))
        .send({})
        .expect((r) => status(r, 201));
      const find = async (id: string) =>
        ((await view()).assessments as Assessment[]).find((a) => a.id === id)!;

      // SAFE-C: saved as a draft with one caregiver; it is read back as a list of one. Increment 211:
      // the caregivers are a grid of rows (caregiver and Person ID), read back as rows.
      const draft = await api()
        .post(`${base}/assessments`)
        .set(await as('caseworker'))
        .send({
          type: 'safe-c',
          draft: true,
          answers: { children: [{ child }], caregivers: [{ caregiver: child }] },
        })
        .expect((r) => status(r, 201));
      let safeC = await find(draft.body.id);
      expect(safeC.answers['caregivers']).toEqual([{ caregiver: child }]);

      // Reopened: the answers as read, completed, saved and submitted.
      const completed = {
        ...safeC.answers,
        ...NO_DANGERS,
        initiatedOn: '2026-10-16T09:00',
        completedOn: '2026-10-16T11:15',
        caseworkerSignature: SIGNATURE,
      };
      await api()
        .put(`${base}/assessments/${safeC.id}`)
        .set(await as('caseworker'))
        .set('If-Match', String(safeC.version))
        .send({ answers: completed })
        .expect((r) => status(r, 200));
      await api()
        .post(`${base}/assessments/${safeC.id}/submit`)
        .set(await as('caseworker'))
        .send({ supervisorId: t.users['supervisor']!.id })
        .expect((r) => status(r, 201));
      safeC = await find(safeC.id);
      expect(safeC.status).toBe('submitted');
      expect(safeC.answers['caregivers']).toEqual([{ caregiver: child }]);

      // MFIRA: submitted, rejected, changed from the answers as read, and sent again. The member
      // grid's Primary Caregiver is a value the server accepts (B:157); increment 211: one of the case's
      // people (the video's dropdown of the adult members).
      const members = [{ name: 'SYN Reopen Member', caregiver: child }];
      const mfira = await api()
        .post(`${base}/assessments`)
        .set(await as('caseworker'))
        .send({ type: 'mfira', answers: { ...MFIRA, members } })
        .expect((r) => status(r, 201));
      await api()
        .post(`${base}/assessments/${mfira.body.id}/review`)
        .set(await as('supervisor'))
        .send({ status: 'rejected', comments: 'SYN check item 16' })
        .expect((r) => status(r, 201));
      let m = await find(mfira.body.id);
      expect(m.status).toBe('returned');
      for (const key of [
        'childCharacteristics',
        'caregiverAssessment',
        'caregiverCharacteristics',
        'housing',
      ])
        expect(Array.isArray(m.answers[key]), key).toBe(true);
      await api()
        .put(`${base}/assessments/${m.id}`)
        .set(await as('caseworker'))
        .set('If-Match', String(m.version))
        .send({ answers: { ...m.answers, caseworkerComments: 'SYN item 16 checked' } })
        .expect((r) => status(r, 200));
      await api()
        .post(`${base}/assessments/${m.id}/submit`)
        .set(await as('caseworker'))
        .send({})
        .expect((r) => status(r, 201));
      m = await find(m.id);
      expect(m.status).toBe('submitted');
      expect(m.answers['members']).toEqual(members);
      // A value that is not in the code table is still refused.
      await api()
        .post(`${base}/assessments`)
        .set(await as('caseworker'))
        .send({ type: 'mfira', draft: true, answers: { members: [{ name: 'SYN X', caregiver: 'nope' }] } })
        .expect((r) => status(r, 422));
    });
  },
);
