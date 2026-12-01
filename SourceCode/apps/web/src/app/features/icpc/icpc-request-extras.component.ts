import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  type OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, IconComponent, shortDate, StatusChipComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import { CodeLabels } from '../../shared/labels';
import type { IcpcRequestView } from './icpc-types';

/** Increment 180: the code tables this component shows. */
export const ICPC_180_TABLES = ['icpc-priority-reason', 'icpc-placement-status', 'icpc-closure-reason'];

/**
 * Increment 180 (fidelity audit ICPC-5, ICPC-8, ICPC-14, ICPC-21): a priority request under ICPC
 * Regulation No. 7 (the court's ground and order date; Form 101 joins the checklist), copying the
 * request into a new draft, and the Form 100B placement status once the receiving state approved it.
 */
@Component({
  selector: 'ccwis-icpc-request-extras',
  imports: [IconComponent, FormsModule, AlertComponent, StatusChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let r = request();
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference">
        @for (d of p.details; track $index) {
          <p>{{ d.message }}</p>
        } @empty {
          <p>{{ p.message }}</p>
        }
      </ds-alert>
    }
    @if (r.priority) {
      <p>
        <ds-status-chip label="Priority (Regulation 7)" tone="warning" />
        {{ codes.label('icpc-priority-reason', r.priorityReason) }} · court order
        {{ date(r.priorityOrderOn!) }}
      </p>
    }
    @if (r.placementStatus?.length) {
      <h4 class="h4">Placement status (ICPC-100B)</h4>
      <ul class="plain">
        @for (s of r.placementStatus; track $index) {
          <li>
            {{ date(s.on) }}: {{ codes.label('icpc-placement-status', s.status) }}
            {{ s.newPlacement ? '· ' + s.newPlacement : '' }}{{ s.reason ? '· ' + s.reason : '' }}
            {{ s.sentOn ? '· 100B sent ' + date(s.sentOn) : '' }}
          </li>
        }
      </ul>
    }
    @if (r.closureReason) {
      <p class="ds-muted">
        Supervision ended: {{ codes.label('icpc-closure-reason', r.closureReason) }}
        {{ r.closureSentOn ? '· 100B sent ' + date(r.closureSentOn) : '' }}
      </p>
    }
    @if (canWork()) {
      @if (r.status === 'draft') {
        <form class="sub" (ngSubmit)="savePriority()">
          <fieldset class="ds-form-panel">
            <legend>Priority placement (ICPC Regulation No. 7)</legend>
            <label class="ds-check"
              ><input type="checkbox" name="priority" [(ngModel)]="pri.priority" /> The court ordered a
              priority placement</label
            >
            @if (pri.priority) {
              <div class="ds-field">
                <label [for]="'icpc-pr-' + r.id">The court's ground</label>
                <select [id]="'icpc-pr-' + r.id" name="reason" [(ngModel)]="pri.reason">
                  <option value="">Choose…</option>
                  @for (o of codes.options('icpc-priority-reason'); track o.key) {
                    <option [value]="o.key">{{ o.label }}</option>
                  }
                </select>
              </div>
              <div class="ds-field">
                <label [for]="'icpc-po-' + r.id">Date of the court's order</label>
                <input
                  [id]="'icpc-po-' + r.id"
                  type="date"
                  name="orderOn"
                  [max]="today"
                  [(ngModel)]="pri.orderOn"
                />
              </div>
            }
            <button
              type="submit"
              class="ds-btn"
              [disabled]="
                busy() || (pri.priority && (!pri.reason || !pri.orderOn)) || pri.priority === r.priority
              "
            >
              Save the priority
            </button>
          </fieldset>
        </form>
      }
      @if (r.status === 'approved') {
        <form class="sub" (ngSubmit)="saveStatus()">
          <fieldset class="ds-form-panel ds-form-group">
            <legend><ds-icon name="location_on" [size]="20" />Report the placement status (ICPC-100B)</legend>
            <div class="ds-field">
              <label [for]="'icpc-ps-' + r.id">Status</label>
              <select [id]="'icpc-ps-' + r.id" name="status" [(ngModel)]="s.status">
                <option value="">Choose…</option>
                @for (o of codes.options('icpc-placement-status'); track o.key) {
                  <option [value]="o.key">{{ o.label }}</option>
                }
              </select>
            </div>
            <div class="ds-field">
              <label [for]="'icpc-pd-' + r.id">Status date</label>
              <input [id]="'icpc-pd-' + r.id" type="date" name="on" [max]="today" [(ngModel)]="s.on" />
            </div>
            @if (s.status === 'changed') {
              <div class="ds-field">
                <label [for]="'icpc-pn-' + r.id">New placement</label>
                <input
                  [id]="'icpc-pn-' + r.id"
                  name="newPlacement"
                  maxlength="300"
                  [(ngModel)]="s.newPlacement"
                />
              </div>
            }
            @if (s.status && s.status !== 'placed') {
              <div class="ds-field">
                <label [for]="'icpc-px-' + r.id">Reason</label>
                <input [id]="'icpc-px-' + r.id" name="reason" maxlength="2000" [(ngModel)]="s.reason" />
              </div>
            }
            <div class="ds-field">
              <label [for]="'icpc-p1-' + r.id">100B sent to the compact administrator on</label>
              <input
                [id]="'icpc-p1-' + r.id"
                type="date"
                name="sentOn"
                [max]="today"
                [(ngModel)]="s.sentOn"
              />
            </div>
            <button type="submit" class="ds-btn" [disabled]="busy() || !s.status || !s.on">
              Report the status
            </button>
          </fieldset>
        </form>
      }
      <button type="button" class="ds-btn secondary" [disabled]="busy()" (click)="copy()">
        Copy the request<span class="sr-only"> {{ r.requestNumber }}</span>
      </button>
    }
  `,
  styleUrl: '../casework/removals-section.component.css',
})
export class IcpcRequestExtrasComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly request = input.required<IcpcRequestView>();
  readonly canWork = input(false);
  readonly done = output<string>();
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly date = shortDate;
  protected readonly today = agencyToday();
  protected pri = { priority: false, reason: '', orderOn: '' };
  protected s = { status: '', on: '', reason: '', newPlacement: '', sentOn: '' };

  ngOnInit(): void {
    const r = this.request();
    this.pri = { priority: r.priority, reason: r.priorityReason ?? '', orderOn: r.priorityOrderOn ?? '' };
  }

  protected savePriority = () =>
    this.run(async () => {
      await this.api.icpcPut(
        `requests/${this.request().id}/priority`,
        this.pri.priority
          ? { priority: true, priorityReason: this.pri.reason, priorityOrderOn: this.pri.orderOn }
          : { priority: false },
        this.request().version,
      );
      return this.pri.priority
        ? 'Priority request saved; Form 101 added to the checklist.'
        : 'Priority removed.';
    });

  protected saveStatus = () =>
    this.run(async () => {
      const s = this.s;
      await this.api.icpcPut(
        `requests/${this.request().id}/placement-status`,
        {
          status: s.status,
          on: s.on,
          ...(s.reason.trim() ? { reason: s.reason } : {}),
          ...(s.newPlacement.trim() ? { newPlacement: s.newPlacement } : {}),
          ...(s.sentOn ? { sentOn: s.sentOn } : {}),
        },
        this.request().version,
      );
      this.s = { status: '', on: '', reason: '', newPlacement: '', sentOn: '' };
      return 'Placement status reported.';
    });

  protected copy = () =>
    this.run(async () => {
      await this.api.icpcPost(`requests/${this.request().id}/copy`, {});
      return 'Request copied into a new draft.';
    });

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      this.done.emit(await work());
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
