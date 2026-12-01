import { booleanAttribute, ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { IconComponent } from './icon.component';
import { type KitTone, kitTone } from './look';

/**
 * Stat tile (prototype redesign workspace): label, value, short context and a drill-down to the
 * records behind the number (engineering-standard §5a "Shared KPI"). With `selectable` (increment
 * 81) the whole tile is a button: choosing it shows its records below, in the shared grid.
 *
 * Increment 224 (intake redesign): a tinted tile in its tone (the subtle tone fill, a tone frame
 * and a thicker left edge), the icon on the left, and a chevron when the tile acts or links. The
 * label comes first in the reading order, so the tile's name still starts with it. `compact` is the
 * smaller tile for rows of six (list status tiles).
 */
@Component({
  selector: 'ds-stat-tile',
  imports: [NgTemplateOutlet, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.compact]': 'compact()' },
  template: `
    @if (selectable()) {
      <button
        type="button"
        [class]="'tile tone-' + toneClass() + (selected() ? ' selected' : '')"
        [attr.aria-pressed]="selected()"
        (click)="picked.emit()"
      >
        <ng-container *ngTemplateOutlet="body" />
        <span class="sr-only">. Show these records below.</span>
        <ds-icon class="chevron" name="chevron_right" [size]="20" />
      </button>
    } @else if (action()) {
      <button type="button" [class]="'tile tone-' + toneClass()" (click)="picked.emit()">
        <ng-container *ngTemplateOutlet="body" />
        <span class="sr-only">. {{ action() }}</span>
        <ds-icon class="chevron" name="chevron_right" [size]="20" />
      </button>
    } @else {
      <div [class]="'tile tone-' + toneClass()">
        <ng-container *ngTemplateOutlet="body" />
        @if (link()) {
          <a class="more" [routerLink]="link()"
            >{{ note() }}<span class="sr-only"> ({{ label() }})</span></a
          >
        }
      </div>
    }
    <ng-template #body>
      <span class="icon"><ds-icon [name]="icon()" [size]="compact() ? 20 : 26" /></span>
      <span class="text">
        <span class="label">{{ label() }}</span>
        <span class="value">{{ value() }}</span>
        @if (!link() || selectable()) {
          <span class="context">{{ note() }}</span>
        }
      </span>
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
    }
    .tile {
      position: relative;
      display: flex;
      align-items: center;
      gap: var(--space-3);
      height: 100%;
      width: 100%;
      padding: 0.85rem 1rem;
      font: inherit;
      text-align: left;
      color: var(--text);
      background: var(--surface);
      border: 1px solid var(--line, var(--border));
      border-left: 0.3rem solid var(--info);
      border-radius: var(--radius-card, 12px);
      box-shadow: var(--elev-card, var(--elev-1));
    }
    button.tile {
      cursor: pointer;
      transition:
        box-shadow 0.15s ease,
        transform 0.15s ease;
    }
    button.tile:hover {
      box-shadow: var(--elev-2);
      transform: translateY(-1px);
    }
    button.tile.selected {
      outline: 0.2rem solid var(--primary);
      outline-offset: 1px;
    }
    /* UI refresh 2026-11: a soft frame in the tone; the full-strength tone stays on the left stripe. */
    .tone-info {
      background: var(--info-subtle);
      border-color: color-mix(in srgb, var(--info) 35%, var(--surface));
      border-left-color: var(--info);
    }
    .tone-error {
      background: var(--error-subtle);
      border-color: color-mix(in srgb, var(--error) 35%, var(--surface));
      border-left-color: var(--error);
    }
    .tone-warning {
      background: var(--warning-subtle);
      border-color: color-mix(in srgb, var(--warning) 45%, var(--surface));
      border-left-color: var(--warning);
    }
    .tone-success {
      background: var(--success-subtle);
      border-color: color-mix(in srgb, var(--success) 35%, var(--surface));
      border-left-color: var(--success);
    }
    .tone-neutral {
      border-left-color: var(--muted);
    }
    .icon {
      flex: none;
      display: inline-flex;
      color: var(--info);
    }
    .tone-error .icon {
      color: var(--error);
    }
    .tone-success .icon {
      color: var(--success);
    }
    .tone-warning .icon,
    .tone-neutral .icon {
      color: var(--text);
    }
    .text {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 0.1rem;
      min-width: 0;
    }
    .label {
      font-size: var(--text-sm);
      font-weight: 700;
    }
    .value {
      font-size: 2rem;
      font-weight: 700;
      line-height: 1.1;
      letter-spacing: -0.02em;
      font-variant-numeric: tabular-nums;
    }
    .context {
      font-size: var(--text-sm);
      color: var(--muted);
    }
    .more {
      position: absolute;
      right: 1rem;
      bottom: 0.75rem;
      font-size: var(--text-sm);
      color: var(--link);
    }
    .chevron {
      flex: none;
      color: var(--muted);
    }
    :host(.compact) .tile {
      padding: 0.5rem 0.55rem;
      gap: var(--space-2);
      align-items: flex-start;
    }
    :host(.compact) .value {
      font-size: var(--text-xl);
    }
    :host(.compact) .label,
    :host(.compact) .context {
      font-size: var(--text-xs);
    }
    :host(.compact) .chevron {
      display: none;
    }
    :host(.compact) .icon {
      margin-top: 0.1rem;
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
export class StatTileComponent {
  readonly label = input.required<string>();
  readonly value = input.required<string | number>();
  readonly context = input<string>('');
  /** Increment 251: a kit tone; `danger` draws as `error`. */
  readonly tone = input<KitTone>('info');
  protected toneClass(): string {
    return kitTone(this.tone());
  }
  readonly icon = input<string>('insights');
  readonly link = input<string>('');
  /** Increment 251 (look kit): the hint under the value; the same as `context`. */
  readonly hint = input<string>('');
  protected note(): string {
    return this.context() || this.hint();
  }
  /** Increment 81: the tile is a button that shows its records below (`picked`). */
  readonly selectable = input(false, { transform: booleanAttribute });
  readonly selected = input<boolean>(false);
  /** Increment 224: the smaller tile for a row of six. */
  readonly compact = input(false, { transform: booleanAttribute });
  readonly picked = output<void>();
  /**
   * Increment 244: the tile is a button that opens the section behind the figure (`picked`); the
   * words are spoken after the tile's own, e.g. "Open the Court section".
   */
  readonly action = input<string>('');
}
