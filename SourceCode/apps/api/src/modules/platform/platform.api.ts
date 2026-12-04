import type { AccessLevel } from '@ccwis/contracts';
import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import { CORRELATION_HEADER } from '../../common/correlation-id.middleware.js';
import type { ActorAccess } from '../../common/access-scope.js';
import type { ActorContext, Tx } from '../../infrastructure/unit-of-work.js';

/** Public contract of the `platform` module: session identity and tenant (PR1, ADR-0001). */
export interface Principal {
  readonly userId: string;
  readonly agencyId: string;
  /** Display name of the tenant agency, shown in the application header. */
  readonly agencyName: string;
  readonly subject: string;
  readonly displayName: string;
  /** Role keys from authz.user_role (the database is authoritative, not token claims). */
  readonly roles: readonly string[];
  /** Effective permission levels, filled by the authz guard. */
  permissions?: ReadonlyMap<string, AccessLevel>;
  /** Increment 134 (F2): data scopes, home unit and the unit tree, filled by the authz guard. */
  access?: ActorAccess;
}

export interface AuthenticatedRequest extends Request {
  principal?: Principal;
}

/** Verifies a bearer token and returns its subject; implemented against Keycloak's JWKS. */
export interface TokenVerifier {
  verify(token: string): Promise<{ subject: string }>;
}
export const TOKEN_VERIFIER = Symbol('TOKEN_VERIFIER');

export const IS_PUBLIC = 'ccwis:public';
/** Marks a route as reachable without a session (health checks only). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const CurrentPrincipal = createParamDecorator((_data: unknown, ctx: ExecutionContext): Principal => {
  const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!req.principal) throw new Error('No principal on an authenticated route');
  return req.principal;
});

export const CurrentActor = createParamDecorator((_data: unknown, ctx: ExecutionContext): ActorContext => {
  const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!req.principal) throw new Error('No principal on an authenticated route');
  return {
    agencyId: req.principal.agencyId,
    userId: req.principal.userId,
    correlationId: String(req.headers[CORRELATION_HEADER] ?? ''),
    access: req.principal.access,
  };
});

/** Actor used for reads the platform performs before a principal exists (identity lookup). */
export const SYSTEM_USER_ID = '00000000-0000-7000-8000-000000000000';

/** Calendar of the tenant: dates are computed in the agency's time zone (engineering-standard §6.11). */
export interface TenantCalendar {
  today(tx: Tx): Promise<string>;
  /** The agency IANA time zone, for "today" boundaries in queues. */
  timeZone(tx: Tx): Promise<string>;
}
export const TENANT_CALENDAR = Symbol('TENANT_CALENDAR');

/**
 * An organisation level (increment 133, F1; was a fixed list since increment 111). Each agency
 * defines its own (platform.org_level), highest first; `isAnchor` is the area level (the county by
 * default) and `ownsCases` the level cases belong to (the team).
 */
export interface OrgLevel {
  readonly key: string;
  readonly label: string;
  readonly rank: number;
  readonly isAnchor: boolean;
  readonly ownsCases: boolean;
}
export type OrgUnitLevel = string;

/** The product default levels: state > region > county (area) > office > team (owns cases). */
export const DEFAULT_ORG_LEVELS: readonly OrgLevel[] = [
  { key: 'state', label: 'State', rank: 1, isAnchor: false, ownsCases: false },
  { key: 'region', label: 'Region', rank: 2, isAnchor: false, ownsCases: false },
  { key: 'county', label: 'County', rank: 3, isAnchor: true, ownsCases: false },
  { key: 'office', label: 'Office', rank: 4, isAnchor: false, ownsCases: false },
  { key: 'unit', label: 'Team (unit)', rank: 5, isAnchor: false, ownsCases: true },
];

/** The anchor (area) level's key: the county unless the agency chose another. */
export const anchorLevel = (levels: readonly OrgLevel[]): string =>
  levels.find((l) => l.isAnchor)?.key ?? 'county';

/** An organisation unit (increment 111; CJAMS assign modal "Unit"). */
export interface OrgUnitView {
  readonly id: string;
  readonly parentId: string | null;
  readonly level: OrgUnitLevel;
  readonly name: string;
}

/** The tenant's organisation units, for other modules to name a user's team and county. */
export interface OrgUnitReader {
  all(tx: Tx): Promise<OrgUnitView[]>;
  /** Increment 133: the agency's levels, highest first. */
  levels(tx: Tx): Promise<OrgLevel[]>;
}
export const ORG_UNITS = Symbol('ORG_UNITS');

/**
 * C19 (CCWIS Field mobile app, MOB-GEO-02, MOB-GEO-03): where an address is, and a picture of a map
 * with numbered pins, from the address provider the address lookup already uses (its key stays on
 * the server). Off unless ADDRESS_GEOCODING is set: the agency decides to send addresses to the
 * provider. Callers never send a confidential address.
 */
export interface AddressGeocoder {
  readonly enabled: boolean;
  /** The best match in the US, or null when the provider finds no house or street for it. */
  geocode(address: GeocodeAddress): Promise<{ latitude: number; longitude: number } | null>;
  /** A PNG map fitted to the pins (at most 50), each labelled with its text (1 to 3 characters). */
  staticMap(pins: readonly MapPin[], width: number, height: number): Promise<Buffer>;
}
export interface GeocodeAddress {
  readonly line1: string;
  readonly city: string;
  readonly state: string | null;
  readonly postalCode: string | null;
}
export interface MapPin {
  readonly latitude: number;
  readonly longitude: number;
  readonly label: string;
}
export const ADDRESS_GEOCODER = Symbol('ADDRESS_GEOCODER');

/**
 * A unit's name (the user's team) and the area above it, by name. `county` is the unit at the
 * agency's anchor level (increment 133; the county by default, a circuit or district elsewhere).
 */
export function placeOf(
  units: readonly OrgUnitView[],
  unitId: string | null | undefined,
  anchor = 'county',
): { unit: string | null; county: string | null } {
  const byId = new Map(units.map((u) => [u.id, u]));
  let u = unitId ? byId.get(unitId) : undefined;
  const unit = u ? u.name : null;
  while (u && u.level !== anchor) u = u.parentId ? byId.get(u.parentId) : undefined;
  return { unit, county: u?.name ?? null };
}
