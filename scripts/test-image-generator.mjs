import assert from 'node:assert/strict';
import { createCanvas, Image as CanvasImage } from 'canvas';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_OPTIONS,
  generateProductImage,
  getGestoresShippingText,
  getGestoresWarrantyText,
  TEMPLATES,
} from '../frontend/js/utils/imageGenerator.js';
import { extractProductData } from '../frontend/js/utils/advertisingPrompt.js';

class BrowserImage extends CanvasImage {
  set src(value) {
    super.src = value.startsWith('file:') ? fileURLToPath(value) : value;
  }
}

globalThis.document = {
  createElement(name) {
    assert.equal(name, 'canvas');
    return createCanvas(0, 0);
  },
};
globalThis.Image = BrowserImage;
globalThis.HTMLImageElement = BrowserImage;

const productCanvas = createCanvas(100, 50);
const productContext = productCanvas.getContext('2d');
productContext.fillStyle = '#3264c8';
productContext.fillRect(0, 0, 100, 50);
const product = {
  name: 'Producto de prueba',
  price: 25,
  images: [productCanvas.toDataURL()],
  description: '',
  warranty: '',
};

assert.deepEqual(TEMPLATES.map(template => template.id), ['gestores'], 'Gestores es la única plantilla disponible');
assert.equal(DEFAULT_OPTIONS.template, 'gestores', 'Gestores es la plantilla predeterminada');

for (const template of TEMPLATES) {
  const image = await generateProductImage(product, { template: template.id });
  assert.equal(image.width, 1080, `${template.id}: ancho`);
  assert.equal(image.height, 1440, `${template.id}: alto`);
}

const gestores = await generateProductImage(product, {
  template: 'gestores',
  backgroundImage: 'fondo-que-no-debe-aplicarse',
  whatsappPhones: '',
});
const context = gestores.getContext('2d');
const pixel = (x, y) => Array.from(context.getImageData(x, y, 1, 1).data);

assert.deepEqual(pixel(300, 1210), [244, 243, 241, 255], 'el fondo fijo conserva el tono del logo');
const legacyTemplate = await generateProductImage(product, { template: 'clasica' });
assert.deepEqual(
  Array.from(legacyTemplate.getContext('2d').getImageData(300, 1210, 1, 1).data),
  [244, 243, 241, 255],
  'las opciones antiguas también usan Gestores',
);
assert.deepEqual(pixel(38, 38), [162, 162, 160, 255], 'los trazos geométricos tienen contraste visible');
assert.deepEqual(pixel(24, 660), [210, 209, 207, 255], 'la geometría lateral añade un acento gris discreto');
assert.deepEqual(pixel(620, 1370), [255, 255, 255, 255], 'el panel de envío conserva espacio interior');
assert.deepEqual(pixel(990, 1370), [255, 255, 255, 255], 'el panel de garantía conserva espacio interior');
assert.deepEqual(pixel(540, 600), [50, 100, 200, 255], 'el producto se muestra completo dentro del marco');
assert.ok(pixel(72, 600)[0] < 170, 'el borde del marco principal tiene contraste reforzado');
const pricePixels = context.getImageData(110, 1080, 390, 100).data;
assert.ok(
  pricePixels.some((value, index) => index % 4 === 0 && value > 0 && value < 60),
  'el precio de Gestores se dibuja en negro',
);

assert.equal(getGestoresShippingText('GE'), 'Envío Gratis a Matanzas, Cienfuegos y Villa Clara');
assert.equal(getGestoresShippingText('MM'), 'Envío Gratis a Matanzas, Cienfuegos y Villa Clara');
assert.equal(getGestoresShippingText('VL'), 'Envío Gratis a Matanzas y Cienfuegos');
assert.equal(getGestoresShippingText('MP'), 'Envío Gratis a Matanzas y Cienfuegos');
assert.equal(getGestoresShippingText('XX'), 'Consultar destinos de envío');
assert.equal(getGestoresWarrantyText('2 meses'), '2 meses de Garantía');
assert.equal(getGestoresWarrantyText('Garantía: 15 días'), '15 días de Garantía');
assert.equal(getGestoresWarrantyText('No tiene'), 'Producto Nuevo');
assert.equal(getGestoresWarrantyText('Sin garantía'), 'Producto Nuevo');
assert.equal(getGestoresWarrantyText(''), 'Producto Nuevo');

const shippingPanelData = context.getImageData(72, 1220, 566, 160).data;
const warrantyPanelData = context.getImageData(660, 1220, 348, 160).data;
assert.ok(shippingPanelData.some((value, index) => index % 4 === 0 && value < 60), 'el panel de envío incluye icono y texto');
assert.ok(warrantyPanelData.some((value, index) => index % 4 === 0 && value < 60), 'el panel de garantía incluye icono y texto');

