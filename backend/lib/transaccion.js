// Transacciones sobre el adaptador de la BD.
//
// Existe como módulo aparte para poder probar operaciones de negocio contra una
// base en memoria. La misma función se usa en producción y en esos tests.

/**
 * Ejecuta `fn` dentro de una transacción sobre `db`.
 *
 * Es sincrónico a propósito: Node no atiende otro request en medio de un handler
 * sincrónico, así que el aislamiento no depende de la concurrencia, sino de que un
 * error a mitad de camino no deje la base partida.
 *
 * Anida: sólo la llamada más externa abre y cierra la transacción. Si `fn` tira,
 * revierte el trabajo y propaga el error.
 *
 * `db.enTransaccion` identifica la transacción raíz para las llamadas anidadas.
 */
export function transaccion(db, fn) {
  const raiz = !db.enTransaccion;
  if (raiz) db.exec('BEGIN');
  db.enTransaccion = true;

  try {
    const salida = fn();
    if (raiz) {
      db.exec('COMMIT');
      db.guardar();
    }
    return salida;
  } catch (err) {
    if (raiz) {
      try { db.exec('ROLLBACK'); } catch { /* la transacción ya estaba caída */ }
    }
    throw err;
  } finally {
    db.enTransaccion = !raiz;
  }
}
