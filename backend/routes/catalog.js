import { Router } from 'express';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { getDB } from '../db/database.js';
import { buildCatalogHtml } from '../lib/catalogGenerator.js';
import { getUploadsDir } from '../lib/accountConfig.js';
import { CatalogPublishError, publishCatalog } from '../lib/catalogPublisher.js';

const router = Router();
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
let publishing = false;

router.post('/preview', async (req, res) => {
  const { ids } = req.body || {};
  if (!Array.isArray(ids) || ids.length > 5000 || ids.some(id => typeof id !== 'string' || !id.trim())) {
    return res.status(400).json({ error: 'La vista previa debe contener hasta 5000 identificadores válidos' });
  }

  const selectedIds = new Set(ids);
  const db = getDB();
  const products = db.prepare(`
    SELECT p.*, pr.name as provider_name
    FROM products p
    LEFT JOIN providers pr ON pr.id = p.provider_id
    WHERE p.status = 'active'
    ORDER BY p.category, p.name
  `).all();
  const activeIds = new Set(products.map(product => product.id));
  if ([...selectedIds].some(id => !activeIds.has(id))) {
    return res.status(409).json({ error: 'La selección cambió o contiene productos inactivos; recarga el catálogo e inténtalo de nuevo' });
  }

  try {
    const html = await buildCatalogHtml(products, getUploadsDir(), {
      copyLocalImages: false,
      editorialSelectionIds: [...selectedIds],
    });
    res.json({ html, products_count: products.length, selected_count: selectedIds.size });
  } catch (err) {
    console.error('[Catalog] Error al preparar vista previa:', err);
    res.status(500).json({ error: 'No se pudo preparar la vista previa: ' + err.message });
  }
});

router.post('/publish', async (req, res) => {
  if (publishing) {
    return res.status(409).json({ error: 'Ya hay una publicación del catálogo en curso.' });
  }

  publishing = true;
  try {
    const result = await publishCatalog(REPO_ROOT);
    res.json({
      message: 'El catálogo se envió a GitHub correctamente.',
      ...result,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Catalog] Error al publicar en GitHub:', message);
    const status = err instanceof CatalogPublishError ? err.status : 500;
    res.status(status).json({
      error: message,
      ...(err instanceof CatalogPublishError && err.committed
        ? { committed: true, commit: err.commit, branch: err.branch }
        : {}),
    });
  } finally {
    publishing = false;
  }
});

export default router;
