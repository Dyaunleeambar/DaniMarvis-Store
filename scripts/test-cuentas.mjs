// Dos cuentas de Facebook (A y B) en un solo proceso, configurable desde Ajustes.
//
// Tres cosas tienen que quedar fijadas acá, porque las tres rotan en silencio:
//
//  1. **Precedencia base → entorno → default** en `getAccountConfig`. La UI
//     manda, pero quien ya usaba FB_DEBUG_PORT/FB_DEBUG_PROFILE/PROXY_SERVER no
//     pierde lo que tiene al aparecer la sección nueva.
//  2. **A y B no pueden compartir perfil ni puerto**: dos Chrome con el mismo
//     `--user-data-dir` no conviven (el segundo ve el lock y le entrega la URL
//     al primero), y con el mismo puerto no se puede hablar con ninguno de los
//     dos. Por eso los defaults son distintos (9222/9223 y perfil/-b).
//  3. **`cuentas` se fusiona cuenta por cuenta** en `mergePublishConfig`: si se
//     reemplazara el objeto entero, un guardado desde Ajustes borraría el proxy
//     que faltaba. Y si se inventara la clave, un guardado que no la menciona
//     empezaría a traer claves basura.
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mergePublishConfig } from '../backend/lib/settingsMerge.js';

let fallos = 0;
const ok = (nombre, cond, extra = '') => {
  console.log(cond ? `  ok   ${nombre}` : `  FALLA ${nombre}${extra ? '  -> ' + extra : ''}`);
  if (!cond) fallos++;
};

const dir = mkdtempSync(join(tmpdir(), 'danimarvis-cuentas-'));
mkdirSync(dir, { recursive: true });

// La base es un singleton de módulo, así que hay que fijar el entorno ANTES de
// importar nada que toque la BD. El .env del proyecto no se toca.
process.env.DANIMARVIS_DB = join(dir, 'prueba.db');
process.env.DANIMARVIS_ENV_PATH = join(dir, 'nada.env');
process.env.ACCOUNT_ID = 'A';
process.env.FB_DEBUG_PORT = '9999';
process.env.FB_DEBUG_PROFILE = 'C:/perfiles/solo-entorno';
process.env.PROXY_SERVER = 'http://proxy-de-entorno:8080';

const { initDB, getDB, closeDB } = await import('../backend/db/database.js');
const {
  getAccountConfig, getCuentasConfig, setCuentaActiva, getCuentaActivaId,
  getPublicationAccountId, ACCOUNT_DEFAULTS, normalizarFbProfile,
} = await import('../backend/lib/accountConfig.js');
const { getNextPublishAccountId, pickForRun, updateQueue } = await import('../backend/lib/groupPublisher/cola.js');
const { countPublishedToday, lastAttemptInfo } = await import('../backend/lib/groupPublisher/estado.js');
const { leerBreaker, limpiarFallos, marcarIntentoAhora, registrarFallo } = await import('../backend/lib/groupPublisher/limites.js');

/** Guarda `cuentas` pasando por el merge real, igual que hace PUT /api/settings. */
function guardarCuentas(cuentas) {
  const db = getDB();
  const fila = db.prepare('SELECT publish_config FROM settings WHERE id = 1').get();
  let pc = {};
  try { pc = JSON.parse(fila?.publish_config || '{}'); } catch { /* corrupta */ }
  const merged = mergePublishConfig(pc, { cuentas });
  db.prepare("UPDATE settings SET publish_config = ?, updated_at = datetime('now') WHERE id = 1")
    .run(JSON.stringify(merged));
  return merged;
}

await initDB();

console.log('\n0. migración de asignación de cuenta por publicación');
{
  const columns = getDB().prepare('PRAGMA table_info(publications)').all().map(row => row.name);
  ok('publications tiene account_id', columns.includes('account_id'), columns.join(', '));
  const queueColumns = getDB().prepare('PRAGMA table_info(publication_queue)').all().map(row => row.name);
  ok('publication_queue tiene account_id para registrar la cuenta real',
    queueColumns.includes('account_id'), queueColumns.join(', '));
}

