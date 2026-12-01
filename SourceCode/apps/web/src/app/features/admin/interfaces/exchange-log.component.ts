import { ChangeDetectionStrategy, Component, inject, input, type OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AlertComponent, DataGridComponent, type GridColumn, shortDateTime } from '@ccwis/design/angular';
import { type ApiProblem, toProblem } from '../../../core/api/api';
import { type ExchangeMessage, InterfacesApi, type LogFilters, MESSAGE_STATUS } from './interfaces.api';

/**
 * Increment 166: the exchange log (model2 `admin-interface-monitor` "Run log"): every message with
 * its status, attempts, destination and payload hash (never the payload), filtered by interface,
 * status, direction and date. An administrator with `interfaces.exchange.replay` replays a dead
 * letter, giving a reason; the worker sends it again under the same idempotency key.
 */
@Component({
  selector: 'ccwis-exchange-log',
  imports: [FormsModule, AlertComponent, DataGridComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card ds-banded" aria-labelledby="log-h">
      <header><h2 id="log-h">Exchange log</h2></header>
      <div class="ds-card-body">
        <div aria-live="polite">
          @if (notice()) {
            <ds-alert type="success">{{ notice() }}</ds-alert>
          }
        </div>
        @if (problem(); as p) {
          <ds-alert type="error" heading="That did not work" [reference]="p.reference"
            ><p>{{ p.message }}</p></ds-alert
          >
        }
        @if (replaying(); as m) {
          <form class="replay" (ngSubmit)="replay(m)" aria-labelledby="replay-h">
            <h3 id="replay-h">Replay the dead letter from {{ when(m.createdAt) }}</h3>
            <p>Reason it failed: {{ m.deadLetterReason }}</p>
            <div class="ds-field">
              <label for="replay-reason">Why it can be sent again now</label>
              <input id="replay-reason" name="reason" required [(ngModel)]="reason" />
            </div>
            <button type="submit" class="ds-btn primary" [disabled]="!reason.trim() || busy()">
              Replay the message
            </button>
            <button type="button" class="ds-btn" (click)="replaying.set(null)">Cancel</button>
          </form>
        }
        <ds-data-grid
          caption="Exchange log"
          [columns]="columns"
          [rows]="rows()"
          [state]="state()"
          [status]="statusOf"
          emptyMessage="No messages match these filters."
        >
          <!-- Unified pass (U-GRID): the filters sit in the grid toolbar; Apply the filters still loads. -->
          <form class="month in-toolbar" toolbar (ngSubmit)="load()" aria-label="Filter the exchange log">
            <div class="ds-field">
              <label for="log-adapter">Interface</label>
              <select id="log-adapter" name="adapter" [(ngModel)]="filters.adapterId">
                <option value="">All</option>
                @for (a of adapters(); track a.id) {
                  <option [value]="a.id">{{ a.name }}</option>
                }
              </select>
            </div>
            <div class="ds-field">
              <label for="log-status">Status</label>
              <select id="log-status" name="status" [(ngModel)]="filters.status">
                <option value="">All</option>
                @for (s of statuses; track s[0]) {
                  <option [value]="s[0]">{{ s[1] }}</option>
                }
              </select>
            </div>
            <div class="ds-field">
              <label for="log-direction">Direction</label>
              <select id="log-direction" name="direction" [(ngModel)]="filters.direction">
                <option value="">Both</option>
                <option value="outbound">Outgoing</option>
                <option value="inbound">Incoming</option>
              </select>
            </div>
            <div class="ds-field">
              <label for="log-from">From</label>
              <input id="log-from" name="from" type="date" [(ngModel)]="filters.from" />
            </div>
            <div class="ds-field">
              <label for="log-to">To</label>
              <input id="log-to" name="to" type="date" [(ngModel)]="filters.to" />
            </div>
            <button type="submit" class="ds-btn">Apply the filters</button>
          </form>
        </ds-data-grid>
      </div>
    </section>
  `,
  styleUrl: './interfaces.css',
})
export class ExchangeLogComponent implements OnInit {
  private readonly api = inject(InterfacesApi);
  readonly adapters = input<readonly { id: string; name: string }[]>([]);
  readonly canReplay = input(false);
  protected readonly rows = signal<ExchangeMessage[]>([]);
  protected readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected readonly replaying = signal<ExchangeMessage | null>(null);
  protected reason = '';
  protected filters: LogFilters = { adapterId: '', status: '', direction: '', from: '', to: '' };
  protected readonly statuses = Object.entries(MESSAGE_STATUS);
  protected readonly when = shortDateTime;
  protected readonly statusOf = (m: ExchangeMessage) => MESSAGE_STATUS[m.status] ?? m.status;
  private readonly name = (id: string) => this.adapters().find((a) => a.id === id)?.name ?? id;
  protected readonly columns: GridColumn<ExchangeMessage>[] = [
    {
      key: 'created',
      label: 'Created',
      value: (m) => shortDateTime(m.createdAt),
      sortValue: (m) => m.createdAt,
    },
    { key: 'interface', label: 'Interface', value: (m) => this.name(m.adapterId) },
    {
      key: 'direction',
      label: 'Direction',
      value: (m) => (m.direction === 'outbound' ? 'Outgoing' : 'Incoming'),
    },
    { key: 'status', label: 'Status', value: (m) => this.statusOf(m) },
    {
      key: 'attempts',
      label: 'Attempts',
      align: 'end',
      value: (m) => String(m.attempts),
      sortValue: (m) => m.attempts,
    },
    { key: 'destination', label: 'Destination or reference', value: (m) => m.destinationRef ?? '' },
    { key: 'reason', label: 'Error or reason', value: (m) => m.deadLetterReason ?? m.lastError ?? '' },
    {
      key: 'hash',
      label: 'Payload hash',
      value: (m) => (m.payloadSha256 ? `${m.payloadSha256.slice(0, 12)}…` : ''),
      hidden: true,
    },
    {
      key: 'replay',
      label: 'Replay',
      value: () => '',
      sortable: false,
      filterable: false,
      action: {
        label: () => 'Replay',
        run: (m) => this.startReplay(m),
        disabled: (m) => !m.canReplay || !this.canReplay(),
        ariaLabel: (m) => `Replay the ${this.name(m.adapterId)} message from ${shortDateTime(m.createdAt)}`,
      },
    },
  ];

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected async load(): Promise<void> {
    this.state.set('loading');
    try {
      this.rows.set(await this.api.messages(this.filters));
      this.state.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.state.set('error');
    }
  }

  private startReplay(m: ExchangeMessage): void {
    this.reason = '';
    this.notice.set('');
    this.replaying.set(m);
  }

  protected async replay(m: ExchangeMessage): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    try {
      await this.api.replay(m, this.reason.trim());
      this.replaying.set(null);
      this.notice.set('The message was queued again. It is sent on the next delivery run.');
      await this.load();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
