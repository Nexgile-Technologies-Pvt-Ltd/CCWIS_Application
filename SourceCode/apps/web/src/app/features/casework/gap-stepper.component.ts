import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent, kitTone } from '@ccwis/design/angular';
import type { GapStep, GapStepKey } from '../../core/api/guardianship-types';
import { GAP_STEP_ICONS, gapStepRoute, stepDone, stepStatusText } from './guardianship-steps';

/**
 * Increment 268 (GAP1-18, GAP1-27): the guardianship planning stepper, seven steps in the video's
 * order (Application, Agreement, Disclosure checklist, Closing checklist, Subsidy rate, Annual
 * review, Suspension). Each step is a link to its page with its number, icon, name and status in
 * words; the current step has `aria-current="step"`. A locked step can still be opened: it says
 * which step to complete first. Horizontal on a wide screen, two columns on a tablet, a list on a
 * phone.
 */
@Component({
  selector: 'ccwis-gap-stepper',
  imports: [IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav class="stepper" aria-label="Guardianship planning steps">
      <ol>
        @for (s of steps(); track s.key) {
          @let st = status(s);
          <li [class.current]="s.key === current()" [class.done]="done(s)">
            <a
              [routerLink]="route(s.key)"
              [attr.aria-current]="s.key === current() ? 'step' : null"
              [attr.aria-describedby]="'gst-' + s.key"
            >
              <span class="num" aria-hidden="true">
                @if (done(s)) {
                  <ds-icon name="check" [size]="14" />
                } @else {
                  {{ s.order }}
                }
              </span>
              <span class="text">
                <span class="name"><ds-icon [name]="icon(s.key)" [size]="16" />{{ s.label }}</span>
                <span [id]="'gst-' + s.key" [class]="'ds-pill tone-' + tone(st.tone)">
                  @if (st.text === 'Locked') {
                    <ds-icon name="lock" [size]="12" />
                  }
                  {{ st.text }}
                </span>
              </span>
            </a>
          </li>
        }
      </ol>
    </nav>
  `,
  styles: `
    :host {
      display: block;
      margin-bottom: var(--space-4);
    }
    ol {
      list-style: none;
      margin: 0;
      padding: var(--space-2);
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: var(--space-1);
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: var(--radius-card);
      box-shadow: var(--elev-card);
    }
    a {
      display: flex;
      gap: var(--space-2);
      align-items: flex-start;
      height: 100%;
      box-sizing: border-box;
      padding: var(--space-2);
      border-radius: var(--radius-card);
      border-bottom: 0.2rem solid transparent;
      color: var(--text);
      text-decoration: none;
    }
    a:hover {
      background: var(--surface-raised, var(--bg));
    }
    a:focus-visible {
      outline: 0.15rem solid var(--focus);
      outline-offset: 0.1rem;
    }
    .current a {
      border-bottom-color: var(--primary);
      background: var(--primary-subtle);
    }
    .num {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 1.5rem;
      height: 1.5rem;
      border-radius: 50%;
      border: 2px solid var(--border);
      font-size: var(--text-xs);
      font-weight: 700;
    }
    .done .num {
      background: var(--success);
      border-color: var(--success);
      color: var(--bg);
    }
    .current .num {
      border-color: var(--primary);
      color: var(--primary);
    }
    .text {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
      min-width: 0;
    }
    .name {
      display: inline-flex;
      gap: var(--space-1);
      align-items: center;
      font-size: var(--text-sm);
      font-weight: 600;
      line-height: var(--leading-tight);
    }
    .current .name {
      color: var(--primary);
    }
    .ds-pill {
      align-self: flex-start;
      font-size: var(--text-xs);
    }
    @media (max-width: 80rem) {
      ol {
        grid-template-columns: repeat(4, minmax(0, 1fr));
      }
    }
    @media (max-width: 48rem) {
      ol {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    @media (max-width: 30rem) {
      ol {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class GapStepperComponent {
  readonly caseId = input.required<string>();
  readonly guardianshipId = input.required<string>();
  readonly steps = input.required<readonly GapStep[]>();
  readonly current = input.required<GapStepKey>();
  protected readonly status = stepStatusText;
  protected readonly done = stepDone;
  protected readonly tone = kitTone;

  protected route(step: GapStepKey): string[] {
    return gapStepRoute(this.caseId(), this.guardianshipId(), step);
  }

  protected icon(step: GapStepKey) {
    return GAP_STEP_ICONS[step];
  }
}
