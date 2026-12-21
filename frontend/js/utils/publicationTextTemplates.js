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

function tituloDeGrupo(group, groups) {
  return groups.length > 1 ? `${group.emoji} ${group.label}\n\n` : '';
}

function zonasUniformes(items) {
  return new Set(items.map(item => item.zones)).size === 1;
}

function garantiaComun(items) {
  const warranties = items.map(item => String(item.warranty || '').trim());
  if (!warranties.length || warranties.some(value => !value)) return '';
  const unique = new Map(warranties.map(value => [normalizeText(value), value]));
  return unique.size === 1 ? [...unique.values()][0] : '';
}

function listadoNombres(groups) {
  return groups.map(group => {
    const lines = group.products.map(item => `• ${item.publicName}`);
    return `${tituloDeGrupo(group, groups)}${lines.join('\n')}`;
  }).join('\n\n');
}

function listadoPrecios(groups) {
  return groups.map(group => {
    const lines = group.products.map(item => `• ${item.publicName} — $ ${item.priceText} USD`);
    return `${tituloDeGrupo(group, groups)}${lines.join('\n')}`;
  }).join('\n\n');
}

function bloqueEnvioGratis(items) {
  const destinos = zonasUniformes(items)
    ? [`📍 ${items[0].zones}`]
    : items.map(item => `📍 ${item.publicName}: ${item.zones}`);
  return `🚚 Envío Gratis:\n${destinos.join('\n')}`;
}

function bloqueGarantias(items) {
  const comunes = garantiaComun(items);
  if (comunes) return `🛡️ Garantía de ${comunes}.`;
  const conGarantia = items.filter(item => String(item.warranty || '').trim());
  if (!conGarantia.length) return '';
  return `🛡️ Garantía:\n${conGarantia.map(item =>
    `• ${item.publicName}: ${String(item.warranty).trim()}`
  ).join('\n')}`;
}

function etiquetas(groups) {
  return [...new Set([
    ...groups.flatMap(group => group.tags),
    '#OfertasCuba',
    '#EnvíoGratis',
  ])].slice(0, 4).join(' ');
}

function bloqueDetalles(item) {
  const features = item.features.length
    ? `\n${item.features.map(feature => `   • ${feature}`).join('\n')}`
    : '';
  const warranty = item.warranty ? `\n   🛡️ Garantía: ${String(item.warranty).trim()}` : '';
  return `♨️ ${item.publicName}\n   💲 Precio: $ ${item.priceText} USD${warranty}${features}\n   🚚 Envío gratis a ${item.zones}`;
}

function listadoCompleto(groups) {
  return groups.map(group => {
    const blocks = group.products.map(bloqueDetalles);
    return `${tituloDeGrupo(group, groups)}${blocks.join('\n\n')}`;
  }).join('\n\n');
}

export function generarVersionesPublicacion(products) {
  if (!Array.isArray(products) || products.length === 0) {
    throw new Error('Selecciona al menos un producto para generar las versiones.');
  }
  const { items, groups } = agruparProductos(products);
  const tags = etiquetas(groups);
  const warranty = bloqueGarantias(items);
  const version1 = encabezado(true)
    + `📲 Escríbenos por estos productos:\n\n${listadoNombres(groups)}\n\n`
    + '🆕 Productos nuevos.\n'
    + (warranty ? `${warranty}\n` : '')
    + `${bloqueEnvioGratis(items)}\n\n`
    + 'Quiénes somos\n'
    + 'Gestores de ventas que trabajan directamente con importadores. Ofrecemos una experiencia de compra segura, clara y acompañada, desde la consulta hasta la entrega.\n\n'
    + tags;

  const version2 = encabezado(true)
    + `🏷️ Precios de los productos:\n\n${listadoPrecios(groups)}\n\n`
    + '💳 Formas de pago: USD, MN al cambio del día (previo acuerdo) y Zelle.\n\n'
    + tags;

  const version3 = encabezado(false)
    + `🏷️ Precios y destinos:\n\n${listadoPrecios(groups)}\n\n`
    + `${bloqueEnvioGratis(items)}\n\n`
    + '💳 Formas de pago: USD, MN al cambio del día (previo acuerdo) y Zelle.\n\n'
    + tags;

  const version4 = encabezado(false)
    + `🆕 Productos nuevos\n📋 Información de cada producto:\n\n${listadoCompleto(groups)}\n\n`
    + tags;

  return { version1, version2, version3, version4 };
}
