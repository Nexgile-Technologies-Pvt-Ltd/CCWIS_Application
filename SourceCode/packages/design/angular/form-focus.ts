import { afterNextRender, type Injector } from '@angular/core';

/**
 * Increment 203: after the next render (a step switch, a new entry, the error summary appearing),
 * focus the element with this id; `centre` also scrolls it to the middle of the viewport, clear of
 * the sticky action bar (WCAG 2.2, 2.4.11).
 */
export function focusAfterRender(injector: Injector, id: string, centre = true): void {
  afterNextRender(
    () => {
      const el = document.getElementById(id);
      el?.focus();
      if (centre) el?.scrollIntoView({ block: 'center' });
    },
    { injector },
  );
}
