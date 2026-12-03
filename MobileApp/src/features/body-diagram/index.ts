import type { FeatureModule } from '../types';
import { registerBodyDiagramHandlers } from './handlers';
import { BODY_MIGRATIONS } from './repo';
import { onNoteSubmitted } from './service';

/**
 * Feature module: child body diagram (functional specification §5; tech §11; MOB-BODY-01..11).
 * Migration ids use the prefix "body-". The diagram queues with its note through onNoteSubmitted.
 */
export const bodyDiagramFeature: FeatureModule = {
  id: 'body-diagram',
  migrations: BODY_MIGRATIONS,
  registerHandlers: registerBodyDiagramHandlers,
  onNoteSubmitted,
};

export * from './model';
export { setBodyDiagramMedia, type BodyDiagramMedia } from './media';
export { bodyDiagramAccess, accessFrom, type BodyDiagramAccess } from './access';
