import { ROLE_GRANTS } from '@ccwis/model';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MFIRA } from './assessment-answers.js';
import { openCase } from './oohc-flow.js';
import { startTenant, type SyntheticUser, tenantQuery, type TestTenant } from './support.js';

/**
 * Increment 202 (A-12, A-13): the approval inbox's assessment rows on both case types. The
 * "24 hour approval" flag comes from the configurable rule `work.approval-24h` (product default: a
 * very high risk level is flagged, a placeholder form's result is not), and each row opens the
 * instance itself on its case, for a viewer who can read the case. Synthetic data only.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

type T = TestTenant & { users: Record<string, SyntheticUser> };
type Row = Record<string, unknown> & {
  id: string;
  kind: string;
  link: string;
  submittedAt: string;
  group: string;
  within: { hours: number; reason: string; by: string } | null;
};
const SIGNATURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const PLACEHOLDER = {
  completedOn: '2026-10-20',
  summary: 'SYN: the agency form was completed.',
  caseworkerSignature: SIGNATURE,
};

describe.skipIf(!url)(
  'approval inbox: assessments pending approval (increment 202)',
  { timeout: 240_000 },
  () => {
    let t: T;
    const as = async (u: string) => ({ Authorization: `Bearer ${await t.token(t.users[u]!)}` });
    const api = () => request(t.app.getHttpServer());
    const status = (r: { status: number; body: unknown }, expected: number) =>
      expect(r.status, JSON.stringify(r.body)).toBe(expected);
    const s: Record<string, string> = {};

    beforeAll(async () => {
      t = (await startTenant(
        {
          intake: ROLE_GRANTS['intake']!,
          casesup: ROLE_GRANTS['casesup']!,
          caseworker: ROLE_GRANTS['caseworker']!,
          // Decides approvals but reads no case: the rows carry no link.
          approver: [
            ['platform.session.read', 'read'],
            ['workflow.approval.decide', 'use'],
          ],
        },
        {
          intakeWorker: ['intake'],
          supervisor: ['casesup'],
          caseworker: ['caseworker'],
          approverOnly: ['approver'],
        },
        { productDefaults: true },
      )) as T;
      const opened = await openCase(api, as, t.users, 'Inboxflag');
      const [inv] = await tenantQuery<{ id: string }>(
        t.pool,
        t.agencyId,
        `SELECT i.id FROM investigation.investigation i JOIN casework.service_case c ON c.report_id = i.report_id
        WHERE c.id = $1`,
        [opened.caseId],
      );
      Object.assign(s, { case: opened.caseId, cps: inv!.id });
    }, 240_000);

    afterAll(async () => {
      await t?.close();
    });

    const submit = async (path: string, body: object) =>
      (
        await api()
          .post(path)
          .set(await as('caseworker'))
          .send(body)
          .expect((r) => status(r, 201))
      ).body as { id: string; result: string | null; status: string };
    const inbox = async (who: string) =>
      (
        await api()
          .get('/api/v1/work/approvals')
          .set(await as(who))
          .expect(200)
      ).body as Row[];
    const plus24h = (iso: string) => new Date(Date.parse(iso) + 24 * 3_600_000).toISOString();

    it('flags a very high risk level and links each row to its instance, on both case types', async () => {
      const svcRisk = await submit(`/api/v1/casework/cases/${s['case']}/assessments`, {
        template: 'mfira',
        answers: { ...MFIRA, po2: 'yes' },
      });
      const svcOther = await submit(`/api/v1/casework/cases/${s['case']}/assessments`, {
        template: 'shelter-care-authorization',
        answers: PLACEHOLDER,
      });
      const cpsRisk = await submit(`/api/v1/investigation/cases/${s['cps']}/assessments`, {
        type: 'mfira',
        answers: { ...MFIRA, po2: 'yes' },
      });
      const cpsOther = await submit(`/api/v1/investigation/cases/${s['cps']}/assessments`, {
        type: 'shelter-care-authorization',
        answers: PLACEHOLDER,
      });
      expect([svcRisk.result, cpsRisk.result]).toEqual(['very-high', 'very-high']);

      const rows = await inbox('supervisor');
      const row = (subject: string, kind: string) => {
        const r = rows.find((x) => x.kind === kind && x.link.endsWith(`?assessment=${subject}`));
        expect(r, `${kind} ${subject}`).toBeDefined();
        return r!;
      };
      const risk = { hours: 24, reason: 'High or very high risk level' };

      const a = row(svcRisk.id, 'casework.assessment');
      expect(a.link).toBe(`/app/casework/cases/${s['case']}?assessment=${svcRisk.id}`);
      expect(a).toMatchObject({ group: 'assessment', within: { ...risk, by: plus24h(a.submittedAt) } });
      expect(row(svcOther.id, 'casework.assessment').within).toBeNull();

      const b = row(cpsRisk.id, 'investigation.assessment');
      expect(b.link).toBe(`/app/investigation/cases/${s['cps']}?assessment=${cpsRisk.id}`);
      expect(b).toMatchObject({ group: 'assessment', within: { ...risk, by: plus24h(b.submittedAt) } });
      expect(row(cpsOther.id, 'investigation.assessment').within).toBeNull();

      // Other kinds keep the record's own page and have no flag.
      for (const other of rows.filter((x) => !x.kind.endsWith('.assessment'))) {
        expect(other.link).not.toContain('?assessment=');
        expect(other.within).toBeNull();
      }
    });

    it('gives no link to an approver who cannot open the case, and keeps the flag', async () => {
      const rows = (await inbox('approverOnly')).filter((x) => x.kind.endsWith('.assessment'));
      expect(rows.length).toBeGreaterThanOrEqual(4);
      for (const r of rows) expect(r.link).toBe('');
      expect(rows.filter((r) => r.within?.hours === 24)).toHaveLength(2);
    });
  },
);
