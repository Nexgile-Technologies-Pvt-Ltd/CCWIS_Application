import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  BreadcrumbComponent,
  IconComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  shortDate,
  StatusChipComponent,
  DataGridComponent,
  type GridColumn,
  SectionMenuComponent,
} from '@ccwis/design/angular';
import { AFCARS_SECTIONS } from '../../shared/page-menus';
import { UiSettings } from '../../core/ui-settings.service';
import { GlanceRailComponent } from '../../shared/glance-rail.component';
import { jumpTo } from '../../shared/section-jump';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { fileAlerts, fileFigures } from './federal-file-glance';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { AFCARS_STATUS, type AfcarsRunRow } from './afcars-page.component';

interface ElementSummary {
  element: string;
  cite: string;
  label: string;
  applicable: number;
  inError: number;
  percent: number;
  withinThreshold: boolean;
}
interface AfcarsRunView extends AfcarsRunRow {
  elementSummary: ElementSummary[];
  rulesRef: string;
  decisionNote: string | null;
  availableActions: string[];
  elements: { key: string; cite: string; label: string; built: boolean; note?: string }[];
  records: {
    id: string;
    caseId: string;
    recordNumber: string;
    errors: { element: string; kind: string; message: string }[];
  }[];
}

const KIND: Record<string, string> = {
  missing: 'Missing',
  invalid: 'Invalid',
  inconsistent: 'Inconsistent',
  tardy: 'Entered late',
};

/**
 * One AFCARS out-of-home care file (increment 31): error percentage per element against the
 * threshold (45 CFR 1355.46), the records to correct with a link to their case, the elements the
 * product does not collect yet, and sending the file for approval.
 */
