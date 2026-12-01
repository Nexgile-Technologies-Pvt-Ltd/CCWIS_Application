import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  AlertComponent,
  DashboardGridComponent,
  DataGridComponent,
  EmptyStateComponent,
  type GridColumn,
  type GridState,
  IconComponent,
  KpiRowComponent,
  PageHeaderComponent,
  SectionCardComponent,
} from '@ccwis/design/angular';
import { SearchGlanceComponent } from './search-glance.component';
import { foundByType } from './search-figures';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { statusOf } from '../../shared/labels';
import { fallbackSearch, type SearchRow, TYPE_FILTERS, TYPE_LABEL } from './search-fallback';

/**
 * Increment 157 (CJAMS header SEARCH): one search box for people, intakes and cases. It uses the
 * product's global search (increment 140: every hit trimmed by its record's read rule). When the
 * search index is not set up (`available: false`) it falls back to the module APIs.
 *
 * Increment 164: the results page of the header's global search box. The text, the type filter
 * and the page live in the address (`?q=&type=&page=`), so the header box, Back and a shared link
 * all land on the same results. Hits are ranked by the server (number, then name, then text).
 */
@Component({
  selector: 'ccwis-search',
  imports: [
    FormsModule,
    RouterLink,
    PageHeaderComponent,
    DashboardGridComponent,
    DataGridComponent,
    EmptyStateComponent,
    AlertComponent,
    IconComponent,
    KpiRowComponent,
    SectionCardComponent,
    SearchGlanceComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="Search"
      subtitle="Find a person, an intake, a case, a provider or a document by name or number."
      [crumbs]="[{ label: 'Workspace', link: '/app/home' }, { label: 'Search' }]"
      art="documents"
    >
      <!-- Increment 256: search first, then record a new report (intake workers only). -->
      @if (canStartReport) {
        <a class="ds-btn primary" routerLink="/app/intake/new"
          ><ds-icon name="add" [size]="18" /> New report</a
        >
      }
    </ds-page-header>
    <!-- Increment 256 (look kit): the search and the results in the centre, the rail on the right. -->
    <ds-dashboard-grid railLabel="Search at a glance">
      <form class="ds-card box" role="search" aria-label="Search records" (ngSubmit)="submit()">
        <label for="global-q">Name or number</label>
        <div class="row">
          <input
            id="global-q"
            name="q"
            type="search"
            autocomplete="off"
            [(ngModel)]="query"
            [ngModelOptions]="{ standalone: true }"
            aria-describedby="global-q-hint"
          />
          <button type="submit" class="ds-btn primary"><ds-icon name="search" [size]="18" /> Search</button>
          <button type="button" class="ds-btn" (click)="reset()">Reset</button>
        </div>
        <p id="global-q-hint" class="ds-muted hint">
          At least 2 characters: a name, a person, intake or case number, or a date of birth (MM/DD/YYYY).
        </p>
        <fieldset class="types">
          <legend>Show</legend>
          @for (f of filters; track f.value) {
            <label class="type">
              <input
                type="radio"
                name="type"
                [value]="f.value"
                [checked]="type() === f.value"
                (change)="pick(f.value)"
              />
              {{ f.label }}
            </label>
          }
        </fieldset>
        @if (canSeeExpunged) {
          <label class="type expunged">
            <input type="checkbox" name="expunged" [checked]="expunged()" (change)="toggleExpunged()" />
            Show expunged cases
          </label>
        }
      </form>
      @if (tooShort()) {
        <ds-alert type="warning" heading="Type at least 2 characters">Then choose Search.</ds-alert>
      }
      @if (problem(); as p) {
        <ds-alert type="error" heading="Search could not run" [reference]="p.reference">{{
          p.message
        }}</ds-alert>
      }
      @if (fallback()) {
        <ds-alert type="info" heading="Basic search">
          Full-text search is not set up for your agency. Showing people found by name, and intakes and cases
          found by number or name in the lists you can see.
        </ds-alert>
      }
      <p class="sr-only" role="status">{{ status() }}</p>
      @if (searched()) {
        <!-- Increment 197: what was found, by type, then the results in a section card. -->
        <!-- Increment 256: the figures as the kit's tinted tiles; nothing found is an empty state. -->
        @if (state() === 'ready' && rows().length) {
          <ds-kpi-row fit label="Found on this page" [tiles]="found()" />
        }
        <ds-section-card heading="Matches" banded>
          @if (state() === 'ready' && !rows().length) {
            <ds-empty-state title="Nothing found. Check the spelling or try the number." [text]="emptyHelp()">
              @if (type()) {
                <button type="button" class="ds-btn" (click)="pick('')">Show all types</button>
              }
            </ds-empty-state>
          } @else {
            <ds-data-grid
              caption="Search results"
              [columns]="columns"
              [rows]="rows()"
              [state]="state()"
              [searchable]="false"
              [filterable]="false"
              emptyMessage="Nothing found. Check the spelling or try the number."
            />
          }
        </ds-section-card>
        @if (page() > 1 || hasMore()) {
          <nav class="pager" aria-label="Search result pages">
            <button type="button" class="ds-btn" [disabled]="page() === 1" (click)="goTo(page() - 1)">
              Previous page
            </button>
            <span>Page {{ page() }}</span>
            <button type="button" class="ds-btn" [disabled]="!hasMore()" (click)="goTo(page() + 1)">
              Next page
            </button>
          </nav>
        }
      }
      <ccwis-search-glance rail />
    </ds-dashboard-grid>
  `,
  styles: `
    /* Phase 2: a roomier search card, a full-height query box and the types as pill choices. */
    .box {
      padding: var(--space-5);
    }
    label[for='global-q'] {
      display: block;
      font-weight: 700;
      margin-bottom: 0.35rem;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .row input {
      flex: 1 1 18rem;
      min-height: 2.75rem;
      font: inherit;
      font-size: var(--text-md, 1rem);
      padding: 0 var(--space-3);
      border: 1px solid var(--control-border, var(--border));
      border-radius: var(--control-radius, 4px);
      background: var(--surface);
      color: var(--text);
    }
    .row .ds-btn {
      min-height: 2.75rem;
    }
    .hint {
      margin: var(--space-2) 0 0;
      font-size: var(--text-sm);
    }
    .types {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      border: 0;
      border-top: 1px solid var(--line-soft);
      margin: var(--space-4) 0 0;
      padding: var(--space-4) 0 0;
    }
    .types legend {
      float: left;
      width: 100%;
      font-weight: 700;
      padding: 0;
      margin-bottom: var(--space-2);
    }
    .type {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
    }
    .types .type {
      min-height: 2.25rem;
      padding: 0 var(--space-3) 0 var(--space-2);
      border: 1px solid var(--line);
      border-radius: var(--radius-pill, 999px);
      background: var(--surface);
      cursor: pointer;
    }
    .types .type:hover {
      background: var(--hover);
    }
    .types .type:has(input:checked) {
      border-color: var(--primary);
      background: var(--primary-subtle);
      font-weight: 600;
    }
    .types .type input {
      margin: 0;
    }
    .expunged {
      margin-top: var(--space-3);
    }
    .pager {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      margin-top: 0.75rem;
    }
  `,
})
export class SearchComponent {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly filters = TYPE_FILTERS;
  protected query = '';
  protected readonly type = signal('');
  /**
   * Increment 172 (CJAMS SuperUserExpungement "Show Expunged Cases"): only for holders of
   * investigation.expunged.read; the server checks the permission again.
   */
  protected readonly canSeeExpunged = this.session.can('investigation.expunged.read', 'read');
  protected readonly expunged = signal(false);
  /** Increment 256: the header's primary action, for those who may record a report. */
  protected readonly canStartReport = this.session.can('intake.report.use', 'use');
  protected readonly page = signal(1);
  protected readonly hasMore = signal(false);
  protected readonly rows = signal<SearchRow[]>([]);
  protected readonly state = signal<GridState>('ready');
  protected readonly searched = signal(false);
  protected readonly fallback = signal(false);
  protected readonly tooShort = signal(false);
  protected readonly status = signal('');
  protected readonly problem = signal<ApiProblem | null>(null);
  /** Increment 197: the results on this page by type (search-fallback.ts, unit tested). */
  protected readonly found = computed(() => foundByType(this.rows()));
  protected readonly columns: GridColumn<SearchRow>[] = [
    // Increment 256 (look kit): the type and the status as pills (the words carry the meaning).
    { key: 't', label: 'Type', value: (r) => TYPE_LABEL[r.type], pill: () => 'neutral' },
    { key: 'n', label: 'Name or number', value: (r) => r.title, link: (r) => r.link },
    { key: 'd', label: 'Details', value: (r) => r.detail },
    {
      key: 's',
      label: 'Status',
      value: (r) => (r.status ? statusOf(r.status).label : '—'),
      pill: (r) => (r.status ? statusOf(r.status).tone : null),
    },
  ];
  /** Increment 256: the empty state's help line. */
  protected readonly emptyHelp = computed(() =>
    this.type()
      ? 'Only one type is shown. Show all types to look again.'
      : 'Try fewer words, or a person, intake or case number.',
  );

  constructor() {
    const sub = this.route.queryParamMap.subscribe((params) => {
      this.query = params.get('q') ?? '';
      this.type.set(TYPE_FILTERS.some((f) => f.value === params.get('type')) ? params.get('type')! : '');
      this.page.set(Math.max(1, Number(params.get('page')) || 1));
      this.expunged.set(this.canSeeExpunged && params.get('expunged') === 'true');
      if (this.query.trim()) void this.run();
    });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  }

  protected submit(): void {
    this.navigate(1);
  }

  protected pick(type: string): void {
    this.type.set(type);
    if (this.searched()) this.navigate(1);
  }

  protected toggleExpunged(): void {
    this.expunged.update((v) => !v);
    if (this.searched()) this.navigate(1);
  }

  protected goTo(page: number): void {
    this.navigate(page);
  }

  protected reset(): void {
    this.query = '';
    this.type.set('');
    this.rows.set([]);
    this.searched.set(false);
    this.fallback.set(false);
    this.tooShort.set(false);
    this.problem.set(null);
    this.status.set('');
    void this.router.navigate([], { relativeTo: this.route, queryParams: {} });
  }

  /** The search goes through the address, so Back and the header box land on the same results. */
  private navigate(page: number): void {
    const q = this.query.trim();
    this.tooShort.set(q.length < 2);
    if (q.length < 2) return;
    const now = this.route.snapshot.queryParamMap;
    const same =
      now.get('q') === q &&
      (now.get('type') ?? '') === this.type() &&
      (Number(now.get('page')) || 1) === page &&
      (now.get('expunged') === 'true') === this.expunged();
    // The same search again (Search pressed twice): run it, the address does not change.
    if (same) {
      void this.run();
      return;
    }
    const queryParams = {
      q,
      ...(this.type() ? { type: this.type() } : {}),
      ...(page > 1 ? { page } : {}),
      ...(this.expunged() ? { expunged: 'true' } : {}),
    };
    void this.router.navigate([], { relativeTo: this.route, queryParams });
  }

  private async run(): Promise<void> {
    const q = this.query.trim();
    this.problem.set(null);
    this.tooShort.set(q.length < 2);
    if (q.length < 2) return;
    this.searched.set(true);
    this.state.set('loading');
    try {
      const result = await this.api.globalSearch(q, this.type(), this.page(), this.expunged());
      this.fallback.set(!result.available);
      const rows = result.available
        ? result.hits.map((h) => ({
            type: h.type,
            title: h.title,
            detail: h.summary,
            link: h.link,
            status: '',
          }))
        : (await fallbackSearch(this.api, this.session, q, this.expunged())).filter(
            (r) => !this.type() || r.type === this.type(),
          );
      this.rows.set(rows);
      this.hasMore.set(result.available && result.hasMore === true);
      this.status.set(rows.length ? `${rows.length} results on page ${this.page()}.` : 'Nothing found.');
      this.state.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.state.set('error');
    }
  }
}
