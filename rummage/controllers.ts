import type { Request, Response, NextFunction } from 'express';

export type RummageHookName = 'search' | 'sort' | 'paginate';

export interface SearchFieldInput {
  search_term?: string;
  search_type?: string;
  assoc?: string | string[];
}

export interface SearchRule {
  field: string;
  search_type: string;
  search_term: string;
  assoc: string[];
}

export interface SearchParams {
  [field: string]: {
    search_term?: string;
    search_type?: string;
    assoc: string[];
  };
}

export interface SortCriterion {
  name?: string;
  field?: string;
  order?: 'asc' | 'desc' | string;
  assoc?: string[] | string;
  ci?: boolean | string;
}

export interface SortParams extends SortCriterion {
  fields?: SortCriterion[];
}

export interface PaginateParams {
  page?: number | string;
  per_page?: number | string;
}

export interface FormattedRummageParams {
  search: SearchParams;
  rules: SearchRule[];
  logic: 'and' | 'or';
  sort: SortParams;
  paginate: PaginateParams;
}

export interface RummageRequest extends Request {
  rummageParams?: FormattedRummageParams;
}

const ALLOWED_SEARCH_FIELDS = new Set([
  'id',
  'sku',
  'name',
  'price',
  'stock',
  'status',
  'category_name',
  'category_id',
  'field',
]);
const ALLOWED_SEARCH_TYPES = new Set(['ilike', 'like', 'eq', 'gt', 'gteq', 'lt', 'lteq']);
const ALLOWED_SORT_FIELDS = new Set([
  'id',
  'sku',
  'name',
  'price',
  'stock',
  'status',
  'category_name',
  'category_id',
  'inserted_at',
  'updated_at',
]);
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function normalizeAssoc(assoc: unknown): string[] {
  if (assoc === undefined || assoc === null || assoc === '') {
    return [];
  }
  if (typeof assoc === 'string') {
    return assoc
      .split(' -> ')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !UNSAFE_KEYS.has(s));
  }
  if (Array.isArray(assoc)) {
    return assoc
      .filter((item): item is string => typeof item === 'string')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !UNSAFE_KEYS.has(s));
  }
  return [];
}

export function normalizeSearchRules(rawRules: unknown): SearchRule[] {
  if (!rawRules) return [];
  const items: unknown[] = Array.isArray(rawRules)
    ? rawRules
    : typeof rawRules === 'object'
      ? Object.entries(rawRules as Record<string, unknown>)
          .sort(([a], [b]) => Number(a) - Number(b))
          .map(([, val]) => val)
      : typeof rawRules === 'string'
        ? (() => {
            const parsed = safeJsonParse(rawRules);
            return Array.isArray(parsed) ? parsed : [];
          })()
        : [];

  const result: SearchRule[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const obj = raw as Record<string, unknown>;
    const field = typeof obj.field === 'string' ? obj.field.trim() : '';
    if (!field || UNSAFE_KEYS.has(field) || !ALLOWED_SEARCH_FIELDS.has(field)) continue;

    const searchType =
      typeof obj.search_type === 'string' && ALLOWED_SEARCH_TYPES.has(obj.search_type)
        ? obj.search_type
        : 'ilike';

    const searchTerm = obj.search_term !== undefined && obj.search_term !== null
      ? String(obj.search_term)
      : '';

    const assoc = field === 'category_name'
      ? ['category']
      : normalizeAssoc(obj.assoc);

    result.push({
      field,
      search_type: searchType,
      search_term: searchTerm,
      assoc,
    });
  }

  return result;
}

export function normalizeSortCriterion(raw: unknown): SortCriterion | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const input = raw as SortCriterion;
  const rawName = typeof input.name === 'string' ? input.name : typeof input.field === 'string' ? input.field : '';
  const name = rawName.trim();
  const order = input.order === 'desc' ? 'desc' : input.order === 'asc' ? 'asc' : '';

  if (!name || !order || UNSAFE_KEYS.has(name) || !ALLOWED_SORT_FIELDS.has(name)) {
    return null;
  }

  const assoc = normalizeAssoc(input.assoc);
  const ci = input.ci === true || input.ci === 'true' || input.ci === '1';

  const criterion: SortCriterion = { name, order };
  if (assoc.length > 0) criterion.assoc = assoc;
  if (ci) criterion.ci = true;
  return criterion;
}

