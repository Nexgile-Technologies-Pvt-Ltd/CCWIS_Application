import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import {
  AvatarComponent,
  dueWords,
  IconComponent,
  kitTone,
  PriorityAlertsComponent,
  RecordHeaderComponent,
  SectionCardComponent,
  WorkQueueComponent,
  type PriorityAlert,
  type QueueActionEvent,
  type QueueRowView,
} from '@ccwis/design/angular';

/** A fixed afternoon, so the due words do not change with the clock. */
const NOW = Date.parse('2026-11-05T15:00:00Z');

/**
 * Increment 261 (look kit owner): the kit appends the module rollouts (252 to 260) made, on the
 * design-system page with synthetic data, so the mocked axe test (all seven themes) checks them:
 * `.ds-pill` (254), work-queue row `actions` / optional `open` / `flush` (257), `ds-record-header`
 * `level` and `headingId` and `ds-priority-alerts` `wrap` (258), `dueWords` (260) and `ds-avatar`
 * in its three colours (261 contrast fix). `keepGroups` (253) is in the record example above.
 */
@Component({
  selector: 'ccwis-example-look-kit-rollout',
  imports: [
    AvatarComponent,
    IconComponent,
    PriorityAlertsComponent,
    RecordHeaderComponent,
    SectionCardComponent,
    WorkQueueComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section id="kit-rollout" aria-labelledby="h-kit-rollout">
      <h2 id="h-kit-rollout">Look kit: rollout additions</h2>

      <ds-section-card heading="Status pills in a hand-written table" [level]="3" banded>
        <table class="pills">
          <caption class="sr-only">
            Example records with their status
          </caption>
          <thead>
            <tr>
              <th scope="col">Record</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            @for (p of pills; track p.id) {
              <tr>
                <td>{{ p.id }}</td>
                <td>
                  <span [class]="p.tone ? 'ds-pill tone-' + p.tone : 'ds-pill'">{{ p.label }}</span>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </ds-section-card>

      <ds-section-card heading="Work queue rows that act in place" [level]="3" banded>
        <ds-work-queue
          heading="Example decisions"
          headingHidden
          flush
          [paged]="false"
          [rows]="decisions"
          [view]="identity"
          (acted)="acted.set($event)"
        />
        <p class="ds-muted" aria-live="polite">{{ actedWords() }}</p>
      </ds-section-card>

      <section class="nested" aria-labelledby="kit-nested-record">
        <ds-record-header
          accent="highlight"
          [level]="3"
          headingId="kit-nested-record"
          title="Request SYN-REQ-0101"
          subtitle="A record inside another page"
          [meta]="nestedFacts"
        >
          <button type="button" class="ds-btn accent">
            <ds-icon name="print" [size]="18" /> Print the request
          </button>
        </ds-record-header>
        <ds-priority-alerts [level]="3" heading="Agency notices" [alerts]="banner" wrap />
      </section>

      <ds-section-card heading="Due words" [level]="3" banded>
        <dl class="ds-dl">
          @for (d of due; track d.at) {
            <dt>{{ d.at || 'No due date' }}</dt>
            <dd>
              @if (d.words; as w) {
                <span [class]="'ds-pill tone-' + pillTone(w.tone)">{{ w.label }}</span>
              } @else {
                <span class="ds-muted">Not drawn</span>
              }
            </dd>
          }
        </dl>
      </ds-section-card>

      <ds-section-card heading="Avatars" [level]="3" banded>
        <ul class="avatars">
          @for (n of people; track n) {
            <li><ds-avatar [name]="n" /> {{ n }}</li>
          }
        </ul>
      </ds-section-card>
    </section>
  `,
  styles: `
    section {
      margin-bottom: var(--space-8);
    }
    .pills {
      border-collapse: collapse;
    }
    .pills th,
    .pills td {
      padding: var(--space-1) var(--space-4) var(--space-1) 0;
      text-align: start;
      border-bottom: 1px solid var(--border);
    }
    ds-section-card,
    .nested {
      display: block;
      margin-bottom: var(--space-4);
    }
    .nested ds-priority-alerts {
      display: block;
      max-width: var(--rail-w);
      margin-top: var(--space-3);
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    .avatars {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-4);
    }
    .avatars li {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }
  `,
})
export class ExampleLookKitRolloutComponent {
  protected readonly pills = [
    { id: 'SYN-REC-0201', label: 'Draft', tone: '' },
    { id: 'SYN-REC-0202', label: 'In review', tone: 'info' },
    { id: 'SYN-REC-0203', label: 'Approved', tone: 'success' },
    { id: 'SYN-REC-0204', label: 'Due today', tone: 'warning' },
    { id: 'SYN-REC-0205', label: 'Overdue', tone: 'error' },
  ];

  protected readonly decisions: QueueRowView[] = [
    {
      key: 'SYN-APR-0101',
      id: { label: 'SYN-APR-0101', link: '/app/design-system' },
      title: 'Example plan',
      detail: 'Submitted by SYN Case Worker',
      pills: [{ label: 'Waiting', tone: 'warning' }],
      open: { label: 'Open', link: '/app/design-system', name: 'SYN-APR-0101' },
      icon: 'assessment',
      actions: [
        { key: 'approve', label: 'Approve', name: 'Approve Example plan · SYN-APR-0101', primary: true },
        { key: 'return', label: 'Return', name: 'Return Example plan · SYN-APR-0101' },
      ],
    },
    {
      key: 'SYN-APR-0102',
      title: 'Example payment',
      detail: 'No page of its own: the buttons act here',
      pills: [{ label: 'Waiting', tone: 'warning' }],
      icon: 'attach_money',
      actions: [
        { key: 'approve', label: 'Approve', name: 'Approve Example payment · SYN-APR-0102', primary: true },
        { key: 'return', label: 'Return', name: 'Return Example payment · SYN-APR-0102', disabled: true },
      ],
    },
  ];
  protected readonly identity = (r: QueueRowView): QueueRowView => r;
  protected readonly acted = signal<QueueActionEvent | null>(null);
  protected actedWords(): string {
    const a = this.acted();
    return a ? `Chosen: ${a.action} on ${a.row} (the page opens its decision dialog)` : '';
  }

  protected readonly nestedFacts = [
    { label: 'Received', value: 'Nov 2, 2026' },
    { label: 'Status', value: 'In review' },
  ];
  protected readonly banner: PriorityAlert[] = [
    {
      key: 'notice',
      title: 'Agency notice',
      detail:
        'The example office is closed on Friday for training. Requests received that day are reviewed on Monday morning, in the order they arrived.',
    },
  ];

  protected readonly due = ['2026-11-02', '2026-11-05', '2026-11-06T17:00:00Z', '2026-11-20', ''].map(
    (at) => ({ at, words: dueWords(at || null, NOW) }),
  );
  protected readonly pillTone = kitTone;

  /** One synthetic name for each of the three avatar colours. */
  protected readonly people = ['SYN Finley Mock', 'SYN Casey Test', 'SYN Avery Sample'];
}
