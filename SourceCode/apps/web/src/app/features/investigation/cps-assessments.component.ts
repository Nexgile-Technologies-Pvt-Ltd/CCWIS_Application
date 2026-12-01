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
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import { KpiRowComponent, shortDateTime, StatusChipComponent, type StepDraft } from '@ccwis/design/angular';
import { assessmentFigures, assessmentTone } from './cps-assessment-figures';
import { toProblem } from '../../core/api/api';
import { CcwisApi, type CaseView } from '../../core/api/ccwis-api';
import { agencyNow, SessionService } from '../../core/session/session.service';
import { CodeLabels, formCodeTables, personName } from '../../shared/labels';
import { signerDefaults } from '../../shared/signer-defaults';
import { AssessmentTemplatesComponent } from '../../shared/assessment-templates.component';
import { CASE_DOCUMENTS, caseDocumentOptions } from '../../shared/case-documents';
import type { AssessmentContextView } from '../../core/api/assessment-context-types';
import { assessmentContext, peopleOptions } from './assessment-context';
import { AssessmentDocumentsComponent } from '../../shared/assessment-documents.component';
import {
  confirmRevision,
  instanceOf,
  isEditable,
  notOfferedReason,
  statusLabel,
} from '../../shared/assessment-lifecycle';
import { AssessmentRecordComponent } from '../../shared/assessment-record.component';
import { prefillOptions } from '../../shared/assessment-context';
import { AssessmentFormComponent } from '../../shared/assessment-form.component';
import { approvalTrail } from '../../shared/assessment-form-rail';
import { followUpTemplate, railFollowUps } from '../../shared/assessment-follow-ups';
import { StepDrafts } from '../../shared/assessment-step-drafts';
import { LatestOpen } from './latest-open';

type Item = CaseView['assessments'][number];

/**
 * Assessments on the CPS case (CJAMS ASSESSMENTS tab; increment 147, CPS-IR video v1 @43m38s–58m30s):
 * the instance grid (case id, assessment, updated by, updated date, status, actions: view, edit,
 * delete a draft, history, print), the form with Save as draft and Submit for approval, the
 * supervisor to route to, names, now and the household prefilled from the case, the submission and
 * approval times, and the supervisor's review on the assessment.
 */
