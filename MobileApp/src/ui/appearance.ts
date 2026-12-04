import { useSyncExternalStore } from 'react';
import { Appearance } from 'react-native';

/**
 * The worker's Theme choice in More: the phone's own setting (the default), or always light or always
 * dark. It covers the app's screens (useScheme in theme.ts) and the parts the system draws for the
 * app, such as the keyboard, date pickers and alerts: React Native's override sets them on the app's
 * windows (iOS) or activity (Android). "System preference" removes the override.
 */
export type AppearancePreference = 'system' | 'light' | 'dark';

export const APPEARANCE_PREFERENCES: readonly AppearancePreference[] = ['system', 'light', 'dark'];

export function isAppearancePreference(v: unknown): v is AppearancePreference {
  return v === 'system' || v === 'light' || v === 'dark';
}

let current: AppearancePreference = 'system';
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function appearancePreference(): AppearancePreference {
  return current;
}

/** Applies a choice at once; every screen built from the theme hooks re-renders. */
export function applyAppearancePreference(next: AppearancePreference): void {
  current = next;
  Appearance.setColorScheme(next === 'system' ? 'unspecified' : next);
  for (const l of listeners) l();
}

export function useAppearancePreference(): AppearancePreference {
  return useSyncExternalStore(subscribe, appearancePreference);
}
