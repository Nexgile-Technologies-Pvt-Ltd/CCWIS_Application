import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ChecklistComponent, IconComponent, shortDate, shortDateTime } from '@ccwis/design/angular';
import type { AdoptionAgreementRow } from '../../../core/api/adoption-subsidy-types';
import { toProblem } from '../../../core/api/api';
import { CcwisApi } from '../../../core/api/ccwis-api';
import { CodeLabels } from '../../../shared/labels';
import { GapAgreementSignatureComponent } from '../gap-agreement-signature.component';
import { ADOPTION_SIGNERS, subsidyStatus, yesNo } from './adoption-subsidy';

/**
 * Increment 282 (ADP3-32, ADP4-22; defect D4 as in 274): the adoption subsidy agreement read only,
 * with every saved value — dates, type, adoptive parents with their provider IDs, signature dates and
 * the drawn or typed signatures, the subsidy answers, the placement — and, for the case supervisor
 * who may decide it, Approve or Reject (a reason is required to reject), sent through the approval
 * inbox's decision ("Subsidy agreement approved successfully.").
 */
@Component({
  selector: 'ccwis-adoption-subsidy-review',
  imports: [FormsModule, ChecklistComponent, IconComponent, GapAgreementSignatureComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './adoption-subsidy.css',
  template: `
    @let a = agreement();
    <div class="ds-stack">
      <div class="ds-detail-groups">
        <section class="ds-detail-group">
          <h3><ds-icon name="contact_page" [size]="20" />Adoption subsidy agreement</h3>
          <dl class="ds-dl">
            <dt>Approval status</dt>
            <dd>{{ status(a.status) }}</dd>
            <dt>Start date</dt>
            <dd>{{ a.startOn ? date(a.startOn) : 'Not entered' }}</dd>
            <dt>End date</dt>
            <dd>{{ a.endOn ? date(a.endOn) : 'Not set' }}</dd>
            <dt>Assistance agreement type</dt>
            <dd>
              {{ a.agreementType ? codes.label('subsidy-agreement-type', a.agreementType) : 'Not chosen' }}
            </dd>
            <dt>Subsidy agreement under appeal</dt>
            <dd>{{ yn(a.underAppeal) }}</dd>
            <dt>Offered adoption subsidy</dt>
            <dd>{{ yn(a.offered) }}</dd>
            <dt>Offer accepted date</dt>
            <dd>{{ a.offerAcceptedOn ? date(a.offerAcceptedOn) : '—' }}</dd>
          </dl>
        </section>
        <section class="ds-detail-group">
          <h3><ds-icon name="people" [size]="20" />Adoptive parents</h3>
          <dl class="ds-dl">
            <dt>Provider 1 ID</dt>
            <dd>{{ a.provider1?.providerId ?? '—' }}</dd>
            <dt>Adoptive parent 1</dt>
            <dd>{{ a.parent1 ?? a.provider1?.name ?? '—' }}</dd>
            @if (!a.singleParent) {
              <dt>Provider 2 ID</dt>
              <dd>{{ a.provider2Id ?? '—' }}</dd>
              <dt>Adoptive parent 2</dt>
              <dd>{{ a.parent2 ?? '—' }}</dd>
            }
            <dt>Single parent adoption</dt>
            <dd>{{ yn(a.singleParent) }}</dd>
          </dl>
        </section>
        <section class="ds-detail-group">
          <h3><ds-icon name="event" [size]="20" />Original signature dates</h3>
          <dl class="ds-dl">
            @for (s of signers; track s.key) {
              <dt>{{ s.label }}</dt>
              <dd>{{ a[s.date] ? date(a[s.date]!) : 'Not entered' }}</dd>
            }
          </dl>
        </section>
        <section class="ds-detail-group">
          <h3><ds-icon name="home" [size]="20" />Subsidy and placement</h3>
          <dl class="ds-dl">
            <dt>Would only adopt if a subsidy is paid</dt>
            <dd>{{ yn(a.onlyIfSubsidyPaid) }}</dd>
            <dt>Medical assistance only</dt>
            <dd>{{ yn(a.medicalOnly) }}</dd>
            <dt>Child placed from</dt>
            <dd>{{ a.placedFrom ? codes.label('subsidy-placed-from', a.placedFrom) : '—' }}</dd>
            <dt>Child placed by</dt>
            <dd>{{ a.placedBy ? codes.label('subsidy-placed-by', a.placedBy) : '—' }}</dd>
            <dt>Comments</dt>
            <dd>{{ a.comments ?? '—' }}</dd>
            @if (a.submittedAt) {
              <dt>Sent for approval</dt>
              <dd>{{ when(a.submittedAt) }}{{ a.submittedByName ? ' · ' + a.submittedByName : '' }}</dd>
            }
            @if (a.decidedAt) {
              <dt>Decided</dt>
              <dd>{{ when(a.decidedAt) }}{{ a.decidedByName ? ' · ' + a.decidedByName : '' }}</dd>
            }
            @if (a.decisionNote) {
              <dt>Reason</dt>
              <dd>{{ a.decisionNote }}</dd>
            }
          </dl>
        </section>
      </div>

      <section class="ds-form-group" aria-labelledby="asr-sig-h">
        <h3 class="h3" id="asr-sig-h"><ds-icon name="edit" [size]="20" />Signatures</h3>
        <div class="sigs">
          @for (s of signers; track s.key) {
            @if (!(s.key === 'signer2' && a.singleParent)) {
              <ccwis-gap-agreement-signature
                [label]="s.label + ' signature'"
                [required]="s.required"
                [readOnly]="true"
                [value]="a.signatures[s.key]"
              />
            }
          }
        </div>
      </section>

      <section class="ds-form-group" aria-labelledby="asr-cc-h">
        <h3 class="h3" id="asr-cc-h"><ds-icon name="check_circle" [size]="20" />Completion criteria</h3>
        <ds-checklist [items]="criteria()" />
      </section>

      @if (a.approval) {
        <form class="ds-form-group no-print" (ngSubmit)="decide('approve')" aria-labelledby="asr-dec-h">
          <h3 class="h3" id="asr-dec-h"><ds-icon name="security" [size]="20" />Your decision</h3>
          @if (problem()) {
            <p class="ds-error" role="alert">{{ problem() }}</p>
          }
          <div class="ds-field">
            <label for="asr-note">Reason (required to reject)</label>
            <textarea id="asr-note" name="note" rows="3" maxlength="2000" [(ngModel)]="note"></textarea>
          </div>
          <div class="actions">
            <button type="button" class="ds-btn" [disabled]="busy()" (click)="decide('return')">
              <ds-icon name="cancel" [size]="18" /> Reject
            </button>
            <button type="submit" class="ds-btn primary" [disabled]="busy()">
              <ds-icon name="check" [size]="18" /> Approve
            </button>
          </div>
        </form>
      }
    </div>
  `,
})
export class AdoptionSubsidyReviewComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly agreement = input.required<AdoptionAgreementRow>();
  readonly decided = output<string>();

  protected readonly signers = ADOPTION_SIGNERS;
  protected readonly date = shortDate;
  protected readonly when = shortDateTime;
  protected readonly status = subsidyStatus;
  protected readonly yn = yesNo;
  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected note = '';
  protected readonly criteria = computed(() =>
    this.agreement().checks.map((c) => ({ label: c.label, met: c.met, detail: c.detail })),
  );

  constructor() {
    void this.codes.load('subsidy-agreement-type', 'subsidy-placed-from', 'subsidy-placed-by');
  }

  /** ADP3-32: Approve, or Reject with a reason (the inbox's return). */
  protected async decide(decision: 'approve' | 'return'): Promise<void> {
    const approval = this.agreement().approval;
    if (!approval) return;
    if (decision === 'return' && !this.note.trim()) {
      this.problem.set('Give the reason for the rejection.');
      return;
    }
    this.busy.set(true);
    this.problem.set('');
    try {
      const out = (await this.api.decideApproval(approval, decision, this.note.trim() || undefined)) as {
        toast?: string;
        message?: string;
      } | null;
      this.decided.emit(
        out?.toast ??
          (decision === 'approve'
            ? 'Subsidy agreement approved successfully.'
            : 'Subsidy agreement rejected.'),
      );
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((d) => d.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
