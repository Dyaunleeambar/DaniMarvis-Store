import Database from 'better-sqlite3';
import fs from 'fs';
import { v4 as uuid } from 'uuid';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'crypto';
import { transaccion } from '../lib/transaccion.js';
import { normalizeProviderNameKey, normalizeProviderFolderKey } from '../lib/providerIdentity.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// La ruta sale del entorno para que las pruebas puedan arrancar la base de verdad
// contra un archivo temporal sin ejecutar migraciones sobre la base real.
const DB_PATH = process.env.DANIMARVIS_DB || join(__dirname, '..', 'danimarvis.db');

let db = null;

class Statement {
  #stmt;

  constructor(stmt) {
    this.#stmt = stmt;
  }

  all(...params) {
    return this.#stmt.all(...params);
  }

  get(...params) {
    return this.#stmt.get(...params);
  }

  run(...params) {
    return Number(this.#stmt.run(...params).changes);
  }
}

class DatabaseAdapter {
  #database;

  constructor(path) {
    this.#database = new Database(path);
  }

  prepare(sql) {
    return new Statement(this.#database.prepare(sql));
  }

  exec(sql) {
    this.#database.exec(sql);
  }

  run(sql, params = []) {
    return this.prepare(sql).run(...(Array.isArray(params) ? params : [params]));
  }

  close() {
    this.#database.close();
  }

  backup(destination) {
    return this.#database.backup(destination);
  }
}

export { transaccion };

export function saveDB() {
  // SQLite persists each autocommit/COMMIT directly; kept for existing callers.
}

export async function createVerifiedDBBackup(label = 'backup') {
  if (!db) throw new Error('Base de datos no inicializada');
  const safeLabel = String(label).replace(/[^a-z0-9-]/gi, '-');
  const destination = `${DB_PATH}.${safeLabel}-${Date.now()}-${randomUUID()}.db`;
  try {
    await db.backup(destination);
    const snapshot = new Database(destination, { fileMustExist: true });
    try {
      const journalMode = snapshot.pragma('journal_mode = DELETE', { simple: true });
      if (journalMode !== 'delete') throw new Error(`No se pudo aislar la copia del WAL: ${journalMode}`);
      const integrity = snapshot.pragma('integrity_check', { simple: true });
      if (integrity !== 'ok') throw new Error(`integrity_check devolvió: ${integrity}`);
    } finally {
      snapshot.close();
    }
    return destination;
  } catch (err) {
    try {
      fs.rmSync(destination, { force: true });
    } catch (cleanupError) {
      console.error('[DB] No se pudo limpiar una copia de seguridad inválida:', cleanupError.message);
    }
    throw err;
  }
}

export async function initDB() {
  if (db) return;

  db = new DatabaseAdapter(DB_PATH);

  db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL;');

  // Puente con lib/transaccion.js: la transacción pone `enTransaccion` y al final
  // llama `guardar()`. La capa mantiene el mismo contrato para los fixtures sql.js.
  db.enTransaccion = false;
  db.guardar = saveDB;

  transaccion(db, () => {
    createSchema();
    seedIfEmpty();
    migrateImages();
    migrateProductReferenceImage();
    migrateProductAdvertisingImage();
    migratePublishText();
    migrateProviderInfo();
    migrateCatalogVisible();
    migrateProductAvailability();
    migrateUnavailableProductVisibility();
    migratePublishConfig();
    migratePublicationDate();
    migratePublicationProductIds();
    migratePublicationGroupSearchQuery();
    migratePublicationAccount();
    migrateExportsKind();
    migratePubQueue();
    migratePubAgenda();
    migrateGeneratedImages();
    migrateSalesExchangeRate();
    migrateCommissionCurrency();
    migrateProviderIdentity();
    migrateProviderDetails();
    migrateWarrantyRules();
    migrateWarrantyEnd();
    migrateFacebookGroups();
    // DESPUÉS de migrateFacebookGroups: esta migración consulta facebook_groups, y
    // esa tabla la crea la de arriba. Con el orden viejo, una instalación nueva
    // reventaba en el arranque con "no such table: facebook_groups" y el servidor
    // no levantaba. El orden era el único que funcionaba porque en la base que ya
    // existía la tabla estaba de antes.
    migrateGroupFbId();
    migrateRankingSnapshots();
    migrateRankingHistory();
    migratePageRoutines();
    migratePageRoutinesExtended();
    migrateAuthSecret();
    migrateIndexes();
    migrateCollapseQueueToSingleDestination();
  });
  // Si la base perdió la key, este es el último momento en que se puede
  // reinyectar y dejar el .env con la copia al día.
  try {
    const { reconciliarApiKey, respaldarApiKey } = await import('../lib/secrets.js');
    const key = reconciliarApiKey(db, { onLog: (m) => console.log(m) });
    respaldarApiKey(key);
  } catch (e) {
    console.log(`[secretos] no se pudo reconciliar la API key: ${e.message}`);
  }
  saveDB();
}

export function getDB() {
  if (!db) throw new Error('Base de datos no inicializada. Llama a initDB() primero.');
  return db;
}

export function closeDB() {
  if (!db) return;
  db.close();
  db = null;
}

// ── Contraseñas (scrypt) ────────────────────────────────────────
const SCRYPT_PREFIX = 'scrypt$';
const SCRYPT_OPTS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function hashPassword(plain) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(plain, salt, 64, SCRYPT_OPTS).toString('hex');
  return `${SCRYPT_PREFIX}${salt}$${hash}`;
}

export function verifyPassword(plain, stored) {
  if (!stored) return false;
  if (stored.startsWith(SCRYPT_PREFIX)) {
    const [salt, hash] = stored.slice(SCRYPT_PREFIX.length).split('$');
    if (!salt || !hash) return false;
    const candidate = scryptSync(plain, salt, 64, SCRYPT_OPTS);
    const expected = Buffer.from(hash, 'hex');
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  }
  // Legado: hash en texto plano (migración fuera de banda; no debe usarse nuevo)
  return false;
}

export function isLegacyPlaintext(stored) {
  return !!stored && !stored.startsWith(SCRYPT_PREFIX);
}

// ── Secreto de firma de tokens ─────────────────────────────────
export function getAuthSecret() {
  if (!db) return null;
  const row = db.prepare('SELECT auth_secret FROM settings WHERE id = 1').get();
  return row?.auth_secret || null;
}

export function signToken(payload) {
  const secret = getAuthSecret();
  if (!secret) throw new Error('Auth secret no configurado');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHash('sha256').update(`${body}.${secret}`).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(token) {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const secret = getAuthSecret();
  if (!secret) return null;
  const expected = createHash('sha256').update(`${body}.${secret}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!payload || typeof payload.exp !== 'number') return null;
    return payload;
  } catch {
    return null;
  }
}

// Lista dinámica de tablas de la app (excluye las internas de SQLite), para que
// los respaldos incluyan automáticamente las tablas nuevas (ranking_history,
// facebook_groups, etc.) sin mantener listas manuales.
export function listTables() {
  const rows = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  return rows.map(r => r.name);
}

function createSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS providers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      name_key TEXT,
      folder_key TEXT,
      contact TEXT,
      phone TEXT,
      email TEXT,
      commission_rate REAL DEFAULT 0,
      info TEXT DEFAULT '',
      notes TEXT,
      route_days TEXT DEFAULT '',
      commission_payment_days TEXT DEFAULT '',
      payment_methods TEXT DEFAULT '',
      work_methods TEXT DEFAULT '',
      warranty_conditions TEXT DEFAULT '',
      client_texts TEXT DEFAULT '',
      order_template TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      category TEXT,
      price REAL NOT NULL,
      commission_type TEXT DEFAULT 'percentage',
      commission_value REAL DEFAULT 0,
      warranty TEXT,
      provider_id TEXT,
      image_url TEXT,
      reference_image TEXT DEFAULT '',
      advertising_image TEXT DEFAULT '',
      publish_text TEXT DEFAULT '',
      stock INTEGER DEFAULT 0,
      status TEXT DEFAULT 'active',
      catalog_visible INTEGER DEFAULT 0,
      availability_status TEXT NOT NULL DEFAULT 'unknown',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (provider_id) REFERENCES providers(id)
    );
    CREATE TABLE IF NOT EXISTS sales (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      provider_id TEXT,
      client_name TEXT,
      client_phone TEXT,
      client_address TEXT,
      quantity INTEGER DEFAULT 1,
      unit_price REAL NOT NULL,
      total_amount REAL NOT NULL,
      commission_amount REAL DEFAULT 0,
      commission_paid INTEGER DEFAULT 0,
      exchange_rate REAL DEFAULT 61000,
      delivery_method TEXT,
      delivery_status TEXT DEFAULT 'pending',
      notes TEXT,
      sale_date TEXT DEFAULT (datetime('now')),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (provider_id) REFERENCES providers(id)
    );
    CREATE TABLE IF NOT EXISTS warranty_reminder_dismissals (
      sale_id TEXT NOT NULL,
      warranty_end TEXT NOT NULL,
      dismissed_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (sale_id, warranty_end)
    );
    CREATE TABLE IF NOT EXISTS availability_update_batches (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL,
      folder TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'preview',
      preview_json TEXT NOT NULL DEFAULT '{}',
      changes_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password TEXT NOT NULL,
      role TEXT DEFAULT 'admin',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      exchange_rate REAL NOT NULL DEFAULT 61000,
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS publications (
      id TEXT PRIMARY KEY,
      product_id TEXT,
      product_ids TEXT DEFAULT '[]',
      group_search_query TEXT DEFAULT '',
      product_name TEXT DEFAULT '',
      publish_text TEXT DEFAULT '',
      images TEXT DEFAULT '[]',
      account_id TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );
    CREATE TABLE IF NOT EXISTS exports (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      style TEXT DEFAULT 'table',
      kind TEXT DEFAULT 'pdf',
      fields TEXT DEFAULT '[]',
      product_ids TEXT DEFAULT '[]',
      product_count INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS publication_plans (
      id TEXT PRIMARY KEY,
      publication_id TEXT,
      fecha TEXT,
      origen TEXT DEFAULT 'reprogramar',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (publication_id) REFERENCES publications(id)
    );
    CREATE TABLE IF NOT EXISTS publication_queue (
      id TEXT PRIMARY KEY,
      publication_id TEXT,
      group_name TEXT NOT NULL,
      group_url TEXT DEFAULT '',
      account_id TEXT,
      status TEXT DEFAULT 'pending',
      scheduled_at TEXT,
      published_at TEXT,
      variant_index INTEGER DEFAULT 0,
      variant_text TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (publication_id) REFERENCES publications(id)
    );
    CREATE TABLE IF NOT EXISTS publication_clones (
      id TEXT PRIMARY KEY,
      origen_id TEXT,
      clon_id TEXT,
      desde TEXT,
      hasta TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (origen_id) REFERENCES publications(id),
      FOREIGN KEY (clon_id) REFERENCES publications(id)
    );
  `);
  seedCategories();
}

const DEFAULT_CATEGORIES = [
  'Electrodomésticos', 'Cocina', 'Hogar', 'Energía', 'Climatización', 'Tecnología', 'Otro'
];

function seedCategories() {
  const existing = db.prepare('SELECT COUNT(*) as c FROM categories').get();
  if (existing.c === 0) {
    DEFAULT_CATEGORIES.forEach((name, i) => {
      db.run('INSERT INTO categories (id, name, sort_order) VALUES (?, ?, ?)', [uuid(), name, i]);
    });
  }

  const orphans = db.prepare(`
    SELECT DISTINCT category as name FROM products
    WHERE category != '' AND category NOT IN (SELECT name FROM categories)
  `).all();
  orphans.forEach((row, i) => {
    db.run('INSERT OR IGNORE INTO categories (id, name, sort_order) VALUES (?, ?, ?)',
      [uuid(), row.name, 100 + i]);
  });
}

function migrateImages() {
  try {
    db.exec("ALTER TABLE products ADD COLUMN images TEXT DEFAULT '[]'");
  } catch (_) {}
  const toMigrate = db.prepare(
    "SELECT id, image_url FROM products WHERE image_url IS NOT NULL AND image_url != '' AND (images IS NULL OR images = '[]' OR images = '[]')"
  ).all();
  for (const row of toMigrate) {
    db.prepare("UPDATE products SET images = ? WHERE id = ?").run(JSON.stringify([row.image_url]), row.id);
  }
}

function migrateProductReferenceImage() {
  try {
    db.exec("ALTER TABLE products ADD COLUMN reference_image TEXT DEFAULT ''");
  } catch (_) {}
}

function migrateProductAdvertisingImage() {
  try {
    db.exec("ALTER TABLE products ADD COLUMN advertising_image TEXT DEFAULT ''");
  } catch (_) {}
}

function migratePublishText() {
  try {
    db.exec("ALTER TABLE products ADD COLUMN publish_text TEXT DEFAULT ''");
  } catch (_) {}
}
function migrateProviderInfo() {
  try {
    db.exec("ALTER TABLE providers ADD COLUMN info TEXT DEFAULT ''");
  } catch (_) {}
}
function migrateCatalogVisible() {
  try {
    db.exec("ALTER TABLE products ADD COLUMN catalog_visible INTEGER DEFAULT 1");
  } catch (_) {}
}

function migrateProductAvailability() {
  const columns = db.prepare('PRAGMA table_info(products)').all();
  if (!columns.some(column => column.name === 'availability_status')) {
    db.exec("ALTER TABLE products ADD COLUMN availability_status TEXT NOT NULL DEFAULT 'unknown'");
  }
}

function migrateUnavailableProductVisibility() {
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS products_hide_unavailable_on_insert
    AFTER INSERT ON products
    WHEN NEW.availability_status = 'unavailable' AND COALESCE(NEW.catalog_visible, 0) != 0
    BEGIN
      UPDATE products SET catalog_visible = 0 WHERE id = NEW.id;
    END;

    CREATE TRIGGER IF NOT EXISTS products_hide_unavailable_on_update
    AFTER UPDATE OF availability_status ON products
    WHEN NEW.availability_status = 'unavailable' AND COALESCE(NEW.catalog_visible, 0) != 0
    BEGIN
      UPDATE products SET catalog_visible = 0 WHERE id = NEW.id;
    END;

    CREATE TRIGGER IF NOT EXISTS products_prevent_showing_unavailable
    BEFORE UPDATE OF catalog_visible ON products
    WHEN NEW.catalog_visible != 0 AND NEW.availability_status = 'unavailable'
    BEGIN
      SELECT RAISE(ABORT, 'Los productos agotados no pueden mostrarse en el catálogo');
    END;
  `);
  const hidden = db.prepare(`
    UPDATE products SET catalog_visible = 0
    WHERE availability_status = 'unavailable' AND COALESCE(catalog_visible, 0) != 0
  `).run();
  if (hidden) console.log(`[DB] ${hidden} producto(s) agotado(s) oculto(s) del catálogo`);
}

function migratePublishConfig() {
  let isNew = false;
  try {
    db.exec("ALTER TABLE settings ADD COLUMN publish_config TEXT DEFAULT '{}'");
    isNew = true;
  } catch (_) {}
  if (isNew) {
    const defaults = JSON.stringify({
      template: '#DaniMarvis_Store\nCatálogo: https://dyaunleeambar.github.io/DaniMarvis-Store/public-catalog/\nConsultas al WhatsApp: http://bit.ly/danimarvis_store\n{DESCRIPTION}\nPrecio: ${PRICE} USD\nFormas de pago: USD, MN al cambio del día previo acuerdo, Zelle\nEnvío gratis a Matanzas, Cienfuegos y Villa Clara\nWhatsApp: 54115666 / 53760493 / http://bit.ly/danimarvis_store\n#DaniMarvis_Store\nhttps://www.facebook.com/profile.php?id=61591067843509\nQuiénes somos\nGestores de ventas que trabajan directamente con importadores. Ofrecemos una experiencia de compra segura, clara y acompañada, desde la consulta hasta el hogar.',
      ai: {
        enabled: false,
        api_url: 'https://openrouter.ai/api/v1',
        api_key: '',
        model: 'nex-agi/nex-n2.5-mini:free',
        system_prompt: 'Genera una descripción atractiva y profesional para un producto de catálogo de ventas. Responde ÚNICAMENTE con el texto de la descripción, sin explicaciones adicionales. Incluye:\n1) Una línea con el nombre del producto y un eslogan corto separado por "–".\n2) Un párrafo descriptivo destacando características y beneficios.\n3) Una sección "Características esenciales" con bullets puntos clave.\nUsa un tono persuasivo pero profesional. Máximo 250 palabras.'
      },
      vision: {
        provider: 'openrouter',
        api_url: 'https://openrouter.ai/api/v1',
        model: 'google/gemma-4-31b-it:free'
      },
      autopublish: {
        enabled: false,
        mode: 'publish',
        daily_cap: 6,
        hours_from: 8,
        hours_to: 21,
        min_gap_min: 45,
        worker_batch: 3
      },
      // Reloj del disparador por fecha. Vive aparte del worker con límites
      // porque no comparte ni una sola de sus reglas.
      agenda: {
        auto: true,
        tick_min: 1,
        catchup_hours: 24
      }
    });
    db.prepare("UPDATE settings SET publish_config = ? WHERE id = 1").run(defaults);
  }
}

function migratePublicationDate() {
  try {
    db.exec("ALTER TABLE publications ADD COLUMN publication_date TEXT");
  } catch (_) {}
  try {
    db.exec("ALTER TABLE publications ADD COLUMN sort_order INTEGER DEFAULT 0");
  } catch (_) {}
  const pubs = db.prepare("SELECT id, created_at FROM publications WHERE publication_date IS NULL").all();
  for (const p of pubs) {
    db.prepare("UPDATE publications SET publication_date = ? WHERE id = ?").run(p.created_at, p.id);
  }
}

function migratePublicationProductIds() {
  try {
    db.exec("ALTER TABLE publications ADD COLUMN product_ids TEXT DEFAULT '[]'");
  } catch (_) {}
  const rows = db.prepare(`
    SELECT id, product_id FROM publications
    WHERE product_id IS NOT NULL AND (product_ids IS NULL OR product_ids = '' OR product_ids = '[]')
  `).all();
  for (const row of rows) {
    db.prepare('UPDATE publications SET product_ids = ? WHERE id = ?')
      .run(JSON.stringify([row.product_id]), row.id);
  }
}

function migratePublicationGroupSearchQuery() {
  try {
    db.exec("ALTER TABLE publications ADD COLUMN group_search_query TEXT DEFAULT ''");
  } catch (_) {}
}

function migratePublicationAccount() {
  try {
    db.exec('ALTER TABLE publications ADD COLUMN account_id TEXT');
  } catch (_) {}
}

function migrateExportsKind() {
  try {
    db.exec("ALTER TABLE exports ADD COLUMN kind TEXT DEFAULT 'pdf'");
  } catch (_) {}
  db.exec("UPDATE exports SET kind = 'pdf' WHERE kind IS NULL OR kind = ''");
}

function migratePubQueue() {
  try {
    db.exec('ALTER TABLE publication_queue ADD COLUMN account_id TEXT');
  } catch (_) {}
  try {
    db.exec("ALTER TABLE publication_queue ADD COLUMN variant_text TEXT DEFAULT ''");
  } catch (_) {}
  try {
    db.exec("ALTER TABLE publication_queue ADD COLUMN notes TEXT DEFAULT ''");
  } catch (_) {}
  try {
    db.exec("ALTER TABLE publication_queue ADD COLUMN updated_at TEXT DEFAULT (datetime('now'))");
  } catch (_) {}
  try {
    db.exec("ALTER TABLE publication_queue ADD COLUMN images TEXT DEFAULT '[]'");
  } catch (_) {}
  // grupos con moderation previa: el post se publica pero queda esperando al
  // administrador. Se marca para avisarlo en la lista y el historial.
  try {
    db.exec("ALTER TABLE publication_queue ADD COLUMN pending_approval INTEGER DEFAULT 0");
  } catch (_) {}
  // Contador de reintentos automáticos. Sin esto no hay forma de distinguir un
  // primer fallo transitorio (que conviene reintentar solo) de uno que ya se
  // reintentó dos veces y hay que dejar en 'error' para que lo mire el usuario.
  try {
    db.exec("ALTER TABLE publication_queue ADD COLUMN attempts INTEGER DEFAULT 0");
  } catch (_) {}
}

// La agenda unifica lo que hasta ahora eran DOS fechas con dos husos distintos:
// `publications.publication_date` (hora local, sin zona, la que veía el usuario
// en el calendario) y `publication_queue.published_at` (UTC ISO, la que
// comparaba el worker). `scheduled_at` nunca recibió un valor real: las filas
// quedaron en NULL, o sea que el disparo por fecha nunca se probó de verdad.
function migratePubAgenda() {
  // ── 1) publication_date: hora local → UTC ────────────────────────────────
  // Solo se convierten las que vinieron del formulario datetime-local, que
  // guarda la hora de pared local sin zona. Las 10 que son idénticas a
  // created_at vienen del backfill de migratePublicationDate() y YA están en
  // UTC (SQLite datetime('now') es UTC): sumarle 4h las correría.
  // Los dos criterios coinciden exactamente (19 chars con segundos ⟺
  // publication_date = created_at), así que exigir ambos evita cualquier
  // conversión dudosa.
  // Idempotente: el valor nuevo es 'YYYY-MM-DDTHH:MM:SS.sssZ', que ya no
  // matchea el patrón local, así que una segunda pasada no toca nada.
  const LOCAL_WALL_CLOCK = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;
  const UTC_SIN_SUFIJO = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
  const filas = db.prepare(
    "SELECT id, publication_date, created_at FROM publications WHERE publication_date IS NOT NULL"
  ).all();
  let convertidas = 0;
  let normalizadas = 0;
  for (const f of filas) {
    const v = String(f.publication_date || '');

    // Caso A — vino del formulario datetime-local: hora de pared local sin
    // zona. Hay que sumarle el desplazamiento (new Date() la lee como local y
    // toISOString() devuelve UTC).
    if (LOCAL_WALL_CLOCK.test(v) && v !== f.created_at) {
      const d = new Date(v.replace(' ', 'T'));
      if (Number.isNaN(d.getTime())) continue;
      db.prepare("UPDATE publications SET publication_date = ? WHERE id = ?").run(d.toISOString(), f.id);
      convertidas++;
      continue;
    }

    // Caso B — es idéntica a created_at, o sea que viene del backfill de
    // migratePublicationDate(). SU VALOR YA ES UTC (SQLite datetime('now') es
    // UTC), pero viene escrito como 'YYYY-MM-DD HH:MM:SS' sin 'Z', y V8 lee
    // ese formato como hora LOCAL: se mostraría 4 horas corridas. Acá no se
    // desplaza nada, solo se le pone el 'Z' que le faltaba.
    if (UTC_SIN_SUFIJO.test(v) && v === f.created_at) {
      const d = new Date(v.replace(' ', 'T') + 'Z');
      if (Number.isNaN(d.getTime())) continue;
      db.prepare("UPDATE publications SET publication_date = ? WHERE id = ?").run(d.toISOString(), f.id);
      normalizadas++;
    }
  }

  // ── 2) Descartar lo que quedó en la cola sin fecha (UNA sola vez) ────────
  // Las filas 'pending' sin scheduled_at son posts viejos que nunca se
  // publicaron y que el worker arrastraba en cada tick. Se sacan de la cola
  // (no del contenido: la fila en publications sobrevive) para que vuelvan al
  // montón de material y el usuario elija su fecha a mano.
  //
  // Esto corre en CADA arranque de initDB(), así que las dos guardas importan:
  //   a) scheduled_at IS NULL — el Planificador SIEMPRE escribe fecha, así que
  //      una publicación agendada nunca entra acá. Sin este filtro, un reinicio
  //      borraría lo que el usuario acaba de programar.
  //   b) el marcador — aunque la condición (a) ya lo evita, una migración
  //      destructiva que se repite en cada boot no debe depender de un solo
  //      predicado. Se marca en publish_config y no vuelve a correr.
  const rowCfg = db.prepare("SELECT publish_config FROM settings WHERE id = 1").get();
  let pc = {};
  try { pc = JSON.parse(rowCfg?.publish_config || '{}'); } catch {}

  if (!pc._agenda_migrated) {
    const huerfanos = db.prepare(
      "SELECT id FROM publication_queue WHERE status = 'pending' AND scheduled_at IS NULL"
    ).all();
    if (huerfanos.length) {
      const ids = huerfanos.map(h => h.id);
      db.prepare(
        "DELETE FROM publication_queue WHERE status = 'pending' AND scheduled_at IS NULL"
      ).run();
      console.log(`[DB] agenda: ${ids.length} publicación(es) pendiente(s) sin fecha devueltas a material`);
    }
    pc._agenda_migrated = true;
  }

  // ── 2b) Destinos que quedaron sin publicación ───────────────────────────
  // DELETE /publications/:id no cascada a publication_queue, así que borrar un
  // material deja sus destinos colgando. Un destino pendiente sin publicación
  // es peor que basura: el worker legado lo agarra igual (su SELECT es un LEFT
  // JOIN) y publica un post sin texto. Se borran los que NO están publicados;
  // los publicados se conservan porque son el registro de lo que ya salió, y
  // many de ellos viene de la cola vieja (publication_id NULL) y no tienen
  // publicación que las respalde.
  // Es idempotente por naturaleza: una vez limpio no hay nada que matchee.
  const huerfanos = db.prepare(`
    DELETE FROM publication_queue
    WHERE status <> 'published'
      AND (publication_id IS NULL
           OR publication_id NOT IN (SELECT id FROM publications))
  `).run();
  if (huerfanos) {
    console.log(`[DB] agenda: ${huerfanos} destino(s) sin publicación eliminado(s)`);
  }

  // ── 3) Config: fuera el cooldown, entra el disparador por fecha ─────────
  const ap = pc.autopublish || {};

  // El cooldown de 4h por grupo se elimina: la separación la pone el usuario
  // al agendar. Se borra la clave para que no quede un valor muerto.
  delete ap.cooldown_min;

  // El disparador por fecha es un reloj DISTINTO del worker con límites: sin
  // cap, sin gap, sin franja y sin cooldown, porque la hora la eligió el
  // usuario evento por evento. Vive en su propio bloque para que el panel de
  // ajustes no mezcle las dos cosas.
  pc.agenda = {
    auto: pc.agenda?.auto !== false,      // encendido por defecto
    tick_min: 1,                          // precisión de 1 minuto
    catchup_hours: 24,                    // pasado esto, no se recupera solo
    ...(pc.agenda || {}),
  };

  db.prepare("UPDATE settings SET publish_config = ? WHERE id = 1")
    .run(JSON.stringify(pc));

  if (convertidas > 0 || normalizadas > 0) {
    console.log(`[DB] agenda: ${convertidas} fecha(s) local→UTC, ${normalizadas} UTC normalizada(s) a ISO`);
  }
}

function migrateGeneratedImages() {
  const oldDir = join(__dirname, '..', 'uploads', 'copilot');
  const newDir = join(__dirname, '..', 'uploads', 'generated');
  if (fs.existsSync(oldDir)) {
    try {
      fs.renameSync(oldDir, newDir);
      console.log('[DB] Carpeta uploads/copilot → uploads/generated');
    } catch (err) {
      console.error('[DB] No se pudo renombrar uploads/copilot:', err.message);
    }
  }
  db.exec("UPDATE exports SET style = 'generated' WHERE style = 'copilot'");
  const withImages = db.prepare("SELECT id, images FROM products WHERE images LIKE '%/uploads/copilot/%'").all();
  for (const row of withImages) {
    try {
      const images = JSON.parse(row.images || '[]').map(u => String(u).replace('/uploads/copilot/', '/uploads/generated/'));
      db.prepare("UPDATE products SET images = ? WHERE id = ?").run(JSON.stringify(images), row.id);
    } catch (_) {}
  }
  const withFields = db.prepare("SELECT id, fields FROM exports WHERE fields LIKE '%/uploads/copilot/%'").all();
  for (const row of withFields) {
    try {
      const fields = JSON.parse(row.fields || '{}');
      if (fields.url) fields.url = String(fields.url).replace('/uploads/copilot/', '/uploads/generated/');
      db.prepare("UPDATE exports SET fields = ? WHERE id = ?").run(JSON.stringify(fields), row.id);
    } catch (_) {}
  }
}

function migrateCommissionCurrency() {
  try {
    db.exec("ALTER TABLE providers ADD COLUMN commission_currency TEXT DEFAULT 'USD'");
  } catch (_) {}
  try {
    db.exec("ALTER TABLE products ADD COLUMN commission_currency TEXT DEFAULT 'USD'");
  } catch (_) {}
  try {
    db.exec("ALTER TABLE sales ADD COLUMN commission_currency TEXT DEFAULT 'USD'");
  } catch (_) {}
}

function migrateProviderIdentity() {
  try { db.exec('ALTER TABLE providers ADD COLUMN name_key TEXT'); } catch (_) {}
  try { db.exec('ALTER TABLE providers ADD COLUMN folder_key TEXT'); } catch (_) {}

  const providers = db.prepare('SELECT id, name FROM providers').all();
  for (const provider of providers) {
    db.prepare('UPDATE providers SET name_key = ?, folder_key = ? WHERE id = ?')
      .run(normalizeProviderNameKey(provider.name), normalizeProviderFolderKey(provider.name), provider.id);
  }

  const nameCollisions = db.prepare(`
    SELECT name_key FROM providers
    WHERE name_key IS NOT NULL AND name_key <> ''
    GROUP BY name_key HAVING COUNT(*) > 1
  `).all();
  const folderCollisions = db.prepare(`
    SELECT folder_key FROM providers
    WHERE folder_key IS NOT NULL AND folder_key <> ''
    GROUP BY folder_key HAVING COUNT(*) > 1
  `).all();

  if (!nameCollisions.length) {
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_providers_name_key
      ON providers(name_key)
      WHERE name_key IS NOT NULL AND name_key <> ''
    `);
  } else {
    console.warn(`[DB] proveedores: ${nameCollisions.length} nombre(s) normalizado(s) repetido(s); el índice único se aplaza.`);
  }
  if (!folderCollisions.length) {
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_providers_folder_key
      ON providers(folder_key)
      WHERE folder_key IS NOT NULL AND folder_key <> ''
    `);
  } else {
    console.warn(`[DB] proveedores: ${folderCollisions.length} carpeta(s) repetida(s); el índice único se aplaza.`);
  }
}

function migrateProviderDetails() {
  const fields = [
    'route_days',
    'commission_payment_days',
    'payment_methods',
    'work_methods',
    'warranty_conditions',
    'client_texts',
    'order_template',
  ];
  for (const field of fields) {
    try { db.exec(`ALTER TABLE providers ADD COLUMN ${field} TEXT DEFAULT ''`); } catch (_) {}
  }
  db.exec(`
    UPDATE providers
    SET warranty_conditions = CASE
      WHEN trim(coalesce(warranty_conditions, '')) = '' THEN client_texts
      WHEN trim(warranty_conditions) = trim(client_texts) THEN warranty_conditions
      ELSE warranty_conditions || char(10) || char(10) || client_texts
    END,
    client_texts = ''
    WHERE trim(coalesce(client_texts, '')) <> '';
  `);
}

function migrateSalesExchangeRate() {
  const columns = db.prepare("PRAGMA table_info(sales)").all();
  if (!columns.some(column => column.name === 'exchange_rate')) {
    db.exec('ALTER TABLE sales ADD COLUMN exchange_rate REAL DEFAULT 61000');
  }
}

function migrateFacebookGroups() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS facebook_groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      url TEXT DEFAULT '',
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);
}

function migrateRankingSnapshots() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rank_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      grupo TEXT NOT NULL,
      vistas INTEGER DEFAULT 0,
      impresiones INTEGER DEFAULT 0,
      fecha TEXT DEFAULT (datetime('now', 'localtime'))
    );
  `);
}

