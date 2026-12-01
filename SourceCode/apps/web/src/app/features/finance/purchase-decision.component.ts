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
import { FormsModule } from '@angular/forms';
import { AlertComponent, ConfirmDialogComponent, IconComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';

/** What the decision needs of the purchase authorization waiting for it. */
export interface DecidablePurchase {
  id: string;
  service: string;
  levels: string[];
  approvedLevels: number;
  fiscalCategory: string | null;
  paymentMethod?: string | null;
}
interface Approver {
  id: string;
  name: string;
  unit: string | null;
}
type Decision = 'approve' | 'return' | 'deny';

export const PA_LEVEL: Record<string, string> = {
  supervisor: 'Case supervisor',
  manager: 'Program manager',
  director: 'Agency director',
  fiscal: 'Funding approval',
  payment: 'Payment approval',
};
const WORDS: Record<Decision, string> = { approve: 'Approved', return: 'Returned', deny: 'Denied' };

/**
 * Increment 238 (OOH-44, part B13): the decision on a purchase authorization's waiting level, on the
 * case's Purchases section and on the finance Funding approval / Payment approval sub-tabs.
 * Approve sends it on — the supervisor's "Send for finance approval" with Route Funding Approval
 * (FISCAL WORKERS: pick one; SUPERVISORS: "Approval request will be assigned to all Fiscal
 * Supervisors!"), finance's "Send for payment approval" (pick a user), and "Approve payment" with
 * the payment method. Return and Deny need a note. Every decision asks "Please confirm decision : …".
 * The server checks who may decide; this only gathers the decision.
 */
@Component({
  selector: 'ccwis-purchase-decision',
  imports: [IconComponent, FormsModule, AlertComponent, ConfirmDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference">
        @for (d of p.details; track $index) {
          <p>{{ d.message }}</p>
        } @empty {
          <p>{{ p.message }}</p>
        }
      </ds-alert>
    }
    <form class="sub" (ngSubmit)="ask('approve')">
      <fieldset class="ds-form-group">
        <legend><ds-icon name="verified" [size]="20" />Decision: {{ levelLabel(current()) }}</legend>
        @if (current() === 'fiscal') {
          <div class="ds-field">
            <label [for]="uid + '-fc'">Fiscal category code</label>
            <select [id]="uid + '-fc'" name="fiscalCategory" [(ngModel)]="fiscalCategory">
              <option value="">Choose…</option>
              @for (o of codes.options('fiscal-category'); track o.key) {
                <option [value]="o.key">{{ o.label }}</option>
              }
            </select>
          </div>
        }
        @if (current() === 'payment') {
          <div class="ds-field">
            <label [for]="uid + '-pm'">Payment method</label>
            <select [id]="uid + '-pm'" name="paymentMethod" [(ngModel)]="paymentMethod">
              <option value="">Choose…</option>
              @for (o of codes.options('pa-payment-method'); track o.key) {
                <option [value]="o.key">{{ o.label }}</option>
              }
            </select>
          </div>
        }
        @if (next(); as n) {
          @if (n === 'fiscal') {
            <h4 class="h4" [id]="uid + '-route'">Route Funding Approval</h4>
            <div role="tablist" [attr.aria-labelledby]="uid + '-route'" class="tabs">
              <button
                type="button"
                role="tab"
                class="ds-btn small"
                [id]="uid + '-tw'"
                [attr.aria-selected]="routeTab() === 'workers'"
                [attr.aria-controls]="uid + '-pw'"
                (click)="routeTab.set('workers')"
              >
                Fiscal workers
              </button>
              <button
                type="button"
                role="tab"
                class="ds-btn small"
                [id]="uid + '-ts'"
                [attr.aria-selected]="routeTab() === 'supervisors'"
                [attr.aria-controls]="uid + '-ps'"
                (click)="pickAll()"
              >
                Supervisors
              </button>
            </div>
            @if (routeTab() === 'workers') {
              <div role="tabpanel" [id]="uid + '-pw'" [attr.aria-labelledby]="uid + '-tw'">
                <fieldset>
                  <legend>Send to</legend>
                  @for (a of approvers(); track a.id) {
                    <label class="choice">
                      <input type="radio" [name]="uid + '-to'" [value]="a.id" [(ngModel)]="assignTo" />
                      {{ a.name }}{{ a.unit ? ' · ' + a.unit : '' }}
                    </label>
                  } @empty {
                    <p class="ds-muted">Nobody else approves funding.</p>
                  }
                </fieldset>
              </div>
            } @else {
              <div role="tabpanel" [id]="uid + '-ps'" [attr.aria-labelledby]="uid + '-ts'">
                <p>Approval request will be assigned to all Fiscal Supervisors!</p>
              </div>
            }
          } @else {
            <div class="ds-field">
              <label [for]="uid + '-to'">Send to ({{ levelLabel(n) }})</label>
              <select [id]="uid + '-to'" name="assignTo" [(ngModel)]="assignTo">
                <option value="">Anyone who approves this level</option>
                @for (a of approvers(); track a.id) {
                  <option [value]="a.id">{{ a.name }}{{ a.unit ? ' · ' + a.unit : '' }}</option>
                }
              </select>
            </div>
          }
        }
        <div class="ds-field">
          <label [for]="uid + '-note'">Note (needed to return or deny)</label>
          <textarea [id]="uid + '-note'" name="note" rows="2" maxlength="2000" [(ngModel)]="note"></textarea>
        </div>
        <button type="submit" class="ds-btn primary" [disabled]="busy()">{{ approveLabel() }}</button>
        <button type="button" class="ds-btn" [disabled]="busy()" (click)="ask('return')">Return</button>
        <button type="button" class="ds-btn" [disabled]="busy()" (click)="ask('deny')">Deny</button>
      </fieldset>
    </form>
    <ds-confirm-dialog
      [heading]="'Please confirm decision : ' + words(pending)"
      confirmLabel="Confirm"
      (confirmed)="send()"
    >
      <p>{{ purchase().service }}</p>
    </ds-confirm-dialog>
  `,
  styles: `
    .tabs {
      display: flex;
      gap: 0.5rem;
      margin-bottom: 0.5rem;
    }
    .tabs [aria-selected='true'] {
      font-weight: 700;
      text-decoration: underline;
    }
    .choice {
      display: block;
    }
  `,
})
export class PurchaseDecisionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  private static seq = 0;
  protected readonly uid = `pa-dec-${PurchaseDecisionComponent.seq++}`;
  readonly purchase = input.required<DecidablePurchase>();
  /** Emits the new status words (e.g. "Forwarded to funding approval") once decided. */
  readonly decided = output<string>();
  private readonly dialog = viewChild.required(ConfirmDialogComponent);

  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly approvers = signal<Approver[]>([]);
  protected readonly next = signal<string | null>(null);
  protected readonly routeTab = signal<'workers' | 'supervisors'>('workers');
  protected readonly current = computed(() => this.purchase().levels[this.purchase().approvedLevels] ?? '');
  protected readonly levelLabel = (l: string) => PA_LEVEL[l] ?? l;
  protected readonly words = (d: Decision) => WORDS[d];
  protected readonly approveLabel = computed(() => {
    const n = this.next();
    if (this.current() === 'payment') return 'Approve payment';
    if (n === 'fiscal') return 'Send for finance approval';
    if (n === 'payment') return 'Send for payment approval';
    return n ? `Approve, send to ${this.levelLabel(n).toLowerCase()}` : 'Approve';
  });
  protected pending: Decision = 'approve';
  protected fiscalCategory = '';
  protected paymentMethod = '';
  protected assignTo = '';
  protected note = '';

  async ngOnInit(): Promise<void> {
    this.fiscalCategory = this.purchase().fiscalCategory ?? '';
    this.paymentMethod = this.purchase().paymentMethod ?? '';
    await this.codes.load('fiscal-category', 'pa-payment-method');
    try {
      const r = await this.api.financeGet<{ level: string | null; approvers: Approver[] }>(
        `purchase-authorizations/${this.purchase().id}/next-approvers`,
      );
      this.next.set(r.level);
      this.approvers.set(r.approvers);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected pickAll(): void {
    this.routeTab.set('supervisors');
    this.assignTo = '';
  }

  protected ask(decision: Decision): void {
    this.pending = decision;
    this.dialog().open();
  }

  protected async send(): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    const d = this.pending;
    try {
      const r = (await this.api.financePost(`purchase-authorizations/${this.purchase().id}/decision`, {
        decision: d,
        ...(this.note.trim() ? { note: this.note } : {}),
        ...(d === 'approve' && this.assignTo ? { assignTo: this.assignTo } : {}),
        ...(d === 'approve' && this.current() === 'fiscal' && this.fiscalCategory
          ? { fiscalCategory: this.fiscalCategory }
          : {}),
        ...(d === 'approve' && this.current() === 'payment' && this.paymentMethod
          ? { paymentMethod: this.paymentMethod }
          : {}),
      })) as { statusLabel: string };
      this.decided.emit(r.statusLabel);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
