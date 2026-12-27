import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildCommissionPreview,
  matchCommissionRule,
  parseCommissionList,
} from '../backend/lib/providerCommissionParser.js';

const commissionList = `👉2 usd 💵
✨Controlador de voltaje 
👉3 usd 💵
✨soporte de TV 
✨Soporte de split 
✨arroceras
✨fogón de gas de 1 quemador  
✨sandwichera
✨merenguera 
✨olla de presión menos de 7lts
✨licuadora (que valga menos de 50 usd)
✨Plancha de ropa 
👉5 usd 💵
✨Licuadoras recargables 
✨pesa digital 
✨máquina de contar dinero 
✨fogón de inducción con caldero
✨combo de fogón de petróleo y olla de 3 pistones 
✨bicicletas hasta la de “20”
✨reinas q valgan menos de 55 usd
✨licuadoras (que valgan a partir de 50 usd)
✨cajitas de TV
✨turbinas (todas)
✨fogones (todos)
✨Cafeteras eléctricas 
✨ventiladores(todos)
✨freidora 
✨microondas
✨juego de caldero
✨panel solar
✨juego de ollitas (calabazas)
✨olla de presión a partir de 7lts
✨bocinas de música 
✨filtros de agua 
✨Horno- Freidora 
✨lámpara solar 
✨cable de cobre
✨gato hidráulico 
✨Ollas de bajo consumo
✨Moledora de carne 
👉7 usd 💵
✨Juego de baño 
✨combo de fogón de inducción y cafetera 
✨Combo de fogón de gas y olla de presión 
✨Combo de fogón de inducción y olla de presión 
✨Combo de fogón + juego de calderos 
✨máquina de capuchino
✨calentador de pared 
✨TV de 32"
✨reina a partir de 55usd en adelante 
✨lavadora semiautomática 
✨hidrolavadora 
✨aspiradora de 25lts
✨colchones 
✨lasqueadora 
✨Freidora doble 
👉8 usd 💵
✨combo de reina y arrocera 
👉10 usd 💵
✨calentador de agua central 
✨bicicleta a partir de la de 24
✨combo de TV de 32" + cajita 
✨TV de 43" en adelante 
✨freezer hasta el de 6 pies
✨lavadora automática 
✨secadora a vapor 
✨turbina sumergible 
✨dispensadores de agua 
👉11 usd 💵
✨Nevera (- de 7 pies)  + controlador de voltaje 
👉12 usd 💵
✨splits de 1T
✨freezer a partir del de 7 pies en adelante 
✨refrigeradores 
👉13 usd 💵
✨Nevera (+ de 7 pies ) + controlador 
👉15 usd 💵
✨Estaciones de energía (ecloflow, bluetti,etc )
✨Lavadora con sacado a vapor de 11kg
👉20 usd 💵
✨refrigeradores a partir del de 16 pies 
✨Splits de 2T
✨Freezer a partir del de 16 pies 
✨Combo de estación con 1 panel 
✨Combo de refrigerador + nevera 
👉22 usd 💵
✨Nevera (grandes)+ refrigerador+ controlador de voltaje 
👉25 usd 💵
✨freezer de 28p
✨Bicicleta eléctrica de 1250 usd 
✨Combo estación con 2 paneles 
✨Lavadora automática LG con secadora al vapor 14 kg 
👉50 usd 💵
✨kit de energía solar
✨Bicimoto JMD`;

const parsed = parseCommissionList(commissionList);
const recognized = parsed.filter(row => row.status === 'recognized');
const byKey = new Map(recognized.map(row => [row.keyword_key, row]));

