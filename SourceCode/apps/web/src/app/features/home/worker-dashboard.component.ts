import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  type OnInit,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import { type GridColumn, type GridState, IconComponent, shortDateTime } from '@ccwis/design/angular';
import type { CaseRow, ServiceCaseRow } from '../../core/api/ccwis-api';
import { SessionService } from '../../core/session/session.service';
import { CodeLabels, statusOf } from '../../shared/labels';
import { caseProgramText } from '../../shared/case-program';
import { CasePanelComponent } from './case-panel.component';
import { adoptionCaseColumns, isAdoptionRow } from './adoption-case-columns';
import { SubsidyNoticesStore } from './subsidy-notices.service';

/** CJAMS lists a CPS case under Closed once the response is completed (appeals come after). */
const CPS_CLOSED = new Set(['completed', 'appeal', 'appeal-decided', 'expunged', 'cancelled']);
const SERVICE_CLOSED = new Set(['closed', 'cancelled']);
const dateTime = (v: string | null | undefined) => (v ? shortDateTime(v) : 'NA');
const or = (v: string | null | undefined) => v || '—';

type ListKey = 'ir' | 'my-svc' | 'ar' | 'adp';

/**
 * Increment 157 (CJAMS caseworker dashboard, video 1 f0003 and f0076; video 3 f0438): the worker's
 * service cases, IR cases and AR cases, each in its own panel with the CJAMS columns.
 *
 * Mockups 2026-11-06 ("Assigned Case Lists", approved): the three lists are tabs of one card, as
 * pill buttons with each list's open count ("My IR Cases (3)"), on the Workspace's "My Cases" tab
 * (`framed` off) and on the My Cases page (`framed`: the card with its heading and total). Each
 * list keeps its own columns, search, Open / Closed choice, export and pager, and its state while
 * another is shown; a row also has an Open button and its status as a pill.
 */
