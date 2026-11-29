const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

test('đồng bộ giữ đơn mới phát sinh, đọc được hàng đợi cũ và tách đơn theo thu ngân', async () => {
  const entries = new Map();
  const localStorage = {
    get length() { return entries.size; },
    key: i => [...entries.keys()][i],
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key),
  };
  const context = { localStorage, navigator: { onLine: true }, window: { addEventListener() {} } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../frontend/js/api.js'), 'utf8'), context);
  const { Api, Offline } = context.window;
  Api.saveSession('demo', { id: 1 });
  localStorage.setItem('csm_offline_orders', JSON.stringify([{ client_uuid: 'old', created_at: '2026-01-01' }]));
  let accept;
  Api.post = () => new Promise(resolve => { accept = resolve; });
  const first = Offline.sync();
  Offline.add({ client_uuid: 'new' });
  accept({ results: [{ client_uuid: 'old', ok: true }] });
  await first;
  assert.equal(Offline.list()[0].client_uuid, 'new');
  Api.saveSession('demo2', { id: 2 }); assert.equal(Offline.count(), 0);
  Api.saveSession('demo', { id: 1 }); assert.equal(Offline.count(), 1);
});
