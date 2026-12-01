import { InjectionToken, type Signal, type WritableSignal } from '@angular/core';
import type { PersonProfile } from '../../core/api/person-types';

/**
 * Increment 214: what the person profile shell gives every registered section (profile-menu.ts).
 * A section component injects it instead of taking inputs from the shell, so adding a section never
 * changes the shell.
 */
export interface ProfileSectionContext {
  /** The loaded profile (reloaded after every change). */
  readonly person: Signal<PersonProfile>;
  /** The viewer may change this person (person.person.use; not sealed, not merged). */
  readonly canEdit: Signal<boolean>;
  /** The Profile section is in edit mode (`?edit=person`, or "Change the profile"). */
  readonly editing: WritableSignal<boolean>;
  /** Reload the profile and announce the message (the page's success notice). */
  readonly changed: (message: string) => Promise<void>;
  /** Open another section of the profile. */
  readonly open: (sectionId: string) => void;
}

export const PROFILE_SECTION = new InjectionToken<ProfileSectionContext>('PROFILE_SECTION');
