(() => {
  const user = UI.init({ title: 'Bàn phục vụ' });
  if (!user) return;
  const manage = CoffeeAccess.can(user.role, 'manage');
  const floor = document.getElementById('floor');
  const info = document.getElementById('floor-summary');
  let tables = [], filter = 'all', sequence = 0;
  const sum = table => table.orders.reduce((total, order) => total + order.total, 0);
  function draw() {
    const rows = tables.filter(t => filter === 'all' || (filter === 'open') === Boolean(t.orders.length));
    const busy = tables.filter(t => t.orders.length).length;
    info.textContent = `${tables.length} bàn · ${busy} bàn có đơn mở · ${tables.length - busy} bàn trống`;
    floor.innerHTML = rows.map(t => `<button class="floor-card ${t.orders.length ? 'busy' : ''}" data-name="${UI.esc(t.name)}">
      <span class="floor-status">${t.orders.length ? 'Có đơn mở' : 'Bàn trống'}</span><b>Bàn ${UI.esc(t.name)}</b>
      <span>${t.orders.length ? t.orders.length + ' đơn · ' + UI.money(sum(t)) : 'Mở đơn mới'}</span></button>`).join('') || '<p class="empty">Không có bàn phù hợp.</p>';
  }
  async function load() {
    const request = ++sequence;
    try { const result = await Api.get('/api/tables'); if (request === sequence) { tables = result; draw(); } }
    catch (e) { if (request === sequence) info.textContent = e.message; }
  }
  document.querySelectorAll('[data-filter]').forEach(button => {
    button.onclick = () => {
      filter = button.dataset.filter;
      document.querySelectorAll('[data-filter]').forEach(b => b.classList.toggle('active', b === button));
      draw();
    };
  });
  floor.onclick = e => {
    const button = e.target.closest('[data-name]');
    if (!button) return;
    const t = tables.find(row => row.name === button.dataset.name);
    const m = UI.modal({ title: 'Bàn ' + t.name,
      body: t.orders.length ? t.orders.map(o => `<div class="table-bill"><b>${UI.esc(o.code)}</b><span>${UI.money(o.total)}</span>
        <a class="btn btn-sm" href="/order.html?pay=${o.id}">Thu tiền</a></div>`).join('') : '<p>Bàn đang trống.</p>',
      foot: `${manage && t.id && !t.orders.length ? '<button class="btn-danger" data-remove>Xóa bàn</button>' : ''}
        <a class="btn btn-primary" href="/order.html?table=${encodeURIComponent(t.name)}">Mở đơn mới</a>` });
    const remove = m.$('[data-remove]');
    if (remove) remove.onclick = async () => {
      if (!(await UI.confirmDialog('Xóa bàn ' + t.name + ' khỏi danh sách?', { danger: true, ok: 'Xóa bàn' }))) return;
      try { await Api.del('/api/tables/' + t.id); m.close(); await load(); } catch (error) { UI.showError(error); }
    };
  };
  const add = document.getElementById('add-table');
  if (manage) {
    add.classList.remove('hidden');
    add.onclick = () => {
      const m = UI.modal({ title: 'Thêm bàn', body: '<form id="table-form"><label for="table-name">Tên hoặc số bàn</label><input id="table-name" maxlength="64" required></form>',
        foot: '<button type="submit" form="table-form" class="btn-primary">Thêm bàn</button>' });
      m.$('form').onsubmit = async e => {
        e.preventDefault();
        try { await Api.post('/api/tables', { name: m.$('input').value }); m.close(); await load(); }
        catch (error) { UI.showError(error); }
      };
    };
  }
  document.getElementById('reload-tables').onclick = load;
  setInterval(() => { if (!document.hidden && !document.querySelector('[role=dialog]')) load(); }, 15000);
  load();
})();
