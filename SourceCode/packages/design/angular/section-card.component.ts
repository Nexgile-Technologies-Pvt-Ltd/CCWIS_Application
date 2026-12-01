import { booleanAttribute, ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { IconComponent } from './icon.component';

let next = 0;

/**
 * Section card (increment 192, docs/design/ux-redesign-2026-11.md "Record page anatomy"): one titled
 * card for a record section or a rail widget. A heading (level 2 or 3), optional header actions
 * (`[actions]`) and a body. `collapsible` turns the heading into a disclosure button (progressive
 * disclosure); `dense` is the tighter rail variant.
 */
@Component({
  selector: 'ds-section-card',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.dense]': 'dense()', '[class.banded]': 'banded()' },
  template: `
    <section class="card" [attr.aria-labelledby]="hid">
      <header>
        @if (level() === 3) {
          <h3 [id]="hid">
            @if (collapsible()) {
              <button
                type="button"
                class="toggle"
                [attr.aria-expanded]="open()"
                [attr.aria-controls]="bid"
                (click)="open.set(!open())"
              >
                <ds-icon [name]="open() ? 'expand_less' : 'expand_more'" [size]="20" />{{ heading() }}
              </button>
            } @else {
              {{ heading() }}
            }
          </h3>
        } @else {
          <h2 [id]="hid">
            @if (collapsible()) {
              <button
                type="button"
                class="toggle"
                [attr.aria-expanded]="open()"
                [attr.aria-controls]="bid"
                (click)="open.set(!open())"
              >
                <ds-icon [name]="open() ? 'expand_less' : 'expand_more'" [size]="20" />{{ heading() }}
              </button>
            } @else {
              {{ heading() }}
            }
          </h2>
        }
        @if (count() !== null) {
          <span class="count">{{ count() }}</span>
        }
        <span class="actions"><ng-content select="[actions]" /></span>
      </header>
      <div class="body" [id]="bid" [hidden]="collapsible() && !open()">
        <ng-content />
      </div>
    </section>
  `,
  styles: `
    :host {
      display: block;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      box-shadow: var(--elev-1);
      overflow: hidden;
    }
    header {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      padding: var(--space-3) var(--space-4);
      border-bottom: 1px solid var(--border);
    }
    h2,
    h3 {
      margin: 0;
      font-size: var(--text-lg);
      line-height: var(--leading-tight);
    }
    .count {
      font-size: var(--text-xs);
      font-weight: 700;
      border-radius: var(--radius-pill);
      padding: 0.05rem 0.5rem;
      background: var(--surface-sunken);
      color: var(--text);
    }
    /* 2026-11-06 (record mockup): in a record's rail the count reads "Household (2)". */
    :host-context(.ds-record) .count {
      padding: 0;
      background: none;
      font-size: inherit;
    }
    :host-context(.ds-record) .count::before {
      content: '(';
    }
    :host-context(.ds-record) .count::after {
      content: ')';
    }
    .actions {
      margin-left: auto;
      display: inline-flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    .actions:empty {
      display: none;
    }
    .toggle {
      font: inherit;
      color: inherit;
      background: none;
      border: 0;
      padding: 0;
      display: inline-flex;
      /* A long heading wraps: the chevron stays beside its first line (global alignment pass). */
      align-items: flex-start;
      gap: var(--space-1);
      cursor: pointer;
      text-align: left;
      min-height: 1.5rem;
    }
    .toggle ds-icon {
      flex: none;
      margin-top: 0.05em;
    }
    .body {
      padding: var(--space-3) var(--space-4) var(--space-4);
    }
    /* Increment 251 (look kit): the light blue heading band of a record section card; on a record
       page (.ds-record, 2026-11-06 mockup) the quieter raised surface. */
    :host(.banded) header {
      background: var(--ds-band, var(--primary-subtle));
      border-bottom-color: var(--ds-band-border, color-mix(in srgb, var(--primary) 25%, var(--bg)));
    }
    :host(.dense) header {
      padding: var(--space-2) var(--space-3);
    }
    :host(.dense) h2,
    :host(.dense) h3 {
      font-size: var(--text-md);
    }
    :host(.dense) .body {
      padding: var(--space-2) var(--space-3) var(--space-3);
    }
  `,
})
export class SectionCardComponent {
  readonly heading = input.required<string>();
  readonly level = input<2 | 3>(2);
  /** A count beside the heading (e.g. people or alerts); null for none. */
  readonly count = input<number | null>(null);
  readonly collapsible = input(false, { transform: booleanAttribute });
  readonly dense = input(false, { transform: booleanAttribute });
  /** Increment 251 (look kit): the heading on the light blue band (record section cards). */
  readonly banded = input(false, { transform: booleanAttribute });
  readonly open = model(true);
  protected readonly hid = `ds-sc-${++next}-h`;
  protected readonly bid = `ds-sc-${next}-b`;
}
