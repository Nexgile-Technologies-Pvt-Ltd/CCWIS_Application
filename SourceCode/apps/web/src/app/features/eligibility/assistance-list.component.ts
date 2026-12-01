import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  DashboardGridComponent,
  KpiRowComponent,
  type KpiTile,
  KpiTilesComponent,
  PageHeaderComponent,
  shortDate,
  tileRows,
} from '@ccwis/design/angular';
import { tally } from '../../shared/list-glance';
import { count, slicesBy } from '../finance/finance-look';
import { ListRailComponent } from '../finance/list-rail.component';
import { iveTone, type ListGlance, openFirst } from './elig-glance';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { AssistanceRow } from '../../core/api/assistance-types';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';

type Tab = 'aca' | 'adoption' | 'guardianship';
const KIND: Record<string, string> = {
  aca: 'Applicable child assessment',
  initial: 'Initial',
  redetermination: 'Redetermination (18–21)',
};

/**
 * The IV-E dashboards' Adoption Applicability, Adoption and Guardianship lists (increment 171;
 * FD 11 img14 tabs, FD 12 img5): child, client id, case, kind, period, status and eligibility.
 * Increment 183 (re-walk IVE-AA-2): search by Client ID, First, Last, Eligible Status and County, and
 * the columns Agency, Jurisdiction, Date of Birth and Subsidy Start Date.
 */
