import { inject } from '@angular/core';
import type { CanActivateFn } from '@angular/router';
import { SessionService } from './session.service';

/** Loads the session once after sign-in; navigation continues even if it fails (pages show the error). */
export const sessionLoaded: CanActivateFn = async () => {
  const sessions = inject(SessionService);
  if (!sessions.session()) {
    await sessions.load().catch(() => null);
  }
  return true;
};
