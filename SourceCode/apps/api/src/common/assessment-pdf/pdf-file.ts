import { StreamableFile } from '@nestjs/common';

/**
 * Increment 223: a generated PDF as the response — `application/pdf`, saved as an attachment under
 * its file name (ASCII only, so the header needs no encoding).
 */
export function pdfFile(file: { bytes: Uint8Array; filename: string }): StreamableFile {
  const body = Buffer.from(file.bytes);
  return new StreamableFile(body, {
    type: 'application/pdf',
    disposition: `attachment; filename="${file.filename.replace(/["\\\r\n]/g, '')}"`,
    length: body.length,
  });
}
