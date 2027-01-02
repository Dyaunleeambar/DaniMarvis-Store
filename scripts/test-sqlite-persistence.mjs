import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import initSqlJs from 'sql.js';
import Database from 'better-sqlite3';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danimarvis-sqlite-'));
const dbPath = path.join(tempDir, 'legacy.db');
const previousDbPath = process.env.DANIMARVIS_DB;
const previousEnvPath = process.env.DANIMARVIS_ENV_PATH;
process.env.DANIMARVIS_DB = dbPath;
process.env.DANIMARVIS_ENV_PATH = path.join(tempDir, '.env');

let closeDB = () => {};
let legacyWriter = null;
try {
  const SQL = await initSqlJs();
  const legacyDb = new SQL.Database();
  legacyDb.exec(`
    CREATE TABLE legacy_probe (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
    INSERT INTO legacy_probe VALUES ('keep-me', 'data from the existing sql.js format');
  `);
  fs.writeFileSync(dbPath, Buffer.from(legacyDb.export()));
  legacyDb.close();

  legacyWriter = new Database(dbPath);
  legacyWriter.pragma('journal_mode = WAL');
  legacyWriter.prepare('INSERT INTO legacy_probe VALUES (?, ?)').run('wal-row', 'committed in WAL');

  const database = await import('../backend/db/database.js');
  closeDB = database.closeDB;
  await database.initDB();
  const db = database.getDB();

  assert.deepEqual(
    db.prepare('SELECT id, payload FROM legacy_probe').get(),
    { id: 'keep-me', payload: 'data from the existing sql.js format' },
    'the existing SQLite file and its contents should open without conversion',
  );
  assert.deepEqual(
    db.prepare('SELECT name FROM pragma_table_info(?)').all('legacy_probe').map(column => column.name),
    ['id', 'payload'],
    'table-valued PRAGMA queries used by backup restore should remain supported',
  );
  assert.equal(db.run('INSERT INTO legacy_probe VALUES (?, ?)', ['array-bind', 'supported']), 1);
  assert.equal(db.prepare('SELECT payload FROM legacy_probe WHERE id = ?').get('wal-row').payload, 'committed in WAL');

  db.prepare('CREATE TABLE transaction_probe (id TEXT PRIMARY KEY, value TEXT NOT NULL)').run();
  database.transaccion(db, () => {
    db.prepare('INSERT INTO transaction_probe VALUES (?, ?)').run('one', 'committed');
    db.prepare('INSERT INTO transaction_probe VALUES (?, ?)').run('two', 'committed');
  });
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM transaction_probe').get().c, 2);

  assert.throws(() => database.transaccion(db, () => {
    db.prepare('INSERT INTO transaction_probe VALUES (?, ?)').run('rolled-back', 'not persisted');
    throw new Error('rollback probe');
  }), /rollback probe/);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM transaction_probe').get().c, 2);

  const safetyBackup = await database.createVerifiedDBBackup('test');
  assert.equal(fs.existsSync(safetyBackup), true);

  const reopened = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    assert.equal(reopened.pragma('integrity_check', { simple: true }), 'ok');
    assert.equal(reopened.prepare('SELECT COUNT(*) AS c FROM transaction_probe').get().c, 2);
    assert.equal(reopened.prepare('SELECT payload FROM legacy_probe WHERE id = ?').get('keep-me').payload,
      'data from the existing sql.js format');
  } finally {
    reopened.close();
  }

  const snapshot = new Database(safetyBackup, { readonly: true, fileMustExist: true });
  try {
    assert.equal(snapshot.prepare('SELECT COUNT(*) AS c FROM transaction_probe').get().c, 2);
    assert.equal(snapshot.prepare('SELECT payload FROM legacy_probe WHERE id = ?').get('wal-row').payload, 'committed in WAL');
  } finally {
    snapshot.close();
    fs.rmSync(safetyBackup, { force: true });
  }

  console.log('SQLite file compatibility, commits, rollbacks, and persistence OK');
} finally {
  closeDB();
  legacyWriter?.close();
  if (previousDbPath === undefined) delete process.env.DANIMARVIS_DB;
  else process.env.DANIMARVIS_DB = previousDbPath;
  if (previousEnvPath === undefined) delete process.env.DANIMARVIS_ENV_PATH;
  else process.env.DANIMARVIS_ENV_PATH = previousEnvPath;
  fs.rmSync(tempDir, { recursive: true, force: true });
}
