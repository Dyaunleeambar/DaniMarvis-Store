import { API_BASE } from '../core/config.js';
import { confirmDialog, showToast } from '../core/app.js';
import { api } from '../db/api.js';
import { invalidateProductsCache } from '../services/index.js';

const availabilityLabels = {
  available: 'Disponible',
  unavailable: 'Agotado',
  unknown: 'Por confirmar',
};

function escHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function escAttr(value) {
  return escHtml(value);
}

function isDirty(state) {
  if (state.selectedIds.size !== state.savedIds.size) return true;
  for (const id of state.selectedIds) {
    if (!state.savedIds.has(id)) return true;
  }
  return false;
}

export async function render(container) {
  container.innerHTML = '<div style="padding:40px;text-align:center;color:var(--text-secondary)">Preparando vista del catálogo...</div>';

  try {
    const [allProducts, providers, categories] = await Promise.all([
      api.getProducts(),
      api.getProviders(),
      api.getCategories(),
    ]);
    const products = allProducts.filter(product => product.status === 'active');
    const selectedIds = new Set(products
      .filter(product => Number(product.catalog_visible) === 1)
      .map(product => product.id));
    const preview = await api.previewCatalog([...selectedIds]);
    const state = {
      container,
      products,
      providers,
      categories,
      selectedIds,
      savedIds: new Set(selectedIds),
      filter: { provider: '', availability: '', catalogVisibility: '', selection: '' },
      previewHtml: preview.html,
      visibleCount: products.length,
      catalogGenerated: false,
      messageHandler: null,
      setFocusMode: null,
    };

    renderView(state);
    return () => {
      state.setFocusMode?.(false);
      if (state.messageHandler) window.removeEventListener('message', state.messageHandler);
      document.getElementById('catalog-focus-toggle')?.remove();
      state.container = null;
    };
  } catch (err) {
    container.innerHTML = `<div class="empty-state"><h3>Error al cargar la vista del catálogo</h3><p>${escHtml(err.message)}</p></div>`;
  }
}

