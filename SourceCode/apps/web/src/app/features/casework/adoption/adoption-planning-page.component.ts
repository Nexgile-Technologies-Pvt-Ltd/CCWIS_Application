import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  AlertComponent,
  BadgeComponent,
  BreadcrumbComponent,
  IconComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  SectionMenuComponent,
  shortDate,
  StatusChipComponent,
} from '@ccwis/design/angular';
import type { AdoptionStepperView } from '../../../core/api/adoption-types';
import { CcwisApi, type ServiceCaseView } from '../../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../../core/api/api';
import { CodeLabels, personName } from '../../../shared/labels';
import { personIdOf } from '../../../shared/person-id';
import { CourtSectionComponent } from '../../court/court-section.component';
import { AdoptionPlacementAlertComponent, type PlacementAnswer } from './adoption-placement-alert.component';
import { AdoptionRailComponent } from './adoption-rail.component';
import { adoptionActivity, FIRST_STOP, needsPlacementAlert, stopMenu, stopRoute } from './adoption-stops';
import { AdoptionTprRecommendationComponent } from './adoption-tpr-recommendation.component';
import { BreakLinkStopComponent } from './break-link-stop.component';
import { FIRST_SUB_STEP, subStepRoute } from './planning-steps';

const PLANNING_STOP = 'adoption-planning';
import { PlanningStopComponent } from './planning-stop.component';
import { subsidyTabRoute, type SubsidyTab } from './adoption-subsidy';
import { AdoptionSubsidyStopComponent } from './adoption-subsidy-stop.component';

/**
 * Increment 280 (ADP1-12, ADP1-13, ADP1-30…ADP1-34, ADP2-32, ADP2-33, ADP3-22, ADP4-21, ADP4-33): the
 * adoption planning page. Its stepper holds the stops in the video's order (the decision table
 * `casework.adoption-stop-order`): TPR recommendation, Legal custody, Termination of parental rights,
 * Adoption planning, Adoption subsidy, Break the link. A stop still waiting for another says what to
 * complete first (the API refuses its writes too). The Legal custody and TPR stops show the same
 * court records as the Court tab; Adoption planning and Break the link host the adoption's existing
 * steps (the agency's extra steps stay there, Q12); increments 281 to 283 fill the planning
 * sub-steps, the subsidy and break the link. Reached from the permanency plan's Proceed, the case's
 * Adoption tab and the approval inbox; `/adoption?child=` finds (or starts) the child's adoption.
 */
