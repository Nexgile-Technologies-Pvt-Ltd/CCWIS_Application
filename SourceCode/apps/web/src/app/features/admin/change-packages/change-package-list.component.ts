import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  AlertComponent,
  DashboardGridComponent,
  DonutCardComponent,
  type GridColumn,
  type GridState,
  IconComponent,
  KpiGridComponent,
  KpiRowComponent,
  type KpiTile,
  PageHeaderComponent,
  PriorityAlertsComponent,
  SectionCardComponent,
} from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../../core/api/api';
import { SessionService } from '../../../core/session/session.service';
import { UsefulLinksComponent } from '../../../shared/useful-links.component';
import { packageAlerts, packageSlices, packageTiles } from '../admin-look';
import { type ChangePackage, ChangePackagesApi, STATUS } from './change-packages.api';

/**
 * List page: every change package with its status, and "new package" for authors.
 * Increment 260 (look kit): header drawing and navy primary action, KPI row, status tiles and pills
 * on the grid, and the rail (packages by status, priority alerts, useful links).
 */
@Component({
  selector: 'ccwis-change-package-list',
  imports: [
    PageHeaderComponent,
    KpiGridComponent,
    KpiRowComponent,
    AlertComponent,
    FormsModule,
    SectionCardComponent,
    DashboardGridComponent,
    DonutCardComponent,
    IconComponent,
    PriorityAlertsComponent,
    UsefulLinksComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="Configuration changes"
      subtitle="Every change to workflows, forms, code tables and roles goes through a package that someone else approves."
      [crumbs]="[{ label: 'Administration', link: '/app/admin' }, { label: 'Configuration changes' }]"
      art="documents"
    >
      @if (canAuthor()) {
        <button type="button" class="ds-btn primary" (click)="startPackage()">
          <ds-icon name="add" [size]="18" /> New package
        </button>
      }
    </ds-page-header>
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference">{{ p.message }}</ds-alert>
    }
    <ds-dashboard-grid railLabel="Configuration changes at a glance">
      <!-- Increment 199: figures only once the list has loaded (a failure is not zero). -->
      @if (state() === 'ready') {
        <ds-kpi-row kpis fit label="Change packages at a glance" [tiles]="figures()" />
      }
      <!-- Increment 197: the new-package form and the list each in a section card. -->
      @if (canAuthor()) {
        <ds-section-card banded heading="Start a package" dense>
          <form class="create" (ngSubmit)="create()">
            <label for="new-title">New package title</label>
            <div class="row">
              <input id="new-title" name="title" [(ngModel)]="title" minlength="3" required />
              <button type="submit" class="btn primary" [disabled]="busy()">Create package</button>
            </div>
          </form>
        </ds-section-card>
      }
      <ds-section-card
        class="list"
        banded
        heading="Package list"
        [count]="state() === 'ready' ? rows().length : null"
      >
        <ds-kpi-grid
          caption="Change packages"
          [tiles]="tiles"
          [compactTiles]="true"
          [status]="statusLabel"
          [exportable]="true"
          [columns]="columns"
          [rows]="rows()"
          [state]="state()"
          emptyMessage="No configuration changes yet. Create a package to start one."
        />
      </ds-section-card>
      <div rail class="ds-rail-stack">
        @if (state() === 'ready') {
          <ds-donut-card
            heading="Packages by status"
            label="Change packages by status"
            unit="Packages"
            [slices]="slices()"
          />
          <ds-priority-alerts [alerts]="alerts()" />
        }
        <ccwis-useful-links />
      </div>
    </ds-dashboard-grid>
  `,
  styles: `
    .list {
      overflow: visible;
    }
    .create {
      max-width: 40rem;
    }
    label {
      display: block;
      font-weight: 600;
      margin-bottom: 0.25rem;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    input {
      flex: 1 1 16rem;
      font: inherit;
      padding: 0.5rem;
      border: 1px solid var(--text);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--text);
    }
    .btn {
      font: inherit;
      font-weight: 700;
      border-radius: var(--radius);
      padding: 0.5rem 1rem;
      cursor: pointer;
    }
    .primary {
      background: var(--primary);
      color: var(--bg);
      border: 2px solid var(--primary);
    }
  `,
})
export class ChangePackageListComponent implements OnInit {
  protected readonly session = inject(SessionService);
  private readonly api = inject(ChangePackagesApi);
  private readonly router = inject(Router);
  protected readonly rows = signal<ChangePackage[]>([]);
  protected readonly state = signal<GridState>('loading');
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly canAuthor = computed(() => this.session.can('config.change-package.author', 'use'));
  protected title = '';
  /** Increment 260: the KPI row, the donut and the alerts over the packages listed. */
  protected readonly figures = computed(() => packageTiles(this.rows()));
  protected readonly slices = computed(() => packageSlices(this.rows()));
  protected readonly alerts = computed(() => packageAlerts(this.rows()));

  /** Increment 82: KPI tiles over the list; choosing one shows its records below. */
  protected readonly tiles: KpiTile<ChangePackage>[] = [
    {
      key: 'draft',
      label: 'Drafts',
      context: 'Being prepared',
      match: (r) => r.status === 'draft',
      tone: 'neutral',
      icon: 'edit',
    },
    {
      key: 'submitted',
      label: 'Waiting for approval',
      context: 'With a second administrator',
      match: (r) => r.status === 'submitted',
      tone: 'info',
      icon: 'hourglass_empty',
    },
    {
      key: 'approved',
      label: 'Approved',
      context: 'Ready to promote',
      match: (r) => r.status === 'approved',
      tone: 'warning',
      icon: 'verified_user',
    },
    {
      key: 'promoted',
      label: 'Promoted',
      context: 'In effect',
      match: (r) => r.status === 'promoted',
      tone: 'success',
      icon: 'check_circle',
    },
  ];
  protected readonly statusLabel = (r: ChangePackage) => STATUS[r.status].label;
  protected readonly columns: GridColumn<ChangePackage>[] = [
    {
      key: 'title',
      label: 'Title',
      value: (p) => p.title,
      sortable: true,
      link: (p) => `/app/admin/change-packages/${p.id}`,
    },
    {
      key: 'status',
      label: 'Status',
      value: (p) => STATUS[p.status].label,
      sortable: true,
      pill: (p) => STATUS[p.status].tone,
    },
    { key: 'items', label: 'Items', align: 'end', value: (p) => String(p.versions.length) },
  ];

  async ngOnInit(): Promise<void> {
    try {
      this.rows.set(await this.api.list());
      this.state.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.state.set('error');
    }
  }

  /** Increment 260: the header's primary action moves to the new package's title. */
  protected startPackage(): void {
    const el = document.getElementById('new-title');
    el?.scrollIntoView({ block: 'center' });
    el?.focus();
  }

  protected async create(): Promise<void> {
    if (this.title.trim().length < 3) return;
    this.busy.set(true);
    try {
      const pkg = await this.api.create(this.title.trim());
      await this.router.navigate(['/app/admin/change-packages', pkg.id]);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
