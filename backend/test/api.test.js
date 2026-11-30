/**
 * Kiểm thử tích hợp API: chạy `npm test` trong thư mục backend.
 * Dùng CSDL trong bộ nhớ (:memory:) với dữ liệu mẫu, không ảnh hưởng dữ liệu thật.
 */
process.env.DB_PATH = ':memory:';
process.env.JWT_SECRET = 'test-secret';
process.env.ANTHROPIC_API_KEY = '';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/server');
const { get, run } = require('../src/config/db');

let server; let base; const tokens = {};

async function call(method, url, body, who = 'admin') {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(tokens[who] ? { Authorization: `Bearer ${tokens[who]}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data, type };
}

test.before(async () => {
  const app = createApp();
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [who, u, p] of [['admin', 'admin', 'admin123'], ['manager', 'quanly', 'quanly123'], ['cashier', 'thungan1', '123456'], ['barista', 'phache1', '123456']]) {
    const r = await call('POST', '/api/auth/login', { username: u, password: p }, null);
    assert.equal(r.status, 200);
    tokens[who] = r.data.token;
  }
});
test.after(() => server.close());

const productByName = (n) => get('SELECT * FROM products WHERE name = ?', n);
const stockOf = (n) => get('SELECT stock FROM ingredients WHERE name = ?', n).stock;

test('đăng nhập sai bị từ chối, thiếu token bị chặn', async () => {
  assert.equal((await call('POST', '/api/auth/login', { username: 'admin', password: 'sai' }, null)).status, 401);
  assert.equal((await call('GET', '/api/products', null, null)).status, 401);
});

test('phân quyền: thu ngân không xem được báo cáo / nhân viên', async () => {
  assert.equal((await call('GET', '/api/reports/summary', null, 'cashier')).status, 403);
  assert.equal((await call('GET', '/api/employees', null, 'cashier')).status, 403);
  assert.equal((await call('POST', '/api/orders', { items: [] }, 'barista')).status, 403);
});

test('tạo đơn trừ kho theo công thức, thanh toán tiền mặt', async () => {
  const p = productByName('Cà phê sữa đá');
  const before = stockOf('Sữa đặc');
  const r = await call('POST', '/api/orders', { items: [{ product_id: p.id, quantity: 2 }], table_no: '3' }, 'cashier');
  assert.equal(r.status, 201);
  assert.equal(r.data.total, 58000);
  assert.equal(r.data.status, 'pending');
  assert.ok(Math.abs(before - stockOf('Sữa đặc') - 60) < 1e-6, 'trừ 2 x 30ml sữa đặc');

  const low = await call('POST', `/api/orders/${r.data.id}/pay`, { method: 'cash', received: 50000 }, 'cashier');
  assert.equal(low.status, 400, 'tiền khách đưa thiếu');
  const paid = await call('POST', `/api/orders/${r.data.id}/pay`, { method: 'cash', received: 100000 }, 'cashier');
  assert.equal(paid.status, 200);
  assert.equal(paid.data.status, 'paid');
  assert.equal(paid.data.change, 42000);
  assert.equal((await call('POST', `/api/orders/${r.data.id}/pay`, { method: 'cash' }, 'cashier')).status, 409, 'không thanh toán 2 lần');
});

test('hết nguyên liệu: trả 409, ghi sự kiện stockout và nhật ký lỗi', async () => {
  const p = productByName('Matcha latte');
  run("UPDATE ingredients SET stock = 0 WHERE name = 'Bột matcha'");
  const before = get('SELECT COUNT(*) n FROM stockout_events WHERE product_id = ?', p.id).n;
  const r = await call('POST', '/api/orders', { items: [{ product_id: p.id, quantity: 1 }] }, 'cashier');
  assert.equal(r.status, 409);
  assert.equal(r.data.code, 'OUT_OF_STOCK');
  assert.equal(r.data.shortages[0].ingredient, 'Bột matcha');
  assert.equal(get('SELECT COUNT(*) n FROM stockout_events WHERE product_id = ?', p.id).n, before + 1);
  assert.ok(get("SELECT 1 FROM error_logs WHERE type='order' AND resolved=0"));
});

test('thanh toán QR lỗi: đơn vẫn chờ, ghi lỗi, thử lại thành công', async () => {
  const p = productByName('Bạc xỉu');
  const o = (await call('POST', '/api/orders', { items: [{ product_id: p.id, quantity: 1 }] }, 'cashier')).data;
  const qr = await call('GET', `/api/orders/${o.id}/qr`, null, 'cashier');
  assert.ok(qr.data.qr.startsWith('data:image/png;base64,'));
  const fail = await call('POST', `/api/orders/${o.id}/pay`, { method: 'qr', simulate_failure: true }, 'cashier');
  assert.equal(fail.status, 402);
  assert.equal(get('SELECT status FROM orders WHERE id = ?', o.id).status, 'pending');
  assert.ok(get("SELECT 1 FROM payments WHERE order_id = ? AND status = 'failed'", o.id));
  const ok = await call('POST', `/api/orders/${o.id}/pay`, { method: 'qr' }, 'cashier');
  assert.equal(ok.status, 200);
  assert.equal(ok.data.payment_method, 'qr');
});

test('hủy món / hủy đơn hoàn nguyên liệu về kho, không hoàn 2 lần', async () => {
  const a = productByName('Cà phê đen đá');
  const b = productByName('Trà chanh');
  const before = stockOf('Ly nhựa');
  const o = (await call('POST', '/api/orders', { items: [{ product_id: a.id, quantity: 1 }, { product_id: b.id, quantity: 1 }] }, 'cashier')).data;
  assert.equal(before - stockOf('Ly nhựa'), 2);
  const item = o.items.find((i) => i.product_id === b.id);
  const c1 = await call('POST', `/api/orders/${o.id}/items/${item.id}/cancel`, { reason: 'Khách đổi ý' }, 'cashier');
  assert.equal(c1.data.total, 25000);
  assert.equal(before - stockOf('Ly nhựa'), 1);
  const c2 = await call('POST', `/api/orders/${o.id}/cancel`, { reason: 'Khách bỏ về' }, 'cashier');
  assert.equal(c2.data.status, 'cancelled');
  assert.equal(stockOf('Ly nhựa'), before, 'hoàn đủ, không dư');
});

test('đồng bộ đơn offline: tạo đơn đã thanh toán, gửi lại không bị trùng', async () => {
  const p = productByName('Cà phê sữa đá');
  const order = { client_uuid: 'test-offline-1', items: [{ product_id: p.id, quantity: 1 }], payment_method: 'cash', created_at: '2026-01-01 08:15:00' };
  const r1 = await call('POST', '/api/orders/sync', { orders: [order] }, 'cashier');
  assert.equal(r1.data.synced, 1);
  const r2 = await call('POST', '/api/orders/sync', { orders: [order] }, 'cashier');
  assert.equal(r2.data.synced, 0);
  assert.equal(r2.data.results[0].duplicate, true);
  const row = get("SELECT * FROM orders WHERE client_uuid = 'test-offline-1'");
  assert.equal(row.status, 'paid');
  assert.equal(row.offline, 1);
  assert.equal(row.created_at, '2026-01-01 08:15:00');
  assert.ok(get("SELECT 1 FROM error_logs WHERE type='network'"));
});

test('kiểm kê ghi nhận thất thoát và điều chỉnh tồn', async () => {
  const ing = get("SELECT * FROM ingredients WHERE name = 'Sữa tươi'");
  const r = await call('POST', '/api/inventory/count', { counts: [{ ingredient_id: ing.id, counted_qty: ing.stock - 500 }] });
  assert.equal(r.status, 200);
  assert.equal(r.data.results[0].difference, -500);
  assert.equal(stockOf('Sữa tươi'), ing.stock - 500);
});

test('nhập hàng cập nhật giá vốn bình quân', async () => {
  const id = (await call('POST', '/api/ingredients', { name: 'NL test', unit: 'g', stock: 100, cost_per_unit: 10 })).data.id;
  await call('POST', '/api/inventory/import', { items: [{ ingredient_id: id, quantity: 100, unit_cost: 20 }] });
  const ing = get('SELECT * FROM ingredients WHERE id = ?', id);
  assert.equal(ing.stock, 200);
  assert.equal(ing.cost_per_unit, 15);
});

test('các báo cáo trả dữ liệu hợp lệ', async () => {
  const names = ['summary', 'timeseries', 'payment', 'shift', 'cashier', 'top', 'profit', 'category', 'usage', 'loss', 'forecast', 'cancel', 'heatmap', 'full'];
  for (const n of names) {
    const r = await call('GET', `/api/reports/${n}?group=week`);
    assert.equal(r.status, 200, n);
  }
  const s = (await call('GET', '/api/reports/summary')).data;
  assert.ok(s.current.revenue > 0 && s.previous.revenue > 0);
  assert.equal(typeof s.change.revenue, 'number');
  const hm = (await call('GET', '/api/reports/heatmap')).data;
  assert.equal(hm.matrix.length, 7);
  assert.equal(hm.matrix[0].length, 18);
  const pay = (await call('GET', '/api/reports/payment')).data;
  assert.deepEqual(pay.map((p) => p.method), ['cash', 'qr']);
  const profit = (await call('GET', '/api/reports/profit')).data;
  const cfs = profit.find((p) => p.name === 'Cà phê sữa đá');
  assert.ok(cfs.unit_cost > 0 && cfs.unit_profit === cfs.price - cfs.unit_cost);
});

test('xuất Excel và PDF', async () => {
  const x = await call('GET', '/api/export/report.xlsx');
  assert.equal(x.status, 200);
  assert.equal(x.data.subarray(0, 2).toString(), 'PK');
  const p = await call('GET', '/api/export/report.pdf');
  assert.equal(p.status, 200);
  assert.equal(p.data.subarray(0, 5).toString(), '%PDF-');
});

test('dự báo nguồn cung (bộ phân tích từ khóa, không cần mạng)', async () => {
  const r = await call('POST', '/api/forecast/supply', { text: 'Giá cà phê Robusta tăng mạnh, lập đỉnh kỷ lục do hạn hán\nGiá sữa giảm nhẹ do dư thừa nguồn cung', fetch: false });
  assert.equal(r.status, 200);
  assert.equal(r.data.engine, 'keyword');
  const coffee = r.data.commodities.find((c) => c.key === 'coffee');
  assert.equal(coffee.trend, 'up');
  assert.ok(r.data.recommendations.length > 0);
});

test('lỗi máy chủ được ghi vào nhật ký lỗi', async () => {
  const r = await call('POST', '/api/errors/client', { errors: [{ type: 'network', message: 'Mất mạng 5 phút' }] }, 'cashier');
  assert.equal(r.status, 200);
  const logs = (await call('GET', '/api/errors?type=network')).data;
  assert.ok(logs.rows.some((l) => l.message === 'Mất mạng 5 phút'));
});

test('hàng đợi pha chế chuyển bước, theo bàn mới và loại đơn đã giao hoặc đã hủy', async () => {
  const items = [{ product_id: productByName('Cà phê sữa đá').id, quantity: 1, note: 'Ít đá' }];
  const order = (await call('POST', '/api/orders', { table_no: 'A1', items }, 'cashier')).data;
  const board = async () => (await call('GET', '/api/preparation', null, 'barista')).data.find(t => t.id === order.id);
  assert.equal((await board()).items[0].note, 'Ít đá');
  assert.equal((await call('PUT', '/api/orders/' + order.id + '/table', { previous: 'A1', table_no: 'B2' }, 'cashier')).status, 200);
  assert.equal((await board()).table_no, 'B2');
  for (const [from, to] of [['queued','making'], ['making','ready'], ['ready','served']]) {
    assert.equal((await board()).stage, from);
    assert.equal((await call('PUT', '/api/preparation/' + order.id, { from, to }, 'barista')).status, 200);
  }
  assert.equal(await board(), undefined);
  const second = (await call('POST', '/api/orders', { items }, 'cashier')).data;
  await call('POST', '/api/orders/' + second.id + '/cancel', { reason: 'Khách đổi ý' }, 'cashier');
  assert.ok(!(await call('GET', '/api/preparation', null, 'barista')).data.some(t => t.id === second.id));
});

test('hóa đơn offline giữ đúng giá đã thu dù thực đơn đổi giá', async () => {
  const menu = (await call('GET', '/api/products?active=1', null, 'cashier')).data;
  const p = menu.find(x => x.name === 'Cà phê sữa đá');
  const items = [{ product_id: p.id, quantity: 1, unit_price: p.price, price_stamp: p.price_stamp }];
  try {
    await call('PUT', '/api/products/' + p.id, { price: p.price + 6000 });
    assert.equal((await call('POST', '/api/orders', { items, payment_method: 'cash' }, 'cashier')).data.code, 'PRICE_CHANGED');
    const sync = (await call('POST', '/api/orders/sync', { orders: [{ client_uuid: 'test-offline-pricing', items }] }, 'cashier')).data;
    const o = (await call('GET', '/api/orders/' + sync.results[0].id)).data;
    assert.equal(o.total, p.price);
    assert.equal(o.payments[0].amount, p.price);
  } finally { await call('PUT', '/api/products/' + p.id, { price: p.price }); }
});

test('hủy theo định lượng gốc, phân biệt nguyên liệu hoàn kho và nguyên liệu pha sai', async () => {
  const p = productByName('Cà phê sữa đá');
  const milk = get("SELECT id,stock FROM ingredients WHERE name='Sữa đặc'");
  const op = async () => (await call('POST', '/api/orders', { items: [{ product_id: p.id, quantity: 1 }] })).data;
  const orders = [await op(), await op()];
  const original = get('SELECT quantity FROM recipes WHERE product_id=? AND ingredient_id=?', p.id, milk.id).quantity;
  try {
    run('UPDATE recipes SET quantity=? WHERE product_id=? AND ingredient_id=?', original+15, p.id, milk.id);
    for (const [index, order] of orders.entries()) {
      await call('POST', '/api/orders/' + order.id + '/cancel', { reason: 'Kiểm thử', restock: index === 0 });
    }
    assert.equal(stockOf('Sữa đặc'), milk.stock-original);
    assert.equal(get("SELECT quantity FROM inventory_transactions WHERE order_id=? AND ingredient_id=? AND type='waste'", orders[1].id, milk.id).quantity, -original);
  } finally { run('UPDATE recipes SET quantity=? WHERE product_id=? AND ingredient_id=?', original, p.id, milk.id); }
});

test('phân trang giữ tổng toàn kỳ, doanh thu theo món và danh mục khớp giá sau chiết khấu', async () => {
  const page = (await call('GET', '/api/orders?page=1&limit=2')).data;
  assert.equal(page.rows.length, 2);
  assert.ok(page.totals.count > 500);
  assert.equal(page.totals.count, get('SELECT COUNT(*) AS n FROM orders').n);
  const next = (await call('GET', '/api/orders?page=2&limit=2')).data;
  assert.ok(next.rows[0].id < page.rows[1].id);
  const p = productByName('Cà phê sữa đá');
  const stats = async () => {
    const rep = (await call('GET', '/api/reports/full')).data;
    return [rep.summary.current.revenue, rep.profit.find(x => x.id===p.id).revenue, rep.category.find(x => x.id===p.category_id).revenue];
  };
  const before = await stats();
  await call('POST', '/api/orders', { items: [{ product_id: p.id, quantity: 1 }], discount: 5000, payment_method: 'cash' });
  const after = await stats();
  assert.deepEqual(after.map((n,i) => n-before[i]), Array(3).fill(p.price-5000));
});

test('quản lý bàn và số đơn đang mở, bảo toàn bàn có hóa đơn chờ', async () => {
  const table = (await call('POST', '/api/tables', { name: 'Sân trong' })).data;
  const list = async () => (await call('GET', '/api/tables', null, 'cashier')).data.find(t => t.id === table.id);
  assert.deepEqual((await list()).orders, []);
  const o = (await call('POST', '/api/orders', { items: [{ product_id: productByName('Bạc xỉu').id, quantity: 1 }], table_no: table.name }, 'cashier')).data;
  assert.equal((await list()).orders[0].code, o.code);
  assert.equal((await call('DELETE', '/api/tables/' + table.id)).status, 409);
  await call('POST', '/api/orders/' + o.id + '/pay', { method: 'cash' }, 'cashier');
  assert.equal((await list()).orders.length, 0);
  assert.equal((await call('DELETE', '/api/tables/' + table.id)).status, 200);
});

test('trang khách lấy thực đơn và thông tin quán trước đăng nhập, theo thay đổi giá và trạng thái bán', async () => {
  const menu = async () => {
    const result = await call('GET', '/api/public/menu', null, null);
    assert.equal(result.status, 200);
    return result.data;
  };
  const initial = await menu();
  assert.deepEqual(Object.keys(initial.shop).sort(), ['address', 'exampleAddress', 'hours', 'name']);
  assert.ok(initial.items.length > 0);
  const sample = initial.items[0];
  assert.deepEqual(Object.keys(sample).sort(), ['available', 'category', 'description', 'id', 'name', 'price']);
  assert.equal(typeof sample.available, 'boolean');
  try {
    assert.equal((await call('PUT', '/api/products/' + sample.id, { price: sample.price + 1000 })).status, 200);
    assert.equal((await menu()).items.find(p => p.id === sample.id).price, sample.price + 1000);
    assert.equal((await call('PUT', '/api/products/' + sample.id, { active: false })).status, 200);
    assert.ok(!(await menu()).items.some(p => p.id === sample.id));
    assert.equal((await call('GET', '/api/settings', null, null)).status, 401);
  } finally { await call('PUT', '/api/products/' + sample.id, { price: sample.price, active: true }); }
});

test('quyền vận hành tại quầy, kho và cấu hình cửa hàng theo vai trò', async () => {
  for (const who of ['admin', 'manager', 'cashier', 'barista']) {
    const me = await call('GET', '/api/auth/me', null, who);
    assert.equal(me.status, 200);
    assert.equal(me.data.user.role, who);
    const manager = who === 'admin' || who === 'manager';
    const stock = (await call('GET', '/api/ingredients', null, who)).data;
    assert.equal(Object.hasOwn(stock[0], 'cost_per_unit'), manager);
    assert.equal((await call('GET', '/api/inventory/counts', null, who)).status, manager ? 200 : 403);
    assert.equal((await call('GET', '/api/tables', null, who)).status, who === 'barista' ? 403 : 200);
    const settings = (await call('GET', '/api/settings', null, who)).data;
    assert.equal(Object.hasOwn(settings, 'payment_fail_rate'), who === 'admin');
  }
  assert.equal((await call('POST', '/api/inventory/waste', { quantity: 1 }, 'cashier')).status, 403);
  const oldSettings = (await call('GET', '/api/settings')).data;
  try {
    assert.equal((await call('PUT', '/api/settings', { opening_hours: '07:00–21:00' }, 'manager')).status, 200);
    assert.equal((await call('GET', '/api/public/menu', null, null)).data.shop.hours, '07:00–21:00');
    assert.equal((await call('PUT', '/api/settings', { payment_fail_rate: 0 }, 'manager')).status, 403);
  } finally { await call('PUT', '/api/settings', { opening_hours: oldSettings.opening_hours }); }
});

test('bàn giao giữa các vai trò và phạm vi đơn theo ngày làm việc', async () => {
  const p = productByName('Bạc xỉu');
  const order = (await call('POST', '/api/orders', { items: [{ product_id: p.id, quantity: 1 }] }, 'cashier')).data;
  run("UPDATE orders SET created_at=datetime('now','localtime','-1 day') WHERE id=?", order.id);
  const route = '/api/orders/' + order.id;
  const update = (who, from, to) => call('PUT', '/api/preparation/' + order.id, { from, to }, who);
  assert.equal((await call('GET', route, null, 'cashier')).status, 200);
  assert.equal((await update('cashier', 'queued', 'making')).status, 403);
  assert.equal((await update('barista', 'queued', 'making')).status, 200);
  assert.equal((await update('barista', 'making', 'ready')).status, 200);
  assert.equal((await update('cashier', 'ready', 'served')).status, 200);
  assert.equal((await call('POST', route + '/pay', { method: 'cash' }, 'barista')).status, 403);
  assert.equal((await call('POST', route + '/pay', { method: 'cash' }, 'cashier')).status, 200);
  assert.equal((await call('GET', route, null, 'barista')).status, 404);
  assert.equal((await call('GET', route, null, 'manager')).status, 200);
});

test('quản lý tài khoản tại quầy, đổi mật khẩu cá nhân và hiệu lực phiên', async () => {
  const username = 'kiemthu_vaitro';
  const account = await call('POST', '/api/employees', {
    full_name: 'Nhân viên kiểm thử', username, password: 'demo111', role: 'cashier',
  }, 'manager');
  assert.equal(account.status, 201);
  const path = '/api/employees/' + account.data.id;
  const signIn = password => call('POST', '/api/auth/login', { username, password }, null);
  const first = await signIn('demo111');
  tokens.temp = first.data.token;
  assert.equal((await call('PUT', path, { role: 'manager' }, 'manager')).status, 403);
  assert.equal((await call('PUT', path, { role: 'barista' }, 'manager')).status, 200);
  assert.equal((await call('GET', '/api/auth/me', null, 'temp')).status, 401);
  tokens.temp = (await signIn('demo111')).data.token;
  const password = await call('POST', '/api/auth/change-password', { old_password: 'demo111', new_password: 'demo222' }, 'temp');
  assert.equal(password.status, 200);
  assert.equal((await call('GET', '/api/auth/me', null, 'temp')).status, 401);
  tokens.temp = password.data.token;
  assert.equal((await call('GET', '/api/auth/me', null, 'temp')).data.user.role, 'barista');
  await call('PUT', path, { active: false }, 'manager');
  assert.equal((await call('GET', '/api/auth/me', null, 'temp')).status, 401);
  assert.equal((await signIn('demo222')).status, 403);
  assert.equal((await call('PUT', path, { active: true, role: 'manager' })).status, 200);
  assert.equal((await call('GET', '/api/auth/me', null, 'temp')).status, 401);
  assert.equal((await signIn('demo222')).data.user.role, 'manager');
});

test('danh sách hơn 50 đơn chờ giữ tổng và thu được đơn ở trang cuối', async () => {
  const p = (await call('POST', '/api/products', {
    name: 'Món kiểm thử phân trang', category_id: productByName('Bạc xỉu').category_id, price: 25000, recipe: [],
  })).data;
  let oldest;
  for (let i = 0; i < 51; i++) {
    const result = await call('POST', '/api/orders', { table_no: 'TEST-51', items: [{ product_id: p.id, quantity: 1 }] }, 'cashier');
    assert.equal(result.status, 201);
    if (i === 0) oldest = result.data.id;
  }
  const query = '/api/orders?status=pending&q=TEST-51&limit=20&page=';
  const last = (await call('GET', query + '3', null, 'cashier')).data;
  assert.equal(last.totals.count, 51);
  assert.equal(last.pages, 3);
  assert.equal(last.rows.length, 11);
  assert.equal(last.rows.at(-1).id, oldest);
  assert.equal((await call('POST', '/api/orders/' + oldest + '/pay', { method: 'cash', received: 25000 }, 'cashier')).status, 200);
  const after = (await call('GET', query + '3', null, 'cashier')).data;
  assert.equal(after.totals.count, 50);
  assert.ok(!after.rows.some(row => row.id === oldest));
});

test('dự báo kho dùng đủ 14 ngày lịch và 7 ngày gần nhất, gồm hôm nay', async () => {
  const ingredient = (await call('POST', '/api/ingredients', { name: 'Nguyên liệu thử biên ngày', unit: 'g', stock: 1400, cost_per_unit: 2 })).data;
  const addUsage = (offset, quantity) => run(`INSERT INTO inventory_transactions
    (ingredient_id, type, quantity, unit_cost, created_at)
    VALUES (?, 'consume', ?, 2, datetime('now','localtime','start of day',?))`, ingredient.id, -quantity, offset + ' days');
  for (let day = 0; day < 14; day++) addUsage(-day, 10);
  addUsage(-7, 70);
  addUsage(-14, 2000);
  addUsage(1, 2000);
  const rows = (await call('GET', '/api/reports/forecast')).data;
  const row = rows.find(r => r.id === ingredient.id);
  assert.equal(row.daily_usage, 15);
  assert.equal(row.trend_pct, -33.33);
  assert.equal(row.days_left, 93.33);
});

test('quản lý hủy tạm thời: đơn vào tab đã hủy theo ngày và khôi phục đúng tồn kho', async () => {
  const p = productByName('Cà phê sữa đá');
  const before = stockOf('Sữa đặc');
  const order = (await call('POST', '/api/orders', {
    items: [{ product_id: p.id, quantity: 1 }], payment_method: 'cash',
  }, 'cashier')).data;
  assert.equal(order.status, 'paid');
  assert.equal(stockOf('Sữa đặc'), before - 30);

  const cancelled = await call('POST', `/api/orders/${order.id}/cancel`, { reason: 'Khách đổi ý' }, 'manager');
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.status, 'cancelled');
  assert.equal(stockOf('Sữa đặc'), before, 'hủy tạm thời hoàn nguyên liệu về kho');

  const day = new Date().toLocaleDateString('sv-SE');
  const listed = (await call('GET', `/api/orders/cancelled?from=${day}&to=${day}`, null, 'manager')).data;
  const group = listed.groups.find((g) => g.date === day);
  assert.ok(group, 'đơn hủy được gom theo ngày');
  const row = group.rows.find((o) => o.id === order.id);
  assert.ok(row, 'đơn hủy có trong tab Đơn đã hủy');
  assert.equal(row.previous_status, 'paid');
  assert.equal(row.restorable, true);
  assert.equal(row.cancel_reason, 'Khách đổi ý');
  assert.equal(row.amount, order.total);
  assert.equal((await call('GET', `/api/orders/cancelled?from=${day}&to=${day}`, null, 'cashier')).status, 403);
  assert.equal((await call('POST', `/api/orders/${order.id}/restore`, null, 'cashier')).status, 403);

  const detail = (await call('GET', `/api/orders/${order.id}`, null, 'manager')).data;
  assert.equal(detail.restorable, true);
  assert.equal(detail.previous_status, 'paid');

  const restored = await call('POST', `/api/orders/${order.id}/restore`, null, 'manager');
  assert.equal(restored.status, 200);
  assert.equal(restored.data.status, 'paid');
  assert.ok(restored.data.items.every((i) => i.status === 'ok'));
  assert.equal(restored.data.total, order.total, 'giữ nguyên tổng tiền đơn đã thanh toán');
  assert.equal(stockOf('Sữa đặc'), before - 30, 'khôi phục trừ lại nguyên liệu');
  const after = (await call('GET', `/api/orders/cancelled?from=${day}&to=${day}`, null, 'manager')).data;
  assert.ok(!after.groups.some((g) => g.rows.some((o) => o.id === order.id)));

  // Hủy không hoàn kho rồi khôi phục: tồn kho không đổi, bút toán hoàn/hao hụt được dọn sạch.
  await call('POST', `/api/orders/${order.id}/cancel`, { reason: 'Pha sai món', restock: false }, 'manager');
  assert.equal(stockOf('Sữa đặc'), before - 30);
  const restored2 = await call('POST', `/api/orders/${order.id}/restore`, null, 'manager');
  assert.equal(restored2.data.status, 'paid');
  assert.equal(stockOf('Sữa đặc'), before - 30);
  assert.equal(get("SELECT COUNT(*) n FROM inventory_transactions WHERE order_id=? AND type IN ('return','waste')", order.id).n, 0);
});

test('hủy hết từng món: đơn đã hủy không có món để khôi phục', async () => {
  const p = productByName('Trà chanh');
  const order = (await call('POST', '/api/orders', { items: [{ product_id: p.id, quantity: 1 }] }, 'cashier')).data;
  const cancelled = await call('POST', `/api/orders/${order.id}/items/${order.items[0].id}/cancel`, { reason: 'Khách đổi ý' }, 'cashier');
  assert.equal(cancelled.data.status, 'cancelled');
  const detail = (await call('GET', `/api/orders/${order.id}`, null, 'manager')).data;
  assert.equal(detail.restorable, false);
  assert.equal((await call('POST', `/api/orders/${order.id}/restore`, null, 'manager')).status, 409);
});

test('chỉ quản trị xóa vĩnh viễn một đơn đã hủy, dọn dữ liệu liên quan', async () => {
  const p = productByName('Bạc xỉu');
  const order = (await call('POST', '/api/orders', {
    items: [{ product_id: p.id, quantity: 1 }], payment_method: 'cash',
  }, 'cashier')).data;
  await call('POST', `/api/orders/${order.id}/cancel`, { reason: 'Nhập nhầm đơn' }, 'manager');
  assert.equal((await call('DELETE', `/api/orders/${order.id}`, null, 'manager')).status, 403);
  assert.equal((await call('DELETE', `/api/orders/${order.id}`, null, 'cashier')).status, 403);
  assert.equal((await call('DELETE', `/api/orders/${order.id}`, null, 'admin')).status, 200);
  assert.equal((await call('GET', `/api/orders/${order.id}`, null, 'admin')).status, 404);
  assert.equal(get('SELECT COUNT(*) n FROM orders WHERE id=?', order.id).n, 0);
  assert.equal(get('SELECT COUNT(*) n FROM order_items WHERE order_id=?', order.id).n, 0);
  assert.equal(get('SELECT COUNT(*) n FROM payments WHERE order_id=?', order.id).n, 0);
  assert.equal(get('SELECT COUNT(*) n FROM order_cancellations WHERE order_id=?', order.id).n, 0);
  assert.ok(get('SELECT COUNT(*) n FROM inventory_transactions WHERE order_id IS NULL AND note LIKE ?', `%${order.code}%`).n > 0,
    'giữ sổ kho để đối soát tồn');

  const pending = (await call('POST', '/api/orders', { items: [{ product_id: p.id, quantity: 1 }] }, 'cashier')).data;
  assert.equal((await call('DELETE', `/api/orders/${pending.id}`, null, 'admin')).status, 409, 'không xóa đơn đang hoạt động');
});

test('quản trị xóa tất cả đơn đã hủy theo bộ lọc ngày và từ khóa', async () => {
  const p = productByName('Trà chanh');
  const makeCancelled = async () => {
    const order = (await call('POST', '/api/orders', {
      items: [{ product_id: p.id, quantity: 1 }], table_no: 'PURGE-TEST',
    }, 'cashier')).data;
    await call('POST', `/api/orders/${order.id}/cancel`, { reason: 'Kiểm thử xóa tất cả' }, 'manager');
    return order;
  };
  const old = await makeCancelled();
  const recent = await makeCancelled();
  run("UPDATE order_cancellations SET cancelled_at='2020-01-01 10:00:00' WHERE order_id=?", old.id);

  assert.equal((await call('POST', '/api/orders/cancelled/purge', {
    from: '2020-01-01', to: '2020-01-01', q: 'PURGE-TEST',
  }, 'manager')).status, 403);
  const first = await call('POST', '/api/orders/cancelled/purge', {
    from: '2020-01-01', to: '2020-01-01', q: 'PURGE-TEST',
  }, 'admin');
  assert.equal(first.status, 200);
  assert.equal(first.data.deleted, 1);
  assert.ok(!get('SELECT 1 FROM orders WHERE id=?', old.id));
  assert.ok(get('SELECT 1 FROM orders WHERE id=?', recent.id));

  const today = new Date().toLocaleDateString('sv-SE');
  const second = await call('POST', '/api/orders/cancelled/purge', { from: today, to: today, q: 'PURGE-TEST' }, 'admin');
  assert.equal(second.data.deleted, 1);
  const remaining = (await call('GET', '/api/orders/cancelled?q=PURGE-TEST', null, 'admin')).data;
  assert.equal(remaining.totals.count, 0);
});

test('khôi phục đơn hủy cũ chưa có ảnh chụp trạng thái', async () => {
  const legacy = get(`SELECT o.id FROM orders o WHERE o.status='cancelled'
    AND NOT EXISTS (SELECT 1 FROM order_cancellations c WHERE c.order_id=o.id)
    ORDER BY o.id DESC LIMIT 1`);
  assert.ok(legacy, 'có đơn hủy cũ trong dữ liệu mẫu');
  const restored = await call('POST', `/api/orders/${legacy.id}/restore`, null, 'manager');
  assert.equal(restored.status, 200);
  assert.notEqual(restored.data.status, 'cancelled');
  assert.ok(restored.data.items.length > 0);
  assert.ok(restored.data.items.every((i) => i.status === 'ok'));
  const subtotal = restored.data.items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
  assert.equal(restored.data.subtotal, subtotal, 'tính lại tạm tính theo món');
  assert.equal(restored.data.total, subtotal - restored.data.discount, 'tính lại tổng tiền');
  assert.ok(restored.data.total > 0, 'đơn hủy cũ không còn tổng 0 sau khôi phục');
});
