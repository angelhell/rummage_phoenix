import { rummageConfig } from './config.js';
import type { FormattedRummageParams, SearchParams, SortParams } from './controllers.js';

export interface RummagePaginateState {
  page: number;
  per_page: number;
  max_page: number;
  total_count: number;
}

export interface RummageSortState {
  name: string;
  order: 'asc' | 'desc' | '';
  assoc?: string[];
  ci?: boolean;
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

function getNestedValue(record: unknown, assoc: string[], field: string): unknown {
  let current: unknown = record;
  for (const key of assoc) {
    if (current && typeof current === 'object') {
      current = (current as Record<string, unknown>)[key];
    } else {
      return undefined;
    }
  }
  if (current && typeof current === 'object') {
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
    case 'eq':
      if (typeof value === 'number' && !Number.isNaN(Number(searchTerm))) {
        return value === Number(searchTerm);
      }
      return strVal === strTerm;
    case 'gt':
      return Number(value) > Number(searchTerm);
    case 'gteq':
      return Number(value) >= Number(searchTerm);
    case 'lt':
      return Number(value) < Number(searchTerm);
    case 'lteq':
      return Number(value) <= Number(searchTerm);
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

export function applySort<T>(items: T[], sortParams: SortParams): { sorted: T[]; state: RummageSortState } {
  const field = sortParams.name || sortParams.field || '';
  const order = sortParams.order === 'desc' ? 'desc' : sortParams.order === 'asc' ? 'asc' : '';
  const assoc = Array.isArray(sortParams.assoc) ? sortParams.assoc : [];
  const ci = Boolean(sortParams.ci);

  if (!field || !order) {
    return {
      sorted: [...items],
      state: { name: '', order: '', assoc, ci },
    };
  }

  const sorted = [...items].sort((a, b) => {
    const valA = getNestedValue(a, assoc, field);
    const valB = getNestedValue(b, assoc, field);

    let comparison = 0;
    if (typeof valA === 'number' && typeof valB === 'number') {
      comparison = valA - valB;
    } else {
      const strA = valA === null || valA === undefined ? '' : String(valA);
      const strB = valB === null || valB === undefined ? '' : String(valB);
      comparison = ci
        ? strA.toLowerCase().localeCompare(strB.toLowerCase())
        : strA.localeCompare(strB);
    }

    return order === 'desc' ? -comparison : comparison;
  });

  return {
    sorted,
    state: {
      name: field,
      order,
      assoc,
      ci,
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
    !Number.isNaN(rawPerPage) && rawPerPage !== 0 ? rawPerPage : defaultPerPage;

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

  const normalizedParams: FormattedRummageParams = {
    search: rummageParams.search,
    sort: sortState.name ? { ...rummageParams.sort, name: sortState.name, order: sortState.order } : {},
    paginate: rummageParams.paginate && Object.keys(rummageParams.paginate).length > 0
      ? { page: paginateState.page, per_page: paginateState.per_page }
      : {},
  };

  return {
    results: paged,
    rummage: {
      params: normalizedParams,
      search: rummageParams.search,
      sort: sortState,
      paginate: paginateState,
    },
  };
}
