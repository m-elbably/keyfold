import type { VaultDraftField } from './types';

export interface EnvCell {
  field: VaultDraftField;
  // Position in the item's own field list; undefined for a value added in the table.
  order?: number;
  // An empty placeholder field is kept on save; a value the user clears is removed.
  keepEmpty: boolean;
}

export interface EnvRow {
  id: string;
  label: string;
  secret: boolean;
  cells: Array<EnvCell | null>;
}

// Several items' custom fields as one table, a row per field name. A name an item uses
// twice gets two rows. Linked fields (type 3) are not values, so they stay out of it.
export function envRows(columns: ReadonlyArray<readonly VaultDraftField[]>): EnvRow[] {
  const rows = new Map<string, EnvRow>();
  columns.forEach((fields, column) => {
    const seen = new Map<string, number>();
    fields.forEach((field, order) => {
      if (field.type === 3) return;
      const occurrence = seen.get(field.label) || 0;
      seen.set(field.label, occurrence + 1);
      const id = JSON.stringify([field.label, occurrence]);
      let row = rows.get(id);
      if (!row) {
        row = { id, label: field.label, secret: false, cells: columns.map(() => null) };
        rows.set(id, row);
      }
      row.secret ||= field.type === 1;
      row.cells[column] = { field, order, keepEmpty: !field.value };
    });
  });
  return [...rows.values()];
}

export function setEnvValue(row: EnvRow, column: number, value: string): EnvRow {
  const cells = [...row.cells];
  const cell = cells[column];
  if (!cell) {
    cells[column] = { field: { type: row.secret ? 1 : 0, label: row.label, value }, keepEmpty: false };
  } else {
    // A checkbox that no longer holds true or false becomes a text field.
    const type = cell.field.type === 2 && !/^(true|false)$/.test(value) ? 0 : cell.field.type;
    cells[column] = { ...cell, field: { ...cell.field, type, value } };
  }
  return { ...row, cells };
}

export function setEnvSecret(row: EnvRow, secret: boolean): EnvRow {
  return { ...row, secret, cells: row.cells.map((cell) => cell && { ...cell, field: { ...cell.field, type: secret ? 1 : 0 } }) };
}

// One item's fields after editing: known fields keep their place, new ones follow, and
// fields the table does not show are carried over from `original`.
export function envColumn(rows: readonly EnvRow[], column: number, original: readonly VaultDraftField[]): VaultDraftField[] {
  const entries: Array<{ order: number; field: VaultDraftField }> = [];
  original.forEach((field, order) => {
    if (field.type === 3) entries.push({ order, field });
  });
  rows.forEach((row, index) => {
    const cell = row.cells[column];
    if (!cell || (!cell.field.value && !cell.keepEmpty)) return;
    entries.push({ order: cell.order ?? original.length + index, field: { ...cell.field, label: row.label.trim() } });
  });
  return entries.sort((a, b) => a.order - b.order).map((entry) => entry.field);
}

// The first name that would be lost or ambiguous: a value without a name (''), or a new
// duplicate. Duplicates the items already had are left alone.
export function invalidEnvLabel(rows: readonly EnvRow[]): string | null {
  const labels = new Set<string>();
  for (const row of rows) {
    if (!row.cells.some((cell) => cell && (cell.field.value || cell.keepEmpty))) continue;
    const label = row.label.trim();
    if (!label) return '';
    const untouched = row.cells.some((cell) => cell?.order !== undefined && cell.field.label === label);
    if (labels.has(label) && !untouched) return label;
    labels.add(label);
  }
  return null;
}

// Tells whether two versions of an item's fields hold the same data.
export function fieldsKey(fields: readonly VaultDraftField[]): string {
  return JSON.stringify(fields.map((field) => [field.type, field.label, field.value, field.linkedId ?? null]));
}
