import assert from 'node:assert/strict';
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
try {
  const { getDB, initDB } = await import(pathToFileURL(path.join(process.cwd(), 'backend', 'db', 'database.js')));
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
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.info, 'Información existente', 'actualizar ficha conserva info');
  assert.equal(updated.data.notes, 'Notas existentes', 'actualizar ficha conserva notas');
  assert.equal(updated.data.route_days, 'Lunes, miércoles');
  assert.equal(updated.data.payment_methods, 'USD, MN, Zelle');
  assert.equal(updated.data.warranty_conditions, 'Garantía desde la entrega');
  assert.equal(updated.data.client_texts, 'Texto uno\nTexto dos');

  const fetched = await request('GET', `/${providerId}`);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.data.commission_payment_days, 'Viernes');
  assert.equal(fetched.data.work_methods, 'Entrega a domicilio');

  const source = fs.readFileSync(
    path.join(process.cwd(), 'frontend', 'js', 'views', 'providersView.js'),
    'utf8',
  );
  assert.match(source, /Datos de contacto/);
  assert.match(source, /Operación/);
  assert.match(source, /Garantías/);
  assert.match(source, /Comisiones/);
  assert.match(source, /Textos para clientes/);
  assert.match(source, /provider-client-copy/);
  assert.match(source, /provider-client-texts/);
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
  assert.match(componentsCss, /\.provider-operation-content\s*\{/);
  assert.match(componentsCss, /\.provider-operation-resizer\s*\{/);
  assert.match(componentsCss, /textarea\.provider-operation__textarea[\s\S]*?max-height:\s*none[\s\S]*?resize:\s*none/);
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
  assert.match(responsiveCss, /\.provider-operation-resizer\s*\{/);
  assert.match(responsiveCss, /\.provider-operation-summary-resizer\s*\{/);
  assert.match(responsiveCss, /textarea\.provider-ficha__textarea--data[\s\S]*?min-height:\s*540px/);

  console.log('Ficha de proveedor fase 4: migración, persistencia y pestañas OK');
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  fs.rmSync(tempDir, { recursive: true, force: true });
}
