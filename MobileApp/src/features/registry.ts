import { MIGRATIONS, type Migration } from '@/core/db/schema';
import type { FileStep } from '@/core/sync/engine';
import { createRegistry, type HandlerRegistry } from '@/core/sync/handlers';
import { registerCaseUnsentCheck } from '@/core/db/repos/outbox';
import { registerContactHandlers } from '@/core/sync/contact-handlers';
import type { Database } from '@/core/db/driver';
import type { StoredCase } from '@/core/db/repos/briefcase';
import type { UnlockedSession } from '@/runtime/session';
import type { ServiceContext, ServiceHooks } from '@/services/context';
import type { CaseAction, FeatureModule, MenuLink, MyDayTask } from './types';
import { visitsFeature } from './visits';
import { mediaFeature } from './media';
import { bodyDiagramFeature } from './body-diagram';
import { formsFeature } from './forms';
import { safetyFeature } from './safety';
import { notificationsFeature } from './notifications';

export const FEATURES: readonly FeatureModule[] = [visitsFeature, mediaFeature, bodyDiagramFeature, formsFeature, safetyFeature, notificationsFeature];

// A case leaves the device only after the files a feature is still sending for it (MOB-BRF-05).
for (const f of FEATURES) if (f.caseHasUnsent) registerCaseUnsentCheck(f.caseHasUnsent.bind(f));

/** Core migrations first, then each feature's, in this order. */
export function allMigrations(): Migration[] {
  return [...MIGRATIONS, ...FEATURES.flatMap((f) => f.migrations)];
}

export function allHandlers(): HandlerRegistry {
  const registry = createRegistry();
  registerContactHandlers(registry);
  for (const f of FEATURES) f.registerHandlers(registry);
  return registry;
}

export function fileStep(): FileStep | undefined {
  return FEATURES.find((f) => f.fileStep)?.fileStep;
}

/** Hooks the services call, from every feature that provides them. */
export function serviceHooks(): ServiceHooks {
  return { onNoteSubmitted: FEATURES.flatMap((f) => (f.onNoteSubmitted ? [f.onNoteSubmitted] : [])) };
}

// ----- screens and session lifecycle ----------------------------------------------------------------

export function caseActions(c: StoredCase): CaseAction[] {
  return FEATURES.flatMap((f) => f.caseActions?.(c) ?? []).sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
}

export function menuLinks(): MenuLink[] {
  return FEATURES.flatMap((f) => f.menuLinks ?? []).sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
}

export async function featureTasks(ctx: ServiceContext): Promise<MyDayTask[]> {
  const lists = await Promise.all(FEATURES.map((f) => (f.myDayTasks ? f.myDayTasks(ctx).catch(() => []) : Promise.resolve([]))));
  return lists.flat();
}

export async function onFeaturesUnlocked(s: UnlockedSession): Promise<void> {
  for (const f of FEATURES) {
    try {
      await f.onUnlocked?.(s);
    } catch {
      // A feature failing to start never blocks the worker's unlock.
    }
  }
}

export function onFeaturesLocked(): void {
  for (const f of FEATURES) {
    try {
      f.onLocked?.();
    } catch {
      // Ignored for the same reason.
    }
  }
}

export async function pushToken(): Promise<string | null> {
  for (const f of FEATURES) {
    if (!f.pushToken) continue;
    const t = await f.pushToken().catch(() => null);
    if (t) return t;
  }
  return null;
}

/** Unsent work held outside the outbox, across features (MOB-AUTH-05, -06). */
export async function featureUnsent(db: Database): Promise<number> {
  let n = 0;
  for (const f of FEATURES) if (f.unsentCount) n += await f.unsentCount(db).catch(() => 0);
  return n;
}

/** After each pull, in feature order (MOB-BRF-05). */
export async function onFeaturesPulled(db: Database): Promise<void> {
  for (const f of FEATURES) await f.onPulled?.(db).catch(() => undefined);
}
