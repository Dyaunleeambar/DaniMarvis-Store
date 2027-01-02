import { api } from '../db/api.js';
import { fetchProducts, invalidateProductsCache } from '../services/index.js';
import { formatUSD, formatCommission, debounce } from '../utils/utils.js';
import { openModal, closeModal, setModalCloseGuard, showToast, confirmDialog, refreshSidebarCounts } from '../core/app.js';

let currentContainer = null;
let currentFilter = {};
let allProducts = [];
let currentProviders = [];
let currentCategories = [];
const selectedProductIds = new Set();
const availabilityLabels = {
  available: 'Disponible',
  unavailable: 'Agotado',
  unknown: 'Por confirmar',
};

function categoryOptions(selected = '') {
  return currentCategories.map(c =>
    `<option value="${escAttr(c.name)}" ${selected === c.name ? 'selected' : ''}>${escAttr(c.name)}</option>`
  ).join('');
}

function filterProducts(products, filter) {
  return products.filter(p => {
    if (filter.provider && p.provider_id !== filter.provider) return false;
    if (filter.category && p.category !== filter.category) return false;
    if (filter.catalog_visible !== undefined && filter.catalog_visible !== '' && String(p.catalog_visible) !== String(filter.catalog_visible)) return false;
    if (filter.availability_status && p.availability_status !== filter.availability_status) return false;
    if (filter.q) {
      const q = filter.q.toLowerCase();
      const name = (p.name || '').toLowerCase();
      const desc = (p.description || '').toLowerCase();
      if (!name.includes(q) && !desc.includes(q)) return false;
    }
    return true;
  });
}

function hasActiveFilter(filter) {
  return !!(filter.q || filter.provider || filter.category
    || (filter.catalog_visible !== undefined && filter.catalog_visible !== '')
    || filter.availability_status);
}

function escHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escAttr(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}
function formatDescription(text) {
  const parts = text.split(/\s*(?:💥|🔹|•|\n)\s*/).filter(Boolean);
  if (parts.length <= 1) return escHtml(text);
  return parts.map(p => `<div class="desc-line">${escHtml(p)}</div>`).join('');
}

export async function render(container) {
  currentContainer = container;
  container.innerHTML = '<div style="padding:40px;text-align:center;color:var(--text-secondary)">Cargando productos...</div>';

  try {
    const [products, providers, categories] = await Promise.all([
      fetchProducts(),
      api.getProviders(),
      api.getCategories(),
    ]);
    allProducts = products;
    const existingIds = new Set(products.map(product => product.id));
    for (const id of selectedProductIds) {
      if (!existingIds.has(id)) selectedProductIds.delete(id);
    }
    currentProviders = providers;
    currentCategories = categories;
    renderTable(container, filterProducts(allProducts, currentFilter), providers);
  } catch (err) {
    container.innerHTML = `<div class="empty-state"><h3>Error</h3><p>${err.message}</p></div>`;
  }
}

