import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danimarvis-account-password-'));
process.env.DANIMARVIS_DB = path.join(tempDir, 'test.db');
process.env.DANIMARVIS_ENV_PATH = path.join(tempDir, '.env');

let server;
let closeDB = () => {};

try {
  const { getDB, initDB, hashPassword, verifyPassword, closeDB: closeDatabase } = await import(
    pathToFileURL(path.join(process.cwd(), 'backend', 'db', 'database.js'))
  );
  closeDB = closeDatabase;
  await initDB();
  const db = getDB();
  db.prepare('INSERT INTO users (id, username, name, password, role) VALUES (?, ?, ?, ?, ?)')
    .run('legacy-user', 'legacy', 'Usuario legado', 'password-vieja', 'admin');

  const accountRouter = (await import(
    pathToFileURL(path.join(process.cwd(), 'backend', 'routes', 'account.js'))
  )).default;
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.userId = req.headers['x-test-user'] || 'usr-admin';
    next();
  });
  app.use('/api/account', accountRouter);
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}/api/account/password`;
  const changePassword = (body, userId) => fetch(baseUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(userId ? { 'X-Test-User': userId } : {}),
    },
    body: JSON.stringify(body),
  });

  const incorrectCurrent = await changePassword({ current_password: 'incorrecta', new_password: 'nueva-clave-123' });
  assert.equal(incorrectCurrent.status, 403);
  assert.equal(verifyPassword('admin123', db.prepare('SELECT password FROM users WHERE id = ?').get('usr-admin').password), true);

  const tooShort = await changePassword({ current_password: 'admin123', new_password: 'corta' });
  assert.equal(tooShort.status, 400);
  const samePassword = await changePassword({ current_password: 'admin123', new_password: 'admin123' });
  assert.equal(samePassword.status, 400);

  const changed = await changePassword({ current_password: 'admin123', new_password: 'nueva-clave-123' });
  assert.equal(changed.status, 200);
  assert.equal((await changed.json()).changed, true);
  const storedHash = db.prepare('SELECT password FROM users WHERE id = ?').get('usr-admin').password;
  assert.equal(verifyPassword('nueva-clave-123', storedHash), true);
  assert.equal(verifyPassword('admin123', storedHash), false);

  const legacyChanged = await changePassword(
    { current_password: 'password-vieja', new_password: 'clave-nueva-legado' },
    'legacy-user',
  );
  assert.equal(legacyChanged.status, 200, 'permite cambiar contraseñas antiguas en texto plano');
  assert.equal(
    verifyPassword('clave-nueva-legado', db.prepare('SELECT password FROM users WHERE id = ?').get('legacy-user').password),
    true,
  );

  const missingUser = await changePassword(
    { current_password: 'cualquiera', new_password: 'nueva-clave-123' },
    'missing-user',
  );
  assert.equal(missingUser.status, 404);

  console.log('Cambio de contraseña: valida la contraseña actual y guarda hashes scrypt OK');
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  closeDB();
  fs.rmSync(tempDir, { recursive: true, force: true });
}
