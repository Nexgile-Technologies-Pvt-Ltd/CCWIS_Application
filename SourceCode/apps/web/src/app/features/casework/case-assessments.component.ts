import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import {
  type FormContext,
  shortDate,
  shortDateTime,
  EmptyStateComponent,
  StatusChipComponent,
  type StepDraft,
} from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { AssessmentContextView } from '../../core/api/assessment-context-types';
import type { ServiceCaseView } from '../../core/api/casework-types';
import { toProblem } from '../../core/api/api';
import { agencyNow, agencyToday, SessionService } from '../../core/session/session.service';
import { CodeLabels, formCodeTables, personName, statusOf } from '../../shared/labels';
import { assessmentContext, prefillOptions } from '../../shared/assessment-context';
import { AssessmentFormComponent } from '../../shared/assessment-form.component';
import { approvalTrail } from '../../shared/assessment-form-rail';
import { followUpTemplate, railFollowUps } from '../../shared/assessment-follow-ups';
import { StepDrafts } from '../../shared/assessment-step-drafts';
import { AssessmentDocumentsComponent } from '../../shared/assessment-documents.component';
import {
  confirmRevision,
  instanceOf,
  isEditable,
  notOfferedReason,
  statusLabel,
} from '../../shared/assessment-lifecycle';
import { AssessmentRecordComponent } from '../../shared/assessment-record.component';
import { AssessmentTemplatesComponent } from '../../shared/assessment-templates.component';
import { CASE_DOCUMENTS, caseDocumentOptions } from '../../shared/case-documents';

type Item = NonNullable<ServiceCaseView['assessments']>['items'][number];
const TEMPLATES = 'inhome-assessment-type';

/**
 * Assessments on the service case (increment 96; In-Home Services Assessments tab): the family worker
 * picks a template the agency offers, for a child when the template is per child, completes its form
 * and sends it; the result is worked out on the server and a supervisor approves it. Increment 124:
 * what is due and when, save as draft, edit and resend after a return, the supervisor to send to.
 * Increment 201 (the one lifecycle, parity with the CPS case): the instance grid with view, edit,
 * delete a draft and copy (A-8); the record with print and download (A-5) and the supervisor's
 * review on it with signature (A-10); one status vocabulary (A-7); the catalogue expanding to its
 * instances and gated by program assignment (A-2, A-3); completed on save (A-4); the documents
 * checklist (A-18); `?assessment=<id>` opens an instance (A-13).
 */