function migrateRankingHistory() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ranking_history (
      fecha TEXT NOT NULL,
      grupo TEXT NOT NULL,
      posts INTEGER DEFAULT 0,
      vistas INTEGER DEFAULT 0,
      impresiones INTEGER DEFAULT 0,
      promedio INTEGER DEFAULT 0,
      creado TEXT DEFAULT (datetime('now', 'localtime')),
      PRIMARY KEY (fecha, grupo)
    );
  `);
}

function migratePageRoutines() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS page_routines (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      active INTEGER DEFAULT 1,
      products TEXT DEFAULT '[]',
      times TEXT DEFAULT '09:00,13:30,18:00',
      default_text TEXT DEFAULT '',
      format TEXT DEFAULT '4:5',
      lead_minutes INTEGER DEFAULT 20,
      last_product_index INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS page_schedule_log (
      id TEXT PRIMARY KEY,
      routine_id TEXT NOT NULL,
      product_id TEXT,
      product_name TEXT DEFAULT '',
      scheduled_for TEXT NOT NULL,
      status TEXT DEFAULT 'scheduled',
      meta_post_id TEXT DEFAULT '',
      message TEXT DEFAULT '',
      images_count INTEGER DEFAULT 0,
      error TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);
}

function migratePageRoutinesExtended() {
  // Nuevas columnas para reintentos automáticos, formato de imagen y sincronización con Meta
  try { db.exec("ALTER TABLE page_schedule_log ADD COLUMN format TEXT DEFAULT '4:5'"); } catch (_) {}
  try { db.exec("ALTER TABLE page_schedule_log ADD COLUMN retry_count INTEGER DEFAULT 0"); } catch (_) {}
  try { db.exec("ALTER TABLE page_schedule_log ADD COLUMN next_retry_at TEXT"); } catch (_) {}
  try { db.exec("ALTER TABLE page_schedule_log ADD COLUMN meta_status TEXT DEFAULT ''"); } catch (_) {}
  try { db.exec("ALTER TABLE page_schedule_log ADD COLUMN synced_at TEXT"); } catch (_) {}

  // Índice para consultas de reintentos automáticos
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_page_schedule_log_retry ON page_schedule_log(status, next_retry_at);
  `);

  // Backfill: marcar logs existentes sin meta_status como 'scheduled' si aún lo están
  db.prepare("UPDATE page_schedule_log SET meta_status = status WHERE status = 'scheduled' AND meta_status = ''").run();
}

