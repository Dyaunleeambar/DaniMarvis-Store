import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findPublicationTextConflicts } from '../frontend/js/utils/publicationTextConflicts.js';

const event = (id, text, group, at, status = 'pending') => ({
  id,
  product_name: `Producto ${id}`,
  publish_text: text,
  destinos: [{
    group_name: group,
    scheduled_at: at,
    published_at: status === 'published' ? at : null,
    status,
  }],
});

const hour = 60 * 60 * 1000;
const start = Date.parse('2026-12-17T10:00:00Z');
const events = [
  event('a', 'Oferta de hoy\nPrecio: $10', 'Grupo A', new Date(start).toISOString()),
  event('b', '  OFERTA de hoy   Precio: $10 ', 'grupo a', new Date(start + 59 * 60000).toISOString()),
  event('c', 'Oferta de hoy Precio: $10', 'Grupo A', new Date(start + hour + 59 * 60000).toISOString()),
  event('d', 'Oferta de hoy Precio: $10', 'Grupo B', new Date(start + 5 * 60000).toISOString()),
  event('e', 'Texto distinto', 'Grupo A', new Date(start + 5 * 60000).toISOString()),
  event('f', 'Oferta de hoy Precio: $10', 'Grupo A', new Date(start + 10 * 60000).toISOString(), 'cancelled'),
];

const conflicts = findPublicationTextConflicts(events);
assert.equal(conflicts.get('a').length, 1);
assert.equal(conflicts.get('a')[0].other_id, 'b');
assert.equal(conflicts.get('a')[0].minutes, 59);
assert.equal(conflicts.get('b')[0].other_id, 'a');
assert.equal(conflicts.get('c').length, 0, 'exactly one hour is permitted');
assert.equal(conflicts.get('d').length, 0, 'different groups do not conflict');
assert.equal(conflicts.get('e').length, 0, 'different text does not conflict');
assert.equal(conflicts.get('f').length, 0, 'cancelled destinations are ignored');

const published = event('published', 'Same text', 'Group C', new Date(start).toISOString(), 'published');
const upcoming = event('upcoming', 'Same text', 'Group C', new Date(start + 30 * 60000).toISOString());
assert.equal(findPublicationTextConflicts([published, upcoming]).get('upcoming').length, 1);

const viewSource = fs.readFileSync('frontend/js/views/publicationsView.js', 'utf8');
assert.match(viewSource, /findPublicationTextConflicts\(agenda\?\.eventos/);
assert.match(viewSource, /Texto repetido antes de 1 hora/);
assert.match(viewSource, /window\._agendaReprogramar\('\$\{e\.id\}'/);

console.log('Prueba de conflictos de texto en agenda: OK');
