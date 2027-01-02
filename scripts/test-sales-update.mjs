import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import initSqlJs from 'sql.js';
import { sumarUnidadesEntregadas, sumarUnidadesNoCanceladas, sumarUnidadesRegistradas } from '../frontend/js/utils/utils.js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danimarvis-sales-update-'));
const dbPath = path.join(tempDir, 'test.db');
process.env.DANIMARVIS_DB = dbPath;
process.env.DANIMARVIS_ENV_PATH = path.join(tempDir, '.env');

let server;
let closeDB = () => {};

try {
  assert.equal(sumarUnidadesEntregadas([
    { quantity: 2, delivery_status: 'delivered' },
    { quantity: 1, delivery_status: 'delivered' },
  ]), 3);
  assert.equal(sumarUnidadesEntregadas([
    { quantity: 4, delivery_status: 'cancelled' },
    { quantity: 2, delivery_status: 'pending' },
    { quantity: 3, delivery_status: 'delivered' },
  ]), 3);
  assert.equal(sumarUnidadesNoCanceladas([
    { quantity: 4, delivery_status: 'cancelled' },
    { quantity: 2, delivery_status: 'pending' },
    { quantity: 3, delivery_status: 'delivered' },
  ]), 5);
  const registrosActuales = [
    { quantity: 71, delivery_status: 'delivered' },
    { quantity: 4, delivery_status: 'cancelled' },
  ];
  assert.equal(sumarUnidadesRegistradas(registrosActuales), 75);
  assert.equal(sumarUnidadesEntregadas(registrosActuales), 71);
  assert.equal(sumarUnidadesEntregadas([{ quantity: 0, delivery_status: 'delivered' }, {}]), 0);

  const SQL = await initSqlJs();
  const legacyDb = new SQL.Database();
  legacyDb.exec(`
    CREATE TABLE sales (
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
      delivery_method TEXT,
      delivery_status TEXT DEFAULT 'pending',
      notes TEXT,
      sale_date TEXT DEFAULT (datetime('now')),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `);
  fs.writeFileSync(dbPath, Buffer.from(legacyDb.export()));
  legacyDb.close();

  const { getDB, initDB, closeDB: closeDatabase } = await import(pathToFileURL(path.join(process.cwd(), 'backend', 'db', 'database.js')));
  closeDB = closeDatabase;
  await initDB();

  const db = getDB();
  assert.ok(db.prepare("PRAGMA table_info(sales)").all().some(column => column.name === 'exchange_rate'));
  db.prepare(`
    INSERT INTO products (id, name, price, commission_value, commission_currency)
    VALUES (?, ?, ?, ?, ?)
  `).run('product-test', 'Producto de prueba', 25, 2, 'USD');
  db.prepare(`
    INSERT INTO sales (
      id, product_id, quantity, unit_price, total_amount, commission_amount,
      commission_paid, commission_currency, delivery_status, sale_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run('sale-test', 'product-test', 1, 25, 25, 2, 1, 'USD', 'pending', '2026-12-01T12:00');

  const salesRouter = (await import(pathToFileURL(path.join(process.cwd(), 'backend', 'routes', 'sales.js')))).default;
  const app = express();
  app.use(express.json());
  app.use('/api/sales', salesRouter);
  app.use((error, req, res, next) => res.status(500).json({ error: error.message || String(error) }));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  const url = `http://127.0.0.1:${server.address().port}/api/sales/sale-test`;
  const payload = {
    product_id: 'product-test',
    provider_id: '',
    client_name: 'Cliente',
    client_phone: '',
    client_address: '',
    quantity: 1,
    unit_price: 25,
    total_amount: 25,
    commission_amount: 2,
    delivery_method: '',
    delivery_status: 'pending',
    notes: '',
    sale_date: '2026-12-01T12:00',
    warranty_end: '',
  };

  const omittedCheckbox = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  assert.equal(omittedCheckbox.status, 200);
  assert.equal((await omittedCheckbox.json()).commission_paid, 1);

  const uncheckedCheckbox = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, commission_paid: 0 }),
  });
  assert.equal(uncheckedCheckbox.status, 200);
  assert.equal((await uncheckedCheckbox.json()).commission_paid, 0);

  const createdSale = await fetch(`http://127.0.0.1:${server.address().port}/api/sales`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, commission_paid: 0 }),
  });
  assert.equal(createdSale.status, 201);
  const createdSaleBody = await createdSale.json();
  assert.ok(createdSaleBody.id);
  assert.equal(createdSaleBody.exchange_rate, 61000);

  console.log('Ventas: migración de esquema legado, alta y actualización OK');
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  closeDB();
  fs.rmSync(tempDir, { recursive: true, force: true });
}
