import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import {
  AlertComponent,
  DashboardGridComponent,
  DataGridComponent,
  DonutCardComponent,
  type GridColumn,
  KpiRowComponent,
  PageHeaderComponent,
  PriorityAlertsComponent,
  RecentActivityComponent,
  shortDateTime,
  type StripItem,
} from '@ccwis/design/angular';
import { jumpTo } from '../../../shared/section-jump';
import { UsefulLinksComponent } from '../../../shared/useful-links.component';
import { healthSlices, healthTone, interfaceAlerts, interfaceRecent } from '../admin-look';
import { type ApiProblem, toProblem } from '../../../core/api/api';
import { SessionService } from '../../../core/session/session.service';
import { ExchangeLogComponent } from './exchange-log.component';
import { InterfaceConfigComponent } from './interface-config.component';
import { type AdapterRow, InterfacesApi } from './interfaces.api';

const DIRECTION: Readonly<Record<string, string>> = {
  outbound: 'Outgoing',
  inbound: 'Incoming',
  both: 'Both ways',
};

/**
 * Increment 166: the interface and integration monitor (model2 `admin-interface-monitor`; 45 CFR
 * 1355.52(e)): each adapter with its direction, schedule, transport, endpoint, health and last
 * activity; its configuration (with `interfaces.adapter.manage`); and the exchange log.
 * Increment 260 (look kit): header drawing, KPI row, health pills, and the rail (interfaces by
 * health, priority alerts that open the exchange log, recent interface activity, useful links).
 */