function renderTable(container, products, providers) {
  const filtered = hasActiveFilter(currentFilter);
  container.innerHTML = `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>Productos</h1>
          <p>${filtered
            ? `${products.length} producto(s) encontrados de ${allProducts.length}`
            : `${products.length} producto(s) registrados`}</p>
        </div>
      </div>

      <div class="filter-bar">
        <input type="text" id="filter-search" class="form-control" placeholder="Buscar producto..." value="${escAttr(currentFilter.q)}" />
        <select id="filter-provider" class="form-control form-control--small">
          <option value="">Todos los proveedores</option>
          ${currentProviders.map(pr => `<option value="${escAttr(pr.id)}" ${currentFilter.provider === pr.id ? 'selected' : ''}>${escAttr(pr.name)}</option>`).join('')}
        </select>
        <select id="filter-category" class="form-control form-control--small">
          <option value="">Todas las categorías</option>
          ${categoryOptions(currentFilter.category)}
        </select>
        <select id="filter-status" class="form-control form-control--small">
          <option value="">Todos los estados de catálogo</option>
          <option value="1" ${currentFilter.catalog_visible === '1' ? 'selected' : ''}>Visibles (catálogo)</option>
          <option value="0" ${currentFilter.catalog_visible === '0' ? 'selected' : ''}>Ocultos</option>
        </select>
        <select id="filter-availability" class="form-control form-control--small">
          <option value="">Toda disponibilidad</option>
          <option value="available" ${currentFilter.availability_status === 'available' ? 'selected' : ''}>Disponible</option>
          <option value="unavailable" ${currentFilter.availability_status === 'unavailable' ? 'selected' : ''}>Agotado</option>
          <option value="unknown" ${currentFilter.availability_status === 'unknown' ? 'selected' : ''}>Por confirmar</option>
        </select>
      </div>
      <small style="display:block;margin:-6px 0 10px;color:var(--text-muted);font-size:.75rem">
        La disponibilidad describe la oferta del proveedor; “Catálogo” decide si se incluye al generar la próxima versión pública.
      </small>

      <div id="product-availability-bulk" class="card" style="padding:10px 14px;margin-bottom:12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span style="font-size:.82rem;color:var(--text-secondary);margin-right:auto">
          Cambiar disponibilidad de los ${products.length} producto(s) filtrados:
        </span>
        <select id="product-availability-bulk-value" class="form-control form-control--small" aria-label="Nueva disponibilidad para resultados filtrados">
          <option value="">Selecciona disponibilidad</option>
          <option value="available">Disponible</option>
          <option value="unavailable">Agotado</option>
          <option value="unknown">Por confirmar</option>
        </select>
        <button type="button" class="btn btn--sm btn--secondary" id="product-availability-bulk-apply" ${products.length ? '' : 'disabled'}>
          Aplicar a filtrados
        </button>
      </div>

      <div id="product-bulk-actions" class="card" style="padding:10px 14px;display:none;align-items:center;gap:8px;flex-wrap:wrap">
        <span id="product-selected-count" style="font-size:.82rem;color:var(--text-secondary)"></span>
        <button type="button" class="btn btn--sm btn--primary" id="product-publish-selected">Publicar seleccionados</button>
        <button type="button" class="btn btn--sm btn--secondary" id="product-hide-selected">Ocultar seleccionados</button>
      </div>

      <div class="card" style="padding:0">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th style="width:36px"><input type="checkbox" id="product-select-visible" aria-label="Seleccionar productos visibles" /></th>
                <th style="width:40px">#</th>
                <th>Producto</th>
                <th>Categoría</th>
                <th>Precio</th>
                <th>Comisión</th>
                <th>Proveedor</th>
                <th>Stock</th>
                <th>Disponibilidad</th>
                <th>Catálogo</th>
                <th>Garantía</th>
                <th style="width:80px"></th>
              </tr>
            </thead>
            <tbody>
              ${products.length === 0
                ? `<tr><td colspan="12"><div class="empty-state" style="padding:32px"><h3>${filtered ? 'Sin resultados' : 'No hay productos'}</h3><p>${filtered ? 'Prueba con otros filtros o términos de búsqueda' : 'Crea tu primer producto para comenzar'}</p></div></td></tr>`
                : products.map((p, i) => `
                  <tr>
                    <td><input type="checkbox" class="product-select-row" data-product-id="${escAttr(p.id)}" aria-label="Seleccionar ${escAttr(p.name)}" ${selectedProductIds.has(p.id) ? 'checked' : ''} /></td>
                    <td><span style="color:var(--text-muted);font-size:.8rem">${products.length - i}</span></td>
                    <td>
                      <div style="display:flex;align-items:center;gap:10px">
                        ${p.images?.[0]
                          ? `<img src="${p.images[0]}" alt="" style="width:36px;height:36px;object-fit:cover;border-radius:4px;background:var(--bg)" />`
                          : `<div style="width:36px;height:36px;border-radius:4px;background:var(--bg);display:flex;align-items:center;justify-content:center;color:var(--text-muted)">
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
                            </div>`
                        }
                          <div>
                            <div style="font-weight:600;font-size:.88rem;cursor:pointer;color:var(--rose)" onclick="window._viewProduct('${p.id}')">${p.name}</div>
                          </div>
                      </div>
                    </td>
                    <td><span style="font-size:.82rem">${p.category || '—'}</span></td>
                    <td class="amount">${formatUSD(p.price)}</td>
                    <td><span style="font-size:.82rem">${formatCommission(p.commission_value, p.commission_currency || 'USD')}</span></td>
                    <td><span style="font-size:.82rem">${p.provider_name || '—'}</span></td>
                    <td><span style="font-size:.82rem">${p.stock}</span></td>
                    <td>
                      <select class="form-control form-control--small product-availability-select" data-product-id="${escAttr(p.id)}" aria-label="Disponibilidad de ${escAttr(p.name)}">
                        <option value="available" ${p.availability_status === 'available' ? 'selected' : ''}>Disponible</option>
                        <option value="unavailable" ${p.availability_status === 'unavailable' ? 'selected' : ''}>Agotado</option>
                        <option value="unknown" ${(!p.availability_status || p.availability_status === 'unknown') ? 'selected' : ''}>Por confirmar</option>
                      </select>
                    </td>
                    <td><span class="badge badge--${p.catalog_visible ? 'active' : 'archived'}">${p.catalog_visible ? 'Publicado' : 'Oculto'}</span></td>
                    <td><span style="font-size:.82rem">${p.warranty || 'no tiene'}</span></td>
                    <td>
                      <div class="actions-cell">
                        <button class="btn btn--sm btn--ghost" onclick="window._toggleVisibility('${p.id}', this)" title="${p.catalog_visible ? 'Ocultar del catálogo' : 'Mostrar en catálogo'}" style="color:${p.catalog_visible ? 'var(--success)' : 'var(--text-muted)'}">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${p.catalog_visible
                            ? '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'
                            : '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>'}
                          </svg>
                        </button>
                        <button class="btn btn--sm btn--ghost" onclick="window._editProduct('${p.id}')" title="Editar">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                        </button>
                        <button class="btn btn--sm btn--ghost" onclick="window._duplicateProduct('${p.id}')" title="Duplicar para otro proveedor">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                        </button>
                        <button class="btn btn--sm btn--ghost" onclick="window._deleteProduct('${p.id}')" title="Eliminar" style="color:var(--error)">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                `).join('')
              }
            </tbody>
          </table>
        </div>
      </div>
      <button class="btn btn--primary btn--fab" onclick="window._openProductForm(null)" title="Nuevo producto">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
      </button>
    </div>
  `;

  // Search/filter
  const searchInput = document.getElementById('filter-search');
  const providerSelect = document.getElementById('filter-provider');
  const catSelect = document.getElementById('filter-category');
  const statusSelect = document.getElementById('filter-status');
  const availabilitySelect = document.getElementById('filter-availability');
  const selectVisible = document.getElementById('product-select-visible');
  const bulkActions = document.getElementById('product-bulk-actions');
  const selectedCount = document.getElementById('product-selected-count');
  const publishSelected = document.getElementById('product-publish-selected');
  const hideSelected = document.getElementById('product-hide-selected');
  const availabilityBulkValue = document.getElementById('product-availability-bulk-value');
  const availabilityBulkApply = document.getElementById('product-availability-bulk-apply');

  const updateSelectionControls = () => {
    const selectedVisible = products.filter(product => selectedProductIds.has(product.id)).length;
    selectVisible.checked = products.length > 0 && selectedVisible === products.length;
    selectVisible.indeterminate = selectedVisible > 0 && selectedVisible < products.length;
    bulkActions.style.display = selectedProductIds.size ? 'flex' : 'none';
    selectedCount.textContent = `${selectedProductIds.size} producto(s) seleccionado(s)`;
  };
  selectVisible.disabled = products.length === 0;
  selectVisible.addEventListener('change', () => {
    for (const product of products) {
      if (selectVisible.checked) selectedProductIds.add(product.id);
      else selectedProductIds.delete(product.id);
    }
    renderTable(currentContainer, filterProducts(allProducts, currentFilter), currentProviders);
  });
  container.querySelectorAll('.product-select-row').forEach(checkbox => {
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) selectedProductIds.add(checkbox.dataset.productId);
      else selectedProductIds.delete(checkbox.dataset.productId);
      updateSelectionControls();
    });
  });
  publishSelected.addEventListener('click', () => setSelectedCatalogVisibility(true));
  hideSelected.addEventListener('click', () => setSelectedCatalogVisibility(false));
  availabilityBulkApply.addEventListener('click', () => {
    if (!availabilityBulkValue.value || !products.length) return;
    setFilteredAvailability(products, availabilityBulkValue.value, availabilityBulkApply);
  });
  container.querySelectorAll('.product-availability-select').forEach(select => {
    select.addEventListener('change', () => {
      const product = allProducts.find(item => item.id === select.dataset.productId);
      if (!product || product.availability_status === select.value) return;
      setAvailability([product.id], select.value, select);
    });
  });
  updateSelectionControls();

  const applyFilters = debounce(() => {
    const searchHadFocus = document.activeElement === searchInput;
    const cursorPos = searchHadFocus ? searchInput.selectionStart : 0;

    currentFilter = {};
    if (searchInput.value.trim()) currentFilter.q = searchInput.value.trim();
    if (providerSelect.value) currentFilter.provider = providerSelect.value;
    if (catSelect.value) currentFilter.category = catSelect.value;
    if (statusSelect.value) currentFilter.catalog_visible = statusSelect.value;
    if (availabilitySelect.value) currentFilter.availability_status = availabilitySelect.value;
    renderTable(currentContainer, filterProducts(allProducts, currentFilter), currentProviders);

    if (searchHadFocus) {
      const input = document.getElementById('filter-search');
      input.focus();
      input.setSelectionRange(cursorPos, cursorPos);
    }
  });

  searchInput.addEventListener('input', applyFilters);
  providerSelect.addEventListener('change', applyFilters);
  catSelect.addEventListener('change', applyFilters);
  statusSelect.addEventListener('change', applyFilters);
  availabilitySelect.addEventListener('change', applyFilters);
}

