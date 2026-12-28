import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSystemConfig, rummageConfig } from '../rummage/config.js';
import {
  PaginateController,
  SearchController,
  SortController,
  formatRummageParams,
} from '../rummage/controllers.js';
import { rummageEcto } from '../rummage/ecto.js';
import {
  ModelError,
  createCategory,
  createProduct,
  deleteCategory,
  deleteProduct,
  getAllCategoriesWithCounts,
  getAllProducts,
  resetStore,
  updateCategory,
  updateProduct,
} from '../rummage/models.js';
import {
  buildRummageQueryString,
  paginationLink,
  paginationWithAllLink,
  searchForm,
  sortLink,
} from '../rummage/views.js';

test('Rummage.Phoenix config defaults and resolveSystemConfig', () => {
  assert.equal(rummageConfig.defaultTheme, 'bootstrap');
  assert.equal(rummageConfig.defaultMaxPageLinks, 5);
  assert.equal(
    resolveSystemConfig({ system: 'SOME_RANDOM_UNSET_CONFIG' }, 'default'),
    'default',
  );
});

test('PaginateController.rummage mirrors Elixir doctests and guards malformed JSON', () => {
  assert.deepEqual(PaginateController.rummage({}), {});
  assert.deepEqual(PaginateController.rummage({ pizza: 'eat' }), {});
  assert.deepEqual(PaginateController.rummage({ paginate: '' }), {});
  assert.equal(PaginateController.rummage({ paginate: '1' }), 1 as unknown);
  assert.deepEqual(PaginateController.rummage({ paginate: { h: 'i' } }), { h: 'i' } as unknown);
  assert.deepEqual(PaginateController.rummage({ paginate: '{not-json' }), {});
});

test('SortController.rummage mirrors Elixir doctests and guards malformed JSON', () => {
  assert.deepEqual(SortController.rummage({}), {});
  assert.deepEqual(SortController.rummage({ pizza: 'eat' }), {});
  assert.deepEqual(SortController.rummage({ sort: '' }), {});
  assert.equal(SortController.rummage({ sort: '1' }), 1 as unknown);
  assert.deepEqual(SortController.rummage({ sort: { h: 'i' } }), { h: 'i' } as unknown);
  assert.deepEqual(SortController.rummage({ sort: '{bad' }), {});
});

test('SearchController.rummage mirrors Elixir doctests and blocks unsafe keys', () => {
  assert.deepEqual(SearchController.rummage({}), {});
  assert.deepEqual(SearchController.rummage({ pizza: 'eat' }), {});
  assert.deepEqual(SearchController.rummage({ search: '' }), {});
  assert.deepEqual(
    SearchController.rummage({ search: { field: { assoc: 'assoc' } } }),
    { field: { assoc: ['assoc'] } },
  );
  assert.deepEqual(
    SearchController.rummage({ search: { category_name: { assoc: 'category', search_term: 'Books' } } }),
    { category_name: { assoc: ['category'], search_term: 'Books' } },
  );
  assert.deepEqual(
    SearchController.rummage({ search: { __proto__: { search_term: 'x' }, constructor: { search_term: 'y' } } }),
    {},
  );
});

test('Plug formatRummageParams initializes missing and empty rummage hooks', () => {
  assert.deepEqual(formatRummageParams(undefined), {
    search: {},
    sort: {},
    paginate: {},
  });
  assert.deepEqual(formatRummageParams({}), {
    search: {},
    sort: {},
    paginate: {},
  });
});

