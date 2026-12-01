import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CcwisApi } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';

type Kind = 'investigation' | 'service';
interface Candidate {
  id: string;
  displayName: string;
  role?: string;
  caseload?: number;
  unit?: string | null;
}

/**
 * Increment 165: the workload view's shortcut to the existing reassignment of an open case — a CPS
 * case's Reassign (increment 84: a caseworker or supervisor in the assigner's area, with a reason) or
 * a service case's assign transition (increment 106: a family worker). The people come from the same
 * assignee lists, with their open cases; the server checks scope again.
 */
@Component({
  selector: 'ccwis-workload-reassign-dialog',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog aria-labelledby="wr-h" (cancel)="close($event)">
      <h2 id="wr-h">Reassign {{ number() }}</h2>
      <p class="from">Now with {{ fromName() }}.</p>
      <form (ngSubmit)="save()">
        <div class="ds-field">
          <label for="wr-to">Assign to (required)</label>
          <select id="wr-to" name="to" [(ngModel)]="to" [disabled]="busy()">
            <option value="">Choose…</option>
            @for (c of candidates(); track c.id) {
              <option [value]="c.id">{{ describe(c) }}</option>
            }
          </select>
        </div>
        @if (kind() === 'investigation') {
          <div class="ds-field">
            <label for="wr-why">Why (required, at least 5 characters)</label>
            <input id="wr-why" name="why" maxlength="2000" [(ngModel)]="why" [disabled]="busy()" />
          </div>
        }
        @if (problem()) {
          <p class="problem" role="alert">{{ problem() }}</p>
        }
        <div class="actions">
          <button type="submit" class="ds-btn primary" [disabled]="busy()">Reassign</button>
          <button type="button" class="ds-btn" (click)="close()" [disabled]="busy()">Cancel</button>
        </div>
      </form>
    </dialog>
  `,
  styles: `
    dialog {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg);
      color: var(--text);
      padding: 1.25rem;
      width: min(32rem, calc(100vw - 2rem));
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      margin: 0 0 0.25rem;
      font-size: 1.25rem;
    }
    .from {
      margin: 0 0 1rem;
    }
    select,
    input {
      width: 100%;
    }
    .problem {
      color: var(--error);
      font-weight: 600;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-top: 1rem;
    }
  `,
})
export class WorkloadReassignDialogComponent {
  private readonly api = inject(CcwisApi);
  /** Emits the confirmation once the case moved. */
  readonly done = output<string>();

  protected readonly kind = signal<Kind>('investigation');
  protected readonly number = signal('');
  protected readonly fromName = signal('');
  private readonly people = signal<Candidate[]>([]);
  private fromId = '';
  private recordId = '';
  protected readonly candidates = computed(() => this.people().filter((c) => c.id !== this.fromId));
  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected to = '';
  protected why = '';
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  async open(kind: Kind, item: { recordId: string; number: string }, from: { id: string; name: string }) {
    this.kind.set(kind);
    this.recordId = item.recordId;
    this.number.set(item.number);
    this.fromId = from.id;
    this.fromName.set(from.name);
    this.to = '';
    this.why = '';
    this.problem.set('');
    this.people.set([]);
    this.dialog().nativeElement.showModal();
    try {
      this.people.set(kind === 'service' ? await this.api.caseworkAssignees() : await this.api.assignees());
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  protected describe(c: Candidate): string {
    const parts = [c.role, c.unit, c.caseload === undefined ? '' : `${c.caseload} open cases`];
    const extra = parts.filter(Boolean).join(', ');
    return extra ? `${c.displayName} (${extra})` : c.displayName;
  }

  protected async save(): Promise<void> {
    if (!this.to) return this.problem.set('Choose who takes the case.');
    if (this.kind() === 'investigation' && this.why.trim().length < 5)
      return this.problem.set('Say why the case is reassigned (at least 5 characters).');
    this.busy.set(true);
    this.problem.set('');
    try {
      if (this.kind() === 'investigation')
        await this.api.reassignCase(this.recordId, this.to, this.why.trim());
      else await this.api.casework(`cases/${this.recordId}/transitions/assign`, { workerId: this.to });
      const name = this.people().find((c) => c.id === this.to)?.displayName ?? 'the new worker';
      this.dialog().nativeElement.close();
      this.done.emit(`${this.number()} reassigned to ${name}.`);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    } finally {
      this.busy.set(false);
    }
  }

  protected close(event?: Event): void {
    event?.preventDefault();
    if (this.busy()) return;
    this.dialog().nativeElement.close();
  }
}
