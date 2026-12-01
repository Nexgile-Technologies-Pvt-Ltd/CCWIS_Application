import type { ErrorDetail } from '@ccwis/contracts';
import type {
  CellValue,
  FieldDefinition,
  FieldValue,
  FormResponse,
  GridRow,
  OptionResolver,
} from './types.js';
import { isEmpty, isRequired, typeError, visibleBy } from './values.js';

/** Increment 183: whether a grid column applies to a row (its visibleWhen names a column of the row). */
export function cellShown(column: FieldDefinition, row: GridRow | undefined): boolean {
  return visibleBy(column.visibleWhen, (row ?? {}) as FormResponse);
}

/** The rows of a grid answer (an empty list when there is none or it is not a list of rows). */
export function gridRows(value: FieldValue | undefined): readonly GridRow[] {
  return Array.isArray(value)
    ? (value as readonly unknown[]).filter(
        (r): r is GridRow => typeof r === 'object' && r !== null && !Array.isArray(r),
      )
    : [];
}

/** A generated grid's row sources: the listed fields whose answer equals the value, in order. */
export function expectedSources(field: FieldDefinition, response: FormResponse): readonly string[] {
  const from = field.rowsFrom;
  return from ? from.fields.filter((k) => response[k] === from.equals) : [];
}

/** The id of a grid cell in errors and in the renderer: grid.row.column (row = source or index). */
export function cellKey(grid: string, row: string | number, column: string): string {
  return `${grid}.${row}.${column}`;
}

/**
 * Whether a column needs a value on this row: its required flag (increment 203: or its
 * `requiredWhen` condition on the row), unless a named box is ticked.
 */
export function cellRequired(column: FieldDefinition, row: GridRow | undefined): boolean {
  return (
    isRequired(column, (row ?? {}) as FormResponse) &&
    !(column.requiredUnless ?? []).some((k) => row?.[k] === true)
  );
}

function validateRow(
  grid: FieldDefinition,
  row: GridRow | undefined,
  rowId: string | number,
  options: OptionResolver,
  errors: ErrorDetail[],
): void {
  const columns = grid.columns ?? [];
  for (const key of Object.keys(row ?? {})) {
    if (key !== 'source' && !columns.some((c) => c.key === key))
      errors.push({
        field: cellKey(grid.key, rowId, key),
        code: 'INVALID',
        message: `${grid.label} has an unknown column ${key}`,
      });
  }
  for (const column of columns) {
    if (!cellShown(column, row)) continue;
    const value: CellValue | undefined = row?.[column.key];
    const field = cellKey(grid.key, rowId, column.key);
    if (isEmpty(value) || (column.type === 'checkbox' && value === false)) {
      if (cellRequired(column, row) && column.type !== 'checkbox')
        errors.push({
          field,
          code: 'REQUIRED',
          message: column.requiredMessage ?? `${column.label} is required`,
        });
      continue;
    }
    const problem = typeError(column, value as FieldValue, options);
    if (problem) errors.push({ field, code: 'INVALID', message: `${column.label} ${problem}` });
  }
}

/** Errors in a grid answer: its shape, its rows (generated or added) and each required cell. */
export function validateGrid(
  grid: FieldDefinition,
  response: FormResponse,
  options: OptionResolver,
): ErrorDetail[] {
  const errors: ErrorDetail[] = [];
  const value = response[grid.key];
  if (value !== undefined && value !== null && !Array.isArray(value)) {
    return [{ field: grid.key, code: 'INVALID', message: `${grid.label} must be a list of rows` }];
  }
  const rows = gridRows(value);
  if (Array.isArray(value) && rows.length !== value.length)
    return [{ field: grid.key, code: 'INVALID', message: `${grid.label} must be a list of rows` }];
  if (grid.rowsFrom) {
    const sources = expectedSources(grid, response);
    if (rows.some((r) => typeof r['source'] !== 'string' || !sources.includes(r['source'])))
      errors.push({
        field: grid.key,
        code: 'INVALID',
        message: `${grid.label} has a row for an item that does not apply`,
      });
    for (const source of sources)
      validateRow(
        grid,
        rows.find((r) => r['source'] === source),
        source,
        options,
        errors,
      );
    return errors;
  }
  // Increment 212: a per-person section needs no entry while a named checkbox of the form is ticked.
  const waived = (grid.requiredUnless ?? []).some((k) => response[k] === true);
  const min = waived ? 0 : (grid.minRows ?? (grid.required ? 1 : 0));
  if (rows.length < min)
    errors.push({
      field: grid.key,
      code: 'REQUIRED',
      message: grid.requiredMessage ?? `${grid.label} needs at least ${min} row${min === 1 ? '' : 's'}`,
    });
  rows.forEach((row, i) => validateRow(grid, row, i, options, errors));
  return errors;
}
