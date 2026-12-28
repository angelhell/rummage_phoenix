import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSystemConfig, rummageConfig } from '../rummage/config.js';
import {
  PaginateController,
  SearchController,
  SortController,
  formatRummageParams,
} from '../rummage/controllers.js';
import { escapeCsvCell, parseCsvProducts, productsToCsv } from '../rummage/csv.js';
import { rummageEcto } from '../rummage/ecto.js';
import {
  ModelError,
  bulkDeleteProducts,
  bulkReassignCategory,
  bulkUpdateStatus,
  createCategory,
  createProduct,
  deleteCategory,
  deleteProduct,
  duplicateProduct,
  getAllCategoriesWithCounts,
  getAllProducts,
  getLastUndoLabel,
  getProductById,
  getUndoCount,
  importProducts,
  resetStore,
  resetStoreWithUndo,
  undoLastAction,
  updateCategory,
  updateProduct,
} from '../rummage/models.js';
import {
  buildRummageQueryString,
  generateElixirSnippet,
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
    rules: [],
    logic: 'and',
    sort: {},
    paginate: {},
  });
  assert.deepEqual(formatRummageParams({}), {
    search: {},
    rules: [],
    logic: 'and',
    sort: {},
    paginate: {},
  });
});

test('rummageEcto performs combined search, price comparison operators, AND/OR rules, and live summary', () => {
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

  const { results, filtered, rummage } = rummageEcto(all, formatted);
  assert.equal(results.length, 2);
  assert.equal(filtered.length, 3);
  assert.equal(rummage.summary.count, 3);
  assert.ok(rummage.summary.min_price > 40);
  assert.ok(rummage.summary.avg_price >= rummage.summary.min_price);

  const orRules = rummageEcto(
    all,
    formatRummageParams({
      logic: 'or',
      rules: [
        { field: 'stock', search_type: 'eq', search_term: '0' },
        { field: 'status', search_type: 'eq', search_term: 'archived' },
      ],
    }),
  );
  assert.ok(orRules.filtered.length >= 2);
  assert.ok(orRules.filtered.every((p) => p.stock === 0 || p.status === 'archived'));
});

test('rummageEcto supports multi-column sorting, query string serialization, and Elixir snippet generation', () => {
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
  const apparel = results.filter((p) => p.category?.category_name === 'Apparel');
  for (let i = 1; i < apparel.length; i++) {
    assert.ok(apparel[i - 1].price >= apparel[i].price);
  }

  const qs = buildRummageQueryString({ rummage: rummage.params });
  assert.match(qs, /rummage%5Bsort%5D%5Bfields%5D%5B0%5D%5Bname%5D=category_name/);
  const elixir = generateElixirSnippet(rummage, 'bootstrap');
  assert.match(elixir, /default_theme: :bootstrap/);
  assert.match(elixir, /Rummage\.Ecto\.rummage/);
});

test('Models support full CRUD, edit history, bulk operations, and batch import', () => {
  resetStore();
  const cat = createCategory({ category_name: 'Audio Gear' });
  const product = createProduct({
    sku: 'AG-9001',
    name: 'Studio Mic',
    price: 149.99,
    stock: 8,
    status: 'active',
    category_id: cat.id,
  });
  assert.equal(product.sku, 'AG-9001');
  assert.equal(product.history.length, 1);

  assert.throws(() => deleteCategory(cat.id), (err: unknown) => err instanceof ModelError && err.status === 409);

  const updated = updateProduct(product.id, { price: 129.5, stock: 5 });
  assert.equal(updated.price, 129.5);
  assert.equal(updated.stock, 5);
  assert.equal(updated.history.length, 2);
  assert.deepEqual(updated.history[0].changes?.price, { from: 149.99, to: 129.5 });

  // Bulk reassign & history log
  const reassigned = bulkReassignCategory([product.id], 1);
  assert.equal(reassigned[0].category?.category_name, 'Electronics');
  assert.equal(reassigned[0].history[0].action, 'reassigned');

  // Bulk delete
  const removed = bulkDeleteProducts([product.id]);
  assert.equal(removed.length, 1);

  // Category now empty and deletable
  updateCategory(cat.id, { category_name: 'Pro Audio' });
  deleteCategory(cat.id);
  assert.ok(getAllCategoriesWithCounts().every((c) => c.id !== cat.id));

  // Batch import with partial row error
  const imp = importProducts([
    { name: 'USB-C Hub', price: 39.99, stock: 12, status: 'active', category_name: 'Electronics' },
    { name: '', price: -5, category_name: 'Books' },
  ]);
  assert.equal(imp.created.length, 1);
  assert.equal(imp.errors.length, 1);
  deleteProduct(imp.created[0].id);

  resetStore();
});

test('CSV utilities sanitize spreadsheet formulas and round-trip quoted fields', () => {
  assert.equal(escapeCsvCell('=CMD("evil")'), `"'=CMD(""evil"")"`);
  assert.equal(escapeCsvCell('Hello, World'), '"Hello, World"');

  resetStore();
  const sample = getAllProducts().slice(0, 2);
  const csv = productsToCsv(sample);
  const parsed = parseCsvProducts(csv);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].name, sample[0].name);
  assert.equal(parsed[0].category_name, sample[0].category?.category_name);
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

test('rummageEcto computes configurable low-stock alerts and category breakdown', () => {
  resetStore();
  const { rummage } = rummageEcto(getAllProducts(), formatRummageParams({}), { lowStockThreshold: 10 });
  assert.equal(rummage.summary.low_stock_threshold, 10);
  assert.ok(rummage.summary.low_stock_count >= 3);
  assert.ok(rummage.summary.out_of_stock_count >= 1);
  assert.ok(rummage.summary.category_breakdown.length >= 5);
  const sumCounts = rummage.summary.category_breakdown.reduce((acc, c) => acc + c.count, 0);
  assert.equal(sumCounts, rummage.summary.count);
});

test('Models support duplicateProduct, bulkUpdateStatus, and undoLastAction stack', () => {
  resetStore();
  const initialCount = getAllProducts().length;
  assert.equal(getUndoCount(), 0);

  const dup = duplicateProduct(1);
  assert.match(dup.name, /\(Copy\)$/);
  assert.equal(getAllProducts().length, initialCount + 1);
  assert.equal(getUndoCount(), 1);
  assert.match(getLastUndoLabel() || '', /Duplicate/);

  const updated = bulkUpdateStatus([1, 2], 'archived');
  assert.equal(updated.length, 2);
  assert.ok(updated.every((p) => p.status === 'archived'));
  assert.equal(getUndoCount(), 2);

  // Undo bulk status update
  const undoStatus = undoLastAction();
  assert.equal(undoStatus.undone, true);
  assert.equal(getProductById(1)?.status, 'active');

  // Undo duplicate
  const undoDup = undoLastAction();
  assert.equal(undoDup.undone, true);
  assert.equal(getAllProducts().length, initialCount);
  assert.equal(getUndoCount(), 0);

  // Reset with undo restores deleted item when undone
  deleteProduct(1);
  assert.equal(getAllProducts().length, initialCount - 1);
  resetStoreWithUndo();
  assert.equal(getAllProducts().length, initialCount);
  const undoReset = undoLastAction();
  assert.equal(undoReset.undone, true);
  assert.equal(getAllProducts().length, initialCount - 1);

  resetStore();
});
