import { ChangeDetectionStrategy, Component, computed, effect, HostListener, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { RouterLink, RouterOutlet } from '@angular/router';
import {
  DatePickerService,
  FormAssistService,
  SectionExpanderService,
  IconComponent,
  LayoutState,
  ToastHostComponent,
  ConfirmHostComponent,
} from '@ccwis/design/angular';
import { AuthSession } from './core/auth/auth';
import { UserMenuComponent } from './shared/user-menu.component';
import { IdleWarningComponent } from './core/session/idle-warning.component';
import { SessionService } from './core/session/session.service';
import { ThemePickerComponent } from './core/theme/theme-picker.component';
import { ThemeService } from './core/theme/theme.service';
import { UiSettings } from './core/ui-settings.service';
import { HelpMenuComponent, SupportMenuComponent } from './core/shell/help-menus.component';
import { NotificationBellComponent } from './core/shell/notification-bell.component';
import { GlobalSearchBoxComponent } from './core/shell/global-search-box.component';
import { SideNavComponent } from './core/shell/side-nav.component';
import { PhoneNavComponent } from './core/shell/phone-nav.component';

/**
 * Application shell: skip link, banner, the compact agency header (with the phone Menu), the LEFT
 * application navigation (increment 199, core/shell/side-nav; destinations in core/shell/main-nav),
 * the main landmark and the footer.
 */
@Component({
  selector: 'ccwis-root',
  imports: [
    ToastHostComponent,
    ConfirmHostComponent,
    IdleWarningComponent,
    RouterOutlet,
    RouterLink,
    IconComponent,
    ThemePickerComponent,
    UserMenuComponent,
    HelpMenuComponent,
    SupportMenuComponent,
    NotificationBellComponent,
    GlobalSearchBoxComponent,
    SideNavComponent,
    PhoneNavComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent {
  protected readonly theme = inject(ThemeService);
  protected readonly session = inject(SessionService);
  protected readonly auth = inject(AuthSession);
  private readonly ui = inject(UiSettings);

  constructor() {
    // UI refresh 2026-11: the themed date picker (month and year dropdowns) on every date field.
    inject(DatePickerService).start();
    // UI refresh 2026-11: sticky Save/Submit with "N required left" on long forms, expandable field
    // groups, and short dialog forms that explain what is missing before they save.
    inject(FormAssistService).start();
    // 2026-11-09: expanders on long record sections (each card or titled block opens and closes).
    inject(SectionExpanderService).start();
    // Increment 157: the help desk and help pages for the header, once signed in.
    effect(() => {
      if (this.session.session()) void this.ui.load();
    });
    // Increment 199: the signed-in user's remembered layout (navigation collapsed, rail open).
    const layout = inject(LayoutState);
    effect(() => {
      if (this.session.session()?.userId !== undefined) layout.load();
    });
  }
  private readonly doc = inject(DOCUMENT);

  /**
   * Increment 224 (intake redesign): Ctrl+K (Cmd+K on a Mac) focuses the header search box, for users
   * who have it. Without the box the keys do what the browser does.
   */
  @HostListener('document:keydown', ['$event'])
  protected onKey(e: KeyboardEvent): void {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
    const box = this.doc.getElementById('header-q');
    if (!box) return;
    e.preventDefault();
    box.focus();
  }

  /** Increment 164: the header search box, for users who may search. */
  protected readonly canSearch = computed(() => {
    this.session.session();
    return this.session.can('search.global.read', 'read');
  });
}