assert.equal(byKey.get('soporte tv').commission_value, 3);
assert.equal(byKey.get('soporte split').commission_value, 3);
assert.equal(byKey.get('licuadora recargable').commission_value, 5);
assert.equal(byKey.get('bicicleta 20').commission_value, 5);
assert.equal(byKey.get('bicicleta 24').commission_value, 10);
assert.equal(byKey.get('bicicleta electrico').commission_value, 25);
assert.equal(byKey.get('tv 32').commission_value, 7);
assert.equal(byKey.get('tv 43').commission_value, 10);
assert.equal(byKey.get('freezer 6 pie').commission_value, 10);
assert.equal(byKey.get('freezer 7 pie').commission_value, 12);
assert.equal(byKey.get('freezer 16 pie').commission_value, 20);
assert.equal(byKey.get('freezer 28 pie').commission_value, 25);
assert.equal(byKey.get('split 1 tonelada').commission_value, 12);
assert.equal(byKey.get('split 2 tonelada').commission_value, 20);

const licuadoraChoice = parsed.find(row => row.status === 'choice_required' && row.keyword_key === 'licuadora');
assert.deepEqual(licuadoraChoice.choices.map(choice => choice.commission_value), [3, 5]);
const reinaChoice = parsed.find(row => row.status === 'choice_required' && row.keyword_key === 'reina');
assert.deepEqual(reinaChoice.choices.map(choice => choice.commission_value), [5, 7]);
assert.ok(parsed.some(row => row.status === 'unrecognized' && row.reason === 'combo omitido'));

const preview = buildCommissionPreview(
  '👉3 usd\nlicuadora que valga menos de 50 usd\n👉5 usd\nlicuadora que valga a partir de 50 usd\ncajitas de TV',
  [
    { id: 'licuadora-rule', keyword: 'Licuadora', commission_value: 2, commission_currency: 'USD' },
    { id: 'aspiradora-rule', keyword: 'Aspiradora', commission_value: 7, commission_currency: 'USD' },
  ],
);
assert.equal(preview.rows.find(row => row.keyword_key === 'licuadora').status, 'choice_required');
assert.equal(preview.rows.find(row => row.keyword_key === 'cajita tv').status, 'new');
assert.equal(preview.rows.find(row => row.keyword_key === 'aspiradora').status, 'absent');

const supportTv = matchCommissionRule('Soporte de TV', [
  { keyword: 'TV', commission_value: 7, commission_currency: 'USD' },
  { keyword: 'Soporte de TV', commission_value: 3, commission_currency: 'USD' },
]);
assert.equal(supportTv.commission_value, 3);
assert.equal(matchCommissionRule('TV 32', [
  { keyword: 'TV', commission_value: 7, commission_currency: 'USD' },
  { keyword: 'TV 43', commission_value: 10, commission_currency: 'USD' },
]).commission_value, 7);
assert.equal(matchCommissionRule('Freezer 7 pies', [
  { keyword: 'Freezer 6 pies', commission_value: 10, commission_currency: 'USD' },
  { keyword: 'Freezer 7 pies', commission_value: 12, commission_currency: 'USD' },
]).commission_value, 12);

const ambiguous = matchCommissionRule('Licuadora', [
  { keyword: 'Licuadora', commission_value: 2, commission_currency: 'USD' },
  { keyword: 'Licuadora', commission_value: 5, commission_currency: 'USD' },
]);
assert.equal(ambiguous.ambiguous, true);
assert.equal(ambiguous.commission_value, null);

const providersView = fs.readFileSync(
  path.join(process.cwd(), 'frontend', 'js', 'views', 'providersView.js'),
  'utf8',
);
assert.match(providersView, /api\.previewCommissionRules/);
assert.match(providersView, /api\.applyCommissionRules/);
assert.match(providersView, /api\.reviewCommissionRules/);
assert.match(providersView, /api\.applyCommissionReview/);

const productsView = fs.readFileSync(
  path.join(process.cwd(), 'frontend', 'js', 'views', 'productsView.js'),
  'utf8',
);
assert.match(productsView, /btn-suggest-commission/);
assert.match(productsView, /matchCommission\(true\)/);

console.log('Comisiones de proveedores fase 3: parser, preview y matching OK');
