import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync('frontend/js/views/publicationsView.js', 'utf8');

assert.match(source, /role="button" tabindex="0" title="Clic para ampliar"/);
assert.match(source, /thumbs\.querySelectorAll\('\.img-thumb img'\)/);
assert.match(source, /window\._openLightbox\(imgs, idx\)/);
assert.match(source, /event\.key !== 'Enter' && event\.key !== ' '/);
assert.match(source, /button\.addEventListener\('click', event =>/);

console.log('Planificador: vista ampliada de imágenes de publicación OK');