@Component({
  selector: 'ccwis-assistance-list',
  imports: [
    PageHeaderComponent,
    AlertComponent,
    RouterLink,
    FormsModule,
    NgTemplateOutlet,
    DashboardGridComponent,
    KpiRowComponent,
    KpiTilesComponent,
    ListRailComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './ive-page.component.css',
  template: `
    <!-- Increment 188 (IVE-FC-3): embedded in the IV-E dashboard as one program tab. -->
    @if (!program()) {
      <ds-page-header
        title="IV-E adoption and guardianship assistance"
        subtitle="Applicable child assessments and Title IV-E adoption and guardianship assistance determinations."
        [crumbs]="[
          { label: 'Workspace', link: '/app/home' },
          { label: 'IV-E eligibility', link: '/app/eligibility' },
          { label: 'Assistance' },
        ]"
        art="family"
      />
      <div class="tabs" role="tablist" aria-label="Which program">
        @for (t of tabs; track t.key) {
          <button type="button" role="tab" [attr.aria-selected]="tab() === t.key" (click)="load(t.key)">
            {{ t.label }}
          </button>
        }
      </div>
      <!-- Increment 259 (look kit): the list in the centre and its rail on the right. -->
      <ds-dashboard-grid railLabel="Assistance at a glance">
        <ng-container *ngTemplateOutlet="body" />
        <ccwis-list-rail
          rail
          [ready]="listed()"
          [donutHeading]="'Determinations by status'"
          [donutLabel]="glance().donutLabel"
          [unit]="glance().unit"
          [slices]="glance().slices"
          [alerts]="glance().alerts"
          [showRecent]="false"
        />
      </ds-dashboard-grid>
    } @else {
      <ng-container *ngTemplateOutlet="body" />
    }
    <ng-template #body>
      @if (problem(); as p) {
        <ds-alert type="error" heading="Determinations could not be loaded" [reference]="p.reference">{{
          p.message
        }}</ds-alert>
      }
      <!-- Increment 196: the determinations at a glance, counted from the list below. -->
      <!-- Increment 199: figures only once the list has loaded (a failure is not zero). -->
      @if (listed()) {
        <ds-kpi-row fit label="Determinations at a glance" [tiles]="figures()" />
        <ds-kpi-tiles
          compact
          class="block"
          label="Determinations by status"
          [tiles]="tiles"
          [rows]="searched()"
          [(chosen)]="chosen"
        />
      }
      <form
        class="inline block"
        role="search"
        aria-label="Search determinations"
        (submit)="$event.preventDefault()"
      >
        <div class="ds-field">
          <label for="as-cid">Client ID</label>
          <input id="as-cid" name="cid" [ngModel]="q().clientId" (ngModelChange)="set('clientId', $event)" />
        </div>
        <div class="ds-field">
          <label for="as-first">First name</label>
          <input id="as-first" name="first" [ngModel]="q().first" (ngModelChange)="set('first', $event)" />
        </div>
        <div class="ds-field">
          <label for="as-last">Last name</label>
          <input id="as-last" name="last" [ngModel]="q().last" (ngModelChange)="set('last', $event)" />
        </div>
        <div class="ds-field">
          <label for="as-st">Eligible status</label>
          <select id="as-st" name="st" [ngModel]="q().status" (ngModelChange)="set('status', $event)">
            <option value="">Any</option>
            <option value="pending">Pending</option>
            @for (o of statusOptions(); track o.key) {
              <option [value]="o.key">{{ o.label }}</option>
            }
          </select>
        </div>
        <div class="ds-field">
          <label for="as-co">County</label>
          <input id="as-co" name="co" [ngModel]="q().county" (ngModelChange)="set('county', $event)" />
        </div>
      </form>
      <div class="ds-card block">
        <div class="ds-card-body scroll" tabindex="0" role="region" aria-label="Determinations found">
          <table class="results">
            <caption class="sr-only">
              IV-E assistance determinations
            </caption>
            <thead>
              <tr>
                <th scope="col">Child name</th>
                <th scope="col">Client ID</th>
                <th scope="col">Date of birth</th>
                <th scope="col">Agency</th>
                <th scope="col">Jurisdiction</th>
                <th scope="col">Case number</th>
                <th scope="col">Determination</th>
                <th scope="col">Review period</th>
                <th scope="col">Assigned to</th>
                <th scope="col">Status</th>
                <th scope="col">Eligible status</th>
                <th scope="col">Subsidy start date</th>
              </tr>
            </thead>
            <tbody>
              @for (r of shown(); track r.id) {
                <tr>
                  <td>
                    <a [routerLink]="['/app/eligibility/assistance', r.id]">{{ r.child?.name ?? 'Child' }}</a>
                  </td>
                  <td class="nowrap">{{ r.child?.personNumber }}</td>
                  <td class="nowrap">{{ r.child?.birthDate ? date(r.child?.birthDate ?? '') : '—' }}</td>
                  <td>{{ r.agency }}</td>
                  <td>{{ r.jurisdiction ?? r.child?.county ?? '—' }}</td>
                  <td class="nowrap">{{ r.caseNumber }}</td>
                  <td>{{ kind(r.kind) }}</td>
                  <td>
                    {{
                      r.periodStart ? date(r.periodStart) + ' – ' + date(r.periodEnd ?? r.periodStart) : '—'
                    }}
                  </td>
                  <td>{{ r.specialist?.name ?? 'Not assigned' }}</td>
                  <td>
                    <span [class]="'ds-pill tone-' + tone(r.status)">{{ r.status }}</span>
                  </td>
                  <td>
                    {{
                      r.outcome
                        ? codes.label(r.kind === 'aca' ? 'ive-aca-status' : 'ive-outcome', r.outcome)
                        : 'Pending'
                    }}
                  </td>
                  <td class="nowrap">{{ r.subsidyStartOn ? date(r.subsidyStartOn) : '—' }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="12" class="ds-muted empty">No determinations here.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
    </ng-template>
  `,
})
export class AssistanceListComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  protected readonly tabs: { key: Tab; label: string }[] = [
    { key: 'aca', label: 'Adoption applicability' },
    { key: 'adoption', label: 'Adoption' },
    { key: 'guardianship', label: 'Guardianship' },
  ];
  /** Increment 188 (IVE-FC-3): one program, shown as a tab of the IV-E dashboard. */
  readonly program = input<Tab | null>(null);
  readonly total = output<number>();
  protected readonly tab = signal<Tab>('aca');
  protected readonly rows = signal<AssistanceRow[]>([]);
  /** Increment 199: the list loaded, so its figures are real (not zeros after a failure). */
  protected readonly listed = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly date = shortDate;
  protected readonly kind = (k: string) => KIND[k] ?? k;
  protected readonly q = signal({ clientId: '', first: '', last: '', status: '', county: '' });
  protected readonly statusOptions = computed(() =>
    this.codes.options(this.tab() === 'aca' ? 'ive-aca-status' : 'ive-outcome'),
  );
  /** Increment 259 (look kit): status tiles over the rows the search finds; choosing one narrows the table. */
  protected readonly tiles: KpiTile<AssistanceRow>[] = [
    {
      key: 'unassigned',
      label: 'Not assigned',
      context: 'Need a specialist',
      match: (r) => !r.specialist,
      tone: 'warning',
      icon: 'person',
    },
    {
      key: 'progress',
      label: 'In progress',
      context: 'With the specialist',
      match: (r) => !!r.specialist && (r.status === 'in-progress' || r.status === 'returned'),
      tone: 'info',
      icon: 'edit',
    },
    {
      key: 'submitted',
      label: 'Waiting for approval',
      context: 'With the IV-E supervisor',
      match: (r) => !!r.specialist && r.status === 'submitted',
      tone: 'info',
      icon: 'hourglass_empty',
    },
    {
      key: 'approved',
      label: 'Approved',
      context: 'Decided',
      match: (r) => !!r.specialist && r.status === 'approved',
      tone: 'success',
      icon: 'check_circle',
    },
  ];
  protected readonly chosen = signal<string | null>(null);
  protected readonly tone = iveTone;
  protected readonly shown = computed(() => tileRows(this.searched(), this.tiles, this.chosen()));
  /** Increment 259: the rail of the stand-alone page, and what the IV-E dashboard's rail shows. */
  protected readonly glance = computed(() => this.glanceOf(this.rows()));
  readonly glanceOut = output<ListGlance>({ alias: 'glance' });
  private glanceOf(rows: readonly AssistanceRow[]): ListGlance {
    const open = (r: AssistanceRow) => ['/app/eligibility/assistance', r.id];
    return {
      figures: [],
      donutLabel: 'Assistance determinations by status',
      unit: 'Determinations',
      slices: slicesBy(
        rows,
        (r) => r.status,
        (r) => iveTone(r.status),
      ),
      alerts: [
        ...openFirst(
          rows,
          (r) => !r.specialist,
          'unassigned',
          'Determinations without a specialist',
          (n) => `${count(n, 'determination')} not yet assigned.`,
          open,
        ),
        ...openFirst(
          rows,
          (r) => r.status === 'returned',
          'returned',
          'Determinations returned',
          (n) => `${count(n, 'determination')} sent back by the IV-E supervisor.`,
          open,
        ),
      ],
      recent: [],
    };
  }
  protected readonly searched = computed(() => {
    const q = this.q();
    const has = (v: string | null | undefined, term: string) =>
      !term.trim() || (v ?? '').toLowerCase().includes(term.trim().toLowerCase());
    return this.rows().filter(
      (r) =>
        has(r.child?.personNumber, q.clientId) &&
        has(r.child?.givenName, q.first) &&
        has(r.child?.familyName, q.last) &&
        has(`${r.jurisdiction ?? ''} ${r.child?.county ?? ''}`, q.county) &&
        (!q.status || (q.status === 'pending' ? !r.outcome : r.outcome === q.status)),
    );
  });

  /** Increment 196: the KPI strip over the determinations shown. */
  protected readonly figures = computed(() =>
    tally(this.searched(), { label: 'Determinations', icon: 'fact_check' }, [
      {
        key: 'unassigned',
        label: 'No specialist',
        icon: 'person_off',
        tone: 'warning',
        when: (r) => !r.specialist,
      },
      { key: 'pending', label: 'Not yet decided', icon: 'pending', tone: 'info', when: (r) => !r.outcome },
      {
        key: 'approved',
        label: 'Approved',
        icon: 'check_circle',
        tone: 'success',
        when: (r) => r.status === 'approved',
      },
    ]),
  );

  protected set(key: 'clientId' | 'first' | 'last' | 'status' | 'county', value: string): void {
    this.q.update((q) => ({ ...q, [key]: value ?? '' }));
  }

  async ngOnInit(): Promise<void> {
    await this.codes.load('ive-outcome', 'ive-aca-status');
    await this.load(this.program() ?? 'aca');
  }

  protected async load(tab: Tab): Promise<void> {
    this.tab.set(tab);
    this.problem.set(null);
    try {
      const rows = await this.api.assistanceList(tab === 'guardianship' ? 'guardianship' : 'adoption');
      const mine = rows.filter((r) => (tab === 'aca' ? r.kind === 'aca' : r.kind !== 'aca'));
      this.rows.set(mine);
      this.listed.set(true);
      this.total.emit(mine.length);
      this.glanceOut.emit(this.glanceOf(mine));
    } catch (err) {
      this.listed.set(false);
      this.problem.set(toProblem(err));
    }
  }
}
