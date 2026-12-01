import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { CaseConnectDialogComponent } from './case-connect-dialog.component';
import { AddPersonComponent } from '../../shared/add-person.component';
import { OverduePromptComponent } from './overdue-prompt.component';
import { FindingNoticesComponent } from './finding-notices.component';
import { DocumentsPanelComponent } from '../../shared/documents-panel.component';
import { CaseSummaryComponent, summaryPeople } from '../../shared/case-summary.component';
import { CaseRecordsComponent } from '../../shared/case-records.component';
import { elapsedDays, householdHead, RelatedCasesComponent } from '../../shared/related-cases.component';
import { AssignmentHistoryComponent } from '../../shared/assignment-history.component';
import { DecisionHistoryComponent } from '../../shared/decision-history.component';
import { CaseNotificationsComponent } from '../../shared/case-notifications.component';
import { printCase, timerDueText } from './case-print';
import { CpsAssessmentsComponent } from './cps-assessments.component';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import {
  AlertComponent,
  BadgeComponent,
  BreadcrumbComponent,
  ChecklistComponent,
  FormRendererComponent,
  IconComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  SectionMenuComponent,
  shortDate,
  shortDateTime,
  type StageItem,
  StagePathComponent,
  StatusChipComponent,
  TimelineComponent,
  LoaderComponent,
} from '@ccwis/design/angular';
import { CcwisApi, type CaseView } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday, SessionService } from '../../core/session/session.service';
import { toTimeline } from '../../shared/history';
import { ageText, ageYears, CodeLabels, personName, statusOf, workerText } from '../../shared/labels';
import { ProgramAssignmentsComponent } from '../../shared/program-assignments.component';
import { CaseContactsComponent } from './case-contacts.component';
import { CaseAllegationsComponent } from './case-allegations.component';
import { CaseFindingsComponent } from './case-findings.component';
import { CaseAppealsComponent } from './case-appeals.component';
import { printIntakeReport } from './intake-report-print';
import { RestrictedControlComponent } from '../../shared/restricted-control.component';
import {
  type CaseTab,
  caseTabs,
  headPersonId,
  prerequisiteTab,
  responseText,
  workerResponsibility,
} from './case-tabs';
import { CasePersonsComponent } from '../../shared/case-persons.component';
import { CpsConnectedTabComponent } from './cps-connected-tab.component';
import { CpsScreeningTabComponent } from './cps-screening-tab.component';
import { caseMenu } from './case-menu';
import { CaseRailComponent } from './case-rail.component';
import { AssessmentFormRailComponent } from '../../shared/assessment-form-rail.component';
import { UiSettings } from '../../core/ui-settings.service';

/** Workflow states that are side exits, shown on the stage path only when the case is in them. */
const SIDE_EXITS = new Set(['cancelled', 'expunged']);
const RETENTION_DONE = 'Expungement recorded: retention period ended.';

/**
 * Case 360 (prototype redesign "Case 360", CPS-IR stages 3–12, CPS-AR stages 3–10): one page for
 * the household, what happened and what is due, with the record sections the case workflow uses.
 */
