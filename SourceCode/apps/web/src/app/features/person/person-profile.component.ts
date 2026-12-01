import { NgComponentOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  Injector,
  input,
  type OnInit,
  signal,
  type Type,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  BadgeComponent,
  BreadcrumbComponent,
  IconComponent,
  RecordHeaderComponent,
  RecordLayoutComponent,
  SectionMenuComponent,
  shortDate,
} from '@ccwis/design/angular';
import { UiSettings } from '../../core/ui-settings.service';
import { CcwisApi, type PersonProfile } from '../../core/api/ccwis-api';
import type { ProfileRules } from '../../core/api/person-types';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { SessionService } from '../../core/session/session.service';
import { ageText, CodeLabels } from '../../shared/labels';
import { personIdOf } from '../../shared/person-id';
import { PersonRailComponent } from './person-rail.component';
import { profileAlerts } from './profile-alerts';
import { PROFILE_SECTION, type ProfileSectionContext } from './profile-context';
import { currentCounty, headerFacts } from './profile-header';
import { PROFILE_SECTIONS, profileMenu, shownSections } from './profile-menu';
import { ProfilePhotoComponent } from './profile-photo.component';
import { PROFILE_CODE_TABLES } from './profile-sections';

/**
 * The person profile shell (data model §2.3; increment 10; redesigned in increment 214 from the
 * product owner's D notes): the header (name, Person ID, photo), the grouped section menu on the
 * left, the section in the centre and the contextual rail on the right. Sections come from the
 * registry (`profile-menu.ts`): a new section is one registry entry and its own component, with no
 * change here. `?edit=person` (the person card's Edit link, increment 213) opens the Profile section
 * in edit mode.
 *
 * Increment 255 (look kit rollout, People): the breadcrumb, the kit's record header card with the
 * orange accent (the photo in its media slot, a fact strip with date of birth and age, gender,
 * Person ID, county and the alert count, Print and Edit profile), banded section cards and the rail
 * rebuilt on the kit. The grouped section menu with its icons is unchanged.
 */
@Component({
  selector: 'ccwis-person-profile',
  imports: [
    NgComponentOutlet,
    RouterLink,
    AlertComponent,
    BadgeComponent,
    BreadcrumbComponent,
    IconComponent,
    RecordHeaderComponent,
    RecordLayoutComponent,
    SectionMenuComponent,
    PersonRailComponent,
    ProfilePhotoComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './person-profile.component.html',
  styleUrl: './person-profile.component.css',
})
export class PersonProfileComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly session = inject(SessionService);
  protected readonly codes = inject(CodeLabels);
  protected readonly ui = inject(UiSettings);
  readonly id = input.required<string>();
  /** Query parameter: `person` opens the Profile section in edit mode. */
  readonly edit = input<string | undefined>(undefined);
  /** Increment 244: the query parameter `section` opens that section (out-of-home checklist links). */
  readonly section = input<string | undefined>(undefined);

  protected readonly p = signal<PersonProfile | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly tab = signal('overview');
  protected readonly editing = signal(false);
  protected readonly rules = signal<ProfileRules | null>(null);
  protected readonly personId = computed(() => {
    const p = this.p();
    return p ? personIdOf(p) : '';
  });

  protected readonly canEdit = computed(
    () => this.session.can('person.person.use', 'use') && !this.p()?.sealed && !this.p()?.mergedIntoId,
  );
  /** The registry's sections for this person and viewer. */
  protected readonly sections = computed(() =>
    shownSections(PROFILE_SECTIONS, { person: this.p(), can: (k, l) => this.session.can(k, l) }),
  );
  /** Increment 200: the grouped section menu with icons and marks. */
  protected readonly menu = computed(() => profileMenu(this.sections(), this.p(), this.rules()));
  protected readonly current = computed(
    () => this.sections().find((s) => s.id === this.tab()) ?? this.sections()[0] ?? null,
  );
  /** The rail's alerts and flags (real data only; profile-alerts.ts), counted in the header too. */
  protected readonly alerts = computed(() => {
    const p = this.p();
    return p
      ? profileAlerts(p, this.rules(), new Date(Date.now()), this.sections(), (c) =>
          this.codes.label('language', c),
        )
      : [];
  });
  protected readonly fullName = computed(() => {
    const p = this.p();
    return p ? `${p.givenName} ${p.middleName ? p.middleName + ' ' : ''}${p.familyName}` : '';
  });
  /** Increment 255: the header card's fact strip (profile-header.ts). */
  protected readonly facts = computed(() => {
    const p = this.p();
    if (!p) return [];
    return headerFacts(p, {
      personId: this.personId(),
      date: shortDate,
      age: ageText(p.birthDate),
      gender: p.sex ? this.codes.label('sex', p.sex) : 'Not recorded',
      county: currentCounty(p, (c) => this.codes.label('county', c)),
      alerts: this.alerts().length,
    });
  });
  /** The current section's component and its inputs, set together once the component is loaded. */
  protected readonly view = signal<{
    id: string;
    type: Type<unknown>;
    inputs: Readonly<Record<string, unknown>>;
  } | null>(null);

  /** What every section reads (profile-context.ts). */
  protected readonly sectionInjector = Injector.create({
    providers: [
      {
        provide: PROFILE_SECTION,
        useValue: {
          person: computed(() => this.p()!),
          canEdit: this.canEdit,
          editing: this.editing,
          changed: (message: string) => this.changed(message),
          open: (id: string) => this.tab.set(id),
        } satisfies ProfileSectionContext,
      },
    ],
    parent: inject(Injector),
  });

  constructor() {
    effect(() => {
      const entry = this.current();
      untracked(() => void this.loadSection(entry?.id ?? null));
    });
    effect(() => {
      // Increment 213's Edit link: /app/persons/:id?edit=person.
      if (this.edit() === 'person')
        untracked(() => {
          this.tab.set('overview');
          this.editing.set(true);
        });
    });
    effect(() => {
      // Increment 244: /app/persons/:id?section=health (a section the viewer may not see falls back).
      const section = this.section();
      if (section) untracked(() => this.tab.set(section));
    });
  }

  async ngOnInit(): Promise<void> {
    await Promise.all([
      this.load(),
      this.codes.load(...PROFILE_CODE_TABLES),
      this.codes.loadRetired('sex', 'ethnicity', 'race', 'address-type'),
      this.api
        .profileRules()
        .then((r) => this.rules.set(r))
        .catch(() => undefined),
    ]);
  }

  protected async load(): Promise<void> {
    try {
      this.p.set(await this.api.personProfile(this.id()));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected changed = async (message: string) => {
    this.problem.set(null);
    await this.load();
    this.notice.set(message);
  };

  protected idOfMerged(p: PersonProfile): string {
    return p.mergedInto ? personIdOf(p.mergedInto) : '';
  }

  /** The header's and the rail's "Edit profile": the Profile section in edit mode. */
  protected startEditing(): void {
    this.tab.set('overview');
    this.editing.set(true);
  }

  protected print(): void {
    window.print();
  }

  private seq = 0;
  private async loadSection(id: string | null): Promise<void> {
    const mine = ++this.seq;
    const entry = this.sections().find((s) => s.id === id);
    if (!entry) return this.view.set(null);
    try {
      const type = await entry.load();
      if (mine === this.seq) this.view.set({ id: entry.id, type, inputs: entry.inputs ?? {} });
    } catch (err) {
      if (mine === this.seq) this.problem.set(toProblem(err));
    }
  }
}
