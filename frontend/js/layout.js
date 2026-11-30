/* =====================================================================
   Bố cục chung (menu, thanh trên, trạng thái mạng) + tiện ích giao diện
   ===================================================================== */
(function () {
  const { pages: NAV, profiles, can, canOpen } = CoffeeAccess;
  const ROLE_LABEL = Object.fromEntries(Object.entries(profiles).map(([key, profile]) => [key, profile.label]));

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const searchKey = s => String(s || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');
  const money = (n) => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')}đ`;
  const moneyShort = (n) => {
    const v = Number(n) || 0;
    if (Math.abs(v) >= 1e9) return `${(v / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} tỷ`;
    if (Math.abs(v) >= 1e6) return `${(v / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tr`;
    if (Math.abs(v) >= 1e3) return `${(v / 1e3).toLocaleString('vi-VN', { maximumFractionDigits: 0 })}k`;
    return v.toLocaleString('vi-VN');
  };
  const num = (n, d = 2) => (n === null || n === undefined || n === '' ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: d }));
  const pct = (n) => (n === null || n === undefined ? '—' : `${num(n, 1)}%`);
  const dt = (s) => (s ? new Date(s.replace(' ', 'T')).toLocaleString('vi-VN', { hour12: false }) : '');
  const today = () => new Date().toLocaleDateString('sv-SE');
  const dateAdd = (s, n) => { const d = new Date(`${s}T00:00:00`); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };

  function delta(v, { inverse = false } = {}) {
    if (v === null || v === undefined) return '<span class="delta flat">— không có dữ liệu kỳ trước</span>';
    if (Math.abs(v) < 0.05) return '<span class="delta flat">0% so với kỳ trước</span>';
    const good = inverse ? v < 0 : v > 0;
    return `<span class="delta ${good ? 'up' : 'down'}">${v > 0 ? 'Tăng' : 'Giảm'} ${num(Math.abs(v), 1)}% so với kỳ trước</span>`;
  }

  /* ---------------- Toast ---------------- */
  function toast(msg, type = 'info', ms = 3500) {
    let box = document.querySelector('.toasts');
    if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.appendChild(box); }
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.setAttribute('role', type === 'error' ? 'alert' : 'status');
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => t.remove(), ms);
  }

  /* ---------------- Modal ---------------- */
  function modal({ title, body = '', foot = '', wide = false, onClose } = {}) {
    const bd = document.createElement('div');
    bd.className = 'modal-backdrop';
    bd.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head"><h3>${esc(title)}</h3><button class="x" aria-label="Đóng hộp thoại">Đóng</button></div>
      <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div>`;
    const trigger = document.activeElement;
    const topmost = () => bd === [...document.querySelectorAll('.modal-backdrop')].at(-1);
    const close = () => {
      const restore = topmost();
      bd.remove();
      document.removeEventListener('keydown', onKey);
      if (restore && trigger?.isConnected) trigger.focus();
      onClose?.();
    };
    const onKey = (e) => {
      if (!topmost()) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key !== 'Tab') return;
      const controls = [...bd.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')].filter(el => el.offsetWidth);
      const first = controls[0], last = controls.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    bd.querySelector('.x').onclick = close;
    bd.addEventListener('mousedown', (e) => { if (e.target === bd) close(); });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(bd);
    const first = bd.querySelector('input:not([type=hidden]), select, textarea') || bd.querySelector('button');
    first?.focus();
    return { el: bd, close, $: (s) => bd.querySelector(s), $$: (s) => bd.querySelectorAll(s) };
  }

  function confirmDialog(message, { title = 'Xác nhận', ok = 'Đồng ý', danger = false } = {}) {
    return new Promise((resolve) => {
      let done = false;
      const m = modal({
        title, body: `<p>${esc(message)}</p>`,
        foot: `<button data-a="no">Hủy</button><button data-a="ok" class="${danger ? 'btn-danger' : 'btn-primary'}">${esc(ok)}</button>`,
        onClose: () => { if (!done) resolve(false); },
      });
      m.$('[data-a=no]').onclick = () => m.close();
      m.$('[data-a=ok]').onclick = () => { done = true; m.close(); resolve(true); };
    });
  }

  /** Hiển thị lỗi API thân thiện */
  function showError(e, fallback = 'Có lỗi xảy ra') {
    if (e?.network) toast(`${e.message}`, 'error', 5000);
    else toast(e?.message || fallback, 'error', 5000);
  }

  /* ---------------- Bảng có sắp xếp ----------------
     columns: [{ key, label, type: 'money'|'num'|'pct'|'text'|'html', render(row), sort: false, bar: true }] */
  function table(el, columns, rows, { empty = 'Không có dữ liệu', maxBar, sort, onSort } = {}) {
    let sortKey = sort?.key; let dir = sort?.dir ?? -1;
    const draw = () => {
      const data = rows;
      const maxes = {};
      columns.filter((c) => c.bar).forEach((c) => { maxes[c.key] = maxBar || Math.max(...rows.map((r) => Math.abs(Number(r[c.key]) || 0)), 1); });
      const fmt = (c, r) => {
        if (c.render) return c.render(r);
        const v = r[c.key];
        let s = c.type === 'money' ? money(v) : c.type === 'num' ? num(v) : c.type === 'pct' ? pct(v) : esc(v);
        if (c.bar) {
          const w = Math.round((Math.abs(Number(v) || 0) / maxes[c.key]) * 100);
          s = `<div class="bar-cell"><div class="bar ${Number(v) < 0 ? 'neg' : ''}" style="width:${w}%"></div><span>${s}</span></div>`;
        }
        return s;
      };
      const isNum = (c) => ['money', 'num', 'pct'].includes(c.type) && !c.bar;
      el.innerHTML = `<div class="table-wrap"><table><thead><tr>${columns.map((c) =>
        `<th class="${c.sort === false ? '' : 'sortable'} ${isNum(c) ? 'num' : ''}" data-k="${c.key}">${esc(c.label)}</th>`).join('')}
        </tr></thead><tbody>${data.length ? data.map((r) => `<tr>${columns.map((c) =>
          `<td class="${isNum(c) ? 'num' : ''} ${c.cls || ''}">${fmt(c, r)}</td>`).join('')}</tr>`).join('')
        : `<tr><td class="empty" colspan="${columns.length}">${esc(empty)}</td></tr>`}</tbody></table></div>`;
      const tbody = el.querySelector('tbody');
      const nodes = new Map(rows.map((row, index) => [row, tbody.rows[index]]));
      const headers = el.querySelectorAll('th.sortable');
      headers.forEach(th => {
        th.tabIndex = 0;
        if (th.dataset.k === sortKey) th.setAttribute('aria-sort', dir > 0 ? 'ascending' : 'descending');
        th.onclick = () => {
          const key = th.dataset.k;
          dir = key === sortKey ? -dir : -1;
          sortKey = key;
          if (onSort) { onSort(key, dir); return; }
          const col = columns.find(c => c.key === key);
          const value = col.sortValue || (row => row[key]);
          const sorted = [...rows].sort((a, b) => {
            const av = value(a), bv = value(b);
            return dir * (typeof av === 'number' || typeof bv === 'number'
              ? (Number(av) || 0) - (Number(bv) || 0) : String(av ?? '').localeCompare(String(bv ?? ''), 'vi'));
          });
          sorted.forEach(row => tbody.appendChild(nodes.get(row)));
          headers.forEach(h => h.removeAttribute('aria-sort'));
          th.setAttribute('aria-sort', dir > 0 ? 'ascending' : 'descending');
        };
        th.onkeydown = event => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); th.click(); }
        };
      });
    };
    draw();
  }

  /* ---------------- Khung trang ---------------- */
  function netPillHtml() {
    const q = window.Offline ? Offline.count() : 0;
    if (!Api.online) return `<span class="net-pill offline" title="Không kết nối được máy chủ">Mất mạng${q ? ` · ${q} đơn chờ` : ''}</span>`;
    if (q) return `<span class="net-pill syncing" title="Đang chờ đồng bộ">${q} đơn chờ đồng bộ</span>`;
    return '<span class="net-pill" title="Kết nối ổn định">Trực tuyến</span>';
  }

  function accountDialog(user) {
    const m = modal({ title: 'Tài khoản của tôi',
      body: `<dl class="account-facts"><dt>Nhân viên</dt><dd>${esc(user.full_name)}</dd>
        <dt>Tên đăng nhập</dt><dd>${esc(user.username)}</dd><dt>Vai trò</dt><dd>${esc(ROLE_LABEL[user.role])}</dd></dl>
        <p class="account-scope">${esc(profiles[user.role].description)}</p>
        <form id="account-password"><h3>Đổi mật khẩu</h3>
          <label for="own-current">Mật khẩu hiện tại</label><input id="own-current" type="password" required autocomplete="current-password">
          <label for="own-new">Mật khẩu mới</label><input id="own-new" type="password" required minlength="6" autocomplete="new-password">
          <p data-account-error class="form-error hidden" role="alert"></p>
        </form>`,
      foot: '<button type="submit" form="account-password" class="btn-primary">Cập nhật mật khẩu</button>' });
    m.$('form').onsubmit = async event => {
      event.preventDefault();
      const submit = m.$('[type=submit]');
      const message = m.$('[data-account-error]');
      submit.disabled = true; message.classList.add('hidden');
      try {
        const result = await Api.post('/api/auth/change-password', { old_password: m.$('#own-current').value, new_password: m.$('#own-new').value });
        Api.saveSession(result.token, result.user);
        m.close(); toast('Đã đổi mật khẩu', 'success');
      } catch (error) { message.textContent = error.message; message.classList.remove('hidden'); }
      finally { submit.disabled = false; }
    };
  }

  function init({ title } = {}) {
    const user = Api.user;
    if (!Api.token || !can(user?.role, 'staff')) {
      location.href = `/login.html?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`;
      return null;
    }
    if (!canOpen(user.role, location.pathname)) {
      location.replace(profiles[user.role].home);
      return null;
    }
    const page = document.getElementById('page');
    const app = document.createElement('div');
    app.className = 'app';
    app.innerHTML = `
      <aside class="sidebar" id="sidebar">
        <div class="logo">Coffee <em>Manager</em></div>
        <nav aria-label="Điều hướng chính">${['Tại quầy','Quản lý','Hệ thống'].map(group => {
          const links = NAV.filter(n => n.group === group && can(user.role, n.permission));
          return links.length ? `<div class="nav-group"><p>${group}</p>${links.map(n =>
            `<a href="${n.href}" ${location.pathname === n.href ? 'class="active" aria-current="page"' : ''}>${n.label}</a>`).join('')}</div>` : '';
        }).join('')}</nav>
        <div class="me"><div><b>${esc(user.full_name)}</b></div><div class="small" style="opacity:.75">${ROLE_LABEL[user.role] || user.role}</div>
          <div class="account-actions"><button class="btn-sm" id="btn-account">Tài khoản của tôi</button><button class="btn-sm" id="btn-logout">Đăng xuất</button></div></div>
      </aside>
      <div class="main">
        <header class="topbar">
          <button class="menu-btn btn-sm" id="menu-btn" aria-controls="sidebar" aria-expanded="false" aria-label="Mở menu">Menu</button>
          <h1>${esc(title || document.title)}</h1>
          <time class="work-date">${new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit' })}</time>
          <span id="net-pill">${netPillHtml()}</span>
        </header>
        <div class="offline-banner hidden" id="offline-banner">Mất kết nối tới máy chủ. ${can(user.role, 'sell') ? 'Đơn tiền mặt có thể lưu trên máy để đồng bộ khi có mạng.' : 'Thông tin sẽ được cập nhật khi có mạng.'}</div>
        <main class="content" id="content"></main>
      </div>`;
    document.body.prepend(app);
    app.querySelector('#content').appendChild(page);
    page.classList.remove('hidden');

    const sidebar = app.querySelector('#sidebar');
    const menu = app.querySelector('#menu-btn');
    const compact = window.matchMedia('(max-width:860px)');
    let backdrop;
    function closeMenu() {
      const wasOpen = sidebar.classList.contains('open');
      sidebar.classList.remove('open');
      sidebar.inert = compact.matches;
      menu.setAttribute('aria-expanded', 'false');
      backdrop?.remove();
      backdrop = null;
      if (wasOpen && compact.matches) menu.focus();
    }
    compact.addEventListener('change', closeMenu);
    closeMenu();
    menu.onclick = () => {
      if (backdrop) return closeMenu();
      sidebar.inert = false;
      sidebar.classList.add('open');
      menu.setAttribute('aria-expanded', 'true');
      backdrop = document.createElement('div');
      backdrop.className = 'sidebar-backdrop';
      backdrop.onclick = closeMenu;
      document.body.appendChild(backdrop);
      sidebar.querySelector('a[aria-current], a')?.focus();
    };
    sidebar.onkeydown = e => {
      if (!backdrop) return;
      if (e.key === 'Escape') { e.preventDefault(); closeMenu(); return; }
      if (e.key !== 'Tab') return;
      const first = sidebar.querySelector('a'), last = sidebar.querySelector('#btn-logout');
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    app.querySelector('#btn-account').onclick = () => { closeMenu(); accountDialog(user); };
    app.querySelector('#btn-logout').onclick = async () => {
      closeMenu();
      if (Offline.count() && !(await confirmDialog(`Còn ${Offline.count()} đơn offline chưa đồng bộ. Đăng xuất vẫn giữ lại đơn trên máy này. Tiếp tục?`))) return;
      Api.clearSession(); location.href = '/';
    };

    const refreshNet = () => {
      document.getElementById('net-pill').innerHTML = netPillHtml();
      document.getElementById('offline-banner').classList.toggle('hidden', Api.online);
    };
    Api.onStatus(async (online) => {
      refreshNet();
      if (online && Offline.count() && !Offline.syncing) {
        const r = await Offline.sync();
        if (r && r.synced) toast(`Đã có mạng trở lại — đồng bộ ${r.synced} đơn offline`, 'success', 5000);
        if (r && r.failed) toast(`${r.failed} đơn offline đồng bộ lỗi, xem tại trang Nhật ký & cài đặt`, 'warn', 6000);
        refreshNet();
      }
      if (online) Api.flushErrors();
    });
    refreshNet();
    // kiểm tra kết nối định kỳ; khi có mạng thì đồng bộ đơn offline + gửi log lỗi
    const tick = async () => {
      const ok = await Api.ping();
      if (ok) {
        if (!document.hidden) await verifySession();
        if (Offline.count()) {
          const r = await Offline.sync();
          if (r && r.synced) toast(`Đồng bộ ${r.synced} đơn offline`, 'success');
        }
        Api.flushErrors();
      }
      refreshNet();
    };
    const verifySession = async () => {
      const token = Api.token;
      if (!token) { location.replace('/login.html'); return; }
      try {
        const { user: current } = await Api.get('/api/auth/me');
        if (token !== Api.token) return;
        if (current.role !== user.role || current.id !== user.id || current.full_name !== user.full_name) {
          Api.saveSession(token, current); location.reload();
        }
      } catch { /* Phiên hết hiệu lực được Api xử lý. POS vẫn có thể dùng khi mất mạng. */ }
    };
    window.addEventListener('storage', e => {
      if (e.key === 'csm_token' || e.key === 'csm_user') location.reload();
    });
    window.addEventListener('pageshow', event => { if (event.persisted) verifySession(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) verifySession(); });
    window.addEventListener('online', verifySession);
    tick();
    setInterval(tick, 15000);

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    return user;
  }

  window.UI = { init, searchKey, toast, modal, confirmDialog, showError, table, esc, money, moneyShort, num, pct, dt, delta, today, dateAdd, ROLE_LABEL };
})();
