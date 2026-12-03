import type { Sql } from '@/core/db/driver';
import * as brief from '@/core/db/repos/briefcase';
import { VIEW_LABELS, type BodyDiagram, type BodyMarker } from './model';

/**
 * Every marker as text (MOB-BODY-11): the list under the outline, the screen-reader label of each
 * marker and the PDF table use these words. Labels come from the downloaded code tables
 * (MOB-BODY-04); a key with no label shows as the key.
 */
export interface CodeLabels {
  areas: ReadonlyMap<string, string>;
  types: ReadonlyMap<string, string>;
}

export async function codeLabels(db: Sql): Promise<CodeLabels> {
  const map = async (key: string) => new Map((await brief.getRefData(db, key))?.values.map((v) => [v.key, v.label] as const) ?? []);
  return { areas: await map('injury-area'), types: await map('injury-characteristic') };
}

export function areaLabel(labels: CodeLabels, key: string | null): string {
  if (!key) return 'Area not chosen';
  return labels.areas.get(key) ?? key;
}

export function typeLabels(labels: CodeLabels, keys: readonly string[]): string {
  if (!keys.length) return 'Type not chosen';
  return keys.map((k) => labels.types.get(k) ?? k).join(', ');
}

/** "3 × 1.5 cm", "3 cm long", or null. */
export function sizeText(m: Pick<BodyMarker, 'lengthCm' | 'widthCm'>): string | null {
  const n = (v: number) => String(Math.round(v * 10) / 10);
  if (m.lengthCm !== null && m.widthCm !== null) return `${n(m.lengthCm)} × ${n(m.widthCm)} cm`;
  if (m.lengthCm !== null) return `${n(m.lengthCm)} cm long`;
  if (m.widthCm !== null) return `${n(m.widthCm)} cm wide`;
  return null;
}

/** One line per marker for the list: "1. Arms (Front): Bruise, 3 × 1.5 cm". */
export function markerTitle(m: BodyMarker, index: number, labels: CodeLabels): string {
  const size = sizeText(m);
  return `${index + 1}. ${areaLabel(labels, m.region)} (${VIEW_LABELS[m.view]}): ${typeLabels(labels, m.types)}${size ? `, ${size}` : ''}`;
}

/** The full spoken description of a marker, for its screen-reader label and the text list. */
export function markerDescription(m: BodyMarker, index: number, labels: CodeLabels): string {
  const parts = [`Mark ${index + 1}`, `${areaLabel(labels, m.region)}, ${VIEW_LABELS[m.view].toLowerCase()} view`, typeLabels(labels, m.types)];
  const size = sizeText(m);
  if (size) parts.push(size.replace('×', 'by'));
  if (m.colour) parts.push(`colour ${m.colour}`);
  if (m.pattern) parts.push(`shape or pattern ${m.pattern}`);
  if (m.count !== null) parts.push(`count ${m.count}`);
  if (m.description) parts.push(`seen: ${m.description}`);
  if (m.childStatement) parts.push(`child said: ${m.childStatement}`);
  if (m.caregiverExplanation) parts.push(`caregiver's explanation: ${m.caregiverExplanation}`);
  parts.push(m.photoIds.length === 1 ? '1 photo' : `${m.photoIds.length} photos`);
  return `${parts.map((p) => p.replace(/[.\s]+$/, '')).join('. ')}.`;
}

/** The diagram as text, for the screen's text alternative. */
export function describeDiagram(d: Pick<BodyDiagram, 'noVisibleInjuries' | 'markers'>, labels: CodeLabels): string[] {
  if (d.noVisibleInjuries) return ['No visible injuries observed.'];
  if (!d.markers.length) return ['No marks yet.'];
  return d.markers.map((m, i) => markerDescription(m, i, labels));
}
