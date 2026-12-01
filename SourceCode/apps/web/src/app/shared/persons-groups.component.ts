import {
  ChangeDetectionStrategy,
  Component,
  computed,
  contentChild,
  inject,
  input,
  type OnInit,
  signal,
  TemplateRef,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { shortDateTime } from '@ccwis/design/angular';
import { CcwisApi, type PersonCardFacts, type QuickPersonLogRow } from '../core/api/ccwis-api';
import { CodeLabels } from './labels';

import { type GroupPerson, groupOf, type PersonGroup, QUICK_ACTIVITY_LABELS } from './person-groups';

export { type GroupPerson, groupOf, type PersonGroup, QUICK_ACTIVITY_LABELS } from './person-groups';

/**
 * CJAMS Persons Involved / Persons sub-tabs (increment 143; video 1 f0022, f0082; video 3 f0028,
 * f0066): Active In Household (n) | Active Others (n) | Inactive (n) | Collateral (n) | Quick Person
 * History. A person is active with an open program assignment (an intake has none, so everyone
 * there is Inactive); Person Role splits the active into In Household and Others; the roles in
 * `person.collateral-roles` make a person Collateral. The page supplies each person's row through a
 * template so its own actions stay with it.
 */
@Component({
  selector: 'ccwis-persons-groups',
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tabs" role="tablist" [attr.aria-label]="label()">
      @for (t of tabs(); track t.key) {
        <button
          type="button"
          role="tab"
          [id]="idPrefix() + '-tab-' + t.key"
          [attr.aria-selected]="shown() === t.key"
          [attr.aria-controls]="idPrefix() + '-panel'"
          (click)="chosen.set(t.key)"
        >
          {{ t.label }}
          <span class="count">{{ t.count }}</span>
        </button>
      }
    </div>
    <div role="tabpanel" [id]="idPrefix() + '-panel'" [attr.aria-labelledby]="idPrefix() + '-tab-' + shown()">
      @if (hint()) {
        <p class="ds-muted hint">{{ hint() }}</p>
      }
      @if (shown() === 'quick' && quickLog(); as log) {
        <!-- Increment 213 (C-1.2): who handled each quick person card, when and how. -->
        <!-- A wide history scrolls in its own box, reachable and named for keyboard users. -->
        <div class="log" role="region" aria-label="Quick person history" tabindex="0">
          <table class="ds-table">
            <caption class="sr-only">
              Quick person history
            </caption>
            <thead>
              <tr>
                <th scope="col">First name</th>
                <th scope="col">Last name</th>
                <th scope="col">User</th>
                <th scope="col">Date and time</th>
                <th scope="col">Activity</th>
              </tr>
            </thead>
            <tbody>
              @for (e of log; track e.id) {
                <tr>
                  <td>{{ e.givenName }}</td>
                  <td>{{ e.familyName }}</td>
                  <td>{{ e.userName || '—' }}</td>
                  <td>{{ when(e.at) }}</td>
                  <td>{{ activity(e) }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="5">No persons added through a quick person card.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else if (shown() === 'quick') {
        <ul class="people">
          @for (q of quickPersons() ?? []; track q.id) {
            <li>
              <span class="who">
                <strong>{{ q.givenName }} {{ q.familyName }}</strong>
                <span class="ds-muted"
                  >{{ roleText(q.roles) }} ·
                  {{ q.resolvedPersonId ? 'Added to Persons involved' : 'Not yet searched' }}</span
                >
              </span>
            </li>
          } @empty {
            <li class="ds-muted empty">No quick persons recorded.</li>
          }
        </ul>
      } @else {
        <ul class="people" [class.cards]="cards() !== undefined">
          @for (p of inGroup(); track p.personId) {
            <li>
              @if (item(); as tpl) {
                <ng-container *ngTemplateOutlet="tpl; context: { $implicit: p }" />
              } @else {
                <span class="who"
                  ><strong>{{ p.name }}</strong
                  ><span class="ds-muted">{{ roleText(p.roles) }}</span></span
                >
              }
            </li>
          } @empty {
            <li class="ds-muted empty">{{ emptyText() }}</li>
          }
        </ul>
      }
    </div>
  `,
  styles: `
    /* Underlined tabs with count pills (the board's record tabs). */
    .tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 0 var(--space-1);
      border-bottom: 1px solid var(--line);
      margin-bottom: var(--space-3);
    }
    .tabs button {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-height: 2.5rem;
      font: inherit;
      font-size: var(--text-sm);
      background: none;
      border: 0;
      border-bottom: 3px solid transparent;
      margin-bottom: -1px;
      padding: var(--space-2);
      border-radius: 0; /* flat rectangular tabs (client direction 2026-11-17) */
      cursor: pointer;
      color: var(--text);
    }
    .tabs button:hover {
      background: var(--hover);
    }
    .tabs button:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: -2px;
    }
    .tabs button[aria-selected='true'] {
      border-bottom-color: var(--primary);
      font-weight: 700;
    }
    .count {
      display: inline-block;
      min-width: 1.5rem;
      padding: 0 var(--space-2);
      border-radius: var(--radius-pill, 999px);
      border: 1px solid var(--line);
      background: var(--bg-alt);
      font-size: var(--text-xs);
      font-weight: 700;
      line-height: 1.25rem;
      text-align: center;
    }
    [aria-selected='true'] > .count {
      border-color: var(--primary);
      background: var(--primary-subtle);
    }
    .hint {
      margin: 0 0 var(--space-3);
      font-size: var(--text-sm);
    }
    .people {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: var(--space-2);
    }
    /* Each person is a card: framed, with the page's row inside. */
    .people > li {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2) var(--space-3);
      align-items: center;
      padding: var(--space-3) var(--space-4);
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: var(--radius-md);
    }
    /* An empty group: a quiet dashed note, not a card. */
    .people > li.empty {
      display: block;
      padding: var(--space-4);
      background: var(--bg-alt);
      border-style: dashed;
      text-align: center;
      font-size: var(--text-sm);
    }
    .who {
      display: grid;
      flex: 1 1 14rem;
    }
    /* Increment 213: person cards in a responsive grid (one column on a phone). */
    .people.cards {
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 19rem), 1fr));
      gap: var(--space-3);
      align-items: stretch;
    }
    /* The shared person card draws its own frame. */
    .people.cards > li:not(.empty) {
      display: block;
      padding: 0;
      background: none;
      border: 0;
      border-radius: 0;
    }
    .people.cards > li.empty {
      grid-column: 1 / -1;
    }
    .log {
      overflow-x: auto;
    }
    .log:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }
    :host-context([data-theme='contrast']) .people > li,
    :host-context([data-theme='contrast']) .count {
      border-color: var(--border);
    }
  `,
})
export class PersonsGroupsComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  private readonly codes = inject(CodeLabels);
  readonly people = input.required<readonly GroupPerson[]>();
  /** People with an open program assignment; empty on an intake (no assignments there). */
  readonly activeIds = input<ReadonlySet<string>>(new Set());
  /** The role code table of these people, for labels (participant-role or case-member-role). */
  readonly roleTable = input('participant-role');
  readonly label = input('Persons');
  readonly idPrefix = input('persons');
  readonly hint = input('');
  /** Quick person cards (intake). Undefined hides the Quick Person History tab. */
  readonly quickPersons = input<
    | readonly {
        id: string;
        givenName: string;
        familyName: string;
        roles: readonly string[];
        resolvedPersonId: string | null;
      }[]
    | undefined
  >(undefined);
  /**
   * Increment 213 (C-1.2): the server's person cards (CPS case, service case); each card's group
   * decides the tab. Undefined (intake): the groups come from activeIds and the collateral roles.
   */
  readonly cards = input<readonly PersonCardFacts[] | undefined>(undefined);
  /** Increment 213 (C-1.2): the quick person history log; shown instead of the intake's cards. */
  readonly quickLog = input<readonly QuickPersonLogRow[] | undefined>(undefined);
  /** The page's row for a person (its links and actions). */
  protected readonly item = contentChild<TemplateRef<{ $implicit: GroupPerson }>>(TemplateRef);

  protected readonly chosen = signal<PersonGroup | null>(null);
  private readonly collateralRoles = signal<readonly string[]>([]);

  private readonly groups = computed(() => {
    const out: Record<Exclude<PersonGroup, 'quick'>, GroupPerson[]> = {
      household: [],
      others: [],
      inactive: [],
      collateral: [],
    };
    const server = new Map((this.cards() ?? []).map((c) => [c.personId, c.group]));
    for (const p of this.people())
      out[server.get(p.personId) ?? groupOf(p, this.activeIds(), this.collateralRoles())].push(p);
    return out;
  });
  protected readonly tabs = computed(() => {
    const g = this.groups();
    const tabs: { key: PersonGroup; label: string; count: number }[] = [
      { key: 'household', label: 'Active in household', count: g.household.length },
      { key: 'others', label: 'Active others', count: g.others.length },
      { key: 'inactive', label: 'Inactive', count: g.inactive.length },
      { key: 'collateral', label: 'Collateral', count: g.collateral.length },
    ];
    const quick = this.quickLog() ?? this.quickPersons();
    if (quick !== undefined) tabs.push({ key: 'quick', label: 'Quick person history', count: quick.length });
    return tabs;
  });
  /** The chosen tab, else the first group with anyone in it (CJAMS lands on Active In Household). */
  protected readonly shown = computed<PersonGroup>(() => {
    const c = this.chosen();
    if (c) return c;
    const g = this.groups();
    return g.household.length
      ? 'household'
      : g.others.length
        ? 'others'
        : g.inactive.length
          ? 'inactive'
          : 'household';
  });
  protected readonly inGroup = computed(() => {
    const s = this.shown();
    return s === 'quick' ? [] : this.groups()[s];
  });
  protected readonly emptyText = computed(
    () =>
      ({
        household: 'No one is active in the household.',
        others: 'No other active persons.',
        inactive: 'No inactive persons.',
        collateral: 'No collaterals.',
        quick: '',
      })[this.shown()],
  );

  async ngOnInit(): Promise<void> {
    await this.codes.load(this.roleTable());
    try {
      this.collateralRoles.set((await this.api.programAssignmentSettings()).collateralRoles);
    } catch {
      // Without the setting nobody is collateral; the other groups still show.
    }
  }

  protected readonly when = shortDateTime;

  protected activity(e: QuickPersonLogRow): string {
    return QUICK_ACTIVITY_LABELS[e.activity] ?? e.activity;
  }

  protected roleText(roles: readonly string[]): string {
    return roles.map((r) => this.codes.label(this.roleTable(), r)).join(', ');
  }
}
