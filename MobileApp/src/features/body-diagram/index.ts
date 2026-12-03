import type { FeatureModule } from '../types';
import { registerBodyDiagramHandlers } from './handlers';
import { startPdfWorker, type PdfWorker } from './pdf-worker';
import { BODY_MIGRATIONS } from './repo';
import { onNoteSubmitted } from './service';
import { bodyDiagramTasks } from './tasks';

let pdfWorker: PdfWorker | null = null;

/**
 * Feature module: child body diagram (functional specification §5; tech §11; MOB-BODY-01..11).
 * Migration ids use the prefix "body-". The diagram queues with its note through onNoteSubmitted.
 */
export const bodyDiagramFeature: FeatureModule = {
  id: 'body-diagram',
  migrations: BODY_MIGRATIONS,
  registerHandlers: registerBodyDiagramHandlers,
  onNoteSubmitted,
  myDayTasks: bodyDiagramTasks,
  async onUnlocked(s) {
    // The PDF of each sent version is made on the device (MOB-BODY-07). Loaded here so Node tests
    // that import the feature never load expo-print.
    const { printPdf } = await import('./device/print-pdf');
    pdfWorker?.stop();
    pdfWorker = startPdfWorker(s.ctx, printPdf);
  },
  onLocked() {
    pdfWorker?.stop();
    pdfWorker = null;
  },
};

export * from './model';
export { setBodyDiagramMedia, type BodyDiagramMedia } from './media';
export { bodyDiagramAccess, accessFrom, type BodyDiagramAccess } from './access';
export { BodyDiagramIncompleteError } from './service';
