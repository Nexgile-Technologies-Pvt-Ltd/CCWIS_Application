import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Tone } from './status-chip.component';

/** One slice of a donut. */
export interface DonutSlice {
  readonly key: string;
  readonly label: string;
  readonly count: number;
  readonly tone: Tone;
}

const R = 15.915_494; // circumference 100, so a slice's length is its percentage

/**
 * Donut summary (increment 224, intake redesign): a ring of counts with the total in the middle and
 * a legend of every slice with its count and share. The legend is the text alternative: the ring is
 * hidden from assistive technology, the legend is a real list, so nothing depends on colour alone.
 * Slices use the tone tokens; an empty donut shows the total 0 and the legend only.
 */
@Component({
  selector: 'ds-donut',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="donut">
      <div class="ring">
        <svg viewBox="0 0 42 42" aria-hidden="true" focusable="false">
          <circle class="track" cx="21" cy="21" [attr.r]="r" />
          @for (s of arcs(); track s.key) {
            <circle
              [class]="'arc tone-' + s.tone"
              cx="21"
              cy="21"
              [attr.r]="r"
              [attr.stroke-dasharray]="s.length + ' ' + (100 - s.length)"
              [attr.stroke-dashoffset]="25 - s.offset"
            />
          }
        </svg>
        <span class="centre" aria-hidden="true">
          <span class="total">{{ total() }}</span>
          <span class="unit">{{ unit() }}</span>
        </span>
      </div>
      <ul class="legend" [attr.aria-label]="label() + ': ' + total() + ' ' + unit()">
        @for (s of slices(); track s.key) {
          <li>
            <span [class]="'dot tone-' + s.tone" aria-hidden="true"></span>
            <span class="name">{{ s.label }}</span>
            <span class="n">{{ s.count }} ({{ share(s.count) }}%)</span>
          </li>
        }
      </ul>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .donut {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      flex-wrap: wrap;
    }
    .ring {
      position: relative;
      width: 7rem;
      height: 7rem;
      flex: none;
    }
    svg {
      width: 100%;
      height: 100%;
      transform: rotate(0deg);
    }
    circle {
      fill: none;
      stroke-width: 5;
    }
    .track {
      stroke: var(--surface-sunken);
    }
    .arc.tone-error,
    .dot.tone-error {
      stroke: var(--error);
      background: var(--error);
    }
    .arc.tone-warning,
    .dot.tone-warning {
      stroke: var(--warning);
      background: var(--warning);
    }
    .arc.tone-success,
    .dot.tone-success {
      stroke: var(--success);
      background: var(--success);
    }
    .arc.tone-info,
    .dot.tone-info {
      stroke: var(--info);
      background: var(--info);
    }
    .arc.tone-neutral,
    .dot.tone-neutral {
      stroke: var(--muted);
      background: var(--muted);
    }
    /* The total sits on its own disc inside the ring, so its text is read against the surface. */
    .centre {
      position: absolute;
      inset: 15%;
      text-align: center;
      border-radius: 50%;
      background: var(--surface);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      line-height: 1.1;
    }
    .total {
      font-size: var(--text-2xl);
      font-weight: 700;
    }
    .unit {
      font-size: 0.6875rem;
      color: var(--muted);
    }
    .legend {
      list-style: none;
      margin: 0;
      padding: 0;
      flex: 1;
      min-width: 8rem;
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      font-size: var(--text-sm);
    }
    li {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }
    .dot {
      width: 0.7rem;
      height: 0.7rem;
      border-radius: 50%;
      flex: none;
    }
    .name {
      flex: 1;
    }
    .n {
      font-weight: 700;
      white-space: nowrap;
    }
  `,
})
export class DonutComponent {
  /** What the donut counts, e.g. "Workload summary"; names the legend list. */
  readonly label = input.required<string>();
  readonly slices = input.required<readonly DonutSlice[]>();
  /** The word under the total, e.g. "Total tasks". */
  readonly unit = input<string>('Total');
  protected readonly r = R;
  protected readonly total = computed(() => this.slices().reduce((n, s) => n + s.count, 0));
  protected readonly arcs = computed(() => {
    const total = this.total();
    let offset = 0;
    return this.slices()
      .filter((s) => s.count > 0 && total > 0)
      .map((s) => {
        const length = (s.count / total) * 100;
        const arc = { key: s.key, tone: s.tone, length, offset };
        offset += length;
        return arc;
      });
  });
  protected share(n: number): number {
    const t = this.total();
    return t ? Math.round((n / t) * 100) : 0;
  }
}
