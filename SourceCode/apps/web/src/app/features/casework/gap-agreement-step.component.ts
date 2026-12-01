import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { AlertComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import type { FormDefinition } from '@ccwis/engine-forms';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { SubsidyAgreementList, SubsidyAgreementRow } from '../../core/api/subsidy-agreement-types';
import { ApprovalTrailComponent } from '../../shared/approval-trail.component';
import { DocumentsPanelComponent } from '../../shared/documents-panel.component';
import { personName } from '../../shared/labels';
import { GapAgreementFormComponent } from './gap-agreement-form.component';
import { agreementStatus, GapAgreementReviewComponent } from './gap-agreement-review.component';
import { SubsidyAgreementChangesComponent } from '../finance/subsidy-changes.component';
import { type GapStepComponent, type GapStepContext, gapStepRoute } from './guardianship-steps';

const EDITABLE = ['incomplete', 'denied'];

/**
 * Increment 274 (GAP1-33…1-41, GAP1-47, GAP2-6): the Agreement step of the guardianship planning.
 * The child's and guardians' facts, the agreement grid (start, end, status, action: view or edit),
 * the form for the family worker, the read-only agreement with every saved value and the case
 * supervisor's decision (D4), and once it was sent, its documents and approval grid.
 */
@Component({
  selector: 'ccwis-gap-agreement-step',
  imports: [
    AlertComponent,
    IconComponent,
    ApprovalTrailComponent,
    DocumentsPanelComponent,
    GapAgreementFormComponent,
    GapAgreementReviewComponent,
    SubsidyAgreementChangesComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './gap-agreement-step.component.html',
  styles: `
    .wrap {
      overflow-x: auto;
    }
    .actions {
      display: flex;
      gap: var(--space-2);
      flex-wrap: wrap;
    }
  `,
})
export class GapAgreementStepComponent implements GapStepComponent {
  private readonly api = inject(CcwisApi);
  readonly context = input.required<GapStepContext>();

  protected readonly list = signal<SubsidyAgreementList | null>(null);
  protected readonly checklist = signal<FormDefinition | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly selected = signal<string | null>(null);
  protected readonly editing = signal(false);
  protected readonly date = shortDate;
  protected readonly status = agreementStatus;

  /** The child's agreements, newest first. */
  protected readonly rows = computed(() => {
    const child = this.context().guardianship.childPersonId;
    return (this.list()?.agreements ?? []).filter((a) => a.childPersonId === child);
  });
  protected readonly current = computed<SubsidyAgreementRow | null>(
    () => this.rows().find((a) => a.id === this.selected()) ?? this.rows()[0] ?? null,
  );
  /** The family worker may draft and change the agreement (and the step is not locked). */
  protected readonly canEdit = computed(() => this.context().editable && !!this.list()?.canEdit);
  protected readonly showForm = computed(() => {
    const a = this.current();
    if (!this.canEdit()) return false;
    if (!a) return true;
    return this.editing() && EDITABLE.includes(a.status);
  });
  protected readonly child = computed(() => {
    const c = this.context();
    return c.caseView.members.find((m) => m.personId === c.guardianship.childPersonId) ?? null;
  });
  protected readonly guardians = computed(() => this.context().guardianship.disclosureInfo?.guardians ?? []);
  protected readonly childName = computed(() => personName(this.child()?.person));
  protected readonly childBirth = computed(() => this.child()?.person?.birthDate ?? null);
  /**
   * Increment 279: the agreement changes come after the guardianship is granted, so they do not use
   * the planning-only `editable`; a withdrawn guardianship or a closed case is read only.
   */
  protected readonly changesEditable = computed(() => {
    const c = this.context();
    return !c.step.locked && c.guardianship.status !== 'withdrawn' && c.caseView.status === 'open';
  });
  protected readonly rateLink = computed(() => {
    const c = this.context();
    return gapStepRoute(c.caseView.id, c.guardianship.id, 'subsidy-rate');
  });

  constructor() {
    effect(() => {
      const caseId = this.context().caseView.id;
      untracked(() => void this.load(caseId));
    });
  }

  private async load(caseId: string): Promise<void> {
    this.problem.set(null);
    try {
      const [list, form] = await Promise.all([
        this.api.financeGet<SubsidyAgreementList>(`cases/${caseId}/subsidy-agreements?program=guardianship`),
        this.checklist() ? Promise.resolve(null) : this.api.form('finance.gap-finalization-checklist'),
      ]);
      this.list.set(list);
      if (form) this.checklist.set(form.definition);
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected view(id: string): void {
    this.selected.set(id);
    this.editing.set(false);
  }
  protected edit(id: string): void {
    this.selected.set(id);
    this.editing.set(true);
  }
  protected canEditRow(a: SubsidyAgreementRow): boolean {
    return this.canEdit() && EDITABLE.includes(a.status);
  }

  /** A save, a send or a decision: reload the step, the page and the rail. */
  protected async changed(message: string): Promise<void> {
    this.editing.set(false);
    await this.load(this.context().caseView.id);
    await this.context().reload(message);
  }
}
