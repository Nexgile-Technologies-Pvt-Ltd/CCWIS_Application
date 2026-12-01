import { ChangeDetectionStrategy, Component, inject, type OnInit, signal } from '@angular/core';
import {
  AlertComponent,
  DataGridComponent,
  IconComponent,
  shortDate,
  type GridColumn,
  type GridState,
} from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import { money } from './finance-page.component';
import { type DecidablePurchase, PurchaseDecisionComponent } from './purchase-decision.component';

type Stage = 'funding' | 'payment';
interface Waiting {
  id: string;
  caseId: string;
  caseNumber: string;
  authorizationNumber: string | null;
  vendor: string;
  vendorNumber: string | null;
  service: string;
  amountCents: number;
  startOn: string | null;
  endOn: string | null;
  fiscalCategory: string | null;
  paymentMethod: string | null;
  justification: string | null;
  supervisorNote: string | null;
  requestedBy: string | null;
  assignedTo: string | null;
  assignedToName: string | null;
  statusLabel: string;
  fundingStatus: string;
  paymentStatus: string;
  canDecide: boolean;
}

const STAGES: [Stage, string, string][] = [
  ['funding', 'Funding approval', 'Funding approval redirect'],
  ['payment', 'Payment approval', 'Payment approval redirect'],
];

/**
 * Increment 238 (OOH-44): the finance staff's sub-tabs "Funding approval" and "Payment approval" —
 * purchase authorizations waiting at that level. "Funding approval redirect" / "Payment approval
 * redirect" opens the purchase request details with the decision: Send for payment approval (pick
 * a user) after the funding, Approve payment with the payment method (e.g. Check) at the end.
 */
