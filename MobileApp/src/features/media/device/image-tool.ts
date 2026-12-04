import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { PREVIEW, type ImageTool } from '../image';
import { takeFile } from './files';

/**
 * JPEG conversion and compression with expo-image-manipulator (SDK 58 contextual API:
 * `ImageManipulator.manipulate(uri, { maxWidth, maxHeight })` decodes no larger than the bounds,
 * `renderAsync()` gives an ImageRef, `saveAsync({ format, compress })` writes it to the cache
 * directory). The written copy is read and deleted at once (MOB-SEC-01). MOB-ATT-03, MOB-ATT-08.
 */
async function encodeJpeg(source: Parameters<typeof ImageManipulator.manipulate>[0], opts: Parameters<ImageTool['jpeg']>[1]) {
  const context = ImageManipulator.manipulate(source, opts.maxSide ? { maxWidth: opts.maxSide, maxHeight: opts.maxSide } : undefined);
  try {
    const image = await context.renderAsync();
    try {
      const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: opts.quality });
      const { bytes } = await takeFile(saved.uri);
      return { bytes, width: saved.width, height: saved.height };
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
}

export const expoImageTool: ImageTool = { jpeg: encodeJpeg };

/** Makes an encrypted-vault preview from the video while its capture file is still available. */
export async function videoPreview(uri: string): Promise<Uint8Array | undefined> {
  try {
    const { createVideoPlayer } = await import('expo-video');
    const player = createVideoPlayer({ uri, useCaching: false });
    try {
      const [frame] = await player.generateThumbnailsAsync([0], { maxWidth: PREVIEW.maxSide, maxHeight: PREVIEW.maxSide });
      if (!frame) return undefined;
      try {
        return (await encodeJpeg(frame, PREVIEW)).bytes;
      } finally {
        frame.release();
      }
    } finally {
      player.release();
    }
  } catch {
    // An unsupported or unreadable thumbnail should not prevent saving the original video.
    return undefined;
  }
}
