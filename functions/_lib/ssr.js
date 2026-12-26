// KENDOMART SSR dùng chung cho functions/catalog.js và functions/product.js.
// Server-render meta/OG/JSON-LD + nội dung từ D1 để crawler không chạy
// JS vẫn thấy sản phẩm/danh mục; trang vẫn nạp assets/app.js để hydrate
// (lọc, giỏ, chọn size) như catalog.html/product.html tĩnh hiện tại.
// Mọi dữ liệu sản phẩm đều qua esc() trước khi vào HTML và jsonLd()
// trước khi vào <script type="application/ld+json"> chống XSS.
import { withSecurityHeaders } from './security.js';

export function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/* JSON-LD an toàn trong thẻ script: thoát <, >, & thành \uXXXX để
   dữ liệu chứa "</script>" không phá được thẻ. */
export function jsonLd(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/* Chỉ nhận URL ảnh https:// hoặc đường dẫn tương đối/tuyệt đối nội bộ.
   http:// bị từ chối khi lưu/hiển thị vì CSP img-src chỉ có
   'self' https: data: — ảnh http sẽ bị trình duyệt chặn.
   Chặn protocol-relative (//host, /\host, \\host), mọi scheme lạ
   (javascript:, data:, vbscript:...), khoảng trắng/ký tự điều khiển
   và dấu gạch chéo ngược — trình duyệt có thể hiểu các dạng đó thành
   URL ngoài site hoặc scheme nguy hiểm. */
export function safeImageUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/[\s\\<>"'`\u0000-\u001f\u007f]/.test(raw)) return '';
  if (/^https:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      return u.protocol === 'https:' && u.hostname ? raw : '';
    } catch { return ''; }
  }
  if (raw.startsWith('//') || raw.startsWith('/\\') || raw.startsWith('\\\\')) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return ''; /* mọi scheme còn lại */
  if (raw.split(/[?#]/)[0].split('/').includes('..')) return '';
  if (/^\/?[a-z0-9._~%/-]+(\?[a-z0-9._~%&=+-]*)?(#[a-z0-9._~-]*)?$/i.test(raw)) return raw;
  return '';
}

export function fmt(n) {
  return Number(n || 0).toLocaleString('vi-VN') + '₫';
}

function slugify(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'muc';
}

/* ---------- Flash sale (giai đoạn 8) ----------
   starts_at/ends_at trong DB là UTC ISO (admin nhập giờ Việt Nam
   Asia/Ho_Chi_Minh qua API, server quy đổi khi lưu). So sánh theo
   epoch UTC nên đúng khung giờ bất kể múi giờ máy khách/server.
   Chưa áp migration8 (thiếu bảng flash_sales) -> coi như không có
   flash sale, catalog/SSR/API vẫn chạy giá thường. */
export async function loadFlashSales(env, nowMs) {
  const now = new Date(nowMs || Date.now()).toISOString();
  try {
    const rows = await env.DB.prepare(
      `SELECT * FROM flash_sales WHERE active=1
         AND starts_at<=? AND ends_at>? ORDER BY ends_at, created_at`)
      .bind(now, now).all();
    return rows.results;
  } catch { return []; }
}
/* Giá flash của một variant: sale_price cố định hoặc % giảm trên
   giá variant hiện tại. Nhiều flash chồng nhau (cấp sản phẩm +
   cấp variant) lấy giá hiệu dụng THẤP NHẤT, hòa thì flash kết
   thúc sớm nhất. Trả null khi không flash nào áp dụng hoặc giá
   flash không thấp hơn giá thường (giá variant đã giảm sau khi
   tạo flash). Quy tắc clamp (vòng sửa 2):
   - sale_price cố định >= giá variant hiện tại -> flash KHÔNG
     áp dụng nữa (trả null cho flash đó), tuyệt đối không tự
     ép xuống price-1 thành giảm giá ngoài cấu hình admin.
   - Giảm % làm tròn không bao giờ về 0đ: giá flash tối thiểu
     1đ (vd 40đ -99% -> 1đ, không miễn phí); nếu 1đ không thấp
     hơn giá thường (variant 1đ) thì flash không áp dụng. */
export function flashForVariant(productId, variant, sales) {
  if (!variant || !(variant.price > 0)) return null;
  let best = null;
  for (const f of sales || []) {
    if (f.product_id !== productId) continue;
    if (f.variant_id && f.variant_id !== variant.id) continue;
    let price;
    if (f.sale_price > 0) {
      if (f.sale_price >= variant.price) continue;
      price = f.sale_price;
    } else {
      if (!(f.discount_percent > 0)) continue;
      price = Math.max(1,
        Math.round(variant.price * (100 - f.discount_percent) / 100));
    }
    if (!(price > 0) || !(price < variant.price)) continue;
    if (!best || price < best.price ||
        (price === best.price && f.ends_at < best.endsAt)) {
      best = { price, endsAt: f.ends_at, saleId: f.id,
        discountPercent: f.discount_percent || 0 };
    }
  }
  return best;
}
export function effectiveVariantPrice(productId, variant, sales) {
  const flash = flashForVariant(productId, variant, sales);
  return flash ? flash.price : variant.price;
}
/* Gắn flash_price/flash_ends_at vào từng variant của sản phẩm
   (SSR) để priceRange/cardHtml/product dùng chung một nguồn. */
export function attachFlash(products, sales) {
  for (const p of products || []) {
    for (const v of p.variants || []) {
      const flash = flashForVariant(p.id, v, sales);
      v.flash_price = flash ? flash.price : 0;
      v.flash_ends_at = flash ? flash.endsAt : '';
      v.flash_sale_id = flash ? flash.saleId : '';
    }
  }
  return products;
}
export function variantEffectivePrice(v) {
  return v && v.flash_price > 0 ? v.flash_price : (v ? v.price : 0);
}
/* Nhãn flash + đếm ngược cho card/chi tiết: data-flash-ends để
   assets/app.js tick đếm ngược phía khách; SSR ghi sẵn mốc kết
   thúc giờ Việt Nam cho crawler/không-JS. */
export function flashHtml(v) {
  if (!v || !(v.flash_price > 0) || !v.flash_ends_at) return '';
  let endsVn = '';
  try {
    endsVn = new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(new Date(v.flash_ends_at));
  } catch { endsVn = ''; }
  return '<span class="flash-badge">Flash sale</span> ' +
    '<span class="flash-countdown" data-flash-ends="' +
    esc(v.flash_ends_at) + '">Kết thúc ' + esc(endsVn) +
    ' (giờ Việt Nam)</span>';
}

export async function loadShop(env) {
  const cats = await env.DB.prepare(
    'SELECT id,name,slug,parent,parent_id,sort FROM categories WHERE active=1 ORDER BY sort').all();
  const prods = await env.DB.prepare(
    'SELECT * FROM products WHERE active=1 ORDER BY created_at,id').all();
  const variantRows = await env.DB.prepare(
    'SELECT * FROM variants ORDER BY created_at').all();
  const byProduct = new Map();
  for (const v of variantRows.results) {
    if (!byProduct.has(v.product_id)) byProduct.set(v.product_id, []);
    byProduct.get(v.product_id).push(v);
  }
  const slugs = dedupeProductSlugs(prods.results);
  const products = prods.results.map((p, idx) => {
    let variants = byProduct.get(p.id) || [];
    if (!variants.length) {
      /* Sản phẩm cũ chưa có variant: trình bày như một variant mặc
         định từ giá/tồn của sản phẩm (không ghi DB ở đường SSR). */
      variants = [{
        id: '', product_id: p.id, sku: p.sku || '', size: '',
        price: p.sale_price > 0 ? p.sale_price : p.price,
        compare_at: p.sale_price > 0 ? p.price : 0,
        stock: p.stock || 0, active: 1,
      }];
    }
    return { ...p, slug: slugs[idx], image_url: safeImageUrl(p.image_url), variants };
  });
  attachFlash(products, await loadFlashSales(env));
  /* Lượt mua thật (order_items, đơn không hủy) cho hàng Mua
     nhiều ở SSR catalog; DB cũ thiếu bảng thì sold_qty=0. */
  try {
    const sold = await env.DB.prepare(
      `SELECT oi.product_id AS product_id, COALESCE(SUM(oi.qty),0) AS qty
       FROM order_items oi JOIN orders o ON o.code=oi.order_code
       WHERE o.order_status<>'cancelled'
       GROUP BY oi.product_id`).all();
    const byId = new Map(sold.results.map((r) => [r.product_id, Number(r.qty) || 0]));
    for (const p of products) p.sold_qty = byId.get(p.id) || 0;
  } catch { for (const p of products) p.sold_qty = 0; }
  return { categories: cats.results, products };
}


/* Slug trình bày duy nhất kể cả với DB cũ còn slug trùng/rỗng:
   sản phẩm đầu tiên (created_at,id) giữ slug gốc (hoặc slug suy từ
   tên khi rỗng), các bản trùng nhận hậu tố -2, -3... Admin lưu lại
   sẽ ghi slug duy nhất xuống DB (unique index ở migration3). */
export function dedupeProductSlugs(products) {
  const seen = new Set();
  return (products || []).map((p) => {
    const base = slugify(p.slug || p.name);
    let slug = base, n = 2;
    while (seen.has(slug)) slug = base + '-' + (n++);
    seen.add(slug);
    return slug;
  });
}

/* Tập id danh mục gồm chính nó + mọi danh mục con đệ quy
   (parent_id ưu tiên, fallback parent). Chống vòng lặp cha-con. */
export function categoryDescendants(categories, id) {
  const out = new Set();
  const queue = [id];
  while (queue.length) {
    const cur = queue.shift();
    if (!cur || out.has(cur)) continue;
    out.add(cur);
    for (const c of categories || []) {
      if ((c.parent_id || c.parent || '') === cur && !out.has(c.id)) queue.push(c.id);
    }
  }
  return out;
}
export function countInCategory(products, categories, id) {
  const ids = categoryDescendants(categories, id);
  return (products || []).filter((p) => ids.has(p.category)).length;
}

export function activeVariants(p) {
  return (p.variants || []).filter((v) => v.active !== 0);
}
export function priceRange(p) {
  const vs = activeVariants(p);
  if (!vs.length) {
    const eff = p.sale_price > 0 ? p.sale_price : p.price;
    return { min: eff, max: eff };
  }
  const prices = vs.map((v) => variantEffectivePrice(v));
  return { min: Math.min(...prices), max: Math.max(...prices) };
}
export function totalStock(p) {
  return activeVariants(p).reduce((s, v) => s + Math.max(0, v.stock || 0), 0);
}
export function catName(categories, id) {
  const c = categories.find((x) => x.id === id);
  return c ? c.name : (id || '');
}

/* Tên EN của đúng 6 danh mục seed, khóa theo id + tên seed gốc:
   BẢN SAO ĐỒNG BỘ của CAT_NAME_EN trong assets/app.js (client là
   nơi đổi ngôn ngữ tại chỗ; SSR dùng bảng này để ghi sẵn nhãn
   EN của tiêu đề catalog vào data-heading-en). Sửa một nơi phải
   sửa cả nơi kia. Admin đổi tên danh mục seed hoặc tự tạo danh
   mục mới thì tên đó là dữ liệu admin nhập, giữ nguyên ở cả hai
   ngôn ngữ, không bịa bản dịch. */
export const CAT_NAME_EN = {
  bogu: ['Bogu (giáp)', 'Bogu'],
  uniform: ['Đồng phục', 'Uniform'],
  shinai: ['Shinai', 'Shinai'],
  bokken: ['Bokken', 'Bokken'],
  bag: ['Túi đựng', 'Bags'],
  goods: ['Phụ kiện kendo', 'Kendo goods'],
};
export function catDisplayName(c, lang) {
  if (!c) return '';
  const m = CAT_NAME_EN[c.id];
  return lang === 'en' && m && m[0] === c.name ? m[1] : c.name;
}

/* Markup SSR luôn ghi tên gốc trong DB (crawler/mặc định VI vì
   lựa chọn ngôn ngữ nằm ở localStorage phía khách, server không
   biết và HTML SSR còn được cache dùng chung); data-cat-id/
   data-cat-name để assets/app.js dịch tại chỗ sang EN cho đúng
   6 danh mục seed khi khách chọn EN. Danh mục admin tự tạo
   hoặc đã đổi tên giữ nguyên tên gốc ở cả hai ngôn ngữ. */
export function catAttrs(c) {
  return c ? ' data-cat-id="' + esc(c.id) + '" data-cat-name="' +
    esc(c.name) + '"' : '';
}
export function catAttrsById(categories, id) {
  return catAttrs((categories || []).find((x) => x.id === id));
}
export function catTitleAttrs(c) {
  return c ? ' data-cat-title-id="' + esc(c.id) +
    '" data-cat-title-name="' + esc(c.name) + '" title="' +
    esc(c.name) + '"' : '';
}

function absolute(origin, pathOrUrl) {
  const safe = safeImageUrl(pathOrUrl);
  if (!safe) return '';
  try { return new URL(safe, origin + '/').href; } catch { return ''; }
}

export function productUrl(origin, p) {
  return origin + '/product?slug=' + encodeURIComponent(p.slug || slugify(p.name));
}
export function catalogUrl(origin, catId) {
  return origin + '/catalog' + (catId && catId !== 'all'
    ? '?cat=' + encodeURIComponent(catId) : '');
}

export function cardHtml(origin, categories, p) {
  const stock = totalStock(p);
  const range = priceRange(p);
  const flashVariant = activeVariants(p)
    .filter((v) => v.flash_price > 0)
    .sort((a, b) => a.flash_price - b.flash_price)[0] || null;
  const price = range.min < range.max
    ? 'Từ ' + fmt(range.min)
    : (flashVariant
      ? '<s>' + fmt(flashVariant.price) + '</s>' + fmt(flashVariant.flash_price)
      : (p.sale_price > 0 && p.sale_price < p.price
        ? '<s>' + fmt(p.price) + '</s>' + fmt(p.sale_price) : fmt(range.min)));
  const img = safeImageUrl(p.image_url);
  const href = p.slug
    ? '/product?slug=' + encodeURIComponent(p.slug)
    : '/product?id=' + encodeURIComponent(p.id);
  return '<article class="card"><a class="thumb" href="' + esc(href) + '">' +
    (p.badge ? '<span class="badge" data-no-i18n>' + esc(p.badge) + '</span>' : '') +
    (img ? '<img src="' + esc(img) + '" alt="' + esc(p.name) + '" loading="lazy" decoding="async">'
         : '<span>Chưa có ảnh</span>') +
    '</a><button type="button" class="wish-btn" data-wish="' + esc(p.id) +
    '" aria-pressed="false" aria-label="Thêm vào yêu thích: ' +
    esc(p.name) + '" title="Yêu thích" data-action="toggleWishlist" data-arg="' +
    esc(p.id) + '">♡</button>' +
    '<div class="body"><span class="cat" data-no-i18n><span' +
    catAttrsById(categories, p.category) + '>' +
    esc(catName(categories, p.category)) + '</span>' +
    (p.brand ? '<span class="brand">' + esc(p.brand) + '</span>' : '') + '</span>' +
    '<h3 data-no-i18n><a href="' + esc(href) + '">' + esc(p.name) + '</a></h3>' +
    '<div class="price">' + price + '</div>' + flashHtml(flashVariant) +
    '<span class="stock' + (stock <= 0 ? ' out' : '') + '">' +
    (stock <= 0 ? 'Hết hàng' : 'Còn ' + stock + ' sản phẩm') + '</span>' +
    '<div class="row"><a class="btn" href="' + esc(href) + '">Chi tiết</a></div>' +
    '</div></article>';
}


/* Tile Danh mục SSR: bản sao đồng bộ CAT_PHOTO/CAT_GLYPH/CAT_DESC
   trong assets/app.js (initShopSections ghi đè khi hydrate kèm số
   sản phẩm thật). SSR ghi sẵn để #catGrid không rỗng khi JS lỗi/
   crawler không chạy JS; bag chưa có ảnh giấy phép rõ nên nền
   giấy + kanji mờ. Nguồn/giấy phép: assets/photos/CREDITS.md. */
const CAT_TILE = {
  bogu: ['/assets/photos/bogu-stand.jpg', '防具', 'Giáp tập và thi đấu'],
  uniform: ['/assets/photos/hero-duel.jpg', '道着', 'Kendogi và hakama'],
  shinai: ['/assets/photos/cat-shinai.jpg', '竹刀', 'Shinai tre, nhiều size'],
  bokken: ['/assets/photos/cat-bokken.jpg', '木刀', 'Kiếm gỗ tập kata'],
  bag: [null, '袋', 'Túi bogu và shinai'],
  goods: ['/assets/photos/cat-tenugui.jpg', '手拭い', 'Tenugui, tsuba và đồ bảo hộ'],
};
export function catTilesHtml(categories, products) {
  return (categories || []).map((c) => {
    const tile = CAT_TILE[c.id] || [null, '剣道', ''];
    const photo = tile[0];
    const cls = 'cat-tile cat-tile--' +
      String(c.id).replace(/[^a-z0-9-]/gi, '') + (photo ? '' : ' cat-tile--text');
    const n = countInCategory(products || [], categories, c.id);
    return '<a class="' + cls + '" href="/catalog?cat=' +
      encodeURIComponent(c.id) + '">' +
      '<span class="tile-media">' +
      (photo ? '<img src="' + photo + '" alt="" loading="lazy" decoding="async">' : '') +
      '<span class="tile-kanji" aria-hidden="true">' + esc(tile[1]) +
      '</span></span><span class="meta"><b data-no-i18n' + catAttrs(c) + '>' +
      esc(c.name) + '</b><span>' + esc(tile[2]) + '</span>' +
      '<span class="cat-count">' + n + ' sản phẩm</span></span></a>';
  }).join('');
}

/* Khung trang giống catalog.html/product.html tĩnh (cùng id để
   assets/app.js hydrate), head chứa meta/OG/canonical/JSON-LD SSR. */
export function pageShell({ origin, page, title, description, canonical,
  ogType, ogImage, jsonLdBlocks, noindex, categories, mainHtml, activeCat }) {
  const image = absolute(origin, ogImage) ||
    origin + '/assets/photos/hero-duel.jpg';
  const head = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>' + esc(title) + '</title>',
    '<meta name="description" content="' + esc(description) + '">',
    noindex ? '<meta name="robots" content="noindex">' : '',
    '<link rel="canonical" href="' + esc(canonical) + '">',
    '<meta property="og:title" content="' + esc(title) + '">',
    '<meta property="og:description" content="' + esc(description) + '">',
    '<meta property="og:type" content="' + esc(ogType || 'website') + '">',
    '<meta property="og:url" content="' + esc(canonical) + '">',
    '<meta property="og:image" content="' + esc(image) + '">',
    ...(jsonLdBlocks || []).map((b) =>
      '<script type="application/ld+json">' + jsonLd(b) + '</script>'),
    '<meta name="theme-color" content="#131e2e">',
    '<link rel="manifest" href="/manifest.webmanifest">',
    '<link rel="icon" type="image/svg+xml" href="/assets/icon.svg">',
    '<link rel="apple-touch-icon" href="/assets/icon-192.png">',
    '<script src="/config.js"></script>',
    '<link rel="preload" as="style" href="/assets/app.css">',
    '<link rel="stylesheet" href="/assets/app.css">',
  ].join('\n');
  const catLinks = ['<a href="/catalog"' +
      (activeCat === 'all' ? ' class="on" aria-current="true"' : '') +
      '>Tất cả</a>']
    .concat((categories || []).map((c) =>
      '<a href="/catalog?cat=' + encodeURIComponent(c.id) + '"' +
      (activeCat === c.id ? ' class="on" aria-current="true"' : '') +
      catAttrs(c) + catTitleAttrs(c) + '>' + esc(c.name) + '</a>'))
    .concat(['<a href="/guide.html">Chọn size</a>']).join('');
  const footCats = (categories || []).map((c) =>
    '<a href="/catalog?cat=' + encodeURIComponent(c.id) + '"' +
    catAttrs(c) + '>' + esc(c.name) + '</a>').join('');
  return '<!DOCTYPE html>\n<html lang="vi">\n<head>\n' + head + '\n</head>\n' +
    '<body data-page="' + esc(page) + '">\n' +
    '<a class="skip-link" href="#main">Bỏ qua tới nội dung chính</a>\n' +
    '<header class="site"><div class="wrap head">' +
    '<a class="logo" href="/index.html" aria-label="KENDOMART — Trang chủ"><img class="logo-img" src="/assets/logo-kendomart.svg" alt="KENDOMART" width="196" height="43"></a>' +
    '<form class="search" action="/catalog" method="get" role="search">' +
    '<input id="q" name="q" type="search" placeholder="Tìm bogu, shinai, hakama..." aria-label="Tìm sản phẩm">' +
    '<button type="submit">Tìm</button></form>' +
    '<div class="head-actions"><a class="btn hide-mobile" href="/track.html">Tra đơn</a>' +
    '<span id="authArea"><a class="btn indigo" href="/login.html">Đăng nhập</a></span>' +
    '<a class="btn primary" href="/cart.html"><span class="cart-label-long">Giỏ hàng</span><span class="cart-label-short">Giỏ</span> (<span class="cart-count">0</span>)</a>' +
    '</div></div>' +
    '<nav class="cats" aria-label="Danh mục sản phẩm"><div class="wrap" id="catNav">' +
    catLinks + '</div></nav></header>\n' +
    mainHtml + '\n' +
    '<footer class="site"><div class="wrap cols"><div>' +
    '<span class="brand"><img class="brand-img" src="/assets/logo-kendomart-on-dark.svg" alt="KENDOMART" width="220" height="48"></span>' +
    '<p>Trang bị kendo: bogu, đồng phục, shinai, bokken và phụ kiện, chọn theo cấp độ tập luyện.</p></div>' +
    '<div><h3>Danh mục</h3><div id="footCats">' + footCats + '</div></div>' +
    '<div><h3>Hỗ trợ</h3><a href="/guide.html">Hướng dẫn chọn size</a>' +
    '<a href="/track.html">Tra đơn hàng</a><a href="/account.html">Tài khoản của tôi</a>' +
    '<a href="/cart.html">Giỏ hàng</a></div>' +
    '<div><h3>Liên hệ</h3><p>Thông tin liên hệ và địa chỉ cửa hàng sẽ được cập nhật khi mở bán.</p>' +
    '<a href="/login.html">Đăng nhập / Đăng ký</a></div></div>' +
    '<div class="wrap base"><span>© KENDOMART</span></div></footer>\n' +
    '<nav class="bottom-nav" aria-label="Điều hướng chính">' +
    '<a href="/index.html" data-nav="home">Trang chủ</a>' +
    '<a href="/catalog" data-nav="catalog">Catalog</a>' +
    '<a href="/cart.html" data-nav="cart">Giỏ hàng</a>' +
    '<a href="/track.html" data-nav="track">Tra đơn</a></nav>\n' +
    '<script src="/assets/app.js"></script>\n</body>\n</html>';
}

export function htmlResponse(html, status = 200) {
  return withSecurityHeaders(new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': status === 200
        ? 'public, max-age=60, s-maxage=300' : 'no-store',
    },
  }));
}

export function organizationLd(origin) {
  return { '@context': 'https://schema.org', '@type': 'Organization',
    name: 'KENDOMART', url: origin + '/',
    logo: origin + '/assets/logo-kendomart.svg' };
}
export function breadcrumbLd(items) {
  return { '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem', position: i + 1, name: it.name, item: it.url })) };
}

/* Trang lỗi 503 có kiểm soát khi D1 lỗi/thiếu bảng: noindex,
   không lộ chi tiết lỗi SQL, không throw ra ngoài. */
export function shopErrorResponse(origin, page) {
  return htmlResponse(pageShell({
    origin, page: page || 'catalog',
    title: 'Shop tạm thời không khả dụng — KENDOMART',
    description: 'KENDOMART đang bảo trì dữ liệu, vui lòng quay lại sau ít phút.',
    canonical: origin + '/catalog', categories: [], noindex: true,
    mainHtml: '<main class="wrap page"><h1>Shop tạm thời không khả dụng</h1>' +
      '<div class="empty-catalog"><b>Chưa tải được dữ liệu sản phẩm</b>' +
      'Vui lòng thử lại sau ít phút. <a href="/catalog">Quay lại catalog</a></div></main>',
  }), 503);
}
