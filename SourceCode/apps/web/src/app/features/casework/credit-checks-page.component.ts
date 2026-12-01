import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  AlertComponent,
  DashboardGridComponent,
  KpiRowComponent,
  type KpiRowTile,
  PageHeaderComponent,
  shortDate,
  StatusChipComponent,
  KpiTilesComponent,
  statusTiles,
  tileRows,
} from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels, statusOf } from '../../shared/labels';
import { CREDIT_STATUS, type CreditCheckView, OUTCOME } from './credit-section.component';
import { alertWhen, count, jumpTo, recentOf, tileSlices } from '../finance/finance-look';
import { ListRailComponent } from '../finance/list-rail.component';

/**
 * Youth credit checks for the state batch administrator (Minnesota RFP flow
 * `mn-wf-youth-credit-report`, FR4.178–FR4.207; increment 51): find the eligible youth, send the
 * validated checks in a batch, record each bureau's result and send failed ones again.
 */
@Component({
  selector: 'ccwis-credit-checks-page',
  imports: [
    FormsModule,
    AlertComponent,
    DashboardGridComponent,
    KpiRowComponent,
    ListRailComponent,
    PageHeaderComponent,
    StatusChipComponent,
    KpiTilesComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './credit-checks-page.component.html',
  styleUrls: ['../finance/finance.css', './credit-checks-page.component.css'],
})
export class CreditChecksPageComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  protected readonly checks = signal<CreditCheckView[]>([]);
  /** Increment 83: KPI tiles by status; choosing one narrows the list below. */
  protected readonly tiles = statusTiles<CreditCheckView>(CREDIT_STATUS, {
    blocked: 'error',
    received: 'warning',
    reviewed: 'success',
  });
  protected readonly chosen = signal<string | null>(null);
  protected readonly shownChecks = computed(() => tileRows(this.checks(), this.tiles, this.chosen()));
  /** Increment 259 (look kit): the list loaded, so its figures are real (a failure is not zero). */
  protected readonly listed = signal(false);
  protected readonly figures = computed((): KpiRowTile[] => {
    const c = this.checks();
    const with_ = (o: string) => c.filter((x) => x.results.some((r) => r.outcome === o)).length;
    return [
      { key: 'all', label: 'Youth checks', value: c.length, tone: 'neutral', icon: 'people' },
      {
        key: 'record',
        label: 'With a credit record',
        value: with_('record'),
        tone: 'warning',
        icon: 'report',
      },
      {
        key: 'failed',
        label: 'Bureau requests failed',
        value: with_('failed'),
        tone: 'danger',
        icon: 'error',
      },
    ];
  });
  protected readonly slices = computed(() => tileSlices(this.checks(), this.tiles));
  protected readonly alerts = computed(() => {
    const n = (s: string) => this.checks().filter((c) => c.status === s).length;
    return [
      ...alertWhen(
        n('blocked'),
        'blocked',
        'Identity to verify',
        (k) => `${count(k, 'youth', 'youth')} wait for the family worker.`,
      ),
      ...alertWhen(
        n('received'),
        'received',
        'Reports to review with the youth',
        (k) => `${count(k, 'check')} with every bureau's report in.`,
      ),
    ];
  });
  protected readonly recent = computed(() =>
    recentOf(this.checks(), {
      key: (c) => c.id,
      title: (c) => c.youthName,
      at: (c) => c.submittedOn,
      detail: (c) => `${this.label(c.status)} · sent ${shortDate(c.submittedOn ?? '')}`,
    }),
  );
  private readonly doc = inject(DOCUMENT);
  /** A rail alert shows those checks and moves to the first. */
  protected jump(status: string): void {
    this.chosen.set(status);
    const c = this.checks().find((x) => x.status === status);
    if (c) setTimeout(() => jumpTo(this.doc, 'ccl-' + c.id));
  }
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly statusOf = statusOf;
  protected readonly label = (s: string) => CREDIT_STATUS[s] ?? s;
  protected readonly outcome = (o: string) => OUTCOME[o] ?? o;
  protected readonly ready = computed(() => this.checks().filter((c) => c.status === 'validated').length);
  protected readonly blocked = computed(() => this.checks().filter((c) => c.status === 'blocked').length);
  protected results: Record<string, { bureau: string; outcome: string; note: string }> = {};

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load('credit-bureau');
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.checks.set(await this.api.caseworkGet<CreditCheckView[]>('credit-checks'));
      this.listed.set(true);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected resultFor(id: string) {
    return (this.results[id] ??= { bureau: '', outcome: '', note: '' });
  }

  protected failed(c: CreditCheckView): boolean {
    return c.results.some((r) => r.outcome === 'failed');
  }

  protected identify = () =>
    this.run(async () => {
      const r = await this.api.casework<{ ready: number; blocked: number }>('credit-checks/identify', {});
      return `${r.ready + r.blocked} youth found eligible: ${r.ready} ready, ${r.blocked} with identity to verify.`;
    });

  protected batch = () =>
    this.run(async () => {
      const r = await this.api.casework<{ count: number }>('credit-checks/batch', {});
      return `Batch of ${r.count} sent to the three credit bureaus.`;
    });

  protected record = (c: CreditCheckView) =>
    this.run(async () => {
      const f = this.resultFor(c.id);
      await this.api.casework(`credit-checks/${c.id}/results`, {
        bureau: f.bureau,
        outcome: f.outcome,
        ...(f.note.trim() ? { note: f.note } : {}),
      });
      delete this.results[c.id];
      return 'Result recorded.';
    });

  protected resubmit = (c: CreditCheckView) =>
    this.run(async () => {
      await this.api.casework(`credit-checks/${c.id}/resubmit`, {});
      return 'The check goes in the next batch.';
    });

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.notice.set('');
    this.busy.set(true);
    try {
      this.notice.set(await work());
      await this.load();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
