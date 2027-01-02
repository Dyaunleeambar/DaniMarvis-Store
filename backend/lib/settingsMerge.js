// Fusionar la config de publicación con lo que llega del cliente.
//
// Vive acá y no en el handler de PUT /api/settings por una razón concreta: este
// archivo decide si un secreto se guarda o se conserva, y equivocarse ahí borra
// la API key del usuario sin dejar rastro. El 2026-10-03 pasó de verdad — un
// cliente leyó los ajustes, le devolvieron la clave enmascarada, cambió un
// campo y reenvió todo: la máscara quedó guardada como si fuera la clave real.
// Desde entonces el publicador de grupos anduvo normal y la generación de
// descripciones tiraba
// `Cannot convert argument to a ByteString because the character at index 7 has
// a value of 8226`, que es el error de Node cuando una viñeta (U+2022) viaja en
// una cabecera HTTP. Índice 7 = "Bearer " mide 7, así que el carácter 8226 era la
// clave.
//
// La regla que faltaba: **enmascarado es "no enviado"**, igual que vacío.

import { PERFIL_NOMBRES, normalizarTiempos } from './groupPublisher/tiempos.js';

/** La máscara que el propio servidor devuelve en los GET (server.js). */
export const MASCARA = '•'.repeat(8);

/**
 * ¿Este valor sirve como clave/token?
 *
 * Un secreto de Facebook o de OpenRouter es SIEMPRE ASCII imprimible: letras,
 * dígitos y un puñado de signos. Si viene una viñeta, un reemplazo U+FFFD o
 * cualquier cosa fuera de ASCII, no es un secreto: es la máscara, o basura.
 *
 * Se acepta el espacio (0x20) a propósito porque es legal en un secreto. Lo que
 * no se acepta es cualquier cosa fuera de ASCII: el bug venía de ser
 * demasiado permisivo con los caracteres raros, y el lugar de ser estrictos es
 * acá, no cuando el byte explota en una cabecera.
 */
export function pareceSecretoValido(valor) {
  if (typeof valor !== 'string' || !valor) return false;
  if (valor === MASCARA) return false;
  return !/[^\x20-\x7E]/.test(valor);
}

/**
 * Decide el valor final de un secreto entre lo que llega y lo que ya está.
 *
 * `quitar` (los flags remove_ai_key / remove_fb_token) gana siempre: borrar es
 * una acción explícita del usuario y no se ignora nunca.
 */
export function resolverSecreto({ incoming, vigente, quitar = false }) {
  if (quitar) return undefined;
  if (pareceSecretoValido(incoming)) return incoming;
  return vigente;
}

/** Escribe el secreto en `destino`, o lo borra si quedó sin valor. */
function aplicarSecreto(destino, nombre, incoming, vigente, quitar) {
  const valor = resolverSecreto({ incoming, vigente, quitar });
  if (valor) destino[nombre] = valor;
  else delete destino[nombre];
}

/**
 * Fusiona la config entrante con la vigente.
 *
 * - Las claves de primer nivel que no llegan se conservan.
 * - `ai`, `vision`, `facebook` y `agenda` se mezclan campo por campo, para que
 *   guardar parcialmente una configuración no borre campos hermanos.
 * - `agenda` va campo por campo por el cursor de rotación: `lote_desde` lo
 *   guarda el publicador en `pc.agenda.lote_desde` mientras corre, y el
 *   formulario de Ajustes manda `agenda` con solo `auto`/`tick_min`/
 *   `catchup_hours`. Con el reemplazo entero del `{...actual, ...nuevo}`, cada
 *   guardado de Ajustes devolvía el cursor a `''` y la rotación de los 121
 *   grupos se reiniciaba desde el grupo 0.
 * - Los flags `remove_*` se aplican y después se borran del resultado: si
 *   quedaran guardados, el próximo guardado los volvería a aplicar y borraría
 *   el secreto de nuevo.
 * - Enmascarado, vacío o basura = conservar lo vigente. Nunca pisar un secreto
 *   con un valor que no lo es.
 *
 * @param {object} existing config guardada (objeto ya parseado)
 * @param {object} incoming  config que manda el cliente
 * @returns {object} la config a guardar
 */
