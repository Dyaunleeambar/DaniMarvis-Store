import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { getDB } from '../db/database.js';
import { publishToFacebook, publishToInstagram } from '../lib/facebook.js';
import { registrarPlan } from '../lib/plans.js';
import { advanceDestinos, catalogo, upsertCatalogo, peekDestinos } from '../lib/coordination.js';
import { transaccion } from '../db/database.js';
import { desvincularPublicacionEliminada } from '../lib/duplicarDia.js';

const router = Router();

function getPublicationProductIds(publication) {
  try {
    const ids = JSON.parse(publication.product_ids || '[]');
    if (Array.isArray(ids) && ids.length) return [...new Set(ids.filter(id => typeof id === 'string' && id.trim()))];
  } catch {}
  return publication.product_id ? [publication.product_id] : [];
}

function decoratePublication(publication) {
  if (!publication) return publication;
  try { publication.images = JSON.parse(publication.images || '[]'); } catch { publication.images = []; }
  publication.product_ids = getPublicationProductIds(publication);
  return publication;
}

function resolveSelectedProducts(db, body, allowOmitted = false) {
  body = body && typeof body === 'object' ? body : {};
  const hasProductIds = Object.prototype.hasOwnProperty.call(body, 'product_ids');
  const hasLegacyProductId = Object.prototype.hasOwnProperty.call(body, 'product_id');
  if (!hasProductIds && !hasLegacyProductId) {
    return allowOmitted ? { omitted: true } : { ids: [], rows: [] };
  }
  const value = hasProductIds ? body.product_ids : (body.product_id ? [body.product_id] : []);
  if (!Array.isArray(value) || value.some(id => typeof id !== 'string' || !id.trim())) {
    return { error: 'La selección de productos no es válida' };
  }
  const ids = [...new Set(value.map(id => id.trim()))];
  if (!ids.length) return { ids, rows: [] };

  const rows = db.prepare(`SELECT id, name FROM products WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids);
  if (rows.length !== ids.length) {
    return { error: 'Uno o más productos seleccionados ya no existen' };
  }
  return { ids, rows };
}

function productAssociation(ids, rows) {
  const names = new Map(rows.map(row => [row.id, row.name]));
  return {
    product_id: ids.length === 1 ? ids[0] : null,
    product_ids: JSON.stringify(ids),
    product_name: ids.length === 1 ? names.get(ids[0]) : ids.length ? `Lote de ${ids.length} productos` : '',
  };
}

function resolveGroupSearchQuery(value) {
  if (value === undefined) return { omitted: true };
  if (typeof value !== 'string') return { error: 'El criterio de búsqueda debe ser texto' };
  const query = value.trim();
  if (query.length > 100) return { error: 'El criterio de búsqueda no puede superar 100 caracteres' };
  if (/[\u0000-\u001f\u007f]/.test(query)) return { error: 'El criterio de búsqueda contiene caracteres no permitidos' };
  return { query };
}

function resolveAccountAssignment(body) {
  if (!Object.prototype.hasOwnProperty.call(body || {}, 'account_id')) return { omitted: true };
  const value = body.account_id;
  if (value === null || value === '') return { account_id: null };
  if (typeof value !== 'string' || !['A', 'B'].includes(value.trim().toUpperCase())) {
    return { error: 'La cuenta de publicación debe ser A o B' };
  }
  return { account_id: value.trim().toUpperCase() };
}

router.get('/', (req, res) => {
  const db = getDB();
  const publications = db.prepare(`
    SELECT p.*,
           COALESCE(pd.provider_id, '') AS provider_id,
           COALESCE(pr.name, '') AS provider_name,
           COALESCE(pd.category, '') AS category,
           COALESCE(pd.catalog_visible, 1) AS catalog_visible,
           COALESCE(pd.price, 0) AS price
    FROM publications p
    LEFT JOIN products pd ON pd.id = p.product_id
    LEFT JOIN providers pr ON pr.id = pd.provider_id
    ORDER BY p.publication_date DESC, p.sort_order ASC
  `).all();
  publications.forEach(decoratePublication);
  res.json(publications);
});

router.get('/:id', (req, res) => {
  const db = getDB();
  const pub = db.prepare('SELECT * FROM publications WHERE id = ?').get(req.params.id);
  if (!pub) return res.status(404).json({ error: 'Publicación no encontrada' });
  res.json(decoratePublication(pub));
});

router.post('/', (req, res) => {
  const db = getDB();
  const { publish_text, images, publication_date } = req.body;
  if (!publish_text) {
    return res.status(400).json({ error: 'El texto de publicación es obligatorio' });
  }

  const groupSearch = resolveGroupSearchQuery(req.body?.group_search_query);
  if (groupSearch.error) return res.status(400).json({ error: groupSearch.error });
  const account = resolveAccountAssignment(req.body);
  if (account.error) return res.status(400).json({ error: account.error });
  const selected = resolveSelectedProducts(db, req.body);
  if (selected.error) return res.status(400).json({ error: selected.error });
  const association = productAssociation(selected.ids, selected.rows);

  const id = uuid();
  const imagesStr = JSON.stringify(images || []);
  // UTC ISO, no 'YYYY-MM-DD HH:MM:SS' local: publication_date se compara contra
  // el reloj del disparador por fecha y contra published_at (que ya es UTC ISO).
  // El default anterior mezclaba los dos formatos.
  const date = publication_date || new Date().toISOString();
  const maxOrder = db.prepare('SELECT MAX(sort_order) as m FROM publications').get();
  const sortOrder = (maxOrder?.m ?? -1) + 1;

  db.prepare(
    'INSERT INTO publications (id, product_id, product_ids, group_search_query, product_name, publish_text, images, publication_date, sort_order, account_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, association.product_id, association.product_ids, groupSearch.query || '', association.product_name, publish_text, imagesStr, date, sortOrder, account.account_id || null);

  const created = db.prepare('SELECT * FROM publications WHERE id = ?').get(id);
  res.status(201).json(decoratePublication(created));
});

router.put('/:id', (req, res) => {
  const db = getDB();
  const existing = db.prepare('SELECT id FROM publications WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Publicación no encontrada' });

  const { publish_text, images, publication_date } = req.body;

  if (publish_text !== undefined && !publish_text) {
    return res.status(400).json({ error: 'El texto de publicación no puede estar vacío' });
  }

  const groupSearch = resolveGroupSearchQuery(req.body?.group_search_query);
  if (groupSearch.error) return res.status(400).json({ error: groupSearch.error });
  const account = resolveAccountAssignment(req.body);
  if (account.error) return res.status(400).json({ error: account.error });
  if (!groupSearch.omitted) {
    db.prepare("UPDATE publications SET group_search_query = ?, updated_at = datetime('now') WHERE id = ?")
      .run(groupSearch.query, req.params.id);
  }
  if (!account.omitted) {
    db.prepare("UPDATE publications SET account_id = ?, updated_at = datetime('now') WHERE id = ?")
      .run(account.account_id, req.params.id);
  }

  const selected = resolveSelectedProducts(db, req.body, true);
  if (selected.error) return res.status(400).json({ error: selected.error });
  if (!selected.omitted) {
    const association = productAssociation(selected.ids, selected.rows);
    db.prepare("UPDATE publications SET product_id = ?, product_ids = ?, product_name = ?, updated_at = datetime('now') WHERE id = ?")
      .run(association.product_id, association.product_ids, association.product_name, req.params.id);
  }

  if (publish_text !== undefined) {
    db.prepare("UPDATE publications SET publish_text = ?, updated_at = datetime('now') WHERE id = ?")
      .run(publish_text, req.params.id);
  }

  if (images !== undefined) {
    db.prepare("UPDATE publications SET images = ?, updated_at = datetime('now') WHERE id = ?")
      .run(JSON.stringify(images), req.params.id);
  }

  if (publication_date !== undefined) {
    // Cambiar la fecha acá también es un reprogramado: el horario anterior se
    // archiva para que el usuario no lo pierda de vista.
    registrarPlan(db, req.params.id, publication_date, 'editar');
    db.prepare("UPDATE publications SET publication_date = ?, updated_at = datetime('now') WHERE id = ?")
      .run(publication_date, req.params.id);
  }

  const updated = db.prepare('SELECT * FROM publications WHERE id = ?').get(req.params.id);
  res.json(decoratePublication(updated));
});

router.patch('/reorder', (req, res) => {
  const db = getDB();
  const { order } = req.body;
  if (!Array.isArray(order)) {
    return res.status(400).json({ error: 'Se esperaba un array order' });
  }
  for (let i = 0; i < order.length; i++) {
    db.prepare("UPDATE publications SET sort_order = ?, updated_at = datetime('now') WHERE id = ?").run(i, order[i]);
  }
  res.json({ message: 'Orden actualizado' });
});

router.post('/:id/publish', async (req, res) => {
  const db = getDB();
  const pub = db.prepare('SELECT * FROM publications WHERE id = ?').get(req.params.id);
  if (!pub) return res.status(404).json({ error: 'Publicación no encontrada' });

  const settings = db.prepare('SELECT publish_config FROM settings WHERE id = 1').get();
  let pc = {};
  try { pc = JSON.parse(settings.publish_config || '{}'); } catch {}
  const fb = pc.facebook || {};

  const { platform = 'facebook', scheduled_at } = req.body;
  const images = [];
  try { images.push(...JSON.parse(pub.images || '[]')); } catch {}

  if (scheduled_at) {
    const diffMs = new Date(scheduled_at).getTime() - Date.now();
    const minMs = 10 * 60 * 1000;
    const maxMs = 75 * 24 * 60 * 60 * 1000;
    if (diffMs < minMs) {
      return res.status(400).json({ error: 'Programá con al menos 10 minutos de anticipación' });
    }
    if (diffMs > maxMs) {
      return res.status(400).json({ error: 'Solo se puede programar hasta 75 días en el futuro' });
    }
  }

  try {
    let result;
    if (platform === 'instagram') {
      if (!images[0]) return res.status(400).json({ error: 'Instagram requiere al menos una imagen' });
      result = await publishToInstagram(fb.instagram_id, fb.access_token, {
        message: pub.publish_text,
        imageUrl: images[0]
      });
    } else {
      result = await publishToFacebook(fb.page_id, fb.access_token, {
        message: pub.publish_text,
        imageUrl: images[0] || null,
        scheduledAt: scheduled_at || null
      });
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Duplicar una publicación: crea una copia INDEPENDIENTE (mismo texto, imágenes y
 * producto) pero SIN grupos ni fecha, o sea como material de la biblioteca.
 *
 * Se guarda sin agendar a propósito: si la copia naciera con los mismos grupos y
 * la misma hora que la original, el disparador publicaría el mismo texto dos
 * veces en el mismo grupo, que es justo lo que Facebook penaliza. Así el usuario
 * abre el Planificador sobre la copia, le elige hora y grupos, y decide cuál de
 * las dos se queda.
 */
router.post('/:id/duplicate', (req, res) => {
  const db = getDB();
  const orig = db.prepare('SELECT * FROM publications WHERE id = ?').get(req.params.id);
  if (!orig) return res.status(404).json({ error: 'Publicación no encontrada' });

  const id = uuid();
  db.prepare(`
    INSERT INTO publications (id, product_id, product_ids, group_search_query, product_name, publish_text, images, publication_date, account_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, orig.product_id, orig.product_ids || '[]', orig.group_search_query || '', orig.product_name, orig.publish_text,
    orig.images || '[]', new Date().toISOString(), orig.account_id || null);

  const copy = db.prepare('SELECT * FROM publications WHERE id = ?').get(id);
  res.status(201).json(decoratePublication(copy));
});

