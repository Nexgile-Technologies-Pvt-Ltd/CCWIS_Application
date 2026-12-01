import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';

/** Increment 133 (F1): the agency's organisation levels, highest first (were a fixed list). */
export interface OrgLevel {
  readonly key: string;
  readonly label: string;
  readonly rank: number;
  /** The area level (the county by default): user and case paths stop here. */
  readonly isAnchor: boolean;
  /** The level cases belong to (the team by default). */
  readonly ownsCases: boolean;
}
export type OrgUnitLevel = string;

export interface OrgUnit {
  readonly id: string;
  readonly parentId: string | null;
  readonly level: OrgUnitLevel;
  readonly name: string;
  /** Increment 262: the official code, such as a county's FIPS code; null when none. */
  readonly code?: string | null;
  /** Increment 132 (F4 phase 1): sent back as If-Match on rename. */
  readonly version?: number;
}

export interface StaffMember {
  readonly id: string;
  readonly displayName: string;
  readonly homeUnitId: string | null;
  readonly version?: number;
  readonly roles: readonly string[];
  /** Increment 222 (Q12): the optional work phone and extension (assessment pre-fill). */
  readonly phone?: string | null;
  readonly phoneExtension?: string | null;
}

/** Organisation units and users' home teams (increment 111). */
@Injectable({ providedIn: 'root' })
export class OrgUnitsApi {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiBase;
  private ifMatch = (version?: number) =>
    version === undefined ? {} : { headers: { 'If-Match': String(version) } };

  units = () => firstValueFrom(this.http.get<OrgUnit[]>(`${this.base}/org-units`));
  staff = () => firstValueFrom(this.http.get<StaffMember[]>(`${this.base}/users/staff`));
  levels = () => firstValueFrom(this.http.get<OrgLevel[]>(`${this.base}/org-levels`));
  saveLevels = (levels: Omit<OrgLevel, 'rank'>[]) =>
    firstValueFrom(this.http.put<OrgLevel[]>(`${this.base}/org-levels`, { levels }));
  create = (body: { name: string; level: OrgUnitLevel; parentId: string | null }) =>
    firstValueFrom(this.http.post<{ id: string }>(`${this.base}/org-units`, body));
  rename = (id: string, name: string, version?: number) =>
    firstValueFrom(this.http.put(`${this.base}/org-units/${id}`, { name }, this.ifMatch(version)));
  remove = (id: string) => firstValueFrom(this.http.delete(`${this.base}/org-units/${id}`));
  /** Increment 190 (KIN-32): deactivating hands the user's open cases on (supervisor, next supervisor). */
  setStatus = (userId: string, status: 'active' | 'suspended' | 'retired', version?: number) =>
    firstValueFrom(
      this.http.put<{ handedOn: number }>(
        `${this.base}/users/${userId}/status`,
        { status },
        this.ifMatch(version),
      ),
    );
  setHomeUnit = (userId: string, orgUnitId: string | null, version?: number) =>
    firstValueFrom(
      this.http.put(`${this.base}/users/${userId}/home-unit`, { orgUnitId }, this.ifMatch(version)),
    );
  /** Increment 222: sets or clears (null) a user's work phone and extension. */
  setPhone = (
    userId: string,
    body: { phone: string | null; phoneExtension: string | null },
    version?: number,
  ) => firstValueFrom(this.http.put(`${this.base}/users/${userId}/phone`, body, this.ifMatch(version)));
}

/** "SYN State › SYN Central Region › Demo County › SYN CPS Team 1": a unit and the units above it. */
export function unitPath(units: readonly OrgUnit[], id: string | null): string {
  const byId = new Map(units.map((u) => [u.id, u]));
  const names: string[] = [];
  for (let u = id ? byId.get(id) : undefined; u; u = u.parentId ? byId.get(u.parentId) : undefined)
    names.unshift(u.name);
  return names.join(' › ');
}

/**
 * Increment 262: a unit's path from the area level down (the county by default), as the user menu
 * shows a team, so a team picker stays readable when the state and region names are long
 * ("Jackson County › Jackson County Team 1"). Units above the area level keep their full path.
 */
export function areaPath(units: readonly OrgUnit[], levels: readonly OrgLevel[], id: string | null): string {
  const anchor = levels.find((l) => l.isAnchor)?.key ?? 'county';
  const byId = new Map(units.map((u) => [u.id, u]));
  const names: string[] = [];
  for (let u = id ? byId.get(id) : undefined; u; u = u.parentId ? byId.get(u.parentId) : undefined) {
    names.unshift(u.name);
    if (u.level === anchor) return names.join(' › ');
  }
  return names.join(' › ');
}
