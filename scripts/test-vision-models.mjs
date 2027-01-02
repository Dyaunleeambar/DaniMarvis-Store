import { filtrarModelosVision, parsearCatalogoVisionOpenRouter } from '../backend/lib/visionModels.js';

let fallos = 0;
function ok(nombre, cond) {
  if (cond) console.log('  ok   ' + nombre);
  else { console.log('  FALLA ' + nombre); fallos++; }
}

const modelos = parsearCatalogoVisionOpenRouter({
  data: [
    {
      id: 'google/gemma-4-31b-it:free',
      name: 'Google: Gemma 4 31B (free)',
      architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] },
      pricing: { prompt: '0', completion: '0' },
    },
    {
      id: 'vendor/free-vision',
      name: 'Free Vision',
      architecture: { input_modalities: ['image', 'text'], output_modalities: ['text'] },
      pricing: { prompt: '0', completion: '0' },
    },
    {
      id: 'vendor/paid-vision',
      name: 'Paid Vision',
      architecture: { input_modalities: ['image'], output_modalities: ['text'] },
      pricing: { prompt: '0.00001', completion: '0.00002' },
    },
    {
      id: 'vendor/text-only:free',
      name: 'Text Only Free',
      architecture: { input_modalities: ['text'], output_modalities: ['text'] },
      pricing: { prompt: '0', completion: '0' },
    },
  ],
});

console.log('\n1. el catálogo conserva solo modelos que reciben imágenes y responden texto');
ok('descarta modelos solo de texto', modelos.length === 3);
ok('identifica variantes gratuitas por ID y precio',
  modelos.filter(model => model.free).length === 2);

console.log('\n2. la búsqueda filtra por términos y marca gratuita');
ok('free devuelve solo modelos gratuitos',
  filtrarModelosVision(modelos, 'free').length === 2);
ok('buscar por nombre encuentra Gemma',
  filtrarModelosVision(modelos, 'gemma').some(model => model.id === 'google/gemma-4-31b-it:free'));
ok('combina varios términos',
  filtrarModelosVision(modelos, 'free gemma').length === 1);
ok('consulta vacía no devuelve el catálogo completo',
  filtrarModelosVision(modelos, '').length === 0);

let error = '';
try { parsearCatalogoVisionOpenRouter({}); } catch (err) { error = err.message; }
ok('reporta un catálogo inválido', /catálogo.*inválido/i.test(error));

console.log(fallos ? `\n${fallos} prueba(s) fallaron\n` : '\nTodo en verde\n');
process.exit(fallos ? 1 : 0);
