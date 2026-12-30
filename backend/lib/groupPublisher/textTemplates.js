import { isoLocal, localNow } from './util.js';

export function fillTemplateText(text, pub, referenceDate = localNow()) {
  const map = {
    '{FECHA}': isoLocal(referenceDate).slice(0, 10),
    '{NOMBRE}': pub?.product_name || '',
    '{PRECIO}': pub?.product_price ? `$${Number(pub.product_price).toLocaleString('es-CO')}` : '',
    '{PUBLISH_TEXT}': pub?.publish_text || '',
  };
  // Keep unresolved placeholders visible when their source data is absent.
  return Object.entries(map)
    .filter(([, value]) => value !== '')
    .reduce((acc, [key, value]) => acc.split(key).join(value), text || '');
}
