import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  Injector,
  input,
  output,
} from '@angular/core';
import {
  cellKey,
  cellRequired,
  cellShown,
  type CellValue,
  type FieldDefinition,
  type GridRow,
  personKey,
  type SectionDefinition,
} from '@ccwis/engine-forms';
import { FormControlComponent } from './form-control.component';

type Options = Readonly<Record<string, readonly { key: string; label: string }[]>>;

/**
 * Increment 203 (A-15): a section that repeats once per person ("Add client", "Add another").
 * Each entry is a group named "<person label> <n>": a person picker from the host's list (a person
 * already chosen in another entry is not offered again), then the section's fields. A field with
 * `fillFrom` takes the chosen person's attribute from the host (date of birth, age, address,
 * phone); it stays read-only unless `editable`. The add button carries the section's id, so the
 * "needs at least one" error jumps to it.
 */
@Component({
  selector: 'ds-form-repeat',
  imports: [FormControlComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let r = section().repeat;
    @for (row of rows(); track $index; let i = $index) {
      <fieldset class="entry">
        <legend>{{ r?.personLabel }} {{ i + 1 }}{{ nameOf(row) ? ': ' + nameOf(row) : '' }}</legend>
        <div class="grid">
          <ds-form-control
            class="cell"
            [class.has-error]="!!err(i, who())"
            [field]="picker()"
            [controlId]="id(i, who())"
            [value]="row[who()]"
            [options]="choices(i)"
            [error]="err(i, who())"
            [required]="true"
            [readOnly]="readOnly()"
            (valueChange)="set(i, who(), $event)"
          />
          @for (f of section().fields; track f.key) {
            @if (shown(f, row)) {
              <ds-form-control
                class="cell"
                [class.wide]="f.type === 'textarea' || f.type === 'rating' || f.type === 'radio'"
                [class.indent]="!!f.indent"
                [class.has-error]="!!err(i, f.key)"
                [field]="f"
                [controlId]="id(i, f.key)"
                [value]="row[f.key]"
                [options]="optionsOf(f)"
                [error]="err(i, f.key)"
                [required]="required(f, row)"
                [readOnly]="readOnly() || f.readOnly || (!!f.fillFrom && !f.fillFrom.editable)"
                (valueChange)="set(i, f.key, $event)"
              />
            }
          }
        </div>
        @if (!readOnly()) {
          <button type="button" class="btn small" (click)="remove(i)">
            Remove<span class="sr-only"> {{ r?.personLabel }} {{ i + 1 }}</span>
          </button>
        }
      </fieldset>
    } @empty {
      <p class="hint">No {{ r?.personLabel?.toLowerCase() }} added yet.</p>
    }
    @if (!readOnly()) {
      <button type="button" class="btn" [id]="idPrefix() + '-' + section().key" (click)="add()">
        {{ r?.addLabel }}
      </button>
    }
  `,
  styleUrls: ['./form-fields.css'],
  styles: `
    .entry {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 0.5rem 1rem 1rem;
      margin: 0 0 1rem;
    }
    .entry > legend {
      padding: 0 0.25rem;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 14rem), 1fr));
      gap: 0.75rem 1rem;
      margin-bottom: 0.75rem;
    }
    .cell.wide {
      grid-column: 1 / -1;
    }
    .cell.indent {
      margin-inline-start: 2rem;
      padding-inline-start: 0.75rem;
      border-inline-start: 2px solid var(--border);
    }
  `,
})
export class FormRepeatComponent {
  readonly section = input.required<SectionDefinition>();
  readonly rows = input<readonly GridRow[]>([]);
  readonly idPrefix = input.required<string>();
  readonly errorFor = input.required<(key: string) => string | null>();
  readonly options = input<Options>({});
  /** The host's attributes of each person (date of birth, age, address, phone), keyed by person id. */
  readonly attributes = input<Readonly<Record<string, Readonly<Record<string, string>>>>>({});
  readonly readOnly = input(false);
  readonly rowsChange = output<GridRow[]>();

  private readonly injector = inject(Injector);
  protected readonly who = computed(() => personKey(this.section()));
  protected readonly people = computed(() => this.options()[this.section().repeat?.persons ?? ''] ?? []);
  protected readonly picker = computed<FieldDefinition>(() => ({
    key: this.who(),
    label: this.section().repeat?.personLabel ?? 'Person',
    type: 'select',
  }));

  protected id(i: number, key: string): string {
    return `${this.idPrefix()}-${cellKey(this.section().key, i, key)}`;
  }

  protected err(i: number, key: string): string | null {
    return this.errorFor()(cellKey(this.section().key, i, key));
  }

  protected shown(f: FieldDefinition, row: GridRow): boolean {
    return cellShown(f, row);
  }

  protected required(f: FieldDefinition, row: GridRow): boolean {
    return cellRequired(f, row);
  }

  protected nameOf(row: GridRow): string {
    return this.people().find((p) => p.key === row[this.who()])?.label ?? '';
  }

  /** The people this entry may pick: its own and those no other entry has chosen. */
  protected choices(i: number) {
    const taken = this.rows()
      .filter((_, j) => j !== i)
      .map((r) => r[this.who()]);
    return this.people().filter((p) => !taken.includes(p.key));
  }

  protected optionsOf(f: FieldDefinition) {
    const table = f.codeTable ?? f.optionsFrom;
    return table ? (this.options()[table] ?? []) : [];
  }

  protected set(i: number, key: string, value: CellValue): void {
    const rows = this.rows().map((r) => ({ ...r }));
    const target = rows[i];
    if (!target) return;
    target[key] = value === '' ? null : value;
    for (const f of this.section().fields) {
      if (f.fillFrom?.column === key) {
        const got = (typeof value === 'string' && this.attributes()[value]?.[f.fillFrom.attribute]) || null;
        target[f.key] = f.fillFrom.editable ? (got ?? target[f.key] ?? null) : got;
      }
      if (!cellShown(f, target)) delete target[f.key];
    }
    this.rowsChange.emit(rows);
  }

  /** Adds an entry and moves focus to its person picker. */
  protected add(): void {
    const n = this.rows().length;
    this.rowsChange.emit([...this.rows().map((r) => ({ ...r })), {}]);
    afterNextRender(() => document.getElementById(this.id(n, this.who()))?.focus(), {
      injector: this.injector,
    });
  }

  protected remove(i: number): void {
    this.rowsChange.emit(
      this.rows()
        .filter((_, j) => j !== i)
        .map((r) => ({ ...r })),
    );
  }
}
