import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { shortDateTime } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';

interface Entry {
  at: string;
  by: string;
  record: string;
  action: string;
  changes: { field: string; from: string; to: string }[];
}
const ACTION: Record<string, string> = { insert: 'Created', update: 'Changed', delete: 'Removed' };

/**
 * Increment 235 (spec part B, B10 "Audit Log"): a read-only audit log of a casework record from a
 * casework route that returns the captured row changes (when, who, record, each field from and
 * to), in the same shape as the Child Removal audit log (increment 189). Loaded when opened.
 */
@Component({
  selector: 'ccwis-record-audit-log',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details class="audit" (toggle)="opened($event)">
      <summary>Audit log</summary>
      @if (problem(); as p) {
        <p class="ds-error" role="alert">{{ p }}</p>
      }
      @if (entries(); as list) {
        <div class="table-wrap" tabindex="0" role="region" [attr.aria-label]="'Audit log of ' + label()">
          <table class="ds-table">
            <caption class="sr-only">
              Audit log of
              {{
                label()
              }}
            </caption>
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Who</th>
                <th scope="col">Record</th>
                <th scope="col">What changed</th>
              </tr>
            </thead>
            <tbody>
              @for (e of list; track $index) {
                <tr>
                  <td>{{ when(e.at) }}</td>
                  <td>{{ e.by }}</td>
                  <td>{{ e.record }}: {{ action(e.action) }}</td>
                  <td>
                    @for (c of e.changes; track c.field) {
                      <div>
                        <strong>{{ c.field }}</strong
                        >: {{ c.from || '(empty)' }} → {{ c.to || '(empty)' }}
                      </div>
                    }
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="4">No changes recorded.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </details>
  `,
  styles: `
    .audit {
      margin: 0.75rem 0;
    }
    .audit summary {
      cursor: pointer;
      font-weight: 700;
    }
  `,
  styleUrl: './removals-section.component.css',
})
export class RecordAuditLogComponent {
  private readonly api = inject(CcwisApi);
  /** The casework route below `/casework/`, e.g. `cases/<id>/permanency/audit-log`. */
  readonly path = input.required<string>();
  readonly label = input('the record');
  protected readonly entries = signal<Entry[] | null>(null);
  protected readonly problem = signal<string | null>(null);
  protected readonly when = shortDateTime;

  protected action(a: string): string {
    return ACTION[a] ?? a;
  }

  protected async opened(e: Event): Promise<void> {
    if (!(e.target as HTMLDetailsElement).open) return;
    try {
      // Reloaded at every opening, so a decision made meanwhile shows.
      this.entries.set(await this.api.caseworkGet<Entry[]>(this.path()));
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }
}