@Component({
  selector: 'ccwis-worker-dashboard',
  imports: [CasePanelComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section [class]="framed() ? 'ds-card lists' : 'lists bare'" aria-labelledby="case-lists-h">
      <header>
        <h2 id="case-lists-h" [class.sr-only]="!framed()" [attr.aria-level]="framed() ? null : 3">
          Assigned Case Lists
        </h2>
        @if (framed()) {
          <span class="total"
            >Total: <strong>{{ openTotal() }} {{ openTotal() === 1 ? 'case' : 'cases' }}</strong></span
          >
        }
      </header>
      <div class="body">
        <div class="pills" role="group" aria-label="Which case list">
          @for (l of lists(); track l.key) {
            <button
              type="button"
              class="pill-btn"
              [attr.aria-pressed]="chosen() === l.key"
              (click)="list.set(l.key)"
            >
              <ds-icon name="folder_open" [size]="16" /> {{ l.title }} ({{ l.open }})
            </button>
          }
        </div>
        @if (canService()) {
          <div [hidden]="chosen() !== 'my-svc'">
            <ccwis-case-panel
              key="my-svc"
              title="My Service Case"
              [columns]="serviceColumns"
              [rows]="otherServiceCases()"
              [state]="serviceState()"
              [isClosed]="serviceClosed"
              [numberOf]="serviceNumber"
            />
          </div>
        }
        @if (canCps()) {
          <div [hidden]="chosen() !== 'ir'">
            <ccwis-case-panel
              key="ir"
              title="My IR Cases"
              openLabel="In Progress"
              [columns]="cpsColumns"
              [rows]="irCases()"
              [isClosed]="cpsClosed"
              [numberOf]="cpsNumber"
            />
          </div>
          <div [hidden]="chosen() !== 'ar'">
            <ccwis-case-panel
              key="ar"
              title="My AR Cases"
              openLabel="In Progress"
              [columns]="cpsColumns"
              [rows]="arCases()"
              [isClosed]="cpsClosed"
              [numberOf]="cpsNumber"
            />
          </div>
        }
        <!-- Increment 284 (ADP4-35): the worker's adoption cases; shown even when empty, as in the video. -->
        @if (canService()) {
          <div [hidden]="chosen() !== 'adp'">
            <ccwis-case-panel
              key="adp"
              title="My Adoption Cases"
              openLabel="In Progress"
              [columns]="adoptionColumns"
              [rows]="adoptionCases()"
              [isClosed]="serviceClosed"
              [numberOf]="serviceNumber"
            />
          </div>
        }
      </div>
    </section>
  `,
  styles: `
    :host {
      display: block;
    }
    .lists > header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
    }
    .lists:not(.bare) > header {
      padding: var(--space-3) var(--space-4);
      background: var(--surface-raised);
      border-bottom: 1px solid var(--border);
    }
    .lists {
      min-width: 0;
      overflow: hidden;
    }
    .lists.bare > header {
      margin-bottom: var(--space-2);
    }
    h2 {
      margin: 0;
      font-size: var(--text-lg);
    }
    .total {
      font-size: var(--text-xs);
      color: var(--muted);
    }
    .lists:not(.bare) .body {
      padding: var(--space-3) var(--space-4) var(--space-4);
    }
    .pills {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      margin-bottom: var(--space-3);
      min-width: 0;
    }
    .pill-btn {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-height: 2.25rem;
      padding: 0 var(--space-3);
      font: inherit;
      font-size: var(--text-sm);
      font-weight: 600;
      color: var(--text);
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-pill);
      cursor: pointer;
    }
    .pill-btn:focus-visible {
      outline: 3px solid var(--focus);
      outline-offset: 2px;
    }
    .pill-btn:hover {
      background: var(--surface-sunken);
    }
    .pill-btn[aria-pressed='true'] {
      color: var(--primary-dark);
      font-weight: 700;
      background: var(--primary-subtle);
      border-color: var(--primary);
    }
    .pill-btn ds-icon {
      flex: 0 0 auto;
    }
    [hidden] {
      display: none;
    }
    @media (max-width: 35rem) {
      .lists:not(.bare) .body {
        padding: var(--space-3);
      }
      .pills {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
      }
      .pill-btn {
        justify-content: flex-start;
        min-height: var(--target-min);
        white-space: normal;
        text-align: left;
      }
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  `,
})
export class WorkerDashboardComponent implements OnInit {
  protected readonly session = inject(SessionService);
  private readonly codes = inject(CodeLabels);
  private readonly router = inject(Router);
  private readonly notices = inject(SubsidyNoticesStore);
  /** Every CPS case of the worker, closed ones too. */
  readonly cases = input<readonly CaseRow[]>([]);
  /** Every service case of the worker, closed ones too. */
  readonly serviceCases = input<readonly ServiceCaseRow[]>([]);
  /** Increment 199: 'error' when the service cases could not be loaded (not an empty caseload). */
  readonly serviceState = input<GridState>('ready');
  /** Mockups 2026-11-06: the card with its visible heading and total (the My Cases page). */
  readonly framed = input(false, { transform: booleanAttribute });

  protected readonly canService = computed(() => this.session.can('casework.case.read', 'read'));
  protected readonly canCps = computed(() => this.session.can('investigation.case.read', 'read'));
  protected readonly irCases = computed(() => this.cases().filter((c) => c.pathway !== 'ar'));
  protected readonly arCases = computed(() => this.cases().filter((c) => c.pathway === 'ar'));
  /** Increment 284 (ADP4-35): adoption cases have their own list, as in the video. */
  protected readonly adoptionCases = computed(() => this.serviceCases().filter(isAdoptionRow));
  protected readonly otherServiceCases = computed(() => this.serviceCases().filter((c) => !isAdoptionRow(c)));
  /** The next annual reviews (the notices read), once the worker has an adoption case. */
  protected readonly loadReviews = effect(() => {
    if (this.adoptionCases().length) untracked(() => void this.notices.load());
  });
  private readonly reviews = computed(
    () => new Map((this.notices.view()?.nextReviews ?? []).map((r) => [r.caseId, r.dueOn])),
  );
  protected readonly cpsClosed = (c: CaseRow) => CPS_CLOSED.has(c.status);
  protected readonly serviceClosed = (c: ServiceCaseRow) => SERVICE_CLOSED.has(c.status);
  protected readonly cpsNumber = (c: CaseRow) => c.caseNumber;
  protected readonly serviceNumber = (c: ServiceCaseRow) => c.caseNumber;

  /** The lists this user may read, in the mockup's order, with their open (not closed) counts. */
  protected readonly lists = computed(() => [
    ...(this.canCps()
      ? [
          {
            key: 'ir' as ListKey,
            title: 'My IR Cases',
            open: this.irCases().filter((c) => !this.cpsClosed(c)).length,
          },
        ]
      : []),
    ...(this.canService()
      ? [
          {
            key: 'my-svc' as ListKey,
            title: 'My Service Case',
            open: this.otherServiceCases().filter((c) => !this.serviceClosed(c)).length,
          },
        ]
      : []),
    ...(this.canCps()
      ? [
          {
            key: 'ar' as ListKey,
            title: 'My AR Cases',
            open: this.arCases().filter((c) => !this.cpsClosed(c)).length,
          },
        ]
      : []),
    ...(this.canService()
      ? [
          {
            key: 'adp' as ListKey,
            title: 'My Adoption Cases',
            open: this.adoptionCases().filter((c) => !this.serviceClosed(c)).length,
          },
        ]
      : []),
  ]);
  protected readonly openTotal = computed(() => this.lists().reduce((n, l) => n + l.open, 0));
  protected readonly list = signal<ListKey | null>(null);
  protected readonly chosen = computed(() => this.list() ?? this.lists()[0]?.key ?? null);

  private openColumn<T extends { id: string; caseNumber: string }>(path: string): GridColumn<T> {
    return {
      key: 'open',
      label: 'Action',
      value: () => '',
      sortable: false,
      filterable: false,
      action: {
        label: () => 'Open',
        run: (c) => void this.router.navigateByUrl(`${path}/${c.id}`),
        ariaLabel: (c) => `Open case ${c.caseNumber}`,
      },
    };
  }

  protected readonly serviceColumns: GridColumn<ServiceCaseRow>[] = [
    {
      key: 'n',
      label: 'Case number',
      value: (c) => c.caseNumber,
      link: (c) => `/app/casework/cases/${c.id}`,
    },
    { key: 'h', label: 'Head of household', value: (c) => or(c.headOfHousehold) },
    {
      key: 'p',
      label: 'Program area',
      value: (c) =>
        [
          // Increment 276 (GAP3-18, GAP4-23): "Guardianship assistance, Out of Home".
          caseProgramText(c, (k) => this.codes.label('program-area', k)),
          this.codes.label('sub-program-area', c.subProgramArea),
        ]
          .filter(Boolean)
          .join(' / '),
    },
    {
      key: 's',
      label: 'Start date & time',
      value: (c) => dateTime(c.openedAt),
      sortValue: (c) => c.openedAt,
    },
    {
      key: 'e',
      label: 'End date & time',
      value: (c) => dateTime(c.closedAt),
      sortValue: (c) => c.closedAt ?? '',
    },
    {
      key: 'st',
      label: 'Status',
      value: (c) => statusOf(c.status).label,
      pill: (c) => statusOf(c.status).tone,
    },
    { key: 'j', label: 'Jurisdiction', value: (c) => or(c.jurisdiction) },
    { key: 'a', label: 'Assignment type', value: (c) => or(c.assignmentType) },
    this.openColumn<ServiceCaseRow>('/app/casework/cases'),
  ];

  protected readonly adoptionColumns = adoptionCaseColumns(
    (id) => this.reviews().get(id) ?? null,
    this.openColumn<ServiceCaseRow>('/app/casework/cases'),
  );

  protected readonly cpsColumns: GridColumn<CaseRow>[] = [
    {
      key: 'n',
      label: 'Case number',
      value: (c) => c.caseNumber,
      link: (c) => `/app/investigation/cases/${c.id}`,
    },
    {
      key: 't',
      label: 'Type',
      value: (c) => (c.purpose ? this.codes.label('intake-purpose', c.purpose) : '—'),
    },
    { key: 'f', label: 'Focus', value: (c) => or(c.focus) },
    { key: 'h', label: 'Head of household', value: (c) => or(c.headOfHousehold) },
    {
      key: 'r',
      label: 'Intake received date & time',
      value: (c) => dateTime(c.intakeReceivedAt),
      sortValue: (c) => c.intakeReceivedAt ?? '',
    },
    {
      key: 's',
      label: 'Start date & time',
      value: (c) => dateTime(c.startedAt),
      sortValue: (c) => c.startedAt,
    },
    {
      key: 'a',
      label: 'Accepted date & time',
      value: (c) => dateTime(c.acceptedAt),
      sortValue: (c) => c.acceptedAt ?? '',
    },
    {
      key: 'st',
      label: 'Status',
      value: (c) => statusOf(c.status).label,
      pill: (c) => statusOf(c.status).tone,
    },
    { key: 'j', label: 'Jurisdiction', value: (c) => or(c.jurisdiction) },
    this.openColumn<CaseRow>('/app/investigation/cases'),
  ];

  ngOnInit(): void {
    void this.codes.load('program-area', 'sub-program-area', 'intake-purpose').catch(() => undefined);
  }
}
