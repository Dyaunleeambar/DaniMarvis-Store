import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildAdvertisingPrompt } from '../frontend/js/utils/advertisingPrompt.js';
import { obtenerZonasEnvio } from '../frontend/js/utils/publicationTextTemplates.js';

const product = {
  name: 'Lavadora Automática Estelectric 9KG (MM)',
  description: `Lavadora automática para el hogar.

Características esenciales:
💥 Marca: Estelectric
💥 Tipo: Lavadora automática de carga frontal
💥 Capacidad: 9 kg
💥 Motor Inverter
💥 Lavado con vapor
💥 Secado centrifugado
💥 Ciclos inteligentes de lavado
💥 Funcionamiento silencioso

‼️ Garantía: 2 meses`,
  category: 'lavadoras',
  price: 350,
  warranty: '2 meses',
  provider_name: 'MiPymeMelanie',
};

const prompt = buildAdvertisingPrompt(product, {
  ctaText: 'Comprar por WhatsApp',
  whatsappPhones: '+53 53760493 / +53 54115666',
});

assert.match(prompt, /Nombre del producto: Lavadora Automática Estelectric 9KG/);
assert.doesNotMatch(prompt, /Nombre del producto:.*\(MM\)/);
assert.match(prompt, /Código del proveedor: MM/);
assert.match(prompt, /Marca: Estelectric/);
assert.match(prompt, /- Tipo: Lavadora automática de carga frontal/);
assert.match(prompt, /- Motor Inverter/);
assert.match(prompt, /los siete primeros datos de la lista de características proporcionada/);
assert.match(prompt, /columna exclusiva a la izquierda del producto, claramente separada de su silueta/);
assert.match(prompt, /Reduce cada bullet a la expresión más breve que conserve su sentido/);
assert.match(prompt, /Precio: \$350 USD/);
assert.match(prompt, /Garantía de 2 meses/);
assert.match(prompt, /Envío Gratis a Matanzas, Cienfuegos y Villa Clara/);
assert.doesNotMatch(prompt, /Comprar por WhatsApp|CONSÚLTANOS POR WHATSAPP/i);
assert.match(prompt, /Condición: Producto Nuevo/);
assert.match(prompt, /precio a la izquierda y, en la misma línea horizontal, a la derecha el icono lineal blanco de WhatsApp/);
assert.match(prompt, /No incluyas texto de CTA, frases de compra, eslóganes ni texto entre el precio y el contacto/);
assert.match(prompt, /la segunda línea del footer coloca módulos compactos con garantía, envío confirmado y el texto exacto "Producto Nuevo"/);

assert.match(buildAdvertisingPrompt({ ...product, warranty: '' }), /Garantía de Calidad/);
assert.match(buildAdvertisingPrompt({ ...product, warranty: 'No tiene' }), /Garantía de Calidad/);
assert.match(buildAdvertisingPrompt({ ...product, warranty: 'No tiene garantía' }), /Garantía de Calidad/);
assert.match(buildAdvertisingPrompt({ ...product, warranty: 'No tien' }), /Garantía de Calidad/);
assert.match(buildAdvertisingPrompt({ ...product, warranty: 'Garantía de 15 días' }), /Garantía de 15 días/);
assert.match(buildAdvertisingPrompt({ ...product, warranty: '2 meses', provider_name: 'Proveedor sin zona' }), /no incluir información de envío ni inventar destinos/);
assert.match(buildAdvertisingPrompt({ ...product, name: 'Lavadora Estelectric (Doble Tina)' }), /Nombre del producto: Lavadora Estelectric \(Doble Tina\)/);
assert.match(buildAdvertisingPrompt({ ...product, name: 'Lavadora Estelectric' }), /no inventar ni reservar espacio para uno/);
assert.match(buildAdvertisingPrompt({ ...product, status: 'active', availability_status: 'available', stock: 3 }), /Condición: Producto Nuevo/);
assert.match(buildAdvertisingPrompt({ ...product, warranty: 'Garantía: 15 días' }), /Garantía de 15 días/);
assert.match(buildAdvertisingPrompt(product, { whatsappPhones: '' }), /\+53 53760493/);
const sanitizedContacts = buildAdvertisingPrompt(product, { whatsappPhones: 'Comprar por WhatsApp / +53 53760493 / +53 54115666' });
assert.doesNotMatch(sanitizedContacts, /Comprar por WhatsApp/);
assert.match(sanitizedContacts, /- \+53 53760493\n- \+53 54115666/);
assert.throws(() => buildAdvertisingPrompt({ ...product, price: 'inválido' }), /precio válido/);

const featureList = Array.from({ length: 9 }, (_, index) => `💥 Característica ${index + 1}`)
  .join('\n');
const sevenFeaturesPrompt = buildAdvertisingPrompt({
  ...product,
  description: `Características esenciales:\n${featureList}`,
});
const featureBlock = sevenFeaturesPrompt.match(/Características:\n([\s\S]*?)\nPrecio:/)?.[1] || '';
assert.equal((featureBlock.match(/^- /gm) || []).length, 7);
assert.match(featureBlock, /Característica 7/);
assert.doesNotMatch(featureBlock, /Característica [89]/);

const wrappedFeaturePrompt = buildAdvertisingPrompt({
  ...product,
  description: 'Características esenciales:\n💥 Incluye: caldero grande con tapa de vidrio,\n   sartén de aluminio y tapa adicional',
});
assert.match(wrappedFeaturePrompt, /- Incluye: caldero grande con tapa de vidrio, sartén de aluminio y tapa adicional/);

assert.equal(obtenerZonasEnvio('MiPymeMelanie'), 'Matanzas, Cienfuegos y Villa Clara');
assert.equal(obtenerZonasEnvio('Proveedor sin zona'), null);

const exportsView = fs.readFileSync('frontend/js/views/exportsImagesView.js', 'utf8');
assert.match(exportsView, /class="[^"]*img-prompt-copy/);
assert.match(exportsView, /buildAdvertisingPrompt\(product/);

console.log('Prueba de prompt publicitario: OK');
