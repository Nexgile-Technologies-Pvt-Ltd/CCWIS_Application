import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { BadgeComponent, shortDate } from '@ccwis/design/angular';
import type { ProgramAssignment } from '../core/api/ccwis-api';
import { CodeLabels } from './labels';

/**
 * Increment 234 (spec part B §B5): the program assignment grid — CPS/Case ID, primary program
 * area, sub program area, start date, end date, reason for end, updated by and (for open
 * assignments) the action column with Move and End. The same grid shows the move history without
 * actions. The wide table scrolls inside a focusable region, never the page.
 */
@Component({
  selector: 'ccwis-program-assignment-grid',
  imports: [BadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid-wrap" tabindex="0" role="region" [attr.aria-label]="name() + ' grid'">
      <table class="ds-table" [attr.aria-label]="name()">
        <thead>
          <tr>
            <th scope="col">Person</th>
            <th scope="col">CPS/Case ID</th>
            <th scope="col">Primary program area</th>
            <th scope="col">Sub program area</th>
            <th scope="col">Start date</th>
            <th scope="col">End date</th>
            <th scope="col">Reason for end</th>
            <th scope="col">Updated by</th>
            @if (actions()) {
              <th scope="col">Action</th>
            }
          </tr>
        </thead>
        <tbody>
          @for (a of rows(); track a.id) {
            <tr>
              <th scope="row">{{ a.givenName }} {{ a.familyName }}</th>
              <td>{{ caseNumber() || '—' }}</td>
              <td>{{ codes.label('program-area', a.programArea) }}</td>
              <td>{{ a.subProgramArea ? codes.label('sub-program-area', a.subProgramArea) : '—' }}</td>
              <td>{{ date(a.startOn) }}</td>
              <td>{{ a.endOn ? date(a.endOn) : '—' }}</td>
              <td>{{ a.endReason ? codes.label('program-end-reason', a.endReason) : '—' }}</td>
              <td>{{ a.updatedByName || '—' }}</td>
              @if (actions()) {
                <td class="act">
                  <ds-badge tone="success">Active</ds-badge>
                  @if (canWork()) {
                    <button
                      type="button"
                      class="ds-btn small"
                      (click)="picked.emit({ row: a, mode: 'move' })"
                    >
                      Move<span class="sr-only"> {{ a.givenName }} {{ a.familyName }}</span>
                    </button>
                    <button type="button" class="ds-btn small" (click)="picked.emit({ row: a, mode: 'end' })">
                      End<span class="sr-only"> {{ a.givenName }} {{ a.familyName }}</span>
                    </button>
                  }
                </td>
              }
            </tr>
          } @empty {
            <tr>
              <td [attr.colspan]="actions() ? 9 : 8" class="ds-muted">{{ empty() }}</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styles: `
    /* position: relative makes the wrapper the containing block of the buttons' absolute .sr-only
       text, so it is clipped with the table instead of widening the page at 390 px. */
    .grid-wrap {
      position: relative;
      overflow-x: auto;
      margin: 0 0 0.75rem;
    }
    /* The actions stay a table cell (a flex cell broke the row's frame): badge and buttons on one
       line, spaced. Person, case ID and dates on one line too; the frame scrolls sideways when the
       case column is narrow (UI refinement 2026-11-17). */
    td.act {
      white-space: nowrap;
    }
    td.act > * + * {
      margin-left: 0.25rem;
    }
    tbody :is(td, th):is(:nth-child(1), :nth-child(2), :nth-child(5), :nth-child(6)) {
      white-space: nowrap;
    }
  `,
})
export class ProgramAssignmentGridComponent {
  protected readonly codes = inject(CodeLabels);
  readonly rows = input<readonly ProgramAssignment[]>([]);
  /** The table's accessible name. */
  readonly name = input.required<string>();
  readonly caseNumber = input('');
  readonly actions = input(false);
  readonly canWork = input(false);
  readonly empty = input('No program assignments.');
  readonly picked = output<{ row: ProgramAssignment; mode: 'move' | 'end' }>();
  protected readonly date = shortDate;
}
