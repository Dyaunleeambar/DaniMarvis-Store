import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danimarvis-warranty-api-phase2-'));
process.env.DANIMARVIS_DB = path.join(tempDir, 'test.db');
process.env.DANIMARVIS_ENV_PATH = path.join(tempDir, '.env');

let server;
let closeDB = () => {};
try {
  const { getDB, initDB, closeDB: closeDatabase } = await import(pathToFileURL(path.join(process.cwd(), 'backend', 'db', 'database.js')));
  closeDB = closeDatabase;
  await initDB();
  const db = getDB();
  db.prepare("INSERT INTO providers (id, name, name_key, folder_key) VALUES ('provider-warranty', 'Proveedor Garantía', 'proveedor garantia', 'proveedor_garantia')").run();
  db.prepare("INSERT INTO warranty_rules (id, provider_id, keyword, warranty_text) VALUES ('rule-lavadora', 'provider-warranty', 'Lavadora', '1 mes')").run();
  db.prepare("INSERT INTO warranty_rules (id, provider_id, keyword, warranty_text) VALUES ('rule-aspiradora', 'provider-warranty', 'Aspiradora', '1 mes')").run();
  db.prepare("INSERT INTO products (id, name, price, provider_id, warranty) VALUES ('product-lavadora', 'Lavadora Automática 9KG', 350, 'provider-warranty', '1 mes')").run();
  db.prepare("INSERT INTO products (id, name, price, provider_id, warranty) VALUES ('product-soporte', 'Soporte de TV', 10, 'provider-warranty', '')").run();
  db.prepare(`
    INSERT INTO sales (id, product_id, provider_id, quantity, unit_price, total_amount, commission_amount, warranty_end)
    VALUES ('sale-warranty', 'product-lavadora', 'provider-warranty', 1, 350, 350, 0, '2026-12-31')
  `).run();

  const warrantyRouter = (await import(pathToFileURL(path.join(process.cwd(), 'backend', 'routes', 'warrantyRules.js')))).default;
  const app = express();
  app.use(express.json());
  app.use('/api/warranty-rules', warrantyRouter);
  app.use((error, req, res, next) => res.status(500).json({ error: error.message || String(error) }));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/warranty-rules`;
  const request = async (method, route, body) => {
    const response = await fetch(`${baseUrl}${route}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    return { status: response.status, data };
  };

  const preview = await request('POST', '/preview', {
    provider_id: 'provider-warranty',
    text: 'lavadoras- 2 meses\ncalderos- no tiene',
  });
  assert.equal(preview.status, 200);
  assert.equal(preview.data.rows.find(row => row.keyword_key === 'lavadora').status, 'changed');
  assert.equal(preview.data.rows.find(row => row.keyword_key === 'caldero').status, 'new');
  assert.equal(preview.data.rows.find(row => row.keyword_key === 'aspiradora').status, 'absent');
  assert.equal(db.prepare('SELECT warranty_text FROM warranty_rules WHERE id = ?').get('rule-lavadora').warranty_text, '1 mes');

  const withoutConfirm = await request('POST', '/apply', {
    provider_id: 'provider-warranty',
    upserts: [],
    delete_ids: [],
  });
  assert.equal(withoutConfirm.status, 400);

  const applied = await request('POST', '/apply', {
    provider_id: 'provider-warranty',
    confirmed: true,
    upserts: [
      { id: 'rule-lavadora', keyword: 'Lavadora', warranty_text: '2 meses' },
      { keyword: 'Caldero', warranty_text: 'No tiene' },
    ],
    delete_ids: ['rule-aspiradora'],
  });
  assert.equal(applied.status, 200);
  assert.equal(db.prepare('SELECT warranty_text FROM warranty_rules WHERE id = ?').get('rule-lavadora').warranty_text, '2 meses');
  assert.equal(db.prepare('SELECT warranty_text FROM warranty_rules WHERE provider_id = ? AND keyword = ?').get('provider-warranty', 'Caldero').warranty_text, 'No tiene');
  assert.equal(db.prepare('SELECT id FROM warranty_rules WHERE id = ?').get('rule-aspiradora'), undefined);

  const review = await request('GET', '/review?provider_id=provider-warranty');
  assert.equal(review.status, 200);
  assert.equal(review.data.products.find(product => product.id === 'product-lavadora').status, 'mismatch');
  assert.equal(review.data.products.find(product => product.id === 'product-soporte').status, 'no_rule');

  const reviewApply = await request('POST', '/review/apply', {
    provider_id: 'provider-warranty',
    product_ids: ['product-lavadora'],
    confirmed: true,
  });
  assert.equal(reviewApply.status, 200);
  assert.equal(db.prepare('SELECT warranty FROM products WHERE id = ?').get('product-lavadora').warranty, '2 meses');
  assert.equal(db.prepare('SELECT warranty_end FROM sales WHERE id = ?').get('sale-warranty').warranty_end, '2026-12-31');

  console.log('Garantías de proveedores fase 2: preview, apply y revisión de productos OK');
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  closeDB();
  fs.rmSync(tempDir, { recursive: true, force: true });
}
