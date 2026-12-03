import type { Sql } from '@/core/db/driver';
import { getMetaJson } from '@/core/db/repos/meta';
import { INJURY_CATEGORY_PERMISSION } from './model';

/**
 * MOB-BODY-10: a diagram is visible only to users who can read the case and the restricted injury
 * category (tech §11.6). The device holds only cases the server lets the worker read (MOB-SEC-02),
 * so on the device the check is the category permission from the session; CCWIS re-checks both on
 * every command (MOB-SEC-09).
 */

/** CCWIS access levels, lowest first (SourceCode/packages/contracts: ACCESS_LEVELS; authz.api.ts:22 satisfies). */
const ACCESS_LEVELS = ['none', 'read', 'use', 'full'] as const;
type AccessLevel = (typeof ACCESS_LEVELS)[number];

export function satisfies(granted: string | undefined, required: AccessLevel): boolean {
  const g = ACCESS_LEVELS.indexOf((granted ?? 'none') as AccessLevel);
  return g >= ACCESS_LEVELS.indexOf(required);
}

export interface BodyDiagramAccess {
  /** May see diagrams, markers, their photos and the PDF. */
  read: boolean;
  /** May record diagrams and attach injury photos (CCWIS asks for `use` to upload in a category). */
  record: boolean;
}

export function accessFrom(permissions: Readonly<Record<string, string>> | null): BodyDiagramAccess {
  const level = permissions?.[INJURY_CATEGORY_PERMISSION];
  return { read: satisfies(level, 'read'), record: satisfies(level, 'use') };
}

export async function bodyDiagramAccess(db: Sql): Promise<BodyDiagramAccess> {
  return accessFrom(await getMetaJson<Record<string, string>>(db, 'permissions'));
}

export class BodyDiagramAccessError extends Error {
  constructor() {
    super('You do not have access to body diagrams.');
    this.name = 'BodyDiagramAccessError';
  }
}
