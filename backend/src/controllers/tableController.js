const { all, get, run, transaction } = require('../config/db');
const { HttpError } = require('../middleware/errorHandler');

exports.list = (_req, res) => {
  const tables = new Map();
  for (const t of all('SELECT id, name FROM dining_tables ORDER BY id')) {
    tables.set(t.name.toLocaleLowerCase('vi'), { ...t, orders: [] });
  }
  const orders = all(`SELECT id, code, total, table_no FROM orders WHERE status='pending'
    AND trim(COALESCE(table_no,'')) <> '' AND table_no <> 'Mang đi' ORDER BY id`);
  for (const { table_no, ...order } of orders) {
    const key = table_no.trim().toLocaleLowerCase('vi');
    if (!tables.has(key)) tables.set(key, { id: null, name: table_no, orders: [] });
    tables.get(key).orders.push(order);
  }
  res.json([...tables.values()]);
};

exports.create = (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name || name.length > 64 || name.toLocaleLowerCase('vi') === 'mang đi') throw new HttpError(400, 'Tên bàn không hợp lệ');
  const result = run('INSERT OR IGNORE INTO dining_tables (name) VALUES (?)', name);
  if (!result.changes) throw new HttpError(409, 'Tên bàn đã tồn tại');
  res.status(201).json({ id: Number(result.lastInsertRowid), name });
};

exports.remove = (req, res) => {
  transaction(db => {
    const table = get('SELECT name FROM dining_tables WHERE id=?', req.params.id);
    if (!table) throw new HttpError(404, 'Không tìm thấy bàn');
    if (get("SELECT 1 FROM orders WHERE status='pending' AND trim(table_no)=? COLLATE NOCASE", table.name)) {
      throw new HttpError(409, 'Bàn còn đơn chờ thanh toán');
    }
    db.prepare('DELETE FROM dining_tables WHERE id=?').run(req.params.id);
  });
  res.json({ ok: true });
};
