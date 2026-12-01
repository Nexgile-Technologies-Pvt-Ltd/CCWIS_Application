import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { dueInfo, type RecentItem, RecentActivityComponent } from '@ccwis/design/angular';
import type { CaseRow, ServiceCaseRow } from '../../core/api/ccwis-api';
import { SessionService } from '../../core/session/session.service';
import { statusOf } from '../../shared/labels';

const SHOWN = 6;

/**
 * Workspace side panels for a supervisor (increment 94): the team's CPS cases and their own service
 * cases. Increment 157 moved the intake summary and Assign case to the supervisor dashboard and the
 * worker's cases to the worker dashboard (the CJAMS grids). Increment 252 (look rollout): each list
 * is the kit's recent activity card; the case's focus, number, status and next due date are kept.
 */
@Component({
  selector: 'ccwis-home-panels',
  imports: [RecentActivityComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (supervisor()) {
      @if (session.can('investigation.case.read', 'read')) {
        <ds-recent-activity
          heading="Team cases"
          allLabel="All cases"
          allLink="/app/investigation"
          [items]="teamItems()"
          empty="No open cases."
        />
      }
      @if (session.can('casework.case.read', 'read')) {
        <ds-recent-activity
          heading="My service cases"
          allLabel="All service cases"
          allLink="/app/casework"
          [items]="serviceItems()"
          empty="No service cases assigned to you."
        />
      }
    }
  `,
  styles: `
    :host {
      display: contents;
    }
  `,
})
export class HomePanelsComponent {
  protected readonly session = inject(SessionService);
  readonly cases = input<readonly CaseRow[]>([]);
  readonly supervisor = input(false);
  /** Increment 127: loaded once by the workspace (it counts them in the caseload tile). */
  readonly serviceCases = input<readonly ServiceCaseRow[]>([]);

  protected readonly teamItems = computed<RecentItem[]>(() =>
    this.cases()
      .slice(0, SHOWN)
      .map((c) => ({
        key: c.id,
        title: c.focus || c.caseNumber,
        link: ['/app/investigation/cases', c.id],
        detail: this.detail(
          `${pathwayLabel(c.pathway)} ${c.caseNumber} · ${statusOf(c.status).label}`,
          c.nextDue?.dueAt,
        ),
      })),
  );
  protected readonly serviceItems = computed<RecentItem[]>(() =>
    this.serviceCases()
      .slice(0, SHOWN)
      .map((c) => ({
        key: c.id,
        title: c.focus || c.caseNumber,
        link: ['/app/casework/cases', c.id],
        detail: this.detail(`${c.caseNumber} · ${statusOf(c.status).label}`, c.nextDue?.dueAt),
      })),
  );

  private detail(text: string, dueAt: string | undefined): string {
    const d = dueInfo(dueAt);
    return d ? `${text} · ${d.label}` : text;
  }
}

export function pathwayLabel(pathway: string): string {
  return pathway === 'ar' ? 'CPS-AR' : pathway === 'ir' ? 'CPS-IR' : pathway.toUpperCase();
}
