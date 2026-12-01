import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { AlertComponent } from '@ccwis/design/angular';
import type { OohRequirementItem } from '../../../core/api/ooh-types';
import { agencyToday } from '../../../core/session/session.service';
import { CodeLabels } from '../../../shared/labels';
import { ageOn, type HealthRow } from './health-defs';
import { HealthOutOfHome } from './health-context';

const day = (v: string | null) => {
  if (!v) return '';
  const [y, m, d] = v.split('-');
  return `${m}/${d}/${y}`;
};

/** The words of one out-of-home exam item's status (never colour alone). */
export function examStatus(i: OohRequirementItem): { words: string; tone: string } {
  if (i.status === 'done')
    return { words: i.completedOn ? `Done ${day(i.completedOn)}` : 'Done', tone: 'tone-success' };
  if (i.status === 'overdue') return { words: `Overdue since ${day(i.dueOn)}`, tone: 'tone-error' };
  if (i.status === 'due')
    return {
      words: i.dueOn ? `Due ${day(i.dueOn)}` : 'To do',
      tone: i.dueSoon ? 'tone-warning' : 'tone-info',
    };
  if (i.status === 'no-access') return { words: 'No access', tone: '' };
  if (i.status === 'not-applicable') return { words: 'Not applicable', tone: '' };
  return { words: 'Not tracked yet', tone: '' };
}

/**
 * Video 10 validation (216): Health › Examination's out-of-home exam schedule, from the child's
 * out-of-home checklists (increment 233, `casework.ooh-requirements`): the 5-day physical, the
 * comprehensive medical, dental and vision exams in the first 60 days, then a yearly physical,
 * dental twice a year and yearly vision. Overdue and due-soon exams are alerts. Shown only to a
 * child in care. Also: exams whose next appointment date has passed with no later exam.
 */
@Component({
  selector: 'ccwis-health-exam-schedule',
  imports: [AlertComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (a of alerts(); track a.item) {
      <ds-alert
        [type]="a.status === 'overdue' ? 'error' : 'warning'"
        [heading]="a.label + (a.status === 'overdue' ? ' overdue' : ' due soon')"
      >
        <p>{{ words(a) }}. Record it below with the nature of exam.</p>
      </ds-alert>
    }
    @for (r of pastNext(); track r.id) {
      <ds-alert type="warning" heading="Next appointment date passed">
        <p>
          The next {{ codes.label('health-exam-nature', asText(r.values['natureOfExam'])) }} appointment was
          {{ day(asText(r.values['nextAppointmentOn'])) }}; no later exam is recorded.
        </p>
      </ds-alert>
    }
    @if (ooh.exams(); as items) {
      <section class="schedule" aria-labelledby="ooh-exams-h">
        <h3 id="ooh-exams-h">Out-of-home exam schedule</h3>
        <ul>
          @for (i of items; track i.item) {
            <li>
              <span>{{ i.label }}</span>
              <span [class]="'ds-pill ' + status(i).tone">{{ status(i).words }}</span>
            </li>
          }
        </ul>
      </section>
    } @else if (ooh.examsProblem(); as e) {
      <ds-alert type="error" heading="The out-of-home exam schedule did not load"
        ><p>{{ e }}</p></ds-alert
      >
    }
  `,
  styles: `
    .schedule h3 {
      margin: 0 0 0.25rem;
      font-size: 1rem;
    }
    ul {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      gap: 0.25rem;
    }
    li {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 0.5rem;
    }
  `,
})
export class HealthExamScheduleComponent {
  protected readonly ooh = inject(HealthOutOfHome);
  protected readonly codes = inject(CodeLabels);
  readonly rows = input<readonly HealthRow[]>([]);
  protected readonly day = day;
  protected readonly status = examStatus;
  protected readonly asText = (v: unknown) => (typeof v === 'string' ? v : null);
  protected readonly alerts = computed(() =>
    (this.ooh.exams() ?? []).filter((i) => i.status === 'overdue' || (i.status === 'due' && i.dueSoon)),
  );
  protected readonly pastNext = computed(() => {
    const today = agencyToday();
    const rows = this.rows();
    return rows.filter((r) => {
      const next = this.asText(r.values['nextAppointmentOn']);
      if (!next || next >= today) return false;
      return !rows.some(
        (o) => o !== r && o.values['natureOfExam'] === r.values['natureOfExam'] && (o.fromOn ?? '') >= next,
      );
    });
  });

  protected words(i: OohRequirementItem): string {
    return examStatus(i).words;
  }
}

/** Immunizations grouped by vaccine with the recommended schedule (code table `vaccine-schedule`). */
@Component({
  selector: 'ccwis-immunization-groups',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (groups().length) {
      <section aria-labelledby="imm-groups-h">
        <h3 id="imm-groups-h">By vaccine</h3>
        @for (g of groups(); track g.key) {
          <div class="group">
            <p>
              <strong>{{ g.label }}</strong> · {{ g.rows.length }}
              {{ g.rows.length === 1 ? 'dose' : 'doses' }}
              recorded
            </p>
            <p class="ds-hint">Recommended: {{ g.schedule }}</p>
            <ul>
              @for (r of g.rows; track r.id) {
                <li>
                  {{ day(r.fromOn) }} · age {{ age(r.fromOn) }} ·
                  {{ codes.label('immunization-status', str(r.values['status'])) }}
                </li>
              }
            </ul>
          </div>
        }
      </section>
    }
  `,
  styles: `
    h3 {
      margin: 0.5rem 0 0.25rem;
      font-size: 1rem;
    }
    .group p {
      margin: 0.25rem 0;
    }
    ul {
      margin: 0 0 0.5rem;
    }
  `,
})
export class ImmunizationGroupsComponent {
  protected readonly codes = inject(CodeLabels);
  readonly rows = input<readonly HealthRow[]>([]);
  readonly birthDate = input<string | null>(null);
  protected readonly day = day;
  protected readonly str = (v: unknown) => (typeof v === 'string' ? v : '');
  protected age(on: string | null): string {
    return ageOn(this.birthDate(), on);
  }
  protected readonly groups = computed(() => {
    const by = new Map<string, HealthRow[]>();
    for (const r of this.rows()) {
      const k = this.str(r.values['vaccine']) || 'other';
      by.set(k, [...(by.get(k) ?? []), r]);
    }
    return [...by.entries()].map(([key, rows]) => ({
      key,
      label: this.codes.label('vaccine', key),
      schedule: this.codes.label('vaccine-schedule', key),
      rows: [...rows].sort((a, b) => (a.fromOn ?? '').localeCompare(b.fromOn ?? '')),
    }));
  });
}
