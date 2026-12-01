import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { shortDate } from '@ccwis/design/angular';
import type { RelatedReport } from '../core/api/cps-types';
import { CodeLabels } from './labels';

/** Whole days from a start date to today (or to an end date), for the case banner ("N days elapsed"). */
export function elapsedDays(start: string | null | undefined, end?: string | null): string {
  if (!start) return '—';
  const days = Math.floor(
    (Date.parse(end ?? new Date(Date.now()).toISOString()) - Date.parse(start)) / 86_400_000,
  );
  return `${Math.max(0, days)} day${days === 1 ? '' : 's'}`;
}

/** The head of household's name from a case summary's people, or "Not recorded". */
export function householdHead(
  personId: string | null | undefined,
  people: readonly { personId: string; name: string }[],
): string {
  return people.find((p) => p.personId === personId)?.name ?? 'Not recorded';
}

/**
 * CJAMS banner "Related cases" (increment 105): the other reports about the same people, with the
 * CPS case or service case each opened, newest first.
 */
@Component({
  selector: 'ccwis-related-cases',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details class="related">
      <summary>Related cases ({{ related().length + (connected() ? 1 : 0) }})</summary>
      <ul>
        <!-- Increment 189 (CC-13; img7): the connected service case under the CPS ribbon link. -->
        @if (connected(); as sc) {
          <li>
            Connected service case:
            <a [routerLink]="['/app/casework/cases', sc.id]">{{ sc.caseNumber }}</a>
          </li>
        }
        @for (r of related(); track r.reportId) {
          <li>
            <a [routerLink]="['/app/intake/reports', r.reportId]">{{ r.reportNumber }}</a>
            <span class="ds-muted">
              · {{ date(r.receivedAt) }} · {{ codes.label('intake-purpose', r.purpose) }}
              {{
                r.decision ? ' · ' + codes.label('screening-recommendation', r.decision) : ' · not decided'
              }}</span
            >
            @if (r.investigationId) {
              · <a [routerLink]="['/app/investigation/cases', r.investigationId]">CPS case</a>
            }
            @if (r.serviceCaseId) {
              · <a [routerLink]="['/app/casework/cases', r.serviceCaseId]">Service case</a>
            }
          </li>
        } @empty {
          @if (!connected()) {
            <li class="ds-muted">No other reports about these people.</li>
          }
        }
      </ul>
    </details>
  `,
  styles: `
    .related {
      margin: 0.5rem 0;
    }
    .related summary {
      cursor: pointer;
      font-weight: 700;
    }
  `,
})
export class RelatedCasesComponent {
  protected readonly codes = inject(CodeLabels);
  readonly related = input<RelatedReport[]>([]);
  /** Increment 189 (CC-13): the CPS case's connected service case, if any. */
  readonly connected = input<{ id: string; caseNumber: string } | null | undefined>(null);
  protected readonly date = shortDate;

  constructor() {
    void this.codes.load('intake-purpose', 'screening-recommendation');
  }
}
