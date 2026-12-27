import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { getDB } from '../db/database.js';
import { transaccion } from '../lib/transaccion.js';
import {
  buildWarrantyPreview,
  canonicalRuleKey,
  matchProviderRule,
  warrantyTextsEqual,
} from '../lib/providerRuleParser.js';

const router = Router();

router.get('/', (req, res) => {
  const db = getDB();
  const { provider_id } = req.query;
  let sql = `SELECT wr.*, p.name as provider_name
    FROM warranty_rules wr
    LEFT JOIN providers p ON p.id = wr.provider_id`;
  const params = [];
  if (provider_id) {
    sql += ' WHERE wr.provider_id = ?';
    params.push(provider_id);
  }
  sql += ' ORDER BY p.name, wr.keyword';
  res.json(db.prepare(sql).all(...params));
});

router.post('/', (req, res) => {
  const db = getDB();
  const { provider_id, keyword, warranty_text } = req.body;
  if (!provider_id || !keyword || !warranty_text) {
    return res.status(400).json({ error: 'Proveedor, palabra clave y garantía son obligatorios' });
  }
  const id = uuid();
  db.prepare('INSERT INTO warranty_rules (id, provider_id, keyword, warranty_text) VALUES (?, ?, ?, ?)')
    .run(id, provider_id, keyword.trim(), warranty_text.trim());
  const created = db.prepare('SELECT wr.*, p.name as provider_name FROM warranty_rules wr LEFT JOIN providers p ON p.id = wr.provider_id WHERE wr.id = ?').get(id);
  res.status(201).json(created);
});

router.post('/bulk', (req, res) => {
  const db = getDB();
  const { provider_id, rules } = req.body;
  if (!provider_id || !Array.isArray(rules) || rules.length === 0) {
    return res.status(400).json({ error: 'Proveedor y al menos una regla son obligatorios' });
  }
  let created = 0;
  let skipped = 0;
  for (const rule of rules) {
    const keyword = (rule.keyword || '').trim();
    const warranty_text = (rule.warranty_text || '').trim();
    if (!keyword || !warranty_text) { skipped++; continue; }
    const existing = db.prepare('SELECT id FROM warranty_rules WHERE provider_id = ? AND keyword = ?').get(provider_id, keyword);
    if (existing) {
      db.prepare('UPDATE warranty_rules SET warranty_text = ? WHERE id = ?').run(warranty_text, existing.id);
    } else {
      db.prepare('INSERT INTO warranty_rules (id, provider_id, keyword, warranty_text) VALUES (?, ?, ?, ?)')
        .run(uuid(), provider_id, keyword, warranty_text);
    }
    created++;
  }
  res.json({ created, skipped });
});

