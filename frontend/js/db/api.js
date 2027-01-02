import { API_BASE } from '../core/config.js';

async function request(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  const token = sessionStorage.getItem('dm_token');
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401) {
    sessionStorage.removeItem('dm_user');
    sessionStorage.removeItem('dm_token');
    window.location.hash = '#/login';
    throw new Error('Sesión expirada');
  }

  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(res.ok ? 'Respuesta inválida del servidor' : `Error del servidor (${res.status})`);
  }
  if (!res.ok) {
    const error = new Error(data.error || 'Error en la solicitud');
    error.data = data;
    throw error;
  }
  return data;
}

async function requestBlob(path) {
  const headers = {};
  const token = sessionStorage.getItem('dm_token');
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${path}`, { headers });
  if (res.status === 401) {
    sessionStorage.removeItem('dm_user');
    sessionStorage.removeItem('dm_token');
    window.location.hash = '#/login';
    throw new Error('Sesión expirada');
  }
  if (!res.ok) {
    const text = await res.text();
    let message = `Error del servidor (${res.status})`;
    try {
      message = JSON.parse(text).error || message;
    } catch {}
    throw new Error(message);
  }
  return res.blob();
}

export const api = {
  // Products
  getProducts: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request('GET', `/products${qs ? '?' + qs : ''}`);
  },
  getProduct: (id) => request('GET', `/products/${id}`),
  createProduct: (data) => request('POST', '/products', data),
  updateProduct: (id, data) => request('PUT', `/products/${id}`, data),
  deleteProduct: (id) => request('DELETE', `/products/${id}`),
  setCatalogVisibility: (ids, visible) => request('POST', '/products/bulk/catalog-visibility', { ids, visible }),
  setAvailabilityStatus: (ids, availability_status) =>
    request('POST', '/products/bulk/availability', { ids, availability_status }),
  setCatalogSelection: (ids) => request('POST', '/products/catalog-selection', { ids }),

  // Providers
  getProviders: () => request('GET', '/providers'),
  getProvider: (id) => request('GET', `/providers/${id}`),
  createProvider: (data) => request('POST', '/providers', data),
  updateProvider: (id, data) => request('PUT', `/providers/${id}`, data),
  deleteProvider: (id) => request('DELETE', `/providers/${id}`),

  // Sales
  getSales: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request('GET', `/sales${qs ? '?' + qs : ''}`);
  },
  getSale: (id) => request('GET', `/sales/${id}`),
  createSale: (data) => request('POST', '/sales', data),
  updateSale: (id, data) => request('PUT', `/sales/${id}`, data),
  updateSaleStatus: (id, data) => request('PATCH', `/sales/${id}/status`, data),
  deleteSale: (id) => request('DELETE', `/sales/${id}`),

  // Dashboard
  getDashboard: () => request('GET', '/dashboard'),
  dismissWarrantyReminder: (saleId, warrantyEnd) =>
    request('POST', `/warranty-reminders/${encodeURIComponent(saleId)}/dismiss`, { warranty_end: warrantyEnd }),
  getCounts: () => request('GET', '/counts'),

  // Categories
  getCategories: () => request('GET', '/categories'),
  createCategory: (data) => request('POST', '/categories', data),
  updateCategory: (id, data) => request('PUT', `/categories/${id}`, data),
  deleteCategory: (id) => request('DELETE', `/categories/${id}`),

  // Backup
  exportBackup: () => request('GET', '/backup'),
  createAiAnalysisPackage: (data) => request('POST', '/backup/ai-analysis-package', data),
  getAiAnalysisAsset: (packageId, assetId) =>
    requestBlob(`/backup/ai-analysis-package/${encodeURIComponent(packageId)}/assets/${encodeURIComponent(assetId)}`),
  deleteAiAnalysisPackage: (packageId) =>
    request('DELETE', `/backup/ai-analysis-package/${encodeURIComponent(packageId)}`),
  restoreBackup: (data) => request('POST', '/backup/restore', data),

  // Settings
  getSettings: () => request('GET', '/settings'),
  updateSettings: (data) => request('PUT', '/settings', data),

  // Estado de la instancia: qué cuenta de Facebook publica y cómo están
  // configuradas A y B. Requiere token (va por el wrapper, no por fetch crudo:
  // con fetch crudo devolvía 401 y el rótulo de "Cuenta" quedaba vacío).
  getStatus: () => request('GET', '/status'),

  // Upload
  uploadImage: async (file) => {
    const formData = new FormData();
    formData.append('image', file);
    const token = sessionStorage.getItem('dm_token');
    const res = await fetch(`${API_BASE}/upload`, {
      method: 'POST',
      headers: token ? { 'Authorization': `Bearer ${token}` } : {},
      body: formData,
    });
    if (res.status === 401) {
      sessionStorage.removeItem('dm_user');
      sessionStorage.removeItem('dm_token');
      window.location.hash = '#/login';
      throw new Error('Sesión expirada');
    }
    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch { throw new Error('Error al subir imagen'); }
    if (!res.ok) throw new Error(data.error || 'Error al subir imagen');
    return data;
  },

  // Publications
  getPublications: () => request('GET', '/publications'),
  getPublication: (id) => request('GET', `/publications/${id}`),
  createPublication: (data) => request('POST', '/publications', data),
  updatePublication: (id, data) => request('PUT', `/publications/${id}`, data),
  deletePublication: (id) => request('DELETE', `/publications/${id}`),
  duplicatePublication: (id) => request('POST', `/publications/${id}/duplicate`),
  duplicatePublicationSchedules: (id, schedules, rotateGroups) =>
    request('POST', `/publications/${id}/duplicate-schedules`, { schedules, rotate_groups: rotateGroups }),
  planificarPublication: (id, fecha, grupoId = '') =>
    request('POST', `/publications/${id}/planificar`, grupoId ? { fecha, grupo_id: grupoId } : { fecha }),
  getUsoDia: (fecha, exclude = '') => request('GET', `/agenda/uso-dia?fecha=${encodeURIComponent(fecha)}&exclude=${encodeURIComponent(exclude)}`),
  getRotacionGrupos: (fecha, n) => request('GET', `/agenda/rotacion-grupos?fecha=${encodeURIComponent(fecha)}&n=${encodeURIComponent(n)}`),
  discardAgendaDestino: (pubId, destId) => request('PATCH', `/agenda/${pubId}/destinos/${destId}`, {}),
  reorderPublications: (order) => request('PATCH', '/publications/reorder', { order }),
  publishPublication: (id, platform = 'facebook', scheduledAt = null) => request('POST', `/publications/${id}/publish`, { platform, scheduled_at: scheduledAt }),

  // Agenda (calendario). Reemplaza a la "Cola de Publicaciones" como pantalla:
  // publication_queue sigue siendo el registro interno de destinos, lo que se
  // devuelve acá es el evento con sus N destinos y el estado ya agregado.
  getAgenda: (from, to) => request('GET', `/agenda${from && to ? `?from=${from}&to=${to}` : ''}`),
  getAgendaConflicts: (at, groups, windowH = 2, exclude = '') =>
    request('GET', `/agenda/conflicts?at=${encodeURIComponent(at)}&groups=${encodeURIComponent(groups.join(','))}&window_h=${windowH}&exclude=${exclude}`),
  runAgendaEvent: (id, overrideDuplicateDestinations = []) =>
    request('POST', `/agenda/${id}/run`,
      overrideDuplicateDestinations.length
        ? { override_duplicate_destinations: overrideDuplicateDestinations }
        : {}),
  rescheduleAgendaEvent: (id, data) => request('PATCH', `/agenda/${id}`, data),
  retryAgendaEvent: (id) => request('POST', `/agenda/${id}/retry`),

  // Duplicar todas las publicaciones de un día en otro. El día de origen queda
  // intacto: la copia es una publicación nueva con sus destinos en 'pending'.
  // El GET es la vista previa: el backend calcula el plan con la misma función
  // que después aplica, así que lo que se muestra antes de confirmar no puede
  // diferir de lo que pasa.
  //
  // `horaInicio` corre el día como bloque desde esa hora ("HH:MM"): la primera
  // publicación cae ahí y las demás conservan su intervalo. Sin valor, cada una
  // conserva su propia hora.
  //
  // `opciones` ({ reordenar, rotar_destinos }) rompe la fotocopia del día: baraja
  // las horas entre las publicaciones y/o corre cada destino a los grupos
  // siguientes del catálogo. Va tanto en la previa como en el apply, y tiene que
  // ser el MISMO objeto: la previa y la copia comparten la semilla origen→destino,
  // así que lo que se ve es lo que se aplica.
  previewDuplicateAgendaDay: (desde, hasta, horaInicio, opciones = {}) =>
    request('GET', `/agenda/duplicar-dia?desde=${encodeURIComponent(desde)}&hasta=${encodeURIComponent(hasta)}` +
      (horaInicio ? `&hora_inicio=${encodeURIComponent(horaInicio)}` : '') +
      (opciones.reordenar ? '&reordenar=1' : '') +
      (opciones.rotar_destinos ? '&rotar_destinos=1' : '') +
      (opciones.distribuir ? '&distribuir=1' : '')),
  duplicateAgendaDay: (desde, hasta, ids, horaInicio, opciones = {}) =>
    request('POST', '/agenda/duplicar-dia',
      {
        desde, hasta,
        ...(ids ? { ids } : {}),
        ...(horaInicio ? { hora_inicio: horaInicio } : {}),
        ...(opciones.reordenar ? { reordenar: true } : {}),
        ...(opciones.rotar_destinos ? { rotar_destinos: true } : {}),
        ...(opciones.distribuir ? { distribuir: true } : {}),
      }),
  undoDuplicateAgendaDay: (clones) => request('POST', '/agenda/duplicar-dia/deshacer', { clones }),

  // AI
  generateDescription: (data) => request('POST', '/generate-description', data),
  generateImage: (data) => request('POST', '/generate-image', data),

  // Catalog
  generateCatalog: () => request('POST', '/generate-catalog'),
  previewCatalog: (ids) => request('POST', '/catalog/preview', { ids }),
  publishCatalog: () => request('POST', '/catalog/publish'),
  toggleVisibility: (id) => request('PATCH', `/products/${id}/visibility`),

  // Exports
  getExports: () => request('GET', '/exports'),
  getExport: (id) => request('GET', `/exports/${id}`),
  createExport: (data) => request('POST', '/exports', data),
  deleteExport: (id) => request('DELETE', `/exports/${id}`),

  // Importación de imágenes generadas con IA
  importImages: (data) => request('POST', '/images/import', data),

  // Sincronización desde imágenes (proveedor)
  importPrepareCategories: (data) => request('POST', '/import/prepare-categories', data),
  importAssignImage: (data) => request('POST', '/import/assign-image', data),
  importBrowse: (data) => request('POST', '/import/browse', data),
  importVisionModels: (query) => request('GET', `/import/vision-models?q=${encodeURIComponent(query)}`),
  importAnalyze: (data) => request('POST', '/import/analyze', data),
  importSyncReferenceImages: (data) => request('POST', '/import/sync-reference-images', data),
  importCompareSingleImage: (data) => request('POST', '/import/compare-single-image', data),
  importDiscardImage: (data) => request('POST', '/import/discard-image', data),
  importApply: (data) => request('POST', '/import/apply', data),

  // Actualización de disponibilidad por comparación visual
  getAvailabilityUpdateHistory: () => request('GET', '/availability-update/history'),
  analyzeAvailabilityUpdate: (data) => request('POST', '/availability-update/analyze', data),
  discardAvailabilityUpdateImage: (data) => request('POST', '/availability-update/discard-image', data),
  copyAvailabilityUpdateImage: (data) => request('POST', '/availability-update/copy-image', data),
  applyAvailabilityUpdate: (batchId, data) =>
    request('POST', `/availability-update/${encodeURIComponent(batchId)}/apply`, data),
  undoAvailabilityUpdate: (batchId) =>
    request('POST', `/availability-update/${encodeURIComponent(batchId)}/undo`, {}),

  // Destinos de una publicación. La cola dejó de ser una pantalla: es el
  // registro interno que el Planificador escribe (fan-out a N grupos) y que la
  // agenda lee para saber el estado de cada destino. Solo queda el alta; el
  // resto de la gestión se hace por /agenda, que trabaja por publicación.
  addToPubQueue: (data) => request('POST', '/pub-queue', data),

  // Auto-publicado en grupos (worker con Chrome)
  getGroupPublishStatus: () => request('GET', '/group-publish/status'),
  runGroupPublish: (data) => request('POST', '/group-publish/run', data || {}),
  runGroupPublishOne: (id, data) => request('POST', `/group-publish/run/${id}`, data || {}),

  // Cuentas de Facebook: abrir Chrome para loguear y consultar el perfil logueado
  openAccountLogin: (id, data) => request('POST', `/group-publish/accounts/${id}/open`, data || {}),
  getAccountProfile: (id) => request('GET', `/group-publish/accounts/${id}/profile`),

  // Facebook Groups
  getGroups: () => request('GET', '/groups'),
  createGroup: (data) => request('POST', '/groups', data),
  updateGroup: (id, data) => request('PUT', `/groups/${id}`, data),
  deleteGroup: (id) => request('DELETE', `/groups/${id}`),

  // Rankings
  getRankings: () => request('GET', '/rankings'),
  refreshRankings: (data) => request('POST', '/rankings/refresh', data || {}),
  getDailyRanking: () => request('GET', '/rankings/daily'),
  getRankingHistory: () => request('GET', '/rankings/history'),
  getRankingHistoryDate: (date) => request('GET', `/rankings/history/${date}`),
  getRankingHistoryGroup: (name) => request('GET', `/rankings/history/group/${encodeURIComponent(name)}`),
  deleteRankingHistory: (date) => request('DELETE', `/rankings/history/${date}`),
  getRankingWeekly: () => request('GET', '/rankings/weekly'),
  getRankingWeeklyDetail: (inicio) => request('GET', `/rankings/weekly/${inicio}`),
  getRankingWeeklyGroup: (name) => request('GET', `/rankings/weekly/group/${encodeURIComponent(name)}`),

  // Warranty Rules
  getWarrantyRules: (providerId) => request('GET', `/warranty-rules${providerId ? '?provider_id=' + providerId : ''}`),
  createWarrantyRule: (data) => request('POST', '/warranty-rules', data),
  bulkWarrantyRules: (data) => request('POST', '/warranty-rules/bulk', data),
  previewWarrantyRules: (data) => request('POST', '/warranty-rules/preview', data),
  applyWarrantyRules: (data) => request('POST', '/warranty-rules/apply', data),
  matchWarranty: (data) => request('POST', '/warranty-rules/match', data),
  reviewWarrantyRules: (providerId) =>
    request('GET', `/warranty-rules/review?provider_id=${encodeURIComponent(providerId)}`),
  applyWarrantyReview: (data) => request('POST', '/warranty-rules/review/apply', data),
  deleteWarrantyRule: (id) => request('DELETE', `/warranty-rules/${id}`),

  // Commission Rules
  getCommissionRules: (providerId) =>
    request('GET', `/commission-rules${providerId ? '?provider_id=' + providerId : ''}`),
  createCommissionRule: (data) => request('POST', '/commission-rules', data),
  previewCommissionRules: (data) => request('POST', '/commission-rules/preview', data),
  applyCommissionRules: (data) => request('POST', '/commission-rules/apply', data),
  matchCommission: (data) => request('POST', '/commission-rules/match', data),
  reviewCommissionRules: (providerId) =>
    request('GET', `/commission-rules/review?provider_id=${encodeURIComponent(providerId)}`),
  applyCommissionReview: (data) => request('POST', '/commission-rules/review/apply', data),
  deleteCommissionRule: (id) => request('DELETE', `/commission-rules/${id}`),

  // Page Routines
  getPageRoutines: () => request('GET', '/page-routines'),
  createPageRoutine: (data) => request('POST', '/page-routines', data),
  updatePageRoutine: (id, data) => request('PUT', `/page-routines/${id}`, data),
  deletePageRoutine: (id) => request('DELETE', `/page-routines/${id}`),
  setPageRoutineActive: (id, active) => request('PATCH', `/page-routines/${id}/active`, { active }),
  getPageRoutineLogs: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request('GET', `/page-routines/logs${qs ? '?' + qs : ''}`);
  },
  testPageRoutine: (routineId) => request('GET', `/page-routines/test${routineId ? '?routine_id=' + routineId : ''}`),
  runPageRoutineNow: () => request('POST', '/page-routines/run-now'),
  cancelPageRoutineLog: (logId) => request('DELETE', `/page-routines/logs/${logId}`),
  retryPageRoutineLog: (logId) => request('POST', `/page-routines/logs/${logId}/retry`),

  // Worker automático de Page Routines
  getPageRoutineWorkerStatus: () => request('GET', '/page-routines/worker-status'),
  startPageRoutineWorker: () => request('POST', '/page-routines/worker/start'),
  stopPageRoutineWorker: () => request('POST', '/page-routines/worker/stop'),
  setPageRoutineWorkerActive: (active) => request('POST', '/page-routines/worker/active', { active }),
  syncPageRoutinesMeta: () => request('POST', '/page-routines/sync-meta'),

  // Auth
  login: (username, password) => request('POST', '/login', { username, password }),
  changePassword: (currentPassword, newPassword) =>
    request('PUT', '/account/password', { current_password: currentPassword, new_password: newPassword }),
};