export function mergePublishConfig(existing = {}, incoming = {}) {
  const actual = existing && typeof existing === 'object' ? existing : {};
  // `coordination` (cursores compartidos + candado de turno A/B) lo escribe el
  // publicador en caliente, no el formulario. Si el front reenvía su copia
  // completa de Ajustes, se descarta la entrante para no pisar el estado vivo
  // (cursores, dueño del turno) con un valor que ya quedó viejo.
  const { coordination: _omitCoord, ...nuevo } =
    (incoming && typeof incoming === 'object') ? incoming : {};

  const ai = { ...(actual.ai || {}), ...(nuevo.ai || {}) };
  const facebook = { ...(actual.facebook || {}), ...(nuevo.facebook || {}) };
  const agenda = { ...(actual.agenda || {}), ...(nuevo.agenda || {}) };
  const vision = { ...(actual.vision || {}), ...(nuevo.vision || {}) };

  aplicarSecreto(
    ai, 'api_key',
    nuevo.ai?.api_key, actual.ai?.api_key,
    !!nuevo.ai?.remove_ai_key
  );
  aplicarSecreto(
    facebook, 'access_token',
    nuevo.facebook?.access_token, actual.facebook?.access_token,
    !!nuevo.facebook?.remove_fb_token
  );

  delete ai.remove_ai_key;
  delete facebook.remove_fb_token;

  const salida = { ...actual, ...nuevo, ai, facebook, agenda };
  if ('vision' in actual || 'vision' in nuevo) salida.vision = vision;

  // `tiempos` (Ajustes > Tiempos): el formulario manda el perfil, los valores del
  // perfil personalizado y la confirmación rápida. Se mezcla campo por campo para
  // que guardar solo el perfil no borre los valores personalizados, y los valores
  // se normalizan (rango) al guardar, así lo almacenado nunca queda fuera de rango.
  // Se escribe SOLO si una de las dos partes lo tiene.
  if ('tiempos' in actual || 'tiempos' in nuevo) {
    const ta = actual.tiempos && typeof actual.tiempos === 'object' ? actual.tiempos : {};
    const tn = nuevo.tiempos && typeof nuevo.tiempos === 'object' ? nuevo.tiempos : {};
    const perfil = PERFIL_NOMBRES.includes(tn.perfil) ? tn.perfil
      : (PERFIL_NOMBRES.includes(ta.perfil) ? ta.perfil : 'seguro');
    const valores = normalizarTiempos({ ...(ta.valores || {}), ...(tn.valores || {}) });
    const confirm_red = 'confirm_red' in tn ? tn.confirm_red === true : ta.confirm_red === true;
    salida.tiempos = { perfil, valores, confirm_red };
  }

  // `cuentas` (perfil/puerto/proxy de las dos cuentas de Facebook) se mezcla
  // cuenta por cuenta por la misma razón que `agenda`: el formulario manda A y B
  // completos, y con `{...actual, ...nuevo}` entero se pisaría lo que falte (p.
  // ej. el proxy de B si solo editaron A). Se escribe SÓLO si una de las dos
  // partes lo tiene, para que un guardado que no lo menciona no lo invente.
  const tieneCuentas = 'cuentas' in actual || 'cuentas' in nuevo;
  if (tieneCuentas) {
    const actualCuentas = actual.cuentas && typeof actual.cuentas === 'object' ? actual.cuentas : {};
    const nuevoCuentas = nuevo.cuentas && typeof nuevo.cuentas === 'object' ? nuevo.cuentas : {};
    const cuentas = { ...actualCuentas };
    for (const id of ['A', 'B']) {
      if (nuevoCuentas[id] && typeof nuevoCuentas[id] === 'object') {
        cuentas[id] = { ...(actualCuentas[id] || {}), ...nuevoCuentas[id] };
      }
    }
    // Los controladores de cuenta son campos escalares, no perfiles A/B.
    const modosValidos = ['alternado', 'A', 'B', 'por_publicacion'];
    if (modosValidos.includes(nuevoCuentas.modo)) cuentas.modo = nuevoCuentas.modo;
    if (typeof nuevoCuentas.ultima === 'string' && nuevoCuentas.ultima) {
      cuentas.ultima = nuevoCuentas.ultima;
    }
    if (['A', 'B'].includes(nuevoCuentas.cuenta_default)) {
      cuentas.cuenta_default = nuevoCuentas.cuenta_default;
    }
    salida.cuentas = cuentas;
  }

  return salida;
}
