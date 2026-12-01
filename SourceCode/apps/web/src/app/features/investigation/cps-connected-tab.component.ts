import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertComponent, LoaderComponent } from '@ccwis/design/angular';
import { CcwisApi, type CaseView, type ServiceCaseView } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { RemovalsSectionComponent } from '../casework/removals-section.component';
import { ServicePlanTreeComponent } from '../casework/service-plan-tree.component';
import { CourtSectionComponent } from '../court/court-section.component';

/** The CPS case tabs whose records live on the connected service case. */
export type ConnectedTab = 'removal' | 'court' | 'services';

const WHAT: Record<ConnectedTab, string> = {
  removal: 'Child removals and placements',
  court: 'Court petitions, hearings and orders',
  services: 'Services',
};

/**
 * Increment 152 (CJAMS CPS-IR case tabs CHILD REMOVAL, COURT and SERVICES, v1 f0081): the product
 * records removals, placements, court and the service plan on the service case (casework and court
 * modules). On the CPS case these tabs show the connected service case's records with the same
 * sections, through the casework and court APIs; who may record follows those modules (the family
 * worker and supervisor of the service case). Without a connected service case the tab says so and
 * the worker can ask the supervisor to connect one (the existing "Connect a service case" request).
 * The video never opens these tabs on a CPS case (open question in the increment 152 brief).
 */
@Component({
  selector: 'ccwis-cps-connected-tab',
  imports: [
    RouterLink,
    AlertComponent,
    LoaderComponent,
    RemovalsSectionComponent,
    CourtSectionComponent,
    ServicePlanTreeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (c().connectedServiceCase; as sc) {
      <p class="ds-muted">
        {{ what() }} are recorded on the connected service case
        <a [routerLink]="['/app/casework/cases', sc.id]">{{ sc.caseNumber }}</a
        >.
      </p>
      @if (problem(); as p) {
        <ds-alert type="error" heading="The service case could not be opened" [reference]="p.reference">{{
          p.message
        }}</ds-alert>
      } @else if (kind() === 'court') {
        <ccwis-court-section [caseId]="sc.id" (changed)="changed.emit($event)" />
      } @else if (serviceCase(); as s) {
        @if (kind() === 'removal') {
          <ccwis-removals-section [case]="s" (changed)="reload($event)" />
        } @else if (s.plan) {
          <h3 class="h3">Service plan</h3>
          <ccwis-service-plan-tree [case]="s" [editable]="false" />
        } @else {
          <p class="ds-muted">The service case has no service plan yet.</p>
        }
      } @else {
        <ds-loader label="Loading the service case…" />
      }
    } @else {
      <ds-alert type="info" heading="No service case is connected">
        {{ what() }} are recorded on the service case connected to this CPS case.
        @if (pending()) {
          A request to connect a service case is waiting for your supervisor.
        } @else if (canWork()) {
          Ask your supervisor to connect one.
        }
      </ds-alert>
      @if (canWork() && !pending()) {
        <button type="button" class="ds-btn small" (click)="requestConnection.emit()">
          Request a service case connection
        </button>
      }
    }
  `,
})
export class CpsConnectedTabComponent {
  private readonly api = inject(CcwisApi);
  readonly case = input.required<CaseView>();
  readonly kind = input.required<ConnectedTab>();
  readonly canWork = input(false);
  /** The worker asks for a service case connection (the page opens Supervisor requests). */
  readonly requestConnection = output<void>();
  readonly changed = output<string>();

  protected readonly c = this.case;
  protected readonly serviceCase = signal<ServiceCaseView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly what = computed(() => WHAT[this.kind()]);
  protected readonly pending = computed(() =>
    this.case().requests.some((r) => r.kind === 'service-connection' && r.status === 'submitted'),
  );

  constructor() {
    effect(() => {
      const id = this.case().connectedServiceCase?.id;
      if (id && this.kind() !== 'court') void this.load(id);
    });
  }

  protected async reload(message: string): Promise<void> {
    const id = this.case().connectedServiceCase?.id;
    if (id) await this.load(id);
    this.changed.emit(message);
  }

  private async load(id: string): Promise<void> {
    try {
      this.serviceCase.set(await this.api.serviceCase(id));
      this.problem.set(null);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
}
