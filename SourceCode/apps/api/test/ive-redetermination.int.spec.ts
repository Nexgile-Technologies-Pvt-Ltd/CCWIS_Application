import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chicago, DAY, iveRedetFlow, SUPPORTING, type T } from './ive-redet-flow.js';

/**
 * Increment 15 (model2.json `ive-foster-care-redetermination`, FD 11): an approved determination
 * opens the redeterminations for the same specialist; they carry the initial result over and need
 * the court's reasonable-efforts-to-finalise finding; exit from care ends the episode. Increment 170:
 * CJAMS review periods (from the removal date to the month-end before the anniversary, due 30 days
 * after the period end), the redetermination worksheet, signatures, the episode end recorded by the
 * specialist. Increment 191: the setup is shared with the age-limit split test (`ive-redet-flow.ts`).
 */
const url = process.env['DATABASE_URL'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

describe.skipIf(!url)('Title IV-E redetermination and episode end', () => {
  let t: T;
  const { as, api, s, approve, determinations, view, sign, order, run, start, approvedInitial } =
    iveRedetFlow(
      () => t,
      () => new Date(),
    );

  beforeAll(async () => {
    t = await start();
    await approvedInitial();
  });

  afterAll(async () => {
    await t?.close();
  });

  it('approval lists the first review period from the removal date to the month-end before the anniversary', async () => {
    const all = await determinations();
    const r1 = all.find((d) => d.periodNo === 1);
    const [y, m] = s['removedOn']!.split('-').map(Number) as [number, number];
    const end = new Date(Date.UTC(y + 1, m - 1, 0)).toISOString().slice(0, 10);
    expect(r1).toMatchObject({ status: 'in-progress', periodStart: s['removedOn'], periodEnd: end });
    expect(all.find((d) => d.periodNo === 2)).toBeUndefined();
    s['r1'] = r1!.id;
    const v = await view(s['r1']!);
    expect(v.formKey).toBe('ive.redetermination');
    expect(v.timers[0].label).toMatch(/^IV-E redetermination 1/);
    // FD 11: due within 30 days of the review period END.
    const due = new Date(Date.parse(`${end}T12:00:00Z`) + 30 * DAY).toISOString().slice(0, 10);
    expect(v.timers[0].dueAt.slice(0, 10)).toBe(due);
    expect(v.periods.map((p: { periodNo: number }) => p.periodNo)).toEqual([0, 1]);
    // Increment 188 (IVE-FC-73): "in foster care for 12 months or more?" from the placement, to today.
    expect(v.inherited.inCareTwelveMonths).toEqual({
      answer: false,
      since: s['removedOn'],
      asOf: chicago(new Date()),
    });
    const sync = await api()
      .post(`/api/v1/eligibility/determinations/${s['r1']}/periods`)
      .set(await as('ivespec'))
      .expect(201);
    expect(sync.body).toEqual({ added: 0 });
  });

  it('the redetermination needs its worksheet and the REFPP finding in the period; then it is eligible', async () => {
    let v = await run(s['r1']!);
    expect(v.outcome).toBe('incomplete');
    const court = v.components.find((c: { key: string }) => c.key === 'court-order');
    expect(court).toMatchObject({ result: 'missing' });
    v = await run(s['r1']!, { ...SUPPORTING, agencyResponsible: 'yes', lapse: 'no' });
    expect(v.outcome).toBe('incomplete');
    await order({ reasonableEffortsPermanency: true, bestInterest: true });
    v = await run(s['r1']!);
    expect(v.outcome).toBe('eligible-reimbursable');
    expect(v.ruleRefs).toContain('ive.redetermination-outcome@v1');
  });

  it('exit from care: the period ends on the exit date; the specialist records the end and it is ineligible', async () => {
    await api()
      .post(`/api/v1/casework/removals/${s['removal']}/transitions/request-exit`)
      .set(await as('caseworker'))
      .send({ exitAt: new Date().toISOString(), exitReason: 'reunification' })
      .expect(201);
    await approve('supervisor', 'casework.removal-exit');
    const r1 = (await determinations()).find((d) => d.periodNo === 1)!;
    expect(r1).toMatchObject({ status: 'in-progress', periodEnd: chicago(new Date()) });
    const v = await run(s['r1']!, {
      ...SUPPORTING,
      agencyResponsible: 'no',
      lostResponsibilityOn: chicago(new Date()),
      courtHearingType: 'other',
      lapse: 'yes',
      lapseType: 'permanent',
      lapseKind: 'custody-other-than-agency',
    });
    expect(v.outcome).toBe('ineligible');
    expect(v.outcomeBasis).toMatchObject({ rule: 'agency-responsible-fails' });
    // Increment 183: the lapse message names the code-table labels, not the raw codes.
    expect(JSON.stringify(v.components)).toContain('Permanent lapse: Custody other than agency');
    await sign(s['r1']!);
    const all = await determinations();
    expect(
      all
        .filter((d) => d.status === 'approved')
        .map((d) => d.periodNo)
        .sort(),
    ).toEqual([0, 1]);
    expect(all.find((d) => d.periodNo === 2)).toBeUndefined();
  });
});
