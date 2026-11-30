/**
 * Phân quyền:
 *  - admin, manager : toàn quyền (báo cáo, kho, sản phẩm, nhân viên)
 *  - cashier        : bán hàng, xem đơn trong ngày, xem kho
 *  - barista        : xem đơn, xem kho, hủy món
 */
const router = require('express').Router();
const { wrap } = require('../middleware/errorHandler');
const { requireAuth, requirePermission } = require('../middleware/auth');
const product = require('../controllers/productController');
const inventory = require('../controllers/inventoryController');
const employee = require('../controllers/employeeController');
const order = require('../controllers/orderController');
const report = require('../controllers/reportController');
const system = require('../controllers/systemController');

const MANAGE = requirePermission('manage');
const CANCELLED = requirePermission('cancelledOrders');
const PURGE = requirePermission('purgeOrders');
const tables = require('../controllers/tableController');
const storefront = require('../controllers/storefrontController');
const preparation = require('../controllers/preparationController');
const SELL = requirePermission('sell');

router.get('/health', wrap(system.health));
router.get('/public/menu', wrap(storefront.menu));

router.use(requireAuth);

// Danh mục & sản phẩm
router.get('/categories', wrap(product.listCategories));
router.post('/categories', MANAGE, wrap(product.createCategory));
router.put('/categories/:id', MANAGE, wrap(product.updateCategory));
router.delete('/categories/:id', MANAGE, wrap(product.deleteCategory));
router.get('/products', wrap(product.listProducts));
router.post('/products', MANAGE, wrap(product.createProduct));
router.put('/products/:id', MANAGE, wrap(product.updateProduct));
router.delete('/products/:id', MANAGE, wrap(product.deleteProduct));

// Kho
router.get('/ingredients', wrap(inventory.list));
router.post('/ingredients', MANAGE, wrap(inventory.create));
router.put('/ingredients/:id', MANAGE, wrap(inventory.update));
router.delete('/ingredients/:id', MANAGE, wrap(inventory.remove));
router.post('/inventory/import', MANAGE, wrap(inventory.importStock));
router.post('/inventory/waste', requirePermission('prepare'), wrap(inventory.waste));
router.post('/inventory/count', MANAGE, wrap(inventory.stockCount));
router.get('/inventory/transactions', MANAGE, wrap(inventory.transactions));
router.get('/inventory/counts', MANAGE, wrap(inventory.counts));

// Nhân viên
router.get('/employees', MANAGE, wrap(employee.list));
router.post('/employees', MANAGE, wrap(employee.create));
router.put('/employees/:id', MANAGE, wrap(employee.update));

router.get('/tables', SELL, wrap(tables.list));
router.post('/tables', MANAGE, wrap(tables.create));
router.delete('/tables/:id', MANAGE, wrap(tables.remove));
router.get('/preparation', wrap(preparation.list));
router.put('/preparation/:id', wrap(preparation.advance));

// Đơn hàng
router.get('/orders', wrap(order.list));
router.get('/orders/cancelled', CANCELLED, wrap(order.cancelled));
router.post('/orders/cancelled/purge', PURGE, wrap(order.purge));
router.post('/orders', SELL, wrap(order.create));
router.post('/orders/sync', SELL, wrap(order.sync));
const checkOrder = wrap(order.checkScope);
router.get('/orders/:id', checkOrder, wrap(order.get));
router.get('/orders/:id/qr', SELL, checkOrder, wrap(order.qr));
router.put('/orders/:id/table', SELL, checkOrder, wrap(order.moveTable));
router.post('/orders/:id/pay', SELL, checkOrder, wrap(order.pay));
router.post('/orders/:id/cancel', SELL, checkOrder, wrap(order.cancel));
router.post('/orders/:id/items/:itemId/cancel', checkOrder, wrap(order.cancelItem));
router.post('/orders/:id/restore', CANCELLED, checkOrder, wrap(order.restore));
router.delete('/orders/:id', PURGE, wrap(order.remove));

// Báo cáo & phân tích
router.get('/reports/:name', MANAGE, wrap(report.report));
router.get('/export/report.xlsx', MANAGE, wrap(report.exportExcel));
router.get('/export/report.pdf', MANAGE, wrap(report.exportPdf));
router.post('/forecast/supply', MANAGE, wrap(report.supply));

// Hệ thống
router.get('/errors', MANAGE, wrap(system.listErrors));
router.post('/errors/client', wrap(system.reportClientError));
router.post('/errors/resolve-all', MANAGE, wrap(system.resolveAll));
router.post('/errors/:id/resolve', MANAGE, wrap(system.resolveError));
router.get('/settings', wrap(system.getSettings));
router.put('/settings', MANAGE, wrap(system.updateSettings));

module.exports = router;