@Component({
  selector: 'ccwis-cps-assessments',
  imports: [
    FormsModule,
    AssessmentFormComponent,
    AssessmentRecordComponent,
    AssessmentDocumentsComponent,
    AssessmentTemplatesComponent,
    KpiRowComponent,
    StatusChipComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './cps-assessments.component.html',
  styleUrl: './cps-assessments.component.css',
})
export class CpsAssessmentsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<CaseView>();
  readonly canWork = input(false);
  /** Increment 201 (A-13): the instance to open (the page's `?assessment=<id>`). */
  readonly openAssessment = input<string | null>(null);
  readonly changed = output<string>();

  protected readonly problem = signal('');
  protected readonly busy = signal(false);
  protected readonly template = signal('');
  protected readonly form = signal<FormDefinition | null>(null);
  protected readonly initial = signal<FormResponse | null>(null);
  /** Increment 154: the case documents a placeholder form attaches. */
  private readonly documents = signal<{ key: string; label: string }[]>([]);
  /** Increment 204: the case's pre-fill data, fetched when a form opens (null until then or on failure). */
  private readonly prefill = signal<AssessmentContextView | null>(null);
  /** The draft or returned assessment being changed. */
  protected readonly editing = signal<Item | null>(null);
  /** The assessment whose answers, record and history are open. */
  protected readonly viewing = signal<string | null>(null);
  /** CW-ASMT-011: the `?assessment=<id>` instance already opened from the link. */
  private linkOpened: string | null = null;
  protected readonly viewForm = signal<FormDefinition | null>(null);
  protected readonly supervisors = signal<{ id: string; displayName: string }[]>([]);
  protected supervisorId = '';
  /** A per-child form without a child grid (the generic safety assessment) names its child here. */
  protected childPersonId = '';
  /** CW-ASMT-010: the child is required to submit; shown after a submit without one. */
  protected readonly childMissing = signal(false);
  protected readonly needsChild = computed(
    () =>
      !!this.entry(this.template())?.perChild &&
      !(this.form()?.sections ?? []).some((s) =>
        s.fields.some((f) => f.type === 'grid' && f.columns?.some((c) => c.subject)),
      ),
  );
  protected readonly childOptions = computed(() => peopleOptions(this.case())['case.children'] ?? []);
  protected readonly dateTime = shortDateTime;
  /** Increment 201 (A-7): one status vocabulary on both cases. */
  protected readonly statusText = (s: string) =>
    statusLabel(s, (k) => this.codes.label('assessment-status', k));
  /** Increment 253 (look kit): the status pill's tone and the figures by status. */
  protected readonly statusTone = assessmentTone;
  protected readonly figures = computed(() => assessmentFigures(this.case().assessments, this.statusText));
  protected readonly instance = instanceOf;
  protected readonly editable = isEditable;
  /** Increment 201 (A-18): the case documents attached from the form's checklist. */
  protected readonly documentIds = signal<readonly string[]>([]);

  protected readonly context = computed(() =>
    assessmentContext(
      this.case(),
      this.session.session(),
      agencyNow(),
      (t, k) => this.codes.label(t, k),
      this.prefill(),
    ),
  );
  protected readonly options = computed(() => {
    const out: Record<string, { key: string; label: string }[]> = {
      ...peopleOptions(this.case()),
      ...prefillOptions(this.prefill()),
      [CASE_DOCUMENTS]: this.documents(),
    };
    for (const f of [this.form(), this.viewForm()])
      for (const t of formCodeTables(f ?? { sections: [] })) out[t] = this.codes.options(t);
    return out;
  });
  /** Increment 154: the CJAMS Assessment Template grid, and the templates a worker can start. */
  protected readonly templateRows = computed(() =>
    (this.case().assessmentCatalogue ?? []).map((e) => ({
      template: e.template,
      label: this.codes.label('assessment-type', e.template),
      dueDays: e.dueDays,
      legacy: !!e.legacy,
      offered: e.offered,
      noApproval: !!e.noApproval,
      reason: notOfferedReason(e, (k) => this.codes.label('program-area', k)),
      lastStatus: this.statusText(e.lastStatus ?? ''),
      instances: [...this.case().assessments]
        .reverse()
        .filter((a) => a.type === e.template)
        // Video 1 f0187: each nested instance names its status and when it was last changed.
        .map((a) => ({
          id: a.id,
          label: `${this.statusText(a.status)} · ${this.dateTime(a.updatedAt ?? a.createdAt)}`,
        })),
    })),
  );
  /** Increment 201 (A-3, A-17): startable here — not legacy, offered for the program assignments. */
  protected readonly startable = computed(() =>
    (this.case().assessmentCatalogue ?? []).filter((e) => !e.legacy && e.offered !== false),
  );
  protected readonly entry = (template: string) =>
    this.case().assessmentCatalogue?.find((e) => e.template === template);
  protected readonly canReview = (a: Item) =>
    a.status === 'submitted' &&
    this.session.can('investigation.case.approve', 'use') &&
    a.createdBy !== this.session.session()?.userId;

  /** Increment 206: the instance a stepper form's draft saves go to, and its approval trail. */
  private readonly drafts = new StepDrafts();
  private readonly opens = new LatestOpen();
  protected readonly trail = computed(() => {
    const a = this.editing();
    return a
      ? approvalTrail(instanceOf(a).history, a.decisionNote ?? null, shortDateTime, (k) =>
          this.codes.label('assessment-status', k),
        )
      : [];
  });

  /** Increment 205 (A-19): the case's follow-ups in the form rail, each startable from there. */
  protected readonly followUps = computed(() =>
    railFollowUps(
      this.case().assessmentFollowUps,
      this.editing()?.id ?? null,
      (t) => this.startable().some((e) => e.template === t),
      shortDateTime,
    ),
  );
  protected startFollowUp(key: string): void {
    const template = followUpTemplate(this.case().assessmentFollowUps, key);
    if (template) void this.pick(template);
  }

  constructor() {
    // Increment 206: after a step's draft save the reloaded case gives the instance its new version.
    effect(() => {
      const saved = this.drafts.find(this.case().assessments);
      if (saved) this.editing.set(saved);
    });
    // Increment 201 (A-13): `?assessment=<id>` opens that instance (the approval inbox links here).
    // CW-ASMT-011: once per link only, so Hide closes it (reading viewing() here reopened it at once).
    effect(() => {
      const id = this.openAssessment();
      if (!id) this.linkOpened = null;
      const a = id ? this.case().assessments.find((x) => x.id === id) : undefined;
      if (!a || this.linkOpened === a.id) return;
      this.linkOpened = a.id;
      untracked(() => void this.showInstance(a.id));
    });
  }

  /** Increment 201 (A-2, A-13): opens an instance and brings it into view. */
  protected async showInstance(id: string): Promise<void> {
    const a = this.case().assessments.find((x) => x.id === id);
    if (!a) return;
    if (this.viewing() !== id) await this.toggleView(a);
    setTimeout(() => document.getElementById(`as-row-${id}`)?.scrollIntoView({ block: 'start' }));
  }

  async ngOnInit(): Promise<void> {
    await this.codes.load(
      'assessment-type',
      'participant-role',
      'relationship-type',
      'safe-c-decision',
      'risk-level',
      'assessment-status',
      'program-area',
    );
    // The generic safety assessment stays the starting instrument where it is offered (as before).
    // Demo validation, videos 1 and 9: never over the instrument the worker chose while the codes loaded.
    if (this.canWork() && this.entry('safety') && !this.opens.started && !this.template())
      await this.pick('safety');
    if (this.canWork())
      this.supervisors.set(await this.api.users('investigation.case.approve').catch(() => []));
  }

  protected children(a: Item): string {
    const ids = a.childPersonIds?.length ? a.childPersonIds : a.childPersonId ? [a.childPersonId] : [];
    return ids
      .map((id) => personName(this.case().participants.find((p) => p.personId === id)?.person))
      .join(', ');
  }

  protected resultLabel(a: Item): string {
    if (!a.result) return '—';
    const e = this.entry(a.type);
    const table =
      e?.result === 'safe-c'
        ? 'safe-c-decision'
        : (e?.category ?? a.type) === 'safety'
          ? 'safety-decision'
          : 'risk-level';
    return this.codes.label(table, a.result);
  }

  protected async pick(template: string): Promise<void> {
    this.editing.set(null);
    this.drafts.adopt(null);
    this.initial.set(null);
    await this.open(template, null);
  }

  protected async edit(a: Item): Promise<void> {
    this.editing.set(a);
    this.drafts.adopt(a.id);
    this.documentIds.set(a.documentIds ?? []);
    this.supervisorId = a.routedTo ?? '';
    this.childPersonId = a.childPersonId ?? '';
    await this.open(a.type, a.answers ?? null);
  }

  protected reset(): void {
    this.template.set('');
    this.form.set(null);
    this.editing.set(null);
    this.drafts.adopt(null);
    this.initial.set(null);
    this.supervisorId = '';
    this.childPersonId = '';
    this.childMissing.set(false);
    this.documentIds.set([]);
  }

  private async open(template: string, answers: FormResponse | null): Promise<void> {
    const ticket = this.opens.take();
    this.template.set(template);
    this.form.set(null);
    this.problem.set('');
    const e = this.entry(template);
    if (!e) return;
    try {
      const { definition } = await this.api.form(e.form);
      await this.codes.load(...formCodeTables(definition));
      this.documents.set(
        await caseDocumentOptions(this.api, definition, 'investigation.case', this.case().id),
      );
      const prefill = await this.api.assessmentContext('cps', this.case().id).catch(() => null);
      // A later pick replaced this one while it loaded: its form must not land under that template.
      if (!this.opens.current(ticket) || this.template() !== template) return;
      this.prefill.set(prefill);
      this.initial.set(answers ?? signerDefaults(definition, this.head()));
      this.form.set(definition);
    } catch (err) {
      if (this.opens.current(ticket)) this.problem.set(toProblem(err).message);
    }
  }

  private head() {
    const c = this.case();
    const head = c.participants.find((p) => p.personId === c.intakeSummary?.headOfHouseholdPersonId);
    if (!head) return null;
    return {
      name: personName(head.person),
      role: head.roles[0] ? this.codes.label('participant-role', head.roles[0]) : null,
    };
  }

  protected async toggleView(a: Item): Promise<void> {
    if (this.viewing() === a.id) {
      this.viewing.set(null);
      return;
    }
    this.viewing.set(a.id);
    this.viewForm.set(null);
    if (!a.formKey) return;
    try {
      const { definition } = await this.api.form(a.formKey);
      await this.codes.load(...formCodeTables(definition));
      this.viewForm.set(definition);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  /** Increment 201 (A-8): a new draft pre-filled from this one, opened for editing. */
  protected async copy(a: Item): Promise<void> {
    // Increment 209: the reference's "Confirm Revision" before a copy is made.
    if (!window.confirm(confirmRevision(this.codes.label('assessment-type', a.type)))) return;
    this.problem.set('');
    try {
      await this.api.caseCommand(this.case().id, `assessments/${a.id}/copy`, {});
      this.changed.emit('Copied to a new draft.');
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  protected readonly canCopy = (a: Item) =>
    this.canWork() && !!this.startable().find((e) => e.template === a.type) && a.status !== 'draft';
  /** Increment 206: a stepper form's step saved as a draft (created first, then revised); the form stays open. */
  protected async saveStep(e: StepDraft): Promise<void> {
    this.problem.set('');
    const documentIds = this.documentIds();
    try {
      await this.drafts.save(this.case().assessments, {
        create: () =>
          this.api.caseCommand<{ id: string }>(this.case().id, 'assessments', {
            type: this.template(),
            ...(this.needsChild() && this.childPersonId ? { childPersonId: this.childPersonId } : {}),
            answers: e.response,
            documentIds,
            draft: true,
          }),
        revise: (a) =>
          this.api.putCase(
            this.case().id,
            `assessments/${a.id}`,
            { answers: e.response, documentIds },
            a.version ?? 0,
          ),
      });
      this.changed.emit('Form Saved Successfully');
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    }
  }

  /** Increment 206: a document uploaded from the form's checklist is saved with the instance. */
  protected attach = (id: string) => this.documentIds.set([...this.documentIds(), id]);
  protected send = (answers: FormResponse) => this.save(answers, false);
  protected draft = (answers: FormResponse) => this.save(answers, true);

  private async save(answers: FormResponse, draft: boolean): Promise<void> {
    this.problem.set('');
    // CW-ASMT-010 (client): a new per-child assessment is not sent without its child (a draft may be).
    if (!draft && !this.editing() && this.needsChild() && !this.childPersonId) {
      this.childMissing.set(true);
      document.getElementById('as-child')?.focus();
      return;
    }
    this.busy.set(true);
    const route = this.supervisorId ? { supervisorId: this.supervisorId } : {};
    try {
      const current = this.editing();
      if (current) {
        await this.api.putCase(
          this.case().id,
          `assessments/${current.id}`,
          { answers, documentIds: this.documentIds() },
          current.version ?? 0,
        );
        if (!draft) await this.api.caseCommand(this.case().id, `assessments/${current.id}/submit`, route);
      } else {
        await this.api.caseCommand(this.case().id, 'assessments', {
          type: this.template(),
          ...(this.needsChild() && this.childPersonId ? { childPersonId: this.childPersonId } : {}),
          answers,
          documentIds: this.documentIds(),
          ...(draft ? { draft: true } : route),
        });
      }
      const type = this.template();
      const wasNew = !current;
      const completes = !!this.entry(type)?.noApproval;
      this.reset();
      // A new assessment sent: the same instrument opens blank for the next child (as before).
      if (wasNew && !draft) void this.pick(type);
      // CJAMS toasts: "Form Saved Successfully" (SAFE-C, @51m02s), "Form saved" (MFIRA, @54m10s).
      this.changed.emit(
        draft
          ? type === 'mfira'
            ? 'Form saved'
            : 'Form Saved Successfully'
          : completes
            ? 'Assessment completed.'
            : 'Assessment submitted to your supervisor.',
      );
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove(a: Item): Promise<void> {
    if (!window.confirm(`Delete this ${this.codes.label('assessment-type', a.type)} draft?`)) return;
    this.problem.set('');
    try {
      await this.api.deleteCaseItem(this.case().id, `assessments/${a.id}`, a.version ?? 0);
      if (this.editing()?.id === a.id) this.reset();
      this.changed.emit('Draft deleted.');
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  protected reviewed = (message: string) => {
    this.viewing.set(null);
    this.changed.emit(message);
  };
}
