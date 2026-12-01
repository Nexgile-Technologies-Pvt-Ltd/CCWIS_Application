import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IconComponent } from '@ccwis/design/angular';

/**
 * Increment 164 (application header "Global search", model2 app-header): one box in the header on
 * every page. Enter or the button opens the search results page with the text; the results page
 * runs the search (global search, increment 140 trimming) and offers the type filters. The box is
 * not a form field of the page (standalone): search text is never "unsaved changes" (increment 110).
 * Increment 224: wider, with the shortcut hint; Ctrl+K or Cmd+K focuses it (app.component.ts).
 */
@Component({
  selector: 'ccwis-global-search-box',
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="box" role="search" aria-label="Global search" (ngSubmit)="go()">
      <button type="submit" class="go" aria-label="Find records">
        <ds-icon name="search" [size]="20" />
      </button>
      <label for="header-q" class="sr-only">Search all records</label>
      <input
        id="header-q"
        name="q"
        type="search"
        autocomplete="off"
        placeholder="Search by name, report ID, case ID, or person ID…"
        aria-keyshortcuts="Control+K Meta+K"
        [(ngModel)]="query"
        [ngModelOptions]="{ standalone: true }"
      />
      <kbd class="hint" aria-hidden="true">Ctrl + K</kbd>
    </form>
  `,
  styles: `
    :host {
      display: block;
    }
    /* Increment 224 (intake redesign): a wide white box on the dark header, the search icon first
       and the Ctrl+K hint last (Ctrl+K or Cmd+K focuses it from anywhere, app.component.ts). */
    .box {
      display: flex;
      align-items: center;
      background: var(--bg);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      overflow: hidden;
    }
    input {
      flex: 1;
      min-width: 0;
      font: inherit;
      font-size: var(--text-sm);
      min-height: 2.5rem;
      padding: 0.25rem 0.5rem 0.25rem 0;
      border: 0;
      background: transparent;
      color: var(--text);
    }
    input::placeholder {
      color: var(--muted);
    }
    .go {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 2.5rem;
      min-height: 2.5rem;
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
    }
    .go:hover {
      color: var(--text);
    }
    .hint {
      flex: none;
      margin-right: 0.4rem;
      padding: 0.1rem 0.4rem;
      font: inherit;
      font-size: var(--text-xs);
      color: var(--muted);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      white-space: nowrap;
    }
    /* Narrow screens: the hint folds (touch keyboards have no Ctrl). */
    @media (max-width: 63.99rem) {
      .hint {
        display: none;
      }
    }
    input:focus-visible,
    .go:focus-visible {
      outline: 3px solid var(--focus);
      outline-offset: -3px;
    }
  `,
})
export class GlobalSearchBoxComponent {
  private readonly router = inject(Router);
  protected query = '';

  protected go(): void {
    const q = this.query.trim();
    void this.router.navigate(['/app/search'], { queryParams: q ? { q } : {} });
    this.query = '';
  }
}