router.post('/:id/duplicate-schedules', async (req, res) => {
  const db = getDB();
  const orig = db.prepare('SELECT * FROM publications WHERE id = ?').get(req.params.id);
  if (!orig) return res.status(404).json({ error: 'Publicación no encontrada' });

  const { schedules, rotate_groups } = req.body || {};
  if (!Array.isArray(schedules) || schedules.length < 1 || schedules.length > 100) {
    return res.status(400).json({ error: 'Indicá entre 1 y 100 horarios para duplicar la publicación' });
  }
  if (typeof rotate_groups !== 'boolean') {
    return res.status(400).json({ error: 'Indicá si los duplicados deben rotar grupos o conservar los destinos originales' });
  }

  const seen = new Set();
  const normalizedSchedules = [];
  for (const schedule of schedules) {
    const date = new Date(String(schedule?.scheduled_at || ''));
    if (Number.isNaN(date.getTime())) {
      return res.status(400).json({ error: 'Hay un horario inválido' });
    }
    if (date.getTime() <= Date.now()) {
      return res.status(400).json({ error: 'No se puede duplicar una publicación en una fecha u hora ya pasada' });
    }
    const iso = date.toISOString();
    if (seen.has(iso)) {
      return res.status(400).json({ error: 'No puedes agregar el mismo horario más de una vez' });
    }
    seen.add(iso);
    normalizedSchedules.push(iso);
  }

  let rotation = [];
  if (rotate_groups) {
    try {
      const peek = await peekDestinos(normalizedSchedules.length);
      rotation = Array.isArray(peek?.grupos) ? peek.grupos : [];
    } catch (err) {
      return res.status(502).json({ error: 'No se pudo obtener la rotación de grupos: ' + err.message });
    }
    if (rotation.length < normalizedSchedules.length) {
      return res.status(400).json({
        error: `Solo hay ${rotation.length} grupo(s) disponibles para ${normalizedSchedules.length} horario(s)`,
      });
    }
  }

  const vivos = rotate_groups ? [] : db.prepare(`
    SELECT group_name, group_url, variant_index, variant_text, images, pending_approval
    FROM publication_queue
    WHERE publication_id = ? AND status IN ('pending', 'published')
    ORDER BY scheduled_at ASC, created_at ASC
  `).all(orig.id);

  const copies = [];
  try {
    transaccion(db, () => {
      for (let index = 0; index < normalizedSchedules.length; index++) {
        const iso = normalizedSchedules[index];
        const copyId = uuid();
        db.prepare(`
          INSERT INTO publications (id, product_id, product_ids, group_search_query, product_name, publish_text, images, publication_date, account_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(copyId, orig.product_id, orig.product_ids || '[]', orig.group_search_query || '',
          orig.product_name, orig.publish_text, orig.images || '[]', iso, orig.account_id || null);

        if (rotate_groups) {
          const group = rotation[index];
          db.prepare(`
            INSERT INTO publication_queue
              (id, publication_id, group_name, group_url, status, scheduled_at,
               variant_index, variant_text, images, pending_approval)
            VALUES (?, ?, ?, ?, 'pending', ?, 0, '', NULL, 0)
          `).run(uuid(), copyId, group.name, group.url || '', iso);
          copies.push({ id: copyId, scheduled_at: iso, group_name: group.name, rotated: true });
        } else {
          for (const destination of vivos) {
            db.prepare(`
              INSERT INTO publication_queue
                (id, publication_id, group_name, group_url, status, scheduled_at,
                 variant_index, variant_text, images, pending_approval)
              VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)
            `).run(uuid(), copyId, destination.group_name, destination.group_url,
              iso, destination.variant_index ?? 0, destination.variant_text || '',
              destination.images || '[]', destination.pending_approval ?? 0);
          }
          copies.push({
            id: copyId,
            scheduled_at: iso,
            destinations: vivos.length,
            rotated: false,
          });
        }
      }
    });
  } catch (err) {
    return res.status(500).json({ error: 'No se pudieron crear los duplicados: ' + err.message });
  }

  if (rotate_groups) {
    try {
      await advanceDestinos(normalizedSchedules.length);
    } catch (err) {
      // El batch ya quedó creado. El cursor puede ponerse al día al repetir la
      // rotación; no revertimos copias ya confirmadas.
      console.error('[Publications] No se pudo avanzar el cursor de rotación:', err);
    }
  }

  res.status(201).json({ copies, total: copies.length });
});

/**
 * Planificar una publicación en una franja: crea una COPIA agendada, con sus
 * propios destinos, y deja la original exactamente como estaba.
 *
 * Esto es lo que usa "Distribuir en el día". Antes esa acción movía la
 * publicación con un UPDATE, así que al repetirla pisaba la distribución
 * anterior y el usuario perdía de vista los horarios que ya había probado.
 *
 * Con un clon por distribución cada franja queda como un evento propio del
 * calendario: se ven todas a la vez, se pueden publicar por separado y la que
 * no sirva se borra con el ícono de papelera. Igual que con Duplicar, el
 * contenido va a los mismos grupos, así que el usuario decide cuál se queda.
 *
 * Los destinos que se copian son los VIVOS de la original (pending y
 * published). Los que fallaron, se cancelaron o se archivaron no se arrastran:
 * quedaron atrás a propósito y el usuario los sigue teniendo a la vista en el
 * detalle de la original.
 */
router.post('/:id/planificar', async (req, res) => {
  const db = getDB();
  const orig = db.prepare('SELECT * FROM publications WHERE id = ?').get(req.params.id);
  if (!orig) return res.status(404).json({ error: 'Publicación no encontrada' });

  const fecha = new Date(String(req.body?.fecha || ''));
  if (Number.isNaN(fecha.getTime())) {
    return res.status(400).json({ error: 'La fecha de la franja no es válida' });
  }
  const iso = fecha.toISOString();

  // Modo rotación: la copia va a UN solo grupo del catálogo, elegido por el
  // frontend (GET /api/agenda/rotacion-grupos). Así cada copia de la franja cae
  // en un grupo distinto en vez de repetir los de la original. Sin `grupo_id`
  // se mantiene el comportamiento de siempre (copiar los destinos vivos).
  const grupoId = typeof req.body?.grupo_id === 'string' ? req.body.grupo_id : '';
  if (grupoId) {
    let grupo = db.prepare('SELECT id, name, url FROM facebook_groups WHERE id = ?').get(grupoId);
    // En B el catálogo no vive en su base: sale de A. Se espeja una vez y queda.
    if (!grupo) {
      try {
        const cat = await catalogo();
        upsertCatalogo(cat?.grupos || []);
        grupo = db.prepare('SELECT id, name, url FROM facebook_groups WHERE id = ?').get(grupoId);
      } catch { /* si A no responde, se reporta abajo */ }
    }
    if (!grupo) return res.status(400).json({ error: 'El grupo de rotación no existe' });

    const id = uuid();
    db.prepare(`
      INSERT INTO publications (id, product_id, product_ids, group_search_query, product_name, publish_text, images, publication_date, account_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, orig.product_id, orig.product_ids || '[]', orig.group_search_query || '', orig.product_name, orig.publish_text, orig.images || '[]', iso, orig.account_id || null);

    // variant_text e images en blanco/NULL para que el publicador herede el
    // texto y las imágenes de la publicación (COALESCE pq.images, p.images).
    db.prepare(`
      INSERT INTO publication_queue
        (id, publication_id, group_name, group_url, status, scheduled_at,
         variant_index, variant_text, images, pending_approval)
      VALUES (?, ?, ?, ?, 'pending', ?, 0, '', NULL, 0)
    `    ).run(uuid(), id, grupo.name, grupo.url || '', iso);

    // El grupo del catálogo queda consumido: avanza el cursor compartido para
    // que la próxima copia (la publique A o B) siga por el siguiente, sin
    // importar quién tenga el turno. `rotacion-grupos` da la misma secuencia.
    try { await advanceDestinos(1); } catch { /* si A no responde, el cursor local igual quedó */ }

    const copy = db.prepare('SELECT * FROM publications WHERE id = ?').get(id);
    return res.status(201).json({ ...decoratePublication(copy), destinos: 1 });
  }

  const vivos = db.prepare(`
    SELECT group_name, group_url, variant_index, variant_text, images, pending_approval
    FROM publication_queue
    WHERE publication_id = ? AND status IN ('pending', 'published')
    ORDER BY scheduled_at ASC, created_at ASC
  `).all(orig.id);

  const id = uuid();
  db.prepare(`
    INSERT INTO publications (id, product_id, product_ids, group_search_query, product_name, publish_text, images, publication_date, account_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, orig.product_id, orig.product_ids || '[]', orig.group_search_query || '', orig.product_name, orig.publish_text, orig.images || '[]', iso, orig.account_id || null);

  for (const v of vivos) {
    db.prepare(`
      INSERT INTO publication_queue
        (id, publication_id, group_name, group_url, status, scheduled_at,
         variant_index, variant_text, images, pending_approval)
      VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)
    `).run(uuid(), id, v.group_name, v.group_url, iso,
      v.variant_index ?? 0, v.variant_text || '', v.images || '[]', v.pending_approval ?? 0);
  }

  const copy = db.prepare('SELECT * FROM publications WHERE id = ?').get(id);
  res.status(201).json({ ...decoratePublication(copy), destinos: vivos.length });
});

router.delete('/:id', (req, res) => {
  const db = getDB();
  const existing = db.prepare('SELECT id FROM publications WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Publicación no encontrada' });

  try {
    transaccion(db, () => {
      // Los destinos se borran junto con la publicación: si quedaran en la cola,
      // el worker legado los tomaría igual y publicaría un post huérfano.
      db.prepare('DELETE FROM publication_queue WHERE publication_id = ?').run(req.params.id);
      db.prepare('DELETE FROM publication_plans WHERE publication_id = ?').run(req.params.id);
      desvincularPublicacionEliminada(db, req.params.id);
      db.prepare('DELETE FROM publications WHERE id = ?').run(req.params.id);
    });
  } catch (err) {
    return res.status(500).json({ error: `No se pudo eliminar la publicación: ${err.message}` });
  }
  res.json({ message: 'Publicación eliminada' });
});

export default router;
