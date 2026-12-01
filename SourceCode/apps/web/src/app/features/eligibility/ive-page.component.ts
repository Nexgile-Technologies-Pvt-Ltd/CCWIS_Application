import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  type OnChanges,
  type OnInit,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import {
  AlertComponent,
  BadgeComponent,
  BreadcrumbComponent,
  type FormContext,
  FormRendererComponent,
  IconComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  shortDate,
  StatusChipComponent,
  DataGridComponent,
  type GridColumn,
  SectionMenuComponent,
} from '@ccwis/design/angular';
import { IVE_SECTIONS } from '../../shared/page-menus';
import { CcwisApi, type IveView } from '../../core/api/ccwis-api';
import type { IveComponent } from '../../core/api/eligibility-types';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { IveHouseholdComponent } from './ive-household.component';
import { type IveSigned, IveSignComponent } from './ive-sign.component';
import { IveStepsComponent } from './ive-steps.component';
import { IveRecordsComponent } from './ive-records.component';
import { UiSettings } from '../../core/ui-settings.service';
import { GlanceRailComponent } from '../../shared/glance-rail.component';
import { iveAlerts, iveFigures, ivePeople } from './ive-glance';

const RESULT: Record<string, { label: string; tone: 'success' | 'error' | 'warning' }> = {
  pass: { label: 'Criteria passed', tone: 'success' },
  fail: { label: 'Criteria failed', tone: 'error' },
  missing: { label: 'Missing information', tone: 'warning' },
};

/** Code tables of a form's fields and grid columns (increment 170: the worksheet grids). */
function tablesOf(f: FormDefinition): string[] {
  const fields = f.sections.flatMap((s) => s.fields).flatMap((x) => [x, ...(x.columns ?? [])]);
  return [...new Set(fields.map((x) => x.codeTable).filter((t): t is string => Boolean(t)))];
}

/**
 * A Title IV-E foster care determination (FD 11; increment 13; CJAMS structure from increment 170):
 * the review periods, the facts inherited per worksheet step, the eligibility details with the
 * component status and rule messages, the worksheet, sending with a signature, and the IV-E
 * supervisor's signed review.
 */
