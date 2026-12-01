import type { InboundContract, InboundField } from './contract.js';

export interface InboundIssue {
  readonly field: string;
  readonly message: string;
}

export type InboundResult =
  | { readonly ok: true; readonly value: Readonly<Record<string, string>> }
  | { readonly ok: false; readonly issues: readonly InboundIssue[] };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function check(field: InboundField, value: unknown): string | null {
  if (typeof value !== 'string') return 'Must be text.';
  if (field.max !== undefined && value.length > field.max) return `At most ${field.max} characters.`;
  switch (field.type) {
    case 'date':
      return DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ? null : 'Not a date.';
    case 'uuid':
      return UUID.test(value) ? null : 'Not an id.';
    case 'code':
      return field.options?.includes(value) ? null : `One of: ${(field.options ?? []).join(', ')}.`;
    case 'text':
      return value.trim().length > 0 ? null : 'Must not be blank.';
  }
}

/**
 * Validates an inbound message body against the adapter's contract (increment 166). Strict: a
 * field the contract does not declare is refused, so nothing unplanned reaches the staging table.
 */
export function validateInbound(contract: InboundContract, body: unknown): InboundResult {
  if (body === null || typeof body !== 'object' || Array.isArray(body))
    return { ok: false, issues: [{ field: 'body', message: 'The message must be an object.' }] };
  const input = body as Record<string, unknown>;
  const issues: InboundIssue[] = [];
  const declared = new Set(contract.fields.map((f) => f.key));
  for (const key of Object.keys(input))
    if (!declared.has(key)) issues.push({ field: key, message: 'Not part of this message.' });
  const value: Record<string, string> = {};
  for (const field of contract.fields) {
    const raw = input[field.key];
    if (raw === undefined || raw === null || raw === '') {
      if (field.required) issues.push({ field: field.key, message: 'Required.' });
      continue;
    }
    const problem = check(field, raw);
    if (problem) issues.push({ field: field.key, message: problem });
    else value[field.key] = raw as string;
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value };
}
