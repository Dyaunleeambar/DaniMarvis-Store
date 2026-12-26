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
  const match = rawName.match(/\s+\((VL|MM|GE|MP)\)\s*$/iu);
  return {
    displayName: match ? rawName.slice(0, match.index).trim() : rawName,
    supplierCode: match ? match[1].toUpperCase() : '',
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
  if (!supplierCode) {
    throw new Error('El nombre del producto debe terminar con el código de proveedor (VL), (MM), (GE) o (MP) para generar el flyer.');
  }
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
Código de proveedor obligatorio: ${supplierCode}. Reproducirlo exactamente; no omitirlo ni sustituirlo.
${normalizeWarranty(product.warranty)}
${getShippingInstruction(product.provider_name)}
Producto Nuevo.
WhatsApp:
${contacts}

DISEÑO:
- Vertical 4:5; producto protagonista (40-55%). Conserva fielmente su forma, proporciones, materiales, colores, controles y accesorios reales.
- Logo oficial intacto, sin recrearlo, arriba a la izquierda.
- OBLIGATORIO: imprime “${supplierCode}” legible y pequeño arriba a la derecha, nunca junto al nombre.
- Nombre debajo del logo, en mayúsculas, condensado tipo Bebas Neue y cromado plateado (acabado solo para el nombre).
- Usa solo los 7 primeros bullets, en orden. Resume cada uno al mínimo legible sin perder sentido ni cambiar nombres, cifras o unidades. Un icono lineal blanco por bullet; no inventes datos.
- Entre el título y el footer, compón DOS columnas fijas, siempre lado a lado: bloque de bullets a la izquierda y producto a la derecha. Centra verticalmente los bullets respecto al producto; nunca los pongas encima o debajo de él.
- Los bullets pueden ocupar varias líneas, pero solo dentro de su columna. Conserva espacio visible entre columnas; no invadas ni superpongas el área del producto o el footer, y no pongas el precio en la columna de bullets.
- REGLA CRÍTICA: el precio exacto aparece UNA SOLA VEZ en toda la imagen, únicamente en la primera línea del footer. No lo repitas junto al producto, encima del footer, en una etiqueta, sello, cartel ni otra zona.
- Footer inferior con EXACTAMENTE 2 líneas horizontales. Línea 1: solo el precio, grande y dorado, a la izquierda; a la derecha, en la misma línea, icono blanco de WhatsApp y los 2 números apilados. Precio y CTA comparten esta línea.
- Línea 2: solo garantía, envío confirmado y “Producto Nuevo”, en tres módulos compactos con iconos blancos y separadores finos. No repetir precio, icono de WhatsApp ni teléfonos en esta línea.
- Sin rótulos del bloque de datos, CTA escrito, frases de compra, eslóganes ni texto junto al icono de WhatsApp. Mantén márgenes y aire; no satures.

ESTILO:
- Fondo gris grafito neutro dominante, humo suave y transición pared-suelo; debe percibirse gris, no negro puro.
- Acento ámbar tenue y pequeño, solo en una esquina superior. Resto en grises neutros; sin luz naranja detrás ni debajo del producto.
- Sin halos grandes, llamas, chispas, niebla o degradados cálidos ni reflejos naranjas en el suelo. Conserva contraste y colores reales.
- Blanco para datos; dorado solo para el precio. Naranja solo para el acento tenue.

Verifica legibilidad y exactitud. No inventes precio, características, código, garantía, envío, contactos ni accesorios. “Producto Nuevo” siempre aparece. Sin sellos grandes ni cajas verdes de WhatsApp.`;
}
