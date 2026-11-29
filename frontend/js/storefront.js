(() => {
  // Các liên kết đăng nhập đã chia sẻ trước khi có trang khách.
  const params = new URLSearchParams(location.search);
  if (params.has('expired') || params.has('next')) {
    location.replace('/login.html' + location.search);
    return;
  }

  const $ = id => document.getElementById(id);
  const PAGE_SIZE = 8;
  const SAVED_KEY = 'coffee_public_saved_v1';
  const formatPrice = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
  const saved = new Set();
  try {
    const ids = JSON.parse(localStorage.getItem(SAVED_KEY));
    if (Array.isArray(ids)) ids.filter(Number.isSafeInteger).forEach(id => saved.add(id));
  } catch { /* Khách vẫn có thể xem và chọn món khi bộ nhớ trình duyệt bị chặn. */ }

  const dish = $('dish-dialog');
  let selectedId = null, returnFocus = null;
  function staffEntry() {
    const entry = $('staff-entry');
    entry.textContent = 'Đăng nhập nhân viên';
    entry.href = '/login.html';
    try {
      const token = localStorage.getItem('csm_token');
      const role = JSON.parse(localStorage.getItem('csm_user'))?.role;
      if (!token || !CoffeeAccess.can(role, 'staff')) return;
      const exp = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp;
      if (exp * 1000 <= Date.now()) return;
      entry.textContent = CoffeeAccess.profiles[role].entry;
      entry.href = CoffeeAccess.profiles[role].home;
    } catch { /* Lối đăng nhập công khai luôn sẵn sàng. */ }
  }

  let items = [], category = '', limit = PAGE_SIZE, savedOnly = false, cached = false, loaded = false, loadFailed = false;
  const search = $('menu-search'), grid = $('items'), template = $('menu-card');
  const picks = ['Cà phê sữa đá', 'Trà đào cam sả', 'Matcha latte', 'Bánh croissant'];
  const priority = name => {
    const index = picks.indexOf(name);
    return index < 0 ? picks.length : index;
  };

  function card(item) {
    const node = template.content.firstElementChild.cloneNode(true);
    const src = MenuCatalog.photoFor(item.name);
    const img = node.querySelector('img');
    if (src) img.src = src;
    else {
      img.remove();
      const placeholder = node.querySelector('.no-photo');
      placeholder.textContent = item.category;
      placeholder.hidden = false;
    }
    node.querySelector('.stock-state').hidden = item.available;
    const open = node.querySelector('.dish-open');
    open.textContent = item.name; open.dataset.open = item.id;
    open.setAttribute('aria-haspopup', 'dialog');
    node.querySelector('.price').textContent = formatPrice.format(item.price);
    node.querySelector('.category-name').textContent = item.category;
    const save = node.querySelector('.save');
    save.dataset.id = item.id;
    save.textContent = saved.has(item.id) ? 'Đã lưu' : 'Lưu món';
    save.setAttribute('aria-label', 'Lưu món ' + item.name);
    save.setAttribute('aria-pressed', String(saved.has(item.id)));
    return node;
  }

  function render() {
    if (!loaded) return;
    const q = MenuCatalog.searchKey(search.value);
    const matches = items.filter(item => (!category || item.category === category) &&
      (!savedOnly || saved.has(item.id)) && (!$('only-available').checked || item.available) && (!q || MenuCatalog.searchKey(item.name).includes(q)));
    const visible = matches.slice(0, limit);
    grid.replaceChildren(...visible.map(card));
    $('saved-count').textContent = items.filter(item => saved.has(item.id)).length;
    $('saved-toggle').setAttribute('aria-pressed', String(savedOnly));
    $('result-count').textContent = matches.length + ' món';
    for (const btn of $('categories').children) btn.setAttribute('aria-pressed', String(btn.dataset.category === category));
    const message = [];
    if (loadFailed) message.push('Chưa cập nhật được thực đơn. Giá đang hiển thị là của lần xem trước.');
    else if (cached) message.push('Bạn đang xem thực đơn đã lưu khi mất mạng. Giá và tình trạng món có thể đã thay đổi.');
    if (!matches.length) {
      if (!items.length) message.push('Quán đang cập nhật thực đơn.');
      else if (savedOnly && !items.some(item => saved.has(item.id))) message.push('Bạn chưa lưu món nào trên thiết bị này.');
      else message.push('Không tìm thấy món phù hợp.');
    }
    $('menu-status').textContent = message.join(' ');
    $('menu-status').hidden = !message.length;
    $('clear-filters').hidden = Boolean(matches.length) || !(savedOnly || category || q || $('only-available').checked);
    $('more').hidden = matches.length <= limit;
    $('more').textContent = 'Xem thêm ' + Math.min(PAGE_SIZE, matches.length - visible.length) + ' món';
  }

  function showMenu(data) {
    const groups = [...new Set(data.items.map(item => item.category))];
    items = [...data.items].sort((a,b) => Number(b.available) - Number(a.available) || priority(a.name) - priority(b.name));
    document.title = data.shop.name + ' · Thực đơn và cửa hàng';
    document.querySelectorAll('[data-shop-name]').forEach(el => { el.textContent = data.shop.name; });
    $('address').textContent = data.shop.address || 'Quán chưa cập nhật địa chỉ.';
    $('address-label').textContent = data.shop.exampleAddress ? 'Địa chỉ mẫu' : 'Địa chỉ';
    $('copy-address').hidden = !data.shop.address || data.shop.exampleAddress || !navigator.clipboard?.writeText;
    $('visit-hours').hidden = !data.shop.hours;
    $('opening-hours').textContent = data.shop.hours || '';
    const map = $('map-link');
    map.hidden = !data.shop.address || data.shop.exampleAddress;
    if (map.hidden) map.removeAttribute('href');
    else map.href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(data.shop.address);
    $('copy-status').textContent = '';
    const featured = items.find(p => p.name === 'Cà phê sữa đá' && p.available);
    $('cover-title').querySelector('span').textContent = featured ? 'Cà phê' : 'Thực đơn';
    $('cover-title').querySelector('em').textContent = featured ? 'sữa đá' : 'của quán';
    $('feature-price').textContent = featured ? formatPrice.format(featured.price) : '';
    $('feature-price').hidden = !featured;
    $('feature-details').hidden = !featured;
    $('feature-details').dataset.open = featured?.id || '';

    // Dùng thứ tự danh mục của quán, độc lập với thứ tự món giới thiệu.
    if (!groups.includes(category)) category = '';
    $('categories').replaceChildren(...['', ...groups].map(group => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.textContent = group || 'Tất cả'; btn.dataset.category = group;
      return btn;
    }));
    loaded = true;
    render();
    if (dish.open) {
      const item = items.find(p => p.id === selectedId);
      if (item) fillDish(item); else dish.close();
    }
  }

  let loading = false;
  async function load() {
    if (loading) return;
    loading = true;
    $('retry').hidden = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch('/api/public/menu', { signal: controller.signal, cache: 'no-cache' });
      if (!response.ok) throw Error();
      const data = await response.json();
      loadFailed = false;
      cached = response.headers.get('X-Offline') === 'cache';
      showMenu(data);
    } catch {
      loadFailed = true;
      if (loaded) render();
      else $('menu-status').textContent = 'Chưa tải được thực đơn. Kiểm tra kết nối rồi thử lại.';
      $('menu-status').hidden = false;
      $('retry').hidden = false;
      if (!loaded) $('address').textContent = 'Chưa tải được thông tin cửa hàng.';
    } finally { clearTimeout(timer); loading = false; }
  }

  $('categories').onclick = event => {
    const btn = event.target.closest('[data-category]');
    if (!btn) return;
    category = btn.dataset.category; limit = PAGE_SIZE; render();
  };
  search.oninput = () => { limit = PAGE_SIZE; render(); };
  $('only-available').onchange = () => { limit = PAGE_SIZE; render(); };
  $('saved-toggle').onclick = () => { savedOnly = !savedOnly; limit = PAGE_SIZE; render(); };
  $('clear-filters').onclick = () => {
    savedOnly = false; category = ''; search.value = ''; $('only-available').checked = false; limit = PAGE_SIZE; render(); search.focus();
  };
  $('more').onclick = () => {
    const previous = grid.children.length;
    limit += PAGE_SIZE; render();
    grid.children[previous]?.querySelector('.save').focus({ preventScroll: true });
  };
  function toggleSaved(id) {
    if (saved.has(id)) saved.delete(id); else saved.add(id);
    try { localStorage.setItem(SAVED_KEY, JSON.stringify([...saved])); } catch { /* Lưu trong lần xem này. */ }
    render();
  }
  function fillDish(item) {
    $('dish-name').textContent = item.name;
    $('dish-category').textContent = item.category;
    $('dish-price').textContent = formatPrice.format(item.price);
    $('dish-status').textContent = cached || loadFailed ? 'Theo thực đơn đã lưu' : item.available ? 'Còn phục vụ' : 'Tạm hết';
    $('dish-description').textContent = item.description || '';
    $('dish-description').hidden = !item.description;
    const photo = MenuCatalog.photoFor(item.name);
    $('dish-photo').hidden = !photo;
    if (photo) $('dish-photo').src = photo; else $('dish-photo').removeAttribute('src');
    $('dish-no-photo').textContent = item.category; $('dish-no-photo').hidden = Boolean(photo);
    $('dish-save').textContent = saved.has(item.id) ? 'Đã lưu' : 'Lưu món';
    $('dish-save').setAttribute('aria-pressed', String(saved.has(item.id)));
    $('dish-group').textContent = 'Xem nhóm ' + item.category.toLocaleLowerCase('vi');
  }
  function openDish(button) {
    const item = items.find(p => p.id === Number(button.dataset.open));
    if (!item) return;
    selectedId = item.id; returnFocus = button;
    fillDish(item); dish.showModal();
  }
  $('feature-details').onclick = event => openDish(event.currentTarget);
  $('dish-close').onclick = () => dish.close();
  dish.addEventListener('click', event => {
    if (event.target !== dish) return;
    const r = dish.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dish.close();
  });
  dish.addEventListener('close', () => {
    const target = returnFocus?.isConnected ? returnFocus : grid.querySelector('[data-open="' + selectedId + '"]') || $('saved-toggle');
    target.focus({ preventScroll: true });
    selectedId = null; returnFocus = null;
  });
  $('dish-save').onclick = () => {
    const item = items.find(p => p.id === selectedId);
    if (item) { toggleSaved(item.id); fillDish(item); }
  };
  $('dish-group').onclick = () => {
    const item = items.find(p => p.id === selectedId);
    if (!item) return;
    category = item.category; savedOnly = false; search.value = ''; $('only-available').checked = false; limit = PAGE_SIZE;
    render();
    returnFocus = [...$('categories').children].find(btn => btn.dataset.category === category);
    dish.close(); $('thuc-don').scrollIntoView();
  };
  grid.onclick = event => {
    const open = event.target.closest('[data-open]');
    if (open) return openDish(open);
    const btn = event.target.closest('button[data-id]');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    toggleSaved(id);
    (grid.querySelector('[data-id="' + id + '"]') || $('saved-toggle')).focus({ preventScroll: true });
  };
  $('copy-address').onclick = async () => {
    try { await navigator.clipboard.writeText($('address').textContent); $('copy-status').textContent = 'Đã sao chép địa chỉ.'; }
    catch { $('copy-status').textContent = 'Hãy chọn địa chỉ để sao chép.'; }
  };
  staffEntry();
  window.addEventListener('pageshow', staffEntry);
  window.addEventListener('storage', event => {
    if (event.key === 'csm_user' || event.key === 'csm_token') staffEntry();
    if (event.key === SAVED_KEY) {
      try {
        const ids = JSON.parse(event.newValue || '[]');
        if (!Array.isArray(ids)) return;
        saved.clear(); ids.filter(Number.isSafeInteger).forEach(id => saved.add(id));
        render();
        const item = items.find(p => p.id === selectedId);
        if (dish.open && item) fillDish(item);
      } catch { /* Lần xem hiện tại vẫn dùng danh sách đã đọc. */ }
    }
  });
  $('retry').onclick = load;
  window.addEventListener('online', load);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  load();
})();
