import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.DANIMARVIS_DB || path.join(__dirname, '..', 'danimarvis.db');
const BACKUPS_DIR = path.join(__dirname, '..', 'backups');

// Las tablas NO se listan a mano: se leen de la base. La lista fija que había
// antes se quedó atrás y se comía el.facebook_groups, los rankings, los estilos
// de proveedor, las rutinas de página y todo lo que se agregara después, sin
// avisar: esas tablas no se restauraban y quedaban con los datos del momento.
// Ahora sale todo lo que exista, que es lo que significa "restaurar".

function resolveSource(arg) {
  if (!arg) {
    if (!fs.existsSync(BACKUPS_DIR)) return null;
    const dirs = fs.readdirSync(BACKUPS_DIR)
      .filter(f => /^danimarvis-\d{4}-\d{2}-\d{2}/.test(f))
      .map(f => path.join(BACKUPS_DIR, f))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    if (dirs.length) return { jsonPath: path.join(dirs[0], 'danimarvis.json'), imagesDir: path.join(dirs[0], 'uploads'), label: path.basename(dirs[0]) };
    return null;
  }
  const p = path.resolve(arg);
  if (!fs.existsSync(p)) return null;
  if (fs.statSync(p).isDirectory()) {
    const jsonPath = path.join(p, 'danimarvis.json');
    return fs.existsSync(jsonPath)
      ? { jsonPath, imagesDir: path.join(p, 'uploads'), label: path.basename(p) }
      : null;
  }
  return { jsonPath: p, imagesDir: null, label: path.basename(p) };
}

const src = resolveSource(process.argv[2]);
if (!src) {
  console.error('No se encontró respaldo. Uso: node restore-backup.mjs [ruta-del-backup.json | carpeta-de-backup]');
  console.error('Sin argumento restaura el respaldo más reciente de backend/backups/');
  process.exit(1);
}

const data = JSON.parse(fs.readFileSync(src.jsonPath, 'utf8'));
const db = new Database(DB_PATH, { fileMustExist: true });
db.pragma('busy_timeout = 5000');
const backupPath = `${DB_PATH}.pre-restore-${Date.now()}-${randomUUID()}.db`;
const quoteIdentifier = (identifier) => `"${String(identifier).replace(/"/g, '""')}"`;

try {
  const originalCounts = new Map(
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map(({ name }) => [name, db.prepare(`SELECT COUNT(*) AS c FROM ${quoteIdentifier(name)}`).get().c]),
  );
  await db.backup(backupPath);

  const snapshot = new Database(backupPath, { fileMustExist: true });
  try {
    const journalMode = snapshot.pragma('journal_mode = DELETE', { simple: true });
    if (journalMode !== 'delete') {
      throw new Error(`La copia previa sigue dependiendo de WAL: ${journalMode}`);
    }
    if (snapshot.pragma('integrity_check', { simple: true }) !== 'ok') {
      throw new Error('La copia de seguridad previa a la restauración no pasó integrity_check');
    }
    for (const [table, count] of originalCounts) {
      const savedCount = snapshot.prepare(`SELECT COUNT(*) AS c FROM ${quoteIdentifier(table)}`).get().c;
      if (savedCount !== count) {
        throw new Error(`La copia previa no coincide en ${table}: ${savedCount} de ${count} filas`);
      }
    }
  } finally {
    snapshot.close();
  }
  console.log('Copia de seguridad previa verificada:', backupPath);

  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map(({ name }) => name);
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      for (const table of tables) {
        if (!Array.isArray(data[table])) continue;
        const rows = data[table];
        const quotedTable = quoteIdentifier(table);
        const columns = new Set(db.prepare(`PRAGMA table_info(${quotedTable})`).all().map(column => column.name));

        // Las tablas vacías del respaldo también se limpian para restaurar la foto exacta.
        db.prepare(`DELETE FROM ${quotedTable}`).run();
        const statements = new Map();
        let restored = 0;
        for (const row of rows) {
          const keys = Object.keys(row).filter(key => columns.has(key));
          if (!keys.length) continue;
          const signature = keys.join('\u0000');
          let entry = statements.get(signature);
          if (!entry) {
            const quotedColumns = keys.map(quoteIdentifier).join(', ');
            const placeholders = keys.map(() => '?').join(', ');
            entry = {
              insert: db.prepare(`INSERT INTO ${quotedTable} (${quotedColumns}) VALUES (${placeholders})`),
              keys,
            };
            statements.set(signature, entry);
          }
          entry.insert.run(...entry.keys.map(key => row[key] ?? null));
          restored++;
        }
        console.log(`Restaurados ${restored} registros en ${table}`);
      }
    })();
  } finally {
    db.pragma('foreign_keys = ON');
  }
} finally {
  db.close();
}

if (src.imagesDir && fs.existsSync(src.imagesDir)) {
  const uploadsDir = path.join(__dirname, '..', 'uploads');
  fs.cpSync(src.imagesDir, uploadsDir, { recursive: true });
  const count = fs.readdirSync(uploadsDir).length;
  console.log(`Imágenes restauradas: ${count}`);
} else {
  // Los respaldos nuevos no traen copia de `uploads/`: las imágenes están en
  // Drive como espejo y copiar 1.7 GB dentro del respaldo local las duplicaba
  // sin proteger nada. Si faltan imágenes, se recuperan de Drive.
  console.log('Este respaldo no trae imágenes: están en Drive (DaniMarvisStore/uploads).');
}
console.log('Respaldo aplicado:', src.label);
