import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AlertComponent, IconComponent, shortDate, shortDateTime } from '@ccwis/design/angular';
import type { AdoptionStepperView, BreakLinkView } from '../../../core/api/adoption-types';
import { CcwisApi } from '../../../core/api/ccwis-api';
import { CodeLabels } from '../../../shared/labels';
import { type AdoptionCaseCreated, RouteAdoptionCaseComponent } from './route-adoption-case.component';

/** ADP4-23: the red note under the form (generic words). */
export const FINALIZATION_NOTE =
  "Note: The adoption finalized check is enabled once the child's placement and removal episode is closed.";

/**
 * Increment 283 (ADP4-23…ADP4-34; decisions Q2, Q3; defects D9, D10, D19): the Break the link stop.
 * "Add break link" opens a form whose prerequisites tick themselves from the records (legally free with
 * the TPR dates; the approved pre-adoptive placement and removal; the adoptive placement agreement
 * signed, with parent 1's signature date; the adoption finalized, with the decree's order date). The
 * worker enters the associated court order date and submits for approval. The record grid shows the
 * request; the same view opens for the supervisor (D10), who approves or returns it there. After the
 * approval the row is view-only and "Create the adoption case" routes the new case to a case worker;
 * then "Adoption case: <number>" replaces the action.
 */
@Component({
  selector: 'ccwis-break-link-stop',
  imports: [FormsModule, RouterLink, AlertComponent, IconComponent, RouteAdoptionCaseComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './break-link-stop.component.html',
  styleUrls: ['./planning-substep.css', './break-link.css'],
})
export class BreakLinkStopComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly view = input.required<AdoptionStepperView>();
  /** A save or decision: the page reloads and shows the message. */
  readonly saved = output<string>();
  readonly failed = output<unknown>();

  protected readonly date = shortDate;
  protected readonly dateTime = shortDateTime;
  protected readonly note = FINALIZATION_NOTE;
  protected readonly busy = signal(false);
  /** The form is open to edit (Add / Edit) or to read (View). */
  protected readonly mode = signal<'edit' | 'view'>('view');
  protected readonly courtOrderOn = signal('');
  protected readonly agreementOn = signal('');
  protected readonly decisionNote = signal('');
  protected readonly problem = signal('');
  /** Kept on the page after creation: the record is sealed for a reader without the permission. */
  protected readonly created = signal<AdoptionCaseCreated | null>(null);
  protected readonly b = computed<BreakLinkView | undefined>(() => this.view().breakLink);
  protected readonly canAdd = computed(() => {
    const b = this.b();
    return !!b && b.editable && b.records.length === 0;
  });
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly route = viewChild(RouteAdoptionCaseComponent);

  constructor() {
    void this.codes.load('placement-setting');
  }

  protected open(mode: 'edit' | 'view'): void {
    const b = this.b();
    if (!b) return;
    this.mode.set(mode);
    this.problem.set('');
    this.courtOrderOn.set(b.courtOrderOn ?? '');
    this.agreementOn.set(b.agreement.fromSubsidy ? '' : (b.agreement.signedOn ?? ''));
    const d = this.dialog().nativeElement;
    if (!d.open) d.showModal();
  }

  protected close(): void {
    const d = this.dialog().nativeElement;
    if (d.open) d.close();
  }

  /** ADP4-23, ADP4-24: save the court order date, then submit for the supervisor's approval. */
  protected async submit(): Promise<void> {
    const v = this.view();
    if (!this.courtOrderOn()) {
      this.problem.set('Please select the associated court order date.');
      return;
    }
    await this.run(async () => {
      await this.api.caseworkPut(
        `adoptions/${v.id}/break-link`,
        {
          courtOrderOn: this.courtOrderOn(),
          ...(this.b()?.agreement.fromSubsidy ? {} : { agreementSignedOn: this.agreementOn() || null }),
        },
        v.version,
      );
      const sent = await this.api.casework<{ message?: string }>(`adoptions/${v.id}/break-link/submit`);
      return sent?.message || 'Adoption break the link saved successfully.';
    });
  }

  /** ADP4-26, ADP4-27: the supervisor approves or returns the request in the view. */
  protected async decide(decision: 'approve' | 'return'): Promise<void> {
    const d = this.b()?.decision;
    if (!d) return;
    if (decision === 'return' && !this.decisionNote().trim()) {
      this.problem.set('Say what to change before returning the request.');
      return;
    }
    await this.run(async () => {
      const out = (await this.api.decideApproval(d, decision, this.decisionNote().trim() || undefined)) as {
        message?: string;
      } | null;
      this.decisionNote.set('');
      return (
        out?.message ?? (decision === 'approve' ? 'Break the link is approved successfully.' : 'Returned.')
      );
    });
  }

  protected createCase(): void {
    void this.route()?.open();
  }

  protected caseCreated(out: AdoptionCaseCreated): void {
    this.created.set(out);
  }

  private async run(work: () => Promise<string>): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      const message = await work();
      this.close();
      this.saved.emit(message);
    } catch (err) {
      this.failed.emit(err);
      this.close();
    } finally {
      this.busy.set(false);
    }
  }
}
