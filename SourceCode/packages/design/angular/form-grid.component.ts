import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import {
  cellKey,
  cellRequired,
  cellShown,
  type CellValue,
  expectedSources,
  type FieldDefinition,
  type FormDefinition,
  type FormResponse,
  type GridRow,
  gridRows,
  optionTable,
} from '@ccwis/engine-forms';
import { SignaturePadComponent } from './signature-pad.component';

export interface ShownRow {
  readonly id: string | number;
  readonly label: string;
  /** A short name for the row in cell labels and messages (danger influence 6, signer 1). */
  readonly short: string;
  readonly row: GridRow;
}

/**
 * A grid field of a configured form (increment 146; CJAMS SAFE-C section VII): rows generated from
 * another field's answers (one per danger answered Yes, its text read-only) or rows the worker adds
 * and removes (the signers). Cells are text, textarea, date, checkbox or a drawn signature.
 */
@Component({
  selector: 'ds-form-grid',
  imports: [SignaturePadComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './form-grid.component.html',
  styleUrl: './form-grid.component.css',
})
export class FormGridComponent {
  readonly field = input.required<FieldDefinition>();
  readonly definition = input.required<FormDefinition>();
  readonly response = input.required<FormResponse>();
  readonly readOnly = input(false);
  readonly idPrefix = input.required<string>();
  readonly errorFor = input.required<(key: string) => string | null>();
  /** Increment 147: options for select columns (code tables and the record's people). */
  readonly options = input<Readonly<Record<string, readonly { key: string; label: string }[]>>>({});
  /** Increment 147: attributes of the people a select column picks, for auto columns (age, client id). */
  readonly attributes = input<Readonly<Record<string, Readonly<Record<string, string>>>>>({});
  readonly rowsChange = output<GridRow[]>();

  protected readonly columns = computed(() => this.field().columns ?? []);
  protected readonly generated = computed(() => !!this.field().rowsFrom);

  /** The rows shown: one per expected source (kept answers or blank), or the worker's rows. */
  protected readonly rows = computed<ShownRow[]>(() =>
    shownRows(this.field(), this.definition(), this.response()),
  );

  /**
   * 2026-11-06 (fix): the rows as last emitted. Two cell changes before the page passes the new
   * answers back (a quick second edit) build on this, not on the input snapshot, so neither edit is
   * lost. It follows the input again whenever the answers change.
   */
  private readonly latest = linkedSignal<GridRow[]>(() => this.rows().map((r) => ({ ...r.row })));

  private emit(rows: GridRow[]): void {
    this.latest.set(rows);
    this.rowsChange.emit(rows);
  }

  protected id(row: ShownRow, column: string): string {
    return `${this.idPrefix()}-${cellKey(this.field().key, row.id, column)}`;
  }

  protected error(row: ShownRow, column: string): string | null {
    return this.errorFor()(cellKey(this.field().key, row.id, column));
  }

  protected required(column: FieldDefinition, row: ShownRow): boolean {
    return cellRequired(column, row.row);
  }

  protected shown(column: FieldDefinition, row: ShownRow): boolean {
    return cellShown(column, row.row);
  }

  protected text(row: ShownRow, column: string): string {
    const v = row.row[column];
    return typeof v === 'string' ? v : '';
  }

  protected set(index: number, column: string, value: CellValue): void {
    const rows = this.latest().map((r) => ({ ...r }));
    const target = rows[index];
    if (!target) return;
    target[column] = value === '' ? null : value;
    // Increment 147: auto columns follow the person chosen in their source column.
    for (const c of this.columns()) {
      if (c.fillFrom?.column === column) {
        const filled =
          (typeof value === 'string' && this.attributes()[value]?.[c.fillFrom.attribute]) || null;
        // Increment 183: an editable auto cell keeps what was typed when the person has no value.
        target[c.key] = c.fillFrom.editable ? (filled ?? target[c.key] ?? null) : filled;
      }
      // Increment 183: a cell that no longer applies to the row is cleared.
      if (!cellShown(c, target)) delete target[c.key];
    }
    this.emit(rows);
  }

  protected choices(column: FieldDefinition) {
    const table = optionTable(column);
    return table ? (this.options()[table] ?? []) : [];
  }

  protected add(): void {
    this.emit([...this.latest().map((r) => ({ ...r })), {}]);
  }

  protected remove(index: number): void {
    this.emit(
      this.latest()
        .filter((_, i) => i !== index)
        .map((r) => ({ ...r })),
    );
  }
}

/** The rows a grid shows (and submits): generated ones follow the answers they come from. */
export function shownRows(field: FieldDefinition, def: FormDefinition, response: FormResponse): ShownRow[] {
  const saved = gridRows(response[field.key]);
  if (!field.rowsFrom)
    return saved.map((row, i) => ({ id: i, label: `Row ${i + 1}`, short: `row ${i + 1}`, row }));
  const labels = new Map(def.sections.flatMap((s) => s.fields).map((f) => [f.key, f.label]));
  return expectedSources(field, response).map((source) => ({
    id: source,
    label: labels.get(source) ?? source,
    short: `item ${(labels.get(source) ?? source).split('.')[0]}`,
    row: saved.find((r) => r['source'] === source) ?? { source },
  }));
}
