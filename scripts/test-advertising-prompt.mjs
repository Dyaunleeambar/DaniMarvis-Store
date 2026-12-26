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

assert.match(prompt, /Producto: Lavadora Automática Estelectric 9KG/);
assert.doesNotMatch(prompt, /Producto:.*\(MM\)/);
assert.match(prompt, /Código de proveedor obligatorio: MM\. Reproducirlo exactamente; no omitirlo ni sustituirlo/);
assert.match(prompt, /imprime “MM” legible y pequeño arriba a la derecha, nunca junto al nombre/);
assert.match(prompt, /Marca: Estelectric/);
assert.match(prompt, /- Tipo: Lavadora automática de carga frontal/);
assert.match(prompt, /- Motor Inverter/);
assert.match(prompt, /7 primeros bullets, en orden/);
assert.match(prompt, /DOS columnas fijas, siempre lado a lado: bloque de bullets a la izquierda y producto a la derecha/);
assert.match(prompt, /Centra verticalmente los bullets respecto al producto; nunca los pongas encima o debajo de él/);
assert.match(prompt, /bullets pueden ocupar varias líneas, pero solo dentro de su columna/);
assert.match(prompt, /no invadas ni superpongas el área del producto o el footer/);
assert.match(prompt, /Resume cada uno al mínimo legible sin perder sentido/);
assert.doesNotMatch(prompt, /Categoría:/);
assert.match(prompt, /Precio exacto: \$350 USD/);
assert.match(prompt, /Garantía de 2 meses/);
assert.match(prompt, /Envío Gratis a Matanzas, Cienfuegos y Villa Clara/);
assert.doesNotMatch(prompt, /Comprar por WhatsApp|CONSÚLTANOS POR WHATSAPP/i);
assert.match(prompt, /Producto Nuevo\./);
assert.match(prompt, /precio exacto aparece UNA SOLA VEZ en toda la imagen, únicamente en la primera línea del footer/);
assert.match(prompt, /Footer inferior con EXACTAMENTE 2 líneas horizontales/);
assert.match(prompt, /Línea 1: solo el precio, grande y dorado, a la izquierda; a la derecha, en la misma línea, icono blanco de WhatsApp/);
assert.match(prompt, /Línea 2: solo garantía, envío confirmado y “Producto Nuevo”/);
assert.doesNotMatch(prompt, /centrada entre título y precio/);
assert.equal((prompt.match(/\$350 USD/g) || []).length, 1, 'el precio literal solo se incluye una vez en los datos del prompt');
assert.match(prompt, /Sin rótulos del bloque de datos, CTA escrito, frases de compra, eslóganes/);
assert.match(prompt, /Fondo gris grafito neutro dominante/);
assert.match(prompt, /Acento ámbar tenue y pequeño, solo en una esquina superior/);
assert.match(prompt, /sin luz naranja detrás ni debajo del producto/);
assert.match(prompt, /Sin halos grandes, llamas, chispas/);

assert.match(buildAdvertisingPrompt({ ...product, warranty: '' }), /Garantía de Calidad/);
assert.match(buildAdvertisingPrompt({ ...product, warranty: 'No tiene' }), /Garantía de Calidad/);
assert.match(buildAdvertisingPrompt({ ...product, warranty: 'No tiene garantía' }), /Garantía de Calidad/);
assert.match(buildAdvertisingPrompt({ ...product, warranty: 'No tien' }), /Garantía de Calidad/);
assert.match(buildAdvertisingPrompt({ ...product, warranty: 'Garantía de 15 días' }), /Garantía de 15 días/);
assert.match(buildAdvertisingPrompt({ ...product, warranty: '2 meses', provider_name: 'Proveedor sin zona' }), /no incluir información de envío ni inventar destinos/);
assert.match(buildAdvertisingPrompt({ ...product, name: 'Lavadora Estelectric (Doble Tina) (MM)' }), /Producto: Lavadora Estelectric \(Doble Tina\)/);
assert.throws(
  () => buildAdvertisingPrompt({ ...product, name: 'Lavadora Estelectric' }),
  /debe terminar con el código de proveedor \(VL\), \(MM\), \(GE\) o \(MP\)/,
);
assert.throws(
  () => buildAdvertisingPrompt({ ...product, name: 'Lavadora Estelectric (OTRO)' }),
  /debe terminar con el código de proveedor/,
);
assert.match(buildAdvertisingPrompt({ ...product, status: 'active', availability_status: 'available', stock: 3 }), /Producto Nuevo\./);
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
const featureBlock = sevenFeaturesPrompt.match(/Características \(solo los 7 primeros bullets, en orden\):\n([\s\S]*?)\nPrecio exacto:/)?.[1] || '';
assert.equal((featureBlock.match(/^- /gm) || []).length, 7);
assert.match(featureBlock, /Característica 7/);
assert.doesNotMatch(featureBlock, /Característica [89]/);
assert.ok(prompt.length < 3300, `El prompt de ejemplo debe mantenerse compacto (${prompt.length} caracteres)`);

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
