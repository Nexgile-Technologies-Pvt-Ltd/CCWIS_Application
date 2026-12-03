/**
 * Worker activity for the inactivity lock (MOB-AUTH-03). Touches are seen by the session provider;
 * typing and dictation happen outside React Native's touch system, so text inputs report here.
 */
let listener: (() => void) | null = null;

export function setActivityListener(l: (() => void) | null): void {
  listener = l;
}

export function reportActivity(): void {
  listener?.();
}
