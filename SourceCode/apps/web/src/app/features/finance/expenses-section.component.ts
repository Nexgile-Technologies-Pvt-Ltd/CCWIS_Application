import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent, shortDate, StatusChipComponent } from '@ccwis/design/angular';
import type { FinanceCaseRef } from '../../core/api/casework-types';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels, personName, statusOf } from '../../shared/labels';
import { money } from './finance-page.component';

interface Expense {
  id: string;
  placementId: string;
  childPersonId: string;
  providerName: string;
  paymentType: string;
  fromOn: string;
  toOn: string;
  amountCents: number;
  comments: string | null;
  status: string;
  levels: string[];
  approvedLevels: number;
  nextLevel: string | null;
  decisionNote: string | null;
  /** Increment 160: a calculated (child-care) amount with its trace. */
  calculation: { result: ChildCareResult } | null;
}
/** Increment 160: the child-care calculator result. */
interface ChildCareResult {
  band: string;
  amountCents: number;
  trace: { label: string; value: string; ref: string }[];
  ruleRefs: string[];
}
interface ExpensesView {
  canRequest: boolean;
  payments: Expense[];
}

const STATUS: Record<string, string> = {
  submitted: 'Waiting for approval',
  approved: 'Approved, waiting for the ancillary run',
  returned: 'Returned',
  cancelled: 'Withdrawn',
  paid: 'Paid',
};
const LEVEL: Record<string, string> = {
  supervisor: 'Case supervisor',
  review: 'Finance review',
  fiscal: 'Fiscal supervisor',
};

/**
 * Provider expenses (ancillary payments; reference flow `ancillary-payment`, FD 14; increment 47):
 * one-time costs for a child's placement outside the board rate, the approval chain, and payment.
 */
@Component({
  selector: 'ccwis-expenses-section',
  imports: [IconComponent, FormsModule, AlertComponent, StatusChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './expenses-section.component.html',
  styleUrl: '../casework/removals-section.component.css',
})
export class ExpensesSectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<FinanceCaseRef>();
  readonly changed = output<string>();

  protected readonly view = signal<ExpensesView | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly money = money;
  protected readonly statusOf = statusOf;
  protected readonly label = (s: string) => STATUS[s] ?? s;
  protected readonly level = (l: string) => LEVEL[l] ?? l;
  protected readonly canRequest = computed(
    () => Boolean(this.view()?.canRequest) && this.case().status === 'open',
  );
  /** Approved placements (current or ended) of the case's children. */
  protected readonly placements = computed(() =>
    (this.case().removals ?? []).flatMap((r) =>
      r.placements
        .filter((p) => p.status === 'approved' || p.status === 'ended')
        .map((p) => ({
          id: p.id,
          label: `${this.name(r.childPersonId)} · ${p.provider?.name ?? 'Provider'} · from ${shortDate(p.startAt)}`,
        })),
    ),
  );
  protected draft = this.empty();

  private empty() {
    return {
      placementId: '',
      paymentType: '',
      fromOn: '',
      toOn: '',
      amount: null as number | null,
      comments: '',
      // Increment 160: child care is calculated from the agency's child-care tables.
      providerType: '',
      unit: 'full-day',
      quantity: null as number | null,
      region: '',
    };
  }

  async ngOnInit(): Promise<void> {
    try {
      await this.codes.load(
        'ancillary-payment-type',
        'child-care-provider-type',
        'child-care-unit',
        'child-care-region',
      );
    } catch (err) {
      this.problem.set(toProblem(err));
    }
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.view.set(await this.api.financeGet<ExpensesView>(`cases/${this.case().id}/ancillary-payments`));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected name(personId: string): string {
    return personName(this.case().members.find((m) => m.personId === personId)?.person);
  }

  protected readonly calculated = signal<ChildCareResult | null>(null);
  protected isChildCare = () => this.draft.paymentType === 'child-care';
  private childCare() {
    const d = this.draft;
    return { providerType: d.providerType, unit: d.unit, quantity: d.quantity ?? 0, region: d.region };
  }
  protected canCalculate = () =>
    Boolean(this.draft.placementId && this.draft.fromOn && this.draft.toOn) &&
    Boolean(this.draft.providerType && this.draft.region && this.draft.quantity);
  /** Increment 160: the server calculates the child-care amount; the request sends the inputs. */
  protected calculate = () =>
    this.run(async () => {
      const d = this.draft;
      const r = await this.api.financePost(`placements/${d.placementId}/child-care/calculate`, {
        ...this.childCare(),
        fromOn: d.fromOn,
        toOn: d.toOn,
      });
      this.calculated.set((r as { result: ChildCareResult }).result);
      return `Child care calculated: ${money(this.calculated()!.amountCents)}.`;
    }, false);

  protected request = () =>
    this.run(async () => {
      const d = this.draft;
      await this.api.financePost(`cases/${this.case().id}/ancillary-payments`, {
        placementId: d.placementId,
        paymentType: d.paymentType,
        fromOn: d.fromOn,
        toOn: d.toOn,
        ...(this.isChildCare()
          ? { childCare: this.childCare() }
          : { amountCents: Math.round((d.amount ?? 0) * 100) }),
        ...(d.comments.trim() ? { comments: d.comments } : {}),
      });
      this.draft = this.empty();
      this.calculated.set(null);
      return 'Provider expense sent for approval.';
    });

  protected withdraw = (e: Expense) =>
    this.run(async () => {
      await this.api.financePost(`ancillary-payments/${e.id}/transitions/cancel`);
      return 'Provider expense withdrawn.';
    });

  private async run(work: () => Promise<string>, reload = true): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const message = await work();
      if (reload) await this.load();
      this.changed.emit(message);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
