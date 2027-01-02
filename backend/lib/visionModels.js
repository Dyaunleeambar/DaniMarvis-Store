const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const CACHE_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15000;

let modelosCache = null;
let cacheExpira = 0;
let solicitudPendiente = null;

function esGratis(model) {
  const prompt = Number(model.pricing?.prompt);
  const completion = Number(model.pricing?.completion);
  return String(model.id || '').endsWith(':free')
    || (Number.isFinite(prompt) && Number.isFinite(completion) && prompt === 0 && completion === 0);
}

export function parsearCatalogoVisionOpenRouter(payload) {
  if (!Array.isArray(payload?.data)) {
    throw new Error('OpenRouter devolvió un catálogo de modelos inválido.');
  }
  return payload.data
    .filter(model =>
      typeof model?.id === 'string'
      && model.architecture?.input_modalities?.includes('image')
      && model.architecture?.output_modalities?.includes('text')
    )
    .map(model => ({
      id: model.id,
      name: String(model.name || model.id),
      free: esGratis(model),
    }))
    .sort((a, b) => Number(b.free) - Number(a.free) || a.name.localeCompare(b.name));
}

export function filtrarModelosVision(modelos, consulta) {
  const terminos = String(consulta || '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!terminos.length) return [];
  return modelos.filter(model => {
    const texto = `${model.id} ${model.name} ${model.free ? 'free gratis gratuito' : ''}`.toLocaleLowerCase();
    return terminos.every(termino => texto.includes(termino));
  });
}

export async function listarModelosVisionOpenRouter() {
  if (modelosCache && Date.now() < cacheExpira) return modelosCache;
  if (solicitudPendiente) return solicitudPendiente;

  solicitudPendiente = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(OPENROUTER_MODELS_URL, { signal: controller.signal });
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 200);
        throw new Error(`OpenRouter respondió ${response.status}${detail ? `: ${detail}` : ''}`);
      }
      const body = await response.json();
      modelosCache = parsearCatalogoVisionOpenRouter(body);
      cacheExpira = Date.now() + CACHE_MS;
      return modelosCache;
    } catch (err) {
      if (err.name === 'AbortError') {
        throw new Error('OpenRouter tardó demasiado en entregar el catálogo de modelos.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
      solicitudPendiente = null;
    }
  })();

  return solicitudPendiente;
}
