import {
  ChangeDetectionStrategy,
  Component,
  inject,
  Injectable,
  input,
  model,
  type OnInit,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CcwisApi } from '../../core/api/ccwis-api';

export interface FinanceApprover {
  id: string;
  name: string;
  unit: string | null;
}
interface Choices {
  required: boolean;
  approvers: FinanceApprover[];
}

/** Increment 168: the finance supervisors a request can be sent to, fetched once per page. */
@Injectable({ providedIn: 'root' })
export class FinanceApproverChoices {
  private readonly api = inject(CcwisApi);
  private pending: Promise<Choices> | null = null;

  load(): Promise<Choices> {
    this.pending ??= this.api.financeGet<Choices>('approvers').catch((err: unknown) => {
      this.pending = null;
      throw err;
    });
    return this.pending;
  }
}

/**
 * Increment 168 (CJAMS "Route ... Approval": the worker picks the Finance Supervisor and clicks
 * Assign; S1 r116, r134, r150, r183): the finance supervisor a manual receivable, a write-off, a
 * receipt reversal or an ancillary adjustment is sent to. When the agency does not require a name
 * (`finance.approval-routing`), "Any finance supervisor" sends it to the shared queue.
 */
@Component({
  selector: 'ccwis-approver-select',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ds-field">
      <label [for]="inputId()">Send to (finance supervisor)</label>
      <select [id]="inputId()" [name]="inputId()" [ngModel]="value()" (ngModelChange)="value.set($event)">
        <option value="">{{ required() ? 'Choose…' : 'Any finance supervisor' }}</option>
        @for (a of approvers(); track a.id) {
          <option [value]="a.id">{{ a.name }}{{ a.unit ? ' · ' + a.unit : '' }}</option>
        }
      </select>
    </div>
  `,
})
export class ApproverSelectComponent implements OnInit {
  private readonly choices = inject(FinanceApproverChoices);
  readonly inputId = input.required<string>();
  readonly value = model<string>('');
  protected readonly approvers = signal<FinanceApprover[]>([]);
  protected readonly required = signal(true);

  async ngOnInit(): Promise<void> {
    try {
      const c = await this.choices.load();
      this.approvers.set(c.approvers);
      this.required.set(c.required);
    } catch {
      // The request itself reports the problem when it is sent.
    }
  }
}
