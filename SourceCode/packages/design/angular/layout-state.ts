import { computed, inject, Injectable, InjectionToken, signal, type Signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
export { railOpen } from './layout-rules';

/**
 * Increment 199: the page-layout state the app shell and the layouts share (left app navigation,
 * right rail). The design system knows nothing about users: the app provides a `LayoutPrefStore`
 * that remembers a choice per signed-in user. Without one (or without storage) choices last until
 * the page is reloaded.
 */
export interface LayoutPrefStore {
  read(key: string): string | null;
  write(key: string, value: string): void;
}

export const LAYOUT_PREF_STORE = new InjectionToken<LayoutPrefStore>('ds.layout-pref-store');

/** Wide desktop: from 80rem (1280px) the app navigation and the rail show expanded by default. */
export const WIDE_QUERY = '(min-width: 80rem)';
/** Phones: below 48rem (768px) there is no side navigation and the page is one column. */
export const PHONE_QUERY = '(max-width: 47.99rem)';

@Injectable({ providedIn: 'root' })
export class LayoutState {
  private readonly store = inject(LAYOUT_PREF_STORE, { optional: true });
  private readonly window = inject(DOCUMENT).defaultView;
  /** True from 80rem (1280px). */
  readonly wide = this.media(WIDE_QUERY, true);
  /** True below 48rem (768px). */
  readonly phone = this.media(PHONE_QUERY, false);
  /** Tablet and small laptop widths, 768 to 1279px. */
  readonly tablet = computed(() => !this.wide() && !this.phone());

  private readonly records = signal(0);
  /** True while a record page (a `ds-record-layout`) is shown. */
  readonly recordPage = computed(() => this.records() > 0);

  /** The user's remembered choice for the app navigation (true: collapsed), or null. */
  readonly navCollapsedPref = signal<boolean | null>(null);
  /** The user's remembered choice for the right rail (true: open), or null. */
  readonly railOpenPref = signal<boolean | null>(null);
  /**
   * Whether a record's vertical section menu shows as icons and marks only (true), remembered per
   * user. Expanded by default.
   */
  readonly menuCollapsed = signal(false);
  /** Section menus that can collapse (the record layout shows its toggle only then). */
  private readonly collapsibleMenus = signal(0);
  readonly menuCanCollapse = computed(() => this.collapsibleMenus() > 0);

  /** Re-reads the remembered choices (the app calls it when the signed-in user changes). */
  load(): void {
    this.navCollapsedPref.set(flag(this.store?.read('nav-collapsed')));
    this.railOpenPref.set(flag(this.store?.read('rail-open')));
    this.menuCollapsed.set(flag(this.store?.read('menu-collapsed')) ?? false);
  }

  setMenuCollapsed(collapsed: boolean): void {
    this.menuCollapsed.set(collapsed);
    this.store?.write('menu-collapsed', String(collapsed));
  }

  /** A section menu that supports the collapsed form registers while it is shown. */
  registerCollapsibleMenu(): () => void {
    this.collapsibleMenus.update((n) => n + 1);
    return () => this.collapsibleMenus.update((n) => Math.max(0, n - 1));
  }

  setNavCollapsed(collapsed: boolean): void {
    this.navCollapsedPref.set(collapsed);
    this.store?.write('nav-collapsed', String(collapsed));
  }

  setRailOpen(open: boolean): void {
    this.railOpenPref.set(open);
    this.store?.write('rail-open', String(open));
  }

  enterRecord(): void {
    this.records.update((n) => n + 1);
  }

  leaveRecord(): void {
    this.records.update((n) => Math.max(0, n - 1));
  }

  private media(query: string, fallback: boolean): Signal<boolean> {
    const list = this.window?.matchMedia?.(query);
    const value = signal(list ? list.matches : fallback);
    list?.addEventListener?.('change', (e) => value.set(e.matches));
    return value.asReadonly();
  }
}

function flag(value: string | null | undefined): boolean | null {
  return value === 'true' ? true : value === 'false' ? false : null;
}
