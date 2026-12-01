import type { FieldDefinition, FormDefinition, SectionDefinition } from './types.js';

/** Increment 203: the key of a repeating section's person picker (default `person`). */
export function personKey(section: SectionDefinition): string {
  return section.repeat?.personKey ?? 'person';
}

/**
 * Increment 203 (A-15): a repeating section read as a grid — a person picker column (required, the
 * response's subject, its options the host's `persons` list) and then the section's fields — so a
 * per-person section validates, summarises and lists its subjects exactly as a grid does.
 */
export function repeatGrid(section: SectionDefinition): FieldDefinition {
  const repeat = section.repeat;
  if (!repeat) throw new Error(`Section ${section.key} does not repeat`);
  const min = repeat.minRows ?? (section.required ? 1 : 0);
  return {
    key: section.key,
    label: section.label,
    type: 'grid',
    minRows: min,
    addLabel: repeat.addLabel,
    ...(repeat.prefillRows ? { prefillRows: repeat.prefillRows } : {}),
    // Increment 212: no entry is needed while one of these checkboxes of the form is ticked.
    ...(section.requiredUnless ? { requiredUnless: section.requiredUnless } : {}),
    requiredMessage: `${section.label} needs at least ${min} ${repeat.personLabel.toLowerCase()}`,
    columns: [
      {
        key: personKey(section),
        label: repeat.personLabel,
        type: 'select',
        optionsFrom: repeat.persons,
        required: true,
        subject: true,
      },
      ...section.fields,
    ],
  };
}

/** The fields a section answers: its own, or (a repeating section) the one grid of its entries. */
export function sectionFields(section: SectionDefinition): readonly FieldDefinition[] {
  return section.repeat ? [repeatGrid(section)] : section.fields;
}

/** Every answerable field of the form, in order; a repeating section counts as one grid field. */
export function formFields(def: FormDefinition): FieldDefinition[] {
  return def.sections.flatMap((s) => sectionFields(s));
}
