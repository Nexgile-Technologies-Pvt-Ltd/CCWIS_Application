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
  AlertsWidgetComponent,
  AvatarComponent,
  PeopleWidgetComponent,
  PriorityAlertsComponent,
  SectionCardComponent,
  shortDate,
  type StatusTile,
  StatusTilesComponent,
  TimelineComponent,
  type TimelineEntry,
  type WidgetAlert,
  type WidgetPerson,
} from '@ccwis/design/angular';
import { CcwisApi, type OutOfHomeHistory, type PersonProfile } from '../../core/api/ccwis-api';
import { SessionService } from '../../core/session/session.service';
import { ageText, CodeLabels } from '../../shared/labels';
import { personIdOf } from '../../shared/person-id';
import { PersonPhotos } from '../../shared/person-photos.service';
import { hospitalizationCount } from './health/hospitalization-rows';
import { splitAlerts } from './profile-header';
import { type ProfileSectionEntry, sectionEvents } from './profile-menu';
import { outOfHomeEvents, personEvents, type RailEvent } from './profile-timeline';

/**
 * The person profile's right rail (increment 192; redesigned in increment 214 from the product
 * owner's D notes; rebuilt on the look kit in increment 255): the card summary, the figures as the
 * kit's status tiles (each opens its section), the pink priority alerts (what needs action, each
 * opening its section), the flags without a place to act, quick actions, relationships and a
 * timeline (record created, substance-exposed newborn changes, death, removals and placements on
 * the cases the viewer may read, hospitalisations and exams from the health records). Alerts come
 * from the shell (profile-alerts.ts), which also counts them in the header.
 */
@Component({
  selector: 'ccwis-person-rail',
  imports: [
    AlertsWidgetComponent,
    AvatarComponent,
    PeopleWidgetComponent,
    PriorityAlertsComponent,
    SectionCardComponent,
    StatusTilesComponent,
    TimelineComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ds-rail-stack' },
  templateUrl: './person-rail.component.html',
  styleUrl: './person-rail.component.css',
})
export class PersonRailComponent {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  private readonly photos = inject(PersonPhotos);
  protected readonly codes = inject(CodeLabels);
  readonly person = input.required<PersonProfile>();
  /** The sections shown for this person (the registry, profile-menu.ts). */
  readonly sections = input<readonly ProfileSectionEntry[]>([]);
  /** The profile's alerts and flags, most severe first (profile-alerts.ts). */
  readonly alerts = input<readonly WidgetAlert[]>([]);
  /** The section on screen (its figure tile is pressed). */
  readonly current = input('');
  readonly canEdit = input(false);
  /** Open a section of the profile. */
  readonly open = output<string>();
  /** Put the Profile section in edit mode. */
  readonly edit = output<void>();

  protected readonly date = shortDate;
  protected readonly age = ageText;
  protected readonly personId = computed(() => personIdOf(this.person()));
  protected readonly name = computed(() => `${this.person().givenName} ${this.person().familyName}`);
  protected readonly photo = computed(() => this.photos.url(this.person().photoDocumentId)());
  private readonly outOfHome = signal<OutOfHomeHistory | null>(null);

  constructor() {
    void this.codes.load('discharge-reason', 'person-living-arrangement', 'sex');
    effect(() => {
      const id = this.person().id;
      untracked(() => void this.loadOutOfHome(id));
    });
  }

  /**
   * Counts that open their section. Increment 199: a section the server leaves out (not permitted)
   * gets no tile, not 0. The age is in the header's fact strip and the summary.
   */
  protected readonly figures = computed<StatusTile[]>(() => {
    const p = this.person();
    const shown = new Set(this.sections().map((s) => s.id));
    const addresses = p.sections['addresses']?.items.length;
    const contactSections = [p.sections['phones'], p.sections['emails']].filter((x) => x !== undefined);
    const phones = contactSections.reduce((n, x) => n + x.items.length, 0);
    const stays = shown.has('hospitalization') ? hospitalizationCount(p) : null;
    const tile = (key: string, label: string, count: number, icon: string): StatusTile => ({
      key,
      label,
      count,
      icon,
      tone: 'info',
    });
    return [
      tile('relationships', 'Relationships', p.relationships.length, 'people'),
      ...(addresses === undefined ? [] : [tile('address', 'Addresses', addresses, 'home')]),
      ...(contactSections.length ? [tile('contact', 'Phones and emails', phones, 'phone')] : []),
      ...(stays === null ? [] : [tile('hospitalization', 'Hospital stays', stays, 'local_hospital')]),
    ];
  });

  protected readonly split = computed(() => splitAlerts(this.alerts()));

  /** A priority alert opens the section where the worker acts on it. */
  protected chosen(key: string): void {
    const a = this.split().priority.find((x) => x.key === key);
    if (a) this.open.emit(a.section);
  }

  /** Quick actions open the sections the viewer is allowed to see (labels unique on the page). */
  protected readonly quick = computed(() => {
    const shown = new Set(this.sections().map((s) => s.id));
    return [
      { id: 'address', label: 'Addresses' },
      { id: 'contact', label: 'Phones and emails' },
      { id: 'health', label: 'Health records' },
      { id: 'merges', label: 'Possible duplicates' },
    ].filter((a) => shown.has(a.id));
  });

  protected readonly relations = computed<WidgetPerson[]>(() =>
    this.person().relationships.map((r) => ({
      id: r.id,
      name: r.otherName,
      link: ['/app/persons', r.otherPersonId],
      roles: [r.otherRole ?? this.codes.label('relationship-type', r.type)],
      detail: r.caregiver === 'other' ? 'Caregiver' : r.caregiver === 'this' ? 'In their care' : undefined,
    })),
  );

  protected readonly activity = computed<TimelineEntry[]>(() => {
    const p = this.person();
    return [
      ...personEvents(p),
      ...outOfHomeEvents(this.outOfHome(), (t, k) => this.codes.label(t, k)),
      ...sectionEvents(this.sections(), p).map((e): RailEvent => e),
    ]
      .map((e) => ({ ...e, category: e.category ?? 'Person' }))
      .sort((a, b) => b.at.localeCompare(a.at));
  });

  private async loadOutOfHome(id: string): Promise<void> {
    this.outOfHome.set(null);
    if (!this.session.can('person.person.read', 'read')) return;
    try {
      const h = await this.api.outOfHomeHistory(id);
      if (this.person().id === id) this.outOfHome.set(h);
    } catch {
      // Not shown without access to the cases; the rest of the timeline stays.
    }
  }
}
