// Lecturas de estado de la cola que necesitan varios módulos (límites de ritmo
// y selección de candidatos). Solo leen la base; no deciden ni escriben.
import { getDB } from '../../db/database.js';
import { fechaMs, localDayBoundaries, localNow } from './util.js';

export function lastPublishedInfo() {
  const db = getDB();
  const row = db.prepare(
    "SELECT published_at FROM publication_queue WHERE status = 'published' AND published_at IS NOT NULL ORDER BY published_at DESC LIMIT 1"
  ).get();
  return row?.published_at || null;
}

function cuentaValida(value) {
  const cuenta = String(value || '').toUpperCase();
  return cuenta === 'A' || cuenta === 'B' ? cuenta : null;
}

export function countPublishedToday(accountId = null) {
  const db = getDB();
  const { start, end } = localDayBoundaries();
  const cuenta = cuentaValida(accountId);
  const row = db.prepare(
    `SELECT COUNT(*) as c
     FROM publication_queue pq
     LEFT JOIN publications p ON p.id = pq.publication_id
     WHERE pq.status = 'published'
       AND pq.published_at >= ? AND pq.published_at < ?
       AND (? IS NULL OR COALESCE(NULLIF(pq.account_id,''), NULLIF(p.account_id,'')) = ?)`
  ).get(start, end, cuenta, cuenta);
  return Number(row?.c) || 0;
}

/**
 * Cuándo fue el último INTENTO del bot, haya servido o no.
 *
 * La separación entre publicaciones se midió siempre contra la última
 * `published_at`, o sea contra el último ACIERTO, y eso la volvía inútil
 * justamente cuando hacía falta: si la cola entera viene fallando, ese valor
 * queda congelado en el último éxito, la diferencia con "ahora" crece, y el
 * límite de separación nunca muerde. El 2026-10-03 fue exactamente eso: 30
 * intentos en 2 horas. La separación tiene que contar desde el último intento,
* que es lo que de verdad consume ritmo.
 *
 * El anclaje es el INICIO del último intento, no su `published_at`.
 *
 * Función pura para poder testearla sin base: la trampa es que `published_at`
 * siempre es posterior al arranque del post que la escribió, así que quedarse con
 * el más nuevo de los dos (un `max`) equivale a medir desde el final, que es
 * justo lo contrario de lo pedido. Con un ciclo de ~2.5 min y gap de 5, eso
 * rendía ~8 publicaciones por hora en vez de 12.
 */
export function elegirAnclaIntento({ marca, finMs }) {
  const crudo = Number(marca?.ms);
  const desdeMs = Number.isFinite(crudo) && crudo > 0 ? crudo : fechaMs(marca?.at);
  if (!Number.isNaN(desdeMs) && desdeMs > 0) return desdeMs;
  return Number.isNaN(finMs) || finMs === null || finMs === undefined ? null : finMs;
}

export function lastAttemptInfo(accountId = null) {
  const db = getDB();
  const cuenta = cuentaValida(accountId);
  const row = db.prepare(`
    SELECT MAX(t) AS t FROM (
      SELECT pq.published_at AS t
      FROM publication_queue pq
      LEFT JOIN publications p ON p.id = pq.publication_id
      WHERE pq.published_at IS NOT NULL
        AND (? IS NULL OR COALESCE(NULLIF(pq.account_id,''), NULLIF(p.account_id,'')) = ?)
      UNION ALL
      SELECT pq.updated_at AS t
      FROM publication_queue pq
      LEFT JOIN publications p ON p.id = pq.publication_id
      WHERE pq.status = 'error' AND pq.updated_at IS NOT NULL
        AND (? IS NULL OR COALESCE(NULLIF(pq.account_id,''), NULLIF(p.account_id,'')) = ?)
    )
  `).get(cuenta, cuenta, cuenta, cuenta);
  const ms = fechaMs(row?.t);

  let marca = null;
  try {
    const cfgRow = db.prepare('SELECT publish_config FROM settings WHERE id = 1').get();
    const pc = JSON.parse(cfgRow?.publish_config || '{}');
    marca = cuenta
      ? pc._ultimoIntentoPorCuenta?.[cuenta]
      : pc._ultimoIntento;
  } catch { /* sin marca: se cae al plan B */ }

  return elegirAnclaIntento({ marca, finMs: Number.isNaN(ms) ? null : ms });
}

