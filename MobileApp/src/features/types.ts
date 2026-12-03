import type { Migration } from '@/core/db/schema';
import type { FileStep } from '@/core/sync/engine';
import type { HandlerRegistry } from '@/core/sync/handlers';
import type { NoteSubmittedHook } from '@/services/context';

/**
 * One feature of the app (visits, media, body diagram, forms, safety). A feature owns its folder,
 * its migrations (ids with its own prefix), the sync handlers for its command types, and its routes
 * under src/app/(app)/<feature>/. The shell wires every feature through src/features/registry.ts.
 */
export interface FeatureModule {
  readonly id: string;
  readonly migrations: readonly Migration[];
  registerHandlers(registry: HandlerRegistry): void;
  /** Work the sync engine runs between pushes (file uploads). At most one feature provides it. */
  readonly fileStep?: FileStep;
  /**
   * Called inside the submit transaction when a contact note is queued (for example the body diagram
   * becomes read-only and its save command depends on the note's command, tech §11.5, MOB-BODY-08).
   */
  readonly onNoteSubmitted?: NoteSubmittedHook;
}
