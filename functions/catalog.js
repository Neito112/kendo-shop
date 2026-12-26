// KENDOMART SSR catalog — route /catalog (Pages Functions).
// Không đụng catalog.html tĩnh: URL /catalog.html vẫn do file tĩnh phục vụ.
// Query: cat (id hoặc slug danh mục), q, brand, price (lo-hi), stock=1, sort.
import {
  esc, loadShop, cardHtml, pageShell, htmlResponse, catalogUrl,
  organizationLd, breadcrumbLd, priceRange, totalStock,
  categoryDescendants, countInCategory, shopErrorResponse,
  catAttrs, catTitleAttrs, catDisplayName, catTilesHtml,
} from './_lib/ssr.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const origin = url.origin;
  if (!env.DB) return shopErrorResponse(origin, 'catalog');
  let categories, products;
  try {
    ({ categories, products } = await loadShop(env));
  } catch {
    return shopErrorResponse(origin, 'catalog');
  }
  const catParam = url.searchParams.get('cat') || 'all';
  const category = categories.find((c) => c.id === catParam || c.slug === catParam);
  /* Danh mục không tồn tại: rỗng + thông báo (khớp hydrate), tuyệt
     đối không rơi về "tất cả" và không đưa param thô vào title. */
  const unknownCat = catParam !== 'all' && !category;
  const cat = category ? category.id : (unknownCat ? '__unknown__' : 'all');
  const catIds = category ? categoryDescendants(categories, category.id) : null;
  const q = (url.searchParams.get('q') || '').trim();
  const brand = url.searchParams.get('brand') || '';
  const price = url.searchParams.get('price') || '';
  const inStock = url.searchParams.get('stock') === '1';
  const sort = url.searchParams.get('sort') || 'featured';

  let list = products.filter((p) => {
    if (unknownCat) return false;
    if (catIds && !catIds.has(p.category)) return false;
    if (brand && p.brand !== brand) return false;
    if (inStock && totalStock(p) <= 0) return false;
    if (price) {
      const [lo, hi] = price.split('-');
      const eff = priceRange(p).min;
      if (eff < Number(lo || 0) || (hi && eff > Number(hi))) return false;
    }
    if (q && (p.name + ' ' + (p.sku || '') + ' ' + (p.brand || ''))
      .toLowerCase().indexOf(q.toLowerCase()) < 0) return false;
    return true;
  });
  if (sort === 'priceAsc') list = [...list].sort((a, b) => priceRange(a).min - priceRange(b).min);
  if (sort === 'priceDesc') list = [...list].sort((a, b) => priceRange(b).min - priceRange(a).min);
  if (sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  if (sort === 'new') list = [...list].sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || '')) ||
    String(b.id).localeCompare(String(a.id)));

  /* Tiêu đề catalog hai ngôn ngữ: SSR ghi VI (mặc định/crawler,
     ngôn ngữ khách chọn nằm ở localStorage) kèm data-heading-vi/
     data-heading-en trên H1 để assets/app.js đổi H1 + tab title
     tại chỗ khi khách chọn EN, không chờ hydrate. Nhãn EN danh
     mục lấy từ CAT_NAME_EN đồng bộ ở _lib/ssr.js (bản sao bảng
     phía client), danh mục admin tự tạo/đổi tên giữ tên gốc. */
  const headingVi = unknownCat ? 'Danh mục không tồn tại'
    : category ? category.name : 'Tất cả sản phẩm';
  const headingEn = unknownCat ? 'Category not found'
    : category ? catDisplayName(category, 'en') : 'All products';
  const title = headingVi + ' — KENDOMART';
  const description = unknownCat
    ? 'Danh mục không tồn tại tại KENDOMART.'
    : category
    ? 'Danh mục ' + category.name + ' tại KENDOMART: giá, size và tồn kho cập nhật từ shop.'
    : 'Catalog KENDOMART: lọc bogu, đồng phục, shinai, bokken và phụ kiện kendo theo danh mục, thương hiệu, khoảng giá và tình trạng hàng.';
  const canonical = catalogUrl(origin, unknownCat ? 'all' : cat);
  const itemList = {
    '@context': 'https://schema.org', '@type': 'ItemList',
    name: headingVi,
    numberOfItems: list.length,
    itemListElement: list.map((p, i) => ({
      '@type': 'ListItem', position: i + 1, name: p.name,
      url: origin + '/product?slug=' + encodeURIComponent(p.slug),
    })),
  };
  const filterCats = '<a href="/catalog"' + (cat === 'all' ? ' class="on" aria-current="true"' : '') +
    '><span class="filter-name">Tất cả</span><span class="n">' +
    products.length + '</span></a>' +
    categories.map((c) => {
      const n = countInCategory(products, categories, c.id);
      return '<a href="/catalog?cat=' + encodeURIComponent(c.id) + '"' +
        (cat === c.id ? ' class="on" aria-current="true"' : '') + catTitleAttrs(c) +
        '><span class="filter-name"' + catAttrs(c) + '>' + esc(c.name) +
        '</span><span class="n">' + n + '</span></a>';
    }).join('');
  const hasBrands = products.some((p) => p.brand);
  const newArrivals = [...products].sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || '')) ||
    String(b.id).localeCompare(String(a.id))).slice(0, 8);
  const bestSellers = products.filter((p) => Number(p.sold_qty) > 0)
    .sort((a, b) => Number(b.sold_qty) - Number(a.sold_qty) ||
      String(a.name).localeCompare(String(b.name), 'vi')).slice(0, 8);
  const mainHtml =
    '<main class="wrap page" id="main" tabindex="-1">' +
    '<p class="crumbs"><a href="/index.html">Trang chủ</a> / ' +
    '<span id="catalogCrumb"' + (!unknownCat && category ? ' data-no-i18n' + catAttrs(category) : '') + '>' + esc(unknownCat ? 'Catalog' : category ? category.name : 'Catalog') + '</span></p>' +
    '<h1 id="catalogTitle" data-heading-vi="' + esc(headingVi) +
    '" data-heading-en="' + esc(headingEn) + '"' +
    (!unknownCat && category ? ' data-no-i18n' + catAttrs(category) : '') +
    '>' + esc(headingVi) + '</h1>' +
    '  <section class="section sec-cats sec-cats--catalog reveal">\n    <h2>Danh mục</h2>\n    <p class="lead">Bấm vào từng loại để xem sản phẩm, giá và size.</p>\n    <div class="cat-grid" id="catGrid">' + catTilesHtml(categories, products) + '</div>\n  </section>\n' +
    '<div class="catalog-layout"><div class="filter-scrim" id="filterScrim"></div>' +
    '<aside class="filters" id="filters" aria-label="Bộ lọc sản phẩm">' +
    '<button class="btn small filter-close" id="filterClose" type="button" aria-label="Đóng bộ lọc">Đóng bộ lọc</button>' +
    '<div class="filter-group"><h3>Danh mục</h3><div id="filterCats">' +
    filterCats + '</div></div>' +
    '<div class="filter-group' + (hasBrands ? '' : ' hidden') +
    '" id="filterBrandGroup"><h3>Thương hiệu</h3>' +
    '<div id="filterBrands"></div></div>' +
    '<div class="filter-group"><h3>Khoảng giá</h3><div id="filterPrices">' +
    [['', 'Mọi mức giá'], ['0-500000', 'Dưới 500.000₫'],
     ['500000-1500000', '500.000₫ – 1.500.000₫'],
     ['1500000-4000000', '1.500.000₫ – 4.000.000₫'],
     ['4000000-', 'Trên 4.000.000₫']]
      .map(([v, label]) => '<a href="/catalog' + (v ? '?price=' + v : '') + '"' +
        (price === v ? ' class="on" aria-current="true"' : '') + '>' + label + '</a>')
      .join('') + '</div></div>' +
    '<div class="filter-group"><h3>Tình trạng</h3><label class="check">' +
    '<input type="checkbox" id="filterStock"' + (inStock ? ' checked' : '') +
    '> Chỉ hiện hàng còn</label></div></aside>' +
    '<section><div class="toolbar">' +
    '<button class="btn filter-toggle" id="filterToggle" type="button" aria-controls="filters" aria-expanded="false">Bộ lọc</button>' +
    '<span class="total" id="catalogTotal"><b>' + list.length + '</b> <span>sản phẩm</span>' +
    (category ? ' · <span data-no-i18n' + catAttrs(category) + '>' + esc(category.name) + '</span>' : '') +
    (q ? ' cho “' + esc(q) + '”' : '') + '</span>' +
    '<label class="u-m0"><span class="sort-label">Sắp xếp</span> <select id="sort" aria-label="Sắp xếp">' +
    [['featured', 'Nổi bật'], ['new', 'Mới nhất'], ['priceAsc', 'Giá thấp đến cao'],
     ['priceDesc', 'Giá cao đến thấp'], ['name', 'Tên A-Z']]
      .map(([v, label]) => '<option value="' + v + '"' +
        (sort === v ? ' selected' : '') + '>' + label + '</option>').join('') +
    '</select></label></div>' +
    '<div class="grid" id="grid">' +
    list.map((p) => cardHtml(origin, categories, p)).join('') + '</div>' +
    '<div id="empty" class="empty-catalog' + (list.length ? ' hidden' : '') + '">' +
    (list.length ? '' : (unknownCat
      ? '<b>Danh mục không tồn tại</b>Danh mục bạn tìm không có trong catalog. <a href="/catalog">Xem tất cả sản phẩm</a>.'
      : category && countInCategory(products, categories, category.id) === 0
      ? '<div class="empty-main"><b><span>Chưa có sản phẩm</span> ' +
        '<span data-no-i18n' + catAttrs(category) + '>' + esc(category.name) + '</span></b>' +
        '<p>Xem tất cả sản phẩm hoặc đọc hướng dẫn chọn size.</p></div>' +
        '<nav class="empty-links" aria-label="Hướng dẫn chọn size">' +
        '<a href="/catalog">Xem tất cả sản phẩm</a>' +
        '<a href="/guide.html">Hướng dẫn chọn size</a></nav>'
      : products.length
      ? '<b>Không có sản phẩm phù hợp</b>Thử bỏ bớt bộ lọc hoặc đổi từ khóa tìm kiếm.'
      : '<div class="empty-main"><b>Chưa có sản phẩm</b>' +
        '<p>Sản phẩm sẽ hiện tại đây khi shop nhập hàng.</p></div>' +
        '<nav class="empty-links" aria-label="Hướng dẫn chọn size">' +
        '<a href="/guide.html">Hướng dẫn chọn size</a>' +
        '<a href="/track.html">Tra đơn hàng</a></nav>')) +
    '</div></section></div>' +
    '<section class="section sec-featured reveal' + (bestSellers.length ? '' : ' hidden') + '" id="featuredSection">' +
    '<h2>Mua nhiều</h2>' +
    '<div class="grid grid--featured" id="featuredGrid">' +
    bestSellers.map((p) => cardHtml(origin, categories, p)).join('') + '</div></section>' +
    '<section class="section sec-new reveal' + (newArrivals.length ? '' : ' hidden') + '" id="newSection">' +
    '<h2>Mới về</h2>' +
    '<div class="grid grid--featured" id="newGrid">' +
    newArrivals.map((p) => cardHtml(origin, categories, p)).join('') + '</div></section>' +
    '<section class="section sec-recent reveal hidden" id="recentSection">' +
    '<h2>Xem gần đây</h2>' +
    '<div class="grid" id="recentGrid"></div></section>' +
    '<section class="section sec-guide reveal">' +
    '<div class="guide-layout"><div class="guide-head">' +
    '<h2>Hướng dẫn</h2>' +
    '<p class="lead">Đo size bogu, shinai và đồng phục trước khi đặt.</p></div>' +
    '<div class="guide-strip">' +
    '<a href="/guide.html#bogu"><b>Đo bogu</b><span>Cách đo men, kote, do và tare theo cơ thể.</span></a>' +
    '<a href="/guide.html#shinai"><b>Bảng size shinai</b><span>Size 28–39 theo tuổi, chiều dài và cân nặng tối thiểu.</span></a>' +
    '<a href="/guide.html#uniform"><b>Size đồng phục</b><span>Kendogi chọn theo chiều cao; hakama đo từ eo xuống mắt cá chân.</span></a>' +
    '</div></div></section>' +
    '<div class="trust"><div class="row">' +
    '<div><b>Giao hàng toàn quốc</b><span>Phí giao hiển thị rõ trước khi đặt</span></div>' +
    '<div><b>Thanh toán linh hoạt</b><span>COD hoặc chuyển khoản ngân hàng</span></div>' +
    '<div><b>Tra đơn không cần tài khoản</b><span>Chỉ cần mã đơn và số điện thoại</span></div>' +
    '<div><b>Tư vấn chọn size</b><span>Theo chiều cao và cấp độ tập luyện</span></div>' +
    '</div></div></main>';
  return htmlResponse(pageShell({
    origin, page: 'catalog', title, description, canonical, noindex: unknownCat,
    ogType: 'website', categories, mainHtml,
    activeCat: unknownCat ? '' : cat,
    jsonLdBlocks: [organizationLd(origin), itemList, breadcrumbLd([
      { name: 'Trang chủ', url: origin + '/index.html' },
      { name: unknownCat ? 'Catalog' : category ? category.name : 'Catalog', url: canonical },
    ])],
  }));
}
