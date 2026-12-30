import { api } from '../db/api.js';
import { formatUSD, formatCommission, formatDate, formatDateTime, textoComisiones, ingresosDeVentas, sumarComisiones, sumarUnidadesEntregadas } from '../utils/utils.js';
import { openModal, showToast } from '../core/app.js';

let monthlyDetailsRequest = 0;

function escHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Los ingresos del Dashboard (comisiones cobradas) los calcula el servidor. Si la
 * respuesta no los trae — un backend anterior al cambio que todavía no se reinició —
 * se calculan acá con la MISMA regla que usa Ventas, en vez de mostrar un 0 engañoso.
 */
async function completarIngresos(data) {
  const s = data && data.stats;
  if (!s || s.income_commissions_usd !== undefined || s.income_commissions_mn !== undefined) return;
  try {
    const r = ingresosDeVentas(await api.getSales());
    s.income_commissions_usd = r.usd;
    s.income_commissions_mn = r.mn;
  } catch (_) { /* sin la lista de ventas: queda en cero */ }
}

export async function render(container) {
  container.innerHTML = '<div class="loading-screen" style="position:static;padding:40px"><div class="loading-spinner"></div></div>';

  try {
    const [data, logsResult] = await Promise.all([
      api.getDashboard(),
      api.getPageRoutineLogs({ status: 'scheduled', limit: 3 }).catch(() => ({ rows: [] })),
    ]);
    await completarIngresos(data);
    const scheduledLogs = Array.isArray(logsResult)
      ? logsResult
      : Array.isArray(logsResult?.rows) ? logsResult.rows : [];
    renderDashboard(container, data, scheduledLogs);
    bindWarrantyDismiss(container, data, scheduledLogs);
    bindMonthlySales(container);
  } catch (err) {
    container.innerHTML = `<div class="empty-state"><h3>Error al cargar</h3><p>${escHtml(err.message)}</p></div>`;
    showToast('Error al cargar dashboard', 'error');
  }
}

function countdown(target) {
  const ms = new Date(target).getTime() - Date.now();
  if (ms <= 0) return 'Ahora';
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  if (h > 0) return `${h}h ${m}m`;
  return `${m} min`;
}

