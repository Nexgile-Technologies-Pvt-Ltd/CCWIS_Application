import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from './icon.component';

let next = 0;

export interface MetaItem {
  readonly label: string;
  readonly value: string;
  /** 2026-11-06 (record mockup): the fact links to its record (the case's report). */
  readonly link?: string | readonly unknown[];
}

/**
 * Record header (prototype "Case 360" and appeal ribbons): eyebrow chips, title, key facts and the
 * primary actions where the user looks first ("What can I do? What should I do next?").
 *
 * Slots: `eyebrow` (pills), `media` (increment 255: a photo or avatar left of the title, hidden
 * when empty) and the default slot (actions).
 *
 * Increment 258 (look kit append): `level` draws the title as an h2 or h3 for a record shown
 * inside another page (an ICPC request on the case page, which has its own h1), and `headingId`
 * gives that heading an id (for `aria-labelledby` and section-menu links). The default is the h1.
 *
 * 2026-11-06 (record mockup approved by the product owner): one card with the accent top border;
 * the record icon (`icon`, decorative), the title with its subtitle and the pills on one line; the
 * facts in an even grid with column dividers (a fact may link, `MetaItem.link`); the actions in one
 * row at the right. Colours come from the selected theme only (`accent` picks its primary or its
 * highlight role for the top border and icon); filled actions keep the theme's primary.
 * The `more` slot holds the less-used actions behind a "More" button (a disclosure, not a
 * menu role, so a form inside works), keeping the action row on one line; choosing a button or
 * link inside closes it, as do Escape and a click elsewhere. Hidden when the slot is empty. Named
 * "More", not "More actions": a section's "Actions" button would share the words.
 *
 * Unified pass (D8, mockup board "Record details"): from 64rem the actions sit on the title line at
 * the right (CSS grid areas; the DOM and the keyboard order are unchanged), wrapping below the title
 * on phones as before. The facts use the record summary label/value style shared with the record
 * pages' `.ds-dl` read views: a quiet sentence-case label over a strong value.
 */
