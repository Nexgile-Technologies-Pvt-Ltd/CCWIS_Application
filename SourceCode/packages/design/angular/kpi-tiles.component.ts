import { booleanAttribute, ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import type { KpiTile } from './kpi-grid.component';
import { StatTileComponent } from './stat-tile.component';
import { type StatusTile, StatusTilesComponent } from './status-tiles.component';

/** The rows a chosen tile matches; every row when no tile is chosen. */
export function tileRows<T>(rows: readonly T[], tiles: readonly KpiTile<T>[], chosen: string | null): T[] {
  const tile = tiles.find((t) => t.key === chosen);
  return tile ? rows.filter(tile.match) : [...rows];
}

/**
 * KPI tiles over a list shown as cards (increment 83): each tile counts the records it matches;
 * choosing a tile (`chosen`, two-way) narrows the cards below to those records, choosing it again
 * shows them all. Lists shown as tables use `ds-kpi-grid` instead.
 *
 * Increment 259 (look kit append): `compact` draws the tiles as the kit's small status tiles
 * (`ds-status-tiles`, as `ds-kpi-grid [compactTiles]` does) for card lists on the intake look. The
 * default is unchanged.
 */
@Component({
  selector: 'ds-kpi-tiles',
  imports: [StatTileComponent, StatusTilesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (compact()) {
      <ds-status-tiles
        class="status"
        [label]="label()"
        [tiles]="statusTiles()"
        [selected]="chosen()"
        (picked)="chosen.set(chosen() === $event ? null : $event)"
      />
    } @else {
      <div class="tiles" role="group" [attr.aria-label]="label()">
        @for (t of tiles(); track t.key) {
          <ds-stat-tile
            [label]="t.label"
            [value]="count(t)"
            [context]="t.context"
            [tone]="t.tone ?? 'info'"
            [icon]="t.icon ?? 'insights'"
            selectable
            [selected]="chosen() === t.key"
            (picked)="chosen.set(chosen() === t.key ? null : t.key)"
          />
        }
      </div>
    }
  `,
  styles: `
    .status {
      display: block;
      margin-bottom: 1rem;
    }
    .tiles {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
      gap: 0.85rem;
      margin-bottom: 1rem;
    }
  `,
})
export class KpiTilesComponent<T> {
  readonly label = input.required<string>();
  readonly tiles = input.required<readonly KpiTile<T>[]>();
  readonly rows = input<readonly T[]>([]);
  readonly chosen = model<string | null>(null);
  /** Increment 259: draw as the look kit's small status tiles. */
  readonly compact = input(false, { transform: booleanAttribute });

  protected readonly statusTiles = computed<StatusTile[]>(() =>
    this.tiles().map((t) => ({
      key: t.key,
      label: t.label,
      count: this.count(t),
      hint: t.context,
      tone: t.tone ?? 'info',
      icon: t.icon ?? 'insights',
    })),
  );

  protected count(t: KpiTile<T>): number {
    return this.rows().filter(t.match).length;
  }
}

/** One tile per status of a workflow, for lists whose KPIs are their statuses (increment 83). */
export function statusTiles<T extends { status: string }>(
  labels: Readonly<Record<string, string>>,
  tones: Readonly<Record<string, KpiTile<T>['tone']>> = {},
): KpiTile<T>[] {
  return Object.entries(labels).map(([key, label]) => ({
    key,
    label,
    context: 'Show these below',
    match: (r: T) => r.status === key,
    tone: tones[key] ?? 'info',
  }));
}
