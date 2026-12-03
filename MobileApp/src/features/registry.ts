import { MIGRATIONS, type Migration } from '@/core/db/schema';
import type { FileStep } from '@/core/sync/engine';
import { createRegistry, type HandlerRegistry } from '@/core/sync/handlers';
import { registerContactHandlers } from '@/core/sync/contact-handlers';
import type { ServiceHooks } from '@/services/context';
import type { FeatureModule } from './types';
import { visitsFeature } from './visits';
import { mediaFeature } from './media';
import { bodyDiagramFeature } from './body-diagram';
import { formsFeature } from './forms';
import { safetyFeature } from './safety';

export const FEATURES: readonly FeatureModule[] = [visitsFeature, mediaFeature, bodyDiagramFeature, formsFeature, safetyFeature];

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
