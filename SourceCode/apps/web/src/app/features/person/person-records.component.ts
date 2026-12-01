import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import type { FormDefinition, FormResponse } from '@ccwis/engine-forms';
import { FormRendererComponent, IconComponent, shortDate } from '@ccwis/design/angular';
import { toProblem } from '../../core/api/api';
import { CcwisApi } from '../../core/api/ccwis-api';
import type { RecordsView } from '../../core/api/person-types';
import { CodeLabels, formCodeTables } from '../../shared/labels';

/** Increment 149: options that are the people related to the person (not a code table). */
const RELATED_PERSONS = '@related-persons';

/**
 * A person profile tab kept as configured records (increment 115; CJAMS Living Arrangement,
 * Employment, Military, Life Skills, NYTD): the entries so far, newest first, each with its answers,
 * and "Add" opening the kind's configured form.
 */
@Component({
  selector: 'ccwis-person-records',
  imports: [IconComponent, FormsModule, FormRendererComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="ds-card ds-banded section" [attr.aria-labelledby]="'pr-h-' + kind()">
      <header>
        <h2 [id]="'pr-h-' + kind()">{{ meta()?.label ?? title() }}</h2>
        @if (canEdit() && form() && !adding() && !editingId() && !placementCase() && allowed()) {
          <button type="button" class="ds-btn small" (click)="adding.set(true)">
            <ds-icon name="add" [size]="18" /> Add {{ (meta()?.label ?? title()).toLowerCase() }}
          </button>
        }
      </header>
      <div class="ds-card-body ds-stack">
        <div aria-live="polite">
          @if (notice()) {
            <p class="ds-success">{{ notice() }}</p>
          }
        </div>
        @if (problem()) {
          <p class="ds-error" role="alert">{{ problem() }}</p>
        }
        @if (placementCase(); as caseId) {
          <p class="ds-hint">
            This child has an Out of Home program. Living arrangements are recorded and approved on the
            Removal and placement tab of the service case.
            <a [routerLink]="['/app/casework/cases', caseId]" [queryParams]="{ tab: 'removal' }"
              >Open the Removal and placement tab</a
            >
          </p>
        }
        @if (!allowed() && meta(); as m) {
          <p class="ds-hint">{{ m.label }} is recorded for people aged {{ m.minAge }} and over.</p>
        }
        @if (adding() && form(); as f) {
          <ds-form-renderer
            [definition]="f"
            [options]="options()"
            [initial]="null"
            [submitLabel]="'Save the ' + (meta()?.label ?? title()).toLowerCase()"
            (submitted)="save($event)"
          />
          <button type="button" class="ds-btn small" (click)="adding.set(false)">Cancel</button>
        }
        @for (g of groups(); track g.key) {
          @if (g.label) {
            <h3 class="wave">
              {{ g.label }} · {{ g.items.length }} {{ g.items.length === 1 ? 'survey' : 'surveys' }}
            </h3>
          }
          @for (r of g.items; track r.id) {
            <article
              class="entry"
              [attr.aria-label]="(meta()?.label ?? title()) + ' recorded ' + date(r.completedAt)"
            >
              <p class="ds-muted small">Recorded {{ date(r.completedAt) }}</p>
              @if (editingId() === r.id && form(); as f) {
                <ds-form-renderer
                  [definition]="f"
                  [options]="options()"
                  [initial]="r.answers"
                  [submitLabel]="'Save the changed ' + (meta()?.label ?? title()).toLowerCase()"
                  (submitted)="update(r, $event)"
                />
                <button type="button" class="ds-btn small" (click)="editingId.set(null)">Cancel</button>
              } @else {
                <dl class="ds-dl">
                  @for (a of answered(r.answers); track a.label) {
                    <dt>{{ a.label }}</dt>
                    <dd>{{ a.value }}</dd>
                  }
                </dl>
                @if (canEdit() && form() && !placementCase()) {
                  <div class="row">
                    <button type="button" class="ds-btn small" (click)="startEdit(r.id)">
                      Edit this {{ (meta()?.label ?? title()).toLowerCase() }}
                    </button>
                    <button type="button" class="ds-btn small" (click)="removingId.set(r.id)">
                      Entered in error
                    </button>
                  </div>
                  @if (removingId() === r.id) {
                    <form class="row" (ngSubmit)="remove(r.id)">
                      <div class="ds-field">
                        <label [for]="'rm-' + r.id"
                          >Why remove it <span class="ds-req">(required)</span></label
                        >
                        <input [id]="'rm-' + r.id" name="reason" [(ngModel)]="reason" />
                      </div>
                      <button type="submit" class="ds-btn small danger" [disabled]="reason.trim().length < 5">
                        Remove
                      </button>
                      <button type="button" class="ds-btn small" (click)="removingId.set(null)">
                        Keep it
                      </button>
                    </form>
                  }
                }
              }
            </article>
          }
        } @empty {
          <p class="ds-muted">None recorded.</p>
        }
      </div>
    </section>
  `,
  styles: `
    .entry {
      border-top: 1px solid var(--border);
      padding-top: 0.5rem;
    }
    .small {
      font-size: 0.85rem;
    }
    .wave {
      margin: 0.5rem 0 0;
      font-size: 1rem;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: end;
      margin: 0.25rem 0;
    }
  `,
})
export class PersonRecordsComponent {
  private readonly api = inject(CcwisApi);
  protected readonly codes = inject(CodeLabels);
  readonly personId = input.required<string>();
  readonly kind = input.required<string>();
  /** Shown until the configuration's label arrives. */
  readonly title = input('');
  readonly canEdit = input(false);

  private readonly view = signal<RecordsView | null>(null);
  protected readonly form = signal<FormDefinition | null>(null);
  protected readonly adding = signal(false);
  protected readonly problem = signal('');
  protected readonly notice = signal('');
  protected readonly date = shortDate;

  protected readonly meta = computed(() => this.view()?.kinds.find((k) => k.kind === this.kind()));
  /**
   * Increment 229 (the out-of-home rule): a child with an Out of Home program records living
   * arrangements on the service case's placement tab; this tab then points there instead of adding.
   */
  protected readonly placementCase = computed(() =>
    this.kind() === 'living-arrangement' ? (this.view()?.livingArrangementCase ?? null) : null,
  );
  protected readonly items = computed(() =>
    (this.view()?.items ?? []).filter((r) => r.kind === this.kind()).reverse(),
  );
  /** Video 10 (C-2.9): the kind's age limit (`person-records.kinds` minAge) allows this person. */
  protected readonly allowed = computed(() => this.meta()?.allowed !== false);
  /** Video 10 (C-2.12): NYTD surveys under their wave (the server names it); other kinds in one list. */
  protected readonly groups = computed(() => {
    const items = this.items();
    if (!items.length) return [];
    if (!items.some((r) => r.wave)) return [{ key: 'all', label: '', items }];
    const by = new Map<string, { key: string; label: string; items: typeof items }>();
    for (const r of items) {
      const w = r.wave ?? { key: 'other', label: 'Other survey' };
      const g = by.get(w.key) ?? { key: w.key, label: w.label, items: [] };
      g.items.push(r);
      by.set(w.key, g);
    }
    return [...by.values()].sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }));
  });
  protected readonly editingId = signal<string | null>(null);
  protected readonly removingId = signal<string | null>(null);
  protected reason = '';

  protected startEdit(id: string): void {
    this.adding.set(false);
    this.removingId.set(null);
    this.editingId.set(id);
  }

  protected async update(r: { id: string; version?: number }, answers: FormResponse): Promise<void> {
    await this.write(async () => {
      await this.api.personPut(
        this.personId(),
        `records/${this.kind()}/${r.id}`,
        { answers },
        r.version ?? 0,
      );
      this.editingId.set(null);
      return 'saved';
    });
  }

  protected async remove(id: string): Promise<void> {
    await this.write(async () => {
      await this.api.personPost(this.personId(), `records/${this.kind()}/${id}/remove`, {
        reason: this.reason.trim(),
      });
      this.removingId.set(null);
      this.reason = '';
      return 'removed';
    });
  }

  private async write(work: () => Promise<string>): Promise<void> {
    this.problem.set('');
    try {
      const done = await work();
      this.notice.set(`${this.meta()?.label ?? this.title()} ${done}.`);
      await this.load(this.personId(), this.kind());
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    }
  }
  protected readonly options = computed(() => {
    const out: Record<string, { key: string; label: string }[]> = {};
    for (const t of formCodeTables(this.form() ?? { sections: [] }))
      // Increment 149: a list of the people related to the person (CJAMS Primary / Secondary Caregiver).
      out[t] = t === RELATED_PERSONS ? (this.view()?.relatedPersons ?? []) : this.codes.options(t);
    return out;
  });

  constructor() {
    effect(() => {
      const [id, kind] = [this.personId(), this.kind()];
      void this.load(id, kind);
    });
  }

  /** The answered fields with their labels and code values as text, in form order. */
  protected answered(a: FormResponse): { label: string; value: string }[] {
    const fields = (this.form()?.sections ?? []).flatMap((s) => s.fields);
    return fields
      .filter((f) => a[f.key] !== undefined && a[f.key] !== null && a[f.key] !== '')
      .map((f) => {
        const v = a[f.key];
        const text = (x: unknown) =>
          f.codeTable === RELATED_PERSONS
            ? (this.view()?.relatedPersons?.find((p) => p.key === x)?.label ?? 'Not related now')
            : f.codeTable
              ? this.codes.label(f.codeTable, String(x))
              : typeof x === 'boolean'
                ? x
                  ? 'Yes'
                  : 'No'
                : String(x);
        return { label: f.label, value: Array.isArray(v) ? v.map(text).join(', ') : text(v) };
      })
      .concat(
        this.earlier(
          a,
          fields.map((f) => f.key),
        ),
      );
  }

  /** Answers to fields the form no longer has (an earlier version), shown so they stay readable. */
  private earlier(a: FormResponse, known: string[]): { label: string; value: string }[] {
    const LABELS: Record<string, string> = { caregiverName: 'Caregiver name' };
    return Object.entries(a)
      .filter(([k, v]) => !known.includes(k) && v !== null && v !== '' && v !== undefined)
      .map(([k, v]) => ({ label: LABELS[k] ?? k, value: String(v) }));
  }

  protected async save(answers: FormResponse): Promise<void> {
    this.problem.set('');
    try {
      await this.api.personPost(this.personId(), `records/${this.kind()}`, { answers });
      this.adding.set(false);
      this.notice.set(`${this.meta()?.label ?? this.title()} saved.`);
      await this.load(this.personId(), this.kind());
    } catch (err) {
      const p = toProblem(err);
      this.problem.set([p.message, ...p.details.map((x) => x.message)].join(' '));
    }
  }

  private async load(personId: string, kind: string): Promise<void> {
    this.problem.set('');
    try {
      const view = await this.api.personRecords(personId);
      this.view.set(view);
      const meta = view.kinds.find((k) => k.kind === kind);
      if (!meta) return;
      const { definition } = await this.api.form(meta.form);
      const tables = formCodeTables(definition).filter((t) => t !== RELATED_PERSONS);
      await Promise.all([this.codes.load(...tables), this.codes.loadRetired(...tables)]);
      this.form.set(definition);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    }
  }
}
