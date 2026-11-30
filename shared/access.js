/* Chính sách dùng chung cho API, điều hướng và các nút thao tác. */
(() => {
  const profiles = {
    admin: { label: 'Quản trị', home: '/dashboard.html', entry: 'Vào quản trị', description: 'Quản trị tài khoản, cấu hình hệ thống và toàn bộ hoạt động của quán.' },
    manager: { label: 'Quản lý', home: '/dashboard.html', entry: 'Vào quản lý', description: 'Quản lý thực đơn, kho, nhân viên tại quầy và báo cáo kinh doanh.' },
    cashier: { label: 'Thu ngân', home: '/order.html', entry: 'Vào quầy bán hàng', description: 'Mở bàn, ghi đơn, thu tiền và giao món cho khách.' },
    barista: { label: 'Pha chế', home: '/preparation.html', entry: 'Vào quầy pha chế', description: 'Nhận phiếu, pha món, hủy món chờ và ghi nhận nguyên liệu hỏng.' },
  };
  const managers = ['admin', 'manager'];
  const operations = {
    staff: Object.keys(profiles),
    manage: managers,
    configureSystem: ['admin'],
    sell: [...managers, 'cashier'],
    prepare: [...managers, 'barista'],
    // Đơn đã hủy: quản lý & quản trị xem và khôi phục; chỉ quản trị xóa vĩnh viễn.
    cancelledOrders: managers,
    purgeOrders: ['admin'],
  };
  const pages = [
    { href: '/order.html', label: 'Bán hàng', group: 'Tại quầy', permission: 'sell' },
    { href: '/tables.html', label: 'Bàn phục vụ', group: 'Tại quầy', permission: 'sell' },
    { href: '/preparation.html', label: 'Quầy pha chế', group: 'Tại quầy', permission: 'staff' },
    { href: '/orders.html', label: 'Đơn hàng', group: 'Tại quầy', permission: 'staff' },
    { href: '/dashboard.html', label: 'Báo cáo', group: 'Quản lý', permission: 'manage' },
    { href: '/inventory.html', label: 'Kho nguyên liệu', group: 'Quản lý', permission: 'staff' },
    { href: '/products.html', label: 'Sản phẩm & công thức', group: 'Quản lý', permission: 'manage' },
    { href: '/employees.html', label: 'Nhân viên', group: 'Quản lý', permission: 'manage' },
    { href: '/forecast.html', label: 'Dự báo nguồn cung', group: 'Quản lý', permission: 'manage' },
    { href: '/system.html', label: 'Nhật ký & cài đặt', group: 'Hệ thống', permission: 'manage' },
  ];
  function can(role, permission) { return operations[permission]?.includes(role) === true; }
  function canOpen(role, path) {
    const href = path.endsWith('.html') ? path : path + '.html';
    const page = pages.find(p => p.href === href);
    return Boolean(page && can(role, page.permission));
  }
  function canManageAccount(actor, target) {
    return Object.hasOwn(profiles, target) && (actor === 'admin' || (actor === 'manager' && ['cashier','barista'].includes(target)));
  }
  const policy = { profiles, pages, can, canOpen, canManageAccount };
  if (typeof module !== 'undefined' && module.exports) module.exports = policy;
  else globalThis.CoffeeAccess = policy;
})();
