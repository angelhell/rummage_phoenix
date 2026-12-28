(function () {
  'use strict';

  const initialEl = document.getElementById('initialState');
  const initialState = initialEl ? JSON.parse(initialEl.textContent || '{}') : {};

  const state = {
    products: initialState.products || [],
    categories: initialState.categories || [],
    rummage: initialState.rummage || {
      params: { search: {}, sort: {}, paginate: {} },
      search: {},
      sort: { name: '', order: '', fields: [] },
      paginate: { page: 1, per_page: 5, max_page: 1, total_count: 0 },
    },
    queryString: initialState.queryString || '',
    search: {
      name: '',
      priceOp: 'gteq',
      priceValue: '',
      category: '',
    },
    sortFields: [],
    page: 1,
    perPage: 5,
    multiSortMode: false,
    inspectorOpen: false,
    inspectorTab: 'params',
    lastApiResponse: null,
    pendingDeleteId: null,
    editingCategoryId: null,
    requestSeq: 0,
  };

  // Hydrate initial filters/sorts/pagination from SSR rummage state
  (function hydrateFromInitial() {
    const s = state.rummage.search || {};
    if (s.name && s.name.search_term !== undefined) {
      state.search.name = String(s.name.search_term);
    }
    if (s.price && s.price.search_term !== undefined) {
      state.search.priceValue = String(s.price.search_term);
      state.search.priceOp = s.price.search_type || 'eq';
    }
    if (s.category_name && s.category_name.search_term !== undefined) {
      state.search.category = String(s.category_name.search_term);
    }

    const sf = state.rummage.sort && Array.isArray(state.rummage.sort.fields)
      ? state.rummage.sort.fields
      : [];
    state.sortFields = sf.map((f) => ({
      name: f.name,
      order: f.order === 'desc' ? 'desc' : 'asc',
      assoc: Array.isArray(f.assoc) ? f.assoc : [],
      ci: Boolean(f.ci),
    }));

    if (state.rummage.paginate) {
      state.page = state.rummage.paginate.page || 1;
      state.perPage = state.rummage.paginate.per_page || 5;
    }

    state.lastApiResponse = {
      data: state.products,
      rummage: state.rummage,
      queryString: state.queryString,
    };
  })();

  // DOM helpers (safe against XSS by using textContent)
  function el(tag, props, children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [key, value] of Object.entries(props)) {
        if (value === undefined || value === null || value === false) continue;
        if (key === 'className') {
          node.className = value;
        } else if (key === 'textContent') {
          node.textContent = value;
        } else if (key.startsWith('on') && typeof value === 'function') {
          node.addEventListener(key.slice(2).toLowerCase(), value);
        } else if (key === 'dataset' && typeof value === 'object') {
          for (const [dKey, dVal] of Object.entries(value)) {
            node.dataset[dKey] = String(dVal);
          }
        } else if (key === 'disabled' && value === true) {
          node.disabled = true;
        } else {
          node.setAttribute(key, String(value));
        }
      }
    }
    if (Array.isArray(children)) {
      for (const child of children) {
        if (child === null || child === undefined || child === false) continue;
        node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
      }
    } else if (typeof children === 'string') {
      node.appendChild(document.createTextNode(children));
    }
    return node;
  }

  // Element references
  const searchNameInput = document.getElementById('searchName');
  const searchPriceOpSelect = document.getElementById('searchPriceOp');
  const searchPriceInput = document.getElementById('searchPrice');
  const searchCategorySelect = document.getElementById('searchCategory');
  const clearFiltersBtn = document.getElementById('clearFiltersBtn');
  const activeChipsRow = document.getElementById('activeChipsRow');

  const metaCount = document.getElementById('metaCount');
  const metaCategories = document.getElementById('metaCategories');
  const metaPage = document.getElementById('metaPage');
  const tableSummary = document.getElementById('tableSummary');
  const tablePanel = document.getElementById('tablePanel');
  const productsTbody = document.getElementById('productsTbody');
  const paginationList = document.getElementById('paginationList');
  const perPageGroup = document.getElementById('perPageGroup');

  const multiSortToggleBtn = document.getElementById('multiSortToggleBtn');
  const inspectorToggleBtn = document.getElementById('inspectorToggleBtn');
  const navInspectorBtn = document.getElementById('navInspectorBtn');
  const navCategoriesBtn = document.getElementById('navCategoriesBtn');
  const inspectorPanel = document.getElementById('inspectorPanel');
  const inspectorApiUrl = document.getElementById('inspectorApiUrl');
  const inspectorCurl = document.getElementById('inspectorCurl');
  const inspectorJson = document.getElementById('inspectorJson');

  const themeToggleBtn = document.getElementById('themeToggleBtn');
  const themeIconMoon = document.getElementById('themeIconMoon');
  const themeIconSun = document.getElementById('themeIconSun');

  const errorBanner = document.getElementById('errorBanner');
  const errorBannerText = document.getElementById('errorBannerText');
  const errorDismissBtn = document.getElementById('errorDismissBtn');

  const productModal = document.getElementById('productModal');
  const productForm = document.getElementById('productForm');
  const productModalTitle = document.getElementById('productModalTitle');
  const productIdInput = document.getElementById('productIdInput');
  const productNameInput = document.getElementById('productNameInput');
  const productPriceInput = document.getElementById('productPriceInput');
  const productCategoryInput = document.getElementById('productCategoryInput');
  const productNameError = document.getElementById('productNameError');
  const productPriceError = document.getElementById('productPriceError');
  const productCategoryError = document.getElementById('productCategoryError');
  const productSubmitBtn = document.getElementById('productSubmitBtn');

  const deleteModal = document.getElementById('deleteModal');
  const deleteProductName = document.getElementById('deleteProductName');
  const confirmDeleteBtn = document.getElementById('confirmDeleteBtn');

  const categoriesModal = document.getElementById('categoriesModal');
  const createCategoryForm = document.getElementById('createCategoryForm');
  const newCategoryNameInput = document.getElementById('newCategoryNameInput');
  const categoryModalError = document.getElementById('categoryModalError');
  const categoryManagerList = document.getElementById('categoryManagerList');

  const toastContainer = document.getElementById('toastContainer');

  const PRICE_OP_LABELS = {
    eq: '=',
    gt: '>',
    gteq: '>=',
    lt: '<',
    lteq: '<=',
  };

  const FIELD_LABELS = {
    id: 'ID',
    name: 'Name',
    price: 'Price',
    category_name: 'Category',
  };

  function showToast(message, isError) {
    const toast = el('div', {
      className: isError ? 'toast is-error' : 'toast',
      textContent: message,
    });
    toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3000);
  }

  function showError(message) {
    errorBannerText.textContent = message;
    errorBanner.classList.remove('hidden');
  }

  function clearError() {
    errorBanner.classList.add('hidden');
    errorBannerText.textContent = '';
  }

  function formatPrice(value) {
    return '$' + Number(value).toFixed(2);
  }

  function syncThemeIcons() {
    const isDark = document.documentElement.classList.contains('dark');
    themeIconMoon.classList.toggle('hidden', isDark);
    themeIconSun.classList.toggle('hidden', !isDark);
    themeToggleBtn.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
  }

  function buildQueryParamsObject() {
    const search = {};
    if (state.search.name.trim()) {
      search.name = {
        search_type: 'ilike',
        search_term: state.search.name.trim(),
      };
    }
    if (state.search.priceValue.trim() !== '') {
      search.price = {
        search_type: state.search.priceOp,
        search_term: state.search.priceValue.trim(),
      };
    }
    if (state.search.category.trim()) {
      search.category_name = {
        assoc: 'category',
        search_type: 'eq',
        search_term: state.search.category.trim(),
      };
    }

    let sort = {};
    if (state.sortFields.length === 1) {
      const f = state.sortFields[0];
      sort = {
        name: f.name,
        order: f.order,
        ...(f.assoc && f.assoc.length ? { assoc: f.assoc } : {}),
        ...(f.ci ? { ci: true } : {}),
      };
    } else if (state.sortFields.length > 1) {
      sort = {
        fields: state.sortFields.map((f) => ({
          name: f.name,
          order: f.order,
          ...(f.assoc && f.assoc.length ? { assoc: f.assoc } : {}),
          ...(f.ci ? { ci: true } : {}),
        })),
      };
    }

    const paginate = {
      page: state.page,
      per_page: state.perPage,
    };

    return { search, sort, paginate };
  }

  function serializeParams(obj, prefix) {
    const pairs = [];
    for (const [key, value] of Object.entries(obj)) {
      if (value === undefined || value === null || value === '') continue;
      const fullKey = prefix ? `${prefix}[${key}]` : key;
      if (Array.isArray(value)) {
        value.forEach((item, index) => {
          if (item === undefined || item === null) return;
          if (typeof item === 'object') {
            const nested = serializeParams(item, `${fullKey}[${index}]`);
            if (nested) pairs.push(nested);
          } else {
            pairs.push(`${encodeURIComponent(`${fullKey}[]`)}=${encodeURIComponent(String(item))}`);
          }
        });
      } else if (typeof value === 'object') {
        const nested = serializeParams(value, fullKey);
        if (nested) pairs.push(nested);
      } else {
        pairs.push(`${encodeURIComponent(fullKey)}=${encodeURIComponent(String(value))}`);
      }
    }
    return pairs.join('&');
  }

  function getQueryString() {
    return serializeParams({ rummage: buildQueryParamsObject() }, '');
  }

  async function fetchProducts(opts) {
    const skipUrlSync = Boolean(opts && opts.skipUrlSync);
    const seq = ++state.requestSeq;
    const qs = getQueryString();
    const apiUrl = qs ? `/api/products?${qs}` : '/api/products';
    const pageUrl = qs ? `/products?${qs}` : '/products';

    tablePanel.classList.add('is-loading');
    clearError();

    try {
      const response = await fetch(apiUrl, { headers: { Accept: 'application/json' } });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Failed to load products.');
      }
      if (seq !== state.requestSeq) return;

      state.products = payload.data || [];
      state.rummage = payload.rummage;
      state.queryString = payload.queryString || qs;
      state.page = state.rummage.paginate.page;
      state.perPage = state.rummage.paginate.per_page;
      state.lastApiResponse = payload;

      if (!skipUrlSync && window.history && window.history.replaceState) {
        window.history.replaceState(null, '', pageUrl);
      }

      renderAll();
    } catch (err) {
      if (seq !== state.requestSeq) return;
      showError(err instanceof Error ? err.message : 'Unable to fetch products.');
    } finally {
      if (seq === state.requestSeq) {
        tablePanel.classList.remove('is-loading');
      }
    }
  }

  async function refreshCategories() {
    const response = await fetch('/api/categories', { headers: { Accept: 'application/json' } });
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.error || 'Failed to load categories.');
    }
    state.categories = payload.data || [];
    renderCategoryOptions();
    renderCategoryManager();
    renderMeta();
  }

  function renderMeta() {
    const { total_count, page, max_page } = state.rummage.paginate;
    metaCount.textContent = `${total_count} ${total_count === 1 ? 'product' : 'products'}`;
    metaCategories.textContent = `${state.categories.length} ${state.categories.length === 1 ? 'category' : 'categories'}`;
    metaPage.textContent = `Page ${page} of ${max_page}`;

    tableSummary.textContent = '';
    tableSummary.appendChild(document.createTextNode('Showing '));
    tableSummary.appendChild(el('strong', { className: 'tabular-nums', textContent: String(state.products.length) }));
    tableSummary.appendChild(document.createTextNode(' of '));
    tableSummary.appendChild(el('strong', { className: 'tabular-nums', textContent: String(total_count) }));
    tableSummary.appendChild(document.createTextNode(total_count === 1 ? ' product' : ' products'));
  }

  function renderCategoryOptions() {
    // Filter dropdown
    const currentFilter = state.search.category;
    searchCategorySelect.textContent = '';
    searchCategorySelect.appendChild(el('option', { value: '', textContent: 'All categories' }));
    let filterStillExists = false;
    for (const cat of state.categories) {
      const selected = cat.category_name.toLowerCase() === currentFilter.toLowerCase();
      if (selected) filterStillExists = true;
      searchCategorySelect.appendChild(
        el('option', { value: cat.category_name, selected: selected ? 'selected' : false, textContent: cat.category_name }),
      );
    }
    if (currentFilter && !filterStillExists) {
      state.search.category = '';
      searchCategorySelect.value = '';
    }

    // Product modal dropdown
    const currentSelectedId = productCategoryInput.value;
    productCategoryInput.textContent = '';
    if (state.categories.length === 0) {
      productCategoryInput.appendChild(el('option', { value: '', textContent: 'No categories available' }));
    } else {
      for (const cat of state.categories) {
        productCategoryInput.appendChild(
          el('option', {
            value: String(cat.id),
            selected: String(cat.id) === currentSelectedId ? 'selected' : false,
            textContent: cat.category_name,
          }),
        );
      }
    }
  }

  function renderSortHeaders() {
    const buttons = document.querySelectorAll('[data-sort-field]');
    const showPriority = state.sortFields.length > 1;
    buttons.forEach((btn) => {
      const field = btn.dataset.sortField;
      const idx = state.sortFields.findIndex((f) => f.name === field);
      const indicator = btn.querySelector(`[data-sort-indicator="${field}"]`);
      if (!indicator) return;

      indicator.textContent = '';
      if (idx === -1) {
        btn.classList.remove('is-sorted');
        btn.setAttribute('aria-sort', 'none');
        indicator.textContent = '↕';
      } else {
        const entry = state.sortFields[idx];
        btn.classList.add('is-sorted');
        btn.setAttribute('aria-sort', entry.order === 'asc' ? 'ascending' : 'descending');
        indicator.appendChild(document.createTextNode(entry.order === 'asc' ? '↑' : '↓'));
        if (showPriority) {
          indicator.appendChild(el('span', { className: 'sort-priority', textContent: String(idx + 1) }));
        }
      }
    });
  }

  function renderActiveChips() {
    const chips = [];

    if (state.search.name.trim()) {
      chips.push({
        label: `Name contains "${state.search.name.trim()}"`,
        onRemove: () => {
          state.search.name = '';
          searchNameInput.value = '';
          state.page = 1;
          fetchProducts();
        },
      });
    }

    if (state.search.priceValue.trim() !== '') {
      const opSymbol = PRICE_OP_LABELS[state.search.priceOp] || state.search.priceOp;
      const formattedVal = Number.isFinite(Number(state.search.priceValue))
        ? formatPrice(state.search.priceValue)
        : state.search.priceValue;
      chips.push({
        label: `Price ${opSymbol} ${formattedVal}`,
        onRemove: () => {
          state.search.priceValue = '';
          searchPriceInput.value = '';
          state.page = 1;
          fetchProducts();
        },
      });
    }

    if (state.search.category.trim()) {
      chips.push({
        label: `Category: ${state.search.category}`,
        onRemove: () => {
          state.search.category = '';
          searchCategorySelect.value = '';
          state.page = 1;
          fetchProducts();
        },
      });
    }

    state.sortFields.forEach((f, idx) => {
      const prefix = state.sortFields.length > 1 ? `Sort ${idx + 1}: ` : 'Sort: ';
      const arrow = f.order === 'asc' ? '↑' : '↓';
      chips.push({
        label: `${prefix}${FIELD_LABELS[f.name] || f.name} ${arrow}`,
        onRemove: () => {
          state.sortFields.splice(idx, 1);
          state.page = 1;
          fetchProducts();
        },
      });
    });

    activeChipsRow.textContent = '';
    if (chips.length === 0) {
      activeChipsRow.classList.add('hidden');
      return;
    }

    activeChipsRow.classList.remove('hidden');
    activeChipsRow.appendChild(el('span', { className: 'chips-label', textContent: 'Active:' }));

    for (const chip of chips) {
      const btn = el('button', {
        type: 'button',
        className: 'filter-chip',
        title: `Remove ${chip.label}`,
        onClick: chip.onRemove,
      }, [
        el('span', { textContent: chip.label }),
        el('span', { className: 'chip-x', 'aria-hidden': 'true', textContent: '×' }),
      ]);
      activeChipsRow.appendChild(btn);
    }

    activeChipsRow.appendChild(
      el('button', {
        type: 'button',
        className: 'chip-clear-all',
        textContent: 'Clear all',
        onClick: clearAllFiltersAndSorts,
      }),
    );
  }

  function renderTable() {
    productsTbody.textContent = '';

    if (state.products.length === 0) {
      const hasFilters =
        Boolean(state.search.name.trim()) ||
        state.search.priceValue.trim() !== '' ||
        Boolean(state.search.category.trim());

      const actionBtn = hasFilters
        ? el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            textContent: 'Clear filters',
            onClick: clearAllFiltersAndSorts,
          })
        : el('button', {
            type: 'button',
            className: 'btn btn-primary btn-sm',
            textContent: 'Add Product',
            onClick: () => openProductModal(null),
          });

      const emptyRow = el('tr', null, [
        el('td', { colSpan: 5, className: 'empty-cell' }, [
          el('div', { className: 'empty-state' }, [
            el('h3', {
              className: 'empty-title',
              textContent: hasFilters ? 'No products match your filters' : 'No products in the catalog yet',
            }),
            el('p', {
              className: 'empty-desc',
              textContent: hasFilters
                ? 'Try loosening your search terms or clear active filters to browse all products.'
                : 'Add your first product to start searching, sorting, and paginating.',
            }),
            actionBtn,
          ]),
        ]),
      ]);
      productsTbody.appendChild(emptyRow);
      return;
    }

    for (const product of state.products) {
      const tr = el('tr', { dataset: { productId: product.id } }, [
        el('td', { className: 'col-id mono', textContent: `#${product.id}` }),
        el('td', { className: 'product-name', textContent: product.name }),
        el('td', { className: 'col-price mono', textContent: formatPrice(product.price) }),
        el('td', {
          className: 'col-category category-text',
          textContent: product.category ? product.category.category_name : '—',
        }),
        el('td', { className: 'col-actions' }, [
          el('div', { className: 'row-actions' }, [
            el('button', {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              textContent: 'Edit',
              onClick: () => openProductModal(product),
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-danger-ghost btn-sm',
              textContent: 'Delete',
              onClick: () => openDeleteModal(product),
            }),
          ]),
        ]),
      ]);
      productsTbody.appendChild(tr);
    }
  }

  function renderPagination() {
    const { page, max_page: maxPage, per_page: perPage } = state.rummage.paginate;
    const maxPageLinks = 5;

    paginationList.textContent = '';

    const addBtn = (label, targetPage, opts) => {
      const li = el('li', null, [
        el('button', {
          type: 'button',
          className: opts && opts.active ? 'page-btn is-active' : 'page-btn',
          disabled: Boolean(opts && opts.disabled),
          'aria-current': opts && opts.active ? 'page' : false,
          textContent: String(label),
          onClick: () => {
            if (opts && opts.perPage !== undefined) {
              state.perPage = opts.perPage;
              state.page = 1;
            } else {
              state.page = targetPage;
            }
            fetchProducts();
          },
        }),
      ]);
      paginationList.appendChild(li);
    };

    addBtn('First', 1, { disabled: page <= 1 });
    addBtn('Previous', Math.max(1, page - 1), { disabled: page <= 1 });

    const half = Math.floor(maxPageLinks / 2);
    let lowerLimit;
    if (page <= half) {
      lowerLimit = 1;
    } else if (page >= maxPage - half) {
      lowerLimit = Math.max(0, maxPage - maxPageLinks) + 1;
    } else {
      lowerLimit = page - half;
    }
    const upperLimit = Math.min(maxPage, lowerLimit + maxPageLinks - 1);

    for (let p = lowerLimit; p <= upperLimit; p++) {
      addBtn(p, p, { active: p === page });
    }

    addBtn('Next', Math.min(maxPage, page + 1), { disabled: page >= maxPage });
    addBtn('Last', maxPage, { disabled: page >= maxPage });
    addBtn('All', 1, { perPage: -1, disabled: perPage === -1 });

    // Per-page segmented buttons
    perPageGroup.querySelectorAll('button[data-per-page]').forEach((btn) => {
      const pp = Number(btn.dataset.perPage);
      btn.classList.toggle('is-active', pp === perPage);
    });
  }

  function renderInspector() {
    const qs = getQueryString();
    const apiPath = qs ? `/api/products?${qs}` : '/api/products';
    const fullUrl = `${window.location.origin}${apiPath}`;
    inspectorApiUrl.textContent = apiPath;
    inspectorCurl.textContent = `curl -s "${fullUrl}"`;

    const payload = state.inspectorTab === 'response'
      ? state.lastApiResponse
      : state.rummage.params;
    inspectorJson.textContent = JSON.stringify(payload, null, 2);
  }

  function renderAll() {
    renderMeta();
    renderCategoryOptions();
    renderSortHeaders();
    renderActiveChips();
    renderTable();
    renderPagination();
    renderInspector();
  }

  function clearAllFiltersAndSorts() {
    state.search.name = '';
    state.search.priceValue = '';
    state.search.priceOp = 'gteq';
    state.search.category = '';
    state.sortFields = [];
    state.page = 1;

    searchNameInput.value = '';
    searchPriceInput.value = '';
    searchPriceOpSelect.value = 'gteq';
    searchCategorySelect.value = '';

    fetchProducts();
  }

  function handleSortClick(field, assoc, ci, shiftKey) {
    const isMulti = state.multiSortMode || shiftKey;
    const assocArr = assoc ? assoc.split(',').filter(Boolean) : [];
    const existingIdx = state.sortFields.findIndex((f) => f.name === field);

    if (isMulti) {
      if (existingIdx === -1) {
        state.sortFields.push({ name: field, order: 'asc', assoc: assocArr, ci });
      } else if (state.sortFields[existingIdx].order === 'asc') {
        state.sortFields[existingIdx].order = 'desc';
      } else {
        state.sortFields.splice(existingIdx, 1);
      }
    } else {
      if (existingIdx === 0 && state.sortFields.length === 1) {
        if (state.sortFields[0].order === 'asc') {
          state.sortFields[0].order = 'desc';
        } else {
          state.sortFields = [];
        }
      } else {
        state.sortFields = [{ name: field, order: 'asc', assoc: assocArr, ci }];
      }
    }

    state.page = 1;
    fetchProducts();
  }

  function toggleInspector(forceState) {
    state.inspectorOpen = typeof forceState === 'boolean' ? forceState : !state.inspectorOpen;
    inspectorPanel.classList.toggle('hidden', !state.inspectorOpen);
    inspectorToggleBtn.classList.toggle('is-active', state.inspectorOpen);
    inspectorToggleBtn.setAttribute('aria-expanded', String(state.inspectorOpen));
    navInspectorBtn.classList.toggle('is-active', state.inspectorOpen);
    if (state.inspectorOpen) {
      renderInspector();
    }
  }

  function applyPreset(presetId) {
    state.page = 1;
    state.perPage = 5;
    if (presetId === 'books-price') {
      state.search = { name: '', priceOp: 'gteq', priceValue: '', category: 'Books' };
      state.sortFields = [{ name: 'price', order: 'asc', assoc: [], ci: false }];
    } else if (presetId === 'over-100') {
      state.search = { name: '', priceOp: 'gt', priceValue: '100', category: '' };
      state.sortFields = [{ name: 'price', order: 'desc', assoc: [], ci: false }];
    } else if (presetId === 'multi-sort') {
      state.search = { name: '', priceOp: 'gteq', priceValue: '', category: '' };
      state.sortFields = [
        { name: 'category_name', order: 'asc', assoc: ['category'], ci: true },
        { name: 'price', order: 'desc', assoc: [], ci: false },
      ];
    }

    searchNameInput.value = state.search.name;
    searchPriceOpSelect.value = state.search.priceOp;
    searchPriceInput.value = state.search.priceValue;
    searchCategorySelect.value = state.search.category;

    fetchProducts();
  }

  // Product modal handlers
  function clearProductErrors() {
    productNameError.textContent = '';
    productPriceError.textContent = '';
    productCategoryError.textContent = '';
    productNameInput.classList.remove('input-error');
    productPriceInput.classList.remove('input-error');
    productCategoryInput.classList.remove('input-error');
  }

  function openProductModal(product) {
    clearProductErrors();
    renderCategoryOptions();
    if (product) {
      productModalTitle.textContent = `Edit Product #${product.id}`;
      productSubmitBtn.textContent = 'Save Changes';
      productIdInput.value = String(product.id);
      productNameInput.value = product.name;
      productPriceInput.value = String(product.price);
      productCategoryInput.value = String(product.category_id);
    } else {
      productModalTitle.textContent = 'Add Product';
      productSubmitBtn.textContent = 'Create Product';
      productIdInput.value = '';
      productNameInput.value = '';
      productPriceInput.value = '';
      if (state.categories.length > 0) {
        productCategoryInput.value = String(state.categories[0].id);
      }
    }
    productModal.showModal();
    productNameInput.focus();
  }

  function openDeleteModal(product) {
    state.pendingDeleteId = product.id;
    deleteProductName.textContent = product.name;
    deleteModal.showModal();
  }

  // Category manager modal
  function renderCategoryManager() {
    categoryManagerList.textContent = '';
    if (state.categories.length === 0) {
      categoryManagerList.appendChild(
        el('div', { className: 'cat-item' }, [
          el('span', { className: 'cat-count', textContent: 'No categories yet. Add one above.' }),
        ]),
      );
      return;
    }

    for (const cat of state.categories) {
      const isEditing = state.editingCategoryId === cat.id;

      if (isEditing) {
        const input = el('input', {
          type: 'text',
          className: 'input cat-edit-input',
          value: cat.category_name,
          maxlength: 60,
          'aria-label': `Rename ${cat.category_name}`,
        });

        const saveRename = async () => {
          categoryModalError.textContent = '';
          try {
            const response = await fetch(`/api/categories/${cat.id}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ category_name: input.value }),
            });
            const payload = await response.json();
            if (!response.ok) {
              categoryModalError.textContent = payload.error || 'Could not rename category.';
              return;
            }
            const wasFiltered = state.search.category.toLowerCase() === cat.category_name.toLowerCase();
            state.editingCategoryId = null;
            if (wasFiltered) {
              state.search.category = payload.data.category_name;
            }
            await refreshCategories();
            await fetchProducts();
            showToast(`Renamed category to "${payload.data.category_name}".`);
          } catch {
            categoryModalError.textContent = 'Network error while renaming category.';
          }
        };

        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            saveRename();
          } else if (e.key === 'Escape') {
            state.editingCategoryId = null;
            renderCategoryManager();
          }
        });

        categoryManagerList.appendChild(
          el('div', { className: 'cat-item' }, [
            el('div', { className: 'cat-info' }, [input]),
            el('div', { className: 'cat-actions' }, [
              el('button', { type: 'button', className: 'btn btn-primary btn-sm', textContent: 'Save', onClick: saveRename }),
              el('button', {
                type: 'button',
                className: 'btn btn-ghost btn-sm',
                textContent: 'Cancel',
                onClick: () => {
                  state.editingCategoryId = null;
                  categoryModalError.textContent = '';
                  renderCategoryManager();
                },
              }),
            ]),
          ]),
        );

        setTimeout(() => input.focus(), 0);
      } else {
        const countLabel = `${cat.product_count} ${cat.product_count === 1 ? 'product' : 'products'}`;
        categoryManagerList.appendChild(
          el('div', { className: 'cat-item' }, [
            el('div', { className: 'cat-info' }, [
              el('span', { className: 'cat-name', textContent: cat.category_name }),
              el('span', { className: 'cat-count tabular-nums', textContent: `· ${countLabel}` }),
            ]),
            el('div', { className: 'cat-actions' }, [
              el('button', {
                type: 'button',
                className: 'btn btn-ghost btn-sm',
                textContent: 'Rename',
                onClick: () => {
                  state.editingCategoryId = cat.id;
                  categoryModalError.textContent = '';
                  renderCategoryManager();
                },
              }),
              el('button', {
                type: 'button',
                className: 'btn btn-danger-ghost btn-sm',
                textContent: 'Delete',
                onClick: async () => {
                  categoryModalError.textContent = '';
                  try {
                    const response = await fetch(`/api/categories/${cat.id}`, { method: 'DELETE' });
                    const payload = await response.json();
                    if (!response.ok) {
                      categoryModalError.textContent = payload.error || 'Could not delete category.';
                      return;
                    }
                    await refreshCategories();
                    showToast(`Deleted category "${cat.category_name}".`);
                  } catch {
                    categoryModalError.textContent = 'Network error while deleting category.';
                  }
                },
              }),
            ]),
          ]),
        );
      }
    }
  }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied to clipboard.`);
    } catch {
      showToast('Clipboard copy failed in this browser context.', true);
    }
  }

  // Event listeners
  let filterDebounceTimer = null;
  function scheduleFilterFetch() {
    clearTimeout(filterDebounceTimer);
    filterDebounceTimer = setTimeout(() => {
      state.page = 1;
      fetchProducts();
    }, 150);
  }

  searchNameInput.addEventListener('input', () => {
    state.search.name = searchNameInput.value;
    scheduleFilterFetch();
  });

  searchPriceOpSelect.addEventListener('change', () => {
    state.search.priceOp = searchPriceOpSelect.value;
    if (state.search.priceValue.trim() !== '') {
      state.page = 1;
      fetchProducts();
    }
  });

  searchPriceInput.addEventListener('input', () => {
    state.search.priceValue = searchPriceInput.value;
    scheduleFilterFetch();
  });

  searchCategorySelect.addEventListener('change', () => {
    state.search.category = searchCategorySelect.value;
    state.page = 1;
    fetchProducts();
  });

  document.getElementById('filterForm').addEventListener('submit', (e) => {
    e.preventDefault();
    state.page = 1;
    fetchProducts();
  });

  clearFiltersBtn.addEventListener('click', clearAllFiltersAndSorts);
  errorDismissBtn.addEventListener('click', clearError);

  document.querySelectorAll('[data-sort-field]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      handleSortClick(
        btn.dataset.sortField,
        btn.dataset.sortAssoc || '',
        btn.dataset.sortCi === 'true',
        e.shiftKey,
      );
    });
  });

  perPageGroup.querySelectorAll('button[data-per-page]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.perPage = Number(btn.dataset.perPage);
      state.page = 1;
      fetchProducts();
    });
  });

  multiSortToggleBtn.addEventListener('click', () => {
    state.multiSortMode = !state.multiSortMode;
    multiSortToggleBtn.classList.toggle('is-active', state.multiSortMode);
    multiSortToggleBtn.setAttribute('aria-pressed', String(state.multiSortMode));
    showToast(state.multiSortMode ? 'Multi-sort mode enabled.' : 'Single-column sort mode.');
  });

  inspectorToggleBtn.addEventListener('click', () => toggleInspector());
  navInspectorBtn.addEventListener('click', () => toggleInspector());

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
  });

  document.querySelectorAll('[data-inspector-tab]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      state.inspectorTab = tabBtn.dataset.inspectorTab;
      document.querySelectorAll('[data-inspector-tab]').forEach((b) => {
        const active = b === tabBtn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
      });
      renderInspector();
    });
  });

  document.getElementById('copyUrlBtn').addEventListener('click', () => {
    const qs = getQueryString();
    copyText(`${window.location.origin}/api/products${qs ? '?' + qs : ''}`, 'API URL');
  });
  document.getElementById('copyCurlBtn').addEventListener('click', () => {
    copyText(inspectorCurl.textContent || '', 'cURL command');
  });
  document.getElementById('copyJsonBtn').addEventListener('click', () => {
    copyText(inspectorJson.textContent || '', 'JSON payload');
  });

  themeToggleBtn.addEventListener('click', () => {
    const isDark = document.documentElement.classList.toggle('dark');
    try {
      localStorage.setItem('rummage-theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
    syncThemeIcons();
  });

  document.getElementById('addProductBtn').addEventListener('click', () => openProductModal(null));

  navCategoriesBtn.addEventListener('click', async () => {
    categoryModalError.textContent = '';
    state.editingCategoryId = null;
    try {
      await refreshCategories();
    } catch (err) {
      categoryModalError.textContent = err instanceof Error ? err.message : 'Unable to refresh categories.';
    }
    categoriesModal.showModal();
  });

  document.getElementById('resetDemoBtn').addEventListener('click', async () => {
    try {
      const response = await fetch('/api/reset', { method: 'POST' });
      if (!response.ok) throw new Error('Failed to reset demo data.');
      await refreshCategories();
      clearAllFiltersAndSorts();
      showToast('Demo catalog restored to default items.');
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not reset demo data.');
    }
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const modal = document.getElementById(btn.dataset.closeModal);
      if (modal && modal.close) modal.close();
    });
  });

  // Close dialogs on backdrop click
  [productModal, deleteModal, categoriesModal].forEach((dialog) => {
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close();
    });
  });

  productForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearProductErrors();

    const id = productIdInput.value;
    const payload = {
      name: productNameInput.value.trim(),
      price: productPriceInput.value,
      category_id: Number(productCategoryInput.value),
    };

    productSubmitBtn.disabled = true;
    try {
      const response = await fetch(id ? `/api/products/${id}` : '/api/products', {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) {
        if (result.field === 'name') {
          productNameError.textContent = result.error;
          productNameInput.classList.add('input-error');
        } else if (result.field === 'price') {
          productPriceError.textContent = result.error;
          productPriceInput.classList.add('input-error');
        } else if (result.field === 'category_id') {
          productCategoryError.textContent = result.error;
          productCategoryInput.classList.add('input-error');
        } else {
          productNameError.textContent = result.error || 'Could not save product.';
        }
        return;
      }

      productModal.close();
      await refreshCategories();
      await fetchProducts();
      showToast(id ? `Updated "${result.data.name}".` : `Created "${result.data.name}".`);
    } catch {
      productNameError.textContent = 'Network error while saving product.';
    } finally {
      productSubmitBtn.disabled = false;
    }
  });

  confirmDeleteBtn.addEventListener('click', async () => {
    if (!state.pendingDeleteId) return;
    const id = state.pendingDeleteId;
    confirmDeleteBtn.disabled = true;
    try {
      const response = await fetch(`/api/products/${id}`, { method: 'DELETE' });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'Failed to delete product.');
      }
      deleteModal.close();
      state.pendingDeleteId = null;
      await refreshCategories();
      await fetchProducts();
      showToast(`Deleted "${result.data.name}".`);
    } catch (err) {
      deleteModal.close();
      showError(err instanceof Error ? err.message : 'Unable to delete product.');
    } finally {
      confirmDeleteBtn.disabled = false;
    }
  });

  createCategoryForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    categoryModalError.textContent = '';
    const name = newCategoryNameInput.value.trim();
    if (!name) {
      categoryModalError.textContent = 'Category name cannot be empty.';
      return;
    }
    try {
      const response = await fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category_name: name }),
      });
      const result = await response.json();
      if (!response.ok) {
        categoryModalError.textContent = result.error || 'Could not create category.';
        return;
      }
      newCategoryNameInput.value = '';
      await refreshCategories();
      showToast(`Added category "${result.data.category_name}".`);
    } catch {
      categoryModalError.textContent = 'Network error while adding category.';
    }
  });

  // Initial render
  syncThemeIcons();
  renderAll();
})();
