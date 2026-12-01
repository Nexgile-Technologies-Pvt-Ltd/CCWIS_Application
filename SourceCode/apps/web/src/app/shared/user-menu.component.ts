import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { AvatarComponent, IconComponent } from '@ccwis/design/angular';
import type { SessionView } from '../core/session/session.service';
import { ThemePickerComponent } from '../core/theme/theme-picker.component';

/**
 * The user menu (increment 112): the signed-in user's name opens a menu with who they are (roles,
 * team, email, agency), My profile (increment 198: the role title and what the user can access) and
 * Sign out. UI refresh phase 2: also the text size (CW-ASMT-012: the theme list is not offered here).
 * Keyboard: Enter or Space opens it, Escape closes it and returns focus to the button.
 */
@Component({
  selector: 'ccwis-user-menu',
  imports: [AvatarComponent, IconComponent, RouterLink, ThemePickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      #toggle
      type="button"
      class="who"
      aria-haspopup="true"
      [attr.aria-expanded]="open()"
      aria-controls="user-menu-panel"
      (click)="open.set(!open())"
    >
      <ds-avatar [name]="session().displayName" [small]="true" />
      <span class="who-name">{{ session().displayName }}</span>
      <ds-icon class="chevron" [name]="open() ? 'expand_less' : 'expand_more'" [size]="16" />
    </button>
    @if (open()) {
      <div id="user-menu-panel" class="panel" role="region" aria-label="Your account">
        <!-- UI refresh 2026-11: an identity header, aligned label/value rows, actions as rows. -->
        <div class="id">
          <ds-avatar [name]="session().displayName" />
          <p class="name">{{ session().displayName }}</p>
        </div>
        <dl>
          @if (session().profile?.roleNames?.length) {
            <dt><ds-icon name="account_circle" [size]="16" />Role</dt>
            <dd>{{ session().profile!.roleNames[0] }}</dd>
          }
          @if (session().profile?.team) {
            <dt><ds-icon name="groups" [size]="16" />Team</dt>
            <dd>{{ session().profile!.team }}</dd>
          }
          @if (session().profile?.email) {
            <dt><ds-icon name="mail" [size]="16" />Email</dt>
            <dd>{{ session().profile!.email }}</dd>
          }
          <dt><ds-icon name="info" [size]="16" />Agency</dt>
          <dd>{{ session().agencyName }}</dd>
        </dl>
        <!-- CW-ASMT-012 (client): text size only; the theme list is not offered in the user menu. -->
        <div class="display"><ccwis-theme-picker inline [themes]="false" /></div>
        <div class="actions">
          <a class="profile" routerLink="/app/profile" (click)="open.set(false)">
            <ds-icon name="person" [size]="18" /> My profile
          </a>
          <button type="button" class="signout" (click)="signOut.emit()">
            <ds-icon name="logout" [size]="18" /> Sign out
          </button>
        </div>
      </div>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: inline-block;
    }
    .who {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      font: inherit;
      font-weight: 600;
      color: inherit;
      background: none;
      border: 1px solid transparent;
      border-radius: var(--radius-md);
      min-height: 2.5rem;
      padding: 0.15rem 0.4rem;
      white-space: nowrap;
      cursor: pointer;
    }
    /* Increment 224: a ring in the header text colour keeps the avatar visible on the dark header. */
    .who ds-avatar {
      display: inline-flex;
      border-radius: 50%;
      box-shadow: 0 0 0 2px currentColor;
    }
    /* Increment 195: the compact header's quiet tint on hover; a frame while open. */
    .who:hover {
      background: color-mix(in srgb, currentColor 10%, transparent);
    }
    .who[aria-expanded='true'] {
      background: color-mix(in srgb, currentColor 10%, transparent);
      border-color: currentColor;
    }
    /* Global alignment pass: on narrower desktops and tablets a long name is shortened with an
       ellipsis, so the header never runs past the window (the full name stays the button's name). */
    @media (max-width: 80rem) {
      .who-name {
        max-width: 9rem;
        overflow: hidden;
        text-overflow: ellipsis;
      }
    }
    /* On a phone the name folds into the avatar; it stays the button's accessible name. */
    @media (max-width: 40rem) {
      .chevron {
        display: none;
      }
      .who {
        padding: 0.15rem 0.2rem;
      }
      .who-name {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
    }
    .panel {
      position: absolute;
      right: 0;
      top: calc(100% + 0.4rem);
      z-index: 50;
      width: min(21rem, calc(100vw - 2rem));
      background: var(--bg);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      box-shadow: var(--elev-3);
      padding: 0;
      overflow-x: hidden;
      overflow-y: auto;
      max-height: calc(100vh - 5rem);
      border-color: var(--line, var(--border));
    }
    .id {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.75rem 1rem;
      background: var(--surface-raised, var(--bg));
      border-bottom: 1px solid var(--line, var(--border));
    }
    .name {
      font-weight: 700;
      font-size: var(--text-md);
      margin: 0;
      overflow-wrap: anywhere;
    }
    dl {
      margin: 0;
      padding: 0.625rem 1rem;
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      gap: 0.375rem 1rem;
      font-size: var(--text-sm);
    }
    dt {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      font-weight: 600;
      color: var(--muted);
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    /* Phase 2: Display preferences as their own band between the account details and the actions. */
    .display {
      padding: 0.75rem 1rem 0.875rem;
      border-top: 1px solid var(--line, var(--border));
    }
    /* My profile and Sign out side by side: one short row. */
    .actions {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.5rem;
      padding: 0.75rem 1rem;
      border-top: 1px solid var(--line, var(--border));
      background: var(--surface-raised, var(--bg-alt));
    }
    .profile {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.4rem;
      min-height: 2.25rem;
      padding: 0.3rem 0.75rem;
      border: 1px solid var(--control-border, currentColor);
      border-radius: var(--radius-sm, var(--radius));
      background: var(--bg);
      font-weight: 600;
      color: var(--link, inherit);
      text-decoration: none;
    }
    .signout {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      font: inherit;
      font-weight: 600;
      border: 1px solid var(--control-border, currentColor);
      color: inherit;
      border-radius: var(--radius-sm, var(--radius));
      min-height: 2.25rem;
      padding: 0.3rem 0.75rem;
      cursor: pointer;
      justify-content: center;
      background: var(--bg);
    }
    .profile:hover,
    .signout:hover {
      background: var(--hover, var(--bg-alt));
    }
  `,
})
export class UserMenuComponent {
  private readonly host = inject(ElementRef<HTMLElement>);
  readonly session = input.required<SessionView>();
  readonly signOut = output<void>();
  protected readonly open = signal(false);
  private readonly toggle = viewChild.required<ElementRef<HTMLButtonElement>>('toggle');

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.toggle().nativeElement.focus();
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(e: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(e.target as Node)) this.open.set(false);
  }
}
