import type { Sql } from '@/core/db/driver';
import type { CaseKind } from '@/core/api/types';
import * as mediaApi from '@/features/media/api';
import { boundMedia } from '@/features/media/context';
import type { ServiceContext } from '@/services/context';

/**
 * What the body diagram needs from the media feature (MOB-BODY-06, MOB-BODY-07; tech §11.5), as
 * agreed with it. Marker photos are vault attachments captured by the media flow with owner type
 * 'body-marker'; the PDF is stored with owner type 'body-diagram'. Media never queues file.attach
 * for those owners itself: the body diagram does, after body-diagram.save. Media then uploads,
 * completes and retries them like any other file.
 */
export interface AttachRequest {
  attachmentId: string;
  caseRef: { kind: CaseKind; id: string };
  subjectType: 'investigation.contact' | 'casework.contact';
  /** The contact note: injury documents are documents of the note (tech §11.2). */
  subjectId: string;
  category: string;
  title: string;
  indexFields?: Record<string, string>;
  dependsOn?: readonly string[];
  now: string;
}

export interface StoreFileRequest {
  caseRef: { kind: CaseKind; id: string };
  owner: { type: string; id: string };
  kind: 'pdf';
  category: string;
  title: string;
  fileName: string;
  contentType: 'application/pdf';
  bytes: Uint8Array;
}

export interface BodyDiagramMedia {
  /**
   * Queues file.attach for the attachment inside the caller's transaction and returns its command id.
   * The command's recordId is the attachment id, so the CCWIS document id equals it. Calling it again
   * for the same attachment supersedes the earlier unsent file.attach.
   */
  queueAttach(tx: Sql, ctx: Pick<ServiceContext, 'random' | 'clock' | 'timeZone'>, req: AttachRequest): Promise<string>;
  /** Seals bytes into the encrypted vault and records the attachment (state captured). */
  storeFile(ctx: ServiceContext, req: StoreFileRequest): Promise<{ attachmentId: string }>;
}

/**
 * The media feature's API (src/features/media/api.ts). Storing needs the encrypted vault, which the
 * media feature binds after unlock (bindMedia); queueing runs in the caller's transaction.
 */
export const mediaFeatureApi: BodyDiagramMedia = {
  queueAttach: (tx, ctx, req) => mediaApi.queueAttach(tx, ctx, req),
  async storeFile(ctx, req) {
    const bound = boundMedia();
    if (!bound) throw new Error('MEDIA_NOT_AVAILABLE');
    return mediaApi.storeFile({ ...ctx, vault: bound.vault }, req);
  },
};

let current: BodyDiagramMedia = mediaFeatureApi;

/** Tests replace the media feature with a stand-in; null restores it. */
export function setBodyDiagramMedia(media: BodyDiagramMedia | null): void {
  current = media ?? mediaFeatureApi;
}

export function bodyDiagramMedia(): BodyDiagramMedia {
  return current;
}
