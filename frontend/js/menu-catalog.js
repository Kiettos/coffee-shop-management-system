/* Ảnh dùng chung cho thực đơn tại quầy, trang khách và bộ nhớ offline. */
(() => {
  const photos = new Set(['ca-phe-den-da', 'ca-phe-sua-da', 'bac-xiu', 'ca-phe-muoi', 'cappuccino', 'latte', 'americano', 'tra-dao-cam-sa', 'tra-chanh', 'tra-o-long-sua', 'matcha-latte', 'matcha-da-xay', 'socola-da-xay', 'caramel-da-xay', 'nuoc-cam-ep', 'chanh-tuoi', 'banh-croissant', 'banh-tiramisu', 'banh-mi-que']);
  const searchKey = text => String(text ?? '').trim().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');
  function photoFor(name) {
    const slug = searchKey(name).replace(/ +/g, '-');
    return photos.has(slug) ? '/img/menu/' + slug + '.webp' : null;
  }
  globalThis.MenuCatalog = {
    searchKey, photoFor, images: [...photos].map(slug => '/img/menu/' + slug + '.webp'),
  };
})();
