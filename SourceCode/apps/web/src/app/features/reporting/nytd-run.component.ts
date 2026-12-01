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
  StatusChipComponent,
  DataGridComponent,
  type GridColumn,
  RecordHeaderComponent,
  RecordLayoutComponent,
  shortDate,
  SectionMenuComponent,
} from '@ccwis/design/angular';
import { NYTD_SECTIONS } from '../../shared/page-menus';
import { UiSettings } from '../../core/ui-settings.service';
import { GlanceRailComponent } from '../../shared/glance-rail.component';
import { jumpTo } from '../../shared/section-jump';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { fileAlerts, fileFigures, fileTimers } from './federal-file-glance';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { nytdStatus, type NytdRunRow } from './nytd-page.component';

interface ElementSummary {
  element: number;
  cite: string;
  label: string;
  applicable: number;
  inError: number;
  percent: number;
  withinThreshold: boolean;
}
interface Participation {
  population: 'baseline' | 'followup';
  group: 'in-care' | 'discharged';
  youth: number;
  participated: number;
  percent: number;
  standard: number;
  met: boolean;
}
interface NytdRunView extends NytdRunRow {
  rulesRef: string;
  decisionNote: string | null;
  availableActions: string[];
  elementSummary: ElementSummary[];
  participation: Participation[];
  records: {
    id: string;
    personId: string;
    caseId: string | null;
    recordNumber: string;
    populations: string[];
    errors: { element: number; kind: string; message: string }[];
  }[];
}

const KIND: Record<string, string> = {
  missing: 'Missing',
  invalid: 'Not a federal value',
  inconsistent: 'Inconsistent',
};
const POPULATION: Record<string, string> = { served: 'Served', baseline: 'Baseline', followup: 'Follow-up' };

/**
 * One NYTD file (increment 159): the error-free percentage per element against the standard
 * (45 CFR 1356.85(b)), outcomes participation, the youth to correct with each element's error and a
 * link to the person record, the XML file and sending the file for approval.
 */
