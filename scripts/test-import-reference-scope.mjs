import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { pathToFileURL } from 'node:url';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danimarvis-import-reference-'));
const uploadsDir = path.join(tempDir, 'uploads');
const sourceDir = path.join(tempDir, 'source');
fs.mkdirSync(uploadsDir);
fs.mkdirSync(sourceDir);

process.env.DANIMARVIS_DB = path.join(tempDir, 'test.db');
process.env.DANIMARVIS_ENV_PATH = path.join(tempDir, '.env');
process.env.DANIMARVIS_UPLOADS = uploadsDir;

let server;
let closeDB = () => {};

try {
  const stripes = [
    '<svg width="128" height="128" xmlns="http://www.w3.org/2000/svg">',
    '<rect width="128" height="128" fill="white"/>',
    ...Array.from({ length: 8 }, (_, i) =>
      `<rect x="${i * 16}" width="8" height="128" fill="black"/>`),
    '</svg>',
  ].join('');
  const solid = '<svg width="128" height="128" xmlns="http://www.w3.org/2000/svg"><rect width="128" height="128" fill="white"/></svg>';
  await sharp(Buffer.from(stripes)).png().toFile(path.join(uploadsDir, 'provider-a.png'));
  await sharp(Buffer.from(solid)).png().toFile(path.join(uploadsDir, 'provider-b.png'));
  fs.copyFileSync(path.join(uploadsDir, 'provider-a.png'), path.join(sourceDir, 'source.png'));

  const { initDB, getDB, closeDB: closeDatabase } = await import(pathToFileURL(path.join(process.cwd(), 'backend', 'db', 'database.js')));
  closeDB = closeDatabase;
  await initDB();
  const db = getDB();
  db.prepare('INSERT INTO providers (id, name) VALUES (?, ?)').run('provider-a', 'Proveedor A');
  db.prepare('INSERT INTO providers (id, name) VALUES (?, ?)').run('provider-b', 'Proveedor B');
  db.prepare(`
    INSERT INTO products (id, name, category, price, provider_id, reference_image)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run('product-a', 'Producto A', 'Categoría A', 1, 'provider-a', '/uploads/provider-a.png');
  db.prepare(`
    INSERT INTO products (id, name, category, price, provider_id, reference_image)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run('product-b', 'Producto B', 'Categoría B', 1, 'provider-b', '/uploads/provider-b.png');

  const importRouter = (await import(pathToFileURL(path.join(process.cwd(), 'backend', 'routes', 'import.js')))).default;
  const app = express();
  app.use(express.json());
  app.use('/api/import', importRouter);
  app.use((err, req, res, next) => res.status(500).json({ error: err.message || String(err) }));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}/api/import`;
  const post = (route, body) => fetch(`${baseUrl}/${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const common = { folder: sourceDir, filename: 'source.png' };

  const matchA = await post('compare-single-image', { ...common, provider_id: 'provider-a' });
  assert.equal(matchA.status, 200);
  const matchABody = await matchA.json();
  assert.equal(matchABody.match.product.id, 'product-a');
  assert.equal(matchABody.match.score, 100);

  const matchB = await post('compare-single-image', { ...common, provider_id: 'provider-b' });
  assert.equal(matchB.status, 200);
  assert.equal((await matchB.json()).match, null);

  const missingProvider = await post('compare-single-image', common);
  assert.equal(missingProvider.status, 400);
  const unknownProvider = await post('compare-single-image', { ...common, provider_id: 'missing' });
  assert.equal(unknownProvider.status, 404);

  const batchA = await post('sync-reference-images', { folder: sourceDir, provider_id: 'provider-a' });
  assert.equal(batchA.status, 200);
  assert.deepEqual((await batchA.json()).matches.map(item => item.product.id), ['product-a']);
  const batchB = await post('sync-reference-images', { folder: sourceDir, provider_id: 'provider-b' });
  assert.equal(batchB.status, 200);
  assert.deepEqual((await batchB.json()).matches, []);

  console.log('Importar/Sincronizar: las referencias se limitan al proveedor seleccionado');
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  closeDB();
  fs.rmSync(tempDir, { recursive: true, force: true });
}
