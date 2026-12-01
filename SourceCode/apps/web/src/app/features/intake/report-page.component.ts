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
import { FormsModule } from '@angular/forms';
import type { FormDefinition } from '@ccwis/engine-forms';
import { Router, RouterLink } from '@angular/router';
import {
  AlertComponent,
  AvatarComponent,
  BreadcrumbComponent,
  BadgeComponent,
  ConfirmDialogComponent,
  dueInfo,
  FormRendererComponent,
  IconComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  SectionMenuComponent,
  shortDate,
  shortDateTime,
  StatusChipComponent,
  TimelineComponent,
  LoaderComponent,
} from '@ccwis/design/angular';
import { CcwisApi, type ReportView } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { toTimeline } from '../../shared/history';
import { ageText, CodeLabels, formCodeTables, personName, statusOf } from '../../shared/labels';
import { IntakeWizardComponent } from './intake-wizard.component';
import { SdmToolComponent } from './sdm-tool.component';
import { IntakeContactsComponent } from './intake-contacts.component';
import { HistoryClearanceComponent } from './history-clearance.component';
import { IntakeRelationshipsComponent } from './intake-relationships.component';
import { OverrideNarrativeComponent } from './override-narrative.component';
import { DocumentsPanelComponent } from '../../shared/documents-panel.component';
import { DecisionHistoryComponent } from '../../shared/decision-history.component';
import { IntakeCommentsComponent } from './intake-comments.component';
import { intakeMenu, recordTabs, reportCounts, stepsFor } from './intake-steps';
import { ReportGlanceComponent } from './report-glance.component';
import { RestrictedControlComponent } from '../../shared/restricted-control.component';
import { UiSettings } from '../../core/ui-settings.service';
import { AssignCaseDialogComponent } from '../../shared/assign-case-dialog.component';
import { intakeName } from './intake-name';
import { appendDictated, DictationButtonComponent } from '../../shared/dictation-button.component';
import { PersonsGroupsComponent } from '../../shared/persons-groups.component';
import { DecisionGridComponent } from './decision-grid.component';
import { RichTextViewComponent } from '../../shared/rich-text.component';

/**
 * A report: the guided wizard while it is a draft the user may edit; otherwise the read view with
 * the supervisor's screening decision (CPS-IR stage 2) and the 5-day override.
 */
