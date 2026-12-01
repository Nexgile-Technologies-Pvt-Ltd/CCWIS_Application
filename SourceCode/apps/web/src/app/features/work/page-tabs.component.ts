import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';
import { IconComponent, tabKeyIndex } from '@ccwis/design/angular';

/** One page tab: its key, label and icon. */
export interface PageTab {
  readonly key: string;
  readonly label: string;
  readonly icon: string;
}

/**
 * Mockups 2026-11-06 (My Team): a page's tabs with icons, the WAI-ARIA tab keyboard (arrow keys,
 * Home and End, one tab stop) and the underline of the approval inbox's tabs (increment 202). Each
 * tab controls `<idPrefix>-panel`, which the page labels with `<idPrefix>-tab-<key>`.
 */
@Component({
  selector: 'ccwis-page-tabs',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tabs" role="tablist" [attr.aria-label]="label()" (keydown)="onKey($event)">
      @for (t of tabs(); track t.key) {
        <button
          type="button"
          role="tab"
          [id]="idPrefix() + '-tab-' + t.key"
          [attr.aria-selected]="selected() === t.key"
          [attr.tabindex]="stop() === t.key ? 0 : -1"
          [attr.aria-controls]="idPrefix() + '-panel'"
          (click)="chosen.emit(t.key)"
        >
          <ds-icon [name]="t.icon" [size]="18" />
          <span>{{ t.label }}</span>
        </button>
      }
    </div>
  `,
  styles: `
    .tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      border-bottom: 1px solid var(--border);
      margin-bottom: var(--space-4);
    }
    button {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      min-height: var(--target-min, 2.75rem);
      font: inherit;
      background: none;
      border: 0;
      border-bottom: 0.25rem solid transparent;
      padding: 0.6rem 0.8rem;
      cursor: pointer;
      color: var(--text);
    }
    button[aria-selected='true'] {
      border-bottom-color: var(--primary);
      color: var(--primary);
      font-weight: 700;
    }
  `,
})
export class PageTabsComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly tabs = input.required<readonly PageTab[]>();
  readonly selected = input.required<string>();
  readonly label = input.required<string>();
  readonly idPrefix = input.required<string>();
  readonly chosen = output<string>();
  protected readonly stop = computed(() =>
    this.tabs().some((t) => t.key === this.selected()) ? this.selected() : this.tabs()[0]?.key,
  );

  protected onKey(event: KeyboardEvent): void {
    const keys = this.tabs().map((t) => t.key);
    const focused = (event.target as HTMLElement | null)?.id?.replace(`${this.idPrefix()}-tab-`, '');
    const at = Math.max(0, keys.indexOf(focused && keys.includes(focused) ? focused : this.selected()));
    const next = tabKeyIndex(event.key, at, keys.length);
    if (next < 0) return;
    event.preventDefault();
    const target = keys[next]!;
    this.host.nativeElement.querySelector<HTMLElement>(`#${this.idPrefix()}-tab-${target}`)?.focus();
    this.chosen.emit(target);
  }
}
