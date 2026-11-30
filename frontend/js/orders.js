(function () {
  const user = UI.init({ title: 'Đơn hàng', roles: ['admin', 'manager', 'cashier', 'barista'] });
  if (!user) return;
  const { esc, money, num, table, toast, modal, showError, confirmDialog } = UI;
  const $ = (s) => document.querySelector(s);
  const isManager = ['admin', 'manager'].includes(user.role);
  const isAdmin = user.role === 'admin';

  const ST = {
    pending: '<span class="badge warning">⏳ Chờ thanh toán</span>',
    paid: '<span class="badge good">✔ Đã thanh toán</span>',
    cancelled: '<span class="badge neutral">✖ Đã hủy</span>',
  };
  const PM = { cash: '💵 Tiền mặt', qr: '📱 QR' };

  // Phân quyền hiển thị nút Xóa tất cả trong thùng rác
  if (!isAdmin && $('#trash-admin-actions')) {
    $('#trash-admin-actions').classList.add('hidden');
  }

  // Khởi tạo ngày mặc định
  if (isManager) {
    $('#from').value = UI.dateAdd(UI.today(), -30);
    $('#to').value = UI.today();
    $('#from-cancel').value = UI.dateAdd(UI.today(), -30);
    $('#to-cancel').value = UI.today();
  } else {
    $('#from').value = UI.today();
    $('#to').value = UI.today();
    $('#from').disabled = true;
    $('#to').disabled = true;
    $('#from-cancel').value = UI.today();
    $('#to-cancel').value = UI.today();
    $('#from-cancel').disabled = true;
    $('#to-cancel').disabled = true;
  }

  /* ---------------- Tabs Switcher ---------------- */
  let currentTab = 'active';
  document.querySelectorAll('#order-tabs button').forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll('#order-tabs button').forEach((x) => x.classList.toggle('active', x === b));
      currentTab = b.dataset.tab;
      $('#pane-active').classList.toggle('hidden', currentTab !== 'active');
      $('#pane-cancelled').classList.toggle('hidden', currentTab !== 'cancelled');
      if (currentTab === 'cancelled') loadCancelled();
      else loadActive();
    };
  });

  /* ---------------- TAB 1: ĐƠN HÀNG ĐANG HOẠT ĐỘNG ---------------- */
  let activeOrders = [];
  async function loadActive() {
    const p = new URLSearchParams({ limit: 500 });
    if ($('#q').value.trim()) p.set('q', $('#q').value.trim());
    if ($('#status').value) p.set('status', $('#status').value);
    if ($('#from').value) p.set('from', $('#from').value);
    if ($('#to').value) p.set('to', $('#to').value);

    let list = [];
    try {
      list = await Api.get(`/api/orders?${p}`);
    } catch (e) { showError(e); return; }

    // Nếu không chọn lọc trạng thái cụ thể thì loại bỏ các đơn đã hủy ở tab này
    activeOrders = $('#status').value ? list : list.filter((o) => o.status !== 'cancelled');
    const paid = activeOrders.filter((o) => o.status === 'paid');
    const pending = activeOrders.filter((o) => o.status === 'pending');

    $('#o-kpis').innerHTML = `
      <div class="kpi"><div class="label">Đơn hoạt động</div><div class="value">${num(activeOrders.length)}</div></div>
      <div class="kpi"><div class="label">Doanh thu (đã TT)</div><div class="value">${money(paid.reduce((s, o) => s + o.total, 0))}</div></div>
      <div class="kpi"><div class="label">Chờ thanh toán</div><div class="value">${num(pending.length)}</div></div>
      <div class="kpi"><div class="label">Đã thanh toán</div><div class="value">${num(paid.length)}</div></div>`;

    table($('#t-orders'), [
      { key: 'code', label: 'Mã đơn', render: (o) => `<b>${esc(o.code)}</b>${o.offline ? ' <span class="badge info" title="Tạo khi mất mạng">📡 offline</span>' : ''}` },
      { key: 'created_at', label: 'Thời gian', render: (o) => UI.dt(o.created_at) },
      { key: 'table_no', label: 'Bàn' },
      { key: 'summary', label: 'Món', render: (o) => `<span class="small">${esc(o.summary || '')}</span>`, sort: false },
      { key: 'total', label: 'Tổng', type: 'money' },
      { key: 'payment_method', label: 'Thanh toán', render: (o) => PM[o.payment_method] || '—' },
      { key: 'status', label: 'Trạng thái', render: (o) => ST[o.status] },
      { key: 'employee_name', label: 'Thu ngân' },
      { key: 'id', label: '', sort: false, cls: 'actions', render: (o) => `
        <button class="btn-sm" data-view="${o.id}">Chi tiết</button>
        ${isManager && o.status !== 'cancelled' ? ` <button class="btn-sm btn-danger" data-delete-order="${o.id}" title="Xóa đơn (chuyển vào mục Đơn đã hủy)">🗑 Xóa đơn</button>` : ''}
      ` },
    ], activeOrders, { empty: 'Không có đơn hàng nào đang hoạt động' });

    document.querySelectorAll('#t-orders [data-view]').forEach((b) => { b.onclick = () => view(Number(b.dataset.view)); });
    document.querySelectorAll('#t-orders [data-delete-order]').forEach((b) => {
      b.onclick = () => {
        const o = activeOrders.find((x) => x.id === Number(b.dataset.deleteOrder));
        if (!o) return;
        cancelDialog(`Xóa đơn ${o.code}`, async (reason, restock) => {
          await Api.post(`/api/orders/${o.id}/cancel`, { reason, restock });
          toast(`Đã xóa đơn ${o.code} (chuyển vào Đơn đã hủy)`, 'success');
          loadActive();
          updateCancelledCount();
        }, o.status === 'paid');
      };
    });

    updateCancelledCount();
  }

  /* Cập nhật số lượng huy trên badge */
  async function updateCancelledCount() {
    try {
      const p = new URLSearchParams({ status: 'cancelled', limit: 500 });
      if ($('#from-cancel').value) p.set('from', $('#from-cancel').value);
      if ($('#to-cancel').value) p.set('to', $('#to-cancel').value);
      const list = await Api.get(`/api/orders?${p}`);
      $('#cancelled-badge').textContent = list.length;
    } catch {}
  }

  /* ---------------- TAB 2: ĐƠN ĐÃ HỦY (PHÂN LOẠI THEO NGÀY) ---------------- */
  let cancelledOrders = [];
  async function loadCancelled() {
    const p = new URLSearchParams({ status: 'cancelled', limit: 500 });
    if ($('#q-cancel').value.trim()) p.set('q', $('#q-cancel').value.trim());
    if ($('#from-cancel').value) p.set('from', $('#from-cancel').value);
    if ($('#to-cancel').value) p.set('to', $('#to-cancel').value);

    try {
      cancelledOrders = await Api.get(`/api/orders?${p}`);
    } catch (e) { showError(e); return; }

    $('#cancelled-badge').textContent = cancelledOrders.length;
    renderCancelledByDate(cancelledOrders);
  }

  /** Phân loại và hiển thị các đơn đã hủy theo ngày */
  function renderCancelledByDate(list) {
    const el = $('#t-cancelled-orders');
    if (!list.length) {
      el.innerHTML = '<div class="card" style="padding:32px;text-align:center;color:var(--text-2)"><p style="font-size:16px;margin:0 0 6px">🗑️ Thùng rác trống</p><p class="small muted" style="margin:0">Không có đơn hàng đã hủy nào trong khoảng thời gian này.</p></div>';
      return;
    }

    // Gom nhóm đơn hàng theo ngày (YYYY-MM-DD)
    const groups = new Map();
    for (const o of list) {
      const day = (o.created_at || '').slice(0, 10);
      if (!groups.has(day)) groups.set(day, []);
      groups.get(day).push(o);
    }

    let html = '';
    for (const [day, dayOrders] of groups.entries()) {
      const isToday = day === UI.today();
      const isYesterday = day === UI.dateAdd(UI.today(), -1);
      const dayLabel = isToday ? 'Hôm nay' : isYesterday ? 'Hôm qua' : `Ngày ${day.split('-').reverse().join('/')}`;
      const totalAmount = dayOrders.reduce((s, o) => s + (o.total || 0), 0);

      html += `
        <div class="card" style="margin-bottom:18px;overflow:hidden">
          <div style="background:var(--bg-2, #f5f0eb);padding:10px 16px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
            <div>
              <b style="font-size:15px;color:var(--brand-dark)">📅 ${dayLabel} (${day})</b>
              <span class="badge neutral" style="margin-left:8px">${dayOrders.length} đơn</span>
            </div>
            <div class="small">Tổng tiền các đơn: <b style="color:var(--brand)">${money(totalAmount)}</b></div>
          </div>
          <div class="table-wrap"><table>
            <thead><tr>
              <th>Mã đơn</th>
              <th>Giờ tạo</th>
              <th>Lý do hủy</th>
              <th>Món</th>
              <th class="num">Tổng tiền</th>
              <th>Thu ngân</th>
              <th class="actions" style="text-align:right">Thao tác</th>
            </tr></thead>
            <tbody>
              ${dayOrders.map((o) => `
                <tr>
                  <td><b>${esc(o.code)}</b></td>
                  <td class="small muted">${(o.created_at || '').slice(11, 16)}</td>
                  <td><span class="badge neutral">✖ ${esc(o.cancel_reason || 'Không rõ lý do')}</span></td>
                  <td class="small">${esc(o.summary || '')}</td>
                  <td class="num">${money(o.total)}</td>
                  <td>${esc(o.employee_name || '—')}</td>
                  <td class="actions" style="text-align:right">
                    <button class="btn-sm" data-view="${o.id}">Chi tiết</button>
                    ${isManager ? `<button class="btn-sm btn-primary" data-restore="${o.id}" title="Khôi phục lại đơn hàng">↩ Khôi phục</button>` : ''}
                    ${isAdmin ? `<button class="btn-sm btn-danger" data-perm-del="${o.id}" title="Xóa vĩnh viễn khỏi CSDL">🗑 Xóa vĩnh viễn</button>` : ''}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table></div>
        </div>`;
    }

    el.innerHTML = html;

    // Gắn sự kiện cho các nút trong bảng Đơn đã hủy
    el.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => view(Number(b.dataset.view)); });
    el.querySelectorAll('[data-restore]').forEach((b) => {
      b.onclick = () => {
        const o = list.find((x) => x.id === Number(b.dataset.restore));
        if (!o) return;
        restoreDialog(o);
      };
    });
    el.querySelectorAll('[data-perm-del]').forEach((b) => {
      b.onclick = () => {
        const o = list.find((x) => x.id === Number(b.dataset.permDel));
        if (!o) return;
        permanentDeleteDialog(o);
      };
    });
  }

  /* Khôi phục đơn hàng */
  async function restoreDialog(o) {
    const ok = await confirmDialog(
      `Bạn có chắc chắn muốn KHÔI PHỤC đơn hàng ${o.code}?\n\nĐơn sẽ được đưa lại về danh sách hoạt động và trừ lại nguyên liệu kho theo công thức.`,
      { title: 'Khôi phục đơn hàng', ok: 'Khôi phục ngay' }
    );
    if (!ok) return;

    try {
      await Api.post(`/api/orders/${o.id}/restore`);
      toast(`Đã khôi phục thành công đơn ${o.code}!`, 'success');
      loadCancelled();
      loadActive();
    } catch (e) {
      showError(e);
    }
  }

  /* Xóa vĩnh viễn 1 đơn hàng (Chỉ Admin) */
  async function permanentDeleteDialog(o) {
    const ok = await confirmDialog(
      `CẢNH BÁO NGUY HIỂM: Bạn có chắc chắn muốn XÓA VĨNH VIỄN đơn hàng ${o.code}?\n\nThao tác này sẽ xóa sạch dữ liệu khỏi cơ sở dữ liệu và KHÔNG THỂ HOÀN TÁC!`,
      { title: 'Xóa vĩnh viễn đơn hàng', ok: 'Xác nhận xóa vĩnh viễn', danger: true }
    );
    if (!ok) return;

    try {
      await Api.del(`/api/orders/${o.id}/permanent`);
      toast(`Đã xóa vĩnh viễn đơn ${o.code}`, 'success');
      loadCancelled();
    } catch (e) {
      showError(e);
    }
  }

  /* Xóa vĩnh viễn tất cả đơn đã hủy (Chỉ Admin) */
  $('#btn-empty-trash').onclick = async () => {
    if (!cancelledOrders.length) {
      return toast('Hiện không có đơn đã hủy nào để xóa', 'warn');
    }
    const ok = await confirmDialog(
      `CẢNH BÁO TOÀN DIỆN: Bạn có chắc chắn muốn XÓA VĨNH VIỄN TẤT CẢ các đơn hàng đã hủy trong hệ thống?\n\nThao tác này sẽ xóa sạch dữ liệu vĩnh viễn và KHÔNG THỂ HOÀN TÁC!`,
      { title: 'Xóa tất cả đơn đã hủy', ok: 'Xóa sạch tất cả', danger: true }
    );
    if (!ok) return;

    try {
      const res = await Api.del('/api/orders/cancelled/all');
      toast(`Đã xóa sạch vĩnh viễn ${res.deleted || ''} đơn đã hủy`, 'success');
      loadCancelled();
    } catch (e) {
      showError(e);
    }
  };

  /* ---------------- XEM CHI TIẾT ĐƠN HÀNG ---------------- */
  async function view(id) {
    let o;
    try { o = await Api.get(`/api/orders/${id}`); } catch (e) { return showError(e); }

    const isCancelled = o.status === 'cancelled';
    const m = modal({
      title: `Đơn ${o.code}`, wide: true,
      body: `<div class="row" style="margin-bottom:10px">
          <div>${ST[o.status]}</div><div class="muted">${UI.dt(o.created_at)}</div>
          <div>Thu ngân: <b>${esc(o.employee_name)}</b></div>${o.table_no ? `<div>Bàn: <b>${esc(o.table_no)}</b></div>` : ''}
        </div>
        ${o.cancel_reason ? `<p class="badge neutral" style="display:block;margin-bottom:10px">Lý do hủy / xóa: ${esc(o.cancel_reason)}</p>` : ''}
        <div class="table-wrap"><table><thead><tr><th>Món</th><th class="num">SL</th><th class="num">Đơn giá</th><th class="num">Thành tiền</th><th class="num">Giá vốn</th><th>Trạng thái</th><th></th></tr></thead><tbody>
        ${o.items.map((i) => `<tr><td>${esc(i.product_name)}${i.note ? `<div class="small muted">${esc(i.note)}</div>` : ''}</td>
          <td class="num">${i.quantity}</td><td class="num">${money(i.unit_price)}</td><td class="num">${money(i.unit_price * i.quantity)}</td>
          <td class="num muted">${money(i.unit_cost * i.quantity)}</td>
          <td>${i.status === 'ok' ? '<span class="badge good">✔</span>' : `<span class="badge neutral">✖ ${esc(i.cancel_reason || 'Hủy')}</span>`}</td>
          <td class="actions">${!isCancelled && o.status === 'pending' && i.status === 'ok' ? `<button class="btn-sm btn-danger" data-item="${i.id}">Hủy món</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="cart-total" style="max-width:320px;margin-left:auto">
          <div class="line"><span>Tạm tính</span><span class="num">${money(o.subtotal)}</span></div>
          <div class="line"><span>Giảm giá</span><span class="num">${money(o.discount)}</span></div>
          <div class="line"><b>Tổng</b><b class="num">${money(o.total)}</b></div>
          ${isManager ? `<div class="line muted"><span>Giá vốn / Lợi nhuận</span><span class="num">${money(o.cost_total)} / ${money(o.total - o.cost_total)}</span></div>` : ''}
        </div>
        ${o.payments.length ? `<h3 style="margin-top:12px">Lịch sử thanh toán</h3><ul class="small">${o.payments.map((p) =>
          `<li>${UI.dt(p.created_at)} · ${PM[p.method]} · ${money(p.amount)} · ${p.status === 'success' ? '<span class="badge good">✔ Thành công</span>' : `<span class="badge critical">✖ Thất bại</span> ${esc(p.message || '')}`}</li>`).join('')}</ul>` : ''}`,
      foot: `
        ${!isCancelled && isManager ? '<button class="btn-danger" data-a="cancel">🗑 Xóa đơn (vào Đơn đã hủy)</button>' : ''}
        ${isCancelled && isManager ? '<button class="btn-primary" data-a="restore">↩ Khôi phục đơn này</button>' : ''}
        ${isCancelled && isAdmin ? '<button class="btn-danger" data-a="perm-del">🗑 Xóa vĩnh viễn</button>' : ''}
        ${!isCancelled && o.status === 'pending' ? '<a class="btn btn-primary" href="/order.html">Thanh toán tại POS</a>' : ''}
        <button data-a="close">Đóng</button>`,
    });

    m.$('[data-a=close]').onclick = m.close;

    // Hủy món lẻ trong đơn
    m.$$('[data-item]').forEach((b) => {
      b.onclick = () => cancelDialog('Hủy món', async (reason, restock) => {
        await Api.post(`/api/orders/${o.id}/items/${b.dataset.item}/cancel`, { reason, restock });
        toast('Đã hủy món', 'success'); m.close(); view(o.id); loadActive();
      });
    });

    // Xóa/hủy đơn từ popup chi tiết
    const btnCancel = m.$('[data-a=cancel]');
    if (btnCancel) {
      btnCancel.onclick = () => cancelDialog(`Xóa đơn ${o.code}`, async (reason, restock) => {
        await Api.post(`/api/orders/${o.id}/cancel`, { reason, restock });
        toast(`Đã xóa đơn ${o.code} (chuyển vào Đơn đã hủy)`, 'success');
        m.close();
        loadActive();
        updateCancelledCount();
      }, o.status === 'paid');
    }

    // Khôi phục đơn từ popup chi tiết
    const btnRestore = m.$('[data-a=restore]');
    if (btnRestore) {
      btnRestore.onclick = async () => {
        m.close();
        restoreDialog(o);
      };
    }

    // Xóa vĩnh viễn từ popup chi tiết
    const btnPerm = m.$('[data-a=perm-del]');
    if (btnPerm) {
      btnPerm.onclick = async () => {
        m.close();
        permanentDeleteDialog(o);
      };
    }
  }

  /* ---------------- HỘP THOẠI XÓA / HỦY ĐƠN ---------------- */
  function cancelDialog(title, action, isPaid = false) {
    const m = modal({
      title,
      body: `
        <div style="background:#fef3c7;color:#92400e;padding:10px 14px;border-radius:6px;font-size:13px;margin-bottom:12px;border-left:4px solid #f59e0b">
          💡 <b>Lưu ý:</b> Đơn hàng sẽ được chuyển vào mục <b>"Đơn đã hủy"</b>. Quản lý có thể xem lại hoặc <b>Khôi phục</b> bất kỳ lúc nào.
          ${isPaid ? '<br><b style="color:#b91c1c;margin-top:4px;display:inline-block">⚠️ Đơn này đã thanh toán: hệ thống sẽ ghi nhận hoàn tiền cho khách.</b>' : ''}
        </div>
        <div class="field"><label for="reason">Lý do xóa / hủy</label>
        <select id="reason"><option>Khách đổi ý</option><option>Khách đợi lâu</option><option>Pha sai món</option><option>Nhập nhầm đơn</option><option>Hết nguyên liệu</option><option value="">Khác...</option></select></div>
        <div class="field hidden" id="other-wrap"><input id="other" placeholder="Nhập lý do khác..."></div>
        <label style="font-weight:400;display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" id="restock" checked style="width:auto;min-height:auto">
          Hoàn nguyên liệu về kho (bỏ chọn nếu món đã pha xong — tính vào hao hụt)</label>`,
      foot: `<button data-a="no">Đóng</button><button class="btn-danger" data-a="ok">Xác nhận chuyển vào Đơn đã hủy</button>`,
    });

    m.$('#reason').onchange = () => {
      m.$('#other-wrap').classList.toggle('hidden', m.$('#reason').value !== '');
      if (m.$('#reason').value === 'Pha sai món') m.$('#restock').checked = false;
    };
    m.$('[data-a=no]').onclick = m.close;
    m.$('[data-a=ok]').onclick = async () => {
      const reason = m.$('#reason').value || m.$('#other').value.trim();
      if (!reason) return toast('Vui lòng nhập lý do', 'warn');
      try {
        await action(reason, m.$('#restock').checked);
        m.close();
      } catch (e) {
        showError(e);
      }
    };
  }

  /* ---------------- SỰ KIỆN TÌM KIẾM & BỘ LỌC ---------------- */
  let tActive;
  $('#q').oninput = () => { clearTimeout(tActive); tActive = setTimeout(loadActive, 300); };
  ['#status', '#from', '#to'].forEach((s) => { $(s).onchange = loadActive; });
  $('#btn-reload').onclick = loadActive;

  let tCancel;
  $('#q-cancel').oninput = () => { clearTimeout(tCancel); tCancel = setTimeout(loadCancelled, 300); };
  ['#from-cancel', '#to-cancel'].forEach((s) => { $(s).onchange = loadCancelled; });
  $('#btn-reload-cancel').onclick = loadCancelled;

  // Tải dữ liệu ban đầu
  loadActive();
})();