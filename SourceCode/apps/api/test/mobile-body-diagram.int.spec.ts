import { createHash } from 'node:crypto';
import { uuidv7 } from '@ccwis/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mobileWorld, type MobileTenant } from './mobile-flow.js';
import { tenantQuery } from './support.js';

/**
 * The CCWIS Field mobile app's API, part 5: child body diagrams (technical documentation §11, §10
 * C8; MOB-BODY). `body-diagram.save` on a contact note: the restricted injury category, the case's
 * work rule, the note and the child on the case, current injury codes, one correction per diagram;
 * injury photos as documents in the injury-media category naming their marker. No product role holds
 * the category (decision D12), so the test grants it to the caseworker's role.
 * Real PostgreSQL with RLS; synthetic data only.
 */
const url = process.env['DATABASE_URL'];
const s3 = process.env['S3_ENDPOINT'];
if (!url && process.env['CI']) throw new Error('DATABASE_URL must be set in CI');

const INJURY = 'documents.category-injury-media.access';

describe.skipIf(!url)('Mobile API (CCWIS Field mobile app), part 5: child body diagrams', () => {
  const w = mobileWorld();
  const { s, commands, envelope, briefcase, api, as } = w;
  let t: MobileTenant;
  const codes: Record<string, string> = {};
  const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
    tenantQuery<T>(t.pool, t.agencyId, text, params);
  const setInjuryGrant = (level: 'use' | 'none') =>
    sql(
      `update authz.role_permission set level = $1
        where permission_key = $2 and role_id = (select id from authz.role where key = 'caseworker')`,
      [level, INJURY],
    );
  const marker = (over: Record<string, unknown> = {}) => ({
    id: uuidv7(),
    outline: { id: 'child-6-12-front', version: 1 },
    view: 'front',
    x: 0.412,
    y: 0.287,
    region: codes['area'],
    types: [codes['kind']],
    lengthCm: 3,
    widthCm: 1.5,
    colour: 'purple-blue',
    pattern: 'oval',
    count: 2,
    description: 'SYN: synthetic marker description.',
    childStatement: 'SYN: synthetic statement.',
    caregiverExplanation: null,
    observedAt: new Date().toISOString(),
    observedBy: t.users['caseworker']!.id,
    photoIds: [],
    ...over,
  });
  const diagram = (over: Record<string, unknown> = {}) => ({
    id: uuidv7(),
    contactId: s['note'],
    childPersonId: s['child'],
    previousId: null,
    noVisibleInjuries: false,
    capturedAt: new Date().toISOString(),
    markers: [marker()],
    ...over,
  });
  const save = (d: { id: unknown }, extra: Record<string, unknown> = {}) =>
    envelope('body-diagram.save', d, { recordId: d.id, ...extra });

  beforeAll(async () => {
    t = await w.start();
    await w.register();
    const [note] = await commands([envelope('contact.record', w.cpsNote())]);
    s['note'] = String(note!.record!['id']);
    const tables = (await briefcase()).referenceData as { key: string; values: { key: string }[] }[];
    codes['area'] = tables.find((x) => x.key === 'injury-area')!.values[0]!.key;
    codes['kind'] = tables.find((x) => x.key === 'injury-characteristic')!.values[0]!.key;
    const [role] = await sql<{ id: string }>(`select id from authz.role where key = 'caseworker'`);
    await sql(
      `insert into authz.role_permission (id, agency_id, role_id, permission_key, level, created_by, updated_by)
       values ($1, $2, $3, $4, 'use', $5, $5)`,
      [uuidv7(), t.agencyId, role!.id, INJURY, t.users['caseworker']!.id],
    );
  });

  afterAll(async () => {
    await w.close();
  });

  it('saves the diagram and its markers on the note; the codes, the note and the child are checked', async () => {
    const d = diagram();
    const cmd = save(d);
    const [r] = await commands([cmd]);
    expect(r, JSON.stringify(r)).toMatchObject({ result: 'applied', record: { id: d.id, version: 0 } });
    const rows = await sql<{ region: string; types: string[]; case_kind: string; device_id: string }>(
      `select m.region, m.types, d.case_kind, d.device_id from mobile.body_marker m
         join mobile.body_diagram d on d.id = m.diagram_id where d.id = $1`,
      [d.id],
    );
    expect(rows).toEqual([
      { region: codes['area'], types: [codes['kind']], case_kind: 'cps', device_id: w.device },
    ]);
    // The audit entry names the diagram, never what was seen.
    const [audit] = await sql<{ after: Record<string, unknown>; command_id: string }>(
      `select after, command_id from audit.audit_event where action = 'mobile.body-diagram-saved'`,
    );
    expect(audit!.command_id).toBe(cmd.commandId);
    expect(Object.keys(audit!.after).sort()).toEqual([
      'contactId',
      'diagramId',
      'markers',
      'noVisibleInjuries',
      'previousId',
    ]);

    const refused = async (body: object, extra: Record<string, unknown> = {}) =>
      (await commands([save(body as { id: unknown }, extra)]))[0];
    expect(await refused({ ...d })).toMatchObject({
      result: 'rejected',
      error: { code: 'VALIDATION_FAILED' },
    });
    expect(await refused(diagram({ markers: [marker({ region: 'not-a-region' })] }))).toMatchObject({
      result: 'rejected',
      error: { details: [{ field: 'markers[0].region', code: 'UNKNOWN_CODE' }] },
    });
    expect(await refused(diagram({ noVisibleInjuries: true }))).toMatchObject({
      error: { details: [{ code: 'CONFLICTING' }] },
    });
    expect(await refused(diagram({ markers: [] }))).toMatchObject({
      error: { details: [{ code: 'REQUIRED' }] },
    });
    expect(await refused(diagram({ noVisibleInjuries: true, markers: [] }))).toMatchObject({
      result: 'applied',
    });
    expect(await refused(diagram({ childPersonId: uuidv7() }))).toMatchObject({
      result: 'rejected',
      error: { details: [{ code: 'NOT_ON_CASE' }] },
    });
    expect(await refused(diagram({ contactId: uuidv7() }))).toMatchObject({ result: 'not-found' });
    const other = diagram();
    expect(await refused(other, { recordId: uuidv7() })).toMatchObject({ result: 'rejected' });
    s['diagram'] = d.id;
  });

  it('a correction replaces a diagram once; the earlier version is kept', async () => {
    const fix = diagram({ previousId: s['diagram'] });
    const [r] = await commands([save(fix)]);
    expect(r, JSON.stringify(r)).toMatchObject({ result: 'applied', record: { id: fix.id } });
    const [again] = await commands([save(diagram({ previousId: s['diagram'] }))]);
    expect(again).toMatchObject({ result: 'conflict', error: { details: [{ code: 'STALE_VERSION' }] } });
    const [missing] = await commands([save(diagram({ previousId: uuidv7() }))]);
    expect(missing).toMatchObject({ result: 'not-found' });
    const kept = await sql<{ id: string }>(`select id from mobile.body_diagram where id = any($1::uuid[])`, [
      [s['diagram'], fix.id],
    ]);
    expect(kept).toHaveLength(2);
  });

  it('MOB-BODY-12: the web viewer reads the diagrams and markers; the category is needed; each read is audited', async () => {
    const url = `/api/v1/mobile/body-diagrams?caseKind=cps&caseId=${s['investigation']}`;
    const res = await api()
      .get(url)
      .set(await as('caseworker'))
      .expect(200);
    type Seen = {
      id: string;
      previousId: string | null;
      replacedBy: string | null;
      markers: { region: string }[];
    };
    const diagrams = res.body.diagrams as Seen[];
    const first = diagrams.find((d) => d.id === s['diagram'])!;
    expect(first.markers).toEqual([
      expect.objectContaining({
        region: codes['area'],
        outline: { id: 'child-6-12-front', version: 1 },
        x: 0.412,
      }),
    ]);
    // The correction is listed too, and each names the other.
    expect(diagrams.find((d) => d.id === first.replacedBy)).toMatchObject({ previousId: s['diagram'] });
    const viewed = await sql<{ n: number }>(
      `select count(*)::int as n from audit.audit_event where action = 'mobile.body-diagram-viewed' and entity_id = $1`,
      [s['diagram']],
    );
    expect(viewed[0]!.n).toBe(1);
    await setInjuryGrant('none');
    try {
      await api()
        .get(url)
        .set(await as('caseworker'))
        .expect(403);
    } finally {
      await setInjuryGrant('use');
    }
  });

  it.skipIf(!s3)('an injury photo is a document in the injury-media category naming its marker', async () => {
    const bytes = Buffer.from('SYN synthetic injury photo bytes');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const [markerRow] = await sql<{ id: string }>(`select id from mobile.body_marker where diagram_id = $1`, [
      s['diagram'],
    ]);
    const attach = envelope('file.attach', {
      subjectType: 'investigation.contact',
      subjectId: s['note'],
      category: 'injury-media',
      title: 'SYN injury photo',
      fileName: 'syn-injury.jpg',
      contentType: 'image/jpeg',
      sizeBytes: bytes.length,
      sha256,
      indexFields: { 'marker-id': markerRow!.id },
    });
    const [a] = await commands([attach]);
    expect(a, JSON.stringify(a)).toMatchObject({
      result: 'applied',
      record: { documentId: attach.recordId },
    });
    const [unknownField] = await commands([
      envelope('file.attach', { ...attach.payload, indexFields: { 'not-a-field': 'x' } }),
    ]);
    expect(unknownField).toMatchObject({ result: 'rejected' });
  });

  it('without the injury category a diagram is refused, not queued as lost access', async () => {
    await setInjuryGrant('none');
    try {
      const cmd = save(diagram());
      const [r] = await commands([cmd]);
      expect(r).toMatchObject({ result: 'forbidden', error: { code: 'FORBIDDEN' } });
      expect(r!.reason).toBeUndefined();
      const queued = await sql<{ n: number }>(
        'select count(*)::int as n from mobile.sync_exception where command_id = $1',
        [cmd.commandId],
      );
      expect(queued[0]!.n).toBe(0);
    } finally {
      await setInjuryGrant('use');
    }
  });
});
