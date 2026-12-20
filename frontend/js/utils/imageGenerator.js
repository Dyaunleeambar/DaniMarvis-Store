import { extractProductData } from './advertisingPrompt.js';

const CANVAS_WIDTH = 1080;
const CANVAS_HEIGHT = 1440;
const CONTENT_OFFSET_Y = Math.round((CANVAS_HEIGHT - CANVAS_WIDTH) * 0.4);
const ROSE = '#c9847a';
const DARK = '#221815';
const WHITE = '#ffffff';
const BG = '#faf8f6';
const GESTORES_BG = '#f4f3f1';
const GESTORES_LOGO_SRC = new URL('../../assets/logo-danimarvis-gestores.png', import.meta.url).href;
const TEXT_MUTED = '#8a7e7a';
const WHATSAPP_GREEN = '#25D366';
const WHATSAPP_ICON_PATH = 'M380.9 97.1C339 55.1 283.2 32 223.9 32c-122.4 0-222 99.6-222 222 0 39.1 10.2 77.3 29.6 111L0 480l117.7-30.9c32.4 17.7 68.9 27 106.1 27h.1c122.3 0 224.1-99.6 224.1-222 0-59.3-25.2-115-67.1-157zm-157 341.6c-33.2 0-65.7-8.9-94-25.7l-6.7-4-69.8 18.3L72 359.2l-4.4-7c-18.5-29.4-28.2-63.3-28.2-98.2 0-101.7 82.8-184.5 184.6-184.5 49.3 0 95.6 19.2 130.4 54.1 34.8 34.9 56.2 81.2 56.1 130.5 0 101.8-84.9 184.6-186.6 184.6zm101.2-138.2c-5.5-2.8-32.8-16.2-37.9-18-5.1-1.9-8.8-2.8-12.5 2.8-3.7 5.6-14.3 18-17.6 21.8-3.2 3.7-6.5 4.2-12 1.4-32.6-16.3-54-29.1-75.5-66-5.7-9.8 5.7-9.1 16.3-30.3 1.8-3.7.9-6.9-.5-9.7-1.4-2.8-12.5-30.1-17.1-41.2-4.5-10.8-9.1-9.3-12.5-9.5-3.2-.2-6.9-.2-10.6-.2-3.7 0-9.7 1.4-14.8 6.9-5.1 5.6-19.4 19-19.4 46.3 0 27.3 19.9 53.7 22.6 57.4 2.8 3.7 39.1 59.7 94.8 83.8 35.2 15.2 49 16.5 66.6 13.9 10.7-1.6 32.8-13.4 37.4-26.4 4.6-13 4.6-24.1 3.2-26.4-1.3-2.5-5-3.9-10.5-6.6z';

export const TEMPLATES = [
  { id: 'gestores', name: 'Gestores', description: 'Diseño oficial con producto, envío y garantía' },
];

export const ACCENT_COLORS = [
  { id: 'rose', name: 'Rosa', value: '#c9847a' },
  { id: 'red', name: 'Rojo', value: '#e63946' },
  { id: 'green', name: 'Verde', value: '#25d366' },
  { id: 'blue', name: 'Azul', value: '#1877f2' },
  { id: 'purple', name: 'Púrpura', value: '#6c5ce7' },
  { id: 'orange', name: 'Naranja', value: '#f39c12' },
];

export const DEFAULT_OPTIONS = {
  template: 'gestores',
  whatsappText: 'CONSÚLTANOS POR WHATSAPP',
  whatsappPhones: '+53 53760493 / +53 54115666',
  showLogo: true,
  accentColor: '#c9847a',
  backgroundImage: null,
};

function shadeColor(hex, percent) {
  let h = (hex || '#c9847a').replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const num = parseInt(h, 16);
  let r = (num >> 16) & 0xff, g = (num >> 8) & 0xff, b = num & 0xff;
  const amt = Math.round(2.55 * percent);
  r = Math.min(255, Math.max(0, r + amt));
  g = Math.min(255, Math.max(0, g + amt));
  b = Math.min(255, Math.max(0, b + amt));
  return `rgb(${r},${g},${b})`;
}

function metallicGradient(ctx, x0, y0, x1, y1, base) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, shadeColor(base, 42));
  g.addColorStop(0.5, base);
  g.addColorStop(1, shadeColor(base, -28));
  return g;
}

function drawHeart(ctx, cx, cy, size) {
  const s = size / 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.9);
  ctx.bezierCurveTo(cx - s * 1.3, cy - s * 0.3, cx - s * 0.5, cy - s * 1.3, cx, cy - s * 0.45);
  ctx.bezierCurveTo(cx + s * 0.5, cy - s * 1.3, cx + s * 1.3, cy - s * 0.3, cx, cy + s * 0.9);
  ctx.closePath();
}

const TEMPLATE_DRAWERS = {
  gestores: { draw: drawGestores },
};

export async function generateProductImage(product, options = {}) {
  const opts = { ...DEFAULT_OPTIONS, ...options, template: 'gestores' };
  const tpl = TEMPLATE_DRAWERS.gestores;
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext('2d');

  let bgImg = null;
  if (opts.backgroundImage && opts.template !== 'gestores') {
    if (opts.backgroundImage instanceof HTMLImageElement) {
      bgImg = opts.backgroundImage;
    } else if (typeof opts.backgroundImage === 'string') {
      try {
        bgImg = await loadImage(opts.backgroundImage);
      } catch { bgImg = null; }
    }
  }

  let productImg = null;
  const candidates = [];
  if (Array.isArray(product.images)) candidates.push(...product.images);
  if (product.image_url) candidates.push(product.image_url);
  for (const src of candidates) {
    if (!src) continue;
    try {
      productImg = await loadImage(src);
      if (productImg) break;
    } catch { /* probar siguiente */ }
  }

  if (opts.template !== 'gestores') prepareCanvas(ctx, bgImg, tpl.scheme);
  await tpl.draw(ctx, product, opts, bgImg, productImg);

  return canvas;
}

export function canvasToBlob(canvas, type = 'image/png') {
  return new Promise((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('No se pudo generar el archivo'))), type);
  });
}

