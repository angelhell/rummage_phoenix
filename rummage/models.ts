export interface Category {
  id: number;
  category_name: string;
  inserted_at: string;
  updated_at: string;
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

const now = '2026-01-15T10:00:00.000Z';

export const categories: Category[] = [
  { id: 1, category_name: 'Electronics', inserted_at: now, updated_at: now },
  { id: 2, category_name: 'Books', inserted_at: now, updated_at: now },
  { id: 3, category_name: 'Home & Kitchen', inserted_at: now, updated_at: now },
  { id: 4, category_name: 'Apparel', inserted_at: now, updated_at: now },
  { id: 5, category_name: 'Sports & Outdoors', inserted_at: now, updated_at: now },
];

const categoryMap = new Map<number, Category>(categories.map((c) => [c.id, c]));

const rawProducts: Omit<Product, 'category'>[] = [
  { id: 1, name: 'Wireless Noise-Canceling Headphones', price: 199.99, category_id: 1, inserted_at: now, updated_at: now },
  { id: 2, name: 'Mechanical Keyboard', price: 129.50, category_id: 1, inserted_at: now, updated_at: now },
  { id: 3, name: '4K USB-C Monitor', price: 389.00, category_id: 1, inserted_at: now, updated_at: now },
  { id: 4, name: 'Programming Elixir 1.6', price: 42.00, category_id: 2, inserted_at: now, updated_at: now },
  { id: 5, name: 'Designing Data-Intensive Applications', price: 49.95, category_id: 2, inserted_at: now, updated_at: now },
  { id: 6, name: 'Metaprogramming Elixir', price: 34.00, category_id: 2, inserted_at: now, updated_at: now },
  { id: 7, name: 'Pour-Over Coffee Kettle', price: 64.99, category_id: 3, inserted_at: now, updated_at: now },
  { id: 8, name: 'Cast Iron Skillet', price: 44.50, category_id: 3, inserted_at: now, updated_at: now },
  { id: 9, name: 'Espresso Grinder', price: 175.00, category_id: 3, inserted_at: now, updated_at: now },
  { id: 10, name: 'Merino Wool Crewneck', price: 88.00, category_id: 4, inserted_at: now, updated_at: now },
  { id: 11, name: 'Waterproof Rain Shell', price: 145.00, category_id: 4, inserted_at: now, updated_at: now },
  { id: 12, name: 'Canvas Everyday Tote', price: 38.00, category_id: 4, inserted_at: now, updated_at: now },
  { id: 13, name: 'Carbon Trekking Poles', price: 79.99, category_id: 5, inserted_at: now, updated_at: now },
  { id: 14, name: 'Insulated Trail Flask', price: 29.95, category_id: 5, inserted_at: now, updated_at: now },
  { id: 15, name: 'Ultralight Camping Lantern', price: 36.50, category_id: 5, inserted_at: now, updated_at: now },
  { id: 16, name: 'Portable SSD 1TB', price: 109.99, category_id: 1, inserted_at: now, updated_at: now },
  { id: 17, name: 'Phoenix in Action', price: 44.99, category_id: 2, inserted_at: now, updated_at: now },
  { id: 18, name: 'Chef Santoku Knife', price: 92.00, category_id: 3, inserted_at: now, updated_at: now },
];

export const products: Product[] = rawProducts.map((product) => ({
  ...product,
  category: categoryMap.get(product.category_id),
}));

export function getAllProducts(): Product[] {
  return products;
}

export function getAllCategories(): Category[] {
  return categories;
}