@Component({
  selector: 'ccwis-report-page',
  imports: [
    DictationButtonComponent,
    PersonsGroupsComponent,
    DecisionGridComponent,
    RichTextViewComponent,
    DecisionHistoryComponent,
    IntakeCommentsComponent,
    FormsModule,
    RouterLink,
    IntakeWizardComponent,
    RecordHeaderComponent,
    BreadcrumbComponent,
    StatusChipComponent,
    AlertComponent,
    AvatarComponent,
    BadgeComponent,
    ConfirmDialogComponent,
    IconComponent,
    TimelineComponent,
    FormRendererComponent,
    LoaderComponent,
    SdmToolComponent,
    IntakeContactsComponent,
    HistoryClearanceComponent,
    IntakeRelationshipsComponent,
    OverrideNarrativeComponent,
    DocumentsPanelComponent,
    SectionMenuComponent,
    ReportGlanceComponent,
    RestrictedControlComponent,
    AssignCaseDialogComponent,
    RecordLayoutComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './report-page.component.html',
  styleUrl: './report-page.component.css',
})
export class ReportPageComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly router = inject(Router);
  protected readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  protected readonly ui = inject(UiSettings);
  readonly id = input.required<string>();
  readonly step = input<string>('');

  protected readonly report = signal<ReportView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly workers = signal<
    { id: string; displayName: string; role?: string; caseload?: number }[]
  >([]);
  private readonly assignDialog = viewChild.required(AssignCaseDialogComponent);
  /** CPS-033: dictated words added to the decision note. */
  protected readonly dictate = appendDictated;
  protected decision = {
    decision: 'screen-in',
    delayReason: '',
    pathway: 'ir',
    responseHours: '',
    reason: '',
    note: '',
    /** Increment 190 (ROH-18): the supervisor's Decision "Status" ("Accepted"). */
    supervisorStatus: '',
  };
  protected override = { action: 'override-return', reason: '' };
  protected readonly name = personName;
  /** Increment 143 (CJAMS Persons Involved groups). */
  protected readonly groupPeople = computed(() =>
    (this.report()?.participants ?? []).map((p) => ({
      personId: p.personId,
      name: personName(p.person),
      roles: p.roles,
      personRole: p.personRole ?? null,
    })),
  );
  protected participantOf(personId: string) {
    return this.report()?.participants.find((p) => p.personId === personId);
  }
  protected readonly age = ageText;
  protected readonly date = shortDate;
  protected readonly dateTime = shortDateTime;
  protected readonly statusOf = statusOf;

  /**
   * Increment 137: the decided report reads like the intake record: the same sections (CJAMS order,
   * History last), one at a time, deep-linked with ?step=. A supervisor deciding starts at Decision.
   */
  protected readonly viewTabs = computed(() => {
    const r = this.report();
    return r ? recordTabs(stepsFor(r), reportCounts(r)) : [];
  });
  private readonly chosen = signal('');
  protected readonly section = computed(() => {
    const keys = this.viewTabs().map((t) => t.key);
    const wanted = this.chosen() || this.step();
    if (keys.includes(wanted)) return wanted;
    // The user's task first: a supervisor deciding, or staff who may override, start at Decision.
    return this.canDecide() || this.canOverride() ? 'review' : 'received';
  });
  protected readonly sectionName = computed(
    () =>
      this.viewTabs()
        .find((t) => t.key === this.section())
        ?.label.replace(/ \(\d+\)$/, '') ?? '',
  );
  /** Sections with what they need (the ticks in the menu). */
  protected readonly viewDone = computed(() => {
    const r = this.report();
    if (!r) return [];
    const keys: string[] = [];
    if (r.channel) keys.push('received');
    if (r.participants.length) keys.push('people');
    // CPS-008: the narrative is on Report details; the allegations section holds the allegations.
    if (r.intake.screens ? r.allegations.length : r.narrative) keys.push('happened');
    if (r.sdm) keys.push('screening');
    if (r.details) keys.push('request');
    if (r.decision) keys.push('review');
    return keys;
  });
  /** Increment 200: the numbered sections; a report not yet submitted marks what is still missing. */
  protected readonly menu = computed(() => {
    const r = this.report();
    const open = r && ['draft', 'returned'].includes(r.status);
    return intakeMenu(this.viewTabs(), this.viewDone(), open ? r.submitChecks : []);
  });
  /** Increment 138: the supervisor marked or lifted Restricted. */
  protected async restrictedChanged(message: string): Promise<void> {
    await this.load();
    this.notice.set(message);
  }

  protected openSection(key: string): void {
    this.chosen.set(key);
    void this.router.navigate([], { queryParams: { step: key }, replaceUrl: true });
    queueMicrotask(() => document.getElementById('step-heading')?.focus());
  }

  protected readonly editable = computed(() => {
    const r = this.report();
    return Boolean(r && ['draft', 'returned'].includes(r.status) && r.availableActions.includes('submit'));
  });
  /**
   * CPS-040 (client defects 2026-11): a draft (never submitted, not returned) can be deleted by the
   * worker whose draft it is; the API checks the same and audits the deletion.
   */
  protected readonly canDeleteDraft = computed(() => {
    const r = this.report();
    return Boolean(
      r &&
      r.status === 'draft' &&
      r.screenerId === this.session.session()?.userId &&
      this.session.can('intake.report.use', 'use'),
    );
  });
  protected readonly deleting = signal(false);

  /** CPS-040: after the confirmation, delete the draft and go back to the intake workload. */
  protected async deleteDraft(): Promise<void> {
    const r = this.report();
    if (!r || this.deleting()) return;
    this.deleting.set(true);
    try {
      await this.api.deleteReport(r); // the "Item removed" toast comes from the API layer
      // The draft is gone: leaving its forms must not ask about unsaved changes.
      document.querySelectorAll('form').forEach((f) => f.setAttribute('data-discarded', ''));
      void this.router.navigate(['/app/intake']);
    } catch (err) {
      this.problem.set(toProblem(err));
      this.deleting.set(false);
    }
  }

  /** Increment 98: contacts are recorded until the decision, by staff who work reports. */
  protected readonly canRecordContacts = computed(() => {
    const r = this.report();
    return Boolean(
      r &&
      ['draft', 'returned', 'pending-approval'].includes(r.status) &&
      this.session.can('intake.report.use', 'use'),
    );
  });
  protected readonly detailsForm = signal<FormDefinition | null>(null);
  protected readonly detailOptions = computed(() => {
    const tables = (this.detailsForm()?.sections ?? []).flatMap((sec) => sec.fields).map((f) => f.codeTable);
    return Object.fromEntries(
      [...new Set(tables)].filter((t): t is string => Boolean(t)).map((t) => [t, this.codes.options(t)]),
    );
  });
  /** Increment 84: deciding after the screening-approval time needs a delay reason. */
  protected readonly decisionLate = computed(() => {
    const at = this.report()?.decisionLateAt;
    return Boolean(at && Date.parse(at) < Date.now());
  });
  /** Increment 85 (CJAMS BR-INTAKE-022): a decision against the SDM recommendation needs a note. */
  protected againstSdm(): boolean {
    const r = this.report();
    const d = this.decision;
    if (!r?.sdm?.answers || d.decision === 'return') return false;
    return (
      (d.decision === 'screen-out') !== (r.recommendedDecision === 'screen-out') ||
      (d.decision === 'screen-in' &&
        r.intake.caseKind === 'investigation' &&
        Boolean(r.recommendedPathway) &&
        d.pathway !== r.recommendedPathway)
    );
  }
  /** Increment 125: the reviewing supervisor changes the intake in the wizard, then decides. */
  protected readonly supervisorEditing = signal(false);
  protected readonly canDecide = computed(() => {
    const r = this.report();
    return Boolean(r && r.status === 'pending-approval' && r.availableActions.includes('screen-in'));
  });
  /**
   * Open the case only for users who can read it: once the case is with the caseworker, the intake
   * worker (no investigation or casework case read) no longer sees the button.
   */
  protected readonly canOpenCase = computed(() => {
    const r = this.report();
    if (r?.investigationId) return this.session.can('investigation.case.read', 'read');
    if (r?.serviceCaseId) return this.session.can('casework.case.read', 'read');
    return false;
  });
  protected readonly canOverride = computed(() => {
    const r = this.report();
    return Boolean(
      r &&
      r.availableActions.some((a) => a.startsWith('override')) &&
      r.timers.some((t) => t.key === 'override-window'),
    );
  });
  protected readonly timeline = computed(() => toTimeline(this.report()?.history ?? []));
  protected readonly overrideDue = computed(() =>
    dueInfo(this.report()?.timers.find((t) => t.key === 'override-window')?.dueAt),
  );

  async ngOnInit(): Promise<void> {
    void this.ui.load();
    await Promise.all([
      this.load(),
      this.codes.load(
        'intake-worker-recommendation',
        'report-channel',
        'case-pathway',
        'maltreatment-type',
        'participant-role',
        'screen-out-reason',
        'immediate-criterion',
        'screening-recommendation',
        'reporter-role',
        'sdm-worker-request',
        'intake-supervisor-status',
      ),
    ]);
    // Increment 84: caseworkers and supervisors; errors show instead of an empty list (also for the override, 100).
    if (this.canDecide() || this.canOverride())
      try {
        this.workers.set(await this.api.assignees());
      } catch (err) {
        this.problem.set(toProblem(err));
      }
  }

  protected async load(): Promise<void> {
    try {
      const r = await this.api.report(this.id());
      this.report.set(r);
      if (r.details && this.detailsForm()?.key !== r.details.formKey) {
        const f = (await this.api.form(r.details.formKey)).definition;
        await this.codes.load(...formCodeTables(f));
        this.detailsForm.set(f);
      }
      if (r.recommendedPathway) this.decision.pathway = r.recommendedPathway;
      // Increment 85: the decision starts from the SDM recommendation.
      if (r.recommendedDecision === 'screen-out' && r.status === 'pending-approval')
        this.decision.decision = 'screen-out';
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  /** Increment 190 (ROH-18): the purpose's supervisor Status list ('' when it has none). */
  protected supervisorStatusTable(): string {
    return this.report()?.purposeFields?.supervisorStatusTable ?? '';
  }

  /** The chosen Status; a list of one value ("Accepted") is that value. */
  protected supervisorStatus(): string {
    const options = this.codes.options(this.supervisorStatusTable());
    return this.decision.supervisorStatus || (options.length === 1 ? options[0]!.key : '');
  }

  /** CPS-031 / CPS-034: the intake's name, which the case opened from it carries too. */
  protected readonly intakeName = computed(() => intakeName(this.report()));

  /** Increment 87: the head of household's name (CJAMS intake header). */
  protected headOfHousehold(): string {
    const p = this.report()?.participants.find((x) => x.headOfHousehold);
    return p ? personName(p.person) : '—';
  }

  protected print(): void {
    window.print();
  }

  protected participant(id: string): string {
    return personName(this.report()?.participants.find((p) => p.id === id)?.person);
  }

  protected async decide(): Promise<void> {
    const r = this.report();
    if (!r) return;
    const d = this.decision;
    await this.run(async () => {
      // Increment 145 (CJAMS): the approval opens the case with the approving supervisor; the
      // Assign Case dialog then assigns it (or ASSIGN LATER keeps it).
      const decided = await this.api.decideReport(r, {
        decision: d.decision,
        ...(d.decision === 'screen-in' && r.intake.caseKind === 'investigation'
          ? {
              pathway: d.pathway,
              ...(d.responseHours !== '' ? { responseHours: Number(d.responseHours) } : {}),
            }
          : {}),
        ...(d.decision === 'screen-out' ? { reason: d.reason } : {}),
        ...(d.decision === 'screen-in' && this.supervisorStatusTable()
          ? { supervisorStatus: this.supervisorStatus() }
          : {}),
        ...(d.note ? { note: d.note } : {}),
        ...(this.decisionLate() && d.delayReason.trim() ? { delayReason: d.delayReason } : {}),
      });
      const caseId = decided.investigationId ?? decided.serviceCaseId ?? null;
      this.notice.set(
        d.decision === 'screen-in'
          ? caseId
            ? ''
            : 'Approved. The request is closed as provided.'
          : d.decision === 'screen-out'
            ? // Increment 182: the message follows the choice's wording (I&R: Close without action).
              r.intake.screens
              ? 'Screened out.'
              : r.intake.opensCase
                ? 'Not approved. The request is closed.'
                : 'Closed without action.'
            : 'Returned to the intake worker.',
      );
      await this.load();
      if (d.decision === 'screen-in' && caseId)
        void this.assignDialog().open(
          decided.investigationId ? 'investigation' : 'service',
          caseId,
          intakeName(this.report()),
        );
    });
  }

  /** Increment 145: the Assign Case dialog closed (assigned, or kept with the supervisor). */
  protected async assigned(message: string): Promise<void> {
    this.notice.set(message);
    await this.load();
  }

  protected async doOverride(): Promise<void> {
    const r = this.report();
    if (!r) return;
    await this.run(async () => {
      await this.api.overrideReport(r, this.override);
      this.notice.set('Screening decision overridden.');
      await this.load();
    });
  }

  /** Increment 100: an override from Navigate to Narrative saved something. */
  protected async overridden(message: string): Promise<void> {
    await this.load();
    this.notice.set(message);
  }

  protected openCase(): void {
    const r = this.report();
    if (r?.investigationId) void this.router.navigate(['/app/investigation/cases', r.investigationId]);
    else if (r?.serviceCaseId) void this.router.navigate(['/app/casework/cases', r.serviceCaseId]);
  }

  private async run(work: () => Promise<void>): Promise<void> {
    this.problem.set(null);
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
