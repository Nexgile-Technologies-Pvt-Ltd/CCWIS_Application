import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { FieldDefinition } from '@ccwis/engine-forms';
import {
  AlertComponent,
  ChecklistComponent,
  ConfirmDialogComponent,
  IconComponent,
  type IconName,
  SectionMenuComponent,
  type SectionMenuItem,
  shortDate,
  StatusChipComponent,
  EmptyStateComponent,
} from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../core/api/api';
import type { CasePlanField, CasePlansView, CasePlanVersion } from '../../core/api/case-plan-types';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { ServiceCaseView } from '../../core/api/casework-types';

/** The sub-tabs' icons (every menu item has one); an agency's added section gets the list icon. */
const SECTION_ICONS: Readonly<Record<string, IconName>> = {
  'social-history': 'local_library',
  'permanency-progress': 'favorite',
  'service-plan': 'list',
  'legacy-ytp': 'history',
  'youth-transition-plan': 'school',
  questions: 'help_outline',
};
const QUESTIONS = 'questions';
const USER_INPUT = 'User input';

const STATUS_TONE: Readonly<Record<string, 'neutral' | 'info' | 'success' | 'warning'>> = {
  draft: 'info',
  submitted: 'warning',
  returned: 'warning',
  approved: 'success',
  superseded: 'neutral',
};

const EMPTY_TEXT: Readonly<Record<string, string>> = {
  empty: 'Nothing recorded yet.',
  'not-tracked': 'Not tracked yet.',
  'no-access': 'You do not have access to this information.',
  'not-applicable': 'Not applicable for this child.',
};

/**
 * Increment 239 (out-of-home spec OOH-45, OOH-46; part B, B11 "Case Plan document sections"; B15):
 * the Case Plan tab. Choose the child, then Create case plan version: the time frame (0–60 days,
 * then later periods, from the agency's table), Create, and confirm that the plan pulls from the
 * whole case record. The version is a Draft. Its sub-tabs (vertical section menu): Social History,
 * Permanency Progress, Service Plan, Legacy YTP, Youth Transition Plan (automatic) and the
 * numbered Case Plan Questions. Every field has an info button that says where its value comes
 * from, or "User input". SAVE keeps the answers; the paper-plane button sends the version for
 * supervisor approval. The supervisor approves or returns it here or in the approvals inbox; the
 * approved version is reviewed every 6 months.
 */
