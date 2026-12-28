export type ProductStatus = 'active' | 'draft' | 'archived';

export interface ProductChangeDiff {
  from: unknown;
  to: unknown;
}

export interface ProductHistoryEntry {
  id: string;
  timestamp: string;
  action: 'created' | 'updated' | 'reassigned' | 'imported';
  summary: string;
  changes?: Record<string, ProductChangeDiff>;
}

export interface Category {
  id: number;
  category_name: string;
  inserted_at: string;
  updated_at: string;
}

export interface CategoryWithCount extends Category {
  product_count: number;
}

export interface Product {
  id: number;
  sku: string;
  name: string;
  price: number;
  stock: number;
  status: ProductStatus;
  category_id: number;
  category?: Category;
  inserted_at: string;
  updated_at: string;
  history: ProductHistoryEntry[];
}

export interface ProductInput {
  sku?: unknown;
  name?: unknown;
  price?: unknown;
  stock?: unknown;
  status?: unknown;
  category_id?: unknown;
  category_name?: unknown;
}

export interface CategoryInput {
  category_name?: unknown;
}

export class ModelError extends Error {
  status: number;
  field?: string;

  constructor(message: string, status = 400, field?: string) {
    super(message);
    this.name = 'ModelError';
    this.status = status;
    this.field = field;
  }
}

interface StoreSnapshot {
  label: string;
  categories: Category[];
  products: Product[];
  nextCategoryId: number;
  nextProductId: number;
  historySeq: number;
}

const VALID_STATUSES = new Set<ProductStatus>(['active', 'draft', 'archived']);
const INITIAL_TIMESTAMP = '2026-01-15T10:00:00.000Z';
const MAX_UNDO_HISTORY = 30;

