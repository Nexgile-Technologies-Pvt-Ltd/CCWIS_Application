import { CameraView, type CameraCapturedPicture } from 'expo-camera';
import * as DocumentPicker from 'expo-document-picker';
import { storeFile, uploadLimit, type MediaContext, type OwnerRef } from '../api';
import { ImageTooLargeError, preparePhoto, type ImageTool } from '../image';
import { ScanTooLargeError, prepareScan } from '../pdf';
import { PICKER_TYPES, kindForType, normaliseType, tooLargeMessage, typeFromName } from '../rules';
import { discardFile, readFile, sizeOf, takeFile } from './files';
import { expoImageTool, videoPreview } from './image-tool';

/**
 * From the camera, scanner, recorder or picker into the vault (MOB-ATT-01, -03, -05; MOB-VIS-08;
 * MA11 b fallback). Every temporary file the platform wrote is deleted once its bytes are sealed.
 * Nothing goes to the photo library or shared storage: the camera and recorder write only to the
 * app's cache directory, and the app never calls the media library.
 */
export interface CaptureTarget {
  caseRef: { kind: 'cps' | 'service'; id: string };
  owner: OwnerRef;
  category: string;
  title: string;
  indexFields?: Record<string, unknown> | null;
}

export type CaptureResult = { ok: true; attachmentId: string } | { ok: false; reason: 'cancelled' | 'too-large' | 'unsupported' | 'unavailable'; message: string };

/** A photo from CameraView.takePictureAsync (JPEG on iOS and Android). */
export async function savePhoto(ctx: MediaContext, picture: CameraCapturedPicture, target: CaptureTarget, tool: ImageTool = expoImageTool): Promise<CaptureResult> {
  const limit = await uploadLimit(ctx.db);
  try {
    const { bytes } = await readFile(picture.uri);
    const prepared = await preparePhoto(
      tool,
      {
        uri: picture.uri,
        contentType: picture.format === 'png' ? 'image/png' : 'image/jpeg',
        bytes,
        width: picture.width,
        height: picture.height,
      },
      limit,
    );
    const r = await storeFile(ctx, {
      ...target,
      kind: 'photo',
      fileName: `photo-${stamp()}`,
      contentType: prepared.contentType,
      bytes: prepared.bytes,
      preview: prepared.preview.bytes,
      facts: { width: prepared.width, height: prepared.height, convertedFrom: prepared.convertedFrom },
    });
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof ImageTooLargeError) return { ok: false, reason: 'too-large', message: tooLargeMessage(limit) };
    throw e;
  } finally {
    discardFile(picture.uri);
  }
}

/** A video from CameraView.recordAsync, recorded with maxFileSize at the agency's limit (MOB-ATT-01, MOB-ATT-03; C7). */
export async function saveVideo(ctx: MediaContext, video: { uri: string }, target: CaptureTarget, durationMs: number | null = null): Promise<CaptureResult> {
  const limit = await uploadLimit(ctx.db);
  const size = sizeOf(video.uri);
  if (size !== null && size > limit) {
    discardFile(video.uri);
    return { ok: false, reason: 'too-large', message: tooLargeMessage(limit) };
  }
  const preview = await videoPreview(video.uri);
  const { bytes } = await takeFile(video.uri);
  const contentType = typeFromName(video.uri) ?? 'video/mp4';
  const r = await storeFile(ctx, { ...target, kind: 'video', fileName: `video-${stamp()}`, contentType, bytes, preview, facts: { durationMs } });
  return { ok: true, ...r };
}

/** Interview audio from expo-audio's recorder (.m4a, AAC). MOB-VIS-08. */
export async function saveAudio(ctx: MediaContext, recording: { uri: string; durationMs: number | null }, target: CaptureTarget): Promise<CaptureResult> {
  const limit = await uploadLimit(ctx.db);
  const size = sizeOf(recording.uri);
  if (size !== null && size > limit) {
    discardFile(recording.uri);
    return { ok: false, reason: 'too-large', message: tooLargeMessage(limit) };
  }
  const { bytes } = await takeFile(recording.uri);
  const r = await storeFile(ctx, {
    ...target,
    kind: 'audio',
    fileName: `interview-${stamp()}.m4a`,
    contentType: 'audio/mp4',
    bytes,
    facts: { durationMs: recording.durationMs },
  });
  return { ok: true, ...r };
}

