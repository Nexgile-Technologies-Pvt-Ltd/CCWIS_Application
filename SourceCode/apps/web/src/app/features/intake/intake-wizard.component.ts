import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  type OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import { Router } from '@angular/router';
import {
  AlertComponent,
  BadgeComponent,
  ChecklistComponent,
  dueInfo,
  fromLocalInput,
  FormRendererComponent,
  IconComponent,
  RecordLayoutComponent,
  SectionMenuComponent,
  TimelineComponent,
} from '@ccwis/design/angular';
import { CcwisApi, type ReportView, type StaffRef } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { ageText, CodeLabels, formCodeTables, personName } from '../../shared/labels';
import { IntakePersonsComponent } from './intake-persons.component';
import { SdmToolComponent } from './sdm-tool.component';
import { UiSettings } from '../../core/ui-settings.service';
import { remember, remembered } from './supervisor-choice';
import { SupervisorListDialogComponent } from './supervisor-list-dialog.component';
import { SessionService } from '../../core/session/session.service';
import * as AF from './allegation-form';
import { ReporterFieldsComponent, reporterPatch } from './reporter-fields.component';
import { QuickPersonsComponent } from './quick-persons.component';
import { intakeMenu, recordTabs, relationshipsDone, reportCounts, stepsFor } from './intake-steps';
import { ReportGlanceComponent } from './report-glance.component';
import { CpsIdSearchComponent } from './cps-id-search.component';
import { keepEdits } from '../../shared/keep-edits';
import { blankForm, formFromReport, narrativePatch } from './intake-wizard-form';
import { NarrativeFieldsComponent } from './narrative-fields.component';
import { DecisionGridComponent } from './decision-grid.component';
import { IntakeCommentsComponent } from './intake-comments.component';
import { DecisionHistoryComponent } from '../../shared/decision-history.component';
import { toTimeline } from '../../shared/history';
import { IntakeContactsComponent } from './intake-contacts.component';
import { IntakeRelationshipsComponent } from './intake-relationships.component';
import { HistoryClearanceComponent } from './history-clearance.component';
import { DocumentsPanelComponent } from '../../shared/documents-panel.component';
import { appendDictated, DictationButtonComponent } from '../../shared/dictation-button.component';

/**
 * Guided intake (prototype redesign "Guided intake", CPS-IR stage 1): one question group per step,
 * person matching inline, and the screening result visible while the worker types.
 */
