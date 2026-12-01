import { SenAlertComponent } from './sen-alert.component';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  signal,
  effect,
  untracked,
} from '@angular/core';
import { serviceCaseMenu } from './service-case-menu';
import { UiSettings } from '../../core/ui-settings.service';
import { ServiceCaseRailComponent } from './service-case-rail.component';
import { AssessmentFormRailComponent } from '../../shared/assessment-form-rail.component';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { PermanencyRailComponent } from './permanency-rail.component';
import { proceedDestination, type ProceedRequest } from './permanency-proceed';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import {
  AlertComponent,
  BadgeComponent,
  BreadcrumbComponent,
  EmptyStateComponent,
  FormRendererComponent,
  IconComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  SectionMenuComponent,
  shortDate,
  type StageItem,
  StagePathComponent,
  StatusChipComponent,
  TimelineComponent,
} from '@ccwis/design/angular';
import { CcwisApi, type ServiceCaseView } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { toTimeline } from '../../shared/history';
import { CourtSectionComponent } from '../court/court-section.component';
import { SubsidyPaymentsSectionComponent } from '../finance/subsidy-payments-section.component';
import { SubsidyPaymentsRailComponent } from '../finance/subsidy-payments-rail.component';
import { PurchasesSectionComponent } from '../finance/purchases-section.component';
import { ExpensesSectionComponent } from '../finance/expenses-section.component';
import { AdoptionSectionComponent } from './adoption-section.component';
import { GuardianshipSectionComponent } from './guardianship-section.component';
import { ContactsSectionComponent } from './contacts-section.component';
import { ProgramSectionComponent } from './program-section.component';
import { CaseQuickPersonsComponent } from './case-quick-persons.component';
import { IcwaSectionComponent } from '../icwa/icwa-section.component';
import { IcpcSectionComponent } from '../icpc/icpc-section.component';
import { CreditSectionComponent } from './credit-section.component';
import { EsignSectionComponent } from '../esign/esign-section.component';
import { PermanencySectionComponent } from './permanency-section.component';
import { RemovalsSectionComponent } from './removals-section.component';
import { SafeCareSectionComponent } from './safe-care-section.component';
import { ageText, CodeLabels, formCodeTables, personName, statusOf, workerText } from '../../shared/labels';
import { personIdOf } from '../../shared/person-id';
import { ProgramAssignmentsComponent } from '../../shared/program-assignments.component';
import { ServiceAgreementComponent } from './service-agreement.component';
import { ServiceLogComponent } from './service-log.component';
import { CaseAssessmentsComponent } from './case-assessments.component';
import { AddPersonComponent } from '../../shared/add-person.component';
import { CaseSummaryComponent, summaryPeople } from '../../shared/case-summary.component';
import { CaseRecordsComponent } from '../../shared/case-records.component';
import { elapsedDays, householdHead, RelatedCasesComponent } from '../../shared/related-cases.component';
import { AssignmentHistoryComponent } from '../../shared/assignment-history.component';
import { DecisionHistoryComponent } from '../../shared/decision-history.component';
import { CaseQaReviewsComponent } from '../reporting/case-qa-reviews.component';
import { RelationshipsComponent, type RelationshipSave } from '../../shared/relationships.component';
import { CaseNotificationsComponent } from '../../shared/case-notifications.component';
import { type CaseTab, closureCheckTab, forgetTabAddress, shownCaseTabs } from './service-case-tabs';
import { CaseDecisionComponent } from './case-decision.component';
import { caseHeader } from './case-header';
import { RestrictedControlComponent } from '../../shared/restricted-control.component';
import { VisitationPlansComponent } from './visitation-plans.component';
import { CasePersonsComponent } from '../../shared/case-persons.component';
import { ServicePlanPanelComponent } from './service-plan-panel.component';
import { SocialHistorySectionComponent } from './social-history-section.component';
import { CpsScreeningTabComponent } from '../investigation/cps-screening-tab.component';
// Increment 239 (OOH-45, OOH-46).
import { CasePlanSectionComponent } from './case-plan-section.component';
import { caseProgramText } from '../../shared/case-program';
// Increment 240 (OOH-47 to OOH-49): the youth transition plan, under Services.
// Increment 284 (ADP4-36…4-39): the adoption case's Agreement documents tab and rail.
import { AdoptionCaseAgreementComponent } from './adoption/adoption-case-agreement.component';
import { AdoptionCaseRailComponent } from './adoption/adoption-case-rail.component';
import { adoptionRailShown } from './adoption/adoption-case-agreement';
import { TransitionPlanSectionComponent } from './transition-plan-section.component';

/** States shown on the stage path only while the case is in them. */
const SIDE_EXITS = new Set(['cancelled']);