test('rummageEcto performs combined search, price comparison operators, association filter, sort, and pagination', () => {
  resetStore();
  const all = getAllProducts();
  const formatted = formatRummageParams({
    search: {
      category_name: { assoc: 'category', search_type: 'ilike', search_term: 'books' },
      price: { search_type: 'gt', search_term: '40' },
    },
    sort: { name: 'price', order: 'asc' },
    paginate: { per_page: '2', page: '1' },
  });

  const { results, rummage } = rummageEcto(all, formatted);
  assert.equal(results.length, 2);
  assert.equal(rummage.paginate.total_count, 3);
  assert.ok(results.every((p) => p.price > 40 && p.category?.category_name === 'Books'));
  assert.ok(results[0].price <= results[1].price);

  const lteq = rummageEcto(
    all,
    formatRummageParams({ search: { price: { search_type: 'lteq', search_term: '35' } } }),
  );
  assert.ok(lteq.results.length >= 2);
  assert.ok(lteq.results.every((p) => p.price <= 35));

  const invalidNum = rummageEcto(
    all,
    formatRummageParams({ search: { price: { search_type: 'gt', search_term: 'not-a-number' } } }),
  );
  assert.equal(invalidNum.rummage.paginate.total_count, 0);
});

test('rummageEcto supports multi-column sorting and indexed query string serialization', () => {
  resetStore();
  const formatted = formatRummageParams({
    sort: {
      fields: [
        { name: 'category_name', order: 'asc', assoc: 'category', ci: true },
        { name: 'price', order: 'desc' },
      ],
    },
    paginate: { per_page: '-1', page: '1' },
  });

  const { results, rummage } = rummageEcto(getAllProducts(), formatted);
  assert.equal(rummage.sort.fields.length, 2);
  assert.equal(results[0].category?.category_name, 'Apparel');
  // Within Apparel, highest price must come first
  const apparel = results.filter((p) => p.category?.category_name === 'Apparel');
  for (let i = 1; i < apparel.length; i++) {
    assert.ok(apparel[i - 1].price >= apparel[i].price);
  }

  const qs = buildRummageQueryString({ rummage: rummage.params });
  assert.match(qs, /rummage%5Bsort%5D%5Bfields%5D%5B0%5D%5Bname%5D=category_name/);
  assert.match(qs, /rummage%5Bsort%5D%5Bfields%5D%5B1%5D%5Bname%5D=price/);
});

test('Models support full CRUD with validation and category delete protection', () => {
  resetStore();
  const cat = createCategory({ category_name: 'Audio Gear' });
  assert.equal(cat.category_name, 'Audio Gear');

  const product = createProduct({ name: 'Studio Mic', price: 149.99, category_id: cat.id });
  assert.equal(product.category?.category_name, 'Audio Gear');

  // Cannot delete category while products reference it
  assert.throws(() => deleteCategory(cat.id), (err: unknown) => err instanceof ModelError && err.status === 409);

  // Rename category propagates to product hydration
  const renamed = updateCategory(cat.id, { category_name: 'Pro Audio' });
  assert.equal(renamed.category_name, 'Pro Audio');
  assert.equal(getAllProducts().find((p) => p.id === product.id)?.category?.category_name, 'Pro Audio');

  const updated = updateProduct(product.id, { price: 129.5 });
  assert.equal(updated.price, 129.5);

  deleteProduct(product.id);
  const removedCat = deleteCategory(cat.id);
  assert.equal(removedCat.id, cat.id);
  assert.ok(getAllCategoriesWithCounts().every((c) => c.id !== cat.id));

  // Restore seed state
  resetStore();
});

test('View helpers generate expected Bootstrap HTML markup', () => {
  resetStore();
  const formatted = formatRummageParams({
    paginate: { per_page: '5', page: '2' },
    sort: { name: 'name', order: 'asc' },
  });
  const { rummage } = rummageEcto(getAllProducts(), formatted);

  const pagHtml = paginationLink('/products', rummage);
  assert.match(pagHtml, /class="pagination"/);
  assert.match(pagHtml, /class="page-item active".*2 <span class="sr-only">\(current\)<\/span>/);

  const pagAllHtml = paginationWithAllLink('/products', rummage);
  assert.match(pagAllHtml, />All</);

  const sortHtml = sortLink('/products', rummage, 'name', 'Name');
  assert.match(sortHtml, /Name ↓/);

  const formHtml = searchForm('/products', rummage, {
    fields: [{ field: 'name', label: 'Search by Product Name', search_type: 'ilike' }],
  });
  assert.match(formHtml, /class="form-inline"/);
  assert.match(formHtml, /name="rummage\[search\]\[name\]\[search_term\]"/);
});