function renderView(state) {
  const dirty = isDirty(state);
  state.container.innerHTML = `
    <div class="page">
      <div class="page-header catalog-focus-hide">
        <div>
          <h1>Catálogo público</h1>
          <p>Selecciona los productos directamente sobre la página que se publicará en GitHub Pages.</p>
        </div>
        <a href="https://dyaunleeambar.github.io/DaniMarvis-Store/public-catalog/" target="_blank" rel="noopener" class="btn btn--sm btn--ghost">
          Ver catálogo publicado
        </a>
      </div>

      <div class="grid-3 catalog-focus-hide" style="margin-bottom:20px">
        <div class="card card--stat">
          <div class="stat-icon stat-icon--rose">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>
          </div>
          <div><div class="stat-value">${state.products.length}</div><div class="stat-label">Productos activos</div></div>
        </div>
        <div class="card card--stat">
          <div class="stat-icon stat-icon--green">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
          </div>
          <div><div class="stat-value" id="catalog-selected-count">${state.selectedIds.size}</div><div class="stat-label">Incluidos en el catálogo</div></div>
        </div>
        <div class="card card--stat">
          <div class="stat-icon stat-icon--blue">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          </div>
          <div>
            <div class="stat-value" id="catalog-editorial-status" style="font-size:1rem">${dirty ? 'Cambios sin guardar' : 'Selección guardada'}</div>
            <div class="stat-label">Estado editorial</div>
          </div>
        </div>
      </div>

      <div class="card catalog-focus-hide" style="margin-bottom:16px;border-left:4px solid var(--rose)">
        <strong>Vista real del catálogo:</strong>
        <span style="color:var(--text-secondary)"> las tarjetas, imágenes, categorías y búsqueda usan el diseño de la página pública. Marca cada tarjeta para incluirla o quitarla del borrador; los cambios no se guardan hasta confirmar.</span>
      </div>

      <div class="filter-bar">
        <select id="catalog-filter-provider" class="form-control form-control--small">
          <option value="">Todos los proveedores</option>
          ${state.providers.map(provider => `<option value="${escAttr(provider.id)}">${escHtml(provider.name)}</option>`).join('')}
        </select>
        <select id="catalog-filter-availability" class="form-control form-control--small">
          <option value="">Toda disponibilidad</option>
          <option value="available">Disponible</option>
          <option value="unavailable">Agotado</option>
          <option value="unknown">Por confirmar</option>
        </select>
        <select id="catalog-filter-catalog-visibility" class="form-control form-control--small">
          <option value="">Todos los estados del catálogo</option>
          <option value="1">Visibles actualmente</option>
          <option value="0">Ocultos actualmente</option>
        </select>
        <select id="catalog-filter-selection" class="form-control form-control--small">
          <option value="">Toda la selección</option>
          <option value="included">Incluidos en borrador</option>
          <option value="excluded">Excluidos en borrador</option>
        </select>
        <span id="catalog-visible-count" style="font-size:.82rem;color:var(--text-secondary);margin-left:auto">${state.visibleCount} producto(s) visibles</span>
      </div>
      <small class="catalog-focus-hide" style="display:block;margin:-6px 0 12px;color:var(--text-muted);font-size:.75rem">
        La búsqueda y las categorías están dentro de la vista del catálogo. “Estado del catálogo” refleja lo guardado; “Selección” refleja los cambios del borrador.
      </small>

      <div class="card catalog-selection-actions" style="padding:10px 14px;margin-bottom:12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <strong style="font-size:.85rem;margin-right:auto" id="catalog-selection-summary">
          ${state.selectedIds.size} producto(s) incluidos${dirty ? ' — cambios sin guardar' : ''}
        </strong>
        <button type="button" class="btn btn--sm btn--ghost" id="catalog-include-filtered" ${state.visibleCount ? '' : 'disabled'}>Incluir resultados visibles</button>
        <button type="button" class="btn btn--sm btn--ghost" id="catalog-exclude-filtered" ${state.visibleCount ? '' : 'disabled'}>Excluir resultados visibles</button>
        <button type="button" id="catalog-save-selection" class="btn btn--secondary" ${dirty ? '' : 'disabled'}>Guardar selección</button>
        <button type="button" id="catalog-generate-final" class="btn btn--primary" ${dirty ? 'disabled' : ''}>
          Generar versión para publicar
        </button>
        <button type="button" id="catalog-publish-github" class="btn btn--primary" disabled>Publicar en GitHub Pages</button>
      </div>

      <div class="card catalog-preview-card" style="padding:8px">
        <div class="card-header catalog-focus-hide" style="padding:8px 8px 14px">
          <h3>Vista de selección — así se verá el catálogo</h3>
          <span style="font-size:.8rem;color:var(--text-secondary)">${state.products.length} producto(s)</span>
        </div>
        <iframe
          id="catalog-editorial-frame"
          title="Vista exacta del catálogo público con controles de selección"
          sandbox="allow-scripts allow-popups"
          style="display:block;width:100%;height:min(78vh,1000px);min-height:640px;border:1px solid var(--border);border-radius:var(--radius)"
        ></iframe>
      </div>

      <div class="card catalog-focus-hide" style="margin-top:16px">
        <h3 style="margin-bottom:8px">Publicar en GitHub Pages</h3>
        <p style="font-size:.85rem;line-height:1.6;color:var(--text-secondary)">
          Guarda la selección y genera la versión final local. Después, <b>Publicar en GitHub Pages</b>
          crea un commit y hace push solo de <code>public-catalog/</code> a <code>main</code>.
          GitHub Actions despliega el sitio al terminar; el push no publica los demás cambios del proyecto.
        </p>
      </div>

      <div id="catalog-generation-result" class="card hidden catalog-focus-hide" style="margin-top:16px;border-color:var(--success)"></div>
    </div>
  `;

  const frame = state.container.querySelector('#catalog-editorial-frame');
  const backendOrigin = new URL(API_BASE, window.location.href).origin;
  frame.addEventListener('load', () => sendEditorialFilter(state), { once: true });
  frame.srcdoc = state.previewHtml.replace(/<head>/i, `<head><base href="${backendOrigin}/">`);
  installFocusToggle(state);

  state.messageHandler = event => {
    if (event.source !== frame.contentWindow || !event.data || typeof event.data !== 'object') return;
    if (event.data.type === 'catalog-editorial-selection' && Array.isArray(event.data.ids)) {
      const activeIds = new Set(state.products.map(product => product.id));
      const next = new Set(event.data.ids.filter(id => typeof id === 'string' && activeIds.has(id)));
      state.selectedIds = next;
      state.catalogGenerated = false;
      updateSelectionControls(state);
    } else if (event.data.type === 'catalog-editorial-visible-count') {
      state.visibleCount = Number(event.data.count) || 0;
      state.container.querySelector('#catalog-visible-count').textContent = `${state.visibleCount} producto(s) visibles`;
      state.container.querySelector('#catalog-include-filtered').disabled = state.visibleCount === 0;
      state.container.querySelector('#catalog-exclude-filtered').disabled = state.visibleCount === 0;
    }
  };
  window.addEventListener('message', state.messageHandler);

  const filterChanged = () => {
    state.filter = {
      provider: state.container.querySelector('#catalog-filter-provider').value,
      availability: state.container.querySelector('#catalog-filter-availability').value,
      catalogVisibility: state.container.querySelector('#catalog-filter-catalog-visibility').value,
      selection: state.container.querySelector('#catalog-filter-selection').value,
    };
    sendEditorialFilter(state);
  };
  state.container.querySelector('#catalog-filter-provider').addEventListener('change', filterChanged);
  state.container.querySelector('#catalog-filter-availability').addEventListener('change', filterChanged);
  state.container.querySelector('#catalog-filter-catalog-visibility').addEventListener('change', filterChanged);
  state.container.querySelector('#catalog-filter-selection').addEventListener('change', filterChanged);
  state.container.querySelector('#catalog-include-filtered').addEventListener('click', () => {
    frame.contentWindow.postMessage({ type: 'catalog-editorial-set-visible', included: true }, '*');
  });
  state.container.querySelector('#catalog-exclude-filtered').addEventListener('click', () => {
    frame.contentWindow.postMessage({ type: 'catalog-editorial-set-visible', included: false }, '*');
  });
  state.container.querySelector('#catalog-save-selection').addEventListener('click', () => saveSelection(state));
  state.container.querySelector('#catalog-generate-final').addEventListener('click', () => generateFinalCatalog(state));
  state.container.querySelector('#catalog-publish-github').addEventListener('click', event => {
    publishCatalogToGitHub(state, event.currentTarget);
  });
  sendEditorialFilter(state);
}