@Component({
  selector: 'ccwis-purchase-approvals',
  imports: [IconComponent, AlertComponent, DataGridComponent, PurchaseDecisionComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- Increment 259 (look kit): the banded card, and the status as a pill. -->
    <section class="ds-card ds-banded" aria-labelledby="pa-appr-h">
      <header><h2 id="pa-appr-h">Purchase authorization approvals</h2></header>
      <div class="ds-card-body">
        <div role="tablist" aria-labelledby="pa-appr-h" class="tabs">
          @for (s of stages; track s[0]) {
            <button
              type="button"
              role="tab"
              class="ds-btn small"
              [id]="'pa-tab-' + s[0]"
              [attr.aria-selected]="stage() === s[0]"
              aria-controls="pa-appr-panel"
              (click)="choose(s[0])"
            >
              {{ s[1] }}
            </button>
          }
        </div>
        <div role="tabpanel" id="pa-appr-panel" [attr.aria-labelledby]="'pa-tab-' + stage()">
          <div aria-live="polite">
            @if (notice()) {
              <ds-alert type="success">{{ notice() }}</ds-alert>
            }
          </div>
          @if (problem(); as p) {
            <ds-alert type="error" heading="That did not work" [reference]="p.reference">
              <p>{{ p.message }}</p>
            </ds-alert>
          }
          <ds-data-grid
            [caption]="stageLabel() + ' waiting'"
            [columns]="columns"
            [rows]="rows()"
            [state]="state()"
            [searchable]="false"
            [filterable]="false"
            emptyMessage="Nothing is waiting here."
          />
          @if (open(); as o) {
            <article class="block" aria-labelledby="pa-detail-h">
              <h3 class="h3" id="pa-detail-h">Purchase request details · {{ o.authorizationNumber }}</h3>
              <div class="ds-detail-groups">
                <section class="ds-detail-group">
                  <h4><ds-icon name="shopping_basket" [size]="20" />Purchase</h4>
                  <dl class="ds-dl">
                    <dt>Case</dt>
                    <dd>{{ o.caseNumber }}</dd>
                    <dt>Service type</dt>
                    <dd>{{ o.service }}</dd>
                    <dt>Cost not to exceed</dt>
                    <dd>{{ money(o.amountCents) }}</dd>
                    <dt>Service dates</dt>
                    <dd>{{ date(o.startOn ?? '') }} to {{ date(o.endOn ?? '') }}</dd>
                    <dt>Fiscal category code</dt>
                    <dd>
                      {{ o.fiscalCategory ? codes.label('fiscal-category', o.fiscalCategory) : 'Not set' }}
                    </dd>
                  </dl>
                </section>
                <section class="ds-detail-group">
                  <h4><ds-icon name="store" [size]="20" />Vendor</h4>
                  <dl class="ds-dl">
                    <dt>Vendor Name</dt>
                    <dd>{{ o.vendor }}</dd>
                    <dt>Vendor #</dt>
                    <dd>{{ o.vendorNumber || 'Not recorded' }}</dd>
                  </dl>
                </section>
                <section class="ds-detail-group">
                  <h4><ds-icon name="verified" [size]="20" />Approvals</h4>
                  <dl class="ds-dl">
                    <dt>Funding Approval Status</dt>
                    <dd>{{ o.fundingStatus }}</dd>
                    <dt>Payment Approval Status</dt>
                    <dd>{{ o.paymentStatus }}</dd>
                  </dl>
                </section>
                <section class="ds-detail-group">
                  <h4><ds-icon name="comment" [size]="20" />Request</h4>
                  <dl class="ds-dl">
                    <dt>Requested by</dt>
                    <dd>{{ o.requestedBy ?? 'Unknown user' }}</dd>
                    @if (o.justification) {
                      <dt>Justification</dt>
                      <dd>{{ o.justification }}</dd>
                    }
                    @if (o.supervisorNote) {
                      <dt>Note to the case supervisor</dt>
                      <dd>{{ o.supervisorNote }}</dd>
                    }
                  </dl>
                </section>
              </div>
              @if (o.canDecide && target()) {
                @for (d of [target()!]; track d.id) {
                  <ccwis-purchase-decision [purchase]="d" (decided)="decided($event)" />
                }
              } @else {
                <p class="ds-muted">
                  This request was sent to {{ o.assignedToName ?? 'another finance user' }}, or you decided an
                  earlier level of it.
                </p>
              }
            </article>
          }
        </div>
      </div>
    </section>
  `,
  styles: `
    .tabs {
      display: flex;
      gap: 0.5rem;
      margin-bottom: 0.75rem;
    }
    .tabs [aria-selected='true'] {
      font-weight: 700;
      text-decoration: underline;
    }
  `,
})
export class PurchaseApprovalsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  protected readonly stages = STAGES;
  protected readonly stage = signal<Stage>('funding');
  protected readonly rows = signal<Waiting[]>([]);
  protected readonly state = signal<GridState>('loading');
  protected readonly open = signal<Waiting | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly money = money;
  protected readonly date = shortDate;
  protected readonly stageLabel = () => STAGES.find((s) => s[0] === this.stage())![1];
  protected readonly columns: GridColumn<Waiting>[] = [
    { key: 'id', label: 'Authorization ID', value: (w) => w.authorizationNumber ?? '' },
    { key: 'case', label: 'Case number', value: (w) => w.caseNumber },
    { key: 'vendor', label: 'Vendor', value: (w) => w.vendor },
    { key: 'service', label: 'Service type', value: (w) => w.service },
    {
      key: 'cost',
      label: 'Cost not to exceed',
      align: 'end',
      value: (w) => money(w.amountCents),
      sortValue: (w) => w.amountCents,
    },
    { key: 'to', label: 'Sent to', value: (w) => w.assignedToName ?? 'All fiscal supervisors' },
    // Every row here waits for a decision at this level (the words carry the meaning).
    { key: 'status', label: 'Status', value: (w) => w.statusLabel, pill: () => 'warning' },
    {
      key: 'open',
      label: 'Action',
      value: () => '',
      action: {
        label: () => STAGES.find((s) => s[0] === this.stage())![2],
        ariaLabel: (w) =>
          `${STAGES.find((s) => s[0] === this.stage())![2]} ${w.authorizationNumber ?? w.service}`,
        run: (w) => this.select(w),
      },
    },
  ];

  async ngOnInit(): Promise<void> {
    await this.codes.load('fiscal-category', 'pa-payment-method');
    await this.load();
  }

  protected readonly target = signal<DecidablePurchase | null>(null);

  /** The redirect step: the purchase request details, and the decision on its waiting level. */
  protected select(w: Waiting): void {
    this.open.set(w);
    this.target.set(this.decidable(w));
  }

  private decidable = (w: Waiting): DecidablePurchase => ({
    id: w.id,
    service: w.service,
    levels: [this.stage() === 'funding' ? 'fiscal' : 'payment'],
    approvedLevels: 0,
    fiscalCategory: w.fiscalCategory,
    paymentMethod: w.paymentMethod,
  });

  protected async choose(stage: Stage): Promise<void> {
    this.stage.set(stage);
    this.open.set(null);
    this.target.set(null);
    // Demo validation video 15 (B13): the other tab's rows must not stay clickable while this tab's
    // list loads (a row picked then could open whichever request moved into its place).
    this.rows.set([]);
    await this.load();
  }

  protected async decided(status: string): Promise<void> {
    this.notice.set(`Decision recorded: ${status}.`);
    this.open.set(null);
    this.target.set(null);
    await this.load();
  }

  private async load(): Promise<void> {
    this.state.set('loading');
    this.problem.set(null);
    try {
      this.rows.set(await this.api.financeGet<Waiting[]>(`purchase-approvals?stage=${this.stage()}`));
      this.state.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.state.set('error');
    }
  }
}
