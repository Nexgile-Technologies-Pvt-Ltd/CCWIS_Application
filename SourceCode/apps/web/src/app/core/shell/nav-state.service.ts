import { computed, effect, inject, Injectable, signal, untracked, type Provider } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { LAYOUT_PREF_STORE, LayoutState, type LayoutPrefStore } from '@ccwis/design/angular';
import { filter, map } from 'rxjs';
import { SessionService } from '../session/session.service';
import { activeGroupId, activeItemLink, navCollapsed, visibleGroups, visibleQuickActions } from './main-nav';

/**
 * Increment 199: the state of the LEFT application navigation, shared by the side navigation and
 * the phone Menu. The groups and destinations come from `main-nav.ts` (one source), filtered by the
 * session's permissions.
 *
 * Collapsed (icons only) follows `navCollapsed`: on record pages and at tablet widths the
 * navigation collapses by itself, and the user can still expand it for the moment; elsewhere the
 * user's own choice applies and is remembered per user.
 */
@Injectable({ providedIn: 'root' })
export class NavState {
  private readonly session = inject(SessionService);
  private readonly layout = inject(LayoutState);
  private readonly router = inject(Router);
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map((e) => (e as NavigationEnd).urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  readonly groups = computed(() => {
    this.session.session();
    return visibleGroups((p, l) => this.session.can(p, l));
  });
  readonly active = computed(() => activeGroupId(this.url(), this.groups()));
  /** Increment 224: the one destination that is the current page (its link). */
  readonly current = computed(() => activeItemLink(this.url(), this.groups()));
  /** Increment 224: the Quick Actions the user may use. */
  readonly quickActions = computed(() => {
    this.session.session();
    return visibleQuickActions((p, l) => this.session.can(p, l));
  });
  /**
   * Increment 224: which expandable groups are open. The group of the current page opens by itself
   * when the user arrives there; otherwise each stays as the user left it (until reload).
   */
  private readonly opened = signal<ReadonlyMap<string, boolean>>(new Map());
  isOpen(id: string): boolean {
    // Mockups 2026-11-06: a group marked open by default (Cases) shows its destinations until closed.
    return this.opened().get(id) ?? this.groups().find((g) => g.id === id)?.openByDefault ?? false;
  }
  toggleGroup(id: string): void {
    this.opened.set(new Map(this.opened()).set(id, !this.isOpen(id)));
  }
  /** Increment 224: whether the Quick Actions card is open (open by default; until reload). */
  readonly quickOpen = signal(true);
  /** True where the navigation collapses by itself (a record page, or a tablet width). */
  readonly auto = computed(() => this.layout.recordPage() || this.layout.tablet());
  /** A choice made where the navigation collapses by itself; it lasts until that changes. */
  private readonly override = signal<boolean | null>(null);
  readonly collapsed = computed(() =>
    navCollapsed({ auto: this.auto(), override: this.override(), pref: this.layout.navCollapsedPref() }),
  );

  constructor() {
    effect(() => {
      this.auto();
      this.override.set(null);
    });
    effect(() => {
      const id = this.active();
      if (id) this.opened.set(new Map(untracked(this.opened)).set(id, true));
    });
  }

  toggle(): void {
    const collapsed = !this.collapsed();
    if (this.auto()) {
      this.override.set(collapsed);
    } else {
      this.override.set(null);
      this.layout.setNavCollapsed(collapsed);
    }
  }
}

/**
 * The layout choices (navigation collapsed, rail open) remembered per signed-in user in the
 * browser's storage. Storage may be missing or refuse access (private windows, policies): every
 * call is wrapped, and the layout then simply forgets the choice on reload.
 */
export function provideLayoutPrefs(): Provider {
  return {
    provide: LAYOUT_PREF_STORE,
    useFactory: (): LayoutPrefStore => {
      const session = inject(SessionService);
      const window = inject(DOCUMENT).defaultView;
      const key = (name: string): string | null => {
        const user = session.session()?.userId;
        return user ? `ccwis.layout.${user}.${name}` : null;
      };
      return {
        read(name) {
          const k = key(name);
          try {
            return k ? (window?.localStorage.getItem(k) ?? null) : null;
          } catch {
            return null;
          }
        },
        write(name, value) {
          const k = key(name);
          try {
            if (k) window?.localStorage.setItem(k, value);
          } catch {
            /* no storage: the choice lasts until reload */
          }
        },
      };
    },
  };
}
