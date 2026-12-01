import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { CcwisApi, type ReportView } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { RichTextViewComponent } from '../../shared/rich-text.component';

/**
 * Increment 148 (CJAMS My Intakes "NARRATIVE" column, video 1 at 3m40s): the document button opens
 * the intake's narrative without leaving the list. A native modal dialog: focus is kept inside and
 * Esc closes it.
 */
@Component({
  selector: 'ccwis-narrative-dialog',
  imports: [RichTextViewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog aria-labelledby="narrative-dialog-h" (close)="report.set(null)">
      <h2 id="narrative-dialog-h">Narrative · {{ number() }}</h2>
      @if (report(); as r) {
        <ccwis-rich-text-view [html]="r.narrativeHtml" [text]="r.narrative" empty="No narrative recorded." />
      } @else {
        <p class="ds-muted">{{ message() }}</p>
      }
      <div class="actions">
        <button type="button" class="ds-btn primary" (click)="close()">Close</button>
      </div>
    </dialog>
  `,
  styles: `
    dialog {
      border: 1px solid var(--border);
      border-radius: var(--radius, 8px);
      background: var(--bg);
      color: var(--text);
      padding: 1.25rem;
      width: min(40rem, calc(100vw - 2rem));
    }
    dialog::backdrop {
      background: var(--backdrop, rgb(0 0 0 / 0.45));
    }
    h2 {
      margin-top: 0;
      font-size: 1.25rem;
    }
    .actions {
      margin-top: 1rem;
    }
  `,
})
export class NarrativeDialogComponent {
  private readonly api = inject(CcwisApi);
  protected readonly report = signal<ReportView | null>(null);
  protected readonly number = signal('');
  protected readonly message = signal('');
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  async open(row: { id: string; reportNumber: string }): Promise<void> {
    this.number.set(row.reportNumber);
    this.report.set(null);
    this.message.set('Loading the narrative…');
    this.dialog().nativeElement.showModal();
    try {
      this.report.set(await this.api.report(row.id));
    } catch (err) {
      this.message.set(toProblem(err).message);
    }
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }
}
