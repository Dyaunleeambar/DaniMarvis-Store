import { api } from '../db/api.js';
import { openModal, closeModal, showToast, confirmDialog, refreshSidebarCounts } from '../core/app.js';

let currentContainer = null;
let currentProviders = [];

function orderProvidersByProductCount(providers) {
  return [...providers].sort((left, right) =>
    (Number(right.product_count) || 0) - (Number(left.product_count) || 0)
    || String(left.name || '').localeCompare(String(right.name || ''), 'es', { sensitivity: 'base' })
  );
}

function escHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escAttr(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export async function render(container, preferredProviderId = null) {
  currentContainer = container;
  container.innerHTML = '<div style="padding:40px;text-align:center;color:var(--text-secondary)">Cargando proveedores...</div>';

  try {
    const providers = await api.getProviders();
    currentProviders = providers;
    const selectedProviderId = preferredProviderId && providers.some(p => p.id === preferredProviderId)
      ? preferredProviderId
      : (orderProvidersByProductCount(providers)[0]?.id || null);
    await renderProviderWorkspace(container, providers, selectedProviderId, false);
  } catch (err) {
    container.innerHTML = `<div class="empty-state"><h3>Error</h3><p>${err.message}</p></div>`;
  }
}

function providerListHtml(providers, selectedId) {
  const orderedProviders = orderProvidersByProductCount(providers);
  return orderedProviders.length
    ? orderedProviders.map(provider => `
      <button type="button" class="provider-list-item ${provider.id === selectedId ? 'is-selected' : ''}"
        data-provider-id="${escAttr(provider.id)}">
        <span class="provider-list-item__name">${escHtml(provider.name)}</span>
        <span class="provider-list-item__meta">${Number(provider.product_count) || 0} producto(s)</span>
      </button>`).join('')
    : '<div class="provider-list-empty">No hay proveedores registrados.</div>';
}

function warrantyBadge(warrantyText) {
  const normalized = String(warrantyText || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if (normalized === 'sin informacion') {
    return '<span class="provider-rule-badge provider-rule-badge--unknown">Sin información</span>';
  }
  if (normalized === 'no tiene' || normalized === 'no tiene garantia') {
    return '<span class="provider-rule-badge provider-rule-badge--none">No tiene</span>';
  }
  return `<span class="provider-rule-badge provider-rule-badge--duration">${escHtml(warrantyText || 'Sin garantía')}</span>`;
}

function warrantyRulesHtml(rules) {
  if (!rules.length) {
    return '<div class="provider-rules-empty">No hay reglas de garantía.</div>';
  }
  return `
    <div class="provider-rules-table">
      <div class="provider-rules-table__head">
        <span>Artículo</span>
        <span>Garantía</span>
      </div>
      ${rules.map(rule => `
        <div class="provider-rules-table__row">
          <span>${escHtml(rule.keyword)}</span>
          ${warrantyBadge(rule.warranty_text)}
        </div>`).join('')}
    </div>`;
}

function commissionRulesHtml(rules) {
  if (!rules.length) {
    return '<div class="provider-rules-empty">No hay reglas de comisión.</div>';
  }
  return `
    <div class="provider-rules-table provider-rules-table--commission">
      <div class="provider-rules-table__head">
        <span>Artículo</span>
        <span>Comisión</span>
      </div>
      ${rules.map(rule => `
        <div class="provider-rules-table__row">
          <span>${escHtml(rule.keyword)}</span>
          <span class="provider-rule-badge provider-rule-badge--commission">${escHtml(rule.commission_value)} ${escHtml(rule.commission_currency || 'USD')}</span>
        </div>`).join('')}
    </div>`;
}

function providerFichaHtml(provider, warrantyRules, commissionRules, createMode) {
  const isEditing = !!provider && !createMode;
  const title = isEditing ? provider.name : 'Nuevo proveedor';
  return `
    <div class="provider-ficha">
      <div class="provider-ficha__header">
        <div>
          <h2 class="provider-ficha__title">${escHtml(title)}</h2>
          <p>${isEditing ? `${Number(provider.product_count) || 0} producto(s) asociados` : 'Completa los datos del proveedor'}</p>
        </div>
        ${isEditing ? `
          <button type="button" class="btn btn--ghost provider-ficha__delete" id="provider-delete">
            Eliminar proveedor
          </button>` : ''}
      </div>

      <div class="provider-ficha__tabs" role="tablist">
        <button type="button" class="provider-ficha__tab is-active" data-provider-tab="contact">Datos</button>
        <button type="button" class="provider-ficha__tab" data-provider-tab="operation">Operación</button>
        <button type="button" class="provider-ficha__tab" data-provider-tab="warranty">Garantías</button>
        <button type="button" class="provider-ficha__tab" data-provider-tab="commission">Comisiones</button>
        <button type="button" class="provider-ficha__tab" data-provider-tab="client-texts">Textos para clientes</button>
      </div>

      <form id="provider-form">
        <input type="hidden" name="id" value="${escAttr(provider?.id || '')}" />
        <div class="provider-ficha__panel" data-provider-panel="contact">
          <div class="provider-ficha__section">
            <h3>Datos de contacto</h3>
            <div class="provider-data-summary">
              <div class="form-group">
                <label>Nombre del proveedor *</label>
                <input type="text" name="name" class="form-control" value="${escAttr(provider?.name || '')}" required />
              </div>
              <div class="form-group">
                <label>Persona de contacto</label>
                <input type="text" name="contact" class="form-control" value="${escAttr(provider?.contact || '')}" />
              </div>
              <div class="form-group">
                <label>Teléfono</label>
                <input type="text" name="phone" class="form-control" value="${escAttr(provider?.phone || '')}" />
              </div>
              <div class="form-group">
                <label>Email</label>
                <input type="email" name="email" class="form-control" value="${escAttr(provider?.email || '')}" />
              </div>
              <div class="form-group">
                <label>Moneda de comisión</label>
                <select name="commission_currency" class="form-control">
                  <option value="USD" ${(provider?.commission_currency || 'USD') === 'USD' ? 'selected' : ''}>USD — Dólares</option>
                  <option value="MN" ${provider?.commission_currency === 'MN' ? 'selected' : ''}>MN — Peso nacional</option>
                </select>
              </div>
            </div>

            <div class="provider-data-content">
              <div class="form-group provider-data-content__info">
                <label>Información del proveedor</label>
                <textarea name="info" class="form-control provider-ficha__textarea provider-ficha__textarea--data">${escHtml(provider?.info || '')}</textarea>
              </div>
              <div class="provider-data-resizer" role="separator" aria-label="Cambiar ancho entre información y notas"
                aria-orientation="vertical" tabindex="0"></div>
              <div class="form-group provider-data-content__notes">
                <label>Notas</label>
                <textarea name="notes" class="form-control provider-ficha__textarea provider-ficha__textarea--data">${escHtml(provider?.notes || '')}</textarea>
              </div>
            </div>
          </div>
        </div>

        <div class="provider-ficha__panel" data-provider-panel="operation" hidden>
          <div class="provider-ficha__section">
            <h3>Operación</h3>
            <div class="provider-operation-summary">
                <div class="form-group provider-operation-summary__route">
                  <label>Días de rutas de domicilio</label>
                  <textarea name="route_days" class="form-control provider-ficha__textarea provider-operation-summary__textarea">${escHtml(provider?.route_days || '')}</textarea>
                </div>
                <div class="provider-operation-summary-resizer" role="separator" aria-label="Cambiar ancho entre días de ruta y días de pago"
                  aria-orientation="vertical" tabindex="0"></div>
                <div class="form-group provider-operation-summary__payment">
                  <label>Días de pago de comisiones</label>
                  <textarea name="commission_payment_days" class="form-control provider-ficha__textarea provider-operation-summary__textarea">${escHtml(provider?.commission_payment_days || '')}</textarea>
                </div>
            </div>
            <div class="provider-operation-content">
                <div class="form-group provider-operation-content__payment">
                  <label>Formas de pago</label>
                  <textarea name="payment_methods" class="form-control provider-ficha__textarea provider-operation__textarea">${escHtml(provider?.payment_methods || '')}</textarea>
                </div>
                <div class="provider-operation-resizer" role="separator" aria-label="Cambiar ancho entre formas de pago y métodos de trabajo"
                  aria-orientation="vertical" tabindex="0"></div>
                <div class="form-group provider-operation-content__work">
                  <label>Métodos de trabajo</label>
                  <textarea name="work_methods" class="form-control provider-ficha__textarea provider-operation__textarea">${escHtml(provider?.work_methods || '')}</textarea>
              </div>
            </div>
          </div>
        </div>

        <div class="provider-ficha__panel" data-provider-panel="warranty" hidden>
          <div class="provider-ficha__section">
            <div class="provider-ficha__section-header">
              <div>
                <h3>Garantías</h3>
                <p>Reglas que se sugieren al crear o editar productos.</p>
              </div>
              ${isEditing ? '<button type="button" class="btn btn--primary provider-ficha__paste" id="provider-paste-warranty">Pegar lista de WhatsApp</button>' : ''}
            </div>
            ${isEditing ? warrantyRulesHtml(warrantyRules) : '<div class="provider-rules-empty">Guarda el proveedor para gestionar garantías.</div>'}
            <div class="form-group provider-ficha__conditions">
              <label>Texto de condiciones de garantía</label>
              <textarea name="warranty_conditions" class="form-control provider-ficha__textarea">${escHtml(provider?.warranty_conditions || '')}</textarea>
            </div>
            ${isEditing ? `
              <button type="button" class="btn btn--secondary" id="provider-copy-warranty">
                Copiar garantías para cliente
              </button>` : ''}
          </div>
        </div>

        <div class="provider-ficha__panel" data-provider-panel="commission" hidden>
          <div class="provider-ficha__section">
            <div class="provider-ficha__section-header">
              <div>
                <h3>Comisiones</h3>
                <p>Reglas que se sugieren al crear o editar productos.</p>
              </div>
              ${isEditing ? '<button type="button" class="btn btn--primary provider-ficha__paste" id="provider-paste-commission">Pegar lista de WhatsApp</button>' : ''}
            </div>
            ${isEditing ? commissionRulesHtml(commissionRules) : '<div class="provider-rules-empty">Guarda el proveedor para gestionar comisiones.</div>'}
          </div>
        </div>

        <div class="provider-ficha__panel" data-provider-panel="client-texts" hidden>
          <div class="provider-ficha__section">
            <h3>Textos para clientes</h3>
            <div class="form-group">
              <label>Textos guardados</label>
              <textarea id="provider-client-texts" name="client_texts" class="form-control provider-ficha__textarea provider-ficha__textarea--large">${escHtml(provider?.client_texts || '')}</textarea>
            </div>
            <button type="button" class="btn btn--secondary" id="provider-client-copy">Copiar textos</button>
          </div>
        </div>

        <div class="provider-ficha__actions">
          <button type="submit" class="btn btn--primary">${isEditing ? 'Guardar cambios' : 'Crear proveedor'}</button>
        </div>
      </form>
    </div>`;
}

async function renderProviderWorkspace(container, providers, providerId, createMode) {
  let provider = null;
  let warrantyRules = [];
  let commissionRules = [];

  if (!createMode && providerId) {
    [provider, warrantyRules, commissionRules] = await Promise.all([
      api.getProvider(providerId),
      api.getWarrantyRules(providerId),
      api.getCommissionRules(providerId),
    ]);
  }

  container.innerHTML = `
    <div class="provider-layout">
      <aside class="provider-sidebar">
        <div class="provider-sidebar__header">
          <h1>Proveedores</h1>
          <span>${providers.length} registrado(s)</span>
        </div>
        <input id="provider-search" type="search" class="provider-sidebar__search"
          placeholder="Buscar proveedor..." autocomplete="off" />
        <div id="provider-list" class="provider-sidebar__list">
          ${providerListHtml(providers, providerId)}
        </div>
        <button type="button" class="btn btn--primary provider-sidebar__new" id="provider-new">
          Nuevo proveedor
        </button>
      </aside>
      <div class="provider-ficha-wrap">
        ${providerFichaHtml(provider, warrantyRules, commissionRules, createMode)}
      </div>
    </div>`;

  bindProviderWorkspace(container, providers, provider, createMode);
}

// ── Global handlers ───────────────────────────────────────────
window._openProviderForm = function(provider) {
  openProviderFormDirect(provider || null);
};

async function openProviderFormDirect(provider = null) {
  if (!provider) {
    await renderProviderWorkspace(currentContainer, currentProviders, null, true);
    return;
  }
  await renderProviderWorkspace(currentContainer, currentProviders, provider.id, false);
}

function bindProviderWorkspace(container, providers, provider, createMode) {
  const providerSearch = container.querySelector('#provider-search');
  const providerList = container.querySelector('#provider-list');
  const providerForm = container.querySelector('#provider-form');
  let syncOperationSummaryHeight = null;
  let syncOperationContentHeight = null;
  bindProviderDataResizer(container);
  syncOperationSummaryHeight = bindProviderOperationSummaryResizer(container);
  syncOperationContentHeight = bindProviderOperationResizer(container);

  providerSearch?.addEventListener('input', () => {
    const query = providerSearch.value.trim().toLowerCase();
    const filtered = providers.filter(item => item.name.toLowerCase().includes(query));
    providerList.innerHTML = providerListHtml(filtered, provider?.id || null);
  });

  providerList?.addEventListener('click', async (event) => {
    const item = event.target.closest('[data-provider-id]');
    if (!item) return;
    await openProviderFormDirect({ id: item.dataset.providerId });
  });

  container.querySelector('#provider-new')?.addEventListener('click', () => {
    openProviderFormDirect(null);
  });

  container.querySelectorAll('.provider-ficha__tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const tabName = tab.dataset.providerTab;
      container.querySelectorAll('.provider-ficha__tab').forEach(other => {
        other.classList.toggle('is-active', other === tab);
      });
      container.querySelectorAll('.provider-ficha__panel').forEach(panel => {
        panel.hidden = panel.dataset.providerPanel !== tabName;
      });
      if (tabName === 'operation') {
        syncOperationSummaryHeight?.();
        syncOperationContentHeight?.();
      }
    });
  });

  providerForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(providerForm));
    try {
      let saved;
      if (provider && !createMode) {
        saved = await api.updateProvider(provider.id, data);
        showToast('Proveedor actualizado', 'success');
      } else {
        saved = await api.createProvider(data);
        showToast('Proveedor creado', 'success');
      }

      refreshSidebarCounts();
      await render(currentContainer, saved.id);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#provider-delete')?.addEventListener('click', () => {
    if (provider) window._deleteProvider(provider.id);
  });

  container.querySelector('#provider-paste-warranty')?.addEventListener('click', () => {
    if (provider) window._warrantyRules(provider.id);
  });
  container.querySelector('#provider-paste-commission')?.addEventListener('click', () => {
    if (provider) window._commissionRules(provider.id);
  });

  container.querySelector('#provider-copy-warranty')?.addEventListener('click', async () => {
    const text = providerForm?.querySelector('[name="warranty_conditions"]')?.value || '';
    if (!text.trim()) {
      showToast('No hay condiciones de garantía para copiar', 'warning');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('Condiciones copiadas', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#provider-client-copy')?.addEventListener('click', async () => {
    const text = container.querySelector('#provider-client-texts')?.value || '';
    if (!text.trim()) {
      showToast('No hay textos para copiar', 'warning');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('Textos copiados', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

function bindProviderDataResizer(container) {
  const content = container.querySelector('.provider-data-content');
  const resizer = container.querySelector('.provider-data-resizer');
  if (!content || !resizer) return;

  const storageKey = 'danimarvis_provider_data_split';
  const saved = Number(localStorage.getItem(storageKey));
  const initial = Number.isFinite(saved) && saved >= 55 && saved <= 85 ? saved : 75;
  content.style.setProperty('--provider-info-width', `${initial}%`);

  const applyPosition = (clientX) => {
    const rect = content.getBoundingClientRect();
    const position = ((clientX - rect.left) / rect.width) * 100;
    const clamped = Math.min(85, Math.max(55, position));
    content.style.setProperty('--provider-info-width', `${clamped}%`);
  };

  resizer.addEventListener('pointerdown', (event) => {
    if (window.matchMedia('(max-width: 768px)').matches) return;
    event.preventDefault();
    resizer.setPointerCapture(event.pointerId);
    content.classList.add('is-resizing');
    applyPosition(event.clientX);
  });

  resizer.addEventListener('pointermove', (event) => {
    if (!resizer.hasPointerCapture(event.pointerId)) return;
    applyPosition(event.clientX);
  });

  const finishResize = (event) => {
    if (!resizer.hasPointerCapture(event.pointerId)) return;
    resizer.releasePointerCapture(event.pointerId);
    content.classList.remove('is-resizing');
    const width = content.style.getPropertyValue('--provider-info-width');
    localStorage.setItem(storageKey, String(parseFloat(width)));
  };
  resizer.addEventListener('pointerup', finishResize);
  resizer.addEventListener('pointercancel', finishResize);

  resizer.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const current = parseFloat(content.style.getPropertyValue('--provider-info-width')) || initial;
    const delta = event.key === 'ArrowLeft' ? -2 : 2;
    const next = Math.min(85, Math.max(55, current + delta));
    content.style.setProperty('--provider-info-width', `${next}%`);
    localStorage.setItem(storageKey, String(next));
  });

}

function bindProviderOperationResizer(container) {
  const content = container.querySelector('.provider-operation-content');
  const resizer = container.querySelector('.provider-operation-resizer');
  if (!content || !resizer) return;

  const storageKey = 'danimarvis_provider_operation_split';
  const saved = Number(localStorage.getItem(storageKey));
  const initial = Number.isFinite(saved) && saved >= 55 && saved <= 85 ? saved : 75;
  content.style.setProperty('--provider-operation-payment-width', `${initial}%`);

  const textareas = [...content.querySelectorAll('.provider-operation__textarea')];
  let syncFrame = null;
  const syncTextareaHeight = () => {
    if (syncFrame) cancelAnimationFrame(syncFrame);
    syncFrame = requestAnimationFrame(() => {
      textareas.forEach(textarea => {
        textarea.style.height = 'auto';
        textarea.style.maxHeight = 'none';
        textarea.style.overflowY = 'hidden';
      });
      const maxHeight = Math.max(
        ...textareas.map(textarea => textarea.scrollHeight + textarea.offsetHeight - textarea.clientHeight),
        92,
      );
      textareas.forEach(textarea => {
        textarea.style.height = `${Math.ceil(maxHeight)}px`;
      });
      syncFrame = null;
    });
  };
  textareas.forEach(textarea => {
    textarea.addEventListener('input', syncTextareaHeight);
  });
  syncTextareaHeight();

  const applyPosition = (clientX) => {
    const rect = content.getBoundingClientRect();
    const position = ((clientX - rect.left) / rect.width) * 100;
    const clamped = Math.min(85, Math.max(55, position));
    content.style.setProperty('--provider-operation-payment-width', `${clamped}%`);
    syncTextareaHeight();
  };

  resizer.addEventListener('pointerdown', (event) => {
    if (window.matchMedia('(max-width: 768px)').matches) return;
    event.preventDefault();
    resizer.setPointerCapture(event.pointerId);
    content.classList.add('is-resizing');
    applyPosition(event.clientX);
  });

  resizer.addEventListener('pointermove', (event) => {
    if (!resizer.hasPointerCapture(event.pointerId)) return;
    applyPosition(event.clientX);
  });

  const finishResize = (event) => {
    if (!resizer.hasPointerCapture(event.pointerId)) return;
    resizer.releasePointerCapture(event.pointerId);
    content.classList.remove('is-resizing');
    const width = content.style.getPropertyValue('--provider-operation-payment-width');
    localStorage.setItem(storageKey, String(parseFloat(width)));
  };
  resizer.addEventListener('pointerup', finishResize);
  resizer.addEventListener('pointercancel', finishResize);

  resizer.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const current = parseFloat(content.style.getPropertyValue('--provider-operation-payment-width')) || initial;
    const delta = event.key === 'ArrowLeft' ? -2 : 2;
    const next = Math.min(85, Math.max(55, current + delta));
    content.style.setProperty('--provider-operation-payment-width', `${next}%`);
    syncTextareaHeight();
    localStorage.setItem(storageKey, String(next));
  });

  return syncTextareaHeight;
}

function bindProviderOperationSummaryResizer(container) {
  const content = container.querySelector('.provider-operation-summary');
  const resizer = container.querySelector('.provider-operation-summary-resizer');
  if (!content || !resizer) return;

  const storageKey = 'danimarvis_provider_operation_summary_split';
  const saved = Number(localStorage.getItem(storageKey));
  const initial = Number.isFinite(saved) && saved >= 55 && saved <= 85 ? saved : 75;
  content.style.setProperty('--provider-operation-route-width', `${initial}%`);

  const textareas = [...content.querySelectorAll('.provider-operation-summary__textarea')];
  let syncFrame = null;
  const syncTextareaHeight = () => {
    if (syncFrame) cancelAnimationFrame(syncFrame);
    syncFrame = requestAnimationFrame(() => {
      textareas.forEach(textarea => {
        textarea.style.height = 'auto';
        textarea.style.maxHeight = 'none';
        textarea.style.overflowY = 'hidden';
      });
      const maxHeight = Math.max(
        ...textareas.map(textarea => textarea.scrollHeight + textarea.offsetHeight - textarea.clientHeight),
        92,
      );
      textareas.forEach(textarea => {
        textarea.style.height = `${Math.ceil(maxHeight)}px`;
      });
      syncFrame = null;
    });
  };
  textareas.forEach(textarea => {
    textarea.addEventListener('input', syncTextareaHeight);
  });
  window.addEventListener('resize', syncTextareaHeight);
  syncTextareaHeight();

  const applyPosition = (clientX) => {
    const rect = content.getBoundingClientRect();
    const position = ((clientX - rect.left) / rect.width) * 100;
    const clamped = Math.min(85, Math.max(55, position));
    content.style.setProperty('--provider-operation-route-width', `${clamped}%`);
    syncTextareaHeight();
  };

  resizer.addEventListener('pointerdown', (event) => {
    if (window.matchMedia('(max-width: 768px)').matches) return;
    event.preventDefault();
    resizer.setPointerCapture(event.pointerId);
    content.classList.add('is-resizing');
    applyPosition(event.clientX);
  });

  resizer.addEventListener('pointermove', (event) => {
    if (!resizer.hasPointerCapture(event.pointerId)) return;
    applyPosition(event.clientX);
  });

  const finishResize = (event) => {
    if (!resizer.hasPointerCapture(event.pointerId)) return;
    resizer.releasePointerCapture(event.pointerId);
    content.classList.remove('is-resizing');
    const width = content.style.getPropertyValue('--provider-operation-route-width');
    localStorage.setItem(storageKey, String(parseFloat(width)));
  };
  resizer.addEventListener('pointerup', finishResize);
  resizer.addEventListener('pointercancel', finishResize);

  resizer.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const current = parseFloat(content.style.getPropertyValue('--provider-operation-route-width')) || initial;
    const delta = event.key === 'ArrowLeft' ? -2 : 2;
    const next = Math.min(85, Math.max(55, current + delta));
    content.style.setProperty('--provider-operation-route-width', `${next}%`);
    syncTextareaHeight();
    localStorage.setItem(storageKey, String(next));
  });

  return syncTextareaHeight;
}

