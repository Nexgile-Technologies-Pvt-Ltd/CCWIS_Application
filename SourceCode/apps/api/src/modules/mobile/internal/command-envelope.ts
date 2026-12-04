import { type DomainError, ValidationError } from '@ccwis/contracts';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { FieldRecord } from '../../../common/field-work.js';

/** The command envelope (technical documentation §6.2; API contract §8.1). */
export const Envelope = z.object({
  commandId: z.string().uuid(),
  type: z.string().regex(/^[a-z][a-z-]*\.[a-z][a-z-]*$/),
  deviceSeq: z.number().int().nonnegative().optional(),
  caseRef: z
    .object({ kind: z.enum(['cps', 'service']), id: z.string().uuid() })
    .nullable()
    .optional(),
  recordId: z.string().uuid().nullable().optional(),
  dependsOn: z.array(z.string().uuid()).max(25).optional(),
  baseVersion: z.number().int().nonnegative().nullable().optional(),
  capturedAt: z.string().datetime({ offset: true }).nullable().optional(),
  deviceClockOffsetMs: z.number().nullable().optional(),
  payload: z.unknown(),
});
export type Envelope = z.infer<typeof Envelope>;

/** file.attach (API contract §9): the existing upload request plus the file's name and SHA-256. */
export const FileAttach = z.object({
  subjectType: z.string().regex(/^[a-z][a-z0-9_.-]*$/),
  subjectId: z.string().uuid(),
  category: z.string().regex(/^[a-z][a-z0-9-]*$/),
  title: z.string().trim().min(1).max(200),
  fileName: z.string().trim().min(1).max(255),
  contentType: z.string(),
  sizeBytes: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-fA-F]{64}$/),
  indexFields: z.record(z.string(), z.unknown()).optional(),
});
export const FileComplete = z.object({ documentId: z.string().uuid() });
/** record.viewed and ui.event (technical documentation C11). */
export const AuditEvent = z.object({
  entityType: z.string().regex(/^[a-z][a-z0-9_.-]*$/),
  entityId: z.string().uuid(),
  event: z
    .string()
    .regex(/^[a-z][a-z0-9_.-]*$/)
    .max(100),
  at: z.string().datetime({ offset: true }).optional(),
});

export type CommandResultKind =
  | 'applied'
  | 'duplicate'
  | 'dependency-pending'
  | 'conflict'
  | 'rejected'
  | 'forbidden'
  | 'not-found'
  | 'retry';

export interface CommandResult {
  readonly commandId: string;
  readonly result: CommandResultKind;
  readonly record?: FieldRecord;
  readonly reason?: 'access-lost';
  readonly error?: { code: string; message: string; details: readonly unknown[]; correlationId: string };
}

/** Commands no CCWIS service runs yet (technical documentation C18, C20). */
export const NOT_YET = new Set(['file.annotate', 'inspection.save']);

/** Stable JSON for the payload hash (keys sorted at every level). */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(v ?? null);
}

/** What makes a command the same command (technical documentation §12.1 idempotency). */
export function payloadHash(
  env: Pick<Envelope, 'type' | 'caseRef' | 'recordId' | 'baseVersion' | 'payload'>,
): string {
  return createHash('sha256')
    .update(
      stable({
        type: env.type,
        caseRef: env.caseRef ?? null,
        recordId: env.recordId ?? null,
        baseVersion: env.baseVersion ?? null,
        payload: env.payload,
      }),
    )
    .digest('hex');
}

export const errorBody = (e: DomainError, correlationId: string) => ({
  code: e.code,
  message: e.message,
  details: [...e.details],
  correlationId,
});

export function parseOrRefuse<T extends z.ZodTypeAny>(
  schema: T,
  value: unknown,
  message: string,
): z.infer<T> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new ValidationError(
    message,
    parsed.error.issues.map((i) => ({
      field: i.path.join('.') || 'payload',
      code: 'INVALID',
      message: i.message,
    })),
  );
}
