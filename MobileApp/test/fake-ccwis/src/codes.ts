import type { ReferenceTable } from '../../../src/core/api/types';
import { evaluate } from '../../../src/core/shared';
// The real CCWIS defaults (API contract §12). Read only; never changed from here.
import {
  CONTACT_CODE_TABLES,
  CONTACT_NOTE_SETTINGS,
  CONTACT_REQUIRED_FIELDS,
  CPS_CONTACT_PURPOSES,
} from '../../../../SourceCode/packages/model/src/defaults/contacts';
import { CPS_IR_CODE_TABLES } from '../../../../SourceCode/packages/model/src/defaults/cps-ir.code-tables';
import { CPS_FINDINGS_CJAMS_CODE_TABLES } from '../../../../SourceCode/packages/model/src/defaults/cps-findings-cjams';
import { RFS_CODE_TABLES } from '../../../../SourceCode/packages/model/src/defaults/rfs.code-tables';
import { ESIGN_CODE_TABLES } from '../../../../SourceCode/packages/model/src/defaults/esign';
import { CONTACT_NOTE_FIELDS } from '../../../src/core/domain/contact-note-rules';

/** Code tables the app uses, with the values CCWIS ships. */
export const REFERENCE_KEYS = [
  'contact-type',
  'contact-purpose',
  'contact-location',
  'contact-direction',
  'contact-source',
  'person-role',
  'case-member-role',
  'document-category',
  'participant-role',
  'relationship-type',
  'maltreatment-type',
  'injury-area',
  'injury-characteristic',
] as const;

export function defaultReferenceData(): ReferenceTable[] {
  const all = [...CONTACT_CODE_TABLES, ...CPS_IR_CODE_TABLES, ...CPS_FINDINGS_CJAMS_CODE_TABLES, ...RFS_CODE_TABLES, ...ESIGN_CODE_TABLES];
  const out: ReferenceTable[] = [];
  for (const key of REFERENCE_KEYS) {
    const t = all.find((x) => x.key === key);
    if (!t) continue;
    out.push({ key, version: 1, values: t.values.map((v) => ({ key: v.key, label: v.label })) });
  }
  return out;
}

/** `contacts.required-fields`, worked out the way CCWIS's assertContactRequired does. */
export function requiredContactFields(): string[] {
  return CONTACT_NOTE_FIELDS.filter(
    (field) => evaluate(CONTACT_REQUIRED_FIELDS, { field }).outputs[0]?.['required'] === true,
  );
}

/** `contacts.settings`: autosave seconds and page size. */
export function contactNoteSettings(): { autosaveSeconds: number; pageSize: number } {
  const value = (setting: string) => Number(evaluate(CONTACT_NOTE_SETTINGS, { setting }).outputs[0]?.['value'] ?? 0);
  return { autosaveSeconds: value('autosave-seconds'), pageSize: value('page-size') };
}

/** Purposes a case offers: every purpose on a service case; CPS hides the service-case-only ones. */
export function contactPurposesFor(kind: 'cps' | 'service', purposes: readonly string[]): string[] {
  if (kind === 'service') return [...purposes];
  return purposes.filter((purpose) => evaluate(CPS_CONTACT_PURPOSES, { purpose }).outputs[0]?.['offered'] !== false);
}
