import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danimarvis-restore-'));
const dbPath = path.join(tempDir, 'restore.db');
const goodBackupPath = path.join(tempDir, 'good.json');
const invalidBackupPath = path.join(tempDir, 'invalid.json');
const restoreScript = path.resolve('backend/scripts/restore-backup.mjs');
const env = { ...process.env, DANIMARVIS_DB: dbPath };
let initial = null;

function runRestore(backupPath) {
  return spawnSync(process.execPath, [restoreScript, backupPath], {
    encoding: 'utf8',
    env,
  });
}

try {
  initial = new Database(dbPath);
  initial.pragma('journal_mode = WAL');
  initial.exec(`
    CREATE TABLE restore_probe (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
    INSERT INTO restore_probe VALUES ('old', 'keep until restore commits');
  `);
  initial.close();

  fs.writeFileSync(goodBackupPath, JSON.stringify({
    restore_probe: [
      { id: 'new-a', payload: "restored value with 'quote'" },
      { id: 'new-b', payload: 'second row' },
    ],
  }));
  const restored = runRestore(goodBackupPath);
  assert.equal(restored.status, 0, restored.stderr || restored.stdout);

  let verify = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    assert.deepEqual(
      verify.prepare('SELECT id, payload FROM restore_probe ORDER BY id').all(),
      [
        { id: 'new-a', payload: "restored value with 'quote'" },
        { id: 'new-b', payload: 'second row' },
      ],
    );
    assert.equal(verify.pragma('integrity_check', { simple: true }), 'ok');
  } finally {
    verify.close();
  }

  const snapshots = fs.readdirSync(tempDir).filter(name => name.includes('.pre-restore-') && name.endsWith('.db'));
  assert.equal(snapshots.length, 1, 'a verified pre-restore snapshot should remain available');
  const snapshot = new Database(path.join(tempDir, snapshots[0]), { readonly: true, fileMustExist: true });
  try {
    assert.equal(snapshot.prepare('SELECT payload FROM restore_probe WHERE id = ?').get('old').payload,
      'keep until restore commits');
  } finally {
    snapshot.close();
  }

  fs.writeFileSync(invalidBackupPath, JSON.stringify({
    restore_probe: [
      { id: 'duplicate', payload: 'first' },
      { id: 'duplicate', payload: 'conflict' },
    ],
  }));
  const rejected = runRestore(invalidBackupPath);
  assert.notEqual(rejected.status, 0, 'a constraint failure should reject the restore');

  verify = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    assert.deepEqual(
      verify.prepare('SELECT id, payload FROM restore_probe ORDER BY id').all(),
      [
        { id: 'new-a', payload: "restored value with 'quote'" },
        { id: 'new-b', payload: 'second row' },
      ],
      'a failed restore must roll back without losing the current rows',
    );
  } finally {
    verify.close();
  }

  console.log('Restore snapshot verification and atomic rollback OK');
} finally {
  initial?.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
}
