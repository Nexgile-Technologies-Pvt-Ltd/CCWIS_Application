import type { Sql } from '@/core/db/driver';
import * as brief from '@/core/db/repos/briefcase';
import { areaLabel, codeLabels, sizeText, typeLabels, type CodeLabels } from './describe';
import { VIEW_LABELS, type BodyDiagram, type BodyMarker } from './model';
import { currentOutline, getOutline, type Outline } from './outlines';

/**
 * The diagram's PDF summary (MOB-BODY-07; tech §11.4): one page per view that has marks, with the
 * outline, numbered marks, the mark table, child, case, worker and time. A diagram with no visible
 * injuries is one page stating the finding. The HTML is printed with expo-print on the device; the
 * structured data in CCWIS stays the record of truth.
 */
export interface SummaryInput {
  diagram: BodyDiagram;
  labels: CodeLabels;
  child: { name: string; birthDate: string | null };
  caseNumber: string;
  workerName: string;
  timeZone: string;
  /** Who observed each mark: user id → display name. */
  observers?: ReadonlyMap<string, string>;
}

/** US Letter at 72 points per inch, expo-print's default page (Docs: expo-print FilePrintOptions). */
export const PAGE = { width: 612, height: 792 } as const;

const MARK_RADIUS = 7;

export function summaryHtml(input: SummaryInput): string {
  const { diagram: d } = input;
  const groups = new Map<string, { outline: Outline; marks: { m: BodyMarker; n: number }[] }>();
  d.markers.forEach((m, i) => {
    const outline = getOutline(m.outline);
    if (!outline) return;
    const key = `${outline.id}@${outline.version}`;
    const g = groups.get(key) ?? { outline, marks: [] };
    g.marks.push({ m, n: i + 1 });
    groups.set(key, g);
  });
  const pages = groups.size
    ? [...groups.values()].map((g) => page(input, g.outline, g.marks))
    : [page(input, currentOutline(d.ageBand, 'front'), [])];
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${pages.join('')}</body></html>`;
}

function page(input: SummaryInput, outline: Outline, marks: { m: BodyMarker; n: number }[]): string {
  const { diagram: d, labels } = input;
  const finding = d.noVisibleInjuries
    ? '<p class="finding">No visible injuries observed.</p>'
    : marks.length
      ? table(marks, labels, input)
      : '<p class="finding">No marks recorded.</p>';
  return `<section class="page">
<header>
  <h1>Body diagram${d.revision > 1 ? ` (version ${d.revision})` : ''}: ${esc(VIEW_LABELS[outline.view])}</h1>
  <dl>
    <dt>Child</dt><dd>${esc(input.child.name)}${input.child.birthDate ? `, born ${esc(input.child.birthDate)}` : ''}</dd>
    <dt>Case</dt><dd>${esc(input.caseNumber)}</dd>
    <dt>Worker</dt><dd>${esc(input.workerName)}</dd>
    <dt>Recorded</dt><dd>${esc(formatTime(d.capturedAt, input.timeZone))}</dd>
  </dl>
</header>
<div class="body">
  <div class="figure">${outlineSvg(outline, marks)}</div>
  <div class="marks">${finding}</div>
</div>
<footer>Outline ${esc(outline.id)} version ${outline.version}. Marks are placed as fractions of the outline. Restricted: injury record.</footer>
</section>`;
}

/** The outline with numbered marks, as SVG; the same shapes the screen draws. */
export function outlineSvg(outline: Outline, marks: readonly { m: Pick<BodyMarker, 'x' | 'y'>; n: number }[]): string {
  const shapes = outline.shapes
    .map((s) => {
      const style =
        s.kind === 'body'
          ? 'fill="#ffffff" stroke="#1b1b1b" stroke-width="1.2"'
          : s.kind === 'zone'
            ? 'fill="none" stroke="#565c65" stroke-width="0.8" stroke-dasharray="3 2"'
            : 'fill="none" stroke="#a9aeb1" stroke-width="0.8"';
      return `<path d="${s.d}" ${style}/>`;
    })
    .join('');
  const labels = outline.labels
    .map((l) => `<text x="${l.x}" y="${l.y}" font-size="${l.size}" text-anchor="middle" fill="#565c65">${esc(l.text)}</text>`)
    .join('');
  const dots = marks
    .map(({ m, n }) => {
      const x = round(m.x * outline.width);
      const y = round(m.y * outline.height);
      return `<g><circle cx="${x}" cy="${y}" r="${MARK_RADIUS}" fill="#1a4480" stroke="#ffffff" stroke-width="1"/><text x="${x}" y="${y + 3}" font-size="8" font-weight="700" text-anchor="middle" fill="#ffffff">${n}</text></g>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${outline.width} ${outline.height}" width="${outline.width}" height="${outline.height}" font-family="Helvetica, Arial, sans-serif">${shapes}${labels}${dots}</svg>`;
}

