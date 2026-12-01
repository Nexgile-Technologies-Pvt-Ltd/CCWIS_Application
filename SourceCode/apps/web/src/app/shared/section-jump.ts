/**
 * Scrolls to a section heading and moves focus to it (screen readers announce the section). Used by
 * the right rail's figures; the section menu (`ds-section-menu mode="links"`, increment 200) does
 * the same for its own items.
 */
export function jumpTo(id: string): void {
  const el = document.getElementById(id);
  el?.scrollIntoView({ block: 'start' });
  el?.setAttribute('tabindex', '-1');
  el?.focus();
}
