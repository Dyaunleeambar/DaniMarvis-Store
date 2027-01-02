const CATALOGO_URL = 'https://dyaunleeambar.github.io/DaniMarvis-Store/public-catalog/';
const WHATSAPP = '+53 53760493 / +53 54115666';

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function obtenerZonasEnvio(providerName) {
  const provider = normalizeText(providerName);
  if (provider.includes('erika') || provider.includes('melanie')) {
    return 'Matanzas, Cienfuegos y Villa Clara';
  }
  if (provider.includes('lorena') || provider.includes('pascua')) {
    return 'Matanzas y Cienfuegos';
  }
  return null;
}

function zonasPorProveedor(providerName) {
  const zones = obtenerZonasEnvio(providerName);
  if (!zones) {
    throw new Error(`No hay zonas de envío configuradas para el proveedor "${providerName || 'desconocido'}".`);
  }
  return zones;
}

function categoriaInfo(category) {
  const raw = String(category || '').trim();
  const normalized = normalizeText(raw);
  if (/nevera|refrigerador/.test(normalized)) {
    return { key: 'refrigeradores', label: 'REFRIGERADORES Y NEVERAS', emoji: '❄️', tags: ['#Neveras', '#Refrigeradores'] };
  }
  if (/smart\s*tv|televisor|television/.test(normalized)) {
    return { key: 'smart-tv', label: 'SMART TV', emoji: '📺', tags: ['#SmartTV', '#Tecnologia'] };
  }
  if (/lavadora|secadora/.test(normalized)) {
    return { key: 'lavadoras', label: 'LAVADORAS Y SECADORAS', emoji: '🧺', tags: ['#Lavadoras'] };
  }
  if (/ventilador/.test(normalized)) {
    return { key: 'ventiladores', label: 'VENTILADORES', emoji: '🌀', tags: ['#Ventiladores'] };
  }
  if (/bicicleta|bicimoto|movilidad/.test(normalized)) {
    return { key: 'movilidad', label: 'MOVILIDAD', emoji: '🚲', tags: ['#Movilidad'] };
  }
  if (/solar|energia|bateria|ecoflow|bluetti/.test(normalized)) {
    return { key: 'energia', label: 'ENERGÍA SOLAR Y PORTÁTIL', emoji: '🔋', tags: ['#EnergiaSolar'] };
  }
  if (/arrocera|olla|cocina|cafetera|batidora|licuadora|freidora|horno|estufa/.test(normalized)) {
    return { key: normalized || 'cocina', label: raw.toUpperCase() || 'COCINA', emoji: '🍳', tags: ['#Electrodomesticos'] };
  }
  return {
    key: normalized || 'varios',
    label: raw.toUpperCase() || 'OTROS PRODUCTOS',
    emoji: '📦',
    tags: raw ? [`#${raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]/g, '') || 'Productos'}`] : ['#Productos']
  };
}

function limpiarNombre(name) {
  return String(name || '').replace(/\s*\(GE\)\s*$/i, '').trim();
}

function formatoPrecio(value) {
  const price = Number(value);
  if (!Number.isFinite(price) || price < 0) {
    throw new Error('Uno de los productos seleccionados no tiene un precio válido.');
  }
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(price);
}

function extraerCaracteristicas(description) {
  const text = String(description || '');
  const sectionMatch = text.match(/caracter[ií]sticas esenciales\s*:/i);
  if (!sectionMatch) return [];

  const section = text.slice(sectionMatch.index + sectionMatch[0].length);
  const features = [];
  for (const rawLine of section.split(/\r?\n/)) {
    const line = rawLine
      .replace(/^\s*(?:(?:💥|‼️|✅|🔹|➡️|•|-)\s*)+/u, '')
      .trim();
    if (!line || /^garant[ií]a\b/i.test(line)) continue;
    features.push(line);
  }
  return features;
}

