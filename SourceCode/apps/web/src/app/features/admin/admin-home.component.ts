import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  DashboardGridComponent,
  DonutCardComponent,
  IconComponent,
  KpiRowComponent,
  PageHeaderComponent,
  PriorityAlertsComponent,
  RecentActivityComponent,
} from '@ccwis/design/angular';
import { SessionService } from '../../core/session/session.service';
import { UsefulLinksComponent } from '../../shared/useful-links.component';
import { adminAlerts, adminTiles, interfaceRecent, packageSlices, type AdminLists } from './admin-look';
import { type ChangePackage, ChangePackagesApi } from './change-packages/change-packages.api';
import { type AdapterRow, InterfacesApi } from './interfaces/interfaces.api';
import { OrgUnitsApi, type StaffMember } from './org-units/org-units.api';

/**
 * Administration landing page: links only to what this user may open. Increment 197 (UX rollout):
 * the subtitle and one raised card per function with its icon; the same links and words.
 * Increment 260 (look kit): the header drawing, KPI tiles and the rail (priority alerts,
 * configuration changes by status, recent interface activity, useful links) from the lists each
 * function's page already reads, each only with that page's permission. A list that fails draws
 * nothing (never zero).
 */
@Component({
  selector: 'ccwis-admin-home',
  imports: [
    PageHeaderComponent,
    RouterLink,
    IconComponent,
    DashboardGridComponent,
    DonutCardComponent,
    KpiRowComponent,
    PriorityAlertsComponent,
    RecentActivityComponent,
    UsefulLinksComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="Administration"
      subtitle="Configure the system for your agency. Every change is recorded."
      [crumbs]="[{ label: 'Administration' }]"
      art="documents"
    >
      @if (session.can('config.change-package.author', 'use')) {
        <a class="ds-btn primary" routerLink="/app/admin/change-packages"
          ><ds-icon name="add" [size]="18" /> Start a change package</a
        >
      }
    </ds-page-header>
    <ds-dashboard-grid railLabel="Administration at a glance">
      @if (tiles().length) {
        <ds-kpi-row kpis fit label="Administration at a glance" [tiles]="tiles()" />
      }
      <ul class="cards">
        @if (canPackages()) {
          <li>
            <span class="icon"><ds-icon name="settings" [size]="24" /></span>
            <div>
              <a routerLink="/app/admin/change-packages">Configuration changes</a>
              <p>Draft, approve and make live changes to workflows, forms, code tables and roles.</p>
            </div>
          </li>
        }
        @if (canUnits()) {
          <li>
            <span class="icon"><ds-icon name="groups" [size]="24" /></span>
            <div>
              <a routerLink="/app/admin/org-units">Organisation units</a>
              <p>The state, regions, counties and teams, and which team each user belongs to.</p>
            </div>
          </li>
        }
        @if (canInterfaces()) {
          <li>
            <span class="icon"><ds-icon name="link" [size]="24" /></span>
            <div>
              <a routerLink="/app/admin/interfaces">Interfaces</a>
              <p>Data exchanges with partner systems: configuration, the exchange log and failed messages.</p>
            </div>
          </li>
        }
        @if (canBranding()) {
          <li>
            <span class="icon"><ds-icon name="image" [size]="24" /></span>
            <div>
              <a routerLink="/app/admin/branding">Branding</a>
              <p>The agency logo shown at the top left after sign-in, in place of the CCWIS logo.</p>
            </div>
          </li>
        }
        @if (!canPackages() && !canUnits() && !canInterfaces() && !canBranding()) {
          <li><p>You have no administration functions. Ask your administrator if you need one.</p></li>
        }
      </ul>
      <div rail class="ds-rail-stack">
        <ds-priority-alerts [alerts]="alerts()" />
        @if (packages(); as p) {
          <ds-donut-card
            heading="Configuration changes"
            label="Change packages by status"
            unit="Packages"
            [slices]="packageSlices(p)"
          />
        }
        @if (adapters(); as a) {
          <ds-recent-activity
            heading="Recent interface activity"
            [items]="recent(a)"
            empty="No interface has run yet."
          />
        }
        <ccwis-useful-links />
      </div>
    </ds-dashboard-grid>
  `,
  styles: `
    .cards {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: var(--density-gap);
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
    }
    li {
      display: flex;
      gap: var(--space-3);
      align-items: flex-start;
      background: var(--surface);
      border: 1px solid var(--line);
      border-top: 0.25rem solid var(--primary);
      border-radius: var(--radius-card);
      box-shadow: var(--elev-1);
      padding: var(--space-4);
    }
    .icon {
      color: var(--primary);
      background: var(--primary-subtle);
      border-radius: var(--radius-md);
      padding: var(--space-2);
      line-height: 0;
    }
    a:not(.ds-btn) {
      font-weight: 700;
      font-size: var(--text-lg);
    }
    /* Unified pass: the whole card opens its area (the link covers the card; same link, same name). */
    li {
      position: relative;
      transition: transform 0.15s ease;
    }
    li a:not(.ds-btn)::after {
      content: '';
      position: absolute;
      inset: 0;
      border-radius: inherit;
    }
    li:has(a:hover) {
      border-color: var(--primary);
      transform: translateY(-1px);
    }
    li:has(a:focus-visible) {
      outline: 2px solid var(--focus, var(--primary));
      outline-offset: 2px;
    }
    @media (prefers-reduced-motion: reduce) {
      li {
        transition: none;
      }
      li:has(a:hover) {
        transform: none;
      }
    }
    p {
      margin: var(--space-2) 0 0;
      color: var(--muted);
    }
  `,
})
export class AdminHomeComponent implements OnInit {
  protected readonly session = inject(SessionService);
  private readonly packagesApi = inject(ChangePackagesApi);
  private readonly unitsApi = inject(OrgUnitsApi);
  private readonly interfacesApi = inject(InterfacesApi);
  protected readonly canPackages = computed(() => this.session.can('config.change-package.read', 'read'));
  protected readonly canUnits = computed(() => this.session.can('platform.org-unit.manage', 'use'));
  protected readonly canInterfaces = computed(() => this.session.can('interfaces.adapter.read', 'read'));
  /** Increment 262: the tenant branding setting. */
  protected readonly canBranding = computed(() => this.session.can('platform.branding.manage', 'use'));
  /** Increment 260: each list once loaded; null when not permitted, still loading or failed. */
  protected readonly packages = signal<readonly ChangePackage[] | null>(null);
  protected readonly staff = signal<readonly StaffMember[] | null>(null);
  protected readonly adapters = signal<readonly AdapterRow[] | null>(null);
  private readonly lists = computed<AdminLists>(() => ({
    packages: this.packages(),
    staff: this.staff(),
    adapters: this.adapters(),
  }));
  protected readonly tiles = computed(() => adminTiles(this.lists()));
  protected readonly alerts = computed(() => adminAlerts(this.lists()));
  protected readonly recent = interfaceRecent;
  protected readonly packageSlices = packageSlices;

  ngOnInit(): void {
    const read = <T>(allowed: boolean, load: () => Promise<T>, into: (v: T) => void) => {
      if (allowed) load().then(into, () => undefined);
    };
    read(
      this.canPackages(),
      () => this.packagesApi.list(),
      (v) => this.packages.set(v),
    );
    read(
      this.canUnits(),
      () => this.unitsApi.staff(),
      (v) => this.staff.set(v),
    );
    read(
      this.canInterfaces(),
      () => this.interfacesApi.adapters(),
      (v) => this.adapters.set(v),
    );
  }
}
