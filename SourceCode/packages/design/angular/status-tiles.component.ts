import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { type KitTone, kitTone } from './look';
import { StatTileComponent } from './stat-tile.component';

/** One small status tile: a status of a workflow and how many records are in it. */
export interface StatusTile {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  /** A short line under the count, e.g. "With the supervisor". */
  readonly hint?: string;
  readonly tone?: KitTone;
  readonly icon?: string;
}

/**
 * Increment 251 (look kit; the six small status tiles of increment 224's intake list): a compact
 * row of `ds-stat-tile compact` buttons with an icon, the label, the count and a hint. Choosing a
 * tile (`picked`, `aria-pressed`) narrows the list below to that status; choosing it again shows
 * every record. `ds-kpi-grid [compactTiles]` draws its tiles with this row.
 */
@Component({
  selector: 'ds-status-tiles',
  imports: [StatTileComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tiles" role="group" [attr.aria-label]="label()">
      @for (t of tiles(); track t.key) {
        <ds-stat-tile
          [label]="t.label"
          [value]="t.count"
          [context]="t.hint ?? ''"
          [tone]="tone(t)"
          [icon]="t.icon ?? 'insights'"
          selectable
          compact
          [selected]="selected() === t.key"
          (picked)="picked.emit(t.key)"
        />
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .tiles {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 7rem), 1fr));
      gap: var(--space-2);
    }
  `,
})
export class StatusTilesComponent {
  /** The group's accessible name, e.g. "Reports summary". */
  readonly label = input.required<string>();
  readonly tiles = input.required<readonly StatusTile[]>();
  readonly selected = input<string | null>(null);
  readonly picked = output<string>();
  protected tone(t: StatusTile) {
    return kitTone(t.tone ?? 'info');
  }
}
