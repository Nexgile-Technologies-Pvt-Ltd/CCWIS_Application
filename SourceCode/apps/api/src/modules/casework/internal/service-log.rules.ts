import { ValidationError } from '@ccwis/contracts';
import { z } from 'zod';

/** Increment 237 (OOH-41, B13): the service log rules and request bodies, apart from the service. */
/** Product-default tables (packages/model/src/defaults/service-log.ts). */
export const SERVICE_LOG_FIELDS_TABLE = 'casework.service-log-fields';
export const SERVICE_LOG_MESSAGES_TABLE = 'casework.service-log-messages';

/** An estimated period: begin inclusive, end exclusive. */
export interface Period {
  readonly start: Date;
  readonly end: Date;
}

/** Whether two estimated periods share any instant (a period ending as the next begins does not). */
export const periodsOverlap = (a: Period, b: Period): boolean => a.start < b.end && b.start < a.end;

/**
 * The service a log is "the same service" by, for the no-overlap rule: its service type when it has
 * one, else its service name (case and spacing ignored).
 */
export const serviceKey = (l: { serviceType?: string | null; service: string }): string =>
  l.serviceType ? `type:${l.serviceType}` : `name:${l.service.trim().replace(/\s+/g, ' ').toLowerCase()}`;

/**
 * The first other log of the same client and the same service whose estimated period overlaps
 * `candidate` (OOH-41: "no overlapping dates or times"), or undefined.
 */
export function overlapping(
  candidate: {
    id?: string;
    personIds: readonly string[];
    serviceType?: string | null;
    service: string;
  } & Period,
  others: readonly {
    id: string;
    personIds: readonly string[];
    serviceType: string | null;
    service: string;
    estimatedStart: Date | null;
    estimatedEnd: Date | null;
  }[],
) {
  const key = serviceKey(candidate);
  return others.find(
    (o) =>
      o.id !== candidate.id &&
      o.estimatedStart !== null &&
      o.estimatedEnd !== null &&
      serviceKey(o) === key &&
      o.personIds.some((p) => candidate.personIds.includes(p)) &&
      periodsOverlap(candidate, { start: o.estimatedStart, end: o.estimatedEnd }),
  );
}

export function fail(field: string, message: string): never {
  throw new ValidationError(message, [{ field, code: 'INVALID', message }]);
}

export function checkDates(i: {
  plannedStart?: string | null;
  plannedEnd?: string | null;
  actualStart?: string | null;
  actualEnd?: string | null;
  estimatedStart?: Date | null;
  estimatedEnd?: Date | null;
}) {
  if (i.estimatedStart && i.estimatedEnd && i.estimatedEnd <= i.estimatedStart)
    fail('estimatedEnd', 'The Estimated End Date must be after the Estimated Begin Date.');
  const bad =
    (i.plannedStart && i.plannedEnd && i.plannedEnd < i.plannedStart) ||
    (i.actualStart && i.actualEnd && i.actualEnd < i.actualStart);
  if (bad) {
    const message = 'An end date cannot be before its start date.';
    throw new ValidationError(message, [{ field: 'actualEnd', code: 'BEFORE_START', message }]);
  }
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const instant = z.string().datetime({ offset: true });
const code = z.string().trim().min(1).max(64);
export const LogBody = z.object({
  /** Increment 237: vendor (Vendor services, paid) or agency (Agency provided, unpaid; the default). */
  kind: z.enum(['vendor', 'agency']).optional(),
  /** The service's name; a vendor service takes its service type's label when none is sent. */
  service: z.string().trim().min(3).max(200).optional(),
  provider: z.string().trim().max(200).nullable().optional(),
  providerId: z.string().uuid().nullable().optional(),
  serviceType: code.nullable().optional(),
  programAssignmentId: z.string().uuid().nullable().optional(),
  personIds: z.array(z.string().uuid()).max(30).optional(),
  frequency: z.string().trim().max(100).nullable().optional(),
  duration: z.string().trim().max(100).nullable().optional(),
  estimatedStart: instant.nullable().optional(),
  estimatedEnd: instant.nullable().optional(),
  /** Increment 93's planned dates; set from the estimated begin and end when not sent. */
  plannedStart: date.optional(),
  plannedEnd: date.nullable().optional(),
  actualStart: date.nullable().optional(),
  actualEnd: date.nullable().optional(),
  endReason: code.nullable().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
});
export type LogInput = z.infer<typeof LogBody>;
export const ProviderQuery = z.object({
  name: z.string().trim().max(200).optional(),
  serviceType: code.optional(),
});
