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
import {
  AlertComponent,
  fromLocalInput,
  localInputValue,
  shortDateTime,
  StatusChipComponent,
} from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { type ApiProblem, toProblem } from '../../core/api/api';
import { CodeLabels, statusOf } from '../../shared/labels';

interface EarlyNotice {
  id: string;
  version: number;
  caseId: string;
  tribe: string;
  event: string;
  eventAt: string;
  dueAt: string;
  phoneAt: string | null;
  phoneContact: string | null;
  writtenAt: string | null;
  writtenMethod: string | null;
  status: string;
  late: boolean | null;
}

/** `datetime-local` value (local time, minutes) to an ISO instant, and back. */
const toIso = (local: string) => fromLocalInput(local);
const nowLocal = () => localInputValue(Date.now());

/**
 * MIFPA notices to the child's tribes (increment 80; Q22-3): within 24 hours of an assessment or a
 * missing child, 7 days when services start, 7 business days after a voluntary placement, each by
 * telephone and by email or fax (Minn. Stat. 260.761 subd. 2, 8; 260.765 subd. 2).
 */
@Component({
  selector: 'ccwis-icwa-early-notices',
  imports: [FormsModule, AlertComponent, StatusChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="transfer" [attr.aria-labelledby]="'mn-h-' + childId()">
      <h4 class="h4" [id]="'mn-h-' + childId()">MIFPA notices to the tribe</h4>
      @if (problem(); as p) {
        <ds-alert type="error" heading="That did not work" [reference]="p.reference">
          @for (d of p.details; track $index) {
            <p>{{ d.message }}</p>
          } @empty {
            <p>{{ p.message }}</p>
          }
        </ds-alert>
      }
      @for (n of items(); track n.id) {
        <article class="episode" [attr.aria-labelledby]="'mn-' + n.id">
          <p [id]="'mn-' + n.id">
            <strong>{{ codes.label('early-notice-event', n.event) }}</strong> ·
            {{ codes.label('tribe', n.tribe) }} · due {{ when(n.dueAt) }}
            <ds-status-chip [label]="label(n)" [tone]="statusOf(tone(n)).tone" />
          </p>
          <p class="ds-muted">
            Telephone:
            {{ n.phoneAt ? when(n.phoneAt) + (n.phoneContact ? ' · ' + n.phoneContact : '') : 'not yet' }} ·
            Written:
            {{
              n.writtenAt
                ? when(n.writtenAt) + ' by ' + codes.label('early-notice-written', n.writtenMethod!)
                : 'not yet'
            }}
          </p>
          @if (canWork() && n.status === 'due') {
            @let f = formFor(n);
            <form class="inline" (ngSubmit)="record(n)">
              <fieldset class="ds-form-panel">
                <legend>Record the notice to {{ codes.label('tribe', n.tribe) }}</legend>
                @if (!n.phoneAt) {
                  <div class="ds-field">
                    <label [for]="'mn-p-' + n.id">Telephoned at</label>
                    <input
                      [id]="'mn-p-' + n.id"
                      name="phoneAt"
                      type="datetime-local"
                      [(ngModel)]="f.phoneAt"
                    />
                  </div>
                  <div class="ds-field">
                    <label [for]="'mn-c-' + n.id">Spoke to</label>
                    <input
                      [id]="'mn-c-' + n.id"
                      name="contact"
                      maxlength="200"
                      [(ngModel)]="f.phoneContact"
                    />
                  </div>
                }
                @if (!n.writtenAt) {
                  <div class="ds-field">
                    <label [for]="'mn-w-' + n.id">Written notice sent at</label>
                    <input
                      [id]="'mn-w-' + n.id"
                      name="writtenAt"
                      type="datetime-local"
                      [(ngModel)]="f.writtenAt"
                    />
                  </div>
                  <div class="ds-field">
                    <label [for]="'mn-m-' + n.id">Sent by</label>
                    <select [id]="'mn-m-' + n.id" name="method" [(ngModel)]="f.writtenMethod">
                      <option value="">Choose…</option>
                      @for (o of codes.options('early-notice-written'); track o.key) {
                        <option [value]="o.key">{{ o.label }}</option>
                      }
                    </select>
                  </div>
                }
                <button type="submit" class="ds-btn" [disabled]="busy() || (!f.phoneAt && !f.writtenAt)">
                  Record
                </button>
              </fieldset>
            </form>
          }
        </article>
      } @empty {
        <p class="ds-muted">No MIFPA notices.</p>
      }
      @if (canWork()) {
        <form class="inline" (ngSubmit)="open()">
          <fieldset class="ds-form-panel">
            <legend>Start a MIFPA notice</legend>
            <div class="ds-field">
              <label [for]="'mn-e-' + childId()">Event</label>
              <select [id]="'mn-e-' + childId()" name="event" [(ngModel)]="draft.event">
                <option value="">Choose…</option>
                @for (o of codes.options('early-notice-event'); track o.key) {
                  <option [value]="o.key">{{ o.label }}</option>
                }
              </select>
            </div>
            <div class="ds-field">
              <label [for]="'mn-t-' + childId()">When it happened</label>
              <input
                [id]="'mn-t-' + childId()"
                name="eventAt"
                type="datetime-local"
                [(ngModel)]="draft.eventAt"
              />
            </div>
            <button type="submit" class="ds-btn" [disabled]="busy() || !draft.event || !draft.eventAt">
              Start the notice
            </button>
          </fieldset>
        </form>
      }
    </section>
  `,
  styleUrl: './icwa.css',
})
export class IcwaEarlyNoticesComponent implements OnInit {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly childId = input.required<string>();
  readonly caseId = input.required<string>();
  readonly canWork = input(false);
  readonly changed = output<string>();

  protected readonly items = signal<EarlyNotice[]>([]);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly busy = signal(false);
  protected readonly when = shortDateTime;
  protected readonly statusOf = statusOf;
  protected readonly label = (n: EarlyNotice) =>
    n.status === 'sent'
      ? n.late
        ? 'Sent late'
        : 'Sent'
      : Date.parse(n.dueAt) < Date.now()
        ? 'Overdue'
        : 'Due';
  protected readonly tone = (n: EarlyNotice) =>
    n.status === 'sent' && !n.late
      ? 'approved'
      : n.status === 'sent' || Date.parse(n.dueAt) < Date.now()
        ? 'returned'
        : 'submitted';
  protected draft = { event: '', eventAt: nowLocal() };
  protected forms: Record<
    string,
    { phoneAt: string; phoneContact: string; writtenAt: string; writtenMethod: string }
  > = {};

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      const all = await this.api.icwaGet<EarlyNotice[]>(`children/${this.childId()}/early-notices`);
      this.items.set(all.filter((n) => n.caseId === this.caseId()));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected formFor(n: EarlyNotice) {
    return (this.forms[n.id] ??= { phoneAt: '', phoneContact: '', writtenAt: '', writtenMethod: '' });
  }

  protected open = () =>
    this.run(async () => {
      await this.api.icwaPost(`children/${this.childId()}/early-notices`, {
        caseId: this.caseId(),
        event: this.draft.event,
        eventAt: toIso(this.draft.eventAt),
      });
      this.draft = { event: '', eventAt: nowLocal() };
      return 'MIFPA notice started; one per tribe.';
    });

  protected record = (n: EarlyNotice) =>
    this.run(async () => {
      const f = this.formFor(n);
      await this.api.icwaPut(
        `early-notices/${n.id}`,
        {
          ...(f.phoneAt ? { phoneAt: toIso(f.phoneAt) } : {}),
          ...(f.phoneContact.trim() ? { phoneContact: f.phoneContact } : {}),
          ...(f.writtenAt ? { writtenAt: toIso(f.writtenAt) } : {}),
          ...(f.writtenMethod ? { writtenMethod: f.writtenMethod } : {}),
        },
        n.version,
      );
      delete this.forms[n.id];
      return 'Notice recorded.';
    });

  private async run(work: () => Promise<string>): Promise<void> {
    this.problem.set(null);
    this.busy.set(true);
    try {
      const message = await work();
      await this.load();
      this.changed.emit(message);
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
