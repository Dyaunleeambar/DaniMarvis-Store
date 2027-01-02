import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danimarvis-catalog-editorial-'));
const uploadsDir = path.join(tempDir, 'uploads');
fs.mkdirSync(uploadsDir);
process.env.DANIMARVIS_DB = path.join(tempDir, 'test.db');
process.env.DANIMARVIS_ENV_PATH = path.join(tempDir, '.env');
process.env.DANIMARVIS_UPLOADS = uploadsDir;

let server;
let closeDB = () => {};

try {
  const { getDB, initDB, closeDB: closeDatabase } = await import(pathToFileURL(path.join(process.cwd(), 'backend', 'db', 'database.js')));
  closeDB = closeDatabase;
  await initDB();
  const db = getDB();
  const imagePath = '/uploads/catalog-preview-test.jpg';
  fs.writeFileSync(path.join(uploadsDir, 'catalog-preview-test.jpg'), 'image fixture');

  const insertProduct = (id, name, images, status, visible, availability) => db.prepare(`
    INSERT INTO products (id, name, category, price, images, status, catalog_visible, availability_status)
    VALUES (?, ?, 'Pruebas', 25, ?, ?, ?, ?)
  `).run(id, name, images, status, visible, availability);
  insertProduct(
    'active-selected',
    'Producto seleccionado </script><script>window.__catalogPreviewAttack = true</script>',
    JSON.stringify([imagePath]),
    'active',
    1,
    'available',
  );
  insertProduct('active-excluded', 'Producto excluido', '[]', 'active', 0, 'unknown');
  insertProduct('inactive-visible', 'Producto inactivo', '[]', 'archived', 1, 'available');

  const productsRouter = (await import(pathToFileURL(path.join(process.cwd(), 'backend', 'routes', 'products.js')))).default;
  const catalogRouter = (await import(pathToFileURL(path.join(process.cwd(), 'backend', 'routes', 'catalog.js')))).default;
  const app = express();
  app.use(express.json());
  app.use('/api/products', productsRouter);
  app.use('/api/catalog', catalogRouter);
  app.use((err, req, res, next) => res.status(500).json({ error: err.message || String(err) }));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const request = (route, body) => fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const previewResponse = await request('/catalog/preview', { ids: ['active-selected'] });
  assert.equal(previewResponse.status, 200);
  const preview = await previewResponse.json();
  assert.equal(preview.products_count, 2, 'la vista contiene todos los productos activos para permitir la selección');
  assert.equal(preview.selected_count, 1);
  assert.match(preview.html, /Producto seleccionado/);
  assert.doesNotMatch(preview.html, /<\/script><script>window\.__catalogPreviewAttack/);
  assert.match(preview.html, /Producto excluido/);
  assert.match(preview.html, /data-product-id="active-selected"/);
  assert.match(preview.html, /data-catalog-visible="0"/);
  assert.match(preview.html, /class="catalog-editorial-checkbox" checked/);
  const previewScript = preview.html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(previewScript, 'la vista del catálogo contiene su script interactivo');
  assert.doesNotThrow(() => new vm.Script(previewScript), 'el script de selección embebido tiene sintaxis válida');
  assert.match(preview.html, /\/uploads\/catalog-preview-test\.jpg/);
  assert.equal(fs.readdirSync(uploadsDir).length, 1, 'la vista previa no copia ni modifica imágenes');

  const inactivePreview = await request('/catalog/preview', { ids: ['inactive-visible'] });
  assert.equal(inactivePreview.status, 409, 'la vista previa rechaza productos inactivos');

  const saved = await request('/products/catalog-selection', { ids: ['active-selected', 'active-excluded'] });
  assert.equal(saved.status, 200);
  assert.deepEqual(
    db.prepare('SELECT id, catalog_visible FROM products ORDER BY id').all(),
    [
      { id: 'active-excluded', catalog_visible: 1 },
      { id: 'active-selected', catalog_visible: 1 },
      { id: 'inactive-visible', catalog_visible: 1 },
    ],
    'guardar varios productos afecta solo los activos y conserva los inactivos',
  );
  assert.equal(
    db.prepare('SELECT availability_status FROM products WHERE id = ?').get('active-selected').availability_status,
    'available',
    'publicar en el catálogo no cambia la disponibilidad',
  );

  const emptySelection = await request('/products/catalog-selection', { ids: [] });
  assert.equal(emptySelection.status, 200, 'se permite confirmar el catálogo vacío');
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM products WHERE status = 'active' AND catalog_visible = 1").get().count, 0);
  assert.equal(db.prepare('SELECT catalog_visible FROM products WHERE id = ?').get('inactive-visible').catalog_visible, 1);

  const invalidSelection = await request('/products/catalog-selection', { ids: ['missing-product'] });
  assert.equal(invalidSelection.status, 400);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM products WHERE status = 'active' AND catalog_visible = 1").get().count, 0);

  console.log('Catálogo editorial: vista previa aislada, selección atómica y estados independientes OK');
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  closeDB();
  fs.rmSync(tempDir, { recursive: true, force: true });
}
