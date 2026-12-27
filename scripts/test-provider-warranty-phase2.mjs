import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildWarrantyPreview,
  matchProviderRule,
  parseGuaranteeList,
  warrantyTextsEqual,
} from '../backend/lib/providerRuleParser.js';

const guaranteeList = `☀️arroceras- 1 mes
🔅reinas- 1 mes
🔅licuadoras -1 mes
🔅ventilador recargable- 15 días
🔅ventilador eléctrico- 1 mes
🔅freidora- 1 mes
🔅turbinas- 15 días 
🔅calderos- no tiene 
🔅bocinas- 15 dias
🔅hidrolavadora- 1 mes 
🔅olla de presión- no tiene 
🔅cafetera eléctrica- 1 mes
🔅cajita de TV-1 mes 
🔅microo- 1 mes
🔅colchón- no tiene 
🔅filtro de agua- no tiene 
🔅fogones (de gas y eléctrico)-1 mes
🔅fogones(gasolina y petróleo)- no tiene 
🔅TV- 1 mes 
🔅lámpara solar- no tiene 
🔅lasqueadora- 1 mes 
🔅lavadoras- 2 meses
🔅splits- 2 meses
🔅Freezers- 2 meses
🔅Refrigeradores- 2 meses
🔅calentadores- 2 meses
🔅dispensador- 2 meses
🔅secadora a vapor- 2 meses
🔅bicicleta- no tiene 
🔅panel solar- no tiene 
🔅estaciones de energía solar- no tiene
🔅Kit de energía solar- no tiene
🔅sándwichera- 1 mes
🔅merenguera- 1 mes
🔅aspiradora de 25 lts- 1 mes
🔅horno- freidora- 1 mes
🔅freidoras - 1 mes
🔅bicicleta - no tiene
☀️Moledora de carne - 1 mes 
☀️Plancha de ropa - 15 días 
☀️mini bar - 1 mes 
☀️Pesa digital - 1 mes
☀️Contadora de dinero - 1 mes 
☀️ollas de bajo consumo - 1 mes 
☀️aspiradora - 1 mes 
☀️bicicletas eléctricas,bicimotos,motorinas - no tiene
☀️Gato hidráulico- no tiene`;

const parsed = parseGuaranteeList(guaranteeList);
const recognized = parsed.filter(row => row.status === 'recognized');
const byKey = new Map(recognized.map(row => [row.keyword_key, row]));

assert.equal(byKey.get('arrocera').warranty_text, '1 mes');
assert.equal(byKey.get('microondas').warranty_text, '1 mes', 'microo se interpreta como microondas');
assert.equal(byKey.get('fogon gas electrico').warranty_text, '1 mes');
assert.equal(byKey.get('fogon gasolina petroleo').warranty_text, 'No tiene');
assert.equal(byKey.get('aspiradora 25 litro').warranty_text, '1 mes');
assert.equal(byKey.get('bicicleta electrico').warranty_text, 'No tiene');
assert.equal(byKey.get('bicimoto').warranty_text, 'No tiene');
assert.equal(byKey.get('motorina').warranty_text, 'No tiene');
assert.ok(parsed.some(row => row.status === 'unrecognized' && row.reason === 'combo omitido'));

const unknown = parseGuaranteeList('Filtro de agua- sin información');
assert.equal(unknown[0].warranty_text, 'Sin información');
assert.equal(unknown[0].warranty_kind, 'unknown');
assert.equal(warrantyTextsEqual('No tiene garantía', 'No tiene'), true);
assert.equal(warrantyTextsEqual('No tiene', 'Sin información'), false);

const preview = buildWarrantyPreview(
  'lavadoras- 2 meses\ncalderos- no tiene\nfreidoras- 1 mes\nlínea inválida',
  [
    { id: 'lavadora-rule', keyword: 'Lavadoras', warranty_text: '1 mes' },
    { id: 'freidora-rule', keyword: 'Freidora', warranty_text: '1 mes' },
    { id: 'aspiradora-rule', keyword: 'Aspiradora', warranty_text: '1 mes' },
  ],
);
assert.equal(preview.rows.find(row => row.keyword_key === 'lavadora').status, 'changed');
assert.equal(preview.rows.find(row => row.keyword_key === 'freidora').status, 'unchanged');
assert.equal(preview.rows.find(row => row.keyword_key === 'caldero').status, 'new');
assert.equal(preview.rows.find(row => row.keyword_key === 'aspiradora').status, 'absent');
assert.equal(preview.rows.find(row => row.status === 'unrecognized').reason, 'formato no reconocido');

const tvRule = [{ keyword: 'TV', warranty_text: '1 mes' }];
assert.equal(matchProviderRule('Soporte de TV', tvRule).matched, false);
assert.equal(matchProviderRule('Smart TV 43', tvRule).matched, true);
assert.equal(matchProviderRule('TV 43', [
  { keyword: 'TV', warranty_text: '1 mes' },
  { keyword: 'TV 43', warranty_text: '2 meses' },
]).warranty_text, '2 meses');

const fogonRule = [{ keyword: 'fogones (de gas y eléctrico)', warranty_text: '1 mes' }];
assert.equal(matchProviderRule('Fogón de gas', fogonRule).matched, true);
assert.equal(matchProviderRule('Fogón eléctrico', fogonRule).matched, true);
assert.equal(matchProviderRule('Fogón gasolina', fogonRule).matched, false);

const aspiradoraRule = [{ keyword: 'Aspiradora de 25 lts', warranty_text: '1 mes' }];
assert.equal(matchProviderRule('Aspiradora de 25 litros', aspiradoraRule).matched, true);
assert.equal(matchProviderRule('Aspiradora de 20 litros', aspiradoraRule).matched, false);

const ambiguity = matchProviderRule('TV 43', [
  { keyword: 'TV 43', warranty_text: '1 mes' },
  { keyword: 'Televisor 43', warranty_text: '2 meses' },
]);
assert.equal(ambiguity.ambiguous, true);
assert.equal(ambiguity.warranty_text, null);

const providersView = fs.readFileSync(
  path.join(process.cwd(), 'frontend', 'js', 'views', 'providersView.js'),
  'utf8',
);
assert.match(providersView, /api\.previewWarrantyRules/);
assert.match(providersView, /api\.applyWarrantyRules/);
assert.match(providersView, /api\.reviewWarrantyRules/);
assert.match(providersView, /api\.applyWarrantyReview/);

const productsView = fs.readFileSync(
  path.join(process.cwd(), 'frontend', 'js', 'views', 'productsView.js'),
  'utf8',
);
assert.match(productsView, /btn-suggest-warranty/);
assert.match(productsView, /matchWarranty\(true\)/);
assert.doesNotMatch(productsView, /if \(!warrantyInput \|\| product\) return/);

console.log('Garantías de proveedores fase 2: parser, vista previa y matching OK');
