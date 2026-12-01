import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { shortDate } from '@ccwis/design/angular';
import type { FamilyCase } from '../../core/api/case-connect-types';

/**
 * Demo validation (video 15, spec part B, B1 "Re-use"): the family's open service cases as a grid,
 * CASE NUMBER / STATUS / COUNTY / START DATE / END DATE, with a Select radio per row. The chosen
 * case id is the two-way `target`; `none` is the value that means no row is selected yet.
 */
@Component({
  selector: 'ccwis-case-connect-family-grid',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <table class="family">
      <caption class="sr-only">
        The family's service cases: select the one to re-use
      </caption>
      <thead>
        <tr>
          <th scope="col"><span class="sr-only">Select</span></th>
          <th scope="col">Case number</th>
          <th scope="col">Status</th>
          <th scope="col">County</th>
          <th scope="col">Start date</th>
          <th scope="col">End date</th>
        </tr>
      </thead>
      <tbody>
        @for (f of cases(); track f.id) {
          <tr>
            <td>
              <input
                type="radio"
                name="cc-target"
                [value]="f.id"
                [ngModel]="target()"
                (ngModelChange)="target.set($event)"
                [attr.aria-label]="'Select ' + f.caseNumber"
              />
            </td>
            <td>{{ f.caseNumber }}</td>
            <td>{{ f.status }}</td>
            <td>{{ f.county || '—' }}</td>
            <td>{{ f.startOn ? date(f.startOn) : '—' }}</td>
            <td>{{ f.endOn ? date(f.endOn) : '—' }}</td>
          </tr>
        }
      </tbody>
    </table>
    @if (target() === none()) {
      <p class="ds-hint">Select the case to re-use.</p>
    }
  `,
  styles: `
    .family {
      width: 100%;
      border-collapse: collapse;
      margin-top: 0.5rem;
      font-size: 0.95rem;
    }
    .family th,
    .family td {
      text-align: left;
      padding: 0.35rem 0.5rem;
      border-bottom: 1px solid var(--border);
    }
  `,
})
export class CaseConnectFamilyGridComponent {
  readonly cases = input.required<readonly FamilyCase[]>();
  readonly none = input.required<string>();
  readonly target = model.required<string>();
  protected readonly date = shortDate;
}
