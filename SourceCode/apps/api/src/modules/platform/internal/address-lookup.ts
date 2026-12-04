import { CLOCK, type Clock } from '@ccwis/contracts';
import { Controller, Get, Inject, Injectable, Logger, Optional, Query } from '@nestjs/common';
import { z } from 'zod';
import { parseBody } from '../../../common/zod-body.js';
import { APP_CONFIG, type AppConfig } from '../../../infrastructure/app-config.js';
import { PERMISSIONS, RequirePermission } from '../../authz/authz.api.js';
import { ProviderAllowance } from './address-geocoder.js';

/** One suggested address, split into the parts the address forms hold. */
export interface AddressSuggestion {
  /** The whole address on one line, as the list shows it. */
  readonly label: string;
  /** House number and street ("123 Main St"); '' when the suggestion is a place without one. */
  readonly line1: string;
  readonly city: string;
  /** County name without the word "County" ("Cole"). */
  readonly county: string;
  /** Two-letter state code ("MO"). */
  readonly state: string;
  readonly postalCode: string;
}

export interface AddressLookupView {
  /** False when no provider key is configured: the forms then show no search box. */
  readonly enabled: boolean;
  readonly suggestions: readonly AddressSuggestion[];
  /** The provider could not answer (down, or today's allowance used): type the address instead. */
  readonly unavailable?: boolean;
}

const TextQuery = z.string().trim().max(200).optional();
const CACHE_LIMIT = 500;
const WIDE = new Set(['country', 'state', 'county']);
const CACHE_MS = 60 * 60_000;

/** The provider's address parts (Geoapify geocoding "json" format). */
interface ProviderResult {
  result_type?: string;
  formatted?: string;
  housenumber?: string;
  street?: string;
  address_line1?: string;
  city?: string;
  town?: string;
  village?: string;
  county?: string;
  state_code?: string;
  postcode?: string;
}

/**
 * Address lookup (client request 2026-11: search an address and fill the address fields). The browser
 * asks this API, never the provider, so the provider key stays on the server, the daily allowance is
 * capped here (under the provider's free plan) and the provider can be changed in this one place.
 *
 * The provider is Geoapify's address autocomplete for now (free plan). Its suggestions come from map
 * data and are not USPS-verified, so nothing here marks an address as verified. What the worker
 * types is sent to the provider and not logged here.
 */
@Injectable()
export class AddressLookupService {
  private readonly log = new Logger('AddressLookup');
  private readonly cache = new Map<string, { at: number; suggestions: AddressSuggestion[] }>();
  /** C19: shared with the geocoding and the map, so together they stay under the provider's plan. */
  private readonly allowance: ProviderAllowance;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Optional() allowance?: ProviderAllowance,
  ) {
    this.allowance = allowance ?? new ProviderAllowance(config, clock);
  }

  get enabled(): boolean {
    return Boolean(this.config.GEOAPIFY_API_KEY);
  }

  async suggest(text: string): Promise<AddressLookupView> {
    if (!this.enabled) return { enabled: false, suggestions: [] };
    if (text.length < 3) return { enabled: true, suggestions: [] };
    const key = text.toLowerCase().replace(/\s+/g, ' ');
    const hit = this.cache.get(key);
    if (hit && this.clock.now().getTime() - hit.at < CACHE_MS)
      return { enabled: true, suggestions: hit.suggestions };
    if (!this.allow()) return { enabled: true, suggestions: [], unavailable: true };
    try {
      const suggestions = await this.ask(text);
      this.remember(key, suggestions);
      return { enabled: true, suggestions };
    } catch (err) {
      this.log.warn(`Address provider did not answer: ${(err as Error).message}`);
      return { enabled: true, suggestions: [], unavailable: true };
    }
  }

  /** Counts one provider request against today's allowance (UTC day, per API instance). */
  private allow(): boolean {
    return this.allowance.take();
  }

  private async ask(text: string): Promise<AddressSuggestion[]> {
    const url = new URL('https://api.geoapify.com/v1/geocode/autocomplete');
    url.searchParams.set('text', text);
    url.searchParams.set('filter', 'countrycode:us');
    url.searchParams.set('format', 'json');
    url.searchParams.set('limit', '8');
    if (this.config.ADDRESS_LOOKUP_NEAR)
      url.searchParams.set('bias', `proximity:${this.config.ADDRESS_LOOKUP_NEAR}`);
    url.searchParams.set('apiKey', this.config.GEOAPIFY_API_KEY ?? '');
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const body = (await res.json()) as { results?: ProviderResult[] };
    // A whole county, state or country is no address to fill in ("Perry County" for "1700 Per").
    return (body.results ?? [])
      .filter((r) => !WIDE.has(r.result_type ?? ''))
      .map(toSuggestion)
      .filter((s) => s.line1 || s.city || s.postalCode)
      .slice(0, 6);
  }

  private remember(key: string, suggestions: AddressSuggestion[]): void {
    if (this.cache.size >= CACHE_LIMIT) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(key, { at: this.clock.now().getTime(), suggestions });
  }
}

export function toSuggestion(r: ProviderResult): AddressSuggestion {
  const street = [r.housenumber, r.street].filter(Boolean).join(' ');
  return {
    // US only, so the country is left off the line the list shows.
    label: (r.formatted ?? '').replace(/,\s*United States( of America)?$/i, ''),
    line1: street || (r.street ? r.street : ''),
    city: r.city ?? r.town ?? r.village ?? '',
    county: (r.county ?? '').replace(/\s+County$/i, ''),
    state: (r.state_code ?? '').toUpperCase(),
    postalCode: r.postcode ?? '',
  };
}

@Controller('platform/address-lookup')
export class AddressLookupController {
  constructor(private readonly lookup: AddressLookupService) {}

  /** Suggestions for what was typed; with no text, only whether the lookup is switched on. */
  @Get()
  @RequirePermission(PERMISSIONS.platformSessionRead, 'read')
  suggest(@Query('text') text: unknown): Promise<AddressLookupView> {
    return this.lookup.suggest(parseBody(TextQuery, text) ?? '');
  }
}
