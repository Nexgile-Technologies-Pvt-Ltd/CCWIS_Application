import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { type ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import {
  provideRouter,
  withComponentInputBinding,
  withInMemoryScrolling,
  withRouterConfig,
} from '@angular/router';
import { authInterceptor, notifyInterceptor } from './core/api/api';
import { provideAuthentication } from './core/auth/auth';
import { routes } from './app.routes';
import { provideLayoutPrefs } from './core/shell/nav-state.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    // Increment 157: the header calendar link opens the workspace at its Next up list (a fragment).
    // 2026-11-18: a navigation the unsaved-changes dialog stops (Stay on page) puts the browser's
    // history back where it was, so Back and Forward stay in step with the page shown.
    provideRouter(
      routes,
      withComponentInputBinding(),
      withInMemoryScrolling({ anchorScrolling: 'enabled' }),
      withRouterConfig({ canceledNavigationResolution: 'computed' }),
    ),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor, notifyInterceptor])),
    provideAuthentication(),
    // Increment 199: layout choices (navigation collapsed, rail open) remembered per user.
    provideLayoutPrefs(),
  ],
};
