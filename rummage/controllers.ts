import type { Request, Response, NextFunction } from 'express';

export type RummageHookName = 'search' | 'sort' | 'paginate';

export interface SearchFieldInput {
  search_term?: string;
  search_type?: string;
  assoc?: string | string[];
}

export interface SearchParams {
  [field: string]: {
    search_term?: string;
    search_type?: string;
    assoc: string[];
  };
}

export interface SortParams {
  name?: string;
  field?: string;
  order?: 'asc' | 'desc' | string;
  assoc?: string[];
  ci?: boolean;
}

export interface PaginateParams {
  page?: number | string;
  per_page?: number | string;
}

export interface FormattedRummageParams {
  search: SearchParams;
  sort: SortParams;
  paginate: PaginateParams;
}

export interface RummageRequest extends Request {
  rummageParams?: FormattedRummageParams;
}

export class PaginateController {
  static rummage(rummage: Record<string, unknown>): PaginateParams {
    const paginateParams = rummage?.paginate;
    if (paginateParams === '' || paginateParams === null || paginateParams === undefined) {
      return {};
    }
    if (typeof paginateParams === 'string') {
      return JSON.parse(paginateParams) as PaginateParams;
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
      return JSON.parse(sortParams) as SortParams;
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
      (typeof searchParams === 'object' && Object.keys(searchParams).length === 0)
    ) {
      return {};
    }

    const result: SearchParams = {};
    for (const [field, rawParams] of Object.entries(searchParams as Record<string, unknown>)) {
      if (rawParams === '' || rawParams === null || rawParams === undefined || typeof rawParams !== 'object') {
        continue;
      }
      const params = rawParams as SearchFieldInput;
      let assoc: string[];
      if (params.assoc === undefined || params.assoc === null || params.assoc === '') {
        assoc = [];
      } else if (typeof params.assoc === 'string') {
        assoc = params.assoc.split(' -> ').filter(Boolean);
      } else if (Array.isArray(params.assoc)) {
        assoc = params.assoc;
      } else {
        assoc = [];
      }

      result[field] = {
        ...params,
        assoc,
      };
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
    sort: {},
    paginate: {},
  };

  if (!rawRummage || typeof rawRummage !== 'object') {
    return result;
  }

  if (hooks.includes('search')) {
    result.search = SearchController.rummage(rawRummage);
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
