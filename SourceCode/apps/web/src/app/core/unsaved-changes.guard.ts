import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { NavigationCancel, NavigationEnd, NavigationError, Router } from '@angular/router';
import type { CanDeactivateFn, Route } from '@angular/router';
import { ConfirmService } from '@ccwis/design/angular';

/** A form the worker changed, has not saved and has not chosen to discard (increment 281). */
const UNSAVED = 'form.ng-dirty:not(.ng-submitted):not([data-discarded])';
/** Marks the forms of a "Leave without saving" until that navigation ends. */
const LEAVING = 'leaving';

/** True while the page holds a form with unsaved changes. */
export function hasUnsavedChanges(doc: Document): boolean {
  return !!doc.querySelector(UNSAVED);
}

/**
 * 2026-11-18: the unsaved-changes question, asked in the app's own dialog (`ConfirmService`,
 * drawn by `ds-confirm-host` in the shell) instead of the browser's `window.confirm`.
 *
 * Once the worker chooses Leave without saving, the page's forms are marked so the guards of the
 * other routes left by the same navigation (the guard sits at every depth) do not ask again. If that
 * navigation does not complete (another guard or a redirect stops it), the marks are taken off, so
 * the changes still count; a completed navigation removes the page and its forms anyway.
 */
@Injectable({ providedIn: 'root' })
export class UnsavedChanges {
  private readonly doc = inject(DOCUMENT);
  private readonly confirm = inject(ConfirmService);

  constructor() {
    inject(Router).events.subscribe((e) => {
      if (e instanceof NavigationEnd || e instanceof NavigationCancel || e instanceof NavigationError) this.unmark();
    });
  }

  /** True to go on: nothing unsaved, or the worker chose Leave without saving. */
  async mayLeave(): Promise<boolean> {
    if (!hasUnsavedChanges(this.doc)) return true;
    const leave = await this.confirm.unsavedChanges();
    if (leave) this.doc.querySelectorAll(UNSAVED).forEach((f) => f.setAttribute('data-discarded', LEAVING));
    return leave;
  }

  private unmark(): void {
    this.doc
      .querySelectorAll(`form[data-discarded="${LEAVING}"]`)
      .forEach((f) => f.removeAttribute('data-discarded'));
  }
}

/**
 * CJAMS "Confirm navigation" (increment 110): leaving a page with a form the worker has changed but
 * not saved asks first. A form counts when Angular marks it dirty and it has not been submitted, so
 * a saved form never asks; this covers template-driven forms and the form renderer alike. Every
 * router navigation passes here: links, the side navigation, tabs that are routes, breadcrumbs and
 * the browser's Back and Forward. Reloading or closing the tab is the browser's own business.
 */
export const unsavedChanges: CanDeactivateFn<unknown> = () => inject(UnsavedChanges).mayLeave();

/** Adds the guard to every route that shows a component, at any depth. */
export function withUnsavedGuard(routes: Route[]): Route[] {
  return routes.map((r) => ({
    ...r,
    ...(r.component || r.loadComponent
      ? { canDeactivate: [...(r.canDeactivate ?? []), unsavedChanges] }
      : {}),
    ...(r.children ? { children: withUnsavedGuard(r.children) } : {}),
  }));
}
