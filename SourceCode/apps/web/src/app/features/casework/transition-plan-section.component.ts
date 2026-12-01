import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  type OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import {
  AlertComponent,
  ChecklistComponent,
  ConfirmDialogComponent,
  FieldInfoComponent,
  FormRendererComponent,
  IconComponent,
  isIconName,
  SectionMenuComponent,
  type SectionMenuGroup,
  shortDate,
  StatusChipComponent,
  EmptyStateComponent,
} from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { ServiceCaseView } from '../../core/api/casework-types';
import type {
  TransitionPlanField,
  TransitionPlansView,
  TransitionPlanVersion,
} from '../../core/api/transition-plan-types';
import { CodeLabels } from '../../shared/labels';
import { TransitionPlanDocumentsComponent } from './transition-plan-documents.component';
import {
  codeTablesOf,
  COPY_CONFIRMATION,
  EMPTY_TEXT,
  menuGroups,
  pageForm,
  STATUS_TONE,
  USER_INPUT,
} from './transition-plan-view';

type Range = 'period' | 'date';

/**
 * Increment 240 (out-of-home spec OOH-47, OOH-48, OOH-49; part B, B14): the youth transition plan
 * under the Services tab, for youth 14 and over. The list (Select Plan / Child Name / Creation Date
 * / Start Date / End Date / Status / Action) and "+Youth Transition Plan" with the Version
 * Generation Filters (Period Range / Date Range). The selected version, "My Youth Transition Plan &
 * Meeting Summary", has the left domain menu (an icon and a done mark per page); each page shows
 * its automatic fields read-only and its user input in a form with its own Save, each field with an
 * info button saying where it comes from. Send For Approval to a chosen supervisor; the supervisor
 * approves or returns it; Copy Version makes a new Draft.
 */
/** Equal by content: a reload that brings the same form or answers does not rebuild the page's form. */
const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

