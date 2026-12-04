import { ChangeDetectionStrategy, Component, computed, inject, type OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  AlertComponent,
  DataGridComponent,
  type GridColumn,
  PageHeaderComponent,
  shortDateTime,
} from '@ccwis/design/angular';
import { type ApiProblem, problemText, toProblem } from '../../../core/api/api';
import { type ExceptionDetail, type ExceptionRow, MobileAdminApi, type Resolution } from './mobile-admin.api';

/** What the worker sent, in words (the command types of the CCWIS Field API). */
const WHAT: Readonly<Record<string, string>> = {
  'contact.record': 'Contact note',
  'contact.update': 'Change to a contact note',
  'contact.revise': 'Revision of a contact note',
  'assessment.save': 'Assessment',
  'assessment.submit': 'Assessment sent for approval',
  'body-diagram.save': 'Body diagram',
  'esign.sign': 'Signature',
  'file.attach': 'File',
  'file.complete': 'File upload',
  'file.annotate': 'Photo markup',
};
const WHY: Readonly<Record<string, string>> = {
  'access-lost': 'Lost access while offline',
  conflict: 'Conflict to review',
};
/** Technical documentation §7: what a supervisor does with an item; C17: an administrator's review. */
const ACTIONS: Readonly<Record<Resolution, string>> = {
  reassigned: 'I gave the case back to the worker, who sends it again',
  recorded: "The case's new worker recorded it",
  filed: 'I filed it as a document on the case',
  reviewed: 'I reviewed the conflict',
};
const DONE: Readonly<Record<Resolution, string>> = {
  reassigned: 'Case given back',
  recorded: 'Recorded by the new worker',
  filed: 'Filed as a document',
  reviewed: 'Reviewed',
};

/** A field of the queued item as a line: its name in words and its value as text. */
function lines(payload: unknown): { key: string; label: string; value: string }[] {
  if (!payload || typeof payload !== 'object') return [];
  return Object.entries(payload as Record<string, unknown>)
    .filter(([k, v]) => k !== 'narrative' && v !== null && v !== '' && typeof v !== 'object')
    .map(([k, v]) => ({
      key: k,
      label: k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase()),
      value: String(v),
    }));
}

/**
 * The CCWIS Field sync exception queue (C12; MOB-SYNC-04; technical documentation §7). Work a
 * worker did offline that CCWIS could not apply: the case was taken from them, or the agency's
 * conflict rules ask an administrator to look (C17). The device keeps the item. A supervisor sees
 * the items of the cases they supervise and reads what was sent; a device administrator sees every
 * item's facts. Either records what was done; the list and the copy come from the API's own rules.
 */
