import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import initSqlJs from 'sql.js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danimarvis-provider-phase1-'));
const dbPath = path.join(tempDir, 'test.db');
const importDir = path.join(tempDir, 'precios-importacion');
process.env.DANIMARVIS_DB = dbPath;
process.env.DANIMARVIS_ENV_PATH = path.join(tempDir, '.env');
process.env.DANIMARVIS_IMPORT_DIR = importDir;

const legacyDbPath = path.join(tempDir, 'legacy.db');
const SQL = await initSqlJs();
const legacyDb = new SQL.Database();
legacyDb.exec(`
  CREATE TABLE products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT,
    warranty TEXT,
    image_url TEXT,
    images TEXT DEFAULT '[]',
    provider_id TEXT
  );
  CREATE TABLE sales (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    provider_id TEXT,
    commission_paid INTEGER DEFAULT 0,
    sale_date TEXT,
    delivery_status TEXT DEFAULT 'pending'
  );
  INSERT INTO products (id, name, warranty) VALUES ('legacy-product', 'Producto legado', '6 meses de garantía');
  INSERT INTO sales (id, product_id, sale_date, delivery_status)
  VALUES ('legacy-sale', 'legacy-product', '2026-12-01T12:00', 'pending');
`);
fs.writeFileSync(dbPath, Buffer.from(legacyDb.export()));
legacyDb.close();

const repoImportDir = path.join(process.cwd(), 'precios-importacion');
const repoTestFolders = [
  'Proveedor_Uno',
  'Proveedor_A',
  'Proveedor_B',
  'Proveedor_Reglas',
];

let server;
let closeDB = () => {};
try {
  const { getDB, initDB, closeDB: closeDatabase } = await import(pathToFileURL(path.join(process.cwd(), 'backend', 'db', 'database.js')));
  closeDB = closeDatabase;
  await initDB();
  const db = getDB();
  const providerColumns = db.prepare('PRAGMA table_info(providers)').all().map(row => row.name);
  assert.ok(providerColumns.includes('name_key'), 'providers debe tener name_key');
  assert.ok(providerColumns.includes('folder_key'), 'providers debe tener folder_key');

  const legacySale = db.prepare('SELECT warranty_end FROM sales WHERE id = ?').get('legacy-sale');
  assert.equal(legacySale.warranty_end, null, 'la corrección no debe modificar ventas existentes');

  const { parseWarranty } = await import(pathToFileURL(path.join(process.cwd(), 'backend', 'lib', 'warranty.js')));
  assert.deepEqual(parseWarranty('6 meses de garantía'), { months: 6 });
  assert.deepEqual(parseWarranty('Garantía de 15 días'), { days: 15 });
  assert.equal(parseWarranty('No tiene garantía'), null);
  assert.equal(parseWarranty('Sin información'), null);

  const providerRouter = (await import(pathToFileURL(path.join(process.cwd(), 'backend', 'routes', 'providers.js')))).default;
  const app = express();
  app.use(express.json());
  app.use('/api/providers', providerRouter);
  app.use((error, req, res, next) => res.status(500).json({ error: error.message || String(error) }));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/providers`;
  const request = async (method, route = '', body) => {
    const response = await fetch(`${baseUrl}${route}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    return { status: response.status, data };
  };

  const providerUno = await request('POST', '', { name: 'Proveedor Uno' });
  assert.equal(providerUno.status, 201);
  const duplicateName = await request('POST', '', { name: 'proveedor uno' });
  assert.equal(duplicateName.status, 409, 'no permite nombres normalizados repetidos');
  const folderCollision = await request('POST', '', { name: 'Proveedor/Uno' });
  assert.equal(folderCollision.status, 409, 'no permite nombres que compartan carpeta');

  const providerA = await request('POST', '', { name: 'Proveedor A' });
  const providerB = await request('POST', '', { name: 'Proveedor B' });
  assert.equal(providerA.status, 201);
  assert.equal(providerB.status, 201);
  const folderA = path.join(importDir, 'Proveedor_A');
  const folderB = path.join(importDir, 'Proveedor_B');
  fs.mkdirSync(folderA, { recursive: true });
  fs.mkdirSync(folderB, { recursive: true });
  fs.writeFileSync(path.join(folderA, 'same.txt'), 'source');
  fs.writeFileSync(path.join(folderB, 'same.txt'), 'target');
  const renameCollision = await request('PUT', `/${providerA.data.id}`, { name: 'Proveedor B' });
  assert.equal(renameCollision.status, 409, 'no renombra si la carpeta destino ya existe');
  assert.equal(fs.readFileSync(path.join(folderB, 'same.txt'), 'utf8'), 'target', 'no sobrescribe archivos de la carpeta destino');

  const providerRules = await request('POST', '', { name: 'Proveedor Reglas' });
  assert.equal(providerRules.status, 201);
  db.prepare(`
    INSERT INTO warranty_rules (id, provider_id, keyword, warranty_text)
    VALUES ('rule-phase1', ?, 'lavadora', '2 meses')
  `).run(providerRules.data.id);
  const rulesFolder = path.join(importDir, 'Proveedor_Reglas');
  fs.mkdirSync(rulesFolder, { recursive: true });
  fs.writeFileSync(path.join(rulesFolder, 'keep.txt'), 'keep');
  const deleted = await request('DELETE', `/${providerRules.data.id}`);
  assert.equal(deleted.status, 200, 'elimina proveedor con reglas sin productos');
  assert.equal(db.prepare('SELECT id FROM providers WHERE id = ?').get(providerRules.data.id), undefined);
  assert.equal(db.prepare('SELECT id FROM warranty_rules WHERE provider_id = ?').get(providerRules.data.id), undefined);
  assert.equal(fs.existsSync(rulesFolder), false, 'borra la carpeta solo después de confirmar el borrado de la base');

  const providerSource = fs.readFileSync(
    path.join(process.cwd(), 'frontend', 'js', 'views', 'providersView.js'),
    'utf8',
  );
  assert.match(providerSource, /\$\{escHtml\(provider\.name\)\}/);
  assert.match(providerSource, /\$\{escAttr\(provider\?\.contact \|\| ''\)\}/);
  assert.match(providerSource, /\$\{escAttr\(provider\?\.phone \|\| ''\)\}/);
  assert.match(providerSource, /\$\{escAttr\(provider\?\.email \|\| ''\)\}/);

  console.log('Proveedores fase 1: borrado, colisiones, garantía y escape OK');
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  closeDB();
  fs.rmSync(tempDir, { recursive: true, force: true });
  for (const folder of repoTestFolders) {
    fs.rmSync(path.join(repoImportDir, folder), { recursive: true, force: true });
  }
}
