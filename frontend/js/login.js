(function () {
  const form = document.getElementById('login-form');
  const errBox = document.getElementById('login-error');
  const btn = document.getElementById('login-btn');
  const params = new URLSearchParams(location.search);


  const showErr = (m) => { errBox.textContent = m; errBox.classList.remove('hidden'); };
  if (params.get('expired')) showErr('Phiên đăng nhập không còn hiệu lực. Vui lòng đăng nhập lại.');

  const next = params.get('next');
  function destination(role) {
    const home = CoffeeAccess.profiles[role]?.home || '/';
    if (!next?.startsWith('/')) return home;
    try {
      const target = new URL(next, location.origin);
      if (target.origin === location.origin && CoffeeAccess.canOpen(role, target.pathname)) return target.pathname + target.search + target.hash;
    } catch { /* Liên kết cũ hoặc không hợp lệ. */ }
    return home;
  }
  if (Api.token && Api.user && !params.get('expired')) location.replace(destination(Api.user.role));
  const roles = [...form.querySelectorAll('[data-u]')];
  function markRole() {
    const selected = roles.find(button => button.dataset.u === form.username.value);
    const hint = document.getElementById('role-hint');
    hint.textContent = selected ? CoffeeAccess.profiles[selected.dataset.role].description : '';
    hint.hidden = !selected;
    roles.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.u === form.username.value)));
  }
  roles.forEach(button => {
    button.onclick = () => {
      form.username.value = button.dataset.u;
      form.password.value = button.dataset.p;
      errBox.classList.add('hidden');
      markRole();
      btn.focus();
    };
  });
  form.username.addEventListener('input', markRole);
  const toggle = document.getElementById('show-password');
  toggle.onclick = () => {
    const show = form.password.type === 'password';
    form.password.type = show ? 'text' : 'password';
    toggle.textContent = show ? 'Ẩn' : 'Hiện';
    toggle.setAttribute('aria-pressed', String(show));
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.classList.add('hidden');
    const username = form.username.value.trim();
    const password = form.password.value;
    if (!username || !password) return showErr('Vui lòng nhập tên đăng nhập và mật khẩu');
    btn.disabled = true;
    btn.textContent = 'Đang đăng nhập...';
    try {
      const { token, user } = await Api.post('/api/auth/login', { username, password });
      Api.saveSession(token, user);
      location.href = destination(user.role);
    } catch (err) {
      showErr(err.network ? 'Không kết nối được máy chủ. Kiểm tra mạng / máy chủ rồi thử lại.' : err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Đăng nhập';
    }
  });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