function table(marks: { m: BodyMarker; n: number }[], labels: CodeLabels, input: SummaryInput): string {
  const rows = marks
    .map(({ m, n }) => {
      const cell = (v: string | null) => (v ? esc(v) : '<span class="none">–</span>');
      const observer = input.observers?.get(m.observedBy) ?? input.workerName;
      return `<tr>
<td class="n">${n}</td>
<td><strong>${esc(areaLabel(labels, m.region))}</strong><br>${esc(typeLabels(labels, m.types))}</td>
<td>${cell(sizeText(m))}</td>
<td>${cell(m.colour)}</td>
<td>${cell(m.pattern)}</td>
<td>${m.count ?? '<span class="none">–</span>'}</td>
<td>${m.photoIds.length}</td>
</tr>${
        m.description || m.childStatement || m.caregiverExplanation
          ? `<tr class="notes"><td></td><td colspan="6">${[
              m.description ? `<strong>Seen:</strong> ${esc(m.description)}` : '',
              m.childStatement ? `<strong>Child said:</strong> “${esc(m.childStatement)}”` : '',
              m.caregiverExplanation ? `<strong>Caregiver’s explanation:</strong> ${esc(m.caregiverExplanation)}` : '',
            ]
              .filter(Boolean)
              .join('<br>')}</td></tr>`
          : ''
      }<tr class="meta"><td></td><td colspan="6">Observed ${esc(formatTime(m.observedAt, input.timeZone))} by ${esc(observer)}</td></tr>`;
    })
    .join('');
  return `<table><thead><tr><th>No.</th><th>Area and type</th><th>Size</th><th>Colour</th><th>Shape or pattern</th><th>Count</th><th>Photos</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** Gathers what the summary shows from the device's store. */
export async function summaryInputFor(
  db: Sql,
  d: BodyDiagram,
  opts: { workerName: string; timeZone: string; observers?: ReadonlyMap<string, string> },
): Promise<SummaryInput> {
  const c = await brief.getCase(db, d.caseKind, d.caseId);
  const p = c?.data.people.find((x) => x.personId === d.childPersonId)?.person ?? null;
  return {
    diagram: d,
    labels: await codeLabels(db),
    child: { name: p ? `${p.givenName} ${p.familyName}` : 'Unknown person', birthDate: p?.birthDate ?? null },
    caseNumber: c?.data.caseNumber ?? '',
    workerName: opts.workerName,
    timeZone: opts.timeZone,
    ...(opts.observers ? { observers: opts.observers } : {}),
  };
}

/** "Dec 3, 2026, 8:20 AM" in the agency's time zone. */
export function formatTime(iso: string, timeZone: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Intl.DateTimeFormat('en-US', { timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ms));
}

export function esc(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}

const CSS = `
@page { size: letter; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Helvetica, Arial, sans-serif; color: #1b1b1b; font-size: 9pt; }
.page { width: ${PAGE.width}px; height: ${PAGE.height}px; padding: 28px 30px; page-break-after: always; display: flex; flex-direction: column; }
.page:last-child { page-break-after: auto; }
h1 { font-size: 14pt; margin: 0 0 6px; }
dl { display: grid; grid-template-columns: auto 1fr auto 1fr; gap: 2px 8px; margin: 0 0 10px; }
dt { font-weight: 700; }
dd { margin: 0; }
.body { display: flex; gap: 14px; flex: 1; min-height: 0; }
.figure { flex: 0 0 210px; }
.figure svg { width: 210px; height: auto; }
.marks { flex: 1; min-width: 0; }
table { width: 100%; border-collapse: collapse; }
th { text-align: left; border-bottom: 1px solid #565c65; padding: 2px 3px; font-size: 8pt; }
td { vertical-align: top; padding: 3px; border-bottom: 1px solid #dfe1e2; }
tr.notes td, tr.meta td { border-bottom: none; padding-top: 0; }
tr.meta td { color: #565c65; font-size: 7.5pt; border-bottom: 1px solid #dfe1e2; }
td.n { font-weight: 700; width: 20px; }
.none { color: #a9aeb1; }
.finding { font-size: 12pt; font-weight: 700; }
footer { font-size: 7pt; color: #565c65; border-top: 1px solid #dfe1e2; padding-top: 4px; }
`;
