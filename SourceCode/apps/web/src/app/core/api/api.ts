import { HttpErrorResponse, HttpResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { ToastService } from '@ccwis/design/angular';
import { switchMap, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthSession, tokenOrEmpty } from '../auth/auth';

/** Adds the bearer token to API calls only (never to third-party URLs). */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(environment.apiBase)) return next(req);
  return tokenOrEmpty(inject(AuthSession)).pipe(
    switchMap((token) => next(token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req)),
  );
};

/** POST routes that only read or calculate (no change is saved), so they get no "Saved" toast. */
const QUIET_POST = /\/(open|preview|check-status|calculate|read|unread|dismiss|identify|search|validate)$/;

/**
 * UI refresh 2026-11: app-wide feedback for API calls. A successful save (POST, PUT, PATCH,
 * DELETE) shows a short "Saved" toast; a failed save shows an error toast with the support
 * reference, and "required fields missing" for a 400/422. Loading failures toast only when the
 * service cannot be reached or the session has ended (the page shows its own alert otherwise).
 */
export const notifyInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(environment.apiBase)) return next(req);
  const toasts = inject(ToastService);
  const path = req.url.slice(environment.apiBase.length).split('?')[0] ?? '';
  const mutating =
    req.method !== 'GET' && req.method !== 'HEAD' && !(req.method === 'POST' && QUIET_POST.test(path));
  return next(req).pipe(
    tap({
      next: (event) => {
        if (!mutating || !(event instanceof HttpResponse)) return;
        toasts.success({
          title: req.method === 'DELETE' ? 'Item removed' : 'Changes saved',
        });
      },
      error: (err: unknown) => toastProblem(toasts, toProblem(err), mutating),
    }),
  );
};

/** The toast for a failed call (see notifyInterceptor); a failed load toasts only for 0 and 401. */
function toastProblem(toasts: ToastService, p: ApiProblem, mutating: boolean): void {
  if (p.status === 0) {
    toasts.error({
      title: "Can't reach the service",
      body: 'Check your connection. Your changes are still on the page; try again.',
    });
  } else if (p.status === 401) {
    toasts.warning({
      title: 'Your session has ended',
      body: 'Sign in again to continue. Unsaved changes on this page may be lost.',
    });
  } else if (!mutating) {
    return;
  } else if (p.status === 400 || p.status === 422) {
    toasts.error({ ...invalidToast(p), reference: p.reference });
  } else if (p.status === 409) {
    toasts.warning({ title: 'Someone else changed this record', body: p.message, reference: p.reference });
  } else {
    toasts.error({ title: "Couldn't save your changes", body: p.message, reference: p.reference });
  }
}

/** "Required fields missing or not valid (3)" with the first three field messages. */
function invalidToast(p: ApiProblem): { title: string; body: string } {
  const n = p.details.length;
  if (!n) return { title: 'Check the highlighted fields', body: p.message };
  const first = p.details.slice(0, 3).map((d) => d.message.replace(/\.$/, ''));
  return {
    title: `Required field${n === 1 ? '' : 's'} missing or not valid (${n})`,
    body: `${first.join('; ')}${n > 3 ? `; and ${n - 3} more` : ''}.`,
  };
}

export interface ApiErrorDetail {
  readonly field?: string;
  readonly code: string;
  readonly message: string;
}

/** A failed API call, in business language, with the correlation id for support (§5a). */
export interface ApiProblem {
  readonly status: number;
  readonly message: string;
  readonly details: readonly ApiErrorDetail[];
  readonly reference: string;
}

const FALLBACK: Record<number, string> = {
  0: 'The service could not be reached. Check your connection and try again.',
  401: 'Your session has ended. Sign in again.',
  403: 'You do not have permission to do this.',
  404: 'This record was not found. It may have been moved.',
  409: 'Someone else changed this record. Reload it and try again.',
  422: 'Check the highlighted fields.',
  500: 'Something went wrong on our side. Try again; if it keeps happening, contact support.',
};

/**
 * Increment 181: a problem as one line for an alert: the message and each detail once (a summary
 * that repeats its only detail was shown twice), each ending with a full stop.
 */
export function problemText(p: ApiProblem): string {
  const messages = [p.message, ...p.details.map((d) => d.message)].map((m) => m.trim()).filter(Boolean);
  return [...new Set(messages.map((m) => m.replace(/\.?$/, '.')))].join(' ');
}

export function toProblem(err: unknown): ApiProblem {
  if (!(err instanceof HttpErrorResponse)) {
    return { status: 0, message: FALLBACK[0] ?? '', details: [], reference: '' };
  }
  const body = (err.error ?? {}) as Partial<{
    message: string;
    details: ApiErrorDetail[];
    correlationId: string;
  }>;
  const status = err.status;
  return {
    status,
    message: status >= 500 || !body.message ? (FALLBACK[status] ?? FALLBACK[500] ?? '') : body.message,
    details: body.details ?? [],
    reference: body.correlationId ?? '',
  };
}
