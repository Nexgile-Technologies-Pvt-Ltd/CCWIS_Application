import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IconComponent } from './icon.component';

export interface StageItem {
  readonly label: string;
  readonly state: 'done' | 'now' | 'next';
  /** When the stage was reached, in words (shown under a done stage when the page knows it). */
  readonly date?: string;
}

const SPOKEN: Readonly<Record<StageItem['state'], string>> = {
  done: 'done',
  now: 'now',
  next: 'next',
};

/**
 * Stage path (prototype appeal record): done, now and next. 2026-11-06 (record mockup approved by
 * the product owner): a stepper, a line through dots with the labels under them. Done stages are
 * green with a tick, the current stage is in the theme primary and labelled "(Now)", later stages
 * are grey. The state is always in words ("done", "now", "next", for screen readers; "(Now)" on
 * screen, and "(Done)" with the date when the page gives one), never colour alone.
 */
@Component({
  selector: 'ds-stage-path',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol class="path" aria-label="Progress">
      @for (s of stages(); track s.label) {
        <li [class]="s.state" [attr.aria-current]="s.state === 'now' ? 'step' : null">
          <span class="dot" aria-hidden="true">
            @if (s.state === 'done') {
              <ds-icon name="check" [size]="12" />
            }
          </span>
          <span class="state sr-only">{{ spoken[s.state] }}</span>
          <span class="label">{{ s.label }}</span>
          @if (s.state === 'now') {
            <span class="now" aria-hidden="true">(Now)</span>
          } @else if (s.state === 'done') {
            <span class="when"
              ><span aria-hidden="true">(Done)</span>
              @if (s.date) {
                {{ s.date }}
              }
            </span>
          }
        </li>
      }
    </ol>
  `,
  styles: `
    :host {
      display: block;
      --stage-now: var(--primary);
    }
    /* Phase 2: the path sits on a quiet band of the surface, part of the record frame. */
    .path {
      list-style: none;
      margin: 0 0 var(--space-4);
      padding: var(--space-3) var(--space-2);
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: 1fr;
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: var(--radius-card);
      box-shadow: var(--elev-card);
    }
    li {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding: 0 var(--space-1);
      font-size: var(--text-sm);
      color: var(--muted);
    }
    /* The line through the dots: each stage draws the segment to its right. */
    li::before {
      content: '';
      position: absolute;
      top: 0.55rem;
      left: 0;
      right: 0;
      height: 0.2rem;
      background: var(--border);
    }
    li:first-child::before {
      left: 50%;
    }
    li:last-child::before {
      right: 50%;
    }
    li.done::before {
      background: var(--success);
    }
    li.now::before {
      background: linear-gradient(to right, var(--stage-now) 50%, var(--border) 50%);
    }
    li.now:first-child::before,
    li.now:last-child::before {
      background: var(--stage-now);
    }
    .dot {
      position: relative;
      z-index: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 1.3rem;
      height: 1.3rem;
      border-radius: 50%;
      border: 2px solid var(--border);
      background: var(--surface);
      color: var(--bg);
    }
    li.done .dot {
      background: var(--success);
      border-color: var(--success);
    }
    /* Unified pass: the current stage reads first: a filled target ring with a soft halo. */
    li.now .dot {
      width: 1.5rem;
      height: 1.5rem;
      margin-top: -0.1rem;
      border: 0.15rem solid var(--stage-now);
      background: var(--stage-now);
      box-shadow:
        inset 0 0 0 0.2rem var(--surface),
        0 0 0 0.25rem var(--primary-subtle);
    }
    li.next .label {
      color: var(--muted);
    }
    .label {
      margin-top: var(--space-2);
      line-height: var(--leading-tight);
    }
    li.done .label {
      color: var(--success);
    }
    li.now .label,
    .now {
      font-weight: 700;
      color: var(--stage-now);
    }
    .now,
    .when {
      font-size: var(--text-xs);
    }
    .when {
      color: var(--muted);
    }
    @media (max-width: 40rem) {
      .path {
        grid-auto-flow: row;
        gap: var(--space-2);
        padding: var(--space-3);
      }
      li {
        flex-direction: row;
        gap: var(--space-2);
        text-align: left;
      }
      /* Unified pass: on a phone the stages stack with a connecting line down the dots. */
      li {
        align-items: center;
        min-height: 1.5rem;
      }
      li::before,
      li:first-child::before,
      li:last-child::before {
        top: 1rem;
        bottom: calc(-1 * var(--space-2) - 0.25rem);
        left: calc(var(--space-1) + 0.55rem);
        right: auto;
        width: 0.2rem;
        height: auto;
      }
      li:last-child::before {
        display: none;
      }
      li.now::before {
        background: var(--border);
      }
      li.now .dot {
        margin-top: 0;
      }
      .label {
        margin-top: 0;
      }
    }
  `,
})
export class StagePathComponent {
  readonly stages = input.required<readonly StageItem[]>();
  protected readonly spoken = SPOKEN;
}
