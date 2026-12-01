import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { DataGridComponent } from './data-grid.component';
import type { GridColumn, GridState } from './grid-model';
import { StatTileComponent } from './stat-tile.component';
import { type StatusTile, StatusTilesComponent } from './status-tiles.component';
import type { Tone } from './status-chip.component';

/** One KPI tile over a list: its label, which rows it counts, and how it looks. */
export interface KpiTile<T> {
  readonly key: string;
  readonly label: string;
  readonly context: string;
  readonly match: (row: T) => boolean;
  readonly tone?: Tone;
  readonly icon?: string;
}

/**
 * KPI tiles over a list (engineering-standard §5a "Shared KPI"; increment 82, product owner
 * 2026-10-16): each tile counts the rows it matches; choosing a tile shows those rows below in the
 * shared grid (search, filters, sort, status buttons, pages of 10/25/50/100); choosing it again
 * shows every row. List pages use this so KPIs behave the same throughout the application.
 */
@Component({
  selector: 'ds-kpi-grid',
  imports: [StatTileComponent, StatusTilesComponent, DataGridComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (tiles().length && compactTiles()) {
      <!-- Increment 251 (look kit): the small status tiles are the kit's ds-status-tiles. -->
      <ds-status-tiles
        class="status"
        [label]="caption() + ' summary'"
        [tiles]="statusTiles()"
        [selected]="chosen()"
        (picked)="pick($event)"
      />
    } @else if (tiles().length) {
      <div class="tiles" role="group" [attr.aria-label]="caption() + ' summary'">
        @for (t of tiles(); track t.key) {
          <ds-stat-tile
            [label]="t.label"
            [value]="count(t)"
            [context]="t.context"
            [tone]="t.tone ?? 'info'"
            [icon]="t.icon ?? 'insights'"
            selectable
            [selected]="chosen() === t.key"
            (picked)="pick(t.key)"
          />
        }
      </div>
    }
    <ds-data-grid
      [caption]="title()"
      [columns]="columns()"
      [rows]="shown()"
      [state]="state()"
      [status]="status()"
      [exportable]="exportable()"
      [storageKey]="storageKey()"
      [emptyMessage]="emptyMessage()"
    >
      <!-- Unified pass (U-GRID): the page's own filters pass through to the grid toolbar. -->
      <ng-container ngProjectAs="[toolbar]"><ng-content select="[toolbar]" /></ng-container>
    </ds-data-grid>
  `,
  styles: `
    .tiles {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
      gap: 0.85rem;
      margin-bottom: 1rem;
    }
    /* Increment 224: a row of six small status tiles (increment 251: ds-status-tiles). */
    .status {
      margin-bottom: 1rem;
    }
  `,
})
export class KpiGridComponent<T> {
  readonly caption = input.required<string>();
  readonly tiles = input<readonly KpiTile<T>[]>([]);
  readonly columns = input.required<readonly GridColumn<T>[]>();
  readonly rows = input<readonly T[]>([]);
  readonly state = input<GridState>('ready');
  readonly status = input<((row: T) => string) | null>(null);
  readonly exportable = input<boolean>(false);
  readonly storageKey = input<string>('');
  readonly emptyMessage = input<string>('Nothing here yet.');
  /** Increment 224: small tiles, six to a row (list status tiles). */
  readonly compactTiles = input(false);

  protected readonly chosen = signal<string | null>(null);
  private readonly tile = computed(() => this.tiles().find((t) => t.key === this.chosen()) ?? null);
  protected readonly shown = computed(() => {
    const t = this.tile();
    return t ? this.rows().filter(t.match) : this.rows();
  });
  protected readonly title = computed(() => {
    const t = this.tile();
    return t ? `${this.caption()}: ${t.label}` : this.caption();
  });

  /** Increment 251: the tiles as the kit's status tiles, with their counts. */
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

  protected pick(key: string): void {
    this.chosen.set(this.chosen() === key ? null : key);
  }
}
