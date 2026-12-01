import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import {
  AlertComponent,
  IconComponent,
  SectionMenuComponent,
  StatusChipComponent,
} from '@ccwis/design/angular';
import type { AdoptionAgreementList, AdoptionAgreementRow } from '../../../core/api/adoption-subsidy-types';
import type { AdoptionStepperView } from '../../../core/api/adoption-types';
import { CcwisApi } from '../../../core/api/ccwis-api';
import { ApprovalTrailComponent } from '../../../shared/approval-trail.component';
import { DocumentsPanelComponent } from '../../../shared/documents-panel.component';
import { SubsidyRatePeriodsComponent } from '../../finance/subsidy-rate-periods.component';
import { subsidyMenu, subsidyStatus, subsidyTab, type SubsidyTab } from './adoption-subsidy';
import { AdoptionSubsidyFormComponent } from './adoption-subsidy-form.component';
import { AdoptionSubsidyReviewComponent } from './adoption-subsidy-review.component';

const EDITABLE = ['incomplete', 'denied'];
const TONE: Readonly<Record<string, 'success' | 'warning' | 'info' | 'error'>> = {
  approved: 'success',
  review: 'warning',
  denied: 'error',
};

/**
 * Increment 282 (ADP3-23…3-42, ADP4-22, ADP4-38 part): the Adoption subsidy stop of the adoption
 * planning page. A second-level menu holds the video's tabs — Subsidy agreement (the form for the
 * family worker; read only with every value and the supervisor's Approve / Reject once sent), Subsidy
 * rates (275's rate periods for program adoption: "Add subsidy review/rates" with special needs and
 * its basis, the state office approval above the foster care rate, Q10) and Subsidy downloads (print
 * the agreement, its documents). The approval status shows beside the Download (print) button.
 */
