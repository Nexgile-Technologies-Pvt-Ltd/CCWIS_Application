import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * The CCWIS loader (increment 81): the CCWIS icon, gently pulsing, with a status message for
 * screen readers. Every loading state uses it. Motion stops for users who prefer reduced motion.
 */
@Component({
  selector: 'ds-loader',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="loader" role="status" aria-live="polite" [class.inline]="inline()">
      <img [src]="icon()" alt="" [width]="inline() ? 28 : 56" [height]="inline() ? 28 : 56" />
      <span>{{ label() }}</span>
    </div>
  `,
  styles: `
    .loader {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.5rem;
      padding: 1.5rem;
      color: var(--muted);
    }
    .loader.inline {
      flex-direction: row;
      justify-content: flex-start;
      padding: 0.5rem 0;
    }
    img {
      animation: ds-pulse 1.4s ease-in-out infinite;
    }
    @keyframes ds-pulse {
      0%,
      100% {
        transform: scale(0.92);
        opacity: 0.75;
      }
      50% {
        transform: scale(1.05) rotate(8deg);
        opacity: 1;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      img {
        animation: none;
      }
    }
  `,
})
export class LoaderComponent {
  readonly label = input<string>('Loading…');
  readonly inline = input<boolean>(false);
  /** The app serves the CCWIS icon at this path (apps/web/public/brand). */
  readonly icon = input<string>('brand/ccwis-icon.svg');
}
