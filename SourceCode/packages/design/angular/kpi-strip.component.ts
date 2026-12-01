import { booleanAttribute, ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { IconComponent } from './icon.component';
import type { Tone } from './status-chip.component';

let next = 0;

/** One figure in a record's KPI strip. */
export interface StripItem {
  readonly key: string;
  readonly label: string;
  readonly value: string | number;
  readonly tone?: Tone;
  readonly icon?: string;
  /** A short line under the value, e.g. "next Nov 4". */
  readonly hint?: string;
  /** A route to the records behind the figure. */
  readonly link?: string | readonly unknown[];
  /** When true the item is a button and `picked` emits its key (e.g. to open a section). */
  readonly action?: boolean;
}

/**
 * KPI / widget strip (increment 192, docs/design/ux-redesign-2026-11.md): the compact figures a
 * worker scans first on a record — due, overdue, safety, pending approvals and counts. Each item
 * pairs its tone with an icon and words, never colour alone; items may link or act (`picked`).
 * Dashboards with large drill-down tiles keep using `ds-stat-tile` / `ds-kpi-tiles`.
 * `stacked` is the two-column variant for the top of a record's right rail.
 *
 * 2026-11-06 (record mockup approved by the product owner): stacked tiles show the icon, the figure
 * over its words, under the tone's top bar (red overdue, amber due, the rest neutral or their
 * tone), with its icon. `heading` draws the strip in a
 * titled card ("Case at a glance"), at `level` 2 (default) or 3.
 */
@Component({
  selector: 'ds-kpi-strip',
  imports: [NgTemplateOutlet, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.stacked]': 'stacked()' },
  template: `
    @if (heading()) {
      <section class="card" [attr.aria-labelledby]="hid">
        <header>
          @if (level() === 3) {
            <h3 [id]="hid">{{ heading() }}</h3>
          } @else {
            <h2 [id]="hid">{{ heading() }}</h2>
          }
        </header>
        <div class="card-body"><ng-container *ngTemplateOutlet="strip" /></div>
      </section>
    } @else {
      <ng-container *ngTemplateOutlet="strip" />
    }
    <ng-template #strip>
      <ul class="strip" [attr.aria-label]="label()">
        @for (i of items(); track i.key) {
          <li [class]="'item tone-' + (i.tone ?? 'neutral')">
            @if (i.action) {
              <button type="button" class="hit" (click)="picked.emit(i.key)">
                <ng-container *ngTemplateOutlet="body; context: { $implicit: i }" />
              </button>
            } @else if (i.link) {
              <a class="hit" [routerLink]="i.link">
                <ng-container *ngTemplateOutlet="body; context: { $implicit: i }" />
              </a>
            } @else {
              <span class="hit static"
                ><ng-container *ngTemplateOutlet="body; context: { $implicit: i }"
              /></span>
            }
          </li>
        }
      </ul>
    </ng-template>
    <ng-template #body let-i>
      <span class="icon"><ds-icon [name]="i.icon ?? 'insights'" [size]="20" /></span>
      <span class="text">
        <span class="value">{{ i.value }}</span>
        <span class="label">{{ i.label }}</span>
        @if (i.hint) {
          <span class="hint">{{ i.hint }}</span>
        }
      </span>
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
    }
    .strip {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 10.5rem), 1fr));
      gap: var(--space-2);
    }
    :host(.stacked) .strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    :host(.stacked) .value {
      font-size: var(--text-lg);
    }
    .item {
      background: var(--surface);
      border: 1px solid var(--border);
      border-top: 0.25rem solid var(--border);
      border-radius: var(--radius-md);
      box-shadow: var(--elev-1);
      min-width: 0;
    }
    .tone-info {
      border-top-color: var(--info);
    }
    .tone-success {
      border-top-color: var(--success);
    }
    .tone-warning {
      border-top-color: var(--warning);
    }
    .tone-error {
      border-top-color: var(--error);
    }
    .hit {
      display: flex;
      gap: var(--space-2);
      align-items: flex-start;
      width: 100%;
      height: 100%;
      padding: var(--space-2) var(--space-3);
      font: inherit;
      text-align: left;
      color: inherit;
      text-decoration: none;
      background: none;
      border: 0;
      border-radius: var(--radius-md);
      min-height: var(--target-min);
    }
    button.hit,
    a.hit {
      cursor: pointer;
    }
    button.hit:hover,
    a.hit:hover {
      background: var(--surface-raised);
    }
    a.hit .label {
      color: var(--link);
      text-decoration: underline;
    }
    .icon {
      color: var(--muted);
      padding-top: 0.15rem;
    }
    .tone-error .icon {
      color: var(--error);
    }
    .text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .value {
      font-size: var(--text-xl);
      font-weight: 700;
      line-height: var(--leading-tight);
      color: var(--text);
    }
    .label {
      font-size: var(--text-sm);
      font-weight: 600;
    }
    .hint {
      font-size: var(--text-xs);
      color: var(--muted);
    }
    .card {
      background: var(--surface);
      border: 1px solid color-mix(in srgb, var(--border) 60%, var(--bg));
      border-radius: var(--radius-lg);
      box-shadow: var(--elev-card, var(--elev-1));
      overflow: hidden;
    }
    .card header {
      padding: var(--space-2) var(--space-3);
      border-bottom: 1px solid var(--border);
    }
    .card h2,
    .card h3 {
      margin: 0;
      font-size: var(--text-md);
      line-height: var(--leading-tight);
    }
    .card-body {
      padding: var(--space-3);
    }
    /* Stacked (a record's rail): the icon, then the figure over its words (supervisor view mockup). */
    :host(.stacked) .hit {
      padding: var(--space-2);
    }
    :host(.stacked) .label {
      font-weight: 400;
      font-size: var(--text-xs);
    }
  `,
})
export class KpiStripComponent {
  readonly label = input.required<string>();
  readonly items = input.required<readonly StripItem[]>();
  readonly stacked = input(false, { transform: booleanAttribute });
  /** 2026-11-06: the title of the card the strip is drawn in (none: no card). */
  readonly heading = input<string>('');
  readonly level = input<2 | 3>(2);
  protected readonly hid = `ds-kpis-${++next}-h`;
  readonly picked = output<string>();
}
