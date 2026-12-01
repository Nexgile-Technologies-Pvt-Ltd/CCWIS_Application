import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { displayZoneOption, IconComponent, shortDate } from '@ccwis/design/angular';
import { AssessmentPdfApi } from '../../core/api/assessment-pdf-api';
import { CcwisApi, type ServiceCaseView } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { personName, statusOf } from '../../shared/labels';

type Version = ServiceCaseView['planVersions'][number];

/** Increment 236 (B12 Documents column): the document names. */
export const PLAN_DOCUMENTS = { 'in-home': 'In-Home', 'out-of-home': 'Out-of-Home' } as const;

/**
 * The CJAMS version name: "SPLAN- " and when the version was created (MM/DD/YYYY hh:mm:ss).
 * Increment 181: in the agency's time zone and with AM/PM (a 12-hour time without it was
 * ambiguous: "09:30:12" for a 9:30 PM version).
 */
export function splanName(createdAt: string | undefined): string {
  if (!createdAt) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    ...displayZoneOption(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).formatToParts(new Date(createdAt));
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? '';
  return `SPLAN- ${p('month')}/${p('day')}/${p('year')} ${p('hour')}:${p('minute')}:${p('second')} ${p('dayPeriod').toUpperCase()}`;
}

/**
 * Increment 123 (CJAMS service plan versions grid): every version of the plan, newest first.
 * Increment 151 (CJAMS Service Plan Versions, v3 32m48s): the version name "SPLAN-<created>" with
 * its period, the persons benefiting, the signatures captured on it, its status, who sent it and
 * who decided, and Delete on a draft that was never sent.
 * Increment 236 (out-of-home spec part B, B12; OOH-40): the columns Version Name / Persons
 * Benefiting / Documents (In-Home / Out-of-Home, printed by the server) / Signatures (View / Capture
 * Signatures) / Status / Actions; the paper-plane button sends the version to a supervisor chosen in
 * the routing grid, and the supervisor approves (✓) or rejects (✕, with the reason) on the row.
 */
