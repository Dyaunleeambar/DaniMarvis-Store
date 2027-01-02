import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danimarvis-commission-api-phase3-'));
process.env.DANIMARVIS_DB = path.join(tempDir, 'test.db');
process.env.DANIMARVIS_ENV_PATH = path.join(tempDir, '.env');

let server;
let closeDB = () => {};
try {
  const { getDB, initDB, closeDB: closeDatabase } = await import(pathToFileURL(path.join(process.cwd(), 'backend', 'db', 'database.js')));
  closeDB = closeDatabase;
  await initDB();
  const db = getDB();
  db.prepare("INSERT INTO providers (id, name, name_key, folder_key) VALUES ('provider-commission', 'Proveedor Comisión', 'proveedor comision', 'proveedor_comision')").run();
  db.prepare(`
    INSERT INTO commission_rules (id, provider_id, keyword, commission_value, commission_currency)
    VALUES ('rule-licuadora', 'provider-commission', 'Licuadora', 3, 'USD')
  `).run();
  db.prepare(`
    INSERT INTO commission_rules (id, provider_id, keyword, commission_value, commission_currency)
    VALUES ('rule-soporte-tv', 'provider-commission', 'Soporte de TV', 3, 'USD')
  `).run();
  db.prepare(`
    INSERT INTO commission_rules (id, provider_id, keyword, commission_value, commission_currency)
    VALUES ('rule-tv32', 'provider-commission', 'TV 32', 7, 'USD')
  `).run();
  db.prepare(`
    INSERT INTO products (id, name, price, provider_id, commission_value, commission_currency)
    VALUES ('product-licuadora', 'Licuadora', 50, 'provider-commission', 3, 'USD')
  `).run();
  db.prepare(`
    INSERT INTO products (id, name, price, provider_id, commission_value, commission_currency)
    VALUES ('product-tv32', 'TV 32', 300, 'provider-commission', 3, 'USD')
  `).run();
  db.prepare(`
    INSERT INTO products (id, name, price, provider_id, commission_value, commission_currency)
    VALUES ('product-soporte', 'Soporte de TV', 10, 'provider-commission', 3, 'USD')
  `).run();
  db.prepare(`
    INSERT INTO sales (
      id, product_id, provider_id, quantity, unit_price, total_amount,
      commission_amount, commission_currency
    ) VALUES ('sale-commission', 'product-tv32', 'provider-commission', 1, 300, 300, 3, 'USD')
  `).run();

  const commissionRouter = (await import(pathToFileURL(path.join(process.cwd(), 'backend', 'routes', 'commissionRules.js')))).default;
  const app = express();
  app.use(express.json());
  app.use('/api/commission-rules', commissionRouter);
  app.use((error, req, res, next) => res.status(500).json({ error: error.message || String(error) }));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/commission-rules`;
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
    provider_id: 'provider-commission',
    text: `👉3 usd
licuadora que valga menos de 50 usd
👉5 usd
licuadora que valga a partir de 50 usd
cajitas de TV`,
  });
  assert.equal(preview.status, 200);
  assert.equal(preview.data.rows.find(row => row.keyword_key === 'licuadora').status, 'choice_required');
  assert.equal(preview.data.rows.find(row => row.keyword_key === 'cajita tv').status, 'new');
  assert.equal(preview.data.rows.find(row => row.keyword_key === 'soporte tv').status, 'absent');
  assert.equal(db.prepare('SELECT commission_value FROM commission_rules WHERE id = ?').get('rule-licuadora').commission_value, 3);

  const withoutConfirm = await request('POST', '/apply', {
    provider_id: 'provider-commission',
    upserts: [],
    delete_ids: [],
  });
  assert.equal(withoutConfirm.status, 400);

  const applied = await request('POST', '/apply', {
    provider_id: 'provider-commission',
    confirmed: true,
    upserts: [
      { keyword: 'Licuadora', commission_value: 5, commission_currency: 'USD' },
      { keyword: 'Cajita de TV', commission_value: 5, commission_currency: 'USD' },
    ],
    delete_ids: ['rule-soporte-tv'],
  });
  assert.equal(applied.status, 200);
  assert.equal(db.prepare('SELECT commission_value FROM commission_rules WHERE provider_id = ? AND keyword = ?').get('provider-commission', 'Licuadora').commission_value, 5);
  assert.equal(db.prepare('SELECT commission_value FROM commission_rules WHERE provider_id = ? AND keyword = ?').get('provider-commission', 'Cajita de TV').commission_value, 5);
  assert.equal(db.prepare('SELECT id FROM commission_rules WHERE id = ?').get('rule-soporte-tv'), undefined);

  const review = await request('GET', '/review?provider_id=provider-commission');
  assert.equal(review.status, 200);
  assert.equal(review.data.products.find(product => product.id === 'product-tv32').status, 'mismatch');
  assert.equal(review.data.products.find(product => product.id === 'product-licuadora').status, 'mismatch');
  assert.equal(review.data.products.find(product => product.id === 'product-soporte').status, 'no_rule');

  const reviewApply = await request('POST', '/review/apply', {
    provider_id: 'provider-commission',
    product_ids: ['product-tv32'],
    confirmed: true,
  });
  assert.equal(reviewApply.status, 200);
  assert.equal(db.prepare('SELECT commission_value FROM products WHERE id = ?').get('product-tv32').commission_value, 7);
  assert.equal(db.prepare('SELECT commission_amount FROM sales WHERE id = ?').get('sale-commission').commission_amount, 3);

  console.log('Comisiones de proveedores fase 3: preview, apply y revisión de productos OK');
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  closeDB();
  fs.rmSync(tempDir, { recursive: true, force: true });
}
