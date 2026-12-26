// KENDOMART SSR catalog — route /catalog (trang mua sắm riêng):
// tile danh mục, Mua nhiều, Mới về, Xem gần đây, Chọn size.
// Danh sách sản phẩm + bộ lọc ở route riêng /products
// (functions/products.js); link cũ /catalog?cat=/q=/price=...
// chuyển hướng 301 sang /products giữ nguyên query.
import {
  esc, loadShop, cardHtml, pageShell, htmlResponse,
  organizationLd, breadcrumbLd, shopErrorResponse, catTilesHtml,
} from './_lib/ssr.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const origin = url.origin;
  if (['cat', 'q', 'brand', 'price', 'stock', 'sort', 'page']
      .some((k) => url.searchParams.has(k))) {
    return Response.redirect(origin + '/products' + url.search, 301);
  }
  if (!env.DB) return shopErrorResponse(origin, 'catalog');
  let categories, products;
  try {
    ({ categories, products } = await loadShop(env));
  } catch {
    return shopErrorResponse(origin, 'catalog');
  }
  const newArrivals = [...products].sort((a, b) =>
    String(b.created_at || '').localeCompare(String(a.created_at || '')) ||
    String(b.id).localeCompare(String(a.id))).slice(0, 8);
  const bestSellers = products.filter((p) => Number(p.sold_qty) > 0)
    .sort((a, b) => Number(b.sold_qty) - Number(a.sold_qty) ||
      String(a.name).localeCompare(String(b.name), 'vi')).slice(0, 8);
  const mainHtml =
    '<main class="wrap page" id="main" tabindex="-1">' +
    '<h1>Mua sắm</h1>' +
    '<section class="section sec-cats sec-cats--catalog reveal">' +
    '<h2>Danh mục</h2><div class="cat-grid" id="catGrid">' +
    catTilesHtml(categories, products) + '</div></section>' +
    '<section class="section sec-featured reveal' + (bestSellers.length ? '' : ' hidden') + '" id="featuredSection">' +
    '<h2>Mua nhiều</h2><div class="grid grid--featured" id="featuredGrid">' +
    bestSellers.map((p) => cardHtml(origin, categories, p)).join('') + '</div></section>' +
    '<section class="section sec-new reveal' + (newArrivals.length ? '' : ' hidden') + '" id="newSection">' +
    '<h2>Mới về</h2><div class="grid grid--featured" id="newGrid">' +
    newArrivals.map((p) => cardHtml(origin, categories, p)).join('') + '</div></section>' +
    '<section class="section sec-recent reveal hidden" id="recentSection">' +
    '<h2>Xem gần đây</h2><div class="grid" id="recentGrid"></div></section>' +
    '<section class="section sec-guide reveal"><div class="guide-layout">' +
    '<div class="guide-head"><h2>Chọn size</h2></div><div class="guide-strip">' +
    '<a href="/guide.html#bogu"><b>Đo bogu</b><span>Men, kote, do, tare.</span></a>' +
    '<a href="/guide.html#shinai"><b>Size shinai</b><span>28–39 theo tuổi.</span></a>' +
    '<a href="/guide.html#uniform"><b>Size đồng phục</b><span>Kendogi, hakama.</span></a>' +
    '</div></div></section>' +
    '<div class="trust"><div class="row">' +
    '<div><b>Giao hàng toàn quốc</b><span>Phí giao rõ trước khi đặt</span></div>' +
    '<div><b>Thanh toán</b><span>COD hoặc chuyển khoản</span></div>' +
    '</div></div></main>';
  return htmlResponse(pageShell({
    origin, page: 'catalog', title: 'Catalog — KENDOMART',
    description: 'Catalog KENDOMART: bogu, đồng phục, shinai, bokken, túi và phụ kiện kendo.',
    canonical: origin + '/catalog', ogType: 'website', categories, mainHtml,
    jsonLdBlocks: [organizationLd(origin), breadcrumbLd([
      { name: 'Trang chủ', url: origin + '/index.html' },
      { name: 'Catalog', url: origin + '/catalog' },
    ])],
  }));
}