console.log('\n1. sin nada guardado: prevalece el entorno y los defaults');
{
  const A = getAccountConfig('A');
  ok('A toma el puerto del entorno (9999)', A.debugPort === 9999, String(A.debugPort));
  ok('A toma el perfil del entorno', A.profileDir === 'C:/perfiles/solo-entorno', A.profileDir);
  ok('A toma el proxy del entorno', A.proxy === 'http://proxy-de-entorno:8080', A.proxy);
  ok('A conserva su id y etiqueta por defecto', A.id === 'A' && A.label === 'Cuenta A', `${A.id}/${A.label}`);

  // B es otra cuenta: el entorno de A no puede colársele (mismo perfil y mismo
  // puerto = los dos Chrome no podrían convivir).
  const B = getAccountConfig('B');
  ok('B NO hereda el puerto del entorno', B.debugPort === ACCOUNT_DEFAULTS.B.debugPort, String(B.debugPort));
  ok('B NO hereda el perfil del entorno', B.profileDir === ACCOUNT_DEFAULTS.B.profileDir, B.profileDir);
  ok('B usa su propio default de perfil', B.profileDir.endsWith('-b'), B.profileDir);
  ok('los puertos por defecto de A y B son distintos', ACCOUNT_DEFAULTS.A.debugPort !== ACCOUNT_DEFAULTS.B.debugPort);
}

console.log('\n2. lo guardado en Ajustes gana sobre el entorno (caliente)');
{
  guardarCuentas({
    modo: 'alternado',
    A: { label: 'Vta principal', profileDir: 'C:/perfiles/venta', debugPort: 7777, proxy: '' },
    B: { label: 'Vta secundaria', profileDir: 'C:/perfiles/venta-b', debugPort: 7778, proxy: '' },
  });

  const A = getAccountConfig('A');
  ok('el puerto guardado pisa el del entorno', A.debugPort === 7777, String(A.debugPort));
  ok('el perfil guardado pisa el del entorno', A.profileDir === 'C:/perfiles/venta', A.profileDir);
  ok('el label guardado se aplica', A.label === 'Vta principal', A.label);
  ok('un proxy guardado vacío significa "sin proxy" (gana al entorno)', A.proxy === '', JSON.stringify(A.proxy));

  const B = getAccountConfig('B');
  ok('B queda con lo suyo', B.debugPort === 7778 && B.profileDir === 'C:/perfiles/venta-b', JSON.stringify(B));
  ok('y su label también', B.label === 'Vta secundaria', B.label);

  ok('el modo guardado queda en la config', getCuentasConfig().modo === 'alternado', String(getCuentasConfig().modo));
}

console.log('\n3. campos sin configurar caen al default, no al entorno de otra cuenta');
{
  guardarCuentas({ modo: 'B', B: { debugPort: 0, profileDir: '' } });
  const B = getAccountConfig('B');
  ok('puerto inválido (0) cae al default de B', B.debugPort === ACCOUNT_DEFAULTS.B.debugPort, String(B.debugPort));
  ok('perfil vacío cae al default de B', B.profileDir === ACCOUNT_DEFAULTS.B.profileDir, B.profileDir);
}

