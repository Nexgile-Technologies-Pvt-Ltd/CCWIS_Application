import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent, type StripItem } from '@ccwis/design/angular';

/**
 * Unified refinement pass (board panel 1, "My caseload"): a Workspace card's figures as one
 * horizontal strip of big numbers, the words under each number and a hairline between figures.
 * It takes the same items as the record KPI strip (`StripItem`), so the figures, tones, icons and
 * links are unchanged; on a narrow card the figures wrap two or three to a row. Presentation only.
 */
@Component({
  selector: 'ccwis-figure-strip',
  imports: [IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="figs" [attr.aria-label]="label()">
      @for (i of items(); track i.key) {
        <li [class]="'fig tone-' + (i.tone ?? 'neutral')">
          @if (i.link) {
            <a class="hit" [routerLink]="i.link">
              <span class="value">{{ i.value }}</span>
              <span class="label"><ds-icon [name]="i.icon ?? 'insights'" [size]="16" />{{ i.label }}</span>
            </a>
          } @else {
            <span class="hit">
              <span class="value">{{ i.value }}</span>
              <span class="label"><ds-icon [name]="i.icon ?? 'insights'" [size]="16" />{{ i.label }}</span>
            </span>
          }
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
    }
    .figs {
      list-style: none;
      margin: 0;
      padding: var(--space-1) 0;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 5rem), 1fr));
      row-gap: var(--space-3);
    }
    .fig {
      min-width: 0;
      padding: var(--space-1) var(--space-2);
      border-left: 1px solid var(--line-soft, var(--border));
    }
    .fig:first-child {
      border-left: 0;
    }
    .hit {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-1);
      min-height: var(--target-min);
      text-align: center;
      color: var(--text);
      text-decoration: none;
    }
    a.hit:hover .label {
      text-decoration: underline;
    }
    .value {
      font-size: var(--text-2xl);
      font-weight: 700;
      line-height: var(--leading-tight);
      font-variant-numeric: tabular-nums;
    }
    .label {
      display: block;
      font-size: var(--text-sm);
      line-height: 1.3;
      color: var(--muted);
      text-wrap: balance;
    }
    .label ds-icon {
      display: inline-block;
      margin-right: 0.25rem;
      vertical-align: -0.2em;
      color: var(--muted);
    }
    .tone-info .label ds-icon {
      color: var(--info);
    }
    .tone-success .label ds-icon {
      color: var(--success);
    }
    .tone-warning .label ds-icon {
      color: var(--warning);
    }
    .tone-error .value,
    .tone-error .label ds-icon {
      color: var(--error);
    }
  `,
})
export class FigureStripComponent {
  readonly label = input.required<string>();
  readonly items = input<readonly StripItem[]>([]);
}
