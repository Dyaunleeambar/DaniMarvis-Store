import { obtenerZonasEnvio } from './publicationTextTemplates.js';

const CONTACT_PHONES = '+53 53760493 / +53 54115666';

function stripBullet(text) {
  return String(text || '')
    .replace(/^\s*(?:(?:💥|‼️|✅|🔹|➡️|•|-)\s*)+/u, '')
    .trim();
}

function startsWithBullet(text) {
  return /^\s*(?:💥|‼️|✅|🔹|➡️|•|-)\s*/u.test(text);
}

function extractCodeAndName(name) {
  const rawName = String(name || '').trim();
  const match = rawName.match(/\s+\(([A-Z]{1,5})\)\s*$/u);
  return {
    displayName: match ? rawName.slice(0, match.index).trim() : rawName,
    supplierCode: match ? match[1] : '',
  };
}

export function extractProductData(description) {
  const text = String(description || '');
  const sectionMatch = text.match(/caracter[ií]sticas esenciales\s*:/i);
  const brandMatch = text.match(/^\s*(?:💥\s*)?marca(?:\s*\/\s*modelo)?\s*:\s*(.+?)\s*$/imu);
  const brand = brandMatch?.[1]?.trim() || '';
  const features = [];

  if (sectionMatch) {
    const section = text.slice(sectionMatch.index + sectionMatch[0].length);
    const lines = section.split(/\r?\n/);
    const hasBullets = lines.some(startsWithBullet);
    for (const rawLine of lines) {
      const line = stripBullet(rawLine);
      if (!line || /^garant[ií]a\b/i.test(line) || /^marca(?:\s*\/\s*modelo)?\s*:/i.test(line)) continue;
      if (!hasBullets || startsWithBullet(rawLine) || !features.length) {
        features.push(line);
      } else {
        features[features.length - 1] += ` ${line}`;
      }
    }
  }

  return { brand, features: features.slice(0, 7) };
}

function normalizeWarranty(value) {
  const raw = String(value || '').trim();
  const normalized = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  if (!raw || /^no\s+tien(?:e)?(?:\s+garantia)?[.!]?$/.test(normalized)) {
    return 'Garantía de Calidad';
  }

  if (/^garant[ií]a\s+de\s+calidad[.!]?$/i.test(raw)) {
    return 'Garantía de Calidad';
  }

  const period = raw.replace(/^garant[ií]a(?:\s+de)?\s*:?\s*/i, '').trim();
  return `Garantía de ${period || raw}`;
}

function formatPrice(value) {
  const price = Number(value);
  if (!Number.isFinite(price) || price < 0) {
    throw new Error('El producto no tiene un precio válido para generar el prompt.');
  }
  return `$${new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(price)} USD`;
}

function getShippingInstruction(providerName) {
  if (!providerName) {
    return 'No hay proveedor o zona de envío confirmada; no incluir información de envío ni inventar destinos.';
  }

  const zones = obtenerZonasEnvio(providerName);
  return zones
    ? `Envío Gratis a ${zones}.`
    : `No hay una zona de envío configurada para "${providerName}"; no incluir información de envío ni inventar destinos.`;
}

function formatPhones(value) {
  const source = value ? String(value) : CONTACT_PHONES;
  const phones = source
    .split(/\s*(?:\/|,|\||;|\r?\n)\s*/)
    .map(phone => phone.trim())
    .filter(phone => /^\+?[\d\s().-]+$/.test(phone) && phone.replace(/\D/g, '').length >= 8);
  const selectedPhones = phones.length >= 2 ? phones.slice(0, 2) : CONTACT_PHONES.split(' / ');
  return selectedPhones.map(phone => `- ${phone}`).join('\n');
}

export function buildAdvertisingPrompt(product, options = {}) {
  if (!product || !String(product.name || '').trim()) {
    throw new Error('El producto no tiene nombre para generar el prompt.');
  }

  const { displayName, supplierCode } = extractCodeAndName(product.name);
  const { brand, features } = extractProductData(product.description);
  const featureBlock = features.length
    ? features.map(feature => `- ${feature}`).join('\n')
    : 'No hay características listadas en la ficha; no inventar especificaciones.';
  const contacts = formatPhones(options.whatsappPhones);

  return `Crea un flyer DaniMarvis-Store con las imágenes adjuntas del producto y del logo oficial.

DATOS VERIFICADOS — no inventar ni alterar:
Producto: ${displayName}
${brand ? `Marca: ${brand}\n` : ''}Características (solo los 7 primeros bullets, en orden):
${featureBlock}
Precio exacto: ${formatPrice(product.price)}
${supplierCode
    ? `Código proveedor: ${supplierCode} (solo esquina superior derecha; nunca en el nombre).`
    : 'Sin código de proveedor; omitirlo.'}
${normalizeWarranty(product.warranty)}
${getShippingInstruction(product.provider_name)}
Producto Nuevo.
WhatsApp:
${contacts}

DISEÑO:
- Vertical 4:5; producto protagonista (40-55%). Conserva fielmente su forma, proporciones, materiales, colores, controles y accesorios reales.
- Logo oficial intacto, sin recrearlo, arriba a la izquierda.
- ${supplierCode ? `Código ${supplierCode} pequeño y sutil arriba a la derecha.` : 'Sin código: no reservar espacio.'}
- Nombre debajo del logo, en mayúsculas, condensado tipo Bebas Neue y cromado plateado (acabado solo para el nombre).
- Usa solo los 7 primeros bullets, en orden. Resume cada uno al mínimo legible sin perder sentido ni cambiar nombres, cifras o unidades. Un icono lineal blanco por bullet; no inventes datos.
- Coloca los bullets en una columna izquierda bajo el título, con espacio visible respecto al producto. Nunca cubras su silueta ni invadas el footer; no pongas el precio en esta columna.
- REGLA CRÍTICA: el precio exacto aparece UNA SOLA VEZ en toda la imagen, únicamente en la primera línea del footer. No lo repitas junto al producto, encima del footer, en una etiqueta, sello, cartel ni otra zona.
- Footer inferior con EXACTAMENTE 2 líneas horizontales. Línea 1: solo el precio, grande y dorado, a la izquierda; a la derecha, en la misma línea, icono blanco de WhatsApp y los 2 números apilados. Precio y CTA comparten esta línea.
- Línea 2: solo garantía, envío confirmado y “Producto Nuevo”, en tres módulos compactos con iconos blancos y separadores finos. No repetir precio, icono de WhatsApp ni teléfonos en esta línea.
- Sin rótulos del bloque de datos, CTA escrito, frases de compra, eslóganes ni texto junto al icono de WhatsApp. Mantén márgenes y aire; no satures.

ESTILO:
- Fondo carbón/grafito/negro, humo sutil y transición pared-suelo. Luz ámbar tenue ambiental detrás y bajo el producto; silueta bien separada.
- Blanco para datos, dorado solo para el precio único del footer y naranja solo para la luz.

Verifica legibilidad y exactitud. No inventes precio, características, código, garantía, envío, contactos ni accesorios. “Producto Nuevo” siempre aparece. Sin sellos grandes ni cajas verdes de WhatsApp.`;
}