@Component({
  selector: 'ccwis-sync-exceptions',
  imports: [AlertComponent, DataGridComponent, FormsModule, PageHeaderComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ds-page-header
      title="Mobile sync exceptions"
      subtitle="Work from CCWIS Field that CCWIS could not apply. It stays on the worker's device until someone deals with it."
      [crumbs]="[{ label: 'Mobile sync exceptions' }]"
      art="documents"
    />
    <div aria-live="polite">
      @if (notice()) {
        <ds-alert type="success">{{ notice() }}</ds-alert>
      }
    </div>
    @if (problem(); as p) {
      <ds-alert type="error" heading="That did not work" [reference]="p.reference"
        ><p>{{ text(p) }}</p></ds-alert
      >
    }
    <section class="ds-card ds-banded" aria-labelledby="exc-h">
      <header><h2 id="exc-h">Items</h2></header>
      <div class="ds-card-body">
        <div class="tabs" role="group" aria-label="Which items">
          <button
            type="button"
            class="ds-btn"
            [class.primary]="view() === 'open'"
            [attr.aria-pressed]="view() === 'open'"
            (click)="show('open')"
          >
            Waiting
          </button>
          <button
            type="button"
            class="ds-btn"
            [class.primary]="view() === 'resolved'"
            [attr.aria-pressed]="view() === 'resolved'"
            (click)="show('resolved')"
          >
            Resolved
          </button>
        </div>
        <ds-data-grid
          caption="Mobile sync exceptions"
          [columns]="columns()"
          [rows]="items()"
          [state]="state()"
          [emptyMessage]="view() === 'open' ? 'Nothing is waiting.' : 'Nothing has been resolved yet.'"
        />
      </div>
    </section>
    @if (selected(); as e) {
      <section class="ds-card" aria-labelledby="item-h">
        <header>
          <h2 id="item-h">{{ what(e) }} from {{ e.workerName ?? 'a worker' }}</h2>
        </header>
        <div class="ds-card-body">
          <dl class="facts">
            <dt>Why</dt>
            <dd>{{ why(e) }}</dd>
            <dt>Queued</dt>
            <dd>{{ when(e.queuedAt) }}</dd>
            @if (caseLink(e); as link) {
              <dt>Case</dt>
              <dd><a [routerLink]="link">Open the case</a></dd>
            }
            @if (e.resolvedAt) {
              <dt>Resolved</dt>
              <dd>
                {{ done(e) }}, {{ when(e.resolvedAt)
                }}{{ e.resolvedByName ? ', by ' + e.resolvedByName : '' }}
              </dd>
            }
          </dl>
          @if (e.item; as item) {
            <h3>What the worker sent</h3>
            @if (narrative(item.payload); as n) {
              <p class="narrative">{{ n }}</p>
            }
            <dl class="facts">
              @if (item.capturedAt) {
                <dt>Recorded on the device</dt>
                <dd>{{ when(item.capturedAt) }}</dd>
              }
              @for (l of fields(item.payload); track l.key) {
                <dt>{{ l.label }}</dt>
                <dd>{{ l.value }}</dd>
              }
            </dl>
          } @else {
            <p class="muted">Only the case's supervisor can read what the worker sent.</p>
          }
          @if (!e.resolvedAt) {
            <form (ngSubmit)="resolve(e)">
              <fieldset class="ds-field">
                <legend>What was done</legend>
                @for (a of choices(e); track a) {
                  <label
                    ><input type="radio" name="action" [value]="a" [(ngModel)]="action" />
                    {{ label(a) }}</label
                  >
                }
              </fieldset>
              <div class="ds-field">
                <label for="exc-note">Note (optional)</label>
                <textarea id="exc-note" name="note" rows="3" maxlength="2000" [(ngModel)]="note"></textarea>
              </div>
              <button type="submit" class="ds-btn primary" [disabled]="busy() || !action">
                Mark as resolved
              </button>
            </form>
          }
        </div>
      </section>
    }
  `,
  styles: `
    .tabs {
      display: flex;
      gap: var(--space-2);
      margin-bottom: var(--space-3);
    }
    .facts {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--space-1) var(--space-4);
      margin: 0 0 var(--space-4);
    }
    .facts dt {
      font-weight: 600;
    }
    .facts dd {
      margin: 0;
    }
    .narrative {
      white-space: pre-wrap;
      max-width: 70ch;
    }
    .muted {
      color: var(--muted);
    }
  `,
})
export class SyncExceptionsComponent implements OnInit {
  private readonly api = inject(MobileAdminApi);
  protected readonly view = signal<'open' | 'resolved'>('open');
  protected readonly items = signal<ExceptionRow[]>([]);
  protected readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  protected readonly selected = signal<ExceptionDetail | null>(null);
  protected readonly problem = signal<ApiProblem | null>(null);
  protected readonly notice = signal('');
  protected readonly busy = signal(false);
  protected action: Resolution | null = null;
  protected note = '';
  protected readonly text = problemText;
  protected readonly when = shortDateTime;
  protected readonly fields = lines;

  protected readonly columns = computed<GridColumn<ExceptionRow>[]>(() => [
    { key: 'worker', label: 'Worker', value: (e) => e.workerName ?? 'Unknown worker' },
    { key: 'what', label: 'What', value: (e) => this.what(e) },
    { key: 'why', label: 'Why', value: (e) => this.why(e) },
    {
      key: 'queued',
      label: 'Queued',
      value: (e) => shortDateTime(e.queuedAt),
      sortValue: (e) => e.queuedAt,
      nowrap: true,
    },
    ...(this.view() === 'resolved'
      ? [{ key: 'done', label: 'Outcome', value: (e: ExceptionRow) => this.done(e) }]
      : []),
    {
      key: 'open',
      label: 'Details',
      value: () => '',
      sortable: false,
      filterable: false,
      action: {
        label: () => 'Open',
        run: (e: ExceptionRow) => void this.open(e.id),
        ariaLabel: (e: ExceptionRow) =>
          `Open the ${this.what(e).toLowerCase()} from ${e.workerName ?? 'a worker'}`,
      },
    },
  ]);

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected async show(view: 'open' | 'resolved'): Promise<void> {
    this.view.set(view);
    this.selected.set(null);
    await this.load();
  }

  protected what(e: ExceptionRow): string {
    return WHAT[e.commandType] ?? e.commandType;
  }

  protected why(e: ExceptionRow): string {
    return WHY[e.reason] ?? e.reason;
  }

  protected done(e: ExceptionRow): string {
    return e.supervisorAction ? DONE[e.supervisorAction] : '';
  }

  protected label(a: Resolution): string {
    return ACTIONS[a];
  }

  protected choices(e: ExceptionRow): Resolution[] {
    return e.reason === 'conflict' ? ['reviewed'] : ['reassigned', 'recorded', 'filed'];
  }

  protected caseLink(e: ExceptionRow): string | null {
    if (!e.caseId) return null;
    return e.caseKind === 'cps' ? `/app/investigation/cases/${e.caseId}` : `/app/casework/cases/${e.caseId}`;
  }

  protected narrative(payload: unknown): string | null {
    const n = (payload as { narrative?: unknown } | null)?.narrative;
    return typeof n === 'string' && n.trim() ? n : null;
  }

  private async load(): Promise<void> {
    this.state.set('loading');
    try {
      this.items.set(await this.api.exceptions(this.view()));
      this.state.set('ready');
    } catch (err) {
      this.problem.set(toProblem(err));
      this.state.set('error');
    }
  }

  private async open(id: string): Promise<void> {
    this.problem.set(null);
    this.action = null;
    this.note = '';
    try {
      this.selected.set(await this.api.exception(id));
    } catch (err) {
      this.problem.set(toProblem(err));
    }
  }

  protected async resolve(e: ExceptionDetail): Promise<void> {
    if (!this.action) return;
    this.busy.set(true);
    this.problem.set(null);
    this.notice.set('');
    try {
      await this.api.resolve(e.id, this.action, this.note);
      this.notice.set(`The ${this.what(e).toLowerCase()} from ${e.workerName ?? 'the worker'} is resolved.`);
      this.selected.set(null);
      await this.load();
    } catch (err) {
      this.problem.set(toProblem(err));
    } finally {
      this.busy.set(false);
    }
  }
}