function installFocusToggle(state) {
  const appShell = document.getElementById('app-shell');
  const page = state.container.querySelector('.page');
  const topbarActions = document.querySelector('.topbar-actions');
  const toggle = document.createElement('button');
  toggle.id = 'catalog-focus-toggle';
  toggle.type = 'button';
  toggle.className = 'btn btn--sm btn--ghost import-focus-toggle';
  toggle.setAttribute('aria-pressed', 'false');
  toggle.title = 'Maximizar el área del catálogo';
  toggle.setAttribute('aria-label', toggle.title);
  toggle.innerHTML = '<span class="import-focus-icon" aria-hidden="true"></span>';
  topbarActions?.append(toggle);

  const icon = toggle.querySelector('.import-focus-icon');
  state.setFocusMode = focused => {
    appShell?.classList.toggle('import-focus', focused);
    page.classList.toggle('catalog-page--focused', focused);
    toggle.setAttribute('aria-pressed', String(focused));
    toggle.title = focused ? 'Restaurar vista normal' : 'Maximizar el área del catálogo';
    toggle.setAttribute('aria-label', toggle.title);
    icon.innerHTML = focused
      ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>'
      : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
  };
  state.setFocusMode(false);
  toggle.addEventListener('click', () => {
    state.setFocusMode(toggle.getAttribute('aria-pressed') !== 'true');
  });
}

function sendEditorialFilter(state) {
  const frame = state.container?.querySelector('#catalog-editorial-frame');
  if (!frame?.contentWindow) return;
  frame.contentWindow.postMessage({
    type: 'catalog-editorial-filter',
    provider: state.filter.provider || '',
    availability: state.filter.availability || '',
    catalogVisibility: state.filter.catalogVisibility || '',
    selection: state.filter.selection || '',
  }, '*');
}

function updateSelectionControls(state) {
  const dirty = isDirty(state);
  state.container.querySelector('#catalog-selected-count').textContent = state.selectedIds.size;
  state.container.querySelector('#catalog-editorial-status').textContent = dirty
    ? 'Cambios sin guardar'
    : 'Selección guardada';
  state.container.querySelector('#catalog-selection-summary').textContent =
    `${state.selectedIds.size} producto(s) incluidos${dirty ? ' — cambios sin guardar' : ''}`;
  state.container.querySelector('#catalog-save-selection').disabled = !dirty;
  state.container.querySelector('#catalog-generate-final').disabled = dirty;
  state.container.querySelector('#catalog-publish-github').disabled = dirty || !state.catalogGenerated;
}

async function saveSelection(state) {
  const ids = [...state.selectedIds];
  const confirmed = await confirmDialog(
    ids.length
      ? `¿Guardar estos ${ids.length} productos como selección del catálogo? Los demás productos activos quedarán ocultos.`
      : 'La selección está vacía. ¿Quieres ocultar del catálogo todos los productos activos?',
    { title: 'Confirmar selección del catálogo', confirmText: 'Guardar selección', danger: false },
  );
  if (!confirmed) return;

  const button = state.container.querySelector('#catalog-save-selection');
  button.disabled = true;
  try {
    await api.setCatalogSelection(ids);
    await invalidateProductsCache();
    state.savedIds = new Set(state.selectedIds);
    state.container.querySelector('#catalog-editorial-frame').contentWindow.postMessage({
      type: 'catalog-editorial-saved',
      ids: [...state.savedIds],
    }, '*');
    showToast(`Selección guardada: ${state.savedIds.size} producto(s) incluidos`, 'success');
    updateSelectionControls(state);
  } catch (err) {
    showToast(err.message, 'error');
    button.disabled = false;
  }
}

