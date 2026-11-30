const { all, get, run } = require('../config/db');
const { HttpError } = require('../middleware/errorHandler');

const { can } = require('../../../shared/access');

const NEXT = { queued: 'making', making: 'ready', ready: 'served' };

exports.list = (_req, res) => {
  const rows = all(`SELECT t.stage, t.updated_at, o.id, o.code, o.table_no, o.created_at,
         i.product_name, i.quantity, i.note
    FROM preparation_tickets t JOIN orders o ON o.id=t.order_id
    JOIN order_items i ON i.order_id=o.id AND i.status='ok'
    WHERE o.status <> 'cancelled' AND t.stage <> 'served'
    ORDER BY o.created_at, o.id, i.id`);
  const tickets = new Map();
  for (const { product_name, quantity, note, ...order } of rows) {
    if (!tickets.has(order.id)) tickets.set(order.id, { ...order, items: [] });
    tickets.get(order.id).items.push({ product_name, quantity, note });
  }
  res.json([...tickets.values()]);
};

exports.advance = (req, res) => {
  const { from, to } = req.body || {};
  if (!Object.hasOwn(NEXT, from) || NEXT[from] !== to) throw new HttpError(400, 'Bước pha chế không hợp lệ');
  if (to !== 'served' && !can(req.user.role, 'prepare')) throw new HttpError(403, 'Chuyển bước pha món cần quyền pha chế');
  const id = Number(req.params.id);
  const result = run(`UPDATE preparation_tickets SET stage=?, updated_at=datetime('now','localtime')
    WHERE order_id=? AND stage=? AND EXISTS
    (SELECT 1 FROM orders WHERE id=? AND status <> 'cancelled')`, to, id, from, id);
  if (!result.changes) {
    const current = get(`SELECT t.stage FROM preparation_tickets t JOIN orders o ON o.id=t.order_id
      WHERE o.id=? AND o.status <> 'cancelled'`, id);
    if (current?.stage !== to) throw new HttpError(409, 'Phiếu đã thay đổi. Vui lòng kiểm tra trạng thái mới.');
  }
  res.json({ id, stage: to });
};
