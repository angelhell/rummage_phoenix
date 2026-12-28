import { rummageConfig } from './config.js';
import {
  extractSortCriteria,
  type FormattedRummageParams,
  type SearchParams,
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

export interface RummageState {
  params: FormattedRummageParams;
  search: SearchParams;
  sort: RummageSortState;
  paginate: RummagePaginateState;
}

export interface RummageResult<T> {
  results: T[];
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

export function applySearch<T>(items: T[], searchParams: SearchParams): T[] {
  const entries = Object.entries(searchParams);
  if (entries.length === 0) {
    return items;
  }

  return items.filter((item) =>
    entries.every(([field, criteria]) => {
      const term = criteria.search_term;
      if (term === undefined || term === null || String(term).trim() === '') {
        return true;
      }
      const searchType = criteria.search_type || 'like';
      const assoc = Array.isArray(criteria.assoc) ? criteria.assoc : [];
      const value = getNestedValue(item, assoc, field);
      return matchesSearch(value, String(term).trim(), searchType);
    }),
  );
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
  const searched = applySearch(items, rummageParams.search);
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

  const normalizedParams: FormattedRummageParams = {
    search: buildNormalizedSearch(rummageParams.search),
    sort: normalizedSort,
    paginate:
      rummageParams.paginate && Object.keys(rummageParams.paginate).length > 0
        ? { page: paginateState.page, per_page: paginateState.per_page }
        : {},
  };

  return {
    results: paged,
    rummage: {
      params: normalizedParams,
      search: normalizedParams.search,
      sort: sortState,
      paginate: paginateState,
    },
  };
}