function migrateWarrantyRules() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS warranty_rules (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL,
      keyword TEXT NOT NULL,
      warranty_text TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (provider_id) REFERENCES providers(id)
    );
    CREATE TABLE IF NOT EXISTS commission_rules (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL,
      keyword TEXT NOT NULL,
      commission_value REAL NOT NULL,
      commission_currency TEXT DEFAULT 'USD',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (provider_id) REFERENCES providers(id)
    );
  `);
}

// El vencimiento de garantía se congela por venta en sales.warranty_end. Se
// calcula en el alta/edición desde la fecha de la venta + la garantía del
// producto en ese momento. Las ventas históricas no se rellenan automáticamente:
// cambiar una regla no puede alterar garantías ya registradas.
function migrateWarrantyEnd() {
  try {
    db.exec("ALTER TABLE sales ADD COLUMN warranty_end TEXT");
  } catch (_) {}
  try {
    db.exec("ALTER TABLE settings ADD COLUMN warranty_end_backfill_done INTEGER DEFAULT 0");
  } catch (_) {}
  const marker = db.prepare('SELECT warranty_end_backfill_done FROM settings WHERE id = 1').get();
  if (marker?.warranty_end_backfill_done) return;

  // No se rellena ventas históricas: una regla nueva no debe cambiar garantías
  // ya registradas. El marcador evita que una actualización futura vuelva a
  // hacer un backfill sobre ventas antiguas.
  db.prepare('UPDATE settings SET warranty_end_backfill_done = 1 WHERE id = 1').run();
}

// Secreto de servidor para firmar tokens de sesión. Se genera una vez y se
// persiste (sobrevive reinicios y respaldos). No se expone por /api/settings.
function migrateAuthSecret() {
  try {
    db.exec("ALTER TABLE settings ADD COLUMN auth_secret TEXT");
  } catch (_) {}
  const row = db.prepare('SELECT auth_secret FROM settings WHERE id = 1').get();
  if (!row?.auth_secret) {
    const secret = randomUUID() + randomBytes(16).toString('hex');
    db.prepare("UPDATE settings SET auth_secret = ? WHERE id = 1").run(secret);
  }
}

// La identidad de un grupo en Facebook es su ID numérico, no su nombre: el
// usuario puede renombrarlo y dos grupos distintos pueden llamarse igual. Sin
// esta columna, importar la lista de suscripciones crea duplicados en cuanto
// un grupo cambia de nombre, y el POST /api/groups (que deduplica por nombre)
// deja pasar dos filas que son el mismo grupo.
function migrateGroupFbId() {
  try {
    db.exec("ALTER TABLE facebook_groups ADD COLUMN fb_id TEXT");
  } catch (_) { /* ya existe */ }

  // Si la tabla todavía no está, no hay nada que backfillear. Se sale callado a
  // propósito: la migración que la crea corre en este mismo arranque, y en el
  // siguiente esta vuelve a ejecutarse sola. Lo que NO puede ser es reventar, que
  // es lo que pasaba con este bloque antes de que existiera la tabla.
  const existe = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='facebook_groups'").get();
  if (!existe) return;

  // Backfill: el ID siempre estuvo dentro de la URL.
  const filas = db.prepare("SELECT id, url FROM facebook_groups WHERE url LIKE '%/groups/%'").all();
  for (const f of filas) {
    const m = String(f.url || '').match(/\/groups\/(\d+)/);
    if (m && !db.prepare('SELECT fb_id FROM facebook_groups WHERE id = ?').get(f.id)?.fb_id) {
      db.prepare('UPDATE facebook_groups SET fb_id = ? WHERE id = ?').run(m[1], f.id);
    }
  }
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_facebook_groups_fb_id ON facebook_groups(fb_id) WHERE fb_id IS NOT NULL AND fb_id <> ''");
}

// Índices para los JOIN/GROUP BY del dashboard y reportes. Idempotentes.
function migrateIndexes() {
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_products_provider_id ON products(provider_id);
    CREATE INDEX IF NOT EXISTS idx_sales_product_id ON sales(product_id);
    CREATE INDEX IF NOT EXISTS idx_sales_provider_id ON sales(provider_id);
    CREATE INDEX IF NOT EXISTS idx_sales_sale_date ON sales(sale_date);
    CREATE INDEX IF NOT EXISTS idx_sales_commission_paid ON sales(commission_paid);
    CREATE INDEX IF NOT EXISTS idx_publication_queue_publication_id ON publication_queue(publication_id);
    CREATE INDEX IF NOT EXISTS idx_publication_clones_clon_id ON publication_clones(clon_id);
    CREATE INDEX IF NOT EXISTS idx_publication_clones_origen_id ON publication_clones(origen_id);
    CREATE INDEX IF NOT EXISTS idx_page_schedule_log_routine ON page_schedule_log(routine_id);
  `);
}

