import type { FieldDefinition } from '@ccwis/engine-forms';
import { type IconName, isIconName } from './icon-names';

/**
 * 2026-11-06 (record mockup approved by the product owner): the form renderer lays fields out in
 * two columns at wide widths (each at least 18rem), in their order, and these field types always span both:
 * long text, grids, guidance, checklists, signatures, rating scales and decisions. A field with
 * `width: 'full'` (or an indented sub-item) spans both too. Narrow forms are one column.
 */
const FULL_TYPES: ReadonlySet<string> = new Set([
  'textarea',
  'grid',
  'guidance',
  'checklist',
  'signature',
  'rating',
  'decision',
]);

/** Whether a field spans both columns of the form. */
export function fullWidth(field: FieldDefinition): boolean {
  return field.width === 'full' || !!field.indent || FULL_TYPES.has(field.type);
}

/**
 * PO 2026-11-11 (context mockup, add and edit pages too): every form section is a card with an icon.
 * A section's own icon wins; otherwise one from the words of its name, else a generic one.
 */
const SECTION_ICONS: readonly (readonly [RegExp, IconName])[] = [
  [
    /\b(child|youth|person|people|parent|caregiver|family|household|member|client|identity|demograph)/i,
    'person',
  ],
  [/\b(date|time|schedule|period|calendar|visit)/i, 'event'],
  [/\b(address|location|place|residence|home)/i, 'location_on'],
  [/\b(contact|phone|email)/i, 'phone'],
  [/\b(health|medical|medication|hospital|diagnos|mental|substance)/i, 'medical_services'],
  [/\b(school|education|grade)/i, 'school'],
  [/\b(court|legal|custody|hearing|petition|icwa|tribe|law)/i, 'account_balance'],
  [/\b(safety|risk|danger|threat|harm|abuse|neglect|maltreat)/i, 'security'],
  [/\b(payment|cost|income|money|financ|fund|rate|resource|benefit)/i, 'attach_money'],
  [/\b(document|attachment|upload|file|signature)/i, 'file_present'],
  [/\b(approval|decision|review|supervisor|sign-?off|recommend)/i, 'verified'],
  [/\b(service|plan|goal|need|strength|action)/i, 'flag'],
  [/\b(note|comment|narrative|summary|description|reason)/i, 'comment'],
];
export function sectionIcon(section: { readonly label: string; readonly icon?: string }): IconName {
  if (isIconName(section.icon)) return section.icon;
  return SECTION_ICONS.find(([re]) => re.test(section.label))?.[1] ?? 'topic';
}
