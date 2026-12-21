import assert from 'node:assert/strict';
import { generarVersionesPublicacion } from '../frontend/js/utils/publicationTextTemplates.js';

const products = [
  {
    id: 'fridge-erika',
    name: 'Nevera EKO 3.5 pies (GE)',
    category: 'neveras',
    price: 235,
    warranty: '2 meses',
    provider_name: 'MipymeGabriel y Erika',
    description: 'Características esenciales:\n💥 Capacidad: 100 L\n💥 Tipo: Refrigerador y congelador\n‼️ Garantía: 2 meses',
  },
  {
    id: 'tv-lorena',
    name: 'Smart TV Royal 43',
    category: 'televisores',
    price: 260,
    warranty: '2 meses',
    provider_name: 'Ventas Lorena',
    description: 'Características esenciales:\n💥 Pantalla: 43 pulgadas\n💥 Resolución: Full HD',
  },
];

const versions = generarVersionesPublicacion(products);
assert.deepEqual(Object.keys(versions), ['version1', 'version2', 'version3', 'version4']);

for (const text of Object.values(versions)) {
  assert.match(text, /^#DaniMarvis_Store\n/);
  assert.match(text, /\+53 53760493 \/ \+53 54115666/);
  assert.match(text, /https:\/\/dyaunleeambar\.github\.io\/DaniMarvis-Store\/public-catalog\//);
  assert.doesNotMatch(text, /Versión [1-4]/);
  assert.doesNotMatch(text, /\(GE\)/);
}

assert.ok(
  versions.version1.indexOf('WhatsApp ☎️') < versions.version1.indexOf('Catálogo:'),
  'version1 keeps WhatsApp before the catalog',
);
assert.ok(
  versions.version2.indexOf('WhatsApp ☎️') < versions.version2.indexOf('Catálogo:'),
  'version2 keeps WhatsApp before the catalog',
);
assert.ok(
  versions.version3.indexOf('Catálogo:') < versions.version3.indexOf('WhatsApp ☎️'),
  'version3 puts the catalog before WhatsApp',
);
assert.ok(
  versions.version4.indexOf('Catálogo:') < versions.version4.indexOf('WhatsApp ☎️'),
  'version4 puts the catalog before WhatsApp',
);

assert.match(versions.version1, /📲 Escríbenos por estos productos/);
assert.match(versions.version1, /Nevera EKO 3\.5 pies/);
assert.doesNotMatch(versions.version1, /\$ 235 USD/);
assert.match(versions.version1, /Productos nuevos/);
assert.match(versions.version1, /Garantía de 2 meses/);
assert.match(versions.version1, /🚚 Envío Gratis:/);
assert.match(versions.version1, /Quiénes somos\nGestores de ventas que trabajan directamente con importadores/);

assert.match(versions.version2, /Nevera EKO 3\.5 pies — \$ 235 USD/);
assert.match(versions.version2, /Smart TV Royal 43 — \$ 260 USD/);
assert.match(versions.version2, /Formas de pago: USD, MN al cambio del día \(previo acuerdo\) y Zelle/);
assert.doesNotMatch(versions.version2, /Matanzas|Cienfuegos|Villa Clara/);
assert.doesNotMatch(versions.version2, /Capacidad: 100 L/);

assert.match(versions.version3, /🚚 Envío Gratis:/);
assert.doesNotMatch(versions.version3, /proveedor MM/i);
assert.match(versions.version3, /Nevera EKO 3\.5 pies: Matanzas, Cienfuegos y Villa Clara/);
assert.match(versions.version3, /Smart TV Royal 43: Matanzas y Cienfuegos/);
assert.match(versions.version3, /Formas de pago: USD, MN al cambio del día \(previo acuerdo\) y Zelle/);

assert.match(versions.version4, /Capacidad: 100 L/);
assert.match(versions.version4, /Productos nuevos/);
assert.match(versions.version4, /Tipo: Refrigerador y congelador/);
assert.match(versions.version4, /Pantalla: 43 pulgadas/);
assert.match(versions.version4, /Garantía: 2 meses/);
assert.match(versions.version4, /Envío gratis a Matanzas, Cienfuegos y Villa Clara/);
assert.match(versions.version4, /Envío gratis a Matanzas y Cienfuegos/);

assert.throws(
  () => generarVersionesPublicacion([{ ...products[0], provider_name: 'Proveedor sin zona' }]),
  /No hay zonas de envío configuradas/
);
assert.throws(() => generarVersionesPublicacion([]), /Selecciona al menos un producto/);

console.log('Prueba de plantillas de publicación: OK');
