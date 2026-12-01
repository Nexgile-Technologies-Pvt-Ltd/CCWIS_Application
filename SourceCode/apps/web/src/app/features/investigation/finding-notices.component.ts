import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi, type CaseView } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { agencyToday } from '../../core/session/session.service';
import { CodeLabels } from '../../shared/labels';

type Notice = NonNullable<CaseView['notices']>[number];

/**
 * Finding notices (increment 101): once the case is completed, the worker prepares the letters the
 * agency's configuration calls for — each maltreator with the finding and the appeal deadline, and a
 * mandated reporter — prints each one, and records when and how it was sent.
 * Unified pass: each notice is a row (letter tile, title, recipient and appeal date, sent status,
 * Print) with its "record as sent" fields aligned in a strip under it. Actions and data unchanged.
 */
@Component({
  selector: 'ccwis-finding-notices',
  imports: [FormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card" aria-labelledby="fn-h">
      <header><h2 id="fn-h">Finding notices</h2></header>
      <div class="ds-card-body ds-stack">
        @if (problem(); as e) {
          <p class="ds-error" role="alert">{{ e }}</p>
        }
        <ul class="items">
          @for (n of case().notices ?? []; track n.id) {
            <li class="notice">
              <div class="head">
                <span class="tile" aria-hidden="true"><ds-icon name="mail" [size]="20" /></span>
                <div class="main">
                  <strong class="title">{{ n.title }}</strong>
                  <span class="meta"
                    >to {{ n.recipientName }}{{ n.appealBy ? ' · appeal by ' + date(n.appealBy) : '' }}</span
                  >
                </div>
                @if (n.sentOn) {
                  <span class="chip ok"
                    ><ds-icon name="check_circle" [size]="14" />sent {{ date(n.sentOn) }} by
                    {{ codes.label('finding-notice-method', n.method ?? '') }}</span
                  >
                } @else {
                  <span class="chip">not sent yet</span>
                }
                <button type="button" class="ds-btn small print" (click)="print(n)">
                  <ds-icon name="print" [size]="16" />Print<span class="sr-only">
                    the notice to {{ n.recipientName }}</span
                  >
                </button>
              </div>
              @if (editable() && !n.sentOn) {
                <div class="record">
                  <div class="ds-field">
                    <label [for]="'fn-on-' + n.id">Sent on</label>
                    <input
                      [id]="'fn-on-' + n.id"
                      [name]="'fn-on-' + n.id"
                      type="date"
                      [(ngModel)]="draft(n.id).sentOn"
                    />
                  </div>
                  <div class="ds-field">
                    <label [for]="'fn-m-' + n.id">How</label>
                    <select [id]="'fn-m-' + n.id" [name]="'fn-m-' + n.id" [(ngModel)]="draft(n.id).method">
                      <option value="">Choose…</option>
                      @for (o of codes.options('finding-notice-method'); track o.key) {
                        <option [value]="o.key">{{ o.label }}</option>
                      }
                    </select>
                  </div>
                  <button
                    type="button"
                    class="ds-btn"
                    [disabled]="busy() || !draft(n.id).method"
                    (click)="sent(n.id)"
                  >
                    Record as sent<span class="sr-only"> to {{ n.recipientName }}</span>
                  </button>
                </div>
              }
            </li>
          } @empty {
            <li class="empty">
              <ds-icon name="mail_outline" [size]="20" /><span>No notices prepared yet.</span>
            </li>
          }
        </ul>
        @if (editable()) {
          <div class="footer">
            <button type="button" class="ds-btn" [disabled]="busy()" (click)="prepare()">
              Prepare the notices
            </button>
          </div>
        }
      </div>
    </section>
  `,
  styles: `
    .items {
      list-style: none;
      margin: 0;
      padding: 0;
      border: 1px solid var(--line);
      border-radius: var(--radius-card);
      overflow: hidden;
    }
    .notice + .notice {
      border-top: 1px solid var(--line-soft);
    }
    /* The notice: tile, title and recipient, status, then Print at the right edge. */
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) var(--space-3);
      padding: var(--space-3);
    }
    .tile {
      display: grid;
      place-items: center;
      flex: none;
      width: 2.5rem;
      height: 2.5rem;
      border-radius: var(--radius-md);
      color: var(--primary);
      background: var(--primary-subtle);
    }
    .main {
      flex: 1 1 14rem;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 0.125rem;
    }
    .title {
      line-height: 1.3;
    }
    .meta {
      font-size: var(--text-sm);
      color: var(--muted);
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
      padding: 0.0625rem var(--space-2);
      font-size: var(--text-xs);
      font-weight: 700;
      line-height: 1.25rem;
      white-space: nowrap;
      color: var(--text);
      background: var(--bg-alt);
      border: 1px solid var(--line);
      border-radius: var(--radius-pill, 999px);
    }
    .chip.ok {
      color: color-mix(in srgb, var(--success) 55%, var(--text));
      background: color-mix(in srgb, var(--success) 9%, var(--surface));
      border-color: color-mix(in srgb, var(--success) 40%, var(--surface));
    }
    .print {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
    }
    /* Recording it as sent: the date, the method and the button on one aligned line, in a strip
       under the notice (indented to the title). */
    .record {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: var(--space-2) var(--space-3);
      margin: 0 var(--space-3) var(--space-3) calc(2.5rem + var(--space-3) * 2);
      padding: var(--space-3);
      border-radius: var(--radius-md);
      background: var(--bg-alt);
    }
    .record .ds-field {
      margin: 0;
      flex: 0 1 12rem;
      min-width: 9rem;
    }
    .record .ds-btn {
      min-height: var(--field-h, 2.5rem);
    }
    .empty {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      padding: var(--space-3);
      font-size: var(--text-sm);
      color: var(--muted);
      background: var(--bg-alt);
    }
    .footer {
      display: flex;
    }
    @media (max-width: 40rem) {
      .record {
        margin-left: var(--space-3);
      }
      .record .ds-field {
        flex: 1 1 100%;
      }
    }
    [data-theme='contrast'] .record,
    [data-theme='contrast'] .chip {
      background: var(--surface);
      border: 1px solid var(--border);
    }
  `,
})
export class FindingNoticesComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly case = input.required<CaseView>();
  readonly editable = input(false);
  readonly changed = output<string>();

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly date = shortDate;
  private drafts: Record<string, { sentOn: string; method: string }> = {};

  constructor() {
    void this.codes.load('finding-notice-method');
  }

  protected draft(id: string) {
    return (this.drafts[id] ??= { sentOn: agencyToday(), method: '' });
  }

  protected prepare(): Promise<void> {
    return this.run(() => this.api.caseCommand(this.case().id, 'notices/prepare', {}), 'Notices prepared.');
  }

  protected sent(id: string): Promise<void> {
    return this.run(
      () => this.api.caseCommand(this.case().id, `notices/${id}/sent`, this.draft(id)),
      'Notice recorded as sent.',
    );
  }

  /** Opens the letter alone in a new window and prints it; the text is set as text, never as HTML. */
  protected print(n: Notice): void {
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.title = n.title;
    const h = w.document.createElement('h1');
    h.textContent = n.title;
    w.document.body.append(h);
    for (const para of n.body.split('\n\n')) {
      const p = w.document.createElement('p');
      p.textContent = para;
      w.document.body.append(p);
    }
    w.print();
  }

  private async run(work: () => Promise<unknown>, message: string): Promise<void> {
    this.busy.set(true);
    this.problem.set('');
    try {
      await work();
      this.changed.emit(message);
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }
}
