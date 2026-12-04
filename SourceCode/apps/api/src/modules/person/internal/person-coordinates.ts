import { personAddress } from '@ccwis/db';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { type ActorContext, UnitOfWork } from '../../../infrastructure/unit-of-work.js';
import { ADDRESS_GEOCODER, type AddressGeocoder } from '../../platform/platform.api.js';
import type { Coordinates, PersonCoordinates } from '../person.api.js';

/** Addresses looked up in one background pass, one after another. */
const FILL_AT_ONCE = 25;

type Row = Pick<
  typeof personAddress.$inferSelect,
  | 'id'
  | 'personId'
  | 'line1'
  | 'line2'
  | 'city'
  | 'state'
  | 'postalCode'
  | 'confidential'
  | 'latitude'
  | 'longitude'
  | 'geocodedAddress'
>;

/** The address as it is looked up; its coordinates apply while the address reads the same. */
const asText = (r: Row) => [r.line1, r.line2, r.city, r.state, r.postalCode].filter(Boolean).join(', ');

/**
 * PERSON_COORDINATES (C19; MOB-GEO-02, MOB-GEO-03): the current address of each person with where it
 * is. Stored coordinates are used while the address reads as it did when it was looked up. Missing
 * or stale ones are looked up after the answer, in the background, at most 25 at a time and never two
 * at once for one address; a confidential address is never sent to the provider. The lookup writes
 * only the coordinate columns, so a worker editing the address meets no version conflict; the row
 * audit records it under the user whose call started it.
 */
@Injectable()
export class PersonCoordinatesService implements PersonCoordinates {
  private readonly log = new Logger('PersonCoordinates');
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly uow: UnitOfWork,
    @Inject(ADDRESS_GEOCODER) private readonly geocoder: AddressGeocoder,
  ) {}

  async forPeople(actor: ActorContext, personIds: readonly string[]): Promise<Map<string, Coordinates>> {
    const out = new Map<string, Coordinates>();
    if (!personIds.length) return out;
    const rows = await this.uow.run(actor, (tx) =>
      tx.db
        .select({
          id: personAddress.id,
          personId: personAddress.personId,
          line1: personAddress.line1,
          line2: personAddress.line2,
          city: personAddress.city,
          state: personAddress.state,
          postalCode: personAddress.postalCode,
          confidential: personAddress.confidential,
          latitude: personAddress.latitude,
          longitude: personAddress.longitude,
          geocodedAddress: personAddress.geocodedAddress,
        })
        .from(personAddress)
        .where(
          and(
            inArray(personAddress.personId, [...new Set(personIds)]),
            eq(personAddress.isCurrent, true),
            isNull(personAddress.toOn),
            isNull(personAddress.deletedAt),
          ),
        ),
    );
    const stale: Row[] = [];
    for (const r of rows) {
      if (r.confidential) continue;
      if (r.geocodedAddress !== asText(r)) stale.push(r);
      else if (r.latitude !== null && r.longitude !== null)
        out.set(r.personId, { latitude: r.latitude, longitude: r.longitude });
    }
    if (stale.length && this.geocoder.enabled) void this.fill(actor, stale);
    return out;
  }

  /** Looks up the addresses not claimed by another pass; stops at the first provider failure. */
  async fill(actor: ActorContext, rows: readonly Row[]): Promise<void> {
    const mine = rows.filter((r) => !this.inFlight.has(r.id)).slice(0, FILL_AT_ONCE);
    for (const r of mine) this.inFlight.add(r.id);
    try {
      for (const r of mine) {
        const text = asText(r);
        const found = await this.geocoder.geocode({
          line1: r.line1,
          city: r.city,
          state: r.state,
          postalCode: r.postalCode,
        });
        await this.uow.run(actor, (tx) =>
          tx.db
            .update(personAddress)
            .set({
              latitude: found?.latitude ?? null,
              longitude: found?.longitude ?? null,
              geocodedAddress: text,
              geocodedAt: tx.now,
            })
            .where(
              and(
                eq(personAddress.id, r.id),
                eq(personAddress.line1, r.line1),
                eq(personAddress.city, r.city),
              ),
            ),
        );
      }
    } catch (err) {
      this.log.warn(`Address lookup stopped: ${(err as Error).message}`);
    } finally {
      for (const r of mine) this.inFlight.delete(r.id);
    }
  }
}
