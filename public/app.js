(function () {
  'use strict';

  const initialEl = document.getElementById('initialState');
  const initialState = initialEl ? JSON.parse(initialEl.textContent || '{}') : {};
  const SAVED_VIEWS_KEY = 'rummage-saved-views';
  const COLUMNS_STORAGE_KEY = 'rummage-columns-v1';

  const DEFAULT_COLUMNS = [
    { key: 'id', label: 'ID', visible: true, locked: false, sortField: 'id', className: 'col-id' },
    { key: 'sku', label: 'SKU', visible: true, locked: false, sortField: 'sku', className: 'col-sku' },
    { key: 'name', label: 'Name', visible: true, locked: true, sortField: 'name', sortCi: true, className: 'product-name' },
    { key: 'price', label: 'Price', visible: true, locked: false, sortField: 'price', className: 'col-price' },
    { key: 'stock', label: 'Stock', visible: true, locked: false, sortField: 'stock', className: 'col-stock' },
    { key: 'status', label: 'Status', visible: true, locked: false, sortField: 'status', className: 'col-status' },
    { key: 'category', label: 'Category', visible: true, locked: false, sortField: 'category_name', sortAssoc: 'category', sortCi: true, className: 'col-category' },
    { key: 'actions', label: 'Actions', visible: true, locked: true, className: 'col-actions' },
  ];

  function normalizeColumns(raw) {
    const byKey = new Map(DEFAULT_COLUMNS.map((c) => [c.key, { ...c }]));
    const result = [];
    const seen = new Set();
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (!item || typeof item.key !== 'string') continue;
        const base = byKey.get(item.key);
        if (!base || seen.has(item.key)) continue;
        seen.add(item.key);
        result.push({
          ...base,
          visible: base.locked ? true : item.visible !== false,
        });
      }
    }
    for (const def of DEFAULT_COLUMNS) {
      if (!seen.has(def.key)) {
        result.push({ ...def });
      }
    }
    return result;
  }

  function encodeViewState(viewObj) {
    const json = JSON.stringify(viewObj);
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeViewState(token) {
    try {
      let b64 = String(token).replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const parsed = JSON.parse(new TextDecoder().decode(bytes));
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  const state = {
    products: initialState.products || [],
    categories: initialState.categories || [],
    rummage: initialState.rummage || {
      params: { search: {}, rules: [], logic: 'and', sort: {}, paginate: {} },
      search: {},
      rules: [],
      logic: 'and',
      sort: { name: '', order: '', fields: [] },
      paginate: { page: 1, per_page: 5, max_page: 1, total_count: 0 },
      summary: {
        count: 0,
        avg_price: 0,
        min_price: 0,
        max_price: 0,
        total_stock: 0,
        active_count: 0,
        low_stock_threshold: 5,
        low_stock_count: 0,
        out_of_stock_count: 0,
        category_breakdown: [],
      },
    },
    queryString: initialState.queryString || '',
    elixirSnippet: initialState.elixirSnippet || '',
    undoCount: Number(initialState.undo_available || 0),
    undoLabel: initialState.undo_label || null,
    lowStockThreshold: Number(initialState.rummage?.summary?.low_stock_threshold ?? 5),
    columns: normalizeColumns(null),
    columnsPopoverOpen: false,
    search: {
      name: '',
      priceOp: 'gteq',
      priceValue: '',
      category: '',
      status: '',
    },
    rules: [],
    logic: 'and',
    rulesOpen: false,
    sortFields: [],
    page: 1,
    perPage: 5,
    multiSortMode: false,
    themeAdapter: document.documentElement.getAttribute('data-adapter') || 'modern',
    inspectorOpen: false,
    inspectorTab: 'params',
    lastApiResponse: null,
    runnerResult: {
      statusText: 'Ready to execute /api/... request',
      latencyText: '',
      ok: true,
      payloadText: '',
    },
    selectedIds: new Set(),
    savedViews: [],
    pendingDeleteMode: null, // { type: 'single', id, name } | { type: 'bulk', ids }
    editingCategoryId: null,
    activeDrawerProduct: null,
    importFormat: 'csv',
    pendingShareHydrate: false,
    requestSeq: 0,
  };

  function hydrateFromInitial() {
    const s = state.rummage.search || {};
    if (s.name && s.name.search_term !== undefined) state.search.name = String(s.name.search_term);
    if (s.price && s.price.search_term !== undefined) {
      state.search.priceValue = String(s.price.search_term);
      state.search.priceOp = s.price.search_type || 'eq';
    }
    if (s.category_name && s.category_name.search_term !== undefined) state.search.category = String(s.category_name.search_term);
    if (s.status && s.status.search_term !== undefined) state.search.status = String(s.status.search_term);

    if (Array.isArray(state.rummage.rules) && state.rummage.rules.length > 0) {
      state.rules = state.rummage.rules.map((r) => ({
        field: r.field || 'name',
        search_type: r.search_type || 'ilike',
        search_term: r.search_term || '',
      }));
      state.rulesOpen = true;
    }
    state.logic = state.rummage.logic === 'or' ? 'or' : 'and';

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
      summary: state.rummage.summary,
      queryString: state.queryString,
    };

    try {
      const rawViews = localStorage.getItem(SAVED_VIEWS_KEY);
      if (rawViews) {
        const parsed = JSON.parse(rawViews);
        if (Array.isArray(parsed)) state.savedViews = parsed;
      }
      const rawCols = localStorage.getItem(COLUMNS_STORAGE_KEY);
      if (rawCols) {
        state.columns = normalizeColumns(JSON.parse(rawCols));
      }
    } catch {
      // ignore storage errors
    }

    try {
      const urlParams = new URLSearchParams(window.location.search);
      const sharedToken = urlParams.get('view');
      if (sharedToken) {
        const shared = decodeViewState(sharedToken);
        if (shared) {
          if (shared.search && typeof shared.search === 'object') {
            state.search = {
              name: String(shared.search.name || ''),
              priceOp: String(shared.search.priceOp || 'gteq'),
              priceValue: String(shared.search.priceValue || ''),
              category: String(shared.search.category || ''),
              status: String(shared.search.status || ''),
            };
          }
          if (Array.isArray(shared.rules)) {
            state.rules = shared.rules.map((r) => ({
              field: r.field || 'name',
              search_type: r.search_type || 'ilike',
              search_term: String(r.search_term || ''),
            }));
            state.rulesOpen = state.rules.length > 0;
          }
          if (shared.logic === 'or' || shared.logic === 'and') {
            state.logic = shared.logic;
          }
          if (Array.isArray(shared.sortFields)) {
            state.sortFields = shared.sortFields.map((f) => ({
              name: f.name,
              order: f.order === 'desc' ? 'desc' : 'asc',
              assoc: Array.isArray(f.assoc) ? f.assoc : [],
              ci: Boolean(f.ci),
            }));
          }
          if (shared.perPage !== undefined) {
            state.perPage = Number(shared.perPage) || 5;
          }
          if (shared.lowStockThreshold !== undefined) {
            const t = Number(shared.lowStockThreshold);
            if (Number.isFinite(t) && t >= 0) state.lowStockThreshold = Math.min(Math.floor(t), 1000);
          }
          if (Array.isArray(shared.columns)) {
            state.columns = normalizeColumns(shared.columns);
          }
          state.page = 1;
          state.pendingShareHydrate = true;
        }
      }
    } catch {
      // ignore invalid URL view token
    }
  }
  hydrateFromInitial();

  // Safe DOM builder (uses textContent exclusively for text nodes)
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
        } else if (key === 'checked' && value === true) {
          node.checked = true;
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
  const searchStatusSelect = document.getElementById('searchStatus');
  const toggleRulesBtn = document.getElementById('toggleRulesBtn');
  const rulesBuilder = document.getElementById('rulesBuilder');
  const rulesList = document.getElementById('rulesList');
  const addRuleBtn = document.getElementById('addRuleBtn');
  const clearFiltersBtn = document.getElementById('clearFiltersBtn');
  const activeChipsRow = document.getElementById('activeChipsRow');

  const metaCount = document.getElementById('metaCount');
  const metaCategories = document.getElementById('metaCategories');
  const metaPage = document.getElementById('metaPage');
  const summaryCount = document.getElementById('summaryCount');
  const summaryAvgPrice = document.getElementById('summaryAvgPrice');
  const summaryRange = document.getElementById('summaryRange');
  const summaryStock = document.getElementById('summaryStock');
  const summaryActive = document.getElementById('summaryActive');
  const lowStockThresholdInput = document.getElementById('lowStockThresholdInput');
  const summaryLowStockBtn = document.getElementById('summaryLowStockBtn');
  const summaryLowStock = document.getElementById('summaryLowStock');
  const summaryOutOfStock = document.getElementById('summaryOutOfStock');

  const categoryChartBar = document.getElementById('categoryChartBar');
  const categoryChartLegend = document.getElementById('categoryChartLegend');
  const clearCategoryChartBtn = document.getElementById('clearCategoryChartBtn');

  const savedViewsList = document.getElementById('savedViewsList');
  const shareViewBtn = document.getElementById('shareViewBtn');
  const saveViewBtn = document.getElementById('saveViewBtn');
  const saveViewModal = document.getElementById('saveViewModal');
  const saveViewForm = document.getElementById('saveViewForm');
  const savedViewNameInput = document.getElementById('savedViewNameInput');
  const savedViewError = document.getElementById('savedViewError');

  const bulkBar = document.getElementById('bulkBar');
  const bulkInfo = document.getElementById('bulkInfo');
  const bulkCategorySelect = document.getElementById('bulkCategorySelect');
  const bulkReassignBtn = document.getElementById('bulkReassignBtn');
  const bulkStatusSelect = document.getElementById('bulkStatusSelect');
  const bulkStatusBtn = document.getElementById('bulkStatusBtn');
  const bulkDeleteBtn = document.getElementById('bulkDeleteBtn');
  const bulkClearBtn = document.getElementById('bulkClearBtn');
  let selectAllCheckbox = document.getElementById('selectAllCheckbox');

  const tableSummary = document.getElementById('tableSummary');
  const tablePanel = document.getElementById('tablePanel');
  const productsThead = document.getElementById('productsThead');
  const productsTbody = document.getElementById('productsTbody');
  const paginationList = document.getElementById('paginationList');
  const perPageGroup = document.getElementById('perPageGroup');

  const columnsBtn = document.getElementById('columnsBtn');
  const columnsPopover = document.getElementById('columnsPopover');
  const columnsPopoverList = document.getElementById('columnsPopoverList');
  const resetColumnsBtn = document.getElementById('resetColumnsBtn');

  const undoBtn = document.getElementById('undoBtn');
  const themeAdapterSelect = document.getElementById('themeAdapterSelect');
  const multiSortToggleBtn = document.getElementById('multiSortToggleBtn');
  const inspectorToggleBtn = document.getElementById('inspectorToggleBtn');
  const navInspectorBtn = document.getElementById('navInspectorBtn');
  const navCategoriesBtn = document.getElementById('navCategoriesBtn');
  const inspectorPanel = document.getElementById('inspectorPanel');
  const inspectorApiUrl = document.getElementById('inspectorApiUrl');
  const inspectorCurl = document.getElementById('inspectorCurl');
  const inspectorJson = document.getElementById('inspectorJson');

  const runnerControls = document.getElementById('runnerControls');
  const runnerMethodSelect = document.getElementById('runnerMethodSelect');
  const runnerPathInput = document.getElementById('runnerPathInput');
  const runnerFillCurrentBtn = document.getElementById('runnerFillCurrentBtn');
  const runnerSendBtn = document.getElementById('runnerSendBtn');
  const runnerBodyWrap = document.getElementById('runnerBodyWrap');
  const runnerBodyInput = document.getElementById('runnerBodyInput');
  const runnerStatusText = document.getElementById('runnerStatusText');
  const runnerLatencyText = document.getElementById('runnerLatencyText');

  const themeToggleBtn = document.getElementById('themeToggleBtn');
  const themeIconMoon = document.getElementById('themeIconMoon');
  const themeIconSun = document.getElementById('themeIconSun');

  const errorBanner = document.getElementById('errorBanner');
  const errorBannerText = document.getElementById('errorBannerText');
  const errorDismissBtn = document.getElementById('errorDismissBtn');

  const drawerBackdrop = document.getElementById('drawerBackdrop');
  const detailDrawer = document.getElementById('detailDrawer');
  const drawerTitle = document.getElementById('drawerTitle');
  const drawerSubtitle = document.getElementById('drawerSubtitle');
  const drawerSpecs = document.getElementById('drawerSpecs');
  const drawerHistory = document.getElementById('drawerHistory');
  const closeDrawerBtn = document.getElementById('closeDrawerBtn');
  const drawerCloseFooterBtn = document.getElementById('drawerCloseFooterBtn');
  const drawerEditBtn = document.getElementById('drawerEditBtn');

  const productModal = document.getElementById('productModal');
  const productForm = document.getElementById('productForm');
  const productModalTitle = document.getElementById('productModalTitle');
  const productIdInput = document.getElementById('productIdInput');
  const productNameInput = document.getElementById('productNameInput');
  const productSkuInput = document.getElementById('productSkuInput');
  const productPriceInput = document.getElementById('productPriceInput');
  const productStockInput = document.getElementById('productStockInput');
  const productStatusInput = document.getElementById('productStatusInput');
  const productCategoryInput = document.getElementById('productCategoryInput');
  const productNameError = document.getElementById('productNameError');
  const productSkuError = document.getElementById('productSkuError');
  const productPriceError = document.getElementById('productPriceError');
  const productStockError = document.getElementById('productStockError');
  const productStatusError = document.getElementById('productStatusError');
  const productCategoryError = document.getElementById('productCategoryError');
  const productSubmitBtn = document.getElementById('productSubmitBtn');

  const deleteModal = document.getElementById('deleteModal');
  const deleteModalTitle = document.getElementById('deleteModalTitle');
  const deleteModalMessage = document.getElementById('deleteModalMessage');
  const confirmDeleteBtn = document.getElementById('confirmDeleteBtn');

  const categoriesModal = document.getElementById('categoriesModal');
  const createCategoryForm = document.getElementById('createCategoryForm');
  const newCategoryNameInput = document.getElementById('newCategoryNameInput');
  const categoryModalError = document.getElementById('categoryModalError');
  const categoryManagerList = document.getElementById('categoryManagerList');

  const importModal = document.getElementById('importModal');
  const importForm = document.getElementById('importForm');
  const importFileInput = document.getElementById('importFileInput');
  const importContentInput = document.getElementById('importContentInput');
  const importResultBox = document.getElementById('importResultBox');
  const importSubmitBtn = document.getElementById('importSubmitBtn');

  const shortcutsModal = document.getElementById('shortcutsModal');
  const toastContainer = document.getElementById('toastContainer');

  const PRICE_OP_LABELS = {
    eq: '=',
    gt: '>',
    gteq: '>=',
    lt: '<',
    lteq: '<=',
    ilike: 'contains',
    like: 'contains (exact)',
  };

  const FIELD_LABELS = {
    id: 'ID',
    sku: 'SKU',
    name: 'Name',
    price: 'Price',
    stock: 'Stock',
    status: 'Status',
    category_name: 'Category',
  };

  function syncUndoMeta(payload) {
    if (payload && payload.undo_available !== undefined) {
      state.undoCount = Number(payload.undo_available) || 0;
      state.undoLabel = payload.undo_label || null;
    }
    undoBtn.disabled = state.undoCount === 0;
    undoBtn.title = state.undoLabel
      ? `Undo: ${state.undoLabel} (U)`
      : 'Undo last catalog change (U)';
  }

  async function performUndo() {
    undoBtn.disabled = true;
    try {
      const response = await fetch('/api/undo', { method: 'POST' });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Nothing to undo.');
      }
      state.selectedIds.clear();
      syncUndoMeta(payload);
      await refreshCategories();
      await fetchProducts();
      showToast(`Undid: ${payload.label}`);
    } catch (err) {
      syncUndoMeta();
      showToast(err instanceof Error ? err.message : 'Unable to undo.', true);
    }
  }

  function showToast(message, optsOrIsError) {
    const isError = typeof optsOrIsError === 'boolean' ? optsOrIsError : Boolean(optsOrIsError && optsOrIsError.isError);
    const undoable = Boolean(typeof optsOrIsError === 'object' && optsOrIsError && optsOrIsError.undoable && state.undoCount > 0);

    const children = [el('span', { textContent: message })];
    let timerId = null;

    const toast = el('div', { className: isError ? 'toast is-error' : 'toast' }, children);
    if (undoable) {
      const undoToastBtn = el('button', {
        type: 'button',
        className: 'toast-undo-btn',
        textContent: 'Undo',
        onClick: () => {
          if (timerId) clearTimeout(timerId);
          toast.remove();
          performUndo();
        },
      });
      toast.appendChild(undoToastBtn);
    }

    toastContainer.appendChild(toast);
    timerId = setTimeout(() => toast.remove(), undoable ? 5000 : 3200);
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

  function formatTime(iso) {
    try {
      const date = new Date(iso);
      return date.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  }

  function syncThemeIcons() {
    const isDark = document.documentElement.classList.contains('dark');
    themeIconMoon.classList.toggle('hidden', isDark);
    themeIconSun.classList.toggle('hidden', !isDark);
    themeToggleBtn.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
  }

  function toggleDarkMode() {
    const isDark = document.documentElement.classList.toggle('dark');
    try {
      localStorage.setItem('rummage-theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
    syncThemeIcons();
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
    if (state.search.status.trim()) {
      search.status = {
        search_type: 'eq',
        search_term: state.search.status.trim(),
      };
    }

    const activeRules = state.rules
      .filter((r) => r.search_term !== undefined && String(r.search_term).trim() !== '')
      .map((r) => ({
        field: r.field,
        search_type: r.search_type,
        search_term: String(r.search_term).trim(),
        ...(r.field === 'category_name' ? { assoc: ['category'] } : {}),
      }));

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

    return {
      search,
      ...(activeRules.length > 0 ? { logic: state.logic, rules: activeRules } : {}),
      sort,
      paginate: {
        page: state.page,
        per_page: state.perPage,
      },
    };
  }

  function serializeParams(obj, prefix) {
    const pairs = [];
    for (const [key, value] of Object.entries(obj)) {
      if (value === undefined || value === null || value === '') continue;
      if (Array.isArray(value) && value.length === 0) continue;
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
    const extraParams = [
      `adapter=${encodeURIComponent(state.themeAdapter)}`,
      `low_stock_threshold=${encodeURIComponent(String(state.lowStockThreshold))}`,
    ].join('&');
    const apiUrl = qs ? `/api/products?${qs}&${extraParams}` : `/api/products?${extraParams}`;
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
      state.elixirSnippet = payload.elixirSnippet || '';
      state.page = state.rummage.paginate.page;
      state.perPage = state.rummage.paginate.per_page;
      state.lastApiResponse = payload;
      syncUndoMeta(payload);

      if (state.activeDrawerProduct) {
        const updated = state.products.find((p) => p.id === state.activeDrawerProduct.id);
        if (updated) {
          state.activeDrawerProduct = updated;
          renderDrawerContent(updated);
        }
      }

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
    syncUndoMeta(payload);
    renderCategoryOptions();
    renderCategoryManager();
    renderMetaAndSummary();
  }

  function renderMetaAndSummary() {
    const { total_count, page, max_page } = state.rummage.paginate;
    const sum = state.rummage.summary || {
      count: total_count,
      avg_price: 0,
      min_price: 0,
      max_price: 0,
      total_stock: 0,
      active_count: 0,
      low_stock_threshold: state.lowStockThreshold,
      low_stock_count: 0,
      out_of_stock_count: 0,
      category_breakdown: [],
    };

    metaCount.textContent = `${total_count} ${total_count === 1 ? 'product' : 'products'}`;
    metaCategories.textContent = `${state.categories.length} ${state.categories.length === 1 ? 'category' : 'categories'}`;
    metaPage.textContent = `Page ${page} of ${max_page}`;

    summaryCount.textContent = String(sum.count);
    summaryAvgPrice.textContent = sum.count > 0 ? formatPrice(sum.avg_price) : '—';
    summaryRange.textContent = sum.count > 0 ? `${formatPrice(sum.min_price)} – ${formatPrice(sum.max_price)}` : '—';
    summaryStock.textContent = String(sum.total_stock);
    summaryActive.textContent = String(sum.active_count);

    if (document.activeElement !== lowStockThresholdInput) {
      lowStockThresholdInput.value = String(state.lowStockThreshold);
    }
    const lowCount = Number(sum.low_stock_count || 0);
    const outCount = Number(sum.out_of_stock_count || 0);
    summaryLowStock.textContent = String(lowCount);
    summaryLowStock.className = outCount > 0 ? 'stock-zero' : lowCount > 0 ? 'stock-low' : '';
    summaryOutOfStock.textContent = outCount > 0 ? `(${outCount} out)` : '';

    tableSummary.textContent = '';
    tableSummary.appendChild(document.createTextNode('Showing '));
    tableSummary.appendChild(el('strong', { className: 'tabular-nums', textContent: String(state.products.length) }));
    tableSummary.appendChild(document.createTextNode(' of '));
    tableSummary.appendChild(el('strong', { className: 'tabular-nums', textContent: String(total_count) }));
    tableSummary.appendChild(document.createTextNode(total_count === 1 ? ' product' : ' products'));
  }

  function renderCategoryChart() {
    const breakdown = state.rummage.summary?.category_breakdown || [];
    const activeCat = state.search.category.trim().toLowerCase();
    clearCategoryChartBtn.classList.toggle('hidden', !activeCat);

    categoryChartBar.textContent = '';
    categoryChartLegend.textContent = '';

    if (breakdown.length === 0) {
      categoryChartLegend.appendChild(
        el('span', { className: 'table-hint', textContent: 'No category breakdown for current filter.' }),
      );
      return;
    }

    const total = breakdown.reduce((acc, item) => acc + item.count, 0) || 1;
    breakdown.forEach((item, idx) => {
      const colorCls = `cat-color-${idx % 7}`;
      const isMatch = activeCat && item.category_name.toLowerCase() === activeCat;
      const isDimmed = Boolean(activeCat && !isMatch);
      const pct = Math.round((item.count / total) * 100);

      const segBtn = el('button', {
        type: 'button',
        className: `cat-bar-seg ${colorCls}${isDimmed ? ' is-dimmed' : ''}`,
        title: `${item.category_name}: ${item.count} (${pct}%) — click to filter`,
        'aria-label': `Filter by ${item.category_name} (${item.count} items)`,
        onClick: () => {
          state.search.category = isMatch ? '' : item.category_name;
          searchCategorySelect.value = state.search.category;
          state.page = 1;
          fetchProducts();
        },
      });
      segBtn.style.flex = String(item.count);
      categoryChartBar.appendChild(segBtn);

      categoryChartLegend.appendChild(
        el('button', {
          type: 'button',
          className: `cat-legend-item${isMatch ? ' is-active' : ''}${isDimmed ? ' is-dimmed' : ''}`,
          onClick: () => {
            state.search.category = isMatch ? '' : item.category_name;
            searchCategorySelect.value = state.search.category;
            state.page = 1;
            fetchProducts();
          },
        }, [
          el('span', { className: `cat-swatch ${colorCls}`, 'aria-hidden': 'true' }),
          el('span', { textContent: item.category_name }),
          el('span', { className: 'cat-count mono', textContent: `· ${item.count} (${pct}%)` }),
        ]),
      );
    });
  }

  function renderCategoryOptions() {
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

    const currentProductCat = productCategoryInput.value;
    productCategoryInput.textContent = '';
    for (const cat of state.categories) {
      productCategoryInput.appendChild(
        el('option', {
          value: String(cat.id),
          selected: String(cat.id) === currentProductCat ? 'selected' : false,
          textContent: cat.category_name,
        }),
      );
    }

    const currentBulkCat = bulkCategorySelect.value;
    bulkCategorySelect.textContent = '';
    for (const cat of state.categories) {
      bulkCategorySelect.appendChild(
        el('option', {
          value: String(cat.id),
          selected: String(cat.id) === currentBulkCat ? 'selected' : false,
          textContent: cat.category_name,
        }),
      );
    }
  }

  function currentSnapshotPayload(name) {
    return {
      ...(name ? { name } : {}),
      search: { ...state.search },
      rules: state.rules.map((r) => ({ ...r })),
      logic: state.logic,
      sortFields: state.sortFields.map((s) => ({ ...s })),
      perPage: state.perPage,
      lowStockThreshold: state.lowStockThreshold,
      columns: state.columns.map((c) => ({ key: c.key, visible: c.visible })),
    };
  }

  function buildShareUrl(viewObj) {
    const token = encodeViewState(viewObj);
    return `${window.location.origin}/products?view=${encodeURIComponent(token)}`;
  }

  function renderSavedViews() {
    savedViewsList.textContent = '';
    savedViewsList.appendChild(el('span', { className: 'chips-label', textContent: 'Saved views:' }));

    if (state.savedViews.length === 0) {
      savedViewsList.appendChild(
        el('span', { className: 'table-hint', textContent: 'None saved yet.' }),
      );
      return;
    }

    state.savedViews.forEach((view, idx) => {
      const wrapper = el('div', { className: 'saved-view-btn' }, [
        el('button', {
          type: 'button',
          style: 'background:transparent;border:0;padding:0;cursor:pointer;font-weight:500;',
          textContent: view.name,
          onClick: () => applySavedView(view),
        }),
        el('button', {
          type: 'button',
          className: 'saved-view-share',
          title: `Copy shareable link for "${view.name}"`,
          'aria-label': `Share view ${view.name}`,
          textContent: 'Share',
          onClick: (e) => {
            e.stopPropagation();
            copyText(buildShareUrl(view), `Share link for "${view.name}"`);
          },
        }),
        el('button', {
          type: 'button',
          className: 'saved-view-del',
          title: `Delete saved view "${view.name}"`,
          'aria-label': `Delete saved view ${view.name}`,
          textContent: '×',
          onClick: (e) => {
            e.stopPropagation();
            state.savedViews.splice(idx, 1);
            persistSavedViews();
            renderSavedViews();
            showToast(`Removed view "${view.name}".`);
          },
        }),
      ]);
      savedViewsList.appendChild(wrapper);
    });
  }

  function persistSavedViews() {
    try {
      localStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(state.savedViews));
    } catch {
      // ignore storage errors
    }
  }

  function persistColumns() {
    try {
      localStorage.setItem(
        COLUMNS_STORAGE_KEY,
        JSON.stringify(state.columns.map((c) => ({ key: c.key, visible: c.visible }))),
      );
    } catch {
      // ignore storage errors
    }
  }

  function applySavedView(view) {
    state.search = {
      name: view.search?.name || '',
      priceOp: view.search?.priceOp || 'gteq',
      priceValue: view.search?.priceValue || '',
      category: view.search?.category || '',
      status: view.search?.status || '',
    };
    state.rules = Array.isArray(view.rules) ? view.rules.map((r) => ({ ...r })) : [];
    state.logic = view.logic === 'or' ? 'or' : 'and';
    state.rulesOpen = state.rules.length > 0;
    state.sortFields = Array.isArray(view.sortFields) ? view.sortFields.map((s) => ({ ...s })) : [];
    state.perPage = view.perPage || 5;
    if (view.lowStockThreshold !== undefined) {
      state.lowStockThreshold = Number(view.lowStockThreshold) || 5;
    }
    if (Array.isArray(view.columns)) {
      state.columns = normalizeColumns(view.columns);
      persistColumns();
    }
    state.page = 1;

    syncFilterInputs();
    renderRulesBuilder();
    fetchProducts();
    showToast(`Applied view "${view.name}".`);
  }

  function syncFilterInputs() {
    searchNameInput.value = state.search.name;
    searchPriceOpSelect.value = state.search.priceOp;
    searchPriceInput.value = state.search.priceValue;
    searchCategorySelect.value = state.search.category;
    searchStatusSelect.value = state.search.status;
  }

  function renderRulesBuilder() {
    rulesBuilder.classList.toggle('hidden', !state.rulesOpen);
    toggleRulesBtn.classList.toggle('is-active', state.rulesOpen);
    toggleRulesBtn.setAttribute('aria-expanded', String(state.rulesOpen));

    document.querySelectorAll('[data-logic]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.logic === state.logic);
    });

    rulesList.textContent = '';
    if (state.rules.length === 0) {
      rulesList.appendChild(
        el('div', { className: 'table-hint', textContent: 'No custom rules yet. Click "Add rule" to combine multiple conditions with AND/OR.' }),
      );
      return;
    }

    state.rules.forEach((rule, idx) => {
      const fieldSelect = el('select', {
        className: 'select',
        'aria-label': 'Rule field',
        onChange: () => {
          rule.field = fieldSelect.value;
          scheduleFilterFetch();
        },
      }, [
        el('option', { value: 'name', textContent: 'Product name' }),
        el('option', { value: 'sku', textContent: 'SKU' }),
        el('option', { value: 'price', textContent: 'Price' }),
        el('option', { value: 'stock', textContent: 'Stock' }),
        el('option', { value: 'status', textContent: 'Status' }),
        el('option', { value: 'category_name', textContent: 'Category' }),
      ]);
      fieldSelect.value = rule.field;

      const opSelect = el('select', {
        className: 'select',
        'aria-label': 'Rule operator',
        onChange: () => {
          rule.search_type = opSelect.value;
          scheduleFilterFetch();
        },
      }, [
        el('option', { value: 'ilike', textContent: 'contains' }),
        el('option', { value: 'eq', textContent: 'equals (=)' }),
        el('option', { value: 'gt', textContent: 'greater than (>)' }),
        el('option', { value: 'gteq', textContent: 'at least (>=)' }),
        el('option', { value: 'lt', textContent: 'less than (<)' }),
        el('option', { value: 'lteq', textContent: 'at most (<=)' }),
      ]);
      opSelect.value = rule.search_type;

      const valueInput = el('input', {
        type: 'text',
        className: 'input',
        placeholder: 'Value...',
        value: rule.search_term,
        'aria-label': 'Rule value',
        onInput: () => {
          rule.search_term = valueInput.value;
          scheduleFilterFetch();
        },
      });

      const removeBtn = el('button', {
        type: 'button',
        className: 'btn btn-danger-ghost btn-sm',
        textContent: 'Remove',
        onClick: () => {
          state.rules.splice(idx, 1);
          renderRulesBuilder();
          state.page = 1;
          fetchProducts();
        },
      });

      rulesList.appendChild(el('div', { className: 'rule-row' }, [fieldSelect, opSelect, valueInput, removeBtn]));
    });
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
    if (state.search.status.trim()) {
      chips.push({
        label: `Status: ${state.search.status}`,
        onRemove: () => {
          state.search.status = '';
          searchStatusSelect.value = '';
          state.page = 1;
          fetchProducts();
        },
      });
    }

    state.rules.forEach((rule, idx) => {
      if (!String(rule.search_term || '').trim()) return;
      chips.push({
        label: `${FIELD_LABELS[rule.field] || rule.field} ${PRICE_OP_LABELS[rule.search_type] || rule.search_type} "${rule.search_term}"`,
        onRemove: () => {
          state.rules.splice(idx, 1);
          renderRulesBuilder();
          state.page = 1;
          fetchProducts();
        },
      });
    });

    state.sortFields.forEach((f, idx) => {
      const prefix = state.sortFields.length > 1 ? `Sort ${idx + 1}: ` : 'Sort: ';
      chips.push({
        label: `${prefix}${FIELD_LABELS[f.name] || f.name} ${f.order === 'asc' ? '↑' : '↓'}`,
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
      activeChipsRow.appendChild(
        el('button', {
          type: 'button',
          className: 'filter-chip',
          title: `Remove ${chip.label}`,
          onClick: chip.onRemove,
        }, [
          el('span', { textContent: chip.label }),
          el('span', { className: 'chip-x', 'aria-hidden': 'true', textContent: '×' }),
        ]),
      );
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

  function renderBulkBar() {
    const count = state.selectedIds.size;
    bulkBar.classList.toggle('hidden', count === 0);
    bulkInfo.textContent = `${count} ${count === 1 ? 'product' : 'products'} selected`;

    const visibleIds = state.products.map((p) => p.id);
    const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => state.selectedIds.has(id));
    const someVisibleSelected = visibleIds.some((id) => state.selectedIds.has(id));
    selectAllCheckbox.checked = allVisibleSelected;
    selectAllCheckbox.indeterminate = !allVisibleSelected && someVisibleSelected;
  }

  function startInlineEdit(td, product, field) {
    if (td.querySelector('input')) return;
    const originalDisplay = td.textContent;
    const isPrice = field === 'price';
    const isStock = field === 'stock';

    const input = el('input', {
      type: isPrice || isStock ? 'number' : 'text',
      className: isPrice || isStock ? 'input mono inline-edit-input' : 'input inline-edit-input',
      value: isPrice ? String(product.price) : isStock ? String(product.stock) : product.name,
      step: isPrice ? '0.01' : isStock ? '1' : undefined,
      min: isPrice || isStock ? '0' : undefined,
      max: isStock ? '1000000' : undefined,
      maxlength: !isPrice && !isStock ? 120 : undefined,
      'aria-label': `Edit ${field} for ${product.name}`,
    });

    td.textContent = '';
    td.appendChild(input);
    input.focus();
    input.select();

    let finished = false;
    const cancel = () => {
      if (finished) return;
      finished = true;
      renderTable();
    };

    const commit = async () => {
      if (finished) return;
      const newVal = input.value.trim();
      if (isPrice && (newVal === '' || !Number.isFinite(Number(newVal)) || Number(newVal) < 0)) {
        showToast('Enter a valid non-negative price.', true);
        cancel();
        return;
      }
      if (isStock && (newVal === '' || !Number.isInteger(Number(newVal)) || Number(newVal) < 0 || Number(newVal) > 1000000)) {
        showToast('Enter a whole number stock between 0 and 1,000,000.', true);
        cancel();
        return;
      }
      if (!isPrice && !isStock && !newVal) {
        showToast('Product name cannot be empty.', true);
        cancel();
        return;
      }
      if (
        (isPrice && Number(newVal) === product.price) ||
        (isStock && Number(newVal) === product.stock) ||
        (!isPrice && !isStock && newVal === product.name)
      ) {
        cancel();
        return;
      }

      finished = true;
      try {
        const body = isPrice ? { price: Number(newVal) } : isStock ? { stock: Number(newVal) } : { name: newVal };
        const response = await fetch(`/api/products/${product.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const payload = await response.json();
        if (!response.ok) {
          throw new Error(payload.error || 'Could not update product.');
        }
        syncUndoMeta(payload);
        await fetchProducts();
        showToast(`Updated ${field} for "${payload.data.name}".`, { undoable: true });
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Inline update failed.', true);
        td.textContent = originalDisplay;
        renderTable();
      }
    };

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancel();
      }
    });
    input.addEventListener('blur', commit);
  }

  async function duplicateProductRow(product) {
    try {
      const response = await fetch(`/api/products/${product.id}/duplicate`, { method: 'POST' });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not duplicate product.');
      syncUndoMeta(payload);
      await refreshCategories();
      await fetchProducts();
      showToast(`Duplicated "${payload.data.name}".`, { undoable: true });
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Could not duplicate product.');
    }
  }

  function renderColumnsPopover() {
    columnsPopover.classList.toggle('hidden', !state.columnsPopoverOpen);
    columnsBtn.classList.toggle('is-active', state.columnsPopoverOpen);
    columnsBtn.setAttribute('aria-expanded', String(state.columnsPopoverOpen));

    columnsPopoverList.textContent = '';
    state.columns.forEach((col, idx) => {
      const checkbox = el('input', {
        type: 'checkbox',
        checked: col.visible,
        disabled: col.locked,
        onChange: () => {
          col.visible = checkbox.checked;
          persistColumns();
          renderTableHeader();
          renderTable();
        },
      });

      const labelChildren = [checkbox, el('span', { textContent: col.label })];
      if (col.locked) {
        labelChildren.push(el('span', { className: 'col-pref-locked', textContent: '(Locked)' }));
      }

      const upBtn = el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-sm',
        disabled: idx === 0,
        title: `Move ${col.label} left`,
        'aria-label': `Move ${col.label} up`,
        textContent: '↑',
        onClick: () => {
          if (idx === 0) return;
          const swapped = state.columns[idx - 1];
          state.columns[idx - 1] = col;
          state.columns[idx] = swapped;
          persistColumns();
          renderColumnsPopover();
          renderTableHeader();
          renderTable();
        },
      });

      const downBtn = el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-sm',
        disabled: idx === state.columns.length - 1,
        title: `Move ${col.label} right`,
        'aria-label': `Move ${col.label} down`,
        textContent: '↓',
        onClick: () => {
          if (idx === state.columns.length - 1) return;
          const swapped = state.columns[idx + 1];
          state.columns[idx + 1] = col;
          state.columns[idx] = swapped;
          persistColumns();
          renderColumnsPopover();
          renderTableHeader();
          renderTable();
        },
      });

      columnsPopoverList.appendChild(
        el('div', { className: 'col-pref-row' }, [
          el('label', { className: 'col-pref-label' }, labelChildren),
          el('div', { className: 'col-pref-move' }, [upBtn, downBtn]),
        ]),
      );
    });
  }

  function renderTableHeader() {
    const visibleCols = state.columns.filter((c) => c.visible);
    productsThead.textContent = '';

    const newSelectAll = el('input', {
      type: 'checkbox',
      className: 'row-check',
      id: 'selectAllCheckbox',
      'aria-label': 'Select all visible products',
      onChange: () => {
        if (newSelectAll.checked) {
          state.products.forEach((p) => state.selectedIds.add(p.id));
        } else {
          state.products.forEach((p) => state.selectedIds.delete(p.id));
        }
        renderTable();
      },
    });
    selectAllCheckbox = newSelectAll;

    const cells = [el('th', { className: 'col-check' }, [newSelectAll])];

    for (const col of visibleCols) {
      if (col.sortField) {
        const sortBtn = el('button', {
          type: 'button',
          className: 'sort-btn',
          dataset: {
            sortField: col.sortField,
            ...(col.sortAssoc ? { sortAssoc: col.sortAssoc } : {}),
            ...(col.sortCi ? { sortCi: 'true' } : {}),
          },
          onClick: (e) => {
            handleSortClick(col.sortField, col.sortAssoc || '', Boolean(col.sortCi), e.shiftKey);
          },
        }, [
          document.createTextNode(`${col.label} `),
          el('span', { className: 'sort-indicator', dataset: { sortIndicator: col.sortField }, textContent: '↕' }),
        ]);
        cells.push(el('th', { className: col.className === 'product-name' ? undefined : col.className }, [sortBtn]));
      } else {
        cells.push(el('th', { className: col.className, textContent: col.label }));
      }
    }

    productsThead.appendChild(el('tr', null, cells));
    renderSortHeaders();
  }

  function renderCellForColumn(col, product) {
    switch (col.key) {
      case 'id':
        return el('td', { className: 'col-id mono', textContent: `#${product.id}` });
      case 'sku':
        return el('td', { className: 'col-sku mono', textContent: product.sku });
      case 'name': {
        const nameSpan = el('span', {
          className: 'editable-cell',
          title: 'Double-click to edit name inline',
          textContent: product.name,
        });
        const nameTd = el('td', { className: 'product-name' }, [nameSpan]);
        nameTd.addEventListener('dblclick', () => startInlineEdit(nameTd, product, 'name'));
        return nameTd;
      }
      case 'price': {
        const priceSpan = el('span', {
          className: 'editable-cell',
          title: 'Double-click to edit price inline',
          textContent: formatPrice(product.price),
        });
        const priceTd = el('td', { className: 'col-price mono' }, [priceSpan]);
        priceTd.addEventListener('dblclick', () => startInlineEdit(priceTd, product, 'price'));
        return priceTd;
      }
      case 'stock': {
        const stockLevelClass =
          product.stock === 0 ? ' stock-zero' : product.stock <= state.lowStockThreshold ? ' stock-low' : '';
        const stockSpan = el('span', {
          className: `editable-cell${stockLevelClass}`,
          title: 'Double-click to edit stock inline',
          textContent: String(product.stock),
        });
        const stockTd = el('td', { className: 'col-stock mono' }, [stockSpan]);
        stockTd.addEventListener('dblclick', () => startInlineEdit(stockTd, product, 'stock'));
        return stockTd;
      }
      case 'status': {
        const statusSelect = el('select', {
          className: `inline-status-select status-${product.status}`,
          'aria-label': `Status for ${product.name}`,
          onChange: async () => {
            const nextStatus = statusSelect.value;
            try {
              const response = await fetch(`/api/products/${product.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: nextStatus }),
              });
              const payload = await response.json();
              if (!response.ok) throw new Error(payload.error || 'Could not update status.');
              syncUndoMeta(payload);
              await fetchProducts();
              showToast(`Set "${payload.data.name}" to ${nextStatus}.`, { undoable: true });
            } catch (err) {
              showToast(err instanceof Error ? err.message : 'Status update failed.', true);
              renderTable();
            }
          },
        }, [
          el('option', { value: 'active', textContent: 'active' }),
          el('option', { value: 'draft', textContent: 'draft' }),
          el('option', { value: 'archived', textContent: 'archived' }),
        ]);
        statusSelect.value = product.status;
        return el('td', { className: 'col-status' }, [statusSelect]);
      }
      case 'category':
        return el('td', {
          className: 'col-category category-text',
          textContent: product.category ? product.category.category_name : '—',
        });
      case 'actions':
      default:
        return el('td', { className: 'col-actions' }, [
          el('div', { className: 'row-actions' }, [
            el('button', {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              textContent: 'Details',
              'aria-label': `Details for ${product.name}`,
              onClick: () => openDetailDrawer(product),
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              textContent: 'Edit',
              'aria-label': `Edit ${product.name}`,
              onClick: () => openProductModal(product),
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-ghost btn-sm',
              textContent: 'Copy',
              'aria-label': `Duplicate ${product.name}`,
              onClick: () => duplicateProductRow(product),
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-danger-ghost btn-sm',
              textContent: 'Delete',
              'aria-label': `Delete ${product.name}`,
              onClick: () => openSingleDeleteModal(product),
            }),
          ]),
        ]);
    }
  }

  function renderTable() {
    const visibleCols = state.columns.filter((c) => c.visible);
    productsTbody.textContent = '';

    if (state.products.length === 0) {
      const hasFilters =
        Boolean(state.search.name.trim()) ||
        state.search.priceValue.trim() !== '' ||
        Boolean(state.search.category.trim()) ||
        Boolean(state.search.status.trim()) ||
        state.rules.some((r) => String(r.search_term || '').trim() !== '');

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

      productsTbody.appendChild(
        el('tr', null, [
          el('td', { colSpan: 1 + visibleCols.length, className: 'empty-cell' }, [
            el('div', { className: 'empty-state' }, [
              el('h3', {
                className: 'empty-title',
                textContent: hasFilters ? 'No products match your filters' : 'No products in the catalog yet',
              }),
              el('p', {
                className: 'empty-desc',
                textContent: hasFilters
                  ? 'Try adjusting your search terms or clear active filters to browse all products.'
                  : 'Add your first product or import a CSV/JSON file.',
              }),
              actionBtn,
            ]),
          ]),
        ]),
      );
      renderBulkBar();
      return;
    }

    for (const product of state.products) {
      const isSelected = state.selectedIds.has(product.id);
      const checkbox = el('input', {
        type: 'checkbox',
        className: 'row-check',
        checked: isSelected,
        'aria-label': `Select ${product.name}`,
        onChange: () => {
          if (checkbox.checked) state.selectedIds.add(product.id);
          else state.selectedIds.delete(product.id);
          tr.classList.toggle('is-selected', checkbox.checked);
          renderBulkBar();
        },
      });

      const cells = [el('td', { className: 'col-check' }, [checkbox])];
      for (const col of visibleCols) {
        cells.push(renderCellForColumn(col, product));
      }

      const tr = el('tr', { className: isSelected ? 'is-selected' : '', dataset: { productId: product.id } }, cells);
      productsTbody.appendChild(tr);
    }

    renderBulkBar();
  }

  function renderPagination() {
    const { page, max_page: maxPage, per_page: perPage } = state.rummage.paginate;
    const maxPageLinks = 5;

    paginationList.textContent = '';

    const addBtn = (label, targetPage, opts) => {
      paginationList.appendChild(
        el('li', null, [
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
        ]),
      );
    };

    addBtn('First', 1, { disabled: page <= 1 });
    addBtn('Previous', Math.max(1, page - 1), { disabled: page <= 1 });

    const half = Math.floor(maxPageLinks / 2);
    let lowerLimit;
    if (page <= half) lowerLimit = 1;
    else if (page >= maxPage - half) lowerLimit = Math.max(0, maxPage - maxPageLinks) + 1;
    else lowerLimit = page - half;
    const upperLimit = Math.min(maxPage, lowerLimit + maxPageLinks - 1);

    for (let p = lowerLimit; p <= upperLimit; p++) {
      addBtn(p, p, { active: p === page });
    }

    addBtn('Next', Math.min(maxPage, page + 1), { disabled: page >= maxPage });
    addBtn('Last', maxPage, { disabled: page >= maxPage });
    addBtn('All', 1, { perPage: -1, disabled: perPage === -1 });

    perPageGroup.querySelectorAll('button[data-per-page]').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.perPage) === perPage);
    });
  }

  function renderInspector() {
    const qs = getQueryString();
    const apiPath = qs ? `/api/products?${qs}` : '/api/products';
    const fullUrl = `${window.location.origin}${apiPath}`;
    inspectorApiUrl.textContent = apiPath;
    inspectorCurl.textContent = `curl -s "${fullUrl}"`;

    const isRunner = state.inspectorTab === 'runner';
    runnerControls.classList.toggle('hidden', !isRunner);
    const method = runnerMethodSelect.value;
    runnerBodyWrap.classList.toggle('hidden', method !== 'POST' && method !== 'PATCH' && method !== 'PUT');

    runnerStatusText.textContent = state.runnerResult.statusText;
    runnerStatusText.className = state.runnerResult.ok ? 'mono runner-status-ok' : 'mono runner-status-err';
    runnerLatencyText.textContent = state.runnerResult.latencyText;

    if (isRunner) {
      inspectorJson.textContent =
        state.runnerResult.payloadText || '// Click "Send" to run a live same-origin /api/... request.';
    } else if (state.inspectorTab === 'elixir') {
      inspectorJson.textContent = state.elixirSnippet || '# Loading Elixir snippet...';
    } else if (state.inspectorTab === 'response') {
      inspectorJson.textContent = JSON.stringify(state.lastApiResponse, null, 2);
    } else {
      inspectorJson.textContent = JSON.stringify(state.rummage.params, null, 2);
    }
  }

  async function executeApiRunner() {
    const method = runnerMethodSelect.value;
    const rawPath = runnerPathInput.value.trim();
    if (!rawPath.startsWith('/api/') || rawPath.startsWith('//')) {
      state.runnerResult = {
        statusText: 'Path must start with /api/ (same-origin only)',
        latencyText: '',
        ok: false,
        payloadText: JSON.stringify({ error: 'Only relative /api/... paths are allowed in the API Runner.' }, null, 2),
      };
      renderInspector();
      return;
    }

    const fetchOpts = {
      method,
      headers: { Accept: 'application/json' },
    };

    if (method === 'POST' || method === 'PATCH' || method === 'PUT') {
      const rawBody = runnerBodyInput.value.trim();
      if (rawBody) {
        try {
          JSON.parse(rawBody);
        } catch {
          state.runnerResult = {
            statusText: 'Invalid JSON request body',
            latencyText: '',
            ok: false,
            payloadText: JSON.stringify({ error: 'Request body must be valid JSON.' }, null, 2),
          };
          renderInspector();
          return;
        }
        fetchOpts.headers['Content-Type'] = 'application/json';
        fetchOpts.body = rawBody;
      }
    }

    runnerSendBtn.disabled = true;
    const startedAt = performance.now();
    try {
      const response = await fetch(rawPath, fetchOpts);
      const elapsedMs = Math.round((performance.now() - startedAt) * 10) / 10;
      const text = await response.text();
      let formatted = text;
      let parsed = null;
      try {
        parsed = JSON.parse(text);
        formatted = JSON.stringify(parsed, null, 2);
      } catch {
        // non-JSON response (e.g. CSV export)
      }

      state.runnerResult = {
        statusText: `HTTP ${response.status} ${response.statusText || (response.ok ? 'OK' : 'Error')}`,
        latencyText: `${elapsedMs} ms`,
        ok: response.ok,
        payloadText: formatted,
      };
      renderInspector();

      if (response.ok && method !== 'GET') {
        if (parsed) syncUndoMeta(parsed);
        await refreshCategories();
        await fetchProducts();
      }
    } catch (err) {
      const elapsedMs = Math.round((performance.now() - startedAt) * 10) / 10;
      state.runnerResult = {
        statusText: 'Network error',
        latencyText: `${elapsedMs} ms`,
        ok: false,
        payloadText: JSON.stringify({ error: err instanceof Error ? err.message : 'Request failed.' }, null, 2),
      };
      renderInspector();
    } finally {
      runnerSendBtn.disabled = false;
    }
  }

  function renderDrawerContent(product) {
    drawerTitle.textContent = product.name;
    drawerSubtitle.textContent = `#${product.id} · ${product.sku}`;

    drawerSpecs.textContent = '';
    const specs = [
      ['Price', formatPrice(product.price), 'detail-value mono'],
      ['Stock', `${product.stock} units`, product.stock === 0 ? 'detail-value mono stock-zero' : product.stock <= state.lowStockThreshold ? 'detail-value mono stock-low' : 'detail-value mono'],
      ['Status', product.status, `detail-value status-label status-${product.status}`],
      ['Category', product.category ? product.category.category_name : '—', 'detail-value'],
      ['Created', formatTime(product.inserted_at), 'detail-value'],
      ['Last updated', formatTime(product.updated_at), 'detail-value'],
    ];

    for (const [label, value, cls] of specs) {
      drawerSpecs.appendChild(
        el('div', { className: 'detail-item' }, [
          el('span', { className: 'detail-label', textContent: label }),
          el('span', { className: cls, textContent: value }),
        ]),
      );
    }

    drawerHistory.textContent = '';
    const history = Array.isArray(product.history) ? product.history : [];
    if (history.length === 0) {
      drawerHistory.appendChild(el('span', { className: 'table-hint', textContent: 'No edit history recorded yet.' }));
      return;
    }

    for (const entry of history) {
      const diffs = [];
      if (entry.changes) {
        for (const [field, diff] of Object.entries(entry.changes)) {
          const fromVal = field === 'price' ? formatPrice(diff.from) : String(diff.from);
          const toVal = field === 'price' ? formatPrice(diff.to) : String(diff.to);
          diffs.push(el('span', { textContent: `${field}: ${fromVal} → ${toVal}` }));
        }
      }

      drawerHistory.appendChild(
        el('div', { className: 'history-entry' }, [
          el('div', { className: 'history-head' }, [
            el('span', { className: 'history-summary', textContent: entry.summary }),
            el('span', { className: 'history-time tabular-nums', textContent: formatTime(entry.timestamp) }),
          ]),
          diffs.length > 0 ? el('div', { className: 'history-diffs' }, diffs) : null,
        ]),
      );
    }
  }

  function openDetailDrawer(product) {
    state.activeDrawerProduct = product;
    renderDrawerContent(product);
    drawerBackdrop.classList.remove('hidden');
    detailDrawer.classList.remove('hidden');
    closeDrawerBtn.focus();
  }

  function closeDetailDrawer() {
    state.activeDrawerProduct = null;
    drawerBackdrop.classList.add('hidden');
    detailDrawer.classList.add('hidden');
  }

  function renderAll() {
    renderMetaAndSummary();
    renderCategoryChart();
    renderCategoryOptions();
    renderSavedViews();
    renderRulesBuilder();
    renderColumnsPopover();
    renderTableHeader();
    renderActiveChips();
    renderTable();
    renderPagination();
    renderInspector();
    syncUndoMeta();
  }

  function clearAllFiltersAndSorts() {
    state.search = { name: '', priceOp: 'gteq', priceValue: '', category: '', status: '' };
    state.rules = [];
    state.logic = 'and';
    state.sortFields = [];
    state.page = 1;
    syncFilterInputs();
    renderRulesBuilder();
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
    } else if (existingIdx === 0 && state.sortFields.length === 1) {
      if (state.sortFields[0].order === 'asc') state.sortFields[0].order = 'desc';
      else state.sortFields = [];
    } else {
      state.sortFields = [{ name: field, order: 'asc', assoc: assocArr, ci }];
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
    if (state.inspectorOpen) renderInspector();
  }

  function applyPreset(presetId) {
    state.page = 1;
    state.perPage = 5;
    state.rules = [];
    state.logic = 'and';

    if (presetId === 'books-price') {
      state.search = { name: '', priceOp: 'gteq', priceValue: '', category: 'Books', status: '' };
      state.sortFields = [{ name: 'price', order: 'asc', assoc: [], ci: false }];
    } else if (presetId === 'over-100') {
      state.search = { name: '', priceOp: 'gt', priceValue: '100', category: '', status: '' };
      state.sortFields = [{ name: 'price', order: 'desc', assoc: [], ci: false }];
    } else if (presetId === 'multi-sort') {
      state.search = { name: '', priceOp: 'gteq', priceValue: '', category: '', status: '' };
      state.sortFields = [
        { name: 'category_name', order: 'asc', assoc: ['category'], ci: true },
        { name: 'price', order: 'desc', assoc: [], ci: false },
      ];
    } else if (presetId === 'low-stock') {
      state.search = { name: '', priceOp: 'gteq', priceValue: '', category: '', status: '' };
      state.logic = 'or';
      state.rulesOpen = true;
      state.rules = [
        { field: 'stock', search_type: 'lteq', search_term: '5' },
        { field: 'status', search_type: 'eq', search_term: 'draft' },
      ];
      state.sortFields = [{ name: 'stock', order: 'asc', assoc: [], ci: false }];
    }

    syncFilterInputs();
    renderRulesBuilder();
    fetchProducts();
  }

  function clearProductErrors() {
    [productNameError, productSkuError, productPriceError, productStockError, productStatusError, productCategoryError].forEach((n) => {
      n.textContent = '';
    });
    [productNameInput, productSkuInput, productPriceInput, productStockInput, productStatusInput, productCategoryInput].forEach((n) => {
      n.classList.remove('input-error');
    });
  }

  function openProductModal(product) {
    clearProductErrors();
    renderCategoryOptions();
    if (product) {
      productModalTitle.textContent = `Edit Product #${product.id}`;
      productSubmitBtn.textContent = 'Save Changes';
      productIdInput.value = String(product.id);
      productNameInput.value = product.name;
      productSkuInput.value = product.sku || '';
      productPriceInput.value = String(product.price);
      productStockInput.value = String(product.stock ?? 0);
      productStatusInput.value = product.status || 'active';
      productCategoryInput.value = String(product.category_id);
    } else {
      productModalTitle.textContent = 'Add Product';
      productSubmitBtn.textContent = 'Create Product';
      productIdInput.value = '';
      productNameInput.value = '';
      productSkuInput.value = '';
      productPriceInput.value = '';
      productStockInput.value = '10';
      productStatusInput.value = 'active';
      if (state.categories.length > 0) {
        productCategoryInput.value = String(state.categories[0].id);
      }
    }
    productModal.showModal();
    productNameInput.focus();
  }

  function openSingleDeleteModal(product) {
    state.pendingDeleteMode = { type: 'single', id: product.id, name: product.name };
    deleteModalTitle.textContent = 'Delete Product';
    deleteModalMessage.textContent = `Are you sure you want to delete "${product.name}"? This updates the in-memory catalog immediately.`;
    confirmDeleteBtn.textContent = 'Delete Product';
    deleteModal.showModal();
  }

  function openBulkDeleteModal() {
    const ids = Array.from(state.selectedIds);
    if (ids.length === 0) return;
    state.pendingDeleteMode = { type: 'bulk', ids };
    deleteModalTitle.textContent = `Delete ${ids.length} Products`;
    deleteModalMessage.textContent = `Are you sure you want to permanently delete the ${ids.length} selected ${ids.length === 1 ? 'product' : 'products'} from the catalog?`;
    confirmDeleteBtn.textContent = `Delete ${ids.length}`;
    deleteModal.showModal();
  }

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
            if (wasFiltered) state.search.category = payload.data.category_name;
            await refreshCategories();
            await fetchProducts();
            showToast(`Renamed category to "${payload.data.category_name}".`, { undoable: true });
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
                    syncUndoMeta(payload);
                    await refreshCategories();
                    showToast(`Deleted category "${cat.category_name}".`, { undoable: true });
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

  function triggerExport(format) {
    const qs = getQueryString();
    const url = `/api/products/export?format=${encodeURIComponent(format)}${qs ? '&' + qs : ''}`;
    const anchor = el('a', { href: url, download: `rummage-products.${format}` });
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    showToast(`Exporting filtered products as ${format.toUpperCase()}.`);
  }

  // Filter listeners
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
  searchStatusSelect.addEventListener('change', () => {
    state.search.status = searchStatusSelect.value;
    state.page = 1;
    fetchProducts();
  });

  document.getElementById('filterForm').addEventListener('submit', (e) => {
    e.preventDefault();
    state.page = 1;
    fetchProducts();
  });

  toggleRulesBtn.addEventListener('click', () => {
    state.rulesOpen = !state.rulesOpen;
    if (state.rulesOpen && state.rules.length === 0) {
      state.rules.push({ field: 'stock', search_type: 'lteq', search_term: '' });
    }
    renderRulesBuilder();
  });

  addRuleBtn.addEventListener('click', () => {
    state.rules.push({ field: 'name', search_type: 'ilike', search_term: '' });
    renderRulesBuilder();
  });

  document.querySelectorAll('[data-logic]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.logic = btn.dataset.logic === 'or' ? 'or' : 'and';
      renderRulesBuilder();
      state.page = 1;
      fetchProducts();
    });
  });

  clearFiltersBtn.addEventListener('click', clearAllFiltersAndSorts);
  errorDismissBtn.addEventListener('click', clearError);
  undoBtn.addEventListener('click', performUndo);

  let thresholdTimer = null;
  lowStockThresholdInput.addEventListener('input', () => {
    const raw = lowStockThresholdInput.value.trim();
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) return;
    state.lowStockThreshold = Math.min(Math.floor(num), 1000);
    clearTimeout(thresholdTimer);
    thresholdTimer = setTimeout(() => {
      fetchProducts();
    }, 180);
  });

  summaryLowStockBtn.addEventListener('click', () => {
    const targetTerm = String(state.lowStockThreshold);
    const existingIdx = state.rules.findIndex(
      (r) => r.field === 'stock' && r.search_type === 'lteq' && String(r.search_term) === targetTerm,
    );
    if (existingIdx !== -1 && state.rules.length === 1) {
      state.rules = [];
      state.rulesOpen = false;
    } else {
      state.logic = 'and';
      state.rules = [{ field: 'stock', search_type: 'lteq', search_term: targetTerm }];
      state.rulesOpen = true;
    }
    state.page = 1;
    renderRulesBuilder();
    fetchProducts();
  });

  clearCategoryChartBtn.addEventListener('click', () => {
    state.search.category = '';
    searchCategorySelect.value = '';
    state.page = 1;
    fetchProducts();
  });

  columnsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    state.columnsPopoverOpen = !state.columnsPopoverOpen;
    renderColumnsPopover();
  });

  resetColumnsBtn.addEventListener('click', () => {
    state.columns = normalizeColumns(null);
    persistColumns();
    renderColumnsPopover();
    renderTableHeader();
    renderTable();
    showToast('Column layout reset to default.');
  });

  document.addEventListener('click', (e) => {
    if (
      state.columnsPopoverOpen &&
      !columnsPopover.contains(e.target) &&
      e.target !== columnsBtn
    ) {
      state.columnsPopoverOpen = false;
      renderColumnsPopover();
    }
  });

  bulkClearBtn.addEventListener('click', () => {
    state.selectedIds.clear();
    renderTable();
  });
  bulkDeleteBtn.addEventListener('click', openBulkDeleteModal);
  bulkReassignBtn.addEventListener('click', async () => {
    const ids = Array.from(state.selectedIds);
    const categoryId = Number(bulkCategorySelect.value);
    if (ids.length === 0 || !categoryId) return;

    bulkReassignBtn.disabled = true;
    try {
      const response = await fetch('/api/products/bulk-reassign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, category_id: categoryId }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not move products.');
      state.selectedIds.clear();
      syncUndoMeta(payload);
      await refreshCategories();
      await fetchProducts();
      showToast(`Moved ${payload.updated_count} products.`, { undoable: true });
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Bulk reassign failed.');
    } finally {
      bulkReassignBtn.disabled = false;
    }
  });

  bulkStatusBtn.addEventListener('click', async () => {
    const ids = Array.from(state.selectedIds);
    const status = bulkStatusSelect.value;
    if (ids.length === 0 || !status) return;

    bulkStatusBtn.disabled = true;
    try {
      const response = await fetch('/api/products/bulk-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, status }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not update statuses.');
      state.selectedIds.clear();
      syncUndoMeta(payload);
      await fetchProducts();
      showToast(`Set ${payload.updated_count} products to ${status}.`, { undoable: true });
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Bulk status update failed.');
    } finally {
      bulkStatusBtn.disabled = false;
    }
  });

  perPageGroup.querySelectorAll('button[data-per-page]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.perPage = Number(btn.dataset.perPage);
      state.page = 1;
      fetchProducts();
    });
  });

  // Theme adapter preview switcher
  themeAdapterSelect.value = state.themeAdapter;
  themeAdapterSelect.addEventListener('change', () => {
    state.themeAdapter = themeAdapterSelect.value;
    document.documentElement.setAttribute('data-adapter', state.themeAdapter);
    try {
      localStorage.setItem('rummage-adapter', state.themeAdapter);
    } catch {
      // ignore storage errors
    }
    fetchProducts({ skipUrlSync: true });
    showToast(`Switched preview to ${state.themeAdapter} adapter.`);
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

  runnerMethodSelect.addEventListener('change', renderInspector);
  runnerFillCurrentBtn.addEventListener('click', () => {
    const qs = getQueryString();
    runnerMethodSelect.value = 'GET';
    runnerPathInput.value = qs ? `/api/products?${qs}` : '/api/products';
    renderInspector();
  });
  runnerSendBtn.addEventListener('click', executeApiRunner);
  runnerPathInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      executeApiRunner();
    }
  });

  document.getElementById('copyUrlBtn').addEventListener('click', () => {
    const qs = getQueryString();
    copyText(`${window.location.origin}/api/products${qs ? '?' + qs : ''}`, 'API URL');
  });
  document.getElementById('copyCurlBtn').addEventListener('click', () => {
    copyText(inspectorCurl.textContent || '', 'cURL command');
  });
  document.getElementById('copyJsonBtn').addEventListener('click', () => {
    copyText(inspectorJson.textContent || '', state.inspectorTab === 'elixir' ? 'Elixir snippet' : 'JSON payload');
  });

  document.getElementById('exportCsvBtn').addEventListener('click', () => triggerExport('csv'));
  document.getElementById('exportJsonBtn').addEventListener('click', () => triggerExport('json'));

  document.getElementById('importBtn').addEventListener('click', () => {
    importResultBox.classList.add('hidden');
    importResultBox.textContent = '';
    importModal.showModal();
  });

  document.querySelectorAll('[data-import-format]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.importFormat = btn.dataset.importFormat === 'json' ? 'json' : 'csv';
      document.querySelectorAll('[data-import-format]').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
      importContentInput.placeholder =
        state.importFormat === 'csv'
          ? 'name,price,stock,status,category_name\nUSB-C Hub,49.99,15,active,Electronics'
          : '[{"name":"USB-C Hub","price":49.99,"stock":15,"status":"active","category_name":"Electronics"}]';
    });
  });

  importFileInput.addEventListener('change', async () => {
    const file = importFileInput.files && importFileInput.files[0];
    if (!file) return;
    const text = await file.text();
    importContentInput.value = text;
    if (file.name.toLowerCase().endsWith('.json')) {
      state.importFormat = 'json';
      document.querySelectorAll('[data-import-format]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.importFormat === 'json');
      });
    } else if (file.name.toLowerCase().endsWith('.csv')) {
      state.importFormat = 'csv';
      document.querySelectorAll('[data-import-format]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.importFormat === 'csv');
      });
    }
  });

  importForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const content = importContentInput.value.trim();
    if (!content) {
      importResultBox.classList.remove('hidden');
      importResultBox.textContent = 'Please paste CSV/JSON content or choose a file.';
      return;
    }

    importSubmitBtn.disabled = true;
    try {
      const response = await fetch('/api/products/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format: state.importFormat, content }),
      });
      const payload = await response.json();
      importResultBox.classList.remove('hidden');

      if (!response.ok && !payload.created_count) {
        const firstErr = payload.errors && payload.errors[0]
          ? `Row ${payload.errors[0].row}: ${payload.errors[0].error}`
          : payload.error || 'Import failed.';
        importResultBox.textContent = firstErr;
        return;
      }

      const summaryParts = [`Imported ${payload.created_count} product${payload.created_count === 1 ? '' : 's'}.`];
      if (payload.error_count > 0) {
        summaryParts.push(`${payload.error_count} row${payload.error_count === 1 ? '' : 's'} skipped (${payload.errors.map((err) => `Row ${err.row}: ${err.error}`).join('; ')}).`);
      }
      importResultBox.textContent = summaryParts.join(' ');
      syncUndoMeta(payload);
      await refreshCategories();
      await fetchProducts();
      showToast(`Imported ${payload.created_count} products.`, { undoable: true });
    } catch {
      importResultBox.classList.remove('hidden');
      importResultBox.textContent = 'Network error during import.';
    } finally {
      importSubmitBtn.disabled = false;
    }
  });

  shareViewBtn.addEventListener('click', () => {
    const url = buildShareUrl(currentSnapshotPayload());
    copyText(url, 'Shareable view link');
  });

  saveViewBtn.addEventListener('click', () => {
    savedViewError.textContent = '';
    savedViewNameInput.value = '';
    saveViewModal.showModal();
    savedViewNameInput.focus();
  });

  saveViewForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = savedViewNameInput.value.trim();
    if (!name) {
      savedViewError.textContent = 'Please enter a view name.';
      return;
    }
    state.savedViews.unshift({
      id: `v-${Date.now()}`,
      ...currentSnapshotPayload(name),
    });
    state.savedViews = state.savedViews.slice(0, 12);
    persistSavedViews();
    renderSavedViews();
    saveViewModal.close();
    showToast(`Saved view "${name}".`);
  });

  themeToggleBtn.addEventListener('click', toggleDarkMode);
  document.getElementById('shortcutsBtn').addEventListener('click', () => shortcutsModal.showModal());
  document.getElementById('addProductBtn').addEventListener('click', () => openProductModal(null));

  closeDrawerBtn.addEventListener('click', closeDetailDrawer);
  drawerCloseFooterBtn.addEventListener('click', closeDetailDrawer);
  drawerBackdrop.addEventListener('click', closeDetailDrawer);
  drawerEditBtn.addEventListener('click', () => {
    if (state.activeDrawerProduct) {
      const target = state.activeDrawerProduct;
      closeDetailDrawer();
      openProductModal(target);
    }
  });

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
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Failed to reset demo data.');
      state.selectedIds.clear();
      syncUndoMeta(payload);
      closeDetailDrawer();
      await refreshCategories();
      clearAllFiltersAndSorts();
      showToast('Demo catalog restored to default items.', { undoable: true });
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

  [productModal, deleteModal, categoriesModal, saveViewModal, importModal, shortcutsModal].forEach((dialog) => {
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
      sku: productSkuInput.value.trim() || undefined,
      price: productPriceInput.value,
      stock: productStockInput.value === '' ? 0 : Number(productStockInput.value),
      status: productStatusInput.value,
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
        const fieldMap = {
          name: [productNameError, productNameInput],
          sku: [productSkuError, productSkuInput],
          price: [productPriceError, productPriceInput],
          stock: [productStockError, productStockInput],
          status: [productStatusError, productStatusInput],
          category_id: [productCategoryError, productCategoryInput],
        };
        const target = fieldMap[result.field];
        if (target) {
          target[0].textContent = result.error;
          target[1].classList.add('input-error');
        } else {
          productNameError.textContent = result.error || 'Could not save product.';
        }
        return;
      }

      productModal.close();
      syncUndoMeta(result);
      await refreshCategories();
      await fetchProducts();
      showToast(id ? `Updated "${result.data.name}".` : `Created "${result.data.name}".`, { undoable: true });
    } catch {
      productNameError.textContent = 'Network error while saving product.';
    } finally {
      productSubmitBtn.disabled = false;
    }
  });

  confirmDeleteBtn.addEventListener('click', async () => {
    const mode = state.pendingDeleteMode;
    if (!mode) return;
    confirmDeleteBtn.disabled = true;
    try {
      if (mode.type === 'bulk') {
        const response = await fetch('/api/products/bulk-delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: mode.ids }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Bulk delete failed.');
        state.selectedIds.clear();
        if (state.activeDrawerProduct && mode.ids.includes(state.activeDrawerProduct.id)) {
          closeDetailDrawer();
        }
        syncUndoMeta(result);
        deleteModal.close();
        await refreshCategories();
        await fetchProducts();
        showToast(`Deleted ${result.deleted_count} products.`, { undoable: true });
      } else {
        const response = await fetch(`/api/products/${mode.id}`, { method: 'DELETE' });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Failed to delete product.');
        state.selectedIds.delete(mode.id);
        if (state.activeDrawerProduct && state.activeDrawerProduct.id === mode.id) {
          closeDetailDrawer();
        }
        syncUndoMeta(result);
        deleteModal.close();
        await refreshCategories();
        await fetchProducts();
        showToast(`Deleted "${result.data.name}".`, { undoable: true });
      }
      state.pendingDeleteMode = null;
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
      syncUndoMeta(result);
      await refreshCategories();
      showToast(`Added category "${result.data.category_name}".`, { undoable: true });
    } catch {
      categoryModalError.textContent = 'Network error while adding category.';
    }
  });

  // Global keyboard shortcuts (ignored when focused in form controls)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.columnsPopoverOpen) {
        state.columnsPopoverOpen = false;
        renderColumnsPopover();
        return;
      }
      if (!detailDrawer.classList.contains('hidden')) {
        closeDetailDrawer();
        return;
      }
    }

    const tag = (document.activeElement && document.activeElement.tagName || '').toLowerCase();
    const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

    const anyDialogOpen = document.querySelector('dialog[open]');
    if (anyDialogOpen) return;

    if (e.key === '/') {
      e.preventDefault();
      searchNameInput.focus();
      searchNameInput.select();
    } else if (e.key === 'n') {
      e.preventDefault();
      openProductModal(null);
    } else if (e.key === 'u') {
      e.preventDefault();
      if (state.undoCount > 0) performUndo();
    } else if (e.key === 'i') {
      e.preventDefault();
      toggleInspector();
    } else if (e.key === 'f') {
      e.preventDefault();
      state.rulesOpen = !state.rulesOpen;
      if (state.rulesOpen && state.rules.length === 0) {
        state.rules.push({ field: 'stock', search_type: 'lteq', search_term: '' });
      }
      renderRulesBuilder();
    } else if (e.key === 'd') {
      e.preventDefault();
      toggleDarkMode();
    } else if (e.key === '?') {
      e.preventDefault();
      shortcutsModal.showModal();
    }
  });

  syncThemeIcons();
  syncFilterInputs();
  renderAll();
  if (state.pendingShareHydrate) {
    state.pendingShareHydrate = false;
    persistColumns();
    fetchProducts({ skipUrlSync: true });
  }
})();
