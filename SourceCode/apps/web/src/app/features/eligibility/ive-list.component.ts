import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  DashboardGridComponent,
  KpiRowComponent,
  type KpiRowTile,
  PageHeaderComponent,
} from '@ccwis/design/angular';
import { SessionService } from '../../core/session/session.service';
import { ListRailComponent } from '../finance/list-rail.component';
import { AssistanceListComponent } from './assistance-list.component';
import type { ListGlance } from './elig-glance';
import { IveApprovalsComponent } from './ive-approvals.component';
import { IveFcListComponent } from './ive-fc-list.component';

type Program = 'foster-care' | 'guardianship' | 'adoption' | 'aca' | 'approvals';

/**
 * The IV-E dashboard (increment 13; increment 188, IVE-FC-3 from FD 11 img14 and S3-FC r3): the
 * program tabs Foster Care, Guardianship, Adoption, Adoption Applicability and, for the IV-E
 * supervisor, Approvals, each with its Total Cases. The adoption and guardianship lists are those of
 * increment 171; the Approvals tab lists the IV-E approval requests (IVE-FC-65).
 *
 * Increment 259 (look kit): the page header drawing, the tabs and the program list in the centre,
 * and the rail of the tab shown (donut by status, priority alerts, recent requests, useful links),
 * from the rows the tab loaded.
 */
@Component({
  selector: 'ccwis-ive-list',
  imports: [
    PageHeaderComponent,
    DashboardGridComponent,
    KpiRowComponent,
    ListRailComponent,
    IveFcListComponent,
    AssistanceListComponent,
    IveApprovalsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './ive-page.component.css',
  template: `
    <ds-page-header
      title="IV-E eligibility"
      subtitle="Title IV-E foster care, guardianship and adoption determinations."
      [crumbs]="[{ label: 'Workspace', link: '/app/home' }, { label: 'IV-E eligibility' }]"
      art="family"
    />
    <div class="tabs" role="tablist" aria-label="IV-E program">
      @for (t of programs(); track t.key) {
        <button
          type="button"
          role="tab"
          [id]="'prog-' + t.key"
          aria-controls="prog-panel"
          [attr.aria-selected]="program() === t.key"
          (click)="choose(t.key)"
        >
          {{ t.label }}
        </button>
      }
    </div>
    <ds-dashboard-grid railLabel="IV-E at a glance">
      @if (figures().length) {
        <ds-kpi-row kpis fit label="IV-E program at a glance" [tiles]="figures()" />
      }
      <!-- Increment 196: the program list in a card. -->
      <div id="prog-panel" class="ds-card" role="tabpanel" [attr.aria-labelledby]="'prog-' + program()">
        <div class="ds-card-body">
          <p class="ds-muted ive-total" aria-live="polite">
            Total Cases: <strong>{{ total() ?? '…' }}</strong>
          </p>
          @switch (program()) {
            @case ('foster-care') {
              <ccwis-ive-fc-list (total)="total.set($event)" (glance)="glance.set($event)" />
            }
            @case ('approvals') {
              <ccwis-ive-approvals (total)="total.set($event)" (glance)="glance.set($event)" />
            }
            @case ('guardianship') {
              <ccwis-assistance-list
                program="guardianship"
                (total)="total.set($event)"
                (glance)="glance.set($event)"
              />
            }
            @case ('adoption') {
              <ccwis-assistance-list
                program="adoption"
                (total)="total.set($event)"
                (glance)="glance.set($event)"
              />
            }
            @case ('aca') {
              <ccwis-assistance-list
                program="aca"
                (total)="total.set($event)"
                (glance)="glance.set($event)"
              />
            }
          }
        </div>
      </div>
      <ccwis-list-rail
        rail
        [ready]="glance() !== null"
        donutHeading="By status"
        [donutLabel]="glance()?.donutLabel ?? ''"
        [unit]="glance()?.unit ?? 'Total'"
        [slices]="glance()?.slices ?? []"
        [alerts]="glance()?.alerts ?? []"
        [recent]="glance()?.recent ?? []"
        [showRecent]="program() === 'approvals'"
        recentHeading="Latest requests"
        recentEmpty="No approval requests here."
      />
    </ds-dashboard-grid>
  `,
})
export class IveListComponent {
  private readonly session = inject(SessionService);
  protected readonly program = signal<Program>('foster-care');
  protected readonly total = signal<number | null>(null);
  /** Increment 259: what the tab shown loaded, for the rail; none while it loads. */
  protected readonly glance = signal<ListGlance | null>(null);
  protected readonly programs = computed(() => [
    { key: 'foster-care' as Program, label: 'Foster Care' },
    { key: 'guardianship' as Program, label: 'Guardianship' },
    { key: 'adoption' as Program, label: 'Adoption' },
    { key: 'aca' as Program, label: 'Adoption Applicability' },
    ...(this.session.can('eligibility.ive.approve', 'use')
      ? [{ key: 'approvals' as Program, label: 'Approvals' }]
      : []),
  ]);
  /** Increment 259: the tab's figures (the assistance tabs show their own row inside the list). */
  protected readonly figures = computed((): readonly KpiRowTile[] => this.glance()?.figures ?? []);
  protected choose(p: Program): void {
    this.total.set(null);
    this.glance.set(null);
    this.program.set(p);
  }
}