function caracteristicasBreves(features) {
  const priority = /(capacidad|tecnolog[ií]a|funci[oó]n|sistema|dispensador|tipo|pantalla|conectividad|control|descongelaci[oó]n)/i;
  const prioritized = features.filter(feature => priority.test(feature));
  const rest = features.filter(feature => !priority.test(feature));
  return [...prioritized, ...rest].slice(0, 2);
}

function agruparProductos(products) {
  const groups = new Map();
  const items = products.map(product => {
    if (!product?.id || !product.name) {
      throw new Error('Uno de los productos seleccionados no tiene nombre o identificador.');
    }
    const info = categoriaInfo(product.category);
    const item = {
      ...product,
      publicName: limpiarNombre(product.name),
      priceText: formatoPrecio(product.price),
      zones: zonasPorProveedor(product.provider_name),
      features: extraerCaracteristicas(product.description),
    };
    if (!groups.has(info.key)) groups.set(info.key, { ...info, products: [] });
    groups.get(info.key).products.push(item);
    return item;
  });
  return { items, groups: [...groups.values()] };
}

function encabezado(whatsappFirst) {
  const whatsapp = `WhatsApp ☎️ ${WHATSAPP}`;
  const catalogo = `Catálogo: ${CATALOGO_URL}`;
  return `#DaniMarvis_Store\n${whatsappFirst ? `${whatsapp}\n${catalogo}` : `${catalogo}\n${whatsapp}`}\n\n`;
}

function encabezadoAnterior(icon) {
  return `${icon} DaniMarvis-Store – Tu destino, tu tienda online\n\n`
    + `🛒 Catálogo:\n${CATALOGO_URL}\n`;
}

function tituloPrincipal(groups) {
  if (groups.length === 1) {
    const group = groups[0];
    return `${group.emoji} ${group.label} – NUEVOS ✅`;
  }
  return '📦 PRODUCTOS SELECCIONADOS – NUEVOS ✅';
}

function tituloDeGrupo(group, groups) {
  return groups.length > 1 ? `${group.emoji} ${group.label}\n\n` : '';
}

function zonasUniformes(items) {
  return new Set(items.map(item => item.zones)).size === 1;
}

function bloqueZonas(items) {
  if (!zonasUniformes(items)) return '';
  return `🚚 ENVÍO GRATIS:\n✅ ${items[0].zones}\n\n`;
}

function sufijoZona(item, mixedZones) {
  return mixedZones ? ` — Envío gratis a ${item.zones}` : '';
}

function garantiaComun(items) {
  const warranties = items.map(item => String(item.warranty || '').trim());
  if (!warranties.length || warranties.some(value => !value)) return '';
  const unique = new Map(warranties.map(value => [normalizeText(value), value]));
  return unique.size === 1 ? [...unique.values()][0] : '';
}

function garantiaPorProducto(item, commonWarranty) {
  if (commonWarranty || !item.warranty) return '';
  return ` (Garantía: ${String(item.warranty).trim()})`;
}

function etiquetasActuales(groups) {
  return [...new Set([
    ...groups.flatMap(group => group.tags),
    '#OfertasCuba',
    '#EnvíoGratis',
  ])].slice(0, 4).join(' ');
}

function pieAnterior(items, groups) {
  const warranty = garantiaComun(items);
  const guaranteeText = warranty
    ? `✅ Productos nuevos con Garantía de ${warranty} y Factura`
    : '✅ Productos nuevos con Garantía y Factura';
  const tags = [...new Set([
    '#DaniMarvis_Store',
    ...groups.flatMap(group => group.tags),
    '#OfertasCuba',
    '#EnvíoGratis',
  ])].slice(0, 5);
  return `${guaranteeText}\n`
    + '✅ Pago: USD / MN / Zelle\n'
    + `📲 WhatsApp: ${WHATSAPP}\n\n`
    + tags.join(' ');
}

function listadoPrecios(groups) {
  return groups.map(group => {
    const lines = group.products.map(item => `• ${item.publicName} — $ ${item.priceText} USD`);
    return `${tituloDeGrupo(group, groups)}${lines.join('\n')}`;
  }).join('\n\n');
}

