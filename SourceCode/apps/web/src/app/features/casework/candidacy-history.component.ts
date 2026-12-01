import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { shortDate, shortDateTime } from '@ccwis/design/angular';
import type { ServiceCaseView } from '../../core/api/casework-types';
import { CodeLabels, personName } from '../../shared/labels';

/**
 * Increment 151 (CJAMS Candidacy Determination "History" link, v3 28m40s): every candidacy
 * determination saved on the case, newest first, from the case's audit history.
 */
@Component({
  selector: 'ccwis-candidacy-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap" tabindex="0" role="region" aria-labelledby="ch-h">
      <table class="ch">
        <caption id="ch-h">
          Candidacy determination history
        </caption>
        <thead>
          <tr>
            <th scope="col">Saved</th>
            <th scope="col">By</th>
            <th scope="col">Child</th>
            <th scope="col">Determination</th>
            <th scope="col">Criteria</th>
            <th scope="col">EBP referral</th>
          </tr>
        </thead>
        <tbody>
          @for (r of rows(); track $index) {
            <tr>
              <td>{{ r.at }}</td>
              <td>{{ r.by }}</td>
              <td>{{ r.child }}</td>
              <td>{{ r.determination }}</td>
              <td>{{ r.criteria }}</td>
              <td>{{ r.ebp }}</td>
            </tr>
          } @empty {
            <tr>
              <td colspan="6" class="ds-muted">No candidacy determinations saved yet.</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styles: `
    .wrap {
      overflow-x: auto;
    }
    .ch {
      width: 100%;
      border-collapse: collapse;
    }
    .ch caption {
      text-align: left;
      font-weight: 700;
    }
    .ch th,
    .ch td {
      text-align: left;
      padding: 0.3rem 0.5rem;
      border-bottom: 1px solid var(--border);
    }
  `,
})
export class CandidacyHistoryComponent {
  private readonly codes = inject(CodeLabels);
  readonly case = input.required<ServiceCaseView>();

  protected readonly rows = computed(() => {
    const c = this.case();
    const child = (id: unknown) => personName(c.members.find((m) => m.personId === id)?.person);
    return c.history
      .filter((h) => h.action === 'casework.plan-candidacy-saved')
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((h) => {
        const d = h.detail ?? {};
        const list = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
        return {
          at: shortDateTime(h.at),
          by: h.actorName,
          child: child(d['childPersonId']),
          determination: [
            this.codes.label('candidacy-track', String(d['track'] ?? '')),
            d['candidate'] === true ? 'Yes' : d['candidate'] === false ? 'No' : '',
            typeof d['determinedOn'] === 'string' ? shortDate(d['determinedOn']) : '',
          ]
            .filter(Boolean)
            .join(' · '),
          criteria: list(d['criteria'])
            .map((k) => this.codes.label('candidacy-criterion', k))
            .join(', '),
          ebp: d['ebpReferral'] === true ? 'Yes' : d['ebpReferral'] === false ? 'No' : '',
        };
      });
  });
}
