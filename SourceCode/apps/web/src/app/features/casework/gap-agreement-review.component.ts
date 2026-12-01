import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ChecklistComponent, IconComponent, shortDate, shortDateTime } from '@ccwis/design/angular';
import { type FormDefinition, isVisible } from '@ccwis/engine-forms';
import { toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { SubsidyAgreementRow } from '../../core/api/subsidy-agreement-types';
import { CodeLabels } from '../../shared/labels';
import { AGREEMENT_SIGNERS } from './gap-agreement-form.component';
import { GapAgreementSignatureComponent } from './gap-agreement-signature.component';

const STATUS: Readonly<Record<string, string>> = {
  incomplete: 'Incomplete',
  review: 'Waiting for the supervisor',
  approved: 'Approved',
  denied: 'Denied',
  ended: 'Ended',
};
export const agreementStatus = (s: string) => STATUS[s] ?? s;
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/**
 * Increment 274 (GAP1-39…1-41; defect D4): the guardianship agreement read only, with EVERY saved
 * value — type, dates, the drawn or typed signatures, the signed-document box, every answered
 * question of the finalization checklist and the completion criteria — and, for the case supervisor
 * who may decide it, the decision: Approved or Denied (a reason is required to deny), sent through
 * the approval inbox's decision.
 */
@Component({
  selector: 'ccwis-gap-agreement-review',
  imports: [FormsModule, ChecklistComponent, IconComponent, GapAgreementSignatureComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './gap-agreement-review.component.html',
  styles: `
    .sigs {
      display: grid;
      gap: var(--space-3);
      grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
    }
    .payee {
      display: block;
    }
    .ds-radio-row {
      display: flex;
      gap: var(--space-4);
      flex-wrap: wrap;
    }
    .actions {
      display: flex;
      gap: var(--space-2);
      justify-content: flex-end;
      flex-wrap: wrap;
    }
  `,
})
export class GapAgreementReviewComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly agreement = input.required<SubsidyAgreementRow>();
  readonly checklist = input<FormDefinition | null>(null);
  readonly decided = output<string>();

  protected readonly signers = AGREEMENT_SIGNERS;
  protected readonly date = shortDate;
  protected readonly when = shortDateTime;
  protected readonly status = agreementStatus;
  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected decision: 'approve' | 'return' | '' = '';
  protected note = '';

  /** Every question the answers make visible, with its answer in words (D4). */
  protected readonly answers = computed(() => {
    const a = this.agreement().checklistAnswers;
    const fields = this.checklist()?.sections.flatMap((s) => s.fields) ?? [];
    return fields
      .filter((f) => isVisible(f, a))
      .map((f) => {
        const v = a[f.key];
        let text = 'Not answered';
        if (typeof v === 'number' && f.type === 'currency') text = usd.format(v / 100);
        else if (typeof v === 'string' && f.type === 'date') text = shortDate(v);
        else if (typeof v === 'string') text = this.codes.label(f.codeTable ?? '', v);
        return { key: f.key, label: f.label, text };
      });
  });
  protected readonly criteria = computed(() =>
    this.agreement().checks.map((c) => ({ label: c.label, met: c.met, detail: c.detail })),
  );

  constructor() {
    void this.codes.load('subsidy-agreement-type', 'yes-no', 'yes-no-na');
  }

  protected print(): void {
    window.print();
  }

  protected async decide(): Promise<void> {
    const approval = this.agreement().approval;
    if (!approval || !this.decision) return;
    if (this.decision === 'return' && !this.note.trim()) {
      this.problem.set('Give the reason for the denial.');
      return;
    }
    this.busy.set(true);
    this.problem.set('');
    try {
      await this.api.decideApproval(approval, this.decision, this.note.trim() || undefined);
      this.decided.emit(this.decision === 'approve' ? 'Agreement approved.' : 'Agreement denied.');
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((d) => d.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
