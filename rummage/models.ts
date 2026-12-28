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
  name: string;
  price: number;
  category_id: number;
  category?: Category;
  inserted_at: string;
  updated_at: string;
}

export interface ProductInput {
  name?: unknown;
  price?: unknown;
  category_id?: unknown;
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

const INITIAL_TIMESTAMP = '2026-01-15T10:00:00.000Z';

const SEED_CATEGORIES: Category[] = [
  { id: 1, category_name: 'Electronics', inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 2, category_name: 'Books', inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 3, category_name: 'Home & Kitchen', inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 4, category_name: 'Apparel', inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 5, category_name: 'Sports & Outdoors', inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
];

const SEED_PRODUCTS: Omit<Product, 'category'>[] = [
  { id: 1, name: 'Wireless Noise-Canceling Headphones', price: 199.99, category_id: 1, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 2, name: 'Mechanical Keyboard', price: 129.50, category_id: 1, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 3, name: '4K USB-C Monitor', price: 389.00, category_id: 1, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 4, name: 'Programming Elixir 1.6', price: 42.00, category_id: 2, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 5, name: 'Designing Data-Intensive Applications', price: 49.95, category_id: 2, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 6, name: 'Metaprogramming Elixir', price: 34.00, category_id: 2, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 7, name: 'Pour-Over Coffee Kettle', price: 64.99, category_id: 3, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 8, name: 'Cast Iron Skillet', price: 44.50, category_id: 3, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 9, name: 'Espresso Grinder', price: 175.00, category_id: 3, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 10, name: 'Merino Wool Crewneck', price: 88.00, category_id: 4, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 11, name: 'Waterproof Rain Shell', price: 145.00, category_id: 4, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 12, name: 'Canvas Everyday Tote', price: 38.00, category_id: 4, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 13, name: 'Carbon Trekking Poles', price: 79.99, category_id: 5, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 14, name: 'Insulated Trail Flask', price: 29.95, category_id: 5, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 15, name: 'Ultralight Camping Lantern', price: 36.50, category_id: 5, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 16, name: 'Portable SSD 1TB', price: 109.99, category_id: 1, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 17, name: 'Phoenix in Action', price: 44.99, category_id: 2, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
  { id: 18, name: 'Chef Santoku Knife', price: 92.00, category_id: 3, inserted_at: INITIAL_TIMESTAMP, updated_at: INITIAL_TIMESTAMP },
];

export let categories: Category[] = [];
export let products: Product[] = [];

let nextCategoryId = 1;
let nextProductId = 1;
let categoryMap = new Map<number, Category>();

function hydrateProduct(raw: Omit<Product, 'category'>): Product {
  const category = categoryMap.get(raw.category_id);
  return {
    ...raw,
    category: category ? { ...category } : undefined,
  };
}

export function resetStore(): void {
  categories = SEED_CATEGORIES.map((c) => ({ ...c }));
  categoryMap = new Map(categories.map((c) => [c.id, c]));
  products = SEED_PRODUCTS.map((p) => hydrateProduct(p));
  nextCategoryId = Math.max(...categories.map((c) => c.id), 0) + 1;
  nextProductId = Math.max(...products.map((p) => p.id), 0) + 1;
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
  const categoryName = validateCategoryName(input.category_name, id);
  existing.category_name = categoryName;
  existing.updated_at = new Date().toISOString();
  // Re-hydrate product snapshots referencing this category
  for (let i = 0; i < products.length; i++) {
    if (products[i].category_id === id) {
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
  const [removed] = categories.splice(index, 1);
  categoryMap.delete(id);
  return { ...removed };
}

function validateProductInput(input: ProductInput): { name: string; price: number; category_id: number } {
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

  const parsedCategoryId =
    typeof input.category_id === 'number' ? input.category_id : Number(input.category_id);
  if (!Number.isInteger(parsedCategoryId) || !categoryMap.has(parsedCategoryId)) {
    throw new ModelError('Please select a valid category.', 400, 'category_id');
  }

  return { name, price, category_id: parsedCategoryId };
}

export function createProduct(input: ProductInput): Product {
  const { name, price, category_id } = validateProductInput(input);
  const now = new Date().toISOString();
  const created: Product = hydrateProduct({
    id: nextProductId++,
    name,
    price,
    category_id,
    inserted_at: now,
    updated_at: now,
  });
  products.push(created);
  return hydrateProduct(created);
}

export function updateProduct(id: number, input: ProductInput): Product {
  const index = products.findIndex((p) => p.id === id);
  if (index === -1) {
    throw new ModelError('Product not found.', 404);
  }
  const current = products[index];
  const merged = validateProductInput({
    name: input.name !== undefined ? input.name : current.name,
    price: input.price !== undefined ? input.price : current.price,
    category_id: input.category_id !== undefined ? input.category_id : current.category_id,
  });
  const updated = hydrateProduct({
    ...current,
    ...merged,
    updated_at: new Date().toISOString(),
  });
  products[index] = updated;
  return hydrateProduct(updated);
}

export function deleteProduct(id: number): Product {
  const index = products.findIndex((p) => p.id === id);
  if (index === -1) {
    throw new ModelError('Product not found.', 404);
  }
  const [removed] = products.splice(index, 1);
  return hydrateProduct(removed);
}