function listadoSimple(groups, items) {
  const mixedZones = !zonasUniformes(items);
  return groups.map(group => {
    const lines = group.products.map(item =>
      `➡️ ${item.publicName} – $${item.priceText} USD 💵${sufijoZona(item, mixedZones)}${garantiaPorProducto(item, garantiaComun(items))}`
    );
    return `${tituloDeGrupo(group, groups)}${lines.join('\n')}`;
  }).join('\n\n');
}

function listadoDetallado(groups, items) {
  const mixedZones = !zonasUniformes(items);
  return groups.map(group => {
    const lines = group.products.map(item => {
      const features = caracteristicasBreves(item.features);
      const detail = features.length ? `\n   🔹 ${features.join(' · ')}` : '';
      const zones = mixedZones ? `\n   🚚 Envío gratis a ${item.zones}` : '';
      return `➡️ ${item.publicName} – $${item.priceText} USD 💵${garantiaPorProducto(item, garantiaComun(items))}${detail}${zones}`;
    });
    return `${tituloDeGrupo(group, groups)}${lines.join('\n')}`;
  }).join('\n\n');
}

function listadoCompleto(groups, items) {
  const mixedZones = !zonasUniformes(items);
  return groups.map(group => {
    const blocks = group.products.map(item => {
      const features = item.features.length
        ? `\n${item.features.map(feature => `   • ${feature}`).join('\n')}`
        : '';
      const warranty = garantiaPorProducto(item, garantiaComun(items));
      const zones = mixedZones ? `\n   Envío gratis a ${item.zones}.` : '';
      return `➡️ ${item.publicName}${warranty} – $${item.priceText} USD 💵${features}${zones}`;
    });
    return `${tituloDeGrupo(group, groups)}${blocks.join('\n\n')}`;
  }).join('\n\n');
}

export function generarVersionesPublicacion(products) {
  if (!Array.isArray(products) || products.length === 0) {
    throw new Error('Selecciona al menos un producto para generar las versiones.');
  }
  const { items, groups } = agruparProductos(products);
  const mixedZones = !zonasUniformes(items);
  const categoryTitle = tituloPrincipal(groups);
  const areasInIntro = mixedZones
    ? '🔽 Envío Gratis según la zona de cada producto 📦'
    : `🔽 Envío Gratis a ${items[0].zones} 📦`;
  const commonDeliveryBlock = bloqueZonas(items);

  const version1 = encabezado(true)
    + `🏷️ Precios de los productos:\n\n${listadoPrecios(groups)}\n\n`
    + '💳 Formas de pago: USD, MN al cambio del día (previo acuerdo) y Zelle.\n\n'
    + etiquetasActuales(groups);

  const version2 = encabezadoAnterior('🏷️')
    + `${categoryTitle}\n\n`
    + `Interesados al WhatsApp ☎️ ${WHATSAPP}\n\n`
    + '🔽 Mensajería Gratis con Garantía y Factura 📝\n\n'
    + listadoSimple(groups, items)
    + (commonDeliveryBlock ? `\n\n${commonDeliveryBlock}` : '')
    + `\n\n${pieAnterior(items, groups)}`;

  const version3 = encabezadoAnterior('🏷️ 🏷️')
    + `${categoryTitle}\n\n`
    + `Contáctanos al WhatsApp ☎️ ${WHATSAPP}\n\n`
    + `${areasInIntro}\n\n`
    + listadoDetallado(groups, items)
    + `\n\n${pieAnterior(items, groups)}`;

  const version4 = encabezadoAnterior('📋')
    + `${categoryTitle}\n\n`
    + `Escríbenos al WhatsApp ☎️ ${WHATSAPP}\n\n`
    + `${areasInIntro}\n\n`
    + listadoCompleto(groups, items)
    + `\n\n${pieAnterior(items, groups)}`;

  return { version1, version2, version3, version4 };
}
