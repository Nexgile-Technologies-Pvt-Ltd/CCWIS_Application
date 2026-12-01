import { fixedClock } from '@ccwis/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../../infrastructure/app-config.js';
import { AddressLookupService, toSuggestion } from './address-lookup.js';

const config = (key?: string, limit = 2) =>
  ({ GEOAPIFY_API_KEY: key, ADDRESS_LOOKUP_DAILY_LIMIT: limit }) as unknown as AppConfig;
const clock = fixedClock('2026-11-15T12:00:00Z');
const RESULT = {
  formatted: '123 Main Street, Jefferson City, MO 65101, United States of America',
  housenumber: '123',
  street: 'Main Street',
  city: 'Jefferson City',
  county: 'Cole County',
  state_code: 'mo',
  postcode: '65101',
};

describe('address lookup', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('splits a provider result into the form parts', () => {
    expect(toSuggestion(RESULT)).toEqual({
      label: '123 Main Street, Jefferson City, MO 65101',
      line1: '123 Main Street',
      city: 'Jefferson City',
      county: 'Cole',
      state: 'MO',
      postalCode: '65101',
    });
    expect(toSuggestion({ town: 'Holts Summit', postcode: '65043' })).toMatchObject({
      line1: '',
      city: 'Holts Summit',
    });
  });

  it('is off without a key and never calls the provider', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await new AddressLookupService(config(), clock).suggest('123 Main')).toEqual({
      enabled: false,
      suggestions: [],
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('asks the provider (US only), caches the answer and keeps to the daily allowance', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ results: [RESULT] })));
    vi.stubGlobal('fetch', fetch);
    const lookup = new AddressLookupService(config('SYN-KEY', 2), clock);
    expect(await lookup.suggest('12')).toEqual({ enabled: true, suggestions: [] });
    const first = await lookup.suggest('123 Main');
    expect(first.suggestions[0]?.line1).toBe('123 Main Street');
    const url = new URL(String((fetch.mock.calls[0] as unknown[])[0]));
    expect(url.searchParams.get('filter')).toBe('countrycode:us');
    expect(url.searchParams.get('text')).toBe('123 Main');
    await lookup.suggest('123  MAIN'); // same search: from the cache
    expect(fetch).toHaveBeenCalledTimes(1);
    await lookup.suggest('124 Main');
    expect(await lookup.suggest('125 Main')).toEqual({ enabled: true, suggestions: [], unavailable: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('leaves out a whole county, state or country and ranks near the agency', async () => {
    const fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ results: [{ result_type: 'county', county: 'Perry County' }, RESULT] }),
        ),
    );
    vi.stubGlobal('fetch', fetch);
    const near = { ...config('SYN-KEY'), ADDRESS_LOOKUP_NEAR: '-92.17,38.57' } as AppConfig;
    const r = await new AddressLookupService(near, clock).suggest('1700 Per');
    expect(r.suggestions.map((x) => x.city)).toEqual(['Jefferson City']);
    const url = new URL(String((fetch.mock.calls[0] as unknown[])[0]));
    expect(url.searchParams.get('bias')).toBe('proximity:-92.17,38.57');
  });

  it('says unavailable instead of failing when the provider does not answer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('busy', { status: 503 })),
    );
    expect(await new AddressLookupService(config('SYN-KEY'), clock).suggest('123 Main')).toEqual({
      enabled: true,
      suggestions: [],
      unavailable: true,
    });
  });
});