async function setFilteredAvailability(products, availabilityStatus, button) {
  const statusLabel = availabilityLabels[availabilityStatus];
  const ids = products.map(product => product.id);
  const effect = availabilityStatus === 'unavailable'
    ? 'También se ocultarán del catálogo; al volver a marcarlos disponibles seguirán ocultos hasta que los publiques.'
    : 'Se conservará la visibilidad actual del catálogo y no cambiará el stock.';
  const confirmed = await confirmDialog(
    `¿Marcar los ${ids.length} productos que coinciden con los filtros actuales como “${statusLabel}”? ${effect}`,
    { title: 'Actualizar disponibilidad', confirmText: `Marcar ${statusLabel.toLowerCase()}`, danger: false },
  );
  if (!confirmed) return;
  await setAvailability(ids, availabilityStatus, button);
}

async function setAvailability(ids, availabilityStatus, control) {
  control.disabled = true;
  try {
    const result = await api.setAvailabilityStatus(ids, availabilityStatus);
    for (const product of allProducts) {
      if (ids.includes(product.id)) product.availability_status = availabilityStatus;
    }
    await invalidateProductsCache();
    showToast(`Disponibilidad actualizada para ${result.updated} producto(s)`, 'success');
    await render(currentContainer);
  } catch (err) {
    showToast(err.message, 'error');
    control.disabled = false;
    if (control.matches('.product-availability-select')) {
      const product = allProducts.find(item => item.id === control.dataset.productId);
      if (product) control.value = product.availability_status || 'unknown';
    }
  }
}

