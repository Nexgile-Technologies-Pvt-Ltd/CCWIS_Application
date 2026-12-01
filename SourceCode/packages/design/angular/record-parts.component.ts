import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from './icon.component';
import type { Tone } from './status-chip.component';

export interface StepItem {
  readonly key: string;
  readonly label: string;
  /** Increment 203: the step's icon (USWDS sprite name), shown after the number. */
  readonly icon?: string;
  /** Increment 203: a short status in words under the label (e.g. "2 required answers missing"). */
  readonly hint?: string;
}

/**
 * Guided steps (prototype "Guided intake"): numbered, current marked, completed ticked. Increment
 * 203: a step can carry an icon and a status hint (the form renderer's stepper mode).
 */
@Component({
  selector: 'ds-stepper',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav [attr.aria-label]="label()">
      <ol>
        @for (s of steps(); track s.key; let i = $index) {
          <li>
            <button
              type="button"
              [attr.aria-current]="s.key === current() ? 'step' : null"
              (click)="selected.emit(s.key)"
            >
              <span class="num" [class.done]="done().includes(s.key)">
                @if (done().includes(s.key)) {
                  <ds-icon name="check" [size]="14" />
                } @else {
                  {{ i + 1 }}
                }
              </span>
              @if (s.icon) {
                <ds-icon class="step-icon" [name]="s.icon" [size]="18" />
              }
              <span class="text">
                <span>{{ s.label }}</span>
                @if (s.hint) {
                  <span class="hint">{{ s.hint }}</span>
                }
              </span>
              @if (done().includes(s.key)) {
                <span class="sr-only">(complete)</span>
              }
            </button>
          </li>
        }
      </ol>
    </nav>
  `,
  styles: `
    ol {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
    button {
      font: inherit;
      display: flex;
      gap: 0.6rem;
      align-items: center;
      width: 100%;
      text-align: left;
      background: none;
      border: 0;
      padding: 0.45rem 0.5rem;
      border-radius: var(--radius-md);
      color: var(--text);
      cursor: pointer;
    }
    button[aria-current='step'] {
      background: color-mix(in srgb, var(--primary) 10%, var(--bg));
      font-weight: 700;
      /* --primary-dark, not -darker: -darker is a fill in the dark themes, unreadable as text. */
      color: var(--primary-dark);
    }
    .num {
      width: 1.5rem;
      height: 1.5rem;
      border-radius: 50%;
      border: 2px solid var(--muted);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 0.8rem;
      flex: none;
    }
    .num.done {
      border-color: var(--success);
      background: var(--success);
      color: var(--bg);
    }
    .step-icon {
      color: var(--muted);
    }
    .text {
      display: flex;
      flex-direction: column;
    }
    .hint {
      font-size: 0.8rem;
      font-weight: 400;
      color: var(--muted);
    }
    @media (max-width: 760px) {
      ol {
        flex-direction: row;
        overflow-x: auto;
      }
      button {
        white-space: nowrap;
      }
    }
  `,
})
export class StepperComponent {
  readonly steps = input.required<readonly StepItem[]>();
  readonly current = input.required<string>();
  readonly done = input<readonly string[]>([]);
  /** Increment 203: the navigation landmark's name (default "Steps"). */
  readonly label = input<string>('Steps');
  readonly selected = output<string>();
}

export interface CheckItem {
  readonly label: string;
  readonly met: boolean;
  readonly detail: string;
  /** Increment 154: shown but never required (a CJAMS checklist item without an asterisk). */
  readonly optional?: boolean;
  /** Increment 244: the item's due state (requirement checklists); without it, met or not met. */
  readonly state?: CheckState;
  /** Increment 244: the due line in words, e.g. "Due Nov 9, 2026" or "3 days overdue". */
  readonly due?: string;
  /** Increment 244: with a key the label is a button, and `picked` emits the key. */
  readonly key?: string;
  /** Increment 244: otherwise a route to the record behind the item, with query parameters. */
  readonly link?: readonly unknown[];
  readonly query?: Readonly<Record<string, string>>;
}

/**
 * Increment 244 (out-of-home checklists): the due states of a requirement checklist item. Every
 * state is shown in words beside the item (never colour alone); "not tracked yet" and "no access"
 * say honestly that the product cannot tell, so they are never shown as done or overdue.
 */
export type CheckState =
  'done' | 'due' | 'due-soon' | 'overdue' | 'not-applicable' | 'not-tracked' | 'no-access';

export const CHECK_STATES: Readonly<Record<CheckState, { label: string; icon: string; tone: Tone }>> = {
  done: { label: 'Done', icon: 'check_circle', tone: 'success' },
  due: { label: 'To do', icon: 'radio_button_unchecked', tone: 'info' },
  'due-soon': { label: 'Due soon', icon: 'schedule', tone: 'warning' },
  overdue: { label: 'Overdue', icon: 'error', tone: 'error' },
  'not-applicable': { label: 'Not applicable', icon: 'do_not_disturb', tone: 'neutral' },
  'not-tracked': { label: 'Not tracked yet', icon: 'remove_circle', tone: 'neutral' },
  'no-access': { label: 'No access', icon: 'lock', tone: 'neutral' },
};

/** Checklist with live ticks (completion prerequisites). */
@Component({
  selector: 'ds-checklist',
  imports: [IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="checks">
      @for (c of items(); track c.label) {
        <li [class.met]="c.met" [attr.data-state]="c.state ?? null">
          <span class="mark"
            ><ds-icon
              [name]="c.state ? states[c.state].icon : c.met ? 'check' : 'radio_button_unchecked'"
              [size]="20"
          /></span>
          <span class="text">
            <span class="label">
              @if (c.key) {
                <button type="button" class="go" (click)="picked.emit(c.key)">{{ c.label }}</button>
              } @else if (c.link) {
                <a [routerLink]="c.link" [queryParams]="c.query ?? null">{{ c.label }}</a>
              } @else {
                {{ c.label }}
              }
              @if (c.optional) {
                <span class="optional">(not required)</span>
              }
              @if (!c.state) {
                <span class="sr-only">: {{ c.met ? 'done' : 'not done' }}</span>
              }
            </span>
            <span class="detail">{{ c.detail }}</span>
            @if (c.state) {
              <span class="due">
                <span [class]="'pill tone-' + states[c.state].tone">{{ states[c.state].label }}</span>
                @if (c.due) {
                  <span class="when">{{ c.due }}</span>
                }
              </span>
            }
          </span>
        </li>
      }
    </ul>
  `,
  styles: `
    .checks {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      display: flex;
      gap: 0.6rem;
      padding: 0.45rem 0;
      border-bottom: 1px solid var(--border);
    }
    li:last-child {
      border-bottom: 0;
    }
    .mark {
      color: var(--muted);
    }
    li.met .mark {
      color: var(--success);
    }
    .text {
      display: flex;
      flex-direction: column;
    }
    .label {
      font-weight: 600;
    }
    .detail {
      color: var(--muted);
      font-size: 0.875rem;
    }
    /* Increment 244: due states. The mark's colour repeats the words in the pill beside it. */
    li[data-state='overdue'] .mark {
      color: var(--error);
    }
    li[data-state='due-soon'] .mark {
      color: var(--warning);
    }
    li[data-state='due'] .mark {
      color: var(--info);
    }
    li[data-state='done'] .mark {
      color: var(--success);
    }
    .go {
      font: inherit;
      font-weight: 600;
      color: var(--link);
      text-decoration: underline;
      text-align: left;
      background: none;
      border: 0;
      padding: 0;
      min-height: 1.5rem;
      cursor: pointer;
    }
    .label a {
      color: var(--link);
    }
    .due {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-1) var(--space-2);
      margin-top: 0.15rem;
      font-size: var(--text-xs);
    }
    .pill {
      font-weight: 700;
      border-radius: var(--radius-pill);
      padding: 0.05rem 0.5rem;
      border: 1px solid var(--border);
      background: var(--surface-sunken);
      color: var(--text);
      white-space: nowrap;
    }
    .pill.tone-success {
      border-color: var(--success);
      background: var(--success-subtle);
    }
    .pill.tone-info {
      border-color: var(--info);
      background: var(--info-subtle);
    }
    .pill.tone-warning {
      border-color: var(--warning);
      background: var(--warning-subtle);
    }
    .pill.tone-error {
      border-color: var(--error);
      background: var(--error-subtle);
    }
    .when {
      color: var(--muted);
    }
  `,
})
export class ChecklistComponent {
  readonly items = input.required<readonly CheckItem[]>();
  /** Increment 244: the key of an item whose label button was chosen. */
  readonly picked = output<string>();
  protected readonly states = CHECK_STATES;
}

/** Small tone badge (e.g. "IR", "Investigation open"); text always present. */
@Component({
  selector: 'ds-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="badge" [class]="'badge tone-' + tone()"><ng-content /></span>`,
  styles: `
    .badge {
      display: inline-block;
      font-size: 0.8rem;
      font-weight: 700;
      border-radius: 6px;
      padding: 0.05rem 0.5rem;
      border: 1px solid var(--border);
      background: var(--bg-alt);
      color: var(--text);
    }
    .tone-info {
      border-color: var(--info);
    }
    .tone-success {
      border-color: var(--success);
    }
    .tone-warning {
      border-color: var(--warning);
    }
    .tone-error {
      border-color: var(--error);
    }
  `,
})
export class BadgeComponent {
  readonly tone = input<Tone>('neutral');
}

export const toneIcon: Record<Tone, string> = {
  error: 'priority_high',
  warning: 'schedule',
  info: 'arrow_forward',
  success: 'check',
  neutral: 'info_outline',
};