export async function downloadCanvas(canvas, filename) {
  const blob = await canvasToBlob(canvas);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function slugify(text) {
  return String(text || 'imagen')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'imagen';
}

// ── Background ─────────────────────────────────────────────────

function prepareCanvas(ctx, bgImg, scheme) {
  if (!bgImg) return;
  drawCover(ctx, bgImg, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  const dark = scheme === 'dark';
  const grad = ctx.createLinearGradient(0, 0, 0, CANVAS_HEIGHT);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.62, dark ? 'rgba(26,20,18,.4)' : 'rgba(250,248,246,.45)');
  grad.addColorStop(1, dark ? 'rgba(26,20,18,.88)' : 'rgba(250,248,246,.92)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
}

function drawCover(ctx, img, x, y, width, height) {
  const scale = Math.max(width / img.width, height / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img, x + (width - w) / 2, y + (height - h) / 2, w, h);
}

// ── Templates ──────────────────────────────────────────────────

function drawClasica(ctx, product, opts, bgImg, productImg) {
  const accent = opts.accentColor;

  if (!bgImg) {
    const grad = ctx.createLinearGradient(0, 0, 0, CANVAS_HEIGHT);
    grad.addColorStop(0, WHITE);
    grad.addColorStop(1, BG);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  }

  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, CANVAS_WIDTH - 40, CANVAS_HEIGHT - 40);

  if (opts.showLogo) drawLogo(ctx, 60, 50);

  const imgAreaY = 160 + CONTENT_OFFSET_Y;
  const imgSize = 500;
  const imgX = (CANVAS_WIDTH - imgSize) / 2;
  drawProductImage(ctx, product, productImg, imgX, imgAreaY, imgSize, Math.min(imgSize / 2, 60));

  ctx.textAlign = 'center';
  ctx.fillStyle = DARK;
  ctx.font = 'bold 42px "Georgia", "Times New Roman", serif';
  const nameLines = wrapText(ctx, product.name, 900);
  let y = imgAreaY + imgSize + 32;
  nameLines.forEach(line => {
    ctx.fillText(line, CANVAS_WIDTH / 2, y);
    y += 52;
  });

  y += 10;
  ctx.fillStyle = accent;
  ctx.font = 'bold 58px "Georgia", serif';
  ctx.fillText(formatPrice(product.price), CANVAS_WIDTH / 2, y);

  y += 66;
  const barW = 700;
  const barH = 52;
  const barX = (CANVAS_WIDTH - barW) / 2;
  ctx.fillStyle = DARK;
  roundRect(ctx, barX, y, barW, barH, 26);
  ctx.fill();

  ctx.fillStyle = WHITE;
  ctx.font = 'bold 24px "Inter", "Arial", sans-serif';
  const commText = product.commission_value > 0
    ? `Comisión: ${formatPrice(product.commission_value)}${product.commission_currency === 'MN' ? ' MN' : ''}`
    : 'Sin comisión';
  ctx.fillText(commText, CANVAS_WIDTH / 2 - 110, y + 34);

  ctx.fillStyle = 'rgba(255,255,255,.25)';
  ctx.fillRect(CANVAS_WIDTH / 2 + 20, y + 12, 1.5, barH - 24);

  ctx.fillStyle = WHITE;
  const warrantyText = product.warranty ? `Garantía: ${product.warranty}` : 'Sin garantía';
  ctx.fillText(warrantyText, CANVAS_WIDTH / 2 + 150, y + 34);

  y = y + barH + 22;
  drawWhatsappCta(ctx, opts, CANVAS_WIDTH / 2, y);

  ctx.fillStyle = TEXT_MUTED;
  ctx.font = '18px "Inter", "Arial", sans-serif';
  ctx.fillText('DaniMarvis Store — Tu gestor de confianza', CANVAS_WIDTH / 2, CANVAS_HEIGHT - 24);
}

function drawModerna(ctx, product, opts, bgImg, productImg) {
  const accent = opts.accentColor;

  if (!bgImg) {
    ctx.fillStyle = DARK;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, CANVAS_WIDTH, 18);
  }

  if (opts.showLogo) drawLogo(ctx, 60, 46, { color: WHITE, accent, muted: '#b9adaa' });

  const imgAreaY = 150 + CONTENT_OFFSET_Y;
  const imgSize = 600;
  const imgX = (CANVAS_WIDTH - imgSize) / 2;
  drawProductImage(ctx, product, productImg, imgX, imgAreaY, imgSize, 36);

  ctx.textAlign = 'center';
  ctx.fillStyle = WHITE;
  ctx.font = 'bold 40px "Inter", "Arial", sans-serif';
  const nameLines = wrapText(ctx, product.name, 880);
  let y = imgAreaY + imgSize + 40;
  nameLines.forEach(line => {
    ctx.fillText(line, CANVAS_WIDTH / 2, y);
    y += 48;
  });

  y += 14;
  ctx.fillStyle = accent;
  ctx.font = 'bold 72px "Inter", "Arial", sans-serif';
  ctx.fillText(formatPrice(product.price), CANVAS_WIDTH / 2, y);

  y += 40;
  ctx.strokeStyle = 'rgba(255,255,255,.15)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(CANVAS_WIDTH / 2 - 160, y);
  ctx.lineTo(CANVAS_WIDTH / 2 + 160, y);
  ctx.stroke();

  y += 20;
  drawWhatsappCta(ctx, opts, CANVAS_WIDTH / 2, y);

  ctx.fillStyle = '#b9adaa';
  ctx.font = '18px "Inter", "Arial", sans-serif';
  ctx.fillText('DaniMarvis Store — Tu gestor de confianza', CANVAS_WIDTH / 2, CANVAS_HEIGHT - 24);
}

function drawMinimal(ctx, product, opts, bgImg, productImg) {
  const accent = opts.accentColor;

  if (!bgImg) {
    ctx.fillStyle = WHITE;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  }

  const hasLogo = opts.showLogo;
  const imgY = (hasLogo ? 190 : 60) + CONTENT_OFFSET_Y;
  const imgW = 940;
  const imgH = 520;
  const imgX = (CANVAS_WIDTH - imgW) / 2;

  if (hasLogo) drawLogo(ctx, 60, 46);
  drawProductImage(ctx, product, productImg, imgX, imgY, imgW, imgH, 20);

  ctx.textAlign = 'center';
  ctx.fillStyle = DARK;
  ctx.font = 'bold 44px "Inter", "Arial", sans-serif';
  const nameLines = wrapText(ctx, product.name, 900);
  let y = imgY + imgH + 40;
  nameLines.forEach(line => {
    ctx.fillText(line, CANVAS_WIDTH / 2, y);
    y += 54;
  });

  y += 12;
  ctx.fillStyle = accent;
  ctx.font = 'bold 62px "Inter", "Arial", sans-serif';
  ctx.fillText(formatPrice(product.price), CANVAS_WIDTH / 2, y);

  y += 42;
  drawWhatsappCta(ctx, opts, CANVAS_WIDTH / 2, y);

  ctx.fillStyle = TEXT_MUTED;
  ctx.font = '16px "Inter", "Arial", sans-serif';
  ctx.fillText('DaniMarvis Store', CANVAS_WIDTH / 2, CANVAS_HEIGHT - 36);
}

