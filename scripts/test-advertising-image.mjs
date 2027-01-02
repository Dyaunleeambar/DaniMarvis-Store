import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danimarvis-advertising-'));
process.env.DANIMARVIS_DB = path.join(tempDir, 'test.db');
process.env.DANIMARVIS_ENV_PATH = path.join(tempDir, '.env');

let closeDB = () => {};
try {
  const { initDB, getDB, closeDB: closeDatabase } = await import(pathToFileURL(path.join(process.cwd(), 'backend', 'db', 'database.js')));
  closeDB = closeDatabase;
  await initDB();
  const db = getDB();
  const columns = db.prepare('PRAGMA table_info(products)').all();
  assert.ok(columns.some(column => column.name === 'advertising_image'), 'la tabla products tiene advertising_image');

  db.prepare(`
    INSERT INTO products (id, name, category, price, images, advertising_image, status)
    VALUES (?, ?, 'Pruebas', 25, ?, ?, 'active')
  `).run('advertising-test', 'Producto publicitario', '[]', '/uploads/advertising.webp');
  assert.equal(
    db.prepare('SELECT advertising_image FROM products WHERE id = ?').get('advertising-test').advertising_image,
    '/uploads/advertising.webp',
  );

  const productsSource = fs.readFileSync('frontend/js/views/productsView.js', 'utf8');
  assert.match(productsSource, /Imagen publicitaria/);
  assert.match(productsSource, /data\.advertising_image\s*=/);
  const plannerSource = fs.readFileSync('frontend/js/views/publicationsView.js', 'utf8');
  assert.match(plannerSource, /Vincular imágenes publicitarias/);
  assert.match(plannerSource, /const advertisingImage = product\.advertising_image \|\| ''/);
  assert.match(plannerSource, /const fallbackImage = Array\.isArray\(product\.images\)/);
  assert.match(plannerSource, /Vincular imágenes de plantilla/);
  assert.match(plannerSource, /generateProductImage\(product, imageOptions\)/);
  assert.match(plannerSource, /api\.uploadImage\(file\)/);
  assert.match(plannerSource, /templateLinkedProductIds\.add\(product\.id\)/);

  console.log('Imagen publicitaria: migración, persistencia y vinculación en Planificador OK');
} finally {
  closeDB();
  fs.rmSync(tempDir, { recursive: true, force: true });
}
