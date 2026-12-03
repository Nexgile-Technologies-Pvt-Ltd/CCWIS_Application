import { MAX_UPLOAD_BYTES, normaliseType, planImage } from './rules';

/**
 * Photo preparation before the vault (MOB-ATT-03, MOB-ATT-08). The platform's image tool
 * (device/image-tool.ts, expo-image-manipulator) does the pixel work; this decides what to ask for,
 * so the rules run in Node tests.
 */
export interface ImageTool {
  /**
   * Re-encodes the image as JPEG. With `maxSide`, it is decoded no larger than that on either side,
   * keeping its proportions. Returns the bytes; no file is left behind.
   */
  jpeg(uri: string, opts: { quality: number; maxSide?: number }): Promise<EncodedImage>;
}

export interface EncodedImage {
  bytes: Uint8Array;
  width: number;
  height: number;
}

export interface PreparedPhoto {
  bytes: Uint8Array;
  contentType: 'image/jpeg' | 'image/png';
  width: number | null;
  height: number | null;
  /** The type before conversion, for example image/heic (MOB-ATT-03). */
  convertedFrom: string | null;
  preview: EncodedImage;
}

/** The compressed copy lists and low-bandwidth screens show (MOB-ATT-08). */
export const PREVIEW = { maxSide: 480, quality: 0.5 } as const;

/** JPEG quality first, then size: each step is tried until the file fits the limit. */
export const FIT_STEPS: readonly { quality: number; maxSide?: number }[] = [
  { quality: 0.92 },
  { quality: 0.8 },
  { quality: 0.7 },
  { quality: 0.7, maxSide: 4096 },
  { quality: 0.7, maxSide: 3072 },
  { quality: 0.65, maxSide: 2048 },
  { quality: 0.6, maxSide: 1600 },
];

export class ImageTooLargeError extends Error {
  constructor() {
    super('IMAGE_TOO_LARGE');
  }
}

/**
 * A photo as taken or picked: JPEG and PNG within 25 MB are kept as they are; HEIC and other image
 * types become JPEG; an image over the limit is re-encoded until it fits.
 */
export async function preparePhoto(
  tool: ImageTool,
  source: { uri: string; contentType: string; bytes: Uint8Array; width?: number | null; height?: number | null },
  limit = MAX_UPLOAD_BYTES,
): Promise<PreparedPhoto> {
  const type = normaliseType(source.contentType);
  const plan = planImage(type, source.bytes.byteLength, limit);
  const preview = await tool.jpeg(source.uri, { quality: PREVIEW.quality, maxSide: PREVIEW.maxSide });
  if (plan.action === 'keep')
    return {
      bytes: source.bytes,
      contentType: type as 'image/jpeg' | 'image/png',
      width: source.width ?? null,
      height: source.height ?? null,
      convertedFrom: null,
      preview,
    };
  const out = await fitJpeg(tool, source.uri, limit);
  return { bytes: out.bytes, contentType: 'image/jpeg', width: out.width, height: out.height, convertedFrom: type === 'image/jpeg' ? null : type, preview };
}

export async function fitJpeg(tool: ImageTool, uri: string, limit = MAX_UPLOAD_BYTES): Promise<EncodedImage> {
  for (const step of FIT_STEPS) {
    const out = await tool.jpeg(uri, step);
    if (out.bytes.byteLength <= limit) return out;
  }
  throw new ImageTooLargeError();
}
