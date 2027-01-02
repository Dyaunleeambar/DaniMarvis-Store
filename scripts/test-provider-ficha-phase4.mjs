import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danimarvis-provider-ficha-phase4-'));
process.env.DANIMARVIS_DB = path.join(tempDir, 'test.db');
process.env.DANIMARVIS_ENV_PATH = path.join(tempDir, '.env');
process.env.DANIMARVIS_IMPORT_DIR = path.join(tempDir, 'precios-importacion');

let server;
let closeDB = () => {};
try {
  const { getDB, initDB, closeDB: closeDatabase } = await import(pathToFileURL(path.join(process.cwd(), 'backend', 'db', 'database.js')));
  closeDB = closeDatabase;
  await initDB();
  const db = getDB();
  const columns = db.prepare('PRAGMA table_info(providers)').all().map(row => row.name);
  for (const column of [
    'route_days',
    'commission_payment_days',
    'payment_methods',
    'work_methods',
    'warranty_conditions',
    'client_texts',
    'order_template',
  ]) {
    assert.ok(columns.includes(column), `providers debe tener ${column}`);
  }

  const providerRouter = (await import(pathToFileURL(path.join(process.cwd(), 'backend', 'routes', 'providers.js')))).default;
  const app = express();
  app.use(express.json());
  app.use('/api/providers', providerRouter);
  app.use((error, req, res, next) => res.status(500).json({ error: error.message || String(error) }));
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/providers`;
  const request = async (method, route = '', body) => {
    const response = await fetch(`${baseUrl}${route}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    return { status: response.status, data };
  };

  const created = await request('POST', '', {
    name: 'Proveedor Ficha',
    contact: 'Contacto',
    phone: '555',
    email: 'correo@example.com',
    info: 'Información existente',
    notes: 'Notas existentes',
    commission_currency: 'USD',
  });
  assert.equal(created.status, 201);
  const providerId = created.data.id;
  const updated = await request('PUT', `/${providerId}`, {
    route_days: 'Lunes, miércoles',
    commission_payment_days: 'Viernes',
    payment_methods: 'USD, MN, Zelle',
    work_methods: 'Entrega a domicilio',
    warranty_conditions: 'Garantía desde la entrega',
    client_texts: 'Texto uno\nTexto dos',
    order_template: 'Artículo: {artículo}\nCantidad: {cantidad}',
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.info, 'Información existente', 'actualizar ficha conserva info');
  assert.equal(updated.data.notes, 'Notas existentes', 'actualizar ficha conserva notas');
  assert.equal(updated.data.route_days, 'Lunes, miércoles');
  assert.equal(updated.data.payment_methods, 'USD, MN, Zelle');
  assert.equal(updated.data.warranty_conditions, 'Garantía desde la entrega');
  assert.equal(updated.data.client_texts, 'Texto uno\nTexto dos');
  assert.equal(updated.data.order_template, 'Artículo: {artículo}\nCantidad: {cantidad}');

  const fetched = await request('GET', `/${providerId}`);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.data.commission_payment_days, 'Viernes');
  assert.equal(fetched.data.work_methods, 'Entrega a domicilio');
  assert.equal(fetched.data.order_template, 'Artículo: {artículo}\nCantidad: {cantidad}');

  db.prepare('UPDATE providers SET warranty_conditions = ?, client_texts = ? WHERE id = ?')
    .run('Condiciones previas', 'Texto guardado previo', providerId);
  db.guardar();
  const migrationScript = `
    import { initDB, getDB } from './backend/db/database.js';
    await initDB();
    const migrated = getDB().prepare(
      'SELECT warranty_conditions, client_texts FROM providers WHERE id = ?',
    ).get(${JSON.stringify(providerId)});
    console.log(JSON.stringify(migrated));
  `;
  const migrationOutput = execFileSync(process.execPath, ['--input-type=module', '-e', migrationScript], {
    cwd: process.cwd(),
    env: { ...process.env, DANIMARVIS_DB: process.env.DANIMARVIS_DB },
  }).toString();
  const migrationResult = JSON.parse(migrationOutput.trim().split(/\r?\n/).pop());
  assert.equal(migrationResult.warranty_conditions, 'Condiciones previas\n\nTexto guardado previo');
  assert.equal(migrationResult.client_texts, '');

  const source = fs.readFileSync(
    path.join(process.cwd(), 'frontend', 'js', 'views', 'providersView.js'),
    'utf8',
  );
  assert.match(source, /Datos de contacto/);
  assert.match(source, /Operación/);
  assert.match(source, /Garantías/);
  assert.match(source, /Comisiones/);
  assert.match(source, /Textos para clientes/);
  assert.match(source, /provider-client-texts-content/);
  assert.match(source, /provider-client-texts-resizer/);
  assert.match(source, /provider-client-texts__textarea/);
  assert.match(source, /provider-copy-order-template/);
  assert.match(source, /name="order_template"/);
  assert.doesNotMatch(source, /name="client_texts"/);
  assert.match(source, /syncClientTextsHeight = bindProviderClientTextsResizer\(container\)/);
  assert.match(source, /if \(tabName === 'client-texts'\) syncClientTextsHeight\?\.\(\)/);
  assert.match(source, /provider-warranty-search/);
  assert.match(source, /provider-warranty-toggle-all/);
  assert.match(source, /provider-warranty-clear/);
  assert.match(source, /provider-commission-search/);
  assert.match(source, /provider-commission-clear/);
  assert.match(source, /provider-commission-toggle-all/);
  assert.match(source, /data-warranty-edit-id/);
  assert.match(source, /data-commission-edit-id/);
  assert.match(source, /function openProviderRuleEditor\(providerId, rule, type, onSaved\)/);
  assert.match(source, /provider-rule-edit-warranty/);
  assert.match(source, /provider-rule-edit-commission/);
  assert.match(source, /provider-rule-edit-currency/);
  assert.match(source, /api\.applyWarrantyRules\(\{/);
  assert.match(source, /api\.applyCommissionRules\(\{/);
  assert.match(source, /providerCommissionSearchHtml\(commissionRules\.length\)/);
  assert.match(source, /function commissionRuleMatches\(rule, queryForms\)/);
  assert.match(source, /commissionForms\.some\(commission => commission\.replace\(\/,/);
  assert.match(source, /Number\(query\.replace\(',', '\.'\)\)/);
  assert.match(source, /No hay una regla para este artículo o importe/);
  assert.match(source, /api\.createCommissionRule\(\{/);
  assert.match(source, /api\.deleteCommissionRule\(ruleId\)/);
  const commissionSearchStart = source.indexOf('function providerCommissionSearchHtml');
  const commissionSearchEnd = source.indexOf('function commissionRuleMatches');
  assert.doesNotMatch(source.slice(commissionSearchStart, commissionSearchEnd), /commissionRulesHtml/);
  assert.match(source, /No hay una regla para este artículo/);
  assert.match(source, /function warrantySearchForms\(value\)/);
  assert.match(source, /\.normalize\('NFD'\)/);
  assert.match(source, /\.replace\(\/\\s\+\/g, ' '\)/);
  assert.match(source, /word\.endsWith\('s'\)/);
  assert.match(source, /word\.endsWith\('es'\)/);
  assert.match(source, /word\.endsWith\('ces'\)/);
  assert.match(source, /warrantyRuleMatches\(rule, queryForms\)/);
  assert.match(source, /api\.createWarrantyRule\(\{ provider_id: provider\.id, keyword, warranty_text \}\)/);
  assert.match(source, /api\.deleteWarrantyRule\(ruleId\)/);
  const warrantyPanelStart = source.indexOf('data-provider-panel="warranty"');
  const commissionPanelStart = source.indexOf('data-provider-panel="commission"');
  const warrantyPanelSource = source.slice(warrantyPanelStart, commissionPanelStart);
  assert.doesNotMatch(warrantyPanelSource, /warranty_conditions|provider-copy-warranty/);
  assert.match(source, /data-provider-panel="client-texts"[\s\S]*?name="warranty_conditions"[\s\S]*?name="order_template"/);
  assert.match(source, /provider-copy-warranty/);
  assert.match(source, /provider-layout/);
  assert.match(source, /provider-sidebar/);
  assert.match(source, /provider-ficha__tabs/);
  assert.match(source, /provider-data-summary/);
  assert.match(source, /provider-data-content/);
  assert.match(source, /provider-ficha__textarea--data/);
  assert.match(source, /provider-data-resizer/);
  assert.match(source, /bindProviderDataResizer/);
  assert.match(source, /provider-operation-resizer/);
  assert.match(source, /bindProviderOperationResizer/);
  assert.match(source, /provider-operation-summary-resizer/);
  assert.match(source, /bindProviderOperationSummaryResizer/);
  assert.match(source, /provider-operation-summary__textarea/);
  assert.match(source, /textarea\.style\.height = 'auto'/);
  assert.match(source, /textarea\.scrollHeight \+ textarea\.offsetHeight - textarea\.clientHeight/);
  assert.match(source, /requestAnimationFrame/);
  assert.match(source, /syncOperationContentHeight = bindProviderOperationResizer\(container\)/);
  assert.match(source, /syncOperationContentHeight\?\.\(\)/);
  assert.match(source, /provider-operation__textarea/);
  assert.match(source, /bindProviderClientTextsResizer\(container\)/);
  const dataResizerStart = source.indexOf('function bindProviderDataResizer');
  const operationResizerStart = source.indexOf('function bindProviderOperationResizer');
  const dataResizerSource = source.slice(dataResizerStart, operationResizerStart);
  assert.doesNotMatch(dataResizerSource, /return syncTextareaHeight/);
  assert.doesNotMatch(source, /syncTextareaHeight is not defined/);
  assert.doesNotMatch(source, /provider-operation-horizontal-resizer/);
  assert.doesNotMatch(source, /bindProviderOperationHorizontalResizer/);
  assert.match(source, /orderProvidersByProductCount\(providers\)\[0\]\?\.id/);
  assert.match(source, /const orderedProviders = orderProvidersByProductCount\(providers\)/);
  assert.match(source, /Number\(right\.product_count\).*Number\(left\.product_count\)/);
  assert.match(source, /provider-rule-badge--unknown/);
  assert.match(source, /provider-rule-badge--none/);
  assert.match(source, /provider-rule-badge--duration/);
  assert.match(source, /modal-content--provider-review/);
  assert.match(source, /allowBackdropClose: false/);

  const appSource = fs.readFileSync(
    path.join(process.cwd(), 'frontend', 'js', 'core', 'app.js'),
    'utf8',
  );
  assert.match(appSource, /overlay\.dataset\.allowBackdropClose/);
  assert.match(appSource, /options\.allowBackdropClose === false/);

  const componentsCss = fs.readFileSync(
    path.join(process.cwd(), 'frontend', 'css', 'components.css'),
    'utf8',
  );
  assert.match(componentsCss, /\.provider-layout\s*\{/);
  assert.match(componentsCss, /\.provider-sidebar\s*\{/);
  assert.match(componentsCss, /\.provider-ficha__tabs\s*\{/);
  assert.match(componentsCss, /\.provider-data-summary\s*\{/);
  assert.match(componentsCss, /\.provider-data-content\s*\{/);
  assert.match(componentsCss, /\.provider-data-resizer\s*\{/);
  assert.match(componentsCss, /\.provider-rule-search__controls\s*\{/);
  assert.match(componentsCss, /\.provider-rule-result\s*\{/);
  assert.match(componentsCss, /\.provider-rule-result__actions\s*\{/);
  assert.match(componentsCss, /\.provider-rule-edit__actions\s*\{/);
  assert.match(componentsCss, /\.provider-rule-no-match\s*\{/);
  assert.match(componentsCss, /\.provider-operation-content\s*\{/);
  assert.match(componentsCss, /\.provider-operation-resizer,\s*\.provider-client-texts-resizer\s*\{/);
  assert.match(componentsCss, /textarea\.provider-operation__textarea[\s\S]*?max-height:\s*none[\s\S]*?resize:\s*none/);
  assert.match(componentsCss, /\.provider-client-texts-content\s*\{/);
  assert.match(componentsCss, /\.provider-client-texts-resizer\s*\{/);
  assert.match(componentsCss, /textarea\.provider-client-texts__textarea[\s\S]*?max-height:\s*none[\s\S]*?resize:\s*none/);
  assert.match(componentsCss, /\.provider-operation-summary-resizer\s*\{/);
  assert.match(componentsCss, /textarea\.provider-operation-summary__textarea[\s\S]*?max-height:\s*none[\s\S]*?resize:\s*none/);
  assert.doesNotMatch(componentsCss, /\.provider-operation-horizontal-resizer\s*\{/);
  assert.match(componentsCss, /cursor:\s*col-resize/);
  assert.match(componentsCss, /\.provider-ficha__actions\s*\{/);
  assert.match(componentsCss, /textarea\.provider-ficha__textarea--data[\s\S]*?min-height:\s*840px/);

  const responsiveCss = fs.readFileSync(
    path.join(process.cwd(), 'frontend', 'css', 'responsive.css'),
    'utf8',
  );
  assert.match(responsiveCss, /\.modal-content\.modal-content--provider-review/);
  assert.match(responsiveCss, /\.provider-layout\s*\{/);
  assert.match(responsiveCss, /\.provider-data-summary\s*\{/);
  assert.match(responsiveCss, /\.provider-data-content\s*\{/);
  assert.match(responsiveCss, /\.provider-data-resizer\s*\{/);
  assert.match(responsiveCss, /\.provider-rule-no-match__fields\s*\{/);
  assert.match(responsiveCss, /\.provider-rule-result\s*\{/);
  assert.match(responsiveCss, /\.provider-operation-resizer\s*\{/);
  assert.match(responsiveCss, /\.provider-client-texts-content\s*\{/);
  assert.match(responsiveCss, /\.provider-client-texts-resizer\s*\{/);
  assert.match(responsiveCss, /\.provider-operation-summary-resizer\s*\{/);
  assert.match(responsiveCss, /textarea\.provider-ficha__textarea--data[\s\S]*?min-height:\s*540px/);

  console.log('Ficha de proveedor fase 4: migración, persistencia y pestañas OK');
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  closeDB();
  fs.rmSync(tempDir, { recursive: true, force: true });
}
