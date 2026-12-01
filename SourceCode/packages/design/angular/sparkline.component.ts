import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Trend sparkline (increment 192, "Role dashboards"): a small line of recent values with the last
 * value as text. The picture is an image with a spoken summary (first, last, highest), so the trend
 * never depends on seeing the line.
 */
@Component({
  selector: 'ds-sparkline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <figure class="spark">
      <figcaption>
        <span class="label">{{ label() }}</span>
        <span class="last">{{ last() }}</span>
      </figcaption>
      <svg viewBox="0 0 100 32" preserveAspectRatio="none" role="img" [attr.aria-label]="summary()">
        <polyline class="area" [attr.points]="area()" />
        <polyline class="line" [attr.points]="points()" />
      </svg>
      @if (caption()) {
        <span class="caption">{{ caption() }}</span>
      }
    </figure>
  `,
  styles: `
    :host {
      display: block;
    }
    .spark {
      margin: 0;
    }
    figcaption {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: var(--space-2);
    }
    .label {
      font-size: var(--text-sm);
      font-weight: 600;
    }
    .last {
      font-size: var(--text-lg);
      font-weight: 700;
    }
    svg {
      display: block;
      width: 100%;
      height: 2.5rem;
      margin-top: var(--space-1);
    }
    .line {
      fill: none;
      stroke: var(--primary);
      stroke-width: 2;
      vector-effect: non-scaling-stroke;
    }
    .area {
      fill: var(--primary-subtle);
      stroke: none;
    }
    .caption {
      font-size: var(--text-xs);
      color: var(--muted);
    }
  `,
})
export class SparklineComponent {
  readonly label = input.required<string>();
  readonly values = input.required<readonly number[]>();
  /** What the values are, e.g. "Reports per day, last 14 days". */
  readonly caption = input<string>('');
  protected readonly last = computed(() => this.values().at(-1) ?? 0);
  private readonly xy = computed(() => {
    const v = this.values();
    const max = Math.max(1, ...v);
    const step = v.length > 1 ? 100 / (v.length - 1) : 100;
    return v.map((n, i) => [Math.round(i * step * 10) / 10, Math.round((30 - (n / max) * 28) * 10) / 10]);
  });
  protected readonly points = computed(() =>
    this.xy()
      .map(([x, y]) => `${x},${y}`)
      .join(' '),
  );
  protected readonly area = computed(() => {
    const p = this.xy();
    return p.length ? `0,32 ${this.points()} ${p.at(-1)?.[0] ?? 100},32` : '';
  });
  protected readonly summary = computed(() => {
    const v = this.values();
    if (!v.length) return `${this.label()}: no data yet`;
    return `${this.label()}${this.caption() ? ` (${this.caption()})` : ''}: from ${v[0]} to ${v.at(-1)}, highest ${Math.max(...v)}`;
  });
}
