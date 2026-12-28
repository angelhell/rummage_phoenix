import { rummageConfig } from './config.js';
import {
  extractSortCriteria,
  type FormattedRummageParams,
  type SearchParams,
  type SearchRule,
  type SortParams,
} from './controllers.js';

export interface RummagePaginateState {
  page: number;
  per_page: number;
  max_page: number;
  total_count: number;
}

export interface NormalizedSortField {
  name: string;
  order: 'asc' | 'desc';
  assoc: string[];
  ci: boolean;
}

export interface RummageSortState {
  name: string;
  order: 'asc' | 'desc' | '';
  assoc?: string[];
  ci?: boolean;
  fields: NormalizedSortField[];
}

export interface RummageSummary {
  count: number;
  avg_price: number;
  min_price: number;
  max_price: number;
  total_stock: number;
  active_count: number;
}

export interface RummageState {
  params: FormattedRummageParams;
  search: SearchParams;
  rules: SearchRule[];
  logic: 'and' | 'or';
  sort: RummageSortState;
  paginate: RummagePaginateState;
  summary: RummageSummary;
}

export interface RummageResult<T> {
  results: T[];
  filtered: T[];
  rummage: RummageState;
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function getNestedValue(record: unknown, assoc: string[], field: string): unknown {
  if (UNSAFE_KEYS.has(field)) {
    return undefined;
  }
  let current: unknown = record;
  for (const key of assoc) {
    if (UNSAFE_KEYS.has(key)) {
      return undefined;
    }
    if (current && typeof current === 'object' && Object.hasOwn(current, key)) {
      current = (current as Record<string, unknown>)[key];
    } else {
      return undefined;
    }
  }
  if (current && typeof current === 'object' && Object.hasOwn(current, field)) {
    return (current as Record<string, unknown>)[field];
  }
  return undefined;
}

function matchesSearch(value: unknown, searchTerm: string, searchType: string): boolean {
  if (value === null || value === undefined) {
    return false;
  }

  const strVal = String(value);
  const strTerm = String(searchTerm);

  switch (searchType) {
    case 'ilike':
      return strVal.toLowerCase().includes(strTerm.toLowerCase());
    case 'like':
      return strVal.includes(strTerm);
    case 'eq': {
      if (typeof value === 'number') {
        const numTerm = Number(strTerm);
        return Number.isFinite(numTerm) && value === numTerm;
      }
      return strVal.toLowerCase() === strTerm.toLowerCase();
    }
    case 'gt': {
      const numVal = Number(value);
      const numTerm = Number(strTerm);
      return Number.isFinite(numVal) && Number.isFinite(numTerm) && numVal > numTerm;
    }
    case 'gteq': {
      const numVal = Number(value);
      const numTerm = Number(strTerm);
      return Number.isFinite(numVal) && Number.isFinite(numTerm) && numVal >= numTerm;
    }
    case 'lt': {
      const numVal = Number(value);
      const numTerm = Number(strTerm);
      return Number.isFinite(numVal) && Number.isFinite(numTerm) && numVal < numTerm;
    }
    case 'lteq': {
      const numVal = Number(value);
      const numTerm = Number(strTerm);
      return Number.isFinite(numVal) && Number.isFinite(numTerm) && numVal <= numTerm;
    }
    default:
      return strVal.toLowerCase().includes(strTerm.toLowerCase());
  }
}

export function applySearch<T>(
  items: T[],
  searchParams: SearchParams,
  rules: SearchRule[] = [],
  logic: 'and' | 'or' = 'and',
): T[] {
  const fieldEntries = Object.entries(searchParams).filter(
    ([, criteria]) => criteria.search_term !== undefined && String(criteria.search_term).trim() !== '',
  );
  const activeRules = rules.filter(
    (rule) => rule.search_term !== undefined && String(rule.search_term).trim() !== '',
  );

  if (fieldEntries.length === 0 && activeRules.length === 0) {
    return items;
  }

  return items.filter((item) => {
    const fieldMatches = fieldEntries.every(([field, criteria]) => {
      const searchType = criteria.search_type || 'like';
      const assoc = Array.isArray(criteria.assoc) ? criteria.assoc : [];
      const value = getNestedValue(item, assoc, field);
      return matchesSearch(value, String(criteria.search_term).trim(), searchType);
    });

    if (!fieldMatches) return false;

    if (activeRules.length === 0) return true;

    const evalRule = (rule: SearchRule): boolean => {
      const value = getNestedValue(item, rule.assoc, rule.field);
      return matchesSearch(value, String(rule.search_term).trim(), rule.search_type);
    };

    return logic === 'or' ? activeRules.some(evalRule) : activeRules.every(evalRule);
  });
}

function compareValues(valA: unknown, valB: unknown, ci: boolean): number {
  if (typeof valA === 'number' && typeof valB === 'number') {
    return valA - valB;
  }
  const strA = valA === null || valA === undefined ? '' : String(valA);
  const strB = valB === null || valB === undefined ? '' : String(valB);
  return ci
    ? strA.toLowerCase().localeCompare(strB.toLowerCase())
    : strA.localeCompare(strB);
}

export function applySort<T>(items: T[], sortParams: SortParams): { sorted: T[]; state: RummageSortState } {
  const rawCriteria = extractSortCriteria(sortParams);
  const fields: NormalizedSortField[] = rawCriteria.map((criterion) => ({
    name: criterion.name!,
    order: criterion.order === 'desc' ? 'desc' : 'asc',
    assoc: Array.isArray(criterion.assoc) ? criterion.assoc : [],
    ci: Boolean(criterion.ci),
  }));

  if (fields.length === 0) {
    return {
      sorted: [...items],
      state: { name: '', order: '', assoc: [], ci: false, fields: [] },
    };
  }

  const sorted = [...items].sort((a, b) => {
    for (const sortField of fields) {
      const valA = getNestedValue(a, sortField.assoc, sortField.name);
      const valB = getNestedValue(b, sortField.assoc, sortField.name);
      const comparison = compareValues(valA, valB, sortField.ci);
      if (comparison !== 0) {
        return sortField.order === 'desc' ? -comparison : comparison;
      }
    }
    return 0;
  });

  const primary = fields[0];
  return {
    sorted,
    state: {
      name: primary.name,
      order: primary.order,
      assoc: primary.assoc,
      ci: primary.ci,
      fields,
    },
  };
}

export function applyPaginate<T>(
  items: T[],
  paginateParams: FormattedRummageParams['paginate'],
  defaultPerPage: number = rummageConfig.defaultPerPage,
): { paged: T[]; state: RummagePaginateState } {
  const totalCount = items.length;
  const rawPerPage = Number(paginateParams.per_page);
  const perPage =
    !Number.isNaN(rawPerPage) && (rawPerPage === -1 || rawPerPage > 0)
      ? Math.min(rawPerPage === -1 ? -1 : Math.floor(rawPerPage), 100)
      : defaultPerPage;

  if (perPage === -1) {
    return {
      paged: items,
      state: {
        page: 1,
        per_page: -1,
        max_page: 1,
        total_count: totalCount,
      },
    };
  }

  const maxPage = Math.max(1, Math.ceil(totalCount / perPage));
  const rawPage = Number(paginateParams.page);
  const page = !Number.isNaN(rawPage) && rawPage >= 1 ? Math.min(Math.floor(rawPage), maxPage) : 1;

  const start = (page - 1) * perPage;
  const paged = items.slice(start, start + perPage);

  return {
    paged,
    state: {
      page,
      per_page: perPage,
      max_page: maxPage,
      total_count: totalCount,
    },
  };
}

function computeSummary<T>(items: T[]): RummageSummary {
  if (items.length === 0) {
    return {
      count: 0,
      avg_price: 0,
      min_price: 0,
      max_price: 0,
      total_stock: 0,
      active_count: 0,
    };
  }

  let sumPrice = 0;
  let minPrice = Number.POSITIVE_INFINITY;
  let maxPrice = Number.NEGATIVE_INFINITY;
  let hasPrice = false;
  let totalStock = 0;
  let activeCount = 0;

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.price === 'number' && Number.isFinite(rec.price)) {
      hasPrice = true;
      sumPrice += rec.price;
      if (rec.price < minPrice) minPrice = rec.price;
      if (rec.price > maxPrice) maxPrice = rec.price;
    }
    if (typeof rec.stock === 'number' && Number.isFinite(rec.stock)) {
      totalStock += rec.stock;
    }
    if (rec.status === 'active') {
      activeCount += 1;
    }
  }

  return {
    count: items.length,
    avg_price: hasPrice ? Math.round((sumPrice / items.length) * 100) / 100 : 0,
    min_price: hasPrice ? Math.round(minPrice * 100) / 100 : 0,
    max_price: hasPrice ? Math.round(maxPrice * 100) / 100 : 0,
    total_stock: totalStock,
    active_count: activeCount,
  };
}

