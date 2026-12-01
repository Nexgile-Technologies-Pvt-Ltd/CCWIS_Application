import { ChangeDetectionStrategy, Component, inject, input, type OnInit, signal } from '@angular/core';
import { AlertComponent, LoaderComponent } from '@ccwis/design/angular';
import { CcwisApi, type ReportView } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SdmToolComponent } from '../intake/sdm-tool.component';

/**
 * Increment 152 (CJAMS CPS-IR case tab SDM, v1 f0081; row 1.221): the intake's screening tool on the
 * CPS case, read-only, as the intake report shows it. The licensed instrument name stays out of the
 * label (product owner, 2026-10-22). The answers live on the intake report (intake API).
 */
@Component({
  selector: 'ccwis-cps-screening-tab',
  imports: [AlertComponent, LoaderComponent, SdmToolComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* UI refinement 2026-11-17 (this page only): the screening answers as balanced section cards,
       two a row on a wide case column, one on narrow screens; question above its answer. */
    :host ::ng-deep .sdm-groups {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
      gap: var(--space-3);
      align-items: start;
      margin-top: var(--space-2);
    }
    :host ::ng-deep .sdm-group {
      min-width: 0;
      border: 1px solid var(--line, var(--border));
      border-radius: var(--radius-md);
      background: var(--surface);
      overflow: hidden;
    }
    :host ::ng-deep .sdm-group > h4 {
      margin: 0;
      padding: var(--space-2) var(--space-3);
      font-size: var(--text-sm);
      font-weight: 700;
      color: var(--text);
      background: var(--surface-raised, var(--bg-alt));
      border-bottom: 1px solid var(--line, var(--border));
    }
    :host ::ng-deep .sdm-group > dl {
      margin: 0;
      padding: 0 var(--space-3);
    }
    :host ::ng-deep .sdm-group .qa {
      display: grid;
      gap: var(--space-1);
      padding: var(--space-2) 0;
      border-bottom: 1px solid var(--line-soft, var(--border));
    }
    :host ::ng-deep .sdm-group .qa:last-child {
      border-bottom: 0;
    }
    :host ::ng-deep .sdm-group dt {
      font-size: var(--text-sm);
      color: var(--muted);
      line-height: 1.4;
      overflow-wrap: anywhere;
    }
    :host ::ng-deep .sdm-group dd {
      margin: 0;
      font-weight: 700;
      color: var(--text);
      line-height: 1.4;
      overflow-wrap: anywhere;
    }
    /* An odd last card (usually Your recommendation) takes the whole row, so it stands out. */
    :host ::ng-deep .sdm-group:last-child:nth-child(odd) {
      grid-column: 1 / -1;
    }
    :host ::ng-deep section.sdm > h3 {
      margin: 0 0 var(--space-2);
    }
  `,
  template: `
    @if (problem(); as p) {
      <ds-alert type="error" heading="The screening tool could not be opened" [reference]="p.reference">{{
        p.message
      }}</ds-alert>
    } @else if (report(); as r) {
      @if (r.sdm) {
        <ccwis-sdm-tool [report]="r" readOnly grouped />
      } @else {
        <p class="ds-muted">The intake of this case has no screening tool.</p>
      }
    } @else {
      <ds-loader label="Loading the screening tool…" />
    }
  `,
})
export class CpsScreeningTabComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  readonly reportId = input.required<string>();
  protected readonly report = signal<ReportView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.report.set(await this.api.report(this.reportId()));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
}
