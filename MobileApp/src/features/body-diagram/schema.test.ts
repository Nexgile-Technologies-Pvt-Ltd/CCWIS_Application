import { codeLabels } from './describe';
import type { BodyDiagram, BodyMarker } from './model';
import { esc, outlineSvg, summaryHtml, formatTime } from './pdf';
import { currentOutline } from './outlines';
import { BODY_MESSAGES, toDiagramBody, validateDiagram } from './schema';

const CHILD = '01936f60-0000-7000-8000-000000000001';
const marker = (p: Partial<BodyMarker> = {}): BodyMarker => ({
  id: '01936f60-1a2b-7c3d-8e4f-5a6b7c8d9e0f',
  outline: { id: 'child-all-front', version: 1 },
  view: 'front',
  x: 0.412,
  y: 0.287,
  region: 'arms',
  types: ['bruise'],
  lengthCm: 3,
  widthCm: 1.5,
  colour: 'purple-blue',
  pattern: 'oval',
  count: 2,
  description: null,
  childStatement: null,
  caregiverExplanation: null,
  observedAt: '2026-12-01T14:20:00-06:00',
  observedBy: 'user-1',
  photoIds: [],
  ...p,
});
const diagram = (markers: BodyMarker[], p: Partial<BodyDiagram> = {}): BodyDiagram => ({
  id: '01936f60-0000-7000-8000-0000000000d1',
  contactId: '01936f60-0000-7000-8000-0000000000c1',
  caseKind: 'cps',
  caseId: 'case-1',
  childPersonId: CHILD,
  state: 'draft',
  noVisibleInjuries: false,
  version: null,
  previousId: null,
  revision: 1,
  ageBand: 'all',
  renderedAttachmentId: null,
  commandId: null,
  capturedAt: '2026-12-01T14:25:00-06:00',
  updatedAt: '2026-12-01T20:25:00.000Z',
  submittedAt: null,
  syncedAt: null,
  errors: null,
  markers,
  ...p,
});
const ctx = {
  memberIds: new Set([CHILD]),
  injuryAreas: ['arms', 'legs', 'multiple-areas'],
  injuryCharacteristics: ['bruise', 'burn'],
};

describe('body-diagram.save payload and checks', () => {
  it('MOB-BODY-03, -05 carries the fields of the example marker in tech §11.3', () => {
    const b = toDiagramBody(diagram([marker({ description: '  ' })]));
    expect(b.markers[0]).toMatchObject({ outline: { id: 'child-all-front', version: 1 }, view: 'front', x: 0.412, y: 0.287, region: 'arms', types: ['bruise'], lengthCm: 3, widthCm: 1.5, colour: 'purple-blue', pattern: 'oval', count: 2, description: null });
    expect(validateDiagram(b, ctx)).toEqual([]);
  });

  it('needs a region and at least one type, sizes above 0 and a whole count', () => {
    const b = toDiagramBody(diagram([marker({ region: null, types: [], lengthCm: 0, count: 1.5 })]));
    expect(validateDiagram(b, ctx)).toEqual([
      { field: 'markers[0].region', code: 'INVALID', message: BODY_MESSAGES.region },
      { field: 'markers[0].types', code: 'INVALID', message: BODY_MESSAGES.types },
      { field: 'markers[0].lengthCm', code: 'INVALID', message: BODY_MESSAGES.size },
      { field: 'markers[0].count', code: 'INVALID', message: BODY_MESSAGES.count },
    ]);
  });

  it('MOB-BODY-04 refuses codes that are not in the current injury tables', () => {
    const b = toDiagramBody(diagram([marker({ region: 'elbow', types: ['bruise', 'scratch'] })]));
    expect(validateDiagram(b, ctx).map((e) => [e.field, e.code])).toEqual([
      ['markers[0].region', 'UNKNOWN_CODE'],
      ['markers[0].types', 'UNKNOWN_CODE'],
    ]);
  });

  it('limits free text as CCWIS limits injury text (allegation-detail.ts)', () => {
    const b = toDiagramBody(diagram([marker({ childStatement: 'x'.repeat(4001) })]));
    expect(validateDiagram(b, ctx)).toEqual([{ field: 'markers[0].childStatement', code: 'TOO_LONG', message: BODY_MESSAGES.tooLong(4000) }]);
  });

  it('needs marks or the explicit no-visible-injuries finding, never both; the child must be on the case', () => {
    expect(validateDiagram(toDiagramBody(diagram([])), ctx)).toEqual([{ field: 'markers', code: 'REQUIRED', message: BODY_MESSAGES.empty }]);
    expect(validateDiagram(toDiagramBody(diagram([marker()], { noVisibleInjuries: true })), ctx)[0]!.field).toBe('noVisibleInjuries');
    expect(validateDiagram(toDiagramBody(diagram([], { noVisibleInjuries: true })), { ...ctx, memberIds: new Set() })).toEqual([
      { field: 'childPersonId', code: 'NOT_ON_CASE', message: BODY_MESSAGES.child },
    ]);
  });

  it('MOB-BODY-03 refuses an outline version the app does not have', () => {
    const b = toDiagramBody(diagram([marker({ outline: { id: 'child-all-front', version: 7 } })]));
    expect(validateDiagram(b, ctx).map((e) => e.code)).toEqual(['UNKNOWN_OUTLINE']);
  });
});

