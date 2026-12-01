import { booleanAttribute, ChangeDetectionStrategy, Component, input } from '@angular/core';

/** The kit's illustrations: original, generic and simple drawings made for this product. */
export type IllustrationName = 'family' | 'documents' | 'calendar' | 'no-results';

/**
 * Increment 251 (look kit, docs/design/look-kit.md): a small set of original, generic SVG
 * illustrations, drawn from circles and rounded shapes for this product (no third-party art).
 * They are decorative only: the host is `aria-hidden`, so a page never relies on them, and they are
 * coloured with theme tokens, so they follow all seven themes (dark and high contrast included).
 *
 * - `family`: two adults and a child, hands joined, on a soft horizon (the page-header art of
 *   increment 224);
 * - `documents`: a stack of papers with a folded corner;
 * - `calendar`: a calendar page with a marked day;
 * - `no-results`: a magnifier over an empty page (empty states).
 *
 * The host is 7.5rem wide; a page sets the width it needs (a header uses 12 to 15rem).
 * `faded` is the quiet page-header variant (part transparent, faded at both ends); otherwise the
 * drawing shows at full strength, for an empty state.
 */
@Component({
  selector: 'ds-illustration',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[class.faded]': 'faded()' },
  template: `
    @switch (name()) {
      @case ('family') {
        <svg viewBox="0 0 240 90" focusable="false" preserveAspectRatio="xMidYMax meet">
          <ellipse class="glow" cx="120" cy="70" rx="120" ry="34" />
          <path class="ground" d="M0 82 Q60 72 120 78 T240 76 V90 H0 Z" />
          <g class="ink">
            <circle cx="92" cy="22" r="7" />
            <rect x="84" y="31" width="16" height="30" rx="7" />
            <rect x="85" y="56" width="6" height="22" rx="3" />
            <rect x="93" y="56" width="6" height="22" rx="3" />
            <circle cx="120" cy="40" r="5.5" />
            <rect x="114" y="47" width="12" height="20" rx="5.5" />
            <rect x="115" y="63" width="4.5" height="15" rx="2.2" />
            <rect x="120.5" y="63" width="4.5" height="15" rx="2.2" />
            <circle cx="148" cy="20" r="7.5" />
            <rect x="139.5" y="29" width="17" height="32" rx="7.5" />
            <rect x="140.5" y="56" width="6.5" height="22" rx="3.2" />
            <rect x="149" y="56" width="6.5" height="22" rx="3.2" />
            <path class="line" d="M99 40 Q108 52 115 52 M125 52 Q134 52 141 40" />
          </g>
        </svg>
      }
      @case ('documents') {
        <svg viewBox="0 0 120 90" focusable="false">
          <ellipse class="glow" cx="60" cy="78" rx="52" ry="10" />
          <rect class="ground" x="30" y="14" width="50" height="62" rx="5" transform="rotate(-8 55 45)" />
          <path class="sheet" d="M44 10 H78 L90 22 V80 H44 Z" />
          <path class="ground" d="M78 10 V22 H90 Z" />
          <path class="line" d="M52 34 H82 M52 44 H82 M52 54 H74 M52 64 H78" />
        </svg>
      }
      @case ('calendar') {
        <svg viewBox="0 0 120 90" focusable="false">
          <ellipse class="glow" cx="60" cy="80" rx="50" ry="9" />
          <rect class="sheet" x="26" y="14" width="68" height="62" rx="7" />
          <rect class="ink" x="26" y="14" width="68" height="16" rx="7" />
          <rect class="ink" x="26" y="22" width="68" height="8" />
          <rect class="ink" x="40" y="8" width="5" height="14" rx="2.5" />
          <rect class="ink" x="75" y="8" width="5" height="14" rx="2.5" />
          <g class="ground">
            <rect x="34" y="38" width="10" height="9" rx="2" />
            <rect x="50" y="38" width="10" height="9" rx="2" />
            <rect x="66" y="38" width="10" height="9" rx="2" />
            <rect x="34" y="54" width="10" height="9" rx="2" />
            <rect x="66" y="54" width="10" height="9" rx="2" />
          </g>
          <circle class="mark" cx="55" cy="58.5" r="7" />
        </svg>
      }
      @default {
        <svg viewBox="0 0 120 90" focusable="false">
          <ellipse class="glow" cx="60" cy="80" rx="50" ry="9" />
          <path class="sheet" d="M30 12 H74 L86 24 V78 H30 Z" />
          <path class="ground" d="M74 12 V24 H86 Z" />
          <path class="line soft" d="M40 32 H70 M40 42 H62" />
          <circle class="lens" cx="70" cy="56" r="13" />
          <path class="line" d="M79 65 L92 78" />
        </svg>
      }
    }
  `,
  styles: `
    :host {
      display: block;
      width: 7.5rem;
    }
    :host(.faded) {
      opacity: 0.55;
      /* Faded at both ends (a mask, not a colour). */
      mask-image: linear-gradient(90deg, transparent, #000 30%, #000 70%, transparent);
    }
    svg {
      display: block;
      width: 100%;
      height: 100%;
    }
    .glow {
      fill: var(--warning-subtle);
    }
    .ground {
      fill: var(--primary-subtle);
    }
    .ink {
      fill: var(--primary-dark);
    }
    .sheet {
      fill: var(--surface);
      stroke: var(--primary-dark);
      stroke-width: 2.5;
      stroke-linejoin: round;
    }
    .mark {
      fill: none;
      stroke: var(--highlight);
      stroke-width: 3;
    }
    .lens {
      fill: var(--surface);
      stroke: var(--primary-dark);
      stroke-width: 4;
    }
    .line {
      fill: none;
      stroke: var(--primary-dark);
      stroke-width: 4;
      stroke-linecap: round;
    }
    .line.soft {
      stroke: var(--primary-light);
    }
  `,
})
export class IllustrationComponent {
  readonly name = input<IllustrationName>('family');
  /** The quiet page-header variant: part transparent and faded at both ends. */
  readonly faded = input(false, { transform: booleanAttribute });
}
