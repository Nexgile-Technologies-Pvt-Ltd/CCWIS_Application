import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  inject,
  input,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { IconComponent } from '@ccwis/design/angular';
import { ThemeService } from './theme.service';

/**
 * Floating theme picker (increment 81, product owner 2026-10-16): a round button fixed at the bottom
 * right of every page; it opens the list of themes, each with its colours. Escape or a click outside
 * closes it, and focus returns to the button.
 * UI refresh phase 2 (approved 2026-11-09): with `inline` the same settings sit inside the user menu
 * (no floating button); the floating button remains only where there is no user menu (signed out).
 */
@Component({
  selector: 'ccwis-theme-picker',
  imports: [IconComponent, NgTemplateOutlet],
  host: { '[class.inline]': 'inline()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (inline()) {
      <ng-container [ngTemplateOutlet]="settings" />
    } @else if (open()) {
      <div class="panel" role="dialog" aria-modal="false" aria-labelledby="theme-h">
        <ng-container [ngTemplateOutlet]="settings" />
      </div>
    }
    <ng-template #settings>
      <!-- UI refresh 2026-11: the text size for the whole app, remembered in this browser.
           Phase 2 (2026-11-09): a compact segmented control, then the themes as one aligned list. -->
      <div class="group">
        <h2 id="size-h" class="label">Text size</h2>
        <div class="sizes" role="group" aria-labelledby="size-h">
          @for (s of theme.textSizes; track s.id) {
            <button
              type="button"
              [attr.aria-pressed]="theme.textSize().id === s.id"
              (click)="theme.selectTextSize(s.id)"
            >
              {{ s.label }}
            </button>
          }
        </div>
      </div>
      <!-- CW-ASMT-012 (client): the user menu passes [themes]="false", so no theme list there; the
           themes, the agency default theme and a stored pick still apply (ThemeService). -->
      @if (themes()) {
        <div class="group">
          <h2 id="theme-h" class="label">Theme</h2>
          <ul class="themes">
            @for (t of theme.themes; track t.id) {
              <li>
                <button
                  type="button"
                  [attr.data-theme-id]="t.id"
                  [attr.aria-pressed]="theme.current().id === t.id"
                  (click)="pick(t.id)"
                >
                  <span class="swatch" aria-hidden="true">
                    <span [style.background]="t.tokens['--primary']"></span>
                    <span [style.background]="t.tokens['--header']"></span>
                    <span [style.background]="t.tokens['--accent']"></span>
                  </span>
                  <!-- The same words as before; a note in brackets is shown quieter on the same line. -->
                  <span class="name"
                    >{{ nameOf(t.name).main }}
                    @if (nameOf(t.name).note; as n) {
                      <span class="note">{{ ' (' + n + ')' }}</span>
                    }
                  </span>
                  <span class="tick" aria-hidden="true">
                    @if (theme.current().id === t.id) {
                      <ds-icon name="check" [size]="18" />
                    }
                  </span>
                </button>
              </li>
            }
          </ul>
        </div>
      }
    </ng-template>
    @if (!inline()) {
      <button
        #fab
        type="button"
        class="fab"
        [attr.aria-expanded]="open()"
        aria-label="Change the theme and text size"
        title="Theme and text size"
        (click)="toggle()"
      >
        <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path
            fill="currentColor"
            d="M12 3a9 9 0 0 0 0 18c.83 0 1.5-.67 1.5-1.5 0-.39-.15-.74-.39-1.01-.23-.26-.38-.61-.38-.99 0-.83.67-1.5 1.5-1.5H16c2.76 0 5-2.24 5-5 0-4.42-4.03-8-9-8zm-5.5 9c-.83 0-1.5-.67-1.5-1.5S5.67 9 6.5 9 8 9.67 8 10.5 7.33 12 6.5 12zm3-4C8.67 8 8 7.33 8 6.5S8.67 5 9.5 5s1.5.67 1.5 1.5S10.33 8 9.5 8zm5 0c-.83 0-1.5-.67-1.5-1.5S13.67 5 14.5 5s1.5.67 1.5 1.5S15.33 8 14.5 8zm3 4c-.83 0-1.5-.67-1.5-1.5S16.67 9 17.5 9s1.5.67 1.5 1.5-.67 1.5-1.5 1.5z"
          />
        </svg>
      </button>
    }
  `,
  styles: `
    :host {
      position: fixed;
      right: 1.25rem;
      bottom: 1.25rem;
      z-index: 900;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 0.5rem;
    }
    /* Inside the user menu: part of the panel. */
    :host(.inline) {
      position: static;
      display: block;
    }
    .fab {
      width: 3.25rem;
      height: 3.25rem;
      border-radius: 50%;
      border: 2px solid var(--bg);
      background: var(--primary);
      color: var(--bg);
      box-shadow: 0 6px 18px rgb(16 24 40 / 0.28);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .fab:hover {
      background: var(--primary-dark);
    }
    .panel {
      background: var(--bg);
      color: var(--text);
      border: 1px solid var(--line, var(--border));
      border-radius: var(--radius-card);
      box-shadow: 0 12px 32px rgb(16 24 40 / 0.22);
      padding: 0.75rem;
      width: min(20rem, calc(100vw - 2.5rem));
    }
    .group + .group {
      margin-top: 0.75rem;
    }
    .label {
      font-size: 0.8125rem;
      font-weight: 700;
      letter-spacing: 0.01em;
      color: var(--muted);
      margin: 0 0 0.375rem;
    }
    /* Text size: one segmented control, every segment the same size. */
    .sizes {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 2px;
      padding: 2px;
      border: 1px solid var(--control-border, var(--border));
      border-radius: var(--radius-md);
      background: var(--bg-alt);
    }
    .sizes button {
      font: inherit;
      font-size: var(--text-sm);
      font-weight: 600;
      min-height: 2rem;
      padding: 0 0.5rem;
      color: var(--text);
      background: transparent;
      border: 0;
      border-radius: calc(var(--radius-md) - 2px);
      cursor: pointer;
    }
    .sizes button:hover {
      background: var(--bg);
    }
    .sizes button[aria-pressed='true'] {
      background: var(--primary);
      color: var(--on-primary, var(--bg));
    }
    .sizes button:focus-visible,
    .themes button:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 1px;
    }
    /* Themes: one aligned list - swatch, name on one line, a reserved slot for the tick. */
    .themes {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 2px;
    }
    .themes button {
      width: 100%;
      display: grid;
      grid-template-columns: 1.75rem minmax(0, 1fr) 1.125rem;
      align-items: center;
      column-gap: 0.625rem;
      min-height: 2.25rem;
      padding: 0.25rem 0.5rem;
      font: inherit;
      font-size: var(--text-sm);
      text-align: left;
      color: var(--text);
      background: none;
      border: 1px solid transparent;
      border-radius: var(--radius-md);
      cursor: pointer;
    }
    .themes button:hover {
      background: var(--hover, var(--bg-alt));
    }
    .themes button[aria-pressed='true'] {
      background: color-mix(in srgb, var(--primary) 9%, var(--bg));
      border-color: color-mix(in srgb, var(--primary) 40%, var(--bg));
      box-shadow: inset 3px 0 0 var(--primary);
    }
    .swatch {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      width: 1.75rem;
      height: 1.25rem;
      border-radius: var(--radius-sm, 4px);
      overflow: hidden;
      outline: 1px solid color-mix(in srgb, var(--text) 22%, transparent);
      outline-offset: -1px;
    }
    .name {
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .note {
      font-weight: 400;
      color: var(--muted);
    }
    .tick {
      display: inline-flex;
      color: var(--primary-dark, var(--primary));
    }
  `,
})
export class ThemePickerComponent {
  protected readonly theme = inject(ThemeService);
  private readonly host = inject(ElementRef<HTMLElement>);
  /** Inside another panel (the user menu): settings only, no floating button. */
  readonly inline = input(false, { transform: booleanAttribute });
  /** CW-ASMT-012: false leaves the theme list out (text size only). */
  readonly themes = input(true, { transform: booleanAttribute });
  protected readonly open = signal(false);

  /** "Blue (USWDS default)" -> main "Blue", note "USWDS default" (shown quieter; same words). */
  protected nameOf(name: string): { main: string; note: string } {
    const m = /^(.*?)\s*\((.*)\)$/.exec(name);
    return m ? { main: m[1]!, note: m[2]! } : { main: name, note: '' };
  }

  protected toggle(): void {
    this.open.update((o) => !o);
  }

  protected pick(id: string): void {
    this.theme.select(id);
    if (!this.inline()) this.close();
  }

  @HostListener('document:keydown.escape')
  protected close(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.host.nativeElement.querySelector('.fab')?.focus();
  }

  @HostListener('document:click', ['$event'])
  protected outside(event: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.open.set(false);
  }
}
