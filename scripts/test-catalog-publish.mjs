import assert from 'node:assert/strict';
import { execFileSync } from 'child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { publishCatalog } from '../backend/lib/catalogPublisher.js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danimarvis-catalog-publish-'));
const repo = path.join(tempDir, 'repo');
const remote = path.join(tempDir, 'remote.git');

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
}

try {
  fs.mkdirSync(repo);
  fs.mkdirSync(path.join(repo, 'public-catalog'));
  fs.writeFileSync(path.join(repo, 'README.md'), 'baseline\n');
  fs.writeFileSync(path.join(repo, 'public-catalog', 'index.html'), 'old catalog\n');

  git(tempDir, ['init', '--bare', remote]);
  git(repo, ['init']);
  git(repo, ['config', 'user.name', 'Catalog Test']);
  git(repo, ['config', 'user.email', 'catalog-test@example.invalid']);
  git(repo, ['branch', '-M', 'main']);
  git(repo, ['add', '--', 'README.md', 'public-catalog/index.html']);
  git(repo, ['commit', '-m', 'baseline']);
  git(repo, ['remote', 'add', 'origin', remote]);
  git(repo, ['push', '--set-upstream', 'origin', 'main']);

  git(repo, ['checkout', '-b', 'preview']);
  await assert.rejects(
    () => publishCatalog(repo),
    error => error.status === 409 && /solo se despliega desde main/.test(error.message),
  );
  git(repo, ['checkout', 'main']);

  fs.writeFileSync(path.join(repo, 'README.md'), 'unrelated staged change\n');
  git(repo, ['add', '--', 'README.md']);
  fs.writeFileSync(path.join(repo, 'public-catalog', 'index.html'), 'new catalog\n');
  fs.mkdirSync(path.join(repo, 'public-catalog', 'images'));
  fs.writeFileSync(path.join(repo, 'public-catalog', 'images', 'product.webp'), Buffer.from([1, 2, 3]));
  fs.writeFileSync(path.join(repo, 'unrelated.js'), 'unrelated untracked change\n');

  const result = await publishCatalog(repo);
  assert.equal(result.branch, 'main');
  assert.match(result.commit, /^[a-f0-9]+$/);

  const remoteFiles = execFileSync('git', [
    `--git-dir=${remote}`,
    'show',
    '--pretty=format:',
    '--name-only',
    'refs/heads/main',
  ], { encoding: 'utf8', windowsHide: true })
    .split(/\r?\n/)
    .filter(Boolean)
    .sort();
  assert.deepEqual(remoteFiles, ['public-catalog/images/product.webp', 'public-catalog/index.html']);
  assert.deepEqual(git(repo, ['diff', '--cached', '--name-only']).split(/\r?\n/).filter(Boolean), ['README.md']);
  assert.equal(git(repo, ['status', '--porcelain=v1', '--', 'public-catalog']), '');
  assert.equal(fs.existsSync(path.join(repo, 'unrelated.js')), true);
  await assert.rejects(
    () => publishCatalog(repo),
    error => error.status === 409 && /No hay cambios nuevos/.test(error.message),
  );

  fs.writeFileSync(path.join(repo, 'local-only.js'), 'unpublished project change\n');
  git(repo, ['add', '--', 'local-only.js']);
  git(repo, ['commit', '--only', '-m', 'unrelated local commit', '--', 'local-only.js']);
  fs.writeFileSync(path.join(repo, 'public-catalog', 'index.html'), 'catalog after local commit\n');
  await assert.rejects(
    () => publishCatalog(repo),
    error => error.status === 409 && /commits locales pendientes: 1/.test(error.message),
  );
  assert.equal(
    git(tempDir, ['--git-dir', remote, 'rev-parse', 'refs/heads/main']),
    git(repo, ['rev-parse', `${result.commit}^{commit}`]),
    'el remoto no recibe otros commits locales',
  );

  console.log('Publicación de catálogo: commit limitado a public-catalog/ y push seguro OK');
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}
