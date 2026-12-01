import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import {
  AlertComponent,
  BadgeComponent,
  BreadcrumbComponent,
  DataGridComponent,
  FormRendererComponent,
  IconComponent,
  SectionMenuComponent,
  type GridColumn,
  RecordHeaderComponent,
  RecordLayoutComponent,
  shortDate,
  StatusChipComponent,
} from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { AssistanceView } from '../../core/api/assistance-types';
import type { IveComponent } from '../../core/api/eligibility-types';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { AssistanceDetailsComponent } from './assistance-details.component';
import { type IveSigned, IveSignComponent } from './ive-sign.component';
import { GlanceRailComponent } from '../../shared/glance-rail.component';
import { jumpTo } from '../../shared/section-jump';
import { UiSettings } from '../../core/ui-settings.service';
import { assistanceMenu } from './assistance-menu';
import { iveAlerts, iveFigures, ivePeople } from './ive-glance';

const RESULT: Record<string, string> = {
  pass: 'Criteria passed',
  fail: 'Criteria failed',
  missing: 'Missing information',
};
const TITLE: Record<string, string> = {
  aca: 'Applicable child assessment',
  'adoption-initial': 'Title IV-E adoption eligibility',
  'guardianship-initial': 'Title IV-E guardianship assistance eligibility',
};
const tablesOf = (f: FormDefinition) => [
  ...new Set(f.sections.flatMap((s) => s.fields).flatMap((x) => (x.codeTable ? [x.codeTable] : []))),
];

/**
 * A IV-E adoption or guardianship assistance determination (increment 171; FD 12, FD 13): the case
 * worker's Applicable Child Assessment, the worksheet (inherited values pre-filled, editable), the
 * component status with rule messages, the signed send and the IV-E supervisor's signed review.
 */
@Component({
  selector: 'ccwis-assistance-page',
  imports: [
    FormsModule,
    AlertComponent,
    DataGridComponent,
    FormRendererComponent,
    RecordHeaderComponent,
    StatusChipComponent,
    BadgeComponent,
    BreadcrumbComponent,
    IconComponent,
    SectionMenuComponent,
    IveSignComponent,
    AssistanceDetailsComponent,
    RecordLayoutComponent,
    GlanceRailComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './ive-page.component.css',
  templateUrl: './assistance-page.component.html',
})
export class AssistancePageComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly id = input.required<string>();
  protected readonly d = signal<AssistanceView | null>(null);
  protected readonly form = signal<FormDefinition | null>(null);
  protected readonly acaForm = signal<FormDefinition | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly specialists = signal<{ id: string; displayName: string }[]>([]);
  protected readonly date = shortDate;
  protected assignTo = '';
  /** Increment 196: the right rail, from the view already loaded. */
  protected readonly figures = iveFigures;
  protected readonly alerts = iveAlerts;
  protected readonly people = ivePeople;
  protected readonly jump = jumpTo;
  /** Increment 259 (look kit): the section menu (the user's page-menu setting) and Print. */
  protected readonly ui = inject(UiSettings);
  protected menu(d: AssistanceView) {
    return assistanceMenu(d, { acaForm: !!this.acaForm(), worksheet: !!this.form() });
  }
  protected printPage(): void {
    window.print();
  }
  protected readonly title = computed(() => {
    const d = this.d();
    if (!d) return '';
    if (d.kind === 'redetermination')
      return `IV-E ${d.program} assistance 18–21 redetermination ${d.periodNo}`;
    return TITLE[d.kind === 'aca' ? 'aca' : `${d.program}-initial`] ?? 'IV-E assistance';
  });
  /** The worksheet starts from the inherited values (FD 12 "Editable"). */
  protected readonly initial = computed<FormResponse>(() => ({
    ...((this.d()?.inherited ?? {}) as FormResponse),
    ...(this.d()?.worksheet ?? {}),
  }));
  protected readonly componentResult = (c: IveComponent) => RESULT[c.result] ?? c.result;
  protected readonly componentColumns: GridColumn<IveComponent>[] = [
    { key: 'component', label: 'Component', value: (c) => c.label },
    { key: 'result', label: 'Status', value: (c) => RESULT[c.result] ?? c.result },
    {
      key: 'why',
      label: 'Messages',
      value: (c) => (c.messages ?? []).map((m) => m.reason).join(' · ') || c.reason,
    },
  ];

  async ngOnInit(): Promise<void> {
    await this.codes.load('ive-outcome', 'ive-aca-status');
    await this.load();
    const d = this.d();
    if (!d) return;
    const f = (await this.api.form(d.formKey)).definition;
    const aca = d.aca ? (await this.api.form('ive.aca')).definition : null;
    await this.codes.load(...tablesOf(f), ...(aca ? tablesOf(aca) : []));
    this.form.set(f);
    this.acaForm.set(aca);
    if (d.canAssign) this.specialists.set(await this.api.users('eligibility.ive.use').catch(() => []));
  }

  protected options(f: FormDefinition | null): Record<string, { key: string; label: string }[]> {
    return f ? Object.fromEntries(tablesOf(f).map((t) => [t, this.codes.options(t)])) : {};
  }

  protected outcomeLabel(d: AssistanceView): string {
    if (!d.outcome) return 'Pending';
    return this.codes.label(d.kind === 'aca' ? 'ive-aca-status' : 'ive-outcome', d.outcome);
  }

  private async load(): Promise<void> {
    try {
      this.d.set(await this.api.assistance(this.id()));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected assign = () =>
    this.run(
      () => this.api.assistancePost(`/${this.id()}/transitions/assign`, { specialistId: this.assignTo }),
      'Specialist assigned.',
    );
  protected save = (answers: FormResponse) =>
    this.run(
      () => this.api.assistancePut(`/${this.id()}/worksheet`, { answers }, this.d()?.version ?? 0),
      'Saved. Determine eligibility again.',
    );
  protected determine = () =>
    this.run(() => this.api.assistancePost(`/${this.id()}/determine`), 'Determination complete.');
  protected submit = (s: IveSigned) =>
    this.run(
      () =>
        this.api.assistancePost(`/${this.id()}/transitions/submit`, {
          narrative: s.narrative,
          ...(s.signature ? { signature: s.signature } : {}),
          ...(s.signedOn ? { signedOn: s.signedOn } : {}),
        }),
      'Sent to the IV-E supervisor.',
    );
  protected review = (s: IveSigned) =>
    this.run(
      () =>
        this.api.assistancePost(`/${this.id()}/review`, {
          decision: s.decision ?? 'approve',
          ...(s.comments ? { comments: s.comments } : {}),
          ...(s.signature ? { signature: s.signature } : {}),
          ...(s.signedOn ? { signedOn: s.signedOn } : {}),
        }),
      s.decision === 'reject' ? 'Rejected and returned to the specialist.' : 'Determination is APPROVED.',
    );

  private async run(work: () => Promise<unknown>, message: string): Promise<void> {
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      await work();
      await this.load();
      this.notice.set(message);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
