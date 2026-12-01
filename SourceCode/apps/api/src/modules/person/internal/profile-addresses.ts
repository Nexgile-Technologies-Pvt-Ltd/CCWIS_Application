import { ValidationError } from '@ccwis/contracts';
import { contactMethod, person, personAddress } from '@ccwis/db';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import type { Tx } from '../../../infrastructure/unit-of-work.js';

type Row = Record<string, unknown> & {
  id: string;
  personId: string;
  fromOn: string | null;
  toOn: string | null;
};

/**
 * Section rules that are not plain field checks (increment 149): an e-mail address needs its type
 * (CJAMS Add New Email "Type*"). Checked when the entry is saved, never on stored rows.
 */
export function assertSectionRules(key: string, body: Record<string, unknown>): void {
  if (key === 'contacts' && body['type'] === 'email' && !body['emailType'])
    throw new ValidationError('Choose the e-mail type.', [
      { field: 'emailType', code: 'REQUIRED', message: 'E-mail type is required.' },
    ]);
}

/**
 * Video 10 (C-2.4, "only ONE primary; adding a second asks whether to replace it; old numbers are
 * end-dated"): a new primary phone or e-mail while another one is primary is refused with
 * REPLACE_PRIMARY until the worker confirms (`replacePrimary: true`). On confirmation the old
 * primary phone number is end-dated on the new one's start date (today without one), never before
 * its own start; an old primary e-mail only stops being primary. Returns the body to store.
 */
export async function replacePrimary(
  tx: Tx,
  body: Record<string, unknown>,
  current: Record<string, unknown> | undefined,
  personId: string,
  today: string,
): Promise<Record<string, unknown>> {
  const { replacePrimary: confirmed, ...out } = body;
  if (out['preferred'] !== true || current?.['preferred'] === true) return out;
  const email = out['type'] === 'email';
  const others = await tx.db
    .select({ id: contactMethod.id, value: contactMethod.value, fromOn: contactMethod.fromOn })
    .from(contactMethod)
    .where(
      and(
        eq(contactMethod.personId, personId),
        eq(contactMethod.preferred, true),
        isNull(contactMethod.deletedAt),
        email ? eq(contactMethod.type, 'email') : ne(contactMethod.type, 'email'),
        ...(typeof current?.['id'] === 'string' ? [ne(contactMethod.id, current['id'])] : []),
      ),
    );
  const old = others[0];
  if (!old) return out;
  const noun = email ? 'e-mail address' : 'phone number';
  if (confirmed !== true)
    throw new ValidationError(`${old.value} is the primary ${noun}. Replace it?`, [
      {
        field: 'preferred',
        code: 'REPLACE_PRIMARY',
        message: email
          ? `${old.value} stops being the primary e-mail address.`
          : `${old.value} stops being the primary phone number and is end-dated.`,
      },
    ]);
  if (!email) {
    const on = typeof out['fromOn'] === 'string' && out['fromOn'] ? out['fromOn'] : today;
    for (const o of others)
      await tx.db
        .update(contactMethod)
        .set({
          toOn: o.fromOn && o.fromOn > on ? o.fromOn : on,
          updatedBy: tx.actor.userId,
          updatedAt: tx.now,
        })
        .where(and(eq(contactMethod.id, o.id), isNull(contactMethod.toOn)));
  }
  return out;
}

/** Phone numbers and e-mail addresses each have their own primary (CJAMS two grids, video 1 f0113). */
export async function onePrimary(tx: Tx, row: Row): Promise<void> {
  if (row['preferred'] !== true) return;
  const email = row['type'] === 'email';
  await tx.db
    .update(contactMethod)
    .set({ preferred: false, updatedBy: tx.actor.userId, updatedAt: tx.now })
    .where(
      and(
        eq(contactMethod.personId, row.personId),
        ne(contactMethod.id, row.id),
        email ? eq(contactMethod.type, 'email') : ne(contactMethod.type, 'email'),
      ),
    );
}

/**
 * Keeps addresses consistent: a new open home address ends the previous one; it, or any address the
 * worker marks "Current Address" (CJAMS radio, video 3 f0076), becomes the one current address and
 * the person's summary address (used by search and summaries).
 */
export async function afterAddressChange(
  tx: Tx,
  row: Row,
  hiddenFields: () => Promise<Set<string>>,
): Promise<void> {
  const openHome = row['type'] === 'home' && !row.toOn;
  if (openHome)
    await tx.db
      .update(personAddress)
      .set({ toOn: row.fromOn ?? sql`current_date`, updatedBy: tx.actor.userId, updatedAt: tx.now })
      .where(
        and(
          eq(personAddress.personId, row.personId),
          eq(personAddress.type, 'home'),
          isNull(personAddress.toOn),
          isNull(personAddress.deletedAt),
          ne(personAddress.id, row.id),
        ),
      );
  if (openHome || row['isCurrent'] === true) await makeCurrent(tx, row, hiddenFields);
}

export async function makeCurrent(tx: Tx, row: Row, hiddenFields: () => Promise<Set<string>>): Promise<void> {
  await tx.db
    .update(personAddress)
    .set({ isCurrent: sql`${personAddress.id} = ${row.id}`, updatedBy: tx.actor.userId, updatedAt: tx.now })
    .where(and(eq(personAddress.personId, row.personId), isNull(personAddress.deletedAt)));
  // The person summary is shown to everyone who can see the person: a confidential address
  // must not leak through it (found in increment 24).
  const hide = row['confidential'] === true ? await hiddenFields() : new Set<string>();
  await tx.db
    .update(person)
    .set({
      addressLine: hide.has('line1')
        ? 'Confidential address'
        : [row['line1'], row['line2']].filter(Boolean).join(', '),
      city: hide.has('city') ? null : (row['city'] as string),
      county: hide.has('county') ? null : ((row['county'] as string | null) ?? null),
      updatedBy: tx.actor.userId,
      updatedAt: tx.now,
    })
    .where(eq(person.id, row.personId));
}
