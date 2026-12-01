import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CodeLabels } from '../../shared/labels';
import { personIdOf } from '../../shared/person-id';
import { FosterCareHistoryComponent } from '../eligibility/foster-care-history.component';
import { EducationTabComponent } from './education/education-tab.component';
import { PersonMergeComponent } from './person-merge.component';
import { PersonRecordsComponent } from './person-records.component';
import { PROFILE_SECTION } from './profile-context';
import { ProfileSectionComponent } from './profile-section.component';
import { ALL_PROFILE_SECTIONS } from './profile-sections';

/**
 * Increment 214: the profile sections that existed before the registry (profile-menu.ts), each as
 * a small standalone component reading the shell's context (PROFILE_SECTION). What they show and
 * their accessible names are unchanged.
 */
const EMPTY = { restricted: false, items: [] };

/** Profile history sections (address, contact info, health, finance) by API section key. */
@Component({
  selector: 'ccwis-profile-sections-tab',
  imports: [ProfileSectionComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = ctx.person();
    @for (s of defs(); track s.key) {
      <ccwis-profile-section
        [personId]="p.id"
        [def]="s"
        [section]="p.sections[s.apiKey ?? s.key] ?? empty"
        [canEdit]="ctx.canEdit() && (!s.sensitive || p.canSeeSensitive)"
        (changed)="ctx.changed($event)"
      />
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
  `,
})
export class ProfileSectionsTabComponent {
  protected readonly ctx = inject(PROFILE_SECTION);
  protected readonly empty = EMPTY;
  /** The client section keys (profile-sections.ts) this tab lists, in order. */
  readonly keys = input<readonly string[]>([]);
  protected readonly defs = computed(() =>
    this.keys().flatMap((k) => ALL_PROFILE_SECTIONS.filter((s) => s.key === k)),
  );
}

/** Configured profile records (living arrangement, employment, military, life skills, NYTD). */
@Component({
  selector: 'ccwis-profile-records-tab',
  imports: [PersonRecordsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (k of kinds(); track k[0]) {
      <ccwis-person-records
        [personId]="ctx.person().id"
        [kind]="k[0]"
        [title]="k[1]"
        [canEdit]="ctx.canEdit()"
      />
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
  `,
})
export class ProfileRecordsTabComponent {
  protected readonly ctx = inject(PROFILE_SECTION);
  /** [record kind, heading] pairs. */
  readonly kinds = input<readonly (readonly [string, string])[]>([]);
}

@Component({
  selector: 'ccwis-profile-education',
  imports: [EducationTabComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ccwis-education-tab
      [personId]="ctx.person().id"
      [section]="ctx.person().sections['education'] ?? empty"
      [canEdit]="ctx.canEdit()"
      (changed)="ctx.changed($event)"
    />
  `,
})
export class ProfileEducationComponent {
  protected readonly ctx = inject(PROFILE_SECTION);
  protected readonly empty = EMPTY;
}

@Component({
  selector: 'ccwis-profile-foster-care',
  imports: [FosterCareHistoryComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ccwis-foster-care-history [personId]="ctx.person().id" />`,
})
export class ProfileFosterCareComponent {
  protected readonly ctx = inject(PROFILE_SECTION);
}

@Component({
  selector: 'ccwis-profile-merges',
  imports: [PersonMergeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = ctx.person();
    <ccwis-person-merge
      [personId]="p.id"
      [personName]="p.givenName + ' ' + p.familyName"
      [personNumber]="idOf(p)"
      [readOnly]="!!p.sealed || !!p.mergedIntoId"
      (changed)="ctx.changed($event)"
    />
  `,
})
export class ProfileMergesComponent {
  protected readonly ctx = inject(PROFILE_SECTION);
  protected readonly idOf = personIdOf;
}

@Component({
  selector: 'ccwis-profile-relationships',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = ctx.person();
    <section class="ds-card ds-banded" aria-labelledby="rel-h">
      <header><h2 id="rel-h">Relationships</h2></header>
      <ul class="items ds-card-body">
        @for (r of p.relationships; track r.id) {
          <li>
            <span class="what">
              <a [routerLink]="['/app/persons', r.otherPersonId]">{{ r.otherName }}</a>
              <span class="ds-muted"> · {{ r.otherRole ?? codes.label('relationship-type', r.type) }}</span>
              @if (r.caregiver === 'this') {
                <span class="ds-muted"> · {{ p.givenName }} is a caregiver</span>
              } @else if (r.caregiver === 'other') {
                <span class="ds-muted"> · caregiver</span>
              }
            </span>
          </li>
        } @empty {
          <li class="ds-muted">No relationships recorded. They are added on the case.</li>
        }
      </ul>
    </section>
  `,
  styles: `
    .items {
      list-style: none;
      margin: 0 0 0.75rem;
      padding: 0;
    }
    .items li {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
      padding: 0.5rem 0;
      border-bottom: 1px solid var(--border);
    }
    .what {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 12rem;
    }
  `,
})
export class ProfileRelationshipsComponent {
  protected readonly ctx = inject(PROFILE_SECTION);
  protected readonly codes = inject(CodeLabels);
}

@Component({
  selector: 'ccwis-profile-extended-care',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (ctx.person().extendedCare; as x) {
      <section class="ds-card ds-banded" aria-labelledby="xc-h">
        <header>
          <h2 id="xc-h">Extended foster care conditions ({{ x.fromAge }} to {{ x.toAge }})</h2>
        </header>
        <div class="ds-card-body">
          <p class="ds-hint">
            From the current Education, Employment and Health records. A youth meeting any one of these can
            stay in extended foster care.
          </p>
          <table class="ds-table">
            <caption class="sr-only">
              Extended foster care conditions
            </caption>
            <thead>
              <tr>
                <th scope="col">Condition</th>
                <th scope="col">Met</th>
                <th scope="col">From</th>
              </tr>
            </thead>
            <tbody>
              @for (c of x.conditions; track c.key) {
                <tr>
                  <td>{{ codes.label('extended-care-condition', c.key) }}</td>
                  <td>{{ c.met ? 'Yes' : 'No' }}</td>
                  <td>{{ c.source ?? '—' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    }
  `,
})
export class ProfileExtendedCareComponent {
  protected readonly ctx = inject(PROFILE_SECTION);
  protected readonly codes = inject(CodeLabels);
}