function drawOferta(ctx, product, opts, bgImg, productImg) {
  const accent = opts.accentColor;

  if (!bgImg) {
    const grad = ctx.createLinearGradient(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    grad.addColorStop(0, WHITE);
    grad.addColorStop(1, hexToRgba(accent, 0.18));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  }

  ctx.fillStyle = accent;
  roundRect(ctx, 770, 56, 250, 82, 16);
  ctx.fill();
  ctx.fillStyle = WHITE;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 38px "Inter", "Arial", sans-serif';
  ctx.fillText('OFERTA', 895, 98);
  ctx.textBaseline = 'alphabetic';

  if (opts.showLogo) drawLogo(ctx, 60, 50);

  const imgSize = 520;
  const imgX = (CANVAS_WIDTH - imgSize) / 2;
  const imgAreaY = 170 + CONTENT_OFFSET_Y;
  drawProductImage(ctx, product, productImg, imgX, imgAreaY, imgSize, Math.min(imgSize / 2, 60));

  ctx.textAlign = 'center';
  ctx.fillStyle = DARK;
  ctx.font = 'bold 42px "Georgia", "Times New Roman", serif';
  const nameLines = wrapText(ctx, product.name, 900);
  let y = imgAreaY + imgSize + 34;
  nameLines.forEach(line => {
    ctx.fillText(line, CANVAS_WIDTH / 2, y);
    y += 52;
  });

  y += 12;
  ctx.fillStyle = accent;
  ctx.font = 'bold 68px "Inter", "Arial", sans-serif';
  ctx.fillText(formatPrice(product.price), CANVAS_WIDTH / 2, y);

  y += 42;
  ctx.fillStyle = TEXT_MUTED;
  ctx.font = '26px "Inter", "Arial", sans-serif';
  ctx.fillText('Precio especial por tiempo limitado', CANVAS_WIDTH / 2, y);

  y += 62;
  drawWhatsappCta(ctx, opts, CANVAS_WIDTH / 2, y);

  ctx.fillStyle = TEXT_MUTED;
  ctx.font = '18px "Inter", "Arial", sans-serif';
  ctx.fillText('DaniMarvis Store — Tu gestor de confianza', CANVAS_WIDTH / 2, CANVAS_HEIGHT - 44);
}

let gestoresLogo;

async function drawGestores(ctx, product, opts, bgImg, productImg) {
  ctx.fillStyle = GESTORES_BG;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  ctx.save();
  ctx.strokeStyle = '#a2a2a0';
  ctx.lineWidth = 3.25;
  ctx.beginPath();
  ctx.moveTo(0, 178);
  ctx.lineTo(0, 76);
  ctx.lineTo(76, 0);
  ctx.lineTo(258, 0);
  ctx.moveTo(0, 201);
  ctx.lineTo(0, 88);
  ctx.lineTo(88, 0);
  ctx.lineTo(190, 102);
  ctx.moveTo(0, 232);
  ctx.lineTo(0, 112);
  ctx.lineTo(112, 0);
  ctx.lineTo(184, 72);
  ctx.moveTo(822, 0);
  ctx.lineTo(1002, 0);
  ctx.lineTo(1080, 78);
  ctx.lineTo(1080, 246);
  ctx.moveTo(852, 0);
  ctx.lineTo(1015, 0);
  ctx.lineTo(1080, 65);
  ctx.moveTo(932, 0);
  ctx.lineTo(1080, 148);
  ctx.lineTo(1080, 278);
  ctx.lineTo(976, 174);
  ctx.lineTo(976, 112);
  ctx.lineTo(1032, 56);
  ctx.moveTo(1080, 356);
  ctx.lineTo(1016, 420);
  ctx.lineTo(1080, 484);
  ctx.moveTo(1080, 770);
  ctx.lineTo(1022, 828);
  ctx.lineTo(1080, 886);
  ctx.moveTo(1080, 1002);
  ctx.lineTo(1030, 1052);
  ctx.lineTo(1030, 1160);
  ctx.lineTo(1080, 1210);
  ctx.moveTo(0, 590);
  ctx.lineTo(72, 660);
  ctx.lineTo(0, 730);
  ctx.moveTo(0, 1150);
  ctx.lineTo(136, 1286);
  ctx.lineTo(136, 1440);
  ctx.moveTo(0, 1190);
  ctx.lineTo(122, 1312);
  ctx.lineTo(122, 1440);
  ctx.moveTo(0, 1230);
  ctx.lineTo(210, 1440);
  ctx.moveTo(0, 1268);
  ctx.lineTo(114, 1382);
  ctx.lineTo(114, 1440);
  ctx.moveTo(0, 1310);
  ctx.lineTo(130, 1440);
  ctx.moveTo(852, 1440);
  ctx.lineTo(1080, 1212);
  ctx.lineTo(1080, 1030);
  ctx.moveTo(906, 1440);
  ctx.lineTo(1080, 1266);
  ctx.moveTo(972, 1440);
  ctx.lineTo(1080, 1332);
  ctx.stroke();
  ctx.fillStyle = '#d2d1cf';
  ctx.beginPath();
  ctx.moveTo(0, 590);
  ctx.lineTo(72, 660);
  ctx.lineTo(0, 730);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  if (!gestoresLogo) gestoresLogo = await loadImage(GESTORES_LOGO_SRC);
  ctx.drawImage(gestoresLogo, 215, 22, 650, 185);

  drawOutlinePanel(ctx, 72, 270, 936, 928, 28);
  const { displayName, supplierCode } = splitGestoresProductName(product.name);
  drawGestoresTitle(ctx, displayName.toUpperCase(), 112, 292, supplierCode ? 740 : 856, 80);
  drawGestoresSupplierCode(ctx, supplierCode);
  drawGestoresFeatures(ctx, product.description, 112, 390, 300, 660);
  drawProductWithinBounds(ctx, productImg, 438, 380, 530, 670);
  drawGestoresFooter(ctx, product, opts);
  drawOutlinePanel(ctx, 72, 1220, 566, 160, 24);
  drawOutlinePanel(ctx, 660, 1220, 348, 160, 24);
  drawGestoresInfoBoxes(ctx, supplierCode, product.warranty);
}

function drawOutlinePanel(ctx, x, y, width, height, radius) {
  ctx.save();
  roundRect(ctx, x, y, width, height, radius);
  ctx.fillStyle = WHITE;
  ctx.fill();
  ctx.strokeStyle = '#a0a0a0';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();
}

function drawGestoresTitle(ctx, name, x, y, width, height) {
  let fontSize = 38;
  const title = name || 'Producto';
  while (fontSize > 26) {
    ctx.font = `bold ${fontSize}px "Inter", "Arial", sans-serif`;
    if (ctx.measureText(title).width <= width) break;
    fontSize -= 2;
  }

  ctx.font = `bold ${fontSize}px "Inter", "Arial", sans-serif`;
  let lines = wrapText(ctx, title, width);
  while (lines.length > 2 && fontSize > 20) {
    fontSize -= 2;
    ctx.font = `bold ${fontSize}px "Inter", "Arial", sans-serif`;
    lines = wrapText(ctx, title, width);
  }

  const lineHeight = fontSize * 1.15;
  const textY = y + (height - lines.length * lineHeight) / 2;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = DARK;
  ctx.font = `bold ${fontSize}px "Inter", "Arial", sans-serif`;
  lines.forEach((line, index) => {
    ctx.fillText(line, x + width / 2, textY + index * lineHeight);
  });
  ctx.restore();
}

function splitGestoresProductName(name) {
  const rawName = String(name || '').trim();
  const match = rawName.match(/\s+\((VL|MM|GE|MP)\)\s*$/i);
  return {
    displayName: match ? rawName.slice(0, match.index).trim() : rawName,
    supplierCode: match ? match[1].toUpperCase() : '',
  };
}

function drawGestoresSupplierCode(ctx, code) {
  if (!code) return;
  ctx.save();
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#343434';
  ctx.font = '600 20px "Inter", "Arial", sans-serif';
  ctx.fillText(code, 968, 332);
  ctx.restore();
}

export function getGestoresShippingText(supplierCode) {
  const code = String(supplierCode || '').trim().toUpperCase();
  if (code === 'GE' || code === 'MM') {
    return 'Envío Gratis a Matanzas, Cienfuegos y Villa Clara';
  }
  if (code === 'VL' || code === 'MP') {
    return 'Envío Gratis a Matanzas y Cienfuegos';
  }
  return 'Consultar destinos de envío';
}

export function getGestoresWarrantyText(value) {
  const raw = String(value || '').trim();
  const normalized = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (
    !raw ||
    /^(?:no\s+tiene|sin)\s+garantia(?:\s+de\s+calidad)?[.!]?$/.test(normalized) ||
    /^no\s+tiene[.!]?$/.test(normalized) ||
    /^(?:producto\s+nuevo|ninguna|no\s+aplica|n\/?a)[.!]?$/.test(normalized)
  ) {
    return 'Producto Nuevo';
  }
  if (/^garantia\s+de\s+calidad[.!]?$/.test(normalized)) return 'Garantía de Calidad';

  const duration = raw
    .replace(/^garant[ií]a(?:\s+de)?\s*:?\s*/i, '')
    .replace(/\s*(?:de\s+)?garant[ií]a\s*$/i, '')
    .trim();
  return duration ? `${duration} de Garantía` : raw;
}

function drawGestoresFeatures(ctx, description, x, y, width, height) {
  const { features: sourceFeatures } = extractProductData(description);
  const features = sourceFeatures.map(compactGestoresFeature);
  if (!features.length) return;

  let fontSize = 29;
  let rows;
  let totalHeight;

  for (; fontSize >= 20; fontSize--) {
    ctx.font = `bold ${fontSize}px "Inter", "Arial", sans-serif`;
    rows = features.map(feature => wrapText(ctx, feature, width - 44));
    const lineHeight = fontSize * 1.16;
    const rowGap = fontSize * 0.32;
    totalHeight = rows.reduce((sum, lines) => sum + lines.length * lineHeight + rowGap, 0) - rowGap;
    if (totalHeight <= height) break;
  }

  const lineHeight = fontSize * 1.16;
  const rowGap = fontSize * 0.32;
  const sourceLineHeight = lineHeight;
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#343434';
  ctx.font = `bold ${fontSize}px "Inter", "Arial", sans-serif`;

  let currentY = y + Math.max(0, (height - totalHeight) / 2);
  for (let index = 0; index < rows.length; index++) {
    const lines = rows[index];
    const rowHeight = lines.length * lineHeight + rowGap;
    if (currentY + lines.length * lineHeight > y + height) break;

    drawGestoresFeatureIcon(ctx, sourceFeatures[index], x, currentY + 1, 30);
    lines.forEach((line, index) => {
      ctx.fillText(line, x + 44, currentY + index * sourceLineHeight);
    });
    currentY += rowHeight;
  }
  ctx.restore();
}

function compactGestoresFeature(feature) {
  const value = String(feature || '').trim();
  const colon = value.indexOf(':');
  if (colon < 1) return value;

  const label = value.slice(0, colon).trim().toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const detail = value.slice(colon + 1).trim();
  const shortLabels = new Map([
    ['capacidad total', 'Total'],
    ['capacidad del refrigerador', 'Refrigerador'],
    ['capacidad del congelador', 'Congelador'],
  ]);
  if (shortLabels.has(label)) return `${shortLabels.get(label)}: ${detail}`;
  if (['tipo', 'tecnologia', 'sistema de enfriamiento'].includes(label)) return detail;
  return value;
}

function drawGestoresFeatureIcon(ctx, feature, x, y, size) {
  const normalized = String(feature || '').toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  let kind = 'detail';
  if (/capacidad|volumen|litro|pies/.test(normalized)) kind = 'capacity';
  else if (/refrigerador|congelador|nevera|puerta|top.?mount/.test(normalized)) kind = 'fridge';
  else if (/inverter|energia|consumo|volt|potencia|watt/.test(normalized)) kind = 'energy';
  else if (/enfriamiento|enfria|frio|temperatura|cooling/.test(normalized)) kind = 'cooling';
  else if (/estante|bandeja|ajustable/.test(normalized)) kind = 'shelf';
  else if (/led|iluminacion|luz/.test(normalized)) kind = 'light';
  else if (/garantia|seguridad|proteccion/.test(normalized)) kind = 'shield';

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = '#171717';
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();

  if (kind === 'capacity') {
    ctx.moveTo(12, 2);
    ctx.lineTo(21, 7);
    ctx.lineTo(12, 12);
    ctx.lineTo(3, 7);
    ctx.closePath();
    ctx.moveTo(3, 7);
    ctx.lineTo(3, 17);
    ctx.lineTo(12, 22);
    ctx.lineTo(21, 17);
    ctx.lineTo(21, 7);
    ctx.moveTo(12, 12);
    ctx.lineTo(12, 22);
  } else if (kind === 'fridge') {
    roundRect(ctx, 5, 2, 14, 20, 2);
    ctx.moveTo(5, 10);
    ctx.lineTo(19, 10);
    ctx.moveTo(16, 5);
    ctx.lineTo(16, 8);
    ctx.moveTo(16, 13);
    ctx.lineTo(16, 17);
  } else if (kind === 'energy') {
    ctx.moveTo(13, 2);
    ctx.lineTo(5, 13);
    ctx.lineTo(11, 13);
    ctx.lineTo(10, 22);
    ctx.lineTo(19, 10);
    ctx.lineTo(13, 10);
    ctx.closePath();
  } else if (kind === 'cooling') {
    for (let angle = 0; angle < Math.PI; angle += Math.PI / 3) {
      const dx = Math.cos(angle) * 9;
      const dy = Math.sin(angle) * 9;
      ctx.moveTo(12 - dx, 12 - dy);
      ctx.lineTo(12 + dx, 12 + dy);
      ctx.moveTo(12 + dx * 0.55, 12 + dy * 0.55);
      ctx.lineTo(12 + dx * 0.3 - dy * 0.2, 12 + dy * 0.3 + dx * 0.2);
      ctx.moveTo(12 + dx * 0.55, 12 + dy * 0.55);
      ctx.lineTo(12 + dx * 0.3 + dy * 0.2, 12 + dy * 0.3 - dx * 0.2);
    }
  } else if (kind === 'shelf') {
    ctx.moveTo(4, 4);
    ctx.lineTo(4, 20);
    ctx.moveTo(20, 4);
    ctx.lineTo(20, 20);
    ctx.moveTo(4, 8);
    ctx.lineTo(20, 8);
    ctx.moveTo(4, 13);
    ctx.lineTo(20, 13);
    ctx.moveTo(4, 18);
    ctx.lineTo(20, 18);
  } else if (kind === 'light') {
    ctx.arc(12, 9, 6, Math.PI, 0);
    ctx.lineTo(18, 12);
    ctx.lineTo(15, 16);
    ctx.lineTo(9, 16);
    ctx.lineTo(6, 12);
    ctx.closePath();
    ctx.moveTo(9, 19);
    ctx.lineTo(15, 19);
    ctx.moveTo(10, 22);
    ctx.lineTo(14, 22);
  } else if (kind === 'shield') {
    ctx.moveTo(12, 2);
    ctx.lineTo(20, 5);
    ctx.lineTo(19, 13);
    ctx.quadraticCurveTo(18, 18, 12, 22);
    ctx.quadraticCurveTo(6, 18, 5, 13);
    ctx.lineTo(4, 5);
    ctx.closePath();
  } else {
    ctx.arc(12, 12, 8, 0, Math.PI * 2);
    ctx.moveTo(12, 8);
    ctx.lineTo(12, 16);
    ctx.moveTo(8, 12);
    ctx.lineTo(16, 12);
  }

  ctx.stroke();
  ctx.restore();
}

function drawGestoresFooter(ctx, product, opts) {
  const numericPrice = Number(product.price || 0);
  const price = `$ ${numericPrice.toLocaleString('en-US', { maximumFractionDigits: 2 })} USD`;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#171717';
  ctx.font = 'bold 76px "Inter", "Arial", sans-serif';
  ctx.fillText(price, 300, 1160);
  ctx.restore();
  drawGestoresWhatsapp(ctx, opts, 650, 1094);
}

function drawGestoresWhatsapp(ctx, opts, x, y) {
  const configuredPhones = String(opts.whatsappPhones || '')
    .split(/\s*(?:\/|,|\||;|\r?\n)\s*/)
    .map(phone => phone.trim())
    .filter(Boolean)
    .slice(0, 2);
  const phones = configuredPhones.length
    ? configuredPhones
    : DEFAULT_OPTIONS.whatsappPhones.split(' / ');
  const iconSize = 54;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(iconSize / 448, iconSize / 512);
  ctx.fillStyle = '#171717';
  traceSvgPath(ctx, WHATSAPP_ICON_PATH);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.fillStyle = '#171717';
  ctx.font = 'bold 27px "Inter", "Arial", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  phones.forEach((phone, index) => {
    ctx.fillText(phone, x + iconSize + 14, y + 1 + index * 34);
  });
  ctx.restore();
}

