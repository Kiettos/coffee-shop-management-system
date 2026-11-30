const QRCode = require('qrcode');
const { all, get, run } = require('../config/db');
const { HttpError, logError } = require('../middleware/errorHandler');
const svc = require('../services/orderService');

const { can } = require('../../../shared/access');

// Các đơn đang chờ vẫn cần bàn giao giữa hai ngày làm việc.
const SHIFT_ORDERS = "(o.status='pending' OR date(o.created_at)=date('now','localtime'))";

exports.checkScope = (req, _res, next) => {
  if (!can(req.user.role, 'manage') && !get(`SELECT 1 FROM orders o WHERE o.id=? AND ${SHIFT_ORDERS}`, req.params.id)) {
    throw new HttpError(404, 'Không tìm thấy đơn trong ca làm việc');
  }
  next();
};

function forRole(order, role) {
  if (can(role, 'manage')) return order;
  const { cost_total, ...row } = order;
  if (row.items) row.items = row.items.map(({ unit_cost, ...item }) => item);
  if (!can(role, 'sell')) { delete row.payments; delete row.payment_method; }
  return row;
}

exports.list = (req, res) => {
  const params = [];
  let where = '1=1';
  if (req.query.status) { where += ' AND o.status = ?'; params.push(req.query.status); }
  if (req.query.from) { where += ' AND o.created_at >= ?'; params.push(`${req.query.from} 00:00:00`); }
  if (req.query.to) { where += " AND o.created_at < date(?, '+1 day')"; params.push(req.query.to); }
  if (req.query.q) { where += ' AND (o.code LIKE ? OR o.table_no LIKE ?)'; params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  if (!can(req.user.role, 'manage')) where += ' AND ' + SHIFT_ORDERS;
  const limit = Math.max(1, Math.min(Math.trunc(Number(req.query.limit)) || 100, 500));
  const paged = req.query.page !== undefined;
  const totals = paged && get(`SELECT COUNT(*) AS count,
    COALESCE(SUM(CASE WHEN status='paid' THEN total ELSE 0 END),0) AS revenue,
    COUNT(CASE WHEN status='pending' THEN 1 END) AS pending,
    COUNT(CASE WHEN status='cancelled' THEN 1 END) AS cancelled FROM orders o WHERE ${where}`, ...params);
  const pages = paged ? Math.max(1, Math.ceil(totals.count / limit)) : 1;
  const page = Math.max(1, Math.min(Math.trunc(Number(req.query.page)) || 1, pages));
  const columns = { code: 'o.code', created_at: 'o.created_at', table_no: 'o.table_no', total: 'o.total',
    payment_method: 'o.payment_method', status: 'o.status', employee_name: 'e.full_name' };
  const sort = Object.hasOwn(columns, req.query.sort) ? columns[req.query.sort] : 'o.id';
  const direction = req.query.direction === 'asc' ? 'ASC' : 'DESC';
  const orders = all(`SELECT o.*, e.full_name AS employee_name,
                             (SELECT GROUP_CONCAT(i.quantity || 'x ' || i.product_name, ', ') FROM order_items i
                              WHERE i.order_id = o.id AND i.status='ok') AS summary
                      FROM orders o JOIN employees e ON e.id = o.employee_id
                      WHERE ${where} ORDER BY ${sort} ${direction}, o.id DESC LIMIT ? OFFSET ?`, ...params, limit, (page - 1) * limit);
  const rows = orders.map(order => forRole(order, req.user.role));
  if (paged && !can(req.user.role, 'sell')) delete totals.revenue;
  res.json(paged ? { rows, totals, page, pages } : rows);
};

exports.get = (req, res) => {
  const o = svc.getOrder(Number(req.params.id));
  if (!o) throw new HttpError(404, 'Không tìm thấy đơn hàng');
  res.json(forRole(o, req.user.role));
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function dateRange(source) {
  const from = source.from || null;
  const to = source.to || null;
  if (from && !DATE_RE.test(from)) throw new HttpError(400, 'Ngày bắt đầu không hợp lệ');
  if (to && !DATE_RE.test(to)) throw new HttpError(400, 'Ngày kết thúc không hợp lệ');
  return { from, to };
}

/** Đơn đã hủy, gom theo ngày hủy để quản lý xem và khôi phục. */
exports.cancelled = (req, res) => {
  const { from, to } = dateRange(req.query);
  const where = ["o.status = 'cancelled'"];
  const params = [];
  const dateExpr = 'COALESCE(c.cancelled_at, o.created_at)';
  if (from) { where.push(`${dateExpr} >= ?`); params.push(`${from} 00:00:00`); }
  if (to) { where.push(`${dateExpr} < date(?, '+1 day')`); params.push(to); }
  if (req.query.q) {
    where.push('(o.code LIKE ? OR o.table_no LIKE ?)');
    params.push(`%${req.query.q}%`, `%${req.query.q}%`);
  }
  const clause = where.join(' AND ');
  const totals = get(`SELECT COUNT(*) AS count,
      COALESCE(SUM(CASE WHEN o.total > 0 THEN o.total ELSE o.subtotal END),0) AS total
    FROM orders o LEFT JOIN order_cancellations c ON c.order_id = o.id WHERE ${clause}`, ...params);
  const rows = all(`SELECT o.*, e.full_name AS employee_name,
      ${dateExpr} AS cancelled_at,
      COALESCE(c.previous_status, CASE WHEN o.paid_at IS NOT NULL THEN 'paid' ELSE 'pending' END) AS previous_status,
      c.item_ids AS cancel_item_ids,
      (SELECT GROUP_CONCAT(i.quantity || 'x ' || i.product_name, ', ') FROM order_items i WHERE i.order_id = o.id) AS summary,
      (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id) AS item_count
    FROM orders o
    JOIN employees e ON e.id = o.employee_id
    LEFT JOIN order_cancellations c ON c.order_id = o.id
    WHERE ${clause}
    ORDER BY cancelled_at DESC, o.id DESC LIMIT 500`, ...params);
  const groups = [];
  const byDate = new Map();
  for (const row of rows) {
    let restorable;
    if (row.cancel_item_ids === null || row.cancel_item_ids === undefined) {
      restorable = row.item_count > 0;
    } else {
      try { restorable = JSON.parse(row.cancel_item_ids).length > 0; } catch { restorable = false; }
    }
    const order = forRole(row, req.user.role);
    order.amount = Math.round((row.total > 0 ? row.total : row.subtotal) * 100) / 100;
    order.restorable = restorable;
    delete order.cancel_item_ids;
    const day = String(row.cancelled_at).slice(0, 10);
    let group = byDate.get(day);
    if (!group) {
      group = { date: day, count: 0, total: 0, rows: [] };
      byDate.set(day, group);
      groups.push(group);
    }
    group.count++;
    group.total += order.amount;
    group.rows.push(order);
  }
  for (const group of groups) group.total = Math.round(group.total * 100) / 100;
  res.json({ groups, totals, truncated: totals.count > rows.length, from, to });
};

exports.restore = (req, res) => {
  const order = svc.restoreOrder(Number(req.params.id), { employeeId: req.user.id });
  res.json(forRole(order, req.user.role));
};

exports.remove = (req, res) => {
  const id = Number(req.params.id);
  svc.deleteCancelledOrder(id);
  res.json({ ok: true, id });
};

exports.purge = (req, res) => {
  const body = req.body || {};
  const { from, to } = dateRange(body);
  const q = typeof body.q === 'string' ? body.q.trim() : '';
  res.json({ deleted: svc.purgeCancelled({ from, to, q: q || null }) });
};

exports.create = (req, res) => {
  const b = req.body || {};
  try {
    const { order, duplicate } = svc.createOrder({
      items: b.items, employeeId: req.user.id, tableNo: b.table_no, note: b.note, discount: b.discount,
      clientUuid: b.client_uuid, paymentMethod: b.payment_method,
    });
    res.status(duplicate ? 200 : 201).json(forRole(order, req.user.role));
  } catch (err) {
    if (err.shortages) {
      svc.recordStockout(err.shortages, req.user.id);
      logError('order', 'Không tạo được đơn: hết nguyên liệu',
        err.shortages.map((s) => `${s.ingredient}: cần ${s.need}${s.unit}, còn ${s.stock}${s.unit}`).join('; '), req.user.id);
    } else if (!(err instanceof HttpError) || err.status >= 500) {
      logError('order', `Không tạo được đơn: ${err.message}`, { body: b }, req.user.id);
    }
    throw err;
  }
};

/** Đồng bộ các đơn được tạo khi mất mạng (lưu ở trình duyệt) */
exports.sync = (req, res) => {
  const list = Array.isArray(req.body?.orders) ? req.body.orders : [];
  const results = [];
  for (const o of list) {
    try {
      const { order, duplicate } = svc.createOrder({
        items: o.items, employeeId: req.user.id, tableNo: o.table_no, note: o.note, discount: o.discount,
        clientUuid: o.client_uuid, offline: true, createdAt: o.created_at, paymentMethod: o.payment_method || 'cash',
      });
      results.push({ client_uuid: o.client_uuid, ok: true, duplicate, code: order.code, id: order.id });
    } catch (err) {
      results.push({ client_uuid: o.client_uuid, ok: false, error: err.message });
      logError('order', `Đồng bộ đơn offline thất bại: ${err.message}`, o, req.user.id);
    }
  }
  const synced = results.filter((r) => r.ok && !r.duplicate).length;
  if (list.length) {
    logError('network', `Mất kết nối - đã đồng bộ ${synced}/${list.length} đơn tạo khi offline`,
      { first: list[0]?.created_at, last: list[list.length - 1]?.created_at }, req.user.id);
  }
  res.json({ results, synced });
};

exports.moveTable = (req, res) => {
  const table = String(req.body?.table_no ?? '').trim();
  if (!table || table.length > 64) throw new HttpError(400, 'Nhập số bàn hoặc tên bàn (tối đa 64 ký tự)');
  const changed = run(`UPDATE orders SET table_no=? WHERE id=? AND status='pending'
    AND COALESCE(table_no,'')=?`, table, req.params.id, String(req.body.previous ?? ''));
  if (!changed.changes) throw new HttpError(409, 'Đơn đã thay đổi. Mở lại chi tiết để kiểm tra.');
  res.json(forRole(svc.getOrder(Number(req.params.id)), req.user.role));
};

exports.pay = (req, res) => {
  const b = req.body || {};
  res.json(forRole(svc.payOrder(Number(req.params.id), { method: b.method, received: b.received, employeeId: req.user.id, simulateFailure: b.simulate_failure }), req.user.role));
};

/** Sinh mã QR chuyển khoản cho đơn */
exports.qr = async (req, res) => {
  const o = get('SELECT * FROM orders WHERE id = ?', req.params.id);
  if (!o) throw new HttpError(404, 'Không tìm thấy đơn hàng');
  const bank = process.env.BANK_NAME || 'VCB';
  const acc = process.env.BANK_ACCOUNT || '0123456789';
  const owner = process.env.BANK_OWNER || 'COFFEE HOUSE';
  const payload = `BANK:${bank}|ACC:${acc}|NAME:${owner}|AMOUNT:${Math.round(o.total)}|MEMO:${o.code}`;
  const dataUrl = await QRCode.toDataURL(payload, { width: 280, margin: 1 });
  res.json({ qr: dataUrl, bank, account: acc, owner, amount: o.total, memo: o.code });
};

exports.cancel = (req, res) => {
  const b = req.body || {};
  if (!b.reason) throw new HttpError(400, 'Vui lòng nhập lý do hủy');
  const order = get('SELECT * FROM orders WHERE id = ?', req.params.id);
  if (order?.status === 'paid' && !['admin', 'manager'].includes(req.user.role)) {
    throw new HttpError(403, 'Đơn đã thanh toán chỉ quản lý mới được hủy');
  }
  res.json(forRole(svc.cancelOrder(Number(req.params.id), { reason: b.reason, restock: b.restock !== false, employeeId: req.user.id }), req.user.role));
};

exports.cancelItem = (req, res) => {
  const b = req.body || {};
  res.json(forRole(svc.cancelItem(Number(req.params.id), Number(req.params.itemId), { reason: b.reason, restock: b.restock !== false, employeeId: req.user.id }), req.user.role));
};