@Component({
  selector: 'ccwis-transition-plan-section',
  imports: [
    FormsModule,
    AlertComponent,
    EmptyStateComponent,
    ChecklistComponent,
    ConfirmDialogComponent,
    FieldInfoComponent,
    FormRendererComponent,
    IconComponent,
    SectionMenuComponent,
    StatusChipComponent,
    TransitionPlanDocumentsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './transition-plan-section.component.html',
  styleUrl: './transition-plan-section.component.css',
})
export class TransitionPlanSectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  /** The supervisors the worker may send to (the page loads them). */
  readonly supervisors = input<readonly { id: string; displayName: string }[]>([]);
  readonly changed = output<string>();
  private readonly confirmCreate = viewChild.required<ConfirmDialogComponent>('createDialog');
  private readonly confirmApprove = viewChild.required<ConfirmDialogComponent>('approveDialog');
  private readonly copyDialog = viewChild.required<ElementRef<HTMLDialogElement>>('copyDialog');

  protected readonly view = signal<TransitionPlansView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly message = signal('');
  protected readonly youthId = signal('');
  protected readonly versionId = signal('');
  protected readonly tab = signal('summary');
  protected readonly creating = signal(false);
  protected readonly sending = signal(false);
  protected readonly copyFrom = signal<TransitionPlanVersion | null>(null);
  protected range: Range = 'period';
  protected frame = '';
  protected startOn = '';
  protected endOn = '';
  protected supervisorId = '';
  protected verdictNote = '';
  protected readonly date = shortDate;
  protected readonly tone = (s: string) => STATUS_TONE[s] ?? 'neutral';
  protected readonly emptyText = (s: string) => EMPTY_TEXT[s] ?? '';
  protected readonly copyText = COPY_CONFIRMATION;
  protected readonly isDay = (t: string | null) => !!t && /^\d{4}-\d{2}-\d{2}$/.test(t);

  protected readonly editable = computed(() => {
    const c = this.case();
    return c.isFamilyWorker && c.status === 'open';
  });
  protected readonly youth = computed(
    () => this.view()?.youths.find((y) => y.personId === this.youthId()) ?? null,
  );
  protected readonly versions = computed(
    () => this.view()?.versions.filter((v) => v.youthPersonId === this.youthId()) ?? [],
  );
  protected readonly selected = computed<TransitionPlanVersion | null>(
    () => this.versions().find((v) => v.id === this.versionId()) ?? this.versions()[0] ?? null,
  );
  protected readonly inProgress = computed(() =>
    this.versions().some((v) => ['draft', 'submitted', 'returned'].includes(v.status)),
  );
  protected readonly menu = computed<SectionMenuGroup[]>(() => {
    const v = this.view();
    const s = this.selected();
    return v ? menuGroups(v.menu, s?.done ?? [], isIconName) : [];
  });
  protected readonly page = computed(() => this.view()?.menu.find((m) => m.section === this.tab()) ?? null);
  /**
   * The page's user input as a one-section form (the automatic fields are shown above it). Demo
   * validation of video 15 (B14 YTP meeting): the form and its saved answers compare by content, so
   * a reload that changes neither (an upload or removal on the meeting page) keeps what the worker
   * has typed or drawn but not yet saved, instead of rebuilding the form from the saved answers.
   */
  protected readonly pageDefinition = computed<FormDefinition | null>(
    () => {
      const v = this.view();
      return v ? pageForm(v, this.tab()) : null;
    },
    { equal: sameJson },
  );
  protected readonly pageInitial = computed<FormResponse>(() => this.selected()?.initial[this.tab()] ?? {}, {
    equal: sameJson,
  });
  protected readonly automatic = computed<readonly TransitionPlanField[]>(
    () => this.selected()?.automatic[this.tab()] ?? [],
  );
  protected readonly fieldLabel = computed(() => {
    const s = this.view()?.form.sections.find((x) => x.key === this.tab());
    return new Map((s?.fields ?? []).map((f) => [f.key, f.label]));
  });
  /** Every user field's info text: "User input". */
  protected readonly userInfo = computed<Record<string, string>>(() =>
    Object.fromEntries((this.pageDefinition()?.sections[0]?.fields ?? []).map((f) => [f.key, USER_INPUT])),
  );
  protected readonly options = computed(() => {
    const v = this.view();
    if (!v) return {};
    return Object.fromEntries(codeTablesOf(v.form).map((t) => [t, this.codes.options(t)]));
  });
  protected readonly serverErrors = computed(() => this.problem()?.details ?? []);

  ngOnInit(): Promise<void> {
    return this.load();
  }

  protected async load(): Promise<void> {
    try {
      const view = await this.api.caseworkGet<TransitionPlansView>(
        `cases/${this.case().id}/transition-plans`,
      );
      await this.codes.load(...codeTablesOf(view.form));
      this.view.set(view);
      if (!view.youths.some((y) => y.personId === this.youthId()))
        this.youthId.set((view.youths.find((y) => y.eligible) ?? view.youths[0])?.personId ?? '');
      this.frame ||= view.timeFrames[0]?.frame ?? '';
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected pickYouth(id: string): void {
    this.youthId.set(id);
    this.versionId.set('');
    this.creating.set(false);
    this.sending.set(false);
  }

  protected pickVersion(id: string): void {
    this.versionId.set(id);
    this.sending.set(false);
  }

  /** B14 Download: every page of the version, read-only, printed as one document. */
  protected readonly printing = signal(false);

  protected download(id: string): void {
    this.pickVersion(id);
    this.printing.set(true);
    // The print block renders on the next change detection; print after it, then come back.
    setTimeout(() => {
      try {
        window.print();
      } finally {
        this.printing.set(false);
      }
    }, 100);
  }

  /** The user-input form of one page, for the print block. */
  protected printForm(section: string): FormDefinition | null {
    const v = this.view();
    return v ? pageForm(v, section) : null;
  }

  /** The Version Generation Filters' Create: confirm, then the new Draft. */
  protected askCreate(): void {
    if (this.range === 'period' ? this.frame : this.startOn) this.confirmCreate().open();
  }

  protected create(): Promise<void> {
    const body =
      this.range === 'period'
        ? { youthPersonId: this.youthId(), rangeType: 'period', timeFrame: this.frame }
        : {
            youthPersonId: this.youthId(),
            rangeType: 'date',
            startOn: this.startOn,
            ...(this.endOn ? { endOn: this.endOn } : {}),
          };
    return this.run('YTP created successfully', async () => {
      const created = await this.api.casework<{ id: string }>(
        `cases/${this.case().id}/transition-plans`,
        body,
      );
      this.creating.set(false);
      this.versionId.set(created.id);
      this.tab.set('summary');
    });
  }

  /** A page's Save: its user input, with the page's own message. */
  protected saveSection(answers: FormResponse): Promise<void> {
    const v = this.selected();
    const page = this.page();
    if (!v || !page) return Promise.resolve();
    return this.run(page.savedMessage, () =>
      this.api.caseworkPut(`transition-plans/${v.id}/sections/${page.section}`, { answers }, v.version),
    );
  }

  protected openSend(id: string): void {
    this.pickVersion(id);
    this.supervisorId = this.supervisors()[0]?.id ?? '';
    this.sending.set(true);
  }

  protected send(): Promise<void> {
    const v = this.selected();
    if (!v || !this.supervisorId) return Promise.resolve();
    return this.run('YTP submitted successfully', async () => {
      await this.api.casework(`transition-plans/${v.id}/transitions/submit`, {
        supervisorId: this.supervisorId,
      });
      this.sending.set(false);
    });
  }

  protected askApprove(): void {
    this.confirmApprove().open();
  }

  protected decide(decision: 'approve' | 'return'): Promise<void> {
    const v = this.selected();
    if (!v?.approval) return Promise.resolve();
    const done = decision === 'approve' ? 'YTP approved successfully' : 'YTP returned to the worker';
    return this.run(done, async () => {
      await this.api.decideApproval(v.approval!, decision, this.verdictNote.trim() || undefined);
      this.verdictNote = '';
    });
  }

  protected askCopy(v: TransitionPlanVersion): void {
    this.copyFrom.set(v);
    this.copyDialog().nativeElement.showModal();
  }

  protected closeCopy(): void {
    this.copyDialog().nativeElement.close();
  }

  protected copy(): Promise<void> {
    const from = this.copyFrom();
    this.closeCopy();
    if (!from) return Promise.resolve();
    return this.run('YTP copied successfully', async () => {
      const created = await this.api.casework<{ id: string }>(`transition-plans/${from.id}/copy`);
      this.versionId.set(created.id);
    });
  }

  protected async documentsChanged(done: string): Promise<void> {
    await this.load();
    this.message.set(done);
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
