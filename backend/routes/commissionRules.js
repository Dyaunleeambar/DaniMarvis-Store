import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { getDB } from '../db/database.js';
import { transaccion } from '../lib/transaccion.js';
import {
  buildCommissionPreview,
  canonicalRuleKey,
  matchCommissionRule,
} from '../lib/providerCommissionParser.js';

const router = Router();

router.get('/', (req, res) => {
  const db = getDB();
  const { provider_id } = req.query;
  let sql = `SELECT cr.*, p.name as provider_name
    FROM commission_rules cr
    LEFT JOIN providers p ON p.id = cr.provider_id`;
  const params = [];
  if (provider_id) {
    sql += ' WHERE cr.provider_id = ?';
    params.push(provider_id);
  }
  sql += ' ORDER BY p.name, cr.keyword';
  res.json(db.prepare(sql).all(...params));
});

router.post('/', (req, res) => {
  const db = getDB();
  const { provider_id, keyword, commission_value, commission_currency } = req.body;
  const value = Number(commission_value);
  if (!provider_id || !keyword || !Number.isFinite(value) || value < 0) {
    return res.status(400).json({ error: 'Proveedor, artículo y comisión válida son obligatorios' });
  }
  const id = uuid();
  db.prepare(`
    INSERT INTO commission_rules (id, provider_id, keyword, commission_value, commission_currency)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, provider_id, String(keyword).trim(), value, String(commission_currency || 'USD').toUpperCase());
  const created = db.prepare(`
    SELECT cr.*, p.name as provider_name
    FROM commission_rules cr
    LEFT JOIN providers p ON p.id = cr.provider_id
    WHERE cr.id = ?
  `).get(id);
  res.status(201).json(created);
});

router.post('/preview', (req, res) => {
  const db = getDB();
  const { provider_id, text } = req.body;
  if (!provider_id || typeof text !== 'string') {
    return res.status(400).json({ error: 'Proveedor y texto de comisiones son obligatorios' });
  }
  const provider = db.prepare('SELECT id FROM providers WHERE id = ?').get(provider_id);
  if (!provider) return res.status(404).json({ error: 'Proveedor no encontrado' });
  const rules = db.prepare(`
    SELECT id, keyword, commission_value, commission_currency
    FROM commission_rules
    WHERE provider_id = ?
  `).all(provider_id);
  res.json(buildCommissionPreview(text, rules));
});

router.post('/apply', (req, res) => {
  const db = getDB();
  const { provider_id, upserts, delete_ids, confirmed } = req.body;
  if (confirmed !== true) {
    return res.status(400).json({ error: 'Confirmá la revisión antes de guardar o borrar reglas.' });
  }
  if (!provider_id || !Array.isArray(upserts) || !Array.isArray(delete_ids)) {
    return res.status(400).json({ error: 'Proveedor, cambios y eliminaciones son obligatorios' });
  }
  const provider = db.prepare('SELECT id FROM providers WHERE id = ?').get(provider_id);
  if (!provider) return res.status(404).json({ error: 'Proveedor no encontrado' });

  const existing = db.prepare(`
    SELECT id, keyword, commission_value, commission_currency
    FROM commission_rules
    WHERE provider_id = ?
  `).all(provider_id);
  const byId = new Map(existing.map(rule => [rule.id, rule]));
  const byKey = new Map(existing.map(rule => [canonicalRuleKey(rule.keyword), rule]));
  const keysInBatch = new Set();
  const normalizedUpserts = [];
  for (const row of upserts) {
    const keyword = String(row?.keyword || '').trim();
    const value = Number(row?.commission_value);
    const currency = String(row?.commission_currency || 'USD').toUpperCase();
    if (!keyword || !Number.isFinite(value) || value < 0) {
      return res.status(400).json({ error: 'Hay una regla sin artículo o comisión válida.' });
    }
    const key = canonicalRuleKey(keyword);
    if (!key) return res.status(400).json({ error: 'Hay una regla con artículo vacío.' });
    if (keysInBatch.has(key)) {
      return res.status(400).json({ error: `La regla "${keyword}" aparece más de una vez.` });
    }
    keysInBatch.add(key);
    const id = typeof row.id === 'string' && row.id ? row.id : null;
    if (id && !byId.has(id)) {
      return res.status(400).json({ error: 'Una regla a actualizar no pertenece al proveedor.' });
    }
    normalizedUpserts.push({ id, keyword, key, commission_value: value, commission_currency: currency });
  }

  const normalizedDeletes = [...new Set(delete_ids.filter(id => typeof id === 'string' && id))];
  for (const id of normalizedDeletes) {
    if (!byId.has(id)) {
      return res.status(400).json({ error: 'Una regla a eliminar no pertenece al proveedor.' });
    }
  }

  let saved = 0;
  let deleted = 0;
  try {
    transaccion(db, () => {
      for (const row of normalizedUpserts) {
        const existingByKey = byKey.get(row.key);
        const targetId = row.id || existingByKey?.id;
        if (targetId) {
          db.prepare(`
            UPDATE commission_rules
            SET keyword = ?, commission_value = ?, commission_currency = ?
            WHERE id = ? AND provider_id = ?
          `).run(row.keyword, row.commission_value, row.commission_currency, targetId, provider_id);
          saved++;
        } else {
          db.prepare(`
            INSERT INTO commission_rules (id, provider_id, keyword, commission_value, commission_currency)
            VALUES (?, ?, ?, ?, ?)
          `).run(uuid(), provider_id, row.keyword, row.commission_value, row.commission_currency);
          saved++;
        }
      }
      for (const id of normalizedDeletes) {
        const result = db.prepare('DELETE FROM commission_rules WHERE id = ? AND provider_id = ?')
          .run(id, provider_id);
        deleted += result;
      }
    });
  } catch (err) {
    console.error('[commission-rules] no se pudo aplicar la revisión:', err.message);
    return res.status(500).json({ error: 'No se pudo guardar la revisión: ' + err.message });
  }
  res.json({ saved, deleted });
});

router.post('/match', (req, res) => {
  const db = getDB();
  const { provider_id, product_name } = req.body;
  if (!provider_id || !product_name) {
    return res.status(400).json({ error: 'Proveedor y nombre del producto son obligatorios' });
  }
  const rules = db.prepare(`
    SELECT keyword, commission_value, commission_currency
    FROM commission_rules
    WHERE provider_id = ?
  `).all(provider_id);
  const match = matchCommissionRule(product_name, rules);
  res.json({
    commission_value: match.commission_value,
    commission_currency: match.commission_currency,
    matched: match.matched,
    ambiguous: match.ambiguous,
    reason: match.reason,
  });
});

router.get('/review', (req, res) => {
  const db = getDB();
  const { provider_id } = req.query;
  if (!provider_id) return res.status(400).json({ error: 'Proveedor obligatorio' });
  const provider = db.prepare('SELECT id FROM providers WHERE id = ?').get(provider_id);
  if (!provider) return res.status(404).json({ error: 'Proveedor no encontrado' });

  const rules = db.prepare(`
    SELECT keyword, commission_value, commission_currency
    FROM commission_rules
    WHERE provider_id = ?
  `).all(provider_id);
  const products = db.prepare(`
    SELECT id, name, commission_value, commission_currency
    FROM products
    WHERE provider_id = ?
  `).all(provider_id);
  const review = products.map(product => {
    const match = matchCommissionRule(product.name, rules);
    if (match.ambiguous) {
      return {
        id: product.id,
        name: product.name,
        current_value: product.commission_value || 0,
        current_currency: product.commission_currency || 'USD',
        suggested_value: null,
        suggested_currency: null,
        status: 'ambiguous',
      };
    }
    if (!match.matched) {
      return {
        id: product.id,
        name: product.name,
        current_value: product.commission_value || 0,
        current_currency: product.commission_currency || 'USD',
        suggested_value: null,
        suggested_currency: null,
        status: 'no_rule',
      };
    }
    const unchanged = Number(product.commission_value) === match.commission_value
      && String(product.commission_currency || 'USD').toUpperCase() === match.commission_currency;
    return {
      id: product.id,
      name: product.name,
      current_value: product.commission_value || 0,
      current_currency: product.commission_currency || 'USD',
      suggested_value: match.commission_value,
      suggested_currency: match.commission_currency,
      status: unchanged ? 'unchanged' : 'mismatch',
    };
  });
  res.json({ products: review });
});

router.post('/review/apply', (req, res) => {
  const db = getDB();
  const { provider_id, product_ids, confirmed } = req.body;
  if (confirmed !== true) {
    return res.status(400).json({ error: 'Confirmá la revisión antes de cambiar productos.' });
  }
  if (!provider_id || !Array.isArray(product_ids)) {
    return res.status(400).json({ error: 'Proveedor y productos son obligatorios' });
  }
  const provider = db.prepare('SELECT id FROM providers WHERE id = ?').get(provider_id);
  if (!provider) return res.status(404).json({ error: 'Proveedor no encontrado' });

  const rules = db.prepare(`
    SELECT keyword, commission_value, commission_currency
    FROM commission_rules
    WHERE provider_id = ?
  `).all(provider_id);
  const ids = [...new Set(product_ids.filter(id => typeof id === 'string' && id))];
  let updated = 0;
  let skipped = 0;
  try {
    transaccion(db, () => {
      for (const id of ids) {
        const product = db.prepare('SELECT id, name FROM products WHERE id = ? AND provider_id = ?')
          .get(id, provider_id);
        if (!product) {
          skipped++;
          continue;
        }
        const match = matchCommissionRule(product.name, rules);
        if (!match.matched || match.ambiguous) {
          skipped++;
          continue;
        }
        db.prepare(`
          UPDATE products
          SET commission_value = ?, commission_currency = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(match.commission_value, match.commission_currency, id);
        updated++;
      }
    });
  } catch (err) {
    console.error('[commission-rules] no se pudo aplicar la revisión de productos:', err.message);
    return res.status(500).json({ error: 'No se pudo actualizar los productos: ' + err.message });
  }
  res.json({ updated, skipped });
});

router.delete('/:id', (req, res) => {
  const db = getDB();
  db.prepare('DELETE FROM commission_rules WHERE id = ?').run(req.params.id);
  res.json({ message: 'Regla eliminada' });
});

router.delete('/provider/:provider_id', (req, res) => {
  const db = getDB();
  db.prepare('DELETE FROM commission_rules WHERE provider_id = ?').run(req.params.provider_id);
  res.json({ message: 'Reglas del proveedor eliminadas' });
});

export default router;