console.log('\n3b. la cuenta asignada a cada publicación prevalece en su modo');
{
  guardarCuentas({ modo: 'por_publicacion', cuenta_default: 'B' });
  ok('A asignada se resuelve como A', getPublicationAccountId('A') === 'A');
  ok('B asignada se resuelve como B', getPublicationAccountId('B') === 'B');
  ok('un evento antiguo usa la cuenta predeterminada B', getPublicationAccountId(null) === 'B');
  ok('una asignación inválida usa la cuenta predeterminada B', getPublicationAccountId('Z') === 'B');

  const db = getDB();
  for (const [id, accountId] of [['pub-a', 'A'], ['pub-b', 'B'], ['pub-default', null]]) {
    db.prepare('INSERT INTO publications (id, account_id) VALUES (?, ?)').run(id, accountId);
    db.prepare(`
      INSERT INTO publication_queue (id, publication_id, group_name, group_url)
      VALUES (?, ?, ?, ?)
    `).run(`queue-${id}`, id, `Grupo ${id}`, `https://www.facebook.com/groups/${id}`);
  }
  const accountSettings = { modo: 'por_publicacion', cuenta_default: 'B' };
  const runA = pickForRun({}, { auto: false, force: true, accountId: 'A', accountSettings });
  const runB = pickForRun({}, { auto: false, force: true, accountId: 'B', accountSettings });
  ok('una corrida A deja fuera publicaciones asignadas a B',
    runA.length === 1 && runA[0].publication_id === 'pub-a', JSON.stringify(runA.map(row => row.publication_id)));
  ok('una corrida B incluye su asignación y eventos antiguos por defecto',
    runB.length === 2 && runB.every(row => ['pub-b', 'pub-default'].includes(row.publication_id)),
    JSON.stringify(runB.map(row => row.publication_id)));

  guardarCuentas({ modo: 'A', cuenta_default: 'B' });
  ok('el modo global fijo A prevalece sobre la asignación individual',
    getPublicationAccountId('B') === 'A');
  guardarCuentas({ modo: 'alternado', cuenta_default: 'B' });
  ok('el modo alternado sigue resolviéndose por corrida',
    getPublicationAccountId('B') === null);
  ok('la previsualización del alternador empieza por A',
    getNextPublishAccountId(null, getCuentasConfig()) === 'A');

  guardarCuentas({ modo: 'por_publicacion', cuenta_default: 'B' });
  ok('el destino programado A usa la cuenta A para deduplicar',
    getNextPublishAccountId('A', getCuentasConfig()) === 'A');
  ok('el destino programado B usa la cuenta B para deduplicar',
    getNextPublishAccountId('B', getCuentasConfig()) === 'B');
  ok('un destino antiguo usa la cuenta predeterminada al deduplicar',
    getNextPublishAccountId(null, getCuentasConfig()) === 'B');
  guardarCuentas({ modo: 'B' });
  ok('la cuenta fija B prevalece en la deduplicación',
    getNextPublishAccountId('A', getCuentasConfig()) === 'B');
}

console.log('\n3c. la cola registra la cuenta que publicó o pudo publicar');
{
  const db = getDB();
  db.prepare("INSERT INTO publication_queue (id, group_name, status) VALUES ('queue-cuenta-publicada', 'Grupo A', 'pending')").run();
  updateQueue(
    { id: 'queue-cuenta-publicada', notes: '' },
    { ok: true, warnings: [], imagenes_pedidas: 0, adjuntos_confirmados: 0 },
    'publish',
    1,
    'A',
  );
  const publicada = db.prepare('SELECT status, account_id FROM publication_queue WHERE id = ?')
    .get('queue-cuenta-publicada');
  ok('el éxito conserva la cuenta real A en el historial',
    publicada.status === 'published' && publicada.account_id === 'A', JSON.stringify(publicada));

  db.prepare("INSERT INTO publication_queue (id, group_name, status) VALUES ('queue-cuenta-revisar', 'Grupo B', 'pending')").run();
  updateQueue(
    { id: 'queue-cuenta-revisar', notes: '' },
    { ok: false, status: 'revisar', message: 'No se pudo confirmar el envío' },
    'publish',
    1,
    'B',
  );
  const revisar = db.prepare('SELECT status, account_id, notes FROM publication_queue WHERE id = ?')
    .get('queue-cuenta-revisar');
  ok('un resultado revisar guarda B para evitar duplicados ambiguos',
    revisar.status === 'error' && revisar.account_id === 'B' && revisar.notes.includes('auto:revisar'),
    JSON.stringify(revisar));
}

