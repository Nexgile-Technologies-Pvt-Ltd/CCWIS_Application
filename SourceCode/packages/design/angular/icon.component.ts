import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * One icon library: the USWDS sprite (engineering-standard §5a). Decorative by default; pass a
 * `label` when the icon carries meaning on its own.
 */
@Component({
  selector: 'ds-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<svg
    class="ds-icon"
    [attr.width]="size()"
    [attr.height]="size()"
    focusable="false"
    [attr.aria-hidden]="label() ? null : 'true'"
    [attr.role]="label() ? 'img' : null"
    [attr.aria-label]="label() || null"
  >
    <use [attr.href]="'assets/uswds/sprite.svg#' + name()"></use>
  </svg>`,
  styles: `
    :host {
      display: inline-flex;
      line-height: 0;
    }
    .ds-icon {
      fill: currentColor;
      flex: none;
    }
  `,
})
export class IconComponent {
  readonly name = input.required<string>();
  readonly size = input<number>(20);
  readonly label = input<string>('');
}
