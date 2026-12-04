import type { CasePerson, CasePersonDetail } from '@/core/api/types';

/**
 * Distances for MOB-GEO-02 and MOB-GEO-03 (C19). Pure, so the device and the tests share them.
 * Coordinates come from CCWIS with each person's current address; a confidential address has none,
 * so it never shows on a map or in a distance. The worker's position is used on the device only.
 */
export interface Point {
  readonly latitude: number;
  readonly longitude: number;
}

/** The mean Earth radius in miles (IUGG). */
const EARTH_MILES = 3958.8;
const rad = (d: number) => (d * Math.PI) / 180;

/** The great-circle distance in miles (haversine). */
export function milesBetween(a: Point, b: Point): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_MILES * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "0.4 mi" under 10 miles, "12 mi" from there. */
export function milesText(miles: number): string {
  return miles < 10 ? `${(Math.round(miles * 10) / 10).toFixed(1)} mi` : `${Math.round(miles)} mi`;
}

/** Where a person lives: their current address that is not confidential and has coordinates. */
export function homeOf(person: CasePersonDetail): (Point & { line: string }) | null {
  const a = (person.addresses ?? []).find(
    (x) => x.current && !x.confidential && typeof x.latitude === 'number' && typeof x.longitude === 'number',
  );
  return a ? { latitude: a.latitude!, longitude: a.longitude!, line: a.line } : null;
}

/** The home a task is about: its person's, else the first person on the case with one. */
export function homeForTask(people: readonly CasePerson[], personId?: string): Point | null {
  const own = personId ? people.find((p) => p.personId === personId) : undefined;
  const home = (own && homeOf(own)) ?? people.map(homeOf).find((h) => h !== null) ?? null;
  return home ? { latitude: home.latitude, longitude: home.longitude } : null;
}

/** The distance choices for the task list (MOB-GEO-02 "filter by distance"). */
export const WITHIN_MILES = [5, 10, 25] as const;
