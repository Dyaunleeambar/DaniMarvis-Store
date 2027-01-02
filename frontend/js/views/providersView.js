import { api } from '../db/api.js';
import { openModal, closeModal, showToast, confirmDialog, refreshSidebarCounts } from '../core/app.js';
import { invalidateProductsCache } from '../services/index.js';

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
    <div class="provider-rule-results">
      ${rules.map(rule => `
        <article class="provider-rule-result">
          <div class="provider-rule-result__field">
            <span class="provider-rule-result__label">Artículo</span>
            <span class="provider-rule-result__value">${escHtml(rule.keyword)}</span>
          </div>
          <div class="provider-rule-result__field">
            <span class="provider-rule-result__label">Garantía</span>
            ${warrantyBadge(rule.warranty_text)}
          </div>
          <div class="provider-rule-result__actions">
            <button type="button" class="btn btn--sm btn--secondary" data-warranty-edit-id="${escAttr(rule.id)}"
              aria-label="Editar regla para ${escAttr(rule.keyword)}">Editar</button>
            <button type="button" class="btn btn--sm btn--ghost provider-rule-result__delete"
              data-warranty-rule-id="${escAttr(rule.id)}"
              aria-label="Eliminar regla para ${escAttr(rule.keyword)}">Eliminar</button>
          </div>
        </article>`).join('')}
    </div>`;
}

function warrantySearchForms(value) {
  const normalized = String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
  if (!normalized) return [];

  return normalized.split(' ').reduce((forms, word) => {
    const wordForms = new Set([word]);
    if (word.length > 3 && word.endsWith('s')) wordForms.add(word.slice(0, -1));
    if (word.length > 4 && word.endsWith('es')) wordForms.add(word.slice(0, -2));
    if (word.length > 4 && word.endsWith('ces')) wordForms.add(`${word.slice(0, -3)}z`);
    return forms.flatMap(prefix => [...wordForms].map(form => `${prefix}${form} `));
  }, ['']).map(form => form.trim());
}

function warrantyRuleMatches(rule, queryForms) {
  const keywordForms = warrantySearchForms(rule.keyword);
  return queryForms.some(query => keywordForms.some(keyword => keyword.includes(query)));
}

function providerWarrantySearchHtml(ruleCount) {
  const countLabel = ruleCount === 1 ? 'regla registrada' : 'reglas registradas';
  return `
    <div class="provider-rule-search">
      <p class="provider-rule-search__count" id="provider-warranty-count" aria-live="polite">
        ${ruleCount} ${countLabel}. Escribe un artículo para buscarlo.
      </p>
      <label for="provider-warranty-search">Buscar artículo</label>
      <div class="provider-rule-search__controls">
        <input type="search" id="provider-warranty-search" class="form-control"
          placeholder="Ej.: lavadora" autocomplete="off" aria-controls="provider-warranty-results" />
        <button type="button" class="btn btn--secondary" id="provider-warranty-clear">Limpiar</button>
      </div>
      <div id="provider-warranty-results" class="provider-rule-search__results"
        role="status" aria-live="polite" aria-relevant="additions text">
        <p class="provider-rule-search__hint">Escribe parte del nombre para ver las reglas coincidentes.</p>
      </div>
      <button type="button" class="provider-rule-search__toggle" id="provider-warranty-toggle-all"
        aria-expanded="false" aria-controls="provider-warranty-all">Ver todas las reglas</button>
      <div id="provider-warranty-all" class="provider-rule-search__all" hidden></div>
    </div>`;
}

function commissionRulesHtml(rules) {
  if (!rules.length) {
    return '<div class="provider-rules-empty">No hay reglas de comisión.</div>';
  }
  return `
    <div class="provider-rule-results">
      ${rules.map(rule => `
        <article class="provider-rule-result">
          <div class="provider-rule-result__field">
            <span class="provider-rule-result__label">Artículo</span>
            <span class="provider-rule-result__value">${escHtml(rule.keyword)}</span>
          </div>
          <div class="provider-rule-result__field">
            <span class="provider-rule-result__label">Comisión</span>
            <span class="provider-rule-badge provider-rule-badge--commission">${escHtml(rule.commission_value)} ${escHtml(rule.commission_currency || 'USD')}</span>
          </div>
          <div class="provider-rule-result__actions">
            <button type="button" class="btn btn--sm btn--secondary" data-commission-edit-id="${escAttr(rule.id)}"
              aria-label="Editar regla de comisión para ${escAttr(rule.keyword)}">Editar</button>
            <button type="button" class="btn btn--sm btn--ghost provider-rule-result__delete"
              data-commission-rule-id="${escAttr(rule.id)}"
              aria-label="Eliminar regla de comisión para ${escAttr(rule.keyword)}">Eliminar</button>
          </div>
        </article>`).join('')}
    </div>`;
}

function providerCommissionSearchHtml(ruleCount) {
  const countLabel = ruleCount === 1 ? 'regla registrada' : 'reglas registradas';
  return `
    <div class="provider-rule-search">
      <p class="provider-rule-search__count" id="provider-commission-count" aria-live="polite">
        ${ruleCount} ${countLabel}. Busca por artículo o importe de comisión.
      </p>
      <label for="provider-commission-search">Buscar artículo o importe</label>
      <div class="provider-rule-search__controls">
        <input type="search" id="provider-commission-search" class="form-control"
          placeholder="Ej.: lavadora, 10.5 o USD" autocomplete="off" aria-controls="provider-commission-results" />
        <button type="button" class="btn btn--secondary" id="provider-commission-clear">Limpiar</button>
      </div>
      <div id="provider-commission-results" class="provider-rule-search__results"
        role="status" aria-live="polite" aria-relevant="additions text">
        <p class="provider-rule-search__hint">Escribe parte del artículo, el importe o la moneda.</p>
      </div>
      <button type="button" class="provider-rule-search__toggle" id="provider-commission-toggle-all"
        aria-expanded="false" aria-controls="provider-commission-all">Ver todas las reglas</button>
      <div id="provider-commission-all" class="provider-rule-search__all" hidden></div>
    </div>`;
}

function commissionRuleMatches(rule, queryForms) {
  const keywordForms = warrantySearchForms(rule.keyword);
  const commissionForms = warrantySearchForms(`${rule.commission_value} ${rule.commission_currency || 'USD'}`);
  const numericQueries = queryForms
    .filter(query => /^\d+(?:[.,]\d+)?$/.test(query))
    .map(query => Number(query.replace(',', '.')));
  const exactAmountMatch = numericQueries.some(query => Number.isFinite(query) && query === Number(rule.commission_value));
  return exactAmountMatch || queryForms.some(query =>
    keywordForms.some(keyword => keyword.includes(query))
    || commissionForms.some(commission => commission.replace(/,/g, '.').includes(query.replace(/,/g, '.')))
  );
}

function openProviderRuleEditor(providerId, rule, type, onSaved) {
  const isWarranty = type === 'warranty';
  const title = isWarranty ? 'Editar regla de garantía' : 'Editar regla de comisión';
  const formId = 'provider-rule-edit-form';
  const articleInputId = 'provider-rule-edit-article';
  const returnFocusTo = document.activeElement;
  const detailsHtml = isWarranty
    ? `<div class="form-group">
         <label for="provider-rule-edit-warranty">Garantía</label>
         <input type="text" id="provider-rule-edit-warranty" class="form-control"
           value="${escAttr(rule.warranty_text)}" required />
       </div>`
    : `<div class="form-group">
         <label for="provider-rule-edit-commission">Importe de comisión</label>
         <input type="number" id="provider-rule-edit-commission" class="form-control"
           min="0" step="any" value="${escAttr(rule.commission_value)}" required />
       </div>
       <div class="form-group">
         <label for="provider-rule-edit-currency">Moneda</label>
         <select id="provider-rule-edit-currency" class="form-control">
           <option value="USD" ${(rule.commission_currency || 'USD') === 'USD' ? 'selected' : ''}>USD</option>
           <option value="MN" ${rule.commission_currency === 'MN' ? 'selected' : ''}>MN</option>
         </select>
       </div>`;

  openModal(`
    <div class="modal-header">
      <h2>${title}</h2>
      <button type="button" class="modal-close" data-provider-rule-edit-close aria-label="Cerrar">×</button>
    </div>
    <form id="${formId}">
      <div class="form-group">
        <label for="${articleInputId}">Artículo</label>
        <input type="text" id="${articleInputId}" class="form-control"
          value="${escAttr(rule.keyword)}" required />
      </div>
      ${detailsHtml}
      <div class="provider-rule-edit__actions">
        <button type="button" class="btn btn--secondary" data-provider-rule-edit-close>Cancelar</button>
        <button type="submit" class="btn btn--primary">Guardar cambios</button>
      </div>
    </form>
  `, 'modal-content', { allowBackdropClose: false });

  const form = document.getElementById(formId);
  const closeButtons = document.querySelectorAll('[data-provider-rule-edit-close]');
  const closeEditor = async () => {
    await closeModal();
    if (returnFocusTo?.isConnected) returnFocusTo.focus();
  };
  closeButtons.forEach(button => button.addEventListener('click', closeEditor));
  form.querySelector(`#${articleInputId}`).focus();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const keyword = form.querySelector(`#${articleInputId}`).value.trim();
    if (!keyword) {
      showToast('El artículo es obligatorio', 'warning');
      form.querySelector(`#${articleInputId}`).focus();
      return;
    }

    try {
      let updated;
      if (isWarranty) {
        const warranty_text = form.querySelector('#provider-rule-edit-warranty').value.trim();
        if (!warranty_text) {
          showToast('La garantía es obligatoria', 'warning');
          form.querySelector('#provider-rule-edit-warranty').focus();
          return;
        }
        await api.applyWarrantyRules({
          provider_id: providerId,
          upserts: [{ id: rule.id, keyword, warranty_text }],
          delete_ids: [],
          confirmed: true,
        });
        updated = { keyword, warranty_text };
      } else {
        const rawValue = form.querySelector('#provider-rule-edit-commission').value.trim();
        const commission_value = Number(rawValue);
        const commission_currency = form.querySelector('#provider-rule-edit-currency').value;
        if (!rawValue || !Number.isFinite(commission_value) || commission_value < 0) {
          showToast('Escribe un importe de comisión válido', 'warning');
          form.querySelector('#provider-rule-edit-commission').focus();
          return;
        }
        await api.applyCommissionRules({
          provider_id: providerId,
          upserts: [{ id: rule.id, keyword, commission_value, commission_currency }],
          delete_ids: [],
          confirmed: true,
        });
        updated = { keyword, commission_value, commission_currency };
      }

      const focusTarget = onSaved(updated);
      await closeModal();
      if (focusTarget?.isConnected) focusTarget.focus();
      else if (returnFocusTo?.isConnected) returnFocusTo.focus();
      showToast(isWarranty ? 'Regla de garantía actualizada' : 'Regla de comisión actualizada', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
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
            ${isEditing
              ? providerWarrantySearchHtml(warrantyRules.length)
              : '<div class="provider-rules-empty">Guarda el proveedor para gestionar garantías.</div>'}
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
            ${isEditing
              ? providerCommissionSearchHtml(commissionRules.length)
              : '<div class="provider-rules-empty">Guarda el proveedor para gestionar comisiones.</div>'}
          </div>
        </div>

        <div class="provider-ficha__panel" data-provider-panel="client-texts" hidden>
          <div class="provider-ficha__section">
            <h3>Textos para clientes</h3>
            <div class="provider-client-texts-content">
              <div class="form-group">
                <label for="provider-warranty-conditions">Condiciones de garantía</label>
                <textarea id="provider-warranty-conditions" name="warranty_conditions" class="form-control provider-ficha__textarea provider-client-texts__textarea">${escHtml(provider?.warranty_conditions || '')}</textarea>
                <button type="button" class="btn btn--secondary provider-client-texts__copy" id="provider-copy-warranty">
                  Copiar condiciones
                </button>
              </div>
              <div class="provider-client-texts-resizer" role="separator" aria-label="Cambiar ancho entre condiciones de garantía y plantilla de pedido"
                aria-orientation="vertical" tabindex="0"></div>
              <div class="form-group">
                <label for="provider-order-template">Plantilla de pedido</label>
                <textarea id="provider-order-template" name="order_template" class="form-control provider-ficha__textarea provider-client-texts__textarea">${escHtml(provider?.order_template || '')}</textarea>
                <button type="button" class="btn btn--secondary provider-client-texts__copy" id="provider-copy-order-template">
                  Copiar plantilla
                </button>
              </div>
            </div>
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

  bindProviderWorkspace(container, providers, provider, createMode, warrantyRules, commissionRules);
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

function bindProviderWarrantySearch(container, provider, rules) {
  const searchInput = container.querySelector('#provider-warranty-search');
  const clearButton = container.querySelector('#provider-warranty-clear');
  const count = container.querySelector('#provider-warranty-count');
  const results = container.querySelector('#provider-warranty-results');
  const toggleAllButton = container.querySelector('#provider-warranty-toggle-all');
  const allRules = container.querySelector('#provider-warranty-all');
  if (!searchInput || !clearButton || !count || !results || !toggleAllButton || !allRules || !provider) return;

  let showAllRules = false;
  const updateResults = () => {
    const query = searchInput.value.trim();
    const queryForms = warrantySearchForms(query);
    const matchingRules = queryForms.length
      ? rules.filter(rule => warrantyRuleMatches(rule, queryForms))
      : [];
    const countLabel = rules.length === 1 ? 'regla registrada' : 'reglas registradas';
    count.textContent = `${rules.length} ${countLabel}. Escribe un artículo para buscarlo.`;
    clearButton.disabled = !searchInput.value;

    if (!query) {
      results.innerHTML = '<p class="provider-rule-search__hint">Escribe parte del nombre para ver las reglas coincidentes.</p>';
    } else if (matchingRules.length) {
      results.innerHTML = warrantyRulesHtml(matchingRules);
    } else {
      results.innerHTML = `
        <div class="provider-rule-no-match">
          <p>No hay una regla para este artículo</p>
          <div class="provider-rule-no-match__fields">
            <div class="form-group">
              <label for="provider-warranty-new-keyword">Artículo</label>
              <input type="text" id="provider-warranty-new-keyword" class="form-control"
                value="${escAttr(query)}" autocomplete="off" />
            </div>
            <div class="form-group">
              <label for="provider-warranty-new-text">Garantía</label>
              <input type="text" id="provider-warranty-new-text" class="form-control"
                placeholder="Ej.: 6 meses" autocomplete="off" />
            </div>
          </div>
          <button type="button" class="btn btn--primary" id="provider-warranty-add">Agregar regla</button>
        </div>`;
    }

    toggleAllButton.textContent = showAllRules ? 'Ocultar todas las reglas' : 'Ver todas las reglas';
    toggleAllButton.setAttribute('aria-expanded', String(showAllRules));
    allRules.hidden = !showAllRules;
    allRules.innerHTML = showAllRules ? warrantyRulesHtml(rules) : '';
  };

  searchInput.addEventListener('input', updateResults);
  searchInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') event.preventDefault();
  });
  clearButton.addEventListener('click', () => {
    searchInput.value = '';
    updateResults();
    searchInput.focus();
  });
  toggleAllButton.addEventListener('click', () => {
    showAllRules = !showAllRules;
    updateResults();
  });

  results.addEventListener('click', async event => {
    if (!event.target.closest('#provider-warranty-add')) return;
    const keyword = container.querySelector('#provider-warranty-new-keyword')?.value.trim();
    const warranty_text = container.querySelector('#provider-warranty-new-text')?.value.trim();
    if (!keyword || !warranty_text) {
      showToast('Completa el artículo y la garantía', 'warning');
      container.querySelector(keyword ? '#provider-warranty-new-text' : '#provider-warranty-new-keyword')?.focus();
      return;
    }
    const confirmed = await confirmDialog('¿Agregar esta regla de garantía?', {
      title: 'Confirmar regla',
      confirmText: 'Agregar',
    });
    if (!confirmed) return;
    try {
      const created = await api.createWarrantyRule({ provider_id: provider.id, keyword, warranty_text });
      rules.push(created);
      rules.sort((left, right) => String(left.keyword || '').localeCompare(String(right.keyword || ''), 'es', { sensitivity: 'base' }));
      updateResults();
      searchInput.focus();
      showToast('Regla agregada', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
  results.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('#provider-warranty-new-keyword, #provider-warranty-new-text')) {
      event.preventDefault();
      results.querySelector('#provider-warranty-add')?.click();
    }
  });

  container.addEventListener('click', async event => {
    const editButton = event.target.closest('[data-warranty-edit-id]');
    if (editButton) {
      const rule = rules.find(item => String(item.id) === editButton.dataset.warrantyEditId);
      if (!rule) return;
      openProviderRuleEditor(provider.id, rule, 'warranty', updated => {
        Object.assign(rule, updated);
        rules.sort((left, right) => String(left.keyword || '').localeCompare(String(right.keyword || ''), 'es', { sensitivity: 'base' }));
        searchInput.value = updated.keyword;
        updateResults();
        return searchInput;
      });
      return;
    }

    const deleteButton = event.target.closest('[data-warranty-rule-id]');
    if (!deleteButton) return;
    const ruleId = deleteButton.dataset.warrantyRuleId;
    const rule = rules.find(item => String(item.id) === ruleId);
    if (!rule) return;
    const confirmed = await confirmDialog(`¿Eliminar la regla de garantía para "${rule.keyword}"?`, {
      title: 'Confirmar eliminación',
      confirmText: 'Eliminar',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.deleteWarrantyRule(ruleId);
      const index = rules.findIndex(item => String(item.id) === ruleId);
      if (index !== -1) rules.splice(index, 1);
      updateResults();
      searchInput.focus();
      showToast('Regla eliminada', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  updateResults();
}

function bindProviderCommissionSearch(container, provider, rules) {
  const searchInput = container.querySelector('#provider-commission-search');
  const clearButton = container.querySelector('#provider-commission-clear');
  const count = container.querySelector('#provider-commission-count');
  const results = container.querySelector('#provider-commission-results');
  const toggleAllButton = container.querySelector('#provider-commission-toggle-all');
  const allRules = container.querySelector('#provider-commission-all');
  if (!searchInput || !clearButton || !count || !results || !toggleAllButton || !allRules || !provider) return;

  let showAllRules = false;
  const updateResults = () => {
    const query = searchInput.value.trim();
    const queryForms = warrantySearchForms(query);
    const matchingRules = queryForms.length
      ? rules.filter(rule => commissionRuleMatches(rule, queryForms))
      : [];
    const countLabel = rules.length === 1 ? 'regla registrada' : 'reglas registradas';
    count.textContent = `${rules.length} ${countLabel}. Busca por artículo o importe de comisión.`;
    clearButton.disabled = !searchInput.value;

    if (!query) {
      results.innerHTML = '<p class="provider-rule-search__hint">Escribe parte del artículo, el importe o la moneda.</p>';
    } else if (matchingRules.length) {
      results.innerHTML = commissionRulesHtml(matchingRules);
    } else {
      const amountQuery = query.replace(/\s*(USD|MN)\s*/gi, '').trim().replace(',', '.');
      const isAmountQuery = /^\d+(?:\.\d+)?$/.test(amountQuery);
      const initialCurrency = /\bMN\b/i.test(query) ? 'MN' : 'USD';
      results.innerHTML = `
        <div class="provider-rule-no-match">
          <p>No hay una regla para este artículo o importe</p>
          <div class="provider-rule-no-match__fields">
            <div class="form-group">
              <label for="provider-commission-new-keyword">Artículo</label>
              <input type="text" id="provider-commission-new-keyword" class="form-control"
                value="${isAmountQuery ? '' : escAttr(query)}" autocomplete="off" />
            </div>
            <div class="form-group">
              <label for="provider-commission-new-value">Importe de comisión</label>
              <input type="number" id="provider-commission-new-value" class="form-control"
                min="0" step="any" value="${isAmountQuery ? escAttr(amountQuery) : ''}" />
            </div>
            <div class="form-group">
              <label for="provider-commission-new-currency">Moneda</label>
              <select id="provider-commission-new-currency" class="form-control">
                <option value="USD" ${initialCurrency === 'USD' ? 'selected' : ''}>USD</option>
                <option value="MN" ${initialCurrency === 'MN' ? 'selected' : ''}>MN</option>
              </select>
            </div>
          </div>
          <button type="button" class="btn btn--primary" id="provider-commission-add">Agregar regla</button>
        </div>`;
    }

    toggleAllButton.textContent = showAllRules ? 'Ocultar todas las reglas' : 'Ver todas las reglas';
    toggleAllButton.setAttribute('aria-expanded', String(showAllRules));
    allRules.hidden = !showAllRules;
    allRules.innerHTML = showAllRules ? commissionRulesHtml(rules) : '';
  };

  searchInput.addEventListener('input', updateResults);
  searchInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') event.preventDefault();
  });
  clearButton.addEventListener('click', () => {
    searchInput.value = '';
    updateResults();
    searchInput.focus();
  });
  toggleAllButton.addEventListener('click', () => {
    showAllRules = !showAllRules;
    updateResults();
  });

  results.addEventListener('click', async event => {
    if (!event.target.closest('#provider-commission-add')) return;
    const keyword = container.querySelector('#provider-commission-new-keyword')?.value.trim();
    const rawValue = container.querySelector('#provider-commission-new-value')?.value.trim();
    const commission_value = Number(rawValue);
    const commission_currency = container.querySelector('#provider-commission-new-currency')?.value || 'USD';
    if (!keyword || !rawValue || !Number.isFinite(commission_value) || commission_value < 0) {
      showToast('Completa el artículo y un importe de comisión válido', 'warning');
      container.querySelector(!keyword
        ? '#provider-commission-new-keyword'
        : (!rawValue || !Number.isFinite(commission_value) || commission_value < 0
          ? '#provider-commission-new-value'
          : '#provider-commission-new-currency'))?.focus();
      return;
    }
    const confirmed = await confirmDialog('¿Agregar esta regla de comisión?', {
      title: 'Confirmar regla',
      confirmText: 'Agregar',
    });
    if (!confirmed) return;
    try {
      const created = await api.createCommissionRule({
        provider_id: provider.id,
        keyword,
        commission_value,
        commission_currency,
      });
      rules.push(created);
      rules.sort((left, right) => String(left.keyword || '').localeCompare(String(right.keyword || ''), 'es', { sensitivity: 'base' }));
      updateResults();
      searchInput.focus();
      showToast('Regla agregada', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
  results.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches(
      '#provider-commission-new-keyword, #provider-commission-new-value, #provider-commission-new-currency',
    )) {
      event.preventDefault();
      results.querySelector('#provider-commission-add')?.click();
    }
  });

  container.addEventListener('click', async event => {
    const editButton = event.target.closest('[data-commission-edit-id]');
    if (editButton) {
      const rule = rules.find(item => String(item.id) === editButton.dataset.commissionEditId);
      if (!rule) return;
      openProviderRuleEditor(provider.id, rule, 'commission', updated => {
        Object.assign(rule, updated);
        rules.sort((left, right) => String(left.keyword || '').localeCompare(String(right.keyword || ''), 'es', { sensitivity: 'base' }));
        searchInput.value = updated.keyword;
        updateResults();
        return searchInput;
      });
      return;
    }

    const deleteButton = event.target.closest('[data-commission-rule-id]');
    if (!deleteButton) return;
    const ruleId = deleteButton.dataset.commissionRuleId;
    const rule = rules.find(item => String(item.id) === ruleId);
    if (!rule) return;
    const confirmed = await confirmDialog(`¿Eliminar la regla de comisión para "${rule.keyword}"?`, {
      title: 'Confirmar eliminación',
      confirmText: 'Eliminar',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.deleteCommissionRule(ruleId);
      const index = rules.findIndex(item => String(item.id) === ruleId);
      if (index !== -1) rules.splice(index, 1);
      updateResults();
      searchInput.focus();
      showToast('Regla eliminada', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  updateResults();
}

function bindProviderWorkspace(container, providers, provider, createMode, warrantyRules, commissionRules) {
  const providerSearch = container.querySelector('#provider-search');
  const providerList = container.querySelector('#provider-list');
  const providerForm = container.querySelector('#provider-form');
  let syncOperationSummaryHeight = null;
  let syncOperationContentHeight = null;
  let syncClientTextsHeight = null;
  bindProviderWarrantySearch(container, provider, warrantyRules);
  bindProviderCommissionSearch(container, provider, commissionRules);
  bindProviderDataResizer(container);
  syncOperationSummaryHeight = bindProviderOperationSummaryResizer(container);
  syncOperationContentHeight = bindProviderOperationResizer(container);
  syncClientTextsHeight = bindProviderClientTextsResizer(container);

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
      if (tabName === 'client-texts') syncClientTextsHeight?.();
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

      await invalidateProductsCache();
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

  container.querySelector('#provider-copy-order-template')?.addEventListener('click', async () => {
    const text = providerForm?.querySelector('[name="order_template"]')?.value || '';
    if (!text.trim()) {
      showToast('No hay una plantilla de pedido para copiar', 'warning');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('Plantilla de pedido copiada', 'success');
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
  return bindProviderResizableTextPair(container, {
    contentSelector: '.provider-operation-content',
    resizerSelector: '.provider-operation-resizer',
    textareaSelector: '.provider-operation__textarea',
    storageKey: 'danimarvis_provider_operation_split',
    widthProperty: '--provider-operation-payment-width',
  });
}

function bindProviderClientTextsResizer(container) {
  return bindProviderResizableTextPair(container, {
    contentSelector: '.provider-client-texts-content',
    resizerSelector: '.provider-client-texts-resizer',
    textareaSelector: '.provider-client-texts__textarea',
    storageKey: 'danimarvis_provider_client_texts_split',
    widthProperty: '--provider-client-texts-conditions-width',
  });
}

function bindProviderResizableTextPair(container, options) {
  const content = container.querySelector(options.contentSelector);
  const resizer = container.querySelector(options.resizerSelector);
  if (!content || !resizer) return;

  const saved = Number(localStorage.getItem(options.storageKey));
  const initial = Number.isFinite(saved) && saved >= 55 && saved <= 85 ? saved : 75;
  content.style.setProperty(options.widthProperty, `${initial}%`);

  const textareas = [...content.querySelectorAll(options.textareaSelector)];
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
    content.style.setProperty(options.widthProperty, `${clamped}%`);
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
    const width = content.style.getPropertyValue(options.widthProperty);
    localStorage.setItem(options.storageKey, String(parseFloat(width)));
  };
  resizer.addEventListener('pointerup', finishResize);
  resizer.addEventListener('pointercancel', finishResize);

  resizer.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const current = parseFloat(content.style.getPropertyValue(options.widthProperty)) || initial;
    const delta = event.key === 'ArrowLeft' ? -2 : 2;
    const next = Math.min(85, Math.max(55, current + delta));
    content.style.setProperty(options.widthProperty, `${next}%`);
    syncTextareaHeight();
    localStorage.setItem(options.storageKey, String(next));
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
    await invalidateProductsCache();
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
