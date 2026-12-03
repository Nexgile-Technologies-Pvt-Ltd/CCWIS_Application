import type { FeatureModule } from '../types';
import { registerMediaHandlers } from './handlers';
import { MEDIA_MIGRATIONS } from './schema';
import { mediaFileStep } from './upload';

/**
 * Feature module: media (MOB-ATT-01..08, MOB-VIS-08). Migration ids use the prefix "media-".
 * The shell binds the unlocked session with `bindMedia({ ...serviceContext, vault })` so the file
 * step and handlers can reach the vault (see ATTACHMENTS.md).
 */
export const mediaFeature: FeatureModule = {
  id: 'media',
  migrations: MEDIA_MIGRATIONS,
  registerHandlers: registerMediaHandlers,
  fileStep: mediaFileStep,
};
