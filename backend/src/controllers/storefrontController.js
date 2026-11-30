const { all } = require('../config/db');
const { getPublicShop } = require('../services/settingsService');

// Chỉ trả về những thông tin một khách có thể đọc trên thực đơn tại quầy.
exports.menu = (_req, res) => {
  const rows = all(`SELECT p.id, p.name, p.description, p.price, c.name AS category,
      NOT EXISTS (
        SELECT 1 FROM recipes r JOIN ingredients i ON i.id = r.ingredient_id
        WHERE r.product_id = p.id AND i.stock < r.quantity
      ) AS available
    FROM products p JOIN categories c ON c.id = p.category_id
    WHERE p.active = 1 ORDER BY c.sort, c.id, p.id`);
  res.set('Cache-Control', 'no-cache').json({
    shop: getPublicShop(),
    items: rows.map(row => ({ ...row, available: Boolean(row.available) })),
  });
};
