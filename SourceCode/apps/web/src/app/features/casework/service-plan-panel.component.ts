import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  type ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { AlertComponent, ChecklistComponent } from '@ccwis/design/angular';
import { CcwisApi, type StaffRef } from '../../core/api/ccwis-api';
import type { ServiceCaseView, ServicePlanRow } from '../../core/api/casework-types';
import { problemText, toProblem } from '../../core/api/api';
import { PlanRoutingDialogComponent } from './plan-routing-dialog.component';
import { PlanSignaturesComponent } from './plan-signatures.component';
import { PlanStartComponent } from './plan-start.component';
import { PlanVersionsComponent, splanName } from './plan-versions.component';
import { ServicePlanCardComponent } from './service-plan-card.component';
import { ServicePlanExtrasComponent } from './service-plan-extras.component';
import { ServicePlanTreeComponent } from './service-plan-tree.component';

type Version = ServiceCaseView['planVersions'][number];
type PlanView = Pick<ServiceCaseView, 'plan' | 'planVersions'>;

/**
 * Increment 236 (out-of-home spec part B, B12; part A OOH-38, OOH-40; gap Q-A12): the service plan
 * section of the case. The plans grid chooses a plan (the case's latest by default; another is read
 * from `casework/plans/:id/view`), and every part below works on the chosen plan: the plan card,
 * the plan details and candidacy, the goals, objectives and actions, the versions grid with the
 * routing grid behind the paper plane, the signatures, and ADD SERVICE PLAN / Create New Service
 * Plan Version.
 */
@Component({
  selector: 'ccwis-service-plan-panel',
  imports: [
    AlertComponent,
    ChecklistComponent,
    PlanRoutingDialogComponent,
    PlanSignaturesComponent,
    PlanStartComponent,
    PlanVersionsComponent,
    ServicePlanCardComponent,
    ServicePlanExtrasComponent,
    ServicePlanTreeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let pc = planCase();
    @if (problem(); as e) {
      <p class="ds-error" role="alert">{{ e }}</p>
    }
    <ccwis-plan-start
      [case]="pc"
      [canAddPlan]="canWork()"
      [canAddVersion]="canWork() && pc.plan?.status === 'approved'"
      (changed)="changed.emit($event)"
    />
    <ccwis-service-plan-card
      [plans]="case().servicePlans ?? []"
      [plan]="pc.plan"
      [versions]="pc.planVersions"
      [canWork]="canWork()"
      [versionsShown]="versionsShown()"
      (choose)="choose($event)"
      (toggleVersions)="versionsShown.set(!versionsShown())"
      (changed)="changed.emit($event)"
    />
    @if (pc.plan; as p) {
      @if (p.status === 'returned' && p.decisionNote) {
        <ds-alert type="warning" heading="Rejected by {{ p.decidedBy }}">{{ p.decisionNote }}</ds-alert>
      }
      <ccwis-service-plan-extras [case]="pc" [canWork]="canWork()" (changed)="changed.emit($event)" />
      <ccwis-service-plan-tree [case]="pc" [editable]="editable()" (changed)="changed.emit($event)" />
      @if (versionsShown()) {
        <ccwis-plan-versions
          [versions]="pc.planVersions"
          [members]="pc.members"
          [canWork]="canWork()"
          [mayCapture]="!!p.supervisorMaySign"
          [ready]="ready()"
          (send)="send($event)"
          (capture)="capture()"
          (changed)="changed.emit($event)"
        />
      }
      @if (editable()) {
        <h4 class="h4">Ready to send</h4>
        <ds-checklist [items]="p.checks" />
      }
      @if (p.status === 'submitted') {
        <p class="ds-muted">Waiting for the supervisor's decision.</p>
      }
      <div #signatures tabindex="-1">
        <ccwis-plan-signatures
          [case]="pc"
          [editable]="canWork()"
          [supervisor]="!!p.supervisorMaySign && case().status === 'open'"
          (changed)="changed.emit($event)"
        />
      </div>
    }
    <ccwis-plan-routing-dialog
      [supervisors]="supervisors()"
      [busy]="busy()"
      [subject]="sending()"
      (chosenSupervisor)="submit($event)"
    />
  `,
})
export class ServicePlanPanelComponent {
  private readonly api = inject(CcwisApi);
  readonly case = input.required<ServiceCaseView>();
  /** The family worker of the open case. */
  readonly canWork = input(false);
  /** The supervisors a version can be sent to (the routing grid). */
  readonly supervisors = input<readonly StaffRef[]>([]);
  readonly changed = output<string>();

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly versionsShown = signal(true);
  protected readonly sending = signal('');
  /** The plan chosen in the plans grid ('' = the case's latest plan) and what was read for it. */
  private readonly selected = signal('');
  private readonly detail = signal<PlanView | null>(null);
  private sendingId = '';
  private lastSupervisor = '';
  private readonly routing = viewChild.required(PlanRoutingDialogComponent);
  private readonly signaturesRef = viewChild<ElementRef<HTMLElement>>('signatures');

  protected readonly planCase = computed<ServiceCaseView>(() => {
    const c = this.case();
    const d = this.detail();
    return this.selected() && d?.plan?.seriesId === this.selected()
      ? { ...c, plan: d.plan, planVersions: d.planVersions }
      : c;
  });
  protected readonly editable = computed(() => {
    const s = this.planCase().plan?.status;
    return this.canWork() && (s === 'draft' || s === 'returned');
  });
  protected readonly ready = computed(() => (this.planCase().plan?.checks ?? []).every((x) => x.met));

  constructor() {
    // After a change the case is read again: read the chosen plan again too (or drop a deleted one).
    effect(() => {
      const plans = this.case().servicePlans ?? [];
      const latest = this.case().plan?.seriesId;
      const chosen = untracked(() => this.selected());
      if (!chosen) return;
      const row = plans.find((r) => r.seriesId === chosen);
      if (!row || chosen === latest) {
        this.selected.set('');
        this.detail.set(null);
      } else void this.read(row);
    });
  }

  protected choose(row: ServicePlanRow): void {
    if (row.seriesId === this.case().plan?.seriesId) {
      this.selected.set('');
      this.detail.set(null);
      return;
    }
    this.selected.set(row.seriesId);
    void this.read(row);
  }

  protected send(v: Version): void {
    this.sendingId = v.id;
    this.sending.set(`Send ${splanName(v.createdAt) || 'version ' + v.versionNo} to a supervisor.`);
    this.routing().open(this.lastSupervisor);
  }

  protected capture(): void {
    const el = this.signaturesRef()?.nativeElement;
    el?.scrollIntoView({ block: 'start' });
    el?.focus();
  }

  protected async submit(supervisorId: string): Promise<void> {
    this.lastSupervisor = supervisorId;
    this.busy.set(true);
    this.problem.set('');
    try {
      await this.api.casework(`plans/${this.sendingId}/transitions/submit`, { supervisorId });
      this.changed.emit('Service plan sent to your supervisor.');
    } catch (err) {
      this.problem.set(problemText(toProblem(err)));
    } finally {
      this.busy.set(false);
    }
  }

  private async read(row: ServicePlanRow): Promise<void> {
    this.problem.set('');
    try {
      this.detail.set(await this.api.caseworkGet<PlanView>(`plans/${row.currentVersionId}/view`));
    } catch (err) {
      this.problem.set(problemText(toProblem(err)));
    }
  }
}