@Component({
  selector: 'ccwis-case-page',
  imports: [
    CasePersonsComponent,
    CaseConnectDialogComponent,
    CpsConnectedTabComponent,
    CpsScreeningTabComponent,
    AddPersonComponent,
    OverduePromptComponent,
    FindingNoticesComponent,
    DocumentsPanelComponent,
    CaseSummaryComponent,
    CaseRecordsComponent,
    RelatedCasesComponent,
    RestrictedControlComponent,
    AssignmentHistoryComponent,
    DecisionHistoryComponent,
    CaseNotificationsComponent,
    CpsAssessmentsComponent,
    CaseFindingsComponent,
    CaseAppealsComponent,
    CaseContactsComponent,
    CaseAllegationsComponent,
    ProgramAssignmentsComponent,
    FormsModule,
    RouterLink,
    RecordHeaderComponent,
    StatusChipComponent,
    BadgeComponent,
    AlertComponent,
    IconComponent,
    TimelineComponent,
    ChecklistComponent,
    FormRendererComponent,
    StagePathComponent,
    LoaderComponent,
    ...[RecordLayoutComponent, SectionMenuComponent, CaseRailComponent, AssessmentFormRailComponent],
    BreadcrumbComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './case-page.component.html',
  styleUrl: './case-page.component.css',
})
export class CasePageComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly router = inject(Router);
  protected readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  readonly id = input.required<string>();
  /** Increment 201 (A-13): `?assessment=<id>` opens the Assessments tab on that instance. */
  readonly assessment = input<string | undefined>(undefined);
  /** Increment 225 (OOH-D-5): `?connect=<request id>` (the Case connect review) opens Case Connect. */
  readonly connect = input<string | undefined>(undefined);
  private readonly connectDialog = viewChild.required(CaseConnectDialogComponent);
  /** A Case Connect request waits for the supervisor. */
  protected readonly connectPending = computed(() =>
    (this.c()?.requests ?? []).some((r) => r.kind === 'service-connection' && r.status === 'submitted'),
  );
  /** The supervisor may decide it here (the server also refuses their own request, PR3). */
  protected readonly canDecideConnect = computed(
    () =>
      this.connectPending() &&
      this.session.can('investigation.case.approve', 'use') &&
      this.c()?.worker.id !== this.session.session()?.userId,
  );

  protected readonly c = signal<CaseView | null>(null);
  protected readonly tab = signal<CaseTab>('contacts');
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly appealWorkers = signal<{ id: string; displayName: string }[]>([]);
  protected readonly summaryForm = signal<FormDefinition | null>(null);
  protected readonly name = personName;
  protected readonly age = ageText;
  protected readonly date = shortDate;
  protected readonly dateTime = shortDateTime;
  protected readonly ui = inject(UiSettings);
  protected readonly statusOf = statusOf;

  protected rel = { personAId: '', personBId: '', type: 'parent', isCaregiver: false };
  /** Increment 88: the people on the case, for program assignments. */
  protected readonly people = computed(() =>
    (this.c()?.participants ?? []).map((p) => ({
      personId: p.personId,
      name: personName(p.person),
      roles: p.roles,
      personRole: p.personRole ?? null,
    })),
  );
  /** Increment 143: people with an open program assignment (CJAMS Active vs Inactive). */
  protected readonly activeIds = signal<ReadonlySet<string>>(new Set());
  protected request = { kind: 'overdue-reason', reasonCode: '', note: '', toValue: '', existingCaseId: '' };
  /** Increment 178 (Case Connect, FD 16): the family's open service cases. */
  protected readonly familyCases = signal<{ id: string; caseNumber: string; status: string }[]>([]);
  protected async loadFamilyCases(): Promise<void> {
    if (this.request.kind === 'service-connection')
      this.familyCases.set(await this.api.connectableCases(this.id()).catch(() => []));
  }
  // Increment 153 (CJAMS Status/Disposition): Status defaults to Completed.
  protected completion = {
    delayedClosureReason: '',
    note: '',
    status: 'completed',
    recommendation: '',
    supervisorId: '',
  };
  /** Increment 90: supervisors a completion can go to (CJAMS "Select supervisor"). */
  protected readonly approvers = signal<{ id: string; displayName: string }[]>([]);
  protected appealAssign = {
    appealWorkerId: '',
    appellant: '',
    receivedOn: agencyToday(),
    grounds: '',
  };
  protected retentionNote = '';

  protected readonly canWork = computed(
    () => this.c()?.status === 'open' && this.session.can('investigation.case.use', 'use'),
  );
  protected readonly assignees = signal<
    { id: string; displayName: string; role: string; caseload?: number }[]
  >([]);
  protected readonly worker = workerText;
  protected reassignTo = { workerId: '', note: '' };
  protected reassign = () =>
    this.command('reassign', { ...this.reassignTo }, 'Case reassigned.').then(() => {
      this.reassignTo = { workerId: '', note: '' };
    });
  protected readonly isWorker = computed(() => this.c()?.worker.id === this.session.session()?.userId);
  protected readonly victims = computed(() =>
    (this.c()?.participants ?? []).filter((p) => p.roles.includes('alleged-victim')),
  );
  /** Increment 200: the grouped section menu with icons and status marks. */
  protected readonly menu = computed(() => caseMenu(this.c()));

  /**
   * Completion checklist (client report 2026-11-17): an item opens the section where it is met and
   * brings that section's heading into view (the checklist is in Completion and in the rail).
   */
  protected openPrerequisite(key: string): void {
    const to = prerequisiteTab(
      key,
      caseTabs(this.c()).map(([t]) => t),
    );
    if (!to) return;
    this.tab.set(to);
    setTimeout(() => {
      const h = document.getElementById('rec-h');
      h?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      if (to === 'completion') document.getElementById('cp-delay')?.focus();
    });
  }
  /** Increment 253 (look kit): the open section's name, on the section card's band. */
  protected readonly sectionName = computed(
    () =>
      this.menu()
        .flatMap((g) => g.items)
        .find((i) => i.id === this.tab())?.label ?? 'Record sections',
  );
  protected readonly elapsed = elapsedDays;
  protected readonly hoh = householdHead;
  protected readonly banner = { responsibility: workerResponsibility, headId: headPersonId };
  /** Increment 104: the people a meeting or visit can name. */
  protected readonly recordPeople = computed(() =>
    (this.c()?.participants ?? []).map((p) => ({ key: p.personId, label: this.name(p.person) })),
  );
  /** Increment 103: the people the Summary tab lists, children first by role. */
  protected readonly summaryPeople = computed(() =>
    summaryPeople(
      this.c()?.participants ?? [],
      (r) => this.codes.label('participant-role', r),
      (p) =>
        p.roles.includes('alleged-victim') ||
        p.roles.includes('child') ||
        (p.roles.includes('household-member') && (ageYears(p.person?.birthDate) ?? 99) < 18),
    ),
  );
  protected readonly timeline = computed(() => toTimeline(this.c()?.history ?? []));
  protected readonly title = computed(() => {
    const v = this.victims().map((p) => this.name(p.person));
    return v.length ? v.join(', ') : (this.c()?.caseNumber ?? '');
  });
  /** The stage path follows the case workflow's own states (configuration), in order. */
  protected readonly stages = computed<StageItem[]>(() => {
    const c = this.c();
    if (!c) return [];
    const shown = c.stages.filter((st) => !SIDE_EXITS.has(st.key) || st.key === c.status);
    const at = shown.findIndex((st) => st.key === c.status);
    return shown.map((st, i) => ({ label: st.label, state: i < at ? 'done' : i === at ? 'now' : 'next' }));
  });

  async ngOnInit(): Promise<void> {
    if (this.assessment()) this.tab.set('assessments');
    await Promise.all([
      this.load(),
      this.codes.load(
        'contact-type',
        'relationship-type',
        'participant-role',
        'maltreatment-type',
        'finding',
        'cps-recommendation',
        'cps-completion-status',
        'intake-recommendation',
        'pathway-change-reason',
        'case-pathway',
        'appeal-decision',
        'expungement-action',
        'safety-decision',
        'safe-c-decision',
        'assessment-type',
        'risk-level',
        'assignment-responsibility',
      ),
    ]);
    const connect = this.connect();
    if (connect && this.canDecideConnect()) this.openConnectDecision(connect);
    if (this.session.can('investigation.case.assign', 'use')) {
      this.appealWorkers.set(await this.api.users('appeal.case.use').catch(() => []));
      // Increment 84: supervisors reassign the case to a caseworker or a supervisor.
      this.assignees.set(await this.api.assignees().catch(() => []));
    }
  }

  protected async load(): Promise<void> {
    try {
      const c = await this.api.case(this.id());
      this.c.set(c);
      if (!this.approvers().length && c.availableActions.includes('request-completion'))
        void this.api.users('investigation.case.approve').then(
          (u) => this.approvers.set(u),
          () => this.approvers.set([]),
        );
      if (c.summary && this.summaryForm()?.key !== c.summary.formKey)
        this.summaryForm.set((await this.api.form(c.summary.formKey)).definition);
      if (
        ['completed', 'appeal', 'appeal-decided', 'expunged'].includes(c.status) &&
        this.tab() === 'contacts'
      )
        this.tab.set(c.status === 'completed' || !c.sections.appeal ? 'completion' : 'appeal');
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected relName(id: string): string {
    return this.name(this.c()?.participants.find((p) => p.personId === id)?.person);
  }

  protected command(path: string, body: unknown, message: string): Promise<void> {
    return this.run(async () => {
      await this.api.caseCommand(this.id(), path, body);
      // Confirm only once the page shows the result, so the next action works on current data.
      await this.load();
      this.notice.set(message);
    });
  }

  /** A section saved something: reload, then confirm. */
  protected changed = async (message: string) => {
    await this.load();
    this.notice.set(message);
  };

  /** Increment 99 (CJAMS case Persons): someone found during the investigation joins the case. */
  protected addPerson = (e: { personId: string; roles: string[]; personRole: string }) =>
    this.command('participants', e, 'Person added to the case.');
  /** CJAMS "Confirmed": the worker has verified who the person is. */
  protected confirmPerson = (personId: string) =>
    this.command(`participants/${personId}/confirm`, {}, 'Person confirmed.');

  /** When a case timer is due, or "—"; with the countdown (increment 109, CJAMS timer chips). */
  protected timerDue = (key: string, countdown = false) =>
    timerDueText(this.c()?.timers ?? [], key, countdown, this.dateTime);
  protected readonly response = computed(() => responseText(this.c(), (k) => this.timerDue(k, true)));

  /** Increment 109: the CJAMS investigation summary report. */
  protected printSummary = () => printCase(this.c(), this.codes, this.dateTime);

  protected accept = () =>
    this.command('transitions/accept', {}, 'Case accepted. It is now on your caseload.');
  protected addRelationship = () => this.command('relationships', this.rel, 'Relationship recorded.');

  /** Increment 153 (CJAMS DECISION tab "CPS INTAKE REPORT"). */
  protected printIntake = () => printIntakeReport(this.c(), this.codes, this.dateTime);

  /**
   * Increment 153 (CJAMS header "Status / Decision", v1 @43m08s, @68m52s, @70m34s): "Accepted / Screen
   * in" while the case is worked, "Accepted / <disposition>" once completion is requested, and
   * "<status> / <disposition>" once it is approved.
   */
  protected readonly statusDecision = computed(() => {
    const c = this.c();
    if (!c) return '';
    const done = !['assigned', 'open', 'completion-requested'].includes(c.status);
    const status =
      c.status === 'assigned'
        ? c.statusLabel
        : done
          ? this.codes.label('cps-completion-status', c.completionStatus ?? 'completed')
          : 'Accepted';
    const decision = c.recommendation
      ? this.codes.label('cps-recommendation', c.recommendation)
      : this.codes.label('intake-recommendation', 'screen-in');
    return `${status} / ${decision}`;
  });

  protected saveSummary(answers: FormResponse): Promise<void> {
    return this.run(async () => {
      await this.api.saveSummary(this.id(), answers, this.c()?.version ?? 0);
      await this.load();
      this.notice.set(`${this.c()?.summary?.label ?? 'Summary'} saved.`);
    });
  }

  /**
   * Increment 152: a connected tab asks for a service case connection. Increment 225 (OOH-D-1): the
   * header's Case Connect and the tabs open the "Service Case - Connect" confirmation.
   */
  protected askConnection(): void {
    void this.connectDialog().openRequest(this.id());
  }

  /** Increment 225 (OOH-D-5): the supervisor's Case Connect (new or existing case, then assign). */
  protected openConnectDecision(requestId?: string): void {
    void this.connectDialog().openDecision(this.id(), requestId);
  }

  protected connectDone(message: string): void {
    this.notice.set(message);
    void this.load();
  }

  protected submitRequest(): Promise<void> {
    const r = this.request;
    return this.command(
      'requests',
      {
        kind: r.kind,
        note: r.note,
        ...(r.kind === 'pathway-change' ? { reasonCode: r.reasonCode, toValue: r.toValue } : {}),
        ...(r.kind === 'service-connection' && r.existingCaseId ? { existingCaseId: r.existingCaseId } : {}),
      },
      'Sent to your supervisor.',
    );
  }

  protected requestCompletion = () =>
    this.command(
      'transitions/request-completion',
      {
        delayedClosureReason: this.completion.delayedClosureReason || undefined,
        note: this.completion.note || undefined,
        status: this.completion.status || undefined,
        recommendation: this.completion.recommendation || undefined,
        supervisorId: this.completion.supervisorId || undefined,
      },
      'Completion requested. Your supervisor reviews it next.',
    );
  protected assignAppeal = () =>
    this.command('transitions/assign-appeal', this.appealAssign, 'Appeal assigned.');
  /**
   * Increment 191 (F3): a whole-record expungement closes the record to the user who recorded it, so
   * go back to the retention review with the message instead of reloading a record they cannot open.
   */
  protected expungeForRetention = () =>
    this.c()?.retention.partial
      ? this.command('transitions/expunge-retention', { note: this.retentionNote }, RETENTION_DONE)
      : this.run(async () => {
          await this.api.caseCommand(this.id(), 'transitions/expunge-retention', {
            note: this.retentionNote,
          });
          await this.router.navigate(['/app/investigation'], {
            state: { notice: RETENTION_DONE, scope: 'retention' },
          });
        });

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
