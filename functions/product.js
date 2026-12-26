// KENDOMART SSR chi tiết sản phẩm — route /product (Pages Functions).
// Không đụng product.html tĩnh: URL /product.html?id= vẫn do file tĩnh phục vụ.
// Query: slug (ưu tiên) hoặc id. Không tồn tại/ngừng bán -> 404 + noindex.
import {
  esc, fmt, loadShop, cardHtml, pageShell, htmlResponse, safeImageUrl,
  organizationLd, breadcrumbLd, activeVariants, priceRange, totalStock,
  catName, catAttrsById, shopErrorResponse, flashHtml, variantEffectivePrice,
} from './_lib/ssr.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const origin = url.origin;
  const slug = (url.searchParams.get('slug') || '').trim();
  const id = (url.searchParams.get('id') || '').trim();
  if (!env.DB) return shopErrorResponse(origin, 'product');
  let categories, products;
  try {
    ({ categories, products } = await loadShop(env));
  } catch {
    return shopErrorResponse(origin, 'product');
  }
  const p = (slug && products.find((x) => x.slug === slug)) ||
    (id && products.find((x) => x.id === id)) || null;
  if (!p) return notFound(origin, categories);

  /* Đánh giá đã duyệt (giai đoạn 4). Chưa áp migration4 (thiếu
     bảng reviews) thì coi như chưa có đánh giá, trang vẫn phục vụ
     bình thường; aggregateRating chỉ gắn khi có review thật. */
  let reviewAgg = { count: 0, average: 0 };
  let approvedReviews = [];
  try {
    const agg = await env.DB.prepare(
      `SELECT COUNT(*) AS n, COALESCE(AVG(rating),0) AS avg_rating
       FROM reviews WHERE product_id=? AND status='approved'`)
      .bind(p.id).first();
    const count = Number((agg && agg.n) || 0);
    reviewAgg = { count,
      average: count ? Math.round(Number(agg.avg_rating) * 10) / 10 : 0 };
    if (count) {
      const rows = await env.DB.prepare(
        `SELECT r.rating,r.title,r.body,r.created_at,
           COALESCE(NULLIF(u.name,''),'Khách hàng') AS author_name
         FROM reviews r LEFT JOIN users u ON u.email=r.user_id
         WHERE r.product_id=? AND r.status='approved'
         ORDER BY r.created_at DESC, r.id DESC LIMIT 20`)
        .bind(p.id).all();
      approvedReviews = rows.results;
    }
  } catch { /* chưa migration4: không hiện đánh giá */ }

  const vs = activeVariants(p);
  const range = priceRange(p);
  const stock = totalStock(p);
  const canonical = origin + '/product?slug=' + encodeURIComponent(p.slug);
  const description = (p.description || '').trim() ||
    (p.name + ' tại KENDOMART, giá ' + fmt(range.min) + ', ' +
     (stock > 0 ? 'còn ' + stock + ' sản phẩm.' : 'đang hết hàng.'));
  const img = safeImageUrl(p.image_url);
  const offers = vs.length > 1
    ? { '@type': 'AggregateOffer', priceCurrency: 'VND',
        lowPrice: range.min, highPrice: range.max, offerCount: vs.length,
        availability: stock > 0 ? 'https://schema.org/InStock'
                                : 'https://schema.org/OutOfStock' }
    : { '@type': 'Offer', priceCurrency: 'VND', price: range.min,
        sku: vs.length ? vs[0].sku : (p.sku || ''),
        availability: stock > 0 ? 'https://schema.org/InStock'
                                : 'https://schema.org/OutOfStock',
        url: canonical };
  const productLd = {
    '@context': 'https://schema.org', '@type': 'Product',
    name: p.name,
    sku: p.sku || (vs.length ? vs[0].sku : ''),
    brand: p.brand ? { '@type': 'Brand', name: p.brand } : undefined,
    category: catName(categories, p.category),
    description,
    image: img ? [new URL(img, origin + '/').href] : undefined,
    offers,
    /* Chỉ khi có review thật đã duyệt; không bịa điểm đánh giá. */
    aggregateRating: reviewAgg.count > 0 ? {
      '@type': 'AggregateRating',
      ratingValue: reviewAgg.average,
      reviewCount: reviewAgg.count,
      bestRating: 5, worstRating: 1,
    } : undefined,
  };
  const first = vs.find((v) => v.stock > 0) || vs[0] || null;
  const priceHtml = range.min < range.max
    ? 'Từ ' + fmt(range.min)
    : (first && first.flash_price > 0
      ? '<s>' + fmt(first.price) + '</s>' + fmt(first.flash_price)
      : (first && first.compare_at > first.price
        ? '<s>' + fmt(first.compare_at) + '</s>' + fmt(first.price)
        : fmt(range.min)));
  const variantRows = vs.map((v) =>
    '<tr><td>' + esc(v.sku) + '</td><td>' + esc(v.size || 'Mặc định') +
    '</td><td>' + (v.flash_price > 0
      ? '<s>' + fmt(v.price) + '</s> ' + fmt(v.flash_price)
      : fmt(v.price)) + '</td><td>' +
    (v.stock > 0 ? 'Còn ' + v.stock : 'Hết hàng') + '</td></tr>').join('');
  const related = products.filter((x) => x.category === p.category && x.id !== p.id)
    .slice(0, 4);
  const mainHtml =
    '<main class="wrap page" id="main" tabindex="-1">' +
    '<p class="crumbs" id="productCrumb"><a href="/index.html">Trang chủ</a> / ' +
    '<a data-no-i18n' + catAttrsById(categories, p.category) +
    ' href="/products?cat=' + encodeURIComponent(p.category || '') + '">' +
    esc(catName(categories, p.category)) + '</a> / ' + esc(p.name) + '</p>' +
    '<div id="productDetail">' +
    '<div class="product-layout"><div class="product-photo">' +
    (img ? '<img src="' + esc(img) + '" alt="' + esc(p.name) + '" fetchpriority="high" decoding="async">'
         : '<span>Chưa có ảnh sản phẩm</span>') + '</div>' +
    '<div class="product-info"><span class="cat u-muted meta-line"><span data-no-i18n' +
    catAttrsById(categories, p.category) + '>' +
    esc(catName(categories, p.category)) + '</span>' +
    (p.brand ? '<span>' + esc(p.brand) + '</span>' : '') +
    '<span>Mã <span id="pdSku">' + esc(first ? first.sku : (p.sku || '')) + '</span></span></span>' +
    '<h1 data-no-i18n>' + esc(p.name) + '</h1>' +
    '<div class="price" id="pdPrice">' + priceHtml + '</div>' +
    flashHtml(first) +
    '<span class="stock' + (stock <= 0 ? ' out' : '') + '" id="pdStock">' +
    (stock <= 0 ? 'Hết hàng' : 'Còn ' + stock + ' sản phẩm') + '</span>' +
    (p.description ? '<p data-no-i18n>' + esc(p.description) + '</p>' : '') +
    (vs.length ? '<h2>Size và tồn kho</h2><div class="table-scroll">' +
      '<table class="spec-table"><tr><th>SKU</th><th>Size</th><th>Giá</th><th>Tồn</th></tr>' +
      variantRows + '</table></div>' : '') +
    '<p class="u-muted u-fs14">Thanh toán COD hoặc chuyển khoản. ' +
    'Tra trạng thái đơn bằng mã đơn và số điện thoại, không cần tài khoản.</p>' +
    '</div></div></div>' +
    reviewsHtml(reviewAgg, approvedReviews) +
    '<section class="section" id="relatedSection">' +
    (related.length ? '<h2>Sản phẩm liên quan</h2><div class="grid">' +
      related.map((x) => cardHtml(origin, categories, x)).join('') + '</div>' : '') +
    '</section></main>';
  return htmlResponse(pageShell({
    origin, page: 'product', title: p.name + ' — KENDOMART',
    description: description.slice(0, 300), canonical, ogType: 'product',
    ogImage: img, categories, mainHtml,
    jsonLdBlocks: [productLd, organizationLd(origin), breadcrumbLd([
      { name: 'Trang chủ', url: origin + '/index.html' },
      { name: catName(categories, p.category),
        url: origin + '/products?cat=' + encodeURIComponent(p.category || '') },
      { name: p.name, url: canonical },
    ])],
  }));
}