@Component({
  selector: 'ccwis-plan-versions',
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (versions().length) {
      <h3 class="h3" id="pv-h">Service Plan Versions</h3>
      @if (problem(); as e) {
        <p class="ds-error" role="alert">{{ e }}</p>
      }
      <div class="wrap" tabindex="0" role="region" aria-labelledby="pv-h">
        <table class="pv" aria-labelledby="pv-h">
          <thead>
            <tr>
              <th scope="col">Version Name</th>
              <th scope="col">Persons Benefiting</th>
              <th scope="col">Documents</th>
              <th scope="col">Signatures</th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            @for (v of versions(); track v.id; let first = $first) {
              @let label = splan(v.createdAt) || 'Version ' + v.versionNo;
              <tr>
                <th scope="row">
                  {{ label }}
                  <span class="ds-muted block"
                    >{{ v.startOn ? date(v.startOn) + (v.endOn ? ' to ' + date(v.endOn) : '') : '—' }}
                    @if (v.name) {
                      · {{ v.name }}
                    }
                  </span>
                  @if (v.restricted) {
                    <span class="block"><strong>Restricted</strong></span>
                  }
                </th>
                <td>{{ people(v) || '—' }}</td>
                <td>
                  @for (d of v.documents ?? []; track d) {
                    <button type="button" class="ds-btn small link" [disabled]="busy()" (click)="print(v, d)">
                      {{ documents[d] }}<span class="sr-only"> document of {{ label }}</span>
                    </button>
                  } @empty {
                    <span class="ds-muted">—</span>
                  }
                </td>
                <td>
                  <button
                    type="button"
                    class="ds-btn small link"
                    [attr.aria-expanded]="viewing() === v.id"
                    (click)="viewing.set(viewing() === v.id ? '' : v.id)"
                  >
                    View<span class="sr-only"> signatures on {{ label }}</span> ({{
                      (v.signatures ?? []).length
                    }})
                  </button>
                  @if (first && (canWork() || mayCapture())) {
                    <button type="button" class="ds-btn small link" (click)="capture.emit(v)">
                      Capture signatures<span class="sr-only"> on {{ label }}</span>
                    </button>
                  }
                  @if (viewing() === v.id) {
                    @for (s of v.signatures ?? []; track s.id) {
                      <span class="block">{{ s.name }} · {{ date(s.signedOn) }}</span>
                    } @empty {
                      <span class="ds-muted block">None</span>
                    }
                  }
                </td>
                <td>
                  <span [class]="'ds-pill tone-' + statusOf(v.status).tone">{{
                    statusOf(v.status).label
                  }}</span>
                  @if (v.submittedAt) {
                    <span class="ds-muted block"
                      >Sent {{ date(v.submittedAt) }}{{ v.submittedBy ? ' · ' + v.submittedBy : '' }}</span
                    >
                  }
                  @if (v.decidedAt) {
                    <span class="ds-muted block"
                      >Decided {{ date(v.decidedAt) }}{{ v.decidedBy ? ' · ' + v.decidedBy : '' }}</span
                    >
                  }
                </td>
                <td class="acts">
                  @if (canWork() && first && (v.status === 'draft' || v.status === 'returned')) {
                    <button
                      type="button"
                      class="ds-btn small icon"
                      [disabled]="busy() || !ready()"
                      [title]="ready() ? 'Send to supervisor' : 'Complete the checks first'"
                      (click)="send.emit(v)"
                    >
                      <ds-icon name="send" [size]="18" /><span class="sr-only"
                        >Send {{ label }} to supervisor</span
                      >
                    </button>
                  }
                  @if (v.approval; as a) {
                    <button
                      type="button"
                      class="ds-btn small icon"
                      title="Approve"
                      [disabled]="busy()"
                      (click)="approve(a)"
                    >
                      <ds-icon name="check" [size]="18" /><span class="sr-only">Approve {{ label }}</span>
                    </button>
                    <button
                      type="button"
                      class="ds-btn small icon"
                      title="Reject"
                      [disabled]="busy()"
                      (click)="rejecting.set(v.id)"
                    >
                      <ds-icon name="close" [size]="18" /><span class="sr-only">Reject {{ label }}</span>
                    </button>
                  }
                  @if (canWork() && v.status === 'draft' && !v.submittedAt) {
                    <button type="button" class="ds-btn small danger" [disabled]="busy()" (click)="remove(v)">
                      Delete<span class="sr-only"> version {{ splan(v.createdAt) }}</span>
                    </button>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      @for (v of versions(); track v.id) {
        @if (rejecting() === v.id && v.approval; as a) {
          <form class="ds-stack reject" (ngSubmit)="reject(a)" aria-labelledby="pv-rj-h">
            <h4 class="h4" id="pv-rj-h">Reject {{ splan(v.createdAt) }}</h4>
            <div class="ds-field">
              <label for="pv-note">Reason <span class="ds-req">(required)</span></label>
              <textarea id="pv-note" name="pvNote" rows="3" [(ngModel)]="note"></textarea>
            </div>
            <div class="ds-row-actions">
              <button type="submit" class="ds-btn primary" [disabled]="busy() || !note.trim()">Reject</button>
              <button type="button" class="ds-btn" (click)="rejecting.set('')">Cancel</button>
            </div>
          </form>
        }
      }
    }
  `,
  styles: `
    .wrap {
      overflow-x: auto;
    }
    .pv {
      width: 100%;
      border-collapse: collapse;
    }
    .pv th,
    .pv td {
      text-align: left;
      vertical-align: top;
      padding: 0.4rem 0.5rem;
      border-bottom: 1px solid var(--border);
    }
    .block {
      display: block;
      font-weight: 400;
    }
    .acts {
      white-space: nowrap;
    }
    .reject {
      margin-top: 0.75rem;
    }
  `,
})
export class PlanVersionsComponent {
  private readonly api = inject(CcwisApi);
  private readonly pdfs = inject(AssessmentPdfApi);
  readonly versions = input.required<ServiceCaseView['planVersions']>();
  readonly members = input<ServiceCaseView['members']>([]);
  /** The family worker of the open case: send, delete and capture signatures. */
  readonly canWork = input(false);
  /** The supervisor reviewing the pending version also captures signatures (increment 151). */
  readonly mayCapture = input(false);
  /** The checks of the latest version are met (the paper plane is enabled). */
  readonly ready = input(true);
  readonly changed = output<string>();
  /** Increment 236: the paper plane (the panel opens the routing grid). */
  readonly send = output<Version>();
  /** Increment 236: Capture Signatures on the latest version. */
  readonly capture = output<Version>();
  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly viewing = signal('');
  protected readonly rejecting = signal('');
  protected note = '';
  protected readonly date = shortDate;
  protected readonly statusOf = statusOf;
  protected readonly splan = splanName;
  protected readonly documents = PLAN_DOCUMENTS;

  protected people(v: Version): string {
    return (v.beneficiaryPersonIds ?? [])
      .map((id) => personName(this.members().find((m) => m.personId === id)?.person))
      .join(', ');
  }

  protected remove = (v: Version) =>
    this.run(() => this.api.casework(`plans/${v.id}/remove`), 'Service plan version deleted.');

  protected print = (v: Version, d: 'in-home' | 'out-of-home') =>
    this.run(() => this.pdfs.downloadPath(`casework/plans/${v.id}/documents/${d}`, `${d}-service-plan`), '');

  protected approve = (a: { id: string; version: number }) =>
    this.run(() => this.api.decideApproval(a, 'approve'), 'Service plan version approved.');

  /** Reject is the approval queue's return, with the supervisor's reason (as the permanency plan, 235). */
  protected reject = (a: { id: string; version: number }) =>
    this.run(async () => {
      await this.api.decideApproval(a, 'return', this.note.trim());
      this.rejecting.set('');
      this.note = '';
    }, 'Service plan version rejected.');

  private async run(work: () => Promise<unknown>, message: string): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await work();
      if (message) this.changed.emit(message);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    } finally {
      this.busy.set(false);
    }
  }
}
