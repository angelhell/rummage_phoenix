import { rummageConfig } from './config.js';
import type { RummageState } from './ecto.js';
import type { FormattedRummageParams } from './controllers.js';

export function escapeHtml(value: string | number): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function humanize(field: string): string {
  return field
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Serializes nested query params in Phoenix/Rack bracket notation:
 * ?rummage[paginate][page]=2&rummage[paginate][per_page]=5
 * For multi-column sort and rule arrays, uses indexed bracket notation so Express `qs`
 * preserves exact order and nested objects cleanly.
 */
export function buildRummageQueryString(
  params: Record<string, unknown>,
  prefix = '',
): string {
  const pairs: string[] = [];

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    // Omit default 'and' logic when there are no dynamic rules to keep URLs tidy
    if (key === 'logic' && value === 'and' && (!Array.isArray(params.rules) || params.rules.length === 0)) {
      continue;
    }
    if (Array.isArray(value) && value.length === 0) continue;

    const fullKey = prefix ? `${prefix}[${key}]` : key;

    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        if (item === undefined || item === null) return;
        if (typeof item === 'object') {
          const nested = buildRummageQueryString(item as Record<string, unknown>, `${fullKey}[${index}]`);
          if (nested) pairs.push(nested);
        } else {
          pairs.push(`${encodeURIComponent(`${fullKey}[]`)}=${encodeURIComponent(String(item))}`);
        }
      });
    } else if (typeof value === 'object') {
      const nested = buildRummageQueryString(value as Record<string, unknown>, fullKey);
      if (nested) pairs.push(nested);
    } else {
      pairs.push(`${encodeURIComponent(fullKey)}=${encodeURIComponent(String(value))}`);
    }
  }

  return pairs.join('&');
}

export function buildIndexUrl(
  basePath: string,
  rummageParams: Partial<FormattedRummageParams>,
  rummageKey = 'rummage',
): string {
  const qs = buildRummageQueryString({ [rummageKey]: rummageParams });
  return qs ? `${basePath}?${qs}` : basePath;
}