@Component({
  selector: 'ccwis-nytd-run',
  imports: [
    RouterLink,
    AlertComponent,
    BreadcrumbComponent,
    IconComponent,
    StatusChipComponent,
    UsefulLinksComponent,
    RecordHeaderComponent,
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
          { label: 'NYTD', link: '/app/reporting/nytd' },
          { label: date(r.periodStart) + ' to ' + date(r.periodEnd) },
        ]"
      />
      <!-- Increment 260 (look kit): the header card with the orange accent, pills and fact strip. -->
      <ds-record-header
        accent="highlight"
        [title]="'NYTD file ' + r.periodEnd.slice(0, 7)"
        [subtitle]="status(r.status).label"
        [meta]="[
          { label: 'Youth', value: '' + r.recordCount },
          { label: 'Served', value: '' + (r.populationCounts.served ?? 0) },
          { label: 'Baseline', value: '' + (r.populationCounts.baseline ?? 0) },
          { label: 'Follow-up', value: '' + (r.populationCounts.followup ?? 0) },
          { label: 'Due', value: date(r.dueOn) },
          { label: 'Compliance', value: r.meetsStandard ? 'Meets the standards' : 'Not yet' },
        ]"
      >
        <ng-container eyebrow>
          <ds-status-chip [label]="status(r.status).label" [tone]="status(r.status).tone" />
          <ds-status-chip
            [label]="r.meetsStandard ? 'Meets the standards' : 'Below the standards'"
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
          [timers]="timers(r)"
          dueHeading="Transmission due"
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
        <ds-alert type="info" heading="Check the file against ACF's schema">
          <p>
            The XML file follows the element list of 45 CFR 1356.83(g), each value with its element number.
            Validate it against ACF's NYTD XML schema before you send it.
          </p>
        </ds-alert>
        @if (r.decisionNote) {
          <ds-alert type="info" heading="Approver's note"
            ><p>{{ r.decisionNote }}</p></ds-alert
          >
        }

        <section class="ds-card ds-banded block" aria-labelledby="nytd-p-h">
          <header><h2 id="nytd-p-h">Outcomes participation</h2></header>
          <div class="ds-card-body">
            <ds-data-grid
              caption="Outcomes participation"
              [columns]="participationColumns"
              [rows]="r.participation"
              [status]="met"
              emptyMessage="No youth is in the baseline or follow-up population this period."
            />
          </div>
        </section>

        <section class="ds-card ds-banded block" aria-labelledby="nytd-q-h">
          <header><h2 id="nytd-q-h">Errors by element</h2></header>
          <div class="ds-card-body">
            <p class="ds-muted">
              Records in error over the records the element applies to; each element must be error-free in the
              configured share of records.
            </p>
            <ds-data-grid
              caption="Errors by element"
              [columns]="elementColumns"
              [rows]="applicable()"
              [status]="elementResult"
              [exportable]="true"
              [initialPageSize]="25"
            />
          </div>
        </section>

        <section class="ds-card ds-banded block" aria-labelledby="nytd-err-h">
          <header><h2 id="nytd-err-h">Youth to correct</h2></header>
          <div class="ds-card-body">
            @for (rec of withErrors(); track rec.id) {
              <div class="record">
                <p>
                  <strong>Record {{ rec.recordNumber }}</strong> · {{ populations(rec.populations) }} ·
                  <a [routerLink]="['/app/persons', rec.personId]">Open the person</a>
                  @if (rec.caseId) {
                    · <a [routerLink]="['/app/casework/cases', rec.caseId]">Open the case</a>
                  }
                </p>
                <ul>
                  @for (e of rec.errors; track $index) {
                    <li>{{ kind(e.kind) }} · element {{ e.element }}: {{ e.message }}</li>
                  }
                </ul>
              </div>
            } @empty {
              <p class="ds-muted">No record has an error.</p>
            }
          </div>
        </section>
      </ds-record-layout>
    } @else if (problem(); as p) {
      <!-- UI refresh phase 2: a load that failed (e.g. no permission) says so, as the list pages do. -->
      <h1 class="sr-only">NYTD file</h1>
      <ds-alert type="error" heading="That did not work" [reference]="p.reference"
        ><p>{{ p.message }}</p></ds-alert
      >
    }
  `,
  styles:
    '.record { border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 0.5rem; }',
  styleUrl: '../finance/finance.css',
})
export class NytdRunComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  readonly id = input.required<string>();
  protected readonly run = signal<NytdRunView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly ui = inject(UiSettings);
  protected readonly jump = jumpTo;
  /** Increment 196: the section menu and the right rail. */
  protected readonly sections = NYTD_SECTIONS;
  protected readonly figures = (r: NytdRunView) =>
    fileFigures(r, this.withErrors().length, {
      quality: 'nytd-q-h',
      records: 'nytd-err-h',
      participation: 'nytd-p-h',
    });
  protected readonly alerts = fileAlerts;
  protected readonly timers = fileTimers;
  protected readonly status = nytdStatus;
  protected readonly kind = (k: string) => KIND[k] ?? k;
  protected readonly populations = (p: string[]) => p.map((x) => POPULATION[x] ?? x).join(', ');
  protected readonly withErrors = computed(() => (this.run()?.records ?? []).filter((r) => r.errors.length));
  protected readonly applicable = computed(() =>
    (this.run()?.elementSummary ?? []).filter((e) => e.applicable > 0),
  );
  protected readonly met = (p: { met: boolean }) => (p.met ? 'Meets the standard' : 'Below the standard');
  protected readonly elementResult = (e: { withinThreshold: boolean }) =>
    e.withinThreshold ? 'Within the standard' : 'Over the standard';
  protected readonly participationColumns: GridColumn<Participation>[] = [
    { key: 'population', label: 'Population', value: (p) => POPULATION[p.population] ?? p.population },
    {
      key: 'group',
      label: 'Foster care status',
      value: (p) => (p.group === 'in-care' ? 'In foster care' : 'Discharged'),
    },
    { key: 'youth', label: 'Youth', value: (p) => String(p.youth), sortValue: (p) => p.youth },
    { key: 'participated', label: 'Participated', value: (p) => String(p.participated) },
    { key: 'percent', label: 'Percent', value: (p) => `${p.percent}% (standard ${p.standard}%)` },
    { key: 'result', label: 'Result', value: (p) => this.met(p) },
  ];
  protected readonly elementColumns: GridColumn<ElementSummary>[] = [
    { key: 'element', label: 'Element', value: (e) => `${e.element}. ${e.label} (${e.cite})` },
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
      this.run.set(await this.api.reportingGet<NytdRunView>(`nytd/runs/${this.id()}`));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected async downloadXml(): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const file = await this.api.reportingGet<{ fileName: string; xml: string; recordsWithErrors: number }>(
        `nytd/runs/${this.id()}/xml`,
      );
      const url = URL.createObjectURL(new Blob([file.xml], { type: 'application/xml' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = file.fileName;
      a.click();
      URL.revokeObjectURL(url);
      this.notice.set(
        `${file.fileName} downloaded${file.recordsWithErrors ? `; ${file.recordsWithErrors} record(s) still have errors` : ''}.`,
      );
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
      await this.api.reportingPost(`nytd/runs/${this.id()}/transitions/submit`);
      await this.load();
      this.notice.set('File sent for approval.');
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
