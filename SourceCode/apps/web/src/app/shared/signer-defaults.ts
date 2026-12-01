import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';

/**
 * Increment 146 (CJAMS SAFE-C section VII, video v1 @48m10s): a form's signature grid starts with
 * one row for the head of household — Name, and Title = her case role. Null when the form has no
 * signature grid or the household has no head recorded.
 */
export function signerDefaults(
  form: FormDefinition | null,
  head: { readonly name: string; readonly role: string | null } | null,
): FormResponse | null {
  const grid = form?.sections
    .flatMap((s) => s.fields)
    .find((f) => f.type === 'grid' && !!f.addLabel && !!f.columns?.some((c) => c.type === 'signature'));
  if (!grid || !head) return null;
  return { [grid.key]: [{ name: head.name, title: head.role }] };
}