function drawGestoresInfoBoxes(ctx, supplierCode, warranty) {
  drawTruckIcon(ctx, 94, 1267, 78, 64);
  drawInfoTextBlock(ctx, getGestoresShippingText(supplierCode), 184, 1232, 430, 136, 30);

  drawWarrantyShield(ctx, 680, 1258, 64, 76);
  drawInfoTextBlock(ctx, getGestoresWarrantyText(warranty), 748, 1232, 244, 136, 30);
}

function drawInfoTextBlock(ctx, text, x, y, width, height, fontSize) {
  ctx.save();
  ctx.fillStyle = '#171717';
  ctx.font = `bold ${fontSize}px "Inter", "Arial", sans-serif`;
  const lines = wrapText(ctx, text, width);
  const lineHeight = fontSize * 1.2;
  const startY = y + (height - lines.length * lineHeight) / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  lines.forEach((line, index) => {
    ctx.fillText(line, x + width / 2, startY + index * lineHeight);
  });
  ctx.restore();
}

function drawTruckIcon(ctx, x, y, width, height) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(width / 78, height / 64);
  ctx.fillStyle = '#111111';
  ctx.beginPath();
  ctx.moveTo(5, 15);
  ctx.lineTo(45, 15);
  ctx.lineTo(45, 26);
  ctx.lineTo(59, 26);
  ctx.lineTo(70, 38);
  ctx.lineTo(70, 49);
  ctx.lineTo(5, 49);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = WHITE;
  ctx.fillRect(49, 30, 9, 9);
  ctx.fillStyle = '#111111';
  for (const wheelX of [22, 57]) {
    ctx.beginPath();
    ctx.arc(wheelX, 49, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = WHITE;
    ctx.beginPath();
    ctx.arc(wheelX, 49, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111111';
  }
  ctx.restore();
}

function drawWarrantyShield(ctx, x, y, width, height) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(width / 64, height / 76);
  ctx.fillStyle = '#111111';
  ctx.beginPath();
  ctx.moveTo(32, 2);
  ctx.lineTo(59, 12);
  ctx.lineTo(56, 42);
  ctx.quadraticCurveTo(53, 59, 32, 73);
  ctx.quadraticCurveTo(11, 59, 8, 42);
  ctx.lineTo(5, 12);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = WHITE;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(20, 37);
  ctx.lineTo(28, 46);
  ctx.lineTo(45, 27);
  ctx.stroke();
  ctx.restore();
}

