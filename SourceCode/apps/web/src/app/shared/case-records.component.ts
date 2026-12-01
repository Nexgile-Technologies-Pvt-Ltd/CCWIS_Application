import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import { FormRendererComponent, shortDate } from '@ccwis/design/angular';
import { CcwisApi } from '../core/api/ccwis-api';
import { toProblem } from '../core/api/api';
import type { CaseRecord } from '../core/api/cps-types';
import { CodeLabels, formCodeTables } from './labels';

type Kind = 'meeting' | 'consult-review' | 'visitation-log';
const KINDS: { kind: Kind; label: string; form: string; summary: (a: FormResponse) => string }[] = [
  {
    kind: 'meeting',
    label: 'Meeting',
    form: 'contacts.meeting',
    summary: (a) => String(a['meetingDate'] ?? ''),
  },
  {
    kind: 'consult-review',
    label: 'Resource consult review',
    form: 'contacts.consult-review',
    summary: (a) => `${String(a['reviewDate'] ?? '')} · ${String(a['name'] ?? '')}`,
  },
  {
    kind: 'visitation-log',
    label: 'Visitation log',
    form: 'contacts.visitation-log',
    summary: (a) => String(a['visitDate'] ?? ''),
  },
];

/**
 * CJAMS Contacts sub-tabs beyond notes (increment 104): Meeting, Resource Consult Review and
 * Visitation Log. Each record is a configured form; "people on the case" lists come from the case.
 */
@Component({
  selector: 'ccwis-case-records',
  imports: [FormRendererComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card" aria-labelledby="cr-h">
      <header><h2 id="cr-h">Meetings, consult reviews and visits</h2></header>
      <div class="ds-card-body ds-stack">
        <div class="tabs" role="tablist" aria-label="Contact records">
          @for (k of kinds; track k.kind) {
            <button
              type="button"
              role="tab"
              [attr.aria-selected]="kind() === k.kind"
              [id]="'cr-tab-' + k.kind"
              (click)="pick(k.kind)"
            >
              {{ k.label }} ({{ count(k.kind) }})
            </button>
          }
        </div>
        <div role="tabpanel" [attr.aria-labelledby]="'cr-tab-' + kind()">
          @if (problem(); as e) {
            <p class="ds-error" role="alert">{{ e }}</p>
          }
          <ul class="items">
            @for (r of shown(); track r.id) {
              <li>
                <strong>{{ current().label }}</strong>
                <span class="ds-muted">
                  · {{ current().summary(r.answers) }} · recorded {{ date(r.completedAt) }}</span
                >
              </li>
            } @empty {
              <li class="ds-muted">None recorded.</li>
            }
          </ul>
          @if (editable() && form(); as f) {
            <ds-form-renderer
              [definition]="f"
              [options]="options()"
              [initial]="null"
              [submitLabel]="'Record the ' + current().label.toLowerCase()"
              (submitted)="save($event)"
            />
          }
        </div>
      </div>
    </section>
  `,
  styles: `
    .tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      border-bottom: 1px solid var(--border);
    }
    .tabs button {
      font: inherit;
      background: none;
      border: 0;
      border-bottom: 0.25rem solid transparent;
      padding: 0.5rem 0.75rem;
      cursor: pointer;
      color: var(--text);
    }
    .tabs button[aria-selected='true'] {
      border-bottom-color: var(--primary);
      font-weight: 700;
    }
  `,
})
export class CaseRecordsComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  /** The case path under the API, e.g. investigation/cases/<id> or casework/cases/<id>. */
  readonly basePath = input.required<string>();
  readonly records = input<CaseRecord[]>([]);
  readonly people = input<{ key: string; label: string }[]>([]);
  readonly editable = input(false);
  readonly changed = output<string>();

  protected readonly kinds = KINDS;
  protected readonly kind = signal<Kind>('meeting');
  protected readonly form = signal<FormDefinition | null>(null);
  protected readonly problem = signal('');
  protected readonly date = shortDate;
  protected readonly current = computed(() => KINDS.find((k) => k.kind === this.kind())!);
  protected readonly shown = computed(() => this.records().filter((r) => r.kind === this.kind()));
  protected readonly options = computed(() => {
    const f = this.form();
    const out: Record<string, { key: string; label: string }[]> = { 'case-persons': this.people() };
    for (const t of formCodeTables(f ?? { sections: [] }))
      if (t !== 'case-persons') out[t] = this.codes.options(t);
    return out;
  });

  constructor() {
    void this.pick('meeting');
  }

  protected count(kind: Kind): number {
    return this.records().filter((r) => r.kind === kind).length;
  }

  protected async pick(kind: Kind): Promise<void> {
    this.kind.set(kind);
    this.form.set(null);
    this.problem.set('');
    try {
      const { definition } = await this.api.form(KINDS.find((k) => k.kind === kind)!.form);
      await this.codes.load(...formCodeTables(definition).filter((t) => t !== 'case-persons'));
      this.form.set(definition);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }

  protected async save(answers: FormResponse): Promise<void> {
    this.problem.set('');
    try {
      await this.api.postPath(`${this.basePath()}/records/${this.kind()}`, { answers });
      this.changed.emit(`${this.current().label} recorded.`);
      await this.pick(this.kind());
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    }
  }
}