function monthLabel(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  const label = new Intl.DateTimeFormat('es', { month: 'long', year: 'numeric' })
    .format(new Date(year, monthNumber - 1, 1));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function bindMonthlySales(container) {
  container.querySelectorAll('.dashboard-month').forEach(button => {
    button.addEventListener('click', () => openMonthlySales(button.dataset.month));
  });
}

async function openMonthlySales(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) return;

  const requestId = ++monthlyDetailsRequest;
  const [year, monthNumber] = month.split('-').map(Number);
  const startDate = `${month}-01`;
  const endDate = `${month}-${String(new Date(year, monthNumber, 0).getDate()).padStart(2, '0')}T23:59:59.999Z`;
  const label = monthLabel(month);
  openModal(`
    <div data-month-sales="${month}">
      <div class="modal-header">
        <h2>Ventas de ${escHtml(label)}</h2>
        <button class="modal-close" onclick="closeModal()" aria-label="Cerrar">&times;</button>
      </div>
      <div class="loading-screen" style="position:static;padding:32px"><div class="loading-spinner"></div></div>
    </div>
  `, 'modal-content modal-content--wide');

  try {
    const sales = await api.getSales({ start_date: startDate, end_date: endDate });
    const modalOverlay = document.getElementById('modal-overlay');
    const activeMonth = document.querySelector('#modal-content [data-month-sales]')?.dataset.monthSales;
    if (requestId !== monthlyDetailsRequest || modalOverlay?.classList.contains('hidden') || activeMonth !== month) return;

    const paid = sumarComisiones(sales, true);
    const pending = sumarComisiones(sales, false);
    const commissions = textoComisiones({
      usd: paid.usd + pending.usd,
      mn: paid.mn + pending.mn,
    });
    const units = sumarUnidadesEntregadas(sales);

    openModal(`
      <div data-month-sales="${month}">
        <div class="modal-header">
          <div>
            <h2>Ventas de ${escHtml(label)}</h2>
            <p style="font-size:.82rem;color:var(--text-muted);margin-top:4px">
              ${units} ventas · Comisiones: ${commissions}
            </p>
          </div>
          <button class="modal-close" onclick="closeModal()" aria-label="Cerrar">&times;</button>
        </div>
        ${sales.length === 0
          ? '<div class="empty-state" style="padding:24px"><p>No hay ventas registradas para este mes.</p></div>'
          : `<div class="table-wrap">
              <table>
                <thead><tr><th>Producto</th><th>Cant.</th><th>Cliente</th><th>Total</th><th>Comisión</th><th>Entrega</th><th>Fecha</th></tr></thead>
                <tbody>
                  ${sales.map(s => `
                    <tr>
                      <td>${escHtml(s.product_name || '—')}</td>
                      <td>${escHtml(s.quantity ?? 1)}</td>
                      <td>${escHtml(s.client_name || '—')}</td>
                      <td class="amount">${formatUSD(s.total_amount)}</td>
                      <td class="amount">${s.delivery_status === 'cancelled' ? '—' : formatCommission(s.commission_amount, s.commission_currency || 'USD')}</td>
                      <td>${escHtml(s.delivery_status || 'pending')}</td>
                      <td style="white-space:nowrap">${formatDate(s.sale_date)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>`
        }
      </div>
    `, 'modal-content modal-content--wide');
  } catch (err) {
    showToast(`Error al cargar las ventas del mes: ${err.message}`, 'error');
    const modalOverlay = document.getElementById('modal-overlay');
    const activeMonth = document.querySelector('#modal-content [data-month-sales]')?.dataset.monthSales;
    if (requestId === monthlyDetailsRequest && !modalOverlay?.classList.contains('hidden') && activeMonth === month) {
      openModal(`
        <div data-month-sales="${month}">
          <div class="modal-header">
            <h2>Ventas de ${escHtml(label)}</h2>
            <button class="modal-close" onclick="closeModal()" aria-label="Cerrar">&times;</button>
          </div>
          <div class="empty-state" style="padding:24px"><p>${escHtml(err.message)}</p></div>
        </div>
      `, 'modal-content modal-content--wide');
    }
  }
}

function bindWarrantyDismiss(container, data, scheduledLogs) {
  container.querySelectorAll('.dashboard-warranty-dismiss').forEach(button => {
    button.addEventListener('click', async () => {
      const { saleId, warrantyEnd } = button.dataset;
      button.disabled = true;
      try {
        await api.dismissWarrantyReminder(saleId, warrantyEnd);
        const reminders = data.warrantyReminders;
        reminders.expiringNow = reminders.expiringNow.filter(item =>
          item.sale_id !== saleId || item.warranty_end !== warrantyEnd);
        reminders.recentlyExpired = reminders.recentlyExpired.filter(item =>
          item.sale_id !== saleId || item.warranty_end !== warrantyEnd);
        reminders.count = reminders.expiringNow.length;
        renderDashboard(container, data, scheduledLogs);
        bindWarrantyDismiss(container, data, scheduledLogs);
        showToast('Alerta de garantía marcada como vista', 'success');
      } catch (err) {
        button.disabled = false;
        showToast(err.message, 'error');
      }
    });
  });
}

function renderDashboard(container, data, scheduledLogs = []) {
  const { stats, monthlySales, topProducts, recentSales } = data;
  const wr = data.warrantyReminders || { expiringNow: [], recentlyExpired: [], count: 0 };
  const hasReminders = wr.expiringNow.length > 0 || wr.recentlyExpired.length > 0;

  container.innerHTML = `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>Dashboard</h1>
          <p>Resumen general de tu negocio</p>
        </div>
      </div>

      ${hasReminders ? `
      <!-- Recordatorio de garantías -->
      <div class="card" style="margin-bottom:24px;border-left:4px solid ${wr.count > 0 ? 'var(--warning)' : 'var(--success)'}">
        <div class="card-header">
          <h3>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:-3px;margin-right:6px;color:${wr.count > 0 ? 'var(--warning)' : 'var(--success)'}"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
            Recordatorio de garantías
            ${wr.count > 0 ? `<span class="badge badge--unpaid">${wr.count} por vencer</span>` : ''}
          </h3>
          <a href="#/sales" class="btn btn--sm btn--ghost">Ver ventas</a>
        </div>

        ${wr.expiringNow.length > 0 ? `
        <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:${wr.recentlyExpired.length ? '16px' : '0'}">
          ${wr.expiringNow.map(r => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;background:${r.days_until === 0 ? '#fff7ed' : 'var(--bg)'};padding:10px 12px;border-radius:10px">
              <div style="min-width:0">
                <div style="font-weight:500;font-size:.85rem">${escHtml(r.product_name)}</div>
                <div style="font-size:.78rem;color:var(--text-secondary)">
                  ${escHtml(r.client_name || 'Cliente sin nombre')}
                  ${r.product_warranty ? `<span style="color:var(--text-muted)"> · ${escHtml(r.product_warranty)}</span>` : ''}
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                ${r.client_phone ? `<a href="tel:${escHtml(r.client_phone)}" class="btn btn--sm btn--primary">${escHtml(r.client_phone)}</a>` : ''}
                <span class="badge ${r.days_until === 0 ? 'badge--unpaid' : 'badge--pending'}">Vence ${r.expires_label}</span>
                <span style="font-size:.78rem;color:var(--text-muted);white-space:nowrap">${formatDate(r.warranty_end)}</span>
                <button type="button" class="btn btn--sm btn--ghost dashboard-warranty-dismiss" data-sale-id="${escHtml(r.sale_id)}" data-warranty-end="${escHtml(r.warranty_end)}">Visto</button>
              </div>
            </div>
          `).join('')}
        </div>` : ''}

        ${wr.recentlyExpired.length > 0 ? `
        <div style="font-size:.75rem;color:var(--text-muted);margin-bottom:6px">Vencidas hace poco (14 días)</div>
        <div style="display:flex;flex-direction:column;gap:6px">
          ${wr.recentlyExpired.map(r => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;font-size:.8rem">
              <div style="min-width:0">
                <span style="font-weight:500">${escHtml(r.product_name)}</span>
                <span style="color:var(--text-secondary)"> · ${escHtml(r.client_name || 'Cliente sin nombre')}</span>
              </div>
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                ${r.client_phone ? `<a href="tel:${escHtml(r.client_phone)}" class="btn btn--sm btn--ghost">${escHtml(r.client_phone)}</a>` : ''}
                <span class="badge badge--archived">Vencida</span>
                <span style="color:var(--text-muted);white-space:nowrap">${formatDate(r.warranty_end)}</span>
                <button type="button" class="btn btn--sm btn--ghost dashboard-warranty-dismiss" data-sale-id="${escHtml(r.sale_id)}" data-warranty-end="${escHtml(r.warranty_end)}">Visto</button>
              </div>
            </div>
          `).join('')}
        </div>` : ''}
      </div>
      ` : ''}

      <!-- Stats -->
      <div class="grid-4" style="margin-bottom:24px">
        <div class="card card--stat">
          <div class="stat-icon stat-icon--rose">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>
          </div>
          <div>
            <div class="stat-value">${stats.total_products}</div>
            <div class="stat-label">Productos activos (catálogo)</div>
            <div style="font-size:.72rem;color:var(--text-muted)">${stats.total_products_all} totales registrados</div>
          </div>
        </div>
        <div class="card card--stat">
          <div class="stat-icon stat-icon--blue">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>
          </div>
          <div>
            <div class="stat-value">${stats.total_providers}</div>
            <div class="stat-label">Proveedores</div>
          </div>
        </div>
        <div class="card card--stat">
          <div class="stat-icon stat-icon--green">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
          </div>
          <div>
            <div class="stat-value">${textoComisiones({ usd: Number(stats.income_commissions_usd) || 0, mn: Number(stats.income_commissions_mn) || 0 })}</div>
            <div class="stat-label">Ingresos totales</div>
            <div style="font-size:.72rem;color:var(--text-muted)">comisiones cobradas</div>
          </div>
        </div>
        <div class="card card--stat">
          <div class="stat-icon stat-icon--amber">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
          </div>
          <div>
            <div class="stat-value">${stats.pending_commissions_usd > 0 ? formatUSD(stats.pending_commissions_usd) : ''}${stats.pending_commissions_usd > 0 && stats.pending_commissions_mn > 0 ? ' + ' : ''}${stats.pending_commissions_mn > 0 ? formatCommission(stats.pending_commissions_mn, 'MN') : ''}${stats.pending_commissions === 0 ? '$0.00' : ''}</div>
            <div class="stat-label">Comisiones pendientes</div>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <!-- Recent Sales -->
        <div class="card">
          <div class="card-header">
            <h3>Ventas recientes</h3>
            <a href="#/sales" class="btn btn--sm btn--ghost">Ver todas</a>
          </div>
          ${recentSales.length === 0
            ? '<div class="empty-state" style="padding:24px"><p>Aún no hay ventas registradas</p></div>'
            : `<div class="table-wrap">
                <table>
                  <thead><tr><th>Producto</th><th>Cliente</th><th>Total</th><th>Fecha</th></tr></thead>
                  <tbody>
                    ${recentSales.map(s => `
                      <tr>
                        <td>${escHtml(s.product_name || '—')}</td>
                        <td>${escHtml(s.client_name || '—')}</td>
                        <td class="amount">${formatUSD(s.total_amount)}</td>
                        <td>${formatDate(s.sale_date)}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>`
          }
        </div>

        <!-- Top Products -->
        <div class="card">
          <div class="card-header">
            <h3>Productos más vendidos</h3>
          </div>
          ${topProducts.length === 0
            ? '<div class="empty-state" style="padding:24px"><p>Aún no hay datos de ventas</p></div>'
            : `<div style="display:flex;flex-direction:column;gap:12px">
                ${topProducts.map((p, i) => {
                  const maxRevenue = Math.max(...topProducts.map(x => x.revenue));
                  const pct = maxRevenue > 0 ? (p.revenue / maxRevenue) * 100 : 0;
                  return `
                    <div>
                      <div style="display:flex;justify-content:space-between;font-size:.82rem;margin-bottom:4px">
                        <span style="font-weight:500">${escHtml(p.name)}</span>
                        <span class="amount">${formatUSD(p.revenue)}</span>
                      </div>
                      <div style="height:6px;background:var(--bg);border-radius:3px;overflow:hidden">
                        <div style="height:100%;width:${pct}%;background:var(--rose);border-radius:3px;transition:width .5s"></div>
                      </div>
                      <div style="font-size:.72rem;color:var(--text-muted);margin-top:2px">${p.sold} unidad(es)</div>
                    </div>
                  `;
                }).join('')}
              </div>`
          }
        </div>
      </div>

      <!-- Próximas publicaciones en Página -->
      <div class="card" style="margin-top:24px">
        <div class="card-header">
          <h3>Próximas publicaciones en tu Página</h3>
          <a href="#/page-routines?tab=logs" class="btn btn--sm btn--ghost">Ver todas</a>
        </div>
        ${scheduledLogs.length === 0
          ? '<div class="empty-state" style="padding:24px"><p>No hay publicaciones agendadas. Creá una <a href="#/page-routines" style="color:var(--rose)">rutina de página</a> para que Meta publique automáticamente.</p></div>'
          : `<div class="table-wrap">
              <table>
                <thead><tr><th>Producto</th><th>Programada</th><th>En</th><th>Imágenes</th><th>Meta ID</th></tr></thead>
                <tbody>
                  ${scheduledLogs.map(l => `
                    <tr>
                      <td>${escHtml(l.product_name || '—')}</td>
                      <td>${formatDateTime(l.scheduled_for)}</td>
                      <td><span style="font-weight:600;color:var(--rose)">${countdown(l.scheduled_for)}</span></td>
                      <td>${l.images_count ?? 0}</td>
                      <td style="font-size:.72rem;color:var(--text-muted)">${l.meta_post_id ? l.meta_post_id : '—'}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>`
        }
      </div>

      <!-- Monthly Sales Chart -->
      <div class="card" style="margin-top:24px">
        <div class="card-header">
          <h3>Ventas mensuales</h3>
        </div>
        ${monthlySales.length === 0
          ? '<div class="empty-state" style="padding:24px"><p>Aún no hay datos</p></div>'
          : `<div class="dashboard-month-chart">
              ${monthlySales.slice().reverse().map(m => {
                const maxCount = Math.max(...monthlySales.map(x => Number(x.count) || 0));
                const count = Number(m.count) || 0;
                const h = maxCount > 0 ? (count / maxCount) * 100 : 0;
                const commissions = textoComisiones({
                  usd: Number(m.commissions_usd) || 0,
                  mn: Number(m.commissions_mn) || 0,
                });
                return `
                  <button type="button" class="dashboard-month" data-month="${escHtml(m.month)}" aria-label="Ver detalle de ${escHtml(monthLabel(m.month))}: ${count} venta${count === 1 ? '' : 's'}">
                    <span class="dashboard-month__count">${count} venta${count === 1 ? '' : 's'}</span>
                    <span class="dashboard-month__axis">
                      <span class="dashboard-month__bar" style="height:${h}%"></span>
                    </span>
                    <span class="dashboard-month__commissions">${commissions}</span>
                    <span class="dashboard-month__label">${escHtml(m.month)}</span>
                  </button>
                `;
              }).join('')}
            </div>`
        }
      </div>
    </div>
  `;
}
