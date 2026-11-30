// [tên, danh mục, giá, độ phổ biến, công thức, mô tả công khai]
const PRODUCTS = [
  ['Cà phê đen đá', 'Cà phê', 25000, 9, { 'Cà phê Robusta': 20, 'Đường': 10, 'Đá viên': 150, 'Ly nhựa': 1 }, "Robusta đen dùng với đá, có thêm đường."],
  ['Cà phê sữa đá', 'Cà phê', 29000, 14, { 'Cà phê Robusta': 20, 'Sữa đặc': 30, 'Đá viên': 150, 'Ly nhựa': 1 }, "Robusta pha cùng sữa đặc, dùng lạnh với đá."],
  ['Bạc xỉu', 'Cà phê', 32000, 10, { 'Cà phê Robusta': 10, 'Sữa đặc': 25, 'Sữa tươi': 60, 'Đá viên': 150, 'Ly nhựa': 1 }, "Sữa tươi và sữa đặc hòa cùng một phần cà phê Robusta."],
  ['Cà phê muối', 'Cà phê', 35000, 8, { 'Cà phê Robusta': 20, 'Sữa đặc': 20, 'Kem whipping': 30, 'Muối hồng': 1, 'Đá viên': 120, 'Ly nhựa': 1 }, "Cà phê sữa đá với lớp kem và vị mặn nhẹ của muối hồng."],
  ['Cappuccino', 'Cà phê', 45000, 4, { 'Cà phê Arabica': 18, 'Sữa tươi': 150, 'Bột cacao': 1 }, "Arabica kết hợp sữa tươi, phủ bọt sữa và cacao."],
  ['Latte', 'Cà phê', 45000, 4, { 'Cà phê Arabica': 18, 'Sữa tươi': 180 }, "Cà phê Arabica hòa cùng sữa tươi."],
  ['Americano', 'Cà phê', 39000, 1.5, { 'Cà phê Arabica': 18, 'Đá viên': 150, 'Ly nhựa': 1 }, "Cà phê đen Arabica dùng với đá."],
  ['Trà đào cam sả', 'Trà', 45000, 9, { 'Trà đen': 5, 'Syrup đào': 20, 'Đào ngâm': 2, 'Cam': 0.25, 'Sả': 1, 'Đường': 15, 'Đá viên': 180, 'Ly nhựa': 1 }, "Trà đen, đào, cam và sả, dùng lạnh."],
  ['Trà chanh', 'Trà', 25000, 6, { 'Trà đen': 4, 'Chanh': 0.5, 'Đường': 20, 'Đá viên': 180, 'Ly nhựa': 1 }, "Trà đen pha chanh, thêm đường và đá."],
  ['Trà ô long sữa', 'Trà', 39000, 5, { 'Trà ô long': 6, 'Sữa tươi': 80, 'Sữa đặc': 15, 'Đá viên': 150, 'Ly nhựa': 1 }, "Trà ô long cùng sữa tươi, sữa đặc và đá."],
  ['Matcha latte', 'Trà', 45000, 4, { 'Bột matcha': 4, 'Sữa tươi': 150, 'Đường': 10, 'Đá viên': 120, 'Ly nhựa': 1 }, "Matcha pha sữa tươi, dùng lạnh."],
  ['Matcha đá xay', 'Đá xay', 55000, 4, { 'Bột matcha': 6, 'Sữa tươi': 100, 'Bột base đá xay': 25, 'Kem whipping': 30, 'Đá viên': 200, 'Ly nhựa': 1 }, "Matcha và sữa xay cùng đá, thêm kem."],
  ['Socola đá xay', 'Đá xay', 55000, 3, { 'Bột cacao': 20, 'Sữa tươi': 100, 'Bột base đá xay': 25, 'Kem whipping': 30, 'Đá viên': 200, 'Ly nhựa': 1 }, "Cacao và sữa xay cùng đá, thêm kem."],
  ['Caramel đá xay', 'Đá xay', 55000, 2.5, { 'Syrup caramel': 25, 'Cà phê Robusta': 10, 'Sữa tươi': 100, 'Bột base đá xay': 25, 'Kem whipping': 30, 'Đá viên': 200, 'Ly nhựa': 1 }, "Cà phê Robusta xay cùng caramel, sữa và đá."],
  ['Nước cam ép', 'Nước ép', 40000, 2, { 'Cam': 3, 'Đường': 10, 'Đá viên': 100, 'Ly nhựa': 1 }, "Cam ép dùng với đá và đường."],
  ['Chanh tươi', 'Nước ép', 25000, 1, { 'Chanh': 1.5, 'Đường': 25, 'Đá viên': 150, 'Ly nhựa': 1 }, "Nước chanh pha đường, dùng với đá."],
  ['Bánh croissant', 'Bánh', 30000, 3, { 'Bánh croissant': 1 }, "Bánh sừng bò nhiều lớp, dùng theo phần."],
  ['Bánh tiramisu', 'Bánh', 40000, 2, { 'Bánh tiramisu': 1 }, "Một phần bánh tiramisu ăn kèm cà phê hoặc trà."],
  ['Bánh mì que', 'Bánh', 15000, 0.8, { 'Bánh mì que': 1 }, "Bánh mì que nhỏ, dùng theo chiếc."],
];

// Chỉ bổ sung mô tả cho món mẫu cũ khi tên, nhóm và định lượng còn khớp.
function fillOriginalDescriptions(db) {
  const find = db.prepare(`SELECT p.id FROM products p JOIN categories c ON c.id=p.category_id
    WHERE p.name=? AND c.name=? AND p.description=''`);
  const recipe = db.prepare(`SELECT i.name, r.quantity FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id
    WHERE r.product_id=?`);
  const save = db.prepare('UPDATE products SET description=? WHERE id=?');
  for (const [name, category, , , original, description] of PRODUCTS) {
    for (const { id } of find.all(name, category)) {
      const actual = recipe.all(id);
      if (actual.length === Object.keys(original).length && actual.every(r => original[r.name] === r.quantity)) save.run(description, id);
    }
  }
}

module.exports = { PRODUCTS, fillOriginalDescriptions };
