import type { Sql } from '../driver';

/** Device and session facts (meta table): device id, user id, offline window end, clock offset, schema. */
export type MetaKey =
  | 'user_id'
  | 'user_name'
  | 'agency_name'
  | 'time_zone'
  | 'roles'
  | 'permissions'
  | 'settings'
  | 'conflict_rules'
  | 'clock_offset_ms'
  | 'last_sync_at'
  | 'last_briefcase_at'
  | 'last_online_auth_at'
  | 'minimum_app_version'
  | 'low_bandwidth'
  | 'device_status'
  /** When POST /mobile/devices last went through (session.ts registers again until it has). */
  | 'device_registered_at'
  /** The pending-work count that registration sent (session.ts sends it again when it changes). */
  | 'device_pending_sent';

export async function getMeta(db: Sql, key: MetaKey): Promise<string | null> {
  const row = await db.get<{ value: string }>('SELECT value FROM meta WHERE key = ?', [key]);
  return row?.value ?? null;
}

export async function setMeta(db: Sql, key: MetaKey, value: string): Promise<void> {
  await db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value]);
}

export async function getMetaJson<T>(db: Sql, key: MetaKey): Promise<T | null> {
  const v = await getMeta(db, key);
  return v === null ? null : (JSON.parse(v) as T);
}

export async function setMetaJson(db: Sql, key: MetaKey, value: unknown): Promise<void> {
  await setMeta(db, key, JSON.stringify(value));
}
