import { ChangeDetectionStrategy, Component, inject, type OnInit, output, signal } from '@angular/core';
import { AlertComponent, shortDate, DataGridComponent, type GridColumn } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';

interface RetiredRow {
  removalId: string;
  caseNumber: string;
  childName: string;
  removedAt: string;
  status: string;
  retired: string[];
}

/**
 * Removals still on a retired removal reason (increment 66, Q55-1): the data lead sees which
 * removals to have corrected before the next AFCARS file, for example the combined "prenatal
 * exposure" value replaced by prenatal alcohol and prenatal drug exposure.
 */
@Component({
  selector: 'ccwis-afcars-retired',
  imports: [AlertComponent, DataGridComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card ds-banded" aria-labelledby="ret-h">
      <header><h2 id="ret-h">Removals on a retired reason</h2></header>
      <div class="ds-card-body">
        <p class="ds-muted">
          These removals still use a removal reason the agency has retired. Ask the family worker to choose a
          current reason before the next file.
        </p>
        @if (problem(); as p) {
          <ds-alert type="error" heading="That did not work" [reference]="p.reference">{{
            p.message
          }}</ds-alert>
        }
        <ds-data-grid
          caption="Removals on a retired reason"
          [columns]="columns"
          [rows]="rows()"
          [exportable]="true"
          emptyMessage="No removal uses a retired reason."
        />
      </div>
    </section>
  `,
  styleUrl: '../finance/finance.css',
})
export class AfcarsRetiredComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly rows = signal<RetiredRow[]>([]);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly date = shortDate;
  /** Increment 260: how many removals the list holds, once it has loaded (the page's alert). */
  readonly counted = output<number>();

  /** Increment 82: on the shared grid. */
  protected readonly columns: GridColumn<RetiredRow>[] = [
    { key: 'case', label: 'Case', value: (r) => r.caseNumber },
    { key: 'child', label: 'Child', value: (r) => r.childName },
    { key: 'removed', label: 'Removed', value: (r) => shortDate(r.removedAt), sortValue: (r) => r.removedAt },
    { key: 'reason', label: 'Retired reason', value: (r) => r.retired.join(', ') },
  ];
  async ngOnInit(): Promise<void> {
    try {
      this.rows.set(await this.api.reportingGet<RetiredRow[]>('afcars/retired-reasons'));
      this.counted.emit(this.rows().length);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
}