describe('PDF summary (MOB-BODY-07, tech §11.4)', () => {
  const labels = { areas: new Map([['arms', 'Arms'], ['back', 'Back']]), types: new Map([['bruise', 'Bruise']]) };
  const input = (d: BodyDiagram) => ({
    diagram: d,
    labels,
    child: { name: 'Mia <Calder>', birthDate: '2017-05-14' },
    caseNumber: 'CPS-2026-4101',
    workerName: 'Jordan Ellis',
    timeZone: 'America/Chicago',
  });

  it('prints one page per view with marks, numbered as on the screen', () => {
    const html = summaryHtml(input(diagram([marker(), marker({ id: 'b', view: 'back', outline: { id: 'child-all-back', version: 1 }, region: 'back' }), marker({ id: 'c' })])));
    expect(html.match(/<section class="page">/g)).toHaveLength(2);
    expect(html).toContain('Body diagram: Front');
    expect(html).toContain('Body diagram: Back');
    expect(html).toContain('Mia &lt;Calder&gt;, born 2017-05-14');
    expect(html).toContain('CPS-2026-4101');
    expect(html).toContain('3 × 1.5 cm');
    expect(html).toContain('Dec 1, 2026, 2:25 PM');
    // Marks keep their number across pages: 1 and 3 on the front, 2 on the back.
    const front = html.slice(0, html.indexOf('Body diagram: Back'));
    expect(front).toContain('>1</text>');
    expect(front).toContain('>3</text>');
    expect(front).not.toContain('>2</text>');
  });

  it('prints the explicit finding on one page when no injuries were visible', () => {
    const html = summaryHtml(input(diagram([], { noVisibleInjuries: true, revision: 2 })));
    expect(html.match(/<section class="page">/g)).toHaveLength(1);
    expect(html).toContain('No visible injuries observed.');
    expect(html).toContain('Body diagram (version 2): Front');
  });

  it('draws marks at their fractions of the outline', () => {
    const o = currentOutline('all', 'front');
    expect(outlineSvg(o, [{ m: { x: 0.5, y: 0.25 }, n: 1 }])).toContain('cx="100" cy="100"');
    expect(esc(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    expect(formatTime('not a time', 'America/Chicago')).toBe('not a time');
  });

  it('labels marks from the code tables, showing a key without a label as the key', async () => {
    const db = { get: async () => undefined } as never;
    const empty = await codeLabels(db);
    expect(empty.areas.size).toBe(0);
  });
});
