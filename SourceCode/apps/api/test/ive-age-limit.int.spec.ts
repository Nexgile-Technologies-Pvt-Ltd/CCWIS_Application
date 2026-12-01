import { IVE_SETTINGS } from '@ccwis/model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { overrideRule } from './config-override.js';
import { chicago, DAY, iveRedetFlow, SUPPORTING, type T } from './ive-redet-flow.js';
import { tenantQuery } from './support.js';

/**
 * Increment 191 (IVE-FC-79; S3-MX r28–r36 "18 birthday" and "18-21 Redet"): the review period holding
 * the youth's 18th birthday is split at the birthday (`ive.settings` age-limit-period `split`), so
 * the age and the 18–21 condition apply from the birthday; the yearly REFPP finding is looked for
 * across the annual period; no qualifying condition is Eligible, not reimbursable. Synthetic data.
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

describe.skipIf(!url)('Title IV-E: the 18th birthday splits the review period (increment 191)', () => {
  let t: T;
  const { as, api, s, determinations, view, order, run, start, approvedInitial } = iveRedetFlow(
    () => t,
    () => new Date(),
  );
  const today = chicago(new Date());
  const yesterday = chicago(new Date(Date.now() - DAY));
  const worksheet = { ...SUPPORTING, agencyResponsible: 'yes', lapse: 'no' };
  const facts = async (id: string, body: object) => {
    const { version } = await view(id);
    return api()
      .put(`/api/v1/eligibility/determinations/${id}/facts`)
      .set(await as('ivespec'))
      .set('If-Match', String(version))
      .send(body)
      .expect(200);
  };

  beforeAll(async () => {
    t = await start();
    await approvedInitial();
    // The youth turns 18 today, inside review period 1 (which began with the removal two days ago).
    await tenantQuery(t.pool, t.agencyId, `UPDATE person.person SET birth_date = $2 WHERE id = $1`, [
      s['child'],
      `${Number(today.slice(0, 4)) - 18}${today.slice(4)}`,
    ]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('period 1 ends the day before the birthday and period 2 starts on it; annual end and due date follow', async () => {
    const before = (await determinations()).find((d) => d.periodNo === 1)!;
    const annualEnd = before.periodEnd;
    const sync = await api()
      .post(`/api/v1/eligibility/determinations/${before.id}/periods`)
      .set(await as('ivespec'))
      .expect(201);
    expect(sync.body).toEqual({ added: 1 });
    const all = await determinations();
    expect(all.find((d) => d.periodNo === 1)).toMatchObject({
      periodStart: s['removedOn'],
      periodEnd: yesterday,
      status: 'in-progress',
    });
    expect(all.find((d) => d.periodNo === 2)).toMatchObject({
      periodStart: today,
      periodEnd: annualEnd,
      status: 'in-progress',
    });
    const due = new Date(Date.parse(`${yesterday}T12:00:00Z`) + 30 * DAY).toISOString().slice(0, 10);
    expect((await view(before.id)).timers[0].dueAt.slice(0, 10)).toBe(due);
  });

  it('from the birthday, an agency that does not extend foster care: not eligible', async () => {
    const r2 = (await determinations()).find((d) => d.periodNo === 2)!;
    s['r2'] = r2.id;
    await order({ reasonableEffortsPermanency: true });
    const v = await run(r2.id, worksheet);
    expect(v.outcome).toBe('ineligible');
    expect(v.outcomeBasis).toMatchObject({ rule: 'age-fails' });
    // The part before the birthday is judged at 17, with the same yearly finding.
    expect((await run((await determinations()).find((d) => d.periodNo === 1)!.id, worksheet)).outcome).toBe(
      'eligible-reimbursable',
    );
  });

  it('extended to 21: no qualifying condition is eligible, not reimbursable; a condition is reimbursable', async () => {
    await overrideRule(api, as, ['adminOne', 'adminTwo'], {
      key: IVE_SETTINGS.key,
      payload: {
        ...IVE_SETTINGS,
        rules: IVE_SETTINGS.rules.map((r) => (r.id === 'extension-age' ? { ...r, then: { value: 21 } } : r)),
      },
    });
    expect((await run(s['r2']!)).outcome).toBe('incomplete');
    await facts(s['r2']!, { extensionCondition: 'none' });
    let v = await run(s['r2']!);
    expect(v.outcome).toBe('eligible-non-reimbursable');
    expect(v.outcomeBasis).toMatchObject({ rule: 'extended-fails' });
    await facts(s['r2']!, { extensionCondition: 'employment' });
    v = await run(s['r2']!);
    expect(v.outcome).toBe('eligible-reimbursable');
  });
});
