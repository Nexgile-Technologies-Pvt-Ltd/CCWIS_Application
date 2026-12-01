import { ChangeDetectionStrategy, Component, inject, type OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertComponent, IconComponent, LoaderComponent, PageHeaderComponent } from '@ccwis/design/angular';
import { type CaseRow, CcwisApi, type ServiceCaseRow } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { WorkerDashboardComponent } from './worker-dashboard.component';

/**
 * Mockups 2026-11-06 (approved "My Cases" page): the worker's assigned case lists on a page of
 * their own, from the Workspace's "My Cases" button and the Cases navigation. The same three lists
 * as the Workspace's "My Cases" tab (My IR Cases, My Service Case, My AR Cases), each with its own
 * columns, search, Open / Closed choice, export and pager, in one "Assigned Case Lists" card.
 * Each list shows only with the permission the Workspace checks for it; the server still decides
 * what the lists hold (PR1).
 */
@Component({
  selector: 'ccwis-my-cases',
  imports: [
    AlertComponent,
    IconComponent,
    LoaderComponent,
    PageHeaderComponent,
    RouterLink,
    WorkerDashboardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="My Cases"
      subtitle="Your assigned CPS, service and AR cases, with each list's own filters and actions."
      [crumbs]="[{ label: 'Workspace', link: '/app/home' }, { label: 'Cases' }, { label: 'My Cases' }]"
      art=""
    >
      <a class="ds-btn primary" routerLink="/app/home"
        ><ds-icon name="arrow_back" [size]="18" /><span class="sr-only">Back to</span> Workspace</a
      >
    </ds-page-header>
    @if (problem(); as p) {
      <ds-alert type="error" heading="Your cases could not be loaded" [reference]="p.reference">{{
        p.message
      }}</ds-alert>
    } @else if (loaded()) {
      @if (canCps() || canService()) {
        <ccwis-worker-dashboard
          framed
          [cases]="cases()"
          [serviceCases]="serviceCases()"
          [serviceState]="serviceFailed() ? 'error' : 'ready'"
        />
      } @else {
        <p class="ds-muted">You have no case lists.</p>
      }
    } @else {
      <ds-loader label="Loading your cases…" />
    }
  `,
  styles: `
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  `,
})
export class MyCasesComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly canCps = () => this.session.can('investigation.case.read', 'read');
  protected readonly canService = () => this.session.can('casework.case.read', 'read');
  protected readonly cases = signal<CaseRow[]>([]);
  protected readonly serviceCases = signal<ServiceCaseRow[]>([]);
  /** As on the Workspace: the service cases failing is shown in their list, not as an empty list. */
  protected readonly serviceFailed = signal(false);
  protected readonly loaded = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      const [cases, service] = await Promise.all([
        this.canCps() ? this.api.cases('mine') : Promise.resolve([]),
        this.canService()
          ? this.api.serviceCases('mine').catch((): ServiceCaseRow[] => {
              this.serviceFailed.set(true);
              return [];
            })
          : Promise.resolve([]),
      ]);
      // The Workspace's lists: every case of the worker but expunged ones, closed ones too.
      this.cases.set(cases.filter((c) => c.status !== 'expunged'));
      this.serviceCases.set(service);
      this.loaded.set(true);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
}
