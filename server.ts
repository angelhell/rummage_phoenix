import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rummagePlug, type RummageRequest } from './rummage/controllers.js';
import { parseCsvProducts, productsToCsv } from './rummage/csv.js';
import { rummageEcto } from './rummage/ecto.js';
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
  resetStoreWithUndo,
  undoLastAction,
  updateCategory,
  updateProduct,
  type ProductInput,
} from './rummage/models.js';
import {
  buildIndexUrl,
  buildRummageQueryString,
  generateElixirSnippet,
  paginationLink,
  paginationWithAllLink,
  searchForm,
  sortLink,
} from './rummage/views.js';

const __filename = fileURLToPath(import.meta.url);

export const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

app.set('query parser', 'extended');
app.set('view engine', 'ejs');
app.set('views', path.join(process.cwd(), 'views'));

app.use(express.json({ limit: '512kb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(process.cwd(), 'public')));

function serializeForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function parseNumericId(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ModelError('Invalid ID.', 400);
  }
  return id;
}

function parseIdArray(raw: unknown): number[] {
  if (!Array.isArray(raw)) {
    throw new ModelError('Expected an array of product IDs.', 400);
  }
  const ids = raw.map((item) => Number(item)).filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length === 0) {
    throw new ModelError('Please select at least one product.', 400);
  }
  return ids;
}

function parseLowStockThreshold(raw: unknown): number {
  if (raw === undefined || raw === null || raw === '') return 5;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return 5;
  return Math.min(Math.floor(parsed), 1000);
}

function undoMeta() {
  return {
    undo_available: getUndoCount(),
    undo_label: getLastUndoLabel(),
  };
}

function handleApiError(err: unknown, res: Response): void {
  if (err instanceof ModelError) {
    res.status(err.status).json({
      error: err.message,
      ...(err.field ? { field: err.field } : {}),
    });
    return;
  }
  console.error('[Server Error]', err);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
}

function renderProductsIndex(req: RummageRequest, res: Response): void {
  const rummageParams = req.rummageParams!;
  const lowStockThreshold = parseLowStockThreshold(req.query.low_stock_threshold);
  const { results, rummage } = rummageEcto(getAllProducts(), rummageParams, { lowStockThreshold });
  const categories = getAllCategoriesWithCounts();
  const queryString = buildRummageQueryString({ rummage: rummage.params });
  const elixirSnippet = generateElixirSnippet(rummage, 'modern');

  res.render('products/index', {
    products: results,
    categories,
    rummage,
    queryString,
    elixirSnippet,
    basePath: '/products',
    initialStateJson: serializeForScript({
      products: results,
      categories,
      rummage,
      queryString,
      elixirSnippet,
      ...undoMeta(),
    }),
    helpers: {
      buildIndexUrl,
      paginationLink,
      paginationWithAllLink,
      sortLink,
      searchForm,
    },
  });
}

app.get('/', rummagePlug(), renderProductsIndex);
app.get('/products', rummagePlug(), renderProductsIndex);

// Read & Rummage API
app.get('/api/products', rummagePlug(), (req: RummageRequest, res: Response) => {
  const rummageParams = req.rummageParams!;
  const themeAdapter = typeof req.query.adapter === 'string' ? req.query.adapter : 'modern';
  const lowStockThreshold = parseLowStockThreshold(req.query.low_stock_threshold);
  const { results, rummage } = rummageEcto(getAllProducts(), rummageParams, { lowStockThreshold });
  const queryString = buildRummageQueryString({ rummage: rummage.params });
  const elixirSnippet = generateElixirSnippet(rummage, themeAdapter);

  res.json({
    data: results,
    rummage,
    summary: rummage.summary,
    queryString,
    apiUrl: queryString ? `/api/products?${queryString}` : '/api/products',
    pageUrl: queryString ? `/products?${queryString}` : '/products',
    elixirSnippet,
    ...undoMeta(),
  });
});

// Export filtered & sorted results (ignores pagination)
app.get('/api/products/export', rummagePlug(), (req: RummageRequest, res: Response) => {
  const format = req.query.format === 'csv' ? 'csv' : 'json';
  const { filtered, rummage } = rummageEcto(getAllProducts(), req.rummageParams!);

  if (format === 'csv') {
    const csv = productsToCsv(filtered);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="rummage-products.csv"');
    res.send(csv);
    return;
  }

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="rummage-products.json"');
  res.send(
    JSON.stringify(
      {
        exported_at: new Date().toISOString(),
        count: filtered.length,
        rummage: rummage.params,
        data: filtered,
      },
      null,
      2,
    ),
  );
});

// Batch import (JSON array or CSV string)
app.post('/api/products/import', (req: Request, res: Response) => {
  try {
    let items: ProductInput[] = [];
    if (Array.isArray(req.body?.items)) {
      items = req.body.items as ProductInput[];
    } else if (req.body?.format === 'csv' && typeof req.body?.content === 'string') {
      items = parseCsvProducts(req.body.content);
    } else if (req.body?.format === 'json' && typeof req.body?.content === 'string') {
      let parsed: unknown;
      try {
        parsed = JSON.parse(req.body.content);
      } catch {
        throw new ModelError('Invalid JSON format. Expected an array of products.', 400);
      }
      if (Array.isArray(parsed)) {
        items = parsed as ProductInput[];
      } else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { data?: unknown }).data)) {
        items = (parsed as { data: ProductInput[] }).data;
      } else {
        throw new ModelError('JSON must be an array of product objects or an object with a "data" array.', 400);
      }
    } else {
      throw new ModelError('Provide CSV or JSON content to import.', 400);
    }

    const result = importProducts(items);
    res.status(result.created.length > 0 ? 201 : 400).json({
      created_count: result.created.length,
      error_count: result.errors.length,
      created: result.created,
      errors: result.errors,
      ...undoMeta(),
    });
  } catch (err) {
    handleApiError(err, res);
  }
});

