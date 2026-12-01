import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, localInputValue, shortDateTime, StatusChipComponent } from '@ccwis/design/angular';
import type { Emergency, EmergencyView, TransferReview } from './icwa-court-types';
import { IcwaWork } from './icwa-work';

interface Transfer {
  id: string;
  caseId: string;
  tribe: string;
  status: string;
  findingsOn: string | null;
  goodCauseToDeny: boolean | null;
}

/**
 * Emergency proceedings and transfer-pending reviews (increment 179; Minn. Stat. 260.758; 25 CFR
 * 23.113; Minn. R. Juv. Prot. P. 31.01 subd. 7): the hearing due within 72 hours excluding weekends
 * and holidays, the 30-day limit and its extension on the court's three findings, the end; the
 * court's order transferring the case and the 90-day reviews until the tribal court takes it.
 */
@Component({
  selector: 'ccwis-icwa-emergency',
  imports: [FormsModule, AlertComponent, StatusChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="transfer" [attr.aria-labelledby]="'em-h-' + childId()">
      <h4 class="h4" [id]="'em-h-' + childId()">Emergency proceedings and transfer reviews</h4>
      @if (problem(); as p) {
        <ds-alert type="error" heading="That did not work" [reference]="p.reference">
          @for (d of p.details; track $index) {
            <p>{{ d.message }}</p>
          } @empty {
            <p>{{ p.message }}</p>
          }
        </ds-alert>
      }
      @for (e of proceedings(); track e.id) {
        <article class="episode" [attr.aria-labelledby]="'em-' + e.id">
          <p [id]="'em-' + e.id">
            <strong>Emergency removal {{ when(e.removedAt) }}</strong> · ends by {{ date(e.endsBy) }}
            <ds-status-chip
              [label]="e.status === 'ended' ? 'Ended' : 'Active'"
              [tone]="e.status === 'ended' ? 'success' : 'warning'"
            />
          </p>
          <p class="ds-muted">
            Hearing:
            {{ e.hearingHeldOn ? 'held ' + date(e.hearingHeldOn) : 'due by ' + when(e.hearingDueAt) }}
            {{ e.endReason ? '· ' + codes.label('emergency-end-reason', e.endReason) : '' }}
          </p>
          @if (canWork() && e.status === 'active') {
            @let f = formFor(e);
            @if (!e.hearingHeldOn) {
              <form class="inline" (ngSubmit)="hearing(e)">
                <div class="ds-field">
                  <label [for]="'emh-' + e.id">Hearing held on</label>
                  <input [id]="'emh-' + e.id" type="date" name="held" [max]="today" [(ngModel)]="f.heldOn" />
                </div>
                <button type="submit" class="ds-btn small" [disabled]="busy() || !f.heldOn">
                  Record the hearing
                </button>
              </form>
            }
            <form class="sub" (ngSubmit)="extend(e)">
              <fieldset class="ds-form-panel">
                <legend>Extend past {{ date(e.endsBy) }} (Minn. Stat. 260.758 subd. 5(c))</legend>
                <label class="ds-check"
                  ><input type="checkbox" name="a" [(ngModel)]="f.necessary" /> Still necessary to prevent
                  imminent harm</label
                >
                <label class="ds-check"
                  ><input type="checkbox" name="b" [(ngModel)]="f.noTransfer" /> The court could not transfer
                  the case to the tribal court</label
                >
                <label class="ds-check"
                  ><input type="checkbox" name="c" [(ngModel)]="f.noProceeding" /> A placement proceeding with
                  every protection could not be started</label
                >
                <div class="ds-field">
                  <label [for]="'emx-' + e.id">New end date</label>
                  <input [id]="'emx-' + e.id" type="date" name="to" [(ngModel)]="f.extendedTo" />
                </div>
                <button
                  type="submit"
                  class="ds-btn small"
                  [disabled]="busy() || !f.necessary || !f.noTransfer || !f.noProceeding || !f.extendedTo"
                >
                  Record the extension
                </button>
              </fieldset>
            </form>
            <form class="inline" (ngSubmit)="end(e)">
              <div class="ds-field">
                <label [for]="'eme-' + e.id">Ended because</label>
                <select [id]="'eme-' + e.id" name="reason" [(ngModel)]="f.endReason">
                  <option value="">Choose…</option>
                  @for (o of codes.options('emergency-end-reason'); track o.key) {
                    <option [value]="o.key">{{ o.label }}</option>
                  }
                </select>
              </div>
              <button type="submit" class="ds-btn small" [disabled]="busy() || !f.endReason">
                End it today
              </button>
            </form>
          }
        </article>
      } @empty {
        <p class="ds-muted">No emergency removal recorded.</p>
      }
      @if (canWork()) {
        <form class="sub" (ngSubmit)="open()">
          <fieldset class="ds-form-panel">
            <legend>Record an emergency removal</legend>
            <div class="ds-field">
              <label [for]="'emo-t-' + childId()">Removed at</label>
              <input
                [id]="'emo-t-' + childId()"
                type="datetime-local"
                name="at"
                [(ngModel)]="draft.removedAt"
              />
            </div>
            <div class="ds-field">
              <label [for]="'emo-h-' + childId()">Risk of imminent physical damage or harm</label>
              <textarea
                [id]="'emo-h-' + childId()"
                name="harm"
                rows="2"
                maxlength="4000"
                [(ngModel)]="draft.harm"
              ></textarea>
            </div>
            <button
              type="submit"
              class="ds-btn"
              [disabled]="busy() || !draft.removedAt || draft.harm.trim().length < 5"
            >
              Record the emergency removal
            </button>
          </fieldset>
        </form>
      }
      @for (t of orderable(); track t.id) {
        @if (canWork()) {
          <form class="inline" (ngSubmit)="order(t)">
            <div class="ds-field">
              <label [for]="'tro-' + t.id"
                >Court ordered the transfer to {{ codes.label('tribe', t.tribe) }} on</label
              >
              <input
                [id]="'tro-' + t.id"
                type="date"
                name="ordered"
                [max]="today"
                [(ngModel)]="orders[t.id]"
              />
            </div>
            <button type="submit" class="ds-btn small" [disabled]="busy() || !orders[t.id]">
              Record the order
            </button>
          </form>
        }
      }
      <ul class="list" aria-label="Reviews while the transfer is pending">
        @for (r of reviews(); track r.id) {
          <li>
            Review due {{ date(r.dueOn) }}
            <ds-status-chip
              [label]="
                r.status === 'due' ? 'Due' : r.status === 'held' ? 'Held ' + date(r.heldOn!) : 'Closed'
              "
              [tone]="r.status === 'due' ? 'warning' : 'success'"
            />
            @if (canWork() && r.status === 'due') {
              <form class="inline" (ngSubmit)="hold(r)">
                <div class="ds-field">
                  <label [for]="'trh-' + r.id">Review held on</label>
                  <input
                    [id]="'trh-' + r.id"
                    type="date"
                    name="held"
                    [max]="today"
                    [(ngModel)]="held[r.id]"
                  />
                </div>
                <button type="submit" class="ds-btn small" [disabled]="busy() || !held[r.id]">
                  Record the review
                </button>
              </form>
            }
          </li>
        }
      </ul>
    </section>
  `,
  styleUrl: './icwa.css',
})
export class IcwaEmergencyComponent extends IcwaWork {
  protected readonly proceedings = signal<Emergency[]>([]);
  protected readonly reviews = signal<TransferReview[]>([]);
  protected readonly orderable = signal<Transfer[]>([]);
  protected readonly when = shortDateTime;
  protected draft = { removedAt: localInputValue(Date.now()), harm: '' };
  protected orders: Record<string, string> = {};
  protected held: Record<string, string> = {};
  protected forms: Record<
    string,
    {
      heldOn: string;
      necessary: boolean;
      noTransfer: boolean;
      noProceeding: boolean;
      extendedTo: string;
      endReason: string;
    }
  > = {};

  protected async load(): Promise<void> {
    const v = await this.api.icwaGet<EmergencyView>(`children/${this.childId()}/emergency`);
    this.proceedings.set(v.proceedings.filter((e) => e.caseId === this.caseId()));
    this.reviews.set(v.transferReviews.filter((r) => r.caseId === this.caseId()));
    const transfers = await this.api.icwaGet<Transfer[]>(`children/${this.childId()}/transfers`);
    this.orderable.set(
      transfers.filter(
        (t) =>
          t.caseId === this.caseId() &&
          t.status === 'requested' &&
          t.findingsOn &&
          t.goodCauseToDeny === false,
      ),
    );
  }

  protected formFor(e: Emergency) {
    return (this.forms[e.id] ??= {
      heldOn: '',
      necessary: false,
      noTransfer: false,
      noProceeding: false,
      extendedTo: '',
      endReason: '',
    });
  }

  protected open = () =>
    this.run(async () => {
      await this.api.icwaPost(`children/${this.childId()}/emergency`, {
        caseId: this.caseId(),
        removedAt: new Date(this.draft.removedAt).toISOString(),
        imminentHarm: this.draft.harm,
      });
      this.draft = { removedAt: localInputValue(Date.now()), harm: '' };
      return 'Emergency removal recorded; the hearing is due within 72 hours.';
    });

  protected hearing = (e: Emergency) =>
    this.run(async () => {
      await this.api.icwaPut(`emergency/${e.id}/hearing`, { heldOn: this.formFor(e).heldOn }, e.version);
      return 'Hearing recorded.';
    });

  protected extend = (e: Emergency) =>
    this.run(async () => {
      const f = this.formFor(e);
      await this.api.icwaPut(
        `emergency/${e.id}/extension`,
        {
          findingsOn: this.today,
          extendedTo: f.extendedTo,
          stillNecessary: f.necessary,
          transferNotPossible: f.noTransfer,
          proceedingNotPossible: f.noProceeding,
        },
        e.version,
      );
      delete this.forms[e.id];
      return 'Extension recorded.';
    });

  protected end = (e: Emergency) =>
    this.run(async () => {
      await this.api.icwaPut(
        `emergency/${e.id}/end`,
        { endedOn: this.today, endReason: this.formFor(e).endReason },
        e.version,
      );
      delete this.forms[e.id];
      return 'Emergency removal ended.';
    });

  protected order = (t: Transfer) =>
    this.run(async () => {
      await this.api.icwaPost(`transfers/${t.id}/order`, { orderedOn: this.orders[t.id] });
      return 'Transfer order recorded; the first review is due in 90 days.';
    });

  protected hold = (r: TransferReview) =>
    this.run(async () => {
      await this.api.icwaPut(`transfer-reviews/${r.id}`, { heldOn: this.held[r.id] }, r.version);
      return 'Review recorded; the next one is due in 90 days.';
    });
}
