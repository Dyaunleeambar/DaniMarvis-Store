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

function extractProductData(description) {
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

  return `Genera un flyer publicitario profesional para DaniMarvis-Store.

DATOS DEL PRODUCTO — fuente de verdad; conservarlos sin variar:
Nombre del producto: ${displayName}
${brand ? `Marca: ${brand}\n` : 'Marca: no especificada en la ficha; no inferirla.\n'}Categoría: ${String(product.category || '').trim() || 'No especificada; no inferirla.'}
Características:
${featureBlock}
Precio: ${formatPrice(product.price)}
${supplierCode
    ? `Código del proveedor: ${supplierCode} (usar únicamente como código visual; no incluirlo en el nombre del producto).`
    : 'No hay código de proveedor al final del nombre; no inventar ni reservar espacio para uno.'}
${normalizeWarranty(product.warranty)}
Envío: ${getShippingInstruction(product.provider_name)}
Condición: Producto Nuevo.
Contacto WhatsApp:
${contacts}

REFERENCIAS:
- Usa la imagen del producto y el logo oficial de DaniMarvis Store que se adjuntan como referencias.
- Conserva fielmente la forma, proporciones, materiales, colores, controles, accesorios y embalaje del producto.
- Usa el logo oficial sin modificaciones, manteniendo sus proporciones, colores y elementos.

FORMATO Y COMPOSICIÓN:
- Flyer vertical 4:5.
- Adapta la composición al producto. Jerarquía visual: producto → marca → nombre/categoría → información esencial → precio y contacto → datos secundarios.
- El producto es protagonista y debe ocupar aproximadamente el 40-55 % del flyer.
- Coloca el logo en la esquina superior izquierda, visible pero sin competir con el producto.
- ${supplierCode ? `Coloca el código ${supplierCode} pequeño, minimalista y sutil en la esquina superior derecha.` : 'No reserves espacio para un código de proveedor.'}
- Coloca el nombre debajo del logo y encima de las características. Ajusta la composición si hace falta, sin tapar ni reducir visualmente el producto.
- El nombre va en mayúsculas, con tipografía sans serif condensada tipo Bebas Neue y acabado metálico plateado/cromado con reflejos sutiles. Este acabado se aplica solo al nombre.
- Muestra como máximo los siete primeros datos de la lista de características proporcionada, respetando su orden. No agregues datos posteriores ni inventes otros.
- Ubica los bullets en una columna exclusiva a la izquierda del producto, claramente separada de su silueta y sin superponerse al producto. Centra verticalmente la columna en el espacio entre el título y el precio, dejando márgenes visibles arriba, abajo y entre texto e imagen.
- Reduce cada bullet a la expresión más breve que conserve su sentido. Puedes quitar palabras introductorias redundantes, pero conserva fielmente cada dato, nombre, cifra y unidad; no cambies ni infieras características.
- Usa un icono lineal blanco, minimalista y pertinente por bullet. Mantén cada línea breve y legible; si no cabe con claridad, simplifica su redacción sin perder el dato antes de reducir el tamaño o acercarla al producto.
- El precio debe ser grande, muy legible y dorado metálico. Escríbelo exactamente como se indica, sin etiquetas previas.
- El footer tiene exactamente dos líneas informativas. En la primera, coloca el precio a la izquierda y, en la misma línea horizontal, a la derecha el icono lineal blanco de WhatsApp con los dos números indicados apilados verticalmente.
- No incluyas texto de CTA, frases de compra, eslóganes ni texto entre el precio y el contacto. El icono de WhatsApp y los números son el único llamado a la acción; junto a ellos no debe aparecer ningún texto adicional.
- En la segunda línea del footer coloca módulos compactos con garantía, envío confirmado y el texto exacto "Producto Nuevo". Usa iconos lineales blancos pequeños y separadores verticales finos.
- Reserva aproximadamente 15-20 % del espacio para precio y contacto y 10-15 % para características; mantén los datos secundarios compactos.
- Conserva márgenes, alineación y espacios amplios; evita saturar el diseño.

ESTILO VISUAL:
- Fondo de estudio en tonos carbón, grafito y negro, con textura ahumada sutil y transición discreta entre pared y suelo.
- Mantén el fondo ligeramente aclarado respecto al negro para conservar contraste. Añade luz cálida tenue dorada o ámbar cerca del suelo y detrás del producto, como iluminación ambiental, sin marco ni resplandor exagerado.
- Separa el producto del fondo para distinguir claramente sus bordes, materiales y silueta.
- Usa blanco para el texto técnico y la información secundaria. Reserva el dorado metálico para el precio y detalles de valor. El naranja solo puede aparecer en la iluminación ambiental, nunca en textos ni iconos.

RESTRICCIONES Y VERIFICACIÓN:
- No inventes ni alteres características, precio, código, garantía, zonas de envío, contactos ni accesorios.
- "Producto Nuevo" es un dato fijo para todos los productos y debe aparecer siempre en la segunda línea del footer; no inferirlo de disponibilidad o estado activo.
- No generes frases de CTA, compra ni eslóganes; el contacto visual se limita al icono de WhatsApp y los dos números indicados.
- Comprueba que todos los textos sean exactos y legibles, el código (si existe) sea correcto, el logo permanezca intacto y no haya sellos grandes ni cajas verdes de WhatsApp.`;
}
