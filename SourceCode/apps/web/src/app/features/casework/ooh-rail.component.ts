import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import {
  ChecklistComponent,
  DonutCardComponent,
  SectionCardComponent,
  shortDate,
  StatTileComponent,
  TimelineComponent,
} from '@ccwis/design/angular';
import { CcwisApi, type OohSummaryView, type ServiceCaseView } from '../../core/api/ccwis-api';
import { Router } from '@angular/router';
import { SessionService } from '../../core/session/session.service';
import { personName } from '../../shared/labels';
import {
  checkItem,
  hasChildInCare,
  nextStepItems,
  type RailTile,
  railTiles,
  requirementSlices,
  tallyText,
  timelineEntries,
} from './ooh-rail';
import { shownCaseTabs } from './service-case-tabs';

let next = 0;

/**
 * Increment 244 (OOH-2, OOH-3, OOH-4, B6, B15 and the out-of-home spec's UI section): the service
 * case's out-of-home rail, shown while a child on the case has a current removal. It reads 233's
 * summary only: KPI tiles (days in care, current placement, legal status, next hearing, next due),
 * a donut of the requirements, the entry, first-60-days and ongoing checklists with due and overdue
 * states, the next steps (the placement's, then the nearest due) and the placement, legal custody
 * and court timeline. A child picker shows when several children are in care. Items link to their
 * tab (`open`) or the child's profile section. A failed or forbidden summary shows nothing (never
 * zero); "not tracked yet" and "no access" are said as such.
 */
