const jwt = require('jsonwebtoken');
const { createHmac } = require('node:crypto');
const { HttpError } = require('./errorHandler');

const { get } = require('../config/db');
const { can } = require('../../../shared/access');

const secret = () => process.env.JWT_SECRET || 'dev-secret-change-me';

// Xác thực giá thực đơn đã lưu trên máy khi đồng bộ hóa đơn.
function menuPriceStamp(id, price) {
  return createHmac('sha256', secret()).update(`menu-price:${id}:${price}`).digest('hex');
}

function signToken(emp) {
  const { session_version } = get('SELECT session_version FROM employees WHERE id=?', emp.id);
  return jwt.sign({ id: emp.id, v: session_version }, secret(), { expiresIn: '12h' });
}

/** Bắt buộc đăng nhập. Token gửi qua header Authorization: Bearer <token> hoặc ?token= (khi tải file). */
function requireAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : req.query.token;
  if (!token) return next(new HttpError(401, 'Chưa đăng nhập'));
  let claims;
  try { claims = jwt.verify(token, secret()); }
  catch { return next(new HttpError(401, 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại')); }
  const employee = get('SELECT id, role, full_name, active, session_version FROM employees WHERE id=?', claims.id);
  // Phiên từ bản cũ tương ứng với phiên bản 1 của tài khoản.
  if (!employee?.active || employee.session_version !== (claims.v ?? 1) || !can(employee.role, 'staff')) {
    return next(new HttpError(401, 'Tài khoản hoặc quyền đã thay đổi. Vui lòng đăng nhập lại.'));
  }
  req.user = { id: employee.id, role: employee.role, name: employee.full_name };
  next();
}

function requirePermission(permission) {
  return (req, _res, next) => can(req.user?.role, permission)
    ? next() : next(new HttpError(403, 'Vai trò hiện tại không có quyền thực hiện thao tác này'));
}

module.exports = { menuPriceStamp, signToken, requireAuth, requirePermission };
