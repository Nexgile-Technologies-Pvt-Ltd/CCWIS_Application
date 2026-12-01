import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { shortDate, shortDateTime } from '@ccwis/design/angular';
import type { CaseAssignment } from '../core/api/cps-types';
import { CodeLabels } from './labels';

/**
 * CJAMS ASSIGNMENTS (increment 120): who was assigned to the case, with which responsibility, from
 * when to when, and why it ended (reassigned, case closed).
 *
 * Increment 152 (CJAMS ASSIGNMENTS tab opened, v1 f1756 @58m30s): the CJAMS columns Local Department,
 * Unit, Assigned By, Assigned To, Responsibility, Child, Start Date, End Date and Action. The product
 * assigns workers to the whole case, so Child is empty (as in the frame for a "Family" assignment).
 * View shows the times and why the assignment ended; editing an assignment is not offered (the video
 * never opens it; reassignment stays with the supervisor's Reassign).
 */
@Component({
  selector: 'ccwis-assignment-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card" aria-labelledby="asg-h">
      <header><h2 id="asg-h">Assignments</h2></header>
      <div class="ds-card-body">
        @if (assignments().length) {
          <div class="scroll">
            <table class="asg">
              <caption class="sr-only">
                Who was assigned to this case
              </caption>
              <thead>
                <tr>
                  <th scope="col">Local Department</th>
                  <th scope="col">Unit</th>
                  <th scope="col">Assigned By</th>
                  <th scope="col">Assigned To</th>
                  <th scope="col">Responsibility</th>
                  <th scope="col">Child</th>
                  <th scope="col">Start Date</th>
                  <th scope="col">End Date</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                @for (a of assignments(); track a.id) {
                  <tr>
                    <td>{{ a.localDepartment || '—' }}</td>
                    <td>{{ a.unit || '—' }}</td>
                    <td>{{ a.assignedByName || '—' }}</td>
                    <th scope="row">{{ a.userName }}</th>
                    <td>{{ codes.label('assignment-responsibility', a.responsibility) }}</td>
                    <td></td>
                    <td>{{ day(a.startedAt) }}</td>
                    <td>{{ a.endedAt ? day(a.endedAt) : '' }}</td>
                    <td>
                      <button
                        type="button"
                        class="ds-btn small"
                        [attr.aria-expanded]="open() === a.id"
                        [attr.aria-controls]="'asg-d-' + a.id"
                        (click)="toggle(a.id)"
                      >
                        View<span class="sr-only"> the assignment of {{ a.userName }}</span>
                      </button>
                    </td>
                  </tr>
                  @if (open() === a.id) {
                    <tr [id]="'asg-d-' + a.id">
                      <td colspan="9">
                        <dl class="ds-dl">
                          <dt>Assigned</dt>
                          <dd>{{ when(a.startedAt) }} by {{ a.assignedByName || '—' }}</dd>
                          <dt>Ended</dt>
                          <dd>
                            @if (a.endedAt) {
                              {{ when(a.endedAt) }} ({{
                                codes.label('assignment-end-reason', a.endReason ?? '')
                              }})
                            } @else {
                              Current
                            }
                          </dd>
                        </dl>
                      </td>
                    </tr>
                  }
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="ds-muted">No assignments recorded.</p>
        }
      </div>
    </section>
  `,
  styles: `
    .scroll {
      overflow-x: auto;
    }
    .asg {
      width: 100%;
      border-collapse: collapse;
    }
    .asg th,
    .asg td {
      text-align: left;
      padding: 0.4rem 0.5rem;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    .asg tbody th {
      font-weight: 600;
    }
  `,
})
export class AssignmentHistoryComponent {
  protected readonly codes = inject(CodeLabels);
  readonly assignments = input<readonly CaseAssignment[]>([]);
  protected readonly open = signal<string | null>(null);
  protected readonly when = shortDateTime;
  protected readonly day = shortDate;

  constructor() {
    void this.codes.load('assignment-responsibility', 'assignment-end-reason');
  }

  protected toggle(id: string): void {
    this.open.update((o) => (o === id ? null : id));
  }
}