function drawProductWithinBounds(ctx, img, x, y, width, height) {
  if (!img) {
    drawImagePlaceholder(ctx, x, y, width, height, 12);
    return;
  }

  const bounds = getVisibleImageBounds(img) || {
    x: 0,
    y: 0,
    width: img.width,
    height: img.height,
  };
  const scale = Math.min(width / bounds.width, height / bounds.height);
  const imageWidth = bounds.width * scale;
  const imageHeight = bounds.height * scale;
  ctx.drawImage(
    img,
    bounds.x,
    bounds.y,
    bounds.width,
    bounds.height,
    x + (width - imageWidth) / 2,
    y + (height - imageHeight) / 2,
    imageWidth,
    imageHeight,
  );
}

function getVisibleImageBounds(img) {
  const sourceWidth = img.naturalWidth || img.width;
  const sourceHeight = img.naturalHeight || img.height;
  if (!sourceWidth || !sourceHeight) return null;

  const analysisScale = Math.min(1, 512 / Math.max(sourceWidth, sourceHeight));
  const analysisWidth = Math.max(1, Math.round(sourceWidth * analysisScale));
  const analysisHeight = Math.max(1, Math.round(sourceHeight * analysisScale));
  const analysisCanvas = document.createElement('canvas');
  analysisCanvas.width = analysisWidth;
  analysisCanvas.height = analysisHeight;
  const analysisContext = analysisCanvas.getContext('2d', { willReadFrequently: true });
  analysisContext.drawImage(img, 0, 0, analysisWidth, analysisHeight);

  let pixels;
  try {
    pixels = analysisContext.getImageData(0, 0, analysisWidth, analysisHeight).data;
  } catch (error) {
    if (error?.name === 'SecurityError') return null;
    throw error;
  }

  const background = estimateCornerBackground(pixels, analysisWidth, analysisHeight);
  let minX = analysisWidth;
  let minY = analysisHeight;
  let maxX = -1;
  let maxY = -1;
  let foregroundCount = 0;

  for (let py = 0; py < analysisHeight; py++) {
    for (let px = 0; px < analysisWidth; px++) {
      const offset = (py * analysisWidth + px) * 4;
      const alpha = pixels[offset + 3];
      const foreground = alpha > 16 && (
        alpha < 250 ||
        Math.max(
          Math.abs(pixels[offset] - background[0]),
          Math.abs(pixels[offset + 1] - background[1]),
          Math.abs(pixels[offset + 2] - background[2]),
        ) > 18
      );
      if (!foreground) continue;

      foregroundCount++;
      minX = Math.min(minX, px);
      minY = Math.min(minY, py);
      maxX = Math.max(maxX, px);
      maxY = Math.max(maxY, py);
    }
  }

  const boundsWidth = maxX - minX + 1;
  const boundsHeight = maxY - minY + 1;
  if (
    foregroundCount < Math.max(12, analysisWidth * analysisHeight * 0.001) ||
    boundsWidth < analysisWidth * 0.015 ||
    boundsHeight < analysisHeight * 0.015
  ) {
    return null;
  }

  const paddingX = Math.max(2, Math.ceil(boundsWidth * 0.025));
  const paddingY = Math.max(2, Math.ceil(boundsHeight * 0.025));
  const cropX = Math.max(0, minX - paddingX);
  const cropY = Math.max(0, minY - paddingY);
  const cropRight = Math.min(analysisWidth, maxX + paddingX + 1);
  const cropBottom = Math.min(analysisHeight, maxY + paddingY + 1);
  const scaleX = sourceWidth / analysisWidth;
  const scaleY = sourceHeight / analysisHeight;

  return {
    x: cropX * scaleX,
    y: cropY * scaleY,
    width: (cropRight - cropX) * scaleX,
    height: (cropBottom - cropY) * scaleY,
  };
}

