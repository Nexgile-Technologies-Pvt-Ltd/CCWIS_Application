import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent, shortDateTime } from '@ccwis/design/angular';
import { toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { ReportView } from '../../core/api/cps-types';
import { appendDictated, DictationButtonComponent } from '../../shared/dictation-button.component';

/**
 * Increment 126 (CJAMS intake comments): comments the intake worker and the supervisor add to the
 * intake, newest first, with who wrote them and when.
 */
@Component({
  selector: 'ccwis-intake-comments',
  imports: [IconComponent, FormsModule, DictationButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card" aria-labelledby="ic-h">
      <header><h2 id="ic-h">Comments</h2></header>
      <div class="ds-card-body ds-stack">
        @if (problem()) {
          <p class="ds-error" role="alert">{{ problem() }}</p>
        }
        @if (canComment()) {
          <form (ngSubmit)="add()">
            <div class="ds-field">
              <label for="ic-body">Add a comment</label>
              <textarea id="ic-body" name="icBody" rows="3" [(ngModel)]="draft"></textarea>
              <!-- CPS-009: speech to text. -->
              <ccwis-dictation-button field="Add a comment" (heard)="draft = dictate(draft, $event)" />
            </div>
            <button type="submit" class="ds-btn small" [disabled]="busy() || draft.trim().length < 2">
              <ds-icon name="add" [size]="18" /> Add the comment
            </button>
          </form>
        }
        <ul class="comments">
          @for (c of report().comments ?? []; track c.id) {
            <li>
              <p class="who">
                <strong>{{ c.authorName }}</strong> <span class="ds-muted">{{ when(c.createdAt) }}</span>
              </p>
              <p class="body">{{ c.body }}</p>
            </li>
          } @empty {
            <li class="ds-muted">No comments yet.</li>
          }
        </ul>
      </div>
    </section>
  `,
  styles: `
    .comments {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.75rem;
    }
    .who,
    .body {
      margin: 0;
    }
    .body {
      white-space: pre-wrap;
    }
  `,
})
export class IntakeCommentsComponent {
  private readonly api = inject(CcwisApi);
  readonly report = input.required<ReportView>();
  readonly canComment = input(false);
  readonly changed = output<void>();
  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly when = shortDateTime;
  protected draft = '';
  protected readonly dictate = appendDictated;

  protected async add(): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await this.api.intakePost(`reports/${this.report().id}/comments`, { body: this.draft.trim() });
      this.draft = '';
      this.changed.emit();
    } catch (err) {
      this.problem.set(toProblem(err).message);
    } finally {
      this.busy.set(false);
    }
  }
}