/**
 * Paper to PDF with the system document scanner and its edge detection (MOB-ATT-05): VisionKit on
 * iOS, ML Kit on Android (expo-camera CameraView.scanDocumentAsync, SDK 58).
 */
export async function scanPaper(ctx: MediaContext, target: CaptureTarget, tool: ImageTool = expoImageTool): Promise<CaptureResult> {
  if (!CameraView.isDocumentScannerAvailable)
    return { ok: false, reason: 'unavailable', message: 'This device has no document scanner. Take a photo of the paper instead.' };
  const result = await CameraView.scanDocumentAsync({ requestPdf: true });
  if (!result || !result.pages.length) return { ok: false, reason: 'cancelled', message: '' };
  const limit = await uploadLimit(ctx.db);
  try {
    const pdf = result.pdfUri ? (await readFile(result.pdfUri)).bytes : null;
    const prepared = await prepareScan(tool, { pdf, pages: result.pages }, limit);
    const r = await storeFile(ctx, {
      ...target,
      kind: 'scan',
      fileName: `scan-${stamp()}.pdf`,
      contentType: 'application/pdf',
      bytes: prepared.bytes,
      preview: prepared.preview.bytes,
      facts: { pageCount: prepared.pageCount },
    });
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof ScanTooLargeError) return { ok: false, reason: 'too-large', message: tooLargeMessage(limit) };
    throw e;
  } finally {
    discardFile(result.pdfUri);
    for (const page of result.pages) discardFile(page);
  }
}

/** An existing file, for example when the camera is refused (MA11 b; expo-document-picker). */
export async function pickFile(ctx: MediaContext, target: Omit<CaptureTarget, 'title'> & { title?: string }, tool: ImageTool = expoImageTool): Promise<CaptureResult> {
  const picked = await DocumentPicker.getDocumentAsync({ type: [...PICKER_TYPES], copyToCacheDirectory: true, multiple: false });
  if (picked.canceled || !picked.assets?.length) return { ok: false, reason: 'cancelled', message: '' };
  const asset = picked.assets[0]!;
  const limit = await uploadLimit(ctx.db);
  try {
    const type = normaliseType(asset.mimeType ?? typeFromName(asset.name) ?? '');
    const kind = kindForType(type);
    if (!kind) return { ok: false, reason: 'unsupported', message: 'Attach a photo, PDF, Word document, video or audio file.' };
    const title = target.title?.trim() || asset.name.replace(/\.[A-Za-z0-9]+$/, '').slice(0, 200) || 'File';
    if (kind === 'photo') {
      const { bytes } = await readFile(asset.uri);
      const prepared = await preparePhoto(tool, { uri: asset.uri, contentType: type, bytes }, limit);
      const r = await storeFile(ctx, {
        ...target,
        title,
        kind,
        fileName: asset.name,
        contentType: prepared.contentType,
        bytes: prepared.bytes,
        preview: prepared.preview.bytes,
        facts: { width: prepared.width, height: prepared.height, convertedFrom: prepared.convertedFrom },
      });
      return { ok: true, ...r };
    }
    if ((asset.size ?? 0) > limit) return { ok: false, reason: 'too-large', message: tooLargeMessage(limit) };
    const { bytes } = await readFile(asset.uri);
    if (bytes.byteLength > limit) return { ok: false, reason: 'too-large', message: tooLargeMessage(limit) };
    const preview = kind === 'video' ? await videoPreview(asset.uri) : undefined;
    const r = await storeFile(ctx, { ...target, title, kind, fileName: asset.name, contentType: type, bytes, preview });
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof ImageTooLargeError) return { ok: false, reason: 'too-large', message: tooLargeMessage(limit) };
    throw e;
  } finally {
    discardFile(asset.uri);
  }
}

/** A name stamp without case data (MOB-SEC-05): the capture time only. */
function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}
