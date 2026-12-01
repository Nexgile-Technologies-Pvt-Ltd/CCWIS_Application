import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { shortDateTime } from '@ccwis/design/angular';
import { CcwisApi, type ReportView } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import { CodeLabels, personName } from '../../shared/labels';
import { appendDictated, DictationButtonComponent } from '../../shared/dictation-button.component';

/** `YYYY-MM-DDTHH:mm` for a datetime-local field, in the browser's time. */
const localNow = () => {
  const d = new Date(Date.now());
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/**
 * The CJAMS intake "Contact" tab (increment 98): contacts made while screening — a call back to the
 * reporter, a collateral, law enforcement — who took part and what was learned.
 */
@Component({
  selector: 'ccwis-intake-contacts',
  imports: [FormsModule, DictationButtonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card" aria-labelledby="ic-h">
      <header><h2 id="ic-h">Contacts</h2></header>
      <div class="ds-card-body ds-stack">
        @if (problem(); as e) {
          <p class="ds-error" role="alert">{{ e }}</p>
        }
        <ul class="items">
          @for (c of report().intakeContacts ?? []; track c.id) {
            <li>
              <strong>{{ codes.label('intake-contact-type', c.type) }}</strong>
              <span class="ds-muted">
                · {{ c.contactName }} · {{ codes.label('intake-contact-method', c.method) }} ·
                {{ when(c.occurredAt) }}</span
              >
              <p class="summary">{{ c.summary }}</p>
            </li>
          } @empty {
            <li class="ds-muted">No contacts recorded.</li>
          }
        </ul>
        @if (editable()) {
          <div class="row">
            <div class="ds-field">
              <label for="ic-at">When <span class="ds-req">(required)</span></label>
              <input id="ic-at" name="icAt" type="datetime-local" [(ngModel)]="draft.occurredAt" />
            </div>
            <div class="ds-field">
              <label for="ic-type">Contact <span class="ds-req">(required)</span></label>
              <select id="ic-type" name="icType" [(ngModel)]="draft.type">
                <option value="">Choose…</option>
                @for (o of codes.options('intake-contact-type'); track o.key) {
                  <option [value]="o.key">{{ o.label }}</option>
                }
              </select>
            </div>
            <div class="ds-field">
              <label for="ic-method">How <span class="ds-req">(required)</span></label>
              <select id="ic-method" name="icMethod" [(ngModel)]="draft.method">
                <option value="">Choose…</option>
                @for (o of codes.options('intake-contact-method'); track o.key) {
                  <option [value]="o.key">{{ o.label }}</option>
                }
              </select>
            </div>
            <div class="ds-field">
              <label for="ic-name">Who was contacted <span class="ds-req">(required)</span></label>
              <input id="ic-name" name="icName" [(ngModel)]="draft.contactName" />
            </div>
          </div>
          @if (report().participants.length) {
            <fieldset class="ds-field plain">
              <legend class="ds-label">People on the report who took part</legend>
              @for (p of report().participants; track p.id) {
                <label class="ds-check"
                  ><input type="checkbox" [name]="'ic-p-' + p.id" [(ngModel)]="draft.people[p.id]" />
                  {{ name(p.person) }}</label
                >
              }
            </fieldset>
          }
          <div class="ds-field">
            <label for="ic-sum">What was learned <span class="ds-req">(required)</span></label>
            <textarea id="ic-sum" name="icSum" rows="3" [(ngModel)]="draft.summary"></textarea>
            <!-- CPS-026: speech to text for the contact's notes. -->
            <ccwis-dictation-button
              field="What was learned"
              (heard)="draft.summary = dictate(draft.summary, $event)"
            />
          </div>
          <button
            type="button"
            class="ds-btn"
            [disabled]="
              busy() ||
              !draft.type ||
              !draft.method ||
              draft.contactName.trim().length < 2 ||
              draft.summary.trim().length < 5
            "
            (click)="add()"
          >
            Record the contact
          </button>
        }
      </div>
    </section>
  `,
  styles: `
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
      align-items: flex-end;
    }
    .summary {
      margin: 0.25rem 0 0;
      white-space: pre-wrap;
    }
  `,
})
export class IntakeContactsComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly report = input.required<ReportView>();
  readonly editable = input(false);
  readonly changed = output<string>();

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly when = shortDateTime;
  protected readonly name = personName;
  protected draft = this.blank();
  protected readonly dictate = appendDictated;

  constructor() {
    void this.codes.load('intake-contact-type', 'intake-contact-method');
  }

  protected async add(): Promise<void> {
    const d = this.draft;
    this.busy.set(true);
    this.problem.set('');
    try {
      await this.api.intakePost(`reports/${this.report().id}/contacts`, {
        occurredAt: new Date(d.occurredAt).toISOString(),
        type: d.type,
        method: d.method,
        contactName: d.contactName.trim(),
        participantIds: Object.keys(d.people).filter((k) => d.people[k]),
        summary: d.summary.trim(),
      });
      this.draft = this.blank();
      this.changed.emit('Contact recorded.');
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    } finally {
      this.busy.set(false);
    }
  }

  private blank() {
    return {
      occurredAt: localNow(),
      type: '',
      method: '',
      contactName: '',
      people: {} as Record<string, boolean>,
      summary: '',
    };
  }
}