@Component({
  selector: 'ccwis-case-assessments',
  imports: [
    FormsModule,
    AssessmentFormComponent,
    StatusChipComponent,
    EmptyStateComponent,
    AssessmentTemplatesComponent,
    AssessmentRecordComponent,
    AssessmentDocumentsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './case-assessments.component.html',
  styles: `
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: flex-end;
    }
    .wrap {
      overflow-x: auto;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
    }
  `,
})
export class CaseAssessmentsComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  private readonly session = inject(SessionService);
  readonly case = input.required<ServiceCaseView>();
  readonly editable = input(false);
  readonly supervisors = input<readonly { id: string; displayName: string }[]>([]);
  /** Increment 201 (A-13): the instance to open (the page's `?assessment=<id>`). */
  readonly openAssessment = input<string | null>(null);
  readonly changed = output<string>();

  protected readonly problem = signal('');
  protected readonly template = signal('');
  protected readonly form = signal<FormDefinition | null>(null);
  /** The draft or rejected assessment being changed. */
  protected readonly editing = signal<Item | null>(null);
  protected readonly initial = signal<FormResponse | null>(null);
  /** The instance whose record, answers and history are open. */
  protected readonly viewing = signal<string | null>(null);
  /** CW-ASMT-011: the `?assessment=<id>` instance already opened from the link. */
  private linkOpened: string | null = null;
  protected readonly viewForm = signal<FormDefinition | null>(null);
  /** Increment 154: the case documents a placeholder form attaches. */
  private readonly documents = signal<{ key: string; label: string }[]>([]);
  /** Increment 201 (A-18): the case documents attached from the form's checklist. */
  protected readonly documentIds = signal<readonly string[]>([]);
  protected readonly date = shortDate;
  protected readonly dateTime = (iso: string) => (iso ? shortDateTime(iso) : '—');
  protected readonly name = personName;
  protected readonly today = agencyToday();
  protected readonly instance = instanceOf;
  protected readonly isEditable = isEditable;
  protected childPersonId = '';
  protected supervisorId = '';
  protected readonly label = (template: string) => this.codes.label(TEMPLATES, template);
  protected readonly tone = (s: string) => statusOf(s).tone;
  protected readonly statusText = (s: string) =>
    statusLabel(s, (k) => this.codes.label('assessment-status', k));
  protected readonly members = computed(() => this.case().members.filter((m) => m.roles.includes('child')));
  private readonly catalogue = computed(() => this.case().assessments?.templates ?? []);
  protected readonly entry = (template: string) => this.catalogue().find((t) => t.template === template);
  protected readonly templateRows = computed(() =>
    this.catalogue().map((t) => ({
      template: t.template,
      label: this.label(t.template),
      dueDays: t.dueDays,
      legacy: !!t.legacy,
      offered: t.offered,
      noApproval: !!t.noApproval,
      reason: notOfferedReason(t, (k) => this.codes.label('program-area', k)),
      lastStatus: this.statusText(t.lastStatus ?? ''),
      instances: (this.case().assessments?.items ?? [])
        .filter((i) => i.template === t.template)
        .map((i) => ({
          id: i.id,
          label: `${this.statusText(i.status)} · ${this.dateTime(i.updatedAt ?? '')}`,
        })),
    })),
  );
  /** Increment 201 (A-3, A-17): startable here — not legacy, offered for the program assignments. */
  protected readonly startable = computed(() =>
    this.catalogue().filter((t) => !t.legacy && t.offered !== false),
  );
  protected readonly chosen = computed(() => this.entry(this.template()));
  protected readonly options = computed(() => {
    // Increment 147: fields that pick the case's people (the safety child grid and caregivers).
    const opt = (m: { personId: string; person: { givenName: string; familyName: string } | null }) => ({
      key: m.personId,
      label: personName(m.person),
    });
    const tables = [this.form(), this.viewForm()].flatMap((f) => formCodeTables(f ?? { sections: [] }));
    return {
      ...Object.fromEntries(tables.map((t) => [t, this.codes.options(t)])),
      'case.persons': this.case().members.map(opt),
      'case.children': this.members().map(opt),
      ...prefillOptions(this.prefill()),
      [CASE_DOCUMENTS]: this.documents(),
    };
  });
  /** Increment 204: the case's pre-fill data, fetched when a form opens (null until then or on failure). */
  private readonly prefill = signal<AssessmentContextView | null>(null);
  /** Increments 147 and 204: values the form prefills from the case, the people and the staff. */
  protected readonly context = computed<FormContext>(() =>
    assessmentContext(
      this.case(),
      this.session.session(),
      agencyNow(),
      (t, k) => this.codes.label(t, k),
      this.prefill(),
    ),
  );
  protected readonly canReview = (i: Item) =>
    i.status === 'submitted' &&
    this.session.can('casework.case.approve', 'use') &&
    i.createdBy !== this.session.session()?.userId;
  protected readonly canCopy = (i: Item) =>
    this.editable() && i.status !== 'draft' && this.startable().some((t) => t.template === i.template);

  /** Increment 206: the instance a stepper form's draft saves go to, and its approval trail. */
  private readonly drafts = new StepDrafts();
  protected readonly trail = computed(() => {
    const i = this.editing();
    return i
      ? approvalTrail(instanceOf(i).history, i.decisionNote ?? null, this.dateTime, (k) =>
          this.codes.label('assessment-status', k),
        )
      : [];
  });

  /** Increment 205 (A-19): the case's follow-ups in the form rail, each startable from there. */
  protected readonly followUps = computed(() =>
    railFollowUps(
      this.case().assessments?.followUps,
      this.editing()?.id ?? null,
      (t) => this.editable() && this.startable().some((e) => e.template === t),
      this.date,
    ),
  );
  protected startFollowUp(key: string): void {
    const template = followUpTemplate(this.case().assessments?.followUps, key);
    if (template) void this.pick(template);
  }

  constructor() {
    // Increment 206: after a step's draft save the reloaded case gives the instance its new version.
    effect(() => {
      const saved = this.drafts.find(this.case().assessments?.items ?? []);
      if (saved) this.editing.set(saved);
    });
    void this.codes.load(TEMPLATES, 'assessment-status', 'program-area');
    // Increment 201 (A-13): `?assessment=<id>` opens that instance (the approval inbox links here).
    // CW-ASMT-011: once per link only, so Hide closes it (reading viewing() here reopened it at once).
    effect(() => {
      const id = this.openAssessment();
      if (!id) this.linkOpened = null;
      if (!id || this.linkOpened === id || !this.case().assessments?.items.some((i) => i.id === id)) return;
      this.linkOpened = id;
      untracked(() => void this.showInstance(id));
    });
  }

  protected childName(id: string): string {
    return personName(this.case().members.find((m) => m.personId === id)?.person);
  }

  protected children(i: Item): string {
    const ids = i.childPersonIds?.length ? i.childPersonIds : i.childPersonId ? [i.childPersonId] : [];
    return ids.map((id) => this.childName(id)).join(', ');
  }

  protected copiedFrom(i: Item): string | null {
    const from = i.copiedFrom ? this.case().assessments?.items.find((x) => x.id === i.copiedFrom) : null;
    return from ? `${this.label(from.template)} · ${this.dateTime(from.updatedAt ?? '')}` : null;
  }

  protected async showInstance(id: string): Promise<void> {
    const i = this.case().assessments?.items.find((x) => x.id === id);
    if (!i) return;
    if (this.viewing() !== id) await this.toggleView(i);
    setTimeout(() => document.getElementById(`as-row-${id}`)?.scrollIntoView({ block: 'start' }));
  }

  protected async toggleView(i: Item): Promise<void> {
    if (this.viewing() === i.id) return this.viewing.set(null);
    this.viewing.set(i.id);
    this.viewForm.set(null);
    if (!i.formKey) return;
    try {
      const { definition } = await this.api.form(i.formKey);
      await this.codes.load(...formCodeTables(definition));
      this.viewForm.set(definition);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  protected async pick(template: string): Promise<void> {
    this.editing.set(null);
    this.drafts.adopt(null);
    this.initial.set(null);
    this.documentIds.set([]);
    await this.open(template);
  }

  protected async edit(item: Item): Promise<void> {
    this.editing.set(item);
    this.drafts.adopt(item.id);
    this.initial.set(item.answers ?? null);
    this.childPersonId = item.childPersonId ?? '';
    this.supervisorId = item.routedTo ?? '';
    this.documentIds.set(item.documentIds ?? []);
    await this.open(item.template);
  }

  protected reset(): void {
    this.template.set('');
    this.form.set(null);
    this.editing.set(null);
    this.drafts.adopt(null);
    this.initial.set(null);
    this.documentIds.set([]);
    this.childPersonId = '';
    this.supervisorId = '';
  }

  private async open(template: string): Promise<void> {
    this.template.set(template);
    this.form.set(null);
    this.problem.set('');
    const t = this.chosen();
    if (!t) return;
    try {
      const { definition } = await this.api.form(t.form);
      await this.codes.load(...formCodeTables(definition));
      this.documents.set(
        await caseDocumentOptions(this.api, definition, 'casework.service-case', this.case().id),
      );
      this.prefill.set(await this.api.assessmentContext('service', this.case().id).catch(() => null));
      // Demo validation, video 9: a later pick replaced this one while it loaded.
      if (this.template() !== template) return;
      this.form.set(definition);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  /** Increment 206: a stepper form's step saved as a draft (created first, then revised); the form stays open. */
  protected async saveStep(e: StepDraft): Promise<void> {
    this.problem.set('');
    const child = this.chosen()?.perChild && this.childPersonId ? { childPersonId: this.childPersonId } : {};
    const documentIds = [...this.documentIds()];
    try {
      await this.drafts.save(this.case().assessments?.items ?? [], {
        create: () =>
          this.api.casework<{ id: string }>(`cases/${this.case().id}/assessments`, {
            template: this.template(),
            ...child,
            answers: e.response,
            documentIds,
            draft: true,
          }),
        revise: (i) =>
          this.api.caseworkPut(
            `assessments/${i.id}`,
            { answers: e.response, ...child, documentIds },
            i.version,
          ),
      });
      this.changed.emit('Assessment saved as a draft.');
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
    const child = this.chosen()?.perChild && this.childPersonId ? { childPersonId: this.childPersonId } : {};
    const supervisor = this.supervisorId ? { supervisorId: this.supervisorId } : {};
    const documentIds = [...this.documentIds()];
    const completes = !!this.chosen()?.noApproval;
    try {
      let result = '';
      const current = this.editing();
      if (current) {
        // Increment 132 (F4 phase 1): the version opened, sent as If-Match.
        await this.api.caseworkPut(
          `assessments/${current.id}`,
          { answers, ...child, documentIds },
          current.version,
        );
        if (!draft)
          result = (
            await this.api.casework<{ result: string }>(`assessments/${current.id}/submit`, supervisor)
          ).result;
      } else {
        result =
          (
            await this.api.casework<{ result: string | null }>(`cases/${this.case().id}/assessments`, {
              template: this.template(),
              ...child,
              answers,
              documentIds,
              ...(draft ? { draft: true } : supervisor),
            })
          ).result ?? '';
      }
      this.reset();
      this.changed.emit(
        draft
          ? 'Assessment saved as a draft.'
          : completes
            ? 'Assessment completed.'
            : `Assessment sent to the supervisor. Result: ${result || 'recorded'}.`,
      );
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    }
  }

  /** Increment 201 (A-8): a draft is deleted (kept on the server, marked deleted). */
  protected async remove(i: Item): Promise<void> {
    if (!window.confirm(`Delete this ${this.label(i.template)} draft?`)) return;
    this.problem.set('');
    try {
      await this.api.caseworkDelete(`assessments/${i.id}`, i.version);
      if (this.editing()?.id === i.id) this.reset();
      this.changed.emit('Draft deleted.');
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  /** Increment 201 (A-8): a new draft pre-filled from this one. */
  protected async copy(i: Item): Promise<void> {
    // Increment 209: the reference's "Confirm Revision" before a copy is made.
    if (!window.confirm(confirmRevision(this.label(i.template)))) return;
    this.problem.set('');
    try {
      await this.api.casework(`assessments/${i.id}/copy`, {});
      this.changed.emit('Copied to a new draft.');
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  protected reviewed = (message: string) => {
    this.viewing.set(null);
    this.changed.emit(message);
  };
}
