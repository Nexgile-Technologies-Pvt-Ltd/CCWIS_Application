import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { IconComponent, shortDate } from '@ccwis/design/angular';
import type { PersonProfile } from '../../core/api/person-types';
import { CodeLabels } from '../../shared/labels';
import { EARLIER_PHYSICAL, PHYSICAL_SELECTS, SAFETY_QUESTIONS } from './profile-draft';

let nextView = 0;

/**
 * The CJAMS person profile read view (increment 149): the answers the profile form records, with
 * code values as words (retired values keep their last label). PO 2026-11-11 (context mockup): the
 * same fields in four groups, each a card with an icon (Demographics, Legal Status, ICWA
 * Information, Other Details), side by side to avoid vertical scrolling.
 */
@Component({
  selector: 'ccwis-profile-view',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = person();
    <div class="ds-detail-groups">
      <section class="ds-detail-group" [attr.aria-labelledby]="ids + '-0'">
        <h3 [id]="ids + '-0'"><ds-icon name="person" [size]="20" />Demographics</h3>
        <dl class="ds-dl">
          <dt>Full name</dt>
          <dd>{{ fullName() }}</dd>
          <dt>Gender</dt>
          <dd>{{ word('sex', p.sex) }}</dd>
          <dt>Race</dt>
          <dd>{{ races() }}</dd>
          <dt>Ethnicity</dt>
          <dd>{{ word('ethnicity', p.ethnicity) }}</dd>
          @if (p.deathDate) {
            <dt>Date of death</dt>
            <dd>{{ date(p.deathDate) }}{{ p.deathDateEstimated ? ' (approximate)' : '' }}</dd>
          }
          <dt>Marital status</dt>
          <dd>
            {{ word('marital-status', p.maritalStatus) }}
            @if (p.maritalComment) {
              <span class="ds-muted">({{ p.maritalComment }})</span>
            }
          </dd>
          <dt>Nationality</dt>
          <dd>{{ word('nationality', p.nationality) }}</dd>
          <dt>Second language</dt>
          <dd>{{ word('language', p.secondaryLanguage) }}</dd>
          <dt>Occupation and religion</dt>
          <dd>{{ joined(p.occupation, p.religion) || 'Not recorded' }}</dd>
        </dl>
      </section>
      <section class="ds-detail-group" [attr.aria-labelledby]="ids + '-1'">
        <h3 [id]="ids + '-1'"><ds-icon name="account_balance" [size]="20" />Legal Status</h3>
        <dl class="ds-dl">
          <dt>Has the child ever been legally adopted?</dt>
          <dd>{{ word('prior-permanency', p.priorAdoption) }}</dd>
          <dt>Prior legal guardianship</dt>
          <dd>{{ word('prior-permanency', p.priorGuardianship) }}</dd>
          @if (p.motherMarried) {
            <dt>Mother married at the child's birth</dt>
            <dd>{{ word('mother-married-at-birth', p.motherMarried) }}</dd>
          }
          <dt>Is a US citizen?</dt>
          <dd>{{ word('yes-no-unknown', p.usCitizen) }}</dd>
          <dt>Citizenship</dt>
          <dd>{{ citizenship() }}</dd>
        </dl>
      </section>
      <section class="ds-detail-group" [attr.aria-labelledby]="ids + '-2'">
        <h3 [id]="ids + '-2'"><ds-icon name="groups" [size]="20" />ICWA Information</h3>
        <dl class="ds-dl">
          <dt>ICWA Status Inquiry</dt>
          <dd>{{ word('yes-no-unknown', p.icwaInquiry) }}</dd>
          <dt>Is child ICWA under definition</dt>
          <dd>{{ word('yes-no-unknown', p.icwaUnderDefinition) }}</dd>
          @if (p.icwaMembership || p.icwaTribeName) {
            <dt>Current member or eligible for membership</dt>
            <dd>
              {{ word('yes-no-unknown', p.icwaMembership)
              }}{{ p.icwaTribeName ? ' · ' + p.icwaTribeName : '' }}
            </dd>
          }
          @if (p.icwaLegalNotice) {
            <dt>Legal notice sent to the tribe</dt>
            <dd>
              {{ word('yes-no-unknown', p.icwaLegalNotice)
              }}{{ p.icwaNotifiedOn ? ' · ' + p.icwaNotifiedOn : '' }}
            </dd>
          }
          <dt>Tribal affiliation</dt>
          <dd>{{ p.tribalAffiliation || 'None recorded' }}</dd>
        </dl>
      </section>
      <section class="ds-detail-group" [attr.aria-labelledby]="ids + '-3'">
        <h3 [id]="ids + '-3'"><ds-icon name="info" [size]="20" />Other Details</h3>
        <dl class="ds-dl">
          <dt>Current living arrangement</dt>
          <dd>
            {{ word('person-living-arrangement', p.livingArrangement) }}
            @if (p.livingArrangementDescription) {
              <span class="ds-muted">({{ p.livingArrangementDescription }})</span>
            }
          </dd>
          <dt>Checks</dt>
          <dd>{{ checks() || 'None' }}</dd>
          <dt>Worker safety</dt>
          <dd>{{ safety() || 'Not answered' }}</dd>
          <dt>Physical description</dt>
          <dd>{{ physical() || 'Not recorded' }}</dd>
        </dl>
      </section>
    </div>
  `,
})
export class ProfileViewComponent {
  /** Unique ids for the group headings (a page may show two profiles). */
  protected readonly ids = `pv-${++nextView}`;
  protected readonly codes = inject(CodeLabels);
  readonly person = input.required<PersonProfile>();
  protected readonly date = shortDate;

  protected word(table: string, key: string | null | undefined): string {
    return key ? this.codes.label(table, key) : 'Not recorded';
  }
  protected joined(...parts: (string | null | undefined)[]): string {
    return parts.filter(Boolean).join(' · ');
  }

  protected readonly fullName = computed(() => {
    const p = this.person();
    return [
      p.namePrefix ? this.codes.label('name-prefix', p.namePrefix) : '',
      p.givenName,
      p.middleName,
      p.familyName,
      p.nameSuffix ? this.codes.label('name-suffix', p.nameSuffix) : '',
    ]
      .filter(Boolean)
      .join(' ');
  });
  protected readonly races = computed(
    () =>
      this.person()
        .races.map((r) => this.codes.label('race', r))
        .join(', ') || 'Not recorded',
  );
  protected readonly citizenship = computed(() => {
    const p = this.person();
    const parts = [p.citizenship, p.secondaryCitizenship].filter(Boolean) as string[];
    return parts.map((c) => this.codes.label('country', c)).join(', ') || 'Not recorded';
  });
  protected readonly checks = computed(() => {
    const p = this.person();
    return (
      [
        // Increment 183 (SEN-8, CJAMS profile): Active or Historic, as the profile form says.
        [
          p.substanceExposedNewborn,
          p.senStatus?.status === 'historic'
            ? 'Historic Substance Exposed Newborn'
            : 'Active Substance Exposed Newborn',
        ],
        [p.sexOffenderChecked, 'Sex offender registry checked'],
        [p.judiciaryCaseSearch, 'Judiciary case search'],
        [p.safeHavenBaby, 'Safe haven baby'],
        [p.birthMatch, 'Birth match'],
      ] as [boolean | undefined, string][]
    )
      .filter(([on]) => on)
      .map(([, label]) => label)
      .join(' · ');
  });
  protected readonly safety = computed(() => {
    const items = this.person().sections['safety']?.items ?? [];
    return SAFETY_QUESTIONS.flatMap(([q, label]) => {
      const a = items.find((i) => i['question'] === q && !i['toOn']);
      if (!a) return [];
      const reason = a['reason'] ? ` (${String(a['reason'])})` : '';
      return [`${label} ${this.codes.label('yes-no-unknown', String(a['answer']))}${reason}`];
    }).join(' · ');
  });
  protected readonly physical = computed(() => {
    const ph = (this.person().physical ?? {}) as Record<string, string | number | null>;
    const parts: string[] = [];
    if (ph['heightFeet'] != null || ph['heightInches'] != null)
      parts.push(`Height ${ph['heightFeet'] ?? 0} ft ${ph['heightInches'] ?? 0} in`);
    if (ph['weightPounds'] != null || ph['weightOunces'] != null)
      parts.push(`Weight ${ph['weightPounds'] ?? 0} lb ${ph['weightOunces'] ?? 0} oz`);
    for (const [k, label, table] of PHYSICAL_SELECTS)
      if (ph[k]) parts.push(`${label}: ${this.codes.label(table, String(ph[k]))}`);
    if (ph['tattoo']) parts.push(`Tattoo: ${ph['tattoo']}`);
    if (ph['marks']) parts.push(`Physical marks: ${ph['marks']}`);
    for (const [k, label] of EARLIER_PHYSICAL) if (ph[k]) parts.push(`${label}: ${ph[k]}`);
    return parts.join(' · ');
  });
}
