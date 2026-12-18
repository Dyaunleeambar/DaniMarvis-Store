import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../frontend/js/views/publicationsView.js', import.meta.url), 'utf8');

assert.match(source, /id="plan-disponibilidad"/);
assert.match(source, /id="plan-catalogo"/);
assert.match(source, /id="plan-estado"/);
assert.match(source, /<option value="available" selected>Disponible<\/option>/);
assert.match(source, /<option value="unavailable">Agotado<\/option>/);
assert.match(source, /<option value="unknown">Por confirmar<\/option>/);
assert.match(source, /<option value="visible">Visible en catálogo<\/option>/);
assert.match(source, /<option value="hidden">Oculto del catálogo<\/option>/);
assert.match(source, /<option value="active" selected>Activos<\/option>/);
assert.match(source, /<option value="inactive">Archivados<\/option>/);

assert.doesNotMatch(source, /plan-estado[\s\S]{0,400}<option value="stock">Con existencias<\/option>/);
assert.doesNotMatch(source, /plan-estado[\s\S]{0,400}<option value="no-stock">Sin existencias<\/option>/);
assert.match(source, /const availability = product\.availability_status \|\| 'unknown'/);
assert.match(source, /if \(selEstado\.value === 'active' && !active\) return false/);
assert.match(source, /if \(selCatalogo\.value === 'visible' && !visible\) return false/);
assert.match(source, /if \(selCatalogo\.value === 'hidden' && visible\) return false/);

console.log('Filtros del Planificador: disponibilidad, catálogo y estado separados OK');
