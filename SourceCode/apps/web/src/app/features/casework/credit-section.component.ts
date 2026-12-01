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
import type { ServiceCaseView } from '../../core/api/ccwis-api';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels, statusOf } from '../../shared/labels';

export interface CreditCheckView {
  id: string;
  caseId: string;
  personId: string;
  youthName: string;
  caseNumber: string;
  status: string;
  identityMethod: string | null;
  identityNote: string | null;
  submittedOn: string | null;
  results: {
    bureau: string;
    outcome: 'no-record' | 'record' | 'failed';
    receivedOn: string;
    note: string | null;
  }[];
  reviewedOn: string | null;
  reviewNote: string | null;
  disputeFiledOn: string | null;
  disputeNote: string | null;
  createdAt: string;
}

export const CREDIT_STATUS: Record<string, string> = {
  blocked: 'Identity to verify',
  validated: 'Ready for the next batch',
  submitted: 'Sent to the credit bureaus',
  received: 'Reports received; review with the youth',
  reviewed: 'Reviewed with the youth',
};
export const OUTCOME: Record<string, string> = {
  'no-record': 'No credit record',
  record: 'Credit record found',
  failed: 'Request failed',
};

interface Forms {
  method: '' | 'ssn' | 'alternative';
  identityNote: string;
  reviewedOn: string;
  reviewNote: string;
  dispute: boolean;
  disputeFiledOn: string;
  disputeNote: string;
}

/**
 * The youth's annual credit checks on the case (42 U.S.C. 675(5)(I); Minnesota RFP flow
 * `mn-wf-youth-credit-report`; increment 51): verifying identity when no SSN is on file, the
 * bureaus' results, and the review with the youth, with any dispute.
 */
@Component({
  selector: 'ccwis-credit-section',
  imports: [IconComponent, FormsModule, AlertComponent, StatusChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './credit-section.component.html',
  styleUrl: './removals-section.component.css',
})
export class CreditSectionComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();
  readonly changed = output<string>();

  protected readonly checks = signal<CreditCheckView[]>([]);
  protected readonly canWork = signal(false);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly statusOf = statusOf;
  protected readonly label = (s: string) => CREDIT_STATUS[s] ?? s;
  protected readonly outcome = (o: string) => OUTCOME[o] ?? o;
  protected readonly working = computed(() => this.canWork() && this.case().status === 'open');
  protected forms: Record<string, Forms> = {};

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
      const view = await this.api.caseworkGet<{ canWork: boolean; checks: CreditCheckView[] }>(
        `cases/${this.case().id}/credit-checks`,
      );
      this.checks.set(view.checks);
      this.canWork.set(view.canWork);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected formFor(id: string): Forms {
    return (this.forms[id] ??= {
      method: '',
      identityNote: '',
      reviewedOn: '',
      reviewNote: '',
      dispute: false,
      disputeFiledOn: '',
      disputeNote: '',
    });
  }

  protected verify = (c: CreditCheckView) =>
    this.run(c.id, async (f) => {
      await this.api.casework(`credit-checks/${c.id}/identity`, {
        method: f.method,
        ...(f.identityNote.trim() ? { note: f.identityNote } : {}),
      });
      return 'Identity verified; the check goes in the next batch.';
    });

  protected review = (c: CreditCheckView) =>
    this.run(c.id, async (f) => {
      await this.api.casework(`credit-checks/${c.id}/review`, {
        reviewedOn: f.reviewedOn,
        note: f.reviewNote,
        ...(f.dispute ? { disputeFiledOn: f.disputeFiledOn, disputeNote: f.disputeNote } : {}),
      });
      return 'Review with the youth recorded.';
    });

  private async run(id: string, work: (f: Forms) => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const message = await work(this.formFor(id));
      delete this.forms[id];
      await this.load();
      this.changed.emit(message);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
