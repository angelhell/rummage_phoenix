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
import { getAllProducts } from '../rummage/models.js';
import {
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

test('PaginateController.rummage mirrors Elixir doctests', () => {
  assert.deepEqual(PaginateController.rummage({}), {});
  assert.deepEqual(PaginateController.rummage({ pizza: 'eat' }), {});
  assert.deepEqual(PaginateController.rummage({ paginate: '' }), {});
  assert.equal(PaginateController.rummage({ paginate: '1' }), 1 as unknown);
  assert.deepEqual(PaginateController.rummage({ paginate: { h: 'i' } }), { h: 'i' } as unknown);
});

test('SortController.rummage mirrors Elixir doctests', () => {
  assert.deepEqual(SortController.rummage({}), {});
  assert.deepEqual(SortController.rummage({ pizza: 'eat' }), {});
  assert.deepEqual(SortController.rummage({ sort: '' }), {});
  assert.equal(SortController.rummage({ sort: '1' }), 1 as unknown);
  assert.deepEqual(SortController.rummage({ sort: { h: 'i' } }), { h: 'i' } as unknown);
});

test('SearchController.rummage mirrors Elixir doctests', () => {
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

test('rummageEcto performs combined search, association filter, sort, and pagination', () => {
  const all = getAllProducts();
  const formatted = formatRummageParams({
    search: {
      category_name: { assoc: 'category', search_type: 'ilike', search_term: 'books' },
    },
    sort: { name: 'price', order: 'asc' },
    paginate: { per_page: '2', page: '1' },
  });

  const { results, rummage } = rummageEcto(all, formatted);
  assert.equal(results.length, 2);
  assert.equal(rummage.paginate.total_count, 4);
  assert.equal(rummage.paginate.max_page, 2);
  assert.ok(results[0].price <= results[1].price);
  assert.equal(results[0].category?.category_name, 'Books');
});

test('View helpers generate expected Bootstrap HTML markup', () => {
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
