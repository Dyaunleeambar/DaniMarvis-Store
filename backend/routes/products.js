import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { getDB, transaccion } from '../db/database.js';

const router = Router();
const AVAILABILITY_STATUSES = new Set(['available', 'unavailable', 'unknown']);

function normalizeProduct(p) {
  if (!p) return null;
  try { p.images = JSON.parse(p.images || '[]'); } catch { p.images = []; }
  if (!p.images.length && p.image_url) {
    p.images = [p.image_url];
  }
  return p;
}

function imagesJson(images) {
  return JSON.stringify(Array.isArray(images) ? images.filter(Boolean) : []);
}

function catalogVisibility(value, fallback = 0) {
  if (value === undefined) return fallback;
  return value === true || value === 1 || value === '1' ? 1 : 0;
}

router.get('/', (req, res) => {
  const db = getDB();
  const { category, catalog_visible, availability_status, provider_id, q } = req.query;
  let sql = `SELECT p.*, pr.name as provider_name, pr.commission_rate as provider_commission_rate, pr.commission_currency as provider_commission_currency
             FROM products p
             LEFT JOIN providers pr ON pr.id = p.provider_id`;
  const conditions = [];
  const params = [];

  if (category) { conditions.push('p.category = ?'); params.push(category); }
  if (catalog_visible !== undefined && catalog_visible !== '') { conditions.push('p.catalog_visible = ?'); params.push(parseInt(catalog_visible)); }
  if (availability_status) {
    if (!AVAILABILITY_STATUSES.has(availability_status)) return res.status(400).json({ error: 'Disponibilidad inválida' });
    conditions.push('p.availability_status = ?');
    params.push(availability_status);
  }
  if (provider_id) { conditions.push('p.provider_id = ?'); params.push(provider_id); }
  if (q) { conditions.push('(p.name LIKE ? OR p.description LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }

  if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
  sql += ' ORDER BY p.created_at DESC';

  const products = db.prepare(sql).all(...params).map(normalizeProduct);
  res.json(products);
});

router.get('/:id', (req, res) => {
  const db = getDB();
  const product = db.prepare(`SELECT p.*, pr.name as provider_name, pr.commission_rate as provider_commission_rate, pr.commission_currency as provider_commission_currency
    FROM products p LEFT JOIN providers pr ON pr.id = p.provider_id
    WHERE p.id = ?`).get(req.params.id);
  if (!product) return res.status(404).json({ error: 'Producto no encontrado' });
  res.json(normalizeProduct(product));
});

router.post('/bulk/catalog-visibility', (req, res) => {
  const { ids, visible } = req.body || {};
  if (!Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some(id => typeof id !== 'string' || !id.trim())) {
    return res.status(400).json({ error: 'Seleccioná entre 1 y 500 productos válidos' });
  }
  if (visible !== true && visible !== false) {
    return res.status(400).json({ error: 'Indicá si los productos deben mostrarse u ocultarse en el catálogo' });
  }

  const productIds = [...new Set(ids)];
  const db = getDB();
  if (visible) {
    const unavailable = db.prepare(`SELECT id FROM products WHERE availability_status = 'unavailable' AND id IN (${productIds.map(() => '?').join(',')})`)
      .all(...productIds);
    if (unavailable.length) {
      return res.status(409).json({ error: 'Los productos agotados deben marcarse como disponibles antes de mostrarlos en el catálogo' });
    }
  }
  let updated = 0;
  try {
    transaccion(db, () => {
      const update = db.prepare("UPDATE products SET catalog_visible = ?, updated_at = datetime('now') WHERE id = ?");
      for (const id of productIds) {
        const exists = db.prepare('SELECT id FROM products WHERE id = ?').get(id);
        if (!exists) throw new Error('Un producto seleccionado ya no existe');
        updated += update.run(visible ? 1 : 0, id);
      }
    });
  } catch (err) {
    return res.status(err.message.includes('ya no existe') ? 404 : 500)
      .json({ error: `No se pudo actualizar la visibilidad del catálogo: ${err.message}` });
  }
  res.json({ updated, catalog_visible: visible ? 1 : 0 });
});

router.post('/bulk/availability', (req, res) => {
  const { ids, availability_status } = req.body || {};
  if (!Array.isArray(ids) || !ids.length || ids.length > 5000 || ids.some(id => typeof id !== 'string' || !id.trim())) {
    return res.status(400).json({ error: 'Seleccioná entre 1 y 5000 productos válidos' });
  }
  if (!AVAILABILITY_STATUSES.has(availability_status)) {
    return res.status(400).json({ error: 'Disponibilidad inválida' });
  }

  const productIds = [...new Set(ids)];
  const db = getDB();
  const existingIds = new Set(
    db.prepare(`SELECT id FROM products WHERE id IN (${productIds.map(() => '?').join(',')})`)
      .all(...productIds)
      .map(product => product.id),
  );
  if (existingIds.size !== productIds.length) {
    return res.status(404).json({ error: 'Uno o más productos ya no existen; recarga la lista e inténtalo de nuevo' });
  }

  let updated = 0;
  try {
    transaccion(db, () => {
      for (const id of productIds) {
        updated += db.prepare(`
          UPDATE products
          SET availability_status = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(availability_status, id);
      }
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.error('[Products] Error al actualizar disponibilidad en lote:', err);
    return res.status(500).json({ error: `No se pudo actualizar la disponibilidad: ${detail}` });
  }
  res.json({ updated, availability_status });
});

router.post('/catalog-selection', (req, res) => {
  const { ids } = req.body || {};
  if (!Array.isArray(ids) || ids.length > 5000 || ids.some(id => typeof id !== 'string' || !id.trim())) {
    return res.status(400).json({ error: 'La selección debe contener hasta 5000 identificadores válidos' });
  }

  const productIds = [...new Set(ids)];
  const db = getDB();
  const activeIds = new Set(
    db.prepare("SELECT id FROM products WHERE status = 'active'").all().map(product => product.id),
  );
  if (productIds.some(id => !activeIds.has(id))) {
    return res.status(400).json({ error: 'La selección contiene productos inexistentes o inactivos; recarga el catálogo e inténtalo de nuevo' });
  }
  const unavailable = db.prepare(`SELECT id FROM products WHERE availability_status = 'unavailable' AND id IN (${productIds.map(() => '?').join(',')})`)
    .all(...productIds);
  if (unavailable.length) {
    return res.status(409).json({ error: 'Los productos agotados deben marcarse como disponibles antes de incluirlos en el catálogo' });
  }

  let updated = 0;
  try {
    transaccion(db, () => {
      updated += db.prepare(`
        UPDATE products
        SET catalog_visible = 0, updated_at = datetime('now')
        WHERE status = 'active' AND COALESCE(catalog_visible, 0) != 0
      `).run();
      for (const id of productIds) {
        updated += db.prepare(`
          UPDATE products
          SET catalog_visible = 1, updated_at = datetime('now')
          WHERE id = ? AND COALESCE(catalog_visible, 0) != 1
        `).run(id);
      }
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.error('[Products] Error al guardar selección del catálogo:', err);
    return res.status(500).json({ error: `No se pudo guardar la selección del catálogo: ${detail}` });
  }
  res.json({ selected: productIds.length, updated });
});

router.post('/', (req, res) => {
  const db = getDB();
  const { name, description, category, price, commission_type, commission_value, commission_currency, warranty, provider_id, images, image_url, reference_image, advertising_image, publish_text, stock, status, catalog_visible, availability_status } = req.body;

  if (!name || price === undefined) {
    return res.status(400).json({ error: 'Nombre y precio son obligatorios' });
  }
  if (availability_status !== undefined && !AVAILABILITY_STATUSES.has(availability_status)) {
    return res.status(400).json({ error: 'Disponibilidad inválida' });
  }

  const id = uuid();
  const product = {
    id, name, description: description || '', category: category || '',
    price, commission_type: commission_type || 'fixed',
    commission_value: parseFloat(commission_value) || 0, commission_currency: commission_currency || 'USD',
    warranty: warranty || '',
    provider_id: provider_id || null, images: imagesJson(images), image_url: image_url || '',
    reference_image: reference_image || '',
    advertising_image: advertising_image || '',
    publish_text: publish_text || '', stock: stock || 0, status: status || 'active',
    availability_status: availability_status || 'unknown',
  };
  product.catalog_visible = product.availability_status === 'unavailable' ? 0 : catalogVisibility(catalog_visible);

  db.prepare(`INSERT INTO products (id, name, description, category, price,
    commission_type, commission_value, commission_currency, warranty, provider_id, images, image_url, reference_image, advertising_image, publish_text, stock, status, catalog_visible, availability_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    product.id, product.name, product.description, product.category,
    product.price, product.commission_type, product.commission_value, product.commission_currency,
    product.warranty, product.provider_id, product.images, product.image_url, product.reference_image, product.advertising_image,
    product.publish_text, product.stock, product.status, product.catalog_visible, product.availability_status
  );

  res.status(201).json(normalizeProduct(product));
});

router.put('/:id', (req, res) => {
  const db = getDB();
  const existing = db.prepare('SELECT id, reference_image, advertising_image, catalog_visible, availability_status FROM products WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Producto no encontrado' });

  const { name, description, category, price, commission_type, commission_value, commission_currency, warranty, provider_id, images, image_url, reference_image, advertising_image, publish_text, stock, status, catalog_visible, availability_status } = req.body;

  if (!name || price === undefined || price === '') {
    return res.status(400).json({ error: 'Nombre y precio son obligatorios' });
  }
  if (availability_status !== undefined && !AVAILABILITY_STATUSES.has(availability_status)) {
    return res.status(400).json({ error: 'Disponibilidad inválida' });
  }

  const nextAvailability = availability_status !== undefined ? availability_status : existing.availability_status || 'unknown';
  const nextCatalogVisible = nextAvailability === 'unavailable'
    ? 0
    : catalogVisibility(catalog_visible, Number(existing.catalog_visible));

  db.prepare(`UPDATE products SET
    name = ?, description = ?, category = ?, price = ?,
    commission_type = ?, commission_value = ?, commission_currency = ?, warranty = ?,
    provider_id = ?, images = ?, image_url = ?, reference_image = ?, advertising_image = ?, publish_text = ?, stock = ?, status = ?,
    catalog_visible = ?, availability_status = ?, updated_at = datetime('now')
    WHERE id = ?`).run(
    name,
    description || '',
    category || '',
    parseFloat(price),
    commission_type || 'fixed',
    parseFloat(commission_value) || 0,
    commission_currency || 'USD',
    warranty || '',
    provider_id || null,
    imagesJson(images),
    image_url || '',
    reference_image !== undefined ? String(reference_image || '') : existing.reference_image || '',
    advertising_image !== undefined ? String(advertising_image || '') : existing.advertising_image || '',
    publish_text || '',
    parseInt(stock, 10) || 0,
    status || 'active',
    nextCatalogVisible,
    nextAvailability,
    req.params.id
  );

  const updated = db.prepare(`SELECT p.*, pr.name as provider_name, pr.commission_rate as provider_commission_rate, pr.commission_currency as provider_commission_currency
    FROM products p LEFT JOIN providers pr ON pr.id = p.provider_id
    WHERE p.id = ?`).get(req.params.id);
  res.json(normalizeProduct(updated));
});

router.patch('/:id/visibility', (req, res) => {
  const db = getDB();
  const existing = db.prepare('SELECT id, catalog_visible, availability_status FROM products WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Producto no encontrado' });

  const newValue = existing.catalog_visible ? 0 : 1;
  if (newValue && existing.availability_status === 'unavailable') {
    return res.status(409).json({ error: 'Marca el producto como disponible antes de mostrarlo en el catálogo' });
  }
  db.prepare("UPDATE products SET catalog_visible = ?, updated_at = datetime('now') WHERE id = ?").run(newValue, req.params.id);
  res.json({ id: req.params.id, catalog_visible: newValue });
});

router.delete('/:id', (req, res) => {
  const db = getDB();
  const existing = db.prepare('SELECT id FROM products WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Producto no encontrado' });

  const hasSales = db.prepare('SELECT COUNT(*) as c FROM sales WHERE product_id = ?').get(req.params.id);
  if (hasSales.c > 0) {
    db.prepare('UPDATE products SET catalog_visible = 0, updated_at = datetime(\'now\') WHERE id = ?').run(req.params.id);
    return res.json({ message: 'Producto archivado (tiene ventas asociadas)' });
  }

  db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
  res.json({ message: 'Producto eliminado' });
});

export default router;