/** Service case record (model2.json `rfs` stages 2–7): household, due items, assignment, plan, closure. */
@Component({
  selector: 'ccwis-service-case-page',
  imports: [
    SenAlertComponent,
    CasePersonsComponent,
    ServicePlanPanelComponent,
    SocialHistorySectionComponent,
    CpsScreeningTabComponent,
    ServiceAgreementComponent,
    ServiceLogComponent,
    CaseAssessmentsComponent,
    AddPersonComponent,
    CaseSummaryComponent,
    CaseRecordsComponent,
    RelatedCasesComponent,
    RestrictedControlComponent,
    AssignmentHistoryComponent,
    DecisionHistoryComponent,
    CaseQaReviewsComponent,
    RelationshipsComponent,
    CaseNotificationsComponent,
    VisitationPlansComponent,
    ProgramAssignmentsComponent,
    FormsModule,
    RouterLink,
    PermanencyRailComponent,
    RecordHeaderComponent,
    StagePathComponent,
    StatusChipComponent,
    BadgeComponent,
    BreadcrumbComponent,
    EmptyStateComponent,
    AlertComponent,
    IconComponent,
    FormRendererComponent,
    TimelineComponent,
    RemovalsSectionComponent,
    CourtSectionComponent,
    PermanencySectionComponent,
    ContactsSectionComponent,
    AdoptionSectionComponent,
    GuardianshipSectionComponent,
    SubsidyPaymentsSectionComponent,
    SubsidyPaymentsRailComponent,
    PurchasesSectionComponent,
    ExpensesSectionComponent,
    ProgramSectionComponent,
    CaseQuickPersonsComponent,
    SafeCareSectionComponent,
    IcwaSectionComponent,
    IcpcSectionComponent,
    CreditSectionComponent,
    EsignSectionComponent,
    CaseDecisionComponent,
    ...[RecordLayoutComponent, SectionMenuComponent, ServiceCaseRailComponent, AssessmentFormRailComponent],
    CasePlanSectionComponent,
    TransitionPlanSectionComponent,
    AdoptionCaseAgreementComponent,
    AdoptionCaseRailComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './service-case-page.component.html',
  styleUrl: './service-case-page.component.css',
})
export class ServiceCasePageComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly router = inject(Router);
  protected readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  /** Increment 276 (GAP3-19): the case code and program, e.g. "GA/OOH · Guardianship assistance, Out of Home". */
  protected programText(c: ServiceCaseView): string {
    const text = caseProgramText(c, (k) => this.codes.label('program-area', k));
    return (c.programAreas?.length ?? 0) > 1 && c.programCode ? `${c.programCode} · ${text}` : text;
  }
  readonly id = input.required<string>();
  /** Increment 201 (A-13): `?assessment=<id>` opens the Assessments tab on that instance. */
  readonly assessment = input<string | undefined>(undefined);
  /**
   * Increment 229 (the out-of-home rule): `?tab=<key>` opens that tab once the case has loaded,
   * when the case shows it (the person profile points a child in care to `removal`).
   */
  readonly openTab = input<string | undefined>(undefined, { alias: 'tab' });
  /** Increment 284: `?sub=` (the Agreement documents sub-tab); a later `?tab=` also opens its tab. */
  readonly openSub = input<string | undefined>(undefined, { alias: 'sub' });
  protected readonly adoptionCase = computed(() => adoptionRailShown(this.c(), this.session));
  /** A section picked: the address forgets `?tab=`/`?sub=`, so a link to them opens them again. */
  protected selectTab(t: CaseTab): void {
    this.tab.set(t);
    if (this.openTab() || this.openSub()) forgetTabAddress(this.router);
  }
  protected readonly followTab = effect(() => {
    const wanted = this.openTab();
    untracked(() => wanted && this.tabs().some((t) => t[0] === wanted) && this.tab.set(wanted as CaseTab));
  });

  protected readonly c = signal<ServiceCaseView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly workers = signal<
    { id: string; displayName: string; caseload?: number; unit?: string | null }[]
  >([]);
  /** Increment 93 (CJAMS closure): the supervisors a worker sends things to. */
  protected readonly supervisors = signal<{ id: string; displayName: string }[]>([]);
  /** Increment 156 (CJAMS case header, v3 35m40s): the worker header and Status / Decision. */
  protected readonly header = computed(() => caseHeader(this.c(), (t, k) => this.codes.label(t, k)));
  /** Increment 181 (CJAMS v3 f1390, O-11): a closed case's header no longer names its workers. */
  protected readonly closed = computed(() => this.c()?.status === 'closed');
  protected readonly candidacyForm = signal<FormDefinition | null>(null);
  protected readonly closureForm = signal<FormDefinition | null>(null);
  protected readonly name = personName;
  /** Increment 88: the members, for program assignments. */
  protected readonly people = computed(() =>
    (this.c()?.members ?? []).map((m) => ({
      personId: m.personId,
      name: personName(m.person),
      roles: m.roles,
      personRole: m.personRole ?? null,
    })),
  );
  /** Increment 143: people with an open program assignment (CJAMS Active vs Inactive). */
  protected readonly activeIds = signal<ReadonlySet<string>>(new Set());
  /** Increment 125 (CJAMS Relationship tab): the people on the case, starting from the first child. */
  protected readonly relationshipPeople = computed(() =>
    (this.c()?.members ?? []).map((m) => ({
      personId: m.personId,
      name: personName(m.person),
      age: ageText(m.person?.birthDate),
      number: m.person ? personIdOf(m.person) : '',
    })),
  );
  protected readonly firstChild = computed(
    () => this.c()?.members.find((m) => m.roles.includes('child'))?.personId ?? null,
  );
  protected readonly saveRelationship = (body: RelationshipSave) =>
    this.api.casework(`cases/${this.id()}/relationships`, body);
  protected readonly age = ageText;
  protected readonly worker = workerText;
  protected readonly elapsed = elapsedDays;
  protected readonly hoh = householdHead;
  /** Increment 103: the people the Summary lists. */
  protected readonly summaryRows = computed(() =>
    summaryPeople(
      this.c()?.members ?? [],
      (r) => this.codes.label('case-member-role', r),
      (m) => m.roles.includes('child'),
    ),
  );
  protected readonly date = shortDate;
  protected readonly ui = inject(UiSettings);
  /** Increment 200: the grouped section menu with icons and status marks. */
  protected readonly menu = computed(() => serviceCaseMenu(this.c(), this.tabs()));
  protected readonly statusOf = statusOf;

  protected readonly tab = signal<CaseTab>('overview');
  /** Increment 186 (FIN-PA-1): the service log entry a purchase is requested for. */
  protected readonly purchaseLog = signal<string | null>(null);
  protected purchaseFor(serviceLogId: string): void {
    this.purchaseLog.set(serviceLogId);
    this.tab.set('purchases');
  }
  /** The tabs the case type configures (Q19-2); Adoption appears once a child has been removed. */
  protected readonly tabs = computed(() => shownCaseTabs(this.c(), (k) => this.session.can(k, 'read')));

  /**
   * Ready to close? (client report 2026-11-17): a closure check opens the section where it is met
   * and brings the section into view (the list is in the rail and in Closure).
   */
  protected openCheck(key: string): void {
    const to = closureCheckTab(
      key,
      this.tabs().map(([t]) => t),
    );
    if (!to) return;
    this.tab.set(to);
    setTimeout(() =>
      document.getElementById('case-panel')?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
    );
  }

  protected assignTo = '';
  protected countyDraft = '';
  /** Q63-1 (increment 75): supervisors record the case's own county when the agency uses it. */
  protected readonly canSetCounty = computed(
    () => this.c()?.countySource === 'case' && this.session.can('casework.case.assign', 'use'),
  );

  protected readonly timeline = computed(() => toTimeline(this.c()?.history ?? []));
  protected readonly stages = computed<StageItem[]>(() => {
    const c = this.c();
    if (!c) return [];
    // Increment 156: "closure-requested" reads "Open" (CJAMS), so it is one stage with "open".
    const status = c.status === 'closure-requested' ? 'open' : c.status;
    const shown = c.stages.filter(
      (s) => (!SIDE_EXITS.has(s.key) || s.key === status) && s.key !== 'closure-requested',
    );
    const at = shown.findIndex((s) => s.key === status);
    return shown.map((s, i) => ({ label: s.label, state: i < at ? 'done' : i === at ? 'now' : 'next' }));
  });
  protected readonly canEditPlan = computed(() => {
    const c = this.c();
    return Boolean(
      c?.isFamilyWorker &&
      c.status === 'open' &&
      c.plan &&
      (c.plan.status === 'draft' || c.plan.status === 'returned'),
    );
  });
  protected readonly legacyCandidacy = computed(
    () => this.c()?.plan?.checks.some((x) => x.key === 'candidacy-recorded') ?? false,
  );

  async ngOnInit(): Promise<void> {
    if (this.assessment()) this.tab.set('assessments');
    await Promise.all([
      this.load(),
      this.codes.load(
        'case-member-role',
        'program-area',
        'sub-program-area',
        'identifier-type',
        'closure-decision',
      ),
    ]);
    // Increment 229: a tab named in the address opens when the case shows it.
    const wanted = this.openTab();
    if (wanted && this.tabs().some((t) => t[0] === wanted)) this.tab.set(wanted as CaseTab);
    this.supervisors.set(
      (await this.api.users('casework.case.approve').catch(() => [])).filter(
        (u) => u.id !== this.session.session()?.userId,
      ),
    );
    if (this.session.can('casework.case.assign', 'use'))
      this.workers.set(
        await this.api
          .caseworkAssignees()
          .catch(() => this.api.users('casework.case.use'))
          .catch(() => []),
      );
  }

  protected async load(): Promise<void> {
    try {
      const c = await this.api.serviceCase(this.id());
      this.c.set(c);
      await this.loadForm(c.forms.candidacy, this.candidacyForm);
      await this.loadForm(c.forms.closure, this.closureForm);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  private async loadForm(
    key: string,
    target: ReturnType<typeof signal<FormDefinition | null>>,
  ): Promise<void> {
    if (!key) return target.set(null);
    if (target()?.key === key) return;
    const f = (await this.api.form(key)).definition;
    await this.codes.load(...formCodeTables(f));
    target.set(f);
  }

  protected options(form: FormDefinition | null): Record<string, { key: string; label: string }[]> {
    return Object.fromEntries(
      formCodeTables(form ?? { sections: [] }).map((t) => [t, this.codes.options(t)]),
    );
  }

  protected missingIds(types: readonly string[]): string {
    return types.map((t) => this.codes.label('identifier-type', t)).join(', ');
  }

  private act(work: () => Promise<unknown>, message: string): Promise<void> {
    return this.run(async () => {
      await work();
      // Confirm only once the page shows the result, so the next action works on current data.
      await this.load();
      this.notice.set(message);
    });
  }

  /** Increment 265: a plan row's Proceed opens the planning that `proceedDestination` names. */
  protected proceedTo(r: ProceedRequest): void {
    const to = proceedDestination(this.id(), r.target, r.childPersonId);
    if (to.kind === 'tab') this.tab.set(to.tab);
    else void this.router.navigate([...to.commands], { queryParams: to.queryParams ?? {} });
  }

  /** A change made in a child section: reload, then confirm. */
  protected changed = (message: string) => this.act(() => Promise.resolve(), message);
  /** Increment 266 (GAP2-31, GAP4-28): the child whose legal custody Court opens on, after an exit. */
  protected readonly courtChild = signal<string | null>(null);
  protected openCourt(childPersonId: string): void {
    if (!this.tabs().some((t) => t[0] === 'court')) return;
    this.courtChild.set(childPersonId);
    this.tab.set('court');
  }
  protected assign = () =>
    this.act(
      () => this.api.casework(`cases/${this.id()}/transitions/assign`, { workerId: this.assignTo }),
      'Family worker assigned.',
    );
  protected setCounty = () =>
    this.act(
      // Increment 132 (F4 phase 1): the case version on the page, sent as If-Match.
      () =>
        this.api.caseworkPut(
          `cases/${this.id()}/county`,
          { county: this.countyDraft },
          this.c()?.version ?? 0,
        ),
      'County recorded.',
    );
  protected saveCandidacy = (answers: FormResponse) =>
    this.act(
      () =>
        this.api.caseworkPut(
          `plans/${this.c()?.plan?.id}/candidacy`,
          { answers },
          this.c()?.plan?.version ?? 0,
        ),
      'Candidacy determination saved.',
    );
  protected saveClosure = (answers: FormResponse) =>
    this.act(
      () => this.api.caseworkPut(`cases/${this.id()}/closure`, { answers }, this.c()?.version ?? 0),
      'Closure record saved.',
    );
  /** Increment 99 (CJAMS case Persons): add someone, or take off someone who left the household. */
  protected readonly ending = signal<string | null>(null);
  protected endReason = '';
  protected addMember = (e: { personId: string; roles: string[]; personRole: string }) =>
    this.act(() => this.api.casework(`cases/${this.id()}/members`, e), 'Person added to the case.');
  protected endMember = (personId: string) =>
    this.act(async () => {
      await this.api.casework(`cases/${this.id()}/members/${personId}/end`, {
        reason: this.endReason.trim(),
      });
      this.ending.set(null);
      this.endReason = '';
    }, 'Person taken off the case.');
  protected confirmMember = (personId: string) =>
    this.act(
      () => this.api.casework(`cases/${this.id()}/members/${personId}/confirm`, {}),
      'Person confirmed.',
    );
  /** Increment 254 (look kit): the header's Print, the browser's print of the page shown. */
  protected print(): void {
    window.print();
  }

  private async run(work: () => Promise<void>): Promise<void> {
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      await work();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
