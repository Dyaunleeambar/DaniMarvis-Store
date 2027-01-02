import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import initSqlJs from 'sql.js';
import { pathToFileURL } from 'node:url';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danimarvis-publication-products-'));
const dbPath = path.join(tempDir, 'test.db');
process.env.DANIMARVIS_DB = dbPath;
process.env.DANIMARVIS_ENV_PATH = path.join(tempDir, '.env');

let server;
let closeDB = () => {};

try {
  const SQL = await initSqlJs();
  const legacyDb = new SQL.Database();
  legacyDb.exec(`
    CREATE TABLE publications (
      id TEXT PRIMARY KEY, product_id TEXT, product_name TEXT DEFAULT '',
      publish_text TEXT DEFAULT '', images TEXT DEFAULT '[]',
      created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
    );
    INSERT INTO publications (id, product_id, product_name, publish_text)
    VALUES ('legacy-publication', 'legacy-product', 'Producto antiguo', 'Texto antiguo');
  `);
  fs.writeFileSync(dbPath, Buffer.from(legacyDb.export()));
  legacyDb.close();

  const { initDB, getDB, closeDB: closeDatabase } = await import(pathToFileURL(path.join(process.cwd(), 'backend', 'db', 'database.js')));
  closeDB = closeDatabase;
  await initDB();
  const db = getDB();
  assert.equal(
    db.prepare('SELECT product_ids FROM publications WHERE id = ?').get('legacy-publication').product_ids,
    '["legacy-product"]',
    'la migración debe conservar los vínculos antiguos de producto'
  );

  db.prepare('INSERT INTO providers (id, name) VALUES (?, ?)').run('provider-a', 'MipymeGabriel y Erika');
  db.prepare('INSERT INTO products (id, name, category, price, provider_id) VALUES (?, ?, ?, ?, ?)')
    .run('product-a', 'Nevera A', 'neveras', 235, 'provider-a');
  db.prepare('INSERT INTO products (id, name, category, price, provider_id) VALUES (?, ?, ?, ?, ?)')
    .run('product-b', 'Nevera B', 'refrigeradores', 270, 'provider-a');

  const publicationsRouter = (await import(pathToFileURL(path.join(process.cwd(), 'backend', 'routes', 'publications.js')))).default;
  const agendaRouter = (await import(pathToFileURL(path.join(process.cwd(), 'backend', 'routes', 'agenda.js')))).default;
  const app = express();
  app.use(express.json());
  app.use('/api/publications', publicationsRouter);
  app.use('/api/agenda', agendaRouter);
  app.use((err, req, res, next) => res.status(500).json({ error: err.message || String(err) }));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}/api/publications`;
  const request = (route, method, body) => fetch(`${baseUrl}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  const createdResponse = await request('/', 'POST', {
    product_ids: ['product-a', 'product-b'],
    group_search_query: 'Compra y Venta Matanzas',
    publish_text: 'Texto del lote',
    publication_date: new Date().toISOString(),
  });
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  assert.equal(created.product_id, null);
  assert.equal(created.product_name, 'Lote de 2 productos');
  assert.deepEqual(created.product_ids, ['product-a', 'product-b']);
  assert.equal(created.group_search_query, 'Compra y Venta Matanzas');

  const fetched = await request(`/${created.id}`, 'GET');
  assert.deepEqual((await fetched.json()).product_ids, ['product-a', 'product-b']);

  const now = new Date();
  const pad = value => String(value).padStart(2, '0');
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const agendaResponse = await fetch(`${baseUrl.replace('/publications', '/agenda')}?from=${today}&to=${today}`);
  assert.equal(agendaResponse.status, 200);
  const agenda = await agendaResponse.json();
  const agendaEvent = agenda.eventos.find(event => event.id === created.id);
  assert.deepEqual(agendaEvent?.product_ids, ['product-a', 'product-b']);
  assert.equal(agendaEvent?.group_search_query, 'Compra y Venta Matanzas');

  const updatedResponse = await request(`/${created.id}`, 'PUT', {
    product_ids: ['product-a'],
    group_search_query: 'Compra Cárdenas',
    publish_text: 'Texto actualizado',
  });
  assert.equal(updatedResponse.status, 200);
  const updated = await updatedResponse.json();
  assert.equal(updated.product_id, 'product-a');
  assert.equal(updated.product_name, 'Nevera A');
  assert.deepEqual(updated.product_ids, ['product-a']);
  assert.equal(updated.group_search_query, 'Compra Cárdenas');

  const duplicateResponse = await request(`/${created.id}/duplicate`, 'POST', {});
  assert.equal(duplicateResponse.status, 201);
  const duplicate = await duplicateResponse.json();
  assert.deepEqual(duplicate.product_ids, ['product-a']);
  assert.equal(duplicate.group_search_query, 'Compra Cárdenas');

  const missingProduct = await request('/', 'POST', {
    product_ids: ['missing-product'],
    publish_text: 'No debe guardarse',
  });
  assert.equal(missingProduct.status, 400);
  const longCriterion = await request('/', 'POST', {
    group_search_query: 'x'.repeat(101),
    publish_text: 'No debe guardarse',
  });
  assert.equal(longCriterion.status, 400);
  const legacy = await request('/legacy-publication', 'GET');
  assert.deepEqual((await legacy.json()).product_ids, ['legacy-product']);

  console.log('Asociación de productos por lote y migración de publicaciones: OK');
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  closeDB();
  fs.rmSync(tempDir, { recursive: true, force: true });
}
