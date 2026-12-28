import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rummagePlug, type RummageRequest } from './rummage/controllers.js';
import { rummageEcto } from './rummage/ecto.js';
import {
  ModelError,
  createCategory,
  createProduct,
  deleteCategory,
  deleteProduct,
  getAllCategoriesWithCounts,
  getAllProducts,
  getProductById,
  resetStore,
  updateCategory,
  updateProduct,
} from './rummage/models.js';
import {
  buildIndexUrl,
  buildRummageQueryString,
  paginationLink,
  paginationWithAllLink,
  searchForm,
  sortLink,
} from './rummage/views.js';

const __filename = fileURLToPath(import.meta.url);

export const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

// Express 5 defaults query parser to 'simple'; 'extended' parses nested bracket params
// like rummage[search][name][search_term] and rummage[sort][fields][0][name]
app.set('query parser', 'extended');
app.set('view engine', 'ejs');
app.set('views', path.join(process.cwd(), 'views'));

app.use(express.json({ limit: '100kb' }));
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
  const { results, rummage } = rummageEcto(getAllProducts(), rummageParams);
  const categories = getAllCategoriesWithCounts();
  const queryString = buildRummageQueryString({ rummage: rummage.params });

  res.render('products/index', {
    products: results,
    categories,
    rummage,
    queryString,
    basePath: '/products',
    initialStateJson: serializeForScript({
      products: results,
      categories,
      rummage,
      queryString,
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
  const { results, rummage } = rummageEcto(getAllProducts(), rummageParams);
  const queryString = buildRummageQueryString({ rummage: rummage.params });
  res.json({
    data: results,
    rummage,
    queryString,
    apiUrl: queryString ? `/api/products?${queryString}` : '/api/products',
    pageUrl: queryString ? `/products?${queryString}` : '/products',
  });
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
      name: req.body?.name,
      price: req.body?.price,
      category_id: req.body?.category_id,
    });
    res.status(201).json({ data: created });
  } catch (err) {
    handleApiError(err, res);
  }
});

app.put('/api/products/:id', (req: Request, res: Response) => {
  try {
    const id = parseNumericId(String(req.params.id));
    const updated = updateProduct(id, {
      name: req.body?.name,
      price: req.body?.price,
      category_id: req.body?.category_id,
    });
    res.json({ data: updated });
  } catch (err) {
    handleApiError(err, res);
  }
});

app.delete('/api/products/:id', (req: Request, res: Response) => {
  try {
    const id = parseNumericId(String(req.params.id));
    const removed = deleteProduct(id);
    res.json({ data: removed });
  } catch (err) {
    handleApiError(err, res);
  }
});

// Categories CRUD API
app.get('/api/categories', (_req: Request, res: Response) => {
  res.json({ data: getAllCategoriesWithCounts() });
});

app.post('/api/categories', (req: Request, res: Response) => {
  try {
    const created = createCategory({ category_name: req.body?.category_name });
    res.status(201).json({ data: { ...created, product_count: 0 } });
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
    res.json({ data: withCount });
  } catch (err) {
    handleApiError(err, res);
  }
});

app.delete('/api/categories/:id', (req: Request, res: Response) => {
  try {
    const id = parseNumericId(String(req.params.id));
    const removed = deleteCategory(id);
    res.json({ data: removed });
  } catch (err) {
    handleApiError(err, res);
  }
});

app.post('/api/reset', (_req: Request, res: Response) => {
  resetStore();
  res.json({
    ok: true,
    categories: getAllCategoriesWithCounts(),
    total_products: getAllProducts().length,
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

// JSON 404 for unknown API routes
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Malformed JSON body / generic error handler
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
