import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';
import { IconComponent } from '@ccwis/design/angular';
import type { InboxTab } from './approval-columns';

/** One inbox tab: its key, label, icon and count (null: no count shown). */
export interface InboxTabView {
  readonly key: InboxTab;
  readonly label: string;
  readonly icon: string;
  readonly count: number | null;
}

/**
 * Increment 202: the approval inbox's tabs (moved from approvals.component.ts), now with icons and
 * the WAI-ARIA tab keyboard (arrow keys, Home and End, one tab stop). The accessible name stays
 * "<label> (<count>)": the icon is decorative.
 */
@Component({
  selector: 'ccwis-inbox-tabs',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tabs" role="tablist" aria-label="Which approvals" (keydown)="onKey($event)">
      @for (t of tabs(); track t.key) {
        <button
          type="button"
          role="tab"
          [id]="'ap-tab-' + t.key"
          [attr.aria-selected]="selected() === t.key"
          [attr.tabindex]="stop() === t.key ? 0 : -1"
          aria-controls="ap-panel"
          (click)="chosen.emit(t.key)"
        >
          <ds-icon [name]="t.icon" [size]="18" />
          <span>{{ t.label }}{{ t.count === null ? '' : ' (' + t.count + ')' }}</span>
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
      padding: var(--space-2) var(--space-3) 0;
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
      font-weight: 700;
    }
  `,
})
export class InboxTabsComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly tabs = input.required<readonly InboxTabView[]>();
  readonly selected = input.required<InboxTab>();
  readonly chosen = output<InboxTab>();
  /** The one tab stop: the selected tab, or the first when the selected one is not listed. */
  protected readonly stop = computed(() =>
    this.tabs().some((t) => t.key === this.selected()) ? this.selected() : this.tabs()[0]?.key,
  );

  protected onKey(event: KeyboardEvent): void {
    const keys = this.tabs().map((t) => t.key);
    // From the focused tab (keys can arrive faster than the selection re-renders).
    const focused = (event.target as HTMLElement | null)?.id?.replace('ap-tab-', '') as InboxTab | undefined;
    const at = Math.max(0, keys.indexOf(focused && keys.includes(focused) ? focused : this.selected()));
    const next =
      event.key === 'ArrowRight'
        ? (at + 1) % keys.length
        : event.key === 'ArrowLeft'
          ? (at - 1 + keys.length) % keys.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? keys.length - 1
              : -1;
    if (next < 0) return;
    event.preventDefault();
    // The tab exists already: move focus first, then select it (focus never waits for a render).
    const target = keys[next]!;
    this.host.nativeElement.querySelector<HTMLElement>(`#ap-tab-${target}`)?.focus();
    this.chosen.emit(target);
  }
}
