import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  type OnInit,
  signal,
  viewChild,
} from '@angular/core';
import {
  AlertComponent,
  DashboardGridComponent,
  IconComponent,
  KpiRowComponent,
  KpiTilesComponent,
  PageHeaderComponent,
  shortDate,
  tileRows,
  type KpiTile,
} from '@ccwis/design/angular';
import { rateFigures } from './finance-list-glance';
import { tileSlices } from './finance-look';
import { rateTiles } from './finance-list-tiles';
import { ListRailComponent } from './list-rail.component';

import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { money } from './finance-page.component';

interface BoardRate {
  id: string;
  rateType: string | null;
  structure: string | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  minAge: number | null;
  maxAge: number | null;
  monthlyRateCents: number | null;
  dailyRateCents: number;
  clothingAllowanceCents: number | null;
  stipendCents: number | null;
  differentialCents: number | null;
  status: 'active' | 'expired' | 'future';
}
const STATUS = { active: 'Active', expired: 'Expired', future: 'Not yet in effect' } as const;

/**
 * Increment 187 (FD 14 image 23 "Finance Foster Care Rate"; FIN-PAY-15, FIN-PAY-16): the board rate
 * rows (rate type, placement structure, effective start and end, minimum and maximum age, status)
 * and the View Foster Care Rate window with the monthly rate, per diem, clothing allowance, stipend
 * and differential. The rates are configuration (`finance.board-rate`), changed by change package.
 */
