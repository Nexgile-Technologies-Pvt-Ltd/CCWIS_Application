import { z } from 'zod';

/** UUID (v7 in the database, DM2). */
export const IdSchema = z.string().uuid();
export type Id = z.infer<typeof IdSchema>;

/** Money is integer cents plus currency; never floating point (§3). */
export const MoneySchema = z.object({
  cents: z.number().int(),
  currency: z.literal('USD'),
});
export type Money = z.infer<typeof MoneySchema>;

/** Calendar date, `YYYY-MM-DD` (DM9). */
export const CalendarDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

/**
 * Increment 222: a phone number, the forms engine's `phone` field rule (digits, spaces, `().-`, an
 * optional leading `+`; 7 to 20 characters); the database checks `authz.app_user.phone` the same.
 */
export const PHONE_PATTERN = /^\+?[0-9 ().-]{7,20}$/;
/** A phone extension: 1 to 8 digits. */
export const PHONE_EXTENSION_PATTERN = /^[0-9]{1,8}$/;
export const PhoneSchema = z.string().trim().regex(PHONE_PATTERN, 'Enter a phone number, e.g. 555-0101');
export const PhoneExtensionSchema = z.string().trim().regex(PHONE_EXTENSION_PATTERN, 'Up to 8 digits');

/** "555-0101 ext. 12": a phone and its extension as one line (pre-fill, display); null without a phone. */
export function phoneLine(phone: string | null | undefined, extension?: string | null): string | null {
  if (!phone) return null;
  return extension ? `${phone} ext. ${extension}` : phone;
}

/** Every resource response carries id, version, status and links (§4). */
export const ResourceMetaSchema = z.object({
  id: IdSchema,
  version: z.number().int().nonnegative(),
  status: z.string().min(1),
  links: z.record(z.string(), z.string()),
});
export type ResourceMeta = z.infer<typeof ResourceMetaSchema>;

/** Cursor pagination (§4). */
export const PageQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(25),
});
export type PageQuery = z.infer<typeof PageQuerySchema>;

export interface Page<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
}

/** Health payload shared by api, worker and portal-api. */
export const HealthSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.string(),
  version: z.string(),
});
export type Health = z.infer<typeof HealthSchema>;
