import { File } from 'expo-file-system';
import * as Print from 'expo-print';
import { PAGE } from '../pdf';
import type { PdfRenderer } from '../service';

/**
 * The diagram summary as PDF bytes (MOB-BODY-07, expo-print printToFileAsync). The system print
 * engine can only write a file in the app's cache, so the bytes are read and the file is deleted at
 * once; the PDF is then sealed into the encrypted vault by the media feature (MOB-SEC-01).
 */
export const printPdf: PdfRenderer = async (html) => {
  const out = await Print.printToFileAsync({ html, width: PAGE.width, height: PAGE.height });
  const file = new File(out.uri);
  try {
    return await file.bytes();
  } finally {
    try {
      if (file.exists) file.delete();
    } catch {
      // The cache is app-private and cleared by the OS; nothing else to do.
    }
  }
};