@Component({
  selector: 'ccwis-ive-page',
  imports: [
    FormsModule,
    RouterLink,
    AlertComponent,
    FormRendererComponent,
    IconComponent,
    RecordHeaderComponent,
    StatusChipComponent,
    BadgeComponent,
    BreadcrumbComponent,
    DataGridComponent,
    IveHouseholdComponent,
    IveSignComponent,
    IveStepsComponent,
    IveRecordsComponent,
    ...[RecordLayoutComponent, SectionMenuComponent, GlanceRailComponent],
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ive-page.component.html',
  styleUrl: './ive-page.component.css',
})
export class IvePageComponent implements OnInit, OnChanges {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly id = input.required<string>();

  protected readonly d = signal<IveView | null>(null);
  protected readonly form = signal<FormDefinition | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly specialists = signal<{ id: string; displayName: string }[]>([]);
  protected readonly date = shortDate;
  protected readonly ui = inject(UiSettings);
  /** Increment 196: the right rail, from the view already loaded. */
  protected readonly figures = iveFigures;
  protected readonly alerts = iveAlerts;
  protected readonly people = ivePeople;
  /**
   * Increment 191 (IVE-FC-79): the 18–21 condition is asked only when the youth is 18 by the end of
   * the period (not when under 18 for the whole period). Unknown birth date: asked.
   */
  protected readonly eighteenBy = (birthDate: string | null | undefined, on: string | null) =>
    !birthDate || !on || `${Number(birthDate.slice(0, 4)) + 18}${birthDate.slice(4)}` <= on;
  protected readonly result = (r: string) => RESULT[r] ?? { label: r, tone: 'warning' as const };
  protected assignTo = '';
  protected narrative = '';
  protected vpaSignedOn = '';
  protected extensionCondition = '';
  private started = false;

  /** Increment 188 (IVE-FC-10, FD 11 img44): the CJAMS tabs, as links to the page's sections. */
  protected readonly sections = IVE_SECTIONS;
  /** Increment 259 (look kit): Print in the header card prints the page. */
  protected printPage(): void {
    window.print();
  }
  protected jump(id: string): void {
    const el = document.getElementById(id);
    el?.scrollIntoView({ block: 'start' });
    el?.setAttribute('tabindex', '-1');
    el?.focus();
  }
  /** Increment 188 (IVE-FC-33): the first claimable month and how many months before it are not. */
  protected lateMonths(d: IveView): { from: string; count: number } | null {
    const months = d.claimMonths ?? [];
    const count = months.filter((m) => !m.claimable).length;
    const from = months.find((m) => m.claimable)?.month;
    return count && from ? { from, count } : null;
  }
  protected month(m: string): string {
    const [y, mo] = m.split('-');
    return `${mo}/${y}`;
  }

  /** Increment 82: the components on the shared grid; increment 170: with their rule messages. */
  protected readonly componentResult = (c: IveComponent) => this.result(c.result).label;
  protected readonly componentColumns: GridColumn<IveComponent>[] = [
    { key: 'component', label: 'Component', value: (c) => c.label },
    { key: 'result', label: 'Status', value: (c) => this.result(c.result).label },
    {
      key: 'why',
      label: 'Messages',
      value: (c) => (c.messages?.length ? c.messages.map((m) => m.reason).join(' · ') : c.reason),
    },
  ];
  async ngOnInit(): Promise<void> {
    this.started = true;
    await Promise.all([
      this.load(),
      this.codes.load(
        'ive-outcome',
        'removal-manner',
        'placement-setting',
        'living-arrangement-type',
        'order-type',
        'hearing-type',
        'ive-extension-condition',
        'relationship-type',
        'permanency-goal',
        'yes-no-unknown',
      ),
    ]);
    await this.loadForm();
    if (this.d()?.canAssign)
      this.specialists.set(await this.api.users('eligibility.ive.use').catch(() => []));
  }

  /** Another period of the episode opened from the review period grid. */
  async ngOnChanges(): Promise<void> {
    if (!this.started) return;
    this.narrative = '';
    await this.load();
    await this.loadForm();
  }

  private async loadForm(): Promise<void> {
    const f = (await this.api.form(this.d()?.formKey ?? 'ive.worksheet')).definition;
    await this.codes.load(...tablesOf(f));
    this.form.set(f);
  }

  protected async load(): Promise<void> {
    try {
      const d = await this.api.ive(this.id());
      this.d.set(d);
      this.narrative ||= d.narrative ?? '';
      this.vpaSignedOn = d.vpaSignedOn ?? '';
      this.extensionCondition = d.extensionCondition ?? '';
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  /** Code table options, and the case's people for the worksheet's pickers (increment 170). */
  protected options(): Record<string, { key: string; label: string }[]> {
    return {
      ...Object.fromEntries(
        tablesOf(this.form() ?? { key: '', version: 0, sections: [] }).map((t) => [t, this.codes.options(t)]),
      ),
      ...(this.d()?.inherited?.people ?? {}),
    };
  }

  /** Increment 183 (FD 11 img47): the household people's recorded address fills the relative's address. */
  protected worksheetContext(): FormContext {
    const people = this.d()?.inherited?.people?.['ive.household'] ?? [];
    return {
      attributes: Object.fromEntries(
        people.filter((p) => p.address).map((p) => [p.key, { address: p.address as string }]),
      ),
    };
  }

  protected assign = () =>
    this.run(
      () => this.api.ivePost(`${this.id()}/transitions/assign`, { specialistId: this.assignTo }),
      'Specialist assigned.',
    );
  protected saveWorksheet = (answers: FormResponse) =>
    this.run(
      () => this.api.ivePut(`${this.id()}/worksheet`, { answers }, this.d()?.version ?? 0),
      'Worksheet saved. Determine eligibility again.',
    );
  protected saveFacts = () =>
    this.run(
      () =>
        this.api.ivePut(
          `${this.id()}/facts`,
          { vpaSignedOn: this.vpaSignedOn || null, extensionCondition: this.extensionCondition || null },
          this.d()?.version ?? 0,
        ),
      'Saved. Determine eligibility again.',
    );
  /** Increment 160: the household editor saved; the determination must run again. */
  protected householdSaved = async (message: string) => {
    await this.load();
    this.notice.set(message);
  };
  protected determine = () =>
    this.run(() => this.api.ivePost(`${this.id()}/determine`), 'Determination complete.');
  protected syncPeriods = () =>
    this.run(() => this.api.ivePost(`${this.id()}/periods`), 'Review periods are up to date.');
  protected submit = (s: IveSigned) =>
    this.run(
      () =>
        this.api.ivePost(`${this.id()}/transitions/submit`, {
          narrative: s.narrative,
          ...(s.signature ? { signature: s.signature } : {}),
          ...(s.signedOn ? { signedOn: s.signedOn } : {}),
        }),
      'Determination sent to the IV-E supervisor.',
    );
  protected review = (s: IveSigned) =>
    this.run(
      () =>
        this.api.ivePost(`${this.id()}/review`, {
          decision: s.decision ?? 'approve',
          ...(s.comments ? { comments: s.comments } : {}),
          ...(s.signature ? { signature: s.signature } : {}),
          ...(s.signedOn ? { signedOn: s.signedOn } : {}),
        }),
      s.decision === 'reject'
        ? 'Determination rejected and returned to the specialist.'
        : 'Determination is APPROVED.',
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
