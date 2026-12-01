import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from '@ccwis/design/angular';
import { UiSettings } from '../ui-settings.service';
import { Disclosure, PANEL_STYLES } from './disclosure';

/**
 * Increment 157 (CJAMS header HELP drop-down, video 1 f0004 at 2m30s): the agency's help pages.
 * The video never opens the menu, so its entries are configuration (`ui.help-links`); the product
 * ships none. Links outside the application open in a new tab.
 */
@Component({
  selector: 'ccwis-help-menu',
  imports: [IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      #toggle
      type="button"
      class="toggle"
      aria-haspopup="true"
      [attr.aria-expanded]="open()"
      aria-controls="help-menu-panel"
      (click)="flip()"
    >
      <ds-icon name="help_outline" [size]="20" />
      <span class="label">Help</span>
      <ds-icon class="chevron" [name]="open() ? 'expand_less' : 'expand_more'" [size]="16" />
    </button>
    @if (open()) {
      <div id="help-menu-panel" class="panel" role="region" aria-label="Help">
        <h2>Help</h2>
        @if (ui.helpLinks().length) {
          <ul>
            @for (l of ui.helpLinks(); track l.url) {
              <li>
                @if (l.url.startsWith('/app/')) {
                  <a [routerLink]="l.url" (click)="close()">{{ l.label }}</a>
                } @else {
                  <a [href]="l.url" target="_blank" rel="noopener noreferrer"
                    >{{ l.label }}<span class="sr-only"> (opens in a new tab)</span></a
                  >
                }
              </li>
            }
          </ul>
        } @else {
          <p class="ds-muted">Your agency has not added help pages yet. Use Contact Support for help.</p>
        }
      </div>
    }
  `,
  styles: `
    ${PANEL_STYLES}
    li {
      padding: 0.3rem 0;
    }
    p {
      margin: 0;
    }
  `,
})
export class HelpMenuComponent extends Disclosure {
  protected readonly ui = inject(UiSettings);
}

/**
 * Increment 157 (CJAMS "Contact Support" drop-down tab on every page, video 1 f0002 onwards): the
 * agency's help desk. The video never opens the tab; the sign-in page shows the help desk e-mail,
 * so the panel shows the e-mail, telephone and hours each agency configures (`ui.layout`).
 */
@Component({
  selector: 'ccwis-support-menu',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      #toggle
      type="button"
      class="toggle"
      aria-haspopup="true"
      [attr.aria-expanded]="open()"
      aria-controls="support-menu-panel"
      (click)="flip()"
    >
      <ds-icon name="support" [size]="20" />
      <span class="label">Contact Support</span>
      <ds-icon class="chevron" [name]="open() ? 'expand_less' : 'expand_more'" [size]="16" />
    </button>
    @if (open()) {
      <div id="support-menu-panel" class="panel" role="region" aria-label="Contact Support">
        <h2>Contact Support</h2>
        @if (ui.support(); as s) {
          @if (s.email || s.phone) {
            <dl>
              @if (s.email) {
                <dt>E-mail</dt>
                <dd>
                  <a [href]="'mailto:' + s.email">{{ s.email }}</a>
                </dd>
              }
              @if (s.phone) {
                <dt>Telephone</dt>
                <dd>
                  <a [href]="'tel:' + s.phone">{{ s.phone }}</a>
                </dd>
              }
              @if (s.hours) {
                <dt>Hours</dt>
                <dd>{{ s.hours }}</dd>
              }
            </dl>
          } @else {
            <p class="ds-muted">Your agency has not set up its help desk contact yet. Ask your supervisor.</p>
          }
        }
      </div>
    }
  `,
  styles: `
    ${PANEL_STYLES}
    dl {
      margin: 0;
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 0.25rem 0.75rem;
    }
    dt {
      font-weight: 600;
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    p {
      margin: 0;
    }
  `,
})
export class SupportMenuComponent extends Disclosure {
  protected readonly ui = inject(UiSettings);
}