function elixirEscape(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function generateElixirSnippet(rummage: RummageState, themeAdapter = 'modern'): string {
  const searchEntries = Object.entries(rummage.search || {}).map(([field, cfg]) => {
    const assocPart = cfg.assoc && cfg.assoc.length > 0
      ? `"assoc" => [${cfg.assoc.map((a) => `"${elixirEscape(a)}"`).join(', ')}], `
      : '';
    return `      "${elixirEscape(field)}" => %{${assocPart}"search_type" => "${elixirEscape(cfg.search_type || 'ilike')}", "search_term" => "${elixirEscape(String(cfg.search_term || ''))}"}`;
  });

  const ruleEntries = (rummage.rules || []).map((rule) => {
    const assocPart = rule.assoc && rule.assoc.length > 0
      ? `"assoc" => [${rule.assoc.map((a) => `"${elixirEscape(a)}"`).join(', ')}], `
      : '';
    return `      %{"field" => "${elixirEscape(rule.field)}", ${assocPart}"search_type" => "${elixirEscape(rule.search_type)}", "search_term" => "${elixirEscape(rule.search_term)}"}`;
  });

  const sortFields = rummage.sort?.fields || [];
  let sortBlock = '%{}';
  if (sortFields.length === 1) {
    const f = sortFields[0];
    const assocPart = f.assoc.length > 0 ? `, "assoc" => [${f.assoc.map((a) => `"${elixirEscape(a)}"`).join(', ')}]` : '';
    const ciPart = f.ci ? ', "ci" => true' : '';
    sortBlock = `%{"field" => "${elixirEscape(f.name)}.${f.order}"${assocPart}${ciPart}}`;
  } else if (sortFields.length > 1) {
    const items = sortFields.map((f) => {
      const assocPart = f.assoc.length > 0 ? `, "assoc" => [${f.assoc.map((a) => `"${elixirEscape(a)}"`).join(', ')}]` : '';
      const ciPart = f.ci ? ', "ci" => true' : '';
      return `      %{"name" => "${elixirEscape(f.name)}", "order" => "${f.order}"${assocPart}${ciPart}}`;
    });
    sortBlock = `%{\n    "fields" => [\n${items.join(',\n')}\n    ]\n  }`;
  }

  const paginateBlock = `%{"page" => "${rummage.paginate.page}", "per_page" => "${rummage.paginate.per_page}"}`;

  const searchMapBody = searchEntries.length > 0 ? `\n${searchEntries.join(',\n')}\n    ` : '';
  const rulesSection = ruleEntries.length > 0
    ? `,\n  "logic" => "${rummage.logic}",\n  "rules" => [\n${ruleEntries.join(',\n')}\n  ]`
    : '';

  const elixirTheme = themeAdapter === 'bootstrap' ? ':bootstrap' : themeAdapter === 'compact' ? ':compact' : ':modern';

  return `# config/config.exs
config :rummage_phoenix, Rummage.Phoenix,
  default_theme: ${elixirTheme},
  default_per_page: ${rummage.paginate.per_page}

# lib/my_app_web/controllers/product_controller.ex
def index(conn, _params) do
  rummage_params = %{
    "search" => %{${searchMapBody}},
    "sort" => ${sortBlock},
    "paginate" => ${paginateBlock}${rulesSection}
  }

  {query, rummage} = Product |> Rummage.Ecto.rummage(rummage_params)
  products = Repo.all(query)
  render(conn, "index.html", products: products, rummage: rummage)
end

# lib/my_app_web/templates/product/index.html.eex
<%= pagination_link(@conn, @rummage) %>
<%= sort_link(@conn, @rummage, :price, "Price") %>`;
}

export const BootstrapAdapter = {
  paginationLinks(content: string): string {
    return `<nav aria-label="Page navigation"><ul class="pagination">${content}</ul></nav>`;
  },

  pageLink(url: string, state: 'disabled' | 'active' | 'default', text: string | number): string {
    const safeText = escapeHtml(text);
    const safeUrl = escapeHtml(url);

    if (state === 'disabled') {
      return `<li class="page-item disabled"><a class="page-link" href="${safeUrl}" tabindex="-1" aria-disabled="true">${safeText}</a></li>`;
    }
    if (state === 'active') {
      return `<li class="page-item active"><a class="page-link" href="${safeUrl}" aria-current="page">${safeText} <span class="sr-only">(current)</span></a></li>`;
    }
    return `<li class="page-item"><a class="page-link" href="${safeUrl}">${safeText}</a></li>`;
  },

  sortTextOrImage(
    url: string,
    opts: { img?: string; imgHt?: number; imgWd?: number; text?: string },
    name: string,
  ): string {
    const safeUrl = escapeHtml(url);
    const safeName = escapeHtml(name);
    if (opts.img) {
      return `<a class="page-link" href="${safeUrl}">${safeName} <img src="${escapeHtml(opts.img)}" height="${opts.imgHt ?? 10}" width="${opts.imgWd ?? 10}" alt=""></a>`;
    }
    if (opts.text) {
      return `<a class="page-link" href="${safeUrl}">${safeName} ${escapeHtml(opts.text)}</a>`;
    }
    return `<a class="page-link" href="${safeUrl}">${safeName}</a>`;
  },
};

export interface PaginationLinkOpts {
  max_page_links?: number;
  first_label?: string;
  previous_label?: string;
  next_label?: string;
  last_label?: string;
  all_label?: string;
}

function transformPaginateParams(
  rummage: RummageState,
  perPage: number,
  page: number,
): Partial<FormattedRummageParams> {
  return {
    ...rummage.params,
    paginate: { per_page: perPage, page },
  };
}

export function paginationLink(
  basePath: string,
  rummage: RummageState,
  opts: PaginationLinkOpts = {},
  includeAll = false,
): string {
  const { page, per_page: perPage, max_page: maxPage } = rummage.paginate;
  const maxPageLinks = opts.max_page_links ?? rummageConfig.defaultMaxPageLinks;

  const firstLabel = opts.first_label ?? 'First';
  const previousLabel = opts.previous_label ?? 'Previous';
  const nextLabel = opts.next_label ?? 'Next';
  const lastLabel = opts.last_label ?? 'Last';
  const allLabel = opts.all_label ?? 'All';

  const firstLink =
    page === 1
      ? BootstrapAdapter.pageLink('#', 'disabled', firstLabel)
      : BootstrapAdapter.pageLink(
          buildIndexUrl(basePath, transformPaginateParams(rummage, perPage, 1)),
          'default',
          firstLabel,
        );

  const prevLink =
    page <= 1
      ? BootstrapAdapter.pageLink('#', 'disabled', previousLabel)
      : BootstrapAdapter.pageLink(
          buildIndexUrl(basePath, transformPaginateParams(rummage, perPage, page - 1)),
          'default',
          previousLabel,
        );

  let lowerLimit: number;
  const half = Math.floor(maxPageLinks / 2);
  if (page <= half) {
    lowerLimit = 1;
  } else if (page >= maxPage - half) {
    lowerLimit = Math.max(0, maxPage - maxPageLinks) + 1;
  } else {
    lowerLimit = page - half;
  }
  const upperLimit = lowerLimit + maxPageLinks - 1;

  const middleLinks: string[] = [];
  for (let pageNum = lowerLimit; pageNum <= upperLimit; pageNum++) {
    if (page === pageNum) {
      middleLinks.push(BootstrapAdapter.pageLink('#', 'active', pageNum));
    } else if (pageNum > maxPage) {
      continue;
    } else {
      middleLinks.push(
        BootstrapAdapter.pageLink(
          buildIndexUrl(basePath, transformPaginateParams(rummage, perPage, pageNum)),
          'default',
          pageNum,
        ),
      );
    }
  }

  const nextLink =
    page >= maxPage
      ? BootstrapAdapter.pageLink('#', 'disabled', nextLabel)
      : BootstrapAdapter.pageLink(
          buildIndexUrl(basePath, transformPaginateParams(rummage, perPage, page + 1)),
          'default',
          nextLabel,
        );

  const lastLink =
    page === maxPage
      ? BootstrapAdapter.pageLink('#', 'disabled', lastLabel)
      : BootstrapAdapter.pageLink(
          buildIndexUrl(basePath, transformPaginateParams(rummage, perPage, maxPage)),
          'default',
          lastLabel,
        );

  const links = [firstLink, prevLink, ...middleLinks, nextLink, lastLink];

  if (includeAll) {
    const allLink =
      perPage === -1
        ? BootstrapAdapter.pageLink('#', 'disabled', allLabel)
        : BootstrapAdapter.pageLink(
            buildIndexUrl(basePath, transformPaginateParams(rummage, -1, 1)),
            'default',
            allLabel,
          );
    links.push(allLink);
  }

  return BootstrapAdapter.paginationLinks(links.join(''));
}

export function paginationWithAllLink(
  basePath: string,
  rummage: RummageState,
  opts: PaginationLinkOpts = {},
): string {
  return paginationLink(basePath, rummage, opts, true);
}

export interface SortLinkOpts {
  asc_icon?: string;
  asc_text?: string;
  desc_icon?: string;
  desc_text?: string;
  rummage_key?: string;
  assoc?: string[];
  ci?: boolean;
}

export function sortLink(
  basePath: string,
  rummage: RummageState,
  field: string,
  name?: string,
  opts: SortLinkOpts = {},
): string {
  const displayName = name || humanize(field);
  const sortParams = rummage.sort;

  const ascIcon = opts.asc_icon;
  const ascText = opts.asc_text ?? '↑';
  const descIcon = opts.desc_icon;
  const descText = opts.desc_text ?? '↓';
  const rummageKey = opts.rummage_key ?? 'rummage';

  const baseParams: Partial<FormattedRummageParams> =
    rummage.params.paginate && Number(rummage.params.paginate.per_page) === -1
      ? { ...rummage.params }
      : { search: rummage.params.search, sort: rummage.params.sort };

  const extraSortMeta: Record<string, unknown> = {};
  if (opts.assoc && opts.assoc.length > 0) extraSortMeta.assoc = opts.assoc;
  if (opts.ci) extraSortMeta.ci = true;

  const matchIndex = Array.isArray(sortParams.fields)
    ? sortParams.fields.findIndex(
        (f) => f.name === field && JSON.stringify(f.assoc ?? []) === JSON.stringify(opts.assoc ?? []),
      )
    : -1;

  const matchedField =
    matchIndex >= 0
      ? sortParams.fields[matchIndex]
      : sortParams.name === field &&
          JSON.stringify(sortParams.assoc ?? []) === JSON.stringify(opts.assoc ?? [])
        ? { order: sortParams.order }
        : null;

  const prioritySuffix =
    Array.isArray(sortParams.fields) && sortParams.fields.length > 1 && matchIndex >= 0
      ? ` ${matchIndex + 1}`
      : '';

  if (matchedField && matchedField.order === 'asc') {
    const nextParams = {
      ...baseParams,
      sort: { name: field, order: 'desc', ...extraSortMeta },
    };
    const url = buildIndexUrl(basePath, nextParams, rummageKey);
    return BootstrapAdapter.sortTextOrImage(
      url,
      { img: descIcon, text: `${descText}${prioritySuffix}` },
      displayName,
    );
  }

  if (matchedField && matchedField.order === 'desc') {
    const nextParams = {
      ...baseParams,
      sort: { name: field, order: 'asc', ...extraSortMeta },
    };
    const url = buildIndexUrl(basePath, nextParams, rummageKey);
    return BootstrapAdapter.sortTextOrImage(
      url,
      { img: ascIcon, text: `${ascText}${prioritySuffix}` },
      displayName,
    );
  }

  const nextParams = {
    ...baseParams,
    sort: { name: field, order: 'asc', ...extraSortMeta },
  };
  const url = buildIndexUrl(basePath, nextParams, rummageKey);
  return BootstrapAdapter.sortTextOrImage(url, {}, displayName);
}

export interface SearchFieldConfig {
  field: string;
  label?: string;
  search_type?: string;
  search_class?: string;
  placeholder?: string;
  assoc?: string[];
}

export interface SearchFormParams {
  fields: SearchFieldConfig[];
  button_class?: string;
  button_label?: string;
  form_class?: string;
}

export function searchForm(
  basePath: string,
  rummage: RummageState,
  linkParams: SearchFormParams,
): string {
  const search = rummage.search || {};
  const sortJson =
    rummage.params.sort && Object.keys(rummage.params.sort).length > 0
      ? JSON.stringify(rummage.params.sort)
      : '';
  const paginateJson =
    rummage.params.paginate && Object.keys(rummage.params.paginate).length > 0
      ? JSON.stringify(rummage.params.paginate)
      : '';

  const buttonClass = linkParams.button_class ?? 'btn btn-primary';
  const buttonLabel = linkParams.button_label ?? 'Search';
  const formClass = linkParams.form_class ?? 'form-inline';

  const fieldInputs = linkParams.fields
    .map((fieldCfg) => {
      const fieldName = fieldCfg.field;
      const label = fieldCfg.label ?? `Search by ${humanize(fieldName)}`;
      const searchType = fieldCfg.search_type ?? 'like';
      const searchClass = fieldCfg.search_class ?? 'form-control';
      const placeholder = fieldCfg.placeholder ?? '';
      const assoc = fieldCfg.assoc ? fieldCfg.assoc.join(' -> ') : '';
      const currentVal = search[fieldName]?.search_term ?? '';

      return `
        <div class="form-group mr-2 mb-2">
          <label class="control-label mr-1" for="rummage_search_${escapeHtml(fieldName)}_search_term">${escapeHtml(label)}</label>
          <input type="hidden" name="rummage[search][${escapeHtml(fieldName)}][search_type]" value="${escapeHtml(searchType)}">
          <input type="hidden" name="rummage[search][${escapeHtml(fieldName)}][assoc]" value="${escapeHtml(assoc)}">
          <input type="search" id="rummage_search_${escapeHtml(fieldName)}_search_term" name="rummage[search][${escapeHtml(fieldName)}][search_term]" value="${escapeHtml(currentVal)}" class="${escapeHtml(searchClass)}" placeholder="${escapeHtml(placeholder)}">
        </div>
      `;
    })
    .join('');

  return `
    <form action="${escapeHtml(basePath)}" method="get" class="${escapeHtml(formClass)}">
      <input type="hidden" name="rummage[sort]" value="${escapeHtml(sortJson)}">
      <input type="hidden" name="rummage[paginate]" value="${escapeHtml(paginateJson)}">
      ${fieldInputs}
      <button type="submit" class="${escapeHtml(buttonClass)} mb-2">${escapeHtml(buttonLabel)}</button>
    </form>
  `;
}