router.post('/preview', (req, res) => {
  const db = getDB();
  const { provider_id, text } = req.body;
  if (!provider_id || typeof text !== 'string') {
    return res.status(400).json({ error: 'Proveedor y texto de garantías son obligatorios' });
  }
  const provider = db.prepare('SELECT id FROM providers WHERE id = ?').get(provider_id);
  if (!provider) return res.status(404).json({ error: 'Proveedor no encontrado' });
  const rules = db.prepare('SELECT id, keyword, warranty_text FROM warranty_rules WHERE provider_id = ?')
    .all(provider_id);
  res.json(buildWarrantyPreview(text, rules));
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

  const existing = db.prepare('SELECT id, keyword, warranty_text FROM warranty_rules WHERE provider_id = ?')
    .all(provider_id);
  const byId = new Map(existing.map(rule => [rule.id, rule]));
  const byKey = new Map(existing.map(rule => [canonicalRuleKey(rule.keyword), rule]));
  const keysInBatch = new Set();
  const normalizedUpserts = [];
  for (const row of upserts) {
    const keyword = String(row?.keyword || '').trim();
    const warranty_text = String(row?.warranty_text || '').trim();
    if (!keyword || !warranty_text) {
      return res.status(400).json({ error: 'Hay una regla sin artículo o garantía.' });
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
    normalizedUpserts.push({ id, keyword, warranty_text, key });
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
            UPDATE warranty_rules
            SET keyword = ?, warranty_text = ?
            WHERE id = ? AND provider_id = ?
          `).run(row.keyword, row.warranty_text, targetId, provider_id);
          saved++;
        } else {
          db.prepare('INSERT INTO warranty_rules (id, provider_id, keyword, warranty_text) VALUES (?, ?, ?, ?)')
            .run(uuid(), provider_id, row.keyword, row.warranty_text);
          saved++;
        }
      }
      for (const id of normalizedDeletes) {
        const result = db.prepare('DELETE FROM warranty_rules WHERE id = ? AND provider_id = ?')
          .run(id, provider_id);
        deleted += result;
      }
    });
  } catch (err) {
    console.error('[warranty-rules] no se pudo aplicar la revisión:', err.message);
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
  const rules = db.prepare('SELECT keyword, warranty_text FROM warranty_rules WHERE provider_id = ?').all(provider_id);
  const match = matchProviderRule(product_name, rules);
  res.json({
    warranty: match.warranty_text,
    matched: match.matched,
    ambiguous: match.ambiguous,
    reason: match.reason,
    candidates: match.candidates || [],
  });
});

router.get('/review', (req, res) => {
  const db = getDB();
  const { provider_id } = req.query;
  if (!provider_id) return res.status(400).json({ error: 'Proveedor obligatorio' });
  const provider = db.prepare('SELECT id FROM providers WHERE id = ?').get(provider_id);
  if (!provider) return res.status(404).json({ error: 'Proveedor no encontrado' });

  const rules = db.prepare('SELECT keyword, warranty_text FROM warranty_rules WHERE provider_id = ?')
    .all(provider_id);
  const products = db.prepare('SELECT id, name, warranty FROM products WHERE provider_id = ?')
    .all(provider_id);
  const review = products.map(product => {
    const match = matchProviderRule(product.name, rules);
    if (match.ambiguous) {
      return { id: product.id, name: product.name, current_warranty: product.warranty || '', suggested_warranty: null, status: 'ambiguous' };
    }
    if (!match.matched) {
      return { id: product.id, name: product.name, current_warranty: product.warranty || '', suggested_warranty: null, status: 'no_rule' };
    }
    const unchanged = warrantyTextsEqual(product.warranty || '', match.warranty_text);
    return {
      id: product.id,
      name: product.name,
      current_warranty: product.warranty || '',
      suggested_warranty: match.warranty_text,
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

  const rules = db.prepare('SELECT keyword, warranty_text FROM warranty_rules WHERE provider_id = ?')
    .all(provider_id);
  const ids = [...new Set(product_ids.filter(id => typeof id === 'string' && id))];
  let updated = 0;
  let skipped = 0;
  try {
    transaccion(db, () => {
      for (const id of ids) {
        const product = db.prepare('SELECT id, name, warranty FROM products WHERE id = ? AND provider_id = ?')
          .get(id, provider_id);
        if (!product) {
          skipped++;
          continue;
        }
        const match = matchProviderRule(product.name, rules);
        if (!match.matched || match.ambiguous) {
          skipped++;
          continue;
        }
        db.prepare("UPDATE products SET warranty = ?, updated_at = datetime('now') WHERE id = ?")
          .run(match.warranty_text, id);
        updated++;
      }
    });
  } catch (err) {
    console.error('[warranty-rules] no se pudo aplicar la revisión de productos:', err.message);
    return res.status(500).json({ error: 'No se pudo actualizar los productos: ' + err.message });
  }
  res.json({ updated, skipped });
});

router.delete('/:id', (req, res) => {
  const db = getDB();
  db.prepare('DELETE FROM warranty_rules WHERE id = ?').run(req.params.id);
  res.json({ message: 'Regla eliminada' });
});

router.delete('/provider/:provider_id', (req, res) => {
  const db = getDB();
  db.prepare('DELETE FROM warranty_rules WHERE provider_id = ?').run(req.params.provider_id);
  res.json({ message: 'Reglas del proveedor eliminadas' });
});

export default router;
