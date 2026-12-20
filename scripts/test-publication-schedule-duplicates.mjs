import assert from 'node:assert/strict';
import fs from 'node:fs';

const viewSource = fs.readFileSync('frontend/js/views/publicationsView.js', 'utf8');
const apiSource = fs.readFileSync('frontend/js/db/api.js', 'utf8');
const routeSource = fs.readFileSync('backend/routes/publications.js', 'utf8');

assert.match(viewSource, /Duplicar publicación/);
assert.match(viewSource, /Agregar otro horario/);
assert.match(viewSource, /dup-schedule-rotate/);
assert.match(viewSource, /Crear duplicados/);
assert.match(viewSource, /duplicatePublicationSchedules/);
assert.doesNotMatch(viewSource, /Publicación duplicada como material\. Abrí el Planificador/);

assert.match(apiSource, /duplicatePublicationSchedules/);
assert.match(apiSource, /duplicate-schedules/);

assert.match(routeSource, /router\.post\('\/:id\/duplicate-schedules'/);
assert.match(routeSource, /schedules\.length > 100/);
assert.match(routeSource, /fecha u hora ya pasada/);
assert.match(routeSource, /mismo horario más de una vez/);
assert.match(routeSource, /rotate_groups/);
assert.match(routeSource, /transaccion\(db/);
assert.match(routeSource, /resolveAccountAssignment/);
assert.match(routeSource, /orig\.account_id \|\| null/);
assert.match(viewSource, /name="account_id"/);
assert.match(viewSource, /payload\.account_id/);

console.log('Duplicado múltiple: modal, validación y batch transaccional OK');
