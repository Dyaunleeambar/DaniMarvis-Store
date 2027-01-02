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

for (const text of [versions.version1, ...Object.values(versions).slice(1)]) {
  assert.match(text, /\+53 53760493 \/ \+53 54115666/);
  assert.match(text, /https:\/\/dyaunleeambar\.github\.io\/DaniMarvis-Store\/public-catalog\//);
  assert.doesNotMatch(text, /\(GE\)/);
}

assert.ok(
  versions.version1.indexOf('WhatsApp ☎️') < versions.version1.indexOf('Catálogo:'),
  'version1 keeps WhatsApp before the catalog',
);
assert.ok(
  versions.version2.indexOf('Catálogo:') < versions.version2.indexOf('WhatsApp ☎️'),
  'version2 restores the previous catalog-first header',
);
assert.ok(
  versions.version3.indexOf('Catálogo:') < versions.version3.indexOf('Contáctanos al WhatsApp'),
  'version3 puts the catalog before its WhatsApp call to action',
);
assert.ok(
  versions.version4.startsWith('📋 DaniMarvis-Store'),
  'the restored detailed version uses a distinct clipboard icon',
);

assert.match(versions.version1, /^#DaniMarvis_Store\n/);
assert.match(versions.version1, /🏷️ Precios de los productos/);
assert.match(versions.version1, /Nevera EKO 3\.5 pies — \$ 235 USD/);
assert.match(versions.version1, /Smart TV Royal 43 — \$ 260 USD/);
assert.match(versions.version1, /Formas de pago: USD, MN al cambio del día \(previo acuerdo\) y Zelle/);
assert.doesNotMatch(versions.version1, /Matanzas|Cienfuegos|Villa Clara|Capacidad: 100 L/);

assert.match(versions.version2, /PRODUCTOS SELECCIONADOS – NUEVOS/);
assert.match(versions.version2, /Interesados al WhatsApp/);
assert.match(versions.version2, /Mensajería Gratis con Garantía y Factura/);
assert.match(versions.version2, /Nevera EKO 3\.5 pies – \$235 USD/);
assert.match(versions.version2, /Envío gratis a Matanzas, Cienfuegos y Villa Clara/);
assert.match(versions.version2, /Envío gratis a Matanzas y Cienfuegos/);
assert.match(versions.version2, /Productos nuevos con Garantía de 2 meses y Factura/);

assert.match(versions.version3, /Contáctanos al WhatsApp/);
assert.match(versions.version3, /Envío Gratis según la zona de cada producto/);
assert.match(versions.version3, /Nevera EKO 3\.5 pies – \$235 USD.*\n   🔹 Capacidad: 100 L · Tipo: Refrigerador y congelador/s);
assert.match(versions.version3, /Smart TV Royal 43 – \$260 USD.*\n   🔹 Pantalla: 43 pulgadas · Resolución: Full HD/s);
assert.match(versions.version3, /Envío gratis a Matanzas y Cienfuegos/);

assert.match(versions.version4, /Escríbenos al WhatsApp/);
assert.match(versions.version4, /Nevera EKO 3\.5 pies – \$235 USD/);
assert.match(versions.version4, /Capacidad: 100 L/);
assert.match(versions.version4, /Tipo: Refrigerador y congelador/);
assert.match(versions.version4, /Pantalla: 43 pulgadas/);
assert.match(versions.version4, /Envío gratis a Matanzas, Cienfuegos y Villa Clara/);
assert.match(versions.version4, /Envío gratis a Matanzas y Cienfuegos/);

const uniformShipping = generarVersionesPublicacion(products.map(product => ({
  ...product,
  provider_name: 'Proveedor Erika',
})));
assert.match(uniformShipping.version2, /🚚 ENVÍO GRATIS:\n✅ Matanzas, Cienfuegos y Villa Clara/);
assert.doesNotMatch(uniformShipping.version2, /Nevera EKO 3\.5 pies.*Envío gratis a/);
assert.match(uniformShipping.version3, /Envío Gratis a Matanzas, Cienfuegos y Villa Clara/);

const differentWarranties = generarVersionesPublicacion([
  products[0],
  { ...products[1], warranty: '6 meses' },
]);
assert.match(differentWarranties.version2, /Smart TV Royal 43.*\(Garantía: 6 meses\)/);
assert.match(differentWarranties.version2, /Productos nuevos con Garantía y Factura/);
assert.doesNotMatch(differentWarranties.version2, /Garantía de 2 meses/);

assert.match(
  generarVersionesPublicacion([products[0]]).version2,
  /❄️ REFRIGERADORES Y NEVERAS – NUEVOS ✅/,
  'a single product category uses its category as the title',
);

assert.throws(
  () => generarVersionesPublicacion([{ ...products[0], provider_name: 'Proveedor sin zona' }]),
  /No hay zonas de envío configuradas/
);
assert.throws(() => generarVersionesPublicacion([]), /Selecciona al menos un producto/);

console.log('Prueba de plantillas de publicación: OK');
