import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { getDB } from '../db/database.js';
import { computeWarrantyEndDate } from '../lib/warranty.js';

const router = Router();

router.get('/', (req, res) => {
  const db = getDB();
  const { delivery_status, commission_status, provider_id, category, start_date, end_date } = req.query;
  let sql = `SELECT s.*, p.name as product_name, p.warranty as product_warranty, pr.name as provider_name
             FROM sales s
             LEFT JOIN products p ON p.id = s.product_id
             LEFT JOIN providers pr ON pr.id = s.provider_id`;
  const conditions = [];
  const params = [];

  if (delivery_status) { conditions.push('s.delivery_status = ?'); params.push(delivery_status); }
  if (commission_status === 'paid') {
    conditions.push("COALESCE(s.delivery_status, '') != 'cancelled' AND COALESCE(s.commission_paid, 0) != 0");
  } else if (commission_status === 'pending') {
    conditions.push("COALESCE(s.delivery_status, '') != 'cancelled' AND COALESCE(s.commission_paid, 0) = 0");
  } else if (commission_status === 'not_applicable') {
    conditions.push("s.delivery_status = 'cancelled'");
  }
  if (provider_id) { conditions.push('s.provider_id = ?'); params.push(provider_id); }
  if (category) { conditions.push('p.category = ?'); params.push(category); }
  if (start_date) { conditions.push('s.sale_date >= ?'); params.push(start_date); }
  if (end_date) { conditions.push('s.sale_date <= ?'); params.push(end_date); }

  if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
  sql += ' ORDER BY s.created_at DESC';

  const sales = db.prepare(sql).all(...params);
  res.json(sales);
});

router.get('/:id', (req, res) => {
  const db = getDB();
  const sale = db.prepare(`SELECT s.*, p.name as product_name, p.warranty as product_warranty, pr.name as provider_name
    FROM sales s
    LEFT JOIN products p ON p.id = s.product_id
    LEFT JOIN providers pr ON pr.id = s.provider_id
    WHERE s.id = ?`).get(req.params.id);
  if (!sale) return res.status(404).json({ error: 'Venta no encontrada' });
  res.json(sale);
});

function calcCommission(product, qty) {
  return product.commission_value > 0
    ? Math.round(product.commission_value * qty * 100) / 100
    : 0;
}

