import { ConcurrencyConflictError, ValidationError } from '@ccwis/contracts';
import type { z } from 'zod';

/** Parses a request body with a Zod schema; failures become a typed 422 with field details. */
export function parseBody<S extends z.ZodTypeAny>(schema: S, body: unknown): z.infer<S> {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new ValidationError(
      'Check the highlighted fields.',
      result.error.issues.map((i) => ({ field: i.path.join('.'), code: 'INVALID', message: i.message })),
    );
  }
  return result.data;
}

/** Parses `If-Match` (a plain version number or a quoted ETag of one) for optimistic concurrency (§4). */
export function parseIfMatch(header: string | undefined): number {
  const value = Number((header ?? '').replace(/^W\//, '').replace(/"/g, ''));
  if (!header || !Number.isInteger(value) || value < 0) {
    throw new ValidationError('If-Match with the record version is required for this command.', [
      { field: 'If-Match', code: 'REQUIRED', message: 'Send the version you last read' },
    ]);
  }
  return value;
}

/**
 * Increment 132: rejects a command based on an older version of the record (another user saved it
 * since it was read). Increment 142 (F4 phase 2): every PUT requires If-Match (`parseIfMatch`);
 * `expected` undefined remains for internal callers that are not a user's edit.
 */
export function assertVersion(current: number, expected: number | undefined, what = 'record'): void {
  if (expected !== undefined && expected !== current)
    throw new ConcurrencyConflictError(
      `Someone else changed this ${what} since you opened it. Reload and try again.`,
      [
        {
          field: 'If-Match',
          code: 'STALE_VERSION',
          message: `You sent version ${expected}; it is now ${current}`,
        },
      ],
    );
}
