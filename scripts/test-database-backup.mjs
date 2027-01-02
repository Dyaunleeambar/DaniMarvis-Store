import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danimarvis-db-backup-'));
const dbPath = path.join(tempDir, 'source.db');
const uploadsDir = path.join(tempDir, 'uploads');
const backupsDir = path.join(tempDir, 'backups');
fs.mkdirSync(uploadsDir);
fs.mkdirSync(backupsDir);

const envKeys = [
  'DANIMARVIS_DB',
  'DANIMARVIS_UPLOADS',
  'DANIMARVIS_BACKUPS_DIR',
  'BACKUP_DRIVE_REMOTE',
  'BACKUP_UPLOADS_LOCAL',
  'BACKUP_KEEP',
];
const previousEnv = new Map(envKeys.map(key => [key, process.env[key]]));
process.env.DANIMARVIS_DB = dbPath;
process.env.DANIMARVIS_UPLOADS = uploadsDir;
process.env.DANIMARVIS_BACKUPS_DIR = backupsDir;
process.env.BACKUP_DRIVE_REMOTE = '__danimarvis_test_remote__';
process.env.BACKUP_UPLOADS_LOCAL = '1';
process.env.BACKUP_KEEP = '2';

const db = new Database(dbPath);
try {
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE publications (id TEXT PRIMARY KEY, publish_text TEXT NOT NULL);
  `);
  db.prepare('INSERT INTO products VALUES (?, ?)').run('product-1', 'Producto preservado');
  db.prepare('INSERT INTO publications VALUES (?, ?)').run('publication-1', 'Texto desde WAL');

  const { createBackup } = await import('../backend/scripts/backup.js');
  const directory = await createBackup({ force: true });
  const backup = JSON.parse(fs.readFileSync(path.join(directory, 'danimarvis.json'), 'utf8'));

  assert.deepEqual(backup.products, [{ id: 'product-1', name: 'Producto preservado' }]);
  assert.deepEqual(backup.publications, [{ id: 'publication-1', publish_text: 'Texto desde WAL' }]);
  assert.equal(fs.existsSync(path.join(directory, 'uploads')), true);
  console.log('JSON backup reads a consistent WAL snapshot into isolated paths OK');
} finally {
  db.close();
  for (const [key, value] of previousEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
}