/**
 * Gap (ms) que se sorteó al registrar el último intento, o null si no hay (modo fijo,
 * marca vieja o sin marca). Solo vale si el ancla del gap es esa marca.
 */
export function lastAttemptGapMs(accountId = null) {
  try {
    const db = getDB();
    const cfgRow = db.prepare('SELECT publish_config FROM settings WHERE id = 1').get();
    const pc = JSON.parse(cfgRow?.publish_config || '{}');
    const cuenta = cuentaValida(accountId);
    const marca = cuenta ? pc._ultimoIntentoPorCuenta?.[cuenta] : pc._ultimoIntento;
    const g = Number(marca?.gap_ms);
    const tieneAncla = Number(marca?.ms) > 0 || !Number.isNaN(fechaMs(marca?.at));
    return tieneAncla && Number.isFinite(g) && g > 0 ? g : null;
  } catch { return null; }
}

/**
 * Hora (ms) de cada intento (acierto o fallo) desde `msDesde`, de más viejo a más
 * nuevo. Mismas filas que cuenta countAttemptsSince, pero con su hora: sirve para
 * decir cuánto falta para que el tope por hora vuelva a dejar salir.
 */
export function attemptTimesSince(msDesde, accountId = null) {
  const db = getDB();
  const cuenta = cuentaValida(accountId);
  const desde = new Date(msDesde).toISOString();
  const desdeSql = desde.replace('T', ' ');
  const filas = db.prepare(`
    SELECT CASE WHEN pq.published_at IS NOT NULL AND replace(pq.published_at,'T',' ') >= ?
                THEN pq.published_at ELSE pq.updated_at END AS t
    FROM publication_queue pq
    LEFT JOIN publications p ON p.id = pq.publication_id
    WHERE pq.status IN ('published','error')
      AND (
        (pq.published_at IS NOT NULL AND replace(pq.published_at,'T',' ') >= ?)
        OR (pq.status = 'error' AND replace(pq.updated_at,'T',' ') >= ?)
      )
      AND (? IS NULL OR COALESCE(NULLIF(pq.account_id,''), NULLIF(p.account_id,'')) = ?)
  `).all(desdeSql, desdeSql, desdeSql, cuenta, cuenta);
  return filas.map((f) => fechaMs(f.t)).filter((ms) => Number.isFinite(ms)).sort((a, b) => a - b);
}

/** Intentos (aciertos o fallos) en la última hora, para el tope por hora. */
export function countAttemptsSince(msDesde, accountId = null) {
  const db = getDB();
  const cuenta = cuentaValida(accountId);
  const desde = new Date(msDesde).toISOString();
  const desdeSql = desde.replace('T', ' ');
  const row = db.prepare(`
    SELECT COUNT(*) AS c
    FROM publication_queue pq
    LEFT JOIN publications p ON p.id = pq.publication_id
    WHERE pq.status IN ('published','error')
      AND (
        (pq.published_at IS NOT NULL AND replace(pq.published_at,'T',' ') >= ?)
        OR (pq.status = 'error' AND replace(pq.updated_at,'T',' ') >= ?)
      )
      AND (? IS NULL OR COALESCE(NULLIF(pq.account_id,''), NULLIF(p.account_id,'')) = ?)
  `).get(desdeSql, desdeSql, cuenta, cuenta);
  return Number(row?.c) || 0;
}

// `lastPublishedForGroup()` vivía acá para el cooldown de 4h por grupo. Se fue
// con el cooldown: la separación entre posts la define el usuario al agendar.

export function withinHoursWindow(cfg) {
  const h = localNow().getHours();
  return h >= (Number(cfg.hours_from) || 0) && h < (Number(cfg.hours_to) || 24);
}