let logoPixels = 0;
for (let y = 22; y < 207; y += 5) {
  for (let x = 215; x < 865; x += 5) {
    const [red, green, blue] = pixel(x, y);
    if (red < 190 || green < 180 || blue < 100) logoPixels++;
  }
}
assert.ok(logoPixels > 100, 'el logo oficial se dibuja como imagen en la cabecera');

const featureDescription = [
  'Características esenciales:',
  '• Capacidad: 14 pies',
  '• Tecnología inverter',
  '• Bajo consumo energético',
  '• Control de temperatura',
  '• Estantes ajustables',
  '• Iluminación LED',
  '• Puertas reversibles',
  '• Dato que excede el límite',
].join('\n');
const extractedFeatures = extractProductData(featureDescription).features;
assert.equal(extractedFeatures.length, 7, 'se conservan hasta los primeros siete bullets');
assert.equal(extractedFeatures[0], 'Capacidad: 14 pies', 'se conserva el orden original de los bullets');

const productWithFeatures = await generateProductImage({
  ...product,
  name: 'Refrigerador Samsung 14 pies (VL)',
  description: featureDescription,
}, { template: 'gestores' });
const featureContext = productWithFeatures.getContext('2d');
let featureInkPixels = 0;
const featureData = featureContext.getImageData(112, 390, 260, 660).data;
for (let index = 0; index < featureData.length; index += 8) {
  if (featureData[index] < 100 && featureData[index + 1] < 100 && featureData[index + 2] < 100) {
    featureInkPixels++;
  }
}
assert.ok(featureInkPixels > 20, 'los bullets aparecen en una columna a la izquierda del producto');

const supplierPixels = featureContext.getImageData(880, 292, 88, 80).data;
assert.ok(
  supplierPixels.some((value, index) => index % 4 === 0 && value < 100),
  'el código del proveedor aparece en la esquina superior derecha',
);

let greenCtaPixels = 0;
const footerData = context.getImageData(600, 1080, 380, 100).data;
for (let index = 0; index < footerData.length; index += 4) {
  const [red, green, blue] = footerData.slice(index, index + 3);
  if (green > 150 && green > red * 1.3 && green > blue * 1.1) greenCtaPixels++;
}
assert.equal(greenCtaPixels, 0, 'el CTA no usa botón verde');

let whatsappInkPixels = 0;
for (let index = 0; index < footerData.length; index += 4) {
  if (footerData[index] < 60 && footerData[index + 1] < 60 && footerData[index + 2] < 60) {
    whatsappInkPixels++;
  }
}
assert.ok(whatsappInkPixels > 20, 'el CTA muestra icono y teléfonos en negro');
for (const y of [1094, 1128]) {
  const phoneData = context.getImageData(718, y, 250, 32).data;
  assert.ok(
    phoneData.some((value, index) => index % 4 === 0 && value < 100),
    'cada número aparece en su propia línea',
  );
}

const marginCanvas = createCanvas(200, 200);
const marginContext = marginCanvas.getContext('2d');
marginContext.fillStyle = '#ffffff';
marginContext.fillRect(0, 0, 200, 200);
marginContext.fillStyle = '#3264c8';
marginContext.fillRect(20, 40, 60, 120);
const croppedProduct = await generateProductImage({
  ...product,
  images: [marginCanvas.toDataURL()],
}, { template: 'gestores' });
const croppedContext = croppedProduct.getContext('2d');
const croppedPixel = (x, y) => Array.from(croppedContext.getImageData(x, y, 1, 1).data);
assert.deepEqual(croppedPixel(430, 580), [255, 255, 255, 255], 'se recortan los márgenes blancos del archivo');
assert.deepEqual(croppedPixel(700, 580), [50, 100, 200, 255], 'la silueta se centra en el área derecha');

const paleCanvas = createCanvas(200, 200);
const paleContext = paleCanvas.getContext('2d');
paleContext.fillStyle = '#f5f5f5';
paleContext.fillRect(0, 0, 200, 200);
const fallbackProduct = await generateProductImage({
  ...product,
  images: [paleCanvas.toDataURL()],
}, { template: 'gestores' });
assert.deepEqual(
  Array.from(fallbackProduct.getContext('2d').getImageData(500, 500, 1, 1).data),
  [245, 245, 245, 255],
  'si no se detecta contorno, se usa el tamaño completo del archivo',
);

console.log('Generador de imágenes: formatos 3:4 y plantilla Gestores OK');