console.log('\n3d. los límites de ritmo y corte se guardan por cuenta');
{
  marcarIntentoAhora({ gap_modo: 'fijo', min_gap_min: 5 }, 'A');
  marcarIntentoAhora({ gap_modo: 'fijo', min_gap_min: 5 }, 'B');
  const pc = JSON.parse(getDB().prepare('SELECT publish_config FROM settings WHERE id = 1').get().publish_config);
  ok('cada cuenta conserva su propia marca de intento',
    pc._ultimoIntentoPorCuenta?.A?.ms > 0 && pc._ultimoIntentoPorCuenta?.B?.ms > 0);
  delete pc._ultimoIntentoPorCuenta;
  getDB().prepare("UPDATE settings SET publish_config = ? WHERE id = 1")
    .run(JSON.stringify(pc));

  registrarFallo({ breaker_failures: 3, breaker_cooldown_min: 60 }, 'Fallo A', 'A');
  ok('el corte de A no afecta a B',
    leerBreaker('A').failures === 1 && leerBreaker('B').failures === 0);
  limpiarFallos('A');
  ok('limpiar A conserva B sin cambios', leerBreaker('A').failures === 0 && leerBreaker('B').failures === 0);

  const now = new Date();
  const iso = now.toISOString();
  const old = new Date(now.getTime() - 25 * 3600000).toISOString();
  const db = getDB();
  db.prepare("INSERT INTO publications (id, account_id) VALUES ('hist-a', 'A')").run();
  db.prepare("INSERT INTO publications (id, account_id) VALUES ('hist-b', 'B')").run();
  db.prepare(`INSERT INTO publication_queue (id, publication_id, group_name, status, published_at, account_id)
              VALUES ('hist-a-published', 'hist-a', 'Grupo A', 'published', ?, 'A')`).run(iso);
  db.prepare(`INSERT INTO publication_queue (id, publication_id, group_name, status, published_at, account_id)
              VALUES ('hist-b-published', 'hist-b', 'Grupo B', 'published', ?, 'B')`).run(old);
  db.prepare("UPDATE publication_queue SET updated_at = ? WHERE id = 'queue-cuenta-revisar'")
    .run(old);
  ok('el conteo diario se filtra por cuenta',
    countPublishedToday('A') > countPublishedToday('B') && countPublishedToday('B') === 0);
  ok('el último intento se filtra por cuenta',
    lastAttemptInfo('A') >= new Date(iso).getTime()
      && lastAttemptInfo('B') === new Date(old).getTime(),
    JSON.stringify({ a: lastAttemptInfo('A'), b: lastAttemptInfo('B'), iso, old }));
}

console.log('\n4. la cuenta activa que publica cambia en caliente');
{
  guardarCuentas({ modo: 'alternado' });
  setCuentaActiva('B');
  ok('setCuentaActiva(B) la hace activa', getCuentaActivaId() === 'B', getCuentaActivaId());
  ok('getAccountConfig() sin id devuelve la activa', getAccountConfig().id === 'B', getAccountConfig().id);
  ok('y con su puerto', getAccountConfig().debugPort === ACCOUNT_DEFAULTS.B.debugPort, String(getAccountConfig().debugPort));

  ok('un id desconocido no se acepta', setCuentaActiva('Z') === null);
  ok('vuelve a caer en el modo', getCuentaActivaId() !== 'Z', getCuentaActivaId());
  setCuentaActiva(null);
}

console.log('\n5. mergePublishConfig: `cuentas` se fusiona cuenta por cuenta');
{
  const base = {
    ai: { api_url: 'https://x', api_key: 'sk-real-de-prueba-0123456789' },
    agenda: { auto: true, lote_desde: 'Grupo con cursor' },
    cuentas: {
      modo: 'alternado',
      cuenta_default: 'A',
      A: { label: 'A', profileDir: 'C:/a', debugPort: 9222, proxy: '' },
      B: { label: 'B', profileDir: 'C:/b', debugPort: 9223, proxy: 'http://b:8080' },
    },
  };

  const soloA = mergePublishConfig(base, { cuentas: { modo: 'A', A: { label: 'A2' } } });
  ok('el modo nuevo se aplica', soloA.cuentas.modo === 'A', String(soloA.cuentas.modo));
  ok('A cambia su label', soloA.cuentas.A.label === 'A2', soloA.cuentas.A.label);
  ok('y conserva su perfil y puerto', soloA.cuentas.A.profileDir === 'C:/a' && soloA.cuentas.A.debugPort === 9222, JSON.stringify(soloA.cuentas.A));
  ok('el proxy de B NO se pierde', soloA.cuentas.B.proxy === 'http://b:8080', JSON.stringify(soloA.cuentas.B));
  ok('B queda intacto', soloA.cuentas.B.profileDir === 'C:/b' && soloA.cuentas.B.debugPort === 9223);

  const porPublicacion = mergePublishConfig(base, {
    cuentas: { modo: 'por_publicacion', cuenta_default: 'B' },
  });
  ok('se admite el modo por publicación', porPublicacion.cuentas.modo === 'por_publicacion');
  ok('se guarda la cuenta predeterminada', porPublicacion.cuentas.cuenta_default === 'B');
  const modoInvalido = mergePublishConfig(base, {
    cuentas: { modo: 'desconocido', cuenta_default: 'Z' },
  });
  ok('no se guardan modo ni cuenta predeterminada inválidos',
    modoInvalido.cuentas.modo === 'alternado' && modoInvalido.cuentas.cuenta_default === 'A');

  const otro = mergePublishConfig(base, { master: { on: true } });
  ok('un guardado que no menciona cuentas las conserva completas',
    JSON.stringify(otro.cuentas) === JSON.stringify(base.cuentas));

  const nada = mergePublishConfig({ ai: {} }, { master: { on: false } });
  ok('y no INVENTA la clave `cuentas` si no existía',
    !('cuentas' in nada), Object.keys(nada).join(','));
}