async function setSelectedCatalogVisibility(visible) {
  const ids = [...selectedProductIds];
  if (!ids.length) return;
  const unavailableCount = visible
    ? allProducts.filter(product => ids.includes(product.id) && product.availability_status === 'unavailable').length
    : 0;
  const detail = unavailableCount
    ? ` ${unavailableCount} seleccionado(s) figura(n) como agotado(s); se publicarán de todos modos.`
    : '';
  const confirmed = await confirmDialog(
    `${visible ? '¿Publicar' : '¿Ocultar'} ${ids.length} producto(s) ${visible ? 'en' : 'del'} catálogo?${detail}`,
    { title: visible ? 'Publicar productos' : 'Ocultar productos', confirmText: visible ? 'Publicar' : 'Ocultar' },
  );
  if (!confirmed) return;
  try {
    const result = await api.setCatalogVisibility(ids, visible);
    selectedProductIds.clear();
    await invalidateProductsCache();
    await render(currentContainer);
    showToast(`${result.updated} producto(s) ${visible ? 'publicado(s)' : 'ocultado(s)'}`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// ── Global handlers ───────────────────────────────────────────
let formMetaLoaded = false;

async function ensureFormMeta() {
  if (formMetaLoaded) return;
  const [providers, categories] = await Promise.all([api.getProviders(), api.getCategories()]);
  currentProviders = providers;
  currentCategories = categories;
  formMetaLoaded = true;
}

export async function openProductForm(product, options = {}) {
  if (product && !Object.prototype.hasOwnProperty.call(product, 'reference_image')) {
    showToast('El servidor no devolvió la imagen de referencia del producto. Reinicia el panel y vuelve a intentarlo.', 'error');
    return;
  }
  await ensureFormMeta();
  const isDuplicate = !!options.isDuplicate;
  const presetName = options.name;
  const presetPrice = options.price;
  const presetProviderId = options.providerId;
  const presetCatalogVisible = options.catalogVisible;
  const initialAvailability = product && !isDuplicate
    ? (product.availability_status || 'unknown')
    : 'unknown';
  const initialCatalogVisible = product && !isDuplicate
    ? product.catalog_visible !== 0
    : presetCatalogVisible === true;
  const presetImages = Array.isArray(options.images) ? [...options.images] : [];
  const previewImage = options.previewImage || '';
  const initialReferenceImage = product?.reference_image || options.referenceImage || '';
  const initialAdvertisingImage = product?.advertising_image || '';
  const onCreated = options.onCreated;
  const onSaved = options.onSaved;
  const initialImages = product?.images ? [...product.images] : presetImages;
  const wideModal = !!previewImage;
  const modalClass = wideModal ? 'modal-content modal-content--wide' : 'modal-content';

  const previewHtml = previewImage ? `
    <div class="product-form-preview">
      <img src="${escAttr(previewImage)}" alt="Vista previa del producto" id="product-form-preview-img" style="cursor:zoom-in" title="Clic para ampliar" />
      <div class="preview-label">Imagen detectada por OCR</div>
    </div>` : '';

  const formHtml = `
    <form id="product-form">
      <input type="hidden" name="id" value="${isDuplicate ? '' : (product?.id || '')}" />
      <div class="form-group">
        <label>Nombre del producto *</label>
        <input type="text" name="name" class="form-control" value="${escAttr(product?.name || presetName || '')}" required />
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Precio (USD) *</label>
          <input type="number" name="price" class="form-control" value="${escAttr(product?.price ?? presetPrice ?? '')}" step="any" required />
        </div>
        <div class="form-group">
          <label>Categoría</label>
          <select name="category" class="form-control">
            <option value="">Seleccionar</option>
            ${categoryOptions(product?.category)}
          </select>
        </div>
      </div>
      <div class="form-group">
        <label>Descripción</label>
        <textarea name="description" class="form-control" id="product-description">${product?.description || ''}</textarea>
        <button type="button" class="btn btn--sm btn--secondary" id="btn-generate-desc" style="margin-top:6px">
          ✨ Generar descripción con IA
        </button>
      </div>
      <div class="form-row">
        <div class="form-group" style="flex:2">
          <label>Comisión — valor fijo por unidad</label>
          <input type="number" name="commission_value" class="form-control" value="${product?.commission_value || 0}" min="0" step="any" />
        </div>
        <div class="form-group" style="flex:1">
          <label>Moneda</label>
          <select name="commission_currency" class="form-control" id="product-commission-currency">
            <option value="USD" ${(product?.commission_currency || currentProviders.find(pr => pr.id === (product?.provider_id || presetProviderId))?.commission_currency || 'USD') === 'USD' ? 'selected' : ''}>USD</option>
            <option value="MN" ${(product?.commission_currency || currentProviders.find(pr => pr.id === (product?.provider_id || presetProviderId))?.commission_currency || 'USD') === 'MN' ? 'selected' : ''}>MN</option>
          </select>
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;margin-top:-8px;margin-bottom:12px">
        <button type="button" class="btn btn--sm btn--secondary" id="btn-suggest-commission">Sugerir comisión</button>
        <span id="commission-suggestion" style="font-size:.72rem;color:var(--text-muted)"></span>
      </div>
      <small style="color:var(--text-muted);font-size:.75rem;display:block;margin-top:-8px;margin-bottom:12px">Moneda en la que el proveedor paga la comisión. Se hereda del proveedor al crear el producto.</small>
      <div class="form-row">
        <div class="form-group">
          <label>Proveedor</label>
          <select name="provider_id" class="form-control">
            <option value="">Sin proveedor</option>
            ${currentProviders.map(pr =>
              `<option value="${pr.id}" ${(product?.provider_id || presetProviderId) === pr.id ? 'selected' : ''}>${pr.name}</option>`
            ).join('')}
          </select>
        </div>
        <div class="form-group">
          <label>Garantía</label>
          <input type="text" name="warranty" class="form-control" placeholder="Ej: 1 año" value="${product?.warranty || ''}" />
          <div style="display:flex;align-items:center;gap:8px;margin-top:6px">
            <button type="button" class="btn btn--sm btn--secondary" id="btn-suggest-warranty">Sugerir garantía</button>
            <span id="warranty-suggestion" style="font-size:.72rem;color:var(--text-muted)"></span>
          </div>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Stock</label>
          <input type="number" name="stock" class="form-control" value="${product?.stock || 0}" min="0" />
        </div>
        <div class="form-group">
          <label>Disponibilidad del proveedor</label>
          <select name="availability_status" class="form-control">
            <option value="unknown" ${initialAvailability === 'unknown' ? 'selected' : ''}>Por confirmar</option>
            <option value="available" ${initialAvailability === 'available' ? 'selected' : ''}>Disponible</option>
            <option value="unavailable" ${initialAvailability === 'unavailable' ? 'selected' : ''}>Agotado</option>
          </select>
          <small style="color:var(--text-muted);font-size:.72rem">Este dato es independiente de su publicación en el catálogo.</small>
        </div>
        <div class="form-group">
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;padding:8px 0">
            <input type="checkbox" name="catalog_visible" value="1" ${initialCatalogVisible ? 'checked' : ''} style="width:16px;height:16px" />
            Mostrar en catálogo público
          </label>
        </div>
        <div class="form-group">
          <label>Imágenes</label>
          <div id="product-images-thumbs" class="image-thumbnails">
            ${initialImages.map((url, i) =>
              `<div class="img-thumb" data-url="${escAttr(url)}" data-idx="${i}">
                  <img src="${escAttr(url)}" alt="Ampliar imagen ${i + 1} del catálogo" role="button" tabindex="0" title="Clic para ampliar" />
                <button type="button" class="img-thumb-remove" data-url="${escAttr(url)}">&times;</button>
              </div>`
            ).join('')}
          </div>
          <div class="image-input-row">
            <input type="text" id="product-image-url-input" class="form-control" placeholder="https://..." />
            <button type="button" class="btn btn--secondary btn--sm" id="btn-add-image-url">Agregar</button>
            <label class="btn btn--secondary btn--sm" style="cursor:pointer;margin:0">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
              Subir
              <input type="file" accept="image/*" id="product-image-file" style="display:none" />
            </label>
          </div>
          <small style="color:var(--text-muted);font-size:.75rem;display:block;margin-top:4px">Agregá URLs o subí archivos. Arrastrá las imágenes para reordenarlas. La primera es la principal.</small>
        </div>
      </div>
      <div class="form-group">
        <label>Imagen de referencia para Actualización</label>
        <input type="hidden" name="image_url" value="${escAttr(product?.image_url || '')}" />
        <input type="hidden" name="reference_image" id="product-reference-image" value="${escAttr(initialReferenceImage)}" />
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <div id="product-reference-preview" class="product-reference-preview" style="width:76px;height:76px;border:1px dashed var(--border);border-radius:8px;display:grid;place-items:center;overflow:hidden;background:var(--bg)" ${initialReferenceImage ? 'role="button" tabindex="0" title="Clic para ampliar"' : ''} aria-label="${initialReferenceImage ? 'Ampliar imagen de referencia' : 'Sin imagen de referencia'}">
            ${initialReferenceImage ? `<img src="${escAttr(initialReferenceImage)}" alt="Imagen de referencia" style="width:100%;height:100%;object-fit:contain" />` : '<span style="font-size:.68rem;color:var(--text-muted);text-align:center">Sin imagen</span>'}
          </div>
          <div style="display:flex;gap:8px;align-items:center">
            <label class="btn btn--secondary btn--sm" style="cursor:pointer;margin:0">
              Cargar referencia
              <input type="file" accept="image/*" id="product-reference-file" style="display:none" />
            </label>
            <button type="button" class="btn btn--ghost btn--sm" id="product-reference-clear" ${initialReferenceImage ? '' : 'disabled'}>Quitar</button>
          </div>
        </div>
        <small style="color:var(--text-muted);font-size:.75rem;display:block;margin-top:4px">Imagen usada solo para comparar disponibilidad; no se publica en la galería del catálogo.</small>
      </div>
      <div class="form-group">
        <label>Imagen publicitaria</label>
        <input type="hidden" name="advertising_image" id="product-advertising-image" value="${escAttr(initialAdvertisingImage)}" />
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <div id="product-advertising-preview" class="product-advertising-preview" style="width:76px;height:76px;border:1px dashed var(--border);border-radius:8px;display:grid;place-items:center;overflow:hidden;background:var(--bg)" ${initialAdvertisingImage ? 'role="button" tabindex="0" title="Clic para ampliar"' : ''} aria-label="${initialAdvertisingImage ? 'Ampliar imagen publicitaria' : 'Sin imagen publicitaria'}">
            ${initialAdvertisingImage ? `<img src="${escAttr(initialAdvertisingImage)}" alt="Imagen publicitaria" style="width:100%;height:100%;object-fit:cover" />` : '<span style="font-size:.68rem;color:var(--text-muted);text-align:center">Sin imagen</span>'}
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <input type="text" id="product-advertising-url" class="form-control" placeholder="URL de la imagen publicitaria" style="width:220px" />
            <button type="button" class="btn btn--secondary btn--sm" id="product-advertising-url-add">Agregar URL</button>
            <label class="btn btn--secondary btn--sm" style="cursor:pointer;margin:0">
              Cargar imagen
              <input type="file" accept="image/*" id="product-advertising-file" style="display:none" />
            </label>
            <button type="button" class="btn btn--ghost btn--sm" id="product-advertising-clear" ${initialAdvertisingImage ? '' : 'disabled'}>Quitar</button>
          </div>
        </div>
        <small style="color:var(--text-muted);font-size:.75rem;display:block;margin-top:4px">Imagen diseñada para redes sociales. Puede vincularse desde el Planificador sin volver a subirla.</small>
      </div>
      <div class="form-group">
        <label>Texto de publicación</label>
        <textarea name="publish_text" class="form-control" id="product-publish-text" placeholder="Copiado para WhatsApp, Facebook, etc." style="min-height:120px">${escHtml(product?.publish_text || '')}</textarea>
        <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">
          <button type="button" class="btn btn--sm btn--secondary" id="btn-generate-publish">
            📝 Generar texto de publicación
          </button>
          <button type="button" class="btn btn--sm btn--ghost" id="btn-copy-publish" title="Copiar al portapapeles">
            📋 Copiar
          </button>
        </div>
        <small style="color:var(--text-muted);font-size:.75rem;display:block;margin-top:4px">Texto formateado para compartir en redes o mensajería. Se genera automáticamente desde la plantilla configurada en Ajustes.</small>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn--secondary" onclick="closeModal()">Cancelar</button>
        <button type="submit" class="btn btn--primary">${product && !isDuplicate ? 'Guardar cambios' : 'Crear producto'}</button>
      </div>
    </form>`;

  const modalBody = wideModal
    ? `<div class="product-form-split">${previewHtml}<div>${formHtml}</div></div>`
    : formHtml;

  openModal(`
    <div class="modal-header">
      <h2>${isDuplicate ? 'Duplicar producto' : (product ? 'Editar producto' : 'Nuevo producto')}</h2>
      <button class="modal-close" onclick="closeModal()">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
    ${modalBody}
  `, modalClass);

  const form = document.getElementById('product-form');
  const initialSnapshot = snapshotForm(form);

  setModalCloseGuard(async () => {
    if (snapshotForm(form) === initialSnapshot) return true;
    return confirmDialog('¿Descartar los cambios sin guardar?', {
      title: 'Cambios sin guardar',
      confirmText: 'Descartar',
      danger: true,
    });
  });

  // Preview image zoom
  const previewImg = document.getElementById('product-form-preview-img');
  if (previewImg) {
    previewImg.addEventListener('click', () => {
      window._openLightbox([previewImg.src], 0);
    });
  }

  // Inherit commission currency from provider when provider changes
  const providerSelectForm = form.querySelector('[name="provider_id"]');
  const currencySelect = document.getElementById('product-commission-currency');
  const commissionInput = form.querySelector('[name="commission_value"]');
  const commissionSuggestion = document.getElementById('commission-suggestion');
  const suggestCommissionButton = document.getElementById('btn-suggest-commission');
  let commissionAutoFilled = false;
  let commissionTouched = false;
  let commissionTimer = null;
  async function matchCommission(force = false) {
    if (!commissionInput || !currencySelect) return;
    const provId = providerSelectForm?.value;
    const nameInput = form.querySelector('[name="name"]');
    const productName = nameInput?.value?.trim();
    if (!provId || !productName || productName.length < 3) {
      if (commissionSuggestion) commissionSuggestion.textContent = '';
      return;
    }
    const currentValue = Number(commissionInput.value) || 0;
    if (!force && commissionTouched && currentValue > 0) return;
    if (!force && currentValue > 0 && !commissionAutoFilled) return;
    try {
      const result = await api.matchCommission({ provider_id: provId, product_name: productName });
      if (result.ambiguous) {
        if (commissionSuggestion) commissionSuggestion.textContent = 'Hay reglas específicas con comisiones distintas; revisalas.';
        if (force) showToast('La comisión es ambigua: revisá las reglas del proveedor.', 'warning');
        return;
      }
      if (result.matched) {
        commissionInput.value = String(result.commission_value);
        currencySelect.value = result.commission_currency || 'USD';
        commissionAutoFilled = true;
        commissionTouched = false;
        if (commissionSuggestion) {
          commissionSuggestion.textContent = `Sugerencia aplicada: ${result.commission_value} ${result.commission_currency || 'USD'}`;
        }
      } else if (force) {
        if (commissionSuggestion) commissionSuggestion.textContent = 'No hay una regla específica para este producto.';
        showToast('No hay una regla específica para este producto.', 'warning');
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  }
  commissionInput?.addEventListener('input', () => {
    commissionTouched = true;
    commissionAutoFilled = false;
  });
  currencySelect?.addEventListener('change', () => {
    commissionTouched = true;
    commissionAutoFilled = false;
  });
  providerSelectForm?.addEventListener('change', () => {
    commissionTouched = false;
    commissionAutoFilled = false;
    matchCommission();
  });
  const commissionNameInput = form.querySelector('[name="name"]');
  commissionNameInput?.addEventListener('input', () => {
    clearTimeout(commissionTimer);
    commissionTimer = setTimeout(matchCommission, 400);
  });
  suggestCommissionButton?.addEventListener('click', () => matchCommission(true));

  if (providerSelectForm && currencySelect) {
    providerSelectForm.addEventListener('change', () => {
      if (product) return;
      const provId = providerSelectForm.value;
      const prov = currentProviders.find(pr => pr.id === provId);
      if (prov && prov.commission_currency) {
        currencySelect.value = prov.commission_currency;
      }
    });
  }

  // Auto-fill warranty from provider rules
  const warrantyInput = form.querySelector('[name="warranty"]');
  const warrantySuggestion = document.getElementById('warranty-suggestion');
  const suggestWarrantyButton = document.getElementById('btn-suggest-warranty');
  let warrantyAutoFilled = false;
  let warrantyTouched = false;
  let warrantyTimer = null;
  async function matchWarranty(force = false) {
    if (!warrantyInput) return;
    const provId = providerSelectForm?.value;
    const nameInput = form.querySelector('[name="name"]');
    const productName = nameInput?.value?.trim();
    if (!provId || !productName || productName.length < 3) {
      if (warrantySuggestion) warrantySuggestion.textContent = '';
      return;
    }
    if (!force && warrantyTouched && warrantyInput.value.trim()) return;
    if (!force && warrantyInput.value.trim() && !warrantyAutoFilled) return;
    try {
      const result = await api.matchWarranty({ provider_id: provId, product_name: productName });
      if (result.ambiguous) {
        if (warrantySuggestion) warrantySuggestion.textContent = 'Hay reglas específicas con garantías distintas; revisalas.';
        if (force) showToast('La garantía es ambigua: revisá las reglas del proveedor.', 'warning');
        return;
      }
      if (result.warranty) {
        warrantyInput.value = result.warranty;
        warrantyAutoFilled = true;
        warrantyTouched = false;
        if (warrantySuggestion) warrantySuggestion.textContent = `Sugerencia aplicada: ${result.warranty}`;
      } else if (force) {
        if (warrantySuggestion) warrantySuggestion.textContent = 'No hay una regla específica para este producto.';
        showToast('No hay una regla específica para este producto.', 'warning');
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  }
  warrantyInput.addEventListener('input', () => {
    warrantyTouched = true;
    warrantyAutoFilled = false;
  });
  if (providerSelectForm) {
    providerSelectForm.addEventListener('change', () => {
      warrantyAutoFilled = false;
      warrantyTouched = false;
      matchWarranty();
    });
  }
  const nameInput = form.querySelector('[name="name"]');
  if (nameInput) {
    nameInput.addEventListener('input', () => {
      clearTimeout(warrantyTimer);
      warrantyTimer = setTimeout(matchWarranty, 400);
    });
  }
  suggestWarrantyButton?.addEventListener('click', () => matchWarranty(true));

  const productImages = [...initialImages];
  const thumbsContainer = document.getElementById('product-images-thumbs');
  const fileInput = document.getElementById('product-image-file');
  const urlInput = document.getElementById('product-image-url-input');
  const addUrlBtn = document.getElementById('btn-add-image-url');
  const referenceImageInput = document.getElementById('product-reference-image');
  const referenceFileInput = document.getElementById('product-reference-file');
  const referencePreview = document.getElementById('product-reference-preview');
  const referenceClearButton = document.getElementById('product-reference-clear');
  const advertisingImageInput = document.getElementById('product-advertising-image');
  const advertisingUrlInput = document.getElementById('product-advertising-url');
  const advertisingUrlButton = document.getElementById('product-advertising-url-add');
  const advertisingFileInput = document.getElementById('product-advertising-file');
  const advertisingPreview = document.getElementById('product-advertising-preview');
  const advertisingClearButton = document.getElementById('product-advertising-clear');
  let dragIndex = null;

  function renderReferenceImage(url) {
    referenceImageInput.value = url;
    referencePreview.innerHTML = url
      ? `<img src="${escAttr(url)}" alt="Imagen de referencia" style="width:100%;height:100%;object-fit:contain" />`
      : '<span style="font-size:.68rem;color:var(--text-muted);text-align:center">Sin imagen</span>';
    referencePreview.setAttribute('aria-label', url ? 'Ampliar imagen de referencia' : 'Sin imagen de referencia');
    referencePreview.title = url ? 'Clic para ampliar' : '';
    if (url) {
      referencePreview.setAttribute('role', 'button');
      referencePreview.tabIndex = 0;
    } else {
      referencePreview.removeAttribute('role');
      referencePreview.removeAttribute('tabindex');
    }
    referenceClearButton.disabled = !url;
  }

  referencePreview.addEventListener('click', () => {
    if (referenceImageInput.value) window._openLightbox([referenceImageInput.value]);
  });
  referencePreview.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && referenceImageInput.value) {
      event.preventDefault();
      window._openLightbox([referenceImageInput.value]);
    }
  });

  referenceFileInput?.addEventListener('change', async () => {
    const file = referenceFileInput.files?.[0];
    if (!file) return;
    try {
      referenceFileInput.disabled = true;
      const result = await api.uploadImage(file);
      renderReferenceImage(result.url);
      showToast('Imagen de referencia cargada', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      referenceFileInput.disabled = false;
      referenceFileInput.value = '';
    }
  });
  referenceClearButton?.addEventListener('click', () => renderReferenceImage(''));

  function renderAdvertisingImage(url) {
    advertisingImageInput.value = url;
    advertisingPreview.innerHTML = url
      ? `<img src="${escAttr(url)}" alt="Imagen publicitaria" style="width:100%;height:100%;object-fit:cover" />`
      : '<span style="font-size:.68rem;color:var(--text-muted);text-align:center">Sin imagen</span>';
    advertisingPreview.setAttribute('aria-label', url ? 'Ampliar imagen publicitaria' : 'Sin imagen publicitaria');
    advertisingPreview.title = url ? 'Clic para ampliar' : '';
    if (url) {
      advertisingPreview.setAttribute('role', 'button');
      advertisingPreview.tabIndex = 0;
    } else {
      advertisingPreview.removeAttribute('role');
      advertisingPreview.removeAttribute('tabindex');
    }
    advertisingClearButton.disabled = !url;
  }

  advertisingPreview?.addEventListener('click', () => {
    if (advertisingImageInput.value) window._openLightbox([advertisingImageInput.value]);
  });
  advertisingPreview?.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && advertisingImageInput.value) {
      event.preventDefault();
      window._openLightbox([advertisingImageInput.value]);
    }
  });
  advertisingUrlButton?.addEventListener('click', () => {
    const url = advertisingUrlInput.value.trim();
    if (!url) return showToast('Ingresá una URL de imagen publicitaria', 'warning');
    renderAdvertisingImage(url);
    advertisingUrlInput.value = '';
  });
  advertisingFileInput?.addEventListener('change', async () => {
    const file = advertisingFileInput.files?.[0];
    if (!file) return;
    try {
      advertisingFileInput.disabled = true;
      const result = await api.uploadImage(file);
      renderAdvertisingImage(result.url);
      showToast('Imagen publicitaria cargada', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      advertisingFileInput.disabled = false;
      advertisingFileInput.value = '';
    }
  });
  advertisingClearButton?.addEventListener('click', () => renderAdvertisingImage(''));

  function renderThumbs() {
    thumbsContainer.innerHTML = productImages.map((url, i) =>
      `<div class="img-thumb" draggable="true" data-url="${escAttr(url)}" data-idx="${i}">
        <img src="${escAttr(url)}" alt="Ampliar imagen ${i + 1} del catálogo" role="button" tabindex="0" title="Clic para ampliar" />
        <button type="button" class="img-thumb-remove" data-url="${escAttr(url)}">&times;</button>
      </div>`
    ).join('');
  }

  thumbsContainer.addEventListener('click', (event) => {
    const removeButton = event.target.closest('.img-thumb-remove');
    if (removeButton) {
      event.stopPropagation();
      const idx = productImages.indexOf(removeButton.dataset.url);
      if (idx !== -1) productImages.splice(idx, 1);
      renderThumbs();
      return;
    }
    openProductImage(event.target);
  });

  function openProductImage(target) {
    const image = target.closest('.img-thumb img');
    if (!image) return;
    window._openLightbox(productImages, Number(image.closest('.img-thumb').dataset.idx));
  }
  thumbsContainer.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (!event.target.closest('.img-thumb img')) return;
    event.preventDefault();
    openProductImage(event.target);
  });

  thumbsContainer.addEventListener('dragstart', (e) => {
    const el = e.target.closest('.img-thumb');
    if (!el) return;
    dragIndex = parseInt(el.dataset.idx);
    el.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', '');
  });

  thumbsContainer.addEventListener('dragenter', (e) => {
    const el = e.target.closest('.img-thumb');
    if (!el || parseInt(el.dataset.idx) === dragIndex) return;
    if (el.contains(e.relatedTarget)) return;
    el.classList.add('drag-over');
  });

  thumbsContainer.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  });

  thumbsContainer.addEventListener('dragleave', (e) => {
    const el = e.target.closest('.img-thumb');
    if (!el) return;
    if (el.contains(e.relatedTarget)) return;
    el.classList.remove('drag-over');
  });

  thumbsContainer.addEventListener('drop', (e) => {
    e.preventDefault();
    const el = e.target.closest('.img-thumb');
    if (!el) return;
    el.classList.remove('drag-over');
    const toIdx = parseInt(el.dataset.idx);
    if (dragIndex !== null && toIdx !== dragIndex) {
      const [moved] = productImages.splice(dragIndex, 1);
      productImages.splice(toIdx, 0, moved);
      renderThumbs();
    }
    dragIndex = null;
  });

  thumbsContainer.addEventListener('dragend', () => {
    thumbsContainer.querySelectorAll('.img-thumb').forEach(t => t.classList.remove('dragging', 'drag-over'));
    dragIndex = null;
  });

  addUrlBtn?.addEventListener('click', () => {
    const url = urlInput.value.trim();
    if (!url) return;
    productImages.push(url);
    urlInput.value = '';
    renderThumbs();
  });

  urlInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addUrlBtn?.click();
    }
  });

  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      fileInput.disabled = true;
      const res = await api.uploadImage(file);
      productImages.push(res.url);
      renderThumbs();
      showToast('Imagen subida', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      fileInput.disabled = false;
      fileInput.value = '';
    }
  });

  const generateDescBtn = document.getElementById('btn-generate-desc');
  generateDescBtn?.addEventListener('click', async () => {
    const name = form.querySelector('[name="name"]')?.value?.trim();
    if (!name) {
      showToast('Primero ingresá el nombre del producto', 'warning');
      return;
    }
    const category = form.querySelector('[name="category"]')?.value || '';
    const warranty = form.querySelector('[name="warranty"]')?.value || '';
    const existingDesc = form.querySelector('[name="description"]')?.value || '';

    generateDescBtn.disabled = true;
    generateDescBtn.textContent = 'Generando...';
    try {
      const res = await api.generateDescription({ name, category, warranty, description: existingDesc });
      const descField = document.getElementById('product-description');
      if (descField) {
        descField.value = res.description;
        descField.dispatchEvent(new Event('input', { bubbles: true }));
      }
      showToast('Descripción generada', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      generateDescBtn.disabled = false;
      generateDescBtn.textContent = '✨ Generar descripción con IA';
    }
  });

  const publishBtn = document.getElementById('btn-generate-publish');
  publishBtn?.addEventListener('click', async () => {
    const fd = new FormData(form);
    const data = Object.fromEntries(fd);
    const price = parseFloat(data.price) || 0;

    let settingsData;
    try {
      settingsData = await api.getSettings();
    } catch {
      showToast('Error al cargar configuración', 'error');
      return;
    }
    const template = settingsData.publish_config?.template || '';

    let text = template
      .replace(/\{NAME\}/g, data.name || '')
      .replace(/\{PRICE\}/g, price.toFixed(2))
      .replace(/\{DESCRIPTION\}/g, data.description || '')
      .replace(/\{WARRANTY\}/g, data.warranty || '')
      .replace(/\{CATEGORY\}/g, data.category || '')
      .replace(/\{STOCK\}/g, data.stock || '0');

    const publishField = document.getElementById('product-publish-text');
    if (publishField) {
      publishField.value = text;
      publishField.dispatchEvent(new Event('input', { bubbles: true }));
      publishField.style.minHeight = Math.max(120, text.split('\n').length * 22) + 'px';
    }
    showToast('Texto de publicación generado', 'success');
  });

  const copyBtn = document.getElementById('btn-copy-publish');
  copyBtn?.addEventListener('click', async () => {
    const text = document.getElementById('product-publish-text')?.value;
    if (!text) {
      showToast('No hay texto para copiar', 'warning');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('Copiado al portapapeles', 'success');
    } catch {
      showToast('No se pudo copiar. Seleccioná el texto manualmente.', 'error');
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const data = Object.fromEntries(fd);
    data.commission_type = 'fixed';
    data.commission_value = parseFloat(data.commission_value) || 0;
    data.images = productImages;
    data.reference_image = referenceImageInput.value;
    data.advertising_image = advertisingImageInput.value;
    const catalogCb = e.target.querySelector('[name="catalog_visible"]');
    data.catalog_visible = catalogCb && catalogCb.checked ? 1 : 0;

    try {
      let createdProduct;
      if (product && !isDuplicate) {
        const savedProduct = await api.updateProduct(product.id, data);
        if (savedProduct.reference_image !== data.reference_image) {
          throw new Error('El servidor no confirmó la imagen de referencia guardada. El producto no se cerró; revisa la conexión con el servidor e inténtalo nuevamente.');
        }
        showToast('Producto actualizado', 'success');
      } else {
        createdProduct = await api.createProduct(data);
        if (createdProduct.reference_image !== data.reference_image) {
          throw new Error('El servidor no confirmó la imagen de referencia guardada. El producto no se cerró; revisa la conexión con el servidor e inténtalo nuevamente.');
        }
        showToast('Producto creado', 'success');
      }
      await invalidateProductsCache();
      closeModal(true);
      refreshSidebarCounts();
      if (product && !isDuplicate && onSaved) {
        await onSaved(product.id, data);
      } else if (onCreated) {
        await onCreated(createdProduct?.id || data.id, data.name);
      } else {
        render(currentContainer);
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

window._openProductForm = function(product, options = {}) {
  openProductForm(product, options);
};

window._duplicateProduct = async function(id) {
  try {
    const product = await api.getProduct(id);
    window._openProductForm(product, { isDuplicate: true });
  } catch (err) {
    showToast('Error al cargar producto', 'error');
  }
};

function snapshotForm(form) {
  return JSON.stringify(Object.fromEntries(new FormData(form)));
}

window._editProduct = async function(id) {
  try {
    const product = await api.getProduct(id);
    window._openProductForm(product);
  } catch (err) {
    showToast('Error al cargar producto', 'error');
  }
};

window._viewProduct = async function(id) {
  try {
    const p = await api.getProduct(id);
    const images = p.images?.length ? p.images : [];
    openModal(`
      <div class="modal-header">
        <h2>${escHtml(p.name)}</h2>
        <button class="modal-close" onclick="closeModal()">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="product-detail">
        <div class="product-detail-gallery">
          ${images.length > 0
            ? `
              <div class="gallery-main">
                <img src="${escAttr(images[0])}" alt="${escAttr(p.name)}" id="gallery-main-img" />
              </div>
              ${images.length > 1 ? `
                <div class="gallery-thumbs" id="gallery-thumbs">
                  ${images.map((url, i) =>
                    `<img src="${escAttr(url)}" alt="" class="gallery-thumb${i === 0 ? ' active' : ''}" data-index="${i}" />`
                  ).join('')}
                </div>
              ` : ''}
            `
            : `<div class="product-detail-image--empty" style="width:100%;padding:48px;text-align:center">
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="margin:0 auto 8px"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
                <span style="color:var(--text-muted);font-size:.85rem">Sin imagen</span>
              </div>`
          }
        </div>
        <div class="product-detail-info">
          <div class="detail-row">
            <span class="detail-label">Precio</span>
            <span class="detail-value">${formatUSD(p.price)}</span>
          </div>
          ${p.category ? `<div class="detail-row"><span class="detail-label">Categoría</span><span class="detail-value">${escHtml(p.category)}</span></div>` : ''}
          ${p.description ? `<div class="detail-row detail-row--col"><span class="detail-label">Descripción</span><div class="detail-text">${formatDescription(p.description)}</div></div>` : ''}
          <div class="detail-row">
            <span class="detail-label">Comisión</span>
            <span class="detail-value">${p.commission_value > 0 ? formatCommission(p.commission_value, p.commission_currency || 'USD') + ' / ud.' : '—'}</span>
          </div>
          <div class="detail-row">
            <span class="detail-label">Stock</span>
            <span class="detail-value">${p.stock}</span>
          </div>
          ${p.provider_name ? `<div class="detail-row"><span class="detail-label">Proveedor</span><span class="detail-value">${escHtml(p.provider_name)}</span></div>` : ''}
          ${p.warranty ? `<div class="detail-row"><span class="detail-label">Garantía</span><span class="detail-value">${escHtml(p.warranty)}</span></div>` : ''}
          <div class="detail-row">
            <span class="detail-label">Disponibilidad</span>
            <span class="detail-value">${availabilityLabels[p.availability_status] || availabilityLabels.unknown}</span>
          </div>
          <div class="detail-row">
            <span class="detail-label">Catálogo</span>
            <span class="detail-value">${p.catalog_visible ? 'Publicado' : 'Oculto'}</span>
          </div>
          ${p.image_url ? `<div class="detail-row">
            <span class="detail-label">Ficha</span>
            <span class="detail-value"><a href="${escAttr(p.image_url)}" target="_blank" rel="noopener" class="btn btn--sm btn--primary" style="display:inline-flex">Ver ficha completa</a></span>
          </div>` : ''}
        </div>
      </div>
      ${p.publish_text ? `<div class="publish-text-section">
        <div class="publish-text-label">Texto de publicación</div>
        <div class="publish-text-content">${escHtml(p.publish_text)}</div>
      </div>` : ''}
      <div class="form-actions">
        <button type="button" class="btn btn--secondary" onclick="closeModal()">Cerrar</button>
      </div>
    `);

    setModalCloseGuard(null);

    const galleryImg = document.getElementById('gallery-main-img');
    if (galleryImg) {
      galleryImg.addEventListener('click', () => {
        if (!images.length) return;
        const currentSrc = galleryImg.getAttribute('src');
        const idx = images.indexOf(currentSrc);
        window._openLightbox(images, idx >= 0 ? idx : 0);
      });

      const thumbs = document.querySelectorAll('.gallery-thumb');
      thumbs.forEach(thumb => {
        thumb.addEventListener('click', () => {
          const idx = parseInt(thumb.dataset.index);
          galleryImg.style.opacity = '0';
          setTimeout(() => {
            galleryImg.setAttribute('src', images[idx]);
            galleryImg.style.opacity = '1';
          }, 120);
          thumbs.forEach(t => t.classList.remove('active'));
          thumb.classList.add('active');
        });
      });
    }
  } catch (err) {
    showToast('Error al cargar producto', 'error');
  }
};

window._openLightbox = function(images, startIdx = 0) {
  let currentIdx = startIdx;
  const overlay = document.createElement('div');
  overlay.className = 'lightbox-overlay';
  overlay.innerHTML = `
    <button class="lightbox-close">&times;</button>
    ${images.length > 1 ? '<button class="lightbox-nav lightbox-prev">&lsaquo;</button><button class="lightbox-nav lightbox-next">&rsaquo;</button>' : ''}
    <div class="lightbox-image-wrap">
      <img src="${escAttr(images[currentIdx])}" alt="" class="lightbox-image" />
    </div>
    <div class="lightbox-counter">${currentIdx + 1} / ${images.length}</div>
  `;

  const img = overlay.querySelector('.lightbox-image');
  const counter = overlay.querySelector('.lightbox-counter');

  function destroy() {
    overlay.remove();
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onKey);
  }

  function showImage(i) {
    currentIdx = i;
    img.src = images[currentIdx];
    if (counter) counter.textContent = `${currentIdx + 1} / ${images.length}`;
  }

  function onKey(e) {
    if (e.key === 'Escape') destroy();
    if (e.key === 'ArrowLeft') showImage((currentIdx - 1 + images.length) % images.length);
    if (e.key === 'ArrowRight') showImage((currentIdx + 1) % images.length);
  }

  const prev = overlay.querySelector('.lightbox-prev');
  const next = overlay.querySelector('.lightbox-next');
  if (prev) prev.addEventListener('click', (e) => { e.stopPropagation(); showImage((currentIdx - 1 + images.length) % images.length); });
  if (next) next.addEventListener('click', (e) => { e.stopPropagation(); showImage((currentIdx + 1) % images.length); });

  overlay.addEventListener('click', destroy);
  img.addEventListener('click', (e) => e.stopPropagation());
  overlay.querySelector('.lightbox-close')?.addEventListener('click', destroy);

  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
  document.body.style.overflow = 'hidden';
};

window._toggleVisibility = async function(id) {
  try {
    await api.toggleVisibility(id);
    await invalidateProductsCache();
    render(currentContainer);
    showToast('Visibilidad actualizada', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
};

window._deleteProduct = async function(id) {
  const ok = await confirmDialog('¿Eliminar este producto? Esta acción no se puede deshacer.');
  if (!ok) return;
  try {
    const res = await api.deleteProduct(id);
    showToast(res.message, 'success');
    await invalidateProductsCache();
    refreshSidebarCounts();
    render(currentContainer);
  } catch (err) {
    showToast(err.message, 'error');
  }
};
