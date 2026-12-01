/**
 * Naming conventions from engineering-standard §3, enforced at the type and runtime level.
 * - Permission keys: `module.resource.action`
 * - Event names:     `module.Entity.PastTense.v1`
 */
export type PermissionKey = `${string}.${string}.${string}`;
export type EventName = `${string}.${string}.${string}.v${number}`;

const PERMISSION_KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/;
const EVENT_NAME = /^[a-z][a-z0-9-]*\.[A-Z][A-Za-z0-9]*\.[A-Z][A-Za-z0-9]*\.v[1-9][0-9]*$/;

export function isPermissionKey(value: string): value is PermissionKey {
  return PERMISSION_KEY.test(value);
}

export function isEventName(value: string): value is EventName {
  return EVENT_NAME.test(value);
}

export function permissionKey(module: string, resource: string, action: string): PermissionKey {
  const key = `${module}.${resource}.${action}`;
  if (!isPermissionKey(key)) {
    throw new Error(`Invalid permission key: ${key}`);
  }
  return key;
}

export function eventName(module: string, entity: string, pastTense: string, version = 1): EventName {
  const name = `${module}.${entity}.${pastTense}.v${version}`;
  if (!isEventName(name)) {
    throw new Error(`Invalid event name: ${name}`);
  }
  return name;
}

/** Access levels used by the prototype's access matrix and the authz tests (§6.4). */
export const ACCESS_LEVELS = ['none', 'read', 'use', 'full'] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];
