import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IconComponent, shortDate, shortDateTime } from '@ccwis/design/angular';
import type { DisclosureInfo } from '../../core/api/guardianship-types';

export type { DisclosureInfo } from '../../core/api/guardianship-types';

/**
 * Increment 189 (GAP-14; FD 06 ¶73-75, img2/img12/img1, S-GAP r85-87): what the Disclosure
 * Checklist shows around its items: the provider ID, the guardians, who entered it, a Print button
 * and the history grid. Increment 270 (GAP2-8): each guardian's name, date of birth and
 * relationship to the child on its own line (the video's "Secondary guardian DOB" label defect D5 is
 * not copied); items 1-5 are answered by the system (no fixed "Yes" start any more).
 */
@Component({
  selector: 'ccwis-gap-disclosure-info',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let i = info();
    <section class="sub" aria-label="Disclosure checklist details">
      <dl class="ds-dl">
        <dt>Provider ID</dt>
        <dd>
          {{ i.providerId ?? 'Choose the relative’s home first'
          }}{{ i.providerName ? ' · ' + i.providerName : '' }}
        </dd>
        @for (g of i.guardians; track $index) {
          @let who = g.position === 'primary' ? 'Primary guardian' : 'Secondary guardian';
          <dt>{{ who }} name</dt>
          <dd>{{ g.name ?? 'Not recorded' }}</dd>
          <dt>{{ who }} date of birth</dt>
          <dd>{{ g.birthDate ? date(g.birthDate) : 'Not recorded' }}</dd>
          <dt>{{ who }} relationship</dt>
          <dd>{{ g.relationship ?? 'Not recorded on the application' }}</dd>
        }
        <dt>Entered by</dt>
        <dd>{{ i.enteredBy ?? 'Not saved yet' }}</dd>
      </dl>
      <button type="button" class="ds-btn small no-print" (click)="print()">
        <ds-icon name="print" [size]="16" /> Print the disclosure checklist
      </button>
      @if (i.history.length) {
        <div class="table-wrap" tabindex="0" role="region" aria-label="Disclosure checklist history">
          <table class="ds-table">
            <caption>
              Disclosure checklist history
            </caption>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Action</th>
                <th scope="col">By</th>
                <th scope="col">Note</th>
              </tr>
            </thead>
            <tbody>
              @for (h of i.history; track $index) {
                <tr>
                  <td>{{ when(h.at) }}</td>
                  <td>{{ h.event }}</td>
                  <td>{{ h.by ?? '' }}</td>
                  <td>{{ h.note ?? '' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
  styleUrl: './removals-section.component.css',
})
export class GapDisclosureInfoComponent {
  readonly info = input.required<DisclosureInfo>();
  protected readonly date = shortDate;
  protected readonly when = shortDateTime;

  protected print(): void {
    window.print();
  }
}
