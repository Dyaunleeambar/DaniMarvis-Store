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
assert.match(versions.version1, /🏷️ DaniMarvis-Store/);
assert.match(versions.version1, /Nevera EKO 3\.5 pies – \$235 USD/);
assert.doesNotMatch(versions.version1, /\(GE\)/);
assert.match(versions.version1, /Envío gratis a Matanzas, Cienfuegos y Villa Clara/);
assert.match(versions.version1, /Envío gratis a Matanzas y Cienfuegos/);
assert.match(versions.version1, /Garantía de 2 meses/);
assert.match(versions.version2, /🏷️ 🏷️/);
assert.match(versions.version2, /Capacidad: 100 L/);
assert.match(versions.version2, /Pantalla: 43 pulgadas/);
assert.match(versions.version3, /🏷️ 🏷️ 🏷️/);
assert.match(versions.version3, /Tipo: Refrigerador y congelador/);
assert.match(versions.version3, /#DaniMarvis_Store/);

assert.throws(
  () => generarVersionesPublicacion([{ ...products[0], provider_name: 'Proveedor sin zona' }]),
  /No hay zonas de envío configuradas/
);
assert.throws(() => generarVersionesPublicacion([]), /Selecciona al menos un producto/);

console.log('Prueba de plantillas de publicación: OK');
