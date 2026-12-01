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
import { IconComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { CodeLabels } from '../../shared/labels';
import type { CourtView, RightsDetails, TprPrefill } from './court-types';

/** Increment 267 (ADP1-24): the message after a parent's TPR detail is saved. */
export const TPR_SAVED = 'TPR details saved successfully';

interface Draft extends RightsDetails {
  parentPersonId: string;
  decision: 'granted' | 'denied';
  status: string;
}

/**
 * Increment 267 (ADP1-24): saving a court order whose outcome is TPR Granted (or Denied) opens the
 * Termination of Parental Rights (TPR) detail, once for each parent on the petition whose rights
 * are not recorded yet. The parent, the decision, contested or uncontested (from the hearing type),
 * the petition date and the decision date (the order date) are filled in; the worker adds the
 * relationship and the service and saves. Skip moves on to the next parent; Esc closes. The TPR
 * section keeps the full form for a parent skipped here. A native modal dialog.
 */
@Component({
  selector: 'ccwis-court-tpr-dialog',
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './court-tpr-dialog.component.html',
  styles: `
    dialog {
      border: 1px solid var(--border);
      border-radius: var(--radius, 8px);
      background: var(--bg);
      color: var(--text);
      padding: 1.25rem;
      width: min(44rem, calc(100vw - 2rem));
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      margin-top: 0;
      font-size: 1.25rem;
    }
    .tpr-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
      gap: 0.25rem 1rem;
      margin-bottom: 0.5rem;
    }
    .checks {
      border: 0;
      padding: 0;
      margin: 0 0 0.5rem;
    }
    .checks legend {
      font-weight: 600;
    }
    .tpr-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      justify-content: flex-end;
      margin-top: 1rem;
    }
  `,
})
export class CourtTprDialogComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly court = input.required<CourtView>();
  /** A parent's TPR detail saved: the page reloads and shows the message. */
  readonly saved = output<string>();
  /** The dialog closed after the last parent. */
  readonly finished = output<void>();

  protected readonly problem = signal('');
  protected readonly busy = signal(false);
  protected readonly prefill = signal<TprPrefill | null>(null);
  protected readonly queue = signal<readonly string[]>([]);
  protected readonly position = signal(0);
  protected f: Draft = { parentPersonId: '', decision: 'granted', status: '' };
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly childName = computed(() => {
    const id = this.prefill()?.childPersonId;
    return this.court().children.find((x) => x.id === id)?.name ?? 'the child';
  });

  /**
   * Opens the dialog for the parents of the pre-fill still without a TPR record. Returns false when
   * there is nothing to record (no TPR outcome, or every parent recorded).
   */
  open(p: TprPrefill): boolean {
    const parents = p.decision ? p.parents.filter((x) => !x.recorded).map((x) => x.parentPersonId) : [];
    if (!parents.length) return false;
    this.prefill.set(p);
    this.queue.set(parents);
    this.position.set(0);
    this.start();
    this.dialog().nativeElement.showModal();
    return true;
  }

  protected complete(): boolean {
    const f = this.f;
    return (
      !!f.petitionOn &&
      !!f.decisionOn &&
      (f.decision === 'denied' || !!f.status) &&
      (!f.appealed || (!!f.appealedBy && !!f.appealOn))
    );
  }

  protected async save(): Promise<void> {
    const p = this.prefill();
    if (!p) return;
    this.problem.set('');
    this.busy.set(true);
    try {
      const { parentPersonId, decision, status, ...details } = this.f;
      await this.api.courtPost(`cases/${this.court().caseId}/parental-rights`, {
        childPersonId: p.childPersonId,
        parentPersonId,
        decision,
        effectiveOn: details.decisionOn,
        ...(decision === 'granted' ? { status } : {}),
        details: Object.fromEntries(
          Object.entries(details).filter(([, v]) => v !== '' && v !== undefined && v !== false),
        ),
      });
      this.saved.emit(TPR_SAVED);
      this.next();
    } catch (err) {
      const e = toProblem(err);
      this.problem.set([e.message, ...e.details.map((d) => d.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }

  /** The next parent, or close after the last one. */
  protected next(): void {
    if (this.position() + 1 < this.queue().length) {
      this.position.update((i) => i + 1);
      this.start();
      setTimeout(() => document.getElementById('tpr-rel')?.focus());
      return;
    }
    this.closeAll();
  }

  protected closeAll(): void {
    const d = this.dialog().nativeElement;
    if (d.open) d.close();
    this.prefill.set(null);
    this.finished.emit();
  }

  private start(): void {
    this.problem.set('');
    this.f = this.blank(this.queue()[this.position()] ?? '');
  }

  /** The pre-filled draft; the relationship comes from the recorded relationship when it names one. */
  private blank(parentPersonId: string): Draft {
    const p = this.prefill();
    const rel = this.court()
      .custodianPrefill?.find((x) => x.personId === parentPersonId)
      ?.relationships.find((r) => r.childPersonId === p?.childPersonId)?.label;
    const relationship =
      this.codes.options('tpr-relationship').find((o) => o.label.toLowerCase() === rel?.toLowerCase())?.key ??
      '';
    return {
      parentPersonId,
      decision: p?.decision ?? 'granted',
      status: p?.decision === 'granted' ? 'terminated' : '',
      ...(p?.contested ? { contested: p.contested } : {}),
      petitionOn: p?.petitionOn ?? '',
      decisionOn: p?.decisionOn ?? '',
      relationship,
      servedOn: '',
      methodOfService: '',
      termination: '',
      appealed: false,
      reason: '',
    };
  }
}
