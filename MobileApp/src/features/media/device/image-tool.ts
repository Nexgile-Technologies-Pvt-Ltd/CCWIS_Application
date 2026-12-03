import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { ImageTool } from '../image';
import { takeFile } from './files';

/**
 * JPEG conversion and compression with expo-image-manipulator (SDK 58 contextual API:
 * `ImageManipulator.manipulate(uri, { maxWidth, maxHeight })` decodes no larger than the bounds,
 * `renderAsync()` gives an ImageRef, `saveAsync({ format, compress })` writes it to the cache
 * directory). The written copy is read and deleted at once (MOB-SEC-01). MOB-ATT-03, MOB-ATT-08.
 */
export const expoImageTool: ImageTool = {
  async jpeg(uri, opts) {
    const context = ImageManipulator.manipulate(uri, opts.maxSide ? { maxWidth: opts.maxSide, maxHeight: opts.maxSide } : undefined);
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
  },
};
