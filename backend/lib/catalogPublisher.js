import { execFile } from 'child_process';
import { promisify } from 'util';
import { resolve } from 'path';

const execFileAsync = promisify(execFile);
const MAX_OUTPUT = 1024 * 1024;
const GIT_TIMEOUT_MS = 120000;

export class CatalogPublishError extends Error {
  constructor(message, { status = 500, committed = false, commit = '', branch = '' } = {}) {
    super(message);
    this.name = 'CatalogPublishError';
    this.status = status;
    this.committed = committed;
    this.commit = commit;
    this.branch = branch;
  }
}

function sanitizeGitMessage(value) {
  return String(value || '')
    .replace(/(https?:\/\/)[^\s/@]+@/gi, '$1[credenciales ocultas]@')
    .trim()
    .slice(0, 1200);
}

async function runGit(repoRoot, args, operation) {
  try {
    const { stdout } = await execFileAsync('git', args, {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: MAX_OUTPUT,
      windowsHide: true,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GCM_INTERACTIVE: 'Never',
      },
    });
    return String(stdout || '').trim();
  } catch (err) {
    const detail = sanitizeGitMessage(err.stderr || err.message || err);
    throw new CatalogPublishError(`Git no pudo ${operation}${detail ? `: ${detail}` : ''}`);
  }
}

export async function publishCatalog(repoPath) {
  const repoRoot = resolve(repoPath);
  const actualRoot = await runGit(repoRoot, ['rev-parse', '--show-toplevel'], 'validar el repositorio');
  const normalizePath = value => process.platform === 'win32'
    ? resolve(value).toLowerCase()
    : resolve(value);
  if (normalizePath(actualRoot) !== normalizePath(repoRoot)) {
    throw new CatalogPublishError('La ruta configurada no es la raíz del repositorio.');
  }

  const branch = await runGit(repoRoot, ['branch', '--show-current'], 'identificar la rama actual');
  if (!branch) {
    throw new CatalogPublishError('Git está en estado detached HEAD; cambia a una rama antes de publicar.', { status: 409 });
  }
  await runGit(repoRoot, ['check-ref-format', '--branch', branch], 'validar la rama actual');
  if (branch !== 'main') {
    throw new CatalogPublishError(
      `GitHub Pages solo se despliega desde main. Cambia a main antes de publicar (rama actual: "${branch}").`,
      { status: 409 },
    );
  }
  await runGit(repoRoot, ['remote', 'get-url', 'origin'], 'verificar el remoto origin');

  let upstream;
  try {
    upstream = await runGit(
      repoRoot,
      ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'],
      'identificar la rama remota',
    );
  } catch {
    throw new CatalogPublishError(
      `La rama "${branch}" no tiene una rama upstream configurada. Configura origin/${branch} antes de publicar.`,
      { status: 409 },
    );
  }
  if (upstream !== `origin/${branch}`) {
    throw new CatalogPublishError(
      `La rama actual sigue "${upstream}", no "origin/${branch}". Se cancela para no publicar en una rama distinta.`,
      { status: 409 },
    );
  }

  await runGit(
    repoRoot,
    ['fetch', '--quiet', 'origin', `refs/heads/${branch}:refs/remotes/origin/${branch}`],
    'actualizar la referencia remota',
  );
  const counts = await runGit(repoRoot, ['rev-list', '--left-right', '--count', `${upstream}...HEAD`], 'comprobar la sincronización');
  const [behind, ahead] = counts.split(/\s+/).map(Number);
  if (!Number.isFinite(behind) || !Number.isFinite(ahead)) {
    throw new CatalogPublishError('Git devolvió un estado de sincronización inválido.');
  }
  if (behind || ahead) {
    throw new CatalogPublishError(
      `La rama local y origin/${branch} no están sincronizadas (local atrasada: ${behind}, commits locales pendientes: ${ahead}). Sincroniza Git antes de publicar.`,
      { status: 409 },
    );
  }

  const changes = await runGit(repoRoot, ['status', '--porcelain=v1', '--', 'public-catalog'], 'revisar los archivos del catálogo');
  if (!changes) {
    throw new CatalogPublishError('No hay cambios nuevos en public-catalog/ para publicar.', { status: 409 });
  }

  await runGit(repoRoot, ['add', '--', 'public-catalog'], 'preparar los archivos del catálogo');
  await runGit(
    repoRoot,
    ['commit', '--only', '-m', 'publicar catálogo desde el panel', '--', 'public-catalog'],
    'crear el commit del catálogo',
  );
  const commit = await runGit(repoRoot, ['rev-parse', '--short', 'HEAD'], 'leer el commit creado');

  try {
    await runGit(repoRoot, ['push', 'origin', `HEAD:refs/heads/${branch}`], `subir el catálogo a origin/${branch}`);
  } catch (err) {
    throw new CatalogPublishError(
      `Se creó el commit local ${commit}, pero no se pudo subir a origin/${branch}. ${err.message} Revisa la conexión y las credenciales; el commit quedó local.`,
      { status: 502, committed: true, commit, branch },
    );
  }

  return { commit, branch };
}