@Component({
  selector: 'ccwis-board-rates',
  imports: [
    IconComponent,
    AlertComponent,
    DashboardGridComponent,
    KpiRowComponent,
    KpiTilesComponent,
    ListRailComponent,
    PageHeaderComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="Foster care rates"
      subtitle="The board rates in the configuration, by placement structure, age and effective dates."
      [crumbs]="[
        { label: 'Workspace', link: '/app/home' },
        { label: 'Payments', link: '/app/finance' },
        { label: 'Foster care rates' },
      ]"
      art="documents"
    />
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference">
        <p>{{ p.message }}</p>
      </ds-alert>
    }
    <!-- Increment 259 (look kit): figures, rate type tiles and the rate grid; the rail on the right. -->
    <ds-dashboard-grid railLabel="Rates at a glance">
      <!-- Increment 196/199: figures counted from the rows below, once the list has loaded. -->
      @if (listed()) {
        <ds-kpi-row kpis fit label="Foster care rates at a glance" [tiles]="figures()" />
      }
      <section class="ds-card ds-banded" aria-labelledby="br-list-h">
        <header><h2 id="br-list-h">Rate rows</h2></header>
        <div class="ds-card-body">
          @if (listed()) {
            <ds-kpi-tiles
              compact
              label="Rate rows by rate type"
              [tiles]="typeTiles()"
              [rows]="rates()"
              [(chosen)]="type"
            />
          }
          <div class="table-wrap" tabindex="0" role="region" aria-label="Foster care rates">
            <table class="grid">
              <caption>
                Foster care rates
              </caption>
              <thead>
                <tr>
                  <th scope="col">Rate type</th>
                  <th scope="col">Placement structure / service</th>
                  <th scope="col">Effective start date</th>
                  <th scope="col">Effective end date</th>
                  <th scope="col" class="num">Minimum age</th>
                  <th scope="col" class="num">Maximum age</th>
                  <th scope="col">Status</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                @for (r of shown(); track r.id) {
                  <tr>
                    <td>{{ codes.label('board-rate-type', r.rateType ?? '') }}</td>
                    <td>{{ codes.label('placement-setting', r.structure ?? '') }}</td>
                    <td class="nowrap">{{ r.effectiveFrom ? date(r.effectiveFrom) : '' }}</td>
                    <td class="nowrap">{{ r.effectiveTo ? date(r.effectiveTo) : '' }}</td>
                    <td class="num">{{ r.minAge }}</td>
                    <td class="num">{{ r.maxAge }}</td>
                    <td>
                      <span [class]="'ds-pill tone-' + statusTone[r.status]">{{ status[r.status] }}</span>
                    </td>
                    <td>
                      <button type="button" class="ds-btn small" (click)="view(r)">
                        View<span class="sr-only"> the rate {{ r.id }}</span>
                      </button>
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="8">No board rate configured.</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      </section>
      <ccwis-list-rail
        rail
        [ready]="listed()"
        donutHeading="Rates by status"
        unit="Rate rows"
        [slices]="slices()"
        [showRecent]="false"
      />
    </ds-dashboard-grid>
    <dialog #dialog aria-labelledby="br-h">
      @if (chosen(); as r) {
        <h2 id="br-h">View foster care rate</h2>
        <div class="ds-detail-groups">
          <section class="ds-detail-group">
            <h3><ds-icon name="label" [size]="20" />Rate</h3>
            <dl class="ds-dl">
              <dt>Rate type</dt>
              <dd>{{ codes.label('board-rate-type', r.rateType ?? '') }}</dd>
              <dt>Placement structure / service</dt>
              <dd>{{ codes.label('placement-setting', r.structure ?? '') }}</dd>
            </dl>
          </section>
          <section class="ds-detail-group">
            <h3><ds-icon name="event" [size]="20" />Dates and ages</h3>
            <dl class="ds-dl">
              <dt>Effective start date</dt>
              <dd>{{ r.effectiveFrom ? date(r.effectiveFrom) : '' }}</dd>
              <dt>Effective end date</dt>
              <dd>{{ r.effectiveTo ? date(r.effectiveTo) : 'None' }}</dd>
              <dt>Minimum age</dt>
              <dd>{{ r.minAge }}</dd>
              <dt>Maximum age</dt>
              <dd>{{ r.maxAge }}</dd>
            </dl>
          </section>
          <section class="ds-detail-group">
            <h3><ds-icon name="attach_money" [size]="20" />Amounts</h3>
            <dl class="ds-dl">
              <dt>Monthly rate</dt>
              <dd>{{ cents(r.monthlyRateCents) }}</dd>
              <dt>Per diem rate</dt>
              <dd>{{ money(r.dailyRateCents) }}</dd>
              <dt>Maximum clothing allowance</dt>
              <dd>{{ cents(r.clothingAllowanceCents) }}</dd>
              <dt>Monthly stipend rate</dt>
              <dd>{{ cents(r.stipendCents) }}</dd>
              <dt>Monthly differential rate</dt>
              <dd>{{ cents(r.differentialCents) }}</dd>
            </dl>
          </section>
        </div>
        <button type="button" class="ds-btn" (click)="close()">Close</button>
      }
    </dialog>
  `,
  styleUrl: './finance.css',
  styles: `
    dialog {
      border: 1px solid var(--line);
      border-radius: var(--radius-card);
      background: var(--surface);
      color: var(--text);
      padding: var(--space-5);
      width: min(36rem, calc(100vw - 2rem));
      box-shadow: var(--elev-card);
    }
    dialog .ds-dl {
      margin: 0 0 var(--space-4);
      padding: var(--space-3) 0;
      border-top: 1px solid var(--line-soft);
      border-bottom: 1px solid var(--line-soft);
      font-variant-numeric: tabular-nums;
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      margin-top: 0;
      font-size: 1.25rem;
    }
  `,
})
export class BoardRatesComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly rates = signal<BoardRate[]>([]);
  protected readonly chosen = signal<BoardRate | null>(null);
  /** Increment 199: the list loaded, so its figures are real (not zeros after a failure). */
  protected readonly listed = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  /** Increment 196: the KPI strip over the list. */
  protected readonly figures = computed(() => rateFigures(this.rates()));
  protected readonly status = STATUS;
  protected readonly statusTone = { active: 'success', expired: 'neutral', future: 'info' } as const;
  /** Increment 259 (look kit): rate type tiles (choosing one narrows the grid) and the status donut. */
  protected readonly typeTiles = computed((): KpiTile<BoardRate>[] =>
    this.codes.options('board-rate-type').map((o) => ({
      key: o.key,
      label: o.label,
      context: 'Rate type',
      match: (r: BoardRate) => r.rateType === o.key,
      tone: 'info',
      icon: 'attach_money',
    })),
  );
  protected readonly type = signal<string | null>(null);
  protected readonly shown = computed(() => tileRows(this.rates(), this.typeTiles(), this.type()));
  protected readonly slices = computed(() => tileSlices(this.rates(), rateTiles<BoardRate>()));
  protected readonly date = shortDate;
  protected readonly money = money;
  protected readonly cents = (c: number | null) => (c === null ? 'Not set' : money(c));

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load('board-rate-type', 'placement-setting');
      this.rates.set((await this.api.financeGet<{ rates: BoardRate[] }>('rates')).rates);
      this.listed.set(true);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected view(r: BoardRate): void {
    this.chosen.set(r);
    this.dialog().nativeElement.showModal();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }
}
