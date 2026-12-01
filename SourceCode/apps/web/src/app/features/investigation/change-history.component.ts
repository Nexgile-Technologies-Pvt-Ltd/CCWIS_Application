import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { shortDateTime } from '@ccwis/design/angular';
import type { ChangeEntry } from '../../core/api/ccwis-api';

/**
 * Increment 153: a CJAMS history grid — UPDATED ON / UPDATED BY / CURRENT INFO / PREVIOUS INFO
 * (findings audit grid, v1 @67m56s; allegation HISTORY, v1 @64m00s). "No Items!" when empty.
 */
@Component({
  selector: 'ccwis-change-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="table-wrap" role="region" tabindex="0" [attr.aria-label]="caption()">
      <table class="ds-table">
        <caption class="sr-only">
          {{
            caption()
          }}
        </caption>
        <thead>
          <tr>
            <th scope="col">Updated on</th>
            <th scope="col">Updated by</th>
            <th scope="col">Current info</th>
            <th scope="col">Previous info</th>
          </tr>
        </thead>
        <tbody>
          @for (e of entries(); track $index) {
            <tr>
              <td>{{ when(e.updatedOn) }}</td>
              <td>{{ e.updatedBy }}</td>
              <td>
                <span class="ds-muted">{{ e.field }}:</span> {{ e.current || '—' }}
              </td>
              <td>{{ e.previous || '—' }}</td>
            </tr>
          } @empty {
            <tr>
              <td colspan="4">No Items!</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .table-wrap {
      position: relative;
      overflow-x: auto;
      max-width: 100%;
      border: 1px solid var(--line-soft);
      border-radius: var(--radius-md);
    }
    .table-wrap:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }
    table {
      width: 100%;
      margin: 0;
      font-size: var(--text-sm);
    }
    th,
    td {
      padding: var(--space-2) var(--space-3);
      text-align: left;
      vertical-align: top;
    }
    th {
      white-space: nowrap;
    }
    td[colspan] {
      color: var(--muted);
      text-align: center;
      padding: var(--space-4) var(--space-3);
    }
  `,
})
export class ChangeHistoryComponent {
  readonly entries = input<readonly ChangeEntry[]>([]);
  readonly caption = input('History');
  protected readonly when = shortDateTime;
}