// Colapsa publicación_queue a un único destino por publicación (1a). Conserva
// el primero (ordenado por preferencia: pending, published, error, resto) y
// archiva el resto de los destinos VIVOS para que el historial siga visible.
// También trata los destinos sin publicación_id (casos aislados) que queden
// con múltiples vivos.
function migrateCollapseQueueToSingleDestination() {
  const pubs = db.prepare(`
    SELECT publication_id
    FROM publication_queue
    WHERE publication_id IS NOT NULL
    GROUP BY publication_id
    HAVING COUNT(*) > 1
  `).all();

  for (const p of pubs) {
    const idPub = p.publication_id;
    const activos = db.prepare(`
      SELECT id, status
      FROM publication_queue
      WHERE publication_id = ?
        AND status IN ('pending', 'published', 'error')
      ORDER BY
        CASE status WHEN 'pending' THEN 0 WHEN 'published' THEN 1 WHEN 'error' THEN 2 ELSE 9 END,
        COALESCE(scheduled_at, created_at) ASC,
        created_at ASC,
        id ASC
    `).all(idPub);

    if (activos.length <= 1) continue;
    const otros = activos.slice(1).map(a => a.id);
    for (const qid of otros) {
      try {
        db.prepare("UPDATE publication_queue SET status = 'archived', updated_at = datetime('now') WHERE id = ?").run(qid);
      } catch (_) {}
    }
  }

  // Limpieza para filas huérfanas con publicación_id NULL
  const nulls = db.prepare(`
    SELECT id
    FROM publication_queue
    WHERE publication_id IS NULL
      AND status IN ('pending', 'published', 'error')
    ORDER BY created_at ASC, id ASC
  `).all();
  if (nulls.length > 1) {
    const otros = nulls.slice(1).map(n => n.id);
    for (const qid of otros) {
      try {
        db.prepare("UPDATE publication_queue SET status = 'archived', updated_at = datetime('now') WHERE id = ?").run(qid);
      } catch (_) {}
    }
  }
}

function seedIfEmpty() {
  let count = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (count === 0) {
    db.run('INSERT INTO users (id, username, name, password, role) VALUES (?, ?, ?, ?, ?)',
      ['usr-admin', 'admin', 'Administrador', hashPassword('admin123'), 'admin']);
    console.log('[DB] Usuario admin creado: admin / admin123');
  }

  count = db.prepare('SELECT COUNT(*) AS c FROM settings').get().c;
  if (count === 0) {
    db.run('INSERT INTO settings (id, exchange_rate) VALUES (1, 61000)');
    console.log('[DB] Tipo de cambio por defecto: 1 USD = 61000 MN');
  }
}
