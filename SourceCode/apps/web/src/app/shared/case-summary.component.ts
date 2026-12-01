import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent, shortDate, shortDateTime } from '@ccwis/design/angular';
import type { IntakeSummaryView } from '../core/api/cps-types';
import { ageText, CodeLabels } from './labels';

export type { IntakeSummaryView };

export interface SummaryPerson {
  personId: string;
  name: string;
  roles: string;
  birthDate: string | null;
  isChild: boolean;
}

/** The people a Summary lists, from a case's members or participants. */
export function summaryPeople<
  M extends {
    personId: string;
    roles: readonly string[];
    person: { givenName: string; familyName: string; birthDate?: string | null } | null;
  },
>(rows: readonly M[], roleLabel: (role: string) => string, isChild: (row: M) => boolean): SummaryPerson[] {
  return rows.map((m) => ({
    personId: m.personId,
    name: m.person ? `${m.person.givenName} ${m.person.familyName}` : 'Unknown person',
    roles: m.roles.map(roleLabel).join(', '),
    birthDate: m.person?.birthDate ?? null,
    isChild: isChild(m),
  }));
}

/**
 * The CJAMS case SUMMARY tab (increment 103): the intake the case came from — number, when and how
 * it was received, the service type and sub-type, the head of household, "Danger to DHS worker",
 * the reporter (or that they were anonymous or unknown), the children and the narrative, which can
 * be read aloud.
 */