@Component({
  selector: 'ccwis-afcars-run',
  imports: [
    RouterLink,
    AlertComponent,
    BreadcrumbComponent,
    IconComponent,
    RecordHeaderComponent,
    StatusChipComponent,
    UsefulLinksComponent,
    DataGridComponent,
    RecordLayoutComponent,
    GlanceRailComponent,
    SectionMenuComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (run(); as r) {
      <ds-breadcrumb
        [crumbs]="[
          { label: 'AFCARS', link: '/app/reporting/afcars' },
          { label: date(r.periodStart) + ' to ' + date(r.periodEnd) },
        ]"
      />
      <!-- Increment 260 (look kit): the header card with the orange accent, pills and fact strip. -->
      <ds-record-header
        accent="highlight"
        [title]="'AFCARS file ' + r.periodEnd.slice(0, 7)"
        [subtitle]="status(r.status).label"
        [meta]="[
          { label: 'Records', value: '' + r.recordCount },
          {
            label: 'Data quality',
            value: r.meetsStandard ? 'Within the error threshold' : 'Over the threshold',
          },
          { label: 'Records to correct', value: '' + withErrors().length },
          { label: 'Configuration', value: r.rulesRef },
        ]"
      >
        <ng-container eyebrow>
          <ds-status-chip [label]="status(r.status).label" [tone]="status(r.status).tone" />
          <ds-status-chip
            [label]="r.meetsStandard ? 'Within the error threshold' : 'Over the threshold'"
            [tone]="r.meetsStandard ? 'success' : 'error'"
          />
        </ng-container>
        <button type="button" class="ds-btn accent no-print" (click)="print()">
          <ds-icon name="print" [size]="18" /> Print
        </button>
        @if (r.availableActions.includes('submit')) {
          <button type="button" class="ds-btn primary" (click)="submit()" [disabled]="busy()">
            Send for approval
          </button>
        }
        <button type="button" class="ds-btn" (click)="downloadXml()" [disabled]="busy()">
          Download the XML file
        </button>
      </ds-record-header>
      <ds-record-layout stickyRail railLabel="File at a glance" [menu]="ui.sectionMenu()">
        <ds-section-menu
          sectionMenu
          mode="links"
          label="File sections"
          [numbered]="true"
          [groups]="[{ items: sections }]"
          [orientation]="ui.sectionMenu()"
        />
        <ccwis-glance-rail
          rail
          label="File at a glance"
          [figures]="figures(r)"
          [alerts]="alerts(r)"
          (picked)="jump($event)"
        >
          <ccwis-useful-links />
        </ccwis-glance-rail>
        <div aria-live="polite">
          @if (notice()) {
            <ds-alert type="success">{{ notice() }}</ds-alert>
          }
        </div>
        @if (problem(); as p) {
          <ds-alert type="error" heading="That did not work" [reference]="p.reference"
            ><p>{{ p.message }}</p></ds-alert
          >
        }
        @if (xmlProblems().length) {
          <ds-alert type="warning" heading="The federal validation will reject these values">
            <p>The XML file was downloaded with {{ xmlProblems().length }} required value(s) empty:</p>
            <ul>
              @for (x of xmlProblems().slice(0, 20); track $index) {
                <li>Record {{ x.recordNumber }}: {{ x.tag }}</li>
              }
            </ul>
          </ds-alert>
        }
        @if (r.decisionNote) {
          <ds-alert type="info" heading="Approver's note"
            ><p>{{ r.decisionNote }}</p></ds-alert
          >
        }

        <section class="ds-card ds-banded block" aria-labelledby="q-h">
          <header><h2 id="q-h">Data quality by element</h2></header>
          <div class="ds-card-body">
            <p class="ds-muted">
              Records in error over applicable records; each element may have no more than the configured
              percentage.
            </p>
            <ds-data-grid
              caption="Data quality by element"
              [columns]="elementColumns"
              [rows]="r.elementSummary"
              [status]="elementResult"
              [exportable]="true"
              [initialPageSize]="25"
            />
          </div>
        </section>

        <section class="ds-card ds-banded block" aria-labelledby="err-h">
          <header><h2 id="err-h">Records to correct</h2></header>
          <div class="ds-card-body">
            @for (rec of withErrors(); track rec.id) {
              <div class="record">
                <p>
                  <strong>Record {{ rec.recordNumber }}</strong> ·
                  <a [routerLink]="['/app/casework/cases', rec.caseId]">Open the case</a>
                </p>
                <ul>
                  @for (e of rec.errors; track $index) {
                    <li>{{ kind(e.kind) }} · {{ e.element }}: {{ e.message }}</li>
                  }
                </ul>
              </div>
            } @empty {
              <p class="ds-muted">No record has an error.</p>
            }
          </div>
        </section>

        <section class="ds-card ds-banded block" aria-labelledby="gap-h">
          <header><h2 id="gap-h">Elements not collected yet</h2></header>
          <div class="ds-card-body">
            <p>
              These elements are left out of the file rather than defaulted (45 CFR 1355.43(d)). They count as
              missing in the federal assessment until the product collects them.
            </p>
            <ul>
              @for (e of notBuilt(); track e.key) {
                <li>
                  {{ e.label }} <span class="ds-muted">({{ e.cite }})</span>
                  @if (e.note) {
                    · {{ e.note }}
                  }
                </li>
              }
            </ul>
          </div>
        </section>
      </ds-record-layout>
    } @else if (problem(); as p) {
      <!-- UI refresh phase 2: a load that failed (e.g. no permission) says so, as the list pages do. -->
      <h1 class="sr-only">AFCARS file</h1>
      <ds-alert type="error" heading="That did not work" [reference]="p.reference"
        ><p>{{ p.message }}</p></ds-alert
      >
    }
  `,
  styles: [
    '.record { border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 0.5rem; }',
    /* Unified pass: the Configuration fact (rule references, one long code) takes the whole row on a
       phone and three columns wider, and wraps at its hyphens, not inside a word. */
    ':host ::ng-deep ds-record-header .meta > div:last-child { grid-column: span 2; }',
    '@media (min-width: 40.01rem) { :host ::ng-deep ds-record-header .meta > div:last-child { grid-column: span 3; } }',
    ':host ::ng-deep ds-record-header .meta > div:last-child dd { overflow-wrap: break-word; }',
  ],
  styleUrl: '../finance/finance.css',
})
export class AfcarsRunComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  readonly id = input.required<string>();
  protected readonly run = signal<AfcarsRunView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly xmlProblems = signal<{ recordNumber: string; tag: string; message: string }[]>([]);
  protected readonly date = shortDate;
  protected readonly ui = inject(UiSettings);
  protected readonly jump = jumpTo;
  /** Increment 196: the section menu and the right rail. */
  protected readonly sections = AFCARS_SECTIONS;
  protected readonly figures = (r: AfcarsRunView) =>
    fileFigures(
      r,
      this.withErrors().length,
      { quality: 'q-h', records: 'err-h', gaps: 'gap-h' },
      this.notBuilt().length,
    );
  protected readonly alerts = fileAlerts;
  protected readonly status = (s: string) => AFCARS_STATUS[s] ?? { label: s, tone: 'info' as const };
  protected readonly kind = (k: string) => KIND[k] ?? k;
  protected readonly withErrors = computed(() => (this.run()?.records ?? []).filter((r) => r.errors.length));
  protected readonly notBuilt = computed(() => (this.run()?.elements ?? []).filter((e) => !e.built));

  /** Increment 82: the element summary on the shared grid. */
  protected readonly elementResult = (e: { withinThreshold: boolean }) =>
    e.withinThreshold ? 'Within threshold' : 'Over threshold';
  protected readonly elementColumns: GridColumn<AfcarsRunView['elementSummary'][number]>[] = [
    { key: 'element', label: 'Element', value: (e) => `${e.label} (${e.cite})` },
    {
      key: 'applicable',
      label: 'Applicable',
      value: (e) => String(e.applicable),
      sortValue: (e) => e.applicable,
    },
    { key: 'error', label: 'In error', value: (e) => String(e.inError), sortValue: (e) => e.inError },
    { key: 'percent', label: 'Percent', value: (e) => `${e.percent}%`, sortValue: (e) => e.percent },
    { key: 'result', label: 'Result', value: (e) => this.elementResult(e) },
  ];
  /** Increment 260: the header's Print. */
  protected print(): void {
    window.print();
  }

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.run.set(await this.api.reportingGet<AfcarsRunView>(`afcars/runs/${this.id()}`));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  /** The file in the Children's Bureau XML format (increment 57), saved by the browser. */
  protected async downloadXml(): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const file = await this.api.reportingGet<{
        fileName: string;
        xml: string;
        problems: { recordNumber: string; tag: string; message: string }[];
      }>(`afcars/runs/${this.id()}/xml`);
      const url = URL.createObjectURL(new Blob([file.xml], { type: 'application/xml' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = file.fileName;
      a.click();
      URL.revokeObjectURL(url);
      this.xmlProblems.set(file.problems);
      this.notice.set(`${file.fileName} downloaded.`);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }

  protected async submit(): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      await this.api.reportingPost(`afcars/runs/${this.id()}/transitions/submit`);
      await this.load();
      this.notice.set('File sent for approval.');
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