@Component({
  selector: 'ccwis-case-plan-section',
  imports: [
    FormsModule,
    NgTemplateOutlet,
    AlertComponent,
    EmptyStateComponent,
    ChecklistComponent,
    ConfirmDialogComponent,
    IconComponent,
    SectionMenuComponent,
    StatusChipComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './case-plan-section.component.html',
  styleUrl: './case-plan-section.component.css',
})
export class CasePlanSectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  readonly case = input.required<ServiceCaseView>();
  readonly changed = output<string>();
  private readonly confirmCreate = viewChild.required(ConfirmDialogComponent);

  protected readonly view = signal<CasePlansView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly message = signal('');
  protected readonly childId = signal('');
  protected readonly versionId = signal('');
  protected readonly tab = signal('social-history');
  protected readonly creating = signal(false);
  /** The field whose data source is shown (`section.field`). */
  protected readonly infoOpen = signal('');
  protected frame = '';
  protected answers: Record<string, string> = {};
  protected verdictNote = '';
  protected readonly date = shortDate;
  protected readonly tone = (s: string) => STATUS_TONE[s] ?? 'neutral';
  protected readonly emptyText = (s: string) => EMPTY_TEXT[s] ?? '';
  protected readonly userInput = USER_INPUT;

  protected readonly editable = computed(() => {
    const c = this.case();
    return c.isFamilyWorker && c.status === 'open';
  });
  protected readonly child = computed(
    () => this.view()?.children.find((c) => c.personId === this.childId()) ?? null,
  );
  protected readonly versions = computed(
    () => this.view()?.versions.filter((v) => v.childPersonId === this.childId()) ?? [],
  );
  protected readonly selected = computed<CasePlanVersion | null>(
    () => this.versions().find((v) => v.id === this.versionId()) ?? this.versions()[0] ?? null,
  );
  protected readonly inProgress = computed(() =>
    this.versions().some((v) => ['draft', 'submitted', 'returned'].includes(v.status)),
  );
  protected readonly questions = computed<FieldDefinition[]>(
    () => this.view()?.questions.sections.flatMap((s) => s.fields) ?? [],
  );
  protected readonly menu = computed<SectionMenuItem[]>(() => {
    const v = this.selected();
    return (this.view()?.sections ?? []).map((s) => ({
      id: s.key,
      label: s.label,
      icon: SECTION_ICONS[s.key] ?? 'list',
      ...(s.key === QUESTIONS && v ? { marks: { done: this.answered(v) } } : {}),
    }));
  });
  protected readonly section = computed(
    () => this.view()?.sections.find((s) => s.key === this.tab()) ?? null,
  );
  protected readonly fields = computed<readonly CasePlanField[]>(
    () => this.selected()?.sections[this.tab()] ?? [],
  );

  ngOnInit(): Promise<void> {
    return this.load();
  }

  protected async load(): Promise<void> {
    try {
      const view = await this.api.casePlans(this.case().id);
      this.view.set(view);
      const children = view.children;
      if (!children.some((c) => c.personId === this.childId()))
        this.childId.set((children.find((c) => c.inCare) ?? children[0])?.personId ?? '');
      this.frame = view.timeFrames[0]?.frame ?? '';
      this.resetAnswers();
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected pickChild(id: string): void {
    this.childId.set(id);
    this.versionId.set('');
    this.creating.set(false);
    this.resetAnswers();
  }

  protected pickVersion(id: string): void {
    this.versionId.set(id);
    this.resetAnswers();
  }

  protected toggleInfo(key: string): void {
    this.infoOpen.set(this.infoOpen() === key ? '' : key);
  }

  /** Create: the notice that the plan pulls from the whole case record, then the new Draft. */
  protected askCreate(): void {
    if (this.frame) this.confirmCreate().open();
  }

  protected create(): Promise<void> {
    return this.run('Case plan version created as a Draft.', async () => {
      const created = await this.api.casework<{ id: string }>(`cases/${this.case().id}/case-plans`, {
        childPersonId: this.childId(),
        timeFrame: this.frame,
      });
      this.creating.set(false);
      this.versionId.set(created.id);
      this.tab.set(this.view()?.sections[0]?.key ?? 'social-history');
    });
  }

  protected save(): Promise<void> {
    const v = this.selected();
    if (!v) return Promise.resolve();
    return this.run('Case plan saved.', () =>
      this.api.caseworkPut(`case-plans/${v.id}`, { answers: this.cleanAnswers() }, v.version),
    );
  }

  /** The paper-plane button: save, then send for supervisor approval. */
  protected send(): Promise<void> {
    const v = this.selected();
    if (!v) return Promise.resolve();
    return this.run('Case plan sent for supervisor approval.', async () => {
      await this.api.caseworkPut(`case-plans/${v.id}`, { answers: this.cleanAnswers() }, v.version);
      await this.api.casework(`case-plans/${v.id}/transitions/submit`);
    });
  }

  protected decide(decision: 'approve' | 'return'): Promise<void> {
    const v = this.selected();
    if (!v?.approval) return Promise.resolve();
    const done = decision === 'approve' ? 'Case plan approved.' : 'Case plan returned to the worker.';
    return this.run(done, async () => {
      await this.api.decideApproval(v.approval!, decision, this.verdictNote.trim() || undefined);
      this.verdictNote = '';
    });
  }

  protected answerOf(v: CasePlanVersion, key: string): string {
    const a = v.answers[key];
    return typeof a === 'string' ? a : '';
  }

  private answered(v: CasePlanVersion): boolean {
    return this.questions().every((q) => this.answerOf(v, q.key).trim());
  }

  private resetAnswers(): void {
    const v = this.selected();
    this.answers = Object.fromEntries(this.questions().map((q) => [q.key, v ? this.answerOf(v, q.key) : '']));
  }

  private cleanAnswers(): Record<string, string> {
    return Object.fromEntries(
      Object.entries(this.answers)
        .map(([k, a]) => [k, a.trim()] as const)
        .filter(([, a]) => a),
    );
  }

  private async run(done: string, work: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    this.message.set('');
    try {
      await work();
      await this.load();
      this.message.set(done);
      this.changed.emit(done);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
