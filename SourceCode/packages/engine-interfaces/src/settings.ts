import type { SettingField } from './contract.js';

export interface SettingIssue {
  readonly field: string;
  readonly message: string;
}

/**
 * A secret is referenced by name only and resolved at runtime: `env:NAME` (an environment variable
 * of the worker) or `sm:path/name` (AWS Secrets Manager). The value is never in the configuration
 * or the database (CLAUDE.md "No secrets in the repository"; engineering-standard §6.7, §7.2).
 */
export const SECRET_REF = /^(env:[A-Z][A-Z0-9_]{2,63}|sm:[A-Za-z0-9/_+=.@-]{3,256})$/;
export const isSecretRef = (value: unknown): value is string =>
  typeof value === 'string' && SECRET_REF.test(value);

/** A named endpoint: resolved from the deployment at runtime (a folder, a URL), never a URL in config. */
export const ENDPOINT_NAME = /^[a-z][a-z0-9-]{1,40}$/;

function issueFor(field: SettingField, value: unknown): string | null {
  switch (field.type) {
    case 'boolean':
      return typeof value === 'boolean' ? null : 'Choose yes or no.';
    case 'integer': {
      if (typeof value !== 'number' || !Number.isInteger(value)) return 'Enter a whole number.';
      if (field.min !== undefined && value < field.min) return `At least ${field.min}.`;
      if (field.max !== undefined && value > field.max) return `At most ${field.max}.`;
      return null;
    }
    case 'secret-ref':
      return isSecretRef(value)
        ? null
        : 'Enter the name of a secret (env:NAME or sm:path), never the secret itself.';
    case 'text': {
      if (typeof value !== 'string') return 'Enter text.';
      if (field.max !== undefined && value.length > field.max) return `At most ${field.max} characters.`;
      // why: the pattern is product data from the adapter catalogue, not user input.
      // eslint-disable-next-line security/detect-non-literal-regexp
      if (field.pattern && !new RegExp(field.pattern).test(value)) return 'Not in the expected format.';
      return null;
    }
  }
}

/** Checks an agency's settings against the adapter's settings schema; undeclared keys are refused. */
export function validateSettings(
  fields: readonly SettingField[],
  values: Readonly<Record<string, unknown>>,
): SettingIssue[] {
  const issues: SettingIssue[] = [];
  const known = new Set(fields.map((f) => f.key));
  for (const key of Object.keys(values))
    if (!known.has(key)) issues.push({ field: key, message: 'This adapter has no such setting.' });
  for (const field of fields) {
    const value = values[field.key];
    if (value === undefined || value === null || value === '') {
      if (field.required) issues.push({ field: field.key, message: `${field.label} is required.` });
      continue;
    }
    const problem = issueFor(field, value);
    if (problem) issues.push({ field: field.key, message: problem });
  }
  return issues;
}

/** The secret references among the settings (the runtime resolves these names, nothing else). */
export const secretRefsOf = (
  fields: readonly SettingField[],
  values: Readonly<Record<string, unknown>>,
): Record<string, string> =>
  Object.fromEntries(
    fields
      .filter((f) => f.type === 'secret-ref' && isSecretRef(values[f.key]))
      .map((f) => [f.key, values[f.key] as string]),
  );
