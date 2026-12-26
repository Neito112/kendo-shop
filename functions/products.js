// KENDOMART SSR danh sách sản phẩm — route /products (tách khỏi
// trang mua sắm /catalog): bộ lọc, sắp xếp, lưới, đếm, phân trang.
// Query: cat (id hoặc slug), q, brand, price (lo-hi), stock=1, sort, page.
import {
  esc, loadShop, cardHtml, pageShell, htmlResponse, productsUrl,
  organizationLd, breadcrumbLd, priceRange, totalStock,
  categoryDescendants, countInCategory, shopErrorResponse,
  catAttrs, catTitleAttrs, catDisplayName} from './_lib/ssr.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const origin = url.origin;
  if (!env.DB) return shopErrorResponse(origin, 'products');
  let categories, products;
  try {
    ({ categories, products } = await loadShop(env));
  } catch {
    return shopErrorResponse(origin, 'products');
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
    ? 'Danh mục ' + category.name + ' tại KENDOMART.'
    : 'Danh sách sản phẩm KENDOMART: lọc theo danh mục, thương hiệu, giá và tình trạng hàng.';
  const canonical = productsUrl(origin, unknownCat ? 'all' : cat);
  const itemList = {
    '@context': 'https://schema.org', '@type': 'ItemList',
    name: headingVi,
    numberOfItems: list.length,
    itemListElement: list.map((p, i) => ({
      '@type': 'ListItem', position: i + 1, name: p.name,
      url: origin + '/product?slug=' + encodeURIComponent(p.slug),
    })),
  };
  const PER_PAGE = 24;
  const pageCount = Math.max(1, Math.ceil(list.length / PER_PAGE));
  const pageNo = Math.min(pageCount,
    Math.max(1, parseInt(url.searchParams.get('page'), 10) || 1));
  const pageList = list.slice((pageNo - 1) * PER_PAGE, pageNo * PER_PAGE);
  const pageHref = (n) => {
    const sp = new URLSearchParams(url.search);
    if (n > 1) sp.set('page', n); else sp.delete('page');
    const qs = sp.toString();
    return '/products' + (qs ? '?' + qs : '');
  };
  let pager = '';
  if (pageCount > 1) {
    if (pageNo > 1) pager += '<a href="' + esc(pageHref(pageNo - 1)) + '">Trang trước</a>';
    for (let i = 1; i <= pageCount; i++) {
      pager += i === pageNo ? '<span aria-current="page">' + i + '</span>'
        : '<a href="' + esc(pageHref(i)) + '">' + i + '</a>';
    }
    if (pageNo < pageCount) pager += '<a href="' + esc(pageHref(pageNo + 1)) + '">Trang sau</a>';
  }
  /* Href lọc SSR dựng từ query hiện tại như pageHref: giữ chéo
     cat/q/brand/price/stock/sort, chỉ thay khóa đang đổi và
     reset page (xóa param) để không rơi trang rỗng sau khi lọc. */
  const filterHref = (patch) => {
    const sp = new URLSearchParams();
    for (const k of ['cat', 'q', 'brand', 'price', 'stock', 'sort']) {
      const v = url.searchParams.get(k);
      if (v) sp.set(k, v);
    }
    for (const [k, v] of Object.entries(patch)) {
      if (v) sp.set(k, v); else sp.delete(k);
    }
    const qs = sp.toString();
    return '/products' + (qs ? '?' + qs : '');
  };
  const filterCats = '<a href="' + esc(filterHref({ cat: '' })) + '"' + (cat === 'all' ? ' class="on" aria-current="true"' : '') +
    '><span class="filter-name">Tất cả</span><span class="n">' +
    products.length + '</span></a>' +
    categories.map((c) => {
      const n = countInCategory(products, categories, c.id);
      return '<a href="' + esc(filterHref({ cat: c.id })) + '"' +
        (cat === c.id ? ' class="on" aria-current="true"' : '') + catTitleAttrs(c) +
        '><span class="filter-name"' + catAttrs(c) + '>' + esc(c.name) +
        '</span><span class="n">' + n + '</span></a>';
    }).join('');
  const hasBrands = products.some((p) => p.brand);
  const mainHtml =
    '<main class="wrap page" id="main" tabindex="-1">' +
    '<p class="crumbs"><a href="/catalog">Catalog</a> / ' +
    '<span id="catalogCrumb"' + (!unknownCat && category ? ' data-no-i18n' + catAttrs(category) : '') + '>' + esc(unknownCat ? 'Danh mục không tồn tại' : category ? category.name : 'Tất cả sản phẩm') + '</span></p>' +
    '<h1 id="catalogTitle" data-heading-vi="' + esc(headingVi) +
    '" data-heading-en="' + esc(headingEn) + '"' +
    (!unknownCat && category ? ' data-no-i18n' + catAttrs(category) : '') +
    '>' + esc(headingVi) + '</h1>' +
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
      .map(([v, label]) => '<a href="' + esc(filterHref({ price: v })) + '"' +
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
    pageList.map((p) => cardHtml(origin, categories, p)).join('') + '</div>' +
    '<div id="empty" class="empty-catalog' + (list.length ? ' hidden' : '') + '">' +
    (list.length ? '' : (unknownCat
      ? '<b>Danh mục không tồn tại</b>Danh mục bạn tìm không có trong catalog. <a href="/products">Xem tất cả sản phẩm</a>.'
      : category && countInCategory(products, categories, category.id) === 0
      ? '<div class="empty-main"><b><span>Chưa có sản phẩm</span> ' +
        '<span data-no-i18n' + catAttrs(category) + '>' + esc(category.name) + '</span></b>' +
        '<p>Xem catalog để chọn trang bị theo nhu cầu tập luyện.</p></div>' +
        '<nav class="empty-links" aria-label="Xem catalog">' +
        '<a href="/catalog">Xem catalog</a></nav>'
      : products.length
      ? '<b>Không có sản phẩm phù hợp</b>Thử bỏ bớt bộ lọc hoặc đổi từ khóa tìm kiếm.'
      : '<div class="empty-main"><b>Chưa có sản phẩm nào</b>' +
        '<p>Sản phẩm sẽ hiện tại đây khi shop nhập hàng.</p></div>' +
        '<nav class="empty-links" aria-label="Xem catalog">' +
        '<a href="/catalog">Xem catalog</a></nav>')) +
    '</div><nav class="pagination" id="pagination" aria-label="Phân trang">' + pager + '</nav></section></div></main>';
  return htmlResponse(pageShell({
    origin, page: 'products', title, description, canonical, noindex: unknownCat,
    ogType: 'website', categories, mainHtml,
    activeCat: unknownCat ? '' : cat,
    jsonLdBlocks: [organizationLd(origin), itemList, breadcrumbLd([
      { name: 'Trang chủ', url: origin + '/index.html' },
      { name: 'Catalog', url: origin + '/catalog' },
      { name: unknownCat ? 'Danh mục không tồn tại' : category ? category.name : 'Tất cả sản phẩm', url: canonical },
    ])],
  }));
}