@Component({
  selector: 'ccwis-intake-wizard',
  imports: [
    NarrativeFieldsComponent,
    DecisionGridComponent,
    QuickPersonsComponent,
    FormsModule,
    SectionMenuComponent,
    IntakeRelationshipsComponent,
    IntakePersonsComponent,
    IntakeContactsComponent,
    HistoryClearanceComponent,
    DocumentsPanelComponent,
    AlertComponent,
    BadgeComponent,
    ChecklistComponent,
    IconComponent,
    FormRendererComponent,
    SdmToolComponent,
    ReporterFieldsComponent,
    ReportGlanceComponent,
    IntakeCommentsComponent,
    DecisionHistoryComponent,
    TimelineComponent,
    SupervisorListDialogComponent,
    AF.AddressSearchComponent,
    CpsIdSearchComponent,
    RecordLayoutComponent,
    DictationButtonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './intake-wizard.component.html',
  styleUrl: './intake-wizard.component.css',
})
export class IntakeWizardComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly router = inject(Router);
  protected readonly ui = inject(UiSettings);
  protected readonly codes = inject(CodeLabels);
  readonly report = input.required<ReportView>();
  readonly startStep = input<string>('received');
  /** Increment 113: the Contacts and Documents tabs. */
  readonly canRecordContacts = input(false);
  readonly canUpload = input(false);
  /** Increment 125: the supervisor reviewing the report is changing it; there is nothing to submit. */
  readonly reviewing = input(false);
  readonly changed = output<void>();
  /** Increment 137: comments on the History section, and the header Print action. */
  readonly canComment = input(false);
  readonly print = output<void>();

  /**
   * Steps follow the purpose: screened purposes walk the CPS steps, plus a request-details step when
   * the purpose has a details form (ROA-CPS); unscreened purposes (I&R, request for services) use the
   * shorter request steps.
   */
  protected readonly steps = computed(() => stepsFor(this.report()));
  /** The tabs: the steps, then Contacts, Documents and History clearance before Decision. */
  // Increment 137: History after Decision, counts on the lists; the heading shows the plain name.
  protected readonly tabs = computed(() => recordTabs(this.steps(), reportCounts(this.report())));
  protected readonly stepName = computed(
    () =>
      this.tabs()
        .find((s) => s.key === this.step())
        ?.label.replace(/ \(\d+\)$/, '') ?? '',
  );
  protected readonly timeline = computed(() => toTimeline(this.report().history ?? []));
  protected readonly missing = computed(() => this.checks().filter((c) => !c.met));
  protected readonly detailsForm = signal<FormDefinition | null>(null);
  protected readonly detailOptions = computed(() => {
    const f = this.detailsForm();
    const tables = new Set(
      (f?.sections ?? [])
        .flatMap((sec) => sec.fields)
        .map((x) => x.codeTable)
        .filter(Boolean),
    );
    return Object.fromEntries([...tables].map((t) => [t as string, this.codes.options(t as string)]));
  });
  /** Increment 173 (CJAMS ROA CPS tab): the CPS ID search fills the form's CPS ID. */
  protected readonly detailsPatch = signal<FormResponse | null>(null);
  protected readonly hasCpsId = computed(() =>
    (this.detailsForm()?.sections ?? []).some((s) => s.fields.some((f) => f.key === 'cpsId')),
  );
  protected readonly step = signal('received');
  private readonly working = signal(false);
  /**
   * After a change the page reloads the report; until it arrives the wizard still holds the old
   * version, and a save would be refused as a conflict. Buttons wait for the reload.
   */
  private readonly refreshing = signal(false);
  protected readonly busy = computed(() => this.working() || this.refreshing());
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly saved = signal('');
  protected readonly age = ageText;
  protected readonly name = personName;

  protected form = blankForm();
  /** The form as last loaded from the report, to tell the worker's edits from the reload. */
  private loaded: ReturnType<typeof blankForm> | null = null;
  protected allegation = AF.blankAllegation();
  /** CPS-037: Add allegation was pressed; the missing required fields are then flagged. */
  protected readonly allegationTried = signal(false);
  protected allegationMissing(): string[] {
    return AF.allegationMissing(this.allegation, this.subtypesFor(this.allegation.type).length > 0);
  }
  protected allegationInvalid(field: AF.AllegationField): true | null {
    const empty = AF.allegationEmpty(this.allegation, this.subtypesFor(this.allegation.type).length > 0);
    return this.allegationTried() && empty[field] ? true : null;
  }
  protected readonly allegationWhere = AF.allegationWhere;
  /** Increment 86: sub-types for a maltreatment type (the SDM items it opens), and a sub-type's label. */
  protected subtypesFor(type: string) {
    return this.report().sdm?.subtypes?.[type] ?? [];
  }
  protected subtypeLabel(type: string, key: string | null | undefined): string {
    return this.subtypesFor(type).find((o) => o.key === key)?.label ?? '';
  }
  protected delayReason = '';
  /** CPS-009: dictated words added to a text field. */
  protected readonly dictate = appendDictated;
  /** Increment 84 / 145 (CJAMS Supervisor List): the supervisors the report can go to. */
  protected readonly supervisors = signal<StaffRef[]>([]);
  private readonly supervisorList = viewChild.required(SupervisorListDialogComponent);
  private readonly session = inject(SessionService);
  /** Increment 148 (CJAMS Decision tab): the worker's Status and the recommendation per sub-type. */
  protected readonly workerStatus = signal('');
  protected readonly intakeRecommendations = signal<Record<string, string>>({});
  /** Increment 148: the purpose needs at least one family member (an RFS intake). */
  protected readonly needsPerson = computed(() =>
    this.report().submitChecks.some((c) => c.key === 'has-person'),
  );

  protected readonly victims = computed(() =>
    this.report().participants.filter((p) => p.roles.includes('alleged-victim')),
  );
  protected readonly maltreators = computed(() =>
    this.report().participants.filter((p) => p.roles.includes('alleged-maltreator')),
  );
  protected readonly late = computed(() => {
    const t = this.report().timers.find((x) => x.key === 'intake-submission');
    return Boolean(t && new Date(t.dueAt).getTime() < Date.now());
  });
  protected readonly submissionDue = computed(() =>
    dueInfo(this.report().timers.find((x) => x.key === 'intake-submission')?.dueAt),
  );
  /** The submit checklist comes from the server (the workflow's guards); a typed delay reason counts. */
  private readonly freshChecks = signal<ReportView['submitChecks'] | null>(null);
  protected readonly checks = computed(() =>
    (this.freshChecks() ?? this.report().submitChecks).map((c) =>
      c.key === 'delay-reason-when-late' && !c.met && this.delayReason.trim() ? { ...c, met: true } : c,
    ),
  );
  protected readonly done = computed(() => {
    const r = this.report();
    const keys: string[] = [];
    // CPS-008: on a screened purpose Report details holds the narrative too.
    if (r.channel && (!r.intake.screens || r.narrative)) keys.push('received');
    if (this.victims().length && this.maltreators().length) keys.push('people');
    // CPS-006: Relationships is complete once relationships are recorded among the people and every
    // alleged victim is related to every alleged maltreator.
    if (relationshipsDone(r)) keys.push('relationships');
    if (r.allegations.length && r.incidentDate && r.incidentLocation) keys.push('happened');
    // CPS-020: the screening tool is complete once it is saved with its mandatory questions answered.
    if (r.sdm?.answers && this.checks().every((c) => c.key !== 'sdm-completed' || c.met))
      keys.push('screening');
    if (r.details?.answers && (r.intake.screens || r.narrative)) keys.push('request');
    if (r.intakeContacts?.length) keys.push('contacts');
    // CPS-022: the History Clearance Information is recorded on the History clearance tab.
    if (r.historyClearanceInfo) keys.push('history');
    return keys;
  });
  /** Increment 200: the numbered steps with their icons, ticks and missing-required marks. */
  protected readonly menu = computed(() => intakeMenu(this.tabs(), this.done(), this.checks()));

  constructor() {
    void this.codes.load(
      'report-channel',
      'maltreatment-type',
      'participant-role',
      'relationship-type',
      'immediate-criterion',
      'screening-recommendation',
    );
    effect(() => {
      const fresh = formFromReport(this.report());
      this.form = this.loaded ? keepEdits(this.form, this.loaded, fresh) : fresh;
      this.loaded = formFromReport(this.report());
      this.refreshing.set(false);
    });
  }

  /** The URL step is read once; later steps come from the user, so late navigations cannot move them back. */
  ngOnInit(): void {
    void this.ui.load();
    // CPS-021: the Status and recommendations saved on the Decision tab come back.
    const r = this.report();
    if (r.workerStatus) this.workerStatus.set(r.workerStatus);
    if (r.intakeRecommendations) this.intakeRecommendations.set({ ...r.intakeRecommendations });
    this.step.set(this.tabs().some((s) => s.key === this.startStep()) ? this.startStep() : 'received');
    // Increment 118: every purpose chooses its supervisor (CJAMS RFS: Supervisor List on submit).
    void this.loadSupervisors();
    const details = this.report().details;
    if (details)
      void this.api.form(details.formKey).then(
        async (f) => {
          await this.codes.load(...formCodeTables(f.definition));
          this.detailsForm.set(f.definition);
        },
        (err: unknown) => this.problem.set(toProblem(err)),
      );
  }

  protected go(key: string): void {
    this.step.set(key);
    this.saved.set('');
    // The review checklist is the server's: fetch it fresh so it reflects every save on earlier steps.
    if (key === 'review')
      void this.api.report(this.report().id).then(
        (r) => this.freshChecks.set(r.submitChecks),
        () => this.freshChecks.set(null),
      );
    void this.router.navigate([], { queryParams: { step: key }, replaceUrl: true });
    queueMicrotask(() => document.getElementById('step-heading')?.focus());
  }

  /**
   * The step after `from`. Increment 185: a save that finishes after the worker chose another tab
   * leaves them there (the step the worker chose wins).
   */
  protected next(from = this.step()): void {
    if (this.step() !== from) return;
    // CPS-003: Continue walks the sections in menu order (Persons involved, then Relationships, ...),
    // not only the numbered steps; History (after Decision) is never "next".
    const tabs = this.tabs().filter((t) => t.key !== 'record-history');
    const n = tabs[tabs.findIndex((s) => s.key === from) + 1];
    if (n) this.go(n.key);
  }

  protected async save(patch: Record<string, unknown>, thenNext = true): Promise<void> {
    const from = this.step();
    await this.run(async () => {
      await this.api.updateReport(this.report(), patch);
      this.saved.set('Saved.');
      this.refreshing.set(true);
      this.changed.emit();
      if (thenNext) this.next(from);
    });
  }

  protected saveReceived(): Promise<void> {
    const f = this.form;
    return this.save({
      channel: f.channel,
      receivedAt: fromLocalInput(f.receivedAt),
      restricted: f.restricted,
      county: f.county || null,
      ...reporterPatch(f.reporter),
      // CPS-008: on a screened purpose the narrative is recorded on Report details.
      ...(this.report().intake.screens ? { narrativeHtml: f.narrativeHtml || null } : {}),
    });
  }

  /** CPS-022 / CPS-028: the History Clearance Information, saved on the History clearance tab. */
  protected saveHistoryInfo(thenNext: boolean): Promise<void> {
    return this.save({ historyClearanceInfo: this.form.historyClearanceInfo || null }, thenNext);
  }

  /** CPS-011: Continue from the allegations asks for one first on a purpose that requires it. */
  protected readonly allegationNeeded = signal(false);
  protected continueFromAllegations(): void {
    const required = this.checks().some((c) => c.key === 'has-allegation');
    if (required && !this.report().allegations.length) {
      this.allegationNeeded.set(true);
      queueMicrotask(() => document.getElementById('allegations-h')?.scrollIntoView({ block: 'start' }));
      return;
    }
    this.allegationNeeded.set(false);
    this.next();
  }

  /** Information and referral: the narrative and the request details, then on to review. */
  protected async saveRequest(answers: FormResponse): Promise<void> {
    const from = this.step();
    await this.run(async () => {
      // Screened purposes record the narrative on "What happened"; request purposes record it here.
      // Increment 142: the narrative save bumps the report's version; the details send the new one.
      // Increment 148: the rich-text narrative and the History Clearance Information.
      let version = this.report().version;
      if (!this.report().intake.screens)
        version = (await this.api.updateReport(this.report(), narrativePatch(this.form))).version;
      await this.api.saveReportDetails(this.report().id, answers, version);
      this.saved.set('Saved.');
      this.refreshing.set(true);
      this.changed.emit();
      this.next(from);
    });
  }

  protected saveHappened(): Promise<void> {
    const f = this.form;
    // Stays on this step: the allegations below belong to it. CPS-008 / CPS-022: on a screened
    // purpose the narrative is saved on Report details and the History Clearance Information on
    // History clearance; this step saves the incident details (CPS-012: with the address).
    return this.save(
      {
        incidentDate: f.incidentDate || null,
        incidentDateApproximate: f.incidentDateApproximate,
        incidentLocation: f.incidentLocation || null,
        incidentAddress: f.incidentAddress.trim() || null,
      },
      false,
    );
  }

  /** Increment 85: the SDM tool saved; the page reloads the report with the new result. */
  protected sdmSaved(): void {
    this.saved.set('Screening tool saved. The result below is updated.');
    this.refreshing.set(true);
    this.changed.emit();
  }

  protected saveSafety(): Promise<void> {
    const f = this.form;
    return this.save({
      immediateCriteria: Object.keys(f.immediate).filter((k) => f.immediate[k]),
      childFatality: f.childFatality,
      traffickingConcern: f.trafficking,
      providerInvolved: f.providerInvolved,
    });
  }

  /** Increment 143: Persons Involved changed (added, removed, person role, head of household). */
  protected personsChanged(message: string): void {
    this.saved.set(message);
    this.refreshing.set(true);
    this.changed.emit();
  }

  protected async addAllegation(): Promise<void> {
    this.allegationTried.set(true);
    if (this.allegationMissing().length) return AF.focusFirstInvalid('.add-allegation');
    await this.run(async () => {
      await this.api.addAllegation(this.report().id, AF.allegationBody(this.allegation, this.form));
      this.allegation = AF.blankAllegation();
      this.allegationTried.set(false);
      this.saved.set('Allegation added.');
      this.allegationNeeded.set(false);
      this.refreshing.set(true);
      this.changed.emit();
    });
  }

  protected removeAllegation(id: string): Promise<void> {
    return this.run(async () => {
      await this.api.removeAllegation(this.report().id, id);
      this.refreshing.set(true);
      this.changed.emit();
    });
  }

  /** Loads the supervisors who decide intakes (not the worker), for the Supervisor List. */
  protected async loadSupervisors(): Promise<void> {
    if (this.supervisors().length) return;
    try {
      const me = this.session.session()?.userId;
      this.supervisors.set((await this.api.users('intake.report.decide')).filter((s) => s.id !== me));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  /** Increment 145 (CJAMS): submit opens the Supervisor List, the last choice ticked. */
  protected chooseSupervisor(): void {
    this.supervisorList().open(remembered() ?? '');
  }

  /** CPS-021: Save at the bottom of Decision keeps the Status and recommendations (no submit). */
  protected saveDecision(): Promise<void> {
    const recs = Object.fromEntries(
      Object.entries(this.intakeRecommendations()).filter(([, v]) => Boolean(v)),
    );
    return this.save(
      {
        ...(this.workerStatus() ? { workerStatus: this.workerStatus() } : {}),
        intakeRecommendations: recs,
      },
      false,
    );
  }

  protected async submit(supervisorId: string): Promise<void> {
    await this.run(async () => {
      remember(supervisorId);
      await this.api.submitReport(
        this.report(),
        this.delayReason.trim() || undefined,
        supervisorId,
        undefined,
        { workerStatus: this.workerStatus(), intakeRecommendations: this.intakeRecommendations() },
      );
      this.refreshing.set(true);
      this.changed.emit();
      // CPS-030: once submitted, the worker goes back to the dashboard (their intake workload).
      void this.router.navigate(['/app/home']);
    });
  }

  protected participantName(participantId: string): string {
    return personName(this.report().participants.find((p) => p.id === participantId)?.person);
  }

  private async run(work: () => Promise<void>): Promise<void> {
    this.problem.set(null);
    this.working.set(true);
    try {
      await work();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.working.set(false);
    }
  }
}
