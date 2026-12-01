import { ACCESS_LEVELS, type AccessLevel, type PermissionKey } from '@ccwis/contracts';
import { SetMetadata } from '@nestjs/common';
import type { ActorAccess } from '../../common/access-scope.js';
import type { Tx } from '../../infrastructure/unit-of-work.js';

/**
 * Public contract of the `authz` module (engineering-standard §6.4; phase 2 §4.2).
 * Every non-public route declares the permission it needs; a route without one is refused
 * (default deny), so a forgotten decorator fails closed.
 */
export interface PermissionRequirement {
  readonly key: PermissionKey;
  readonly level: Exclude<AccessLevel, 'none'>;
}

export const REQUIRED_PERMISSION = 'ccwis:required-permission';

export const RequirePermission = (key: PermissionKey, level: PermissionRequirement['level']) =>
  SetMetadata(REQUIRED_PERMISSION, { key, level } satisfies PermissionRequirement);

/** True when `granted` is at least `required` on the none < read < use < full scale. */
export function satisfies(granted: AccessLevel | undefined, required: AccessLevel): boolean {
  return ACCESS_LEVELS.indexOf(granted ?? 'none') >= ACCESS_LEVELS.indexOf(required);
}

/** Permission keys owned by the platform modules; domain modules add theirs in their own contracts. */
export const PERMISSIONS = {
  platformSessionRead: 'platform.session.read',
  configPackageRead: 'config.change-package.read',
  configPackageAuthor: 'config.change-package.author',
  configPackageApprove: 'config.change-package.approve',
  configPackagePromote: 'config.change-package.promote',
  configCodeTableRead: 'config.code-table.read',
  documentsDocumentUpload: 'documents.document.upload',
  documentsDocumentRead: 'documents.document.read',
  searchGlobalRead: 'search.global.read',
  /** Increment 111: maintain organisation units and users' home teams. */
  platformOrgUnitManage: 'platform.org-unit.manage',
  /** Increment 262: the tenant branding setting (the agency's logo and its alt text). */
  platformBrandingManage: 'platform.branding.manage',
} as const satisfies Record<string, PermissionKey>;

/** Document category access is a permission per category: `documents.category-<key>.<level>`. */
export const documentCategoryPermission = (categoryKey: string): PermissionKey =>
  `documents.category-${categoryKey}.access`;

/** A role definition from a promoted `role` configuration version (phase 2 §4.2). */
export interface RoleConfig {
  readonly key: string;
  readonly name: string;
  readonly portal: boolean;
  readonly permissions: readonly {
    key: PermissionKey;
    level: AccessLevel;
    scope: 'own' | 'unit' | 'county' | 'agency';
  }[];
}

/**
 * Applies promoted role configuration inside the promoting transaction (grants take effect
 * immediately, phase 2 §5.2). Implemented by authz; called by config through this contract.
 */
export interface RoleConfigApplier {
  apply(tx: Tx, role: RoleConfig): Promise<void>;
}
export const ROLE_CONFIG_APPLIER = Symbol('ROLE_CONFIG_APPLIER');

/** Capabilities = permission keys held at `use` or higher; workflow definitions name these, not roles. */
export function capabilitiesOf(permissions: ReadonlyMap<string, AccessLevel> | undefined): string[] {
  return [...(permissions ?? new Map<string, AccessLevel>())]
    .filter(([, level]) => satisfies(level, 'use'))
    .map(([key]) => key);
}

export interface UserRef {
  readonly id: string;
  readonly displayName: string;
  /** Increment 111 (CJAMS assign modal "Unit"): the user's home team and its county (increment 133: the unit at the agency's area level). */
  readonly unit?: string | null;
  readonly county?: string | null;
  /** Increment 138: the home unit id, for pickers limited to the assigner's data scope. */
  readonly homeUnitId?: string | null;
  /** Increment 145 (CJAMS Supervisor List and Assign Case "TYPE OF WORKER"): the user's role names. */
  readonly roles?: readonly string[];
  /** Increment 165: the user's role keys (configuration keys rules can match). */
  readonly roleKeys?: readonly string[];
}

/** Users by capability (assignment) and display names (queues, timelines). */
export interface UserDirectory {
  withCapability(tx: Tx, permissionKey: string): Promise<UserRef[]>;
  names(tx: Tx, ids: readonly string[]): Promise<Record<string, string>>;
  /** Increment 133 (F1): the user's home unit id, the team a case assigned to them belongs to. */
  homeUnit(tx: Tx, userId: string): Promise<string | null>;
  /** Increment 150 (CJAMS "Entered by" with unit and role): name, home unit and role names. */
  profiles(tx: Tx, ids: readonly string[]): Promise<Record<string, UserProfileRef>>;
}
export interface UserProfileRef {
  readonly name: string;
  readonly unit: string | null;
  readonly roles: readonly string[];
  /**
   * Increment 152 (CJAMS ASSIGNMENTS "Local Department"): the unit at the agency's area level above
   * the user's home unit (the county by default); null when the user has no unit.
   */
  readonly county?: string | null;
  /** Increment 183 (CJAMS POSC Section I): the user's e-mail address from the directory. */
  readonly email?: string | null;
  /** Increment 222 (Q12): the work phone number alone (it pre-fills phone fields); null when not set. */
  readonly phone?: string | null;
  /** Increment 222: the work phone extension, kept apart from the number. */
  readonly phoneExtension?: string | null;
}
export const USER_DIRECTORY = Symbol('USER_DIRECTORY');

/**
 * Increment 190 (KIN-32; CJAMS Kinship Navigator document "User Deactivation"): a module that hands
 * on a deactivated user's open work, in the deactivating transaction. Returns how many records
 * changed. A state identity-provider feed (SailPoint in the CJAMS sources) is a later adapter that
 * calls the same deactivation.
 */
export interface UserDeactivationListener {
  userDeactivated(tx: Tx, userId: string): Promise<number>;
}
export interface UserDeactivationBinding {
  addDeactivationListener(listener: UserDeactivationListener): void;
}
export const USER_DEACTIVATION = Symbol('USER_DEACTIVATION');

/**
 * Increment 162: another user's permissions and data scope, as the permission guard would load them
 * at their sign-in, so a record's read rule can be applied to a notification's recipient.
 */
export interface RecipientAccess {
  readonly userId: string;
  readonly email: string;
  readonly permissions: ReadonlyMap<string, AccessLevel>;
  readonly access: ActorAccess;
}
export interface AccessResolver {
  /** Active users only; an inactive or unknown id is left out. */
  forUsers(tx: Tx, userIds: readonly string[]): Promise<Map<string, RecipientAccess>>;
  /** Active users holding the role today. */
  usersWithRole(tx: Tx, roleKey: string): Promise<string[]>;
}
export const ACCESS_RESOLVER = Symbol('ACCESS_RESOLVER');
