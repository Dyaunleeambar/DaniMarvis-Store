import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { existsSync, mkdirSync, renameSync, rmSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { getDB } from '../db/database.js';
import { transaccion } from '../lib/transaccion.js';
import {
  normalizeProviderNameKey,
  normalizeProviderFolderKey,
  sanitizeFolderName,
} from '../lib/providerIdentity.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const BASE_IMPORT_DIR = process.env.DANIMARVIS_IMPORT_DIR
  || join(__dirname, '..', '..', 'precios-importacion');

function getProviderFolder(providerName) {
  return join(BASE_IMPORT_DIR, sanitizeFolderName(providerName));
}

function ensureBaseImportDir() {
  if (!existsSync(BASE_IMPORT_DIR)) {
    mkdirSync(BASE_IMPORT_DIR, { recursive: true });
  }
}

function createProviderFolder(name) {
  ensureBaseImportDir();
  const folder = getProviderFolder(name);
  if (existsSync(folder)) {
    const err = new Error('La carpeta del proveedor ya existe');
    err.code = 'PROVIDER_FOLDER_EXISTS';
    throw err;
  }
  mkdirSync(folder, { recursive: true });
  return folder;
}

function renameProviderFolder(oldName, newName) {
  ensureBaseImportDir();
  const oldFolder = getProviderFolder(oldName);
  const newFolder = getProviderFolder(newName);
  if (existsSync(oldFolder) && oldFolder !== newFolder) {
    if (existsSync(newFolder)) {
      const err = new Error('La carpeta destino del proveedor ya existe');
      err.code = 'PROVIDER_FOLDER_EXISTS';
      throw err;
    }
    renameSync(oldFolder, newFolder);
  }
  return newFolder;
}

function moveProviderFolderToPending(name) {
  const folder = getProviderFolder(name);
  if (!existsSync(folder)) return null;
  const pending = join(BASE_IMPORT_DIR, `.delete-pending-${uuid()}`);
  renameSync(folder, pending);
  return pending;
}

function restoreProviderFolder(pending, name) {
  if (!pending || !existsSync(pending)) return;
  const target = getProviderFolder(name);
  if (existsSync(target)) return;
  renameSync(pending, target);
}

function providerConflict(db, nameKey, folderKey, excludeId = null) {
  return db.prepare(`
    SELECT id, name FROM providers
    WHERE (name_key = ? OR folder_key = ?) AND (? IS NULL OR id <> ?)
    LIMIT 1
  `).get(nameKey, folderKey, excludeId, excludeId);
}

const router = Router();

router.get('/', (req, res) => {
  const db = getDB();
  const providers = db.prepare(`
    SELECT p.id, p.name, p.contact, p.phone, p.email, p.commission_rate, p.info, p.notes,
           p.commission_currency, p.route_days, p.commission_payment_days,
           p.payment_methods, p.work_methods, p.warranty_conditions, p.client_texts, p.order_template,
           p.created_at, p.updated_at,
           COUNT(DISTINCT pr.id) as product_count,
           COUNT(DISTINCT wr.id) as warranty_rule_count,
           COUNT(DISTINCT cr.id) as commission_rule_count
    FROM providers p
    LEFT JOIN products pr ON pr.provider_id = p.id
    LEFT JOIN warranty_rules wr ON wr.provider_id = p.id
    LEFT JOIN commission_rules cr ON cr.provider_id = p.id
    GROUP BY p.id
    ORDER BY p.name
  `).all();
  res.json(providers);
});

router.get('/:id', (req, res) => {
  const db = getDB();
  const provider = db.prepare(`
    SELECT p.id, p.name, p.contact, p.phone, p.email, p.commission_rate, p.info, p.notes,
           p.commission_currency, p.route_days, p.commission_payment_days,
           p.payment_methods, p.work_methods, p.warranty_conditions, p.client_texts, p.order_template,
           p.created_at, p.updated_at,
           COUNT(DISTINCT pr.id) as product_count,
           COUNT(DISTINCT wr.id) as warranty_rule_count,
           COUNT(DISTINCT cr.id) as commission_rule_count
    FROM providers p
    LEFT JOIN products pr ON pr.provider_id = p.id
    LEFT JOIN warranty_rules wr ON wr.provider_id = p.id
    LEFT JOIN commission_rules cr ON cr.provider_id = p.id
    WHERE p.id = ?
    GROUP BY p.id
  `).get(req.params.id);
  if (!provider) return res.status(404).json({ error: 'Proveedor no encontrado' });
  res.json(provider);
});

router.post('/', (req, res) => {
  const db = getDB();
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Nombre del proveedor es obligatorio' });
  const nameKey = normalizeProviderNameKey(name);
  const folderKey = normalizeProviderFolderKey(name);
  const conflict = providerConflict(db, nameKey, folderKey);
  if (conflict) {
    return res.status(409).json({ error: `Ya existe un proveedor con ese nombre o carpeta: ${conflict.name}` });
  }
  if (existsSync(getProviderFolder(name))) {
    return res.status(409).json({ error: 'Ya existe una carpeta con ese nombre; elegí otro nombre o renombrá la carpeta existente.' });
  }

  const {
    contact, phone, email, info, notes, commission_currency,
    route_days, commission_payment_days, payment_methods, work_methods,
    warranty_conditions, client_texts, order_template,
  } = req.body;
  const id = uuid();
  const provider = {
    id, name,
    contact: contact || '', phone: phone || '', email: email || '',
    info: info || '', notes: notes || '', commission_currency: commission_currency || 'USD',
    route_days: route_days || '', commission_payment_days: commission_payment_days || '',
    payment_methods: payment_methods || '', work_methods: work_methods || '',
    warranty_conditions: warranty_conditions || '', client_texts: client_texts || '',
    order_template: order_template || '',
  };
  let folder;
  try {
    transaccion(db, () => {
      db.prepare(`INSERT INTO providers
        (id, name, name_key, folder_key, contact, phone, email, info, notes, commission_currency,
         route_days, commission_payment_days, payment_methods, work_methods,
         warranty_conditions, client_texts, order_template)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        provider.id, provider.name, nameKey, folderKey, provider.contact, provider.phone,
        provider.email, provider.info, provider.notes, provider.commission_currency,
        provider.route_days, provider.commission_payment_days, provider.payment_methods,
        provider.work_methods, provider.warranty_conditions, provider.client_texts, provider.order_template
      );
      folder = createProviderFolder(name);
    });
  } catch (err) {
    if (folder && existsSync(folder)) rmSync(folder, { recursive: true, force: true });
    if (err.code === 'PROVIDER_FOLDER_EXISTS') {
      return res.status(409).json({ error: err.message });
    }
    console.error('[providers] no se pudo crear el proveedor:', err.message);
    return res.status(500).json({ error: 'No se pudo crear el proveedor: ' + err.message });
  }
  provider.import_folder = folder;

  res.status(201).json(provider);
});

router.put('/:id', (req, res) => {
  const db = getDB();
  const existing = db.prepare('SELECT id, name FROM providers WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Proveedor no encontrado' });

  const name = req.body?.name === undefined
    ? existing.name
    : String(req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Nombre del proveedor es obligatorio' });
  const nameKey = normalizeProviderNameKey(name);
  const folderKey = normalizeProviderFolderKey(name);
  const conflict = providerConflict(db, nameKey, folderKey, req.params.id);
  if (conflict) {
    return res.status(409).json({ error: `Ya existe un proveedor con ese nombre o carpeta: ${conflict.name}` });
  }
  const nameChanged = name !== existing.name;
  if (nameChanged && existsSync(getProviderFolder(name))) {
    return res.status(409).json({ error: 'La carpeta destino ya existe; no se sobrescribirá.' });
  }

  const {
    contact, phone, email, info, notes, commission_currency,
    route_days, commission_payment_days, payment_methods, work_methods,
    warranty_conditions, client_texts, order_template,
  } = req.body;
  let folderMoved = false;
  try {
    transaccion(db, () => {
      db.prepare(`UPDATE providers SET
        name = ?, name_key = ?, folder_key = ?, contact = COALESCE(?, contact),
        phone = COALESCE(?, phone), email = COALESCE(?, email),
        info = COALESCE(?, info), notes = COALESCE(?, notes),
        commission_currency = COALESCE(?, commission_currency),
        route_days = COALESCE(?, route_days),
        commission_payment_days = COALESCE(?, commission_payment_days),
        payment_methods = COALESCE(?, payment_methods),
        work_methods = COALESCE(?, work_methods),
        warranty_conditions = COALESCE(?, warranty_conditions),
        client_texts = COALESCE(?, client_texts),
        order_template = COALESCE(?, order_template),
        updated_at = datetime('now')
        WHERE id = ?`).run(
        name, nameKey, folderKey, contact ?? null, phone ?? null, email ?? null,
        info ?? null, notes ?? null, commission_currency ?? null,
        route_days ?? null, commission_payment_days ?? null, payment_methods ?? null,
        work_methods ?? null, warranty_conditions ?? null, client_texts ?? null, order_template ?? null,
        req.params.id
      );
      if (nameChanged) {
        renameProviderFolder(existing.name, name);
        folderMoved = true;
      }
    });
  } catch (err) {
    if (folderMoved) {
      try { renameProviderFolder(name, existing.name); } catch (_) {}
    }
    if (err.code === 'PROVIDER_FOLDER_EXISTS') {
      return res.status(409).json({ error: err.message });
    }
    console.error('[providers] no se pudo actualizar el proveedor:', err.message);
    return res.status(500).json({ error: 'No se pudo actualizar el proveedor: ' + err.message });
  }

  const updated = db.prepare(`SELECT id, name, contact, phone, email, commission_rate, info, notes,
    commission_currency, route_days, commission_payment_days, payment_methods,
    work_methods, warranty_conditions, client_texts, order_template, created_at, updated_at
    FROM providers WHERE id = ?`).get(req.params.id);
  res.json(updated);
});

router.delete('/:id', (req, res) => {
  const db = getDB();
  const existing = db.prepare('SELECT id, name FROM providers WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Proveedor no encontrado' });

  const productCount = db.prepare('SELECT COUNT(*) as c FROM products WHERE provider_id = ?').get(req.params.id);
  if (productCount.c > 0) {
    return res.status(400).json({ error: `No se puede eliminar: tiene ${productCount.c} producto(s) asociados. Archive o reasigne primero.` });
  }

  let pendingFolder = null;
  let dbDeleted = false;
  try {
    pendingFolder = moveProviderFolderToPending(existing.name);
    transaccion(db, () => {
      db.prepare('DELETE FROM warranty_rules WHERE provider_id = ?').run(req.params.id);
      db.prepare('DELETE FROM providers WHERE id = ?').run(req.params.id);
    });
    dbDeleted = true;
  } catch (err) {
    if (pendingFolder) {
      try { restoreProviderFolder(pendingFolder, existing.name); } catch (_) {}
    }
    console.error('[providers] no se pudo eliminar el proveedor:', err.message);
    return res.status(500).json({ error: 'No se pudo eliminar el proveedor: ' + err.message });
  }

  let folderCleanupError = null;
  if (pendingFolder) {
    try {
      rmSync(pendingFolder, { recursive: true, force: true });
    } catch (err) {
      folderCleanupError = err.message;
    }
  }
  res.json({
    message: 'Proveedor eliminado',
    deleted: true,
    db_deleted: dbDeleted,
    folder_cleanup_error: folderCleanupError,
  });
});

export default router;