@Component({
  selector: 'ds-record-header',
  imports: [NgTemplateOutlet, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.ds-record]': "accent() === 'highlight'",
    '(document:click)': 'outside($event)',
    '(document:keydown.escape)': 'escape()',
  },
  template: `
    <section class="ribbon" [class.highlight]="accent() === 'highlight'" [attr.aria-label]="title()">
      <div class="lead">
        <div class="media"><ng-content select="[media]" /></div>
        @if (icon()) {
          <span class="rec-icon"><ds-icon [name]="icon()" [size]="26" /></span>
        }
        <div class="head">
          @switch (level()) {
            @case (2) {
              <h2 class="title" [attr.id]="headingId() || null">
                <ng-container *ngTemplateOutlet="titleText" />
              </h2>
            }
            @case (3) {
              <h3 class="title" [attr.id]="headingId() || null">
                <ng-container *ngTemplateOutlet="titleText" />
              </h3>
            }
            @default {
              <h1 class="title" [attr.id]="headingId() || null">
                <ng-container *ngTemplateOutlet="titleText" />
              </h1>
            }
          }
          <div class="eyebrow"><ng-content select="[eyebrow]" /></div>
        </div>
      </div>
      @if (meta().length) {
        <dl class="meta">
          @for (m of meta(); track m.label) {
            <div>
              <dt>{{ m.label }}</dt>
              <!-- The value sits in its own element, so the whitespace around it is dropped and
                   the text of the fact is exactly its value. -->
              <dd>
                @if (m.link) {
                  <a [routerLink]="m.link">{{ m.value }}</a>
                } @else {
                  <span>{{ m.value }}</span>
                }
              </dd>
            </div>
          }
        </dl>
      }
      <div class="actions">
        <ng-content />
        <div class="more">
          <button
            type="button"
            class="ds-btn more-toggle"
            [attr.aria-expanded]="moreOpen()"
            [attr.aria-controls]="moreId"
            (click)="moreOpen.set(!moreOpen())"
          >
            More <ds-icon [name]="moreOpen() ? 'expand_less' : 'expand_more'" [size]="18" />
          </button>
          <div class="ds-more-menu" [id]="moreId" [hidden]="!moreOpen()" (click)="picked($event)">
            <ng-content select="[more]" />
          </div>
        </div>
      </div>
    </section>
    <ng-template #titleText>
      {{ title() }}
      @if (subtitle()) {
        <span class="sub">{{ subtitle() }}</span>
      }
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
    }
    .ribbon {
      border: 1px solid var(--line);
      border-top: 0.25rem solid var(--primary);
      border-radius: var(--radius-card);
      padding: var(--space-4) var(--space-5);
      margin-bottom: var(--density-gap);
      background: var(--surface);
      box-shadow: var(--elev-card, var(--elev-1));
    }
    /* Increment 224: the theme's highlight role. */
    .ribbon.highlight {
      border-top-color: var(--highlight);
    }
    .lead {
      display: flex;
      gap: var(--space-3);
      align-items: center;
    }
    /* Phase 2: the record icon on a quiet tile, so the identity reads as one unit. */
    .rec-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: none;
      width: 2.75rem;
      height: 2.75rem;
      border-radius: var(--radius-md);
      background: var(--primary-subtle);
      color: var(--primary);
    }
    .highlight .rec-icon {
      color: var(--highlight);
      background: var(--surface-raised);
    }
    /* The title, its subtitle and the pills on one line, wrapping when narrow. */
    .head {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) var(--space-3);
    }
    .title {
      margin: 0;
      font-size: var(--text-2xl);
      font-weight: 700;
      letter-spacing: -0.015em;
      line-height: var(--leading-tight);
    }
    .sub {
      font-size: var(--text-md);
      font-weight: 500;
      letter-spacing: 0;
      color: var(--muted);
      margin-left: var(--space-2);
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .eyebrow {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      align-items: center;
    }
    .media:empty,
    .eyebrow:empty {
      display: none;
    }
    /* Phase 2: the facts in an inset panel, an even grid with a divider BETWEEN columns. Each fact
       draws its left divider 1px outside itself and the panel clips the first column's, so a short
       last row never ends on a dangling rule. Labels in small caps. */
    .meta {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 10.5rem), 1fr));
      gap: var(--space-4) 0;
      margin: var(--space-4) 0 0;
      padding: var(--space-3) 0;
      background: var(--surface-raised);
      border: 1px solid var(--line-soft);
      border-radius: var(--radius-md);
      overflow: hidden;
    }
    .meta div {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
      min-width: 0;
      margin-left: -1px;
      padding: 0 var(--space-4);
      border-left: 1px solid var(--line);
    }
    .meta dt {
      color: var(--muted);
      font-size: var(--text-sm);
      font-weight: 500;
      line-height: var(--leading-tight);
    }
    .meta dd {
      margin: 0;
      font-weight: 600;
      color: var(--text);
      line-height: var(--leading-tight);
      overflow-wrap: anywhere;
      font-variant-numeric: tabular-nums;
    }
    .meta a {
      color: var(--link);
    }
    /* The actions in one row at the right, under a rule. */
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      justify-content: flex-end;
      align-items: center;
      margin-top: var(--space-4);
    }
    .actions:empty {
      display: none;
    }
    /* Unified pass (D8): from 64rem the actions on the title line, the facts full width below. */
    @media (min-width: 64rem) {
      .ribbon {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        grid-template-areas:
          'lead actions'
          'meta meta';
        column-gap: var(--space-5);
        align-items: center;
      }
      .lead {
        grid-area: lead;
        min-width: 0;
      }
      .meta {
        grid-area: meta;
      }
      .actions {
        grid-area: actions;
        margin-top: 0;
        max-width: 36rem;
        align-self: center;
      }
    }
    .more {
      position: relative;
    }
    .more:has(.ds-more-menu:empty) {
      display: none;
    }
    .ds-more-menu {
      position: absolute;
      right: 0;
      top: calc(100% + var(--space-1));
      z-index: 40;
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
      min-width: 14rem;
      padding: var(--space-2);
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      box-shadow: var(--elev-2);
    }
    .ds-more-menu[hidden] {
      display: none;
    }
    @media (max-width: 40rem) {
      .ribbon {
        padding: var(--space-4) var(--space-3) var(--space-3);
      }
      .title {
        font-size: var(--text-xl);
      }
      .sub {
        display: block;
        margin: var(--space-1) 0 0;
        /* Phase 2: long subtitles (case number and period) wrap on a phone instead of widening the page. */
        white-space: normal;
      }
      .lead {
        flex-direction: column;
        align-items: flex-start;
        gap: var(--space-3);
      }
      /* Without a photo, the small record icon stays beside the title. */
      .lead:has(> .media:empty) {
        flex-direction: row;
      }
      .rec-icon {
        width: 2.25rem;
        height: 2.25rem;
      }
      .meta {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .meta div {
        padding: 0 var(--space-3);
      }
      .actions {
        justify-content: stretch;
      }
    }
  `,
})
export class RecordHeaderComponent {
  readonly title = input.required<string>();
  readonly subtitle = input<string>('');
  readonly meta = input<readonly MetaItem[]>([]);
  /** Increment 224: the top accent; 'highlight' is the theme's highlight role. */
  readonly accent = input<'primary' | 'highlight'>('primary');
  /** Increment 258: the title's heading level (1 by default; 2 or 3 inside another page). */
  readonly level = input<1 | 2 | 3>(1);
  /** Increment 258: the id of the title heading, or none. */
  readonly headingId = input<string>('');
  /** 2026-11-06 (record mockup): the record's icon before the title (decorative); none by default. */
  readonly icon = input<string>('');

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly moreId = `ds-more-${++next}`;
  protected readonly moreOpen = signal(false);

  protected outside(e: Event): void {
    if (this.moreOpen() && !this.host.nativeElement.querySelector('.more')?.contains(e.target as Node))
      this.moreOpen.set(false);
  }

  protected escape(): void {
    if (!this.moreOpen()) return;
    this.moreOpen.set(false);
    this.host.nativeElement.querySelector<HTMLElement>('.more-toggle')?.focus();
  }

  /** A button or link chosen in the menu closes it (its own action runs as before). */
  protected picked(e: Event): void {
    if ((e.target as HTMLElement).closest('a, button')) this.moreOpen.set(false);
  }
}
