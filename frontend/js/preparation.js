(() => {
  const user = UI.init({ title: 'Quầy pha chế' });
  if (!user) return;
  const stages = [
    { id: 'queued', title: 'Chờ pha', action: 'Bắt đầu pha', next: 'making' },
    { id: 'making', title: 'Đang pha', action: 'Pha xong', next: 'ready' },
    { id: 'ready', title: 'Chờ giao', action: 'Đã giao khách', next: 'served' },
  ];
  const board = document.getElementById('prep-board');
  const search = document.getElementById('ticket-search');
  const updated = document.getElementById('last-update');
  let tickets = [], version = 0;
  let lastData = '';

  function render() {
    const q = UI.searchKey(search.value);
    const visible = tickets.filter(t => UI.searchKey([t.code, t.table_no, ...t.items.map(i => i.product_name)].join(' ')).includes(q));
    board.innerHTML = stages.map(stage => {
      const list = visible.filter(t => t.stage === stage.id);
      return `<section class="prep-lane" data-stage="${stage.id}"><header><h2>${stage.title}</h2><b>${list.length}</b></header>
        ${list.map(t => `<article class="prep-ticket"><div class="ticket-meta"><b>${UI.esc(t.code)}</b><time>${UI.esc(t.created_at.slice(11,16))}</time></div>
          <h3>${t.table_no ? (t.table_no === 'Mang đi' ? 'Mang đi' : 'Bàn ' + UI.esc(t.table_no)) : 'Tại quầy'}</h3>
          <ul>${t.items.map(i => `<li><strong>${UI.num(i.quantity)}</strong><div>${UI.esc(i.product_name)}${i.note ? `<small>${UI.esc(i.note)}</small>` : ''}</div></li>`).join('')}</ul>
          ${stage.next === 'served' || CoffeeAccess.can(user.role, 'prepare') ? `<button class="btn-block" data-order="${t.id}">${stage.action}</button>` : ''}</article>`).join('') ||
          `<p class="lane-empty">${q ? 'Không có phiếu phù hợp' : 'Chưa có phiếu'}</p>`}</section>`;
    }).join('');
  }

  async function load() {
    const request = ++version;
    try {
      const result = await Api.get('/api/preparation');
      if (request !== version) return;
      const data = JSON.stringify(result);
      if (data !== lastData) { lastData = data; tickets = result; render(); }
      updated.textContent = 'Cập nhật ' + new Date().toLocaleTimeString('vi-VN');
    } catch (error) {
      if (request === version) updated.textContent = error.network ? 'Mất kết nối · chờ cập nhật' : error.message;
    }
  }
  board.onclick = async event => {
    const button = event.target.closest('[data-order]');
    if (!button) return;
    const stage = stages.find(s => s.id === button.closest('[data-stage]').dataset.stage);
    button.disabled = true;
    try {
      await Api.put('/api/preparation/' + button.dataset.order, { from: stage.id, to: stage.next });
    } catch (error) { UI.showError(error); }
    finally { button.disabled = false; await load(); }
  };
  search.oninput = render;
  document.getElementById('refresh-board').onclick = load;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  setInterval(() => { if (!document.hidden && !board.querySelector('button:disabled')) load(); }, 10000);
  render(); load();
})();