/* Mục đánh giá SSR: mọi nội dung khách viết đều qua esc() chống
   XSS. assets/app.js hydrate sẽ thay nội dung #reviewsSection bằng
   bản có form gửi đánh giá khi khách đủ điều kiện. */
function starsHtml(rating) {
  const n = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  return '<span class="review-stars" aria-label="' + n + ' trên 5 sao">' +
    '★'.repeat(n) + '☆'.repeat(5 - n) + '</span>';
}
function reviewsHtml(agg, reviews) {
  const head = '<h2>Đánh giá sản phẩm</h2>' + (agg.count > 0
    ? '<p class="review-summary meta-line"><span>' + starsHtml(agg.average) + ' <b>' +
      agg.average.toLocaleString('vi-VN') + '/5</b></span><span>' + agg.count +
      ' đánh giá đã duyệt</span></p>'
    : '<p class="u-muted">Chưa có đánh giá nào cho sản phẩm này.</p>');
  const list = reviews.map((r) =>
    '<article class="review"><p>' + starsHtml(r.rating) + ' <b>' +
    esc(r.title || 'Đánh giá của khách hàng') + '</b></p>' +
    '<p>' + esc(r.body || '') + '</p>' +
    '<p class="review-meta meta-line"><span>' + esc(r.author_name || 'Khách hàng') + '</span>' +
    (r.created_at ? '<span>' + esc(String(r.created_at).slice(0, 10)) + '</span>' : '') +
    '</p></article>').join('');
  return '<section class="section" id="reviewsSection">' + head + list +
    '</section>';
}

function notFound(origin, categories, note) {
  return htmlResponse(pageShell({
    origin, page: 'product', title: 'Không tìm thấy sản phẩm — KENDOMART',
    description: 'Sản phẩm không tồn tại hoặc đã ngừng bán tại KENDOMART.',
    canonical: origin + '/catalog', ogType: 'website', categories,
    noindex: true,
    mainHtml: '<main class="wrap page" id="main" tabindex="-1">' +
      '<p class="crumbs" id="productCrumb"><a href="/index.html">Trang chủ</a> / ' +
      '<a href="/catalog">Catalog</a></p>' +
      '<div id="productDetail"><div class="empty-catalog">' +
      '<b>Không tìm thấy sản phẩm</b>' +
      esc(note || 'Sản phẩm có thể đã ngừng bán.') +
      ' <a href="/catalog">Quay lại catalog</a></div></div>' +
      '<section class="section" id="relatedSection"></section></main>',
  }), 404);
}