function buildNormalizedSearch(searchParams: SearchParams): SearchParams {
  const active: SearchParams = {};
  for (const [field, criteria] of Object.entries(searchParams)) {
    if (criteria.search_term !== undefined && String(criteria.search_term).trim() !== '') {
      active[field] = {
        search_term: String(criteria.search_term).trim(),
        search_type: criteria.search_type || 'like',
        assoc: criteria.assoc,
      };
    }
  }
  return active;
}

export function rummageEcto<T>(
  items: T[],
  rummageParams: FormattedRummageParams,
  options: { defaultPerPage?: number } = {},
): RummageResult<T> {
  const activeRules = (rummageParams.rules || []).filter(
    (rule) => rule.search_term !== undefined && String(rule.search_term).trim() !== '',
  );
  const logic = rummageParams.logic === 'or' ? 'or' : 'and';

  const searched = applySearch(items, rummageParams.search, activeRules, logic);
  const summary = computeSummary(searched);
  const { sorted, state: sortState } = applySort(searched, rummageParams.sort);
  const { paged, state: paginateState } = applyPaginate(
    sorted,
    rummageParams.paginate,
    options.defaultPerPage ?? rummageConfig.defaultPerPage,
  );

  const normalizedSort: SortParams =
    sortState.fields.length === 0
      ? {}
      : sortState.fields.length === 1
        ? {
            name: sortState.fields[0].name,
            order: sortState.fields[0].order,
            ...(sortState.fields[0].assoc.length > 0 ? { assoc: sortState.fields[0].assoc } : {}),
            ...(sortState.fields[0].ci ? { ci: true } : {}),
          }
        : {
            fields: sortState.fields.map((f) => ({
              name: f.name,
              order: f.order,
              ...(f.assoc.length > 0 ? { assoc: f.assoc } : {}),
              ...(f.ci ? { ci: true } : {}),
            })),
          };

  const normalizedSearch = buildNormalizedSearch(rummageParams.search);

  const normalizedParams: FormattedRummageParams = {
    search: normalizedSearch,
    rules: activeRules,
    logic,
    sort: normalizedSort,
    paginate:
      rummageParams.paginate && Object.keys(rummageParams.paginate).length > 0
        ? { page: paginateState.page, per_page: paginateState.per_page }
        : {},
  };

  return {
    results: paged,
    filtered: sorted,
    rummage: {
      params: normalizedParams,
      search: normalizedSearch,
      rules: activeRules,
      logic,
      sort: sortState,
      paginate: paginateState,
      summary,
    },
  };
}