console.log('\n5b. perfil de Facebook esperado por cuenta (normalización y guardado)');
{
  // La URL se normaliza para comparar siempre lo mismo, venga como venga.
  ok('id pelado -> profile.php',
    normalizarFbProfile('61591067843509') === 'https://www.facebook.com/profile.php?id=61591067843509');
  ok('URL completa -> canónica',
    normalizarFbProfile('https://www.facebook.com/profile.php?id=100064307757305') === 'https://www.facebook.com/profile.php?id=100064307757305');
  ok('querystring extra se descarta',
    normalizarFbProfile('https://www.facebook.com/profile.php?id=100064307757305&mibextid=abc') === 'https://www.facebook.com/profile.php?id=100064307757305');
  ok('usuario pelado -> facebook.com/usuario',
    normalizarFbProfile('danimarvis') === 'https://www.facebook.com/danimarvis');
  ok('vacío -> vacío (no se verifica)', normalizarFbProfile('') === '');

  guardarCuentas({
    modo: 'alternado',
    A: { profileDir: 'C:/a', debugPort: 9222, fbProfile: '61591067843509' },
    B: { profileDir: 'C:/b', debugPort: 9223, fbProfile: 'https://www.facebook.com/profile.php?id=100064307757305' },
  });
  const A = getAccountConfig('A');
  const B = getAccountConfig('B');
  ok('A guarda su perfil normalizado',
    A.fbProfile === 'https://www.facebook.com/profile.php?id=61591067843509', A.fbProfile);
  ok('B guarda su perfil normalizado',
    B.fbProfile === 'https://www.facebook.com/profile.php?id=100064307757305', B.fbProfile);

  // Un guardado que solo toca A no debe perder el perfil de B.
  const merged = guardarCuentas({ A: { label: 'nueva' } });
  ok('editar A conserva el perfil de B',
    merged.cuentas.B.fbProfile === 'https://www.facebook.com/profile.php?id=100064307757305', JSON.stringify(merged.cuentas.B));
  ok('sin perfil guardado no se verifica (string vacío)', getAccountConfig('A').fbProfile !== undefined);
}

console.log('\n6. nada de esto toca la config de publicación');
{
  const r = mergePublishConfig(
    { ai: { api_key: 'sk-de-prueba-que-si-sobrevive-0123456789' }, agenda: { auto: true, lote_desde: 'cursor' } },
    { cuentas: { modo: 'A', A: { label: 'x' } } },
  );
  ok('la API key sigue ahí', String(r.ai.api_key).startsWith('sk-de-prueba'), r.ai.api_key);
  ok('el cursor de agenda también', r.agenda.lote_desde === 'cursor', r.agenda.lote_desde);
}

closeDB();
rmSync(dir, { recursive: true, force: true });
console.log(fallos ? `\n${fallos} prueba(s) fallaron\n` : '\nTodo en verde\n');
process.exit(fallos ? 1 : 0);
