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
import {
  AlertComponent,
  BreadcrumbComponent,
  ConfirmDialogComponent,
  DataGridComponent,
  DonutCardComponent,
  type DonutSlice,
  type GridColumn,
  IconComponent,
  type MetaItem,
  type PriorityAlert,
  PriorityAlertsComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  SectionMenuComponent,
  type SectionMenuItem,
  StatusChipComponent,
  LoaderComponent,
  SectionCardComponent,
} from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../../core/api/api';
import { UiSettings } from '../../../core/ui-settings.service';
import { byStatus } from '../../../shared/list-figures';
import { jumpTo } from '../../../shared/section-jump';
import { UsefulLinksComponent } from '../../../shared/useful-links.component';
import {
  ACTION_LABELS,
  type ChangePackage,
  ChangePackagesApi,
  CONFIG_TYPES,
  type ConfigurationVersion,
  STATUS,
} from './change-packages.api';

/**
 * Detail (360) page of a change package: what is in it, where it is in the governance path, and the
 * actions available to this user now ("What can I do? What should I do next?", §5a Usability).
 * Increment 260 (look kit): the record header card with a fact strip and Print, the numbered
 * section menu, banded sections and the rail (what needs doing, items by type, useful links).
 */
@Component({
  selector: 'ccwis-change-package-detail',
  imports: [
    BreadcrumbComponent,
    DonutCardComponent,
    IconComponent,
    PriorityAlertsComponent,
    RecordHeaderComponent,
    RecordLayoutComponent,
    SectionMenuComponent,
    UsefulLinksComponent,
    StatusChipComponent,
    DataGridComponent,
    AlertComponent,
    ConfirmDialogComponent,
    FormsModule,
    LoaderComponent,
    SectionCardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './change-package-detail.component.html',
  styleUrl: './change-package-detail.component.css',
})
export class ChangePackageDetailComponent implements OnInit {
  /** Route parameter (`withComponentInputBinding`). */
  readonly id = input.required<string>();
  private readonly api = inject(ChangePackagesApi);
  protected readonly pkg = signal<ChangePackage | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal<string>('');
  protected readonly pending = signal<string>('');
  protected readonly status = computed(() => (this.pkg() ? STATUS[this.pkg()!.status] : null));
  protected readonly editable = computed(() => this.pkg()?.availableActions.includes('submit') ?? false);
  protected readonly labels = ACTION_LABELS;
  protected readonly ui = inject(UiSettings);
  protected readonly jump = jumpTo;
  /** Increment 260: the header's fact strip, from the package loaded. */
  protected readonly facts = computed<MetaItem[]>(() => {
    const p = this.pkg();
    if (!p) return [];
    const live = p.versions
      .map((v) => v.effectiveFrom)
      .filter((d): d is string => !!d)
      .sort();
    return [
      { label: 'Status', value: STATUS[p.status].label },
      { label: 'Items', value: String(p.versions.length) },
      { label: 'Kinds of item', value: String(new Set(p.versions.map((v) => v.type)).size) },
      { label: 'Effective from', value: live[0] ?? '—' },
    ];
  });
  /** Increment 260: the numbered section menu. */
  protected readonly sections = computed<SectionMenuItem[]>(() => [
    { id: 'cp-items', label: 'Package contents', icon: 'list' },
    ...(this.editable() ? [{ id: 'cp-add', label: 'Add an item', icon: 'add' } as const] : []),
  ]);
  /** Increment 260: what this package needs next, from its status and the actions offered. */
  protected readonly alerts = computed<PriorityAlert[]>(() => {
    const p = this.pkg();
    if (!p) return [];
    const can = (a: string) => p.availableActions.includes(a);
    if (p.status === 'submitted')
      return [
        can('approve')
          ? { key: 'cp-items', title: 'Your decision is needed', detail: 'Review every item, then decide.' }
          : {
              key: 'cp-items',
              title: 'Waiting for a second administrator',
              detail: 'You cannot decide a package you submitted.',
            },
      ];
    if (p.status === 'returned')
      return [
        {
          key: 'cp-items',
          title: 'Returned to the author',
          detail: 'Change the package and submit it again.',
        },
      ];
    if (p.status === 'approved' && can('promote'))
      return [
        { key: 'cp-items', title: 'Not live yet', detail: 'Make the package live to apply its items.' },
      ];
    return [];
  });
  /** Increment 260: the items by type, for the donut. */
  protected readonly itemSlices = computed<DonutSlice[]>(() =>
    byStatus(this.pkg()?.versions ?? [], (v) => v.type).map((s) => ({ ...s, tone: 'info' as const })),
  );
  protected print(): void {
    window.print();
  }
  protected readonly types = CONFIG_TYPES;
  private readonly confirmDialog = viewChild.required(ConfirmDialogComponent);
  protected note = '';
  protected draft = { type: 'code-table', key: '', payload: '' };

  protected readonly columns: GridColumn<ConfigurationVersion>[] = [
    { key: 'type', label: 'Type', value: (v) => v.type, sortable: true },
    { key: 'key', label: 'Key', value: (v) => v.key, sortable: true },
    { key: 'version', label: 'Version', align: 'end', value: (v) => String(v.versionNo) },
    { key: 'status', label: 'Status', value: (v) => v.status },
    { key: 'effective', label: 'Effective from', value: (v) => v.effectiveFrom ?? '—' },
  ];

  async ngOnInit(): Promise<void> {
    await this.run(async () => this.pkg.set(await this.api.get(this.id())));
  }

  protected ask(action: string): void {
    this.pending.set(action);
    this.note = '';
    this.confirmDialog().open();
  }

  protected async confirmed(): Promise<void> {
    const pkg = this.pkg();
    const action = this.pending();
    if (!pkg || !action) return;
    await this.run(async () => {
      this.pkg.set(await this.api.transition(pkg, action, this.note || undefined));
      this.notice.set(`${this.labels[action] ?? action}: done. Status is now "${this.status()?.label}".`);
    });
  }

  protected async addVersion(): Promise<void> {
    const pkg = this.pkg();
    if (!pkg) return;
    let payload: unknown;
    try {
      payload = JSON.parse(this.draft.payload);
    } catch {
      this.problem.set({
        status: 422,
        message: 'The definition is not valid JSON.',
        details: [],
        reference: '',
      });
      return;
    }
    await this.run(async () => {
      this.pkg.set(await this.api.addVersion(pkg.id, this.draft.type, this.draft.key, payload));
      this.notice.set(`Added ${this.draft.type} "${this.draft.key}".`);
      this.draft = { type: this.draft.type, key: '', payload: '' };
    });
  }

  private async run(work: () => Promise<void>): Promise<void> {
    this.problem.set(null);
    this.notice.set('');
    try {
      await work();
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }
}