@Component({
  selector: 'ccwis-ooh-rail',
  imports: [
    ChecklistComponent,
    DonutCardComponent,
    SectionCardComponent,
    StatTileComponent,
    TimelineComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (view(); as v) {
      @if (child(); as c) {
        <ds-section-card heading="Out-of-home care" dense>
          @if (v.children.length > 1) {
            <div class="picker" role="group" [attr.aria-labelledby]="uid + '-pick'">
              <span class="pick-label" [id]="uid + '-pick'">Child in care</span>
              @for (o of v.children; track o.childPersonId) {
                <button
                  type="button"
                  class="chip"
                  [attr.aria-pressed]="o.childPersonId === c.childPersonId"
                  (click)="picked.set(o.childPersonId)"
                >
                  {{ nameOf(o.childPersonId) }}
                </button>
              }
            </div>
          } @else {
            <p class="who">{{ nameOf(c.childPersonId) }}</p>
          }
          <ul class="tiles" [attr.aria-label]="'Out-of-home figures for ' + nameOf(c.childPersonId)">
            @for (t of tiles(); track t.key) {
              <li>
                <ds-stat-tile
                  compact
                  [label]="t.label"
                  [value]="t.value"
                  [context]="t.context"
                  [tone]="t.tone"
                  [icon]="t.icon"
                  [action]="
                    t.tab
                      ? 'Open the ' + tabLabel(t.tab) + ' section'
                      : t.person
                        ? 'Open the child’s record'
                        : ''
                  "
                  (picked)="pickTile(t)"
                />
              </li>
            }
          </ul>
        </ds-section-card>
        <!-- Increment 254 (look kit): the kit's donut card. -->
        <ds-donut-card
          heading="Requirements"
          [label]="'Requirements for ' + nameOf(c.childPersonId)"
          unit="Requirements"
          [slices]="slices()"
        />
        <ds-section-card heading="Next steps" dense>
          @if (steps().length) {
            <ds-checklist [items]="steps()" (picked)="go($event)" />
          } @else {
            <p class="ds-muted">No open next steps.</p>
          }
        </ds-section-card>
        @for (l of lists(); track l.key) {
          <ds-section-card [heading]="l.heading" dense collapsible>
            <p class="tally">{{ l.tally }}</p>
            @if (l.note) {
              <p class="ds-muted note">{{ l.note }}</p>
            }
            <ds-checklist [items]="l.items" (picked)="go($event)" />
          </ds-section-card>
        }
        <ds-section-card heading="Out-of-home timeline" dense>
          @if (!v.kpis.courtVisible) {
            <p class="ds-muted note">Court events are not shown: you may not read court records.</p>
          }
          <ds-timeline
            [label]="'Placement, legal custody and court events for ' + nameOf(c.childPersonId)"
            [entries]="timeline()"
            compact
            [filterable]="false"
            [limit]="6"
          />
        </ds-section-card>
      }
    }
  `,
  styles: `
    /* The cards are items of the case rail's own column (its gap), so nothing shows when hidden. */
    :host {
      display: contents;
    }
    .tiles {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }
    .who {
      margin: 0 0 var(--space-2);
      font-weight: 700;
    }
    .picker {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      margin-bottom: var(--space-3);
    }
    .pick-label {
      font-size: var(--text-sm);
      font-weight: 700;
      width: 100%;
    }
    .chip {
      font: inherit;
      font-size: var(--text-sm);
      min-height: 2.25rem;
      padding: 0 var(--space-3);
      border: 1px solid var(--border);
      border-radius: var(--radius-pill);
      background: var(--surface);
      color: var(--text);
      cursor: pointer;
    }
    .chip:hover {
      background: var(--primary-subtle);
    }
    .chip[aria-pressed='true'] {
      background: var(--primary-subtle);
      border-color: var(--primary);
      font-weight: 700;
    }
    .tally {
      margin: 0 0 var(--space-1);
      font-size: var(--text-sm);
      font-weight: 700;
    }
    .note {
      margin: 0 0 var(--space-2);
      font-size: var(--text-sm);
    }
  `,
})
export class OohRailComponent {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);

  /** A tile opens its case tab, or the child's person record section. */
  protected pickTile(t: RailTile): void {
    if (t.tab) this.open.emit(t.tab);
    else if (t.person) void this.router.navigate([...t.person.link], { queryParams: t.person.query });
  }
  readonly case = input.required<ServiceCaseView>();
  /** Asks the page to show a service case tab. */
  readonly open = output<string>();
  protected readonly uid = `ooh-rail-${++next}`;

  protected readonly view = signal<OohSummaryView | null>(null);
  /** The child chosen in the picker; the first child until one is chosen. */
  protected readonly picked = signal<string | null>(null);
  private seq = 0;

  /** The tabs this viewer has on this case (an item links only to a tab that is shown). */
  private readonly tabs = computed(() => shownCaseTabs(this.case(), (k) => this.session.can(k, 'read')));
  private readonly tabKeys = computed(() => new Set<string>(this.tabs().map(([k]) => k)));

  protected readonly child = computed(() => {
    const v = this.view();
    if (!v?.children.length) return null;
    return v.children.find((c) => c.childPersonId === this.picked()) ?? v.children[0]!;
  });

  protected readonly tiles = computed(() => {
    const v = this.view();
    const c = this.child();
    return v && c ? railTiles(v, c, this.tabKeys(), shortDate, (id) => this.nameOf(id)) : [];
  });
  protected readonly slices = computed(() => {
    const c = this.child();
    return c ? requirementSlices(c) : [];
  });
  protected readonly steps = computed(() => {
    const v = this.view();
    const c = this.child();
    return v && c ? nextStepItems(v.nextSteps, c, v.today, this.tabKeys(), shortDate) : [];
  });
  protected readonly lists = computed(() => {
    const v = this.view();
    const c = this.child();
    if (!v || !c) return [];
    const items = (list: typeof c.checklists.entry) =>
      list.map((i) => checkItem(i, c.childPersonId, v.today, this.tabKeys(), shortDate));
    const from = `Due dates count from the removal on ${shortDate(c.removalOn)}.`;
    return [
      {
        key: 'entry',
        heading: 'Out-of-home entry checklist',
        tally: tallyText(c.tallies.entry),
        note: c.placementOn ? '' : 'Placement items count from the placement: no placement yet.',
        items: items(c.checklists.entry),
      },
      {
        key: 'first-60',
        heading: 'First 60 days',
        tally: tallyText(c.tallies.first60),
        note: from,
        items: items(c.checklists.first60),
      },
      {
        key: 'ongoing',
        heading: 'Ongoing requirements',
        tally: tallyText(c.tallies.ongoing),
        note: '',
        items: items(c.checklists.ongoing),
      },
    ];
  });
  protected readonly timeline = computed(() => {
    const v = this.view();
    const c = this.child();
    return v && c ? timelineEntries(v.timeline, c.childPersonId, shortDate) : [];
  });

  constructor() {
    // Reload with the case: every change on the page reloads the case view, then this summary.
    effect(() => {
      const c = this.case();
      untracked(() => void this.load(c));
    });
  }

  protected nameOf(childPersonId: string): string {
    const c = this.view()?.children.find((x) => x.childPersonId === childPersonId);
    const m = this.case().members.find((x) => x.personId === childPersonId);
    return personName(c?.child ?? m?.person ?? null);
  }

  protected tabLabel(tab: string): string {
    return this.tabs().find(([k]) => k === tab)?.[1] ?? tab;
  }

  /** A checklist label button: `tab:<tab>` opens that service case tab. */
  protected go(key: string): void {
    if (key.startsWith('tab:')) this.open.emit(key.slice(4));
  }

  private async load(c: ServiceCaseView): Promise<void> {
    const mine = ++this.seq;
    if (!hasChildInCare(c)) return this.view.set(null);
    try {
      const v = await this.api.oohSummary(c.id);
      if (mine === this.seq) this.view.set(v);
    } catch {
      // Increment 199: a failed or forbidden request hides the widgets; it never shows zero.
      if (mine === this.seq) this.view.set(null);
    }
  }
}