@Component({
  selector: 'ccwis-adoption-planning-page',
  imports: [
    RouterLink,
    AlertComponent,
    BadgeComponent,
    BreadcrumbComponent,
    IconComponent,
    RecordHeaderComponent,
    RecordLayoutComponent,
    SectionMenuComponent,
    StatusChipComponent,
    CourtSectionComponent,
    AdoptionPlacementAlertComponent,
    AdoptionRailComponent,
    AdoptionTprRecommendationComponent,
    PlanningStopComponent,
    AdoptionSubsidyStopComponent,
    BreakLinkStopComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './adoption-planning-page.component.html',
  styleUrl: './adoption-planning-page.component.css',
})
export class AdoptionPlanningPageComponent {
  private readonly api = inject(CcwisApi);
  private readonly router = inject(Router);
  protected readonly codes = inject(CodeLabels);
  /** Route parameters: the case, the adoption and the stop; `child` (query) for the landing. */
  readonly id = input.required<string>();
  readonly aid = input<string>('');
  readonly stop = input<string>('');
  /** Increment 281: the sub-step of the adoption planning stop. */
  readonly sub = input<string>('');
  readonly child = input<string>('');

  protected readonly view = signal<AdoptionStepperView | null>(null);
  protected readonly caseView = signal<ServiceCaseView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  /** Landing without an adoption: the child has none yet. */
  protected readonly noAdoption = signal(false);
  /** Bumped to re-read the court records after the unknown parent joins the case. */
  protected readonly courtKey = signal(0);
  protected readonly date = shortDate;
  private readonly alert = viewChild(AdoptionPlacementAlertComponent);

  protected readonly current = computed(() => this.stop() || FIRST_STOP);
  protected readonly currentStop = computed(() => this.view()?.stops.find((s) => s.key === this.current()));
  protected readonly menu = computed(() => stopMenu(this.view()?.stops ?? []));
  protected readonly childPersonId = computed(() => this.view()?.childPersonId ?? this.child());
  protected readonly member = computed(() =>
    this.caseView()?.members.find((m) => m.personId === this.childPersonId()),
  );
  protected readonly childName = computed(() => personName(this.member()?.person) || 'the child');
  protected readonly meta = computed(() => {
    const p = this.member()?.person;
    const c = this.caseView();
    return [
      { label: 'Person ID', value: p ? personIdOf(p) : '' },
      { label: 'Date of birth', value: p?.birthDate ? this.date(p.birthDate) : 'Not known' },
      { label: 'Gender', value: p?.sex ? this.codes.label('sex', p.sex) : 'Not known' },
      ...(c ? [{ label: 'Case', value: c.caseNumber, link: ['/app/casework/cases', c.id] }] : []),
    ];
  });
  protected readonly activity = computed(() => {
    const c = this.caseView();
    const v = this.view();
    return c && v ? adoptionActivity(c.history, v.id, (iso) => this.date(iso)) : [];
  });
  /** ADP1-33: the "Unknown parent" can be added once the recommendation says a parent is unknown. */
  protected readonly canAddUnknown = computed(() => {
    const v = this.view();
    return !!v && v.canWork && !!v.tprRecommendation.answers?.parentUnknown && !v.unknownParentPersonId;
  });

  constructor() {
    void this.codes.load('sex');
    effect(() => {
      const caseId = this.id();
      const aid = this.aid();
      untracked(() => void this.load(caseId, aid));
    });
  }

  private async load(caseId: string, aid: string): Promise<void> {
    this.problem.set(null);
    try {
      if (!this.caseView() || this.caseView()?.id !== caseId)
        this.caseView.set(await this.api.serviceCase(caseId));
      if (!aid) return await this.land(caseId);
      this.view.set(await this.api.caseworkGet<AdoptionStepperView>(`adoptions/${aid}/stepper`));
      // Increment 281: the planning stop's sub-steps share one route, so a sub-step switch is a
      // parameter change (the stop's own unsaved-changes warning asks, D13).
      if (this.stop() === PLANNING_STOP && !this.sub())
        await this.router.navigate(subStepRoute(caseId, aid, FIRST_SUB_STEP), { replaceUrl: true });
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  /** `/adoption?child=`: the child's open (else latest) adoption at its first stop, or offer to start one. */
  private async land(caseId: string): Promise<void> {
    const list = await this.api.adoptions(caseId);
    const mine = list.filter((a) => !this.child() || a.childPersonId === this.child());
    const pick = mine.find((a) => !['finalised', 'withdrawn'].includes(a.status)) ?? mine[0];
    if (pick) {
      await this.router.navigate(stopRoute(caseId, pick.id), { replaceUrl: true });
      return;
    }
    this.noAdoption.set(true);
  }

  protected async start(): Promise<void> {
    await this.run(async () => {
      const created = await this.api.casework<{ id: string }>(`cases/${this.id()}/adoptions`, {
        childPersonId: this.child(),
      });
      this.noAdoption.set(false);
      await this.router.navigate(stopRoute(this.id(), created.id), { replaceUrl: true });
      return 'Adoption planning started.';
    });
  }

  protected openStop(stop: string): void {
    const v = this.view();
    // Increment 281: the adoption planning stop always opens at a sub-step.
    if (v)
      void this.router.navigate(
        stop === PLANNING_STOP
          ? subStepRoute(v.caseId, v.id, FIRST_SUB_STEP)
          : stopRoute(v.caseId, v.id, stop),
      );
  }

  /** Increment 281: a sub-step of the adoption planning stop. */
  protected openSub(sub: string): void {
    const v = this.view();
    if (v) void this.router.navigate(subStepRoute(v.caseId, v.id, sub));
  }

  /** Increment 282: a tab of the adoption subsidy stop (Subsidy agreement, rates, downloads). */
  protected openSubsidyTab(tab: SubsidyTab): void {
    const v = this.view();
    if (v) void this.router.navigate(subsidyTabRoute(v.caseId, v.id, tab));
  }

  protected failed(err: unknown): void {
    this.problem.set(toProblem(err));
  }

  /** A stop saved something: reload the page's reads and say so. */
  protected async reloadWith(message: string): Promise<void> {
    this.problem.set(null);
    this.notice.set(message);
    const v = this.view();
    if (!v) return;
    try {
      const [view, c] = await Promise.all([
        this.api.caseworkGet<AdoptionStepperView>(`adoptions/${v.id}/stepper`),
        this.api.serviceCase(v.caseId),
      ]);
      this.view.set(view);
      this.caseView.set(c);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  /** ADP1-34: after a TPR is recorded on the TPR stop, ask about the pre-adoptive home. */
  protected async courtChanged(message: string): Promise<void> {
    await this.reloadWith(message);
    const v = this.view();
    const recorded = /recorded|saved/i.test(message);
    if (v && recorded && this.current() === 'termination-of-parental-rights' && needsPlacementAlert(v))
      this.alert()?.open();
  }

  protected placementAnswer(a: PlacementAnswer): void {
    if (a === 'no')
      void this.router.navigate(['/app/casework/cases', this.id()], { queryParams: { tab: 'removal' } });
  }

  protected async addUnknownParent(): Promise<void> {
    const v = this.view();
    if (!v) return;
    await this.run(async () => {
      await this.api.casework(`adoptions/${v.id}/unknown-parent`, {});
      this.courtKey.update((k) => k + 1);
      return 'Unknown parent added to the case. Record their termination of parental rights below.';
    });
  }

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      await this.reloadWith(await work());
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
