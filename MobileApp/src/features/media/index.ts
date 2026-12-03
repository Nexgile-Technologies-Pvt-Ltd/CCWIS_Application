import type { FeatureModule } from '../types';
import { routes } from '../routes';
import { unsentFileCount } from './api';
import { bindMedia, boundMedia } from './context';
import { bindDocuments, boundDocuments, caseHasUnsentFiles, removeLeftCases, syncPersonPhotos } from './documents';
import { registerMediaHandlers } from './handlers';
import { MEDIA_MIGRATIONS } from './schema';
import { mediaFileStep } from './upload';

/**
 * Feature module: media (MOB-ATT-01..08, MOB-VIS-08; kept case documents and person photos,
 * MOB-BRF-03, MOB-SUM-02). Migration ids use the prefix "media-".
 *
 * Session binding (see ATTACHMENTS.md): the file step, the sync handlers and onPulled have no session
 * of their own, so the unlocked session is bound here. The binding is kept while the app is locked,
 * because the store stays open behind the lock screen and uploads continue in the background
 * (MOB-SYNC-07). When the store closes (offline window ended, sign-out, wipe) the engine stops, so
 * nothing uses the old binding; the vault refuses to read without the data key, and the next unlock
 * rebinds.
 */
export const mediaFeature: FeatureModule = {
  id: 'media',
  migrations: MEDIA_MIGRATIONS,
  registerHandlers: registerMediaHandlers,
  fileStep: mediaFileStep,

  onUnlocked(s) {
    bindMedia({ ...s.ctx, vault: s.vault });
    bindDocuments({
      api: s.api,
      fetch: (url, init) => fetch(url, init),
      settings: () => s.settings,
      lowBandwidth: () => s.engine.getStatus().lowBandwidth,
    });
  },

  /** After each pull: drop what cases that left the device held, then fetch permitted person photos. */
  async onPulled() {
    const ctx = boundMedia();
    if (!ctx) return;
    await removeLeftCases(ctx);
    const deps = boundDocuments();
    if (deps) await syncPersonPhotos(ctx, deps);
  },

  unsentCount: (db) => unsentFileCount(db),
  caseHasUnsent: (db, kind, id) => caseHasUnsentFiles(db, kind, id),

  caseActions: (c) => [
    {
      key: 'media.case-files',
      label: 'Photos and files',
      icon: 'paperclip',
      href: routes.media({ kind: c.kind, caseId: c.id, ownerType: 'case', ownerId: c.id }),
      order: 40,
    },
    {
      key: 'media.case-documents',
      label: 'Documents',
      icon: 'file-document-multiple-outline',
      href: routes.caseDocuments(c.kind, c.id),
      order: 41,
    },
  ],
};
