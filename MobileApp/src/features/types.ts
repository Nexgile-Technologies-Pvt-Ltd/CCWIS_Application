import type { CaseKind } from '@/core/api/types';
import type { Database, Sql } from '@/core/db/driver';
import type { Migration } from '@/core/db/schema';
import type { StoredCase } from '@/core/db/repos/briefcase';
import type { FileStep } from '@/core/sync/engine';
import type { HandlerRegistry } from '@/core/sync/handlers';
import type { UnlockedSession } from '@/runtime/session';
import type { NoteSubmittedHook, ServiceContext } from '@/services/context';

/** A button on the case summary that opens a feature's screen (for example "Record a visit"). */
export interface CaseAction {
  readonly key: string;
  readonly label: string;
  /** A MaterialCommunityIcons name. */
  readonly icon: string;
  readonly href: string;
  /** Lower first; the shell sorts all features' actions together. */
  readonly order?: number;
}

/** An entry on the More tab (and its badge count), for example Approvals or Alerts. */
export interface MenuLink {
  readonly key: string;
  readonly label: string;
  readonly icon: string;
  readonly href: string;
  readonly order?: number;
  /** A count for the badge, read from the local store (works offline). */
  badge?(ctx: ServiceContext): Promise<number>;
}

/** A pending task on My Day (MOB-CASE-01), for example an assessment in progress or an open check-in. */
export interface MyDayTask {
  readonly key: string;
  readonly label: string;
  readonly detail: string;
  readonly href: string;
  readonly dueAt?: string | null;
  readonly urgent?: boolean;
}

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

  // ----- screens (all optional) -------------------------------------------------------------------
  /** Buttons on the case summary. */
  caseActions?(c: StoredCase): readonly CaseAction[];
  /** Entries on the More tab. */
  readonly menuLinks?: readonly MenuLink[];
  /** Pending tasks shown on My Day. */
  myDayTasks?(ctx: ServiceContext): Promise<readonly MyDayTask[]>;

  // ----- session lifecycle ------------------------------------------------------------------------
  /** The store opened after unlock (for example register for push, resume a field activity). */
  onUnlocked?(s: UnlockedSession): void | Promise<void>;
  /** The app locked, or the store closed (sign-out, erase, offline window ended). */
  onLocked?(): void;
  /** After each pull from CCWIS (drop this feature's data for cases that left the device, MOB-BRF-05). */
  onPulled?(db: Database): Promise<void>;
  /** Unsent work this feature holds outside the outbox (an upload in progress); sign-out waits for it (MOB-AUTH-05). */
  unsentCount?(db: Database): Promise<number>;
  /**
   * Whether this feature holds unsent work of one case outside the outbox (a file still uploading).
   * A case leaving the device waits for it (MOB-BRF-05). Runs inside the pull's transaction: use
   * only the `db` given.
   */
  caseHasUnsent?(db: Sql, kind: CaseKind, id: string): Promise<boolean>;
  /** The push token CCWIS registers for this device (alerts feature, MOB-NOTE-02). */
  pushToken?(): Promise<string | null>;
}