function estimateCornerBackground(pixels, width, height) {
  const sampleSize = Math.max(1, Math.floor(Math.min(width, height) * 0.025));
  const channels = [[], [], []];
  const corners = [
    [0, 0],
    [width - sampleSize, 0],
    [0, height - sampleSize],
    [width - sampleSize, height - sampleSize],
  ];

  for (const [startX, startY] of corners) {
    for (let y = startY; y < startY + sampleSize; y++) {
      for (let x = startX; x < startX + sampleSize; x++) {
        const offset = (y * width + x) * 4;
        if (pixels[offset + 3] < 250) continue;
        channels[0].push(pixels[offset]);
        channels[1].push(pixels[offset + 1]);
        channels[2].push(pixels[offset + 2]);
      }
    }
  }

  if (!channels[0].length) return [255, 255, 255];
  return channels.map(values => {
    values.sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
  });
}

function drawPostal(ctx, product, opts, bgImg, productImg) {
  const NAVY = '#0d2b4e';
  const YELLOW = '#f5c518';

  if (!bgImg) {
    ctx.fillStyle = NAVY;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  }

  const slogan = extractSloganText(product);

  // ── Header ──────────────────────────────────────────────────
  const headerH = 96;
  ctx.fillStyle = 'rgba(255,255,255,.06)';
  ctx.fillRect(0, 0, CANVAS_WIDTH, headerH);
  if (opts.showLogo) {
    drawLogo(ctx, 60, (headerH - 56) / 2, { color: WHITE, accent: YELLOW, muted: 'rgba(255,255,255,.5)' });
  }

  // ── Título + eslogan ────────────────────────────────────────
  ctx.textAlign = 'center';
  ctx.fillStyle = WHITE;
  ctx.font = '900 52px "Arial Black", "Helvetica Neue", "Arial", sans-serif';
  const nameUpper = (product.name || '').trim().toUpperCase();
  const nameLines = wrapText(ctx, nameUpper, 860);
  let y = headerH + 74;
  nameLines.forEach(line => {
    ctx.fillText(line, CANVAS_WIDTH / 2, y);
    y += 60;
  });

  if (slogan) {
    y += 4;
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    ctx.font = 'italic 30px "Georgia", "Times New Roman", serif';
    ctx.fillText(slogan, CANVAS_WIDTH / 2, y);
    y += 30;
  } else {
    y += 24;
  }

  // ── Sistema de radios 1:3 ─────────────────────────────────────
  // grande = hombros diagonales del amarillo · contenido = esquinas del blanco
  const RADIUS_BIG = Math.round(CANVAS_WIDTH * 0.075);   // ≈81px (7.5% del lienzo)
  const RADIUS_SMALL = Math.round(RADIUS_BIG / 3);      // ≈27px

  // ── Módulo de precio (blanco): se mide primero — su ancho y su
  //    borde derecho definen dónde "aterriza" sobre el amarillo ──
  const priceMain = formatPrice(product.price);
  const priceUnit = 'USD';
  ctx.font = '900 62px "Arial Black", "Helvetica Neue", "Arial", sans-serif';
  const mainW = ctx.measureText(priceMain).width;
  ctx.font = '700 26px "Arial", "Helvetica Neue", sans-serif';
  const unitW = ctx.measureText(priceUnit).width;
  const gapPU = 12;
  const padX = 42;
  const contentW = mainW + gapPU + unitW;
  const priceW = Math.max(280, contentW + padX * 2);
  const priceH = 130;

  // Panel más cuadrado: ancho reducido y centrado (antes ocupaba
  // todo el ancho del lienzo y quedaba muy apaisado)
  const zoneW = Math.round(CANVAS_WIDTH * 0.7);
  const zoneX = Math.round((CANVAS_WIDTH - zoneW) / 2);

  // Bordes derechos alineados sobre la misma vertical (arista continua)
  const priceX = zoneX + zoneW - priceW;
  const priceY = y + 16;
  // Costura: el blanco aterriza de lleno sobre el borde superior del amarillo
  const zoneY = priceY + priceH;

  const footerRowY = CANVAS_HEIGHT - 164;
  const zoneBottom = footerRowY - 34;
  const zoneH = Math.max(300, zoneBottom - zoneY);

  // ── Panel amarillo: hombros grandes en diagonal (arriba-izq / abajo-der),
  //    esquinas rectas gemelas (abajo-izq / arriba-der, esta última se
  //    disuelve bajo el módulo blanco) ──
  ctx.fillStyle = YELLOW;
  roundRectCorners(ctx, zoneX, zoneY, zoneW, zoneH, {
    tl: RADIUS_BIG, tr: 0, br: RADIUS_BIG, bl: 0,
  });
  ctx.fill();

  // Foto del producto: ~4.5% de aire interior, el conjunto respira
  // apoyado sobre la zona baja del panel (más aire arriba que abajo)
  const imgPad = Math.round(CANVAS_WIDTH * 0.045);
  const imgPadTop = Math.round(imgPad * 1.7);
  const imgX = zoneX + imgPad;
  const imgW = zoneW - imgPad * 2;
  const imgY = zoneY + imgPadTop;
  const imgH = Math.max(140, zoneH - imgPadTop - imgPad);
  drawProductImage(ctx, product, productImg, imgX, imgY, imgW, imgH, RADIUS_SMALL);

  // ── Módulo de precio: costura escalonada con el amarillo ──────
  // abajo-izq recta (aterriza sobre el borde del amarillo) · abajo-der
  // con radio contenido (recibe la esquina recta del amarillo)
  ctx.shadowColor = 'rgba(0,0,0,.25)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = WHITE;
  roundRectCorners(ctx, priceX, priceY, priceW, priceH, {
    tl: RADIUS_SMALL, tr: RADIUS_SMALL, br: RADIUS_SMALL, bl: 0,
  });
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  ctx.textAlign = 'left';
  const groupStartX = priceX + (priceW - contentW) / 2;
  const priceBaselineY = priceY + priceH / 2 + 22;
  ctx.fillStyle = NAVY;
  ctx.font = '900 62px "Arial Black", "Helvetica Neue", "Arial", sans-serif';
  ctx.fillText(priceMain, groupStartX, priceBaselineY);
  ctx.fillStyle = '#5c7a99';
  ctx.font = '700 26px "Arial", "Helvetica Neue", sans-serif';
  ctx.fillText(priceUnit, groupStartX + mainW + gapPU, priceBaselineY - 3);

  // ── Pie (posición fija, ya no depende del largo del título) ──
  if (product.warranty) {
    ctx.font = 'bold 17px "Arial", "Helvetica Neue", sans-serif';
    const warrantyText = `GARANTÍA ${product.warranty}`;
    const warrantyTextW = ctx.measureText(warrantyText).width;
    const badgeW = Math.max(160, warrantyTextW + 48);
    const badgeH = 52;
    ctx.fillStyle = 'rgba(255,255,255,.15)';
    roundRect(ctx, 60, footerRowY, badgeW, badgeH, 12);
    ctx.fill();
    ctx.fillStyle = WHITE;
    ctx.textAlign = 'center';
    ctx.fillText(warrantyText, 60 + badgeW / 2, footerRowY + 33);
  }

  ctx.fillStyle = YELLOW;
  ctx.font = '34px "Arial", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('🚚', CANVAS_WIDTH - 60, footerRowY + 36);
  ctx.fillStyle = WHITE;
  ctx.font = 'italic bold 30px "Georgia", "Times New Roman", serif';
  ctx.textAlign = 'right';
  ctx.fillText('Envío Gratis', CANVAS_WIDTH - 105, footerRowY + 36);

  drawWhatsappCta(ctx, opts, CANVAS_WIDTH / 2, footerRowY + 70);
}

