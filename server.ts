import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Response } from 'express';
import { rummagePlug, type RummageRequest } from './rummage/controllers.js';
import { rummageEcto } from './rummage/ecto.js';
import { getAllCategories, getAllProducts } from './rummage/models.js';
import {
  buildIndexUrl,
  paginationLink,
  paginationWithAllLink,
  searchForm,
  sortLink,
} from './rummage/views.js';

const __filename = fileURLToPath(import.meta.url);

export const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

// Express 5 defaults query parser to 'simple'; 'extended' parses nested bracket params like rummage[search][name][search_term]
app.set('query parser', 'extended');
app.set('view engine', 'ejs');
app.set('views', path.join(process.cwd(), 'views'));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

function renderProductsIndex(req: RummageRequest, res: Response): void {
  const rummageParams = req.rummageParams!;
  const { results, rummage } = rummageEcto(getAllProducts(), rummageParams);

  res.render('products/index', {
    products: results,
    rummage,
    basePath: '/products',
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

app.get('/api/products', rummagePlug(), (req: RummageRequest, res: Response) => {
  const rummageParams = req.rummageParams!;
  const { results, rummage } = rummageEcto(getAllProducts(), rummageParams);
  res.json({
    data: results,
    rummage,
  });
});

app.get('/api/categories', (_req, res: Response) => {
  res.json({
    data: getAllCategories(),
  });
});

app.get('/api/rummage/params', rummagePlug(), (req: RummageRequest, res: Response) => {
  res.json({
    rummage: req.rummageParams,
  });
});

app.get('/health', (_req, res: Response) => {
  res.json({ status: 'ok' });
});

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  app.listen(PORT, HOST, () => {
    console.log(`Rummage.Phoenix server listening on http://${HOST}:${PORT}`);
  });
}