async function generateFinalCatalog(state) {
  if (isDirty(state)) return;
  const confirmed = await confirmDialog(
    'Se reemplazará la versión local de public-catalog/. Después podrás usar “Publicar en GitHub Pages” para subir solo esos archivos.',
    { title: 'Generar versión final', confirmText: 'Generar catálogo', danger: false },
  );
  if (!confirmed) return;

  const button = state.container.querySelector('#catalog-generate-final');
  button.disabled = true;
  button.textContent = 'Generando...';
  state.catalogGenerated = false;
  updateSelectionControls(state);
  try {
    const result = await api.generateCatalog();
    state.catalogGenerated = true;
    updateSelectionControls(state);
    const resultArea = state.container.querySelector('#catalog-generation-result');
    resultArea.classList.remove('hidden');
    resultArea.innerHTML = `
      <strong>Versión final generada correctamente</strong>
      <p style="margin:6px 0 10px;color:var(--text-secondary);font-size:.85rem">
        ${result.products_count} producto(s) exportados. Puedes subir solo el catálogo a la rama configurada de GitHub.
      </p>
      <a class="btn btn--sm btn--ghost" href="${new URL(API_BASE, window.location.href).origin}/catalogo/index.html" target="_blank" rel="noopener">Abrir catálogo local generado</a>
    `;
    showToast('Versión final generada localmente', 'success');
    button.textContent = 'Generar versión para publicar';
    button.disabled = false;
  } catch (err) {
    showToast(err.message, 'error');
    state.catalogGenerated = false;
    updateSelectionControls(state);
    button.disabled = false;
    button.textContent = 'Generar versión para publicar';
  }
}

async function publishCatalogToGitHub(state, button) {
  const confirmed = await confirmDialog(
    'Se creará un commit y se hará push solo de public-catalog/ a origin/main. Los demás cambios del proyecto no se incluirán. ¿Continuar?',
    { title: 'Publicar catálogo en GitHub Pages', confirmText: 'Commit y push', danger: false },
  );
  if (!confirmed) return;

  button.disabled = true;
  button.textContent = 'Publicando...';
  try {
    const result = await api.publishCatalog();
    const resultArea = state.container?.querySelector('#catalog-generation-result');
    if (resultArea) {
      const status = document.createElement('p');
      status.style.cssText = 'margin:8px 0 0;color:var(--success);font-size:.85rem';
      status.textContent = `Push completado: commit ${result.commit} enviado a origin/${result.branch}. GitHub Actions está desplegando el catálogo.`;
      resultArea.append(status);
      const links = document.createElement('p');
      links.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;margin:8px 0 0;font-size:.82rem';
      const catalogLink = document.createElement('a');
      catalogLink.href = 'https://dyaunleeambar.github.io/DaniMarvis-Store/public-catalog/';
      catalogLink.target = '_blank';
      catalogLink.rel = 'noopener';
      catalogLink.textContent = 'Abrir catálogo público';
      const workflowLink = document.createElement('a');
      workflowLink.href = 'https://github.com/Dyaunleeambar/DaniMarvis-Store/actions/workflows/pages.yml';
      workflowLink.target = '_blank';
      workflowLink.rel = 'noopener';
      workflowLink.textContent = 'Ver estado del despliegue en GitHub Actions';
      links.append(catalogLink, workflowLink);
      resultArea.append(links);
    }
    button.textContent = 'Despliegue en curso';
    showToast('Push completado; GitHub Pages se actualiza al terminar el despliegue.', 'success');
  } catch (err) {
    let statusMessage;
    if (err.data?.committed) {
      button.textContent = 'Push pendiente';
      statusMessage = `El commit ${err.data.commit} quedó local, pero no se subió. Corrige Git y haz push de origin/${err.data.branch} desde el repositorio.`;
    } else {
      button.disabled = false;
      button.textContent = 'Reintentar publicación';
      statusMessage = `La publicación no se completó: ${err.message}`;
    }
    const resultArea = state.container?.querySelector('#catalog-generation-result');
    if (resultArea) {
      const status = document.createElement('p');
      status.setAttribute('role', 'alert');
      status.style.cssText = 'margin:8px 0 0;color:var(--error);font-size:.85rem';
      status.textContent = statusMessage;
      resultArea.append(status);
    }
    showToast(err.message, 'error');
  }
}