export function extractSortCriteria(sortParams: SortParams | undefined | null): SortCriterion[] {
  if (!sortParams || typeof sortParams !== 'object') {
    return [];
  }

  const result: SortCriterion[] = [];
  const seen = new Set<string>();

  const pushUnique = (raw: unknown): void => {
    const normalized = normalizeSortCriterion(raw);
    if (!normalized) return;
    const key = `${(normalized.assoc as string[] | undefined)?.join('.') ?? ''}:${normalized.name}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push(normalized);
  };

  if (Array.isArray(sortParams.fields)) {
    for (const item of sortParams.fields) {
      pushUnique(item);
    }
  } else if (sortParams.fields && typeof sortParams.fields === 'object') {
    const entries = Object.entries(sortParams.fields as Record<string, unknown>).sort(
      ([a], [b]) => Number(a) - Number(b),
    );
    for (const [, item] of entries) {
      pushUnique(item);
    }
  }

  if (result.length === 0) {
    pushUnique(sortParams);
  }

  return result;
}

export class PaginateController {
  static rummage(rummage: Record<string, unknown>): PaginateParams {
    const paginateParams = rummage?.paginate;
    if (paginateParams === '' || paginateParams === null || paginateParams === undefined) {
      return {};
    }
    if (typeof paginateParams === 'string') {
      return safeJsonParse(paginateParams) as PaginateParams;
    }
    return paginateParams as PaginateParams;
  }
}

export class SortController {
  static rummage(rummage: Record<string, unknown>): SortParams {
    const sortParams = rummage?.sort;
    if (sortParams === '' || sortParams === null || sortParams === undefined) {
      return {};
    }
    if (typeof sortParams === 'string') {
      return safeJsonParse(sortParams) as SortParams;
    }
    return sortParams as SortParams;
  }
}

export class SearchController {
  static rummage(rummage: Record<string, unknown>): SearchParams {
    const searchParams = rummage?.search;
    if (
      searchParams === null ||
      searchParams === undefined ||
      searchParams === '' ||
      typeof searchParams !== 'object' ||
      Object.keys(searchParams).length === 0
    ) {
      return {};
    }

    const result: SearchParams = {};
    for (const [field, rawParams] of Object.entries(searchParams as Record<string, unknown>)) {
      if (
        UNSAFE_KEYS.has(field) ||
        !ALLOWED_SEARCH_FIELDS.has(field) ||
        rawParams === '' ||
        rawParams === null ||
        rawParams === undefined ||
        typeof rawParams !== 'object'
      ) {
        continue;
      }
      const params = rawParams as SearchFieldInput;
      const assoc = normalizeAssoc(params.assoc);
      const searchType =
        typeof params.search_type === 'string' && ALLOWED_SEARCH_TYPES.has(params.search_type)
          ? params.search_type
          : undefined;

      const entry: SearchParams[string] = { assoc };
      if (params.search_term !== undefined && params.search_term !== null) {
        entry.search_term = String(params.search_term);
      }
      if (searchType) {
        entry.search_type = searchType;
      }

      result[field] = entry;
    }

    return result;
  }
}

export function formatRummageParams(
  rawRummage: Record<string, unknown> | undefined | null,
  hooks: RummageHookName[] = ['search', 'sort', 'paginate'],
): FormattedRummageParams {
  const result: FormattedRummageParams = {
    search: {},
    rules: [],
    logic: 'and',
    sort: {},
    paginate: {},
  };

  if (!rawRummage || typeof rawRummage !== 'object') {
    return result;
  }

  if (hooks.includes('search')) {
    result.search = SearchController.rummage(rawRummage);
    result.rules = normalizeSearchRules(rawRummage.rules);
    result.logic = rawRummage.logic === 'or' ? 'or' : 'and';
  }
  if (hooks.includes('sort')) {
    result.sort = SortController.rummage(rawRummage);
  }
  if (hooks.includes('paginate')) {
    result.paginate = PaginateController.rummage(rawRummage);
  }

  return result;
}

export function rummagePlug(hooks: RummageHookName[] = ['search', 'sort', 'paginate']) {
  return (req: RummageRequest, _res: Response, next: NextFunction): void => {
    const rawRummage = req.query?.rummage as Record<string, unknown> | undefined;
    req.rummageParams = formatRummageParams(rawRummage, hooks);
    next();
  };
}
