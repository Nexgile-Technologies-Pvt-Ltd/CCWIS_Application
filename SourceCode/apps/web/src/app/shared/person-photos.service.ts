import { Injectable, inject, type Signal, signal, type WritableSignal } from '@angular/core';
import { CcwisApi } from '../core/api/ccwis-api';

/** Download links last 300 seconds (documents module); refresh a little before. */
const FRESH_MS = 240_000;

/**
 * Increment 214 (Q10): person photos are documents in the restricted `person-photo` category. The
 * API returns a photo's document id only to viewers who may see it; the file itself comes through
 * the documents download route, which checks the category and the person again (and audits it).
 * One short-lived link per photo is shared by the profile and every card that shows it.
 */
@Injectable({ providedIn: 'root' })
export class PersonPhotos {
  private readonly api = inject(CcwisApi);
  private readonly urls = new Map<string, { url: WritableSignal<string | null>; at: number }>();

  /** The photo's link (null while loading, when the file is not ready, or not allowed). */
  url(documentId: string | null | undefined): Signal<string | null> {
    if (!documentId) return NONE;
    const known = this.urls.get(documentId);
    if (known && Date.now() - known.at < FRESH_MS) return known.url;
    const url = known?.url ?? signal<string | null>(null);
    this.urls.set(documentId, { url, at: Date.now() });
    this.api
      .documentsGet<{ url: string }>(`${documentId}/download`)
      .then((r) => url.set(r.url))
      // Not ready (still being checked) or not allowed: no photo; asked again only once the entry is old.
      .catch(() => url.set(null));
    return url;
  }

  /** After a photo is replaced or removed, the old link is not offered again. */
  forget(documentId: string | null | undefined): void {
    if (documentId) this.urls.delete(documentId);
  }
}

const NONE: Signal<string | null> = signal(null).asReadonly();
