import type { Product, ProductInput } from './models.js';

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection before RFC-4180 quoting.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function productsToCsv(products: Product[]): string {
  const headers = ['id', 'sku', 'name', 'price', 'stock', 'status', 'category_name', 'updated_at'];
  const lines = [headers.join(',')];

  for (const product of products) {
    lines.push(
      [
        escapeCsvCell(product.id),
        escapeCsvCell(product.sku),
        escapeCsvCell(product.name),
        escapeCsvCell(product.price.toFixed(2)),
        escapeCsvCell(product.stock),
        escapeCsvCell(product.status),
        escapeCsvCell(product.category?.category_name ?? ''),
        escapeCsvCell(product.updated_at),
      ].join(','),
    );
  }

  return lines.join('\r\n');
}

function parseCsvRows(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

export function parseCsvProducts(csvText: string): ProductInput[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return [];
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const items: ProductInput[] = [];

  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r];
    const record: Record<string, string> = {};
    headers.forEach((header, idx) => {
      record[header] = (cells[idx] ?? '').trim();
    });

    items.push({
      sku: record.sku || undefined,
      name: record.name,
      price: record.price,
      stock: record.stock !== undefined && record.stock !== '' ? record.stock : undefined,
      status: record.status || undefined,
      category_id: record.category_id || undefined,
      category_name: record.category_name || record.category || undefined,
    });
  }

  return items;
}
