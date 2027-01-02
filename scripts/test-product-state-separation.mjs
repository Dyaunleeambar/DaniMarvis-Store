import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import initSqlJs from 'sql.js';
import { pathToFileURL } from 'node:url';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danimarvis-product-state-'));
const dbPath = path.join(tempDir, 'test.db');
const inventoryDir = path.join(tempDir, 'inventory');
fs.mkdirSync(inventoryDir);
process.env.DANIMARVIS_DB = dbPath;
process.env.DANIMARVIS_ENV_PATH = path.join(tempDir, '.env');

let server;
let closeDB = () => {};

try {
  const SQL = await initSqlJs();
  const legacyDb = new SQL.Database();
  legacyDb.exec(`
    CREATE TABLE products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      category TEXT,
      price REAL NOT NULL,
      commission_type TEXT DEFAULT 'percentage',
      commission_value REAL DEFAULT 0,
      commission_currency TEXT DEFAULT 'USD',
      warranty TEXT,
      provider_id TEXT,
      images TEXT DEFAULT '[]',
      image_url TEXT,
      reference_image TEXT DEFAULT '',
      publish_text TEXT DEFAULT '',
      stock INTEGER DEFAULT 0,
      status TEXT DEFAULT 'active',
      catalog_visible INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    INSERT INTO products (id, name, price, stock, catalog_visible)
    VALUES ('legacy-visible', 'Visible antiguo', 10, 4, 1);
    INSERT INTO products (id, name, price, stock, catalog_visible)
    VALUES ('legacy-hidden', 'Oculto antiguo', 12, 0, 0);
  `);
  fs.writeFileSync(dbPath, Buffer.from(legacyDb.export()));
  legacyDb.close();

  const { getDB, initDB, closeDB: closeDatabase } = await import(pathToFileURL(path.join(process.cwd(), 'backend', 'db', 'database.js')));
  closeDB = closeDatabase;
  await initDB();
  const db = getDB();
  const migrated = db.prepare('SELECT id, catalog_visible, availability_status FROM products ORDER BY id').all();
  assert.deepEqual(migrated, [
    { id: 'legacy-hidden', catalog_visible: 0, availability_status: 'unknown' },
    { id: 'legacy-visible', catalog_visible: 1, availability_status: 'unknown' },
  ], 'la migración conserva la publicación y marca disponibilidad antigua por confirmar');

  db.prepare('INSERT INTO providers (id, name) VALUES (?, ?)').run('provider-test', 'Proveedor de prueba');
  const productsRouter = (await import(pathToFileURL(path.join(process.cwd(), 'backend', 'routes', 'products.js')))).default;
  const availabilityRouter = (await import(pathToFileURL(path.join(process.cwd(), 'backend', 'routes', 'availabilityUpdate.js')))).default;
  const importRouter = (await import(pathToFileURL(path.join(process.cwd(), 'backend', 'routes', 'import.js')))).default;
  const app = express();
  app.use(express.json());
  app.use('/api/products', productsRouter);
  app.use('/api/availability-update', availabilityRouter);
  app.use('/api/import', importRouter);
  app.use((err, req, res, next) => res.status(500).json({ error: err.message || String(err) }));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const request = (route, method, body) => fetch(`${baseUrl}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  const create = async (name, stock = 0, category = '') => {
    const response = await request('/products', 'POST', {
      name, price: 20, provider_id: 'provider-test', stock, category,
    });
    assert.equal(response.status, 201);
    return response.json();
  };

  const created = await create('Producto nuevo', 17, 'neveras');
  assert.equal(created.catalog_visible, 0, 'los productos nuevos comienzan ocultos');
  assert.equal(created.availability_status, 'unknown', 'los productos nuevos comienzan por confirmar');
  const createdUnavailableResponse = await request('/products', 'POST', {
    name: 'Producto agotado al crear', price: 20, provider_id: 'provider-test',
    availability_status: 'unavailable', catalog_visible: 1,
  });
  assert.equal(createdUnavailableResponse.status, 201);
  const createdUnavailable = await createdUnavailableResponse.json();
  assert.equal(createdUnavailable.catalog_visible, 0, 'un producto creado agotado debe quedar oculto');

  const shown = await request(`/products/${created.id}/visibility`, 'PATCH');
  assert.equal(shown.status, 200);
  let state = db.prepare('SELECT catalog_visible, availability_status, stock FROM products WHERE id = ?').get(created.id);
  assert.deepEqual(state, { catalog_visible: 1, availability_status: 'unknown', stock: 17 });

  const bulkHidden = await request('/products/bulk/catalog-visibility', 'POST', {
    ids: [created.id], visible: false,
  });
  assert.equal(bulkHidden.status, 200);
  state = db.prepare('SELECT catalog_visible, availability_status, stock FROM products WHERE id = ?').get(created.id);
  assert.deepEqual(state, { catalog_visible: 0, availability_status: 'unknown', stock: 17 });
  const bulkPublished = await request('/products/bulk/catalog-visibility', 'POST', {
    ids: [created.id], visible: true,
  });
  assert.equal(bulkPublished.status, 200);
  state = db.prepare('SELECT catalog_visible, availability_status, stock FROM products WHERE id = ?').get(created.id);
  assert.deepEqual(state, { catalog_visible: 1, availability_status: 'unknown', stock: 17 });

  const availabilityBulk = await request('/products/bulk/availability', 'POST', {
    ids: [created.id],
    availability_status: 'available',
  });
  assert.equal(availabilityBulk.status, 200);
  assert.deepEqual(await availabilityBulk.json(), { updated: 1, availability_status: 'available' });
  state = db.prepare('SELECT catalog_visible, availability_status, stock FROM products WHERE id = ?').get(created.id);
  assert.deepEqual(state, { catalog_visible: 1, availability_status: 'available', stock: 17 });

  const invalidAvailabilityBulk = await request('/products/bulk/availability', 'POST', {
    ids: [created.id, 'missing-product'],
    availability_status: 'unavailable',
  });
  assert.equal(invalidAvailabilityBulk.status, 404);
  state = db.prepare('SELECT catalog_visible, availability_status, stock FROM products WHERE id = ?').get(created.id);
  assert.deepEqual(state, { catalog_visible: 1, availability_status: 'available', stock: 17 }, 'la operación por lote rechaza ids inexistentes sin aplicar cambios parciales');

  const invalidAvailabilityStatus = await request('/products/bulk/availability', 'POST', {
    ids: [created.id],
    availability_status: 'in-stock',
  });
  assert.equal(invalidAvailabilityStatus.status, 400);

  const markedUnavailable = await request('/products/bulk/availability', 'POST', {
    ids: [created.id],
    availability_status: 'unavailable',
  });
  assert.equal(markedUnavailable.status, 200);
  state = db.prepare('SELECT catalog_visible, availability_status, stock FROM products WHERE id = ?').get(created.id);
  assert.deepEqual(state, { catalog_visible: 0, availability_status: 'unavailable', stock: 17 });
  const unavailableVisibility = await request(`/products/${created.id}/visibility`, 'PATCH');
  assert.equal(unavailableVisibility.status, 409);
  const unavailableBulkVisibility = await request('/products/bulk/catalog-visibility', 'POST', {
    ids: [created.id], visible: true,
  });
  assert.equal(unavailableBulkVisibility.status, 409);
  const unavailableSelection = await request('/products/catalog-selection', 'POST', { ids: [created.id] });
  assert.equal(unavailableSelection.status, 409);

  const markedAvailable = await request('/products/bulk/availability', 'POST', {
    ids: [created.id],
    availability_status: 'available',
  });
  assert.equal(markedAvailable.status, 200);
  state = db.prepare('SELECT catalog_visible, availability_status, stock FROM products WHERE id = ?').get(created.id);
  assert.deepEqual(state, { catalog_visible: 0, availability_status: 'available', stock: 17 }, 'al volver a disponible conserva la ocultación');
  const republished = await request(`/products/${created.id}/visibility`, 'PATCH');
  assert.equal(republished.status, 200);
  assert.deepEqual(db.prepare('SELECT catalog_visible, availability_status FROM products WHERE id = ?').get(created.id),
    { catalog_visible: 1, availability_status: 'available' });
  const editedUnavailable = await request(`/products/${created.id}`, 'PUT', {
    name: 'Producto nuevo', price: 20, provider_id: 'provider-test', stock: 17,
    availability_status: 'unavailable', catalog_visible: 1,
  });
  assert.equal(editedUnavailable.status, 200);
  assert.deepEqual(db.prepare('SELECT catalog_visible, availability_status FROM products WHERE id = ?').get(created.id),
    { catalog_visible: 0, availability_status: 'unavailable' }, 'editarlo como agotado también lo oculta');
  await request('/products/bulk/availability', 'POST', { ids: [created.id], availability_status: 'available' });
  assert.deepEqual(db.prepare('SELECT catalog_visible, availability_status FROM products WHERE id = ?').get(created.id),
    { catalog_visible: 0, availability_status: 'available' });
  await request('/products/bulk/catalog-visibility', 'POST', { ids: [created.id], visible: true });

  const absentProduct = await create('Producto ausente', 3, 'neveras');
  const otherCategoryProduct = await create('Producto de otra categoría', 2, 'lavadoras');
  db.prepare("UPDATE products SET catalog_visible = 1 WHERE id = ?").run(absentProduct.id);
  db.prepare("UPDATE products SET catalog_visible = 1 WHERE id = ?").run(otherCategoryProduct.id);
  const imported = await request('/import/apply', 'POST', {
    provider_id: 'provider-test',
    items: [{ product_id: created.id, product_name: 'Producto nuevo', price: 25 }],
    inventory_product_ids: [created.id],
    hideAbsent: true,
    category: 'neveras',
  });
  assert.equal(imported.status, 200);
  const importResult = await imported.json();
  assert.equal(importResult.applied[0].availability_status, 'available');
  assert.equal(importResult.unavailable[0].id, absentProduct.id);
  assert.equal(db.prepare('SELECT catalog_visible FROM products WHERE id = ?').get(created.id).catalog_visible, 1);
  assert.equal(db.prepare('SELECT catalog_visible FROM products WHERE id = ?').get(absentProduct.id).catalog_visible, 0);
  assert.equal(db.prepare('SELECT availability_status FROM products WHERE id = ?').get(absentProduct.id).availability_status, 'unavailable');
  assert.equal(db.prepare('SELECT availability_status FROM products WHERE id = ?').get(otherCategoryProduct.id).availability_status, 'unknown');

  const { productPool } = await import(pathToFileURL(path.join(process.cwd(), 'backend', 'lib', 'pageRoutineWorker.js')));
  assert.deepEqual(productPool({ products: '[]' }).map(product => product.id), [created.id]);
  assert.deepEqual(
    productPool({ products: JSON.stringify([created.id, absentProduct.id, otherCategoryProduct.id]) }).map(product => product.id),
    [created.id],
    'las rutinas solo incluyen productos disponibles, estén publicados o seleccionados explícitamente',
  );

  const secondBulkProduct = await create('Segundo producto para lote', 5);
  const multiAvailabilityBulk = await request('/products/bulk/availability', 'POST', {
    ids: [created.id, secondBulkProduct.id],
    availability_status: 'unavailable',
  });
  assert.equal(multiAvailabilityBulk.status, 200, (await multiAvailabilityBulk.clone().json()).error);
  assert.deepEqual(await multiAvailabilityBulk.json(), { updated: 2, availability_status: 'unavailable' });
  assert.deepEqual(
    db.prepare('SELECT id, availability_status, catalog_visible, stock FROM products WHERE id IN (?, ?) ORDER BY id')
      .all(created.id, secondBulkProduct.id),
    [
        { id: created.id, availability_status: 'unavailable', catalog_visible: 0, stock: 17 },
      { id: secondBulkProduct.id, availability_status: 'unavailable', catalog_visible: 0, stock: 5 },
    ].sort((a, b) => a.id.localeCompare(b.id)),
    'el lote oculta los productos agotados sin alterar el stock',
  );

  const availableProduct = await create('Producto presente', 8);
  const unavailableProduct = await create('Producto agotado', 9);
  db.prepare('UPDATE products SET catalog_visible = 1 WHERE id = ?').run(unavailableProduct.id);
  db.prepare('UPDATE products SET catalog_visible = 0 WHERE id = ?').run(availableProduct.id);

  const inventoryImage = path.join(inventoryDir, 'inventario.jpg');
  fs.writeFileSync(inventoryImage, Buffer.from('inventory fingerprint'));
  const fingerprint = crypto.createHash('sha256')
    .update('inventario.jpg')
    .update('\0')
    .update(crypto.createHash('sha256').update(fs.readFileSync(inventoryImage)).digest())
    .digest('hex');
  const batchId = 'availability-separation-batch';
  const snapshotProduct = (product, decision) => ({
    id: product.id,
    name: product.name,
    category: '',
    catalog_visible: product.catalog_visible,
    availability_status: 'unknown',
    reference_image: '',
    decision,
  });
  const snapshot = {
    inventoryFingerprint: fingerprint,
    imageErrors: [],
    productErrors: [],
    products: [
      snapshotProduct(unavailableProduct, 'unavailable'),
      snapshotProduct(availableProduct, 'available'),
    ],
    changes: [
      snapshotProduct(unavailableProduct, 'unavailable'),
      snapshotProduct(availableProduct, 'available'),
    ],
  };
  db.prepare(`
    INSERT INTO availability_update_batches (id, provider_id, folder, status, preview_json)
    VALUES (?, ?, ?, 'preview', ?)
  `).run(batchId, 'provider-test', inventoryDir, JSON.stringify(snapshot));

  const applied = await request(`/availability-update/${batchId}/apply`, 'POST', { confirm_complete_inventory: true });
  assert.equal(applied.status, 200, (await applied.clone().json()).error);
  assert.equal(db.prepare('SELECT availability_status FROM products WHERE id = ?').get(unavailableProduct.id).availability_status, 'unavailable');
  assert.equal(db.prepare('SELECT catalog_visible FROM products WHERE id = ?').get(unavailableProduct.id).catalog_visible, 0);
  assert.equal(db.prepare('SELECT availability_status FROM products WHERE id = ?').get(availableProduct.id).availability_status, 'available');
  assert.equal(db.prepare('SELECT catalog_visible FROM products WHERE id = ?').get(availableProduct.id).catalog_visible, 0);

  const undone = await request(`/availability-update/${batchId}/undo`, 'POST', {});
  assert.equal(undone.status, 200);
  for (const product of [availableProduct, unavailableProduct]) {
    assert.equal(db.prepare('SELECT availability_status FROM products WHERE id = ?').get(product.id).availability_status, 'unknown');
  }
  assert.equal(db.prepare('SELECT catalog_visible FROM products WHERE id = ?').get(unavailableProduct.id).catalog_visible, 1);
  assert.equal(db.prepare('SELECT catalog_visible FROM products WHERE id = ?').get(availableProduct.id).catalog_visible, 0);

  const legacyUndoProduct = await create('Producto con actualización antigua', 2);
  db.prepare("UPDATE products SET catalog_visible = 1 WHERE id = ?").run(legacyUndoProduct.id);
  db.prepare(`
    INSERT INTO availability_update_batches (id, provider_id, folder, status, changes_json)
    VALUES (?, ?, ?, 'applied', ?)
  `).run(
    'legacy-availability-batch',
    'provider-test',
    inventoryDir,
    JSON.stringify([{ id: legacyUndoProduct.id, name: legacyUndoProduct.name, previous: 0, next: 1 }]),
  );
  const legacyUndo = await request('/availability-update/legacy-availability-batch/undo', 'POST', {});
  assert.equal(legacyUndo.status, 200);
  assert.equal(db.prepare('SELECT catalog_visible FROM products WHERE id = ?').get(legacyUndoProduct.id).catalog_visible, 0);
  assert.equal(db.prepare('SELECT availability_status FROM products WHERE id = ?').get(legacyUndoProduct.id).availability_status, 'unknown');

  await new Promise(resolve => server.close(resolve));
  server = null;
  db.exec(`
    DROP TRIGGER products_hide_unavailable_on_insert;
    DROP TRIGGER products_hide_unavailable_on_update;
    DROP TRIGGER products_prevent_showing_unavailable;
  `);
  db.prepare("UPDATE products SET availability_status = 'unavailable', catalog_visible = 1 WHERE id = ?").run(created.id);
  closeDB();
  await initDB();
  assert.deepEqual(
    getDB().prepare('SELECT catalog_visible, availability_status FROM products WHERE id = ?').get(created.id),
    { catalog_visible: 0, availability_status: 'unavailable' },
    'el arranque oculta los productos agotados que ya estaban visibles',
  );

  console.log('Disponibilidad y catálogo: agotados ocultos, reposición manual y deshacer seguro OK');
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  closeDB();
  fs.rmSync(tempDir, { recursive: true, force: true });
}