router.post('/', (req, res) => {
  const db = getDB();
  const { product_id, provider_id, client_name, client_phone, client_address,
    quantity, unit_price, delivery_method, delivery_status, notes, sale_date } = req.body;

  if (!product_id) {
    return res.status(400).json({ error: 'Producto es obligatorio' });
  }

  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(product_id);
  if (!product) return res.status(404).json({ error: 'Producto no encontrado' });

  const settings = db.prepare('SELECT exchange_rate FROM settings WHERE id = 1').get();

  const id = uuid();
  const qty = parseInt(quantity) || 1;
  const unitPrice = parseFloat(unit_price) || product.price;
  const total = Math.round(qty * unitPrice * 100) / 100;
  const commissionAmount = calcCommission(product, qty);
  const saleDate = sale_date || new Date().toISOString();

  // El vencimiento se congela acá. El modal puede mandarlo explícito (campo
  // "Fin de garantía"); si no, se deriva de la garantía del producto vendido.
  const warrantyEnd = req.body.warranty_end !== undefined
    ? String(req.body.warranty_end || '').trim()
    : (computeWarrantyEndDate(saleDate, product.warranty) || '');

  const sale = {
    id, product_id, provider_id: provider_id || product.provider_id || null,
    client_name: client_name || '', client_phone: client_phone || '',
    client_address: client_address || '',
    quantity: qty, unit_price: unitPrice, total_amount: total,
    commission_amount: commissionAmount, commission_paid: 0,
    commission_currency: product.commission_currency || 'USD',
    exchange_rate: settings.exchange_rate,
    delivery_method: delivery_method || '', delivery_status: delivery_status || 'pending',
    notes: notes || '', sale_date: saleDate, warranty_end: warrantyEnd
  };

  db.prepare(`INSERT INTO sales (id, product_id, provider_id, client_name, client_phone,
    client_address, quantity, unit_price, total_amount, commission_amount,
    commission_paid, commission_currency, exchange_rate, delivery_method, delivery_status, notes, sale_date, warranty_end)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    sale.id, sale.product_id, sale.provider_id, sale.client_name,
    sale.client_phone, sale.client_address, sale.quantity, sale.unit_price,
    sale.total_amount, sale.commission_amount, sale.commission_paid,
    sale.commission_currency, sale.exchange_rate,
    sale.delivery_method, sale.delivery_status, sale.notes, sale.sale_date, sale.warranty_end
  );

  res.status(201).json(sale);
});

router.put('/:id', (req, res) => {
  const db = getDB();
  const existing = db.prepare('SELECT * FROM sales WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Venta no encontrada' });

  let { client_name, client_phone, client_address, quantity, unit_price,
    total_amount, commission_amount, commission_paid, delivery_method,
    delivery_status, notes, sale_date } = req.body;

  const productId = req.body.product_id || existing.product_id;
  const productChanged = productId !== existing.product_id;
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  if (!product) return res.status(404).json({ error: 'Producto no encontrado' });
  const providerId = req.body.provider_id !== undefined
    ? (req.body.provider_id || product.provider_id || null)
    : (productChanged ? (product.provider_id || null) : existing.provider_id);
  quantity = parseInt(quantity) || existing.quantity;
  const submittedPrice = req.body.unit_price === undefined || req.body.unit_price === ''
    ? NaN
    : parseFloat(req.body.unit_price);
  unit_price = Number.isFinite(submittedPrice)
    ? submittedPrice
    : (productChanged ? product.price : existing.unit_price);
  total_amount = Math.round(quantity * unit_price * 100) / 100;

  commission_amount = calcCommission(product || existing, quantity);

  // Vencimiento de garantía. Prioridades:
  //  1) el usuario lo mandó explícito (campo del modal) → se usa tal cual ('' = sin vencimiento)
  //  2) cambió la fecha de la venta → se recalcula con la nueva fecha
  //  3) quedaba vacío (venta vieja) → se rellena ahora
  //  4) ya tenía valor → se conserva la instantánea original
  let warrantyEnd;
  const effSaleDate = (req.body.sale_date !== undefined ? req.body.sale_date : existing.sale_date) || existing.sale_date;
  if (req.body.warranty_end !== undefined) {
    warrantyEnd = String(req.body.warranty_end || '').trim();
  } else if (req.body.sale_date !== undefined && req.body.sale_date !== existing.sale_date) {
    warrantyEnd = computeWarrantyEndDate(effSaleDate, product?.warranty) || '';
  } else if (productChanged) {
    warrantyEnd = computeWarrantyEndDate(effSaleDate, product?.warranty) || '';
  } else if (!existing.warranty_end) {
    warrantyEnd = computeWarrantyEndDate(effSaleDate, product?.warranty) || '';
  } else {
    warrantyEnd = existing.warranty_end;
  }

  db.prepare(`UPDATE sales SET
    product_id = ?, provider_id = ?,
    client_name = COALESCE(?, client_name), client_phone = COALESCE(?, client_phone),
    client_address = COALESCE(?, client_address),
    quantity = ?, unit_price = ?,
    total_amount = ?,
    commission_amount = ?,
    commission_currency = COALESCE(?, commission_currency),
    commission_paid = COALESCE(?, commission_paid),
    delivery_method = COALESCE(?, delivery_method),
    delivery_status = COALESCE(?, delivery_status),
    notes = COALESCE(?, notes), sale_date = COALESCE(?, sale_date),
    warranty_end = ?,
    updated_at = datetime('now')
    WHERE id = ?`).run(
    productId, providerId,
    client_name ?? null, client_phone ?? null, client_address ?? null,
    quantity, unit_price, total_amount, commission_amount,
    product ? product.commission_currency : null,
    commission_paid ?? null, delivery_method ?? null,
    delivery_status ?? null, notes ?? null, sale_date ?? null,
    warrantyEnd,
    req.params.id
  );

  const updated = db.prepare('SELECT * FROM sales WHERE id = ?').get(req.params.id);
  res.json(updated);
});

router.patch('/:id/status', (req, res) => {
  const db = getDB();
  const { delivery_status, commission_paid } = req.body;

  const existing = db.prepare('SELECT id FROM sales WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Venta no encontrada' });

  const updates = [];
  const params = [];
  if (delivery_status !== undefined) { updates.push('delivery_status = ?'); params.push(delivery_status); }
  if (commission_paid !== undefined) { updates.push('commission_paid = ?'); params.push(commission_paid); }

  if (updates.length) {
    updates.push('updated_at = datetime(\'now\')');
    params.push(req.params.id);
    db.prepare(`UPDATE sales SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  }

  const updated = db.prepare('SELECT * FROM sales WHERE id = ?').get(req.params.id);
  res.json(updated);
});

router.delete('/:id', (req, res) => {
  const db = getDB();
  const existing = db.prepare('SELECT id FROM sales WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Venta no encontrada' });

  db.prepare('DELETE FROM sales WHERE id = ?').run(req.params.id);
  res.json({ message: 'Venta eliminada' });
});

export default router;