@Component({
  selector: 'ccwis-interface-monitor',
  imports: [
    AlertComponent,
    DataGridComponent,
    DashboardGridComponent,
    DonutCardComponent,
    KpiRowComponent,
    PriorityAlertsComponent,
    RecentActivityComponent,
    UsefulLinksComponent,
    PageHeaderComponent,
    InterfaceConfigComponent,
    ExchangeLogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="Interfaces"
      subtitle="Data exchanges with partner systems: what each interface sends or receives, how it is configured and every message"
      [crumbs]="[{ label: 'Administration', link: '/app/admin' }, { label: 'Interfaces' }]"
      art="documents"
    />
    <div aria-live="polite">
      @if (notice()) {
        <ds-alert type="success">{{ notice() }}</ds-alert>
      }
    </div>
    @if (problem(); as p) {
      <ds-alert type="error" heading="The interfaces could not be loaded" [reference]="p.reference"
        ><p>{{ p.message }}</p></ds-alert
      >
    }
    <!-- Increment 197: the exchanges at a glance. -->
    <!-- Increment 199: figures only once the list has loaded (a failure is not zero). -->
    <ds-dashboard-grid railLabel="Interfaces at a glance">
      @if (state() === 'ready') {
        <ds-kpi-row kpis fit label="Exchanges at a glance" [tiles]="glance()" />
      }
      <section class="ds-card ds-banded" aria-labelledby="ifc-h">
        <header><h2 id="ifc-h">Interfaces</h2></header>
        <div class="ds-card-body">
          <ds-data-grid
            caption="Interfaces"
            [columns]="columns"
            [rows]="adapters()"
            [state]="state()"
            [status]="healthOf"
            [searchable]="false"
            emptyMessage="No interfaces are available in this release."
          />
        </div>
      </section>
      @if (selected(); as a) {
        <ccwis-interface-config [adapter]="a" (saved)="onSaved($event)" />
      }
      <ccwis-exchange-log [adapters]="adapters()" [canReplay]="canReplay()" />
      <div rail class="ds-rail-stack">
        @if (state() === 'ready') {
          <ds-donut-card
            heading="Interfaces by status"
            label="Interfaces by status"
            unit="Interfaces"
            [slices]="slices()"
          />
          <ds-priority-alerts [alerts]="alerts()" (chosen)="jump('log-h')" />
          <ds-recent-activity
            heading="Recent interface activity"
            [items]="recent()"
            empty="No interface has run yet."
          />
        }
        <ccwis-useful-links />
      </div>
    </ds-dashboard-grid>
  `,
  styleUrl: './interfaces.css',
})
export class InterfaceMonitorComponent implements OnInit {
  private readonly api = inject(InterfacesApi);
  private readonly session = inject(SessionService);
  protected readonly adapters = signal<AdapterRow[]>([]);
  protected readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  private readonly selectedId = signal<string | null>(null);
  protected readonly selected = computed(
    () => this.adapters().find((a) => a.id === this.selectedId()) ?? null,
  );
  private readonly canManage = computed(() => this.session.can('interfaces.adapter.manage', 'use'));
  protected readonly canReplay = computed(() => this.session.can('interfaces.exchange.replay', 'use'));
  protected readonly healthOf = (a: AdapterRow) => a.health;
  protected readonly jump = jumpTo;
  /** Increment 260: the rail, from the interfaces listed. */
  protected readonly slices = computed(() => healthSlices(this.adapters()));
  protected readonly alerts = computed(() => interfaceAlerts(this.adapters()));
  protected readonly recent = computed(() =>
    interfaceRecent(this.adapters()).map((i) => ({ key: i.key, title: i.title, detail: i.detail })),
  );
  /** Increment 197: health and message figures over the interfaces listed. */
  protected readonly glance = computed<StripItem[]>(() => {
    const a = this.adapters();
    const sum = (f: (r: AdapterRow) => number) => a.reduce((n, r) => n + f(r), 0);
    const attention = a.filter((r) => r.health === 'Degraded' || r.health === 'Failed').length;
    const failed = sum((r) => r.counts.deadLettered);
    return [
      { key: 'n', label: 'Interfaces available', value: a.length, icon: 'link' },
      {
        key: 'ok',
        label: 'Working normally',
        value: a.filter((r) => r.health === 'Healthy').length,
        tone: 'success',
        icon: 'check_circle',
      },
      {
        key: 'att',
        label: 'Need attention',
        value: attention,
        tone: attention ? 'error' : 'neutral',
        icon: attention ? 'error' : 'check_circle',
      },
      {
        key: 'w',
        label: 'Messages waiting or retrying',
        value: sum((r) => r.counts.pending + r.counts.retrying),
        tone: 'info',
        icon: 'schedule',
      },
      {
        key: 'f',
        label: 'Messages that failed',
        value: failed,
        tone: failed ? 'warning' : 'neutral',
        icon: 'warning',
      },
    ];
  });
  protected readonly columns: GridColumn<AdapterRow>[] = [
    { key: 'name', label: 'Interface', value: (a) => a.name },
    // Unified pass (U-GRID): the interface, then how it is doing (status, messages, last run), then
    // how it is set up; Status no longer sits past the card's edge at 1440.
    { key: 'health', label: 'Status', value: (a) => a.health, pill: (a) => healthTone(a.health) },
    {
      key: 'counts',
      label: 'Messages',
      minWidth: '15rem',
      value: (a) =>
        `${a.counts.delivered} done, ${a.counts.pending} waiting, ${a.counts.retrying} retrying, ${a.counts.deadLettered} failed`,
    },
    {
      key: 'last',
      label: 'Last run',
      value: (a) => shortDateTime(a.lastActivityAt),
      sortValue: (a) => a.lastActivityAt ?? '',
    },
    { key: 'direction', label: 'Direction', value: (a) => DIRECTION[a.direction] ?? a.direction },
    { key: 'enabled', label: 'Enabled', value: (a) => (a.config?.enabled ? 'Yes' : 'No') },
    {
      key: 'schedule',
      label: 'Schedule',
      value: (a) =>
        !a.config
          ? 'Not configured'
          : a.config.trigger === 'schedule'
            ? `Every ${a.config.everyMinutes} minutes`
            : 'As events happen',
    },
    { key: 'transport', label: 'Transport', value: (a) => a.config?.transport ?? a.transports.join(', ') },
    { key: 'endpoint', label: 'Endpoint', value: (a) => a.config?.endpointName ?? '' },
    {
      key: 'configure',
      label: 'Configuration',
      value: () => '',
      sortable: false,
      filterable: false,
      action: {
        label: () => (this.canManage() ? 'Configure' : 'View'),
        run: (a) => this.selectedId.set(a.id),
        disabled: (a) => !this.canManage() && !a.config,
        ariaLabel: (a) => `${this.canManage() ? 'Configure' : 'View'} ${a.name}`,
      },
    },
  ];

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.adapters.set(await this.api.adapters());
      this.state.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.state.set('error');
    }
  }

  protected async onSaved(message: string): Promise<void> {
    this.notice.set(message);
    await this.load();
  }
}