window._editProvider = async function(id) {
  try {
    const provider = await api.getProvider(id);
    window._openProviderForm(provider);
  } catch (err) {
    showToast('Error al cargar proveedor', 'error');
  }
};

window._deleteProvider = async function(id) {
  let provider;
  try {
    provider = await api.getProvider(id);
  } catch (err) {
    showToast(err.message, 'error');
    return;
  }
  const rules = Number(provider.warranty_rule_count) || 0;
  const ok = await confirmDialog(
    `¿Eliminar a ${provider.name}?${rules ? ` También se eliminarán ${rules} regla(s) de garantía.` : ''} Esta acción no se puede deshacer.`,
  );
  if (!ok) return;
  try {
    const result = await api.deleteProvider(id);
    if (result.folder_cleanup_error) {
      showToast(`Proveedor eliminado, pero no se pudo limpiar su carpeta: ${result.folder_cleanup_error}`, 'warning');
    } else {
      showToast('Proveedor eliminado', 'success');
    }
    refreshSidebarCounts();
    render(currentContainer);
  } catch (err) {
    showToast(err.message, 'error');
  }
};

window._warrantyRules = async function(providerId) {
  let provider;
  let rules = [];
  try {
    provider = await api.getProvider(providerId);
    rules = await api.getWarrantyRules(providerId);
  } catch (err) {
    showToast(err.message, 'error');
    return;
  }
  const providerName = provider.name;

  openModal(`
    <div class="modal-header">
      <h2>Garantías — ${escHtml(providerName)}</h2>
      <button class="modal-close" onclick="closeModal()">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
    <div style="display:flex;flex-direction:column;gap:16px">
      <details open>
        <summary style="cursor:pointer;font-size:.85rem;font-weight:600;margin-bottom:8px">Importar garantías (texto)</summary>
        <p style="font-size:.78rem;color:var(--text-secondary);margin:0 0 8px">Pegá el listado del proveedor. Primero se analiza y se muestra qué cambiaría; nada se guarda hasta que confirmes.</p>
        <textarea id="wr-bulk-text" class="form-control" rows="8" placeholder="Lavadoras- 2 meses&#10;Calderos- no tiene&#10;Microo- 1 mes"></textarea>
        <div style="display:flex;gap:8px;margin-top:8px;align-items:center">
          <button type="button" class="btn btn--primary btn--sm" id="wr-preview">Analizar lista</button>
          <span id="wr-bulk-status" style="font-size:.78rem;color:var(--text-muted)"></span>
        </div>
        <div id="wr-preview-host" style="margin-top:12px"></div>
      </details>

      <details>
        <summary style="cursor:pointer;font-size:.85rem;font-weight:600;margin-bottom:8px">Revisar productos contra las reglas</summary>
        <p style="font-size:.78rem;color:var(--text-secondary);margin:0 0 8px">Compara los productos del proveedor con la garantía sugerida. Las ventas ya registradas no se modifican.</p>
        <button type="button" class="btn btn--secondary btn--sm" id="wr-review">Revisar productos</button>
        <div id="wr-review-host" style="margin-top:12px"></div>
      </details>

      <details>
        <summary style="cursor:pointer;font-size:.85rem;font-weight:600;margin-bottom:8px">Agregar regla individual</summary>
        <div style="display:flex;gap:8px;margin-top:8px">
          <input type="text" id="wr-keyword" class="form-control" placeholder="Palabra clave" style="flex:1" />
          <input type="text" id="wr-warranty" class="form-control" placeholder="Texto de garantía" style="flex:2" />
          <button type="button" class="btn btn--primary btn--sm" id="wr-add">Agregar</button>
        </div>
      </details>

      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <span style="font-size:.85rem;font-weight:600">Reglas existentes (${rules.length})</span>
        </div>
        <div id="wr-list" style="max-height:250px;overflow-y:auto;display:flex;flex-direction:column;gap:4px">
          ${rules.length === 0
            ? '<div style="font-size:.8rem;color:var(--text-muted);padding:12px;text-align:center">No hay reglas de garantía para este proveedor</div>'
            : rules.map(r => `
              <div style="display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--border);border-radius:6px;font-size:.82rem" data-id="${r.id}">
                <span style="font-weight:600;min-width:120px">${escHtml(r.keyword)}</span>
                <span style="flex:1;color:var(--text-secondary)">${escHtml(r.warranty_text)}</span>
                <button type="button" class="btn btn--sm btn--ghost wr-delete" data-id="${r.id}" style="color:var(--error);padding:2px 4px" title="Eliminar">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
              </div>`).join('')}
        </div>
      </div>
    </div>
  `, 'modal-content--wide modal-content--provider-review', {
    allowBackdropClose: false,
    fullScreenMobile: true,
  });

  let previewRows = [];

  function renderPreview(rows) {
    previewRows = rows;
    const labels = {
      new: 'Nuevo',
      changed: 'Cambiado',
      unchanged: 'Sin cambios',
      absent: 'Ausente',
      unrecognized: 'No reconocido',
    };
    const host = document.getElementById('wr-preview-host');
    host.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">
        <b style="font-size:.82rem">Vista previa (${rows.length})</b>
        <button type="button" class="btn btn--primary btn--sm" id="wr-preview-confirm">Confirmar cambios</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;max-height:360px;overflow-y:auto">
        ${rows.map((row, index) => {
          const absent = row.status === 'absent';
          const statusLabel = labels[row.status] || row.status;
          return `
            <div class="wr-preview-row" data-index="${index}" data-status="${escAttr(row.status)}"
              data-existing-id="${escAttr(row.existing_id || '')}"
              style="display:grid;grid-template-columns:110px minmax(130px,1fr) minmax(130px,1fr) auto;gap:8px;align-items:center;padding:8px;border:1px solid var(--border);border-radius:6px">
              <span style="font-size:.72rem;font-weight:600;color:${row.status === 'unrecognized' ? 'var(--error)' : 'var(--text-secondary)'}">${escHtml(statusLabel)}</span>
              ${absent
                ? `<span style="font-size:.78rem;font-weight:600">${escHtml(row.keyword)}</span>
                   <span style="font-size:.78rem">${escHtml(row.warranty_text)}</span>
                   <label style="font-size:.72rem;display:flex;align-items:center;gap:4px"><input type="checkbox" class="wr-delete-absent" /> Eliminar</label>`
                : `<input type="text" class="form-control wr-preview-keyword" value="${escAttr(row.keyword || '')}" placeholder="Artículo" />
                   <input type="text" class="form-control wr-preview-warranty" value="${escAttr(row.warranty_text || '')}" placeholder="Garantía" />
                   <span style="font-size:.68rem;color:var(--text-muted)">${escHtml(row.reason || '')}</span>`}
            </div>`;
        }).join('')}
      </div>
    `;
  }

  document.getElementById('wr-preview').addEventListener('click', async () => {
    const text = document.getElementById('wr-bulk-text').value.trim();
    const status = document.getElementById('wr-bulk-status');
    if (!text) { showToast('Pegá al menos una regla', 'error'); return; }
    try {
      const preview = await api.previewWarrantyRules({ provider_id: providerId, text });
      status.textContent = `${preview.rows.length} fila(s) analizada(s)`;
      renderPreview(preview.rows);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('wr-preview-host').addEventListener('click', async (event) => {
    if (!event.target.closest('#wr-preview-confirm')) return;
    const upserts = [];
    const delete_ids = [];
    document.querySelectorAll('.wr-preview-row').forEach((rowEl, index) => {
      const status = rowEl.dataset.status;
      if (status === 'absent') {
        if (rowEl.querySelector('.wr-delete-absent')?.checked) delete_ids.push(rowEl.dataset.existingId);
        return;
      }
      const keyword = rowEl.querySelector('.wr-preview-keyword')?.value.trim();
      const warranty_text = rowEl.querySelector('.wr-preview-warranty')?.value.trim();
      if (keyword && warranty_text) {
        upserts.push({
          id: rowEl.dataset.existingId || undefined,
          keyword,
          warranty_text,
        });
      }
    });
    if (!upserts.length && !delete_ids.length) {
      showToast('No hay cambios para confirmar', 'warning');
      return;
    }
    const ok = await confirmDialog('¿Guardar los cambios de garantías y eliminar solo las reglas marcadas?', {
      title: 'Confirmar revisión',
      confirmText: 'Confirmar',
    });
    if (!ok) return;
    try {
      const result = await api.applyWarrantyRules({
        provider_id: providerId,
        upserts,
        delete_ids,
        confirmed: true,
      });
      showToast(`${result.saved} regla(s) guardada(s), ${result.deleted} eliminada(s)`, 'success');
      window._warrantyRules(providerId);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('wr-add').addEventListener('click', async () => {
    const keyword = document.getElementById('wr-keyword').value.trim();
    const warranty_text = document.getElementById('wr-warranty').value.trim();
    if (!keyword || !warranty_text) { showToast('Completá ambos campos', 'error'); return; }
    const ok = await confirmDialog('¿Agregar esta regla de garantía?', {
      title: 'Confirmar regla',
      confirmText: 'Agregar',
    });
    if (!ok) return;
    try {
      await api.createWarrantyRule({ provider_id: providerId, keyword, warranty_text });
      showToast('Regla agregada', 'success');
      window._warrantyRules(providerId);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.querySelectorAll('.wr-delete').forEach(btn => {
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog('¿Eliminar esta regla de garantía?', {
        title: 'Confirmar eliminación',
        confirmText: 'Eliminar',
        danger: true,
      });
      if (!ok) return;
      try {
        await api.deleteWarrantyRule(btn.dataset.id);
        btn.closest('[data-id]').remove();
        showToast('Regla eliminada', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.getElementById('wr-review').addEventListener('click', async () => {
    const host = document.getElementById('wr-review-host');
    try {
      const review = await api.reviewWarrantyRules(providerId);
      const mismatches = review.products.filter(product => product.status !== 'unchanged');
      host.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">
          <b style="font-size:.82rem">${mismatches.length} producto(s) por revisar</b>
          ${mismatches.some(product => product.status === 'mismatch')
            ? '<button type="button" class="btn btn--primary btn--sm" id="wr-review-apply">Aplicar seleccionados</button>'
            : ''}
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;max-height:320px;overflow-y:auto">
          ${mismatches.map(product => `
            <div style="display:grid;grid-template-columns:auto 1fr 1fr auto;gap:8px;align-items:center;padding:8px;border:1px solid var(--border);border-radius:6px">
              ${product.status === 'mismatch'
                ? `<input type="checkbox" class="wr-review-select" value="${escAttr(product.id)}" />`
                : '<span></span>'}
              <span style="font-size:.78rem;font-weight:600">${escHtml(product.name)}</span>
              <span style="font-size:.72rem;color:var(--text-secondary)">
                Actual: ${escHtml(product.current_warranty || 'vacío')} ·
                ${product.status === 'mismatch' ? `Sugerida: ${escHtml(product.suggested_warranty)}` : (product.status === 'ambiguous' ? 'Reglas ambiguas' : 'Sin regla específica')}
              </span>
              ${product.status === 'mismatch'
                ? `<button type="button" class="btn btn--sm btn--secondary wr-review-one" data-id="${escAttr(product.id)}">Aplicar</button>`
                : '<span></span>'}
            </div>`).join('')}
        </div>
      `;
      document.querySelectorAll('.wr-review-one').forEach(button => {
        button.addEventListener('click', async () => {
          const ok = await confirmDialog('¿Cambiar la garantía de este producto?', {
            title: 'Confirmar garantía',
            confirmText: 'Aplicar',
          });
          if (!ok) return;
          try {
            await api.applyWarrantyReview({
              provider_id: providerId,
              product_ids: [button.dataset.id],
              confirmed: true,
            });
            showToast('Garantía del producto actualizada', 'success');
            document.getElementById('wr-review').click();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
      document.getElementById('wr-review-apply')?.addEventListener('click', async () => {
        const ids = [...document.querySelectorAll('.wr-review-select:checked')].map(input => input.value);
        if (!ids.length) { showToast('Seleccioná al menos un producto', 'warning'); return; }
        const ok = await confirmDialog(`¿Aplicar la garantía sugerida a ${ids.length} producto(s)?`, {
          title: 'Confirmar revisión',
          confirmText: 'Aplicar',
        });
        if (!ok) return;
        try {
          const result = await api.applyWarrantyReview({
            provider_id: providerId,
            product_ids: ids,
            confirmed: true,
          });
          showToast(`${result.updated} producto(s) actualizado(s)`, 'success');
          document.getElementById('wr-review').click();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
};

window._commissionRules = async function(providerId) {
  let provider;
  let rules = [];
  try {
    provider = await api.getProvider(providerId);
    rules = await api.getCommissionRules(providerId);
  } catch (err) {
    showToast(err.message, 'error');
    return;
  }

  openModal(`
    <div class="modal-header">
      <h2>Comisiones — ${escHtml(provider.name)}</h2>
      <button class="modal-close" onclick="closeModal()">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
    <div style="display:flex;flex-direction:column;gap:16px">
      <details open>
        <summary style="cursor:pointer;font-size:.85rem;font-weight:600;margin-bottom:8px">Importar comisiones (texto)</summary>
        <p style="font-size:.78rem;color:var(--text-secondary);margin:0 0 8px">Pegá el listado del proveedor. Los encabezados como <code>👉5 usd</code> aplican a los artículos siguientes. Primero se analiza; nada se guarda hasta confirmar.</p>
        <textarea id="cr-bulk-text" class="form-control" rows="8" placeholder="👉5 usd&#10;Licuadoras recargables&#10;Cajitas de TV"></textarea>
        <div style="display:flex;gap:8px;margin-top:8px;align-items:center">
          <button type="button" class="btn btn--primary btn--sm" id="cr-preview">Analizar lista</button>
          <span id="cr-bulk-status" style="font-size:.78rem;color:var(--text-muted)"></span>
        </div>
        <div id="cr-preview-host" style="margin-top:12px"></div>
      </details>

      <details>
        <summary style="cursor:pointer;font-size:.85rem;font-weight:600;margin-bottom:8px">Revisar productos contra las reglas</summary>
        <p style="font-size:.78rem;color:var(--text-secondary);margin:0 0 8px">Las ventas ya registradas no se modifican.</p>
        <button type="button" class="btn btn--secondary btn--sm" id="cr-review">Revisar productos</button>
        <div id="cr-review-host" style="margin-top:12px"></div>
      </details>

      <details>
        <summary style="cursor:pointer;font-size:.85rem;font-weight:600;margin-bottom:8px">Agregar regla individual</summary>
        <div style="display:flex;gap:8px;margin-top:8px;align-items:end">
          <input type="text" id="cr-keyword" class="form-control" placeholder="Artículo" style="flex:2" />
          <input type="number" id="cr-value" class="form-control" placeholder="Comisión" min="0" step="any" style="flex:1" />
          <select id="cr-currency" class="form-control" style="flex:0 0 90px">
            <option value="USD">USD</option>
            <option value="MN">MN</option>
          </select>
          <button type="button" class="btn btn--primary btn--sm" id="cr-add">Agregar</button>
        </div>
      </details>

      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <span style="font-size:.85rem;font-weight:600">Reglas existentes (${rules.length})</span>
        </div>
        <div style="max-height:250px;overflow-y:auto;display:flex;flex-direction:column;gap:4px">
          ${rules.length === 0
            ? '<div style="font-size:.8rem;color:var(--text-muted);padding:12px;text-align:center">No hay reglas de comisión para este proveedor</div>'
            : rules.map(rule => `
              <div style="display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--border);border-radius:6px;font-size:.82rem">
                <span style="font-weight:600;min-width:150px">${escHtml(rule.keyword)}</span>
                <span style="flex:1;color:var(--text-secondary)">${escHtml(rule.commission_value)} ${escHtml(rule.commission_currency || 'USD')}</span>
                <button type="button" class="btn btn--sm btn--ghost cr-delete" data-id="${escAttr(rule.id)}" style="color:var(--error)" title="Eliminar">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
              </div>`).join('')}
        </div>
      </div>
    </div>
  `, 'modal-content--wide modal-content--provider-review', {
    allowBackdropClose: false,
    fullScreenMobile: true,
  });

  function renderPreview(rows) {
    const labels = {
      new: 'Nuevo',
      changed: 'Cambiado',
      unchanged: 'Sin cambios',
      absent: 'Ausente',
      unrecognized: 'No reconocido',
      choice_required: 'Elegir comisión',
    };
    const host = document.getElementById('cr-preview-host');
    host.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">
        <b style="font-size:.82rem">Vista previa (${rows.length})</b>
        <button type="button" class="btn btn--primary btn--sm" id="cr-preview-confirm">Confirmar cambios</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;max-height:360px;overflow-y:auto">
        ${rows.map((row, index) => {
          const absent = row.status === 'absent';
          const choice = row.status === 'choice_required';
          return `
            <div class="cr-preview-row" data-index="${index}" data-status="${escAttr(row.status)}"
              data-existing-id="${escAttr(row.existing_id || '')}"
              data-keyword="${escAttr(row.keyword || '')}"
              style="display:grid;grid-template-columns:110px minmax(130px,1fr) minmax(130px,1fr) auto;gap:8px;align-items:center;padding:8px;border:1px solid var(--border);border-radius:6px">
              <span style="font-size:.72rem;font-weight:600;color:${row.status === 'unrecognized' ? 'var(--error)' : 'var(--text-secondary)'}">${escHtml(labels[row.status] || row.status)}</span>
              ${absent
                ? `<span style="font-size:.78rem;font-weight:600">${escHtml(row.keyword)}</span>
                   <span style="font-size:.78rem">${escHtml(row.commission_value)} ${escHtml(row.commission_currency || 'USD')}</span>
                   <label style="font-size:.72rem;display:flex;align-items:center;gap:4px"><input type="checkbox" class="cr-delete-absent" /> Eliminar</label>`
                : choice
                  ? `<span style="font-size:.78rem;font-weight:600">${escHtml(row.keyword)}</span>
                     <select class="form-control cr-preview-choice">
                       ${row.choices.map(choice => `<option value="${escAttr(choice.commission_value)}|${escAttr(choice.commission_currency)}">${escHtml(choice.commission_value)} ${escHtml(choice.commission_currency)}</option>`).join('')}
                     </select>
                     <span style="font-size:.68rem;color:var(--text-muted)">Elegí el importe correcto</span>`
                  : `<input type="text" class="form-control cr-preview-keyword" value="${escAttr(row.keyword || '')}" />
                     <div style="display:flex;gap:6px">
                       <input type="number" class="form-control cr-preview-value" value="${escAttr(row.commission_value ?? '')}" min="0" step="any" />
                       <select class="form-control cr-preview-currency" style="width:85px">
                         <option value="USD" ${(row.commission_currency || 'USD') === 'USD' ? 'selected' : ''}>USD</option>
                         <option value="MN" ${(row.commission_currency || 'USD') === 'MN' ? 'selected' : ''}>MN</option>
                       </select>
                     </div>
                     <span style="font-size:.68rem;color:var(--text-muted)">${escHtml(row.reason || '')}</span>`}
            </div>`;
        }).join('')}
      </div>
    `;
  }

  document.getElementById('cr-preview').addEventListener('click', async () => {
    const text = document.getElementById('cr-bulk-text').value.trim();
    const status = document.getElementById('cr-bulk-status');
    if (!text) { showToast('Pegá al menos una regla', 'error'); return; }
    try {
      const preview = await api.previewCommissionRules({ provider_id: providerId, text });
      status.textContent = `${preview.rows.length} fila(s) analizada(s)`;
      renderPreview(preview.rows);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('cr-preview-host').addEventListener('click', async (event) => {
    if (!event.target.closest('#cr-preview-confirm')) return;
    const upserts = [];
    const delete_ids = [];
    document.querySelectorAll('.cr-preview-row').forEach(rowEl => {
      const status = rowEl.dataset.status;
      if (status === 'absent') {
        if (rowEl.querySelector('.cr-delete-absent')?.checked) delete_ids.push(rowEl.dataset.existingId);
        return;
      }
      const keyword = rowEl.querySelector('.cr-preview-keyword')?.value.trim();
      if (status === 'choice_required') {
        const selected = rowEl.querySelector('.cr-preview-choice')?.value || '';
        const [commission_value, commission_currency] = selected.split('|');
        const choiceKeyword = rowEl.dataset.keyword;
        if (choiceKeyword && selected) {
          upserts.push({
            keyword: choiceKeyword,
            commission_value: Number(commission_value),
            commission_currency: commission_currency || 'USD',
          });
        }
        return;
      }
      const commission_value = Number(rowEl.querySelector('.cr-preview-value')?.value);
      const commission_currency = rowEl.querySelector('.cr-preview-currency')?.value || 'USD';
      if (keyword && Number.isFinite(commission_value)) {
        upserts.push({
          id: rowEl.dataset.existingId || undefined,
          keyword,
          commission_value,
          commission_currency,
        });
      }
    });
    if (!upserts.length && !delete_ids.length) {
      showToast('No hay cambios para confirmar', 'warning');
      return;
    }
    const ok = await confirmDialog('¿Guardar los cambios de comisiones y eliminar solo las reglas marcadas?', {
      title: 'Confirmar revisión',
      confirmText: 'Confirmar',
    });
    if (!ok) return;
    try {
      const result = await api.applyCommissionRules({
        provider_id: providerId,
        upserts,
        delete_ids,
        confirmed: true,
      });
      showToast(`${result.saved} regla(s) guardada(s), ${result.deleted} eliminada(s)`, 'success');
      window._commissionRules(providerId);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('cr-add').addEventListener('click', async () => {
    const keyword = document.getElementById('cr-keyword').value.trim();
    const commission_value = Number(document.getElementById('cr-value').value);
    const commission_currency = document.getElementById('cr-currency').value;
    if (!keyword || !Number.isFinite(commission_value)) {
      showToast('Completá artículo y comisión', 'error');
      return;
    }
    const ok = await confirmDialog('¿Agregar esta regla de comisión?', {
      title: 'Confirmar regla',
      confirmText: 'Agregar',
    });
    if (!ok) return;
    try {
      await api.createCommissionRule({ provider_id: providerId, keyword, commission_value, commission_currency });
      showToast('Regla agregada', 'success');
      window._commissionRules(providerId);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.querySelectorAll('.cr-delete').forEach(button => {
    button.addEventListener('click', async () => {
      const ok = await confirmDialog('¿Eliminar esta regla de comisión?', {
        title: 'Confirmar eliminación',
        confirmText: 'Eliminar',
        danger: true,
      });
      if (!ok) return;
      try {
        await api.deleteCommissionRule(button.dataset.id);
        showToast('Regla eliminada', 'success');
        window._commissionRules(providerId);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.getElementById('cr-review').addEventListener('click', async () => {
    const host = document.getElementById('cr-review-host');
    try {
      const review = await api.reviewCommissionRules(providerId);
      const mismatches = review.products.filter(product => product.status !== 'unchanged');
      host.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">
          <b style="font-size:.82rem">${mismatches.length} producto(s) por revisar</b>
          ${mismatches.some(product => product.status === 'mismatch')
            ? '<button type="button" class="btn btn--primary btn--sm" id="cr-review-apply">Aplicar seleccionados</button>'
            : ''}
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;max-height:320px;overflow-y:auto">
          ${mismatches.map(product => `
            <div style="display:grid;grid-template-columns:auto 1fr 1fr auto;gap:8px;align-items:center;padding:8px;border:1px solid var(--border);border-radius:6px">
              ${product.status === 'mismatch'
                ? `<input type="checkbox" class="cr-review-select" value="${escAttr(product.id)}" />`
                : '<span></span>'}
              <span style="font-size:.78rem;font-weight:600">${escHtml(product.name)}</span>
              <span style="font-size:.72rem;color:var(--text-secondary)">
                Actual: ${escHtml(product.current_value)} ${escHtml(product.current_currency)} ·
                ${product.status === 'mismatch' ? `Sugerida: ${escHtml(product.suggested_value)} ${escHtml(product.suggested_currency)}` : (product.status === 'ambiguous' ? 'Reglas ambiguas' : 'Sin regla específica')}
              </span>
              ${product.status === 'mismatch'
                ? `<button type="button" class="btn btn--sm btn--secondary cr-review-one" data-id="${escAttr(product.id)}">Aplicar</button>`
                : '<span></span>'}
            </div>`).join('')}
        </div>
      `;
      document.querySelectorAll('.cr-review-one').forEach(button => {
        button.addEventListener('click', async () => {
          const ok = await confirmDialog('¿Cambiar la comisión de este producto?', {
            title: 'Confirmar comisión',
            confirmText: 'Aplicar',
          });
          if (!ok) return;
          try {
            await api.applyCommissionReview({
              provider_id: providerId,
              product_ids: [button.dataset.id],
              confirmed: true,
            });
            showToast('Comisión del producto actualizada', 'success');
            document.getElementById('cr-review').click();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
      document.getElementById('cr-review-apply')?.addEventListener('click', async () => {
        const ids = [...document.querySelectorAll('.cr-review-select:checked')].map(input => input.value);
        if (!ids.length) { showToast('Seleccioná al menos un producto', 'warning'); return; }
        const ok = await confirmDialog(`¿Aplicar la comisión sugerida a ${ids.length} producto(s)?`, {
          title: 'Confirmar revisión',
          confirmText: 'Aplicar',
        });
        if (!ok) return;
        try {
          const result = await api.applyCommissionReview({
            provider_id: providerId,
            product_ids: ids,
            confirmed: true,
          });
          showToast(`${result.updated} producto(s) actualizado(s)`, 'success');
          document.getElementById('cr-review').click();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
};