function isSloganCode(slogan) {
  if (/^(modelo|ref|referencia|serie)\b/i.test(slogan)) return true;
  if (/^[A-Z0-9][A-Z0-9\-.‑]*(?:\s*\/\s*[A-Z0-9][A-Z0-9\-.‑]*)*\s*$/i.test(slogan)) return true;
  if (/^\d+(\.\d+)?\s*(kg|kgs|l|litros|litro|w|wh|mAh|pies|pulg|cm|mm|lt)\b/i.test(slogan)) return true;
  if (/\(\s*[A-Z0-9]{2,}\s*\)/.test(slogan)) return true;
  if (/^\s*\w+\s*$/.test(slogan)) return true;
  return false;
}

function extractSloganText(product) {
  const name = (product.name || '').trim();
  const desc = (product.description || '').trim();
  if (!desc) return '';
  const lowerName = name.toLowerCase();
  const lowerDesc = desc.toLowerCase();
  const nameIdx = lowerName ? lowerDesc.indexOf(lowerName) : -1;

  let candidate = '';
  if (nameIdx !== -1) {
    candidate = desc.slice(nameIdx + name.length);
  } else {
    const firstLine = desc.split('\n')[0].trim();
    const dashIdx = firstLine.search(/[–—-]/);
    if (dashIdx !== -1) candidate = firstLine.slice(dashIdx);
  }

  const match = candidate.match(/^\s*[–—-]\s*([^\n.]+)/);
  if (!match) return '';
  const slogan = match[1].trim().replace(/\*\*$/g, '');
  if (!slogan || /^[💥✨‼️⭐🎁]/u.test(slogan)) return '';
  if (isSloganCode(slogan)) return '';
  return slogan;
}

// ── Shared drawing helpers ─────────────────────────────────────

function drawWhatsappCta(ctx, opts, cx, y) {
  const text = opts.whatsappText || 'CONSÚLTANOS POR WHATSAPP';
  const phones = opts.whatsappPhones || '';
  const btnH = 88;
  const iconSize = 42;
  const padX = 28;
  const gapIcon = 14;

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  ctx.font = '900 22px "Arial", "Helvetica Neue", sans-serif';
  const textW = ctx.measureText(text).width;
  ctx.font = '600 15px "Arial", sans-serif';
  const phonesW = phones ? ctx.measureText(phones).width : 0;

  const contentW = iconSize + gapIcon + Math.max(textW, phonesW);
  const btnW = contentW + padX * 2;
  const btnX = cx - btnW / 2;

  ctx.shadowColor = 'rgba(0,0,0,.28)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = WHATSAPP_GREEN;
  roundRect(ctx, btnX, y, btnW, btnH, btnH / 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  const iconX = btnX + padX;
  const iconY = y + (btnH - iconSize) / 2;
  ctx.save();
  ctx.translate(iconX, iconY);
  ctx.scale(iconSize / 448, iconSize / 512);
  ctx.fillStyle = '#ffffff';
  traceSvgPath(ctx, WHATSAPP_ICON_PATH);
  ctx.fill();
  ctx.restore();

  const textX = iconX + iconSize + gapIcon;
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 22px "Arial", "Helvetica Neue", sans-serif';
  ctx.fillText(text, textX, y + btnH * 0.36);
  if (phones) {
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.font = '600 15px "Arial", sans-serif';
    ctx.fillText(phones, textX, y + btnH * 0.72);
  }

  ctx.restore();
}

function traceSvgPath(ctx, path) {
  const tokens = path.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g);
  let i = 0;
  let x = 0;
  let y = 0;
  let px = 0;
  let py = 0;
  let cmd = '';

  function num() { return parseFloat(tokens[i++]); }

  ctx.beginPath();
  while (i < tokens.length) {
    const t = tokens[i];
    if (/[a-zA-Z]/.test(t)) { cmd = t; i++; }
    switch (cmd) {
      case 'M': x = num(); y = num(); ctx.moveTo(x, y); px = x; py = y; break;
      case 'm': x += num(); y += num(); ctx.moveTo(x, y); px = x; py = y; break;
      case 'L': x = num(); y = num(); ctx.lineTo(x, y); px = x; py = y; break;
      case 'l': x += num(); y += num(); ctx.lineTo(x, y); px = x; py = y; break;
      case 'H': x = num(); ctx.lineTo(x, y); px = x; py = y; break;
      case 'h': x += num(); ctx.lineTo(x, y); px = x; py = y; break;
      case 'V': y = num(); ctx.lineTo(x, y); px = x; py = y; break;
      case 'v': y += num(); ctx.lineTo(x, y); px = x; py = y; break;
      case 'C': {
        const c1x = num(); const c1y = num(); const c2x = num(); const c2y = num(); const ex = num(); const ey = num();
        ctx.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
        px = c2x; py = c2y; x = ex; y = ey; break;
      }
      case 'c': {
        const c1x = x + num(); const c1y = y + num(); const c2x = x + num(); const c2y = y + num(); const ex = x + num(); const ey = y + num();
        ctx.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
        px = c2x; py = c2y; x = ex; y = ey; break;
      }
      case 'S': {
        const c1x = 2 * x - px; const c1y = 2 * y - py; const c2x = num(); const c2y = num(); const ex = num(); const ey = num();
        ctx.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
        px = c2x; py = c2y; x = ex; y = ey; break;
      }
      case 's': {
        const c1x = 2 * x - px; const c1y = 2 * y - py; const c2x = x + num(); const c2y = y + num(); const ex = x + num(); const ey = y + num();
        ctx.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
        px = c2x; py = c2y; x = ex; y = ey; break;
      }
      case 'Q': {
        const c1x = num(); const c1y = num(); const ex = num(); const ey = num();
        ctx.quadraticCurveTo(c1x, c1y, ex, ey);
        px = c1x; py = c1y; x = ex; y = ey; break;
      }
      case 'q': {
        const c1x = x + num(); const c1y = y + num(); const ex = x + num(); const ey = y + num();
        ctx.quadraticCurveTo(c1x, c1y, ex, ey);
        px = c1x; py = c1y; x = ex; y = ey; break;
      }
      case 'Z':
      case 'z': ctx.closePath(); break;
    }
  }
}

