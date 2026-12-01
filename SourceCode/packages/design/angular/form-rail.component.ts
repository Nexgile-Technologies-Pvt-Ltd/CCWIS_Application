import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { FormRailModel, RailApproval, RailFollowUp } from './form-stepper';
import { IconComponent } from './icon.component';

/**
 * Increment 203 (D form notes): the form's right rail, for the `[rail]` slot of `ds-record-layout`.
 * It shows the renderer's live model (`<ds-form-renderer #form>` then `[model]="form.rail()"`):
 * the score and scored level or the decision, the steps done, and every missing required answer as
 * a button that jumps to it (`(jump)="form.jumpTo($event)"`); and the host's linked follow-ups and
 * approval trail. Words and icons carry each state, never colour alone.
 */
@Component({
  selector: 'ds-form-rail',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let m = model();
    @if (m.score; as s) {
      <section class="block" [attr.aria-labelledby]="ids + '-score'">
        <p class="h" role="heading" [attr.aria-level]="level()" [id]="ids + '-score'">Live score</p>
        <dl class="figures">
          @for (t of s.totals; track t.label) {
            <div>
              <dt>{{ t.label }}</dt>
              <dd>{{ t.value }}</dd>
            </div>
          }
          @if (s.level) {
            <div>
              <dt>Level</dt>
              <dd>{{ s.level }}</dd>
            </div>
          }
        </dl>
      </section>
    }
    @if (m.decision; as d) {
      <section class="block" [attr.aria-labelledby]="ids + '-decision'">
        <p class="h" role="heading" [attr.aria-level]="level()" [id]="ids + '-decision'">{{ d.label }}</p>
        <p>{{ d.value ?? 'Not decided yet' }}</p>
      </section>
    }
    <section class="block" [attr.aria-labelledby]="ids + '-missing'">
      <p class="h" role="heading" [attr.aria-level]="level()" [id]="ids + '-missing'">
        Missing required answers ({{ m.missing.length }})
      </p>
      <p class="muted">{{ m.stepsDone }} of {{ m.stepsTotal }} steps complete</p>
      @if (m.missing.length) {
        <ul class="list">
          @for (x of m.missing; track x.field) {
            <li>
              <button type="button" class="link" (click)="jump.emit(x.field)">
                <ds-icon name="error_outline" [size]="16" />
                <span
                  >{{ x.text }}<span class="muted"> ({{ x.step }})</span></span
                >
              </button>
            </li>
          }
        </ul>
      } @else {
        <p><ds-icon name="check_circle" [size]="16" /> Nothing missing</p>
      }
    </section>
    @if (followUps().length) {
      <section class="block" [attr.aria-labelledby]="ids + '-follow'">
        <p class="h" role="heading" [attr.aria-level]="level()" [id]="ids + '-follow'">Linked follow-ups</p>
        <ul class="list">
          @for (f of followUps(); track f.key) {
            <li>
              <ds-icon [name]="f.done ? 'check_circle' : 'arrow_forward'" [size]="16" />
              <span
                >{{ f.label }}<span class="sr-only">: {{ f.done ? 'done' : 'to do' }}</span>
                @if (f.detail) {
                  <span class="muted"> {{ f.detail }}</span>
                }
                @if (f.action && !f.done) {
                  <button type="button" class="link start" (click)="follow.emit(f.key)">
                    {{ f.action }}<span class="sr-only">: {{ f.label }}</span>
                  </button>
                }
              </span>
            </li>
          }
        </ul>
      </section>
    }
    @if (trail().length) {
      <section class="block" [attr.aria-labelledby]="ids + '-trail'">
        <p class="h" role="heading" [attr.aria-level]="level()" [id]="ids + '-trail'">Approval trail</p>
        <ol class="list">
          @for (a of trail(); track a.key) {
            <li>
              <span>
                <strong>{{ a.action }}</strong> {{ a.actor }} <span class="muted">{{ a.at }}</span>
                @if (a.comment) {
                  <span class="comment">{{ a.comment }}</span>
                }
              </span>
            </li>
          }
        </ol>
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .block {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--surface);
      padding: var(--space-3);
      margin-bottom: var(--space-3);
    }
    .h {
      font-weight: 700;
      margin: 0 0 var(--space-2);
    }
    p {
      margin: 0 0 var(--space-1);
    }
    .muted {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .figures {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2) var(--space-4);
      margin: 0;
    }
    .figures dt {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .figures dd {
      margin: 0;
      font-weight: 700;
      font-size: 1.25rem;
    }
    .list {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .list li {
      display: flex;
      gap: var(--space-2);
      align-items: flex-start;
      padding: var(--space-1) 0;
    }
    .link {
      font: inherit;
      display: flex;
      gap: var(--space-2);
      align-items: flex-start;
      text-align: left;
      min-height: 1.5rem;
      background: none;
      border: 0;
      padding: 0;
      color: var(--primary-dark);
      text-decoration: underline;
      cursor: pointer;
    }
    .comment {
      display: block;
      font-style: italic;
    }
    .start {
      margin-top: var(--space-1);
    }
  `,
})
export class FormRailComponent {
  readonly model = input.required<FormRailModel>();
  readonly followUps = input<readonly RailFollowUp[]>([]);
  readonly trail = input<readonly RailApproval[]>([]);
  /** The heading level of each block (default 3). */
  readonly level = input<number>(3);
  /** A missing answer was chosen: the host calls the renderer's `jumpTo` with it. */
  readonly jump = output<string>();
  /** Increment 205: a linked follow-up's action was chosen (its key); the host starts it. */
  readonly follow = output<string>();

  protected readonly ids = `fr${Math.random().toString(36).slice(2, 8)}`;
}
