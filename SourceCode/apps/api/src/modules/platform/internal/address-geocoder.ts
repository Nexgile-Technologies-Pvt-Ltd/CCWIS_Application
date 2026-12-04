import { CLOCK, type Clock } from '@ccwis/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../../infrastructure/app-config.js';
import type { AddressGeocoder, GeocodeAddress, MapPin } from '../platform.api.js';

/**
 * The provider requests allowed per day and API instance (ADDRESS_LOOKUP_DAILY_LIMIT), shared by the
 * address lookup, the geocoding and the map, so together they stay under the provider's plan.
 */
@Injectable()
export class ProviderAllowance {
  private day = '';
  private used = 0;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Counts one request (UTC day); false when today's allowance is used. */
  take(): boolean {
    const today = this.clock.now().toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.used = 0;
    }
    if (this.used >= this.config.ADDRESS_LOOKUP_DAILY_LIMIT) return false;
    this.used += 1;
    return true;
  }
}

/** The provider's forward-geocoding result (Geoapify geocoding "json" format). */
interface Found {
  lat?: number;
  lon?: number;
  result_type?: string;
  rank?: { confidence?: number };
}

/** A match at house or street level; a postcode, town or county is too coarse for a distance. */
const PRECISE = new Set(['building', 'amenity', 'street']);
const MIN_CONFIDENCE = 0.5;
const MAX_PINS = 50;

/**
 * C19 (CCWIS Field mobile app, MOB-GEO-02, MOB-GEO-03): Geoapify forward geocoding (US, best match)
 * and static maps, with the address lookup's key. Off unless ADDRESS_GEOCODING is set. A provider
 * that does not answer, or today's allowance used, throws: the caller tries again later and never
 * records "not found" for it.
 */
@Injectable()
export class AddressGeocoderService implements AddressGeocoder {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly allowance: ProviderAllowance,
  ) {}

  get enabled(): boolean {
    return this.config.ADDRESS_GEOCODING && Boolean(this.config.GEOAPIFY_API_KEY);
  }

  async geocode(a: GeocodeAddress): Promise<{ latitude: number; longitude: number } | null> {
    this.ready();
    const url = new URL('https://api.geoapify.com/v1/geocode/search');
    url.searchParams.set(
      'text',
      [a.line1, a.city, [a.state, a.postalCode].filter(Boolean).join(' ')].join(', '),
    );
    url.searchParams.set('filter', 'countrycode:us');
    url.searchParams.set('limit', '1');
    url.searchParams.set('format', 'json');
    url.searchParams.set('apiKey', this.config.GEOAPIFY_API_KEY ?? '');
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Address provider answered ${res.status}`);
    const [r] = ((await res.json()) as { results?: Found[] }).results ?? [];
    if (!r || typeof r.lat !== 'number' || typeof r.lon !== 'number') return null;
    if (!PRECISE.has(r.result_type ?? '') || (r.rank?.confidence ?? 0) < MIN_CONFIDENCE) return null;
    return { latitude: r.lat, longitude: r.lon };
  }

  async staticMap(pins: readonly MapPin[], width: number, height: number): Promise<Buffer> {
    this.ready();
    const url = new URL('https://maps.geoapify.com/v1/staticmap');
    url.searchParams.set('style', 'osm-bright');
    url.searchParams.set('width', String(width));
    url.searchParams.set('height', String(height));
    url.searchParams.set('scaleFactor', '2');
    url.searchParams.set('format', 'png');
    // With neither center nor area, the provider fits the map to the pins (its documentation).
    url.searchParams.set(
      'marker',
      pins
        .slice(0, MAX_PINS)
        .map(
          (p) =>
            `lonlat:${p.longitude},${p.latitude};type:circle;color:#1a4480;size:large;text:${p.label};contentcolor:#ffffff;whitecircle:no`,
        )
        .join('|'),
    );
    url.searchParams.set('apiKey', this.config.GEOAPIFY_API_KEY ?? '');
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`Map provider answered ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }

  private ready(): void {
    if (!this.enabled) throw new Error('Address geocoding is off (ADDRESS_GEOCODING)');
    if (!this.allowance.take()) throw new Error("Today's address provider allowance is used");
  }
}