function drawLogo(ctx, x, y, { color = DARK, accent = ROSE, muted = TEXT_MUTED } = {}) {
  const logoSize = 56;
  ctx.save();
  ctx.translate(x, y);

  const metalGrad = metallicGradient(ctx, 0, 0, logoSize, logoSize, accent);

  // Asa arqueada
  ctx.strokeStyle = metalGrad;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(13, 25);
  ctx.quadraticCurveTo(13, 6, logoSize / 2, 6);
  ctx.quadraticCurveTo(logoSize - 13, 6, logoSize - 13, 25);
  ctx.stroke();

  // Cuerpo de la bolsa: fondo oscuro + borde metálico
  const bagX = 2, bagY = 24, bagW = logoSize - 4, bagH = logoSize - 24;
  ctx.fillStyle = 'rgba(0,0,0,.2)';
  roundRect(ctx, bagX, bagY, bagW, bagH, 5);
  ctx.fill();
  ctx.strokeStyle = metalGrad;
  ctx.lineWidth = 3;
  roundRect(ctx, bagX, bagY, bagW, bagH, 5);
  ctx.stroke();

  // Letras D / M — grandes, llenando el cuerpo de la bolsa
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 30px "Arial Black", "Helvetica Neue", Arial, sans-serif';
  ctx.fillStyle = color;
  ctx.fillText('D', bagX + bagW * 0.3, bagY + bagH / 2 + 1);
  ctx.fillStyle = metalGrad;
  ctx.fillText('M', bagX + bagW * 0.7, bagY + bagH / 2 + 1);

  // Corazón — cuelga de la esquina inferior derecha, como un dije
  const heartCx = bagX + bagW - 3;
  const heartCy = bagY + bagH + 1;
  ctx.fillStyle = metallicGradient(ctx, heartCx - 10, heartCy - 10, heartCx + 10, heartCy + 10, accent);
  drawHeart(ctx, heartCx, heartCy, 20);
  ctx.fill();

  ctx.restore();

  // Wordmark — anchos medidos dinámicamente para que MARVIS/Store no se encimen
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 28px "Georgia", serif';
  const daniText = 'DANI ';
  const marvisText = 'MARVIS';
  const daniW = ctx.measureText(daniText).width;
  ctx.fillStyle = color;
  ctx.fillText(daniText, x + logoSize + 14, y + logoSize / 2);
  const marvisX = x + logoSize + 14 + daniW;
  ctx.fillStyle = accent;
  ctx.fillText(marvisText, marvisX, y + logoSize / 2);
  const marvisW = ctx.measureText(marvisText).width;
  ctx.fillStyle = muted;
  ctx.font = '16px "Inter", "Arial", sans-serif';
  ctx.fillText('Store', marvisX + marvisW + 8, y + logoSize / 2);
}

function drawProductImage(ctx, product, img, x, y, w, h, radius) {
  if (img) {
    ctx.save();
    roundRect(ctx, x, y, w, h, radius);
    ctx.clip();
    coverIntoRect(ctx, img, x, y, w, h);
    ctx.restore();
    ctx.strokeStyle = 'rgba(0,0,0,.05)';
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, w, h, radius);
    ctx.stroke();
  } else {
    drawImagePlaceholder(ctx, x, y, w, h, radius);
  }
}

function coverIntoRect(ctx, img, x, y, w, h) {
  const scale = Math.max(w / img.width, h / img.height);
  const iw = img.width * scale;
  const ih = img.height * scale;
  ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
}

function drawImagePlaceholder(ctx, x, y, w, h, radius) {
  ctx.save();
  roundRect(ctx, x, y, w, h, radius);
  ctx.clip();

  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, '#f0edeb');
  grad.addColorStop(1, '#e5e0dc');
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  ctx.fillStyle = '#c0b5b0';
  ctx.font = '80px "Inter", "Arial", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('📷', x + w / 2, y + h / 2 - 10);

  ctx.fillStyle = '#9e918d';
  ctx.font = '20px "Inter", "Arial", sans-serif';
  ctx.fillText('Sin imagen', x + w / 2, y + h / 2 + 50);

  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function roundRectCorners(ctx, x, y, w, h, r) {
  const tl = r.tl || 0, tr = r.tr || 0, br = r.br || 0, bl = r.bl || 0;
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  if (tr) ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
  else ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - br);
  if (br) ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
  else ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + bl, y + h);
  if (bl) ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
  else ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + tl);
  if (tl) ctx.quadraticCurveTo(x, y, x + tl, y);
  else ctx.lineTo(x, y);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth) {
  const words = String(text || 'Producto').split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? line + ' ' + word : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [text || 'Producto'];
}

function formatPrice(price) {
  return '$' + Number(price || 0).toLocaleString('es-CO');
}

function hexToRgba(hex, alpha = 1) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!m) return `rgba(201,132,122,${alpha})`;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${alpha})`;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}