@Component({
  selector: 'ccwis-case-summary',
  imports: [IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let s = summary();
    <section class="ds-card" aria-labelledby="cs-h">
      <header>
        <h2 id="cs-h">Summary</h2>
        <a [routerLink]="['/app/intake/reports', s.reportId]">Intake {{ s.reportNumber }}</a>
      </header>
      <div class="ds-card-body ds-stack">
        <div class="ds-detail-groups">
          <section class="ds-detail-group">
            <h3><ds-icon name="report" [size]="20" />Intake</h3>
            <dl class="ds-dl">
              <dt>Intake number</dt>
              <dd>{{ s.reportNumber }}{{ s.restricted ? ' · Restricted' : '' }}</dd>
              @if (s.createdAt) {
                <dt>System created</dt>
                <dd>{{ when(s.createdAt) }}</dd>
              }
              <dt>Received</dt>
              <dd>{{ when(s.receivedAt) }} · {{ codes.label('report-channel', s.channel) }}</dd>
            </dl>
          </section>
          <section class="ds-detail-group">
            <h3><ds-icon name="folder" [size]="20" />Service</h3>
            <dl class="ds-dl">
              <dt>Service type</dt>
              <dd>{{ serviceTypeText() }}</dd>
              @if (requestSubTypeText(); as sub) {
                <dt>Service sub type</dt>
                <dd>{{ sub }}</dd>
              }
            </dl>
          </section>
          <section class="ds-detail-group">
            <h3><ds-icon name="people" [size]="20" />People and safety</h3>
            <dl class="ds-dl">
              @if (supervisor()) {
                <dt>Supervisor</dt>
                <dd>{{ supervisor() }}</dd>
              }
              <dt>Head of household</dt>
              <dd>{{ headOfHousehold() }}</dd>
              <dt>Danger to worker</dt>
              <dd [class.danger]="s.dangerToWorker">{{ s.dangerToWorker ? 'YES' : 'NO' }}</dd>
            </dl>
          </section>
        </div>
        <h3 class="h3">Reporter</h3>
        @if (s.reporter; as r) {
          <div class="ds-detail-groups">
            <section class="ds-detail-group">
              <h4><ds-icon name="person" [size]="20" />Person</h4>
              <dl class="ds-dl">
                <dt>Name</dt>
                <dd>{{ r.name || 'Not provided' }}</dd>
                <dt>Title</dt>
                <dd>{{ r.title || 'Not provided' }}</dd>
                <dt>Role</dt>
                <dd>{{ r.role ? codes.label('reporter-role', r.role) : 'Not provided' }}</dd>
                <dt>Organization</dt>
                <dd>{{ r.organization || 'Not provided' }}</dd>
              </dl>
            </section>
            <section class="ds-detail-group">
              <h4><ds-icon name="phone" [size]="20" />Contact</h4>
              <dl class="ds-dl">
                <dt>Phone</dt>
                <dd>{{ r.phone || 'Not provided' }}{{ r.phoneExt ? ' ext. ' + r.phoneExt : '' }}</dd>
                <dt>Email</dt>
                <dd>{{ r.email || 'Not provided' }}</dd>
                <dt>Address</dt>
                <dd>{{ r.address || 'Not provided' }}</dd>
              </dl>
            </section>
          </div>
        } @else {
          <p class="ds-muted">The reporter is anonymous or unknown.</p>
        }
        <h3 class="h3">Children</h3>
        <div class="table-wrap" tabindex="0" role="region" aria-label="Children">
          <table class="ds-table">
            <caption class="sr-only">
              Children
            </caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Role</th>
                <th scope="col">Age</th>
                <th scope="col">Date of birth</th>
              </tr>
            </thead>
            <tbody>
              @for (c of children(); track c.personId) {
                <tr>
                  <td>
                    <a [routerLink]="['/app/persons', c.personId]">{{ c.name }}</a>
                  </td>
                  <td>{{ c.roles }}</td>
                  <td>{{ age(c.birthDate) }}</td>
                  <td>{{ c.birthDate ? date(c.birthDate) : '—' }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="4">No children recorded.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <div class="row">
          <h3 class="h3">Narrative</h3>
          @if (canSpeak && s.narrative) {
            <button type="button" class="ds-btn small" (click)="toggleReading()">
              {{ reading() ? 'Stop reading' : 'Read aloud' }}
            </button>
          }
        </div>
        <p class="narrative">{{ s.narrative || 'No narrative recorded.' }}</p>
      </div>
    </section>
  `,
  styles: `
    .narrative {
      white-space: pre-wrap;
    }
    .danger {
      font-weight: 700;
      color: var(--error);
    }
    .row {
      display: flex;
      gap: 1rem;
      align-items: center;
    }
  `,
})
export class CaseSummaryComponent {
  protected readonly codes = inject(CodeLabels);
  readonly summary = input.required<IntakeSummaryView>();
  readonly people = input<SummaryPerson[]>([]);
  readonly serviceType = input('');
  readonly subType = input('');
  readonly supervisor = input('');

  protected readonly when = shortDateTime;
  protected readonly date = shortDate;
  protected readonly age = ageText;
  protected readonly reading = signal(false);
  protected readonly canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  protected readonly children = computed(() => this.people().filter((p) => p.isChild));
  /**
   * Demo validation video 3 (C-190, CJAMS SUMMARY "Service Type: Request For Services"): a case
   * opened from a request for services shows the intake purpose as its service type and the request
   * types (with the in-home sub-types) as the sub type; other cases keep the case label.
   */
  protected readonly serviceTypeText = computed(() => {
    const s = this.summary();
    if (s.requestTypes?.length) return this.codes.label('intake-purpose', s.purpose);
    return `${this.serviceType()}${this.subType() ? ' · ' + this.subType() : ''}`;
  });
  protected readonly requestSubTypeText = computed(() => {
    const s = this.summary();
    const types = (s.requestTypes ?? []).map((k) => this.codes.label('rfs-type', k));
    const subs = (s.requestSubTypes ?? []).map((k) => this.codes.label('in-home-subtype', k));
    return [...types, ...subs].join(' · ');
  });
  protected readonly headOfHousehold = computed(() => {
    const id = this.summary().headOfHouseholdPersonId;
    return this.people().find((p) => p.personId === id)?.name ?? 'Not recorded';
  });

  constructor() {
    void this.codes.load('report-channel', 'reporter-role', 'intake-purpose', 'rfs-type', 'in-home-subtype');
  }

  protected toggleReading(): void {
    const synth = window.speechSynthesis;
    if (this.reading()) {
      synth.cancel();
      this.reading.set(false);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(this.summary().narrative ?? '');
    utterance.onend = () => this.reading.set(false);
    this.reading.set(true);
    synth.speak(utterance);
  }
}
