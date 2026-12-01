import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from './icon.component';
import { SectionCardComponent } from './section-card.component';

/** One useful link (from the agency's `ui.useful-links` configuration). */
export interface UsefulLink {
  readonly label: string;
  /** An `/app/...` path, or an https address (opens in a new tab and says so). */
  readonly url: string;
  readonly icon: string;
}

/**
 * Increment 251 (look kit; "Useful links" of increment 224): the rail card of outlined link tiles,
 * two to a row (2×2 for four links). The links come from configuration only (`ui.useful-links`, edited in
 * a change package; the web app's `ccwis-useful-links` reads them), and the card is hidden when
 * there are none. Links outside the application open in a new tab and say so.
 */
@Component({
  selector: 'ds-useful-links',
  imports: [IconComponent, RouterLink, SectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (links().length) {
      <ds-section-card [heading]="heading()" [level]="level()" dense>
        <ul class="links">
          @for (l of links(); track l.url) {
            <li>
              @if (l.url.startsWith('/app/')) {
                <a class="tile" [routerLink]="l.url"
                  ><ds-icon [name]="l.icon" [size]="18" /><span>{{ l.label }}</span></a
                >
              } @else {
                <a class="tile" [href]="l.url" target="_blank" rel="noopener noreferrer"
                  ><ds-icon [name]="l.icon" [size]="18" /><span
                    >{{ l.label }}<span class="sr-only"> (opens in a new tab)</span></span
                  ></a
                >
              }
            </li>
          }
        </ul>
      </ds-section-card>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    :host:empty {
      display: none;
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    .links {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-2);
    }
    .tile {
      display: flex;
      align-items: center;
      /* Unified pass (board "Useful links"): equal tiles, the label in at most two balanced lines. */
      gap: var(--space-2);
      min-height: 3.5rem;
      padding: var(--space-2);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      color: var(--link);
      font-size: var(--text-sm);
      font-weight: 600;
      line-height: 1.25;
      text-wrap: balance;
      text-decoration: none;
      background: var(--surface);
    }
    .tile ds-icon {
      flex: none;
    }
    .tile > span {
      min-width: 0;
      overflow-wrap: break-word;
    }
    .tile:hover {
      background: var(--primary-subtle);
      text-decoration: underline;
    }
  `,
})
export class UsefulLinksCardComponent {
  readonly heading = input<string>('Useful links');
  readonly level = input<2 | 3>(2);
  readonly links = input<readonly UsefulLink[]>([]);
}