@Component({
  selector: 'ccwis-adoption-subsidy-stop',
  imports: [
    AlertComponent,
    IconComponent,
    SectionMenuComponent,
    StatusChipComponent,
    ApprovalTrailComponent,
    DocumentsPanelComponent,
    SubsidyRatePeriodsComponent,
    AdoptionSubsidyFormComponent,
    AdoptionSubsidyReviewComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './adoption-subsidy.css',
  template: `
    @let v = view();
    @let a = current();
    <div class="ds-stack">
      <div class="status">
        <ds-status-chip
          [label]="'Approval status: ' + status(a?.status)"
          [tone]="a ? (tone[a.status] ?? 'info') : 'info'"
        />
        <button type="button" class="ds-btn no-print" (click)="print()">
          <ds-icon name="print" [size]="18" /> Download
        </button>
      </div>
      <ds-section-menu
        label="Adoption subsidy tabs"
        idPrefix="asub-"
        panel="adoption-subsidy-tab"
        orientation="horizontal"
        [groups]="menu()"
        [current]="tab()"
        (selected)="openTab.emit($any($event))"
      />
      <div
        id="adoption-subsidy-tab"
        role="tabpanel"
        [attr.aria-labelledby]="'asub-' + tab()"
        class="ds-stack"
      >
        @if (list(); as l) {
          @switch (tab()) {
            @case ('agreement') {
              @if (showForm()) {
                <ccwis-adoption-subsidy-form
                  [caseId]="v.caseId"
                  [childPersonId]="v.childPersonId"
                  [list]="l"
                  [agreement]="a"
                  (done)="changed($event)"
                  (cancelled)="editing.set(false)"
                />
              } @else if (a) {
                @if (canEditRow()) {
                  <p>
                    <button type="button" class="ds-btn" (click)="editing.set(true)">
                      <ds-icon name="edit" [size]="18" /> Edit the agreement
                    </button>
                  </p>
                }
                <ccwis-adoption-subsidy-review [agreement]="a" (decided)="changed($event)" />
              } @else {
                <p class="ds-muted">No adoption subsidy agreement has been drafted yet.</p>
              }
              @if (a) {
                <ccwis-documents-panel
                  subjectType="finance.subsidy-agreement"
                  [subjectId]="a.id"
                  [canUpload]="l.canEdit"
                  heading="Adoption subsidy documents"
                  defaultCategory="case-records"
                />
                @if (a.submittedAt) {
                  <section class="ds-form-group" aria-labelledby="asub-trail-h">
                    <h3 class="h3" id="asub-trail-h">
                      <ds-icon name="history" [size]="20" />Approval history
                    </h3>
                    <ccwis-approval-trail
                      subjectType="finance.subsidy-agreement"
                      [subjectId]="a.id"
                      caption="Approval history of the adoption subsidy agreement"
                      [reload]="a.version"
                    />
                  </section>
                }
              }
            }
            @case ('rates') {
              @if (a && (a.status === 'review' || a.status === 'approved' || a.status === 'ended')) {
                <ccwis-subsidy-rate-periods
                  [caseId]="v.caseId"
                  [childPersonId]="v.childPersonId"
                  program="adoption"
                  [editable]="l.canEdit"
                  (changed)="changed($event)"
                />
              } @else {
                <ds-alert type="info" heading="No rates yet">
                  <p>Send the adoption subsidy agreement for approval before adding its rates.</p>
                </ds-alert>
              }
            }
            @case ('downloads') {
              @if (a) {
                <p>
                  <button type="button" class="ds-btn" (click)="print()">
                    <ds-icon name="print" [size]="18" /> Print the adoption subsidy agreement
                  </button>
                </p>
                <ccwis-documents-panel
                  subjectType="finance.subsidy-agreement"
                  [subjectId]="a.id"
                  [canUpload]="false"
                  heading="Agreement documents to download"
                  defaultCategory="case-records"
                />
              } @else {
                <p class="ds-muted">Nothing to download before the agreement is saved.</p>
              }
            }
          }
        }
      </div>
    </div>
  `,
})
export class AdoptionSubsidyStopComponent {
  private readonly api = inject(CcwisApi);
  readonly view = input.required<AdoptionStepperView>();
  /** The tab from the route (`…/adoption-subsidy/:sub`). */
  readonly sub = input<string>('');
  readonly saved = output<string>();
  readonly failed = output<unknown>();
  readonly openTab = output<SubsidyTab>();

  protected readonly list = signal<AdoptionAgreementList | null>(null);
  protected readonly editing = signal(false);
  protected readonly status = subsidyStatus;
  protected readonly tone = TONE;
  protected readonly tab = computed(() => subsidyTab(this.sub()));
  protected readonly current = computed<AdoptionAgreementRow | null>(
    () => this.list()?.agreements[0] ?? null,
  );
  protected readonly menu = computed(() => subsidyMenu(this.current()?.status ?? null));
  protected readonly canEditRow = computed(() => {
    const a = this.current();
    return !!this.list()?.canEdit && this.view().canWork && !!a && EDITABLE.includes(a.status);
  });
  protected readonly showForm = computed(() => {
    if (!this.list()?.canEdit || !this.view().canWork) return false;
    const a = this.current();
    return !a || (this.editing() && EDITABLE.includes(a.status));
  });

  constructor() {
    effect(() => {
      const v = this.view();
      untracked(() => void this.load(v.caseId, v.childPersonId));
    });
  }

  private async load(caseId: string, child: string): Promise<void> {
    try {
      this.list.set(
        await this.api.financeGet<AdoptionAgreementList>(
          `cases/${caseId}/adoption-subsidy-agreements?childPersonId=${child}`,
        ),
      );
    } catch (err) {
      this.failed.emit(err);
    }
  }

  protected print(): void {
    window.print();
  }

  /** A save, a send or a decision: the page reloads (the stepper, the rail) and this tab reloads. */
  protected changed(message: string): void {
    this.editing.set(false);
    this.saved.emit(message);
  }
}