// Bulk actions
app.post('/api/products/bulk-delete', (req: Request, res: Response) => {
  try {
    const ids = parseIdArray(req.body?.ids);
    const removed = bulkDeleteProducts(ids);
    res.json({ deleted_count: removed.length, data: removed, ...undoMeta() });
  } catch (err) {
    handleApiError(err, res);
  }
});

app.post('/api/products/bulk-reassign', (req: Request, res: Response) => {
  try {
    const ids = parseIdArray(req.body?.ids);
    const categoryId = Number(req.body?.category_id);
    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      throw new ModelError('Please select a valid target category.', 400, 'category_id');
    }
    const updated = bulkReassignCategory(ids, categoryId);
    res.json({ updated_count: updated.length, data: updated, ...undoMeta() });
  } catch (err) {
    handleApiError(err, res);
  }
});

app.post('/api/products/bulk-status', (req: Request, res: Response) => {
  try {
    const ids = parseIdArray(req.body?.ids);
    const updated = bulkUpdateStatus(ids, req.body?.status);
    res.json({ updated_count: updated.length, data: updated, ...undoMeta() });
  } catch (err) {
    handleApiError(err, res);
  }
});

app.post('/api/products/:id/duplicate', (req: Request, res: Response) => {
  try {
    const id = parseNumericId(String(req.params.id));
    const created = duplicateProduct(id);
    res.status(201).json({ data: created, ...undoMeta() });
  } catch (err) {
    handleApiError(err, res);
  }
});

app.get('/api/products/:id', (req: Request, res: Response) => {
  try {
    const id = parseNumericId(String(req.params.id));
    const product = getProductById(id);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    res.json({ data: product });
  } catch (err) {
    handleApiError(err, res);
  }
});

app.post('/api/products', (req: Request, res: Response) => {
  try {
    const created = createProduct({
      sku: req.body?.sku,
      name: req.body?.name,
      price: req.body?.price,
      stock: req.body?.stock,
      status: req.body?.status,
      category_id: req.body?.category_id,
    });
    res.status(201).json({ data: created, ...undoMeta() });
  } catch (err) {
    handleApiError(err, res);
  }
});

function handleUpdateProduct(req: Request, res: Response): void {
  try {
    const id = parseNumericId(String(req.params.id));
    const updated = updateProduct(id, {
      sku: req.body?.sku,
      name: req.body?.name,
      price: req.body?.price,
      stock: req.body?.stock,
      status: req.body?.status,
      category_id: req.body?.category_id,
    });
    res.json({ data: updated, ...undoMeta() });
  } catch (err) {
    handleApiError(err, res);
  }
}

app.put('/api/products/:id', handleUpdateProduct);
app.patch('/api/products/:id', handleUpdateProduct);

app.delete('/api/products/:id', (req: Request, res: Response) => {
  try {
    const id = parseNumericId(String(req.params.id));
    const removed = deleteProduct(id);
    res.json({ data: removed, ...undoMeta() });
  } catch (err) {
    handleApiError(err, res);
  }
});

// Categories CRUD API
app.get('/api/categories', (_req: Request, res: Response) => {
  res.json({ data: getAllCategoriesWithCounts(), ...undoMeta() });
});

app.post('/api/categories', (req: Request, res: Response) => {
  try {
    const created = createCategory({ category_name: req.body?.category_name });
    res.status(201).json({ data: { ...created, product_count: 0 }, ...undoMeta() });
  } catch (err) {
    handleApiError(err, res);
  }
});

app.put('/api/categories/:id', (req: Request, res: Response) => {
  try {
    const id = parseNumericId(String(req.params.id));
    const updated = updateCategory(id, { category_name: req.body?.category_name });
    const withCount = getAllCategoriesWithCounts().find((c) => c.id === updated.id) ?? {
      ...updated,
      product_count: 0,
    };
    res.json({ data: withCount, ...undoMeta() });
  } catch (err) {
    handleApiError(err, res);
  }
});

app.delete('/api/categories/:id', (req: Request, res: Response) => {
  try {
    const id = parseNumericId(String(req.params.id));
    const removed = deleteCategory(id);
    res.json({ data: removed, ...undoMeta() });
  } catch (err) {
    handleApiError(err, res);
  }
});

// Undo & Demo Reset
app.post('/api/undo', (_req: Request, res: Response) => {
  const result = undoLastAction();
  if (!result.undone) {
    res.status(400).json({ error: 'Nothing to undo.' });
    return;
  }
  res.json({
    undone: true,
    label: result.label,
    undo_available: result.remaining,
    undo_label: getLastUndoLabel(),
  });
});

app.post('/api/reset', (_req: Request, res: Response) => {
  resetStoreWithUndo();
  res.json({
    ok: true,
    categories: getAllCategoriesWithCounts(),
    total_products: getAllProducts().length,
    ...undoMeta(),
  });
});

app.get('/api/rummage/params', rummagePlug(), (req: RummageRequest, res: Response) => {
  res.json({
    rummage: req.rummageParams,
  });
});

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use((err: Error & { status?: number }, req: Request, res: Response, _next: NextFunction) => {
  if (req.path.startsWith('/api')) {
    const status = typeof err.status === 'number' && err.status >= 400 && err.status < 500 ? err.status : 500;
    res.status(status).json({ error: status === 400 ? 'Invalid request payload.' : 'Internal server error.' });
    return;
  }
  res.status(500).send('Something went wrong.');
});

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  app.listen(PORT, HOST, () => {
    console.log(`Rummage.Phoenix server listening on http://${HOST}:${PORT}`);
  });
}
