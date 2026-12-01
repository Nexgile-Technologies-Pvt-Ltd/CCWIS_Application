import type { AdapterDefinition, AdapterMapping } from './contract.js';

export interface MappingIssue {
  readonly field: string;
  readonly message: string;
}

export type MappingResult =
  | {
      readonly ok: true;
      readonly fields: Readonly<Record<string, unknown>>;
      readonly fileName: string | null;
    }
  | { readonly ok: false; readonly issues: readonly MappingIssue[] };

/** The value at a dot path (`run.id`) of a plain object; undefined when absent. */
export function valueAt(source: unknown, path: string): unknown {
  let current: unknown = source;
  for (const part of path.split('.')) {
    if (current === null || typeof current !== 'object' || Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/** A file name safe for any folder: letters, digits, dot, dash and underscore only. */
export const safeFileName = (name: string): string =>
  name
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/^\.+/, '_')
    .slice(0, 120);

/**
 * Applies a mapping version to a source (the event payload). Only declared fields are copied, so
 * nothing else in the source reaches the partner; a required field that is missing fails the map.
 */
export function applyMapping(mapping: AdapterMapping, source: unknown): MappingResult {
  const fields: Record<string, unknown> = {};
  const issues: MappingIssue[] = [];
  for (const f of mapping.fields) {
    const value = valueAt(source, f.from);
    if (value === undefined || value === null) {
      if (f.required) issues.push({ field: f.to, message: `The source has no ${f.from}.` });
      continue;
    }
    fields[f.to] = value;
  }
  if (issues.length > 0) return { ok: false, issues };
  const fileName = mapping.fileName
    ? safeFileName(
        mapping.fileName.replace(/\{([A-Za-z0-9_]+)\}/g, (_m, k: string) => String(fields[k] ?? '')),
      )
    : null;
  return { ok: true, fields, fileName };
}

/** The mapping version a configuration pinned, or undefined when the adapter has no such version. */
export const mappingVersion = (adapter: AdapterDefinition, version: number): AdapterMapping | undefined =>
  adapter.mappings.find((m) => m.version === version);

/** The newest mapping version (a new configuration starts on it). */
export const latestMapping = (adapter: AdapterDefinition): number =>
  Math.max(...adapter.mappings.map((m) => m.version));
