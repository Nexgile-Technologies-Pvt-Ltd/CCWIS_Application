import type { FeatureModule } from '../types';
import { routes } from '../routes';
import { unsentFileCount } from './api';
import { bindMedia } from './context';
import { registerMediaHandlers } from './handlers';
import { MEDIA_MIGRATIONS } from './schema';
import { mediaFileStep } from './upload';

/**
 * Feature module: media (MOB-ATT-01..08, MOB-VIS-08). Migration ids use the prefix "media-".
 *
 * Session binding (see ATTACHMENTS.md): the file step and the sync handlers have no session of their
 * own, so the unlocked session is bound here. The binding is kept while the app is locked, because
 * the store stays open behind the lock screen and uploads continue in the background (MOB-SYNC-07).
 * When the store closes (offline window ended, sign-out, wipe) the engine stops, so nothing uses the
 * old binding; the vault refuses to read without the data key, and the next unlock rebinds.
 */
export const mediaFeature: FeatureModule = {
  id: 'media',
  migrations: MEDIA_MIGRATIONS,
  registerHandlers: registerMediaHandlers,
  fileStep: mediaFileStep,

  onUnlocked(s) {
    bindMedia({ ...s.ctx, vault: s.vault });
  },

  unsentCount: (db) => unsentFileCount(db),

  caseActions: (c) => [
    {
      key: 'media.case-files',
      label: 'Photos and files',
      icon: 'paperclip',
      href: routes.media({ kind: c.kind, caseId: c.id, ownerType: 'case', ownerId: c.id }),
      order: 40,
    },
  ],
};