const SEED_CATEGORIES: Category[] = [
  { id: 1, category_name: 'Electronics', inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 2, category_name: 'Books', inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 3, category_name: 'Home & Kitchen', inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 4, category_name: 'Apparel', inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 5, category_name: 'Sports & Outdoors', inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
];

type SeedProduct = Omit<Product, 'category' | 'history'>;

const SEED_PRODUCTS: SeedProduct[] = [
  { id: 1, sku: 'EL-1001', name: 'Wireless Noise-Canceling Headphones', price: 199.99, stock: 24, status: 'active', category_id: 1, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 2, sku: 'EL-1002', name: 'Mechanical Keyboard', price: 129.50, stock: 16, status: 'active', category_id: 1, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 3, sku: 'EL-1003', name: '4K USB-C Monitor', price: 389.00, stock: 5, status: 'active', category_id: 1, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 4, sku: 'BK-2001', name: 'Programming Elixir 1.6', price: 42.00, stock: 38, status: 'active', category_id: 2, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 5, sku: 'BK-2002', name: 'Designing Data-Intensive Applications', price: 49.95, stock: 19, status: 'active', category_id: 2, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 6, sku: 'BK-2003', name: 'Metaprogramming Elixir', price: 34.00, stock: 12, status: 'active', category_id: 2, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 7, sku: 'HK-3001', name: 'Pour-Over Coffee Kettle', price: 64.99, stock: 21, status: 'active', category_id: 3, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 8, sku: 'HK-3002', name: 'Cast Iron Skillet', price: 44.50, stock: 9, status: 'active', category_id: 3, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 9, sku: 'HK-3003', name: 'Espresso Grinder', price: 175.00, stock: 0, status: 'draft', category_id: 3, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 10, sku: 'AP-4001', name: 'Merino Wool Crewneck', price: 88.00, stock: 31, status: 'active', category_id: 4, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 11, sku: 'AP-4002', name: 'Waterproof Rain Shell', price: 145.00, stock: 7, status: 'active', category_id: 4, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 12, sku: 'AP-4003', name: 'Canvas Everyday Tote', price: 38.00, stock: 45, status: 'archived', category_id: 4, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 13, sku: 'SO-5001', name: 'Carbon Trekking Poles', price: 79.99, stock: 14, status: 'active', category_id: 5, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 14, sku: 'SO-5002', name: 'Insulated Trail Flask', price: 29.95, stock: 52, status: 'active', category_id: 5, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 15, sku: 'SO-5003', name: 'Ultralight Camping Lantern', price: 36.50, stock: 3, status: 'active', category_id: 5, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 16, sku: 'EL-1004', name: 'Portable SSD 1TB', price: 109.99, stock: 28, status: 'active', category_id: 1, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 17, sku: 'BK-2004', name: 'Phoenix in Action', price: 44.99, stock: 11, status: 'draft', category_id: 2, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 18, sku: 'HK-3004', name: 'Chef Santoku Knife', price: 92.00, stock: 18, status: 'active', category_id: 3, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
];

export let categories: Category[] = [];
export let products: Product[] = [];

let nextCategoryId = 1;
let nextProductId = 1;
let historySeq = 1;
let categoryMap = new Map<number, Category>();
let undoStack: StoreSnapshot[] = [];

function makeHistoryEntry(
  action: ProductHistoryEntry['action'],
  summary: string,
  changes?: Record<string, ProductChangeDiff>,
  timestamp = new Date().toISOString(),
): ProductHistoryEntry {
  return {
    id: `h-${historySeq++}`,
    timestamp,
    action,
    summary,
    ...(changes && Object.keys(changes).length > 0 ? { changes } : {}),
  };
}

function hydrateProduct(raw: Product): Product {
  const category = categoryMap.get(raw.category_id);
  return {
    ...raw,
    category: category ? { ...category } : undefined,
    history: raw.history.map((h) => ({
      ...h,
      ...(h.changes ? { changes: { ...h.changes } } : {}),
    })),
  };
}

function captureSnapshot(label: string): StoreSnapshot {
  return {
    label,
    categories: categories.map((c) => ({ ...c })),
    products: products.map((p) => hydrateProduct(p)),
    nextCategoryId,
    nextProductId,
    historySeq,
  };
}

function pushUndo(label: string): void {
  undoStack.push(captureSnapshot(label));
  if (undoStack.length > MAX_UNDO_HISTORY) {
    undoStack.shift();
  }
}

export function getUndoCount(): number {
  return undoStack.length;
}

export function getLastUndoLabel(): string | null {
  return undoStack.length > 0 ? undoStack[undoStack.length - 1].label : null;
}

export function undoLastAction(): { undone: boolean; label: string | null; remaining: number } {
  const snapshot = undoStack.pop();
  if (!snapshot) {
    return { undone: false, label: null, remaining: 0 };
  }

  categories = snapshot.categories.map((c) => ({ ...c }));
  categoryMap = new Map(categories.map((c) => [c.id, c]));
  products = snapshot.products.map((p) => hydrateProduct(p));
  nextCategoryId = snapshot.nextCategoryId;
  nextProductId = snapshot.nextProductId;
  historySeq = snapshot.historySeq;

  return {
    undone: true,
    label: snapshot.label,
    remaining: undoStack.length,
  };
}

function seedInitialData(): void {
  historySeq = 1;
  categories = SEED_CATEGORIES.map((c) => ({ ...c }));
  categoryMap = new Map(categories.map((c) => [c.id, c]));
  products = SEED_PRODUCTS.map((p) => {
    const product: Product = {
      ...p,
      history: [
        makeHistoryEntry('created', `Seeded ${p.name} ($${p.price.toFixed(2)})`, undefined, INITIAL_TIMESTAMP),
      ],
    };
    return hydrateProduct(product);
  });
  nextCategoryId = Math.max(...categories.map((c) => c.id), 0) + 1;
  nextProductId = Math.max(...products.map((p) => p.id), 0) + 1;
}

export function resetStore(): void {
  undoStack = [];
  seedInitialData();
}

export function resetStoreWithUndo(): void {
  pushUndo('Reset demo catalog');
  seedInitialData();
}

resetStore();

export function getAllCategories(): Category[] {
  return categories.map((c) => ({ ...c }));
}

export function getAllCategoriesWithCounts(): CategoryWithCount[] {
  const counts = new Map<number, number>();
  for (const product of products) {
    counts.set(product.category_id, (counts.get(product.category_id) ?? 0) + 1);
  }
  return categories.map((c) => ({
    ...c,
    product_count: counts.get(c.id) ?? 0,
  }));
}

export function getCategoryById(id: number): Category | undefined {
  const cat = categoryMap.get(id);
  return cat ? { ...cat } : undefined;
}

export function getAllProducts(): Product[] {
  return products.map((p) => hydrateProduct(p));
}

export function getProductById(id: number): Product | undefined {
  const product = products.find((p) => p.id === id);
  return product ? hydrateProduct(product) : undefined;
}

function validateCategoryName(value: unknown, excludeId?: number): string {
  if (typeof value !== 'string') {
    throw new ModelError('Category name is required.', 400, 'category_name');
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new ModelError('Category name cannot be empty.', 400, 'category_name');
  }
  if (trimmed.length > 60) {
    throw new ModelError('Category name must be 60 characters or fewer.', 400, 'category_name');
  }
  const duplicate = categories.find(
    (c) => c.category_name.toLowerCase() === trimmed.toLowerCase() && c.id !== excludeId,
  );
  if (duplicate) {
    throw new ModelError(`Category "${trimmed}" already exists.`, 409, 'category_name');
  }
  return trimmed;
}

export function createCategory(input: CategoryInput): Category {
  const categoryName = validateCategoryName(input.category_name);
  pushUndo(`Add category "${categoryName}"`);
  const now = new Date().toISOString();
  const created: Category = {
    id: nextCategoryId++,
    category_name: categoryName,
    inserted_at: now,
    updated_at: now,
  };
  categories.push(created);
  categoryMap.set(created.id, created);
  return { ...created };
}

export function updateCategory(id: number, input: CategoryInput): Category {
  const existing = categoryMap.get(id);
  if (!existing) {
    throw new ModelError('Category not found.', 404);
  }
  const previousName = existing.category_name;
  const categoryName = validateCategoryName(input.category_name, id);
  pushUndo(`Rename category "${previousName}"`);
  const now = new Date().toISOString();
  existing.category_name = categoryName;
  existing.updated_at = now;

  for (let i = 0; i < products.length; i++) {
    if (products[i].category_id === id) {
      if (previousName !== categoryName) {
        products[i].history.unshift(
          makeHistoryEntry('updated', 'Category renamed', {
            category: { from: previousName, to: categoryName },
          }, now),
        );
      }
      products[i] = hydrateProduct(products[i]);
    }
  }
  return { ...existing };
}

export function deleteCategory(id: number): Category {
  const index = categories.findIndex((c) => c.id === id);
  if (index === -1) {
    throw new ModelError('Category not found.', 404);
  }
  const linkedCount = products.filter((p) => p.category_id === id).length;
  if (linkedCount > 0) {
    throw new ModelError(
      `Cannot delete "${categories[index].category_name}" while ${linkedCount} product${linkedCount === 1 ? '' : 's'} use it.`,
      409,
    );
  }
  pushUndo(`Delete category "${categories[index].category_name}"`);
  const [removed] = categories.splice(index, 1);
  categoryMap.delete(id);
  return { ...removed };
}

function generateSku(categoryId: number, id: number): string {
  const cat = categoryMap.get(categoryId);
  const prefix = cat
    ? cat.category_name
        .replace(/[^a-zA-Z]/g, '')
        .slice(0, 2)
        .toUpperCase() || 'PR'
    : 'PR';
  return `${prefix}-${1000 + id}`;
}

function resolveCategoryId(input: ProductInput): number {
  if (input.category_id !== undefined && input.category_id !== null && input.category_id !== '') {
    const parsedCategoryId =
      typeof input.category_id === 'number' ? input.category_id : Number(input.category_id);
    if (!Number.isInteger(parsedCategoryId) || !categoryMap.has(parsedCategoryId)) {
      throw new ModelError('Please select a valid category.', 400, 'category_id');
    }
    return parsedCategoryId;
  }

  if (typeof input.category_name === 'string' && input.category_name.trim()) {
    const needle = input.category_name.trim().toLowerCase();
    const matched = categories.find((c) => c.category_name.toLowerCase() === needle);
    if (matched) return matched.id;
    throw new ModelError(`Category "${input.category_name.trim()}" does not exist.`, 400, 'category_id');
  }

  throw new ModelError('Please select a valid category.', 400, 'category_id');
}

export function validateStatus(value: unknown): ProductStatus {
  if (typeof value !== 'string' || !VALID_STATUSES.has(value.trim().toLowerCase() as ProductStatus)) {
    throw new ModelError('Status must be active, draft, or archived.', 400, 'status');
  }
  return value.trim().toLowerCase() as ProductStatus;
}

function validateProductInput(
  input: ProductInput,
  fallbackId?: number,
): { sku: string; name: string; price: number; stock: number; status: ProductStatus; category_id: number } {
  if (typeof input.name !== 'string') {
    throw new ModelError('Product name is required.', 400, 'name');
  }
  const name = input.name.trim();
  if (!name) {
    throw new ModelError('Product name cannot be empty.', 400, 'name');
  }
  if (name.length > 120) {
    throw new ModelError('Product name must be 120 characters or fewer.', 400, 'name');
  }

  const parsedPrice = typeof input.price === 'number' ? input.price : Number(input.price);
  if (
    input.price === '' ||
    input.price === null ||
    input.price === undefined ||
    !Number.isFinite(parsedPrice) ||
    parsedPrice < 0
  ) {
    throw new ModelError('Price must be a valid number greater than or equal to 0.', 400, 'price');
  }
  if (parsedPrice > 1_000_000) {
    throw new ModelError('Price must be $1,000,000 or less.', 400, 'price');
  }
  const price = Math.round(parsedPrice * 100) / 100;

  const category_id = resolveCategoryId(input);

  let sku = '';
  if (input.sku !== undefined && input.sku !== null && String(input.sku).trim() !== '') {
    sku = String(input.sku).trim().toUpperCase();
    if (sku.length > 32) {
      throw new ModelError('SKU must be 32 characters or fewer.', 400, 'sku');
    }
    if (!/^[A-Z0-9][A-Z0-9._-]*$/.test(sku)) {
      throw new ModelError('SKU can only contain letters, numbers, dashes, dots, or underscores.', 400, 'sku');
    }
  } else {
    sku = generateSku(category_id, fallbackId ?? nextProductId);
  }

  let stock = 0;
  if (input.stock !== undefined && input.stock !== null && input.stock !== '') {
    const parsedStock = typeof input.stock === 'number' ? input.stock : Number(input.stock);
    if (!Number.isFinite(parsedStock) || !Number.isInteger(parsedStock) || parsedStock < 0 || parsedStock > 1_000_000) {
      throw new ModelError('Stock must be a whole number between 0 and 1,000,000.', 400, 'stock');
    }
    stock = parsedStock;
  }

  let status: ProductStatus = 'active';
  if (input.status !== undefined && input.status !== null && String(input.status).trim() !== '') {
    status = validateStatus(String(input.status));
  }

  return { sku, name, price, stock, status, category_id };
}

function insertValidatedProduct(
  validated: { sku: string; name: string; price: number; stock: number; status: ProductStatus; category_id: number },
  hasCustomSku: boolean,
  action: 'created' | 'imported',
  customSummary?: string,
): Product {
  const now = new Date().toISOString();
  const id = nextProductId++;
  const sku = hasCustomSku ? validated.sku : generateSku(validated.category_id, id);

  const created: Product = {
    id,
    ...validated,
    sku,
    inserted_at: now,
    updated_at: now,
    history: [
      makeHistoryEntry(
        action,
        customSummary ??
          (action === 'imported'
            ? `Imported ${validated.name} ($${validated.price.toFixed(2)})`
            : `Created ${validated.name} ($${validated.price.toFixed(2)})`),
        undefined,
        now,
      ),
    ],
  };
  products.push(hydrateProduct(created));
  return hydrateProduct(created);
}

export function createProduct(input: ProductInput, action: 'created' | 'imported' = 'created'): Product {
  const validated = validateProductInput(input, nextProductId);
  pushUndo(`Create "${validated.name}"`);
  const hasCustomSku = input.sku !== undefined && input.sku !== null && String(input.sku).trim() !== '';
  return insertValidatedProduct(validated, hasCustomSku, action);
}

export function duplicateProduct(id: number): Product {
  const existing = products.find((p) => p.id === id);
  if (!existing) {
    throw new ModelError('Product not found.', 404);
  }
  const copyName = `${existing.name} (Copy)`.slice(0, 120);
  const validated = validateProductInput(
    {
      name: copyName,
      price: existing.price,
      stock: existing.stock,
      status: existing.status,
      category_id: existing.category_id,
    },
    nextProductId,
  );
  pushUndo(`Duplicate "${existing.name}"`);
  return insertValidatedProduct(
    validated,
    false,
    'created',
    `Duplicated from #${existing.id} (${existing.sku})`,
  );
}

export function updateProduct(id: number, input: ProductInput): Product {
  const index = products.findIndex((p) => p.id === id);
  if (index === -1) {
    throw new ModelError('Product not found.', 404);
  }
  const current = products[index];
  const merged = validateProductInput(
    {
      sku: input.sku !== undefined ? input.sku : current.sku,
      name: input.name !== undefined ? input.name : current.name,
      price: input.price !== undefined ? input.price : current.price,
      stock: input.stock !== undefined ? input.stock : current.stock,
      status: input.status !== undefined ? input.status : current.status,
      category_id: input.category_id !== undefined ? input.category_id : current.category_id,
    },
    current.id,
  );

  const changes: Record<string, ProductChangeDiff> = {};
  if (current.sku !== merged.sku) changes.sku = { from: current.sku, to: merged.sku };
  if (current.name !== merged.name) changes.name = { from: current.name, to: merged.name };
  if (current.price !== merged.price) changes.price = { from: current.price, to: merged.price };
  if (current.stock !== merged.stock) changes.stock = { from: current.stock, to: merged.stock };
  if (current.status !== merged.status) changes.status = { from: current.status, to: merged.status };
  if (current.category_id !== merged.category_id) {
    changes.category = {
      from: categoryMap.get(current.category_id)?.category_name ?? String(current.category_id),
      to: categoryMap.get(merged.category_id)?.category_name ?? String(merged.category_id),
    };
  }

  const changedKeys = Object.keys(changes);
  if (changedKeys.length === 0) {
    return hydrateProduct(current);
  }

  pushUndo(`Update "${current.name}"`);
  const now = new Date().toISOString();
  const history = [
    makeHistoryEntry('updated', `Updated ${changedKeys.join(', ')}`, changes, now),
    ...current.history,
  ].slice(0, 40);

  const updated = hydrateProduct({
    ...current,
    ...merged,
    updated_at: now,
    history,
  });
  products[index] = updated;
  return hydrateProduct(updated);
}

export function deleteProduct(id: number): Product {
  const index = products.findIndex((p) => p.id === id);
  if (index === -1) {
    throw new ModelError('Product not found.', 404);
  }
  pushUndo(`Delete "${products[index].name}"`);
  const [removed] = products.splice(index, 1);
  return hydrateProduct(removed);
}

export function bulkDeleteProducts(ids: number[]): Product[] {
  const idSet = new Set(ids.filter((id) => Number.isInteger(id) && id > 0));
  if (idSet.size === 0) {
    throw new ModelError('Please select at least one valid product.', 400);
  }
  const matchingCount = products.filter((p) => idSet.has(p.id)).length;
  if (matchingCount === 0) {
    throw new ModelError('No matching products found.', 404);
  }
  pushUndo(`Delete ${matchingCount} product${matchingCount === 1 ? '' : 's'}`);
  const removed: Product[] = [];
  products = products.filter((p) => {
    if (idSet.has(p.id)) {
      removed.push(hydrateProduct(p));
      return false;
    }
    return true;
  });
  return removed;
}

export function bulkReassignCategory(ids: number[], categoryId: number): Product[] {
  const idSet = new Set(ids.filter((id) => Number.isInteger(id) && id > 0));
  if (idSet.size === 0) {
    throw new ModelError('Please select at least one valid product.', 400);
  }
  const targetCategory = categoryMap.get(categoryId);
  if (!targetCategory) {
    throw new ModelError('Target category not found.', 404, 'category_id');
  }

  pushUndo(`Move ${idSet.size} product${idSet.size === 1 ? '' : 's'} to ${targetCategory.category_name}`);
  const now = new Date().toISOString();
  const updatedList: Product[] = [];
  for (let i = 0; i < products.length; i++) {
    const p = products[i];
    if (!idSet.has(p.id)) continue;
    if (p.category_id === categoryId) {
      updatedList.push(hydrateProduct(p));
      continue;
    }
    const prevCatName = categoryMap.get(p.category_id)?.category_name ?? String(p.category_id);
    const updated: Product = {
      ...p,
      category_id: categoryId,
      updated_at: now,
      history: [
        makeHistoryEntry(
          'reassigned',
          `Reassigned to ${targetCategory.category_name}`,
          { category: { from: prevCatName, to: targetCategory.category_name } },
          now,
        ),
        ...p.history,
      ].slice(0, 40),
    };
    products[i] = hydrateProduct(updated);
    updatedList.push(hydrateProduct(products[i]));
  }
  return updatedList;
}

export function bulkUpdateStatus(ids: number[], statusInput: unknown): Product[] {
  const idSet = new Set(ids.filter((id) => Number.isInteger(id) && id > 0));
  if (idSet.size === 0) {
    throw new ModelError('Please select at least one valid product.', 400);
  }
  const nextStatus = validateStatus(statusInput);
  const matchingCount = products.filter((p) => idSet.has(p.id)).length;
  if (matchingCount === 0) {
    throw new ModelError('No matching products found.', 404);
  }

  pushUndo(`Set ${matchingCount} product${matchingCount === 1 ? '' : 's'} to ${nextStatus}`);
  const now = new Date().toISOString();
  const updatedList: Product[] = [];
  for (let i = 0; i < products.length; i++) {
    const p = products[i];
    if (!idSet.has(p.id)) continue;
    if (p.status === nextStatus) {
      updatedList.push(hydrateProduct(p));
      continue;
    }
    const updated: Product = {
      ...p,
      status: nextStatus,
      updated_at: now,
      history: [
        makeHistoryEntry(
          'updated',
          `Bulk status changed to ${nextStatus}`,
          { status: { from: p.status, to: nextStatus } },
          now,
        ),
        ...p.history,
      ].slice(0, 40),
    };
    products[i] = hydrateProduct(updated);
    updatedList.push(hydrateProduct(products[i]));
  }
  return updatedList;
}

export function importProducts(items: ProductInput[]): {
  created: Product[];
  errors: Array<{ row: number; error: string }>;
} {
  if (!Array.isArray(items) || items.length === 0) {
    throw new ModelError('No products found to import.', 400);
  }
  if (items.length > 500) {
    throw new ModelError('Maximum 500 rows per import.', 400);
  }

  const preSnapshot = captureSnapshot('Import products');
  const created: Product[] = [];
  const errors: Array<{ row: number; error: string }> = [];

  items.forEach((raw, idx) => {
    try {
      const validated = validateProductInput(raw, nextProductId);
      const hasCustomSku = raw.sku !== undefined && raw.sku !== null && String(raw.sku).trim() !== '';
      created.push(insertValidatedProduct(validated, hasCustomSku, 'imported'));
    } catch (err) {
      errors.push({
        row: idx + 1,
        error: err instanceof Error ? err.message : 'Invalid product row.',
      });
    }
  });

  if (created.length > 0) {
    preSnapshot.label = `Import ${created.length} product${created.length === 1 ? '' : 's'}`;
    undoStack.push(preSnapshot);
    if (undoStack.length > MAX_UNDO_HISTORY) {
      undoStack.shift();
    }
  }

  return { created, errors };
}
