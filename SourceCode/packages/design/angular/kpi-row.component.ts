import { booleanAttribute, ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { IconComponent } from './icon.component';
import { type KitTone, kitTone } from './look';
import { StatTileComponent } from './stat-tile.component';

/** One tile of a KPI row. */
export interface KpiRowTile {
  readonly key: string;
  readonly label: string;
  /** The figure; a page shows the row only once its source has loaded (a failure is not zero). */
  readonly value: string | number;
  /** A short line under the value, e.g. "Act on these first". */
  readonly hint?: string;
  readonly tone?: KitTone;
  readonly icon?: string;
}

/**
 * Increment 251 (look kit; the four tinted tiles of increment 224): a row of large KPI tiles. Each
 * is a `ds-stat-tile` in its tone (danger, warning, info, success or neutral) with an icon, the
 * label, the value and a hint.
 *
 * - With `selectable` every tile is a button with a chevron and `aria-pressed`; `picked` emits its
 *   key, and the page shows the records behind it (the Workspace drill-down).
 * - Without it the tiles are figures only.
 * - `label` names the row as a group ("This list at a glance"); leave it empty for no group.
 * - Four columns on a wide screen, two below 80rem and one on a phone. `fit` instead fits as many
 *   12rem tiles as there is room for (a list page's figures).
 * - Mockups 2026-11-06 (append): `stacked` draws the Workspace card of the approved mockup: a
 *   small icon before the label, the chevron at the top right, the figure and the hint under it.
 *   Same names, order and `aria-pressed` as the tile; off by default.
 */
@Component({
  selector: 'ds-kpi-row',
  imports: [IconComponent, NgTemplateOutlet, StatTileComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.fit]': 'fit()' },
  template: `
    <div class="tiles" [attr.role]="label() ? 'group' : null" [attr.aria-label]="label() || null">
      @for (t of tiles(); track t.key) {
        @if (stacked()) {
          @if (selectable()) {
            <button
              type="button"
              [class]="'card tone-' + tone(t) + (selected() === t.key ? ' selected' : '')"
              [attr.aria-pressed]="selected() === t.key"
              (click)="picked.emit(t.key)"
            >
              <ng-container [ngTemplateOutlet]="body" [ngTemplateOutletContext]="{ $implicit: t }" />
              <span class="sr-only">. Show these records below.</span>
              <ds-icon class="chevron" name="chevron_right" [size]="18" />
            </button>
          } @else {
            <div [class]="'card tone-' + tone(t)">
              <ng-container [ngTemplateOutlet]="body" [ngTemplateOutletContext]="{ $implicit: t }" />
            </div>
          }
        } @else if (selectable()) {
          <ds-stat-tile
            [label]="t.label"
            [value]="t.value"
            [context]="t.hint ?? ''"
            [tone]="tone(t)"
            [icon]="t.icon ?? 'insights'"
            selectable
            [selected]="selected() === t.key"
            (picked)="picked.emit(t.key)"
          />
        } @else {
          <ds-stat-tile
            [label]="t.label"
            [value]="t.value"
            [context]="t.hint ?? ''"
            [tone]="tone(t)"
            [icon]="t.icon ?? 'insights'"
          />
        }
      }
    </div>
    <ng-template #body let-t>
      <span class="label"
        ><ds-icon class="icon" [name]="t.icon ?? 'insights'" [size]="16" />{{ t.label }}</span
      >
      <span class="value">{{ t.value }}</span>
      @if (t.hint) {
        <span class="hint">{{ t.hint }}</span>
      }
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
    }
    .tiles {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: var(--space-3);
    }
    :host(.fit) .tiles {
      grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    }
    @media (max-width: 79.99rem) {
      :host(:not(.fit)) .tiles {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    @media (max-width: 30rem) {
      :host(:not(.fit)) .tiles {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    .card {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: var(--space-2);
      width: 100%;
      min-height: 7.5rem;
      height: 100%;
      padding: var(--space-4) var(--space-8) var(--space-4) var(--space-4);
      font: inherit;
      text-align: left;
      color: var(--text);
      background: var(--surface);
      border: 1px solid var(--border);
      border-left: 0.25rem solid var(--info);
      border-radius: var(--radius-card, 8px);
      box-shadow: var(--elev-card, var(--elev-1));
    }
    button.card {
      cursor: pointer;
      transition: box-shadow 0.15s ease, border-color 0.15s ease, transform 0.15s ease;
    }
    button.card:hover {
      border-color: var(--primary);
      box-shadow: var(--elev-2);
      transform: translateY(-1px);
    }
    button.card:focus-visible {
      outline: 3px solid var(--focus);
      outline-offset: 2px;
    }
    button.card.selected {
      outline: 0.2rem solid var(--primary);
      outline-offset: 1px;
    }
    .tone-info {
      background: color-mix(in srgb, var(--info-subtle) 60%, var(--surface));
      border-left-color: var(--info);
    }
    .tone-error {
      background: color-mix(in srgb, var(--error-subtle) 60%, var(--surface));
      border-left-color: var(--error);
    }
    .tone-warning {
      background: color-mix(in srgb, var(--warning-subtle) 60%, var(--surface));
      border-left-color: var(--warning);
    }
    .tone-success {
      background: color-mix(in srgb, var(--success-subtle) 60%, var(--surface));
      border-left-color: var(--success);
    }
    .tone-neutral {
      border-left-color: var(--muted);
    }
    .label {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-height: 1.25rem;
      font-size: var(--text-sm);
      font-weight: 700;
      line-height: var(--leading-tight);
    }
    .label .icon {
      flex: 0 0 auto;
      color: var(--muted);
    }
    .value {
      font-size: var(--text-2xl);
      font-weight: 700;
      line-height: var(--leading-tight);
      font-variant-numeric: tabular-nums;
    }
    .hint {
      font-size: var(--text-xs);
      line-height: var(--leading-normal);
      color: var(--muted);
    }
    @media (prefers-reduced-motion: reduce) {
      button.card {
        transition: none;
      }
      button.card:hover {
        transform: none;
      }
    }
    .chevron {
      position: absolute;
      top: var(--space-3);
      right: var(--space-3);
      color: var(--muted);
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  `,
})
export class KpiRowComponent {
  readonly tiles = input.required<readonly KpiRowTile[]>();
  /** The group's accessible name; '' for no group. */
  readonly label = input<string>('');
  readonly selectable = input(false, { transform: booleanAttribute });
  /** The key of the chosen tile (selectable rows). */
  readonly selected = input<string | null>(null);
  readonly fit = input(false, { transform: booleanAttribute });
  /** Mockups 2026-11-06 (append): the Workspace card look (icon before the label, chevron top right). */
  readonly stacked = input(false, { transform: booleanAttribute });
  readonly picked = output<string>();
  protected tone(t: KpiRowTile) {
    return kitTone(t.tone ?? 'info');
  }
}
