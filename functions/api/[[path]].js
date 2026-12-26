// KENDOMART API — Cloudflare Pages Functions + D1
// Phân quyền tài khoản và tiếp nhận đơn hàng chạy tại đây (phía server).
// Frontend tĩnh nằm ở index.html cùng repo GitHub, Cloudflare Pages phục vụ cả hai.
import { safeImageUrl, dedupeProductSlugs, loadFlashSales,
  flashForVariant } from '../_lib/ssr.js';
import { withSecurityHeaders } from '../_lib/security.js';
import '../../assets/provinces.js'; /* nguồn tỉnh/thành dùng chung với frontend */
/* Chấp nhận cả 34 đơn vị cấp tỉnh hiện hành (Nghị quyết
   202/2025/QH15) lẫn 63 tỉnh/thành trước sáp nhập để địa chỉ/đơn
   cũ không vỡ. */
const PROVINCES = globalThis.MENKOTE_PROVINCES_ALL ||
  globalThis.MENKOTE_PROVINCES || [];
const PROVINCE_SET = new Set(PROVINCES);

const PERMISSIONS = {
  owner: ['*'],
  admin: ['product.read','product.write','category.write','order.read','order.update','user.read','user.role','coupon.write','report.read','stock.write','review.moderate','backup.export','giftcard.write','promotion.write','question.moderate'],
  sales: ['product.read','order.read','order.update','report.read'],
  warehouse: ['product.read','order.read','order.pack','stock.write'],
  accountant: ['order.read','order.paid','report.read'],
  customer: ['order.own','profile.own'],
  guest: ['product.read','order.create','order.lookup'],
};
const ROLES = ['owner','admin','sales','warehouse','accountant','customer'];

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/, '');
  if (request.method === 'OPTIONS') return cors(new Response(null, { status: 204 }), request);
  try {
    if (!env.DB) throw httpError(500, 'Chưa gắn D1 binding DB. Xem README bước Cloudflare.');
    const route = `${request.method} ${path}`;
    let result;
    if (route === 'GET bootstrap') result = await bootstrap(env);
    else if (route === 'POST auth/register') result = await register(env, await body(request), request);
    else if (route === 'POST auth/login') result = await login(env, await body(request), request);
    else if (route === 'POST auth/logout') result = await logout(env, request);
    else if (route === 'POST auth/forgot') result = await forgotPassword(env, await body(request), request);
    else if (route === 'POST auth/reset') result = await resetPassword(env, await body(request));
    else if (route === 'POST auth/verify-email') result = await verifyEmail(env, await body(request));
    else if (route === 'POST auth/resend-verification') result = await resendVerification(env, await body(request), request);
    else if (route === 'GET me') result = await me(env, request);
    else if (route === 'POST profile') result = await updateProfile(env, request, await body(request));
    else if (route === 'POST orders/preview') result = await previewOrder(env, request, await body(request));
    else if (route === 'POST orders') result = await createOrder(env, request, await body(request));
    else if (route === 'POST payments/webhook') result = await paymentWebhook(env, request);
    else if (route === 'GET wishlist') result = await listWishlist(env, request);
    else if (route === 'POST wishlist') result = await addWishlist(env, request, await body(request));
    else if (route === 'DELETE wishlist') result = await removeWishlist(env, request, url);
    else if (route.startsWith('DELETE wishlist/')) result = await removeWishlist(env, request, url,
      decodeURIComponent(path.slice('wishlist/'.length)));
    else if (route === 'GET admin/reports') result = await adminReports(env, request, url);
    else if (route === 'GET admin/orders/export.csv') result = await adminExportOrdersCsv(env, request, url);
    else if (route === 'GET admin/products/export.csv') result = await adminExportProductsCsv(env, request, url);
    else if (route === 'POST admin/mail-queue/process') result = await processMailQueue(env, request);
    else if (route === 'POST stock-alerts' || route === 'POST stock-alert')
      result = await createStockAlert(env, request, await body(request));
    else if (route === 'POST admin/carts/remind-abandoned' ||
        route === 'POST admin/cart-reminders/process')
      result = await remindAbandonedCarts(env, request);
    else if (route === 'POST admin/products/import') result = await adminImportProducts(env, request, url);
    else if (route === 'POST admin/orders/expire-unpaid') result = await expireUnpaidOrders(env, request);
    else if (route === 'POST admin/coupons') result = await adminSaveCoupon(env, request, await body(request));
    else if (route === 'GET orders/lookup') result = await lookupOrder(env, url);
    else if (route === 'GET my/orders') result = await myOrders(env, request);
    else if (route === 'GET admin/dashboard') result = await dashboard(env, request);
    else if (route === 'GET admin/orders') result = await adminOrders(env, request);
    else if (/^POST admin\/orders\/[^/]+\/refund-extras$/.test(route))
      result = await adminRefundOrderExtras(env, request, decodeURIComponent(path.split('/')[2]));
    else if (route.startsWith('PATCH admin/orders/')) result = await adminUpdateOrder(env, request, decodeURIComponent(path.slice('admin/orders/'.length)), await body(request));
    else if (route === 'POST admin/products') result = await adminSaveProduct(env, request, await body(request));
    else if (route === 'POST admin/categories') result = await adminSaveCategory(env, request, await body(request));
    else if (route === 'GET admin/users') result = await adminUsers(env, request);
    else if (route.startsWith('PATCH admin/users/')) result = await adminSetRole(env, request, decodeURIComponent(path.slice('admin/users/'.length)), await body(request));
    else if (route === 'POST admin/settings') result = await adminSetting(env, request, await body(request));
    else if (route === 'GET cart') result = await getCart(env, request, url);
    else if (route === 'PUT cart') result = await putCart(env, request, await body(request));
    else if (route === 'POST cart/items') result = await addCartItem(env, request, await body(request));
    else if (route === 'DELETE cart') result = await clearCart(env, request, url);
    else if (route.startsWith('DELETE cart/items')) result = await removeCartItem(env, request, url, path);
    else if (route === 'GET addresses') result = await listAddresses(env, request);
    else if (route === 'POST addresses') result = await createAddress(env, request, await body(request));
    else if (/^POST addresses\/[^/]+\/default$/.test(route)) result = await setDefaultAddress(env, request, decodeURIComponent(path.split('/')[1]));
    else if (/^(PUT|PATCH) addresses\/[^/]+$/.test(route)) result = await updateAddress(env, request, decodeURIComponent(path.split('/')[1]), await body(request));
    else if (/^DELETE addresses\/[^/]+$/.test(route)) result = await deleteAddress(env, request, decodeURIComponent(path.split('/')[1]));
    else if (route === 'POST admin/upload') result = await adminUpload(env, request);
    else if (route === 'GET suggest') result = await suggestProducts(env, url);
    else if (/^GET products\/[^/]+\/reviews$/.test(route)) result = await listProductReviews(env, decodeURIComponent(path.split('/')[1]), url);
    else if (route === 'POST reviews') result = await createReview(env, request, await body(request));
    else if (route === 'GET admin/reviews') result = await adminListReviews(env, request, url);
    else if (/^PATCH admin\/reviews\/[^/]+$/.test(route)) result = await adminModerateReview(env, request, decodeURIComponent(path.split('/')[2]), await body(request));
    else if (route === 'GET admin/backup') result = await adminBackup(env, request);
    else if (route === 'GET admin/gift-cards') result = await adminListGiftCards(env, request);
    else if (route === 'POST admin/gift-cards') result = await adminIssueGiftCard(env, request, await body(request));
    else if (/^POST admin\/gift-cards\/[^/]+\/disable$/.test(route))
      result = await adminDisableGiftCard(env, request, decodeURIComponent(path.split('/')[2]));
    else if (route === 'GET admin/flash-sales') result = await adminListFlashSales(env, request);
    else if (route === 'POST admin/flash-sales') result = await adminSaveFlashSale(env, request, await body(request));
    else if (/^DELETE admin\/flash-sales\/[^/]+$/.test(route))
      result = await adminDeleteFlashSale(env, request, decodeURIComponent(path.split('/')[2]));
    else if (route === 'GET loyalty' || route === 'GET my/loyalty')
      result = await myLoyalty(env, request);
    else if (/^GET products\/[^/]+\/questions$/.test(route))
      result = await listProductQuestions(env, decodeURIComponent(path.split('/')[1]), url);
    else if (route === 'POST questions')
      result = await createQuestion(env, request, await body(request));
    else if (route === 'GET admin/questions')
      result = await adminListQuestions(env, request, url);
    else if (/^PATCH admin\/questions\/[^/]+$/.test(route))
      result = await adminModerateQuestion(env, request, decodeURIComponent(path.split('/')[2]), await body(request));
    else if (route === 'GET admin/bundle-rules')
      result = await adminListBundleRules(env, request);
    else if (route === 'POST admin/bundle-rules')
      result = await adminSaveBundleRule(env, request, await body(request));
    else if (/^DELETE admin\/bundle-rules\/[^/]+$/.test(route))
      result = await adminDeleteBundleRule(env, request, decodeURIComponent(path.split('/')[2]));
    else if (route === 'GET my/referral' || route === 'GET referral')
      result = await myReferral(env, request);
    else if (route === 'GET admin/referrals')
      result = await adminListReferrals(env, request);
    else throw httpError(404, 'Không có API ' + route);
    /* Handler xuất CSV trả Response thô (text/csv + filename),
       các handler còn lại trả object JSON như trước. */
    return cors(result instanceof Response ? result : json(result), request);
  } catch (e) {
    /* Code giai đoạn 3 deploy trước migration3: báo rõ thay vì lộ
       lỗi SQL "no such table" khó hiểu cho khách/admin. */
    if (!e.status && /no such table: (carts|cart_items|addresses)/.test(e.message || '')) {
      return cors(json({ error: 'Chưa áp migration3.sql lên D1 (thiếu bảng giỏ hàng/địa chỉ).' }, 501), request);
    }
    if (!e.status && /no such table: reviews/.test(e.message || '')) {
      return cors(json({ error: 'Chưa áp migration4.sql lên D1 (thiếu bảng đánh giá).' }, 501), request);
    }
    if (!e.status && (/no such table: (gift_cards|gift_card_usages|loyalty_ledger|flash_sales)/.test(e.message || '') ||
        /no such column:.*(gift_|loyalty_)|has no column named (gift_|loyalty_)/.test(e.message || ''))) {
      return cors(json({ error: 'Chưa áp migration8.sql lên D1 (thiếu bảng thẻ quà tặng/điểm thưởng/flash sale hoặc cột snapshot).' }, 501), request);
    }
    if (!e.status && (/no such table: (questions|bundle_rules|order_bundle_discounts|referrals)/.test(e.message || '') ||
        /no such column:.*(bundle_discount|referral_code)|has no column named (bundle_discount|referral_code)/.test(e.message || ''))) {
      return cors(json({ error: 'Chưa áp migration9.sql lên D1 (thiếu bảng hỏi đáp/combo/giới thiệu hoặc cột snapshot bundle/mã giới thiệu).' }, 501), request);
    }
    if (!e.status && /no such table: (stock_alerts|cart_reminders)/.test(e.message || '')) {
      return cors(json({ error: 'Chưa áp migration7.sql lên D1 (thiếu bảng thông báo hết hàng/nhắc giỏ).' }, 501), request);
    }
    if (!e.status && (/no such table: (email_verifications|mail_queue)/.test(e.message || '') ||
        /no such column:.*email_verified|has no column named email_verified/.test(e.message || ''))) {
      return cors(json({ error: 'Chưa áp migration6.sql lên D1 (thiếu bảng xác thực email/hàng đợi mail hoặc cột users.email_verified).' }, 501), request);
    }
    if (!e.status && (/no such table: (wishlists|payment_webhooks)/.test(e.message || '') ||
        /no such column:.*paid_at|has no column named paid_at/.test(e.message || ''))) {
      return cors(json({ error: 'Chưa áp migration5.sql lên D1 (thiếu bảng yêu thích/webhook hoặc cột orders.paid_at).' }, 501), request);
    }
    if (!e.status && /unique|constraint/i.test(e.message || '')) {
      return cors(json({ error: 'Dữ liệu vừa bị trùng với request khác, vui lòng thử lại.' }, 409), request);
    }
    if (!e.status) {
      /* Không lộ chi tiết SQL/nội bộ ra client ở lỗi 500. */
      return cors(json({ error: 'Lỗi máy chủ, vui lòng thử lại sau.' }, 500), request);
    }
    return cors(json({ error: e.message || 'Lỗi máy chủ' }, e.status), request);
  }
}

/* CORS thu hẹp: chỉ domain shop, bản xem trước GitHub Pages và
   localhost/127.0.0.1 (mọi cổng) cho phát triển. Origin khác không
   nhận Access-Control-Allow-Origin nên trình duyệt chặn đọc response.
   Request không có Origin (curl, cùng origin) không cần header này. */
const CORS_ORIGINS = ['https://kendo-shop.pages.dev', 'https://neito112.github.io'];
function corsAllowed(origin) {
  if (!origin) return false;
  if (CORS_ORIGINS.includes(origin)) return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}
function cors(res, request) {
  const h = new Headers(res.headers);
  /* API nhạy cảm (tài khoản/đơn/giỏ/quản trị/auth...) không được
     lưu cache trình duyệt/CDN dùng chung. Chỉ vài GET công khai
     (bootstrap/suggest/đánh giá) thành công là không gắn no-store.
     Mọi response lỗi (status >= 400) luôn no-store, kể cả lỗi của
     chính các GET công khai đó (vd bootstrap 500 thiếu DB, suggest/
     reviews 404/501): lỗi không được CDN/trình duyệt giữ lại rồi
     phục vụ tiếp sau khi sự cố đã hết. */
  if (res.status >= 400) {
    h.set('Cache-Control', 'no-store');
  } else if (!h.has('Cache-Control')) {
    let apiPath = '';
    try { apiPath = new URL(request.url).pathname.replace(/^\/api\/?/, ''); } catch {}
    const publicGet = request && request.method === 'GET' &&
      (apiPath === 'bootstrap' || apiPath === 'suggest' ||
       /^products\/[^/]+\/(reviews|questions)$/.test(apiPath));
    if (!publicGet) h.set('Cache-Control', 'no-store');
  }
  const origin = request ? request.headers.get('Origin') : null;
  if (corsAllowed(origin)) {
    h.set('Access-Control-Allow-Origin', origin);
    h.set('Vary', 'Origin');
    h.set('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    h.set('Access-Control-Allow-Headers', 'Content-Type,Authorization,Idempotency-Key,X-Cart-Session,X-Cron-Secret,X-Signature');
  }
  /* Mọi response API (kể cả lỗi/CSV/OPTIONS) đều mang security
     header; _headers của Pages không áp cho Functions. */
  return withSecurityHeaders(
    new Response(res.body, { status: res.status, headers: h }));
}
function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}
function httpError(status, message) { const e = new Error(message); e.status = status; return e; }
/* Body JSON của mọi API ghi phải là object thuần: null/array/
   chuỗi/số/bool hoặc JSON hỏng -> 400 rõ ràng, không để handler
   chạm data.<field> thành 500, không ép kiểu thầm. Body rỗng
   (không gửi gì) coi như {} như trước để lỗi thiếu trường vẫn
   do từng handler báo. */
async function body(request) {
  const text = await request.text();
  if (!text.trim()) return {};
  let parsed;
  try { parsed = JSON.parse(text); } catch {
    throw httpError(400, 'Dữ liệu JSON không hợp lệ.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw httpError(400, 'Dữ liệu gửi lên phải là một object JSON.');
  }
  return parsed;
}
/* clean chỉ dùng cho giá trị ĐÃ biết là chuỗi (DB, query/header,
   file upload) hoặc đã qua textField/optionalStringField ở dưới.
   Tuyệt đối không clean() thẳng input người dùng: object/array/
   number/bool sẽ bị String-hóa thành "[object Object]"/"a,b"/
   "123"/"true" rồi lưu/va chạm như chuỗi thật. */
function clean(v, max = 200) { return String(v ?? '').trim().slice(0, max); }
/* Trường text tự do (name/address/note/label...): thiếu/null ->
   '', chuỗi thật -> trim + cắt trần như clean cũ, mọi kiểu khác
   (object/array/number/bool) -> 400, không lưu "[object Object]". */
function textField(data, field, label, max = 200) {
  const v = data ? data[field] : undefined;
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw httpError(400, label + ' phải là chuỗi.');
  return v.trim().slice(0, max);
}
/* Mật khẩu/token dạng chuỗi bí mật: thiếu/null -> '' (handler tự
   báo thiếu/ngắn), kiểu khác -> 400 thay vì String-hóa. */
function secretField(data, field, label) {
  const v = data ? data[field] : undefined;
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw httpError(400, label + ' phải là chuỗi.');
  return v;
}
/* Trường số admin (giá/tồn/giá trị coupon/sort...): nhận số thật
   và chuỗi số thuần (form HTML), thiếu/null/rỗng -> mặc định;
   bool/array/object/chuỗi không phải số -> 400 thay vì Number()
   ép thành 1/0/NaN->0. */
function numberField(data, field, label, fallback = 0) {
  const v = data ? data[field] : undefined;
  if (v === undefined || v === null || v === '') return fallback;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) {
    return Number(v.trim());
  }
  throw httpError(400, label + ' phải là số.');
}
/* Trường boolean (active/isDefault/saveAddress...): thiếu/null
   -> undefined (handler giữ mặc định/tri-state), boolean thật
   giữ nguyên, kiểu khác ("yes"/1/object) -> 400. */
function booleanField(data, field, label) {
  const v = data ? data[field] : undefined;
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'boolean') throw httpError(400, label + ' phải là true hoặc false.');
  return v;
}
/* Trường định danh/khóa (coupon, addressId, email, phone...): chỉ
   nhận chuỗi thật. Object/array/bool/number bị 400 thay vì bị
   String-hóa thành "[object Object]"/"a,b"/"123" rồi va chạm với
   giá trị chuỗi tương ứng của request khác. Dài quá trần cũng 400
   thay vì cắt ngắn gây va chạm tiền tố. Thiếu/null/rỗng -> ''. */
function optionalStringField(data, field, label, max) {
  const v = data ? data[field] : undefined;
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string') throw httpError(400, label + ' phải là chuỗi.');
  const trimmed = v.trim();
  if (max && trimmed.length > max) throw httpError(400, label + ' tối đa ' + max + ' ký tự.');
  return trimmed;
}
/* Email ghi trong đơn (preview + tạo đơn): để trống/thiếu/null
   thì bỏ qua (khách vãng lai không bắt buộc email), đã nhập
   thì phải đúng định dạng cơ bản như email đăng ký, không lưu
   chuỗi rác vào customer_email. */
function validateOrderEmail(email) {
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw httpError(400, 'Email không hợp lệ.');
  }
}
function can(role, perm) { const l = PERMISSIONS[role] || []; return l.includes('*') || l.includes(perm); }
function nowIso() { return new Date().toISOString(); }
function slugify(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'muc';
}
/* Số điện thoại Việt Nam cơ bản: 10 số bắt đầu 0, hoặc +84 kèm 9 số;
   chấp nhận khoảng trắng/dấu chấm/gạch ngang. Chuẩn hóa về dạng 0xxxxxxxxx,
   không hợp lệ trả ''. */
function normalizePhoneVN(value) {
  let v = String(value || '').replace(/[\s.()-]/g, '');
  if (v.startsWith('+84')) v = '0' + v.slice(3);
  else if (/^84\d{9}$/.test(v)) v = '0' + v.slice(2);
  return /^0[1-9]\d{8}$/.test(v) ? v : '';
}
function validatePhoneProvince(phone, province) {
  const normalized = normalizePhoneVN(phone);
  if (!normalized) {
    throw httpError(400, 'Số điện thoại không hợp lệ: cần số Việt Nam 10 số bắt đầu bằng 0 (hoặc +84).');
  }
  const prov = clean(province, 80);
  if (prov && !PROVINCE_SET.has(prov)) {
    throw httpError(400, 'Tỉnh/thành phố không thuộc danh sách 34 tỉnh/thành hiện hành hoặc 63 tỉnh/thành trước sáp nhập: ' + prov);
  }
  return { phone: normalized, province: prov };
}
function isUniqueError(e) { return /unique|constraint/i.test((e && e.message) || ''); }
/* Phân biệt va chạm SKU với va chạm slug ở tầng DB để map 409
   đúng nghĩa (không retry slug cho lỗi SKU và ngược lại):
   - SKU: unique index idx_products_sku_nocase /
     idx_variants_sku_nocase (SQLite báo "UNIQUE constraint
     failed: products.sku" / "variants.sku") hoặc trigger guard
     chéo RAISE(ABORT, 'sku_cross_conflict: ...') ở migration6.
   - Slug: idx_products_slug_unique ("... products.slug").
   D1 bọc thêm tiền tố D1_ERROR/SQLITE_CONSTRAINT nhưng vẫn giữ
   các chuỗi trên trong message. */
function isSkuConflictError(e) {
  return /sku_cross_conflict|idx_products_sku|idx_variants_sku|(?:products|variants)\.sku\b/i
    .test((e && e.message) || '');
}
function isSlugConflictError(e) {
  return /idx_products_slug|products\.slug\b/i.test((e && e.message) || '');
}
async function runBatch(env, stmts) {
  if (typeof env.DB.batch === 'function') return env.DB.batch(stmts);
  const results = [];
  for (const stmt of stmts) results.push(await stmt.run());
  return results;
}
/* IP khách cho rate limit: mặc định CHỈ tin CF-Connecting-IP (header
   Cloudflare tự gắn, client không giả được qua Cloudflare).
   X-Forwarded-For client tự gửi được nên chỉ tin khi cấu hình rõ
   env TRUST_X_FORWARDED_FOR='true'/'1' (đặt khi shop đứng sau
   proxy tin cậy tự ghi đè header này); khi đó lấy IP đầu tiên
   trong chuỗi. Không có IP tin cậy -> 'unknown' (chung một xô
   rate limit, an toàn hơn là tin header giả để né trần). */
function clientIp(env, request) {
  const cf = request.headers.get('CF-Connecting-IP');
  if (cf) return cf.trim();
  const trustXff = env && (env.TRUST_X_FORWARDED_FOR === true ||
    env.TRUST_X_FORWARDED_FOR === 'true' || env.TRUST_X_FORWARDED_FOR === '1');
  if (trustXff) {
    const xff = request.headers.get('X-Forwarded-For');
    if (xff) return xff.split(',')[0].trim() || 'unknown';
  }
  return 'unknown';
}
/* Rate limit cửa sổ cố định trong D1, tăng đếm NGUYÊN TỬ trong một
   câu SQL duy nhất: INSERT ... ON CONFLICT DO UPDATE ... WHERE
   count<limit (hoặc cửa sổ đã hết hạn thì mở cửa sổ mới count=1)
   RETURNING window_start. Không còn pattern check-then-act
   (SELECT rồi UPDATE riêng) nên race song song không vượt trần:
   40 request cùng IP tranh 30 lượt thì đúng 30 thắng, 10 còn lại
   nhận null -> 429. window_start lấy từ chính câu tăng đếm qua
   RETURNING (không SELECT lại sau): cửa sổ lăn xen giữa cũng
   không ghi nhầm cửa sổ mới vào phiếu giữ chỗ, nên hoàn lượt
   không bao giờ trừ vào cửa sổ mới. Trả {key,windowStart} để
   hoàn lượt khi thao tác giữ chỗ thất bại, null khi bị chặn
   (WHERE không thỏa thì RETURNING không có dòng nào). */
async function rateConsume(env, key, limit, windowSec) {
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(`INSERT INTO rate_limits(key,window_start,count) VALUES(?,?,1)
    ON CONFLICT(key) DO UPDATE SET
      window_start = CASE WHEN ? - rate_limits.window_start >= ?
        THEN ? ELSE rate_limits.window_start END,
      count = CASE WHEN ? - rate_limits.window_start >= ?
        THEN 1 ELSE rate_limits.count + 1 END
    WHERE ? - rate_limits.window_start >= ? OR rate_limits.count < ?
    RETURNING window_start`)
    .bind(key, now, now, windowSec, now, now, windowSec,
      now, windowSec, limit).first();
  if (!row) return null;
  return { key, windowStart: row.window_start };
}
/* Hoàn một lượt đã giữ chỗ nhưng thao tác không thành (đơn lỗi,
   giỏ guest thua race tạo trùng session). Chỉ trừ đúng cửa sổ đã
   giữ, không trừ nhầm cửa sổ mới. Best-effort. */
async function rateRefund(env, reservation) {
  if (!reservation) return;
  await bestEffortRetry(() => env.DB.prepare(`UPDATE rate_limits SET count=count-1
    WHERE key=? AND window_start=? AND count>0`)
    .bind(reservation.key, reservation.windowStart).run());
}
/* Câu compensation (hoàn kho/coupon/claim/dọn đơn dở) thử lại tối
   đa 3 lần: fault thoáng qua ở chính câu hoàn không để lại rò
   kho/coupon. Fault dai dẳng vẫn best-effort, không chặn các câu
   hoàn còn lại. */
async function bestEffortRetry(fn) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await fn(); } catch { /* thử lại */ }
  }
  return null;
}
/* Chỉ đọc trạng thái trần (login: đã chạm trần thì chặn ngay cả
   mật khẩu đúng, giữ ngữ nghĩa cũ). Lượt thất bại vẫn tính bằng
   rateConsume nguyên tử nên race không vượt trần. */
async function rateExceeded(env, key, limit, windowSec) {
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    'SELECT window_start,count FROM rate_limits WHERE key=?').bind(key).first();
  return !!(row && now - row.window_start < windowSec && row.count >= limit);
}
function rateLimitError() {
  return httpError(429, 'Thao tác quá nhiều lần. Thử lại sau ít phút.');
}
/* Qty phải là số nguyên thật: nhận số nguyên JSON (2, 2.0) và chuỗi
   nguyên thuần ("2"); từ chối thập phân (1.5), chuỗi thập phân
   ("1.5", "2.0"), boolean, null, mảng/object, NaN/Infinity.
   Không bao giờ floor/cắt lẻ: checkout không trừ kho lẻ. Trần và
   khoảng hợp lệ do từng nơi gọi kiểm tiếp. */
function parseQty(value) {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^[0-9]+$/.test(value.trim())) {
    return Number(value.trim());
  }
  throw httpError(400, 'Số lượng phải là số nguyên (ví dụ 1, 2, 3), không nhận số thập phân.');
}
/* Dòng hàng đơn/giỏ: id/productId/variantId/size CHỈ nhận chuỗi
   thật (thiếu/null -> ''). Number 123 không được ép thành id
   "123" va vào sản phẩm/variant/size chuỗi tương ứng, array/
   object/bool cũng 400. Dài quá trần 400 thay vì cắt ngắn trùng
   tiền tố. Dùng chung cho priceLines (đơn/preview) và
   resolveCartLine (giỏ) để hai đường không lệch chuẩn. */
function itemStringFields(it) {
  return {
    id: optionalStringField(it, 'id', 'Mã sản phẩm (id)', 80),
    productId: optionalStringField(it, 'productId', 'Mã sản phẩm (productId)', 80),
    variantId: optionalStringField(it, 'variantId', 'Mã variant (variantId)', 80),
    size: optionalStringField(it, 'size', 'Size', 40),
  };
}

/* ---------- Dữ liệu công khai ---------- */
async function setting(env, key, fallback) {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
  return row ? row.value : fallback;
}
async function bootstrap(env) {
  const cats = await env.DB.prepare('SELECT id,name,slug,parent,parent_id,sort FROM categories WHERE active=1 ORDER BY sort').all();
  const prods = await env.DB.prepare('SELECT * FROM products WHERE active=1 ORDER BY created_at,id').all();
  const slugs = dedupeProductSlugs(prods.results);
  const variantsByProduct = await loadVariants(env, prods.results);
  const flashSales = await loadFlashSales(env);
  const soldByProduct = await loadSoldQty(env);
  return {
    shopName: await setting(env, 'shopName', 'KENDOMART'),
    currency: 'VND',
    googleClientId: '',
    categories: cats.results,
    products: prods.results.map((p, i) => publicProduct(p, variantsByProduct.get(p.id) || [], slugs[i], flashSales, soldByProduct.get(p.id) || 0)),
    shippingFee: Number(await setting(env, 'shippingFee', 30000)),
    freeShipFrom: Number(await setting(env, 'freeShipFrom', 1500000)),
    bankInfo: await setting(env, 'bankInfo', ''),
    lowStockThreshold: await lowStockThreshold(env),
    loyalty: await loyaltyConfig(env),
    /* Combo đang bật (công khai để catalog/sản phẩm/giỏ gợi ý mua
       kèm; server vẫn tự tính lại khi preview/checkout). Chưa áp
       migration9 thì mảng rỗng, catalog chạy như trước. */
    bundleRules: await publicBundleRules(env),
    /* Giới thiệu bạn: mức thưởng công khai để trang tài khoản/
       đăng ký hiển thị đúng cấu hình hiện tại. */
    referral: await referralConfig(env),
    /* Analytics: chỉ ID đo lường (không phải secret), rỗng khi
       chưa cấu hình env GA_MEASUREMENT_ID/settings — frontend
       khi đó không tải script analytics nào kể cả khách đồng ý
       cookie. Không bao giờ bịa ID mặc định. */
    analytics: { gaMeasurementId: await gaMeasurementId(env) },
    serverNow: nowIso(),
  };
}
function publicProduct(p, variants, slug, flashSales, soldQty) {
  return { id: p.id, sku: p.sku, name: p.name, slug: slug || slugify(p.slug || p.name),
    category: p.category, brand: p.brand,
    price: p.price, salePrice: p.sale_price, stock: p.stock, sizes: p.sizes,
    imageUrl: safeImageUrl(p.image_url), description: p.description, badge: p.badge,
    createdAt: p.created_at || '', updatedAt: p.updated_at || '',
    soldQty: Number(soldQty) || 0,
    variants: (variants || []).map((v) => publicVariant(v, p.id, flashSales)) };
}
/* Lượt mua thật theo sản phẩm: tổng qty trong order_items của
   đơn không hủy. DB cũ chưa có bảng order_items/orders thì trả
   rỗng (hàng Mua nhiều ẩn), không làm bootstrap 500. */
async function loadSoldQty(env) {
  const map = new Map();
  try {
    const rows = await env.DB.prepare(
      `SELECT oi.product_id AS product_id, COALESCE(SUM(oi.qty),0) AS qty
       FROM order_items oi JOIN orders o ON o.code=oi.order_code
       WHERE o.order_status<>'cancelled'
       GROUP BY oi.product_id`).all();
    for (const r of rows.results) map.set(r.product_id, Number(r.qty) || 0);
  } catch { /* chưa có bảng đơn: không có lượt mua nào để hiện */ }
  return map;
}
function publicVariant(v, productId, flashSales) {
  /* price là giá thường (admin sửa sản phẩm dùng giá này, không bị
     flash ghi đè); flashPrice>0 là giá flash đang trong khung,
     frontend hiển thị giá gạch price -> flashPrice + đếm ngược
     tới flashEndsAt. Server checkout tự tính lại, không tin client. */
  const flash = flashSales ? flashForVariant(productId, v, flashSales) : null;
  return { id: v.id, productId: v.product_id, sku: v.sku, size: v.size || '',
    price: v.price, compareAt: v.compare_at || 0, stock: v.stock,
    reserved: v.reserved || 0, weight: v.weight || 0, active: v.active !== 0,
    flashPrice: flash ? flash.price : 0,
    flashEndsAt: flash ? flash.endsAt : '',
    flashSaleId: flash ? flash.saleId : '' };
}
/* Sản phẩm cũ chưa có variant: tự tạo variant mặc định từ giá/tồn
   hiện tại (id xác định 'var-<product_id>' nên chạy lại không trùng).
   SKU lấy từ products.sku; trùng SKU với sản phẩm khác thì thêm hậu tố. */
async function ensureDefaultVariant(env, prod) {
  const existing = await env.DB.prepare(
    'SELECT * FROM variants WHERE product_id=? ORDER BY created_at').bind(prod.id).all();
  if (existing.results.length) return existing.results;
  const price = prod.sale_price > 0 ? prod.sale_price : prod.price;
  const compareAt = prod.sale_price > 0 ? prod.price : 0;
  const baseSku = clean(prod.sku, 60) || ('P-' + prod.id);
  const sizes = String(prod.sizes || '').split(',').map(x => x.trim()).filter(Boolean);
  for (const sku of [baseSku, baseSku + '-' + String(prod.id).slice(0, 6), baseSku + '-' + prod.id]) {
    let res;
    try {
      res = await env.DB.prepare(`INSERT OR IGNORE INTO variants
        (id,product_id,sku,size,price,compare_at,stock,reserved,weight,active,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,0,0,1,?,?)`)
        .bind('var-' + prod.id, prod.id, sku, sizes.length === 1 ? sizes[0] : '',
          price, compareAt, prod.stock || 0, nowIso(), nowIso()).run();
    } catch (e) {
      /* INSERT OR IGNORE không nuốt RAISE(ABORT) của trigger guard
         chéo: sản phẩm legacy (products.sku trùng variant của sản
         phẩm khác từ trước migration6) chạm sku_cross_conflict ở
         SKU gốc — chuyển sang SKU hậu tố như đường unique cũ,
         không làm bootstrap/đọc catalog thành 500. Đường admin
         lưu sản phẩm mới không tới đây với SKU va chạm vì index
         products.sku/trigger đã chặn ngay câu ghi products. */
      if (isSkuConflictError(e) || isUniqueError(e)) continue;
      throw e;
    }
    if (res.meta && res.meta.changes === 1) break;
  }
  const rows = await env.DB.prepare(
    'SELECT * FROM variants WHERE product_id=? ORDER BY created_at').bind(prod.id).all();
  return rows.results;
}
async function loadVariants(env, products) {
  const map = new Map();
  if (!products.length) return map;
  const rows = await env.DB.prepare('SELECT * FROM variants ORDER BY created_at').all();
  for (const v of rows.results) {
    if (!map.has(v.product_id)) map.set(v.product_id, []);
    map.get(v.product_id).push(v);
  }
  for (const p of products) {
    if (!map.has(p.id) || !map.get(p.id).length) map.set(p.id, await ensureDefaultVariant(env, p));
  }
  return map;
}
/* Đồng bộ products.price/sale_price/stock/sizes từ variants để catalog
   cũ (chưa đọc variants) không vỡ: price = giá gạch cao nhất (hoặc giá
   bán cao nhất), sale_price = giá bán thấp nhất nếu thấp hơn price,
   stock = tổng tồn variant đang bán, sizes = danh sách size. */
async function syncProductFromVariants(env, productId, at) {
  const rows = await env.DB.prepare(
    'SELECT * FROM variants WHERE product_id=? ORDER BY created_at').bind(productId).all();
  const vs = rows.results;
  if (!vs.length) return;
  const act = vs.filter(v => v.active !== 0);
  const pool = act.length ? act : vs;
  const price = Math.max(...pool.map(v => Math.max(v.price, v.compare_at || 0)));
  const minPrice = Math.min(...pool.map(v => v.price));
  const stock = act.reduce((sum, v) => sum + Math.max(0, v.stock || 0), 0);
  const sizes = [...new Set(pool.map(v => v.size).filter(Boolean))].join(',');
  await env.DB.prepare(
    'UPDATE products SET price=?,sale_price=?,stock=?,sizes=?,updated_at=? WHERE id=?')
    .bind(price, minPrice < price ? minPrice : 0, stock, sizes,
      at || nowIso(), productId).run();
}

/* ---------- Tài khoản và phân quyền ---------- */
async function hashPassword(password, saltHex) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const salt = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  return { salt: bytesToHex(salt), hash: bytesToHex(new Uint8Array(bits)) };
}
function bytesToHex(b) { return [...b].map(x => x.toString(16).padStart(2, '0')).join(''); }
function hexToBytes(h) { return new Uint8Array(h.match(/../g).map(x => parseInt(x, 16))); }
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return bytesToHex(new Uint8Array(digest));
}
function publicUser(u) {
  /* email_verified thiếu (chưa áp migration6) coi như chưa xác
     thực, hiện rõ unverified thay vì bịa là đã xác thực. */
  const verified = Number(u.email_verified || 0) === 1;
  return { email: u.email, name: u.name, role: u.role, phone: u.phone, address: u.address,
    referralCode: u.referral_code || '',
    emailVerified: verified,
    emailVerificationStatus: verified ? 'verified' : 'unverified' };
}
async function issueSession(env, user) {
  const token = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  const expires = new Date(Date.now() + 7 * 864e5).toISOString();
  await env.DB.prepare('INSERT INTO sessions(token_hash,email,expires_at) VALUES(?,?,?)')
    .bind(await sha256Hex(token), user.email, expires).run();
  return { sessionToken: token, user: publicUser(user), permissions: PERMISSIONS[user.role] || [] };
}
async function register(env, data, request) {
  const email = optionalStringField(data, 'email', 'Email', 160).toLowerCase();
  const name = textField(data, 'name', 'Họ tên', 120);
  const password = secretField(data, 'password', 'Mật khẩu');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw httpError(400, 'Email không hợp lệ.');
  if (password.length < 8) throw httpError(400, 'Mật khẩu tối thiểu 8 ký tự.');
  const existing = await env.DB.prepare('SELECT email FROM users WHERE email=?').bind(email).first();
  if (existing) throw httpError(409, 'Email đã đăng ký. Hãy đăng nhập.');
  /* Mã giới thiệu (giai đoạn 9, tùy chọn): nhập tay ở form đăng ký
     hoặc ?ref= trên link chia sẻ (frontend điền sẵn). Mã sai/không
     tồn tại/tự giới thiệu/vòng lặp -> 400 rõ ràng TRƯỚC khi tạo
     tài khoản, không âm thầm bỏ mã. Chưa áp migration9 mà gửi mã
     thì 501 rõ; không gửi mã thì đăng ký chạy như trước. */
  const referralCodeRaw = optionalStringField(data, 'referralCode', 'Mã giới thiệu', 40) ||
    optionalStringField(data, 'ref', 'Mã giới thiệu', 40);
  let referrer = null;
  if (referralCodeRaw) {
    referrer = await resolveReferrer(env, referralCodeRaw, email);
  }
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
  // Tài khoản đầu tiên của bản test là owner. Đăng ký owner ngay sau khi deploy,
  // trước khi chia sẻ link shop cho người khác.
  const role = Number(count.n) === 0 ? 'owner' : 'customer';
  const { salt, hash } = await hashPassword(password);
  /* email_verified=0 lúc đăng ký (giai đoạn 6): chưa cấu hình mail
     cũng không chặn đăng ký/đăng nhập, trạng thái unverified hiện
     rõ ở tài khoản/quản trị tới khi bấm link xác thực. Chưa áp
     migration6 (chưa có cột) thì đăng ký theo đường cũ. */
  let verificationReady = true;
  /* Mã giới thiệu của chính tài khoản mới: sinh ngẫu nhiên duy
     nhất ngay lúc đăng ký (kiểm trùng trước, unique index ở DB là
     cổng cuối). Chưa áp migration9 (chưa có cột) thì bỏ qua, mã
     sinh lười sau khi áp migration qua /me hoặc trang tài khoản. */
  let ownReferralCode = '';
  try { ownReferralCode = await freshReferralCode(env); }
  catch (e) { if (!isMissingStage9Error(e)) throw e; }
  let inserted = false;
  for (let attempt = 0; attempt < 5 && !inserted; attempt++) {
    try {
      await env.DB.prepare(`INSERT INTO users(email,name,role,phone,address,status,password_salt,password_hash,created_at,last_login_at,email_verified,referral_code)
        VALUES(?,?,?,?,?,'active',?,?,?,?,0,?)`)
        .bind(email, name || email, role, '', '', salt, hash, nowIso(), nowIso(),
          ownReferralCode).run();
      inserted = true;
    } catch (e) {
      if (/no such column:.*referral_code|has no column named referral_code/
          .test(e.message || '') &&
          !/email_verified/.test(e.message || '')) {
        /* Đã migration6, chưa migration9: giữ email_verified, chỉ
           bỏ mã giới thiệu (sinh lười sau khi áp migration9). */
        await env.DB.prepare(`INSERT INTO users(email,name,role,phone,address,status,password_salt,password_hash,created_at,last_login_at,email_verified)
          VALUES(?,?,?,?,?,'active',?,?,?,?,0)`)
          .bind(email, name || email, role, '', '', salt, hash, nowIso(), nowIso()).run();
        ownReferralCode = '';
        inserted = true;
        break;
      }
      if (/no such column:.*email_verified|has no column named email_verified/
          .test(e.message || '')) {
        /* DB chưa đủ cột giai đoạn 6: rơi xuống đường insert cũ
           bên dưới, đăng ký không vỡ vì migration chưa áp. */
        verificationReady = false;
        break;
      }
      if (ownReferralCode && isUniqueError(e) &&
          /referral_code/.test(e.message || '')) {
        /* Mã vừa sinh va chạm race với đăng ký khác: sinh mã mới
           thử lại, không trả 409 oan cho khách. */
        ownReferralCode = await freshReferralCode(env);
        continue;
      }
      throw e;
    }
  }
  if (!inserted) {
    await env.DB.prepare(`INSERT INTO users(email,name,role,phone,address,status,password_salt,password_hash,created_at,last_login_at)
      VALUES(?,?,?,?,?,'active',?,?,?,?)`)
      .bind(email, name || email, role, '', '', salt, hash, nowIso(), nowIso()).run();
    ownReferralCode = '';
  }
  if (referrer) {
    /* Gắn quan hệ giới thiệu đúng một lần (UNIQUE referee_email):
       race/đăng ký lặp không tạo hai dòng, thưởng chỉ xét ở đơn
       đầu tiên delivered. Lỗi ghi quan hệ không hủy tài khoản
       vừa tạo nhưng phải lộ rõ qua audit để xử lý tay. */
    try {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO referrals
           (id,referrer_email,referee_email,code,status,created_at)
         VALUES(?,?,?,?,'pending',?)`)
        .bind(crypto.randomUUID(), referrer.email, email,
          referrer.referral_code, nowIso()).run();
      await audit(env, email, 'referral.attach', referrer.referral_code,
        'referrer=' + referrer.email);
    } catch (e) {
      await audit(env, email, 'referral.attach_failed',
        referrer.referral_code, String(e.message || e).slice(0, 200));
    }
  }
  await audit(env, email, 'auth.register', email, role);
  const user = await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(email).first();
  const session = await issueSession(env, user);
  session.cart = await mergeGuestCart(env, user.email, guestCartSessionId(request, data));
  session.emailVerified = false;
  session.emailVerificationStatus = 'unverified';
  session.mailConfigured = mailConfigured(env);
  session.referralCode = ownReferralCode;
  session.referredBy = referrer ? referrer.referral_code : '';
  session.verificationMailSent = false;
  session.verificationMailQueued = false;
  if (verificationReady) {
    /* Gửi link xác thực qua mail abstraction: đã cấu hình thì gửi
       ngay, chưa cấu hình/gửi lỗi thì vào hàng đợi mail (không
       mất mail, không chặn đăng ký). Lỗi hệ thống ở bước này
       không hủy tài khoản vừa tạo: khách gửi lại link sau. */
    try {
      const sent = await sendVerificationMail(env, request, email);
      session.verificationMailSent = !!sent.sent;
      session.verificationMailQueued = !!sent.queued;
    } catch { /* tài khoản giữ unverified, resend được */ }
  }
  return session;
}
async function login(env, data, request) {
  const email = optionalStringField(data, 'email', 'Email', 160).toLowerCase();
  const password = secretField(data, 'password', 'Mật khẩu');
  const rlKey = 'login:' + clientIp(env, request) + ':' + email;
  if (await rateExceeded(env, rlKey, 10, 900)) throw rateLimitError();
  /* Lượt đăng nhập thất bại tính nguyên tử: race nhiều request sai
     mật khẩu song song cũng chỉ tối đa 10 lượt được tính/15 phút,
     request thất bại vượt trần nhận 429 thay vì 401. Đăng nhập
     đúng không tính lượt. */
  const failLogin = async () => {
    if (!await rateConsume(env, rlKey, 10, 900)) throw rateLimitError();
    throw httpError(401, 'Email hoặc mật khẩu không đúng.');
  };
  const user = await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(email).first();
  if (!user) await failLogin();
  if (user.status === 'blocked') throw httpError(403, 'Tài khoản đã bị khóa. Liên hệ shop.');
  const { hash } = await hashPassword(password, user.password_salt);
  if (hash !== user.password_hash) await failLogin();
  await env.DB.prepare('UPDATE users SET last_login_at=? WHERE email=?').bind(nowIso(), email).run();
  await audit(env, email, 'auth.login', email, user.role);
  const session = await issueSession(env, user);
  session.cart = await mergeGuestCart(env, user.email, guestCartSessionId(request, data));
  return session;
}
async function currentUser(env, request, permission) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) throw httpError(401, 'Bạn cần đăng nhập.');
  const session = await env.DB.prepare('SELECT email,expires_at FROM sessions WHERE token_hash=?')
    .bind(await sha256Hex(token)).first();
  if (!session || new Date(session.expires_at).getTime() < Date.now()) {
    throw httpError(401, 'Phiên đăng nhập đã hết hạn. Đăng nhập lại.');
  }
  const user = await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(session.email).first();
  if (!user || user.status === 'blocked') throw httpError(403, 'Tài khoản không còn hiệu lực.');
  if (permission && !can(user.role, permission)) {
    throw httpError(403, `Vai trò ${user.role} không có quyền ${permission}.`);
  }
  return user;
}
async function optionalUser(env, request) {
  try { return await currentUser(env, request, null); } catch { return null; }
}
async function me(env, request) {
  const user = await currentUser(env, request, null);
  /* Sinh lười mã giới thiệu cho tài khoản cũ chưa có mã (backfill
     migration9 là đường chính; đường này đỡ tài khoản lọt lưới).
     Chưa áp migration9 thì bỏ qua, /me chạy như trước. */
  const code = await ensureReferralCode(env, user).catch(() => '');
  if (code) user.referral_code = code;
  return { user: publicUser(user), permissions: PERMISSIONS[user.role] || [] };
}
async function logout(env, request) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256Hex(token)).run();
  return { ok: true };
}
async function updateProfile(env, request, data) {
  const user = await currentUser(env, request, 'profile.own');
  await env.DB.prepare('UPDATE users SET name=?,phone=?,address=? WHERE email=?')
    .bind(textField(data, 'name', 'Họ tên', 120),
      textField(data, 'phone', 'Số điện thoại', 30),
      textField(data, 'address', 'Địa chỉ', 300), user.email).run();
  return { ok: true };
}

/* ---------- Gửi mail + hàng đợi thử lại (giai đoạn 5+6) ----------
   Provider duy nhất hiện nối là Resend qua HTTPS API, cấu hình bằng
   biến môi trường RESEND_API_KEY (secret) + MAIL_FROM (địa chỉ gửi
   thuộc domain đã xác thực ở Resend, dạng "KENDOMART <shop@domain>"
   hoặc email trần). Thiếu một trong hai -> mailConfigured:false.
   sendMail KHÔNG BAO GIỜ throw và không log nội dung mail: đã cấu
   hình thì thử gửi ngay; gửi lỗi hoặc chưa cấu hình thì ghi vào
   mail_queue (migration6) để cron gửi lại với backoff thay vì mất
   mail, trả {sent:false, queued:true}. Chưa áp migration6 (chưa
   có bảng mail_queue) thì queued:false, luồng chính không vỡ.
   Thân mail chờ gửi trong mail_queue có thể chứa link đặt lại mật
   khẩu/xác thực email nên D1 phải được bảo vệ như dữ liệu nhạy
   cảm; body/html bị xóa khi mail sent hoặc failed hẳn, audit/log
   không bao giờ chứa thân mail hay token. */
function mailConfigured(env) {
  return !!(env && typeof env.RESEND_API_KEY === 'string' &&
    env.RESEND_API_KEY.trim() && typeof env.MAIL_FROM === 'string' &&
    env.MAIL_FROM.trim());
}
function escapeHtmlMail(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
/* Gốc URL công khai cho link trong mail: env SITE_URL (nếu đặt và là
   http(s) hợp lệ) thắng, không thì origin của chính request. */
function siteOrigin(env, request) {
  const configured = env && typeof env.SITE_URL === 'string'
    ? env.SITE_URL.trim() : '';
  if (configured) {
    try {
      const u = new URL(configured);
      if (u.protocol === 'https:' || u.protocol === 'http:') return u.origin;
    } catch { /* SITE_URL hỏng: rơi xuống origin request */ }
  }
  try { return new URL(request.url).origin; } catch { return ''; }
}
/* Gửi thẳng qua provider, không qua hàng đợi. Trả {sent, error}
   với error là mã chung (not_configured/invalid_recipient/
   provider_error), không kèm payload/secret. */
async function sendMailDirect(env, { to, subject, text, html }) {
  if (!mailConfigured(env)) return { sent: false, error: 'not_configured' };
  const recipient = clean(to, 160).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(recipient)) {
    return { sent: false, error: 'invalid_recipient' };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    let res;
    try {
      res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + env.RESEND_API_KEY.trim(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: env.MAIL_FROM.trim(),
          to: [recipient],
          subject,
          text,
          html,
        }),
        signal: controller.signal,
      });
    } finally { clearTimeout(timer); }
    return res && res.ok
      ? { sent: true, error: '' }
      : { sent: false, error: 'provider_error' };
  } catch {
    /* Không log lỗi kèm payload (thân mail chứa link reset). */
    return { sent: false, error: 'provider_error' };
  }
}
/* Ghi mail vào hàng đợi thử lại. Trả id dòng queue hoặc null khi
   địa chỉ không hợp lệ/chưa có bảng mail_queue (chưa migration6)
   /DB lỗi: enqueue là best-effort, không làm hỏng luồng chính. */
async function enqueueMail(env, { to, subject, text, html }, lastError) {
  const recipient = clean(to, 160).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(recipient)) return null;
  try {
    const now = nowIso();
    const res = await env.DB.prepare(
      `INSERT INTO mail_queue("to",subject,body,html,status,attempts,
         next_attempt_at,last_error,created_at,updated_at,sent_at)
       VALUES(?,?,?,?,'pending',0,?,?,?,?,NULL)`)
      .bind(recipient, clean(subject, 300), String(text || ''),
        String(html || ''), now, clean(lastError || '', 120), now, now)
      .run();
    return res && res.meta && res.meta.last_row_id
      ? res.meta.last_row_id : true;
  } catch { return null; }
}
async function sendMail(env, message) {
  const configured = mailConfigured(env);
  if (configured) {
    const direct = await sendMailDirect(env, message);
    if (direct.sent) return { configured: true, sent: true, queued: false };
    if (direct.error === 'invalid_recipient') {
      return { configured: true, sent: false, queued: false };
    }
    const queuedId = await enqueueMail(env, message, direct.error);
    return { configured: true, sent: false, queued: !!queuedId };
  }
  const queuedId = await enqueueMail(env, message, 'not_configured');
  return { configured: false, sent: false, queued: !!queuedId };
}
/* POST /api/admin/mail-queue/process — cron gửi lại mail chờ.
   Xác thực như cron hết hạn đơn: header X-Cron-Secret khớp env
   CRON_SECRET, hoặc owner/admin đăng nhập gọi tay. Mỗi lượt xử lý
   tối đa 50 mail đến hạn (body {limit} 1-50, mặc định 20). Chưa
   cấu hình mail thì không đốt lượt thử: trả mailConfigured:false,
   mail giữ pending tới khi cấu hình xong. Backoff sau mỗi lần
   gửi lỗi: 1, 2, 4, 8 phút (trần 60 phút); đủ 5 lần thử thì
   failed hẳn và xóa body/html. Chiếm mail nguyên tử bằng UPDATE
   có điều kiện attempts/next_attempt_at + lease 5 phút nên hai
   lượt cron song song không gửi trùng một mail. */
const MAIL_QUEUE_MAX_ATTEMPTS = 5;
function mailBackoffMs(attempts) {
  return Math.min(3600e3, 60e3 * Math.pow(2, Math.max(0, attempts - 1)));
}
async function processMailQueue(env, request) {
  const actor = await requireCronOrAdmin(env, request, null);
  let limit = 20;
  const data = await body(request);
  if (data && data.limit !== undefined) {
    if (!Number.isInteger(data.limit) || data.limit < 1 || data.limit > 50) {
      throw httpError(400, 'limit phải là số nguyên từ 1 đến 50.');
    }
    limit = data.limit;
  }
  if (!mailConfigured(env)) {
    const pending = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM mail_queue WHERE status='pending'").first();
    return { ok: true, mailConfigured: false, processed: 0, sent: 0,
      retried: 0, failed: 0, pending: Number(pending.n || 0),
      message: 'Chưa cấu hình RESEND_API_KEY/MAIL_FROM nên hàng đợi mail chưa gửi được; mail vẫn chờ pending.' };
  }
  const now = nowIso();
  const due = await env.DB.prepare(
    `SELECT * FROM mail_queue WHERE status='pending'
       AND (next_attempt_at IS NULL OR next_attempt_at<=?)
     ORDER BY id LIMIT ?`).bind(now, limit).all();
  let sent = 0, retried = 0, failed = 0, skipped = 0;
  for (const row of due.results) {
    const attempts = Number(row.attempts || 0) + 1;
    const lease = new Date(Date.now() + 5 * 60e3).toISOString();
    const claim = await env.DB.prepare(
      `UPDATE mail_queue SET attempts=?,next_attempt_at=?,updated_at=?
       WHERE id=? AND status='pending' AND attempts=?
         AND (next_attempt_at IS NULL OR next_attempt_at<=?)`)
      .bind(attempts, lease, nowIso(), row.id,
        Number(row.attempts || 0), now).run();
    if (!claim.meta || claim.meta.changes !== 1) { skipped++; continue; }
    const direct = await sendMailDirect(env, {
      to: row.to, subject: row.subject, text: row.body, html: row.html,
    });
    if (direct.sent) {
      await env.DB.prepare(
        `UPDATE mail_queue SET status='sent',body='',html='',
           last_error='',sent_at=?,updated_at=? WHERE id=?`)
        .bind(nowIso(), nowIso(), row.id).run();
      sent++;
    } else if (attempts >= MAIL_QUEUE_MAX_ATTEMPTS ||
        direct.error === 'invalid_recipient') {
      await env.DB.prepare(
        `UPDATE mail_queue SET status='failed',body='',html='',
           last_error=?,updated_at=? WHERE id=?`)
        .bind(direct.error || 'provider_error', nowIso(), row.id).run();
      failed++;
    } else {
      const next = new Date(Date.now() + mailBackoffMs(attempts)).toISOString();
      await env.DB.prepare(
        `UPDATE mail_queue SET status='pending',next_attempt_at=?,
           last_error=?,updated_at=? WHERE id=?`)
        .bind(next, direct.error || 'provider_error', nowIso(), row.id).run();
      retried++;
    }
  }
  const pending = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM mail_queue WHERE status='pending'").first();
  await audit(env, actor, 'mail_queue.process', '',
    'processed=' + (sent + retried + failed) + ' sent=' + sent +
    ' retried=' + retried + ' failed=' + failed + ' skipped=' + skipped);
  return { ok: true, mailConfigured: true,
    processed: sent + retried + failed, sent, retried, failed, skipped,
    pending: Number(pending.n || 0) };
}
/* Email xác nhận đơn cho khách (best-effort sau khi đơn đã commit):
   đơn có email thì gửi ngay khi đã cấu hình mail, chưa cấu hình/
   gửi lỗi thì vào hàng đợi mail; mọi lỗi đều nuốt. */
async function sendOrderConfirmationMail(env, request, order) {
  if (!order.email) return;
  const origin = siteOrigin(env, request);
  const money = (n) => Number(n || 0).toLocaleString('vi-VN') + '₫';
  const lines = order.lines.map((l) =>
    '- ' + l.name + (l.size ? ' (size ' + l.size + ')' : '') +
    ' × ' + l.qty + ': ' + money(l.unitPrice * l.qty));
  const payText = order.paymentMethod === 'bank'
    ? 'Chuyển khoản ngân hàng (đơn giữ hàng 30 phút, quá hạn chưa thanh toán sẽ tự hủy).'
    : 'Thanh toán khi nhận hàng (COD).';
  const trackUrl = origin ? origin + '/track.html' : '';
  const text = [
    'KENDOMART cảm ơn bạn đã đặt hàng.',
    '',
    'Mã đơn: ' + order.code,
    ...lines,
    'Tạm tính: ' + money(order.subtotal),
    ...(order.discount ? ['Giảm giá: -' + money(order.discount)] : []),
    'Phí giao hàng: ' + money(order.shippingFee),
    'Tổng thanh toán: ' + money(order.total),
    'Phương thức: ' + payText,
    ...(trackUrl ? ['', 'Tra trạng thái đơn bằng mã đơn và số điện thoại: ' + trackUrl] : []),
  ].join('\n');
  const html = '<p>KENDOMART cảm ơn bạn đã đặt hàng.</p>' +
    '<p>Mã đơn: <b>' + escapeHtmlMail(order.code) + '</b></p><ul>' +
    order.lines.map((l) => '<li>' + escapeHtmlMail(l.name) +
      (l.size ? ' (size ' + escapeHtmlMail(l.size) + ')' : '') +
      ' × ' + l.qty + ': ' + money(l.unitPrice * l.qty) + '</li>').join('') +
    '</ul><p>Tổng thanh toán: <b>' + money(order.total) + '</b><br>' +
    escapeHtmlMail(payText) + '</p>' +
    (trackUrl ? '<p>Tra trạng thái đơn bằng mã đơn và số điện thoại: ' +
      '<a href="' + escapeHtmlMail(trackUrl) + '">' +
      escapeHtmlMail(trackUrl) + '</a></p>' : '');
  await sendMail(env, {
    to: order.email,
    subject: 'KENDOMART — Xác nhận đơn ' + order.code,
    text, html,
  });
}

/* ---------- Quên mật khẩu ----------
   Token ngẫu nhiên 32 byte, DB chỉ lưu SHA-256 của token, hạn 1 giờ,
   dùng một lần. Đã cấu hình RESEND_API_KEY + MAIL_FROM thì gửi link
   reset.html?token=<token> qua Resend; chưa cấu hình/gửi lỗi thì
   mail vào hàng đợi thử lại (link reset hạn 1 giờ nên hàng đợi
   chỉ hữu ích khi mail được cấu hình/gửi lại trong hạn đó) và
   vẫn trả mailConfigured:false trung thực. Lỗi gửi mail không làm
   hỏng luồng forgot (vẫn ok, không lộ email tồn tại). Luôn trả ok dù
   email có tồn tại hay không để không lộ danh sách tài khoản. */
async function forgotPassword(env, data, request) {
  const email = optionalStringField(data, 'email', 'Email', 160).toLowerCase();
  const rlKey = 'forgot:' + clientIp(env, request) + ':' + email;
  const reservation = await rateConsume(env, rlKey, 5, 3600);
  if (!reservation) throw rateLimitError();
  try {
    const user = email
      ? await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(email).first() : null;
    if (user && user.status !== 'blocked') {
      const token = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
      const tokenId = crypto.randomUUID();
      /* Chèn token mới + vô hiệu mọi token cũ trong cùng batch.
         Câu vô hiệu chỉ đụng token có rowid NHỎ HƠN token vừa
         chèn (rowid tăng theo thứ tự chèn thật): race nhiều
         forgot song song, kể cả khi không có batch/transaction
         và các câu xen kẽ nhau, token chèn sau cùng vô hiệu
         tất cả token trước nó, còn token chèn trước không bao
         giờ vô hiệu được token chèn sau -> cuối cùng đúng một
         token còn hiệu lực. (Thứ tự UPDATE-trước-INSERT hay
         INSERT-rồi-vô-hiệu-tất-cả đều để lại 0 hoặc 2 token
         khi xen kẽ.) */
      await runBatch(env, [
        env.DB.prepare(`INSERT INTO password_resets(id,user_id,token_hash,expires_at,used_at,created_at)
          VALUES(?,?,?,?,NULL,?)`)
          .bind(tokenId, email, await sha256Hex(token),
            new Date(Date.now() + 3600e3).toISOString(), nowIso()),
        env.DB.prepare(`UPDATE password_resets SET used_at=?
          WHERE user_id=? AND used_at IS NULL AND id<>?
            AND rowid < (SELECT rowid FROM password_resets WHERE id=?)`)
          .bind(nowIso(), email, tokenId, tokenId),
      ]);
      /* Gửi link reset qua Resend khi đã cấu hình mail. Token gốc
         chỉ nằm trong thân mail: không ghi log, không lưu DB (chỉ
         hash ở trên), không trả về client, audit chỉ ghi cờ
         configured/sent. Gửi hỏng vẫn ok (khách thử lại sau). */
      const configured = mailConfigured(env);
      let mailSent = false;
      let mailQueued = false;
      {
        const origin = siteOrigin(env, request);
        const resetUrl = origin + '/reset.html?token=' +
          encodeURIComponent(token);
        const sent = await sendMail(env, {
          to: email,
          subject: 'KENDOMART — Đặt lại mật khẩu',
          text: 'Bạn vừa yêu cầu đặt lại mật khẩu tài khoản KENDOMART.\n\n' +
            'Mở liên kết sau trong vòng 1 giờ để đặt mật khẩu mới:\n' +
            resetUrl + '\n\nLiên kết chỉ dùng một lần. ' +
            'Nếu bạn không yêu cầu, hãy bỏ qua email này.',
          html: '<p>Bạn vừa yêu cầu đặt lại mật khẩu tài khoản KENDOMART.</p>' +
            '<p><a href="' + escapeHtmlMail(resetUrl) + '">' +
            'Đặt lại mật khẩu</a> (liên kết hết hạn sau 1 giờ, ' +
            'chỉ dùng một lần).</p>' +
            '<p>Nếu bạn không yêu cầu, hãy bỏ qua email này.</p>',
        });
        mailSent = sent.sent;
        mailQueued = !!sent.queued;
      }
      await audit(env, email, 'auth.forgot', email,
        'mailConfigured=' + configured + ' mailSent=' + mailSent +
        ' mailQueued=' + mailQueued);
    }
  } catch (e) {
    /* Lỗi hệ thống (vd insert password_resets hỏng) không ăn lượt
       forgot của khách: hoàn lượt rồi mới trả lỗi. Email không
       tồn tại/bị khóa vẫn tính lượt như cũ (không lộ tài khoản). */
    await rateRefund(env, reservation);
    throw e;
  }
  return { ok: true, mailConfigured: mailConfigured(env),
    message: 'Nếu email đã đăng ký, liên kết đặt lại mật khẩu sẽ được gửi tới hộp thư đó.' };
}
async function resetPassword(env, data) {
  const token = optionalStringField(data, 'token', 'Token đặt lại mật khẩu', 200);
  const password = secretField(data, 'password', 'Mật khẩu');
  if (password.length < 8) throw httpError(400, 'Mật khẩu tối thiểu 8 ký tự.');
  const invalid = () => httpError(400, 'Liên kết đặt lại mật khẩu không hợp lệ, đã hết hạn hoặc đã được dùng.');
  if (!token) throw invalid();
  const row = await env.DB.prepare('SELECT * FROM password_resets WHERE token_hash=?')
    .bind(await sha256Hex(token)).first();
  if (!row || row.used_at || new Date(row.expires_at).getTime() < Date.now()) throw invalid();
  /* Chiếm token nguyên tử: hai request cùng token chỉ một request thắng. */
  const claim = await env.DB.prepare(
    'UPDATE password_resets SET used_at=? WHERE id=? AND used_at IS NULL AND expires_at>?')
    .bind(nowIso(), row.id, nowIso()).run();
  if (!claim.meta || claim.meta.changes !== 1) throw invalid();
  const { salt, hash } = await hashPassword(password);
  await env.DB.prepare('UPDATE users SET password_salt=?,password_hash=? WHERE email=?')
    .bind(salt, hash, row.user_id).run();
  /* Hủy mọi phiên cũ + các token reset còn lại của tài khoản. */
  await env.DB.prepare('DELETE FROM sessions WHERE email=?').bind(row.user_id).run();
  await env.DB.prepare(
    'UPDATE password_resets SET used_at=? WHERE user_id=? AND used_at IS NULL')
    .bind(nowIso(), row.user_id).run();
  await audit(env, row.user_id, 'auth.reset', row.user_id, 'sessions revoked');
  return { ok: true };
}

/* ---------- Xác thực email đăng ký (giai đoạn 6) ----------
   Token ngẫu nhiên 32 byte, DB chỉ lưu SHA-256 (email_verifications),
   hạn 24 giờ, dùng một lần; token mới vô hiệu token cũ chưa dùng
   (cùng cơ chế rowid như quên mật khẩu). Đăng ký không bị chặn khi
   chưa cấu hình mail/chưa xác thực: users.email_verified=0, trạng
   thái unverified hiện ở tài khoản/quản trị, đăng nhập vẫn bình
   thường. Gửi lại link có rate limit và luôn trả ok chung chung,
   không lộ email có tồn tại/đã xác thực hay không. */
async function sendVerificationMail(env, request, email) {
  const token = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  const tokenId = crypto.randomUUID();
  await runBatch(env, [
    env.DB.prepare(`INSERT INTO email_verifications(id,user_id,token_hash,expires_at,used_at,created_at)
      VALUES(?,?,?,?,NULL,?)`)
      .bind(tokenId, email, await sha256Hex(token),
        new Date(Date.now() + 24 * 3600e3).toISOString(), nowIso()),
    env.DB.prepare(`UPDATE email_verifications SET used_at=?
      WHERE user_id=? AND used_at IS NULL AND id<>?
        AND rowid < (SELECT rowid FROM email_verifications WHERE id=?)`)
      .bind(nowIso(), email, tokenId, tokenId),
  ]);
  const origin = siteOrigin(env, request);
  const verifyUrl = origin + '/verify.html?token=' +
    encodeURIComponent(token);
  const sent = await sendMail(env, {
    to: email,
    subject: 'KENDOMART — Xác thực email tài khoản',
    text: 'Cảm ơn bạn đã đăng ký tài khoản KENDOMART.\n\n' +
      'Mở liên kết sau trong vòng 24 giờ để xác thực email:\n' +
      verifyUrl + '\n\nLiên kết chỉ dùng một lần. ' +
      'Nếu bạn không đăng ký, hãy bỏ qua email này.',
    html: '<p>Cảm ơn bạn đã đăng ký tài khoản KENDOMART.</p>' +
      '<p><a href="' + escapeHtmlMail(verifyUrl) + '">' +
      'Xác thực email</a> (liên kết hết hạn sau 24 giờ, ' +
      'chỉ dùng một lần).</p>' +
      '<p>Nếu bạn không đăng ký, hãy bỏ qua email này.</p>',
  });
  await audit(env, email, 'auth.verify_email_send', email,
    'mailConfigured=' + mailConfigured(env) + ' mailSent=' + sent.sent +
    ' mailQueued=' + !!sent.queued);
  return sent;
}
async function verifyEmail(env, data) {
  const token = optionalStringField(data, 'token', 'Token xác thực email', 200);
  const invalid = () => httpError(400,
    'Liên kết xác thực email không hợp lệ, đã hết hạn hoặc đã được dùng. Hãy yêu cầu gửi lại liên kết mới.');
  if (!token) throw invalid();
  const row = await env.DB.prepare(
    'SELECT * FROM email_verifications WHERE token_hash=?')
    .bind(await sha256Hex(token)).first();
  if (!row || row.used_at ||
      new Date(row.expires_at).getTime() < Date.now()) throw invalid();
  /* Chiếm token nguyên tử: hai request cùng token chỉ một thắng,
     token dùng lại/hết hạn đều bị chặn ở đây. */
  const claim = await env.DB.prepare(
    'UPDATE email_verifications SET used_at=? WHERE id=? AND used_at IS NULL AND expires_at>?')
    .bind(nowIso(), row.id, nowIso()).run();
  if (!claim.meta || claim.meta.changes !== 1) throw invalid();
  const upd = await env.DB.prepare(
    'UPDATE users SET email_verified=1 WHERE email=?')
    .bind(row.user_id).run();
  if (!upd.meta || upd.meta.changes !== 1) throw invalid();
  await env.DB.prepare(
    'UPDATE email_verifications SET used_at=? WHERE user_id=? AND used_at IS NULL')
    .bind(nowIso(), row.user_id).run();
  await audit(env, row.user_id, 'auth.verify_email', row.user_id, 'verified');
  return { ok: true, emailVerified: true,
    emailVerificationStatus: 'verified',
    message: 'Email đã được xác thực. Cảm ơn bạn.' };
}
async function resendVerification(env, data, request) {
  const email = optionalStringField(data, 'email', 'Email', 160).toLowerCase();
  const rlKey = 'resend-verify:' + clientIp(env, request) + ':' + email;
  const reservation = await rateConsume(env, rlKey, 5, 3600);
  if (!reservation) throw rateLimitError();
  try {
    const user = email
      ? await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(email).first()
      : null;
    if (user && user.status !== 'blocked' &&
        Number(user.email_verified || 0) !== 1) {
      await sendVerificationMail(env, request, email);
    }
  } catch (e) {
    /* Chưa áp migration6: vẫn trả ok chung chung như email không
       tồn tại, không lộ tài khoản qua lỗi 501 ở riêng đường này. */
    if (/no such table: (email_verifications|mail_queue)/.test(e.message || '')) {
      return { ok: true, mailConfigured: mailConfigured(env),
        message: 'Nếu email đã đăng ký và chưa xác thực, liên kết xác thực mới sẽ được gửi tới hộp thư đó.' };
    }
    /* Lỗi hệ thống không ăn lượt gửi lại; email không tồn tại/đã
       xác thực vẫn tính lượt và trả ok như nhau (không lộ). */
    await rateRefund(env, reservation);
    throw e;
  }
  return { ok: true, mailConfigured: mailConfigured(env),
    message: 'Nếu email đã đăng ký và chưa xác thực, liên kết xác thực mới sẽ được gửi tới hộp thư đó.' };
}

/* ---------- Đơn hàng ---------- */
/* Giá luôn tính phía server từ DB; client chỉ gửi id, size, qty, coupon.
   Không tin bất kỳ giá/tổng nào frontend gửi lên. */
async function priceLines(env, items) {
  if (!Array.isArray(items) || !items.length) throw httpError(400, 'Giỏ hàng trống.');
  const merged = new Map();
  for (const it of items) {
    if (!it || typeof it !== 'object' || Array.isArray(it)) {
      throw httpError(400, 'Dòng hàng không hợp lệ.');
    }
    const fields = itemStringFields(it);
    const productId = fields.id || fields.productId;
    const key = productId + '|' + fields.variantId + '|' + fields.size;
    /* Qty nguyên bắt buộc (thập phân/chuỗi thập phân 400, không
       floor); thiếu qty mặc định 1 như client cũ, qty < 1 là 400.
       Checkout gộp dòng trùng theo variant với trần 99 như trước
       (khác PUT giỏ: trùng dòng cộng vượt trần/tồn bị 400/409). */
    const qty = it.qty === undefined ? 1 : parseQty(it.qty);
    if (qty < 1) throw httpError(400, 'Số lượng mỗi dòng phải từ 1 trở lên.');
    const capped = Math.min(99, qty);
    if (merged.has(key)) merged.get(key).qty = Math.min(99, merged.get(key).qty + capped);
    else merged.set(key, { id: productId, variantId: fields.variantId,
      size: fields.size, qty: capped });
  }
  const flashSales = await loadFlashSales(env);
  const lines = []; let subtotal = 0;
  for (const it of merged.values()) {
    const prod = await env.DB.prepare('SELECT * FROM products WHERE id=? AND active=1').bind(it.id).first();
    if (!prod) throw httpError(400, 'Sản phẩm không còn bán: ' + it.id);
    const variants = (await ensureDefaultVariant(env, prod)).filter(v => v.active !== 0);
    if (!variants.length) throw httpError(400, 'Sản phẩm không còn bán: ' + prod.name);
    let variant = null;
    if (it.variantId) {
      /* Có variantId thì phải khớp variant đang bán của đúng sản phẩm
         này; sai/không tồn tại/inactive/của sản phẩm khác đều 400,
         tuyệt đối không thay thầm theo size. */
      variant = variants.find(v => v.id === it.variantId) || null;
      if (!variant) throw httpError(400, 'Variant không còn bán: ' + prod.name);
    }
    if (!variant && it.size) variant = variants.find(v => (v.size || '') === it.size) || null;
    if (!variant && !it.variantId && variants.length === 1) variant = variants[0];
    if (!variant && !it.variantId && !it.size) {
      variant = variants.find(v => v.stock > 0) || variants[0];
    }
    if (!variant) throw httpError(400, 'Size không còn bán: ' + prod.name + (it.size ? ' size ' + it.size : ''));
    const flash = flashForVariant(prod.id, variant, flashSales);
    lines.push({ id: prod.id, category: prod.category || '',
      variantId: variant.id, sku: variant.sku, name: prod.name,
      size: variant.size || it.size, qty: it.qty,
      unitPrice: flash ? flash.price : variant.price,
      baseUnitPrice: variant.price,
      flashSaleId: flash ? flash.saleId : '',
      flashEndsAt: flash ? flash.endsAt : '' });
  }
  /* Gộp theo variant thật (một dòng gửi variantId, dòng kia gửi size
     vẫn là một variant) + trần 99, khớp giỏ server và snapshot đơn. */
  const byVariant = new Map();
  for (const line of lines) {
    const cur = byVariant.get(line.variantId);
    if (cur) cur.qty = Math.min(99, cur.qty + line.qty);
    else byVariant.set(line.variantId, { ...line, qty: Math.min(99, line.qty) });
  }
  const mergedLines = [...byVariant.values()];
  subtotal = mergedLines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0);
  return { lines: mergedLines, subtotal };
}
/* Lỗi do chính mã coupon (không tồn tại/hết hạn/hết lượt...) gắn
   cờ couponError để nơi gọi chỉ tính lượt đoán mã cho đúng lỗi
   coupon: qty sai/sản phẩm không còn bán kèm mã trong request
   không tiêu lượt đoán mã. */
function couponError(message) {
  const e = httpError(400, message);
  e.couponError = true;
  return e;
}
async function couponQuote(env, code, subtotal, customerKey) {
  const c = await env.DB.prepare('SELECT * FROM coupons WHERE UPPER(code)=? AND active=1').bind(code).first();
  if (!c) throw couponError('Mã giảm giá không tồn tại.');
  const now = Date.now();
  if (c.starts_at && new Date(c.starts_at).getTime() > now) throw couponError('Mã giảm giá chưa bắt đầu.');
  if (c.ends_at && new Date(c.ends_at).getTime() < now) throw couponError('Mã giảm giá đã hết hạn.');
  if (subtotal < (c.min_subtotal || 0)) throw couponError('Đơn chưa đạt giá trị tối thiểu của mã.');
  if (c.usage_limit > 0 && c.used_count >= c.usage_limit) throw couponError('Mã giảm giá đã hết lượt.');
  if (c.per_user_limit > 0 && customerKey) {
    const used = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM coupon_usages WHERE coupon_id=? AND customer_key=?')
      .bind(c.id, customerKey).first();
    if (Number(used.n) >= c.per_user_limit) throw couponError('Bạn đã dùng hết lượt của mã này.');
  }
  let discount = c.type === 'percent' ? Math.round(subtotal * c.value / 100) : c.value;
  if (c.max_discount > 0) discount = Math.min(discount, c.max_discount);
  return { coupon: c, discount: Math.max(0, Math.min(subtotal, discount)) };
}
/* Thứ tự giảm giá cố định (giai đoạn 9, ghi rõ chống chồng sai):
   1) Giá flash là đơn giá dòng hàng -> subtotal đã là giá flash.
   2) Combo/bundle tính trên giá flash của các đơn vị trong bộ
      (mua kèm đủ cặp): một đơn vị chỉ thuộc một bộ của một rule,
      giảm combo không vượt giá các dòng trong bộ, tổng giảm
      không vượt subtotal.
   3) Coupon tính trên số còn lại sau combo (min_subtotal/
      max_discount cũng theo số sau combo) — combo là khuyến mãi
      theo giỏ hàng nên xét trước mã giảm giá khách nhập, tránh
      coupon % nhân chồng trên phần combo đã giảm.
   4) Phí giao hàng: miễn phí khi subtotal - combo - coupon >=
      freeShipFrom (điểm/thẻ không đổi ngưỡng miễn phí giao hàng).
   5) Điểm thưởng đổi trên số còn phải trả sau coupon + giao hàng,
      tối đa loyaltyRedeemMaxPercent % của số đó; điểm thừa so với
      trần không bị đốt (chỉ trừ số điểm thật sự quy ra giảm giá).
   6) Thẻ quà tặng trừ cuối cùng như một phương thức thanh toán,
      tối đa số dư thẻ và số còn phải trả; tổng không bao giờ âm. */
async function quoteOrder(env, data, customerKey, actor) {
  const { lines, subtotal } = await priceLines(env, data.items);
  const bundle = await bundleQuote(env, lines, subtotal);
  const bundleDiscount = bundle.discount;
  const afterBundle = subtotal - bundleDiscount;
  let discount = 0, coupon = null;
  const code = optionalStringField(data, 'coupon', 'Mã giảm giá', 40).toUpperCase();
  if (code) { const q = await couponQuote(env, code, afterBundle, customerKey); discount = q.discount; coupon = q.coupon; }
  const freeFrom = Number(await setting(env, 'freeShipFrom', 1500000));
  const shippingFee = afterBundle - discount >= freeFrom ? 0 : Number(await setting(env, 'shippingFee', 30000));
  const payable = afterBundle - discount + shippingFee;
  /* Điểm thưởng: chỉ tài khoản đăng nhập, số điểm nguyên >= 0. */
  const rawPoints = data.loyaltyPoints !== undefined ? data.loyaltyPoints
    : data.points;
  let loyaltyPoints = 0, loyaltyDiscount = 0;
  if (rawPoints !== undefined && rawPoints !== null && rawPoints !== '') {
    const requested = (typeof rawPoints === 'number' &&
        Number.isInteger(rawPoints)) ? rawPoints
      : (typeof rawPoints === 'string' && /^[0-9]+$/.test(rawPoints.trim())
        ? Number(rawPoints.trim()) : NaN);
    if (!Number.isInteger(requested) || requested < 0) {
      throw httpError(400, 'Số điểm đổi phải là số nguyên không âm.');
    }
    if (requested > 0) {
      if (!actor) throw httpError(401, 'Đăng nhập để đổi điểm thưởng.');
      const cfg = await loyaltyConfig(env);
      if (cfg.pointValueVnd <= 0 || cfg.redeemMaxPercent <= 0) {
        throw httpError(400, 'Đổi điểm thưởng đang tắt.');
      }
      const maxByPercent = Math.floor(payable * cfg.redeemMaxPercent / 100);
      loyaltyPoints = Math.min(requested,
        Math.floor(maxByPercent / cfg.pointValueVnd),
        Math.floor(payable / cfg.pointValueVnd));
      if (loyaltyPoints <= 0) {
        throw httpError(400,
          'Số điểm chưa đủ để giảm giá cho đơn này (trần đổi ' +
          cfg.redeemMaxPercent + '% số tiền còn phải trả).');
      }
      loyaltyDiscount = loyaltyPoints * cfg.pointValueVnd;
      const balance = await loyaltyBalance(env, actor.email);
      if (balance < loyaltyPoints) {
        throw httpError(400, 'Điểm thưởng không đủ: bạn có ' +
          Math.max(0, balance) + ' điểm.');
      }
    }
  }
  /* Thẻ quà tặng: preview chỉ kiểm tra + tính số trừ dự kiến,
     tạo đơn mới trừ nguyên tử (xem createOrderReserved). */
  let gift = null, giftAmount = 0;
  const giftCodeRaw = optionalStringField(data, 'giftCode', 'Mã thẻ quà tặng', 60) ||
    optionalStringField(data, 'giftCardCode', 'Mã thẻ quà tặng', 60);
  if (giftCodeRaw) {
    gift = await lookupGiftCard(env, giftCodeRaw);
    giftAmount = Math.min(gift.balance, payable - loyaltyDiscount);
    if (giftAmount <= 0) {
      throw giftError('Đơn đã được giảm về 0đ, không cần dùng thẻ quà tặng.');
    }
    gift = { ...gift, amount: giftAmount };
  }
  return { lines, subtotal, bundleDiscount,
    bundleApplied: bundle.applied,
    discount, couponDiscount: discount,
    shippingFee, loyaltyPoints, loyaltyDiscount, gift, giftAmount,
    total: Math.max(0, payable - loyaltyDiscount - giftAmount), coupon };
}
/* Đoán mã coupon sai tính lượt nguyên tử (20/10 phút/IP): vượt
   trần trả 429 thay lỗi 400 của mã, như ngữ nghĩa cũ. */
async function couponRateGuard(env, ip) {
  if (!await rateConsume(env, 'coupon:' + ip, 20, 600)) throw rateLimitError();
}
async function previewOrder(env, request, data) {
  const actor = await optionalUser(env, request);
  /* Khóa per_user_limit của coupon (ghi rõ, vòng 6): khách vãng
     lai theo SỐ ĐIỆN THOẠI CHUẨN HÓA (0xxxxxxxxx), đổi email hay
     đổi cách viết +84/84/khoảng trắng cùng một số vẫn là một
     khách; user đã đăng nhập theo tài khoản (email user), không
     theo phone/email ghi trong đơn. Email guest vẫn validate
     kiểu + định dạng cơ bản nếu có nhập nhưng không tham gia
     khóa. addressId preview không dùng tới nhưng vẫn validate
     kiểu như createOrder (số/array/object/bool -> 400, không
     để preview qua rồi tạo đơn mới lỗi). Preview guest chưa có
     phone hợp lệ thì chưa kiểm được per_user (khóa rỗng),
     createOrder luôn có phone đã validate nên cưỡng chế thật
     ở đó. */
  validateOrderEmail(optionalStringField(data, 'email', 'Email', 160));
  optionalStringField(data, 'addressId', 'Địa chỉ đã lưu', 80);
  const customerKey = actor ? actor.email
    : normalizePhoneVN(optionalStringField(data, 'phone', 'Số điện thoại', 30));
  try {
    const q = await quoteOrder(env, data, customerKey, actor);
    return { subtotal: q.subtotal, bundleDiscount: q.bundleDiscount,
      bundleApplied: q.bundleApplied,
      discount: q.discount,
      couponDiscount: q.couponDiscount, shippingFee: q.shippingFee,
      loyaltyPoints: q.loyaltyPoints, loyaltyDiscount: q.loyaltyDiscount,
      giftAmount: q.giftAmount,
      giftLast4: q.gift ? q.gift.last4 : '',
      total: q.total, items: q.lines };
  } catch (e) {
    if (e.couponError) {
      await couponRateGuard(env, clientIp(env, request));
    }
    if (e.giftError) {
      await giftRateGuard(env, clientIp(env, request));
    }
    throw e;
  }
}
/* Đơn đã ghi đủ chưa: order_items khớp số dòng trong items_json,
   có payment, và có coupon_usage nếu đơn có giảm giá. Dùng để
   phân biệt fault ở câu cuối (UPDATE idempotency) — đơn đã hoàn
   chỉnh, phải trả đơn đó — với fault giữa chừng (đơn dở, phải
   dọn + hoàn kho/coupon). */
async function orderIsComplete(env, order) {
  let expected = 0;
  try { expected = JSON.parse(order.items_json || '[]').length; } catch { return false; }
  if (!expected) return false;
  const items = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM order_items WHERE order_code=?').bind(order.code).first();
  if (!items || Number(items.n) !== expected) return false;
  const pay = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM payments WHERE order_code=?').bind(order.code).first();
  if (!pay || Number(pay.n) < 1) return false;
  if (Number(order.discount) > 0) {
    const usage = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM coupon_usages WHERE order_code=?').bind(order.code).first();
    if (!usage || Number(usage.n) < 1) return false;
  }
  if (Number(order.gift_amount || 0) > 0) {
    const usage = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM gift_card_usages WHERE order_code=?').bind(order.code).first();
    if (!usage || Number(usage.n) < 1) return false;
  }
  if (Number(order.bundle_discount || 0) > 0) {
    const snap = await env.DB.prepare(
      `SELECT COALESCE(SUM(discount),0) AS total
       FROM order_bundle_discounts WHERE order_code=?`).bind(order.code).first();
    if (!snap || Number(snap.total) !== Number(order.bundle_discount)) return false;
  }
  return true;
}
function orderResultFromRow(order) {
  return { code: order.code, total: order.total, subtotal: order.subtotal,
    shippingFee: order.shipping_fee, discount: order.discount,
    couponDiscount: order.discount,
    bundleDiscount: Number(order.bundle_discount || 0),
    giftAmount: Number(order.gift_amount || 0),
    giftLast4: order.gift_card_last4 || '',
    loyaltyPoints: Number(order.loyalty_points_used || 0),
    loyaltyDiscount: Number(order.loyalty_discount || 0),
    expiresAt: order.expires_at || null };
}
/* Replay từ bản ghi idempotency: có response sẵn -> trả ngay.
   Claim đã gắn order_code mà response chưa ghi (fault ở UPDATE
   response cuối, hoặc crash sau khi đơn đã ghi): đơn hoàn chỉnh
   thì dựng lại response từ chính đơn, ghi bù response_json và
   trả đơn đó — tuyệt đối không tạo đơn thứ hai/trừ kho lần hai.
   Trả null khi chưa replay được (claim đang xử lý hoặc đã hết
   hạn và chưa có đơn nào gắn với claim). */
async function idempotencyReplay(env, row) {
  if (!row) return null;
  if (row.response_json) return JSON.parse(row.response_json);
  if (row.order_code) {
    const order = await env.DB.prepare(
      'SELECT * FROM orders WHERE code=?').bind(row.order_code).first();
    if (order && await orderIsComplete(env, order)) {
      const result = orderResultFromRow(order);
      await env.DB.prepare(`UPDATE idempotency_keys SET response_json=?
        WHERE key=? AND created_at=? AND response_json=''`)
        .bind(JSON.stringify(result), row.key, row.created_at).run().catch(() => {});
      return result;
    }
    if (order) {
      /* Đơn dở gắn với claim (crash giữa chừng, cleanup chưa chạy):
         không xóa claim/tạo đơn mới đè lên, giữ 409 để xử lý tay. */
      throw httpError(409, 'Đơn đang được xử lý, chờ giây lát rồi tra lại.');
    }
  }
  return null;
}
async function createOrder(env, request, data) {
  const ip = clientIp(env, request);
  /* Idempotency-Key: chỉ nhận chuỗi thật (header luôn là chuỗi;
     body idempotencyKey object/array/bool/number -> 400, không
     String-hóa vì [123]/123/"123"/{toString} sẽ va vào cùng một
     claim). Tối đa 120 ký tự: dài hơn trả 400 rõ ràng, không cắt
     thầm (cắt sẽ làm hai key khác nhau trùng 120 ký tự đầu va
     vào cùng một đơn). */
  const rawKey = request.headers.get('Idempotency-Key') || (data && data.idempotencyKey);
  if (rawKey !== undefined && rawKey !== null && rawKey !== '' &&
      typeof rawKey !== 'string') {
    throw httpError(400, 'Idempotency-Key phải là chuỗi.');
  }
  const idemKey = rawKey ? rawKey.trim() : '';
  if (idemKey.length > 120) {
    throw httpError(400, 'Idempotency-Key tối đa 120 ký tự.');
  }
  /* Replay kiểm tra TRƯỚC mọi giữ chỗ rate limit: đơn đã có
     response sẵn (hoặc đã ghi đủ nhưng response chưa kịp lưu)
     thì trả lại ngay kể cả khi IP đã chạm trần 20 đơn/giờ
     (không bị 429 chặn), đơn đang xử lý trả 409.
     Race hai request cùng key chưa có bản ghi: cả hai qua bước
     này, bước claim nguyên tử bên dưới chỉ một thắng nên vẫn
     đúng một đơn. */
  if (idemKey) {
    const existing = await env.DB.prepare(
      'SELECT * FROM idempotency_keys WHERE key=?').bind(idemKey).first();
    const replay = await idempotencyReplay(env, existing);
    if (replay) return replay;
    if (existing && Date.now() - new Date(existing.created_at).getTime() < 600000) {
      throw httpError(409, 'Đơn đang được xử lý, chờ giây lát rồi tra lại.');
    }
  }
  /* Lượt rate limit của đơn chỉ giữ chỗ SAU khi validate + trừ
     kho + tiêu coupon đều qua (trong createOrderReserved, ngay
     trước INSERT đơn): đơn lỗi đồng thời (sai điện thoại/qty/
     coupon, hết hàng) không chiếm chỗ nên không làm đơn đúng
     bị 429 oan và tự nó cũng nhận đúng lỗi của nó thay vì 429.
     Trần đơn THÀNH CÔNG vẫn nguyên tử: tăng đếm một câu SQL
     WHERE count<20, chỉ request giữ được chỗ mới INSERT đơn,
     INSERT hỏng thì hoàn lượt trong finally. Đánh đổi đã biết:
     đơn đúng vượt trần giữ tồn/coupon trong chốc lát rồi hoàn
     lại khi nhận 429. Dòng rate_limits được tạo count=0 ngay
     từ lần thử đầu để trạng thái trần luôn đọc được. */
  await env.DB.prepare(
    'INSERT OR IGNORE INTO rate_limits(key,window_start,count) VALUES(?,?,0)')
    .bind('order:' + ip, Math.floor(Date.now() / 1000)).run();
  const state = { committed: false, reservation: null };
  try {
    return await createOrderReserved(env, request, data, ip, state, idemKey);
  } finally {
    if (!state.committed) await rateRefund(env, state.reservation);
  }
}
async function createOrderReserved(env, request, data, ip, state, idemKey) {
  /* Claim idempotency nguyên tử TRƯỚC khi trừ kho: request lặp
     trả đơn cũ/409, chỉ một request thắng claim được tạo đơn. */
  let claimed = false;
  let claimCreatedAt = '';
  let committedCode = '';
  if (idemKey) {
    const existing = await env.DB.prepare('SELECT * FROM idempotency_keys WHERE key=?').bind(idemKey).first();
    const replay = await idempotencyReplay(env, existing);
    if (replay) return replay;
    if (existing && Date.now() - new Date(existing.created_at).getTime() < 600000) {
      throw httpError(409, 'Đơn đang được xử lý, chờ giây lát rồi tra lại.');
    }
    /* Xóa claim cũ quá hạn có điều kiện đúng bản ghi cũ đó:
       race hai request cùng giành claim hết hạn, request chậm
       không xóa được claim tươi của request thắng. Chỉ tới đây
       khi claim cũ không gắn đơn hoàn chỉnh/dở nào (replay ở
       trên đã trả/409), nên xóa không làm mất dấu đơn thật. */
    if (existing) {
      await env.DB.prepare(`DELETE FROM idempotency_keys
        WHERE key=? AND response_json='' AND created_at=?`)
        .bind(idemKey, existing.created_at).run();
    }
    claimCreatedAt = nowIso();
    const claim = await env.DB.prepare(
      'INSERT OR IGNORE INTO idempotency_keys(key,order_code,response_json,created_at) VALUES(?,?,?,?)')
      .bind(idemKey, '', '', claimCreatedAt).run();
    if (!claim.meta || claim.meta.changes !== 1) {
      const again = await env.DB.prepare('SELECT * FROM idempotency_keys WHERE key=?').bind(idemKey).first();
      const replay2 = await idempotencyReplay(env, again);
      if (replay2) return replay2;
      throw httpError(409, 'Đơn đang được xử lý, chờ giây lát rồi tra lại.');
    }
    claimed = true;
  }
  try {
    const actor = await optionalUser(env, request);
    /* Mọi trường text/bool/enum của đơn validate kiểu NGAY tại
       đây, trước trừ kho/tiêu coupon/giữ lượt rate: object/
       array/number/bool ở name/address/province/district/ward/
       note/addressLabel -> 400, không lưu "[object Object]",
       không chiếm lượt đơn rồi mới lỗi. */
    let name = textField(data, 'name', 'Họ tên', 120);
    let phone = optionalStringField(data, 'phone', 'Số điện thoại', 30);
    let street = textField(data, 'address', 'Địa chỉ', 300);
    let province = textField(data, 'province', 'Tỉnh/thành phố', 80);
    let district = textField(data, 'district', 'Quận/huyện', 80);
    let ward = textField(data, 'ward', 'Phường/xã', 80);
    const note = textField(data, 'note', 'Ghi chú', 500);
    const addressLabel = textField(data, 'addressLabel', 'Nhãn địa chỉ', 60);
    const guestEmail = optionalStringField(data, 'email', 'Email', 160).toLowerCase();
    validateOrderEmail(guestEmail);
    const paymentMethodRaw = optionalStringField(
      data, 'paymentMethod', 'Phương thức thanh toán', 20);
    if (paymentMethodRaw && !['bank', 'cod'].includes(paymentMethodRaw)) {
      throw httpError(400, 'Phương thức thanh toán không hợp lệ: chỉ nhận bank hoặc cod.');
    }
    const saveAddress = booleanField(data, 'saveAddress', 'Lưu địa chỉ') === true;
    const saveAddressDefault =
      booleanField(data, 'saveAddressDefault', 'Đặt địa chỉ mặc định') === true;
    /* Địa chỉ đã lưu: chỉ chủ sở hữu dùng được; trường nào client để
       trống thì lấy từ địa chỉ đã lưu. addressId chỉ nhận chuỗi
       (array [id]/object/number -> 400, không ép chuỗi va chạm),
       dài quá 80 -> 400 thay vì cắt ngắn trùng tiền tố. */
    const addressId = optionalStringField(data, 'addressId', 'Địa chỉ đã lưu', 80);
    if (addressId) {
      if (!actor) throw httpError(401, 'Đăng nhập để dùng địa chỉ đã lưu.');
      const saved = await env.DB.prepare(
        'SELECT * FROM addresses WHERE id=? AND user_id=?')
        .bind(addressId, actor.email).first();
      if (!saved) throw httpError(404, 'Không tìm thấy địa chỉ đã lưu của bạn.');
      name = name || saved.name; phone = phone || saved.phone;
      street = street || saved.address;
      province = province || saved.province || '';
      district = district || saved.district || '';
      ward = ward || saved.ward || '';
    }
    const addressParts = [street, ward, district, province].filter((part, i) =>
      part && (i === 0 || !street.toLowerCase().includes(part.toLowerCase())));
    const address = [...new Set(addressParts)].join(', ').slice(0, 500);
    if (!name || !phone || !street) throw httpError(400, 'Thiếu tên, số điện thoại hoặc địa chỉ giao hàng.');
    ({ phone, province } = validatePhoneProvince(phone, province));
    /* Khóa per_user_limit coupon: guest theo phone ĐÃ CHUẨN HÓA
       ở trên (đổi email không dùng lại được), user đăng nhập
       theo tài khoản. Xem comment đầy đủ ở previewOrder. */
    const customerKey = actor ? actor.email : phone;
    let q;
    try { q = await quoteOrder(env, data, customerKey, actor); }
    catch (e) {
      if (e.couponError) {
        await couponRateGuard(env, ip);
      }
      if (e.giftError) {
        await giftRateGuard(env, ip);
      }
      throw e;
    }
    const stage8Cols = await hasStage8Columns(env);
    if ((q.gift || q.loyaltyPoints > 0) && !stage8Cols) {
      throw httpError(501,
        'Chưa áp migration8.sql lên D1 (thiếu cột snapshot thẻ quà/điểm).');
    }
    const stage9Cols = await hasStage9Columns(env);
    if (q.bundleDiscount > 0 && !stage9Cols) {
      throw httpError(501,
        'Chưa áp migration9.sql lên D1 (thiếu cột/bảng snapshot combo).');
    }
    /* ---- Từ đây mọi fault đều phải hoàn đủ: kho từng dòng đã
       trừ + coupon (usage row + used_count) + lượt rate (finally
       ở createOrder) + claim idempotency (outer catch, trừ khi
       đơn đã ghi đủ). Compensation chạy đúng một lần nhờ cờ,
       từng câu hoàn lỗi cũng không chặn các câu hoàn còn lại. */
    const byVariant = new Map();
    for (const line of q.lines) {
      const cur = byVariant.get(line.variantId) || { ...line, qty: 0 };
      cur.qty = Math.min(99, cur.qty + line.qty); byVariant.set(line.variantId, cur);
    }
    const decremented = [];
    let stockRolledBack = false;
    const rollbackStock = async () => {
      if (stockRolledBack) return;
      stockRolledBack = true;
      for (const done of decremented) {
        await bestEffortRetry(() =>
          env.DB.prepare('UPDATE variants SET stock=stock+?,updated_at=? WHERE id=?')
            .bind(done.qty, nowIso(), done.variantId).run());
      }
      for (const pid of new Set(decremented.map(d => d.id))) {
        const synced = await bestEffortRetry(() => syncProductFromVariants(env, pid));
        if (synced === null) {
          /* Sync tuyệt đối hỏng dai dẳng: cộng bù products.stock
             đúng phần đã trừ của sản phẩm này để không lệch tồn. */
          const qty = decremented.filter(d => d.id === pid)
            .reduce((sum, d) => sum + d.qty, 0);
          await bestEffortRetry(() =>
            env.DB.prepare('UPDATE products SET stock=stock+? WHERE id=?')
              .bind(qty, pid).run());
        }
      }
    };
    /* Coupon: giữ chỗ bằng INSERT coupon_usages ... SELECT có
       điều kiện CẢ usage_limit LẪN per_user_limit trong cùng một
       câu nguyên tử (đếm usage của chính customer_key ngay trong
       câu INSERT nên race 10 đơn cùng khách per_user_limit=1 chỉ
       đúng 1 câu INSERT qua, 9 câu còn lại không chèn dòng nào),
       rồi UPDATE coupons tăng used_count có điều kiện cả hai trần
       lần nữa; thua ở UPDATE thì xóa usage row vừa giữ. Usage row
       mang order_code tạm duy nhất, đổi sang mã đơn thật ngay
       trước INSERT đơn; mọi đường lỗi đều xóa row + hoàn
       used_count đúng một lần. */
    let couponUsageId = null;
    let couponPendingCode = '';
    let couponCounted = false;
    let couponRolledBack = false;
    const rollbackCoupon = async () => {
      if (!q.coupon || couponRolledBack) return;
      couponRolledBack = true;
      if (couponUsageId !== null) {
        await bestEffortRetry(() =>
          env.DB.prepare('DELETE FROM coupon_usages WHERE id=?')
            .bind(couponUsageId).run());
      } else if (couponPendingCode) {
        await bestEffortRetry(() => env.DB.prepare(
          'DELETE FROM coupon_usages WHERE coupon_id=? AND order_code=?')
          .bind(q.coupon.id, couponPendingCode).run());
      }
      if (couponCounted) {
        couponCounted = false;
        await bestEffortRetry(() =>
          env.DB.prepare('UPDATE coupons SET used_count=used_count-1 WHERE id=? AND used_count>0')
            .bind(q.coupon.id).run());
      }
    };
    /* Thẻ quà/điểm: giữ chỗ sau coupon, hoàn đúng một lần nhờ cờ
       khi mọi đường lỗi phía sau (hết hàng dòng sau, rate limit,
       INSERT đơn hỏng...). Usage/ledger mang order_code tạm, đổi
       sang mã đơn thật ngay trước INSERT như coupon. */
    let giftUsageId = null;
    let giftPendingCode = '';
    let giftDebited = 0;
    let giftRolledBack = false;
    const rollbackGift = async () => {
      if (!q.gift || giftRolledBack) return;
      giftRolledBack = true;
      if (giftUsageId !== null) {
        await bestEffortRetry(() =>
          env.DB.prepare('DELETE FROM gift_card_usages WHERE id=?')
            .bind(giftUsageId).run());
      } else if (giftPendingCode) {
        await bestEffortRetry(() => env.DB.prepare(
          'DELETE FROM gift_card_usages WHERE gift_card_id=? AND order_code=?')
          .bind(q.gift.id, giftPendingCode).run());
      }
      if (giftDebited > 0) {
        const amount = giftDebited;
        giftDebited = 0;
        await bestEffortRetry(() =>
          env.DB.prepare(
            'UPDATE gift_cards SET balance=balance+?,updated_at=? WHERE id=?')
            .bind(amount, nowIso(), q.gift.id).run());
      }
    };
    let loyaltyLedgerId = null;
    let loyaltyPendingCode = '';
    let loyaltyRolledBack = false;
    const rollbackLoyalty = async () => {
      if (!q.loyaltyPoints || loyaltyRolledBack) return;
      loyaltyRolledBack = true;
      if (loyaltyLedgerId !== null) {
        await bestEffortRetry(() =>
          env.DB.prepare('DELETE FROM loyalty_ledger WHERE id=?')
            .bind(loyaltyLedgerId).run());
      } else if (loyaltyPendingCode) {
        await bestEffortRetry(() => env.DB.prepare(
          'DELETE FROM loyalty_ledger WHERE order_code=?')
          .bind(loyaltyPendingCode).run());
      }
    };
    const rollbackAll = async () => {
      await rollbackGift(); await rollbackLoyalty();
      await rollbackCoupon(); await rollbackStock();
    };
    try {
      /* Trừ tồn variant nguyên tử có điều kiện: hai đơn không tranh
         món cuối của cùng một size. Fault/changes!=1 ở bất kỳ dòng
         nào (kể cả dòng 2+) đều hoàn các dòng đã trừ trước đó. */
      for (const line of byVariant.values()) {
        const res = await env.DB.prepare(
          'UPDATE variants SET stock=stock-?,updated_at=? WHERE id=? AND active=1 AND stock>=?')
          .bind(line.qty, nowIso(), line.variantId, line.qty).run();
        if (!res.meta || res.meta.changes !== 1) {
          throw httpError(409, 'Hết hàng / không đủ tồn: ' + line.name +
            (line.size ? ' size ' + line.size : ''));
        }
        decremented.push(line);
      }
      for (const pid of new Set(decremented.map(d => d.id))) {
        await syncProductFromVariants(env, pid);
      }
      if (q.coupon) {
        couponPendingCode = '__coupon_pending__:' + crypto.randomUUID();
        const usage = await env.DB.prepare(
          `INSERT INTO coupon_usages(coupon_id,code,order_code,customer_key,discount,used_at)
           SELECT ?,?,?,?,?,?
           WHERE EXISTS (SELECT 1 FROM coupons WHERE id=? AND active=1
             AND (usage_limit=0 OR used_count<usage_limit)
             AND (per_user_limit=0 OR
               (SELECT COUNT(*) FROM coupon_usages
                WHERE coupon_id=? AND customer_key=?) < per_user_limit))
           RETURNING id`)
          .bind(q.coupon.id, q.coupon.code, couponPendingCode, customerKey,
            q.discount, nowIso(), q.coupon.id, q.coupon.id, customerKey).first();
        if (!usage) throw couponError('Mã giảm giá đã hết lượt.');
        couponUsageId = usage.id;
        const res = await env.DB.prepare(
          `UPDATE coupons SET used_count=used_count+1 WHERE id=?
           AND (usage_limit=0 OR used_count<usage_limit)
           AND (per_user_limit=0 OR
             (SELECT COUNT(*) FROM coupon_usages
              WHERE coupon_id=? AND customer_key=?) <= per_user_limit)`)
          .bind(q.coupon.id, q.coupon.id, customerKey).run();
        if (!res.meta || res.meta.changes !== 1) {
          throw couponError('Mã giảm giá đã hết lượt.');
        }
        couponCounted = true;
      }
      if (q.loyaltyPoints > 0) {
        /* Trừ điểm nguyên tử một câu: INSERT chỉ qua khi SUM sổ
           cái >= số điểm đổi ngay tại thời điểm ghi, race hai đơn
           cùng tài khoản không bao giờ âm điểm. */
        loyaltyPendingCode = '__loyalty_pending__:' + crypto.randomUUID();
        const row = await env.DB.prepare(
          `INSERT INTO loyalty_ledger
             (user_id,order_code,type,points,note,created_by,created_at)
           SELECT ?,?,'redeem',?,?,?,?
           WHERE (SELECT COALESCE(SUM(points),0) FROM loyalty_ledger
                  WHERE user_id=?) >= ?
           RETURNING id`)
          .bind(actor.email, loyaltyPendingCode, -q.loyaltyPoints,
            'Đổi điểm khi đặt hàng', actor.email, nowIso(),
            actor.email, q.loyaltyPoints).first();
        if (!row) {
          throw httpError(400, 'Điểm thưởng không đủ (vừa bị dùng ở đơn khác).');
        }
        loyaltyLedgerId = row.id;
      }
      if (q.gift) {
        /* Trừ số dư thẻ nguyên tử có điều kiện trạng thái/hạn/số
           dư. Race thẻ bị đơn khác trừ trước: đọc lại số dư, trừ
           phần còn lại (tổng đơn tăng tương ứng) thay vì âm thẻ
           hay chặn oan; thẻ cạn/bị vô hiệu/hết hạn giữa chừng thì
           lỗi rõ và rollback toàn bộ giữ chỗ. */
        giftPendingCode = '__gift_pending__:' + crypto.randomUUID();
        const payableBeforeGift = q.total + q.giftAmount;
        let debited = false;
        for (let attempt = 0; attempt < 5 && !debited; attempt++) {
          const res = await env.DB.prepare(
            `UPDATE gift_cards SET balance=balance-?,updated_at=?
             WHERE id=? AND status='active' AND balance>=?
               AND (expires_at IS NULL OR expires_at>?)`)
            .bind(q.giftAmount, nowIso(), q.gift.id, q.giftAmount,
              nowIso()).run();
          if (res.meta && res.meta.changes === 1) {
            giftDebited = q.giftAmount;
            debited = true;
            break;
          }
          const fresh = await env.DB.prepare(
            'SELECT * FROM gift_cards WHERE id=?').bind(q.gift.id).first();
          if (!fresh || fresh.status !== 'active' ||
              (fresh.expires_at &&
               new Date(fresh.expires_at).getTime() <= Date.now()) ||
              !(Number(fresh.balance) > 0)) {
            throw giftError(
              'Thẻ quà tặng không còn dùng được (hết số dư, bị vô hiệu hoặc hết hạn).');
          }
          q.giftAmount = Math.min(Number(fresh.balance), payableBeforeGift);
          q.gift.amount = q.giftAmount;
          q.total = payableBeforeGift - q.giftAmount;
        }
        if (!debited) {
          throw giftError('Thẻ quà tặng đang được dùng ở đơn khác, thử lại sau.');
        }
        const usage = await env.DB.prepare(
          `INSERT INTO gift_card_usages(gift_card_id,order_code,amount,status,created_at)
           VALUES(?,?,?,'applied',?) RETURNING id`)
          .bind(q.gift.id, giftPendingCode, q.giftAmount, nowIso()).first();
        giftUsageId = usage.id;
      }
      /* Giữ chỗ lượt đơn thành công (20/IP/giờ) tại điểm cuối cùng
         trước INSERT: mọi lỗi nghiệp vụ phía trên đã loại xong nên
         không chiếm chỗ; chạm trần/fault tại đây thì hoàn tồn +
         coupon rồi trả 429/lỗi. */
      state.reservation = await rateConsume(env, 'order:' + ip, 20, 3600);
      if (!state.reservation) throw rateLimitError();
    } catch (e) {
      await rollbackAll();
      throw e;
    }
    const paymentMethod = paymentMethodRaw === 'bank' ? 'bank' : 'cod';
    /* Tổng 0đ (thẻ quà/điểm/coupon phủ hết): coi như đã thanh toán
       ngay, không đặt hạn chuyển khoản để cron expire không hủy
       đơn 0đ rồi hoàn thẻ oan. */
    const paidInFull = q.total <= 0;
    const expiresAt = paymentMethod === 'bank' && !paidInFull
      ? new Date(Date.now() + 30 * 60000).toISOString() : null;
    /* Mã đơn KD<ngày><4 số ngẫu nhiên>: trùng mã với đơn cùng
       ngày (unique code) thì sinh mã mới thử lại thay vì trả
       409 oan cho khách, tối đa 5 lần. */
    const genOrderCode = () => 'KD' +
      new Date().toISOString().slice(2, 10).replaceAll('-', '') +
      Math.floor(1000 + Math.random() * 9000);
    let result = null;
    for (let codeAttempt = 0; ; codeAttempt++) {
      const code = genOrderCode();
      const orderId = crypto.randomUUID();
      result = { code, total: q.total, subtotal: q.subtotal,
        shippingFee: q.shippingFee, discount: q.discount,
        couponDiscount: q.couponDiscount,
        bundleDiscount: q.bundleDiscount, bundleApplied: q.bundleApplied,
        giftAmount: q.giftAmount, giftLast4: q.gift ? q.gift.last4 : '',
        loyaltyPoints: q.loyaltyPoints,
        loyaltyDiscount: q.loyaltyDiscount, expiresAt };
      try {
        /* Gắn mã đơn vào claim TRƯỚC khi ghi đơn: fault/crash sau
           khi đơn đã ghi mà response chưa lưu vẫn truy được đơn
           theo claim để replay, không tạo đơn hai. */
        if (claimed) {
          const link = await env.DB.prepare(
            `UPDATE idempotency_keys SET order_code=?
             WHERE key=? AND created_at=? AND response_json=''`)
            .bind(code, idemKey, claimCreatedAt).run();
          if (!link.meta || link.meta.changes !== 1) {
            throw httpError(409, 'Đơn đang được xử lý, chờ giây lát rồi tra lại.');
          }
        }
        if (q.coupon) {
          await env.DB.prepare(
            'UPDATE coupon_usages SET order_code=? WHERE id=?')
            .bind(code, couponUsageId).run();
        }
        if (q.gift) {
          await env.DB.prepare(
            'UPDATE gift_card_usages SET order_code=? WHERE id=?')
            .bind(code, giftUsageId).run();
        }
        if (q.loyaltyPoints > 0) {
          await env.DB.prepare(
            'UPDATE loyalty_ledger SET order_code=? WHERE id=?')
            .bind(code, loyaltyLedgerId).run();
        }
        /* Đơn + snapshot dòng + payment + response idempotency ghi
           tuần tự từng câu, catch bên dưới kiểm đơn theo id/mã để
           phân biệt đơn đã đủ (fault câu cuối UPDATE response:
           trả chính đơn đó, claim đã gắn order_code từ trước nên
           retry replay được) với đơn dở (dọn phần đã ghi + hoàn
           kho/coupon/rate/claim). Không gom batch: compensation
           từng câu giữ đúng trạng thái cuối khi fault ở bất kỳ
           statement nào; crash cứng giữa chừng để lại đơn dở gắn
           claim -> replay 409, không bao giờ tạo đơn thứ hai. */
        /* Cột snapshot theo migration đã áp: DB cũ chưa migration8/9
           vẫn tạo đơn thường; đơn dùng thẻ/điểm/combo mà thiếu cột
           đã bị chặn 501 ở trên nên không mất snapshot lặng. */
        const orderCols = ['id','code','created_at','customer_email',
          'customer_name','phone','address','items_json','subtotal',
          'shipping_fee','discount','total','payment_method',
          'payment_status','order_status','note','expires_at',
          'stock_restored','updated_at','updated_by'];
        const orderVals = [orderId, code, nowIso(),
          actor ? actor.email : guestEmail, name, phone, address,
          JSON.stringify(q.lines), q.subtotal, q.shippingFee,
          q.discount, q.total, paymentMethod,
          paidInFull ? 'paid' : 'unpaid', 'new', note, expiresAt, 0,
          nowIso(), actor ? actor.email : 'guest'];
        if (stage8Cols) {
          orderCols.push('gift_card_id','gift_card_last4','gift_amount',
            'loyalty_user_id','loyalty_points_used','loyalty_discount',
            'loyalty_points_earned');
          orderVals.push(q.gift ? q.gift.id : '',
            q.gift ? q.gift.last4 : '', q.giftAmount,
            actor ? actor.email : '', q.loyaltyPoints,
            q.loyaltyDiscount, 0);
        }
        if (stage9Cols) {
          orderCols.push('bundle_discount');
          orderVals.push(q.bundleDiscount);
        }
        const orderStmt = env.DB.prepare(
          `INSERT INTO orders(${orderCols.join(',')})
           VALUES(${orderCols.map(() => '?').join(',')})`)
          .bind(...orderVals);
        const payCols = ['order_code','provider','amount','status',
          'created_at'];
        const payVals = [code, paymentMethod, q.total,
          paidInFull ? 'paid' : 'unpaid', nowIso()];
        if (stage8Cols) {
          payCols.push('gift_amount','loyalty_discount','coupon_discount');
          payVals.push(q.giftAmount, q.loyaltyDiscount, q.discount);
        }
        if (stage9Cols) {
          payCols.push('bundle_discount');
          payVals.push(q.bundleDiscount);
        }
        const stmts = [
          orderStmt,
          ...q.lines.map(line => env.DB.prepare(
            `INSERT INTO order_items(order_code,product_id,product_name,variant_id,variant_sku,size,unit_price,qty)
             VALUES(?,?,?,?,?,?,?,?)`)
            .bind(code, line.id, line.name, line.variantId, line.sku, line.size, line.unitPrice, line.qty)),
          /* Snapshot combo theo từng rule đã áp (giai đoạn 9). */
          ...(stage9Cols ? q.bundleApplied.map(b => env.DB.prepare(
            `INSERT INTO order_bundle_discounts
               (order_code,rule_id,rule_name,sets,discount,detail_json,created_at)
             VALUES(?,?,?,?,?,?,?)`)
            .bind(code, b.ruleId, b.ruleName, b.sets, b.discount,
              JSON.stringify(b.lines || []), nowIso())) : []),
          env.DB.prepare(
            `INSERT INTO payments(${payCols.join(',')})
             VALUES(${payCols.map(() => '?').join(',')})`)
            .bind(...payVals),
        ];
        if (claimed) {
          stmts.push(env.DB.prepare(
            `UPDATE idempotency_keys SET order_code=?,response_json=?
             WHERE key=? AND created_at=?`)
            .bind(code, JSON.stringify(result), idemKey, claimCreatedAt));
        }
        for (const stmt of stmts) await stmt.run();
        committedCode = code;
        break;
      } catch (insertError) {
        /* Kiểm đơn theo mã vừa thử: id khớp là đơn của chính
           request này (batch tuần tự đã ghi một phần/toàn bộ),
           id khác là trùng mã với đơn người khác. */
        let existing = null;
        try {
          existing = await env.DB.prepare(
            'SELECT * FROM orders WHERE code=?').bind(code).first();
        } catch { /* không đọc được: coi như chưa ghi, hoàn như thường */ }
        if (existing && existing.id === orderId) {
          let complete = false;
          try { complete = await orderIsComplete(env, existing); } catch { complete = false; }
          if (complete) {
            /* Fault ở câu cuối (UPDATE response) hoặc sau khi đơn
               đã đủ: đơn là thật, giữ kho/coupon/rate/claim, ghi
               bù response nếu được rồi trả chính đơn đó. */
            committedCode = code;
            if (claimed) {
              await env.DB.prepare(
                `UPDATE idempotency_keys SET order_code=?,response_json=?
                 WHERE key=? AND created_at=? AND response_json=''`)
                .bind(code, JSON.stringify(result), idemKey, claimCreatedAt)
                .run().catch(() => {});
            }
            break;
          }
          /* Đơn dở của mình: dọn sạch phần đã ghi rồi hoàn. */
          await bestEffortRetry(() => env.DB.prepare(
            'DELETE FROM payments WHERE order_code=?').bind(code).run());
          await bestEffortRetry(() => env.DB.prepare(
            'DELETE FROM order_items WHERE order_code=?').bind(code).run());
          await bestEffortRetry(() => env.DB.prepare(
            'DELETE FROM order_bundle_discounts WHERE order_code=?').bind(code).run())
            .catch(() => {});
          await bestEffortRetry(() => env.DB.prepare(
            'DELETE FROM orders WHERE code=? AND id=?').bind(code, orderId).run());
          await rollbackAll();
          throw insertError;
        }
        if (isUniqueError(insertError) && codeAttempt < 5) {
          /* Trùng mã đơn người khác: gỡ mã đó khỏi claim + usage
             row trước khi thử mã mới, không để claim trỏ vào đơn
             của người khác. Gỡ không được thì dừng + hoàn. */
          try {
            if (claimed) {
              await env.DB.prepare(
                `UPDATE idempotency_keys SET order_code=''
                 WHERE key=? AND created_at=? AND response_json=''`)
                .bind(idemKey, claimCreatedAt).run();
            }
            if (q.coupon) {
              await env.DB.prepare(
                'UPDATE coupon_usages SET order_code=? WHERE id=?')
                .bind(couponPendingCode, couponUsageId).run();
            }
            if (q.gift) {
              await env.DB.prepare(
                'UPDATE gift_card_usages SET order_code=? WHERE id=?')
                .bind(giftPendingCode, giftUsageId).run();
            }
            if (q.loyaltyPoints > 0) {
              await env.DB.prepare(
                'UPDATE loyalty_ledger SET order_code=? WHERE id=?')
                .bind(loyaltyPendingCode, loyaltyLedgerId).run();
            }
          } catch (resetError) {
            await rollbackAll();
            throw resetError;
          }
          continue;
        }
        await rollbackAll();
        throw insertError;
      }
    }
    state.committed = true; /* đơn đã ghi xong: giữ lượt rate limit */
    /* Sau commit mọi việc phụ đều best-effort: lỗi ở đây không
       được hủy đơn, không xóa claim, không hoàn kho/coupon. */
    try {
      await audit(env, actor ? actor.email : 'guest', 'order.create', committedCode, q.total + ' VND');
      if (q.bundleDiscount > 0) {
        await audit(env, customerKey, 'bundle.use', committedCode,
          q.bundleApplied.map(b => b.ruleName + ' x' + b.sets +
            ' -' + b.discount).join('; '));
      }
      if (q.coupon) {
        await audit(env, customerKey, 'coupon.use', q.coupon.code,
          committedCode + ' -' + q.discount);
      }
      if (q.gift) {
        await audit(env, customerKey, 'giftcard.use', committedCode,
          'last4=' + q.gift.last4 + ' -' + q.giftAmount);
      }
      if (q.loyaltyPoints > 0) {
        await audit(env, actor ? actor.email : customerKey,
          'loyalty.redeem', committedCode,
          'points=' + q.loyaltyPoints + ' -' + q.loyaltyDiscount);
      }
      /* Lưu địa chỉ mới (tùy chọn, chỉ khi đã đăng nhập và không
         chọn địa chỉ cũ): lỗi ghi vào result của response đầu;
         replay trả result gốc đã lưu trong batch (không kèm
         savedAddress). */
      if (actor && saveAddress && !addressId) {
        try {
          result = { ...result, savedAddress: await insertAddress(env, actor.email, {
            label: addressLabel || 'Địa chỉ giao hàng',
            name, phone, province, district, ward, address: street,
            isDefault: saveAddressDefault,
          }) };
        } catch (e) { result = { ...result, savedAddressError: e.message }; }
      }
      try {
        const cart = await findCart(env, actor ? actor.email : null,
          guestCartSessionId(request, data));
        if (cart) {
          await env.DB.prepare('DELETE FROM cart_items WHERE cart_id=?')
            .bind(cart.id).run();
          /* Đặt hàng xong giỏ rỗng: giỏ lần sau là giỏ mới, được
             nhắc bỏ quên lại (xóa dấu reminded cũ). */
          await forgetCartReminder(env, cart.id);
        }
      } catch { /* giỏ server chưa có bảng (chưa migration3) thì bỏ qua */ }
      /* Email xác nhận đơn (đơn có email; chưa cấu hình/gửi lỗi
         thì vào hàng đợi mail): best-effort, lỗi gửi không hủy đơn,
         không đổi response. Replay idempotency không gửi lại vì
         đường này chỉ chạy đúng lần đơn được tạo. */
      try {
        await sendOrderConfirmationMail(env, request, {
          email: actor ? actor.email : guestEmail,
          code: committedCode, lines: q.lines, subtotal: q.subtotal,
          shippingFee: q.shippingFee, discount: q.discount,
          total: q.total, paymentMethod,
        });
      } catch { /* sendMail vốn không throw; chặn thêm cho chắc */ }
    } catch { /* đơn đã commit: bỏ qua lỗi phụ */ }
    return result;
  } catch (e) {
    /* Chỉ xóa claim khi đơn CHƯA ghi: đơn đã ghi đủ thì claim là
       đường replay duy nhất, xóa đi retry sẽ tạo đơn thứ hai. */
    if (claimed && !committedCode) {
      await bestEffortRetry(() => env.DB.prepare(`DELETE FROM idempotency_keys
        WHERE key=? AND response_json='' AND created_at=?`)
        .bind(idemKey, claimCreatedAt).run());
    }
    throw e;
  }
}
/* Hoàn kho đúng một lần nhờ cờ stock_restored + UPDATE có điều kiện.
   Một mốc `at` duy nhất cho toàn bộ giao dịch hủy (caller patch
   đơn truyền mốc patch của nó; cron expire không truyền thì lấy
   nowIso() một lần tại đây): orders.updated_at, variants/
   products.updated_at khi hoàn kho, audit payment.refund/
   order.cancel và mọi audit/ledger của refundOrderExtras đều
   dùng chung mốc này để timeline khớp orders.updated_at, không
   lệch vài ms vì mỗi UPDATE/audit gọi nowIso() riêng.
   payments.paid_at gốc giữ nguyên (chỉ đổi status). */
/* Mốc thắng của họ giao dịch hủy/hoàn tiền đồng thời: lượt thua
   race (hủy lặp đọc thấy đơn đã hủy, webhook refund thua hủy tay
   và ngược lại) phải dùng orders.updated_at của lượt thắng cho
   audit/ledger/extras, không mốc riêng tách họ timestamp 1-3ms.
   Chỉ nhận diện đồng thời khi mốc thắng còn gần mốc lượt này
   (<=10 giây): heal tuần tự đơn hủy/hoàn từ lâu (updated_at cũ)
   vẫn mốc heal mới, orders nguyên. Đã có audit
   order.extras_refund_pending từ mốc thắng trở đi nghĩa là lượt
   thắng đã kết thúc mà extras còn nợ -> heal tuần tự mốc mới,
   không lùi extras về mốc thắng. */
const FAMILY_AT_WINDOW_MS = 10000;
function recentFamilyAt(updatedAt, at) {
  const u = Date.parse(updatedAt || ''), a = Date.parse(at || '');
  return Number.isFinite(u) && Number.isFinite(a) &&
    Math.abs(a - u) <= FAMILY_AT_WINDOW_MS ? updatedAt : null;
}
async function extrasFamilyAt(env, order, ts) {
  try {
    const fresh = await env.DB.prepare(
      `SELECT order_status,payment_status,updated_at FROM orders
       WHERE code=?`).bind(order.code).first();
    if (!fresh || (fresh.order_status !== 'cancelled' &&
        fresh.payment_status !== 'refunded')) return ts;
    const winner = recentFamilyAt(fresh.updated_at, ts);
    if (!winner || winner === ts) return ts;
    const pending = await env.DB.prepare(
      `SELECT at FROM audit_log WHERE target=?
         AND action='order.extras_refund_pending' AND at>=?
       LIMIT 1`).bind(order.code, winner).first();
    return pending ? ts : winner;
  } catch { return ts; }
}
/* Hòa giải orders/payments legacy lệch khi hủy, dùng chung cho
   hủy lần đầu (cancelOrderOnce), hủy lặp đơn đã hủy, hoàn tay
   refund-extras và cron quét pending: hủy lặp phải hòa giải như
   lần đầu, idempotent, không hoàn kho/audit order.cancel trùng.
   Bằng chứng đã từng trả tiền: orders.payment_status
   paid/refunded HOẶC có dòng payments paid/refunded. Có bằng
   chứng thì orders sang refunded và mọi dòng payments
   paid/refunded/cancelled/failed sang refunded, riêng dòng
   unpaid chưa từng trả thì cancelled. Không bằng chứng thì
   orders giữ nguyên, payments unpaid->cancelled còn
   cancelled/failed giữ nguyên. Một mốc gốc paid_at duy nhất
   mọi phía: orders.paid_at nếu có, thiếu thì paid_at non-null
   đầu tiên của payments; không phía nào có mốc thì giữ NULL
   (không bịa mốc hủy thành mốc đã trả). Orders đã refunded sẵn
   chỉ heal paid_at NULL, không đụng updated_at/audit; chỉ lượt
   chuyển orders sang refunded mới audit payment.refund một lần
   cùng mốc ts và ghi updated_at=ts (hủy lần đầu ts đã là
   updated_at, hủy lặp tuần tự là mốc heal, thua race là mốc
   thắng nên không tách họ timestamp).
   Điểm cố định idempotent: dòng unpaid chưa từng trả chuyển
   cancelled kèm cờ payments.cancelled_unpaid=1 (cột riêng,
   migration9 phần 5; schema.sql khớp) + marker nội bộ trong
   raw_payload (không lộ ở export/API thanh toán) để phân biệt
   với dòng cancelled legacy có sẵn — cancelled legacy khi
   orders paid/unpaid/cancelled/refunded có bằng chứng vẫn lật
   refunded ở lượt hòa giải đầu, còn cancelled sinh từ unpaid
   giữ nguyên ở mọi lượt sau (orders refunded + payments chỉ
   refunded/cancelled-có-cờ là nhất quán, không hòa lại, không
   lật lặng lẽ kèm paid_at mà thiếu audit/updated_at). Cờ cột
   riêng sống sót qua restore từ backup: backup không xuất
   raw_payload nhưng xuất cờ suy ra cancelled_unpaid (chỉ 1
   khi status cancelled và cột/marker exact-line chứng minh),
   đường restore ghi cờ đó vào cột; marker cũ trong raw_payload
   được nhận diện exact-line (một dòng nguyên vẹn, không phải
   chuỗi con 'x<marker>2') và nâng sang cột ở lượt hòa giải đầu
   (adoption) nên strip raw_payload sau đó không mất điểm cố
   định. Restore kiểu cũ bỏ cả cờ lẫn raw: đơn đã refunded +
   dòng cancelled paid_at NULL + đã có audit payment.refund
   (hòa giải hoàn tiền đã chạy, audit_log cũng nằm trong
   backup) ở đường heal lặp (onlyIfMismatch) được coi là điểm
   cố định, không lật lặng lẽ; hủy lần đầu/hoàn tay vẫn lật
   cancelled legacy như cũ. paid_at của dòng cancelled/unpaid
   không thuộc mốc gốc nên không kích hoạt hòa giải lại. */
const CANCELLED_UNPAID_MARKER = 'menkote:cancelled-unpaid';
/* Marker là một dòng nguyên vẹn trong raw_payload (exact line,
   bỏ CR), không so chuỗi con: 'note\n<marker>' là marker,
   'x<marker>2' không phải. SQL dùng LIKE theo biên dòng vì
   marker không chứa %/_ nên không cần escape. */
const CANCELLED_UNPAID_LINE_SQL =
  `(replace(COALESCE(raw_payload,''),char(13),'')=?` +
  ` OR replace(COALESCE(raw_payload,''),char(13),'')` +
  ` LIKE ? || char(10) || '%'` +
  ` OR replace(COALESCE(raw_payload,''),char(13),'')` +
  ` LIKE '%' || char(10) || ?` +
  ` OR replace(COALESCE(raw_payload,''),char(13),'')` +
  ` LIKE '%' || char(10) || ? || char(10) || '%')`;
const cancelledUnpaidLineBinds = () => [
  CANCELLED_UNPAID_MARKER, CANCELLED_UNPAID_MARKER,
  CANCELLED_UNPAID_MARKER, CANCELLED_UNPAID_MARKER];
function hasCancelledUnpaidMarker(rawPayload) {
  return String(rawPayload || '').split(/\r?\n/)
    .includes(CANCELLED_UNPAID_MARKER);
}
async function reconcileCancelledPayments(env, order, actor, ts,
    opts = {}) {
  /* Adoption marker cũ -> cột cờ: dòng cancelled mang marker
     exact-line trong raw_payload (code trước migration9 phần 5
     hoặc restore chỉ mang raw) được nâng cancelled_unpaid=1
     ngay lượt hòa giải đầu, kể cả khi cổng mismatch bên dưới
     kết luận nhất quán và return sớm — sau đó strip/restore
     mất raw_payload vẫn giữ điểm cố định nhờ cột. Chưa áp
     migration9 (thiếu cột) thì giữ cơ chế marker raw như cũ,
     không vỡ luồng hủy. */
  let hasFlagCol = true;
  try {
    await env.DB.prepare(
      `UPDATE payments SET cancelled_unpaid=1
       WHERE order_code=? AND status='cancelled'
         AND COALESCE(cancelled_unpaid,0)=0
         AND ${CANCELLED_UNPAID_LINE_SQL}`)
      .bind(order.code, ...cancelledUnpaidLineBinds()).run();
  } catch (e) {
    if (!/no such column:.*cancelled_unpaid|has no column named cancelled_unpaid/i
        .test((e && e.message) || '')) throw e;
    hasFlagCol = false;
  }
  if (opts.onlyIfMismatch) {
    /* Đường heal lặp (hủy lặp/refund-extras/cron quét đơn đã
       hủy/hoàn từ trước): chỉ hòa giải khi orders/payments
       LỆCH nhau — status payments khác orders, đơn paid thiếu
       dòng payments, hoặc paid_at chưa thống nhất một mốc gốc.
       Cặp nhất quán (cancelled+paid/payments paid cùng mốc,
       cancelled+unpaid/payments unpaid) là no-op trạng thái
       thanh toán như cũ: chỉ heal extras pending, không ghi
       orders/payments/audit, updated_at nguyên. Hủy lần đầu
       và thua race hủy đồng thời không qua cổng này. */
    const fresh = await env.DB.prepare(
      `SELECT payment_status,paid_at FROM orders WHERE code=?`)
      .bind(order.code).first();
    if (!fresh) return false;
    const rows = await env.DB.prepare(
      `SELECT status,paid_at,raw_payload${
        hasFlagCol ? ',cancelled_unpaid' : ''} FROM payments
       WHERE order_code=? ORDER BY id`).bind(order.code).all();
    const pays = rows.results;
    /* Restore kiểu cũ mất cả cờ lẫn raw: audit payment.refund
       đã có + orders refunded + dòng cancelled paid_at NULL là
       điểm cố định sau hòa giải, không phải legacy chờ lật. */
    const refundAudited = fresh.payment_status === 'refunded' &&
      pays.some((r) => r.status === 'cancelled' && !r.paid_at) &&
      !!(await env.DB.prepare(
        `SELECT id FROM audit_log WHERE target=?
           AND action='payment.refund' LIMIT 1`)
        .bind(order.code).first().catch(() => null));
    const isCancelledUnpaid = (r) => r.status === 'cancelled' &&
      (Number(r.cancelled_unpaid || 0) === 1 ||
        hasCancelledUnpaidMarker(r.raw_payload) ||
        (refundAudited && !r.paid_at));
    if (refundAudited && hasFlagCol) {
      /* Chốt điểm cố định restore-mất-cờ vào cột để các lượt
         sau không phụ thuộc audit nữa; không đổi status/raw/
         paid_at/audit/updated_at nên snapshot lặp x3 nguyên. */
      await env.DB.prepare(
        `UPDATE payments SET cancelled_unpaid=1
         WHERE order_code=? AND status='cancelled'
           AND paid_at IS NULL
           AND COALESCE(cancelled_unpaid,0)=0`)
        .bind(order.code).run().catch(() => {});
    }
    const everPaidGate = fresh.payment_status === 'paid' ||
      fresh.payment_status === 'refunded' ||
      pays.some((r) => r.status === 'paid' ||
        r.status === 'refunded');
    const rootGate = fresh.paid_at ||
      (pays.find((r) => r.paid_at) || {}).paid_at || null;
    const paidAtMismatch = everPaidGate && !!rootGate &&
      (fresh.paid_at !== rootGate ||
        pays.filter((r) => r.status === 'paid' ||
            r.status === 'refunded')
          .some((r) => r.paid_at !== rootGate));
    const mismatch = paidAtMismatch ||
      (pays.length === 0
        ? fresh.payment_status === 'paid'
        : pays.some((r) => r.status !== fresh.payment_status &&
            !(fresh.payment_status === 'refunded' &&
              isCancelledUnpaid(r))));
    if (!mismatch) return false;
  }
  const payEvidence = await env.DB.prepare(
    `SELECT (SELECT payment_status FROM orders WHERE code=?) AS ps,
       EXISTS(SELECT 1 FROM payments WHERE order_code=?
         AND status IN ('paid','refunded')) AS has_paid`)
    .bind(order.code, order.code).first();
  const everPaid = !!payEvidence &&
    (payEvidence.ps === 'paid' || payEvidence.ps === 'refunded' ||
     Number(payEvidence.has_paid) === 1);
  if (everPaid) {
    const rootAt = `COALESCE(
           (SELECT paid_at FROM orders
            WHERE code=payments.order_code),
           (SELECT paid_at FROM payments p2
            WHERE p2.order_code=payments.order_code
              AND p2.paid_at IS NOT NULL ORDER BY p2.id LIMIT 1))`;
    /* Không lật dòng cancelled-có-cờ/marker exact-line; ở
       đường heal lặp, dòng cancelled paid_at NULL của đơn đã
       refunded + đã audit payment.refund (restore mất cờ/raw)
       cũng giữ nguyên. Hủy lần đầu/hoàn tay (không
       onlyIfMismatch) vẫn lật cancelled legacy như cũ. */
    const auditExemptSql = opts.onlyIfMismatch
      ? ` AND NOT (status='cancelled' AND paid_at IS NULL
           AND EXISTS(SELECT 1 FROM orders
             WHERE code=payments.order_code
               AND payment_status='refunded')
           AND EXISTS(SELECT 1 FROM audit_log
             WHERE target=payments.order_code
               AND action='payment.refund'))`
      : '';
    await env.DB.prepare(
      `UPDATE payments SET status='refunded',
         paid_at=COALESCE(${rootAt},paid_at)
       WHERE order_code=?
         AND status IN ('paid','refunded','cancelled','failed')
         AND NOT (status='cancelled' AND
           (${hasFlagCol
             ? 'COALESCE(cancelled_unpaid,0)=1 OR ' : ''}${
             CANCELLED_UNPAID_LINE_SQL}))
         ${auditExemptSql}
         AND (status<>'refunded' OR (${rootAt} IS NOT NULL
           AND paid_at IS NOT ${rootAt}))`)
      .bind(order.code, ...cancelledUnpaidLineBinds()).run();
  }
  await env.DB.prepare(
    `UPDATE payments SET status='cancelled',
       ${hasFlagCol ? 'cancelled_unpaid=1,' : ''}
       raw_payload=CASE
         WHEN ${CANCELLED_UNPAID_LINE_SQL}
           THEN raw_payload
         WHEN COALESCE(raw_payload,'')='' THEN ?
         ELSE raw_payload || char(10) || ? END
     WHERE order_code=? AND status='unpaid'`)
    .bind(...cancelledUnpaidLineBinds(),
      CANCELLED_UNPAID_MARKER, CANCELLED_UNPAID_MARKER,
      order.code).run();
  if (everPaid) {
    const freshPay = await env.DB.prepare(
      'SELECT payment_status FROM orders WHERE code=?')
      .bind(order.code).first();
    const freshPayStatus = freshPay ? freshPay.payment_status
      : order.payment_status;
    if (freshPayStatus !== 'refunded') {
      const payRes = await env.DB.prepare(
        `UPDATE orders SET payment_status='refunded',
           paid_at=COALESCE(paid_at,
             (SELECT paid_at FROM payments WHERE order_code=?
               AND paid_at IS NOT NULL ORDER BY id LIMIT 1)),
           updated_at=?,updated_by=?
         WHERE code=? AND payment_status<>'refunded'`)
        .bind(order.code, ts, actor, order.code).run();
      if (payRes.meta && payRes.meta.changes === 1) {
        await audit(env, actor, 'payment.refund', order.code,
          order.total + ' VND', ts);
      }
    } else {
      /* Đã refunded sẵn: heal orders.paid_at NULL từ mốc gốc
         payments, không ghi đè updated_at/mốc thắng race. */
      await env.DB.prepare(
        `UPDATE orders SET paid_at=
           (SELECT paid_at FROM payments WHERE order_code=?
             AND paid_at IS NOT NULL ORDER BY id LIMIT 1)
         WHERE code=? AND payment_status='refunded'
           AND paid_at IS NULL
           AND EXISTS(SELECT 1 FROM payments WHERE order_code=?
             AND paid_at IS NOT NULL)`)
        .bind(order.code, order.code, order.code).run();
    }
  }
  return everPaid;
}
async function cancelOrderOnce(env, order, actor, at) {
  let ts = at || nowIso();
  /* Webhook refund đồng thời đã chuyển payment_status='refunded'
     + updated_at=mốc webhook trước/sau khi patch đọc đơn: hủy
     tay là nửa còn lại của cùng họ giao dịch nên nhận mốc thắng
     đó cho orders/stock/audit/extras, không ghi đè updated_at
     bằng mốc riêng. UPDATE kèm điều kiện payment_status tươi
     vừa đọc: webhook chen giữa lần đọc và UPDATE thì UPDATE
     trượt, vòng sau đọc lại và nhận mốc thắng. Hủy tuần tự lâu
     sau refund (updated_at cũ, snapshot đã refunded) vẫn mốc
     hủy mới. */
  let claimed = false;
  for (let attempt = 0; attempt < 3 && !claimed; attempt++) {
    const fresh = await env.DB.prepare(
      `SELECT order_status,payment_status,stock_restored,updated_at
       FROM orders WHERE code=?`).bind(order.code).first();
    if (!fresh || fresh.order_status === 'cancelled' ||
        Number(fresh.stock_restored || 0) !== 0) return false;
    if (fresh.payment_status === 'refunded' && fresh.updated_at) {
      const winner = order.payment_status !== 'refunded'
        ? fresh.updated_at
        : recentFamilyAt(fresh.updated_at, ts);
      if (winner) ts = winner;
    }
    const res = await env.DB.prepare(
      `UPDATE orders SET order_status='cancelled',stock_restored=1,updated_at=?,updated_by=?
       WHERE code=? AND order_status<>'cancelled'
         AND COALESCE(stock_restored,0)=0 AND payment_status=?`)
      .bind(ts, actor, order.code, fresh.payment_status).run();
    claimed = !!(res.meta && res.meta.changes === 1);
  }
  if (!claimed) return false;
  /* Hoàn theo variant đã snapshot trong items_json; đơn cũ chưa có
     variantId thì hoàn vào products.stock như trước và không sync.
     Variant đã bị xóa khỏi catalog: vẫn cộng products.stock (phòng
     sản phẩm không còn variant nào) rồi sync lại từ variants còn lại
     để products.stock không lệch tổng tồn variant. */
  const syncPids = new Set();
  for (const line of JSON.parse(order.items_json || '[]')) {
    let restored = false;
    if (line.variantId) {
      const res = await env.DB.prepare(
        'UPDATE variants SET stock=stock+?,updated_at=? WHERE id=?')
        .bind(line.qty, ts, line.variantId).run();
      restored = !!(res.meta && res.meta.changes === 1);
      syncPids.add(line.id);
    }
    if (!restored) {
      /* Legacy không variantId (không sync) và variant đã xóa mà
         sản phẩm không còn variant nào (sync không ghi): chính
         UPDATE hoàn kho này phải ghi products.updated_at cùng
         mốc ts của đơn, không giữ sentinel cũ. Còn variant thì
         syncProductFromVariants bên dưới ghi lại stock +
         updated_at cùng ts. */
      await env.DB.prepare(
        'UPDATE products SET stock=stock+?,updated_at=? WHERE id=?')
        .bind(line.qty, ts, line.id).run();
      /* Dòng legacy cùng sản phẩm với dòng variant KHÔNG xóa
         sync: products.stock là tồn suy ra từ variants nên sync
         cuối phải chạy bất kể thứ tự dòng (variant trước/legacy
         trước đều về tổng tồn variant, vd 12, không 13 vs 12
         phụ thuộc thứ tự). Chỉ đơn toàn legacy (không dòng
         variant nào của sản phẩm) mới không sync, giữ hoàn
         products.stock như cũ. */
    }
  }
  for (const pid of syncPids) await syncProductFromVariants(env, pid, ts);
  await reconcileCancelledPayments(env, order, actor, ts);
  await audit(env, actor, 'order.cancel', order.code, 'hoàn kho', ts);
  /* Hoàn thẻ quà/điểm đã đổi + thu hồi điểm đã tích (nếu có),
     mỗi phần đúng một lần nhờ cổng riêng của nó. Áp cả cho hủy
     tay lẫn expire-unpaid (cùng đi qua cancelOrderOnce). */
  await refundOrderExtras(env, order, actor, ts);
  /* Hoàn kho có thể đưa tồn 0 -> >0: báo khách chờ hàng. Cron hủy
     đơn không có request gốc của khách nên link mail dùng SITE_URL
     nếu cấu hình, không thì bỏ link. */
  const restoredPids = [...new Set(
    JSON.parse(order.items_json || '[]').map((l) => l.id).filter(Boolean))];
  if (restoredPids.length) {
    await notifyStockAlerts(env, null, restoredPids).catch(() => {});
  }
  /* Trả mốc họ giao dịch thực dùng (có thể là mốc webhook thắng
     race) để caller patch ghi audit order.update cùng mốc;
     cron expire chỉ xét truthy. Thua race trả false như cũ. */
  return ts;
}
/* So sánh bí mật hằng thời gian: băm SHA-256 cả hai phía rồi XOR
   từng byte, không rò độ dài/nội dung qua thời gian phản hồi và
   không dừng sớm ở byte khác đầu tiên. */
async function timingSafeEqualStr(a, b) {
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b))),
  ]);
  const ba = new Uint8Array(da), bb = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}
/* Xác thực endpoint cron dùng chung (hết hạn đơn, hàng đợi mail).
   Hai đường:
   - Cron ngoài: header X-Cron-Secret khớp env CRON_SECRET (đặt ở
     Cloudflare Pages > Settings > Variables and secrets, xem
     README). Chưa cấu hình CRON_SECRET mà đã gửi header thì 503
     rõ ràng, không tự bịa secret; secret sai trả 401 và KHÔNG rơi
     xuống đường đăng nhập.
   - Người dùng đăng nhập gọi tay: permission cho trước (vd
     order.update) hoặc, khi permission=null, chỉ owner/admin.
   Trả actor ('cron' hoặc email) để ghi audit. */
async function requireCronOrAdmin(env, request, permission) {
  const cronSecret = request.headers.get('X-Cron-Secret');
  if (cronSecret !== null) {
    if (!env.CRON_SECRET || typeof env.CRON_SECRET !== 'string' ||
        !env.CRON_SECRET.trim()) {
      throw httpError(503, 'Chưa cấu hình CRON_SECRET trên Cloudflare Pages nên cron chưa chạy được.');
    }
    if (!await timingSafeEqualStr(cronSecret, env.CRON_SECRET)) {
      throw httpError(401, 'X-Cron-Secret không đúng.');
    }
    return 'cron';
  }
  const user = await currentUser(env, request, permission);
  if (!permission && !['owner', 'admin'].includes(user.role)) {
    throw httpError(403, 'Chỉ chủ shop/quản trị (owner/admin) hoặc cron mới gọi được thao tác này.');
  }
  return user.email;
}
/* Quét hủy đơn chuyển khoản quá hạn (cron hoặc order.update). */
async function expireUnpaidOrders(env, request) {
  const actor = await requireCronOrAdmin(env, request, 'order.update');
  const rows = await env.DB.prepare(
    `SELECT * FROM orders WHERE payment_method='bank' AND payment_status='unpaid'
     AND order_status IN ('new','confirmed') AND expires_at IS NOT NULL AND expires_at<?`)
    .bind(nowIso()).all();
  let cancelled = 0;
  for (const order of rows.results) {
    if (await cancelOrderOnce(env, order, actor)) cancelled++;
  }
  /* Mỗi lượt cron cũng thử hoàn lại phần phụ còn pending của đơn
     đã hủy/đã hoàn tiền (lỗi thoáng qua lần đầu không mất hoàn
     vĩnh viễn). Lỗi quét pending không chặn kết quả expire. */
  let extras = { scanned: 0, healed: 0 };
  try { extras = await retryPendingOrderExtras(env, actor); }
  catch { /* lượt cron sau quét lại */ }
  await audit(env, actor, 'order.expire_unpaid', '',
    cancelled + ' đơn, extras pending quét ' + extras.scanned +
    ' lành ' + extras.healed);
  return { scanned: rows.results.length, cancelled,
    extrasScanned: extras.scanned, extrasHealed: extras.healed };
}
async function adminSaveCoupon(env, request, c) {
  const user = await currentUser(env, request, 'coupon.write');
  const code = optionalStringField(c, 'code', 'Mã coupon', 40).toUpperCase();
  if (!code) throw httpError(400, 'Coupon cần mã.');
  const typeRaw = optionalStringField(c, 'type', 'Loại coupon', 20);
  if (typeRaw && !['percent', 'fixed'].includes(typeRaw)) {
    throw httpError(400, 'Loại coupon không hợp lệ: chỉ nhận percent hoặc fixed.');
  }
  const startsAt = textField(c, 'startsAt', 'Ngày bắt đầu coupon', 40);
  const endsAt = textField(c, 'endsAt', 'Ngày kết thúc coupon', 40);
  for (const [label, value] of [['Ngày bắt đầu coupon', startsAt],
      ['Ngày kết thúc coupon', endsAt]]) {
    if (value && Number.isNaN(Date.parse(value))) {
      throw httpError(400, label + ' không phải ngày hợp lệ.');
    }
  }
  const usageLimit = Math.max(0, numberField(c, 'usageLimit', 'Giới hạn lượt coupon'));
  const perUserLimit = Math.max(0, numberField(c, 'perUserLimit', 'Giới hạn lượt mỗi khách'));
  if (!Number.isInteger(usageLimit) || !Number.isInteger(perUserLimit)) {
    throw httpError(400, 'Giới hạn lượt coupon phải là số nguyên.');
  }
  /* Giá trị coupon không âm; percent trong 0-100. Không kẹp
     thầm giá trị âm/>100 thành 0/100: admin nhập sai phải nhận
     400 rõ ràng thay vì lưu mã khác ý định. */
  const couponValue = numberField(c, 'value', 'Giá trị coupon');
  if (couponValue < 0) throw httpError(400, 'Giá trị coupon không được âm.');
  if ((typeRaw || 'percent') === 'percent' && couponValue > 100) {
    throw httpError(400, 'Coupon phần trăm tối đa 100.');
  }
  const data = {
    type: typeRaw || 'percent',
    value: couponValue,
    minSubtotal: Math.max(0, numberField(c, 'minSubtotal', 'Đơn tối thiểu của coupon')),
    maxDiscount: Math.max(0, numberField(c, 'maxDiscount', 'Giảm tối đa của coupon')),
    usageLimit, perUserLimit,
    startsAt: startsAt || null, endsAt: endsAt || null,
    active: booleanField(c, 'active', 'Trạng thái coupon') === false ? 0 : 1,
  };
  const existing = await env.DB.prepare('SELECT id FROM coupons WHERE UPPER(code)=?').bind(code).first();
  if (existing) {
    await env.DB.prepare(`UPDATE coupons SET type=?,value=?,min_subtotal=?,max_discount=?,usage_limit=?,
      per_user_limit=?,starts_at=?,ends_at=?,active=? WHERE id=?`)
      .bind(data.type, data.value, data.minSubtotal, data.maxDiscount, data.usageLimit,
        data.perUserLimit, data.startsAt, data.endsAt, data.active, existing.id).run();
    await audit(env, user.email, 'coupon.update', code, JSON.stringify(data));
    return { id: existing.id, code };
  }
  const id = crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO coupons(id,code,type,value,min_subtotal,starts_at,ends_at,
      usage_limit,used_count,max_discount,per_user_limit,active) VALUES(?,?,?,?,?,?,?,?,0,?,?,?)`)
    .bind(id, code, data.type, data.value, data.minSubtotal, data.startsAt, data.endsAt,
      data.usageLimit, data.maxDiscount, data.perUserLimit, data.active).run();
  await audit(env, user.email, 'coupon.create', code, JSON.stringify(data));
  return { id, code };
}
/* Dòng thời gian trạng thái đơn cho khách (giai đoạn 9): suy từ
   audit_log của chính đơn + trạng thái hiện tại, CHỈ trả mốc và
   nhãn song ngữ — tuyệt đối không trả actor/email/IP/ghi chú
   admin/detail nội bộ. Mốc nào chưa xảy ra không bịa: đơn cũ
   thiếu audit chỉ suy tối thiểu mốc tạo đơn (created_at) + mốc
   trạng thái hiện tại (updated_at) + thanh toán nếu đã paid/
   refunded, không tự chế các mốc trung gian đã qua mà không có
   bằng chứng thời gian. */
const TIMELINE_LABELS = {
  created: ['Đã đặt hàng', 'Order placed'],
  confirmed: ['Đã xác nhận', 'Confirmed'],
  packing: ['Đang đóng gói', 'Packing'],
  shipping: ['Đang giao hàng', 'Out for delivery'],
  delivered: ['Đã giao hàng', 'Delivered'],
  cancelled: ['Đã hủy', 'Cancelled'],
  paid: ['Đã thanh toán', 'Payment received'],
  refunded: ['Đã hoàn tiền', 'Refund issued'],
  unpaid: ['Chưa thanh toán', 'Unpaid'],
};
async function orderTimeline(env, order) {
  const payTypes = ['paid', 'refunded', 'unpaid'];
  const rank = { new: 0, confirmed: 1, packing: 2, shipping: 3,
    delivered: 4 };
  /* Chỉ nhận ISO thật: YYYY-MM-DD hoặc YYYY-MM-DDTHH:MM:SS
     (.fff) kèm Z/offset ±HH:MM/±HHMM, ngày phải tồn tại trên
     lịch (2026-02-30, 2026-13-01, giờ 25 đều hỏng). Chuỗi
     Date.parse nuốt được nhưng không phải ISO (Jan 5 2026,
     2026/01/03, có khoảng trắng bao) coi như hỏng, không lộ
     nguyên văn ra timeline. Mốc hợp lệ chuẩn hóa về UTC ISO
     (offset +07 đổi đúng thời gian thật) để hiển thị và sắp
     xếp theo thời gian thật, không theo chuỗi. */
  const parseIsoAt = (at) => {
    if (typeof at !== 'string') return NaN;
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/i
      .exec(at);
    if (!m) return NaN;
    const year = Number(m[1]), month = Number(m[2]),
      day = Number(m[3]);
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31,
      31, 30, 31, 30, 31][month - 1];
    if (!daysInMonth || day < 1 || day > daysInMonth) return NaN;
    if (m[4] !== undefined &&
        (Number(m[4]) > 23 || Number(m[5]) > 59 ||
         Number(m[6]) > 59)) return NaN;
    if (m[8] && m[8].toUpperCase() !== 'Z') {
      const off = /^[+-](\d{2}):?(\d{2})$/.exec(m[8]);
      if (!off || Number(off[1]) > 23 || Number(off[2]) > 59) {
        return NaN;
      }
    }
    /* Không offset: hiểu là UTC (audit/paid_at hệ thống đều
       ghi Z; dữ liệu cũ thiếu offset không được lệch theo múi
       giờ máy chủ). */
    const iso = m[4] === undefined
      ? at + 'T00:00:00.000Z'
      : m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' +
        m[5] + ':' + m[6] + (m[7] || '') +
        (m[8] ? m[8].toUpperCase() : 'Z');
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? NaN : ms;
  };
  const createdMs = parseIsoAt(order.created_at);
  const createdAt = Number.isNaN(createdMs)
    ? '' : new Date(createdMs).toISOString();
  /* Mốc audit at rỗng/hỏng hoặc trước lúc tạo đơn (lệch đồng hồ/
     dữ liệu cũ) không được đứng trước created hay lộ chuỗi rác:
     kẹp về created_at, thứ tự ghi audit (_seq) vẫn giữ. */
  const normAt = (at) => {
    const ms = parseIsoAt(at);
    if (Number.isNaN(ms)) return createdAt;
    if (!Number.isNaN(createdMs) && ms < createdMs) return createdAt;
    return new Date(ms).toISOString();
  };
  const atMs = (at) => {
    const ms = parseIsoAt(at);
    return Number.isNaN(ms) ? -Infinity : ms;
  };
  const raw = [];
  let seq = 0;
  const mkEvent = (type, at) => ({ type, at: normAt(at),
    labelVi: TIMELINE_LABELS[type][0],
    labelEn: TIMELINE_LABELS[type][1], _seq: seq++ });
  const collect = (type, at) => {
    if (!TIMELINE_LABELS[type]) return;
    raw.push(mkEvent(type, at));
  };
  let rows = [];
  try {
    const r = await env.DB.prepare(
      `SELECT id,at,action,detail FROM audit_log
       WHERE target=? ORDER BY id`).bind(order.code).all();
    rows = r.results || [];
  } catch { rows = []; /* thiếu audit_log: suy tối thiểu bên dưới */ }
  /* Thứ tự audit theo thời gian thật của at đã chuẩn hóa (at
     offset +07 không xếp theo chuỗi, at hỏng kẹp về created),
     cùng mốc giữ thứ tự ghi (id): chuỗi thanh toán luân phiên
     và khử trùng mốc đầu tiên đều theo thứ tự này. */
  rows = rows.map((row, i) => ({ row, i,
    ms: (() => { const ms = parseIsoAt(row.at);
      if (Number.isNaN(ms)) return createdMs;
      return !Number.isNaN(createdMs) && ms < createdMs
        ? createdMs : ms; })() }))
    .sort((a, b) => ((Number.isNaN(a.ms) ? -Infinity : a.ms) -
        (Number.isNaN(b.ms) ? -Infinity : b.ms)) ||
      ((a.row.id ?? a.i) - (b.row.id ?? b.i)))
    .map((x) => x.row);
  for (const row of rows) {
    if (row.action === 'order.create') collect('created', row.at);
    else if (row.action === 'order.cancel') collect('cancelled', row.at);
    else if (row.action === 'order.update') {
      try {
        const patch = JSON.parse(row.detail || '{}');
        /* Whitelist trạng thái ĐƠN thật: detail.orderStatus='paid'
           (hay 'refunded'/giá trị lạ) không được biến thành mốc
           thanh toán — mốc paid/refunded/unpaid chỉ từ action
           payment.*. */
        if (patch && ['confirmed','packing','shipping','delivered',
            'cancelled'].includes(patch.orderStatus)) {
          collect(patch.orderStatus, row.at);
        }
      } catch { /* detail không phải JSON: bỏ qua, không lộ ra */ }
    } else if (row.action === 'payment.paid' ||
        row.action === 'payment.webhook.paid') collect('paid', row.at);
    else if (row.action === 'payment.refund' ||
        row.action === 'payment.webhook.refunded') collect('refunded', row.at);
    else if (row.action === 'payment.unpaid') collect('unpaid', row.at);
  }
  /* Đối chiếu mốc cancelled audit với trạng thái HIỆN TẠI:
     cancelled là trạng thái cuối nên hiện không cancelled mà
     audit có cancelled là dữ liệu lệch — bỏ mốc cancelled để
     không hiện cả cancelled lẫn trạng thái hiện tại (confirmed
     suy luận ở dưới chốt cuối dòng đơn). Hiện cancelled thì giữ
     tiến trình trước đó + cancelled. Các mốc tiến trình audit
     khác giữ nguyên kể cả khi lệch trạng thái hiện tại (audit
     confirmed/delivered, hiện new): đó là lịch sử ghi thật,
     không tự ý xóa; mốc suy luận hiện tại bổ sung ở dưới. */
  const curOrder = order.order_status;
  let events = raw.filter((e) =>
    e.type !== 'cancelled' || curOrder === 'cancelled');
  /* Thanh toán hiện unpaid VÀ audit cho thấy chuyển sang unpaid
     sau paid/refunded (kế toán đánh dấu chưa thanh toán lại,
     action payment.unpaid): timeline kết thúc dòng thanh toán ở
     mốc 'Chưa thanh toán' tại thời điểm unpaid đó và không còn
     khẳng định đã thanh toán/hoàn tiền. Audit chỉ có paid/
     refunded mà hiện unpaid nhưng KHÔNG có payment.unpaid là dữ
     liệu lệch chưa rõ nguyên nhân: giữ nguyên lịch sử audit
     (không bịa mốc unpaid suy luận, không xóa mốc paid thật).
     Chưa từng có audit thanh toán thì không bịa mốc unpaid —
     unpaid là trạng thái đầu mặc định. */
  const curPay = order.payment_status;
  if (curPay === 'unpaid') {
    const payEvents = events.filter((e) => payTypes.includes(e.type));
    const lastPay = payEvents[payEvents.length - 1];
    const hadPaidOrRefund = payEvents
      .some((e) => e.type === 'paid' || e.type === 'refunded');
    if (lastPay && lastPay.type === 'unpaid' && hadPaidOrRefund) {
      events = events.filter((e) => !payTypes.includes(e.type));
      /* Mốc unpaid này đứng sau paid/refunded thật nên được giữ
         dù sau khi gộp nó thành mốc thanh toán đầu tiên còn lại
         (phân biệt với unpaid mở đầu chưa từng thanh toán). */
      lastPay._afterPaid = true;
      events.push(lastPay);
    }
  }
  /* Khử trùng theo thứ tự ghi audit: mốc đơn mỗi loại một lần
     (lần đầu), mốc thanh toán luân phiên được lặp paid ->
     unpaid -> paid / paid -> refunded -> paid nhưng không lặp
     cùng loại liên tiếp; unpaid mở đầu khi chưa từng paid/
     refunded là trạng thái mặc định của đơn mới, bỏ ở MỌI
     trạng thái hiện tại (kể cả hiện unpaid: audit [unpaid]/
     [unpaid,unpaid] không thành mốc 'Chưa thanh toán'), trừ
     mốc unpaid đã gộp ở trên vốn đứng sau paid/refunded thật. */
  const seenOrder = new Set();
  let lastKeptPay = null;
  events = events.filter((e) => {
    if (payTypes.includes(e.type)) {
      if (e.type === 'unpaid' && !lastKeptPay &&
          !e._afterPaid) return false;
      if (lastKeptPay === e.type) return false;
      lastKeptPay = e.type;
      return true;
    }
    if (seenOrder.has(e.type)) return false;
    seenOrder.add(e.type);
    return true;
  });
  /* Suy tối thiểu cho đơn cũ/thiếu audit, chỉ mốc chắc chắn đã
     xảy ra theo chính bản ghi đơn. */
  const push = (type, at) => {
    if (payTypes.includes(type)) {
      const lastPay = [...events].reverse()
        .find((e) => payTypes.includes(e.type));
      if (lastPay && lastPay.type === type) return;
    } else {
      if (seenOrder.has(type)) return;
      seenOrder.add(type);
    }
    events.push(mkEvent(type, at));
  };
  push('created', order.created_at);
  if (curOrder === 'cancelled' ||
      (curOrder in rank && curOrder !== 'new')) {
    push(curOrder, order.updated_at || order.created_at);
  }
  /* Mốc thanh toán suy luận khớp trạng thái HIỆN TẠI ở cuối dòng
     thanh toán, cả hai chiều: audit dừng unpaid/refunded mà
     hiện paid (paid_at có thể là mốc paid đầu cũ hơn) thì mốc
     paid suy luận đặt tại max(updated_at, mốc thanh toán audit
     cuối); ngược lại audit dừng paid/unpaid mà hiện refunded
     cũng vậy. Dedup trong push() chỉ bỏ mốc suy luận khi mốc
     thanh toán cuối đã cùng loại. */
  if (curPay === 'paid' || curPay === 'refunded') {
    const lastPayEvent = [...events].reverse()
      .find((e) => payTypes.includes(e.type));
    let at = curPay === 'paid'
      ? (order.paid_at || order.updated_at || order.created_at)
      : (order.updated_at || order.created_at);
    if (lastPayEvent && lastPayEvent.type !== curPay &&
        atMs(normAt(at)) <= atMs(lastPayEvent.at)) {
      const updated = normAt(order.updated_at || '');
      at = atMs(updated) > atMs(lastPayEvent.at)
        ? updated : lastPayEvent.at;
    }
    push(curPay, at);
  }
  /* created luôn đứng đầu; các mốc còn lại theo thời gian thật
     (epoch của at đã chuẩn hóa UTC, không so chuỗi offset),
     cùng timestamp giữ nguyên thứ tự ghi audit / thứ tự suy
     luận, không xếp lại theo rank loại mốc. */
  events.sort((a, b) =>
    ((a.type === 'created' ? 0 : 1) - (b.type === 'created' ? 0 : 1)) ||
    (atMs(a.at) - atMs(b.at)) || (a._seq - b._seq));
  for (const e of events) { delete e._seq; delete e._afterPaid; }
  return events;
}
function publicOrder(o, timeline) {
  return { code: o.code, createdAt: o.created_at, customerName: o.customer_name, phone: o.phone,
    address: o.address, items: JSON.parse(o.items_json || '[]'), subtotal: o.subtotal,
    shippingFee: o.shipping_fee, discount: o.discount, total: o.total,
    paymentMethod: o.payment_method, paymentStatus: o.payment_status,
    orderStatus: o.order_status, note: o.note, expiresAt: o.expires_at || null,
    giftAmount: Number(o.gift_amount || 0),
    giftLast4: o.gift_card_last4 || '',
    loyaltyPointsUsed: Number(o.loyalty_points_used || 0),
    loyaltyDiscount: Number(o.loyalty_discount || 0),
    loyaltyPointsEarned: Number(o.loyalty_points_earned || 0),
    bundleDiscount: Number(o.bundle_discount || 0),
    ...(timeline ? { timeline } : {}) };
}
async function lookupOrder(env, url) {
  const rawPhone = clean(url.searchParams.get('phone'), 30);
  const o = await env.DB.prepare('SELECT * FROM orders WHERE code=? AND phone=?')
    .bind(clean(url.searchParams.get('code'), 40), normalizePhoneVN(rawPhone) || rawPhone).first();
  if (!o) throw httpError(404, 'Không tìm thấy đơn với mã và số điện thoại này.');
  return publicOrder(o, await orderTimeline(env, o));
}
async function myOrders(env, request) {
  const user = await currentUser(env, request, 'order.own');
  const rows = await env.DB.prepare('SELECT * FROM orders WHERE customer_email=? ORDER BY created_at DESC')
    .bind(user.email).all();
  const out = [];
  for (const o of rows.results) {
    out.push(publicOrder(o, await orderTimeline(env, o)));
  }
  return out;
}

/* ---------- Tồn thấp + thông báo hết hàng + nhắc giỏ (giai đoạn 7) ---------- */
/* Ngưỡng tồn thấp cấu hình ở settings.lowStockThreshold (admin sửa
   qua POST admin/settings), mặc định 3 như dashboard cũ (stock<=3).
   Giá trị hỏng trong DB (không phải số nguyên 0-10000) rơi về 3. */
async function lowStockThreshold(env) {
  const raw = await setting(env, 'lowStockThreshold', '3');
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 10000 ? n : 3;
}
/* POST /api/stock-alerts — khách (kể cả vãng lai) đăng ký email
   nhận thông báo khi sản phẩm/variant hết hàng có hàng lại.
   Body: {email, productId, variantId?}. variantId rỗng = theo dõi
   cấp sản phẩm (bất kỳ variant đang bán nào có hàng). Đăng ký
   trùng email+sản phẩm+variant đang pending là idempotent (một
   dòng, nhờ unique index một phần ở migration7). Sản phẩm đang
   còn hàng: ghi mail queue báo ngay + đánh dấu notified, không
   treo pending chờ đợt hết hàng sau. Rate limit theo IP chống
   spam đăng ký email người khác. */
async function createStockAlert(env, request, data) {
  const email = optionalStringField(data, 'email', 'Email', 160).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw httpError(400, 'Email không hợp lệ.');
  }
  const productId = optionalStringField(data, 'productId', 'Mã sản phẩm', 80) ||
    optionalStringField(data, 'id', 'Mã sản phẩm', 80);
  const variantId = optionalStringField(data, 'variantId', 'Mã variant', 80);
  if (!productId && !variantId) {
    throw httpError(400, 'Cần productId (hoặc variantId) để đăng ký thông báo.');
  }
  if (!await rateConsume(env, 'stock-alert:' + clientIp(env, request), 10, 3600)) {
    throw rateLimitError();
  }
  let variant = null;
  if (variantId) {
    variant = await env.DB.prepare('SELECT * FROM variants WHERE id=?')
      .bind(variantId).first();
    if (!variant) throw httpError(404, 'Không tìm thấy variant.');
    if (productId && variant.product_id !== productId) {
      throw httpError(400, 'Variant không thuộc sản phẩm đã chọn.');
    }
  }
  const pid = productId || variant.product_id;
  const prod = await env.DB.prepare('SELECT * FROM products WHERE id=?')
    .bind(pid).first();
  if (!prod || prod.active === 0) {
    throw httpError(404, 'Không tìm thấy sản phẩm đang bán.');
  }
  /* Đang còn hàng mà email này đã được báo cho đúng sản phẩm/
     variant này rồi: đăng ký lại là idempotent, không tạo dòng
     pending mới để notifyStockAlerts gửi mail thứ hai. (Hết hàng
     trở lại thì đăng ký mới vẫn tạo pending cho đợt restock sau,
     vì nhánh này chỉ chạy khi đang còn hàng.) */
  let availableNow = false;
  if (variantId) {
    availableNow = !!variant && variant.active !== 0 &&
      Number(variant.stock || 0) > 0;
  } else {
    const any = await env.DB.prepare(
      `SELECT id FROM variants WHERE product_id=? AND active=1
         AND stock>0 LIMIT 1`).bind(pid).first();
    availableNow = !!any;
  }
  if (availableNow) {
    const notified = await env.DB.prepare(
      `SELECT id FROM stock_alerts WHERE email=? AND product_id=?
         AND variant_id=? AND status='notified'
       ORDER BY notified_at DESC, created_at DESC LIMIT 1`)
      .bind(email, pid, variantId).first();
    if (notified) {
      return { ok: true, id: notified.id, productId: pid, variantId,
        status: 'notified', duplicate: true, alreadyInStock: true,
        message: 'Sản phẩm đang còn hàng và bạn đã được thông báo trước đó.' };
    }
  }
  const now = nowIso();
  const id = crypto.randomUUID();
  const ins = await env.DB.prepare(
    `INSERT OR IGNORE INTO stock_alerts
       (id,email,product_id,variant_id,status,created_at,notified_at)
     VALUES(?,?,?,?,'pending',?,NULL)`)
    .bind(id, email, pid, variantId, now).run();
  const created = !!(ins.meta && ins.meta.changes === 1);
  let alertId = id;
  if (!created) {
    const existing = await env.DB.prepare(
      `SELECT id FROM stock_alerts WHERE email=? AND product_id=?
         AND variant_id=? AND status='pending'`)
      .bind(email, pid, variantId).first();
    alertId = existing ? existing.id : id;
  }
  /* Đang còn hàng thì báo ngay qua hàng đợi mail (đánh dấu notified
     đúng một lần trong notifyStockAlerts), không chờ. */
  const notified = await notifyStockAlerts(env, request, [pid])
    .catch(() => 0);
  const row = await env.DB.prepare(
    'SELECT status FROM stock_alerts WHERE id=?').bind(alertId).first();
  const inStock = row ? row.status === 'notified' : notified > 0;
  return { ok: true, id: alertId, productId: pid, variantId,
    status: row ? row.status : 'pending', duplicate: !created,
    alreadyInStock: inStock,
    message: inStock
      ? 'Sản phẩm đang còn hàng, KENDOMART đã ghi email thông báo cho bạn.'
      : 'Đã đăng ký. KENDOMART sẽ gửi email khi sản phẩm có hàng lại.' };
}
/* Quét đăng ký pending của các sản phẩm cho trước: variant được
   theo dõi (hoặc bất kỳ variant đang bán nào, nếu đăng ký cấp sản
   phẩm) đang có tồn >0 thì chiếm đăng ký nguyên tử
   (pending -> notified) rồi ghi mail_queue đúng một lần. Đăng ký
   chỉ được tạo khi hết hàng (còn hàng thì báo ngay lúc đăng ký)
   nên pending + tồn >0 nghĩa là tồn vừa lên từ 0. Ghi mail queue
   thất bại (chưa migration6) thì trả đăng ký về pending để lần
   quét sau thử lại, không mất thông báo. Trả số mail đã ghi. */
async function notifyStockAlerts(env, request, productIds) {
  const ids = [...new Set((productIds || []).filter(Boolean))];
  if (!ids.length) return 0;
  const marks = ids.map(() => '?').join(',');
  const rows = await env.DB.prepare(
    `SELECT a.id, a.email, a.product_id, a.variant_id,
       p.name AS product_name, p.slug AS product_slug,
       v.sku AS variant_sku, v.size AS variant_size,
       v.stock AS variant_stock, v.active AS variant_active
     FROM stock_alerts a
     JOIN products p ON p.id = a.product_id
     LEFT JOIN variants v ON v.id = a.variant_id
     WHERE a.status='pending' AND p.active=1
       AND a.product_id IN (${marks})
     ORDER BY a.created_at, a.id LIMIT 500`).bind(...ids).all();
  let queued = 0;
  for (const row of rows.results) {
    let available = false;
    let sizeLabel = row.variant_size || '';
    if (row.variant_id) {
      available = !!row.variant_sku && row.variant_active !== 0 &&
        Number(row.variant_stock || 0) > 0;
    } else {
      const any = await env.DB.prepare(
        `SELECT size FROM variants WHERE product_id=? AND active=1
           AND stock>0 ORDER BY created_at LIMIT 1`)
        .bind(row.product_id).first();
      available = !!any;
      if (any) sizeLabel = any.size || '';
    }
    if (!available) continue;
    const claim = await env.DB.prepare(
      `UPDATE stock_alerts SET status='notified',notified_at=?
       WHERE id=? AND status='pending'`)
      .bind(nowIso(), row.id).run();
    if (!claim.meta || claim.meta.changes !== 1) continue;
    const origin = request ? siteOrigin(env, request)
      : siteOrigin(env, { url: 'https://kendo-shop.pages.dev/' });
    const hasSiteUrl = env && typeof env.SITE_URL === 'string' &&
      env.SITE_URL.trim();
    const link = (request || hasSiteUrl) && row.product_slug
      ? origin + '/product?slug=' + encodeURIComponent(row.product_slug)
      : '';
    const label = row.product_name + (sizeLabel ? ' (size ' + sizeLabel + ')' : '');
    const text = [
      'KENDOMART thông báo: sản phẩm bạn chờ đã có hàng lại.',
      '',
      label,
      link ? 'Xem sản phẩm: ' + link : '',
      '',
      'Số lượng có hạn, bạn đặt sớm để giữ hàng nhé.',
    ].filter(Boolean).join('\n');
    const html = '<p>KENDOMART thông báo: sản phẩm bạn chờ đã có hàng lại.</p>' +
      '<p><b>' + escapeHtmlMail(label) + '</b></p>' +
      (link ? '<p><a href="' + escapeHtmlMail(link) +
        '">Xem sản phẩm tại KENDOMART</a></p>' : '') +
      '<p>Số lượng có hạn, bạn đặt sớm để giữ hàng nhé.</p>';
    const queuedId = await enqueueMail(env, {
      to: row.email,
      subject: 'KENDOMART: ' + row.product_name + ' đã có hàng lại',
      text, html,
    }, 'stock_alert');
    if (!queuedId) {
      await env.DB.prepare(
        `UPDATE stock_alerts SET status='pending',notified_at=NULL
         WHERE id=? AND status='notified'`).bind(row.id).run()
        .catch(() => {});
      continue;
    }
    queued++;
  }
  if (queued) {
    await audit(env, 'system', 'stock_alert.notify', '',
      queued + ' thông báo có hàng lại');
  }
  return queued;
}
/* Xóa dấu đã nhắc khi giỏ rỗng/đặt hàng xong: lần chứa hàng sau
   là giỏ mới, được nhắc lại. Chưa migration7 thì bỏ qua. */
async function forgetCartReminder(env, cartId) {
  try {
    await env.DB.prepare('DELETE FROM cart_reminders WHERE cart_id=?')
      .bind(cartId).run();
  } catch { /* chưa áp migration7 */ }
}
/* POST /api/admin/carts/remind-abandoned — cron nhắc giỏ bỏ quên.
   Xác thực như các cron trước (X-Cron-Secret khớp CRON_SECRET,
   hoặc owner/admin gọi tay). Quét giỏ của tài khoản (user_id là
   email) có hàng, không chạm tới >24 giờ, chưa từng nhắc: chiếm
   dấu cart_reminders nguyên tử (INSERT OR IGNORE theo cart_id)
   rồi ghi mail_queue đúng một lần mỗi giỏ. Giỏ khách vãng lai
   không email không bao giờ bị nhắc. Ghi mail queue thất bại thì
   xóa dấu chiếm để cron sau thử lại. */
async function remindAbandonedCarts(env, request) {
  const actor = await requireCronOrAdmin(env, request, null);
  let limit = 100;
  const data = await body(request);
  if (data && data.limit !== undefined) {
    if (!Number.isInteger(data.limit) || data.limit < 1 || data.limit > 500) {
      throw httpError(400, 'limit phải là số nguyên từ 1 đến 500.');
    }
    limit = data.limit;
  }
  const cutoff = new Date(Date.now() - 24 * 3600e3).toISOString();
  const carts = await env.DB.prepare(
    `SELECT c.id, c.user_id,
       COALESCE(c.updated_at, c.created_at) AS updated_at,
       COUNT(ci.id) AS item_count, COALESCE(SUM(ci.qty),0) AS total_qty
     FROM carts c
     JOIN cart_items ci ON ci.cart_id = c.id
     LEFT JOIN cart_reminders r ON r.cart_id = c.id
     WHERE c.user_id IS NOT NULL AND c.user_id<>''
       AND COALESCE(c.updated_at, c.created_at) < ?
       AND r.cart_id IS NULL
     GROUP BY c.id, c.user_id, c.updated_at, c.created_at
     ORDER BY COALESCE(c.updated_at, c.created_at) LIMIT ?`).bind(cutoff, limit).all();
  let reminded = 0, skipped = 0;
  for (const cart of carts.results) {
    const email = clean(cart.user_id, 160).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { skipped++; continue; }
    const claim = await env.DB.prepare(
      `INSERT OR IGNORE INTO cart_reminders
         (cart_id,user_id,reminded_at,cart_updated_at)
       VALUES(?,?,?,?)`)
      .bind(cart.id, email, nowIso(), cart.updated_at).run();
    if (!claim.meta || claim.meta.changes !== 1) { skipped++; continue; }
    const lines = await env.DB.prepare(
      `SELECT p.name, v.size, ci.qty FROM cart_items ci
       JOIN products p ON p.id = ci.product_id
       LEFT JOIN variants v ON v.id = ci.variant_id
       WHERE ci.cart_id=? ORDER BY ci.created_at LIMIT 20`)
      .bind(cart.id).all();
    const origin = siteOrigin(env, request);
    const cartUrl = origin ? origin + '/cart.html' : '';
    const lineText = lines.results.map((l) =>
      '- ' + l.name + (l.size ? ' (size ' + l.size + ')' : '') +
      ' × ' + l.qty);
    const text = [
      'KENDOMART nhắc bạn: giỏ hàng của bạn đang chờ thanh toán.',
      '',
      ...lineText,
      '',
      cartUrl ? 'Mở giỏ hàng: ' + cartUrl : '',
      'Nếu bạn đã đặt hàng hoặc không còn cần nữa, cứ bỏ qua email này.',
    ].filter(Boolean).join('\n');
    const html = '<p>KENDOMART nhắc bạn: giỏ hàng của bạn đang chờ thanh toán.</p>' +
      '<ul>' + lines.results.map((l) =>
        '<li>' + escapeHtmlMail(l.name) +
        (l.size ? ' (size ' + escapeHtmlMail(l.size) + ')' : '') +
        ' × ' + Number(l.qty || 0) + '</li>').join('') + '</ul>' +
      (cartUrl ? '<p><a href="' + escapeHtmlMail(cartUrl) +
        '">Mở giỏ hàng tại KENDOMART</a></p>' : '') +
      '<p>Nếu bạn đã đặt hàng hoặc không còn cần nữa, cứ bỏ qua email này.</p>';
    const queuedId = await enqueueMail(env, {
      to: email,
      subject: 'KENDOMART: giỏ hàng của bạn đang chờ thanh toán',
      text, html,
    }, 'cart_reminder');
    if (!queuedId) {
      await env.DB.prepare('DELETE FROM cart_reminders WHERE cart_id=?')
        .bind(cart.id).run().catch(() => {});
      skipped++;
      continue;
    }
    reminded++;
  }
  await audit(env, actor, 'cart.remind_abandoned', '',
    'scanned=' + carts.results.length + ' reminded=' + reminded +
    ' skipped=' + skipped);
  return { ok: true, scanned: carts.results.length, reminded, skipped,
    cutoffHours: 24 };
}

/* ---------- Thẻ quà tặng + điểm thưởng + flash sale (giai đoạn 8) ---------- */
/* Giờ Việt Nam: admin nhập naive "YYYY-MM-DDTHH:mm" (kèm giây/
   mili-giây tùy chọn, vd 2027-06-07T09:00:00.500) được hiểu là
   Asia/Ho_Chi_Minh (UTC+7, không DST) rồi lưu UTC ISO; nhập kèm
   Z/offset thì tôn trọng offset đó. Ngày thuần cho hạn thẻ/flash
   kết thúc = cuối ngày Việt Nam (23:59:59+07:00), bắt đầu =
   00:00 Việt Nam. Parser NGHIÊM NGẶT chỉ nhận ISO như trên và
   kiểm ngày tồn tại thật theo lịch (2027-02-30, 2028-02-30,
   2027-04-31, tháng 13, giờ 24, phút/giây 60 đều trả '' để
   caller báo 400 — Date.parse cũ tự lăn 30/02 sang tháng 3 và
   hiểu naive kèm mili-giây theo giờ máy chủ). Chuỗi không ISO
   ("mai", "2027/06/01") cũng '' -> 400. */
function parseVnDateTime(value, endOfDay) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/i
    .exec(raw);
  if (!m) return '';
  const year = Number(m[1]), month = Number(m[2]), day = Number(m[3]);
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30,
    31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1]) {
    return '';
  }
  let hour = 0, minute = 0, second = 0, milli = 0;
  if (m[4] === undefined) {
    if (endOfDay) { hour = 23; minute = 59; second = 59; }
  } else {
    hour = Number(m[4]); minute = Number(m[5]);
    second = m[6] === undefined ? 0 : Number(m[6]);
    milli = m[7] === undefined ? 0
      : Number((m[7] + '000').slice(0, 3));
    if (hour > 23 || minute > 59 || second > 59) return '';
  }
  let offsetMinutes = 7 * 60; /* naive = giờ Việt Nam */
  if (m[8]) {
    if (/^z$/i.test(m[8])) offsetMinutes = 0;
    else {
      const sign = m[8][0] === '-' ? -1 : 1;
      const digits = m[8].slice(1).replace(':', '');
      const offHour = Number(digits.slice(0, 2));
      const offMinute = Number(digits.slice(2, 4));
      if (offHour > 14 || offMinute > 59 ||
          (offHour === 14 && offMinute > 0)) return '';
      offsetMinutes = sign * (offHour * 60 + offMinute);
    }
  }
  const d = new Date(0);
  d.setUTCFullYear(year, month - 1, day);
  d.setUTCHours(hour, minute, second, milli);
  return new Date(d.getTime() - offsetMinutes * 60000).toISOString();
}
function formatVn(iso) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit',
      year: 'numeric', hour: '2-digit', minute: '2-digit',
      hour12: false }).format(new Date(iso));
  } catch { return String(iso); }
}
function giftError(message) {
  const e = httpError(400, message);
  e.giftError = true;
  return e;
}
/* Đoán mã thẻ quà sai tính lượt nguyên tử (20/10 phút/IP) như coupon. */
async function giftRateGuard(env, ip) {
  if (!await rateConsume(env, 'gift:' + ip, 20, 600)) throw rateLimitError();
}
/* Chuẩn hoá mã thẻ: bỏ khoảng trắng/gạch ngang, chữ hoa. Hash
   SHA-256 của dạng chuẩn hoá này là thứ duy nhất lưu trong DB. */
function normalizeGiftCode(code) {
  return String(code || '').replace(/[\s-]/g, '').toUpperCase();
}
async function lookupGiftCard(env, rawCode) {
  const normalized = normalizeGiftCode(rawCode);
  if (normalized.length < 8 || normalized.length > 40) {
    throw giftError('Mã thẻ quà tặng không hợp lệ.');
  }
  const row = await env.DB.prepare(
    'SELECT * FROM gift_cards WHERE code_hash=?')
    .bind(await sha256Hex(normalized)).first();
  if (!row) throw giftError('Mã thẻ quà tặng không tồn tại.');
  if (row.status !== 'active') {
    throw giftError('Thẻ quà tặng đã bị vô hiệu.');
  }
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
    throw giftError('Thẻ quà tặng đã hết hạn.');
  }
  if (!(Number(row.balance) > 0)) {
    throw giftError('Thẻ quà tặng đã hết số dư.');
  }
  return { id: row.id, last4: row.code_last4 || normalized.slice(-4),
    balance: Number(row.balance), expiresAt: row.expires_at || null };
}
function publicGiftCard(row) {
  const expired = !!(row.expires_at &&
    new Date(row.expires_at).getTime() <= Date.now());
  return { id: row.id, last4: row.code_last4 || '',
    initialAmount: Number(row.initial_amount),
    balance: Number(row.balance),
    status: row.status === 'disabled' ? 'disabled'
      : (expired ? 'expired' : (Number(row.balance) > 0 ? 'active' : 'depleted')),
    expiresAt: row.expires_at || null,
    expiresAtVn: formatVn(row.expires_at),
    issuedBy: row.issued_by || '', note: row.note || '',
    createdAt: row.created_at || '',
    disabledBy: row.disabled_by || '', disabledAt: row.disabled_at || null };
}
async function adminListGiftCards(env, request) {
  await currentUser(env, request, 'giftcard.write');
  const rows = await env.DB.prepare(
    'SELECT * FROM gift_cards ORDER BY created_at DESC, id DESC LIMIT 200').all();
  return { items: rows.results.map(publicGiftCard) };
}
/* Phát hành thẻ: mã gốc sinh ngẫu nhiên 16 ký tự (bảng chữ không
   gây nhầm 0/O/1/I), trả đúng MỘT lần trong response này; DB chỉ
   lưu hash + last4, danh sách/audit/log không bao giờ có mã gốc. */
async function adminIssueGiftCard(env, request, data) {
  const user = await currentUser(env, request, 'giftcard.write');
  const amount = numberField(data, 'amount', 'Mệnh giá thẻ quà tặng');
  if (!Number.isInteger(amount) || amount <= 0 || amount > 100000000) {
    throw httpError(400, 'Mệnh giá thẻ quà tặng phải là số nguyên VND từ 1 đến 100.000.000.');
  }
  const expiresRaw = textField(data, 'expiresAt', 'Hạn dùng thẻ quà tặng', 40);
  const expiresAt = expiresRaw ? parseVnDateTime(expiresRaw, true) : null;
  if (expiresRaw && !expiresAt) {
    throw httpError(400, 'Hạn dùng thẻ quà tặng không phải ngày hợp lệ.');
  }
  if (expiresAt && new Date(expiresAt).getTime() <= Date.now()) {
    throw httpError(400, 'Hạn dùng thẻ quà tặng phải ở tương lai.');
  }
  const note = textField(data, 'note', 'Ghi chú thẻ quà tặng', 200);
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = '';
  while (code.length < 16) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    for (const b of bytes) {
      if (b < 248 && code.length < 16) code += alphabet[b % alphabet.length];
    }
  }
  const displayCode = 'MK-' + code.slice(0, 4) + '-' + code.slice(4, 8) +
    '-' + code.slice(8, 12) + '-' + code.slice(12, 16);
  const id = crypto.randomUUID();
  const now = nowIso();
  await env.DB.prepare(
    `INSERT INTO gift_cards(id,code_hash,code_last4,initial_amount,balance,
       status,expires_at,issued_by,note,created_at,updated_at)
     VALUES(?,?,?,?,?,'active',?,?,?,?,?)`)
    .bind(id, await sha256Hex('MK' + code), code.slice(-4), amount, amount,
      expiresAt, user.email, note, now, now).run();
  await audit(env, user.email, 'giftcard.issue', id,
    'amount=' + amount + ' last4=' + code.slice(-4) +
    (expiresAt ? ' expires=' + expiresAt : ''));
  return { id, code: displayCode, last4: code.slice(-4), amount,
    balance: amount, expiresAt, expiresAtVn: formatVn(expiresAt),
    message: 'Mã thẻ chỉ hiện đúng một lần này. Hãy lưu/gửi cho khách ngay; hệ thống không lưu mã gốc.' };
}
async function adminDisableGiftCard(env, request, id) {
  const user = await currentUser(env, request, 'giftcard.write');
  const row = await env.DB.prepare('SELECT * FROM gift_cards WHERE id=?')
    .bind(id).first();
  if (!row) throw httpError(404, 'Không tìm thấy thẻ quà tặng.');
  if (row.status === 'disabled') {
    return { ok: true, id, status: 'disabled', duplicate: true };
  }
  const res = await env.DB.prepare(
    `UPDATE gift_cards SET status='disabled',disabled_by=?,
       disabled_at=?,updated_at=? WHERE id=? AND status='active'`)
    .bind(user.email, nowIso(), nowIso(), id).run();
  if (res.meta && res.meta.changes === 1) {
    await audit(env, user.email, 'giftcard.disable', id,
      'last4=' + (row.code_last4 || '') + ' balance=' + row.balance);
  }
  return { ok: true, id, status: 'disabled' };
}
/* Chưa migration8 (thiếu bảng/cột giai đoạn 8) thì phần thẻ/điểm
   bỏ qua lặng để đơn thường/hủy/delivered vẫn chạy như trước;
   lỗi KHÁC (thoáng qua) không được nuốt mất hoàn vĩnh viễn. */
function isMissingStage8Error(e) {
  return /no such table: (gift_cards|gift_card_usages|loyalty_ledger|flash_sales)|no such column:.*(gift_|loyalty_)|has no column named (gift_|loyalty_)/i
    .test((e && e.message) || '');
}
/* Chưa migration9 (thiếu bảng/cột giai đoạn 9): phần combo/giới
   thiệu bỏ qua lặng ở luồng đơn thường như giai đoạn 8; API riêng
   của giai đoạn 9 trả 501 rõ qua error mapping ở onRequest. */
function isMissingStage9Error(e) {
  return /no such table: (questions|bundle_rules|order_bundle_discounts|referrals)|no such column:.*(bundle_discount|referral_code|cancelled_unpaid)|has no column named (bundle_discount|referral_code|cancelled_unpaid)/i
    .test((e && e.message) || '');
}
/* Thử một phần hoàn/tích tối đa 3 lần trong cùng request (mỗi
   phần idempotent nên thử lại không cộng trùng); vẫn lỗi thì trả
   {error} để caller ghi audit pending và đường lặp (hủy lại,
   webhook gửi lại, cron expire, nút hoàn tay admin) thử lại
   phần chưa hoàn ở lần sau. */
async function attemptStage8(fn) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return { value: await fn() }; }
    catch (e) {
      if (isMissingStage8Error(e) || isMissingStage9Error(e)) {
        return { skipped: true };
      }
      lastError = e;
    }
  }
  return { error: lastError };
}
/* Hoàn tiền thẻ cho một đơn đúng một lần, không mất hoàn khi lỗi
   thoáng qua: chiếm usage applied->refunded và cộng số dư trong
   CÙNG một batch (D1 batch là transaction: cộng số dư lỗi thì
   claim rollback theo, usage vẫn applied để lần lặp sau hoàn
   tiếp). Câu cộng số dư có điều kiện EXISTS usage refunded với
   refunded_at đúng marker duy nhất của lần claim này nên request
   thua race (claim changes=0) không cộng trùng kể cả trùng mili-
   giây. Môi trường không có batch (runBatch chạy tuần tự) mà
   câu cộng lỗi sau khi claim đã ghi thì bù trừ trả usage về
   applied rồi ném lỗi cho attemptStage8 thử lại. Thẻ đã vô
   hiệu/hết hạn sau khi dùng vẫn cộng số dư đối soát, trạng thái
   disabled/expired giữ nguyên nên không tiêu lại được. */
async function refundGiftForOrderOnce(env, order, actor, at) {
  const usage = await env.DB.prepare(
    'SELECT * FROM gift_card_usages WHERE order_code=?')
    .bind(order.code).first();
  if (!usage || usage.status !== 'applied') return false;
  const ts = at || nowIso();
  const marker = ts + '#' + crypto.randomUUID();
  const claimStmt = env.DB.prepare(
    `UPDATE gift_card_usages SET status='refunded',refunded_at=?
     WHERE id=? AND status='applied'`).bind(marker, usage.id);
  const creditStmt = env.DB.prepare(
    `UPDATE gift_cards SET balance=balance+?,updated_at=?
     WHERE id=? AND EXISTS(SELECT 1 FROM gift_card_usages
       WHERE id=? AND status='refunded' AND refunded_at=?)`)
    .bind(usage.amount, ts, usage.gift_card_id, usage.id, marker);
  let claimRes, creditRes;
  try {
    [claimRes, creditRes] = await runBatch(env, [claimStmt, creditStmt]);
  } catch (e) {
    /* Batch transaction thật đã rollback claim; batch tuần tự có
       thể đã ghi claim trước khi câu cộng lỗi: trả usage về
       applied (chỉ đúng marker của mình) để không kẹt refunded
       mà chưa cộng số dư, rồi ném lỗi gốc cho vòng thử lại. */
    await bestEffortRetry(() => env.DB.prepare(
      `UPDATE gift_card_usages SET status='applied',refunded_at=NULL
       WHERE id=? AND status='refunded' AND refunded_at=?`)
      .bind(usage.id, marker).run());
    throw e;
  }
  const claimChanges = claimRes && claimRes.meta
    ? Number(claimRes.meta.changes) : 0;
  const creditChanges = creditRes && creditRes.meta
    ? Number(creditRes.meta.changes) : 0;
  if (claimChanges !== 1) {
    /* Thua race: người thắng đang/đã hoàn. Nếu usage quay lại
       applied (người thắng lỗi và đã bù trừ) thì ném lỗi để vòng
       thử lại của chính request này hoàn tiếp. */
    const fresh = await env.DB.prepare(
      'SELECT status FROM gift_card_usages WHERE id=?')
      .bind(usage.id).first();
    if (fresh && fresh.status === 'applied') {
      throw new Error('Hoàn thẻ quà tặng đang tranh chấp, thử lại.');
    }
    return false;
  }
  if (creditChanges !== 1) {
    /* Claim thắng nhưng không cộng được (thẻ đã bị xóa khỏi DB):
       trả usage về applied và báo pending, không nuốt mất hoàn. */
    await bestEffortRetry(() => env.DB.prepare(
      `UPDATE gift_card_usages SET status='applied',refunded_at=NULL
       WHERE id=? AND status='refunded' AND refunded_at=?`)
      .bind(usage.id, marker).run());
    throw new Error('Không cộng được số dư thẻ quà tặng của đơn ' +
      order.code + '.');
  }
  await audit(env, actor, 'giftcard.refund', order.code,
    'amount=' + usage.amount, ts);
  return true;
}
async function refundGiftForOrder(env, order, actor) {
  const r = await attemptStage8(
    () => refundGiftForOrderOnce(env, order, actor));
  if (r.error) throw r.error;
  return !!r.value;
}
/* Cấu hình điểm từ settings, giá trị hỏng rơi về mặc định. */
async function loyaltyConfig(env) {
  const earnRaw = Number(await setting(env, 'loyaltyEarnVndPerPoint', '10000'));
  const valueRaw = Number(await setting(env, 'loyaltyPointValueVnd', '1000'));
  const maxRaw = Number(await setting(env, 'loyaltyRedeemMaxPercent', '50'));
  return {
    earnVndPerPoint: Number.isInteger(earnRaw) && earnRaw >= 0 ? earnRaw : 10000,
    pointValueVnd: Number.isInteger(valueRaw) && valueRaw >= 0 ? valueRaw : 1000,
    redeemMaxPercent: Number.isInteger(maxRaw) && maxRaw >= 0 && maxRaw <= 100
      ? maxRaw : 50,
  };
}
async function loyaltyBalance(env, userId) {
  const row = await env.DB.prepare(
    'SELECT COALESCE(SUM(points),0) AS balance FROM loyalty_ledger WHERE user_id=?')
    .bind(userId).first();
  return Number(row ? row.balance : 0);
}
async function myLoyalty(env, request) {
  const user = await currentUser(env, request, null);
  const balance = await loyaltyBalance(env, user.email);
  const rows = await env.DB.prepare(
    `SELECT id,order_code,type,points,note,created_at
     FROM loyalty_ledger WHERE user_id=?
     ORDER BY created_at DESC, id DESC LIMIT 100`).bind(user.email).all();
  return { balance, config: await loyaltyConfig(env),
    history: rows.results.map((r) => ({ id: r.id,
      orderCode: r.order_code || '', type: r.type,
      points: Number(r.points), note: r.note || '',
      createdAt: r.created_at || '' })) };
}
/* Tích điểm khi đơn delivered: đúng một lần nhờ unique index
   (order_code,type='earn'), chuyển trạng thái lặp lại không cộng
   trùng và là đường bù nếu lần đầu lỗi thoáng qua (kể cả lỗi ghi
   snapshot loyalty_points_earned sau khi ledger đã ghi: lần lặp
   đọc điểm earn thật trong ledger để đồng bộ snapshot). Căn cứ
   tích: tiền hàng thật trả sau coupon/điểm/thẻ, không tính phí
   giao hàng. Khách vãng lai không tích kể cả email trùng tài
   khoản. Đơn đã hoàn tiền thì không tích. */
/* `at` = mốc giao dịch delivered của patch đơn: ledger earn +
   audit loyalty.earn cùng mốc orders.updated_at, không lệch
   vài ms vì gọi nowIso() riêng sau khi đơn đã ghi. */
async function earnLoyaltyForOrderOnce(env, order, actor, at) {
  const ts = at || nowIso();
  if (!order.loyalty_user_id || order.payment_status === 'refunded') return 0;
  const cfg = await loyaltyConfig(env);
  if (cfg.earnVndPerPoint <= 0) return 0;
  const goodsPaid = Math.max(0, Number(order.subtotal || 0) -
    Number(order.bundle_discount || 0) -
    Number(order.discount || 0) - Number(order.loyalty_discount || 0) -
    Number(order.gift_amount || 0));
  const points = Math.floor(goodsPaid / cfg.earnVndPerPoint);
  if (points <= 0) return 0;
  const ins = await env.DB.prepare(
    `INSERT OR IGNORE INTO loyalty_ledger
       (user_id,order_code,type,points,note,created_by,created_at)
     VALUES(?,?,'earn',?,?,?,?)`)
    .bind(order.loyalty_user_id, order.code, points,
      'Tích điểm đơn ' + order.code, actor, ts).run();
  const inserted = !!(ins.meta && ins.meta.changes === 1);
  let earnedPoints = points;
  if (!inserted) {
    const earn = await env.DB.prepare(
      `SELECT points FROM loyalty_ledger
       WHERE order_code=? AND type='earn'`).bind(order.code).first();
    if (!earn) return 0;
    earnedPoints = Number(earn.points);
  }
  await env.DB.prepare(
    'UPDATE orders SET loyalty_points_earned=? WHERE code=?')
    .bind(earnedPoints, order.code).run();
  if (!inserted) return 0;
  await audit(env, actor, 'loyalty.earn', order.code,
    'user=' + order.loyalty_user_id + ' points=' + points, ts);
  return points;
}
async function earnLoyaltyForOrder(env, order, actor, at) {
  const r = await attemptStage8(
    () => earnLoyaltyForOrderOnce(env, order, actor, at));
  if (r.error) {
    await audit(env, actor, 'loyalty.earn_pending', order.code,
      String(r.error.message || r.error).slice(0, 200), at);
    return 0;
  }
  return r.value || 0;
}
/* Hoàn điểm đã đổi khi đơn hủy/hết hạn/hoàn tiền: đúng một lần
   nhờ unique (order_code,'redeem_refund'); INSERT lỗi thoáng qua
   không để lại dòng nào nên đường lặp thử lại là hoàn được. */
async function refundLoyaltyRedeemOnce(env, order, actor, at) {
  const used = Number(order.loyalty_points_used || 0);
  if (!order.loyalty_user_id || used <= 0) return false;
  const ins = await env.DB.prepare(
    `INSERT OR IGNORE INTO loyalty_ledger
       (user_id,order_code,type,points,note,created_by,created_at)
     VALUES(?,?,'redeem_refund',?,?,?,?)`)
    .bind(order.loyalty_user_id, order.code, used,
      'Hoàn điểm đơn ' + order.code, actor, at || nowIso()).run();
  if (ins.meta && ins.meta.changes === 1) {
    await audit(env, actor, 'loyalty.redeem_refund', order.code,
      'user=' + order.loyalty_user_id + ' points=' + used, at);
    return true;
  }
  return false;
}
/* Thu hồi điểm đã tích: delivered là trạng thái cuối (không hủy
   được sau delivered), đường hoàn là webhook refunded sau
   delivered, hoàn tay admin đơn 0đ, hoặc hủy đơn bất thường nếu
   đã có dòng earn. Clawback đúng một lần nhờ unique
   (order_code,'clawback'); số dư có thể âm nếu điểm đã tiêu —
   nợ điểm, đổi điểm chặn tới khi dương lại. */
async function clawbackLoyaltyOnce(env, order, actor, at) {
  if (!order.loyalty_user_id) return false;
  const earn = await env.DB.prepare(
    `SELECT points FROM loyalty_ledger
     WHERE order_code=? AND type='earn'`).bind(order.code).first();
  if (!earn || !(Number(earn.points) > 0)) return false;
  const ins = await env.DB.prepare(
    `INSERT OR IGNORE INTO loyalty_ledger
       (user_id,order_code,type,points,note,created_by,created_at)
     VALUES(?,?,'clawback',?,?,?,?)`)
    .bind(order.loyalty_user_id, order.code, -Number(earn.points),
      'Thu hồi điểm đơn ' + order.code, actor, at || nowIso()).run();
  if (ins.meta && ins.meta.changes === 1) {
    await audit(env, actor, 'loyalty.clawback', order.code,
      'user=' + order.loyalty_user_id + ' points=' + earn.points, at);
    return true;
  }
  return false;
}
/* Hoàn mọi phần phụ của đơn (thẻ quà, điểm đã đổi, thu hồi điểm
   đã tích): thử từng phần độc lập tối đa 3 lần, phần này lỗi
   không chặn phần kia; phần vẫn lỗi sau 3 lần được ghi audit
   order.extras_refund_pending và trả về trong pending (không
   nuốt lặng) để đường lặp thử lại: hủy lại đơn đã hủy, webhook
   refunded gửi lại (kể cả duplicate/ignored), cron expire quét
   đơn pending, hoặc nút hoàn tay admin. Mọi phần idempotent nên
   gọi lặp không hoàn trùng. Chưa migration8 -> skipped, không
   tính pending (đơn thường vẫn hủy/giao được). */
/* `at` tùy chọn: mốc giao dịch duy nhất của caller (hủy đơn/
   hoàn tay/webhook refund) truyền xuyên mọi phần phụ để audit/
   ledger khớp orders.updated_at; không truyền (cron quét pending,
   hủy lặp) thì lấy nowIso() một lần tại đây cho cả lượt hoàn. */
async function refundOrderExtras(env, order, actor, at) {
  /* Lượt thua race hủy/webhook (hủy lặp, duplicate/ignored,
     cron/admin heal đồng thời) nhận mốc thắng orders.updated_at
     còn gần; heal tuần tự đơn cũ/đã pending vẫn mốc heal mới
     (xem extrasFamilyAt). Phần nào giành được cũng cùng mốc,
     idempotent từng phần nên không hoàn trùng. */
  const ts = await extrasFamilyAt(env, order, at || nowIso());
  const parts = [
    ['gift', () => refundGiftForOrderOnce(env, order, actor, ts)],
    ['loyaltyRedeem', () => refundLoyaltyRedeemOnce(env, order, actor, ts)],
    ['clawback', () => clawbackLoyaltyOnce(env, order, actor, ts)],
    /* Thu hồi điểm giới thiệu nếu đơn đầu tiên đã thưởng bị hoàn
       tiền/hủy sau delivered (giai đoạn 9), cùng cổng idempotent. */
    ['referralClawback', () => clawbackReferralOnce(env, order, actor, ts)],
  ];
  const pending = [];
  for (const [name, fn] of parts) {
    const r = await attemptStage8(fn);
    if (r.error) pending.push(name);
  }
  if (pending.length) {
    await audit(env, actor, 'order.extras_refund_pending', order.code,
      'pending=' + pending.join(','), ts);
  }
  return { ok: pending.length === 0, pending };
}
/* Quét đơn đã hủy/đã hoàn tiền còn phần phụ chưa hoàn (thẻ usage
   còn applied, điểm đã đổi chưa redeem_refund, đã tích chưa
   clawback) và thử hoàn lại: cron expire-unpaid gọi mỗi lượt nên
   lỗi thoáng qua ở lần hủy/webhook đầu không mất hoàn vĩnh
   viễn kể cả khi không ai bấm lặp tay. Chưa migration8 -> 0. */
async function retryPendingOrderExtras(env, actor) {
  let rows;
  try {
    rows = await env.DB.prepare(
      `SELECT o.* FROM orders o
       WHERE (o.order_status='cancelled' OR o.payment_status='refunded')
         AND (
           EXISTS(SELECT 1 FROM gift_card_usages u
             WHERE u.order_code=o.code AND u.status='applied')
           OR (COALESCE(o.loyalty_points_used,0)>0
             AND COALESCE(o.loyalty_user_id,'')<>''
             AND NOT EXISTS(SELECT 1 FROM loyalty_ledger l
               WHERE l.order_code=o.code AND l.type='redeem_refund'))
           OR (EXISTS(SELECT 1 FROM loyalty_ledger e
                 WHERE e.order_code=o.code AND e.type='earn')
             AND NOT EXISTS(SELECT 1 FROM loyalty_ledger c
                 WHERE c.order_code=o.code AND c.type='clawback'))
           OR EXISTS(SELECT 1 FROM referrals rf
                WHERE rf.first_order_code=o.code
                  AND rf.status='rewarded')
         )
       ORDER BY o.updated_at, o.code LIMIT 100`).all();
  } catch (e) {
    if (isMissingStage8Error(e) || isMissingStage9Error(e)) {
      /* Chưa migration9: quét lại không kèm điều kiện referrals. */
      try {
        const fallback = await env.DB.prepare(
          `SELECT o.* FROM orders o
           WHERE (o.order_status='cancelled' OR o.payment_status='refunded')
             AND (
               EXISTS(SELECT 1 FROM gift_card_usages u
                 WHERE u.order_code=o.code AND u.status='applied')
               OR (COALESCE(o.loyalty_points_used,0)>0
                 AND COALESCE(o.loyalty_user_id,'')<>''
                 AND NOT EXISTS(SELECT 1 FROM loyalty_ledger l
                   WHERE l.order_code=o.code AND l.type='redeem_refund'))
               OR (EXISTS(SELECT 1 FROM loyalty_ledger e
                     WHERE e.order_code=o.code AND e.type='earn')
                 AND NOT EXISTS(SELECT 1 FROM loyalty_ledger c
                     WHERE c.order_code=o.code AND c.type='clawback'))
             )
           ORDER BY o.updated_at, o.code LIMIT 100`).all();
        let healedFb = 0;
        for (const order of fallback.results) {
          const healAt = await extrasFamilyAt(env, order, nowIso());
          await reconcileCancelledPayments(env, order, actor, healAt,
            { onlyIfMismatch: true });
          const r = await refundOrderExtras(env, order, actor, healAt);
          if (r.ok) healedFb++;
        }
        return { scanned: fallback.results.length, healed: healedFb };
      } catch (e2) {
        if (isMissingStage8Error(e2)) return { scanned: 0, healed: 0 };
        throw e2;
      }
    }
    throw e;
  }
  let healed = 0;
  for (const order of rows.results) {
    /* Quét pending cũng hòa giải payments legacy còn lệch của
       đơn đã hủy/hoàn, cùng một mốc heal với extras. */
    const healAt = await extrasFamilyAt(env, order, nowIso());
    await reconcileCancelledPayments(env, order, actor, healAt,
      { onlyIfMismatch: true });
    const r = await refundOrderExtras(env, order, actor, healAt);
    if (r.ok) healed++;
  }
  /* Thưởng giới thiệu còn pending mà đơn đầu tiên đã delivered
     (lỗi thoáng qua lúc chuyển delivered): cron thử thưởng lại,
     idempotent nhờ claim referrals + unique ledger. */
  try {
    const pendingRewards = await env.DB.prepare(
      `SELECT o.* FROM orders o
       JOIN referrals rf ON rf.referee_email=o.loyalty_user_id
       WHERE rf.status='pending' AND o.order_status='delivered'
         AND COALESCE(o.loyalty_user_id,'')<>''
       ORDER BY o.created_at, o.code LIMIT 100`).all();
    for (const order of pendingRewards.results) {
      await rewardReferralForOrder(env, order, actor);
    }
  } catch (e) {
    if (!isMissingStage9Error(e)) throw e;
  }
  return { scanned: rows.results.length, healed };
}
/* Hoàn tay phần phụ của đơn (admin/owner, quyền giftcard.write,
   ghi audit): hai trường hợp —
   (a) đơn 0đ đã paid (thẻ/điểm phủ hết, kể cả đã delivered
       không hủy được): chuyển payment paid->refunded rồi hoàn
       thẻ/điểm/clawback, không cần webhook amount=0;
   (b) đơn đã hủy/đã hoàn tiền còn pending: thử hoàn lại phần
       chưa hoàn (idempotent, bấm lặp an toàn).
   Đơn >0đ chưa hoàn tiền bị 409: tiền thật phải đi qua hủy đơn
   hoặc webhook refunded, không hoàn thẻ/điểm tay tách rời. */
async function adminRefundOrderExtras(env, request, code) {
  const user = await currentUser(env, request, 'giftcard.write');
  const order = await env.DB.prepare('SELECT * FROM orders WHERE code=?')
    .bind(code).first();
  if (!order) throw httpError(404, 'Không tìm thấy đơn ' + code);
  const alreadyRefunded = order.order_status === 'cancelled' ||
    order.payment_status === 'refunded';
  /* Một mốc `at` duy nhất cho cả lượt hoàn tay: orders.updated_at
     (đơn 0đ paid->refunded), audit payment.refund, mọi audit/
     ledger của refundOrderExtras và audit order.refund_extras
     dùng chung mốc, không lệch vài ms. Lượt lặp alreadyRefunded
     không ghi orders (updated_at giữ nguyên) nhưng audit của
     lượt đó vẫn một mốc. payments.paid_at gốc giữ nguyên. */
  let at = nowIso();
  if (!alreadyRefunded) {
    if (!(Number(order.total) === 0 && order.payment_status === 'paid')) {
      throw httpError(409,
        'Chỉ hoàn tay được đơn 0đ đã thanh toán, hoặc thử lại phần ' +
        'chưa hoàn của đơn đã hủy/đã hoàn tiền. Đơn có tiền thật ' +
        'hãy hủy đơn hoặc dùng webhook hoàn tiền.');
    }
    const res = await env.DB.prepare(
      `UPDATE orders SET payment_status='refunded',updated_at=?,updated_by=?
       WHERE code=? AND payment_status='paid' AND total=0`)
      .bind(at, user.email, code).run();
    if (res.meta && res.meta.changes === 1) {
      await audit(env, user.email, 'payment.refund', code,
        '0 VND (hoàn tay đơn 0đ)', at);
      await reconcileCancelledPayments(env, order, user.email, at);
    } else {
      /* Race hai lượt hoàn tay đồng thời: lượt thua không ghi
         orders/audit payment.refund trùng, và extras + audit
         order.refund_extras dùng mốc orders.updated_at của
         lượt thắng, không mốc riêng. Lượt lặp tuần tự
         alreadyRefunded ở trên vẫn mốc heal mới. */
      const winner = await env.DB.prepare(
        'SELECT updated_at FROM orders WHERE code=?')
        .bind(code).first();
      if (winner && winner.updated_at) at = winner.updated_at;
      await reconcileCancelledPayments(env, order, user.email, at);
    }
  }
  if (alreadyRefunded) {
    /* Hoàn tay đồng thời với hủy/webhook thắng: hòa giải
       payments legacy + audit + extras dùng mốc thắng còn gần;
       heal tuần tự đơn cũ/pending vẫn mốc heal mới. */
    at = await extrasFamilyAt(env, order, at);
    await reconcileCancelledPayments(env, order, user.email, at,
      { onlyIfMismatch: true });
  }
  const fresh = await env.DB.prepare('SELECT * FROM orders WHERE code=?')
    .bind(code).first();
  const extras = await refundOrderExtras(env, fresh || order,
    user.email, at);
  await audit(env, user.email, 'order.refund_extras', code,
    'pending=' + (extras.pending.join(',') || 'none'), at);
  return { ok: extras.ok, pending: extras.pending, code,
    orderStatus: fresh ? fresh.order_status : order.order_status,
    paymentStatus: fresh ? fresh.payment_status : order.payment_status };
}
/* createdBy (email admin) chỉ trả ở đường admin, không bao giờ
   ở payload công khai. */
function publicFlashSale(row, productName, forAdmin) {
  const now = Date.now();
  const status = row.active === 0 ? 'disabled'
    : (new Date(row.starts_at).getTime() > now ? 'upcoming'
      : (new Date(row.ends_at).getTime() > now ? 'active' : 'ended'));
  return { id: row.id, productId: row.product_id,
    productName: productName || '', variantId: row.variant_id || '',
    salePrice: Number(row.sale_price || 0),
    discountPercent: Number(row.discount_percent || 0),
    startsAt: row.starts_at, endsAt: row.ends_at,
    startsAtVn: formatVn(row.starts_at), endsAtVn: formatVn(row.ends_at),
    active: row.active !== 0, status,
    ...(forAdmin ? { createdBy: row.created_by || '' } : {}),
    createdAt: row.created_at || '' };
}
async function adminListFlashSales(env, request) {
  await currentUser(env, request, 'promotion.write');
  const rows = await env.DB.prepare(
    `SELECT f.*, p.name AS product_name FROM flash_sales f
     LEFT JOIN products p ON p.id=f.product_id
     ORDER BY f.starts_at DESC, f.created_at DESC LIMIT 200`).all();
  return { items: rows.results.map(
      (r) => publicFlashSale(r, r.product_name, true)),
    timezone: 'Asia/Ho_Chi_Minh' };
}
async function adminSaveFlashSale(env, request, data) {
  const user = await currentUser(env, request, 'promotion.write');
  const id = optionalStringField(data, 'id', 'Mã flash sale', 80);
  const productId = optionalStringField(data, 'productId', 'Sản phẩm', 80);
  const variantId = optionalStringField(data, 'variantId', 'Variant', 80);
  if (!productId) throw httpError(400, 'Flash sale cần productId.');
  const prod = await env.DB.prepare('SELECT * FROM products WHERE id=?')
    .bind(productId).first();
  if (!prod) throw httpError(404, 'Không tìm thấy sản phẩm.');
  let variants = (await ensureDefaultVariant(env, prod))
    .filter((v) => v.active !== 0);
  if (variantId) {
    variants = variants.filter((v) => v.id === variantId);
    if (!variants.length) {
      throw httpError(400, 'Variant không thuộc sản phẩm hoặc đã ngừng bán.');
    }
  }
  if (!variants.length) throw httpError(400, 'Sản phẩm chưa có variant đang bán.');
  const salePrice = numberField(data, 'salePrice', 'Giá flash sale');
  const discountPercent = numberField(data, 'discountPercent', 'Phần trăm giảm flash sale');
  if (!Number.isInteger(salePrice) || salePrice < 0 ||
      !Number.isInteger(discountPercent) || discountPercent < 0) {
    throw httpError(400, 'Giá/phần trăm flash sale phải là số nguyên không âm.');
  }
  if ((salePrice > 0) === (discountPercent > 0)) {
    throw httpError(400,
      'Flash sale chọn đúng một: salePrice (giá cố định) hoặc discountPercent (% giảm).');
  }
  if (discountPercent > 99) {
    throw httpError(400, 'Phần trăm giảm flash sale tối đa 99.');
  }
  if (salePrice > 0) {
    const minPrice = Math.min(...variants.map((v) => v.price));
    if (salePrice >= minPrice) {
      throw httpError(400,
        'Giá flash sale phải thấp hơn giá bán hiện tại (' + minPrice + ').');
    }
  }
  const startsRaw = textField(data, 'startsAt', 'Thời điểm bắt đầu flash sale', 40);
  const endsRaw = textField(data, 'endsAt', 'Thời điểm kết thúc flash sale', 40);
  const startsAt = parseVnDateTime(startsRaw, false);
  const endsAt = parseVnDateTime(endsRaw, true);
  if (!startsAt || !endsAt) {
    throw httpError(400,
      'Thời điểm flash sale không hợp lệ (nhập giờ Việt Nam, vd 2026-12-26T09:00).');
  }
  if (new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
    throw httpError(400, 'Flash sale phải kết thúc sau thời điểm bắt đầu.');
  }
  const active = booleanField(data, 'active', 'Trạng thái flash sale') === false ? 0 : 1;
  const now = nowIso();
  if (id) {
    const existing = await env.DB.prepare(
      'SELECT id FROM flash_sales WHERE id=?').bind(id).first();
    if (!existing) throw httpError(404, 'Không tìm thấy flash sale.');
    await env.DB.prepare(
      `UPDATE flash_sales SET product_id=?,variant_id=?,sale_price=?,
         discount_percent=?,starts_at=?,ends_at=?,active=?,updated_at=?
       WHERE id=?`)
      .bind(productId, variantId, salePrice, discountPercent,
        startsAt, endsAt, active, now, id).run();
    await audit(env, user.email, 'flash_sale.update', id,
      'product=' + productId + ' variant=' + (variantId || '*') +
      ' salePrice=' + salePrice + ' percent=' + discountPercent +
      ' ' + startsAt + '..' + endsAt);
    return { id, startsAt, endsAt, startsAtVn: formatVn(startsAt),
      endsAtVn: formatVn(endsAt) };
  }
  const newId = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO flash_sales(id,product_id,variant_id,sale_price,
       discount_percent,starts_at,ends_at,active,created_by,created_at,updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(newId, productId, variantId, salePrice, discountPercent,
      startsAt, endsAt, active, user.email, now, now).run();
  await audit(env, user.email, 'flash_sale.create', newId,
    'product=' + productId + ' variant=' + (variantId || '*') +
    ' salePrice=' + salePrice + ' percent=' + discountPercent +
    ' ' + startsAt + '..' + endsAt);
  return { id: newId, startsAt, endsAt, startsAtVn: formatVn(startsAt),
    endsAtVn: formatVn(endsAt) };
}
async function adminDeleteFlashSale(env, request, id) {
  const user = await currentUser(env, request, 'promotion.write');
  const res = await env.DB.prepare('DELETE FROM flash_sales WHERE id=?')
    .bind(id).run();
  if (!res.meta || res.meta.changes !== 1) {
    throw httpError(404, 'Không tìm thấy flash sale.');
  }
  await audit(env, user.email, 'flash_sale.delete', id, '');
  return { ok: true, id };
}
/* Cột snapshot giai đoạn 8 đã có chưa (migration8 phần 4): code
   deploy trước ALTER vẫn tạo đơn thường được; đơn dùng thẻ/điểm
   mà thiếu cột thì báo 501 rõ thay vì mất snapshot. */
async function hasStage8Columns(env) {
  try {
    await env.DB.prepare(
      'SELECT gift_amount,loyalty_discount FROM orders LIMIT 0').first();
    await env.DB.prepare(
      'SELECT gift_amount,loyalty_discount,coupon_discount FROM payments LIMIT 0').first();
    return true;
  } catch { return false; }
}


/* ---------- Giai đoạn 9: hỏi đáp, combo, giới thiệu, analytics ---------- */

/* GA measurement ID: env GA_MEASUREMENT_ID (Cloudflare Pages
   variable) ưu tiên hơn settings.gaMeasurementId; chỉ nhận dạng
   G-XXXXXXXXXX, còn lại coi như chưa cấu hình (rỗng) để frontend
   không tải script analytics nào. Không bịa ID mặc định. */
async function gaMeasurementId(env) {
  const fromEnv = env && typeof env.GA_MEASUREMENT_ID === 'string'
    ? env.GA_MEASUREMENT_ID.trim() : '';
  if (/^G-[A-Z0-9]{4,20}$/i.test(fromEnv)) return fromEnv.toUpperCase();
  const fromSettings = String(await setting(env, 'gaMeasurementId', '')).trim();
  return /^G-[A-Z0-9]{4,20}$/i.test(fromSettings)
    ? fromSettings.toUpperCase() : '';
}
async function hasStage9Columns(env) {
  try {
    await env.DB.prepare(
      'SELECT bundle_discount FROM orders LIMIT 0').first();
    await env.DB.prepare(
      'SELECT bundle_discount FROM payments LIMIT 0').first();
    await env.DB.prepare(
      'SELECT id FROM order_bundle_discounts LIMIT 0').first();
    return true;
  } catch { return false; }
}

/* ----- Hỏi đáp sản phẩm -----
   Khách đăng nhập hoặc vãng lai (tên hiển thị tự khai, KHÔNG thu
   email/SĐT) gửi câu hỏi -> pending; admin/owner (quyền
   question.moderate) trả lời + duyệt; công khai chỉ hiện approved
   kèm trả lời, không lộ user_id/email/SĐT. Nội dung luôn escape
   phía frontend (esc) và không tự biến link thành thẻ a. */
/* Nhận diện thông tin liên hệ trong text hỏi đáp. Chuẩn hóa
   trước khi xét để biến thể qua mặt không lọt: NFKC (fullwidth
   ０９０…/ｂｉｔ．ｌｙ -> ASCII), bỏ ký tự zero-width/soft-hyphen
   chèn trong domain (example\u200B.com), gập chữ confusable
   Cyrillic/Greek giống Latin về Latin (example.cоm với о
   Cyrillic -> example.com), dấu chấm ideographic -> '.'. Sau
   chuẩn hóa xét: link có/không scheme, domain trần MỌI TLD chữ
   cái hợp lệ (không whitelist đuôi: .museum/.sale/.app đều là
   domain), IP trần IPv4 (octet <= 255), email thường và dạng
   viết chữ/bọc ngoặc spam at example dot com, spam[at]example
   .com, spam(at)example(dot)com, ngoặc Unicode spam【at】example
   【dot】com/spam〈at〉example〈dot〉com/spam«at»example«dot»com,
   gạch lặp spam--at--example--dot--com/example__dot__com/
   example---dot---com, SĐT Việt Nam kể cả fullwidth/chữ số
   thập phân Nd mọi hệ chữ/chèn dấu cách-chấm-gạch. Tránh chặn oan câu hỏi kendo bình
   thường: size (38, 39), giá (1.500.000đ — chỉ hai dấu chấm,
   không phải IP bốn octet), thập phân (2.5, 10.5%, bản 2.0,
   4.5kg — sau dấu chấm là số nên không phải TLD), năm (2026)
   đều không khớp mẫu nào. */
const CONTACT_CONFUSABLES = {
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'х': 'x',
  'у': 'y', 'і': 'i', 'ј': 'j', 'ѕ': 's', 'һ': 'h', 'к': 'k',
  'м': 'm', 'н': 'h', 'т': 't', 'в': 'b', 'ԁ': 'd', 'ɡ': 'g',
  'α': 'a', 'ο': 'o', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x',
  'ι': 'i', 'κ': 'k', 'ν': 'v', 'ε': 'e', 'μ': 'u', 'ω': 'w',
  'β': 'b', 'γ': 'r', 'η': 'n', 'π': 'n',
};
/* Chữ số thập phân Unicode (\p{Nd}) mọi hệ chữ gập về giá trị
   số ASCII theo tính chất Unicode, không liệt kê hệ: Unicode
   mã hoá chữ số thập phân thành dãy mã liên tục bắt đầu từ
   số 0 (dãy dài hơn 10 chỉ khi nhiều bộ số kề nhau, mỗi bộ
   đúng 10 mã 0-9) nên giá trị của một chữ số là khoảng cách
   từ đầu dãy Nd liên tục chứa nó, modulo 10. Đi ngược tới đầu
   dãy bằng chính tính chất \p{Nd}; đệm theo từng ký tự nên dãy
   số dài lặp lại vẫn tuyến tính. Gập ngay trong chuẩn hoá nên
   mọi phép xét phía sau (SĐT, IP, bỏ ngày/giờ hợp lệ, giá/
   size) thấy chữ số Nd đúng như ASCII: SĐT Nd bị chặn kể cả
   trộn ASCII/+84 Nd, ngày/giờ/giá Nd hợp lệ qua như bản ASCII
   không chặn oan. */
const CONTACT_ND_CHAR_RE = /^\p{Nd}$/u;
const CONTACT_DIGIT_CACHE = new Map();
function contactAsciiDigit(ch) {
  if (ch >= '0' && ch <= '9') return ch;
  let folded = CONTACT_DIGIT_CACHE.get(ch);
  if (folded === undefined) {
    let cp = ch.codePointAt(0);
    let offset = 0;
    while (cp > 0 &&
        CONTACT_ND_CHAR_RE.test(String.fromCodePoint(cp - 1))) {
      cp--;
      offset++;
    }
    folded = String(offset % 10);
    CONTACT_DIGIT_CACHE.set(ch, folded);
  }
  return folded;
}
function normalizeContactText(text) {
  return String(text || '').normalize('NFKC')
    .replace(/\p{Nd}/gu, contactAsciiDigit)
    /* Zero-width/format/bidi chèn trong email/domain/SĐT: mọi
       ký tự format Cf theo tính chất Unicode (ZWSP/ZWNJ/ZWJ,
       LRM/RLM U+200E/U+200F, bidi embedding/override
       U+202A-202E, isolate U+2066-2069, word joiner + invisible
       operators U+2060-206F gồm U+2063, BOM, soft hyphen,
       Arabic letter mark, tag/annotation anchors) nên tiền tố
       bidi trước TLD IDN (example dot <RLM>ישראל,
       example.<RLO>ישראל) không làm lọt; cộng combining
       grapheme joiner U+034F, Mongolian vowel separator U+180E
       và variation selector U+FE00-FE0F/U+E0100-E01EF chèn
       giữa chữ TLD (中<VS16>国). */
    .replace(/[\p{Cf}\u034F\u180E\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu, '')
    /* Ngoặc Unicode bọc at/dot gập về ngoặc vuông ASCII theo
       tính chất Unicode chứ không liệt kê từng họ: mọi ký tự
       Ps (ngoặc mở: 【〈《〔「『〖〘〚⟦⟪⦃⦅❨❪❬❮⁅⦗⌈⌊⸨⟨...)
       -> '[', mọi ký tự Pe (ngoặc đóng tương ứng) -> ']';
       mọi ký tự Pi (ngoặc/trích mở: «‹‘“‛‟⸂⸄⸉⸌⸜⸠...)
       -> '[' và mọi ký tự Pf (trích đóng: »›’”⸃⸅⸊⸍⸝⸡...)
       -> ']' theo tính chất Unicode, không liệt kê họ: trích
       đơn/kép lạ spam‘at’example‘dot’com, spam“at”example
       “dot”com, lồng 【‘at’】/‘【at】’ đều thành [at]/[dot].
       Mẫu phân cách bên dưới bắt như [at]/[dot] kể cả ngoặc
       ngược ]at[; nội dung ngoặc vẫn phải đúng at/dot/@/. nên
       【39】/⟦39⟧ của size không trúng. Gạch mọi họ (Pd: en/em/
       hyphen..., dấu trừ U+2212) gập về '-' để phân cách
       example––dot––com/example——dot——com/example−−dot−−com
       bắt như example--dot--com; size 39–40 thành 39-40 vẫn
       không phải SĐT/email/domain. */
    .replace(/\p{Ps}/gu, '[')
    .replace(/\p{Pe}/gu, ']')
    .replace(/\p{Pi}/gu, '[')
    .replace(/\p{Pf}/gu, ']')
    .replace(/[\p{Pd}\u2212]/gu, '-')
    .replace(/[。․]/g, '.')
    .replace(/[аеорсхуіјѕһкмнтвԁɡαορτυχικνεμωβγηπ]/gi,
      (ch) => CONTACT_CONFUSABLES[ch.toLowerCase()] || ch);
}
/* Email viết tránh bộ lọc: at/a còng/acòng/a-cong và dot/chấm/
   cham ở mọi dạng phân cách — bọc ngoặc vuông/tròn/nhọn
   (spam[at]example[chấm]com, spam (a còng) example (chấm) com,
   spam[@]example[.]com), viết chữ cách khoảng (spam at example
   dot com, spam a-còng example chấm com), gạch nối/gạch dưới
   (spam-at-example-dot-com), trộn dấu chấm thật (spam at
   example.com, spam[at]example.com), và @/chấm thật cách khoảng
   (spam @ example . com). Cần đủ cặp at + dot/domain có chấm
   nên câu thường chứa chữ "at"/"dot" đơn lẻ, size/giá/thập
   phân không bị chặn oan. Demo demoContactLeak dùng đúng các
   mẫu này. */
const CONTACT_AT_WORD =
  '(?:at|a[\\s_-]*còng|a[\\s_-]*cong|acòng|acong)';
const CONTACT_DOT_WORD = '(?:dot|chấm|cham)';
/* Ngoặc bọc at/dot mọi loại kể cả nhọn và ngoặc đôi/lệch
   (spam<at>example<dot>com, spam[[at]]example[[dot]]com);
   nội dung ngoặc phải đúng at/dot/@/. nên [39]/(39)/{39}/<40>
   của size không trúng. @ trần cũng là phân cách at để bắt
   spam@example[dot]com, spam@example_dot_com, spam@ example
   dot com (domain viết tránh lọc sau @ thật). a_cong/a-cong/
   a còng đều là at-word. */
/* Gạch nối/gạch dưới quanh at/dot lặp bao nhiêu cũng là phân
   cách (spam--at--example--dot--com, example__dot__com,
   example---dot---com, kể cả gạch cách khoảng - - dot - -):
   (?:\s*[-_])+ thay vì một [-_] duy nhất. Vẫn cần đủ cặp
   at + dot (email) hoặc TLD thật (domain dot-only) nên câu
   thường chứa gạch + dot/cham đơn lẻ không bị chặn oan. */
/* Ngoặc bọc at/dot mọi chiều: sau gập Ps/Pe mọi ngoặc thành
   [ ] (nhọn < > giữ nguyên) nên một dãy [\]<> bất kỳ ở cả hai
   phía đều là phân cách — bắt cả ngoặc ngược spam]at[example
   ]dot[com, spam】at【example】dot【com; nội dung vẫn phải đúng
   at/dot/@/. nên [39]/]39[ của size không trúng. */
/* Gạch/gạch dưới kèm trong ngoặc hoặc sát ngoài ngoặc cũng là
   phân cách: spam[-at-]example[-dot-]com, spam[_at_]example
   [_dot_]com, spam[–at–]example (gạch Pd đã gập '-'),
   spam[-at]/spam[at-], spam[-@-]example[-.-]com,
   example[-dot-]com/example[_dot_]com (dot-only), kể cả
   spam-[at]-example-[dot]-com. Nội dung vẫn phải đúng
   at/dot/@/. nên [-39-]/[_40_] của size không trúng. */
/* Ngoặc-gạch LỒNG nhau mọi lớp cũng là một phân cách duy nhất:
   [-‘at’-]/[_‘at’_]/[—‘at’—]/[- [at] -]/[- 【at】 -]/[-“at”-]/
   [-«at»-] sau gập Pi/Pf/Ps/Pe/Pd đều thành [-[at]-] (ngoặc và
   gạch xen kẽ), nên mở/đóng là dãy (ngoặc + gạch/khoảng trắng
   tùy ý) lặp lại, bắt buộc ít nhất một ngoặc — không còn mẫu
   một-lớp-ngoặc-rồi-gạch. Nội dung vẫn phải đúng at/dot/@/. nên
   [-39-]/[‘40’]/‘dot’ đơn lẻ không trúng. */
/* Chống ReDoS dãy phân cách: (?:\s*[-_])*\s* và (?:\s*[-_])+\s*
   tương đương dãy [\s\-_]* (dạng + bắt buộc ít nhất một
   gạch/gạch dưới) nên viết thẳng dãy tối đa; phân cách bọc
   atomic (?=(sep))\N (N là số thứ tự nhóm bắt trong regex
   chứa nó, sep không có nhóm bắt riêng) để khớp phân cách
   xong không quay lui thử độ dài phân cách ngắn hơn khi phần
   sau hỏng — dãy phân cách sau at/dot thuộc phân cách, nhãn/
   TLD/segment sau bắt đầu bằng chữ/số (segment email bắt đầu
   gạch/gạch dưới thì phần còn lại vẫn là segment). Biên trái
   phân cách dạng ngoặc/gạch chuẩn hoá về đầu dãy gạch/gạch
   dưới bằng (?<![-_]): gạch/gạch dưới cuối local/segment
   chuyển sang phân cách (spam--at--example--dot--com,
   spam_at_example_dot_com vẫn chặn) thay vì thử mọi vị trí
   biên trong dãy gạch dài (spam + '-'*100 + at + '-'*100 +
   example từng treo >10s); dạng khoảng trắng/@/chấm literal
   không guard nên spam- at example dot com vẫn chặn. */
const CONTACT_DASH_RUN = '(?=[\\s\\-_]*[-_])[\\s\\-_]*';
const CONTACT_BRACKET_OPEN = '[\\s\\-_]*' +
  '(?:[\\[\\]<>][\\s\\-_]*)+';
const CONTACT_BRACKET_CLOSE = '(?:[\\s\\-_]*[\\[\\]<>])+' +
  '[\\s\\-_]*';
function contactSepAtomic(sep, group) {
  return '(?=(' + sep + '))\\' + group;
}
const CONTACT_AT_SEP = '(?:(?<![-_])' + CONTACT_BRACKET_OPEN +
  '(?:' + CONTACT_AT_WORD + '|@)' + CONTACT_BRACKET_CLOSE +
  '|\\s*@\\s*|\\s+' + CONTACT_AT_WORD + '\\s+' +
  '|(?<![-_])' + CONTACT_DASH_RUN + CONTACT_AT_WORD +
  CONTACT_DASH_RUN + ')';
const CONTACT_DOT_SEP = '(?:(?<![-_])' + CONTACT_BRACKET_OPEN +
  '(?:' + CONTACT_DOT_WORD + '|\\.)' + CONTACT_BRACKET_CLOSE +
  '|\\s+' + CONTACT_DOT_WORD + '\\s+' +
  '|(?<![-_])' + CONTACT_DASH_RUN + CONTACT_DOT_WORD +
  CONTACT_DASH_RUN + '|\\s*\\.\\s*)';
/* Nhãn domain IDN Unicode: chữ/số/dấu thanh mọi hệ chữ
   (例子/münchen/пример) chứ không chỉ [a-z0-9]; TLD IDN dạng
   Unicode (中国/みんな/рф->pф sau gập confusable/한국/ไทย/
   москва->mockba) nhận diện bằng tính chất chữ phi-Latin TỔNG
   QUÁT chứ không liệt kê hệ chữ: một chữ \p{L} mà Script
   không phải Latin (và không phải Common/Inherited của ký tự
   dùng chung như ʼ/ʻ/ー) — Cherokee/Mongolian/Tibetan/
   Bopomofo/Yi/Canadian/Runic/Coptic/Syriac/Tifinagh/Nko/Vai/
   Lisu/Ogham/Glagolitic/Deseret/Adlam hay bất kỳ hệ chữ nào
   khác đều là chữ phi-Latin như Han/Cyrillic. Dãy TLD dài
   2-47 chữ/dấu thanh chứa ít nhất một chữ phi-Latin như vậy;
   từ Việt/Anh Latin có dấu (họa, này, mẫu, café, über) mọi
   chữ đều Script=Latin nên không thành TLD, câu hợp lệ chứa
   dot/chấm + từ có dấu không bị chặn oan. Biên nhãn dùng
   lookaround chữ/số Unicode thay \b ASCII (nhãn CJK đứng sau
   khoảng trắng không có \b). Demo dùng đúng các mẫu này.
   Chống ReDoS: mọi lớp ký tự gộp thành MỘT lớp duy nhất
   ([\w.+\p{L}\p{M}-] thay (?:[\w.+-]|\p{L}|\p{M}) — lớp chồng
   lấn khiến mỗi chữ có 2 cách parse, dãy x dài quay lui hàm
   mũ 2^N: '0901'+x24+'234567' ~8,9s, x129 treo >900s), nhãn
   viết dạng không mơ hồ A(?:[\p{M}-]*A)* (tương đương
   A(?:(?:A|\p{M}|-)*A)? nhưng vị trí chữ cuối xác định duy
   nhất), TLD phi-Latin kiểm độ dài + chứa chữ phi-Latin bằng
   lookahead chặn trần 47 thay hai nhánh (L|M){1,23}... chia
   vị trí chữ phi-Latin theo hàm mũ. Mọi mẫu còn lại chỉ quay
   lui đa thức theo số đoạn phân cách/độ dài dãy. */
const CONTACT_NONLATIN_LETTER =
  '(?:(?=\\p{L})(?=\\P{Script=Latin})(?=\\P{Script=Common})' +
  '(?=\\P{Script=Inherited})[\\s\\S])';
const CONTACT_NONLATIN_TLD =
  '(?:(?=[\\p{L}\\p{M}]{2,47}(?![\\p{L}\\p{N}\\p{M}_]))' +
  '(?=[\\p{L}\\p{M}]*' + CONTACT_NONLATIN_LETTER + ')' +
  '[\\p{L}\\p{M}]{2,47})';
const CONTACT_DOMAIN_LABEL =
  '[\\p{L}\\p{N}](?:[\\p{M}-]*[\\p{L}\\p{N}])*';
const CONTACT_LETTER_LABEL =
  '\\p{L}(?:[\\p{M}-]*[\\p{L}\\p{N}])*';
const CONTACT_START = '(?<![\\p{L}\\p{N}_])';
const CONTACT_END = '(?![\\p{L}\\p{N}\\p{M}_])';
const CONTACT_EMAIL_WORD_RE = new RegExp(
  CONTACT_START + '[\\w.+\\p{L}\\p{M}-]+' +
  contactSepAtomic(CONTACT_AT_SEP, 1) +
  '[\\w\\p{L}\\p{M}-]+(?:' +
  contactSepAtomic(CONTACT_DOT_SEP, 2) +
  '[\\w\\p{L}\\p{M}-]+)+' +
  CONTACT_END, 'iu');
/* Domain dot-only không có at (example dot com, example[dot]com,
   example(dot)com, example [.] com, example{dot}com,
   example<dot>com, www example dot com, shop chấm vn,
   example[.]com, example dot vn): nhãn + phân cách dot viết
   tránh lọc + TLD thật. Bắt buộc TLD thuộc danh sách nên câu
   thường chứa dot/cham đơn lẻ không trúng: 'hoa van cham bi'
   (bi không phải TLD), 'mau dot pattern' (pattern không phải
   TLD), thập phân/size 38.5cm (cm không phải TLD), giá
   1.500.000d, ngày 12.12.2026, bản v2.0.1 đều qua. */
/* TLD dot-only phủ mọi TLD thật như domain trần (danh sách
   IANA không punycode, xếp dài trước, cộng mẫu xn-- cho IDN),
   chỉ bỏ các mã trùng từ Việt/Anh thường đứng sau cham/dot
   (co, me, ai, ca, de, my, us, one, life, fun, name, live,
   bi, bo, la, ma, ba, ve, ga, ky, vu, no, mo, na, nu, ni,
   ne, ke, ki, ly, to, do, so, re, si, su, sa, se, va, cu,
   mu, im, om, am, pm, it, in, is, at, be, as, ong, men,
   man, kim, day) để câu như 'van cham co gian', 'hoa van
   cham bi', 'mau dot pattern' không bị chặn oan; domain trần
   example.co/example.museum vẫn bị mẫu domain literal bên
   dưới bắt, example--dot--museum/example dot museum bị mẫu
   này bắt. Demo dùng đúng danh sách này. */
const CONTACT_TLD = '(?:travelersinsurance|americanexpress|kerryproperties|sandvikcoromant|' +
  'americanfamily|weatherchannel|international|lifeinsurance|construction|lplfinancial|' +
  'scholarships|versicherung|accountants|barclaycard|blackfriday|blockbuster|bridgestone|' +
  'calvinklein|contractors|creditunion|engineering|enterprises|investments|kerryhotels|' +
  'lamborghini|motorcycles|olayangroup|photography|playstation|productions|progressive|' +
  'redumbrella|williamhill|accountant|apartments|associates|basketball|bnpparibas|' +
  'boehringer|capitalone|consulting|creditcard|cuisinella|eurovision|extraspace|foundation|' +
  'healthcare|immobilien|industries|management|mitsubishi|nextdirect|properties|protection|' +
  'prudential|realestate|republican|restaurant|schaeffler|tatamotors|technology|university|' +
  'vlaanderen|accenture|allfinanz|amsterdam|analytics|aquarelle|barcelona|bloomberg|' +
  'christmas|community|directory|education|equipment|fairwinds|financial|firestone|' +
  'fresenius|furniture|goldpoint|hisamitsu|homedepot|homegoods|homesense|institute|' +
  'insurance|kuokgroup|landrover|lifestyle|marketing|marshalls|melbourne|microsoft|' +
  'panasonic|richardli|shangrila|solutions|statebank|statefarm|stockholm|travelers|' +
  'vacations|yodobashi|abudhabi|airforce|allstate|attorney|barclays|barefoot|bargains|' +
  'baseball|boutique|bradesco|broadway|brussels|builders|business|capetown|catering|' +
  'catholic|cipriani|cleaning|clinique|clothing|commbank|computer|delivery|deloitte|' +
  'democrat|diamonds|discount|discover|download|engineer|ericsson|exchange|feedback|' +
  'fidelity|firmdale|football|frontier|goodyear|grainger|graphics|hdfcbank|helsinki|' +
  'holdings|hospital|infiniti|ipiranga|istanbul|jpmorgan|lighting|lundbeck|marriott|' +
  'mckinsey|memorial|merckmsd|mortgage|observer|partners|pharmacy|pictures|plumbing|' +
  'property|reliance|saarland|samsclub|security|services|shopping|softbank|software|' +
  'stcgroup|supplies|training|vanguard|ventures|verisign|woodside|yokohama|abogado|academy|' +
  'agakhan|alibaba|android|athleta|auction|audible|auspost|banamex|bauhaus|bestbuy|booking|' +
  'brother|capital|caravan|careers|channel|charity|chintai|citadel|clubmed|college|cologne|' +
  'company|compare|contact|cooking|corsica|country|coupons|courses|cricket|cruises|dentist|' +
  'digital|domains|exposed|express|farmers|fashion|ferrari|ferrero|finance|fishing|fitness|' +
  'flights|florist|flowers|forsale|frogans|fujitsu|gallery|genting|godaddy|grocery|guitars|' +
  'hamburg|hangout|hitachi|holiday|hosting|hotmail|hyundai|ismaili|jewelry|juniper|kitchen|' +
  'komatsu|lacaixa|lanxess|lasalle|latrobe|leclerc|limited|lincoln|markets|monster|netbank|' +
  'netflix|network|neustar|okinawa|organic|origins|philips|pioneer|politie|realtor|recipes|' +
  'rentals|reviews|rexroth|samsung|sandvik|schmidt|schwarz|science|shiksha|singles|staples|' +
  'storage|support|surgery|systems|temasek|theater|theatre|tickets|toshiba|trading|walmart|' +
  'wanggou|watches|weather|website|wedding|whoswho|windows|winners|yamaxun|youtube|zuerich|' +
  'abbott|abbvie|africa|agency|airbus|airtel|alipay|alsace|alstom|amazon|anquan|aramco|' +
  'author|bayern|beauty|berlin|bharti|bostik|boston|broker|camera|career|casino|center|' +
  'chanel|chrome|church|circle|claims|clinic|coffee|comsec|condos|coupon|credit|cruise|' +
  'dating|datsun|dealer|degree|dental|design|direct|doctor|dupont|durban|emerck|energy|' +
  'estate|events|expert|family|flickr|futbol|gallup|garden|george|giving|global|google|' +
  'gratis|health|hermes|hiphop|hockey|hotels|hughes|imamat|insure|intuit|jaguar|joburg|' +
  'juegos|kaufen|kindle|kosher|latino|lawyer|lefrak|living|locker|london|luxury|madrid|' +
  'maison|makeup|market|mattel|mobile|monash|mormon|moscow|museum|nagoya|nissan|nissay|' +
  'norton|nowruz|office|olayan|online|oracle|orange|otsuka|pfizer|photos|physio|pictet|' +
  'quebec|racing|realty|reisen|repair|report|review|rogers|ryukyu|safety|sakura|sanofi|' +
  'school|schule|search|secure|select|shouji|soccer|social|stream|studio|supply|suzuki|' +
  'swatch|sydney|taipei|taobao|target|tattoo|tennis|tienda|tjmaxx|tkmaxx|toyota|travel|' +
  'unicom|viajes|viking|villas|virgin|vision|voting|voyage|walter|webcam|xihuan|yachts|' +
  'yandex|zappos|actor|adult|aetna|amfam|amica|apple|archi|audio|autos|azure|baidu|beats|' +
  'bible|bingo|black|boats|bosch|build|canon|cards|chase|cheap|cisco|citic|click|cloud|' +
  'coach|codes|crown|cymru|dance|deals|delta|drive|dubai|earth|edeka|email|epson|faith|' +
  'fedex|final|forex|forum|gallo|games|gifts|gives|glass|globo|gmail|green|gripe|group|' +
  'gucci|guide|homes|honda|horse|house|hyatt|ikano|irish|jetzt|koeln|kyoto|lamer|lease|' +
  'legal|lexus|lilly|loans|locus|lotte|lotto|mango|media|merck|miami|money|movie|music|' +
  'nexus|nikon|ninja|nokia|nowtv|omega|osaka|paris|parts|party|phone|photo|pizza|place|' +
  'poker|praxi|press|prime|promo|quest|radio|rehab|reise|ricoh|rocks|rodeo|rugby|salon|' +
  'sener|seven|sharp|shell|shoes|skype|sling|smart|smile|solar|space|sport|stada|store|' +
  'study|style|sucks|swiss|tatar|tires|tirol|tmall|today|tokyo|tools|toray|total|tours|' +
  'trade|trust|tunes|tushu|ubank|vegas|video|vodka|volvo|wales|watch|weber|weibo|works|' +
  'world|xerox|yahoo|aarp|able|aero|akdn|ally|amex|arab|army|arpa|arte|asda|asia|audi|auto|' +
  'baby|band|bank|bbva|beer|best|bike|bing|blog|blue|bofa|bond|book|buzz|cafe|call|camp|' +
  'care|cars|casa|case|cash|cbre|cern|chat|citi|city|club|cool|coop|cyou|data|date|dclk|' +
  'deal|dell|desi|diet|dish|docs|dvag|erni|fage|fail|fans|farm|fast|fido|film|fire|fish|' +
  'flir|food|ford|free|fund|game|gbiz|gent|ggee|gift|gmbh|gold|golf|goog|guge|guru|hair|' +
  'haus|hdfc|help|here|host|hsbc|icbc|ieee|imdb|immo|info|itau|java|jeep|jobs|jprs|kddi|' +
  'kids|kiwi|kpmg|kred|land|lego|lgbt|lidl|like|limo|link|loan|love|ltda|luxe|maif|meet|' +
  'meme|menu|mini|mint|mobi|moda|moto|navy|news|next|nico|nike|ollo|open|page|pars|pccw|' +
  'pics|ping|pink|play|plus|pohl|porn|post|prod|prof|qpon|read|reit|rent|rest|rich|room|' +
  'rsvp|ruhr|safe|sale|sarl|save|saxo|scot|seat|seek|sexy|shia|shop|show|silk|sina|site|' +
  'skin|sncf|sohu|song|sony|spot|star|surf|talk|taxi|team|tech|teva|tiaa|tips|town|toys|' +
  'tube|vana|visa|viva|vivo|vote|voto|wang|weir|wien|wiki|wine|work|xbox|yoga|zara|zero|' +
  'zone|aaa|abb|abc|aco|ads|aeg|afl|aig|anz|aol|app|art|aws|axa|bar|bbc|bbt|bcg|bcn|bet|bid|' +
  'bio|biz|bms|bmw|bom|boo|bot|box|buy|bzh|cab|cal|cam|car|cat|cba|cbn|ceo|cfa|cfd|com|cpa|' +
  'crs|dad|dds|dev|dhl|diy|dnp|dog|dot|dtv|dvr|eat|eco|edu|esq|eus|fan|fit|fly|foo|fox|frl|' +
  'ftr|fyi|gal|gap|gay|gdn|gea|gle|gmo|gmx|gop|got|gov|hbo|hiv|hkt|hot|how|ibm|ice|icu|ifm|' +
  'inc|ing|ink|int|ist|itv|jcb|jio|jll|jmp|jnj|jot|joy|kfh|kia|kpn|krd|lat|law|lds|llc|llp|' +
  'lol|lpl|ltd|map|mba|med|mil|mit|mlb|mls|mma|moe|moi|mom|mov|msd|mtn|mtr|nab|nba|nec|net|' +
  'new|nfl|ngo|nhk|now|nra|nrw|ntt|nyc|obi|onl|ooo|org|ott|ovh|pay|pet|phd|pid|pin|pnc|pro|' +
  'pru|pub|pwc|red|ren|ril|rio|rip|run|rwe|sap|sas|sbi|sbs|scb|sew|sex|sfr|ski|sky|soy|spa|' +
  'srl|stc|tab|tax|tci|tdk|tel|thd|tjx|top|trv|tui|tvs|ubs|uno|uol|ups|vet|vig|vin|vip|wed|' +
  'win|wme|wow|wtc|wtf|xin|xxx|xyz|you|yun|zip|ac|ad|ae|af|ag|al|ao|aq|ar|au|aw|ax|az|bb|bd|' +
  'bf|bg|bh|bj|bm|bn|br|bs|bt|bv|bw|by|bz|cc|cd|cf|cg|ch|ci|ck|cl|cm|cn|cr|cv|cw|cx|cy|cz|' +
  'dj|dk|dm|dz|ec|ee|eg|er|es|et|eu|fi|fj|fk|fm|fo|fr|gb|gd|ge|gf|gg|gh|gi|gl|gm|gn|gp|gq|' +
  'gr|gs|gt|gu|gw|gy|hk|hm|hn|hr|ht|hu|id|ie|il|io|iq|ir|je|jm|jo|jp|kg|kh|km|kn|kp|kr|kw|' +
  'kz|lb|lc|li|lk|lr|ls|lt|lu|lv|mc|md|mg|mh|mk|ml|mm|mn|mp|mq|mr|ms|mt|mv|mw|mx|mz|nc|nf|' +
  'ng|nl|np|nr|nz|pa|pe|pf|pg|ph|pk|pl|pn|pr|ps|pt|pw|py|qa|ro|rs|ru|rw|sb|sc|sd|sg|sh|sj|' +
  'sk|sl|sm|sn|sr|ss|st|sv|sx|sy|sz|tc|td|tf|tg|th|tj|tk|tl|tm|tn|tr|tt|tv|tw|tz|ua|ug|uk|' +
  'uy|uz|vc|vg|vi|vn|wf|ws|ye|yt|za|zm|zw|xn--[a-z0-9-]+|' +
  /* TLD IDN Cyrillic gập confusable thành ASCII thuần
     (москва->mockba, укр->ykp, ком->kom, нет->het, рус->pyc,
     мон->moh) + TLD Latin có dấu vermögensberatung + mọi TLD
     Unicode chứa chữ phi-Latin (中国/みんな/pф/한국). */
  'mockba|ykp|kom|het|pyc|moh|vermögensberatung|' +
  CONTACT_NONLATIN_TLD + ')';
/* Phân cách dot viết tránh lọc (không gồm dấu chấm literal):
   nhãn số cũng bắt (123 dot com). Dấu chấm literal cách khoảng
   (example . com) chỉ bắt khi nhãn đầu bắt đầu bằng chữ, để
   câu thường kết thúc bằng số rồi sang câu mới ('size 39. Com
   ga...') không thành domain giả. */
const CONTACT_DOT_OBF_SEP = '(?:(?<![-_])' +
  CONTACT_BRACKET_OPEN + '(?:' + CONTACT_DOT_WORD + '|\\.)' +
  CONTACT_BRACKET_CLOSE + '|\\s+' + CONTACT_DOT_WORD + '\\s+' +
  '|(?<![-_])' + CONTACT_DASH_RUN + CONTACT_DOT_WORD +
  CONTACT_DASH_RUN + ')';
const CONTACT_DOMAIN_WORD_RE = new RegExp(
  '(?:' + CONTACT_START + CONTACT_DOMAIN_LABEL + '(?:' +
  contactSepAtomic(CONTACT_DOT_OBF_SEP, 1) +
  CONTACT_DOMAIN_LABEL + ')*' +
  contactSepAtomic(CONTACT_DOT_OBF_SEP, 2) + CONTACT_TLD +
  CONTACT_END + '|' +
  CONTACT_START + CONTACT_LETTER_LABEL + '(?:' +
  contactSepAtomic(CONTACT_DOT_SEP, 3) +
  CONTACT_DOMAIN_LABEL + ')*' +
  contactSepAtomic(CONTACT_DOT_SEP, 4) + CONTACT_TLD +
  CONTACT_END + ')', 'iu');
/* Biên trái (?<![\w\p{L}\p{M}]): phần local kéo dài sang trái
   qua mọi chữ/số ASCII/dấu thanh (đều thuộc lớp local) tới
   biên này mà vị trí @ không đổi nên không mất ca nào, nhưng
   dãy chữ dài chỉ xét một điểm bắt đầu thay vì mọi vị trí
   trong dãy (chống quay lui bậc hai/hàm mũ). */
const CONTACT_EMAIL_SPACED_RE = new RegExp(
  '(?<![\\w\\p{L}\\p{M}])[\\w.+\\p{L}\\p{M}-]+\\s*@\\s*' +
  '[\\w\\p{L}\\p{M}-]+' +
  '(?:\\s*\\.\\s*[\\w\\p{L}\\p{M}-]+)*\\s*\\.\\s*' +
  '(?:[a-z]{2,24}|' + CONTACT_NONLATIN_TLD + ')' +
  CONTACT_END, 'iu');
/* Domain literal chấm thật: nhãn IDN Unicode + TLD ASCII
   2-24 hoặc TLD Unicode phi-Latin (example.中国, 例子.com,
   münchen.museum); TLD Latin có dấu kiểu 'này' không tính để
   câu Việt thiếu khoảng trắng sau chấm không bị chặn oan. */
const CONTACT_DOMAIN_LITERAL_RE = new RegExp(
  CONTACT_START + CONTACT_DOMAIN_LABEL + '(?:\\.' +
  CONTACT_DOMAIN_LABEL + ')*\\.(?:[a-z]{2,24}|' +
  CONTACT_NONLATIN_TLD + ')' + CONTACT_END + '(?:\\/\\S*)?',
  'iu');
/* Bỏ ngày hợp lệ thật (DD-MM-YYYY/DD/MM/YYYY/DD.MM.YYYY và
   YYYY-MM-DD, ngày/tháng/năm tồn tại kể cả năm nhuận, MỌI năm
   4 chữ số 0000-9999 như 01-01-0999 hay 01-01-3000, không bó
   khoảng năm nào — ngày lịch thật là ngày hợp lệ)
   trước khi xét SĐT: 'Sale 01-01-2027 - 02-01-2027
   con size 39' rút số thành 01012027...39 trông như SĐT nhưng
   là khoảng ngày + size, không chặn oan. Ngày không tồn tại
   (32-13-2027, 30-02-2027) không bỏ nên dãy số kiểu SĐT ngụy
   trang ngày hỏng vẫn bị bắt; SĐT thật đứng cạnh ngày hợp lệ
   vẫn còn nguyên sau khi bỏ ngày nên vẫn bị bắt. Chỉ bỏ cho
   xét SĐT, các mẫu link/email xét trên text gốc đã chuẩn hóa. */
function stripValidContactDates(t) {
  return t.replace(
    /\b(\d{1,2})([-/.])(\d{1,2})\2(\d{4})\b|\b(\d{4})([-/.])(\d{1,2})\6(\d{1,2})\b/g,
    (m, d1, _s1, mo1, y1, y2, _s2, mo2, d2) => {
      const d = Number(d1 || d2), mo = Number(mo1 || mo2),
        y = Number(y1 || y2);
      if (mo < 1 || mo > 12 || d < 1) return m;
      const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
      const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30,
        31, 30, 31][mo - 1];
      return d <= dim ? ' ' : m;
    })
    /* Giờ hợp lệ HH:MM[:SS] (kể cả 24:00) cũng bỏ trước xét
       SĐT: 'Shop mo 09:30-21:00 size 39' rút số thành
       0930210039 trông như SĐT nhưng là giờ mở cửa + size.
       SĐT thật cạnh giờ vẫn còn nguyên nên vẫn bị bắt. */
    .replace(/\b(?:(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?|24:00)\b/g,
      ' ');
}
/* SĐT chen chữ giữa các nhóm số khi câu còn số phụ khác
   (size/giá/ngày): '0901 abc 234567 size 39', 'Sale 01-01-2027
   goi 0901 xyz 234 567 size 39', 'size 39 goi +84 901 abc
   234567' — rút toàn bộ số của câu thành một dãy (cách cũ) sẽ
   thừa số phụ nên không khớp đúng 10 số, mẫu SĐT liền/cách dấu
   cũng gãy ở chữ chen. Xét từng dãy nhóm số liên tiếp: bắt đầu
   bằng 0[1-9] (tổng đúng 10 số) hoặc 84[1-9] (tổng đúng 11 số,
   +84), các nhóm sau cộng dồn nguyên nhóm tới đúng tổng, phân
   cách giữa hai nhóm là đoạn không số tới 128 ký tự kể cả dấu
   câu ;!? — chữ chen dài '0901 lien he qua zalo nhe ban oi
   234567' (phân cách 29 ký tự) và '0901; 234567'/'0901!
   234567'/'0901? 234567' đều là SĐT chen, không lọt vì phân
   cách dài/dấu kết câu. Số phụ đứng trước/sau dãy (size 39,
   giá 1.500.000, ngày hợp lệ đã bỏ ở trên) không phá dãy.
   Không chặn oan: dãy phải bắt đầu 0[1-9]/84[1-9] và cộng đúng
   tổng nguyên nhóm nên size 38/39/40, giá 1.500.000 (nhóm
   1/500/000), thập phân 2.5/0.5, năm 2027, khoảng ngày hợp lệ
   (đã bỏ) không thành SĐT; giờ 09:30-21:00 bị loại bởi cổng
   dấu ':' giữa hai nhóm 2 số giờ:phút. Ngày hỏng kiểu
   01-13-2027 + size 39 vẫn cộng thành dãy 10 số bắt đầu 01
   nên vẫn bị chặn như trước. */
function hasObfuscatedContactPhone(t) {
  const groups = [...t.matchAll(/\d+/g)].map((m) => ({
    digits: m[0], start: m.index, end: m.index + m[0].length }));
  for (let i = 0; i < groups.length; i++) {
    const first = groups[i].digits;
    let target = 0;
    if (first[0] === '0' &&
        (first.length === 1 || first[1] !== '0')) target = 10;
    else if (first.startsWith('84') &&
        (first.length === 2 || first[2] !== '0')) target = 11;
    if (!target || first.length > target) continue;
    let digits = first;
    for (let j = i + 1; j < groups.length &&
        digits.length < target; j++) {
      /* Cap phân cách 128 xét bằng hiệu vị trí trước khi cắt
         chuỗi: phân cách chen dài tùy ý (x1000+) không bị sao
         chép/quét, vòng trong tối đa 11 nhóm số nên tuyến tính
         theo độ dài text. */
      if (groups[j].start - groups[j - 1].end > 128) break;
      const sep = t.slice(groups[j - 1].end, groups[j].start);
      if (sep.includes(':') && groups[j - 1].digits.length === 2 &&
          Number(groups[j - 1].digits) <= 23 &&
          groups[j].digits.length === 2 &&
          Number(groups[j].digits) <= 59) break;
      if (digits.length + groups[j].digits.length > target) break;
      digits += groups[j].digits;
    }
    if (digits.length === target &&
        (/^0[1-9]\d{8}$/.test(digits) ||
         /^84[1-9]\d{8}$/.test(digits))) return true;
  }
  return false;
}
function contactInfoKind(text) {
  const t = normalizeContactText(text);
  /* IP trần: bốn octet số, mỗi octet <= 255 (1.500.000đ chỉ ba
     nhóm số nên không trúng; phiên bản 2.0 cũng không). */
  const ipMatch = t.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) || [];
  if (ipMatch.some((ip) =>
      ip.split('.').every((octet) => Number(octet) <= 255))) {
    return 'link';
  }
  /* Chấm kết thúc câu + khoảng trắng + từ viết hoa đầu câu
     (Titlecase) không phải phân cách domain: 'Mau nay dep lam.
     Com ga ngon, size 39' là hai câu, không thành domain
     lam.com. Chỉ thay dấu chấm biên câu đó bằng chấm fullwidth
     cho riêng phép xét domain/link; domain thật vẫn chặn
     (example.com/example. com thường sau chấm/example . com/
     example.Com không khoảng trắng/EXAMPLE.COM, phân cách
     [.]/(dot)/dot/chấm/gạch kể cả TLD hoa), domain khác trong
     cùng câu vẫn bắt, và email có at-sep (spam at example. Com)
     xét trên text gốc bên dưới nên vẫn chặn. */
  const tDomain = t.replace(/\.\s+(?=[A-Z][a-z])/g, '． ');
  if (/https?:\/\/|www\./i.test(t) ||
      CONTACT_DOMAIN_WORD_RE.test(tDomain) ||
      CONTACT_DOMAIN_LITERAL_RE.test(tDomain)) {
    return 'link';
  }
  /* Biên trái (?<![^\s@]): token email kéo dài sang trái tới
     đầu token mà vị trí @/chấm không đổi nên không mất ca
     nào, dãy dài không @ chỉ xét một điểm bắt đầu. */
  if (/(?<![^\s@])[^\s@]+@[^\s@]+\.[^\s@]+/.test(t) ||
      CONTACT_EMAIL_SPACED_RE.test(t) ||
      CONTACT_EMAIL_WORD_RE.test(t)) {
    return 'email';
  }
  /* SĐT: bỏ ngày hợp lệ trước (xem stripValidContactDates) rồi
     rút mọi ký tự không phải số/+ thành khoảng trắng, chuẩn hóa
     VN bắt SĐT chen chữ/zero-width giữa các nhóm số (0901 abc
     234567, 0901<U+2063>234 567); mẫu regex bắt SĐT liền/cách
     dấu khi câu còn chứa số khác (size/giá). */
  const noDates = stripValidContactDates(t);
  if (normalizePhoneVN(noDates.replace(/[^\d+]/g, ' ')) ||
      hasObfuscatedContactPhone(noDates) ||
      /(?:\+?84|0)[\s.()-]*[1-9](?:[\s.()-]*\d){8}/.test(noDates)) {
    return 'phone';
  }
  return null;
}
function questionSpamCheck(text, label) {
  const kind = contactInfoKind(text);
  if (kind === 'link') {
    throw httpError(400, label + ' không được chứa liên kết.');
  }
  if (kind === 'email') {
    throw httpError(400, label + ' không được chứa email.');
  }
  if (kind === 'phone') {
    throw httpError(400, label + ' không được chứa số điện thoại.');
  }
}
function publicQuestion(r) {
  /* Tên hiển thị lỡ chứa email/SĐT/link (khách đặt tên tài khoản
     = SĐT 0901234567, email, domain) thì che toàn bộ: công khai
     tuyệt đối không lộ thông tin liên hệ người hỏi. */
  const rawName = r.author_name || r.guest_name || 'Khách hàng';
  return { id: r.id, productId: r.product_id,
    question: r.body || '', answer: r.answer || '',
    authorName: contactInfoKind(rawName) ? 'Khách hàng' : rawName,
    createdAt: r.created_at || '', answeredAt: r.answered_at || null };
}
async function listProductQuestions(env, productId, url) {
  const product = await env.DB.prepare(
    'SELECT id FROM products WHERE id=?').bind(productId).first();
  if (!product) throw httpError(404, 'Không tìm thấy sản phẩm.');
  let limit = Number(url.searchParams.get('limit'));
  if (!Number.isInteger(limit) || limit < 1) limit = 20;
  limit = Math.min(limit, 50);
  let offset = Number(url.searchParams.get('offset'));
  if (!Number.isInteger(offset) || offset < 0) offset = 0;
  const agg = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM questions
     WHERE product_id=? AND status='approved'`).bind(productId).first();
  const rows = await env.DB.prepare(
    `SELECT q.id,q.product_id,q.body,q.answer,q.guest_name,
       q.created_at,q.answered_at,
       COALESCE(NULLIF(u.name,''),NULLIF(q.guest_name,''),'Khách hàng')
         AS author_name
     FROM questions q LEFT JOIN users u ON u.email=q.user_id
     WHERE q.product_id=? AND q.status='approved'
     ORDER BY q.created_at DESC, q.id DESC LIMIT ? OFFSET ?`)
    .bind(productId, limit, offset).all();
  return { productId, count: Number(agg.n || 0),
    questions: rows.results.map(publicQuestion) };
}
async function createQuestion(env, request, data) {
  const actor = await optionalUser(env, request);
  const productId = optionalStringField(data, 'productId', 'Mã sản phẩm', 80) ||
    optionalStringField(data, 'id', 'Mã sản phẩm', 80);
  if (!productId) throw httpError(400, 'Thiếu mã sản phẩm.');
  const bodyText = textField(data, 'question', 'Câu hỏi', 1000) ||
    textField(data, 'body', 'Câu hỏi', 1000) ||
    textField(data, 'content', 'Câu hỏi', 1000);
  if (bodyText.length < 10) {
    throw httpError(400, 'Câu hỏi cần ít nhất 10 ký tự.');
  }
  questionSpamCheck(bodyText, 'Câu hỏi');
  let guestName = '';
  if (!actor) {
    guestName = textField(data, 'name', 'Tên hiển thị', 60) ||
      textField(data, 'guestName', 'Tên hiển thị', 60);
    if (guestName.length < 2) {
      throw httpError(400,
        'Khách vãng lai cần nhập tên hiển thị (tối thiểu 2 ký tự) hoặc đăng nhập.');
    }
    questionSpamCheck(guestName, 'Tên hiển thị');
  }
  const product = await env.DB.prepare(
    'SELECT id FROM products WHERE id=? AND active=1').bind(productId).first();
  if (!product) throw httpError(404, 'Không tìm thấy sản phẩm đang bán.');
  /* Rate limit chống spam: theo IP cho mọi người, thêm theo tài
     khoản khi đã đăng nhập (đổi IP vẫn bị trần tài khoản). */
  const ipReservation = await rateConsume(
    env, 'question:' + clientIp(env, request), 5, 3600);
  if (!ipReservation) throw rateLimitError();
  let userReservation = null;
  if (actor) {
    userReservation = await rateConsume(
      env, 'question:user:' + actor.email, 10, 3600);
    if (!userReservation) {
      await rateRefund(env, ipReservation);
      throw rateLimitError();
    }
  }
  const id = crypto.randomUUID();
  const now = nowIso();
  try {
    await env.DB.prepare(
      `INSERT INTO questions(id,product_id,user_id,guest_name,body,
         answer,status,created_at,updated_at)
       VALUES(?,?,?,?,?,'','pending',?,?)`)
      .bind(id, productId, actor ? actor.email : '', guestName,
        bodyText, now, now).run();
  } catch (e) {
    await rateRefund(env, ipReservation);
    await rateRefund(env, userReservation);
    throw e;
  }
  await audit(env, actor ? actor.email : 'guest', 'question.create', id,
    'product=' + productId);
  return { id, status: 'pending',
    message: 'Đã gửi câu hỏi. Câu hỏi sẽ hiện sau khi shop trả lời và duyệt.' };
}
async function adminListQuestions(env, request, url) {
  await currentUser(env, request, 'question.moderate');
  const status = clean(url.searchParams.get('status'), 20) || 'pending';
  if (!['pending', 'approved', 'rejected', 'all'].includes(status)) {
    throw httpError(400,
      'Trạng thái lọc không hợp lệ: pending, approved, rejected hoặc all.');
  }
  const rows = await env.DB.prepare(
    `SELECT q.*, p.name AS product_name,
       COALESCE(NULLIF(u.name,''),'') AS author_name
     FROM questions q
     LEFT JOIN products p ON p.id=q.product_id
     LEFT JOIN users u ON u.email=q.user_id
     ${status === 'all' ? '' : 'WHERE q.status=?'}
     ORDER BY q.created_at DESC, q.id DESC LIMIT 200`)
    .bind(...(status === 'all' ? [] : [status])).all();
  return rows.results.map((r) => ({
    id: r.id, productId: r.product_id,
    productName: r.product_name || '',
    userId: r.user_id || '',
    authorName: r.author_name || r.guest_name || 'Khách hàng',
    guestName: r.guest_name || '',
    question: r.body || '', answer: r.answer || '',
    status: r.status, createdAt: r.created_at || '',
    answeredBy: r.answered_by || '', answeredAt: r.answered_at || null,
    moderatedBy: r.moderated_by || '',
    moderatedAt: r.moderated_at || null,
  }));
}
async function adminModerateQuestion(env, request, id, data) {
  const user = await currentUser(env, request, 'question.moderate');
  const row = await env.DB.prepare(
    'SELECT * FROM questions WHERE id=?').bind(id).first();
  if (!row) throw httpError(404, 'Không tìm thấy câu hỏi.');
  const statusRaw = optionalStringField(data, 'status', 'Trạng thái duyệt', 20);
  if (statusRaw && !['approved', 'rejected', 'pending'].includes(statusRaw)) {
    throw httpError(400,
      'Trạng thái duyệt không hợp lệ: approved, rejected hoặc pending.');
  }
  const hasAnswer = data && data.answer !== undefined && data.answer !== null;
  const answer = hasAnswer ? textField(data, 'answer', 'Câu trả lời', 2000)
    : (row.answer || '');
  /* Trả lời mà không chỉ định trạng thái = duyệt luôn (luồng admin
     thường: viết trả lời rồi bấm lưu). Duyệt bắt buộc có trả lời
     để công khai không hiện câu hỏi treo không đáp. */
  const status = statusRaw || (hasAnswer && answer ? 'approved' : row.status);
  if (status === 'approved' && !answer) {
    throw httpError(400, 'Duyệt câu hỏi cần kèm câu trả lời.');
  }
  const now = nowIso();
  const answerChanged = hasAnswer && answer !== (row.answer || '');
  await env.DB.prepare(
    `UPDATE questions SET status=?,answer=?,updated_at=?,
       answered_by=?,answered_at=?,moderated_by=?,moderated_at=?
     WHERE id=?`)
    .bind(status, answer, now,
      answerChanged ? user.email : (row.answered_by || ''),
      answerChanged ? now : row.answered_at,
      user.email, now, id).run();
  await audit(env, user.email, 'question.' + status, id,
    answerChanged ? 'answered' : '');
  return { ok: true, id, status, answer };
}

/* ----- Combo/bundle -----
   Rule cặp hai phía (danh mục gồm con, hoặc sản phẩm). Tính ở
   server tại preview + checkout; thứ tự giảm flash -> combo ->
   coupon -> giao hàng -> điểm -> thẻ (xem quoteOrder). Một đơn
   vị hàng chỉ thuộc một bộ của một rule; rule priority cao xét
   trước; trong một rule, bộ được ghép từ các đơn vị rẻ nhất còn
   lại của mỗi phía (ưu tiên đơn vị không khớp phía kia để không
   tự ăn mất cặp), giảm % tính trên tổng giá flash các đơn vị
   trong bộ, trần max_discount mỗi bộ, không vượt giá các dòng
   trong bộ và không vượt subtotal. */
/* createdBy (email admin) chỉ trả ở đường admin; bootstrap công
   khai và snapshot áp combo không chứa trường này. */
function publicBundleRule(r, labels, forAdmin) {
  const label = (type, id) => (labels && labels[type + ':' + id]) || id;
  return { id: r.id, name: r.name || '',
    leftType: r.left_type, leftId: r.left_id,
    leftLabel: label(r.left_type, r.left_id),
    rightType: r.right_type, rightId: r.right_id,
    rightLabel: label(r.right_type, r.right_id),
    minQtyLeft: Number(r.min_qty_left || 1),
    minQtyRight: Number(r.min_qty_right || 1),
    discountType: r.discount_type,
    discountValue: Number(r.discount_value || 0),
    maxDiscount: Number(r.max_discount || 0),
    priority: Number(r.priority || 0),
    startsAt: r.starts_at || null, endsAt: r.ends_at || null,
    startsAtVn: formatVn(r.starts_at), endsAtVn: formatVn(r.ends_at),
    active: r.active !== 0,
    ...(forAdmin ? { createdBy: r.created_by || '' } : {}),
    createdAt: r.created_at || '' };
}
async function bundleLabels(env, rules) {
  const labels = {};
  if (!rules.length) return labels;
  const cats = await env.DB.prepare('SELECT id,name FROM categories').all();
  for (const c of cats.results) labels['category:' + c.id] = c.name;
  const prods = await env.DB.prepare('SELECT id,name FROM products').all();
  for (const p of prods.results) labels['product:' + p.id] = p.name;
  return labels;
}
async function loadBundleRules(env, onlyActiveNow) {
  let rows;
  try {
    const r = await env.DB.prepare(
      `SELECT * FROM bundle_rules
       ${onlyActiveNow ? 'WHERE active=1' : ''}
       ORDER BY priority DESC, created_at, id`).all();
    rows = r.results || [];
  } catch (e) {
    if (isMissingStage9Error(e)) return [];
    throw e;
  }
  if (!onlyActiveNow) return rows;
  const now = Date.now();
  return rows.filter((r) =>
    (!r.starts_at || new Date(r.starts_at).getTime() <= now) &&
    (!r.ends_at || new Date(r.ends_at).getTime() > now));
}
async function publicBundleRules(env) {
  const rules = await loadBundleRules(env, true);
  const labels = await bundleLabels(env, rules);
  return rules.map((r) => publicBundleRule(r, labels));
}
/* Tập danh mục con (gồm chính nó) theo parent_id, chống vòng lặp
   dữ liệu danh mục bằng visited. */
async function categoryDescendantSets(env) {
  const cats = await env.DB.prepare(
    'SELECT id,parent_id FROM categories').all();
  const children = new Map();
  for (const c of cats.results) {
    if (!children.has(c.id)) children.set(c.id, []);
    if (c.parent_id) {
      if (!children.has(c.parent_id)) children.set(c.parent_id, []);
      children.get(c.parent_id).push(c.id);
    }
  }
  const sets = new Map();
  for (const c of cats.results) {
    const seen = new Set();
    const stack = [c.id];
    while (stack.length) {
      const cur = stack.pop();
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const kid of children.get(cur) || []) stack.push(kid);
    }
    sets.set(c.id, seen);
  }
  return sets;
}
function bundleSideMatches(line, type, id, descendantSets) {
  if (type === 'product') return line.id === id;
  const set = descendantSets.get(id);
  return set ? set.has(line.category || '') : (line.category || '') === id;
}
async function bundleQuote(env, lines, subtotal) {
  const rules = await loadBundleRules(env, true);
  if (!rules.length || !lines.length) return { discount: 0, applied: [] };
  const descendantSets = await categoryDescendantSets(env);
  const labels = await bundleLabels(env, rules);
  const remainingQty = lines.map((l) => l.qty);
  const remainingAmt = lines.map((l) => l.unitPrice * l.qty);
  let totalDiscount = 0;
  const applied = [];
  for (const rule of rules) {
    const minL = Math.max(1, Number(rule.min_qty_left || 1));
    const minR = Math.max(1, Number(rule.min_qty_right || 1));
    let sets = 0;
    let ruleDiscount = 0;
    const detailByLine = new Map();
    for (;;) {
      /* Ghép một bộ: lấy đơn vị rẻ nhất còn lại mỗi phía, ưu tiên
         đơn vị không khớp phía kia (tránh một đơn vị vừa là trái
         vừa là phải tự chặn cặp). Không đủ một phía thì dừng. */
      const pick = (type, id, otherType, otherId, need, taken) => {
        const candidates = lines.map((line, i) => ({ line, i }))
          .filter(({ line, i }) =>
            remainingQty[i] - (taken.get(i) || 0) > 0 &&
            bundleSideMatches(line, type, id, descendantSets))
          .sort((a, b) => {
            const aOther = bundleSideMatches(
              a.line, otherType, otherId, descendantSets) ? 1 : 0;
            const bOther = bundleSideMatches(
              b.line, otherType, otherId, descendantSets) ? 1 : 0;
            return aOther - bOther ||
              a.line.unitPrice - b.line.unitPrice || a.i - b.i;
          });
        const got = new Map();
        let left = need;
        for (const { i } of candidates) {
          if (!left) break;
          const avail = remainingQty[i] - (taken.get(i) || 0);
          const take = Math.min(avail, left);
          if (take > 0) { got.set(i, take); left -= take; }
        }
        return left === 0 ? got : null;
      };
      const taken = new Map();
      const leftPick = pick(rule.left_type, rule.left_id,
        rule.right_type, rule.right_id, minL, taken);
      if (!leftPick) break;
      for (const [i, q] of leftPick) taken.set(i, (taken.get(i) || 0) + q);
      const rightPick = pick(rule.right_type, rule.right_id,
        rule.left_type, rule.left_id, minR, taken);
      if (!rightPick) break;
      for (const [i, q] of rightPick) taken.set(i, (taken.get(i) || 0) + q);
      let base = 0;
      let capByLines = 0;
      for (const [i, q] of taken) {
        base += lines[i].unitPrice * q;
        capByLines += Math.min(remainingAmt[i], lines[i].unitPrice * q);
      }
      let setDiscount = rule.discount_type === 'percent'
        ? Math.round(base * Number(rule.discount_value) / 100)
        : Number(rule.discount_value);
      if (Number(rule.max_discount) > 0) {
        setDiscount = Math.min(setDiscount, Number(rule.max_discount));
      }
      setDiscount = Math.max(0, Math.min(setDiscount, capByLines,
        subtotal - totalDiscount));
      if (setDiscount <= 0) break;
      /* Tiêu thụ đơn vị của bộ này và trừ trần tiền còn lại của
         từng dòng theo tỷ lệ giá trị đơn vị đã lấy. */
      let distributed = 0;
      const entries = [...taken.entries()];
      entries.forEach(([i, q], idx) => {
        remainingQty[i] -= q;
        const share = idx === entries.length - 1
          ? setDiscount - distributed
          : Math.floor(setDiscount * (lines[i].unitPrice * q) / base);
        distributed += share;
        remainingAmt[i] = Math.max(0, remainingAmt[i] - share);
        const prev = detailByLine.get(i) || {
          productId: lines[i].id, variantId: lines[i].variantId,
          name: lines[i].name, size: lines[i].size || '',
          unitPrice: lines[i].unitPrice, qty: 0 };
        prev.qty += q;
        detailByLine.set(i, prev);
      });
      sets++;
      ruleDiscount += setDiscount;
      totalDiscount += setDiscount;
      if (totalDiscount >= subtotal) break;
    }
    if (sets > 0 && ruleDiscount > 0) {
      const pub = publicBundleRule(rule, labels);
      applied.push({ ruleId: rule.id,
        ruleName: rule.name || (pub.leftLabel + ' + ' + pub.rightLabel),
        sets, discount: ruleDiscount,
        lines: [...detailByLine.values()] });
    }
    if (totalDiscount >= subtotal) break;
  }
  return { discount: Math.min(totalDiscount, subtotal), applied };
}
async function adminListBundleRules(env, request) {
  await currentUser(env, request, 'promotion.write');
  const rules = await loadBundleRules(env, false);
  const labels = await bundleLabels(env, rules);
  return { items: rules.map((r) => publicBundleRule(r, labels, true)),
    timezone: 'Asia/Ho_Chi_Minh' };
}
async function adminSaveBundleRule(env, request, data) {
  const user = await currentUser(env, request, 'promotion.write');
  const id = optionalStringField(data, 'id', 'Mã combo', 80);
  const name = textField(data, 'name', 'Tên combo', 120);
  const side = async (prefix, label) => {
    const type = optionalStringField(data, prefix + 'Type', label + ' loại', 20);
    const sideId = optionalStringField(data, prefix + 'Id', label, 80);
    if (!['category', 'product'].includes(type) || !sideId) {
      throw httpError(400, label + ' cần loại category/product và mã.');
    }
    const table = type === 'category' ? 'categories' : 'products';
    const found = await env.DB.prepare(
      `SELECT id FROM ${table} WHERE id=?`).bind(sideId).first();
    if (!found) throw httpError(404, 'Không tìm thấy ' + label + ': ' + sideId);
    return { type, id: sideId };
  };
  const left = await side('left', 'Phía trái combo');
  const right = await side('right', 'Phía phải combo');
  const minQtyLeft = numberField(data, 'minQtyLeft', 'Số lượng tối thiểu phía trái', 1);
  const minQtyRight = numberField(data, 'minQtyRight', 'Số lượng tối thiểu phía phải', 1);
  if (!Number.isInteger(minQtyLeft) || minQtyLeft < 1 || minQtyLeft > 99 ||
      !Number.isInteger(minQtyRight) || minQtyRight < 1 || minQtyRight > 99) {
    throw httpError(400, 'Số lượng tối thiểu mỗi phía phải là số nguyên 1-99.');
  }
  const discountType = optionalStringField(
    data, 'discountType', 'Loại giảm combo', 20) || 'percent';
  if (!['percent', 'fixed'].includes(discountType)) {
    throw httpError(400, 'Loại giảm combo chỉ nhận percent hoặc fixed.');
  }
  const discountValue = numberField(data, 'discountValue', 'Giá trị giảm combo');
  if (!Number.isInteger(discountValue) ||
      (discountType === 'percent' &&
        (discountValue < 1 || discountValue > 99)) ||
      (discountType === 'fixed' && discountValue <= 0)) {
    throw httpError(400, discountType === 'percent'
      ? 'Giảm combo theo % phải là số nguyên 1-99.'
      : 'Giảm combo cố định phải là số nguyên VND lớn hơn 0.');
  }
  const maxDiscount = numberField(data, 'maxDiscount', 'Giảm tối đa mỗi bộ');
  if (!Number.isInteger(maxDiscount) || maxDiscount < 0) {
    throw httpError(400, 'Giảm tối đa mỗi bộ phải là số nguyên không âm.');
  }
  const priority = numberField(data, 'priority', 'Độ ưu tiên combo');
  if (!Number.isInteger(priority) || priority < -1000 || priority > 1000) {
    throw httpError(400, 'Độ ưu tiên combo phải là số nguyên -1000 đến 1000.');
  }
  const startsRaw = textField(data, 'startsAt', 'Thời điểm bắt đầu combo', 40);
  const endsRaw = textField(data, 'endsAt', 'Thời điểm kết thúc combo', 40);
  const startsAt = startsRaw ? parseVnDateTime(startsRaw, false) : null;
  const endsAt = endsRaw ? parseVnDateTime(endsRaw, true) : null;
  if ((startsRaw && !startsAt) || (endsRaw && !endsAt)) {
    throw httpError(400,
      'Thời điểm combo không hợp lệ (nhập giờ Việt Nam, vd 2026-12-26T09:00).');
  }
  if (startsAt && endsAt &&
      new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
    throw httpError(400, 'Combo phải kết thúc sau thời điểm bắt đầu.');
  }
  const active = booleanField(data, 'active', 'Trạng thái combo') === false ? 0 : 1;
  const now = nowIso();
  const values = [name, left.type, left.id, right.type, right.id,
    minQtyLeft, minQtyRight, discountType, discountValue, maxDiscount,
    priority, startsAt, endsAt, active, now];
  if (id) {
    const existing = await env.DB.prepare(
      'SELECT id FROM bundle_rules WHERE id=?').bind(id).first();
    if (!existing) throw httpError(404, 'Không tìm thấy combo.');
    await env.DB.prepare(
      `UPDATE bundle_rules SET name=?,left_type=?,left_id=?,right_type=?,
         right_id=?,min_qty_left=?,min_qty_right=?,discount_type=?,
         discount_value=?,max_discount=?,priority=?,starts_at=?,ends_at=?,
         active=?,updated_at=? WHERE id=?`)
      .bind(...values, id).run();
    await audit(env, user.email, 'bundle.update', id,
      left.type + ':' + left.id + ' + ' + right.type + ':' + right.id +
      ' ' + discountType + ' ' + discountValue);
    return { id };
  }
  const newId = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO bundle_rules(id,name,left_type,left_id,right_type,right_id,
       min_qty_left,min_qty_right,discount_type,discount_value,max_discount,
       priority,starts_at,ends_at,active,created_by,created_at,updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(newId, ...values.slice(0, 14), user.email, now, now).run();
  await audit(env, user.email, 'bundle.create', newId,
    left.type + ':' + left.id + ' + ' + right.type + ':' + right.id +
    ' ' + discountType + ' ' + discountValue);
  return { id: newId };
}
async function adminDeleteBundleRule(env, request, id) {
  const user = await currentUser(env, request, 'promotion.write');
  const res = await env.DB.prepare(
    'DELETE FROM bundle_rules WHERE id=?').bind(id).run();
  if (!res.meta || res.meta.changes !== 1) {
    throw httpError(404, 'Không tìm thấy combo.');
  }
  await audit(env, user.email, 'bundle.delete', id, '');
  return { ok: true, id };
}

/* ----- Giới thiệu bạn -----
   Mã duy nhất mỗi tài khoản (sinh lúc đăng ký, backfill migration9,
   sinh lười qua /me + trang tài khoản). Đăng ký kèm mã hợp lệ ghi
   quan hệ pending; thưởng điểm đúng một lần khi đơn tài khoản đầu
   tiên của người được giới thiệu delivered: người giới thiệu
   referralRewardPoints (mặc định 50), người được giới thiệu
   referralRefereePoints (mặc định 20), qua loyalty_ledger type
   referral_reward/referral_bonus. Hoàn tiền/hủy sau delivered thu
   hồi cả hai phần (clawback, số dư có thể âm như điểm tích).
   Chống tự giới thiệu (mã của chính email đăng ký), vòng lặp
   A->B->A và chuỗi vòng (đi ngược chuỗi người giới thiệu tối đa
   20 mắt xích, gặp chính email đăng ký hoặc vòng thì 400). */
async function referralConfig(env) {
  const reward = Number(await setting(env, 'referralRewardPoints', '50'));
  const referee = Number(await setting(env, 'referralRefereePoints', '20'));
  const minOrder = Number(await setting(env, 'referralMinOrderVnd', '0'));
  return {
    rewardPoints: Number.isInteger(reward) && reward >= 0 ? reward : 50,
    refereePoints: Number.isInteger(referee) && referee >= 0 ? referee : 20,
    minOrderVnd: Number.isInteger(minOrder) && minOrder >= 0 ? minOrder : 0,
  };
}
function normalizeReferralCode(code) {
  return String(code || '').trim().toUpperCase().replace(/[\s-]/g, '');
}
async function freshReferralCode(env) {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = 'MK';
    while (code.length < 10) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      for (const b of bytes) {
        if (b < 248 && code.length < 10) code += alphabet[b % alphabet.length];
      }
    }
    const existing = await env.DB.prepare(
      'SELECT email FROM users WHERE referral_code=?').bind(code).first();
    if (!existing) return code;
  }
  throw httpError(409, 'Không sinh được mã giới thiệu duy nhất, thử lại sau.');
}
async function ensureReferralCode(env, user) {
  if (user.referral_code) return user.referral_code;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = await freshReferralCode(env);
    const res = await env.DB.prepare(
      `UPDATE users SET referral_code=?
       WHERE email=? AND (referral_code IS NULL OR referral_code='')`)
      .bind(code, user.email).run();
    if (res.meta && res.meta.changes === 1) return code;
    const fresh = await env.DB.prepare(
      'SELECT referral_code FROM users WHERE email=?')
      .bind(user.email).first();
    if (fresh && fresh.referral_code) return fresh.referral_code;
  }
  return '';
}
async function resolveReferrer(env, rawCode, newEmail) {
  const code = normalizeReferralCode(rawCode);
  if (!/^MK[A-Z0-9]{6,16}$/.test(code)) {
    throw httpError(400, 'Mã giới thiệu không hợp lệ.');
  }
  let referrer;
  try {
    referrer = await env.DB.prepare(
      'SELECT email,referral_code,status FROM users WHERE referral_code=?')
      .bind(code).first();
  } catch (e) {
    if (isMissingStage9Error(e)) {
      throw httpError(501,
        'Chưa áp migration9.sql lên D1 (thiếu mã giới thiệu).');
    }
    throw e;
  }
  if (!referrer || referrer.status === 'blocked') {
    throw httpError(400, 'Mã giới thiệu không tồn tại.');
  }
  if (referrer.email === newEmail) {
    throw httpError(400, 'Không thể tự giới thiệu chính mình.');
  }
  /* Chống vòng lặp/chuỗi lạm dụng: đi ngược chuỗi "ai giới thiệu
     người giới thiệu này"; gặp chính email sắp đăng ký (A->B->A)
     hoặc vòng dữ liệu thì chặn. Tài khoản mới chưa có quan hệ nên
     vòng chỉ có thể hình thành qua dữ liệu cũ/bất thường — vẫn
     cưỡng chế tại đây là cổng duy nhất ghi quan hệ. */
  const visited = new Set([newEmail]);
  let cursor = referrer.email;
  for (let depth = 0; depth < 20; depth++) {
    if (visited.has(cursor)) {
      throw httpError(400,
        'Mã giới thiệu tạo vòng lặp giới thiệu, không dùng được.');
    }
    visited.add(cursor);
    const up = await env.DB.prepare(
      'SELECT referrer_email FROM referrals WHERE referee_email=?')
      .bind(cursor).first();
    if (!up) break;
    cursor = up.referrer_email;
    if (depth === 19) {
      throw httpError(400, 'Chuỗi giới thiệu quá dài, không dùng được mã này.');
    }
  }
  return referrer;
}
function maskEmail(email) {
  const at = String(email || '').indexOf('@');
  if (at < 1) return '***';
  return String(email)[0] + '***' + String(email).slice(at);
}
async function myReferral(env, request) {
  const user = await currentUser(env, request, null);
  const code = await ensureReferralCode(env, user);
  if (!code) {
    throw httpError(501,
      'Chưa áp migration9.sql lên D1 (thiếu mã giới thiệu).');
  }
  const rows = await env.DB.prepare(
    `SELECT status,first_order_code,reward_points,referee_points,
       created_at,rewarded_at,clawed_at
     FROM referrals WHERE referrer_email=?
     ORDER BY created_at DESC, id DESC LIMIT 100`).bind(user.email).all();
  const earned = await env.DB.prepare(
    `SELECT COALESCE(SUM(points),0) AS total FROM loyalty_ledger
     WHERE user_id=? AND type IN ('referral_reward','referral_clawback')`)
    .bind(user.email).first().catch(() => ({ total: 0 }));
  const mine = await env.DB.prepare(
    `SELECT status,created_at,rewarded_at,referee_points
     FROM referrals WHERE referee_email=?`).bind(user.email).first();
  return { code,
    linkPath: '/login.html?mode=register&ref=' + encodeURIComponent(code),
    config: await referralConfig(env),
    referredCount: rows.results.length,
    rewardedCount: rows.results.filter((r) => r.status === 'rewarded').length,
    pointsEarned: Number(earned.total || 0),
    /* Không lộ email/tên người được giới thiệu, chỉ trạng thái +
       thời gian + điểm của từng lượt. */
    referrals: rows.results.map((r) => ({ status: r.status,
      createdAt: r.created_at || '', rewardedAt: r.rewarded_at || null,
      rewardPoints: Number(r.reward_points || 0) })),
    referredByStatus: mine ? mine.status : '',
  };
}
async function adminListReferrals(env, request) {
  await currentUser(env, request, 'user.read');
  const rows = await env.DB.prepare(
    `SELECT r.*, u.referral_code AS referrer_code
     FROM referrals r LEFT JOIN users u ON u.email=r.referrer_email
     ORDER BY r.created_at DESC, r.id DESC LIMIT 200`).all();
  return { config: await referralConfig(env),
    items: rows.results.map((r) => ({
      id: r.id, code: r.code || r.referrer_code || '',
      referrerEmail: r.referrer_email,
      /* Email người được giới thiệu che cả ở quản trị: đối soát
         lạm dụng qua mã/trạng thái/đơn, không cần email trần. */
      refereeEmailMasked: maskEmail(r.referee_email),
      status: r.status, firstOrderCode: r.first_order_code || '',
      rewardPoints: Number(r.reward_points || 0),
      refereePoints: Number(r.referee_points || 0),
      createdAt: r.created_at || '',
      rewardedAt: r.rewarded_at || null,
      clawedAt: r.clawed_at || null,
    })) };
}
/* Thưởng giới thiệu đúng một lần: claim referrals pending ->
   rewarded/ineligible và ghi ledger trong cùng batch (marker
   rewarded_at duy nhất), lỗi giữa chừng thì trả claim về pending
   để đường lặp (delivered lặp/cron) thưởng tiếp, không cộng
   trùng nhờ unique (order_code,type) của loyalty_ledger. */
async function rewardReferralOnce(env, order, actor, at) {
  const refereeEmail = order.loyalty_user_id || '';
  if (!refereeEmail) return false;
  const referral = await env.DB.prepare(
    'SELECT * FROM referrals WHERE referee_email=?')
    .bind(refereeEmail).first();
  if (!referral || referral.status !== 'pending') return false;
  /* Đơn đầu tiên = đơn tài khoản delivered sớm nhất của người
     được giới thiệu (đơn khách vãng lai không quy thuộc được,
     như tích điểm). Chưa có đơn delivered nào thì chưa thưởng. */
  const first = await env.DB.prepare(
    `SELECT * FROM orders
     WHERE loyalty_user_id=? AND order_status='delivered'
     ORDER BY created_at, code LIMIT 1`).bind(refereeEmail).first();
  if (!first) return false;
  const cfg = await referralConfig(env);
  const goodsPaid = Math.max(0, Number(first.subtotal || 0) -
    Number(first.bundle_discount || 0) - Number(first.discount || 0) -
    Number(first.loyalty_discount || 0) - Number(first.gift_amount || 0));
  const eligible = first.payment_status !== 'refunded' &&
    goodsPaid >= cfg.minOrderVnd &&
    (cfg.rewardPoints > 0 || cfg.refereePoints > 0);
  const ts = at || nowIso();
  const marker = ts + '#' + crypto.randomUUID();
  if (!eligible) {
    const res = await env.DB.prepare(
      `UPDATE referrals SET status='ineligible',first_order_code=?,
         rewarded_at=? WHERE id=? AND status='pending'`)
      .bind(first.code, marker, referral.id).run();
    if (res.meta && res.meta.changes === 1) {
      await audit(env, actor, 'referral.ineligible', first.code,
        'goodsPaid=' + goodsPaid + ' min=' + cfg.minOrderVnd, ts);
      return true;
    }
    return false;
  }
  const claimStmt = env.DB.prepare(
    `UPDATE referrals SET status='rewarded',first_order_code=?,
       reward_points=?,referee_points=?,rewarded_at=?
     WHERE id=? AND status='pending'`)
    .bind(first.code, cfg.rewardPoints, cfg.refereePoints, marker,
      referral.id);
  const ledgerStmt = (userId, type, points, note) => env.DB.prepare(
    `INSERT OR IGNORE INTO loyalty_ledger
       (user_id,order_code,type,points,note,created_by,created_at)
     SELECT ?,?,?,?,?,?,?
     WHERE EXISTS(SELECT 1 FROM referrals
       WHERE id=? AND status='rewarded' AND rewarded_at=?)`)
    .bind(userId, first.code, type, points, note, actor,
      ts, referral.id, marker);
  const stmts = [claimStmt];
  if (cfg.rewardPoints > 0) {
    stmts.push(ledgerStmt(referral.referrer_email, 'referral_reward',
      cfg.rewardPoints, 'Thưởng giới thiệu bạn, đơn ' + first.code));
  }
  if (cfg.refereePoints > 0) {
    stmts.push(ledgerStmt(refereeEmail, 'referral_bonus',
      cfg.refereePoints, 'Điểm chào mừng giới thiệu, đơn ' + first.code));
  }
  let results;
  try {
    results = await runBatch(env, stmts);
  } catch (e) {
    await bestEffortRetry(() => env.DB.prepare(
      `UPDATE referrals SET status='pending',first_order_code='',
         reward_points=0,referee_points=0,rewarded_at=NULL
       WHERE id=? AND status='rewarded' AND rewarded_at=?`)
      .bind(referral.id, marker).run());
    throw e;
  }
  const claimChanges = results[0] && results[0].meta
    ? Number(results[0].meta.changes) : 0;
  if (claimChanges !== 1) return false;
  await audit(env, actor, 'referral.reward', first.code,
    'referrer=' + referral.referrer_email +
    ' reward=' + cfg.rewardPoints + ' bonus=' + cfg.refereePoints, ts);
  return true;
}
async function rewardReferralForOrder(env, order, actor, at) {
  const r = await attemptStage8(
    () => rewardReferralOnce(env, order, actor, at));
  if (r.error) {
    await audit(env, actor, 'referral.reward_pending', order.code,
      String(r.error.message || r.error).slice(0, 200), at);
    return false;
  }
  return !!r.value;
}
/* Thu hồi điểm giới thiệu khi đơn đầu tiên đã thưởng bị hoàn
   tiền/hủy: claim rewarded -> clawed_back + ledger âm trong cùng
   batch, đúng một lần. Đơn đầu tiên delivered đã hoàn tiền mà
   chưa kịp thưởng thì chốt ineligible thay vì thưởng rồi thu. */
async function clawbackReferralOnce(env, order, actor, at) {
  const referral = await env.DB.prepare(
    'SELECT * FROM referrals WHERE first_order_code=?')
    .bind(order.code).first();
  if (referral && referral.status === 'rewarded') {
    const ts = at || nowIso();
    const marker = ts + '#' + crypto.randomUUID();
    const claimStmt = env.DB.prepare(
      `UPDATE referrals SET status='clawed_back',clawed_at=?
       WHERE id=? AND status='rewarded'`).bind(marker, referral.id);
    const ledgerStmt = (userId, type, points, note) => env.DB.prepare(
      `INSERT OR IGNORE INTO loyalty_ledger
         (user_id,order_code,type,points,note,created_by,created_at)
       SELECT ?,?,?,?,?,?,?
       WHERE EXISTS(SELECT 1 FROM referrals
         WHERE id=? AND status='clawed_back' AND clawed_at=?)`)
      .bind(userId, order.code, type, points, note, actor,
        ts, referral.id, marker);
    const stmts = [claimStmt];
    if (Number(referral.reward_points) > 0) {
      stmts.push(ledgerStmt(referral.referrer_email,
        'referral_clawback', -Number(referral.reward_points),
        'Thu hồi thưởng giới thiệu, đơn ' + order.code));
    }
    if (Number(referral.referee_points) > 0) {
      stmts.push(ledgerStmt(referral.referee_email,
        'referral_bonus_clawback', -Number(referral.referee_points),
        'Thu hồi điểm chào mừng giới thiệu, đơn ' + order.code));
    }
    let results;
    try {
      results = await runBatch(env, stmts);
    } catch (e) {
      await bestEffortRetry(() => env.DB.prepare(
        `UPDATE referrals SET status='rewarded',clawed_at=NULL
         WHERE id=? AND status='clawed_back' AND clawed_at=?`)
        .bind(referral.id, marker).run());
      throw e;
    }
    const claimChanges = results[0] && results[0].meta
      ? Number(results[0].meta.changes) : 0;
    if (claimChanges !== 1) return false;
    await audit(env, actor, 'referral.clawback', order.code,
      'referrer=' + referral.referrer_email, ts);
    return true;
  }
  /* Chưa thưởng mà đơn này là đơn đầu tiên delivered đã hoàn
     tiền: chốt ineligible qua chính rewardReferralOnce (nó tự
     xét payment_status của đơn đầu tiên). */
  if (order.loyalty_user_id &&
      (order.payment_status === 'refunded' ||
       order.order_status === 'cancelled')) {
    return rewardReferralOnce(env, order, actor, at);
  }
  return false;
}


/* ---------- Quản trị ---------- */
async function dashboard(env, request) {
  await currentUser(env, request, 'report.read');
  const orders = await env.DB.prepare('SELECT total,order_status,created_at FROM orders').all();
  const today = nowIso().slice(0, 10);
  let revenue = 0, todayRevenue = 0;
  const byStatus = {};
  for (const o of orders.results) {
    byStatus[o.order_status] = (byStatus[o.order_status] || 0) + 1;
    if (o.order_status !== 'cancelled') {
      revenue += o.total;
      if (String(o.created_at).slice(0, 10) === today) todayRevenue += o.total;
    }
  }
  const threshold = await lowStockThreshold(env);
  const low = await env.DB.prepare(
    'SELECT id,name,stock FROM products WHERE active=1 AND stock<=? ORDER BY stock,name')
    .bind(threshold).all();
  /* Danh sách variant tồn thấp (giai đoạn 7): variant đang bán của
     sản phẩm đang bán, tồn <= ngưỡng settings.lowStockThreshold
     (mặc định 3). Sản phẩm cũ chưa có variant vẫn hiện ở lowStock
     cấp sản phẩm phía trên. */
  const lowVariants = await env.DB.prepare(
    `SELECT v.id AS variantId, v.product_id AS productId, p.name AS productName,
       v.sku, v.size, v.stock
     FROM variants v JOIN products p ON p.id = v.product_id
     WHERE v.active=1 AND p.active=1 AND v.stock<=?
     ORDER BY v.stock, p.name, v.sku LIMIT 200`).bind(threshold).all();
  return { orderCount: orders.results.length, revenue, todayRevenue, byStatus,
    lowStock: low.results, lowStockThreshold: threshold,
    lowStockVariants: lowVariants.results };
}
async function adminOrders(env, request) {
  await currentUser(env, request, 'order.read');
  const rows = await env.DB.prepare('SELECT * FROM orders ORDER BY created_at DESC').all();
  return rows.results.map(o => ({ ...publicOrder(o), customerEmail: o.customer_email }));
}
async function adminUpdateOrder(env, request, code, patch) {
  const user = await currentUser(env, request, null);
  /* Endpoint quản trị: vai không có bất kỳ quyền sửa đơn nào
     (customer) bị 403 với MỌI patch — kể cả patch rỗng/rác hay
     enum sai — trước cả tra đơn, không lộ đơn có tồn tại hay
     không và không ghi audit giả vờ thành công. Guest đã 401 ở
     currentUser. */
  if (!can(user.role, 'order.update') &&
      !can(user.role, 'order.pack') &&
      !can(user.role, 'order.paid')) {
    throw httpError(403, `Vai trò ${user.role} không cập nhật được đơn hàng.`);
  }
  const order = await env.DB.prepare('SELECT * FROM orders WHERE code=?').bind(code).first();
  if (!order) throw httpError(404, 'Không tìm thấy đơn ' + code);
  /* Validate kiểu + enum cả hai trạng thái TRƯỚC mọi ghi: patch
     nửa hợp lệ nửa sai kiểu không được ghi dở một nửa. */
  const orderStatus = optionalStringField(patch, 'orderStatus', 'Trạng thái đơn', 30);
  const paymentStatus = optionalStringField(patch, 'paymentStatus', 'Trạng thái thanh toán', 30);
  /* Patch không có trường hợp lệ nào (rỗng, chỉ trường rác như
     note/total, hoặc cả hai trạng thái rỗng/null/trắng): 400,
     không ghi audit order.update giả vờ đã sửa. Vai có quyền
     từng trường vẫn bị kiểm riêng bên dưới khi có trường thật. */
  if (!orderStatus && !paymentStatus) {
    throw httpError(400,
      'Patch đơn cần ít nhất một trường hợp lệ: orderStatus hoặc paymentStatus.');
  }
  if (orderStatus && !['new','confirmed','packing','shipping','delivered','cancelled']
      .includes(orderStatus)) {
    throw httpError(400, 'Trạng thái đơn không hợp lệ.');
  }
  if (paymentStatus && !['paid', 'unpaid'].includes(paymentStatus)) {
    throw httpError(400, 'Trạng thái thanh toán không hợp lệ: chỉ nhận paid hoặc unpaid.');
  }
  /* refunded là trạng thái thanh toán CUỐI trên toàn hệ (webhook
     paid sau refunded đã 409): admin cũng không đánh dấu paid/
     unpaid lại từ refunded, kiểm trước mọi ghi để patch kèm
     orderStatus không ghi dở một nửa. Muốn thu tiền lại phải tạo
     đơn/giao dịch mới, không hồi sinh đơn đã hoàn. */
  if (paymentStatus && order.payment_status === 'refunded') {
    throw httpError(409,
      'Đơn đã hoàn tiền (refunded là trạng thái cuối), không đánh dấu thanh toán lại được.');
  }
  /* Validate TOÀN BỘ patch trước mọi ghi/hoàn kho: quyền từng
     trường, máy trạng thái đơn, quyền + xung đột thanh toán.
     Patch gộp nửa hợp lệ nửa lỗi (warehouse packing+paid thiếu
     quyền thanh toán, cancelled+paid hủy xong mới lỗi thanh
     toán) phải lỗi nguyên tử — không trường nào ghi dở, kho
     không hoàn dở. Chỉ khi mọi kiểm tra qua mới ghi bên dưới. */
  if (orderStatus) {
    const perm = ['packing','shipping'].includes(orderStatus) ? 'order.pack' : 'order.update';
    if (!can(user.role, perm)) throw httpError(403, `Vai trò ${user.role} không đổi được trạng thái này.`);
    /* Máy trạng thái: cancelled/delivered là trạng thái cuối, tuyệt đối
       không chuyển ra (hủy rồi hồi sinh sẽ bán lại hàng đã hoàn kho). */
    const transitions = {
      new: ['confirmed', 'cancelled'],
      confirmed: ['packing', 'cancelled'],
      packing: ['shipping', 'cancelled'],
      shipping: ['delivered'],
      delivered: [],
      cancelled: [],
    };
    if (orderStatus !== order.order_status &&
        !(transitions[order.order_status] || []).includes(orderStatus)) {
      throw httpError(409, `Không chuyển được đơn từ ${order.order_status} sang ${orderStatus}.`);
    }
  }
  if (paymentStatus) {
    if (!can(user.role, 'order.paid') && !can(user.role, 'order.update')) {
      throw httpError(403, `Vai trò ${user.role} không cập nhật được thanh toán.`);
    }
    /* Đơn đã hủy — hoặc chính patch này hủy đơn — thì không cập
       nhật thanh toán kèm theo được; xét trạng thái đích của cả
       patch chứ không chờ ghi hủy xong mới phát hiện. */
    if (order.order_status === 'cancelled' ||
        orderStatus === 'cancelled') {
      throw httpError(409, 'Đơn đã hủy, không cập nhật thanh toán được.');
    }
  }
  /* No-op: trường gửi lên trùng trạng thái hiện tại thì không
     ghi gì cho trường đó — không audit thừa, không ghi đè
     paid_at/updated_at/updated_by, không tạo mốc timeline giả
     (payment.unpaid trên đơn mới chưa từng thanh toán). Kiểm
     quyền/máy trạng thái/refunded/hủy+thanh toán ở trên vẫn áp
     cho cả patch no-op (accountant confirmed(same)+paid vẫn
     403, thanh toán trên đơn đã hủy vẫn 409). Patch một trường
     no-op một trường đổi chỉ ghi + audit phần đổi. Riêng hủy/
     delivered lặp vẫn chạy đường bù idempotent (hoàn phần phụ
     còn pending / tích điểm-thưởng còn thiếu) vì đó là việc
     thật còn nợ, không phải ghi trạng thái; phần bù không còn
     gì để làm thì không ghi gì. */
  const orderChanged = !!orderStatus &&
    orderStatus !== order.order_status;
  const payChanged = !!paymentStatus &&
    paymentStatus !== order.payment_status;
  /* Một mốc thời gian duy nhất cho toàn bộ patch (như webhook
     thanh toán): orders.updated_at/paid_at, payments.paid_at/
     created_at và audit của cùng giao dịch đều dùng chung `at`,
     không gọi nowIso() riêng từng UPDATE kẻo orders.paid_at
     lệch payments.paid_at 1-2ms. Patch no-op không ghi gì nên
     `at` không để lại dấu vết. */
  const at = nowIso();
  /* Race hai patch đồng thời cùng đích: chỉ lượt thắng ghi
     trạng thái + audit order.update; lượt thua không ghi đè
     updated_at, không audit trùng, phần bù idempotent (extras
     hủy / earn+referral delivered) dùng mốc orders.updated_at
     của lượt thắng để họ timestamp không tách mốc. Lượt lặp
     tuần tự (đã ở đích từ trước khi đọc) vẫn mốc heal mới `at`. */
  let orderTransitionWon = false;
  let compensationAt = at;
  if (orderStatus) {
    if (orderStatus === 'cancelled') {
      if (orderChanged) {
        const cancelAt =
          await cancelOrderOnce(env, order, user.email, at);
        orderTransitionWon = !!cancelAt;
        if (orderTransitionWon) compensationAt = cancelAt;
        if (!orderTransitionWon) {
          const fresh = await env.DB.prepare(
            'SELECT * FROM orders WHERE code=?').bind(code).first();
          if (!fresh || fresh.order_status !== 'cancelled') {
            throw httpError(409,
              'Đơn đã thay đổi trạng thái, không hủy được nữa.');
          }
          compensationAt = fresh.updated_at || at;
          /* Thua race hủy: hòa giải payments legacy còn lệch
             như lượt thắng (idempotent) cùng mốc thắng, rồi
             mới hoàn extras pending. */
          await reconcileCancelledPayments(env, fresh,
            user.email, compensationAt);
          await refundOrderExtras(env, fresh, user.email,
            compensationAt);
        }
      } else {
        /* Hủy lặp đơn đã hủy: không hoàn kho lại, nhưng hòa
           giải payments legacy còn lệch như hủy lần đầu và thử
           hoàn tiếp phần phụ còn pending (thẻ/điểm lỗi thoáng
           qua ở lần hủy đầu) — idempotent, không hoàn trùng,
           không audit order.cancel trùng. Lượt thua race hủy
           đồng thời (đọc thấy đã hủy khi lượt thắng còn đang
           hoàn extras) dùng mốc thắng orders.updated_at cho cả
           hòa giải lẫn extras, không mốc heal riêng tách họ;
           heal tuần tự đơn hủy từ lâu/đã pending vẫn mốc mới. */
        const healAt = await extrasFamilyAt(env, order, at);
        await reconcileCancelledPayments(env, order, user.email,
          healAt, { onlyIfMismatch: true });
        await refundOrderExtras(env, order, user.email, healAt);
      }
    } else if (orderChanged) {
      const transRes = await env.DB.prepare(
        `UPDATE orders SET order_status=?,updated_at=?,updated_by=?
         WHERE code=? AND order_status=?`)
        .bind(orderStatus, at, user.email, code,
          order.order_status).run();
      orderTransitionWon = !!(transRes.meta &&
        transRes.meta.changes === 1);
      if (!orderTransitionWon) {
        const fresh = await env.DB.prepare(
          'SELECT * FROM orders WHERE code=?').bind(code).first();
        if (!fresh || fresh.order_status !== orderStatus) {
          throw httpError(409,
            'Đơn đã thay đổi trạng thái, hãy tải lại đơn.');
        }
        compensationAt = fresh.updated_at || at;
      }
    }
    if (orderStatus === 'delivered') {
      /* Tích điểm đúng một lần (unique ledger); gọi lặp trạng
         thái delivered không cộng trùng, đồng thời là đường bù
         nếu lần chuyển đầu tiên lỗi tích điểm/chưa migration8.
         Ledger earn/referral + audit dùng compensationAt: lần
         chuyển đầu là `at` (= orders.updated_at), thua race
         delivered đồng thời là mốc lượt thắng, lặp heal tuần
         tự là mốc heal mới. */
      const fresh = await env.DB.prepare('SELECT * FROM orders WHERE code=?')
        .bind(code).first();
      if (fresh && fresh.order_status === 'delivered') {
        await earnLoyaltyForOrder(env, fresh, user.email,
          compensationAt);
        /* Thưởng giới thiệu khi đơn đầu tiên của người được giới
           thiệu delivered (đúng một lần; gọi lặp delivered là
           đường bù nếu lần đầu lỗi, như tích điểm). */
        await rewardReferralForOrder(env, fresh, user.email,
          compensationAt);
      }
    }
  }
  if (payChanged) {
    /* Quyền + xung đột hủy đã validate trước mọi ghi ở trên;
       đọc lại chỉ để chặn đua hủy đơn từ request khác chen giữa
       validate và ghi thanh toán. */
    const fresh = await env.DB.prepare('SELECT order_status FROM orders WHERE code=?').bind(code).first();
    if (fresh && fresh.order_status === 'cancelled') {
      throw httpError(409, 'Đơn đã hủy, không cập nhật thanh toán được.');
    }
    const paid = paymentStatus === 'paid';
    /* Ghi thanh toán có điều kiện trạng thái gốc + chưa hủy:
       race hủy/paid đồng thời không để đơn cancelled+paid treo,
       race hai patch paid đồng thời chỉ lượt thắng ghi + audit,
       lượt thua thấy đích đã đạt thì bỏ qua (không audit trùng,
       không ghi đè paid_at/updated_at của lượt thắng). */
    const orderPayRes = await env.DB.prepare(
      `UPDATE orders SET payment_status=?,updated_at=?,updated_by=?
       WHERE code=? AND payment_status=? AND order_status<>'cancelled'`)
      .bind(paid ? 'paid' : 'unpaid', at, user.email, code,
        order.payment_status).run();
    if (!orderPayRes.meta || orderPayRes.meta.changes !== 1) {
      const freshPay = await env.DB.prepare(
        'SELECT order_status,payment_status FROM orders WHERE code=?')
        .bind(code).first();
      if (freshPay && freshPay.order_status !== 'cancelled' &&
          freshPay.payment_status === paymentStatus) {
        /* Đích đã đạt bởi lượt thắng đồng thời: không ghi thêm. */
        if (orderTransitionWon) {
          await audit(env, user.email, 'order.update', code,
            JSON.stringify({ orderStatus }), compensationAt);
        }
        return { ok: true };
      }
      throw httpError(409, freshPay &&
        freshPay.order_status === 'cancelled'
        ? 'Đơn đã hủy, không cập nhật thanh toán được.'
        : 'Trạng thái thanh toán đã thay đổi, hãy tải lại đơn.');
    }
    /* orders.paid_at (migration5) đồng bộ best-effort: chưa áp
       migration5 thì bỏ qua, luồng đánh dấu tay cũ không vỡ.
       Cùng mốc `at` với payments.paid_at bên dưới. */
    await env.DB.prepare('UPDATE orders SET paid_at=? WHERE code=?')
      .bind(paid ? at : null, code).run().catch(() => {});
    const payRes = await env.DB.prepare(
      `UPDATE payments SET status=?,paid_at=?
       WHERE order_code=? AND status<>'refunded'`)
      .bind(paid ? 'paid' : 'unpaid', paid ? at : null, code).run();
    const existingPay = (!payRes.meta || payRes.meta.changes === 0)
      ? await env.DB.prepare(
          'SELECT order_code FROM payments WHERE order_code=? LIMIT 1')
          .bind(code).first() : null;
    if ((!payRes.meta || payRes.meta.changes === 0) && !existingPay) {
      await env.DB.prepare(`INSERT INTO payments(order_code,provider,amount,status,created_at,paid_at)
        VALUES(?,?,?,?,?,?)`)
        .bind(code, order.payment_method || 'cod', order.total, paid ? 'paid' : 'unpaid',
          at, paid ? at : null).run();
    }
    await audit(env, user.email, paid ? 'payment.paid' : 'payment.unpaid', code, order.total + ' VND', at);
  }
  /* Audit order.update chỉ khi trạng thái đơn đổi thật, detail
     chỉ chứa trường đổi thật (không ghi trường no-op/trường rác
     của patch gốc): patch chỉ đổi thanh toán đã có audit
     payment.* riêng, patch no-op cả hai không audit nào. */
  if (orderTransitionWon) {
    const changed = { orderStatus };
    if (payChanged) changed.paymentStatus = paymentStatus;
    await audit(env, user.email, 'order.update', code,
      JSON.stringify(changed), compensationAt);
  }
  return { ok: true };
}
/* Lưu sản phẩm kèm variants. Payload variants (nếu gửi) là danh sách
   đầy đủ: dòng có id thuộc sản phẩm thì sửa, dòng không id thì thêm,
   variant cũ không còn trong danh sách thì xóa. SKU phải duy nhất
   toàn shop không phân biệt hoa/thường (COLLATE NOCASE). Không gửi variants (client cũ): giữ variant hiện có;
   sản phẩm 0-1 variant thì đồng bộ variant mặc định theo giá/tồn
   của form. Sau cùng sync products.price/sale_price/stock/sizes. */
/* Slug duy nhất toàn shop: trùng thì tự thêm hậu tố -2, -3...
   (không tính chính sản phẩm đang sửa). Race hai request cùng slug:
   unique index chặn request thua, wrapper dưới thử lại với slug mới. */
async function uniqueProductSlug(env, base, excludeId) {
  const rows = await env.DB.prepare(
    'SELECT slug FROM products WHERE slug=? OR slug LIKE ?')
    .bind(base, base + '-%').all();
  const taken = new Set(rows.results.map(r => r.slug));
  if (excludeId) {
    const own = await env.DB.prepare('SELECT slug FROM products WHERE id=?')
      .bind(excludeId).first();
    if (own) taken.delete(own.slug);
  }
  let slug = base, n = 2;
  while (taken.has(slug)) slug = base + '-' + (n++);
  return slug;
}
async function adminSaveProduct(env, request, p) {
  for (let attempt = 0; ; attempt++) {
    try { return await adminSaveProductOnce(env, request, p); }
    catch (e) {
      if (e && e.code === 'slug_conflict' && attempt < 3) continue;
      if (e && e.code === 'slug_conflict') {
        throw httpError(409, 'Slug sản phẩm vừa bị trùng với request khác, vui lòng thử lại.');
      }
      throw e;
    }
  }
}
async function adminSaveProductOnce(env, request, p) {
  const user = await currentUser(env, request, 'product.write');
  const slugText = textField(p, 'slug', 'Slug sản phẩm', 200);
  const data = {
    sku: textField(p, 'sku', 'SKU sản phẩm', 60),
    name: textField(p, 'name', 'Tên sản phẩm', 200),
    category: textField(p, 'category', 'Danh mục sản phẩm', 60),
    brand: textField(p, 'brand', 'Thương hiệu', 80),
    price: numberField(p, 'price', 'Giá sản phẩm'),
    salePrice: numberField(p, 'salePrice', 'Giá khuyến mãi'),
    stock: numberField(p, 'stock', 'Tồn kho sản phẩm'),
    sizes: textField(p, 'sizes', 'Danh sách size', 200),
    imageUrl: textField(p, 'imageUrl', 'URL ảnh sản phẩm', 500),
    description: textField(p, 'description', 'Mô tả sản phẩm', 2000),
    badge: textField(p, 'badge', 'Nhãn sản phẩm', 40),
    active: booleanField(p, 'active', 'Trạng thái sản phẩm') === false ? 0 : 1,
    slug: '',
  };
  data.slug = slugify(slugText || data.name);
  if (!Number.isInteger(data.stock)) {
    throw httpError(400, 'Tồn kho sản phẩm phải là số nguyên.');
  }
  /* URL ảnh http:// bị từ chối khi lưu (CSP img-src không có
     http: nên trình duyệt sẽ chặn): không ghi URL đó xuống DB,
     sản phẩm vẫn lưu với image_url rỗng và response kèm
     imageUrlWarning để quản trị biết mà thay bằng https://.
     URL xấu khác (scheme lạ/protocol-relative...) vẫn 400. */
  let imageUrlWarning = '';
  if (/^http:\/\//i.test(data.imageUrl)) {
    data.imageUrl = '';
    imageUrlWarning = 'URL ảnh http:// đã bị từ chối khi lưu vì bị CSP chặn; hãy dùng https://.';
  }
  if (data.imageUrl && safeImageUrl(data.imageUrl) !== data.imageUrl) {
    throw httpError(400, 'URL ảnh không hợp lệ: chỉ nhận https:// hoặc đường dẫn nội bộ an toàn (http:// bị CSP chặn).');
  }
  if (p.variants !== undefined && p.variants !== null && !Array.isArray(p.variants)) {
    throw httpError(400, 'Danh sách variant phải là một mảng.');
  }
  const hasVariants = Array.isArray(p.variants) && p.variants.length > 0;
  let variants = [];
  if (hasVariants) {
    const seenSku = new Set();
    for (const v of p.variants) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) {
        throw httpError(400, 'Dòng variant không hợp lệ.');
      }
      const item = {
        id: optionalStringField(v, 'id', 'Mã variant', 80),
        sku: textField(v, 'sku', 'SKU variant', 60),
        size: optionalStringField(v, 'size', 'Size variant', 40),
        price: Math.max(0, numberField(v, 'price', 'Giá variant')),
        compareAt: Math.max(0, numberField(v, 'compareAt', 'Giá gạch variant')),
        stock: Math.max(0, numberField(v, 'stock', 'Tồn kho variant')),
        weight: Math.max(0, numberField(v, 'weight', 'Cân nặng variant')),
        active: booleanField(v, 'active', 'Trạng thái variant') === false ? 0 : 1,
      };
      if (!Number.isInteger(item.stock)) {
        throw httpError(400, 'Tồn kho variant phải là số nguyên.');
      }
      if (!item.sku) throw httpError(400, 'Mỗi variant cần SKU.');
      if (item.price <= 0) throw httpError(400, 'Variant ' + item.sku + ' cần giá > 0.');
      /* Trùng SKU trong form không phân biệt hoa/thường (giai
         đoạn 6): ABC-1 và abc-1 trong cùng form là trùng, 409. */
      const skuKey = item.sku.toLowerCase();
      if (seenSku.has(skuKey)) {
        throw httpError(409, 'SKU variant bị trùng trong form (không phân biệt hoa/thường): ' + item.sku);
      }
      seenSku.add(skuKey);
      variants.push(item);
    }
    if (!data.price) data.price = Math.max(...variants.map(v => Math.max(v.price, v.compareAt)));
  }
  if (!data.name || data.price <= 0) throw httpError(400, 'Sản phẩm cần tên và giá > 0.');
  let productId = optionalStringField(p, 'id', 'Mã sản phẩm', 80);
  const isCreate = !productId;
  let before = null;
  if (productId) {
    before = await env.DB.prepare('SELECT * FROM products WHERE id=?')
      .bind(productId).first();
    if (!before) throw httpError(404, 'Không tìm thấy sản phẩm.');
  }
  data.slug = await uniqueProductSlug(env, data.slug, productId || null);
  if (data.sku) {
    /* SKU cấp sản phẩm (products.sku) cũng phải duy nhất toàn shop
       không phân biệt hoa/thường, kiểm TRƯỚC mọi ghi: trùng
       variants.sku hay products.sku của sản phẩm KHÁC là 409 (kể cả
       khi payload kèm variant khác, hay không variant — trước đây
       đường không variant lọt qua rồi ensureDefaultVariant đổi âm
       thầm thành sku-<id>, import update theo SKU trúng sai sản
       phẩm). Loại trừ chính sản phẩm này nên giữ/đổi hoa-thường
       SKU của mình và trùng SKU variant của chính mình đều được.
       SKU rỗng không kiểm (nhiều sản phẩm cùng rỗng). Precheck
       này chỉ cho 409 thân thiện; race hai request cùng qua
       precheck do tầng DB chốt: unique index một phần
       idx_products_sku_nocase + trigger guard chéo
       trg_products_sku_cross_* / trg_variants_sku_cross_*
       (migration6/schema), lỗi map 409 SKU ở các catch dưới. */
    const clashVariant = await env.DB.prepare(
      'SELECT id,product_id,sku FROM variants WHERE sku=? COLLATE NOCASE AND product_id<>?')
      .bind(data.sku, productId || '').first();
    if (clashVariant) {
      throw httpError(409, 'SKU sản phẩm đã tồn tại (không phân biệt hoa/thường): ' +
        data.sku + (clashVariant.sku !== data.sku
          ? ' (đang dùng: ' + clashVariant.sku + ')' : ''));
    }
    const clashProduct = await env.DB.prepare(
      'SELECT id,sku FROM products WHERE sku=? COLLATE NOCASE AND id<>?')
      .bind(data.sku, productId || '').first();
    if (clashProduct) {
      throw httpError(409, 'SKU sản phẩm đã tồn tại (không phân biệt hoa/thường): ' +
        data.sku + (clashProduct.sku !== data.sku
          ? ' (đang dùng: ' + clashProduct.sku + ')' : ''));
    }
  }
  if (hasVariants) {
    /* Kiểm trùng SKU TRƯỚC khi ghi products: 409 không để lại sản
       phẩm mồ côi khi tạo mới, không lưu field mới khi sửa. Sản phẩm
       mới chưa có id nên mọi SKU đã tồn tại đều là trùng. Dòng variant
       không kèm id luôn là INSERT mới, nên SKU trùng bất kỳ variant
       nào đang tồn tại — kể cả của chính sản phẩm này (admin xóa dòng
       cũ rồi thêm dòng mới gõ lại cùng SKU) — đều phải 409 tại đây,
       không để INSERT chạm UNIQUE thành 500 sau khi đã ghi products. */
    for (const v of variants) {
      /* Kiểm trùng không phân biệt hoa/thường (COLLATE NOCASE,
         khớp unique index idx_variants_sku_nocase ở migration6):
         sửa variant giữ nguyên SKU của chính nó (kể cả đổi hoa/
         thường) thì được, va vào variant khác là 409 rõ ràng. */
      const clash = await env.DB.prepare(
        'SELECT id,product_id,sku FROM variants WHERE sku=? COLLATE NOCASE')
        .bind(v.sku).first();
      const clashNote = clash && clash.sku !== v.sku
        ? ' (đang dùng: ' + clash.sku + ')' : '';
      if (clash && !v.id) {
        throw httpError(409, 'SKU đã tồn tại (không phân biệt hoa/thường): ' + v.sku + clashNote);
      }
      if (clash && clash.product_id !== productId) {
        throw httpError(409, 'SKU đã dùng cho sản phẩm khác (không phân biệt hoa/thường): ' + v.sku + clashNote);
      }
      if (clash && clash.id !== v.id) {
        throw httpError(409, 'SKU đã dùng cho variant khác (không phân biệt hoa/thường): ' + v.sku + clashNote);
      }
      /* Đối xứng với kiểm products.sku ở trên: SKU variant không
         được trùng products.sku của sản phẩm khác (loại trừ chính
         sản phẩm này), tránh import theo SKU mơ hồ hai sản phẩm. */
      const clashProductSku = await env.DB.prepare(
        'SELECT id,sku FROM products WHERE sku=? COLLATE NOCASE AND id<>?')
        .bind(v.sku, productId || '').first();
      if (clashProductSku) {
        throw httpError(409, 'SKU variant đã trùng SKU sản phẩm khác (không phân biệt hoa/thường): ' +
          v.sku + (clashProductSku.sku !== v.sku
            ? ' (đang dùng: ' + clashProductSku.sku + ')' : ''));
      }
    }
  }
  if (isCreate) productId = crypto.randomUUID();
  const productStmt = () => isCreate
    ? env.DB.prepare(`INSERT INTO products(id,sku,name,slug,category,brand,price,sale_price,stock,sizes,
        image_url,description,badge,active,created_at,updated_at,updated_by)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(productId, data.sku, data.name, data.slug, data.category, data.brand, data.price, data.salePrice, data.stock,
        data.sizes, data.imageUrl, data.description, data.badge, data.active, nowIso(), nowIso(), user.email)
    : env.DB.prepare(`UPDATE products SET sku=?,name=?,slug=?,category=?,brand=?,price=?,sale_price=?,
      stock=?,sizes=?,image_url=?,description=?,badge=?,active=?,updated_at=?,updated_by=? WHERE id=?`)
      .bind(data.sku, data.name, data.slug, data.category, data.brand, data.price, data.salePrice, data.stock,
        data.sizes, data.imageUrl, data.description, data.badge, data.active, nowIso(), user.email, productId);
  const auditProduct = () => isCreate
    ? audit(env, user.email, 'product.create', productId, `${data.name} giá ${data.price} tồn ${data.stock}`)
    : audit(env, user.email, 'product.update', productId,
      `${data.name} giá ${before.price}->${data.price} sale ${before.sale_price}->${data.salePrice} tồn ${before.stock}->${data.stock}`);
  if (hasVariants) {
    /* Ghi products + variants nguyên tử. Dựng toàn bộ statement trước:
       D1 thật chạy env.DB.batch() (một transaction, lỗi là rollback
       hết); môi trường không có batch thì chạy tuần tự và bù trừ khi
       lỗi. Race hai request cùng SKU qua được precheck: request thua
       chạm UNIQUE ở INSERT variant -> 409, không để lại sản phẩm mồ
       côi bán được (tạo mới) hay field ghi dở (sửa). */
    const existingRows = isCreate ? [] : (await env.DB.prepare(
      'SELECT * FROM variants WHERE product_id=?').bind(productId).all()).results;
    const existingById = new Map(existingRows.map(r => [r.id, r]));
    const stmts = [productStmt()];
    const keepIds = [], insertedIds = [], updatedIds = [];
    for (const v of variants) {
      if (v.id && existingById.has(v.id)) {
        stmts.push(env.DB.prepare(`UPDATE variants SET sku=?,size=?,price=?,compare_at=?,stock=?,
          weight=?,active=?,updated_at=? WHERE id=?`)
          .bind(v.sku, v.size, v.price, v.compareAt, v.stock, v.weight, v.active, nowIso(), v.id));
        keepIds.push(v.id); updatedIds.push(v.id);
      } else {
        const id = crypto.randomUUID();
        stmts.push(env.DB.prepare(`INSERT INTO variants
          (id,product_id,sku,size,price,compare_at,stock,reserved,weight,active,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,0,?,?,?,?)`)
          .bind(id, productId, v.sku, v.size, v.price, v.compareAt, v.stock,
            v.weight, v.active, nowIso(), nowIso()));
        keepIds.push(id); insertedIds.push(id);
      }
    }
    const staleRows = existingRows.filter(r => !keepIds.includes(r.id));
    /* Dọn dòng giỏ của variant sắp xóa ngay trong cùng lô ghi,
       không để cart_items mồ côi (chỉ khi bảng giỏ đã migration;
       cartView cũng tự dọn mồ côi khi chạm). */
    const hasCartItems = staleRows.length && await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='cart_items'")
      .first().catch(() => ({ name: 'cart_items' }));
    for (const row of staleRows) {
      if (hasCartItems) {
        stmts.push(env.DB.prepare('DELETE FROM cart_items WHERE variant_id=?').bind(row.id));
      }
      stmts.push(env.DB.prepare('DELETE FROM variants WHERE id=?').bind(row.id));
    }
    /* Sync products từ variants ngay trong cùng lô ghi; payload là
       danh sách variant đầy đủ nên tính thẳng từ payload, khớp công
       thức syncProductFromVariants. */
    const act = variants.filter(v => v.active !== 0);
    const pool = act.length ? act : variants;
    const syncPrice = Math.max(...pool.map(v => Math.max(v.price, v.compareAt || 0)));
    const syncMin = Math.min(...pool.map(v => v.price));
    stmts.push(env.DB.prepare(
      'UPDATE products SET price=?,sale_price=?,stock=?,sizes=?,updated_at=? WHERE id=?')
      .bind(syncPrice, syncMin < syncPrice ? syncMin : 0,
        act.reduce((sum, v) => sum + Math.max(0, v.stock || 0), 0),
        [...new Set(pool.map(v => v.size).filter(Boolean))].join(','), nowIso(), productId));
    const useBatch = typeof env.DB.batch === 'function';
    const tryRun = async (stmt) => { try { await stmt.run(); } catch { /* bù trừ best-effort */ } };
    const rollback = async () => {
      if (isCreate) {
        await tryRun(env.DB.prepare('DELETE FROM variants WHERE product_id=?').bind(productId));
        await tryRun(env.DB.prepare('DELETE FROM products WHERE id=?').bind(productId));
        return;
      }
      for (const id of insertedIds) {
        await tryRun(env.DB.prepare('DELETE FROM variants WHERE id=?').bind(id));
      }
      for (const id of updatedIds) {
        const r = existingById.get(id);
        await tryRun(env.DB.prepare(`UPDATE variants SET sku=?,size=?,price=?,compare_at=?,stock=?,
          weight=?,active=?,updated_at=? WHERE id=?`)
          .bind(r.sku, r.size, r.price, r.compare_at, r.stock, r.weight, r.active, r.updated_at, id));
      }
      for (const r of staleRows) {
        await tryRun(env.DB.prepare(`INSERT OR IGNORE INTO variants
          (id,product_id,sku,size,price,compare_at,stock,reserved,weight,active,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
          .bind(r.id, r.product_id, r.sku, r.size, r.price, r.compare_at, r.stock,
            r.reserved, r.weight, r.active, r.created_at, r.updated_at));
      }
      await tryRun(env.DB.prepare(`UPDATE products SET sku=?,name=?,slug=?,category=?,brand=?,price=?,sale_price=?,
        stock=?,sizes=?,image_url=?,description=?,badge=?,active=?,updated_at=?,updated_by=? WHERE id=?`)
        .bind(before.sku, before.name, before.slug, before.category, before.brand, before.price,
          before.sale_price, before.stock, before.sizes, before.image_url, before.description,
          before.badge, before.active, before.updated_at, before.updated_by, productId));
    };
    try {
      let results;
      if (useBatch) {
        results = await env.DB.batch(stmts);
      } else {
        results = [];
        for (const stmt of stmts) {
          results.push(await stmt.run());
          if (results.length === 1 && !isCreate &&
              (!results[0].meta || results[0].meta.changes !== 1)) {
            throw httpError(404, 'Không tìm thấy sản phẩm.');
          }
        }
      }
      if (!isCreate && (!results[0].meta || results[0].meta.changes !== 1)) {
        throw httpError(404, 'Không tìm thấy sản phẩm.');
      }
    } catch (e) {
      if (e.status === 404) {
        /* Sản phẩm bị xóa giữa chừng: chỉ dọn variant vừa chèn (batch),
           không khôi phục/không hồi sinh sản phẩm. */
        for (const id of insertedIds) {
          await tryRun(env.DB.prepare('DELETE FROM variants WHERE id=?').bind(id));
        }
      } else if (!useBatch) {
        await rollback();
      }
      /* batch đã tự rollback toàn bộ khi lỗi, không bù trừ thêm.
         Race qua precheck chạm chốt DB: index products.sku /
         variants.sku NOCASE hoặc trigger guard chéo
         (sku_cross_conflict) -> 409 SKU; chỉ va slug mới retry
         với slug mới ở wrapper adminSaveProduct. */
      if (isSlugConflictError(e)) {
        const err = httpError(409, 'Slug sản phẩm bị trùng.'); err.code = 'slug_conflict'; throw err;
      }
      if (isSkuConflictError(e) || isUniqueError(e)) {
        throw httpError(409, 'SKU đã tồn tại (có thể vừa được lưu ở request khác), vui lòng tải lại rồi thử lại.');
      }
      throw e;
    }
    await auditProduct();
    await audit(env, user.email, 'product.variants', productId,
      variants.map(v => v.sku + ':' + v.size + ':' + v.price + ':' + v.stock).join(' '));
  } else {
    let res;
    try { res = await productStmt().run(); }
    catch (e) {
      /* Đường không variant: một câu ghi products duy nhất nên
         nguyên tử. Race SKU chạm index một phần
         idx_products_sku_nocase hoặc trigger guard chéo
         (products.sku trùng variant sản phẩm khác) -> 409 SKU
         ngay, không map nhầm slug_conflict (trước đây retry slug
         3 lần rồi báo sai nghĩa, và khi chưa có index thì lọt
         thành variant mặc định đổi hậu tố âm thầm). Chỉ va slug
         thật mới retry với slug mới. */
      if (isSlugConflictError(e)) {
        const err = httpError(409, 'Slug sản phẩm bị trùng.'); err.code = 'slug_conflict'; throw err;
      }
      if (isSkuConflictError(e) || isUniqueError(e)) {
        throw httpError(409, 'SKU sản phẩm đã tồn tại (có thể vừa được lưu ở request khác), vui lòng tải lại rồi thử lại.');
      }
      throw e;
    }
    if (!isCreate && (!res.meta || res.meta.changes !== 1)) {
      throw httpError(404, 'Không tìm thấy sản phẩm.');
    }
    await auditProduct();
    const prod = await env.DB.prepare('SELECT * FROM products WHERE id=?').bind(productId).first();
    const existing = await ensureDefaultVariant(env, prod);
    if (existing.length === 1) {
      const price = data.salePrice > 0 ? data.salePrice : data.price;
      const compareAt = data.salePrice > 0 ? data.price : 0;
      await env.DB.prepare(
        'UPDATE variants SET price=?,compare_at=?,stock=?,updated_at=? WHERE id=?')
        .bind(price, compareAt, Math.max(0, data.stock), nowIso(), existing[0].id).run();
    }
    await syncProductFromVariants(env, productId);
  }
  const saved = await env.DB.prepare('SELECT * FROM variants WHERE product_id=? ORDER BY created_at')
    .bind(productId).all();
  /* Tồn vừa lên từ 0 (hoặc variant mới có hàng): báo khách đã đăng
     ký thông báo hết hàng, đúng một lần mỗi đăng ký. Best-effort:
     chưa áp migration7 thì bỏ qua, không hỏng lưu sản phẩm. */
  await notifyStockAlerts(env, request, [productId]).catch(() => {});
  return { id: productId, slug: data.slug,
    variants: saved.results.map(publicVariant),
    ...(imageUrlWarning ? { imageUrlWarning } : {}) };
}
async function adminSaveCategory(env, request, c) {
  const user = await currentUser(env, request, 'category.write');
  const id = optionalStringField(c, 'id', 'Mã danh mục', 60)
    .toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const name = textField(c, 'name', 'Tên danh mục', 120);
  const parentIdRaw = optionalStringField(c, 'parentId', 'Danh mục cha', 60);
  const parentRaw = optionalStringField(c, 'parent', 'Danh mục cha', 60);
  const slugText = textField(c, 'slug', 'Slug danh mục', 200);
  const sort = numberField(c, 'sort', 'Thứ tự danh mục', 99) || 99;
  const active = booleanField(c, 'active', 'Trạng thái danh mục') === false ? 0 : 1;
  if (!id || !name) throw httpError(400, 'Danh mục cần mã (chữ thường, số, gạch ngang) và tên.');
  const existingCat = await env.DB.prepare('SELECT parent,parent_id,slug FROM categories WHERE id=?').bind(id).first();
  let parent;
  if (c.parentId === undefined && c.parent === undefined) {
    /* Client không gửi parent: giữ nguyên danh mục cha hiện tại,
       không ghi đè NULL làm mất cây danh mục. */
    parent = existingCat ? clean(existingCat.parent_id || existingCat.parent, 60) : '';
  } else {
    parent = (c.parentId !== undefined && c.parentId !== null)
      ? parentIdRaw : parentRaw;
  }
  if (parent === id) throw httpError(400, 'Danh mục không thể là cha của chính nó.');
  if (parent) {
    const allCats = await env.DB.prepare('SELECT id,parent,parent_id FROM categories').all();
    const parentOf = new Map(allCats.results.map(c => [c.id, c.parent_id || c.parent || '']));
    let cur = parent; const seen = new Set();
    while (cur && !seen.has(cur)) {
      if (cur === id) throw httpError(400, 'Danh mục cha tạo vòng lặp cây danh mục.');
      seen.add(cur); cur = parentOf.get(cur) || '';
    }
  }
  const slug = slugify(slugText || name);
  /* Slug danh mục phải duy nhất (link /catalog?cat=<slug> và
     sitemap dựa vào slug), đồng thời không được va chạm chéo
     slug↔id: catalog resolve cat theo id HOẶC slug nên slug của
     danh mục này bằng id danh mục khác (hoặc id mới bằng slug
     danh mục khác) làm URL trỏ sai danh mục. Sửa danh mục giữ
     nguyên slug/id của chính nó thì không chặn, kể cả khi dữ
     liệu legacy đã va chạm; đổi/tạo mới gây va chạm -> 409. */
  if (!existingCat || existingCat.slug !== slug) {
    const dupSlug = await env.DB.prepare(
      'SELECT id FROM categories WHERE slug=? AND id<>? LIMIT 1')
      .bind(slug, id).first();
    if (dupSlug) {
      throw httpError(409, 'Slug danh mục "' + slug +
        '" đã thuộc danh mục "' + dupSlug.id + '". Hãy chọn slug khác.');
    }
    const slugIsOtherId = await env.DB.prepare(
      'SELECT id FROM categories WHERE id=? AND id<>? LIMIT 1')
      .bind(slug, id).first();
    if (slugIsOtherId) {
      throw httpError(409, 'Slug danh mục "' + slug +
        '" trùng mã (id) của danh mục "' + slugIsOtherId.id +
        '". Hãy chọn slug khác.');
    }
  }
  if (!existingCat) {
    /* Id do client đặt khi tạo mới: không được bằng slug của
       danh mục khác (slug bằng chính id của mình thì được). */
    const idIsOtherSlug = await env.DB.prepare(
      'SELECT id FROM categories WHERE slug=? AND id<>? LIMIT 1')
      .bind(id, id).first();
    if (idIsOtherSlug) {
      throw httpError(409, 'Mã danh mục "' + id +
        '" trùng slug của danh mục "' + idIsOtherSlug.id +
        '". Hãy chọn mã khác.');
    }
  }
  await env.DB.prepare(`INSERT INTO categories(id,name,slug,parent,parent_id,sort,active) VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,slug=excluded.slug,parent=excluded.parent,
      parent_id=excluded.parent_id,sort=excluded.sort,active=excluded.active`)
    .bind(id, name, slug, parent, parent || null, sort, active).run();
  await audit(env, user.email, 'category.save', id, name);
  return { id, slug };
}
async function adminUsers(env, request) {
  await currentUser(env, request, 'user.read');
  let rows;
  try {
    rows = await env.DB.prepare(
      'SELECT email,name,role,status,last_login_at,email_verified,referral_code FROM users ORDER BY created_at').all();
  } catch (e) {
    if (/no such column:.*referral_code|has no column named referral_code/.test(e.message || '') &&
        !/email_verified/.test(e.message || '')) {
      rows = await env.DB.prepare(
        'SELECT email,name,role,status,last_login_at,email_verified FROM users ORDER BY created_at').all();
    } else if (/no such column:.*email_verified|has no column named email_verified/.test(e.message || '')) {
      /* Chưa áp migration6: mọi tài khoản hiện unverified. */
      rows = await env.DB.prepare(
        'SELECT email,name,role,status,last_login_at FROM users ORDER BY created_at').all();
    } else throw e;
  }
  return rows.results.map(u => {
    const verified = Number(u.email_verified || 0) === 1;
    return { email: u.email, name: u.name, role: u.role, status: u.status,
      referralCode: u.referral_code || '',
      lastLoginAt: u.last_login_at, emailVerified: verified,
      emailVerificationStatus: verified ? 'verified' : 'unverified' };
  });
}
async function adminSetRole(env, request, email, patch) {
  const actor = await currentUser(env, request, 'user.role');
  const role = optionalStringField(patch, 'role', 'Vai trò', 30);
  if (!ROLES.includes(role)) throw httpError(400, 'Vai trò không hợp lệ.');
  const status = optionalStringField(patch, 'status', 'Trạng thái tài khoản', 30);
  if (status && !['active', 'blocked'].includes(status)) {
    throw httpError(400, 'Trạng thái tài khoản không hợp lệ: chỉ nhận active hoặc blocked.');
  }
  if (['owner','admin'].includes(role) && actor.role !== 'owner') {
    throw httpError(403, 'Chỉ chủ shop (owner) mới cấp vai trò admin/owner.');
  }
  const target = await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(email.toLowerCase()).first();
  if (!target) throw httpError(404, 'Người dùng chưa đăng ký shop.');
  if (target.role === 'owner' && actor.role !== 'owner') throw httpError(403, 'Không sửa được tài khoản owner.');
  if (target.email === actor.email && role !== actor.role) throw httpError(400, 'Không tự hạ quyền của chính mình.');
  await env.DB.prepare('UPDATE users SET role=?,status=? WHERE email=?')
    .bind(role, status === 'blocked' ? 'blocked' : 'active', target.email).run();
  await audit(env, actor.email, 'user.role', target.email, role);
  return { ok: true };
}
async function adminSetting(env, request, data) {
  const user = await currentUser(env, request, null);
  if (!['owner','admin'].includes(user.role)) throw httpError(403, 'Chỉ admin/owner sửa được cài đặt.');
  const allowed = ['shopName','shippingFee','freeShipFrom','bankInfo','lowStockThreshold',
    'loyaltyEarnVndPerPoint','loyaltyPointValueVnd','loyaltyRedeemMaxPercent',
    'referralRewardPoints','referralRefereePoints','referralMinOrderVnd',
    'gaMeasurementId'];
  const key = optionalStringField(data, 'key', 'Khóa cài đặt', 60);
  if (!allowed.includes(key)) throw httpError(400, 'Khóa cài đặt không hợp lệ.');
  /* Giá trị cài đặt lưu dạng text trong DB: nhận chuỗi thật hoặc
     số thật (shippingFee/freeShipFrom), object/array/bool -> 400
     thay vì lưu "[object Object]". */
  if (data.value !== undefined && data.value !== null &&
      typeof data.value !== 'string' &&
      !(typeof data.value === 'number' && Number.isFinite(data.value))) {
    throw httpError(400, 'Giá trị cài đặt phải là chuỗi hoặc số.');
  }
  const value = typeof data.value === 'number'
    ? String(data.value) : textField(data, 'value', 'Giá trị cài đặt', 500);
  /* Tên shop không được rỗng/null/thiếu/toàn khoảng trắng:
     bootstrap luôn phải có shopName hiển thị được. Các khóa
     khác (bankInfo...) vẫn được để trống. */
  if (key === 'shopName' && !value.trim()) {
    throw httpError(400, 'Tên shop không được để trống.');
  }
  /* Ngưỡng tồn thấp: số nguyên 0-10000, không kẹp thầm giá trị sai. */
  if (key === 'lowStockThreshold' &&
      (!/^\d+$/.test(value.trim()) || Number(value) > 10000)) {
    throw httpError(400, 'Ngưỡng tồn thấp phải là số nguyên từ 0 đến 10000.');
  }
  const loyaltyRanges = { loyaltyEarnVndPerPoint: 100000000,
    loyaltyPointValueVnd: 1000000, loyaltyRedeemMaxPercent: 100,
    referralRewardPoints: 100000, referralRefereePoints: 100000,
    referralMinOrderVnd: 1000000000 };
  if (key in loyaltyRanges &&
      (!/^\d+$/.test(value.trim()) || Number(value) > loyaltyRanges[key])) {
    throw httpError(400, key + ' phải là số nguyên từ 0 đến ' +
      loyaltyRanges[key] + '.');
  }
  /* GA measurement ID: rỗng = tắt analytics; đã nhập phải đúng
     dạng G-XXXXXXXXXX của GA4, không lưu chuỗi tùy ý vào bootstrap
     (frontend chỉ tải analytics khi ID hợp lệ + khách đồng ý). */
  if (key === 'gaMeasurementId' && value.trim() &&
      !/^G-[A-Z0-9]{4,20}$/i.test(value.trim())) {
    throw httpError(400,
      'gaMeasurementId phải rỗng (tắt analytics) hoặc dạng G-XXXXXXXXXX.');
  }
  await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
    .bind(key, value).run();
  await audit(env, user.email, 'setting.update', key, '');
  return { ok: true };
}
/* ---------- Giỏ hàng phía server (migration3) ----------
   carts(session_id khách vãng lai | user_id = email tài khoản),
   cart_items theo variant. Khách vãng lai gửi session id tự sinh ở
   header X-Cart-Session (hoặc body/query cartSessionId); đăng nhập/
   đăng ký kèm session đó thì giỏ guest được gộp vào giỏ user:
   trùng variant cộng dồn nhưng không vượt tồn, variant ngừng bán/
   hết hàng bị loại, giỏ guest bị xóa. POST/PUT vượt tồn bị chặn 409
   rõ ràng, PUT trùng dòng cộng vượt trần 99 bị chặn 400, không tự
   cắt số lượng (trừ lúc gộp giỏ khi đăng nhập). */
const GUEST_CART_TTL_MS = 30 * 864e5;
const GUEST_CART_CREATE_LIMIT = 30; /* giỏ guest mới / IP / giờ */
/* Session giỏ guest: 16-80 ký tự [A-Za-z0-9_-], kiểm trên giá trị
   GỐC, tuyệt đối không cắt ngắn: session >80 ký tự bị 400 ở API
   giỏ, không bị cắt thành session khác trùng 80 ký tự đầu. */
function rawGuestCartSession(request, data) {
  const fromHeader = request ? request.headers.get('X-Cart-Session') : '';
  if (fromHeader) return fromHeader;
  if (data) {
    for (const key of ['cartSessionId', 'guestSessionId', 'sessionId']) {
      if (data[key] !== undefined && data[key] !== null && data[key] !== '') {
        return data[key];
      }
    }
  }
  return '';
}
function isValidGuestCartSession(raw) {
  return typeof raw === 'string' && /^[A-Za-z0-9_-]{16,80}$/.test(raw);
}
/* Đường phụ trợ (gộp giỏ khi đăng nhập, xóa giỏ sau đặt đơn):
   session không hợp lệ thì bỏ qua, không cắt trùng, không chặn
   đăng nhập/đặt đơn. API giỏ trực tiếp dùng cartIdentity -> 400. */
function guestCartSessionId(request, data) {
  const raw = rawGuestCartSession(request, data);
  return isValidGuestCartSession(raw) ? raw : '';
}
async function cartIdentity(env, request, data) {
  const user = await optionalUser(env, request);
  if (user) return { userId: user.email, sessionId: '' };
  const raw = rawGuestCartSession(request, data);
  if (isValidGuestCartSession(raw)) return { userId: null, sessionId: raw };
  if (raw === '') {
    throw httpError(400, 'Thiếu phiên giỏ hàng: gửi header X-Cart-Session (16-80 ký tự) hoặc đăng nhập.');
  }
  throw httpError(400, 'Phiên giỏ hàng không hợp lệ: cần 16-80 ký tự chữ/số/gạch ngang/gạch dưới, không cắt ngắn session dài hơn 80 ký tự.');
}
function guestCartExpired(cart) {
  if (!cart || !cart.session_id) return false;
  const now = Date.now();
  if (cart.expires_at) return new Date(cart.expires_at).getTime() < now;
  /* DB cũ chưa có cột expires_at: hết hạn theo lần chạm cuối. */
  const touched = new Date(cart.updated_at || cart.created_at || 0).getTime();
  return touched > 0 && touched + GUEST_CART_TTL_MS < now;
}
async function deleteCart(env, cart) {
  await env.DB.prepare('DELETE FROM cart_items WHERE cart_id=?').bind(cart.id).run();
  await env.DB.prepare('DELETE FROM carts WHERE id=?').bind(cart.id).run();
}
async function cleanupExpiredGuestCarts(env) {
  try {
    await env.DB.prepare(`DELETE FROM cart_items WHERE cart_id IN
      (SELECT id FROM carts WHERE session_id IS NOT NULL AND expires_at IS NOT NULL AND expires_at<?)`)
      .bind(nowIso()).run();
    await env.DB.prepare(
      'DELETE FROM carts WHERE session_id IS NOT NULL AND expires_at IS NOT NULL AND expires_at<?')
      .bind(nowIso()).run();
  } catch { /* chưa có cột expires_at: dọn theo updated_at */
    const cutoff = new Date(Date.now() - GUEST_CART_TTL_MS).toISOString();
    try {
      await env.DB.prepare(`DELETE FROM cart_items WHERE cart_id IN
        (SELECT id FROM carts WHERE session_id IS NOT NULL AND updated_at<?)`)
        .bind(cutoff).run();
      await env.DB.prepare('DELETE FROM carts WHERE session_id IS NOT NULL AND updated_at<?')
        .bind(cutoff).run();
    } catch { /* cleanup best-effort */ }
  }
}
async function findCart(env, userId, sessionId) {
  let cart = null;
  if (userId) cart = await env.DB.prepare('SELECT * FROM carts WHERE user_id=?').bind(userId).first();
  else if (sessionId) cart = await env.DB.prepare('SELECT * FROM carts WHERE session_id=?').bind(sessionId).first();
  if (cart && guestCartExpired(cart)) {
    await deleteCart(env, cart).catch(() => {});
    return null;
  }
  return cart;
}
async function touchCart(env, cart) {
  await env.DB.prepare('UPDATE carts SET updated_at=? WHERE id=?')
    .bind(nowIso(), cart.id).run().catch(() => {});
  if (cart.session_id) {
    await env.DB.prepare('UPDATE carts SET expires_at=? WHERE id=?')
      .bind(new Date(Date.now() + GUEST_CART_TTL_MS).toISOString(), cart.id)
      .run().catch(() => { /* DB cũ chưa có cột expires_at */ });
  }
}
async function ensureCart(env, userId, sessionId, request, attempt = 0) {
  const existing = await findCart(env, userId, sessionId);
  /* Không touch giỏ có sẵn tại đây: đăng nhập thuần (mergeGuestCart
     không gộp gì) không được reset carts.updated_at/đồng hồ nhắc
     giỏ bỏ quên 24h. Đường ghi thật (putCart/addCartItem/gộp giỏ
     có thay đổi) tự touchCart sau khi ghi. */
  if (existing) return existing;
  const isGuest = !userId && !!sessionId;
  if (isGuest) await cleanupExpiredGuestCarts(env);
  /* Giữ chỗ lượt tạo giỏ guest nguyên tử TRƯỚC khi INSERT: race 40
     session khác nhau cùng IP thì đúng 30 giữ được chỗ và tạo giỏ,
     10 còn lại 429. Thua race cùng session (request song song đã
     tạo) hoặc INSERT lỗi thì hoàn lượt. */
  let reservation = null;
  if (isGuest && request) {
    reservation = await rateConsume(env, 'guestcart:' + clientIp(env, request),
      GUEST_CART_CREATE_LIMIT, 3600);
    if (!reservation) throw rateLimitError();
  }
  const cart = { id: crypto.randomUUID(), session_id: sessionId || null,
    user_id: userId || null, created_at: nowIso(), updated_at: nowIso(),
    expires_at: isGuest ? new Date(Date.now() + GUEST_CART_TTL_MS).toISOString() : null };
  let res;
  try {
    try {
      res = await env.DB.prepare(
        'INSERT OR IGNORE INTO carts(id,session_id,user_id,created_at,updated_at,expires_at) VALUES(?,?,?,?,?,?)')
        .bind(cart.id, cart.session_id, cart.user_id, cart.created_at, cart.updated_at, cart.expires_at).run();
    } catch (e) {
      if (!/no such column: expires_at/i.test(e.message || '')) throw e;
      res = await env.DB.prepare(
        'INSERT OR IGNORE INTO carts(id,session_id,user_id,created_at,updated_at) VALUES(?,?,?,?,?)')
        .bind(cart.id, cart.session_id, cart.user_id, cart.created_at, cart.updated_at).run();
    }
  } catch (e) {
    await rateRefund(env, reservation);
    throw e;
  }
  if (res.meta && res.meta.changes === 1) return cart;
  await rateRefund(env, reservation);
  const winner = await findCart(env, userId, sessionId);
  if (winner) return winner; /* request song song vừa tạo */
  /* Bản thắng vừa bị dọn/hết hạn xen giữa: thử lại, tối đa 3 lần. */
  if (attempt >= 2) {
    throw httpError(409, 'Giỏ hàng vừa được cập nhật ở request khác, vui lòng thử lại.');
  }
  return ensureCart(env, userId, sessionId, request, attempt + 1);
}
/* Giải một dòng giỏ thành variant thật + kiểm tồn. qty vượt tồn,
   variant inactive/hết hàng/sản phẩm ngừng bán đều 409/400 rõ ràng. */
async function resolveCartLine(env, item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw httpError(400, 'Dòng giỏ hàng không hợp lệ.');
  }
  const fields = itemStringFields(item);
  const productId = fields.id || fields.productId;
  const variantId = fields.variantId;
  const size = fields.size;
  const qty = parseQty(item.qty); /* thập phân/chuỗi thập phân: 400 */
  if (qty < 1 || qty > 99) throw httpError(400, 'Số lượng mỗi dòng giỏ phải từ 1 đến 99.');
  const prod = productId
    ? await env.DB.prepare('SELECT * FROM products WHERE id=?').bind(productId).first()
    : null;
  let variant = null;
  if (variantId) {
    variant = await env.DB.prepare('SELECT * FROM variants WHERE id=?').bind(variantId).first();
    if (!variant) throw httpError(400, 'Variant không tồn tại: ' + variantId);
    if (productId && variant.product_id !== productId) {
      throw httpError(400, 'Variant không thuộc sản phẩm đã chọn.');
    }
  }
  const owner = prod || (variant
    ? await env.DB.prepare('SELECT * FROM products WHERE id=?').bind(variant.product_id).first()
    : null);
  if (!owner) throw httpError(400, 'Sản phẩm không tồn tại: ' + (productId || variantId));
  if (owner.active === 0) throw httpError(409, 'Sản phẩm đã ngừng bán: ' + owner.name);
  if (!variant) {
    const variants = (await ensureDefaultVariant(env, owner)).filter((v) => v.active !== 0);
    if (!variants.length) throw httpError(409, 'Sản phẩm không còn variant đang bán: ' + owner.name);
    variant = (size && variants.find((v) => (v.size || '') === size)) ||
      (variants.length === 1 ? variants[0] : null);
    if (!variant) {
      throw httpError(400, 'Cần chọn size/variant cho: ' + owner.name +
        (size ? ' (size ' + size + ' không còn bán)' : ''));
    }
  }
  if (variant.active === 0) {
    throw httpError(409, 'Variant đã ngừng bán: ' + owner.name +
      (variant.size ? ' size ' + variant.size : '') + ' (SKU ' + variant.sku + ')');
  }
  if ((variant.stock || 0) <= 0) {
    throw httpError(409, 'Hết hàng: ' + owner.name +
      (variant.size ? ' size ' + variant.size : '') + ' (SKU ' + variant.sku + ')');
  }
  if (qty > variant.stock) {
    throw httpError(409, 'Không đủ tồn: ' + owner.name +
      (variant.size ? ' size ' + variant.size : '') +
      ' chỉ còn ' + variant.stock + ', giỏ đang yêu cầu ' + qty + '.');
  }
  return { product: owner, variant, qty };
}
async function cleanupOrphanCartItems(env, cartId) {
  try {
    await env.DB.prepare(`DELETE FROM cart_items WHERE cart_id=? AND
      (variant_id NOT IN (SELECT id FROM variants)
       OR product_id NOT IN (SELECT id FROM products))`).bind(cartId).run();
  } catch { /* dọn mồ côi best-effort, không chặn xem giỏ */ }
}
async function cartView(env, cart) {
  if (!cart) return { items: [], subtotal: 0, count: 0 };
  await cleanupOrphanCartItems(env, cart.id);
  const rows = await env.DB.prepare(
    `SELECT ci.qty, ci.variant_id, v.sku, v.size, v.price, v.stock, v.active AS variant_active,
            p.id AS product_id, p.name, p.image_url, p.active AS product_active
     FROM cart_items ci
     JOIN variants v ON v.id = ci.variant_id
     JOIN products p ON p.id = ci.product_id
     WHERE ci.cart_id=? ORDER BY ci.created_at`).bind(cart.id).all();
  const items = rows.results.map((r) => {
    const available = r.variant_active !== 0 && r.product_active !== 0 && r.stock > 0;
    return { id: r.product_id, productId: r.product_id, variantId: r.variant_id,
      sku: r.sku, size: r.size || '', name: r.name, imageUrl: safeImageUrl(r.image_url),
      qty: r.qty, unitPrice: r.price, stock: r.stock, available,
      warning: !available
        ? (r.stock <= 0 ? 'Hết hàng' : 'Đã ngừng bán')
        : (r.qty > r.stock ? 'Chỉ còn ' + r.stock + ' sản phẩm' : '') };
  });
  return { items,
    subtotal: items.filter((i) => i.available)
      .reduce((s, i) => s + i.unitPrice * Math.min(i.qty, i.stock), 0),
    count: items.reduce((s, i) => s + i.qty, 0) };
}
async function getCart(env, request, url) {
  const identity = await cartIdentity(env, request,
    { cartSessionId: url.searchParams.get('cartSessionId') || url.searchParams.get('sessionId') || '' });
  const cart = await findCart(env, identity.userId, identity.sessionId);
  return cartView(env, cart);
}
async function putCart(env, request, data) {
  const identity = await cartIdentity(env, request, data);
  if (!Array.isArray(data.items)) throw httpError(400, 'Giỏ hàng cần danh sách items.');
  /* Gộp trùng variant trước, kiểm toàn bộ TRƯỚC khi ghi: PUT hỏng
     không làm mất giỏ cũ. Dòng trùng cộng vượt trần 99 -> 400,
     cộng vượt tồn -> 409, tuyệt đối không tự cắt về 99/tồn. */
  const merged = new Map();
  for (const item of data.items) {
    const line = await resolveCartLine(env, item);
    const cur = merged.get(line.variant.id);
    if (cur) {
      const total = cur.qty + line.qty;
      const label = line.product.name +
        (line.variant.size ? ' size ' + line.variant.size : '');
      if (total > 99) {
        throw httpError(400, 'Số lượng vượt trần mỗi dòng giỏ: ' + label +
          ' các dòng trùng cộng thành ' + total + ', tối đa 99. Giảm số lượng rồi thử lại.');
      }
      if (total > line.variant.stock) {
        throw httpError(409, 'Không đủ tồn: ' + label +
          ' chỉ còn ' + line.variant.stock + ', giỏ đang yêu cầu ' + total + '.');
      }
      cur.qty = total;
    } else merged.set(line.variant.id, line);
  }
  const cart = await ensureCart(env, identity.userId, identity.sessionId, request);
  const stmts = [env.DB.prepare('DELETE FROM cart_items WHERE cart_id=?').bind(cart.id)];
  for (const line of merged.values()) {
    stmts.push(env.DB.prepare(`INSERT INTO cart_items(id,cart_id,product_id,variant_id,qty,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?)`)
      .bind(crypto.randomUUID(), cart.id, line.product.id, line.variant.id,
        line.qty, nowIso(), nowIso()));
  }
  stmts.push(env.DB.prepare('UPDATE carts SET updated_at=? WHERE id=?')
    .bind(nowIso(), cart.id));
  const useBatch = typeof env.DB.batch === 'function';
  const snapshot = useBatch ? null : (await env.DB.prepare(
    'SELECT * FROM cart_items WHERE cart_id=?').bind(cart.id).all()).results;
  try {
    await runBatch(env, stmts);
  } catch (e) {
    if (!useBatch && snapshot) {
      /* Không có transaction: khôi phục giỏ cũ khi ghi dở. */
      try {
        await env.DB.prepare('DELETE FROM cart_items WHERE cart_id=?').bind(cart.id).run();
        for (const row of snapshot) {
          await env.DB.prepare(`INSERT OR IGNORE INTO cart_items
            (id,cart_id,product_id,variant_id,qty,created_at,updated_at) VALUES(?,?,?,?,?,?,?)`)
            .bind(row.id, row.cart_id, row.product_id, row.variant_id,
              row.qty, row.created_at, row.updated_at).run();
        }
      } catch { /* bù trừ best-effort */ }
    }
    if (isUniqueError(e)) {
      throw httpError(409, 'Giỏ hàng vừa được cập nhật ở request khác, vui lòng thử lại.');
    }
    throw e;
  }
  await touchCart(env, cart);
  if (!merged.size) await forgetCartReminder(env, cart.id);
  return cartView(env, cart);
}
async function addCartItem(env, request, data) {
  const identity = await cartIdentity(env, request, data);
  /* Kiểm dòng (qty nguyên/tồn/variant) trước khi tạo giỏ guest:
     request hỏng không tạo giỏ, không tiêu lượt rate limit. */
  const line = await resolveCartLine(env,
    { ...data, qty: data.qty === undefined ? 1 : data.qty });
  const cart = await ensureCart(env, identity.userId, identity.sessionId, request);
  /* Cộng qty nguyên tử có điều kiện tồn + trần 99 ngay trong SQL:
     hai request song song không mất update, request thua nhận 409. */
  const res = await env.DB.prepare(`INSERT INTO cart_items
      (id,cart_id,product_id,variant_id,qty,created_at,updated_at)
    SELECT ?,?,?,?,?,?,?
    WHERE ? <= 99 AND EXISTS (
      SELECT 1 FROM variants v JOIN products p ON p.id = v.product_id
      WHERE v.id = ? AND v.active = 1 AND p.active = 1 AND v.stock >= ?)
    ON CONFLICT(cart_id,variant_id) DO UPDATE
      SET qty = cart_items.qty + excluded.qty, updated_at = excluded.updated_at
      WHERE cart_items.qty + excluded.qty <= 99
        AND cart_items.qty + excluded.qty <= (
          SELECT v.stock FROM variants v JOIN products p ON p.id = v.product_id
          WHERE v.id = excluded.variant_id AND v.active = 1 AND p.active = 1)`)
    .bind(crypto.randomUUID(), cart.id, line.product.id, line.variant.id,
      line.qty, nowIso(), nowIso(), line.qty, line.variant.id, line.qty).run();
  if (!res.meta || res.meta.changes !== 1) {
    const fresh = await env.DB.prepare('SELECT stock,active FROM variants WHERE id=?')
      .bind(line.variant.id).first();
    const cur = await env.DB.prepare(
      'SELECT qty FROM cart_items WHERE cart_id=? AND variant_id=?')
      .bind(cart.id, line.variant.id).first();
    const stock = fresh ? fresh.stock : 0;
    throw httpError(409, 'Không đủ tồn: ' + line.product.name +
      (line.variant.size ? ' size ' + line.variant.size : '') +
      ' chỉ còn ' + stock + ', giỏ đang có ' + (cur ? cur.qty : 0) +
      ' và yêu cầu thêm ' + line.qty + ' (trần mỗi dòng 99).');
  }
  await touchCart(env, cart);
  return cartView(env, cart);
}
async function removeCartItem(env, request, url, path) {
  const identity = await cartIdentity(env, request,
    { cartSessionId: url.searchParams.get('cartSessionId') || url.searchParams.get('sessionId') || '' });
  const variantId = clean(url.searchParams.get('variantId') ||
    decodeURIComponent(path.replace(/^cart\/items\/?/, '')), 80);
  const cart = await findCart(env, identity.userId, identity.sessionId);
  if (cart && variantId) {
    await env.DB.prepare('DELETE FROM cart_items WHERE cart_id=? AND variant_id=?')
      .bind(cart.id, variantId).run();
  }
  if (cart) {
    /* Xóa dòng cuối làm giỏ rỗng: xóa dấu đã nhắc để lần chứa
       hàng sau được nhắc lại (khớp putCart rỗng/clearCart). */
    const left = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM cart_items WHERE cart_id=?')
      .bind(cart.id).first().catch(() => null);
    if (left && Number(left.n) === 0) await forgetCartReminder(env, cart.id);
  }
  return cartView(env, cart);
}
async function clearCart(env, request, url) {
  const identity = await cartIdentity(env, request,
    { cartSessionId: url.searchParams.get('cartSessionId') || url.searchParams.get('sessionId') || '' });
  const cart = await findCart(env, identity.userId, identity.sessionId);
  if (cart) {
    await env.DB.prepare('DELETE FROM cart_items WHERE cart_id=?').bind(cart.id).run();
    await forgetCartReminder(env, cart.id);
  }
  return { items: [], subtotal: 0, count: 0 };
}
/* Gộp giỏ guest vào giỏ user lúc đăng nhập/đăng ký. Best-effort:
   chưa áp migration3 (chưa có bảng carts) thì trả null, không chặn
   đăng nhập. Cộng dồn có trần tồn + trần 99; dòng ngừng bán/hết
   hàng/mồ côi bị loại. */
async function mergeGuestCart(env, userId, guestSessionId) {
  try {
    const userCart = await ensureCart(env, userId, '');
    let cartChanged = false;
    if (guestSessionId) {
      const guestCart = await findCart(env, null, guestSessionId);
      if (guestCart && guestCart.id !== userCart.id) {
        await cleanupOrphanCartItems(env, guestCart.id);
        const guestItems = await env.DB.prepare(
          'SELECT * FROM cart_items WHERE cart_id=?').bind(guestCart.id).all();
        for (const item of guestItems.results) {
          const variant = await env.DB.prepare('SELECT * FROM variants WHERE id=?')
            .bind(item.variant_id).first();
          const prod = variant
            ? await env.DB.prepare('SELECT * FROM products WHERE id=?')
              .bind(variant.product_id).first() : null;
          if (!variant || !prod || variant.active === 0 || prod.active === 0 ||
              (variant.stock || 0) <= 0) continue;
          const qty = Math.min(99, variant.stock, item.qty);
          cartChanged = true;
          await env.DB.prepare(`INSERT INTO cart_items(id,cart_id,product_id,variant_id,qty,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?)
            ON CONFLICT(cart_id,variant_id) DO UPDATE SET
              qty = MIN(99, (SELECT stock FROM variants WHERE id = excluded.variant_id),
                        cart_items.qty + excluded.qty),
              updated_at = excluded.updated_at`)
            .bind(crypto.randomUUID(), userCart.id, prod.id, variant.id,
              qty, nowIso(), nowIso()).run();
        }
        await deleteCart(env, guestCart);
      }
    }
    /* Dọn luôn dòng giỏ user đã ngừng bán/hết hàng/mồ côi và cắt
       về trần tồn + trần 99. */
    await cleanupOrphanCartItems(env, userCart.id);
    const view = await cartView(env, userCart);
    for (const item of view.items) {
      if (!item.available) {
        cartChanged = true;
        await env.DB.prepare('DELETE FROM cart_items WHERE cart_id=? AND variant_id=?')
          .bind(userCart.id, item.variantId).run();
      } else if (item.qty > Math.min(99, item.stock)) {
        cartChanged = true;
        await env.DB.prepare('UPDATE cart_items SET qty=?,updated_at=? WHERE cart_id=? AND variant_id=?')
          .bind(Math.min(99, item.stock), nowIso(), userCart.id, item.variantId).run();
      }
    }
    /* Chỉ gộp/dọn có thay đổi thật mới chạm updated_at; đăng nhập
       thuần giữ nguyên đồng hồ bỏ quên. Giỏ thành rỗng sau dọn
       thì xóa dấu nhắc như các đường làm rỗng khác. */
    if (cartChanged) {
      await touchCart(env, userCart);
      const left = await env.DB.prepare(
        'SELECT COUNT(*) AS n FROM cart_items WHERE cart_id=?')
        .bind(userCart.id).first().catch(() => null);
      if (left && Number(left.n) === 0) {
        await forgetCartReminder(env, userCart.id);
      }
    }
    return cartView(env, userCart);
  } catch { return null; }
}

/* ---------- Nhiều địa chỉ mỗi khách (migration3) ----------
   CRUD chỉ chủ sở hữu (user_id = email), mặc định duy nhất nhờ
   xóa cờ cũ trước khi đặt cờ mới + unique index một phần trong DB.
   Bất biến: còn địa chỉ thì đúng một mặc định. Mọi đường bỏ/xóa/
   đổi mặc định đều thăng bản thay thế chọn NGAY TẠI THỜI ĐIỂM GHI
   trong SQL (SELECT ... ORDER BY created_at DESC LIMIT 1 kèm điều
   kiện NOT EXISTS mặc định), không chọn trước id rồi ghi sau:
   bản dự kiến bị xóa xen giữa thì bản còn lại tiếp theo được
   thăng, không rơi về 0 mặc định. */
function publicAddress(a) {
  return { id: a.id, label: a.label || '', name: a.name, phone: a.phone,
    province: a.province || '', district: a.district || '', ward: a.ward || '',
    address: a.address, isDefault: a.is_default === 1,
    createdAt: a.created_at, updatedAt: a.updated_at };
}
function addressData(data) {
  const out = {
    label: textField(data, 'label', 'Nhãn địa chỉ', 60) || 'Nhà',
    name: textField(data, 'name', 'Họ tên', 120),
    phone: optionalStringField(data, 'phone', 'Số điện thoại', 30),
    province: textField(data, 'province', 'Tỉnh/thành phố', 80),
    district: textField(data, 'district', 'Quận/huyện', 80),
    ward: textField(data, 'ward', 'Phường/xã', 80),
    address: textField(data, 'address', 'Địa chỉ', 300),
    /* Tri-state: true đặt mặc định, false bỏ mặc định, thiếu/
       null giữ nguyên; kiểu khác ("true"/1/object) -> 400. */
    isDefault: booleanField(data, 'isDefault', 'Địa chỉ mặc định'),
  };
  if (!out.name || !out.phone || !out.address) {
    throw httpError(400, 'Địa chỉ cần họ tên, số điện thoại và địa chỉ cụ thể.');
  }
  const checked = validatePhoneProvince(out.phone, out.province);
  out.phone = checked.phone; out.province = checked.province;
  return out;
}
async function findIdenticalAddress(env, userId, data, excludeId = '') {
  return env.DB.prepare(`SELECT * FROM addresses WHERE user_id=? AND id<>? AND name=? AND phone=?
      AND province=? AND district=? AND ward=? AND address=? ORDER BY created_at LIMIT 1`)
    .bind(userId, excludeId, data.name, data.phone, data.province, data.district,
      data.ward, data.address).first();
}
/* Thăng địa chỉ mới nhất còn lại (trừ excludeId) làm mặc định, chỉ
   khi hiện chưa có mặc định nào. Chọn bản thay thế trong chính câu
   UPDATE nên bản bị xóa xen giữa không để lại 0 mặc định. */
function promoteDefaultStmt(env, userId, excludeId = '') {
  return env.DB.prepare(`UPDATE addresses SET is_default=1 WHERE id = (
      SELECT id FROM addresses WHERE user_id=? AND id<>?
      ORDER BY created_at DESC, id DESC LIMIT 1)
    AND NOT EXISTS (SELECT 1 FROM addresses WHERE user_id=? AND is_default=1)`)
    .bind(userId, excludeId, userId);
}
/* Tạo địa chỉ nguyên tử:
   - trùng y hệt (trừ nhãn/mặc định): dùng lại bản cũ, không tạo mới;
   - trần 20 cưỡng chế ngay trong INSERT ... SELECT WHERE count<20
     nên race không vượt trần;
   - đặt mặc định: xóa cờ cũ + chèn mới trong cùng batch/transaction,
     chỉ xóa cờ cũ khi câu chèn chắc chắn chạy (còn chỗ + không trùng). */
async function insertAddress(env, userId, data) {
  /* Dùng lại bản trùng y hệt: nếu request này muốn mặc định thì
     áp set-default lên bản trùng trước khi trả (kể cả khi thua
     race tạo bản trùng: request tạo X isDefault:false thắng
     chèn, request isDefault:true đến sau vẫn đưa X lên mặc
     định). Bản trùng bị xóa xen giữa thì thử lại vòng ngoài để
     chèn bản mới thay vì trả 404 oan. */
  const useIdentical = async (row) => {
    if (data.isDefault === true && row.is_default !== 1) {
      await setDefaultAddressById(env, userId, row.id);
      return publicAddress(await ownAddress(env, userId, row.id));
    }
    return publicAddress(row);
  };
  for (let attempt = 0; ; attempt++) {
    const identical = await findIdenticalAddress(env, userId, data);
    if (identical) {
      try { return await useIdentical(identical); }
      catch (e) {
        if (e.status === 404 && attempt < 3) continue;
        throw e;
      }
    }
    const id = crypto.randomUUID();
    const wantDefault = data.isDefault === true ? 1 : 0;
    const identicalCond = `NOT EXISTS (SELECT 1 FROM addresses WHERE user_id=?
      AND name=? AND phone=? AND province=? AND district=? AND ward=? AND address=?)`;
    const identicalBinds = [userId, data.name, data.phone, data.province,
      data.district, data.ward, data.address];
    const stmts = [];
    if (wantDefault) {
      stmts.push(env.DB.prepare(`UPDATE addresses SET is_default=0 WHERE user_id=?
          AND (SELECT COUNT(*) FROM addresses WHERE user_id=?) < 20
          AND ${identicalCond}`)
        .bind(userId, userId, ...identicalBinds));
    }
    const insertIndex = stmts.length;
    stmts.push(env.DB.prepare(`INSERT INTO addresses
        (id,user_id,label,name,phone,province,district,ward,address,is_default,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?,?,?,
        CASE WHEN ? = 1 OR NOT EXISTS
          (SELECT 1 FROM addresses WHERE user_id=? AND is_default=1) THEN 1 ELSE 0 END,
        ?,?
      WHERE (SELECT COUNT(*) FROM addresses WHERE user_id=?) < 20
        AND ${identicalCond}`)
      .bind(id, userId, data.label, data.name, data.phone, data.province,
        data.district, data.ward, data.address, wantDefault, userId,
        nowIso(), nowIso(), userId, ...identicalBinds));
    /* Câu thăng thay thế cuối batch: câu xóa cờ cũ đã chạy mà
       câu chèn bị chặn (bản trùng/trần xuất hiện xen giữa) thì
       vẫn còn đúng một mặc định thay vì 0. */
    stmts.push(promoteDefaultStmt(env, userId));
    try {
      const results = await runBatch(env, stmts);
      const insertRes = results[insertIndex];
      if (insertRes.meta && insertRes.meta.changes === 1) {
        return publicAddress(await ownAddress(env, userId, id));
      }
      /* Không chèn được: hoặc vừa có bản trùng y hệt (dùng lại,
         kèm set-default nếu request muốn), hoặc chạm trần 20. */
      const dup = await findIdenticalAddress(env, userId, data);
      if (dup) {
        try { return await useIdentical(dup); }
        catch (e) {
          if (e.status === 404 && attempt < 3) continue;
          throw e;
        }
      }
      throw httpError(400, 'Mỗi tài khoản lưu tối đa 20 địa chỉ.');
    } catch (e) {
      if (isUniqueError(e) && attempt < 3) continue; /* race mặc định: thử lại sạch */
      if (isUniqueError(e)) {
        throw httpError(409, 'Địa chỉ vừa được cập nhật ở request khác, vui lòng thử lại.');
      }
      throw e;
    }
  }
}
async function listAddresses(env, request) {
  const user = await currentUser(env, request, null);
  const rows = await env.DB.prepare(
    'SELECT * FROM addresses WHERE user_id=? ORDER BY is_default DESC,created_at')
    .bind(user.email).all();
  return rows.results.map(publicAddress);
}
async function createAddress(env, request, data) {
  const user = await currentUser(env, request, null);
  const created = await insertAddress(env, user.email, addressData(data));
  await audit(env, user.email, 'address.create', created.id, created.label);
  return created;
}
async function ownAddress(env, userId, id) {
  const row = await env.DB.prepare(
    'SELECT * FROM addresses WHERE id=? AND user_id=?').bind(id, userId).first();
  if (!row) throw httpError(404, 'Không tìm thấy địa chỉ của bạn.');
  return row;
}
async function setDefaultAddressById(env, userId, id) {
  for (let attempt = 0; ; attempt++) {
    try {
      await runBatch(env, [
        env.DB.prepare('UPDATE addresses SET is_default=0 WHERE user_id=?').bind(userId),
        env.DB.prepare('UPDATE addresses SET is_default=1,updated_at=? WHERE id=? AND user_id=?')
          .bind(nowIso(), id, userId),
        /* Bản đích bị xóa xen giữa: thăng bản mới nhất còn lại
           thay vì để 0 mặc định (caller sẽ 404 khi đọc lại đích). */
        promoteDefaultStmt(env, userId),
      ]);
      return;
    } catch (e) {
      if (isUniqueError(e) && attempt < 3) continue;
      if (isUniqueError(e)) {
        throw httpError(409, 'Địa chỉ mặc định vừa được đổi ở request khác, vui lòng thử lại.');
      }
      throw e;
    }
  }
}
async function updateAddress(env, request, id, data) {
  const user = await currentUser(env, request, null);
  const existing = await ownAddress(env, user.email, id);
  const merged = addressData({
    label: data.label ?? existing.label, name: data.name ?? existing.name,
    phone: data.phone ?? existing.phone, province: data.province ?? existing.province,
    district: data.district ?? existing.district, ward: data.ward ?? existing.ward,
    address: data.address ?? existing.address,
    isDefault: data.isDefault,
  });
  /* Sửa thành trùng y hệt một địa chỉ KHÁC của cùng tài khoản:
     chặn 409 rõ ràng, không để tồn tại hai bản identical (tạo mới
     trùng y hệt thì dùng lại bản cũ, sửa trùng thì báo để khách
     xóa/giữ một bản). Kiểm trước cho thông báo rõ + điều kiện
     NOT EXISTS ngay trong câu UPDATE chống race tạo/sửa trùng
     xen giữa; mọi câu phụ trong batch cũng mang điều kiện đó nên
     bị chặn thì không có tác dụng phụ lên cờ mặc định. */
  const identical = await findIdenticalAddress(env, user.email, merged, id);
  if (identical) {
    throw httpError(409, 'Địa chỉ này đã tồn tại trong sổ địa chỉ của bạn' +
      (identical.label ? ' (nhãn "' + identical.label + '")' : '') +
      '. Hãy dùng bản đã lưu đó hoặc xóa một trong hai bản.');
  }
  const noIdenticalCond = `NOT EXISTS (SELECT 1 FROM addresses
    WHERE user_id=? AND id<>? AND name=? AND phone=? AND province=?
      AND district=? AND ward=? AND address=?)`;
  const noIdenticalBinds = [user.email, id, merged.name, merged.phone,
    merged.province, merged.district, merged.ward, merged.address];
  const fieldBinds = [merged.label, merged.name, merged.phone, merged.province,
    merged.district, merged.ward, merged.address];
  const stmts = [];
  let updateIndex;
  if (merged.isDefault === true) {
    /* Đặt mặc định: xóa cờ bản khác (chỉ khi bản đích còn tồn
       tại và bản sửa chắc chắn ghi được) rồi đặt cờ bản này,
       cùng batch/transaction. Câu thăng thay thế cuối batch là
       chốt chặn race xóa bản đích: đích bị xóa sau khi cờ cũ
       đã xóa (câu UPDATE đích ghi 0 dòng) thì bản mới nhất còn
       lại được thăng, không rơi về 0 mặc định. */
    stmts.push(env.DB.prepare(`UPDATE addresses SET is_default=0
        WHERE user_id=? AND id<>? AND ${noIdenticalCond}
          AND EXISTS (SELECT 1 FROM addresses WHERE id=? AND user_id=?)`)
      .bind(user.email, id, ...noIdenticalBinds, id, user.email));
    updateIndex = stmts.length;
    stmts.push(env.DB.prepare(`UPDATE addresses SET label=?,name=?,phone=?,province=?,district=?,ward=?,address=?,
        is_default=1,updated_at=? WHERE id=? AND user_id=? AND ${noIdenticalCond}`)
      .bind(...fieldBinds, nowIso(), id, user.email, ...noIdenticalBinds));
    stmts.push(promoteDefaultStmt(env, user.email));
  } else if (merged.isDefault === false) {
    /* Bỏ tick mặc định: ghi bản này is_default=0, rồi thăng bản
       thay thế chọn tại thời điểm ghi (bản dự kiến bị xóa xen
       giữa thì bản còn lại tiếp theo được thăng). Không còn bản
       nào khác thì câu cuối thăng lại chính bản này: còn địa chỉ
       là còn đúng một mặc định, kèm thông báo ở response. */
    updateIndex = stmts.length;
    stmts.push(env.DB.prepare(`UPDATE addresses SET label=?,name=?,phone=?,province=?,district=?,ward=?,address=?,
        is_default=0,updated_at=? WHERE id=? AND user_id=? AND ${noIdenticalCond}`)
      .bind(...fieldBinds, nowIso(), id, user.email, ...noIdenticalBinds));
    stmts.push(promoteDefaultStmt(env, user.email, id));
    stmts.push(env.DB.prepare(`UPDATE addresses SET is_default=1
        WHERE id=? AND user_id=?
          AND NOT EXISTS (SELECT 1 FROM addresses WHERE user_id=? AND is_default=1)`)
      .bind(id, user.email, user.email));
  } else {
    /* Không gửi isDefault: giữ nguyên cờ mặc định hiện tại trong
       DB, không ghi đè bằng ảnh chụp cũ (race đổi mặc định xen
       giữa không bị PATCH nhãn xóa mất mặc định). Câu thăng cuối
       batch chỉ chạy khi không còn mặc định nào (bản mặc định
       bị xóa xen giữa mà câu thăng của DELETE chưa kịp/không
       chạy), giữ bất biến còn địa chỉ là đúng một mặc định. */
    updateIndex = stmts.length;
    stmts.push(env.DB.prepare(`UPDATE addresses SET label=?,name=?,phone=?,province=?,district=?,ward=?,address=?,
        updated_at=? WHERE id=? AND user_id=? AND ${noIdenticalCond}`)
      .bind(...fieldBinds, nowIso(), id, user.email, ...noIdenticalBinds));
    stmts.push(promoteDefaultStmt(env, user.email));
  }
  let results;
  for (let attempt = 0; ; attempt++) {
    try { results = await runBatch(env, stmts); break; }
    catch (e) {
      if (isUniqueError(e) && attempt < 3) continue;
      if (isUniqueError(e)) {
        throw httpError(409, 'Địa chỉ vừa được cập nhật ở request khác, vui lòng thử lại.');
      }
      throw e;
    }
  }
  const updateRes = results[updateIndex];
  if (!updateRes.meta || updateRes.meta.changes !== 1) {
    /* Không ghi được: bản sửa vừa bị xóa (404) hoặc vừa có bản
       trùng y hệt xen giữa (409). Câu thăng mặc định trong batch
       vẫn giữ bất biến một mặc định nếu còn địa chỉ. */
    await ownAddress(env, user.email, id);
    throw httpError(409, 'Địa chỉ này đã tồn tại trong sổ địa chỉ của bạn. ' +
      'Hãy dùng bản đã lưu đó hoặc xóa một trong hai bản.');
  }
  await audit(env, user.email, 'address.update', id, merged.label);
  const out = publicAddress(await ownAddress(env, user.email, id));
  if (merged.isDefault === false && out.isDefault) {
    out.message = 'Đây là địa chỉ duy nhất còn lại nên vẫn giữ làm mặc định.';
  }
  return out;
}
async function setDefaultAddress(env, request, id) {
  const user = await currentUser(env, request, null);
  await ownAddress(env, user.email, id);
  await setDefaultAddressById(env, user.email, id);
  await audit(env, user.email, 'address.default', id, '');
  return publicAddress(await ownAddress(env, user.email, id));
}
async function deleteAddress(env, request, id) {
  const user = await currentUser(env, request, null);
  const existing = await ownAddress(env, user.email, id);
  /* Luôn kèm câu thăng thay thế chọn tại thời điểm ghi: bản bị
     xóa là mặc định (kể cả vừa được thăng xen giữa sau lần đọc
     existing) thì bản mới nhất còn lại thành mặc định; mặc định
     còn ở bản khác thì câu thăng tự no-op nhờ NOT EXISTS. */
  const stmts = [
    env.DB.prepare('DELETE FROM addresses WHERE id=? AND user_id=?')
      .bind(id, user.email),
    promoteDefaultStmt(env, user.email),
  ];
  for (let attempt = 0; ; attempt++) {
    try { await runBatch(env, stmts); break; }
    catch (e) {
      if (isUniqueError(e) && attempt < 3) continue;
      if (isUniqueError(e)) {
        throw httpError(409, 'Địa chỉ vừa được cập nhật ở request khác, vui lòng thử lại.');
      }
      throw e;
    }
  }
  await audit(env, user.email, 'address.delete', id, existing.label || '');
  return { ok: true };
}

/* ---------- Upload ảnh admin lên R2 (binding IMAGES) ----------
   Quyền product.write. Nhận multipart form-data (field "file")
   hoặc body thô với Content-Type ảnh. Kiểm loại jpeg/png/webp,
   tối đa 5MB và magic bytes khớp loại khai. Chưa gắn binding
   IMAGES -> 501 rõ ràng, tuyệt đối không bịa URL. Có binding mà
   chưa cấu hình IMAGES_PUBLIC_BASE_URL thì trả key + url:null. */
const UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
const UPLOAD_TYPES = {
  'image/jpeg': { ext: 'jpg' },
  'image/png': { ext: 'png' },
  'image/webp': { ext: 'webp' },
};
/* Ngân sách segment/chunk tính trước (fail-closed): ảnh thật
   5MB chỉ có tối đa vài trăm segment/chunk metadata (ICC JPEG
   chia segment 64KB, IDAT PNG, frame WebP động); trần 32768
   rộng rãi cho ảnh thật nhưng file chế 100k segment/chunk nhỏ
   bị loại 400 ngay khi parse vượt trần, trước khi dựng mối
   nối/quét chẻ mẫu tốn công theo số segment. */
const MAX_IMAGE_SEGMENTS = 32768;
/* Kiểm cấu trúc ảnh sâu hơn magic bytes, trả {width,height} hoặc
   null khi không đạt (adminUpload đổi null thành 400):
   - Polyglot: chỉ quét vùng metadata/text (JPEG MỌI APP0-APP15
     gồm APP2 ICC/APP14/APP15 + COM, PNG mọi chunk ngoài IDAT/
     PLTE gồm tEXt/zTXt/iTXt và iCCP đã giải nén, WebP EXIF/XMP/
     ICCP/ANIM + sub-chunk metadata trong ANMF), KHÔNG quét
     entropy JPEG/IDAT nén/VP8(L)/ALPH:
     dữ liệu nén ngẫu nhiên của ảnh noise thật chứa chuỗi giống
     thẻ/handler theo xác suất không nhỏ, quét toàn file là chặn
     nhầm ảnh thật. Payload polyglot thực tế nằm ở metadata/text
     (nơi kẻ tấn công ghi được chữ rõ) nên vẫn bị chặn; entropy
     không đọc thành HTML được và lớp phòng thủ chính là
     content-type cố định + nosniff khi phục vụ (xem dưới).
     Quét sau chuẩn hóa (giải mã HTML entity số/thập lục phân, gỡ
     tab/newline/ký tự điều khiển gồm NUL của UTF-16) tìm dấu
     script/HTML/SVG/PHP: <script <svg <body <html <iframe
     <object <embed, thẻ chứa event handler on*= (img/details/
     input/video/math/form/select/...), handler trần on*= kèm
     giá trị dạng code, href/src/formaction javascript: (kể cả
     viết lách entity/tab/control), <?php, <!doctype, #!/ ->
     loại. Mẫu handler trần đòi giá trị dạng code (nháy/gọi hàm)
     để dữ liệu ảnh nhị phân ngẫu nhiên không bị chặn nhầm.
   - PNG: CRC từng chunk, IHDR hợp lệ, IDAT liên tiếp và dữ liệu
     IDAT gộp phải zlib-inflate được (DecompressionStream, có ở
     Cloudflare Workers và Node), độ dài giải nén khớp đúng
     scanline theo chiều/bit depth/color type/interlace, filter
     byte mỗi dòng 0-4, IEND là chunk cuối không byte thừa.
     PLTE đúng cấu trúc màu: một PLTE duy nhất trước IDAT, độ
     dài chia hết 3, không có ở color type 0/4, số màu không
     vượt 2^bitDepth ở color type 3 (tối đa 256 màu còn lại);
     byte script nhét vào PLTE sai cấu trúc bị loại tại đây
     (PLTE đúng cấu trúc là bảng màu nhị phân, không quét text).
     Text chunk FAIL-CLOSED: tEXt/zTXt/iTXt/iCCP sai cấu trúc
     (thiếu NUL keyword/tên profile, keyword rỗng/quá 79 ký tự/
     ký tự điều khiển, thiếu trường iTXt, compression flag khác
     0/1, compression method khác 0, zlib hỏng) hoặc zTXt/iTXt
     nén giải ra vượt cap 1MiB/chunk (tổng text nén giải ra
     vượt 4MiB, iCCP vượt 8MiB) đều bị loại, tuyệt đối không
     bỏ qua phần không quét được. Chống chẻ payload: ngoài
     luồng metadata thô nối liền, còn quét luồng GIÁ TRỊ text
     đã bỏ keyword/identifier nối giữa các chunk/segment (kể cả
     zTXt+tEXt, iCCP+tEXt, APP2 ICC nối tiếp) và luồng
     keyword+language+translated+giá trị dựng ngay từ MỘT text
     chunk (zTXt/iTXt/iCCP đơn: nửa payload nằm trong keyword/
     translated/tên profile, nửa còn lại trong giá trị đã giải
     nén vẫn lộ), nên payload cắt đôi qua hai chunk hoặc qua
     ranh giới trường trong một chunk đều lộ. JPEG còn quét
     luồng nối ranh giới segment: đuôi thô của segment trước
     (kể cả segment ngắn header-only APP14/APP2 mà nửa payload
     nằm trong byte version/seq-count ở đuôi header) nối với
     đầu segment kế tại mọi offset trong identifier/header của
     nó, nên chẻ qua identifier/version bytes vẫn lộ. Cả ba
     định dạng còn quét chẻ mẫu tổng quát
     (metadataSplitPattern): hai nửa mẫu chẻ qua số lượng tùy
     ý segment/chunk metadata trong suốt ở giữa (giá trị rỗng/
     toàn byte điều khiển/khoảng trắng chuẩn hóa) và nửa đầu
     kèm rác in được dài tùy ý phía sau trong segment/chunk
     nguồn vẫn bị phát hiện khi nối segment/chunk kế, với
     trần công việc tổng 32MiB fail-closed như trần mối nối
     JPEG. Đầu segment/chunk đích được quét xuyên qua tiền tố
     byte điều khiển/NUL/entity tab/null dài tùy ý và chuỗi
     khoảng trắng chuẩn hóa dài tùy ý (space, NBSP 0xA0,
     entity giải ra \s gồm NBSP/BOM/Unicode space, gộp thành
     một space) trước nửa sau mẫu (không cắt theo byte thô cố
     định), byte thô đã quét tính vào trần công việc. Đầu đích
     bị cắt giữa chuỗi chữ/ident của tên handler/ident code
     dài vượt cửa sổ 1152 ký tự được quét tiếp có trần công
     việc tới dấu phân cách quyết định ("=", "(", khoảng
     trắng kết thúc, chấm) mới sinh ứng viên, filler phá mẫu
     và long-word lành vẫn qua.
     Tổng segment/chunk vượt 32768 bị loại fail-closed ngay
     khi parse; mối nối JPEG được tính ngân sách (số mối nối
     + tổng byte) trước khi dựng, vượt trần là loại mà không
     vật chất hóa hàng triệu mối nối.
   - JPEG: parse segment DQT/DHT/SOF/SOS, bảng lượng tử/Huffman
     hợp lệ và được SOS tham chiếu đúng, quét entropy SOS (FF00
     nhồi byte, RSTn đúng thứ tự, marker lạ trong entropy bị loại,
     entropy tối thiểu theo số block), EOI FFD9 đúng cuối file.
   - WebP: parse RIFF chunk đầy đủ; VP8 keyframe header + first
     partition size khớp dữ liệu; VP8L signature/version/dims +
     dữ liệu Huffman tối thiểu; VP8X phải có chunk ảnh VP8/VP8L
     (hoặc ANIM/ANMF) khớp canvas, không chỉ header suông.
   Giới hạn đã biết: chưa giải mã Huffman/entropy VP8/VP8L/JPEG
   đầy đủ, file giả chế đúng mọi header + entropy rác đủ dài vẫn
   có thể qua tầng này; lớp phòng thủ chính là content-type cố
   định khi lưu R2 + contentDisposition inline + header nosniff
   ở domain public (xem README). */
const POLYGLOT_PATTERNS = [
  /<\s*(?:script|svg|body|html|iframe|object|embed)[\s/>]/,
  /<!doctype/, /<\?php/,
  /* Shebang chỉ chặn dạng đường dẫn thật (#!/usr/bin, #!/bin/sh):
     chuỗi #!/ trần xuất hiện ngẫu nhiên trong vài MB entropy ảnh
     với xác suất hàng chục phần trăm, chặn trần là chặn nhầm
     ảnh thật/noise. */
  /#![ ]*\/(?:usr|bin|etc)\//,
  /(?:javascript|vbscript)\s*:/,
  /* Thẻ HTML chứa event handler bất kỳ on*=: <img onerror=,
     <details ontoggle=, <input onfocus=, <video>/<source>
     onerror=, <math>...<img onerror=, <form>/<select> chứa
     handler, <svg><animate onbegin=, v.v. */
  /<\s*(?:img|details|input|video|audio|math|form|select|button|a|animate|set|source|track|div|span|table|td|tr|style|link|meta|textarea|marquee|isindex|keygen|object|embed|iframe|body|svg|script)[\s/>][^>]{0,1024}?on[a-z]+\s*=/,
  /* Event handler trần on*= với giá trị dạng code: nháy mở,
     ngoặc, hoặc lời gọi hàm (onerror=alert(1), onclick="...",
     onmouseover='...', onfocus=fetch(...)). Đòi cấu trúc giá
     trị này thay vì on*= trần để entropy ảnh ngẫu nhiên (xác
     suất gặp on<chữ>= trong vài MB nhị phân không nhỏ) không
     bị chặn nhầm; payload thật hầu như luôn có nháy/gọi hàm,
     còn handler trong thẻ đã bị mẫu thẻ ở trên chặn bất kể
     giá trị. Không đòi word-boundary trước on: gỡ ký tự điều
     khiển nối chữ kề nhau (Comment<NUL>onload=, UTF-16) sẽ
     làm mất boundary của payload thật. */
  /on[a-z]+\s*=\s*(?:["'`(]|[a-z_$][\w$]*(?:\s*\.\s*[\w$]+)*\s*[`(])/,
  /* Thuộc tính URL trỏ tới javascript:/vbscript: (href, src,
     formaction, action, xlink:href) sau chuẩn hóa entity/
     control ở dưới; mẫu javascript: trần ở trên đã bao phủ,
     giữ mẫu này để rõ ý và chặn cả khi có nháy/khoảng trắng. */
  /\b(?:href|src|formaction|action|xlink:href)\s*=\s*["']?\s*(?:javascript|vbscript)\s*:/,
];
/* Chuẩn hóa trước khi quét polyglot: hạ chữ thường, giải mã HTML
   entity số (&#106;) và thập lục phân (&#x6a;) kể cả thiếu dấu
   chấm phẩy, vài entity tên (&Tab; &NewLine; &colon;), hạ chữ
   thường lại (entity có thể sinh chữ hoa), rồi gỡ mọi ký tự
   điều khiển gồm tab/newline/NUL. Nhờ đó java<TAB>script:,
   &#106;avascript:, jav&#x09;ascript:, bản UTF-16LE/BE và
   <img&#32;onerror&#61;... đều lộ nguyên dạng để quét. */
/* Kiểm tra tương đương POLYGLOT_PATTERNS trên văn bản đã
   chuẩn hóa: các mẫu từ khóa cố định gộp một regex, hai mẫu
   handler (thẻ chứa on*= và handler trần on*=code) quét tay
   tuyến tính. Regex on[a-z]+\s*= trên chuỗi chữ dài chứa
   nhiều "on" lặp (token lành "on"*50000 + " hello") backtrack
   bậc hai theo độ dài chuỗi vì mỗi lần xuất hiện "on" đều
   quét/backtrack tới cuối chuỗi chữ; quét tay xét cuối chuỗi
   chữ một lần rồi nhảy qua mọi "on" trong cùng chuỗi (chúng
   dùng chung cuối chuỗi và dấu phân cách phía sau nên kết
   quả như nhau), giữ nguyên ngữ nghĩa mẫu kể cả tên handler/
   ident code dài tùy ý. */
const POLYGLOT_FIXED_PATTERN = new RegExp(
  [0, 1, 2, 3, 4, 7].map((i) =>
    '(?:' + POLYGLOT_PATTERNS[i].source + ')').join('|'));
function isPolyglotSpace(ch) {
  return ch === ' ' || ch === '\u00a0' || ch === '\u1680' ||
    (ch >= '\u2000' && ch <= '\u200a') || ch === '\u2028' ||
    ch === '\u2029' || ch === '\u202f' || ch === '\u205f' ||
    ch === '\u3000' || ch === '\ufeff';
}
function skipPolyglotSpace(text, i) {
  while (i < text.length && isPolyglotSpace(text[i])) i++;
  return i;
}
function isPolyglotLetter(ch) { return ch >= 'a' && ch <= 'z'; }
function isPolyglotIdent(ch) {
  return isPolyglotLetter(ch) || (ch >= '0' && ch <= '9') ||
    ch === '_' || ch === '$';
}
/* Sau cuối chuỗi chữ tên handler: \s* "=" \s* thì trả vị trí
   đầu giá trị, không thì -1. */
function handlerValuePos(text, runEnd) {
  let i = skipPolyglotSpace(text, runEnd);
  if (text[i] !== '=') return -1;
  return skipPolyglotSpace(text, i + 1);
}
/* Giá trị code tại pos: nháy/backtick/"(" hoặc chuỗi ident
   chấm kết thúc "(" / backtick, quét tham lam tuyến tính
   (rút ngắn chuỗi ident/chấm không thể biến thất bại thành
   khớp vì ký tự kế tiếp khi đó là ident/chấm, không phải
   "(" / backtick). */
function polyglotCodeAt(text, pos) {
  const ch = text[pos];
  if (ch === '"' || ch === "'" || ch === '`' || ch === '(') return true;
  if (!(isPolyglotLetter(ch) || ch === '_' || ch === '$')) return false;
  let i = pos + 1;
  while (i < text.length && isPolyglotIdent(text[i])) i++;
  for (;;) {
    const j = skipPolyglotSpace(text, i);
    if (text[j] === '(' || text[j] === '`') return true;
    if (text[j] !== '.') return false;
    const k = skipPolyglotSpace(text, j + 1);
    if (!isPolyglotIdent(text[k])) return false;
    i = k + 1;
    while (i < text.length && isPolyglotIdent(text[i])) i++;
  }
}
/* Tìm "on[a-z]+" mà cuối chuỗi chữ thỏa check(runEnd). */
function scanHandlerRuns(text, check) {
  let i = 0;
  while (i < text.length) {
    const at = text.indexOf('on', i);
    if (at < 0) return false;
    let runEnd = at + 2;
    while (runEnd < text.length && isPolyglotLetter(text[runEnd])) {
      runEnd++;
    }
    if (runEnd === at + 2) { i = at + 2; continue; }
    if (check(runEnd)) return true;
    i = runEnd;
  }
  return false;
}
function bareHandlerPatternTest(text) {
  return scanHandlerRuns(text, (runEnd) => {
    const pos = handlerValuePos(text, runEnd);
    return pos >= 0 && polyglotCodeAt(text, pos);
  });
}
function tagHandlerPatternTest(text) {
  let i = 0;
  while (i < text.length) {
    const at = text.indexOf('<', i);
    if (at < 0) return false;
    i = at + 1;
    const tagStart = skipPolyglotSpace(text, at + 1);
    for (const tag of SPLIT_TAG_HANDLER) {
      if (!text.startsWith(tag, tagStart)) continue;
      const delim = text[tagStart + tag.length];
      if (!(isPolyglotSpace(delim) || delim === '/' || delim === '>')) {
        continue;
      }
      /* [^>]{0,1024}?on[a-z]+\s*=: "on" bắt đầu trong 1024
         ký tự sau dấu phân cách, không ">" chen trước nó. */
      const regionStart = tagStart + tag.length + 1;
      const limit = Math.min(text.length, regionStart + 1024);
      let j = regionStart;
      while (j < limit) {
        if (text[j] === '>') break;
        if (text[j] === 'o' && text[j + 1] === 'n') {
          let runEnd = j + 2;
          while (runEnd < text.length &&
              isPolyglotLetter(text[runEnd])) runEnd++;
          if (runEnd > j + 2 &&
              handlerValuePos(text, runEnd) >= 0) return true;
          if (runEnd > j + 2) { j = runEnd; continue; }
        }
        j++;
      }
      break; /* tối đa một thẻ khớp kèm dấu phân cách tại "<" này */
    }
  }
  return false;
}
function polyglotPatternTest(text) {
  return POLYGLOT_FIXED_PATTERN.test(text) ||
    tagHandlerPatternTest(text) || bareHandlerPatternTest(text);
}
/* Tìm nửa đầu handler trong nguồn đã chuẩn hóa, tuyến tính
   như trên thay regex on[a-z]+... backtrack trên token dài. */
function handlerNameSearch(text) {
  return scanHandlerRuns(text, () => true);
}
function handlerEqSearch(text) {
  return scanHandlerRuns(text,
    (runEnd) => handlerValuePos(text, runEnd) >= 0);
}
function handlerFuncSearch(text) {
  return scanHandlerRuns(text, (runEnd) => {
    const pos = handlerValuePos(text, runEnd);
    const ch = text[pos];
    return pos >= 0 &&
      (isPolyglotLetter(ch) || ch === '_' || ch === '$');
  });
}
function normalizeForPolyglotScan(b) {
  const text = new TextDecoder('latin1').decode(b);
  /* Đường nhanh: không entity/chữ hoa/ký tự điều khiển thì
     chuẩn hóa là đồng nhất, bỏ ba lượt biến đổi trên luồng
     lớn (mối nối/chữ lành). Kiểm tra dừng ở ký tự đầu tiên
     cần biến đổi nên dữ liệu nhị phân không tốn thêm đáng kể. */
  if (!/[&A-Z\x00-\x1f\x7f\xc0-\xde\u0160\u0152\u017d\u0178]/.test(text)) {
    return text;
  }
  const lowered = text.toLowerCase();
  if (!lowered.includes('&')) {
    return lowered.replace(/[\x00-\x1f\x7f]/g, '');
  }
  const decoded = lowered.replace(
    /&#x([0-9a-f]+);?|&#(\d+);?|&(tab|newline|colon);/g,
    (match, hex, dec, named) => {
      if (named) return named === 'colon' ? ':' : '\t';
      const cp = parseInt(hex || dec, hex ? 16 : 10);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match;
    });
  return decoded.toLowerCase().replace(/[\x00-\x1f\x7f]/g, '');
}
/* Hạ chữ thường một byte như toLowerCase trên chuỗi
   TextDecoder('latin1') ở trên: nhãn latin1 của WHATWG
   thực chất giải mã windows-1252, nên byte 0x80-0x9F thành
   ký tự dấu/chữ riêng (đã hạ chữ thường trong bảng), còn
   A-Z và À-Þ trừ × hạ theo mã byte. */
function lowerLatin1Byte(byte) {
  return (byte >= 0x41 && byte <= 0x5a) ||
    (byte >= 0xc0 && byte <= 0xde && byte !== 0xd7) ? byte + 32 : byte;
}
const WINDOWS_1252_LOWER = [
  0x20ac, 0x0081, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021,
  0x02c6, 0x2030, 0x0161, 0x2039, 0x0153, 0x008d, 0x017e, 0x008f,
  0x0090, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
  0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x009d, 0x017e, 0x00ff,
];
function latin1ByteToLowerChar(byte) {
  return String.fromCharCode(byte >= 0x80 && byte <= 0x9f
    ? WINDOWS_1252_LOWER[byte - 0x80] : lowerLatin1Byte(byte));
}
/* Chuẩn hóa tối đa `limit` ký tự đầu từ các mảnh byte mà
   không cắt theo độ dài byte thô cố định: tiền tố byte điều
   khiển/NUL/tab và entity tab/null (&#9; &#x0; &Tab;
   &NewLine;...) dài tùy ý ở đầu bị quét xuyên qua, nên nửa
   sau mẫu nằm sau tiền tố dài hơn mọi cửa sổ thô cố định vẫn
   lộ ở đầu đã chuẩn hóa. Mọi chuỗi khoảng trắng chuẩn hóa
   liên tiếp (byte 0x20/0xA0 và entity số giải ra ký tự \s:
   NBSP, U+1680, U+2000-U+200A, U+2028/U+2029, U+202F,
   U+205F, U+3000, BOM U+FEFF) được gộp thành đúng một space
   trước khi đếm limit, kể cả chuỗi ở đầu đích và chuỗi sau
   hậu tố mẫu ("or" + khoảng trắng dài + "=alert(1)",
   "=" + khoảng trắng dài + "alert(1)"): các mẫu polyglot
   hấp thụ khoảng trắng bằng \s* không giới hạn nên chuỗi
   dài tùy ý không còn lấp đầy cửa sổ đầu đích để giấu nửa
   sau mẫu. Byte điều khiển xen giữa không phá chuỗi gộp
   (chúng bị gỡ như cũ). Ngoài gộp khoảng trắng, kết quả
   khớp normalizeForPolyglotScan(toàn bộ mảnh) (entity số/
   thập lục phân/tên, hạ chữ thường, gỡ điều khiển), kể cả
   entity bắc qua ranh giới mảnh. Ký tự chuẩn hóa khác
   (ZWSP U+200B, NEL U+0085, soft hyphen, entity tên không
   được giải như &nbsp;, NBSP mã hóa UTF-8 C2 A0 thành
   Â+NBSP theo latin1) không phải \s nên không được \s* của
   mẫu hấp thụ; chúng chỉ có thể nằm trong vùng [^>]{0,1024}
   của mẫu handler nên cửa sổ limit vẫn bao phủ. Trả
   {text, raw} với raw là số byte thô đã quét thật (kể cả
   tiền tố bị gỡ/gộp), hoặc null khi raw vượt rawBudget giữa
   chừng (fail-closed, không quét tiếp). Dừng ngay khi đủ
   limit ký tự chuẩn hóa nên segment đích lành lớn (ICC)
   chỉ tốn quét ~limit byte đầu.
   Khi có extendHead (quét chẻ mẫu): đủ limit mà đầu đích còn
   bị cắt giữa chuỗi chữ/ident của một dạng hoàn thiện mẫu
   (tên handler/ident code dài tùy ý đẩy dấu "=", "(", chấm
   quyết định ra ngoài cửa sổ) thì extendHead(text, true)
   quyết định quét tiếp từng ký tự chuẩn hóa một — mỗi ký tự
   phát thêm được đưa qua extendHead(segment, false), trả
   false là dừng ngay sau ký tự quyết định/phá mẫu đó. Phần
   quét tiếp không vật chất hóa vào text trả về (text vẫn là
   đầu đích limit ký tự đầu, ứng viên sinh từ cờ của bộ quét
   tiếp), nhưng byte thô của nó vẫn tính raw/rawBudget nên
   token dài tùy ý vẫn bị trần công việc fail-closed chặn,
   còn long-word lành quét tới dấu phân cách phá mẫu rồi qua. */
function isNormalizedSpaceCp(cp) {
  return cp === 0x20 || cp === 0xa0 || cp === 0x1680 ||
    (cp >= 0x2000 && cp <= 0x200a) || cp === 0x2028 ||
    cp === 0x2029 || cp === 0x202f || cp === 0x205f ||
    cp === 0x3000 || cp === 0xfeff;
}
function peekParts(parts, partIdx, idx, delta) {
  let d = delta;
  for (let p = partIdx; p < parts.length; p++) {
    const part = parts[p];
    const start = p === partIdx ? idx : 0;
    const avail = part.length - start;
    if (d < avail) return part[start + d];
    d -= avail;
  }
  return -1;
}
function normalizedHeadFromParts(parts, limit, rawBudget, extendHead) {
  let text = '', raw = 0, partIdx = 0, idx = 0;
  /* lastSpace: ký tự cuối đã phát là space gộp của chuỗi
     khoảng trắng chuẩn hóa đang chạy; khoảng trắng tiếp
     theo (thô/entity, kể cả xen byte điều khiển bị gỡ) bị
     bỏ qua thay vì lấp cửa sổ, nhưng byte thô vẫn tính raw. */
  let lastSpace = false;
  /* Space gộp của chuỗi khoảng trắng ở đầu không ăn vào
     limit: gộp thành một space rồi quét tiếp đủ limit ký tự
     sau nó. */
  let effectiveLimit = limit;
  /* Quét tiếp qua extendHead: ký tự phát sau limit không vào
     text mà vào pending để bộ quét tiếp xét từng ký tự một
     và dừng đúng tại dấu phân cách quyết định. */
  let extending = false, pending = '';
  const emit = (s) => { if (extending) pending += s; else text += s; };
  const emitSpace = () => {
    if (!text && effectiveLimit === limit) effectiveLimit = limit + 1;
    emit(' ');
    lastSpace = true;
  };
  while (true) {
    if (pending) {
      const segment = pending;
      pending = '';
      if (!extendHead(segment, false)) break;
    }
    if (partIdx >= parts.length) break;
    if (!extending && text.length >= effectiveLimit) {
      if (!extendHead || !extendHead(text, true)) break;
      extending = true;
      continue;
    }
    const part = parts[partIdx];
    if (idx >= part.length) { partIdx++; idx = 0; continue; }
    const byte = part[idx];
    if (byte <= 0x1f || byte === 0x7f || byte === 0x20 ||
        byte === 0xa0) {
      /* Quét nhanh cả run trống (điều khiển + space/NBSP)
         trong mảnh, nhưng không quét quá rawBudget+1 byte
         để vượt trần là fail-closed ngay. */
      const cap = Math.min(part.length,
        idx + Math.max(0, rawBudget - raw) + 1);
      let end = idx, sawSpace = false;
      while (end < cap) {
        const b = part[end];
        if (b === 0x20 || b === 0xa0) sawSpace = true;
        else if (b > 0x1f && b !== 0x7f) break;
        end++;
      }
      raw += end - idx; idx = end;
      if (raw > rawBudget) return null;
      if (sawSpace && !lastSpace) emitSpace();
      continue;
    }
    if (byte === 0x26) { /* '&': thử giải mã entity như regex ở trên */
      let len = 0, decoded = null;
      if (peekParts(parts, partIdx, idx, 1) === 0x23) { /* '&#...' */
        const b2 = peekParts(parts, partIdx, idx, 2);
        const hex = b2 === 0x78 || b2 === 0x58;
        let d = hex ? 3 : 2, digits = 0, cp = 0;
        for (;;) {
          const c = peekParts(parts, partIdx, idx, d);
          let v = -1;
          if (c >= 0x30 && c <= 0x39) v = c - 0x30;
          else if (hex && c >= 0x41 && c <= 0x46) v = c - 0x37;
          else if (hex && c >= 0x61 && c <= 0x66) v = c - 0x57;
          if (v < 0) break;
          if (cp <= 0x10ffff) cp = cp * (hex ? 16 : 10) + v;
          digits++; d++;
          if ((digits & 0xfff) === 0 && raw + d > rawBudget) return null;
        }
        if (digits) {
          len = d + (peekParts(parts, partIdx, idx, d) === 0x3b ? 1 : 0);
          if (cp <= 0x10ffff) {
            decoded = cp <= 0x1f || cp === 0x7f ? ''
              : isNormalizedSpaceCp(cp) ? ' '
              : String.fromCodePoint(cp).toLowerCase()
                  .replace(/[\x00-\x1f\x7f]/g, '');
          } else {
            /* Entity ngoài phạm vi Unicode: regex giữ nguyên
               văn bản entity (đã hạ chữ thường) trong đầu ra;
               chỉ cần tối đa phần còn thiếu của limit. */
            let literal = '';
            /* Đang quét tiếp thì chỉ cần vài ký tự đầu của
               entity nguyên văn để bộ quét tiếp thấy mẫu đã
               phá tại "&", không dựng cả entity dài. */
            const need = extending ? Math.min(len, 8)
              : Math.min(len, effectiveLimit - text.length);
            for (let k = 0; k < need; k++) {
              literal += String.fromCharCode(lowerLatin1Byte(
                peekParts(parts, partIdx, idx, k)));
            }
            decoded = literal;
          }
        }
      } else {
        for (const [name, repl] of
            [['tab;', ''], ['newline;', ''], ['colon;', ':']]) {
          let match = true;
          for (let k = 0; k < name.length; k++) {
            if (lowerLatin1Byte(peekParts(parts, partIdx, idx, 1 + k)) !==
                name.charCodeAt(k)) {
              match = false; break;
            }
          }
          if (match) { len = 1 + name.length; decoded = repl; break; }
        }
      }
      if (len) {
        const startPart = partIdx, startIdx = idx;
        let left = len;
        while (left > 0 && partIdx < parts.length) {
          const take = Math.min(left, parts[partIdx].length - idx);
          idx += take; raw += take; left -= take;
          if (idx >= parts[partIdx].length) { partIdx++; idx = 0; }
        }
        if (raw > rawBudget) return null;
        /* Entity khoảng trắng/điều khiển lặp lại nguyên văn
           trong cùng mảnh (&#32;&#32;... &Tab;&Tab;...): bỏ
           qua cả loạt bằng so byte đơn giản thay vì parse lại
           từng entity, byte thô vẫn tính raw và loạt lặp vượt
           rawBudget là fail-closed ngay khi đếm đủ. */
        if ((decoded === '' || decoded === ' ') &&
            partIdx === startPart &&
            startIdx + len <= parts[startPart].length) {
          const seq = parts[startPart].subarray(startIdx, startIdx + len);
          const part = parts[partIdx];
          let reps = 0;
          const maxReps = rawBudget === Infinity
            ? Infinity : Math.floor((rawBudget - raw) / len) + 1;
          while (reps < maxReps && idx + len <= part.length) {
            let same = true;
            for (let k = 0; k < len; k++) {
              if (part[idx + k] !== seq[k]) { same = false; break; }
            }
            if (!same) break;
            idx += len; raw += len; reps++;
          }
          if (raw > rawBudget) return null;
          if (idx >= part.length) { partIdx++; idx = 0; }
        }
        if (decoded === ' ') {
          if (!lastSpace) emitSpace();
        } else if (decoded) {
          emit(decoded);
          lastSpace = false;
        }
        /* decoded rỗng (entity điều khiển/tab/newline) không
           phá chuỗi khoảng trắng đang gộp. */
        continue;
      }
    }
    emit(latin1ByteToLowerChar(byte));
    lastSpace = false;
    idx++; raw++;
    if (raw > rawBudget) return null;
  }
  /* Có extendHead thì text là nguyên đầu đích đã đưa qua bộ
     quét tiếp (kể cả ký tự entity vượt limit một ký tự);
     phần quét tiếp nằm ở cờ của bộ quét, không ở text. */
  return { text: extendHead ? text : text.slice(0, effectiveLimit), raw };
}
/* Văn bản thô Latin-1 hạ chữ thường của các mảnh nhỏ (tìm
   entity chẻ trong segment nguồn nhỏ, tránh TextDecoder
   cho hàng loạt segment nhỏ). */
function latin1LowerFromParts(parts) {
  let text = '';
  for (const part of parts) {
    for (let i = 0; i < part.length; i++) {
      text += latin1ByteToLowerChar(part[i]);
    }
  }
  return text;
}
/* Trần giải nén metadata PNG (fail-closed, xem spec ở trên):
   mỗi zTXt/iTXt nén tối đa 1MiB bản rõ, tổng text nén 4MiB,
   iCCP tối đa 8MiB (ICC profile thật có thể lớn hơn text). */
const PNG_TEXT_CHUNK_MAX_INFLATED = 1024 * 1024;
const PNG_TEXT_TOTAL_MAX_INFLATED = 4 * 1024 * 1024;
const PNG_ICCP_MAX_INFLATED = 8 * 1024 * 1024;
/* Keyword tEXt/zTXt/iTXt và tên profile iCCP theo spec PNG:
   1-79 byte Latin-1 in được (32-126, 161-255), không khoảng
   trắng đầu/cuối, không hai khoảng trắng liên tiếp. */
function pngKeywordValid(keyword) {
  if (!keyword.length || keyword.length > 79) return false;
  if (keyword[0] === 0x20 || keyword[keyword.length - 1] === 0x20) return false;
  for (let i = 0; i < keyword.length; i++) {
    const byte = keyword[i];
    if (!((byte >= 32 && byte <= 126) || byte >= 161)) return false;
    if (byte === 0x20 && keyword[i + 1] === 0x20) return false;
  }
  return true;
}
function isValidUtf8(bytes) {
  try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); return true; }
  catch { return false; }
}
/* Parse một chunk text/profile PNG thành {keyword, value, fields,
   inflated} hoặc null khi sai cấu trúc/không giải nén được/vượt
   cap. value là giá trị text/profile đã bỏ keyword (và đã giải
   nén nếu nén) để nối quét chống chẻ payload; fields là các
   trường text nối tiếp nhau (keyword, language, translated,
   value) cho luồng quét keyword+giá trị. */
/* tEXt parse đồng bộ (không await từng chunk khi file có
   hàng loạt chunk text nhỏ). */
function parsePngTextChunkPlain(data) {
  const nul = data.indexOf(0);
  if (nul < 0) return null;
  const keyword = data.subarray(0, nul);
  if (!pngKeywordValid(keyword)) return null;
  const value = data.subarray(nul + 1);
  return { keyword, value, fields: [keyword, value], inflated: 0 };
}
async function parsePngTextChunk(chunk, data) {
  if (chunk === 'tEXt') return parsePngTextChunkPlain(data);
  const nul = data.indexOf(0);
  if (nul < 0) return null;
  const keyword = data.subarray(0, nul);
  if (!pngKeywordValid(keyword)) return null;
  if (chunk === 'zTXt' || chunk === 'iCCP') {
    /* keyword\\0 + compression method (chỉ 0 = zlib) + dữ liệu nén */
    if (nul + 2 > data.length || data[nul + 1] !== 0) return null;
    const compressed = data.subarray(nul + 2);
    if (!compressed.length) return null;
    const cap = chunk === 'iCCP'
      ? PNG_ICCP_MAX_INFLATED : PNG_TEXT_CHUNK_MAX_INFLATED;
    const value = await inflateZlibCapped(compressed, cap);
    if (!value) return null; /* zlib hỏng hoặc vượt cap: fail-closed */
    return { keyword, value, fields: [keyword, value], inflated: value.length };
  }
  /* iTXt: keyword\\0 + compression flag (0/1) + method (0) +
     language\\0 + translated keyword (UTF-8)\\0 + text (UTF-8,
     nén zlib khi flag=1). */
  if (nul + 3 > data.length) return null;
  const flag = data[nul + 1], method = data[nul + 2];
  if ((flag !== 0 && flag !== 1) || method !== 0) return null;
  const langEnd = data.indexOf(0, nul + 3);
  if (langEnd < 0) return null;
  const language = data.subarray(nul + 3, langEnd);
  for (const byte of language) {
    const okByte = (byte >= 0x41 && byte <= 0x5a) ||
      (byte >= 0x61 && byte <= 0x7a) ||
      (byte >= 0x30 && byte <= 0x39) || byte === 0x2d;
    if (!okByte) return null;
  }
  const transEnd = data.indexOf(0, langEnd + 1);
  if (transEnd < 0) return null;
  const translated = data.subarray(langEnd + 1, transEnd);
  if (!isValidUtf8(translated)) return null;
  const rawText = data.subarray(transEnd + 1);
  let value = rawText, inflated = 0;
  if (flag === 1) {
    if (!rawText.length) return null;
    value = await inflateZlibCapped(rawText, PNG_TEXT_CHUNK_MAX_INFLATED);
    if (!value) return null;
    inflated = value.length;
  }
  if (!isValidUtf8(value)) return null;
  return { keyword, value,
    fields: [keyword, language, translated, value], inflated };
}
/* Giá trị APPn JPEG đã bỏ identifier đầu segment để nối quét
   chống chẻ: APP2 "ICC_PROFILE\\0" + 2 byte seq/count, các APPn
   khác identifier ASCII kết thúc bằng NUL trong 64 byte đầu
   (Exif/XMP/JFIF/Ducky...). Không có identifier thì lấy nguyên
   payload. Luồng metadata thô vẫn quét song song nên bỏ
   identifier không làm mất payload nằm ngay trong identifier. */
function jpegAppValue(marker, payload) {
  if (marker === 0xee && payload.length >= 12 &&
      'Adobe'.split('').every((ch, i) => payload[i] === ch.charCodeAt(0))) {
    return payload.subarray(12); /* APP14: "Adobe" + 7 byte header */
  }
  const iccId = 'ICC_PROFILE';
  if (marker === 0xe2 && payload.length >= iccId.length + 3 &&
      iccId.split('').every((ch, i) => payload[i] === ch.charCodeAt(0)) &&
      payload[iccId.length] === 0) {
    return payload.subarray(iccId.length + 3);
  }
  const limit = Math.min(payload.length, 64);
  for (let i = 2; i < limit; i++) {
    if (payload[i] !== 0) continue;
    let printable = true;
    for (let j = 0; j < i; j++) {
      if (payload[j] < 32 || payload[j] > 126) { printable = false; break; }
    }
    if (printable) return payload.subarray(i + 1);
    break;
  }
  return payload;
}
/* Biến thể bỏ identifier ngắn hơn cho luồng quét phụ: APP2 chỉ
   bỏ "ICC_PROFILE\0" (không bỏ 2 byte seq/count), APP14 chỉ bỏ
   "Adobe" (không bỏ 7 byte header). Payload chẻ đặt ngay sau
   identifier rút gọn vẫn lộ ở luồng này, còn payload đặt sau
   header đầy đủ lộ ở luồng values chính. */
function jpegAppAltValue(marker, payload) {
  if (marker === 0xe2 && payload.length >= 12 &&
      'ICC_PROFILE'.split('').every((ch, i) => payload[i] === ch.charCodeAt(0)) &&
      payload[11] === 0) {
    return payload.subarray(12);
  }
  if (marker === 0xee && payload.length >= 5 &&
      'Adobe'.split('').every((ch, i) => payload[i] === ch.charCodeAt(0))) {
    return payload.subarray(5);
  }
  return jpegAppValue(marker, payload);
}
function jpegStartsWith(payload, text) {
  if (payload.length < text.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (payload[i] !== text.charCodeAt(i)) return false;
  }
  return true;
}
/* Độ dài vùng identifier/header đầu APPn để xét mọi offset chẻ
   payload qua identifier/version bytes: APP14 "Adobe"+7 byte
   header = 12, APP2 ICC "ICC_PROFILE\0"+seq/count = 14, APP0
   JFIF và APP1 Exif header đầy đủ 14, APPn có identifier khác
   lấy identifier + 8 byte version/flags kế tiếp. COM và APPn
   không identifier không có header để bỏ. Nhận diện theo tiền
   tố kể cả segment ngắn chưa đủ header (header-only). */
function jpegHeaderLen(marker, payload, fullStrip) {
  if (marker === 0xfe) return 0;
  if (marker === 0xee && jpegStartsWith(payload, 'Adobe')) return 12;
  if (marker === 0xe2 && jpegStartsWith(payload, 'ICC_PROFILE')) return 14;
  if (marker === 0xe0 && jpegStartsWith(payload, 'JFIF')) return 14;
  if (marker === 0xe1 && jpegStartsWith(payload, 'Exif')) return 14;
  if (fullStrip > 0) return fullStrip + 8;
  return 0;
}
/* Luồng nối ranh giới segment JPEG chống chẻ payload qua
   identifier/version bytes mà ba luồng đều (thô/giá trị/rút gọn)
   không bắt được: nửa đầu payload nằm ở ĐUÔI HEADER của segment
   ngắn header-only (APP14 payload đúng 12 byte, đuôi "<scr";
   APP2 payload đúng 14 byte, seq/count "<s"; identifier APPn
   "<scr\0") bị luồng giá trị cắt mất, còn luồng thô/rút gọn bị
   identifier/header của segment kế chen giữa hai nửa. Ở đây
   đuôi thô của segment trước nối thẳng với đầu segment kế tại
   MỌI offset trong identifier/header của segment kế (nửa sau
   nằm trong giá trị, ngay sau identifier, trong byte version/
   seq-count, hay giữa identifier đều lộ), và segment trước
   ngắn (header-only/giá trị ngắn) còn xét mọi cách cắt đuôi
   header sau nửa đầu payload. Segment giữa trong suốt (giá trị
   rỗng/toàn byte điều khiển, vd COM rỗng hay APP14 header-only
   chen giữa) được nhảy qua để nối segment trước với segment
   sau nó. Cửa sổ đuôi/đầu 1152 byte đủ chứa nửa mẫu dài nhất
   (thẻ + handler tối đa ~1050 ký tự); các mối nối cách nhau
   bằng ">>>>" để mẫu không bắc cầu qua hai mối nối khác nhau.
   Tổng mối nối vượt trần 32MiB (file chế hàng loạt segment
   identifier dài) trả null -> loại file fail-closed thay vì
   quét thiếu. Hai giới hạn của cơ chế nối vật chất này (chỉ
   nhìn xa tối đa 9 segment, chỉ cắt đuôi segment ngắn) được
   metadataSplitPattern ở dưới bổ sung: chẻ qua số lượng tùy
   ý segment trong suốt và nửa đầu kèm rác in được dài tùy ý
   trong segment nguồn vẫn bị phát hiện, cho cả JPEG/PNG/WebP. */
const JPEG_JOIN_WINDOW = 1152;
const JPEG_JOIN_MAX_BYTES = 32 * 1024 * 1024;
function jpegBoundaryJoins(segs) {
  if (segs.length < 2) return [];
  const transparent = segs.map((seg) => {
    const value = seg.payload.subarray(
      Math.min(seg.fullStrip, seg.payload.length));
    for (const byte of value) {
      if (byte > 0x1f && byte !== 0x7f) return false;
    }
    return true;
  });
  /* Ngân sách tính trước theo công thức, không dựng mối nối
     nào trong lúc đếm: mỗi segment nguồn có truncCount cách
     cắt đuôi với tổng độ dài đuôi sumTail, mỗi segment đích
     có offsetCount offset header với tổng độ dài đầu sumHead;
     một cặp (nguồn, đích) sinh truncCount x offsetCount mối
     nối và offsetCount*sumTail + truncCount*sumHead + 4 byte
     sentinel cho mỗi mối nối. Vượt trần số mối nối/tổng byte
     là trả null fail-closed ngay ở vòng đếm (dừng sớm khi
     vượt), file chế hàng loạt segment nhỏ không còn dựng
     hàng triệu phần tử mối nối rồi mới bị loại. */
  const truncCount = new Array(segs.length);
  const sumTail = new Array(segs.length);
  const offsetCount = new Array(segs.length);
  const sumHead = new Array(segs.length);
  /* Khóa khử trùng mối nối cho segment nhỏ: cặp nguồn/đích
     giống hệt nhau (cùng headerLen + payload hạ chữ thường)
     sinh đúng cùng tập mối nối đã chuẩn hóa, chỉ cần dựng
     một lần; hàng loạt segment nhỏ lặp lại không phình luồng
     mối nối theo số segment. */
  const joinKey = new Array(segs.length);
  for (let i = 0; i < segs.length; i++) {
    const len = segs[i].payload.length;
    joinKey[i] = len && len <= 512
      ? segs[i].headerLen + '|' + latin1LowerFromParts([segs[i].payload])
      : null;
    if (!len) {
      truncCount[i] = 0; sumTail[i] = 0;
      offsetCount[i] = 0; sumHead[i] = 0;
      continue;
    }
    if (len <= segs[i].headerLen + 16) {
      truncCount[i] = len;
      sumTail[i] = len * (len + 1) / 2;
    } else {
      truncCount[i] = 1;
      sumTail[i] = Math.min(len, JPEG_JOIN_WINDOW);
    }
    const maxOffset = Math.min(segs[i].headerLen, len - 1);
    offsetCount[i] = maxOffset + 1;
    const full = Math.min(offsetCount[i],
      Math.max(0, len - JPEG_JOIN_WINDOW));
    const rest = offsetCount[i] - full;
    sumHead[i] = full * JPEG_JOIN_WINDOW +
      rest * (2 * len - full - maxOffset) / 2;
  }
  /* Trần số mối nối/tổng byte tính trên tổng đầy đủ như
     trước (fail-closed không đổi); khử trùng chỉ giảm phần
     dựng/quét dưới trần. */
  let total = 0, joinCount = 0, dedupTotal = 0;
  const seenPairs = new Set();
  for (let i = 0; i < segs.length; i++) {
    if (!segs[i].payload.length) continue;
    for (let j = i + 1; j < segs.length && j - i <= 9; j++) {
      if (j > i + 1 && !transparent[j - 1]) break;
      if (!segs[j].payload.length) continue;
      const joins = truncCount[i] * offsetCount[j];
      joinCount += joins;
      if (joinCount > 1000000) return null;
      const pairBytes = offsetCount[j] * sumTail[i] +
        truncCount[i] * sumHead[j] + 4 * joins;
      total += pairBytes;
      if (total > JPEG_JOIN_MAX_BYTES) return null;
      if (joinKey[i] && joinKey[j]) {
        const pairKey = joinKey[i] + '\0' + joinKey[j];
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);
      }
      dedupTotal += pairBytes;
    }
  }
  if (!joinCount) return [];
  /* Dựng vào một buffer duy nhất đúng tổng byte khử trùng đã
     tính, không mảng hàng triệu mảnh đuôi/đầu/sentinel. */
  const joined = new Uint8Array(dedupTotal);
  let pos = 0;
  const builtPairs = new Set();
  for (let i = 0; i < segs.length; i++) {
    const src = segs[i];
    if (!src.payload.length) continue;
    for (let j = i + 1; j < segs.length && j - i <= 9; j++) {
      if (j > i + 1 && !transparent[j - 1]) break;
      const dst = segs[j];
      if (!dst.payload.length) continue;
      if (joinKey[i] && joinKey[j]) {
        const pairKey = joinKey[i] + '\0' + joinKey[j];
        if (builtPairs.has(pairKey)) continue;
        builtPairs.add(pairKey);
      }
      const maxOffset = Math.min(dst.headerLen, dst.payload.length - 1);
      for (let cut = 0; cut < truncCount[i]; cut++) {
        const tailEnd = src.payload.length - cut;
        const tailStart = Math.max(0, tailEnd - JPEG_JOIN_WINDOW);
        for (let offset = 0; offset <= maxOffset; offset++) {
          joined.set(src.payload.subarray(tailStart, tailEnd), pos);
          pos += tailEnd - tailStart;
          const headEnd = Math.min(dst.payload.length,
            offset + JPEG_JOIN_WINDOW);
          joined.set(dst.payload.subarray(offset, headEnd), pos);
          pos += headEnd - offset;
          joined[pos++] = 0x3e; joined[pos++] = 0x3e;
          joined[pos++] = 0x3e; joined[pos++] = 0x3e;
        }
      }
    }
  }
  return [joined];
}
/* Quét chẻ mẫu tổng quát bổ sung cho các luồng nối ở trên,
   áp cho cả JPEG/PNG/WebP. Hai lỗ hổng của cơ chế nối vật
   chất (đuôi segment trước + đầu segment kế): (a) khoảng
   cách nối bị giới hạn nên hai nửa mẫu chẻ qua nhiều segment/
   chunk metadata trong suốt ở giữa (giá trị rỗng/toàn byte
   điều khiển/khoảng trắng chuẩn hóa, vd COM rỗng/toàn space,
   APP14 header-only, tEXt giá trị rỗng/toàn entity space,
   EXIF header-only) có thể lọt; (b) độ dài cắt đuôi bị
   giới hạn nên nửa đầu mẫu kèm rác in được dài tùy ý phía sau
   trong segment/chunk nguồn (vd "<scr" + "X"*5000 rồi segment
   kế "ipt>") không còn nằm trong cửa sổ đuôi/cắt đuôi.
   Thay vì vật chất hóa mọi cách cắt đuôi (segment ICC 60KB x
   mọi vị trí cắt x mọi offset header là nổ tổ hợp và chặn
   nhầm ICC thật), ở đây đi ngược từ đầu segment đích: đầu
   đích đã chuẩn hóa (1152 ký tự đầu, cộng quét tiếp có trần
   công việc tới dấu phân cách quyết định khi đầu đích bị cắt
   giữa chuỗi chữ/ident của tên handler/ident code dài vượt
   cửa sổ) chỉ có thể hoàn thiện một mẫu bị cấm theo một số
   dạng hữu hạn, mỗi dạng xác định nửa đầu tối thiểu phải
   xuất hiện ở đâu đó trong segment nguồn (rác in được phía
   sau nửa đầu bị bỏ qua đúng như cắt đuôi tùy ý). Đầu đích
   lành (ICC/
   noise/EXIF/XMP thật) gần như không bao giờ khớp dạng hoàn
   thiện nào nên segment nguồn lớn không phải chuẩn hóa/tìm
   kiếm; chỉ khi đầu đích thật sự giống nửa sau của mẫu mới
   tìm nửa đầu trong nguồn. Segment đích xét mọi offset trong
   identifier/header (JPEG APPn, WebP EXIF/ANIM/ANMF) hoặc mọi
   trường text (PNG keyword/language/translated/value), và
   nguồn xét mọi segment trước đích mà mọi segment chen giữa
   đều trong suốt (số lượng tùy ý, không trần khoảng cách).
   Trần công việc tổng 32MiB (đếm byte đầu đích phân tích +
   byte nguồn chuẩn hóa/tìm kiếm + chi phí mỗi cặp) và trần
   1 triệu lượt tìm: vượt trần trả true -> loại file
   fail-closed thay vì quét thiếu, cùng tinh thần trần mối
   nối JPEG ở trên. Trả true khi phát hiện mẫu chẻ hoặc vượt
   trần, false khi sạch. */
const SPLIT_SCAN_MAX_WORK = 32 * 1024 * 1024;
const SPLIT_TAG_SCRIPT = ['script', 'svg', 'body', 'html',
  'iframe', 'object', 'embed'];
const SPLIT_TAG_HANDLER = ['img', 'details', 'input', 'video',
  'audio', 'math', 'form', 'select', 'button', 'a', 'animate',
  'set', 'source', 'track', 'div', 'span', 'table', 'td', 'tr',
  'style', 'link', 'meta', 'textarea', 'marquee', 'isindex',
  'keygen', 'object', 'embed', 'iframe', 'body', 'svg', 'script'];
function bytesControlOnly(parts) {
  for (const part of parts) {
    for (const byte of part) {
      if (byte > 0x1f && byte !== 0x7f) return false;
    }
  }
  return true;
}
/* Segment/chunk chen giữa trong suốt cho quét chẻ mẫu khi
   giá trị chuẩn hóa chỉ gồm khoảng trắng/điều khiển (rỗng,
   byte điều khiển, space/NBSP thô, entity giải ra \s hoặc
   điều khiển): \s* của mẫu hấp thụ toàn bộ nên hai nửa mẫu
   hai phía vẫn ghép được, segment khoảng trắng dài không
   còn chắn tầm nhìn về segment nguồn như segment nội dung.
   Chỉ cần đầu chuẩn hóa tối đa 2 ký tự: gặp ký tự thứ hai
   hoặc ký tự không khoảng trắng là dừng sớm, giá trị lành
   lớn không tốn quét toàn bộ. Cơ chế mối nối JPEG vật chất
   vẫn giữ trong suốt điều khiển-only (bytesControlOnly) để
   chuỗi segment khoảng trắng không nổ số mối nối; quét chẻ
   tổng quát ở đây bao phủ khoảng cách tùy ý qua chúng. */
function bytesWhitespaceOnly(parts) {
  let total = 0;
  for (const part of parts) total += part.length;
  if (!total) return true;
  const head = normalizedHeadFromParts(parts, 2, Infinity);
  return head.raw === total && (head.text === '' || head.text === ' ');
}
/* Bộ quét tiếp đầu đích bị cắt giữa chuỗi chữ/ident: cửa sổ
   1152 ký tự đầu chỉ đủ nửa mẫu dài nhất khi tên handler/
   ident code ngắn; tên handler ("on" + rác nguồn + phần còn
   lại dài 2000 + "=alert(1)") và ident code ("onerror=" +
   rác + ident dài 2000 + "(1)", chuỗi chấm ident dài, handler
   trong thẻ tên dài) đẩy dấu phân cách quyết định ("=", "(",
   khoảng trắng kết thúc, chấm) ra ngoài cửa sổ nên regex ứng
   viên trên đầu cắt không thấy. Máy trạng thái này theo dõi
   mọi dạng hoàn thiện còn sống qua đầu đích đã chuẩn hóa và
   cho normalizedHeadFromParts quét tiếp từng ký tự một (byte
   thô tính trần công việc, vượt là fail-closed) cho tới khi
   dấu quyết định xác nhận dạng mẫu (đặt cờ ứng viên tương
   ứng) hoặc filler phá mọi dạng (long-word lành: token dài +
   khoảng trắng + chữ, token + "!", "=hello world" không gọi
   hàm, ident + "." + chữ lành — dừng quét, không ứng viên).
   Các dạng theo dõi, khớp đúng điều kiện ứng viên ở
   splitCandidatesForHead:
   - handler trần/region: [a-z]* \s* = code (region chỉ cần
     "=", handler trần cần giá trị code trọn: nháy/backtick/
     "(" hoặc chuỗi ident chấm kết thúc "(" / backtick);
   - "= code": nguồn là tên handler trọn, đích là "=" + code;
   - code trần: chuỗi ident (kể cả bắt đầu bằng số/_/$ khi
     nguồn kết thúc giữa ident, hoặc ".ident" khi nguồn kết
     thúc sau ident) kết thúc "(" / backtick;
   - handler trong thẻ: "on[a-z]+" bắt đầu tại vị trí <=1024
     (trần [^>]{0,1024} của mẫu thẻ, không có ">" phía trước)
     rồi \s* "=" — tên handler dài tùy ý sau "on".
   Khoảng trắng nội bộ đã gộp thành một space ở đầu chuẩn hóa
   nên \s* quanh "=", ".", "(" chỉ còn tối đa một space, kể
   cả chuỗi khoảng trắng/entity/NBSP dài ở các vị trí đó. */
function makeSplitHeadExtender() {
  const flags = { handlerInHead: false, regionEq: false,
    bareCode: false, eqCode: false, codeOnlyCode: false,
    identCall: false, dotCode: false };
  let called = false, extended = false, initialFlags = null;
  let idx = 0;
  const isLetter = (ch) => ch >= 'a' && ch <= 'z';
  const isIdent = (ch) => isLetter(ch) ||
    (ch >= '0' && ch <= '9') || ch === '_' || ch === '$';
  const isIdentStart = (ch) => isLetter(ch) || ch === '_' || ch === '$';
  /* Chuỗi ident code: awaitCode (sau "=", nháy/"(" quyết
     định ngay) -> ident -> (space | "." ident)* -> "(" /
     backtick quyết định; ký tự khác phá dạng. */
  const codeStep = (state, ch) => {
    if (state.phase === 'awaitCode') {
      if (ch === ' ') return 'alive';
      if (ch === '"' || ch === "'" || ch === '`' || ch === '(') {
        return 'decided';
      }
      if (isIdentStart(ch)) { state.phase = 'ident'; return 'alive'; }
      return 'dead';
    }
    if (state.phase === 'ident') {
      if (isIdent(ch)) return 'alive';
      if (ch === ' ') { state.phase = 'identSpace'; return 'alive'; }
      if (ch === '.') { state.phase = 'dot'; return 'alive'; }
      if (ch === '(' || ch === '`') return 'decided';
      return 'dead';
    }
    if (state.phase === 'identSpace') {
      if (ch === ' ') return 'alive';
      if (ch === '.') { state.phase = 'dot'; return 'alive'; }
      if (ch === '(' || ch === '`') return 'decided';
      return 'dead';
    }
    /* dot: chờ ident kế (số đầu ident sau chấm vẫn hợp lệ) */
    if (ch === ' ') return 'alive';
    if (isIdent(ch)) { state.phase = 'ident'; return 'alive'; }
    return 'dead';
  };
  const h = { phase: 'start', nameLen: 0, code: { phase: 'awaitCode' } };
  const e = { phase: 'start', code: { phase: 'awaitCode' } };
  const c = { phase: 'start', dot: false, code: { phase: 'ident' } };
  let dPrefix = true, dO = false, dNameNo = false,
    dName = false, dNameSpace = false;
  const feed = (ch) => {
    /* Handler trong thẻ: "on" mới chỉ sinh khi bắt đầu tại
       vị trí <=1024 và chưa gặp ">" ở tiền tố. */
    let nPrefix = dPrefix, nO = false, nNameNo = false,
      nName = false, nNameSpace = false;
    if (dPrefix) {
      if (ch === '>') nPrefix = false;
      else {
        if (ch === 'o' && idx <= 1024) nO = true;
        if (idx >= 1024) nPrefix = false;
      }
    }
    if (dO && ch === 'n') nNameNo = true;
    if (dNameNo && isLetter(ch)) nName = true;
    if (dName) {
      if (isLetter(ch)) nName = true;
      else if (ch === ' ') nNameSpace = true;
      else if (ch === '=') flags.handlerInHead = true;
    }
    if (dNameSpace) {
      if (ch === ' ') nNameSpace = true;
      else if (ch === '=') flags.handlerInHead = true;
    }
    dPrefix = nPrefix; dO = nO; dNameNo = nNameNo;
    dName = nName; dNameSpace = nNameSpace;
    /* Handler trần/region ở đầu đích. */
    if (h.phase === 'start') {
      if (isLetter(ch)) { h.phase = 'name'; h.nameLen = 1; }
      else if (ch === ' ') h.phase = 'spaceEq';
      else if (ch === '=') { h.phase = 'eq'; flags.regionEq = true; }
      else h.phase = 'dead';
    } else if (h.phase === 'name') {
      if (isLetter(ch)) h.nameLen++;
      else if (ch === ' ') h.phase = 'nameSpace';
      else if (ch === '=') { h.phase = 'eq'; flags.regionEq = true; }
      else h.phase = 'dead';
    } else if (h.phase === 'nameSpace' || h.phase === 'spaceEq') {
      if (ch === '=') { h.phase = 'eq'; flags.regionEq = true; }
      else if (ch !== ' ') h.phase = 'dead';
    } else if (h.phase === 'eq') {
      const step = codeStep(h.code, ch);
      if (step === 'decided') {
        if (h.nameLen > 0) flags.bareCode = true;
        h.phase = 'done';
      } else if (step === 'dead') h.phase = 'dead';
    }
    /* "= code" ở đầu đích (nguồn là tên handler trọn). */
    if (e.phase === 'start' || e.phase === 'space') {
      if (ch === ' ') e.phase = 'space';
      else if (ch === '=') e.phase = 'eq';
      else e.phase = 'dead';
    } else if (e.phase === 'eq') {
      const step = codeStep(e.code, ch);
      if (step === 'decided') { flags.eqCode = true; e.phase = 'done'; }
      else if (step === 'dead') e.phase = 'dead';
    }
    /* Code trần / ".ident" ở đầu đích. */
    if (c.phase === 'start' || c.phase === 'space') {
      if (ch === ' ') c.phase = 'space';
      else if (ch === '.') {
        c.phase = 'code'; c.dot = true; c.code.phase = 'dot';
      } else if (isIdent(ch)) {
        c.phase = 'code'; c.dot = false; c.code.phase = 'ident';
      } else if (ch === '"' || ch === "'" || ch === '`' || ch === '(') {
        flags.codeOnlyCode = true; c.phase = 'done';
      } else c.phase = 'dead';
    } else if (c.phase === 'code') {
      const step = codeStep(c.code, ch);
      if (step === 'decided') {
        if (c.dot) flags.dotCode = true;
        else { flags.codeOnlyCode = true; flags.identCall = true; }
        c.phase = 'done';
      } else if (step === 'dead') c.phase = 'dead';
    }
    idx++;
  };
  const alive = () =>
    (h.phase !== 'dead' && h.phase !== 'done') ||
    (e.phase !== 'dead' && e.phase !== 'done') ||
    (c.phase !== 'dead' && c.phase !== 'done') ||
    dO || dNameNo || dName || dNameSpace;
  return {
    extendHead(segment, isFirst) {
      called = true;
      if (!isFirst) extended = true;
      for (let i = 0; i < segment.length; i++) feed(segment[i]);
      if (isFirst) initialFlags = { ...flags };
      return alive();
    },
    ext() {
      if (!called) return null;
      const regionSynthetic = flags.regionEq &&
        !(initialFlags && initialFlags.regionEq);
      const key = [flags.handlerInHead, flags.regionEq,
        flags.bareCode, flags.eqCode, flags.codeOnlyCode,
        flags.identCall, flags.dotCode, regionSynthetic]
        .map((v) => v ? '1' : '0').join('');
      return { ...flags, extended, regionSynthetic, key };
    },
  };
}
/* Từ đầu đích đã chuẩn hóa b, liệt kê các nửa đầu tối thiểu
   (ứng viên) mà nếu xuất hiện trong segment nguồn thì hai
   nửa ghép thành mẫu bị cấm. Ứng viên dạng substr/regex tìm
   trực tiếp trong văn bản nguồn đã chuẩn hóa; dạng region
   (nửa đầu là thẻ handler + handler dở dang, vd
   "<details ontoggle" + "=>") và entity (entity bị chẻ tại
   điểm cắt, vd "<scr&#10" + rác + "5;pt>") cần kiểm tra
   ngữ cảnh nguồn + b theo mẫu thật. ext là cờ của bộ quét
   tiếp khi đầu đích bị cắt giữa chuỗi chữ/ident và dấu quyết
   định nằm ngoài cửa sổ b: mỗi cờ bật đúng ứng viên mà regex
   trên đầu đích trọn vẹn sẽ bật, không nới dạng mẫu nào. */
function splitCandidatesForHead(b, ext) {
  const cands = [];
  const seen = new Set();
  const add = (cand) => {
    if (!seen.has(cand.key)) { seen.add(cand.key); cands.push(cand); }
  };
  const substr = (s) => add({ key: 's:' + s, kind: 'substr', s });
  const regex = (key, re) => add({ key: 'r:' + key, kind: 'regex', re });
  /* Nửa đầu handler tìm tuyến tính (token nguồn dài chứa
     nhiều "on" lặp không backtrack bậc hai như regex). */
  const manual = (key, test) =>
    add({ key: 'r:' + key, kind: 'manual', test });
  if (!b) return cands;
  const handlerInHead = /^[^>]{0,1024}?on[a-z]+\s*=/.test(b) ||
    !!(ext && ext.handlerInHead);
  /* Hoàn thiện tên thẻ: b = phần cuối tên thẻ + dấu phân cách
     ("ipt>", "g onerror=", " script>" sau khoảng trắng do
     nửa đầu chỉ là "<"). Thẻ chỉ-handler (img/div/...) chỉ
     tính khi b còn chứa handler trước dấu ">" kế tiếp, nếu
     không "<im" + rác + "g benign" là lành. */
  const tagMatch = /^([a-z]*)([\s/>])/.exec(b);
  if (tagMatch) {
    const letters = tagMatch[1];
    const afterDelim = b.slice(tagMatch[0].length);
    const handlerAfter = handlerInHead ||
      /^[^>]{0,1024}?on[a-z]+\s*=/.test(afterDelim);
    if (!letters) {
      regex('scripttag',
        /<\s*(?:script|svg|body|html|iframe|object|embed)/);
      if (handlerAfter) {
        regex('handlertag', new RegExp('<\\s*(?:' +
          SPLIT_TAG_HANDLER.join('|') + ')'));
      }
    } else {
      for (const tag of SPLIT_TAG_HANDLER) {
        if (!tag.endsWith(letters)) continue;
        if (!SPLIT_TAG_SCRIPT.includes(tag) && !handlerAfter) continue;
        const prefix = tag.slice(0, tag.length - letters.length);
        if (!prefix) substr('<');
        else regex('tag:' + prefix, new RegExp('<\\s*' + prefix));
      }
    }
  }
  if (/^\s+(?:script|svg|body|html|iframe|object|embed|img|details|input|video|audio|math|form|select|button|a|animate|set|source|track|div|span|table|td|tr|style|link|meta|textarea|marquee|isindex|keygen)[\s/>]/.test(b)) {
    substr('<');
  }
  /* b chứa handler trước ">": nửa đầu là "<thẻ handler" kèm
     dấu phân cách bất kỳ đâu trong nguồn ("<div " + rác đóng
     thẻ dài + "onerror=..." vẫn lộ vì cắt đuôi ngay sau
     "<div "). */
  if (handlerInHead) {
    regex('tagdelim', new RegExp('<(?:' +
      SPLIT_TAG_HANDLER.join('|') + ')[\\s/>]'));
  }
  /* b = phần còn lại tên handler + "=": nửa đầu có thể là
     vùng thẻ handler chứa handler dở dang ở cuối điểm cắt.
     Tên handler dài đẩy "=" ra ngoài cửa sổ thì ứng viên
     region dùng đầu tổng hợp ngắn (phần đầu tên + "="): ghép
     với handler dở dang trong vùng thẻ nguồn vẫn khớp mẫu
     thẻ handler bất kể độ dài tên thật, và không vật chất
     hóa token dài vào khóa nhớ/tìm kiếm. */
  if (/^[a-z]*\s*=/.test(b) || (ext && ext.regionEq)) {
    const regionHead = ext && ext.regionSynthetic
      ? /^[a-z]*/.exec(b)[0].slice(0, 64) + '=' : b;
    add({ key: 'region:' + regionHead.slice(0, 64),
      kind: 'region', b: regionHead });
  }
  /* Handler trần on*=: b hoàn thiện tên handler, dấu "=", hoặc
     giá trị dạng code. Nửa đầu tối thiểu "on" đủ cho mọi
     cách chẻ tên handler khi b còn chữ cái trước "=" (nguồn
     chứa "onerr" thì chứa "on", và "on" + b vẫn khớp mẫu
     handler), nên không phải liệt kê mọi tiền tố tên. */
  const code = '(?:["\'`(]|[a-z_$][\\w$]*(?:\\s*\\.\\s*[\\w$]+)*\\s*[`(])';
  if (new RegExp('^[a-z]+\\s*=\\s*' + code).test(b) ||
      (ext && ext.bareCode)) {
    substr('on');
    /* Nửa đầu chỉ là "o" khi b bắt đầu "n" + chữ cái handler
       ("o" + rác + "nerror=alert(1)"): nguồn không chứa "on". */
    if (/^n[a-z]/.test(b)) substr('o');
  }
  if (new RegExp('^\\s*=\\s*' + code).test(b) || (ext && ext.eqCode)) {
    manual('handlername', handlerNameSearch);
  }
  if (new RegExp('^\\s*' + code).test(b) ||
      (ext && ext.codeOnlyCode)) {
    manual('handlereq', handlerEqSearch);
  }
  if (/^[a-z0-9_$]+\s*[`(]/.test(b) || /^\s*[`(]/.test(b) ||
      /^\s*\.\s*[\w$]+\s*[`(]/.test(b) ||
      (ext && (ext.identCall || ext.dotCode))) {
    manual('handlerfunc', handlerFuncSearch);
  }
  /* javascript:/vbscript: chẻ tại mọi điểm trong từ khóa
     (href/src/... trỏ tới javascript: đã bao phủ bởi chính
     mẫu javascript: trần). */
  for (const kw of ['javascript', 'vbscript']) {
    for (let k = 1; k <= kw.length; k++) {
      const suffix = kw.slice(k);
      if (b.startsWith(suffix) &&
          /^\s*:/.test(b.slice(suffix.length))) {
        substr(kw.slice(0, k));
      }
    }
  }
  /* <?php và <!doctype chẻ tại mọi điểm. */
  for (const pat of ['<?php', '<!doctype']) {
    for (let k = 1; k < pat.length; k++) {
      if (b.startsWith(pat.slice(k))) substr(pat.slice(0, k));
    }
  }
  /* Shebang #!/usr/bin/... chẻ tại mọi điểm; khoảng trắng
     sau #! trong nguồn được regex hấp thụ. */
  const shebang = [
    ['#', /^![ ]*\/(?:usr|bin|etc)\//, null],
    ['#!', /^[ ]*\/(?:usr|bin|etc)\//, null],
    ['#!/', /^(?:usr|bin|etc)\//, /#![ ]*\//],
    ['#!/u', /^sr\//, /#![ ]*\/u/],
    ['#!/b', /^in\//, /#![ ]*\/b/],
    ['#!/e', /^tc\//, /#![ ]*\/e/],
    ['#!/us', /^r\//, /#![ ]*\/us/],
    ['#!/bi', /^n\//, /#![ ]*\/bi/],
    ['#!/et', /^c\//, /#![ ]*\/et/],
    ['#!/usr', /^\//, /#![ ]*\/usr/],
    ['#!/bin', /^\//, /#![ ]*\/bin/],
    ['#!/etc', /^\//, /#![ ]*\/etc/],
  ];
  for (const [a, headRe, searchRe] of shebang) {
    if (!headRe.test(b)) continue;
    if (searchRe) regex('shebang:' + a, searchRe);
    else substr(a);
  }
  /* Entity bị chẻ tại điểm cắt: b bắt đầu bằng phần còn lại
     của entity số/tên rồi ";", hoặc "#60;" khi nửa đầu chỉ
     là "&". Kiểm tra ngữ cảnh nguồn quanh "&" + b sau khi
     chuẩn hóa lại (entity ghép qua ranh giới sẽ giải mã). */
  if (/^(?:[0-9a-f]{0,6}|[a-z]{0,7});/.test(b) ||
      /^#[x]?[0-9a-f]+;/.test(b)) {
    add({ key: 'entity:' + b.slice(0, 64), kind: 'entity', b });
  }
  return cands;
}
/* Tìm một ứng viên nửa đầu trong segment nguồn. Trả true khi
   thấy, false khi không, null khi vượt trần công việc
   (fail-closed). Kết quả nhớ theo segment + ứng viên để
   nhiều segment đích không tìm lại cùng một nửa đầu. */
function splitCandidateInSrc(seg, cand, work) {
  /* Khóa nhớ kèm đầu đích đầy đủ cho ứng viên region/entity
     (key của chúng chỉ chứa 64 ký tự đầu) để hai đầu đích
     khác nhau không dùng chung kết quả tìm. */
  const cacheKey = cand.b ? cand.key + '\0' + cand.b : cand.key;
  if (seg._splitSearch && seg._splitSearch.has(cacheKey)) {
    return seg._splitSearch.get(cacheKey);
  }
  /* Segment nguồn nhỏ giống hệt nhau dùng lại kết quả tìm
     (văn bản nguồn hạ chữ thường xác định cả bản chuẩn hóa
     lẫn bản thô tìm entity). */
  let srcKey = null;
  if (seg.srcLength <= 512) {
    if (seg._srcKey === undefined) {
      seg._srcKey = latin1LowerFromParts(seg.srcParts);
    }
    srcKey = seg._srcKey;
    const byCand = work.srcCache.get(srcKey);
    if (byCand && byCand.has(cacheKey)) {
      work.total += 128;
      if (work.total > SPLIT_SCAN_MAX_WORK) return null;
      return byCand.get(cacheKey);
    }
  }
  if (++work.searches > 1000000) return null;
  /* Ứng viên entity tìm trên văn bản nguồn thô (chưa giải mã
     entity): chuẩn hóa nguồn một mình sẽ nuốt mảnh entity dở
     dang ("<scr&#10" + rác bị giải mã thành "<scr" + rác),
     trong khi ghép với đầu đích mới thành entity trọn
     ("&#105;" = "i"). Các ứng viên khác tìm trên văn bản đã
     chuẩn hóa (entity/UTF-16 trong nửa đầu đã lộ nguyên dạng). */
  let norm;
  if (cand.kind === 'entity') {
    if (seg._splitRaw === undefined) {
      seg._splitRaw = seg.srcLength <= 8192
        ? latin1LowerFromParts(seg.srcParts)
        : new TextDecoder('latin1')
            .decode(concatBytes(seg.srcParts)).toLowerCase();
    }
    norm = seg._splitRaw;
  } else {
    if (seg._splitNorm === undefined) {
      /* Nguồn nhỏ chuẩn hóa bằng bộ quét byte (khớp
         normalizeForPolyglotScan) để hàng loạt segment nhỏ
         không tốn TextDecoder/regex cho từng segment; nguồn
         lớn giữ đường native nhanh hơn theo byte. */
      seg._splitNorm = seg.srcLength <= 8192
        ? normalizedHeadFromParts(seg.srcParts, Infinity, Infinity).text
        : normalizeForPolyglotScan(concatBytes(seg.srcParts));
    }
    norm = seg._splitNorm;
  }
  work.total += Math.max(norm.length, 128);
  if (work.total > SPLIT_SCAN_MAX_WORK) return null;
  let found = false;
  if (cand.kind === 'substr') {
    found = norm.includes(cand.s);
  } else if (cand.kind === 'regex') {
    found = cand.re.test(norm);
  } else if (cand.kind === 'manual') {
    found = cand.test(norm);
  } else if (cand.kind === 'region') {
    /* Vùng thẻ handler trong nguồn: mỗi lần xuất hiện
       "<thẻ handler + phân cách", xét các handler dở dang
       (o/on + chữ) kết thúc trong vùng thuộc tính (trước
       ">" đầu tiên sau phân cách, tối đa ~1050 ký tự từ đầu
       thẻ) và thử ghép nguyên văn với đầu đích theo mẫu
       thật. Trần số vùng/handler xét: vượt là fail-closed
       thay vì quét thiếu trên file chế hàng loạt thẻ. */
    const tagRe = new RegExp('<(?:' + SPLIT_TAG_HANDLER.join('|') +
      ')[\\s/>]', 'g');
    let tagMatch, tags = 0;
    while (!found && (tagMatch = tagRe.exec(norm)) !== null) {
      if (++tags > 1000) return null;
      const start = tagMatch.index;
      const delimEnd = start + tagMatch[0].length;
      let regionEnd = Math.min(norm.length, start + 1050);
      const gt = norm.indexOf('>', delimEnd);
      if (gt >= 0 && gt < regionEnd) regionEnd = gt;
      work.total += regionEnd - start + 32;
      if (work.total > SPLIT_SCAN_MAX_WORK) return null;
      const region = norm.slice(delimEnd, regionEnd);
      const handlerRe = /on[a-z]*|o/g;
      let handlerMatch, handlers = 0;
      while ((handlerMatch = handlerRe.exec(region)) !== null) {
        if (++handlers > 200) return null;
        const cut = delimEnd + handlerMatch.index +
          handlerMatch[0].length;
        const joined = norm.slice(start, cut) + cand.b;
        if (polyglotPatternTest(joined)) {
          found = true;
          break;
        }
      }
    }
  } else if (cand.kind === 'entity') {
    const entityRe = /&(?:#[x]?[0-9a-f]*|[a-z]*)/g;
    let entityMatch, entities = 0;
    while (!found && (entityMatch = entityRe.exec(norm)) !== null) {
      if (++entities > 1000) return null;
      const context = norm.slice(
        Math.max(0, entityMatch.index - 32),
        entityMatch.index + entityMatch[0].length) + cand.b;
      work.total += context.length + 32;
      if (work.total > SPLIT_SCAN_MAX_WORK) return null;
      const normalized = normalizeForPolyglotScan(
        new TextEncoder().encode(context));
      if (polyglotPatternTest(normalized)) {
        found = true;
      }
    }
  }
  if (!seg._splitSearch) seg._splitSearch = new Map();
  seg._splitSearch.set(cacheKey, found);
  if (srcKey !== null) {
    let byCand = work.srcCache.get(srcKey);
    if (!byCand) { byCand = new Map(); work.srcCache.set(srcKey, byCand); }
    byCand.set(cacheKey, found);
  }
  return found;
}
/* Ứng viên nửa đầu cho một segment đích: xét mọi lựa chọn đầu
   đích (offset header/trường text), lấy 1152 ký tự chuẩn hóa
   đầu tiên bằng bộ quét xuyên tiền tố điều khiển/NUL/entity
   tab/null dài tùy ý và gộp chuỗi khoảng trắng chuẩn hóa
   dài tùy ý thành một space (không cắt 4096 byte thô như
   trước, tiền tố dài hơn cửa sổ thô không còn giấu được nửa
   sau mẫu). Đầu đích bị cắt giữa chuỗi chữ/ident của dạng
   hoàn thiện mẫu (tên handler/ident code dài vượt cửa sổ)
   được quét tiếp có trần công việc tới dấu phân cách quyết
   định ("=", "(", khoảng trắng kết thúc, chấm) qua bộ quét
   tiếp makeSplitHeadExtender; filler phá mẫu dừng quét ngay
   tại ký tự phá nên long-word lành không sinh ứng viên.
   Byte thô đã quét thật của mỗi lựa chọn, kể cả tiền tố bị
   gỡ/gộp và phần quét tiếp token dài, tính vào trần công
   việc tổng; vượt trần trả null fail-closed. Đầu đích giống
   hệt nhau giữa nhiều segment nhỏ dùng lại ứng viên đã tính
   (work.candCache, khóa kèm cờ quét tiếp). */
function splitDstCandidates(seg, work) {
  if (seg._splitCandidates !== undefined) return seg._splitCandidates;
  /* Segment nhỏ giống hệt nhau (hàng loạt segment chế lặp
     lại) dùng lại ứng viên: mọi lựa chọn đầu đích đều là hậu
     tố của các mảnh nguồn, nên độ dài từng lựa chọn + văn
     bản nguồn hạ chữ thường xác định đúng mọi đầu đích đã
     chuẩn hóa. Chi phí dựng khóa tính vào trần công việc. */
  let dstCacheKey = null;
  if (seg.srcLength <= 512) {
    let optionLengths = '';
    for (const option of seg.dstOptions) {
      let optionLength = 0;
      for (const part of option) optionLength += part.length;
      optionLengths += optionLength + '/';
    }
    dstCacheKey = optionLengths + '|' +
      latin1LowerFromParts(seg.srcParts);
    work.total += seg.srcLength + 64;
    if (work.total > SPLIT_SCAN_MAX_WORK) return null;
    const cached = work.dstCache.get(dstCacheKey);
    if (cached) {
      seg._splitCandidates = cached;
      return cached;
    }
  }
  const cands = [];
  const seenCand = new Set();
  const seenHead = new Set();
  for (const option of seg.dstOptions) {
    const extender = makeSplitHeadExtender();
    const scanned = normalizedHeadFromParts(option, 1152,
      SPLIT_SCAN_MAX_WORK - work.total - 256, extender.extendHead);
    if (!scanned) return null;
    work.total += scanned.raw + 256;
    const b = scanned.text;
    if (!b) continue;
    /* Cùng đầu 1152 ký tự nhưng phần quét tiếp khác nhau
       (token dài kết thúc bằng dấu quyết định khác nhau) cho
       ứng viên khác nhau: khóa khử trùng/cache kèm cờ quét
       tiếp, không chỉ đầu cắt. */
    const ext = extender.ext();
    const headKey = ext ? b + '\0' + ext.key : b;
    if (seenHead.has(headKey)) continue;
    seenHead.add(headKey);
    let headCands = work.candCache.get(headKey);
    if (!headCands) {
      headCands = splitCandidatesForHead(b, ext);
      work.candCache.set(headKey, headCands);
    }
    for (const cand of headCands) {
      const candKey = cand.b ? cand.key + '\0' + cand.b : cand.key;
      if (!seenCand.has(candKey)) {
        seenCand.add(candKey);
        cands.push(cand);
      }
    }
  }
  if (dstCacheKey) work.dstCache.set(dstCacheKey, cands);
  seg._splitCandidates = cands;
  return cands;
}
/* Quét mọi cặp nguồn -> đích mà mọi segment chen giữa đều
   trong suốt (số lượng tùy ý): đích j xét các nguồn từ
   segment ngay trước chuỗi trong suốt kết thúc tại j-1 tới
   j-1. Đích không có ứng viên (đầu lành) bỏ qua ngay nên
   chuỗi trong suốt dài lành không gây nổ cặp. Ngân sách
   segment tính trước: quá MAX_IMAGE_SEGMENTS segment
   metadata là fail-closed ngay, mỗi segment còn tính 128
   đơn vị công việc cố định vào trần tổng. Cặp (ứng viên,
   nguồn) đã kiểm âm tính cho một đích trước không kiểm lại
   cho đích sau khi khoảng nguồn của đích sau nằm trong
   khoảng đã kiểm, nên chuỗi trong suốt dài kèm nhiều đích
   có ứng viên không gây quét cặp bậc hai. */
function metadataSplitPattern(segs) {
  if (segs.length < 2) return false;
  if (segs.length > MAX_IMAGE_SEGMENTS) return true;
  const work = { total: segs.length * 128, searches: 0,
    candCache: new Map(), dstCache: new Map(), srcCache: new Map() };
  if (work.total > SPLIT_SCAN_MAX_WORK) return true;
  /* Segment không trong suốt gần nhất trước đích, cập nhật
     tuyến tính thay vì quét ngược chuỗi trong suốt cho mỗi
     đích (chuỗi dài + nhiều đích có ứng viên là bậc hai). */
  let lastNonTransparent = -1;
  for (let j = 1; j < segs.length; j++) {
    if (!segs[j - 1].transparent) lastNonTransparent = j - 1;
    const cands = splitDstCandidates(segs[j], work);
    if (!cands) return true; /* vượt trần: fail-closed */
    if (!cands.length) continue;
    const start = lastNonTransparent >= 0 ? lastNonTransparent : 0;
    for (const cand of cands) {
      /* Trạng thái đã kiểm âm tính gắn ngay trên ứng viên
         (ứng viên chỉ sống trong lượt quét này qua candCache). */
      let iStart = start;
      if (cand._checkedUpTo !== undefined &&
          start >= cand._checkedStart && cand._checkedUpTo > iStart) {
        iStart = cand._checkedUpTo;
      }
      for (let i = iStart; i < j; i++) {
        const src = segs[i];
        if (!src.srcLength) continue;
        work.total += 8;
        if (work.total > SPLIT_SCAN_MAX_WORK) return true;
        const found = splitCandidateInSrc(src, cand, work);
        if (found === null || found) return true;
      }
      cand._checkedStart = start;
      cand._checkedUpTo = j;
    }
  }
  return false;
}
/* Trích các luồng metadata/text để quét polyglot, bỏ qua entropy.
   Luồng chính: metadata thô nối liền (JPEG mọi APP0-APP15 + COM;
   PNG mọi chunk trừ IDAT/PLTE, gồm bản rõ đã giải nén của text/
   iCCP; WebP EXIF/XMP/ICCP/ANIM + sub-chunk metadata trong
   ANMF). Luồng phụ chống chẻ payload qua ranh giới: giá trị đã
   bỏ keyword/identifier nối giữa các chunk/segment (kể cả
   zTXt+tEXt, iCCP+tEXt, chunk lạ + tEXt, APP2/APP14 nối tiếp),
   keyword+language+translated+giá trị nối tiếp (PNG dựng ngay
   từ một text chunk, vì chẻ keyword/giá trị nằm trong một
   chunk zTXt/iTXt/iCCP đơn), mối nối đuôi thô/đầu segment
   JPEG (jpegBoundaryJoins) và quét chẻ mẫu tổng quát
   (metadataSplitPattern: hai nửa qua số lượng tùy ý segment/
   chunk trong suốt, nửa đầu kèm rác in được dài tùy ý trong
   nguồn, cho cả JPEG/PNG/WebP). Luồng giá trị nối chỉ dựng khi có
   từ hai mảnh metadata trở lên để ICC/text lớn không bị quét
   lặp thừa.
   FAIL-CLOSED: parse metadata lỗi, text/iCCP sai cấu trúc,
   không giải nén được hoặc vượt cap đều trả null -> file bị
   loại 400, không bao giờ trả luồng quét thiếu một phần. */
async function imageMetadataRegions(type, b) {
  const regions = [], values = [], fields = [], allValues = [], altValues = [];
  if (type === 'image/jpeg') {
    let metaSegments = 0, sawApp2Or14 = false;
    const segs = [];
    let off = 2;
    while (off < b.length) {
      if (off + 2 > b.length || b[off] !== 0xff) return null;
      let marker = b[off + 1];
      while (marker === 0xff && off + 2 < b.length) { off++; marker = b[off + 1]; }
      if (marker === 0xd9) { /* EOI */
        /* Mẫu chẻ qua chuỗi trong suốt tùy ý / rác dài trong
           nguồn: phát hiện hoặc vượt trần đều loại fail-closed. */
        if (metadataSplitPattern(segs)) return null;
        const streams = [regions];
        if (metaSegments > 1) {
          streams.push(values);
          if (sawApp2Or14) streams.push(altValues);
          const joins = jpegBoundaryJoins(segs);
          if (!joins) return null; /* mối nối vượt trần: fail-closed */
          if (joins.length) streams.push(joins);
        }
        return streams;
      }
      if (marker === 0x01) { off += 2; continue; } /* TEM */
      if (off + 4 > b.length) return null;
      const segLen = (b[off + 2] << 8) | b[off + 3];
      if (segLen < 2 || off + 2 + segLen > b.length) return null;
      const data = off + 4, end = off + 2 + segLen;
      if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) {
        const payload = b.subarray(data, end);
        regions.push(payload);
        metaSegments++;
        if (metaSegments > MAX_IMAGE_SEGMENTS) return null;
        if (marker === 0xe2 || marker === 0xee) sawApp2Or14 = true;
        const value = marker === 0xfe ? payload : jpegAppValue(marker, payload);
        values.push(value);
        altValues.push(marker === 0xfe ? payload : jpegAppAltValue(marker, payload));
        const fullStrip = payload.length - value.length;
        const headerLen = jpegHeaderLen(marker, payload, fullStrip);
        const dstOptions = [];
        for (let offset = 0; offset <= headerLen &&
            offset < payload.length; offset++) {
          dstOptions.push([payload.subarray(offset)]);
        }
        segs.push({ marker, payload, fullStrip, headerLen,
          srcParts: [payload], srcLength: payload.length,
          dstOptions, transparent: bytesWhitespaceOnly([value]) });
      }
      off = end;
      if (marker === 0xda) {
        /* Bỏ qua entropy tới marker segment kế tiếp/EOI. */
        let i = off;
        while (i + 1 < b.length) {
          if (b[i] !== 0xff) { i++; continue; }
          const m = b[i + 1];
          if (m === 0x00 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
          if (m === 0xff) { i++; continue; }
          break;
        }
        if (i + 1 >= b.length) return null;
        off = i;
      }
    }
    return null; /* hết file mà chưa EOI */
  }
  if (type === 'image/png') {
    const segs = [];
    let off = 8, sawIend = false;
    let textInflatedTotal = 0, iccpInflatedTotal = 0;
    let textChunks = 0, ancillaryChunks = 0;
    while (off + 12 <= b.length) {
      const len = ((b[off] << 24) | (b[off + 1] << 16) |
        (b[off + 2] << 8) | b[off + 3]) >>> 0;
      const chunk = String.fromCharCode(b[off + 4], b[off + 5], b[off + 6], b[off + 7]);
      const data = off + 8;
      if (data + len > b.length) return null;
      const payload = b.subarray(data, data + len);
      if (chunk === 'tEXt' || chunk === 'zTXt' ||
          chunk === 'iTXt' || chunk === 'iCCP') {
        const parsed = chunk === 'tEXt'
          ? parsePngTextChunkPlain(payload)
          : await parsePngTextChunk(chunk, payload);
        if (!parsed) return null;
        if (chunk === 'iCCP') {
          iccpInflatedTotal += parsed.inflated;
          if (iccpInflatedTotal > PNG_ICCP_MAX_INFLATED) return null;
        } else {
          textInflatedTotal += parsed.inflated;
          if (textInflatedTotal > PNG_TEXT_TOTAL_MAX_INFLATED) return null;
        }
        regions.push(payload, parsed.value);
        values.push(parsed.value);
        allValues.push(parsed.value);
        fields.push(...parsed.fields);
        textChunks++;
        /* Nguồn quét chẻ mẫu là các trường nối tiếp (keyword/
           language/translated/giá trị đã giải nén), đích xét
           đầu mỗi trường; trong suốt khi giá trị rỗng/điều
           khiển/khoảng trắng chuẩn hóa (keyword chen giữa
           không cứu được mẫu chẻ). */
        segs.push({
          srcParts: parsed.fields,
          srcLength: parsed.fields.reduce((n, f) => n + f.length, 0),
          dstOptions: parsed.fields.map((_, i) => parsed.fields.slice(i)),
          transparent: bytesWhitespaceOnly([parsed.value]),
        });
        if (segs.length > MAX_IMAGE_SEGMENTS) return null;
      } else if (chunk !== 'IDAT' && chunk !== 'PLTE') {
        regions.push(payload);
        if (chunk !== 'IHDR' && chunk !== 'IEND') {
          allValues.push(payload);
          ancillaryChunks++;
          segs.push({ srcParts: [payload], srcLength: payload.length,
            dstOptions: [[payload]],
            transparent: bytesWhitespaceOnly([payload]) });
          if (segs.length > MAX_IMAGE_SEGMENTS) return null;
        }
      }
      off += 12 + len;
      if (chunk === 'IEND') { sawIend = true; break; }
    }
    if (!sawIend) return null;
    if (metadataSplitPattern(segs)) return null;
    const streams = [regions];
    /* Fields dựng ngay từ MỘT text chunk: chẻ payload qua
       keyword/language/translated/giá trị trong một chunk
       zTXt/iTXt/iCCP đơn (keyword "<scr" + giá trị giải nén
       "ipt>...", translated "<scr" + text "ipt>...", tên
       profile "<scr" + profile "ipt>...") không lộ ở luồng thô
       (byte nén/NUL chen giữa) hay luồng giá trị (keyword bị
       bỏ), chỉ lộ khi nối các trường. Values nối chỉ cần khi
       từ hai chunk (một chunk giá trị đã nằm trong fields). */
    if (textChunks >= 1) streams.push(fields);
    if (textChunks > 1) streams.push(values);
    if (textChunks >= 1 && ancillaryChunks >= 1) streams.push(allValues);
    return streams;
  }
  if (type === 'image/webp') {
    const fourcc = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
    const segs = [];
    /* Segment quét chẻ mẫu WebP: đích xét mọi offset trong
       header (EXIF "Exif\0\0", ANIM 6 byte, ANMF 16 byte),
       trong suốt khi phần sau header rỗng/điều khiển/
       khoảng trắng chuẩn hóa. */
    const pushSeg = (payload, headerLen) => {
      const dstOptions = [];
      for (let offset = 0; offset <= headerLen &&
          offset < payload.length; offset++) {
        dstOptions.push([payload.subarray(offset)]);
      }
      segs.push({ srcParts: [payload], srcLength: payload.length,
        dstOptions,
        transparent: bytesWhitespaceOnly(
          [payload.subarray(Math.min(headerLen, payload.length))]) });
      return segs.length <= MAX_IMAGE_SEGMENTS;
    };
    const chunkHeaderLen = (chunk, payload) =>
      chunk === 'ANIM' ? 6
        : chunk === 'EXIF' && jpegStartsWith(payload, 'Exif\0\0') ? 6 : 0;
    let off = 12;
    while (off < b.length) {
      if (off + 8 > b.length) return null;
      const chunk = fourcc(off);
      const size = (b[off + 4] | (b[off + 5] << 8) |
        (b[off + 6] << 16) | (b[off + 7] << 24)) >>> 0;
      const data = off + 8;
      if (data + size > b.length) return null;
      if (['EXIF', 'XMP ', 'ICCP', 'ANIM'].includes(chunk)) {
        const payload = b.subarray(data, data + size);
        regions.push(payload);
        if (!pushSeg(payload, chunkHeaderLen(chunk, payload))) return null;
      } else if (chunk === 'ANMF') {
        if (size < 16) return null;
        regions.push(b.subarray(data, data + 16));
        if (!pushSeg(b.subarray(data, data + 16), 16)) return null;
        let sub = data + 16;
        const frameEnd = data + size;
        while (sub < frameEnd) {
          if (sub + 8 > frameEnd) return null;
          const subType = fourcc(sub);
          const subSize = (b[sub + 4] | (b[sub + 5] << 8) |
            (b[sub + 6] << 16) | (b[sub + 7] << 24)) >>> 0;
          if (sub + 8 + subSize > frameEnd) return null;
          if (!['VP8 ', 'VP8L', 'ALPH'].includes(subType)) {
            const payload = b.subarray(sub + 8, sub + 8 + subSize);
            regions.push(payload);
            if (!pushSeg(payload, chunkHeaderLen(subType, payload))) {
              return null;
            }
          }
          sub += 8 + subSize + (subSize % 2);
        }
        if (sub !== frameEnd && sub !== frameEnd + 1) return null;
      }
      off = data + size + (size % 2);
    }
    if (off !== b.length) return null;
    if (metadataSplitPattern(segs)) return null;
    return [regions];
  }
  return null;
}
function concatBytes(parts) {
  if (parts.length === 1) return parts[0];
  let total = 0;
  for (const part of parts) total += part.length;
  const joined = new Uint8Array(total);
  let pos = 0;
  for (const part of parts) {
    if (part.length) { joined.set(part, pos); pos += part.length; }
  }
  return joined;
}
async function validateImageStructure(type, b) {
  let dims = null;
  if (type === 'image/jpeg') dims = validateJpeg(b);
  else if (type === 'image/png') dims = await validatePng(b);
  else if (type === 'image/webp') dims = validateWebp(b);
  if (!dims) return null;
  /* Metadata không parse/giải nén trọn được -> loại file
     (fail-closed), không quét thiếu rồi cho qua. Ba luồng quét
     (thô/giá trị bỏ keyword/keyword+giá trị) chống payload chẻ
     qua ranh giới chunk/segment/keyword. */
  const streams = await imageMetadataRegions(type, b);
  if (!streams) return null;
  for (const stream of streams) {
    const text = normalizeForPolyglotScan(concatBytes(stream));
    if (polyglotPatternTest(text)) return null;
  }
  return dims;
}
function validateJpeg(b) {
  if (b.length < 32) return null;
  if (!(b[0] === 0xff && b[1] === 0xd8)) return null;
  const dqtTables = new Set(), dhtDc = new Set(), dhtAc = new Set();
  let width = 0, height = 0, components = null, sofMarker = 0;
  let sawSos = false, off = 2, segmentCount = 0;
  while (off < b.length) {
    if (++segmentCount > MAX_IMAGE_SEGMENTS) return null;
    if (b[off] !== 0xff) return null;
    let marker = b[off + 1];
    while (marker === 0xff && off + 2 < b.length) { off++; marker = b[off + 1]; }
    if (marker === 0x00 || marker === 0xd8) return null;
    if (marker === 0xd9) { /* EOI: phải đúng cuối file, đã có SOS */
      if (!sawSos || off + 2 !== b.length) return null;
      if (!width || !height || width > 20000 || height > 20000) return null;
      return { width, height };
    }
    if (marker === 0x01) { off += 2; continue; } /* TEM */
    if (marker >= 0xd0 && marker <= 0xd7) return null; /* RST ngoài entropy */
    if (off + 4 > b.length) return null;
    const segLen = (b[off + 2] << 8) | b[off + 3];
    if (segLen < 2 || off + 2 + segLen > b.length) return null;
    const data = off + 4, end = off + 2 + segLen;
    if (marker === 0xdb) { /* DQT: một hoặc nhiều bảng 64 hệ số */
      let p = data;
      while (p < end) {
        const pq = b[p] >> 4, tq = b[p] & 0x0f;
        if (pq > 1 || tq > 3) return null;
        p += 1 + 64 * (pq + 1);
        if (p > end) return null;
        dqtTables.add(tq);
      }
      if (p !== end || !dqtTables.size) return null;
    } else if (marker === 0xc4) { /* DHT: bảng Huffman DC/AC */
      let p = data;
      while (p < end) {
        const tc = b[p] >> 4, th = b[p] & 0x0f;
        if (tc > 1 || th > 3 || p + 17 > end) return null;
        let total = 0, kraft = 0;
        for (let i = 0; i < 16; i++) {
          total += b[p + 1 + i];
          kraft += b[p + 1 + i] / (1 << (i + 1));
        }
        if (!total || total > 256 || kraft > 1) return null;
        p += 17 + total;
        if (p > end) return null;
        (tc === 0 ? dhtDc : dhtAc).add(th);
      }
      if (p !== end) return null;
    } else if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (components) return null; /* hai SOF */
      if (segLen < 8) return null;
      if (b[data] !== 8) return null; /* precision 8 bit */
      height = (b[data + 1] << 8) | b[data + 2];
      width = (b[data + 3] << 8) | b[data + 4];
      const nf = b[data + 5];
      if (!width || !height || width > 20000 || height > 20000) return null;
      if (nf < 1 || nf > 4 || segLen !== 8 + 3 * nf) return null;
      components = new Map();
      for (let i = 0; i < nf; i++) {
        const id = b[data + 6 + 3 * i];
        const h = b[data + 7 + 3 * i] >> 4, v = b[data + 7 + 3 * i] & 0x0f;
        const tq = b[data + 8 + 3 * i];
        if (components.has(id) || h < 1 || h > 4 || v < 1 || v > 4) return null;
        components.set(id, { h, v, tq });
      }
      sofMarker = marker;
    } else if (marker >= 0xc3 && marker <= 0xcf && marker !== 0xc4 &&
        marker !== 0xc8 && marker !== 0xcc) {
      return null; /* SOF lossless/differential: không nhận */
    } else if (marker === 0xcc) {
      return null; /* arithmetic coding: không nhận */
    } else if (marker === 0xdd) { /* DRI */
      if (segLen !== 4) return null;
    } else if (marker === 0xda) { /* SOS + entropy scan */
      if (!components || !dqtTables.size || (!dhtDc.size && !dhtAc.size)) return null;
      for (const comp of components.values()) {
        if (!dqtTables.has(comp.tq)) return null;
      }
      const ns = b[data];
      if (ns < 1 || ns > 4 || segLen !== 6 + 2 * ns) return null;
      const ss = b[data + 1 + 2 * ns], se = b[data + 2 + 2 * ns];
      if (ss > 63 || se > 63) return null;
      for (let i = 0; i < ns; i++) {
        const id = b[data + 1 + 2 * i];
        const td = b[data + 2 + 2 * i] >> 4, ta = b[data + 2 + 2 * i] & 0x0f;
        if (!components.has(id)) return null;
        /* Baseline cần cả bảng DC+AC; progressive định nghĩa bảng
           giữa các scan nên scan DC (Ss=0) chỉ cần bảng DC, scan
           AC chỉ cần bảng AC. */
        if (sofMarker !== 0xc2 && (!dhtDc.has(td) || !dhtAc.has(ta))) return null;
        if (sofMarker === 0xc2 && ss === 0 && !dhtDc.has(td)) return null;
        if (sofMarker === 0xc2 && ss !== 0 && !dhtAc.has(ta)) return null;
      }
      /* Quét entropy: FF00 là byte FF nhồi, FFD0-D7 restart đúng
         thứ tự vòng, FF khác là marker segment kế tiếp/EOI. */
      let i = end, entropyBytes = 0, restartSeq = 0;
      while (i < b.length) {
        if (b[i] !== 0xff) { i++; entropyBytes++; continue; }
        if (i + 1 >= b.length) return null;
        const m = b[i + 1];
        if (m === 0x00) { i += 2; entropyBytes += 2; continue; }
        if (m === 0xff) { i++; continue; } /* fill byte */
        if (m >= 0xd0 && m <= 0xd7) {
          if (m !== 0xd0 + (restartSeq % 8)) return null;
          restartSeq++; i += 2; continue;
        }
        break;
      }
      if (i >= b.length) return null; /* entropy chạy hết file, thiếu EOI */
      /* Entropy tối thiểu: baseline mỗi block ít nhất ~2 bit
         (mã DC + EOB); progressive mỗi scan ít nhất vài byte. */
      let minEntropy = 1;
      if (sofMarker !== 0xc2) {
        const hMax = Math.max(...[...components.values()].map(c => c.h));
        const vMax = Math.max(...[...components.values()].map(c => c.v));
        let blocks = 0;
        for (const comp of components.values()) {
          blocks += Math.ceil(width * comp.h / hMax / 8) *
            Math.ceil(height * comp.v / vMax / 8);
        }
        minEntropy = Math.max(1, Math.floor(blocks / 4));
      }
      if (entropyBytes < minEntropy) return null;
      sawSos = true;
      off = i;
      continue;
    }
    /* APPn/COM/DNL/...: chỉ cần độ dài segment hợp lệ (đã kiểm). */
    off = end;
  }
  return null;
}
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function crc32(bytes, start, end) {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const PNG_MAX_INFLATED = 64 * 1024 * 1024;
async function inflateZlibCapped(bytes, maxOut) {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([bytes]).stream()
      .pipeThrough(new DecompressionStream('deflate'));
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxOut) { await reader.cancel().catch(() => {}); return null; }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let pos = 0;
    for (const chunk of chunks) { out.set(chunk, pos); pos += chunk.length; }
    return out;
  } catch { return null; }
}
async function validatePng(b) {
  if (b.length < 45) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!sig.every((v, i) => b[i] === v)) return null;
  const channelsByColor = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const bitDepthsByColor = {
    0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16],
  };
  let off = 8, width = 0, height = 0, bitDepth = 0, colorType = -1;
  let interlace = 0, sawPlte = false, idatParts = [], idatEnded = false;
  let first = true, chunkCount = 0;
  while (off + 12 <= b.length) {
    if (++chunkCount > MAX_IMAGE_SEGMENTS) return null;
    const len = ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>> 0;
    const type = String.fromCharCode(b[off + 4], b[off + 5], b[off + 6], b[off + 7]);
    if (!/^[A-Za-z]{4}$/.test(type)) return null;
    if (off + 12 + len > b.length) return null;
    const crcStored = ((b[off + 8 + len] << 24) | (b[off + 9 + len] << 16) |
      (b[off + 10 + len] << 8) | b[off + 11 + len]) >>> 0;
    if (crc32(b, off + 4, off + 8 + len) !== crcStored) return null;
    const data = off + 8;
    if (first && type !== 'IHDR') return null;
    if (type === 'IHDR') {
      if (!first || len !== 13) return null;
      width = ((b[data] << 24) | (b[data + 1] << 16) | (b[data + 2] << 8) | b[data + 3]) >>> 0;
      height = ((b[data + 4] << 24) | (b[data + 5] << 16) | (b[data + 6] << 8) | b[data + 7]) >>> 0;
      bitDepth = b[data + 8]; colorType = b[data + 9];
      if (!width || !height || width > 20000 || height > 20000) return null;
      if (!(colorType in channelsByColor)) return null;
      if (!bitDepthsByColor[colorType].includes(bitDepth)) return null;
      if (b[data + 10] !== 0 || b[data + 11] !== 0) return null;
      interlace = b[data + 12];
      if (interlace > 1) return null;
    } else if (type === 'PLTE') {
      /* PLTE đúng cấu trúc màu: duy nhất, trước IDAT, độ dài là
         bội số 3 (mỗi màu RGB 3 byte), không xuất hiện ở color
         type 0/4 (grayscale), số màu không vượt 2^bitDepth ở
         color type 3 (indexed: bitDepth 1/2/4/8 -> tối đa
         2/4/16/256 màu) và tối đa 256 màu ở color type còn lại
         (bảng gợi ý). Byte script nhét vào PLTE sai các điều
         kiện này bị loại tại đây. */
      if (sawPlte || idatParts.length) return null;
      if (colorType === 0 || colorType === 4) return null;
      if (len % 3 !== 0 || len === 0 || len > 768) return null;
      const maxEntries = colorType === 3 ? (1 << bitDepth) : 256;
      if (len / 3 > maxEntries) return null;
      sawPlte = true;
    } else if (type === 'IDAT') {
      if (idatEnded) return null; /* IDAT phải liên tiếp */
      idatParts.push(b.subarray(data, data + len));
    } else if (type !== 'IEND') {
      if (idatParts.length) idatEnded = true;
    }
    off += 12 + len;
    first = false;
    if (type === 'IEND') {
      if (len !== 0 || off !== b.length) return null; /* byte thừa sau đuôi */
      if (!idatParts.length || !width || !height) return null;
      if (colorType === 3 && !sawPlte) return null;
      /* Độ dài scanline kỳ vọng, kể cả interlace Adam7. */
      const channels = channelsByColor[colorType];
      const passes = interlace === 1
        ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4],
           [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]
        : [[0, 0, 1, 1]];
      const segments = [];
      let expected = 0;
      for (const [x0, y0, dx, dy] of passes) {
        const pw = width > x0 ? Math.ceil((width - x0) / dx) : 0;
        const ph = height > y0 ? Math.ceil((height - y0) / dy) : 0;
        if (!pw || !ph) continue;
        const rowBytes = Math.ceil(pw * channels * bitDepth / 8);
        segments.push({ rows: ph, stride: 1 + rowBytes });
        expected += ph * (1 + rowBytes);
      }
      if (expected > PNG_MAX_INFLATED) return null;
      const idatTotal = idatParts.reduce((sum, part) => sum + part.length, 0);
      const idat = new Uint8Array(idatTotal);
      let pos = 0;
      for (const part of idatParts) { idat.set(part, pos); pos += part.length; }
      const raw = await inflateZlibCapped(idat, expected);
      if (!raw || raw.length !== expected) return null;
      let cursor = 0;
      for (const segment of segments) {
        for (let row = 0; row < segment.rows; row++) {
          if (raw[cursor] > 4) return null; /* filter byte 0-4 */
          cursor += segment.stride;
        }
      }
      return { width, height };
    }
  }
  return null;
}
function webpChunkDims(chunk, b, data, size) {
  /* Trả {width,height} của chunk ảnh VP8/VP8L, null nếu header/
     dữ liệu tối thiểu không hợp lệ. */
  if (chunk === 'VP8L') {
    if (size < 10 || b[data] !== 0x2f) return null;
    const bits = (b[data + 1] | (b[data + 2] << 8) |
      (b[data + 3] << 16) | (b[data + 4] << 24)) >>> 0;
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >>> 14) & 0x3fff) + 1;
    const version = (bits >>> 29) & 0x07;
    if (version !== 0) return null;
    /* Sau header 5 byte phải còn dữ liệu Huffman/entropy thật,
       không phải đệm toàn 0. */
    let nonzero = false;
    for (let i = data + 5; i < data + size; i++) if (b[i] !== 0) { nonzero = true; break; }
    if (!nonzero) return null;
    return { width, height };
  }
  if (chunk === 'VP8 ') {
    if (size < 11) return null;
    const tag = (b[data] | (b[data + 1] << 8) | (b[data + 2] << 16)) >>> 0;
    const frameType = tag & 1, version = (tag >>> 1) & 0x07;
    const showFrame = (tag >>> 4) & 1, partSize = (tag >>> 5) & 0x7ffff;
    if (frameType !== 0 || version > 3 || !showFrame) return null;
    if (!(b[data + 3] === 0x9d && b[data + 4] === 0x01 && b[data + 5] === 0x2a)) return null;
    const width = (b[data + 6] | (b[data + 7] << 8)) & 0x3fff;
    const height = (b[data + 8] | (b[data + 9] << 8)) & 0x3fff;
    if (!width || !height) return null;
    /* First partition (partSize byte sau header 10 byte) phải nằm
       trọn trong chunk và còn ít nhất 1 byte token partition. */
    if (partSize < 1 || 10 + partSize >= size) return null;
    return { width, height };
  }
  return null;
}
function validateWebp(b) {
  if (b.length < 20) return null;
  const fourcc = (o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
  if (fourcc(0) !== 'RIFF' || fourcc(8) !== 'WEBP') return null;
  const riffSize = (b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0;
  if (riffSize !== b.length - 8) return null; /* size khớp, không đuôi thừa */
  /* Parse toàn bộ RIFF chunk: kích thước + byte đệm chẵn phải khớp
     đúng độ dài file, không chunk tràn/thừa. */
  const chunks = [];
  let off = 12;
  while (off < b.length) {
    if (chunks.length >= MAX_IMAGE_SEGMENTS) return null;
    if (off + 8 > b.length) return null;
    const type = fourcc(off);
    const size = (b[off + 4] | (b[off + 5] << 8) |
      (b[off + 6] << 16) | (b[off + 7] << 24)) >>> 0;
    const data = off + 8;
    if (data + size > b.length) return null;
    chunks.push({ type, size, data });
    off = data + size + (size % 2);
  }
  if (off !== b.length || !chunks.length) return null;
  const first = chunks[0];
  if (first.type === 'VP8 ' || first.type === 'VP8L') {
    if (chunks.length !== 1) return null; /* simple format: một chunk */
    const dims = webpChunkDims(first.type, b, first.data, first.size);
    if (!dims || dims.width > 20000 || dims.height > 20000) return null;
    return dims;
  }
  if (first.type !== 'VP8X' || first.size !== 10) return null;
  const flags = b[first.data];
  const width = (b[first.data + 4] | (b[first.data + 5] << 8) |
    (b[first.data + 6] << 16)) + 1;
  const height = (b[first.data + 7] | (b[first.data + 8] << 8) |
    (b[first.data + 9] << 16)) + 1;
  if (width > 20000 || height > 20000) return null;
  const animated = (flags & 0x02) !== 0;
  let imageDims = null, imageCount = 0;
  let segmentCount = chunks.length;
  for (const chunk of chunks.slice(1)) {
    if (chunk.type === 'VP8 ' || chunk.type === 'VP8L') {
      imageCount++;
      imageDims = webpChunkDims(chunk.type, b, chunk.data, chunk.size);
      if (!imageDims) return null;
    } else if (chunk.type === 'ANMF') {
      /* Frame động: header 16 byte rồi sub-chunk ảnh bên trong. */
      if (chunk.size < 16 + 8) return null;
      let sub = chunk.data + 16;
      const frameEnd = chunk.data + chunk.size;
      let frameDims = null;
      while (sub + 8 <= frameEnd) {
        if (++segmentCount > MAX_IMAGE_SEGMENTS) return null;
        const subType = fourcc(sub);
        const subSize = (b[sub + 4] | (b[sub + 5] << 8) |
          (b[sub + 6] << 16) | (b[sub + 7] << 24)) >>> 0;
        if (sub + 8 + subSize > frameEnd) return null;
        if (subType === 'VP8 ' || subType === 'VP8L') {
          frameDims = webpChunkDims(subType, b, sub + 8, subSize);
          if (!frameDims) return null;
        }
        sub += 8 + subSize + (subSize % 2);
      }
      if (!frameDims) return null;
      imageCount++;
      imageDims = frameDims;
    } else if (chunk.type === 'ALPH') {
      if (chunk.size < 2) return null;
    } else if (!['ICCP', 'EXIF', 'XMP ', 'ANIM'].includes(chunk.type)) {
      return null; /* chunk lạ trong VP8X */
    }
  }
  if (!imageCount || !imageDims) return null; /* VP8X header suông */
  if (!animated && (imageCount !== 1 ||
      imageDims.width !== width || imageDims.height !== height)) return null;
  return { width, height };
}
async function adminUpload(env, request) {
  const user = await currentUser(env, request, 'product.write');
  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (contentLength > UPLOAD_MAX_BYTES + 65536) {
    throw httpError(413, 'Ảnh vượt quá dung lượng tối đa 5MB.');
  }
  const contentType = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  let bytes, declaredType = contentType, fileName = '';
  if (contentType === 'multipart/form-data') {
    let form;
    try { form = await request.formData(); } catch {
      throw httpError(400, 'Dữ liệu upload không phải multipart hợp lệ.');
    }
    const file = form.get('file');
    if (!file || typeof file.arrayBuffer !== 'function') {
      throw httpError(400, 'Thiếu file ảnh (field "file").');
    }
    declaredType = String(file.type || '').split(';')[0].trim().toLowerCase();
    fileName = clean(file.name, 120);
    if (file.size > UPLOAD_MAX_BYTES) {
      throw httpError(413, 'Ảnh vượt quá dung lượng tối đa 5MB.');
    }
    bytes = new Uint8Array(await file.arrayBuffer());
  } else {
    bytes = new Uint8Array(await request.arrayBuffer());
  }
  if (!bytes.length) throw httpError(400, 'File ảnh trống.');
  if (bytes.length > UPLOAD_MAX_BYTES) {
    throw httpError(413, 'Ảnh vượt quá dung lượng tối đa 5MB.');
  }
  const spec = UPLOAD_TYPES[declaredType];
  if (!spec) {
    throw httpError(400, 'Chỉ nhận ảnh JPEG, PNG hoặc WebP (nhận được: ' +
      (declaredType || 'không rõ loại') + ').');
  }
  const dims = await validateImageStructure(declaredType, bytes);
  if (!dims) {
    throw httpError(400, 'Nội dung file không phải ảnh ' + declaredType +
      ' hợp lệ (cấu trúc/kích thước/đuôi file không đạt).');
  }
  if (!env.IMAGES || typeof env.IMAGES.put !== 'function') {
    throw httpError(501, 'Chưa cấu hình R2: gắn binding IMAGES cho Pages project rồi thử lại. Ảnh chưa được lưu.');
  }
  const key = 'products/' + new Date().toISOString().slice(0, 10) + '/' +
    crypto.randomUUID() + '.' + spec.ext;
  await env.IMAGES.put(key, bytes, {
    /* Content-Type cố định theo loại đã kiểm cấu trúc +
       disposition inline: trình duyệt hiển thị như ảnh, không
       sniff thành HTML/SVG. Header X-Content-Type-Options:
       nosniff không đặt được qua R2 put, phải thêm ở domain
       public bằng Transform Rule (xem README mục Upload). */
    httpMetadata: { contentType: declaredType, contentDisposition: 'inline' },
    customMetadata: { uploadedBy: user.email, originalName: fileName },
  });
  const publicBase = clean(env.IMAGES_PUBLIC_BASE_URL || env.R2_PUBLIC_BASE_URL || '', 300)
    .replace(/\/+$/, '');
  await audit(env, user.email, 'product.upload', key, bytes.length + ' bytes');
  return { key, contentType: declaredType, size: bytes.length,
    width: dims.width, height: dims.height,
    url: publicBase ? publicBase + '/' + key : null,
    publicBaseConfigured: !!publicBase,
    message: publicBase ? 'Đã tải ảnh lên R2.'
      : 'Đã lưu vào R2 nhưng chưa cấu hình IMAGES_PUBLIC_BASE_URL nên chưa có URL công khai.' };
}

/* ---------- Gợi ý tìm kiếm (giai đoạn 4) ---------- */
/* GET /api/suggest?q=&limit= — q tối thiểu 2 ký tự (ngắn hơn trả
   danh sách rỗng, không lỗi), limit mặc định 8, trần 20. Tìm theo
   tên/SKU sản phẩm/SKU variant ĐANG BÁN/thương hiệu và slug (slug
   bỏ dấu nên gõ không dấu vẫn khớp tên tiếng Việt), chỉ sản phẩm
   đang bán. Lọc ở JS trên tập sản phẩm active (đằng nào cũng phải
   tải tập này để dedupe slug trả về như SSR/bootstrap): khớp thêm
   slugify(name) nên sản phẩm legacy slug rỗng/lạ vẫn tìm không dấu
   qua tên, và includes() literal nên %/_/\ trong q không thành
   wildcard. Catalog rất lớn cần FTS/index riêng (chưa làm). */
async function suggestProducts(env, url) {
  const q = clean(url.searchParams.get('q'), 80);
  if (q.length < 2) return { items: [] };
  let limit = Number(url.searchParams.get('limit'));
  if (!Number.isInteger(limit) || limit < 1) limit = 8;
  limit = Math.min(limit, 20);
  /* q không có chữ/số nào (vd "%%", "__") thì không khớp theo slug:
     slugify() fallback "muc" sẽ khớp oan sản phẩm có "muc" trong slug. */
  const slugQ = /[\p{L}\p{N}]/u.test(q) ? slugify(q) : '';
  const qLower = q.toLowerCase();
  const all = await env.DB.prepare(
    `SELECT p.id,p.sku,p.name,p.slug,p.brand,p.price,p.sale_price,
       p.image_url,p.created_at,
       (SELECT MIN(v.price) FROM variants v
         WHERE v.product_id=p.id AND v.active<>0) AS min_variant_price
     FROM products p WHERE p.active=1 ORDER BY p.created_at,p.id`).all();
  const variantSkus = await env.DB.prepare(
    'SELECT id,product_id,sku,price FROM variants WHERE active<>0').all();
  const skusByProduct = new Map();
  const variantsByProduct = new Map();
  for (const v of variantSkus.results) {
    if (!skusByProduct.has(v.product_id)) skusByProduct.set(v.product_id, []);
    skusByProduct.get(v.product_id).push(String(v.sku || '').toLowerCase());
    if (!variantsByProduct.has(v.product_id)) variantsByProduct.set(v.product_id, []);
    variantsByProduct.get(v.product_id).push(v);
  }
  const flashSales = await loadFlashSales(env);
  const slugs = dedupeProductSlugs(all.results);
  const slugById = new Map(all.results.map((p, i) => [p.id, slugs[i]]));
  const has = (value) => String(value || '').toLowerCase().includes(qLower);
  const matched = all.results.filter((p) =>
    has(p.name) || has(p.sku) || has(p.brand) ||
    (slugQ && (String(p.slug || '').toLowerCase().includes(slugQ) ||
      slugify(p.name).includes(slugQ))) ||
    (skusByProduct.get(p.id) || []).some((sku) => sku.includes(qLower)));
  /* Tên bắt đầu bằng q lên trước, rồi tên A-Z, created_at, id —
     giữ thứ tự xếp hạng của bản SQL trước. */
  matched.sort((a, b) => {
    const rank = (p) => (String(p.name || '').toLowerCase()
      .startsWith(qLower) ? 0 : 1);
    return rank(a) - rank(b) ||
      String(a.name || '').toLowerCase()
        .localeCompare(String(b.name || '').toLowerCase()) ||
      String(a.created_at || '').localeCompare(String(b.created_at || '')) ||
      String(a.id).localeCompare(String(b.id));
  });
  return { items: matched.slice(0, limit).map((p) => ({
    id: p.id,
    slug: slugById.get(p.id) || slugify(p.slug || p.name),
    name: p.name,
    sku: p.sku || '',
    brand: p.brand || '',
    price: (() => {
      const vs = variantsByProduct.get(p.id) || [];
      if (vs.length) {
        return Math.min(...vs.map((v) => {
          const flash = flashForVariant(p.id, v, flashSales);
          return flash ? flash.price : v.price;
        }));
      }
      return p.min_variant_price != null ? p.min_variant_price
        : (p.sale_price > 0 ? p.sale_price : p.price);
    })(),
    imageUrl: safeImageUrl(p.image_url),
  })) };
}

/* ---------- Đánh giá sản phẩm (giai đoạn 4, migration4) ---------- */
function publicReview(r) {
  return { id: r.id, rating: r.rating, title: r.title || '',
    body: r.body || '', authorName: r.author_name || 'Khách hàng',
    createdAt: r.created_at || '' };
}
/* Danh sách công khai: chỉ review đã duyệt, kèm trung bình sao và
   số lượng tính trên TOÀN BỘ review đã duyệt (không chỉ trang
   hiện tại). Sản phẩm không tồn tại trả 404. */
async function listProductReviews(env, productId, url) {
  const product = await env.DB.prepare(
    'SELECT id FROM products WHERE id=?').bind(productId).first();
  if (!product) throw httpError(404, 'Không tìm thấy sản phẩm.');
  let limit = Number(url.searchParams.get('limit'));
  if (!Number.isInteger(limit) || limit < 1) limit = 20;
  limit = Math.min(limit, 50);
  let offset = Number(url.searchParams.get('offset'));
  if (!Number.isInteger(offset) || offset < 0) offset = 0;
  const agg = await env.DB.prepare(
    `SELECT COUNT(*) AS n, COALESCE(AVG(rating),0) AS avg_rating
     FROM reviews WHERE product_id=? AND status='approved'`)
    .bind(productId).first();
  const rows = await env.DB.prepare(
    `SELECT r.id,r.rating,r.title,r.body,r.created_at,
       COALESCE(NULLIF(u.name,''),'Khách hàng') AS author_name
     FROM reviews r LEFT JOIN users u ON u.email=r.user_id
     WHERE r.product_id=? AND r.status='approved'
     ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`)
    .bind(productId, limit, offset).all();
  const count = Number(agg.n || 0);
  return { productId, count,
    average: count ? Math.round(Number(agg.avg_rating) * 10) / 10 : 0,
    reviews: rows.results.map(publicReview) };
}
/* Tạo review: phải đăng nhập, đơn thuộc chính tài khoản, đã giao
   (delivered) và chứa sản phẩm. Mỗi đơn+sản phẩm một review
   (UNIQUE ở DB; trùng trả 409). Review mới ở trạng thái pending,
   chỉ hiện sau khi admin duyệt. */
async function createReview(env, request, data) {
  const user = await currentUser(env, request, null);
  const productId = optionalStringField(data, 'productId', 'Mã sản phẩm', 80);
  const orderCode = optionalStringField(data, 'orderCode', 'Mã đơn hàng', 40);
  const title = textField(data, 'title', 'Tiêu đề đánh giá', 120);
  const reviewBody = textField(data, 'body', 'Nội dung đánh giá', 2000);
  const ratingRaw = data ? data.rating : undefined;
  let rating;
  if (typeof ratingRaw === 'number' && Number.isInteger(ratingRaw)) rating = ratingRaw;
  else if (typeof ratingRaw === 'string' && /^[0-9]+$/.test(ratingRaw.trim())) {
    rating = Number(ratingRaw.trim());
  } else throw httpError(400, 'Điểm đánh giá phải là số nguyên từ 1 đến 5.');
  if (rating < 1 || rating > 5) {
    throw httpError(400, 'Điểm đánh giá phải là số nguyên từ 1 đến 5.');
  }
  if (!productId) throw httpError(400, 'Thiếu mã sản phẩm.');
  if (!orderCode) throw httpError(400, 'Thiếu mã đơn hàng để đối chiếu đã mua.');
  if (!reviewBody) throw httpError(400, 'Nội dung đánh giá không được để trống.');
  const product = await env.DB.prepare(
    'SELECT id FROM products WHERE id=?').bind(productId).first();
  if (!product) throw httpError(404, 'Không tìm thấy sản phẩm.');
  /* Một thông báo chung cho mọi trường hợp không đủ điều kiện để
     không lộ đơn của khách khác có tồn tại hay không. */
  const notEligible = () => httpError(403,
    'Chỉ khách có đơn đã giao chứa sản phẩm này mới đánh giá được.');
  const order = await env.DB.prepare(
    'SELECT code,order_status,items_json FROM orders WHERE code=? AND customer_email=?')
    .bind(orderCode, user.email).first();
  if (!order || order.order_status !== 'delivered') throw notEligible();
  const item = await env.DB.prepare(
    'SELECT id FROM order_items WHERE order_code=? AND product_id=? LIMIT 1')
    .bind(orderCode, productId).first();
  let inOrder = !!item;
  if (!inOrder) {
    /* Đơn cũ trước order_items: đối chiếu snapshot items_json. */
    try {
      const lines = JSON.parse(order.items_json || '[]');
      inOrder = Array.isArray(lines) &&
        lines.some((l) => l && String(l.id || '') === productId);
    } catch { inOrder = false; }
  }
  if (!inOrder) throw notEligible();
  const existing = await env.DB.prepare(
    'SELECT id,status FROM reviews WHERE order_code=? AND product_id=?')
    .bind(orderCode, productId).first();
  if (existing) {
    throw httpError(409, 'Đơn này đã đánh giá sản phẩm rồi (trạng thái: ' +
      existing.status + '). Mỗi đơn và sản phẩm chỉ đánh giá một lần.');
  }
  const rlKey = 'review:' + user.email;
  const reservation = await rateConsume(env, rlKey, 20, 3600);
  if (!reservation) throw rateLimitError();
  const id = crypto.randomUUID();
  try {
    await env.DB.prepare(
      `INSERT INTO reviews(id,product_id,user_id,order_code,rating,title,body,
         status,created_at,moderated_by,moderated_at)
       VALUES(?,?,?,?,?,?,?,'pending',?,'',NULL)`)
      .bind(id, productId, user.email, orderCode, rating, title,
        reviewBody, nowIso()).run();
  } catch (e) {
    await rateRefund(env, reservation);
    if (isUniqueError(e)) {
      throw httpError(409, 'Đơn này đã đánh giá sản phẩm rồi. Mỗi đơn và sản phẩm chỉ đánh giá một lần.');
    }
    throw e;
  }
  await audit(env, user.email, 'review.create', id,
    orderCode + ' / ' + productId + ' / ' + rating + ' sao');
  return { id, status: 'pending',
    message: 'Đã gửi đánh giá. Đánh giá sẽ hiện sau khi shop duyệt.' };
}
/* Quản trị review: quyền review.moderate (admin/owner). */
async function adminListReviews(env, request, url) {
  await currentUser(env, request, 'review.moderate');
  const status = clean(url.searchParams.get('status'), 20) || 'pending';
  if (!['pending', 'approved', 'rejected', 'all'].includes(status)) {
    throw httpError(400, 'Trạng thái lọc không hợp lệ: pending, approved, rejected hoặc all.');
  }
  const rows = await env.DB.prepare(
    `SELECT r.*, p.name AS product_name,
       COALESCE(NULLIF(u.name,''),'') AS author_name
     FROM reviews r
     LEFT JOIN products p ON p.id=r.product_id
     LEFT JOIN users u ON u.email=r.user_id
     ${status === 'all' ? '' : 'WHERE r.status=?'}
     ORDER BY r.created_at DESC, r.id DESC LIMIT 200`)
    .bind(...(status === 'all' ? [] : [status])).all();
  return rows.results.map((r) => ({
    id: r.id, productId: r.product_id, productName: r.product_name || '',
    userId: r.user_id, authorName: r.author_name || '',
    orderCode: r.order_code, rating: r.rating, title: r.title || '',
    body: r.body || '', status: r.status, createdAt: r.created_at || '',
    moderatedBy: r.moderated_by || '', moderatedAt: r.moderated_at || null,
  }));
}
async function adminModerateReview(env, request, id, data) {
  const user = await currentUser(env, request, 'review.moderate');
  const status = optionalStringField(data, 'status', 'Trạng thái duyệt', 20);
  if (!['approved', 'rejected', 'pending'].includes(status)) {
    throw httpError(400, 'Trạng thái duyệt không hợp lệ: approved, rejected hoặc pending.');
  }
  const res = await env.DB.prepare(
    'UPDATE reviews SET status=?,moderated_by=?,moderated_at=? WHERE id=?')
    .bind(status, user.email, nowIso(), id).run();
  if (!res.meta || res.meta.changes !== 1) {
    throw httpError(404, 'Không tìm thấy đánh giá.');
  }
  await audit(env, user.email, 'review.' + status, id, '');
  return { ok: true, id, status };
}

/* ---------- Webhook thanh toán generic (giai đoạn 5) ----------
   POST /api/payments/webhook — hợp đồng trung lập nhà cung cấp
   (không gắn VNPay/MoMo/SePay hay bất kỳ provider cụ thể nào):
   header X-Signature là HMAC-SHA256 hex (chấp nhận tiền tố
   "sha256=") ký trên RAW BODY bằng secret env
   PAYMENT_WEBHOOK_SECRET. Chưa cấu hình secret -> 503 (không tự
   bịa), sai/thiếu chữ ký -> 401. Payload JSON:
   { txnId, orderCode, amount, status: paid|failed|refunded }
   amount là số nguyên VND phải khớp orders.total (riêng refunded
   của đơn tổng 0đ nhận amount=0 để hoàn thẻ/điểm): lệch -> 409,
   không cập nhật gì, ghi audit. Idempotent theo txnId nhờ bảng
   payment_webhooks (txn_id PRIMARY KEY): gửi lại cùng txnId +
   cùng payload -> 200 duplicate:true, không cập nhật/audit lần
   hai; cùng txnId nhưng payload khác -> 409. Máy trạng thái:
   paid chỉ khi chưa paid/refunded/hủy (đã paid -> ignored, đã
   refunded/hủy -> 409 không chiếm txnId); failed chỉ khi unpaid
   và đơn chưa hủy (còn lại ignored, không đụng payments);
   refunded chỉ khi paid (đã refunded -> ignored, chưa paid ->
   409 không chiếm txnId); refunded là trạng thái cuối. Cập nhật
   bằng UPDATE có điều kiện trạng thái + kiểm meta.changes trong
   một batch nên paid/failed song song không hạ đơn đã paid. */
async function hmacSha256Hex(secret, text) {
  const key = await crypto.subtle.importKey('raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key,
    new TextEncoder().encode(text));
  return bytesToHex(new Uint8Array(sig));
}
async function paymentWebhook(env, request) {
  const secret = env && typeof env.PAYMENT_WEBHOOK_SECRET === 'string'
    ? env.PAYMENT_WEBHOOK_SECRET : '';
  if (!secret) {
    throw httpError(503,
      'Chưa cấu hình PAYMENT_WEBHOOK_SECRET trên Cloudflare Pages nên webhook thanh toán chưa bật.');
  }
  const rawBody = await request.text();
  const signature = clean(request.headers.get('X-Signature'), 200)
    .replace(/^sha256=/i, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(signature) ||
      !await timingSafeEqualStr(signature,
        await hmacSha256Hex(secret, rawBody))) {
    throw httpError(401, 'Chữ ký webhook không hợp lệ.');
  }
  let payload;
  try { payload = JSON.parse(rawBody); } catch {
    throw httpError(400, 'Payload webhook không phải JSON hợp lệ.');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw httpError(400, 'Payload webhook phải là một object JSON.');
  }
  const txnRaw = payload.txnId;
  const txnId = (typeof txnRaw === 'string' ||
      (typeof txnRaw === 'number' && Number.isFinite(txnRaw)))
    ? String(txnRaw).trim() : '';
  if (!txnId || txnId.length > 120) {
    throw httpError(400, 'txnId phải là chuỗi 1-120 ký tự.');
  }
  const orderCode = optionalStringField(payload, 'orderCode', 'Mã đơn', 40);
  if (!orderCode) throw httpError(400, 'Thiếu orderCode.');
  const amountRaw = payload.amount;
  const amount = (typeof amountRaw === 'number' &&
      Number.isInteger(amountRaw)) ? amountRaw
    : (typeof amountRaw === 'string' && /^[0-9]+$/.test(amountRaw.trim())
      ? Number(amountRaw.trim()) : NaN);
  if (!Number.isInteger(amount) || amount < 0) {
    throw httpError(400, 'amount phải là số nguyên VND không âm.');
  }
  const status = optionalStringField(payload, 'status', 'Trạng thái', 20);
  if (!['paid', 'failed', 'refunded'].includes(status)) {
    throw httpError(400, 'status chỉ nhận paid, failed hoặc refunded.');
  }
  const order = await env.DB.prepare('SELECT * FROM orders WHERE code=?')
    .bind(orderCode).first();
  if (!order) {
    await audit(env, 'payment-webhook', 'payment.webhook.unknown_order',
      orderCode, 'txn=' + txnId + ' amount=' + amount);
    throw httpError(404, 'Không tìm thấy đơn ' + orderCode + '.');
  }
  /* Đơn 0đ (thẻ quà/điểm phủ hết): webhook refunded amount=0 là
     đường hoàn thẻ/điểm sau delivered (delivered không hủy
     được). amount=0 cho mọi trường hợp khác vẫn 400 như cũ. */
  if (amount === 0 &&
      !(status === 'refunded' && Number(order.total) === 0)) {
    throw httpError(400,
      'amount phải là số nguyên VND lớn hơn 0 (chỉ webhook ' +
      'refunded của đơn tổng 0đ mới nhận amount=0).');
  }
  /* Claim 'processing' kẹt của chính txn này mà webhook rơi vào
     409 pre-check (lệch tiền/trạng thái cuối) hoặc 409 trùng
     txn khác payload: 409 không chiếm txn nên claim kẹt phải
     được nhả, không treo processing vĩnh viễn chờ takeover
     không bao giờ tới (pre-check chạy trước đường claim).
     Claim khớp payload nhả theo đúng cổng takeover (chưa qua
     cổng audit processed_at NULL, hoặc cổng đã quá 60s);
     claim khác payload chỉ nhả khi đã kẹt cũ thật (cổng quá
     60s, hoặc chưa qua cổng mà created_at quá 60s) để không
     xóa claim của lượt gốc còn sống đang xử lý payload khác.
     Claim đã chốt processed/ignored không đụng.
     Cổng xét theo epoch parse từ timestamp, không so chuỗi:
     mốc offset +07 cũ 2h vẫn là cũ, mốc -05 gần/tương lai vẫn
     là claim sống (so chuỗi ISO lệch offset từng nhả/giữ ngược).
     processed_at NULL/rỗng = chưa qua cổng audit; mốc không
     rỗng mà không khớp định dạng chặt (vd 'khong-phai-ngay',
     ngày không tồn tại 2026-11-31/2026-02-30, phi ISO
     'Jan 5 2026'/'2026/01/03'/'0') không chứng minh được claim
     đã chết nên giữ nguyên, không xóa/giành claim có thể còn
     sống — Date.parse lỏng từng lăn 31/11 sang 01/12 và parse
     cả chuỗi phi ISO thành mốc cũ nên tuyệt đối không dùng.
     Chỉ nhận ISO đầy đủ YYYY-MM-DD[Tt ]HH:MM[:SS[.fraction]]
     kèm Z/z hoặc offset ±HH:MM/±HHMM hợp lệ (tối đa +14:00,
     tối thiểu -12:00; offset chỉ giờ ±HH không nhận), hoặc
     space-legacy 'YYYY-MM-DD HH:MM[:SS]' không offset hiểu là
     UTC; ngày/tháng/giờ/phút/giây phải tồn tại thật kể cả năm
     nhuận. created_at hỏng/rỗng ở đường khác payload cũng
     không chứng minh kẹt cũ nên giữ. Xóa/giành kèm guard đúng
     created_at/processed_at vừa đọc để lượt đồng thời đổi
     claim thì không xóa/ghi đè claim mới. */
  const claimEpochMs = (value) => {
    if (value == null) return null;
    const text = String(value).trim();
    if (!text) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})([Tt ])(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?([Zz]|[+-]\d{2}:?\d{2})?$/
      .exec(text);
    if (!m) return NaN;
    const [, yS, moS, dS, , hS, miS, sS, fracS, tzS] = m;
    const y = Number(yS), mo = Number(moS), d = Number(dS);
    const h = Number(hS), mi = Number(miS), s = Number(sS || 0);
    if (mo < 1 || mo > 12 || h > 23 || mi > 59 || s > 59) {
      return NaN;
    }
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30,
      31, 30, 31][mo - 1];
    if (d < 1 || d > dim) return NaN;
    let offsetMin = 0;
    if (tzS && !/^[Zz]$/.test(tzS)) {
      const sign = tzS[0] === '-' ? -1 : 1;
      const digits = tzS.slice(1).replace(':', '');
      const oh = Number(digits.slice(0, 2));
      const om = Number(digits.slice(2, 4));
      if (om > 59) return NaN;
      offsetMin = sign * (oh * 60 + om);
      if (offsetMin > 14 * 60 || offsetMin < -12 * 60) return NaN;
    }
    const ms = fracS
      ? Number((fracS + '000').slice(0, 3)) : 0;
    const dt = new Date(0);
    dt.setUTCFullYear(y, mo - 1, d);
    dt.setUTCHours(h, mi, s, ms);
    return dt.getTime() - offsetMin * 60000;
  };
  const claimGateStale = (claim) => {
    const raw = claim ? claim.processed_at : null;
    const empty = raw == null || String(raw).trim() === '';
    const gateMs = empty ? null : claimEpochMs(raw);
    return { empty,
      stale: Number.isFinite(gateMs) &&
        gateMs <= Date.now() - 60000,
      createdStale: Number.isFinite(claimEpochMs(
          claim ? claim.created_at : null)) &&
        claimEpochMs(claim.created_at) <= Date.now() - 60000 };
  };
  const releaseStuckClaim = async () => {
    const claim = await env.DB.prepare(
      'SELECT * FROM payment_webhooks WHERE txn_id=?')
      .bind(txnId).first();
    if (!claim || claim.result !== 'processing') return;
    const matched = claim.order_code === orderCode &&
      Number(claim.amount) === amount && claim.status === status;
    const gate = claimGateStale(claim);
    const releasable = gate.empty
      ? (matched || gate.createdStale) : gate.stale;
    if (!releasable) return;
    await env.DB.prepare(
      `DELETE FROM payment_webhooks WHERE txn_id=?
         AND result='processing' AND order_code=? AND amount=?
         AND status=? AND created_at IS ? AND processed_at IS ?`)
      .bind(txnId, claim.order_code, claim.amount, claim.status,
        claim.created_at, claim.processed_at).run();
  };
  if (amount !== Number(order.total)) {
    /* Lệch tiền: tuyệt đối không cập nhật payments/orders, không
       chiếm txnId (provider sửa số tiền gửi lại cùng txn vẫn xử
       lý được), chỉ ghi audit để đối soát tay. */
    await audit(env, 'payment-webhook', 'payment.webhook.amount_mismatch',
      orderCode, 'txn=' + txnId + ' expected=' + order.total +
        ' got=' + amount + ' status=' + status);
    await releaseStuckClaim();
    throw httpError(409, 'Số tiền webhook (' + amount +
      ') không khớp tổng đơn (' + order.total + ').');
  }
  if (status === 'paid' && (order.order_status === 'cancelled' ||
      order.payment_status === 'cancelled')) {
    await audit(env, 'payment-webhook', 'payment.webhook.cancelled_order',
      orderCode, 'txn=' + txnId + ' amount=' + amount);
    await releaseStuckClaim();
    throw httpError(409, 'Đơn đã hủy, không ghi nhận thanh toán được.');
  }
  if (status === 'paid' && order.payment_status === 'refunded') {
    /* refunded là trạng thái cuối: paid txn mới không hồi sinh đơn
       đã hoàn tiền, 409 và không chiếm txnId. */
    await audit(env, 'payment-webhook',
      'payment.webhook.paid_after_refund',
      orderCode, 'txn=' + txnId + ' amount=' + amount);
    await releaseStuckClaim();
    throw httpError(409,
      'Đơn đã hoàn tiền, không ghi nhận thanh toán lại được.');
  }
  if (status === 'refunded' && order.payment_status !== 'paid' &&
      order.payment_status !== 'refunded') {
    await audit(env, 'payment-webhook', 'payment.webhook.refund_unpaid',
      orderCode, 'txn=' + txnId + ' amount=' + amount);
    await releaseStuckClaim();
    throw httpError(409, 'Đơn chưa thanh toán, không hoàn tiền được.');
  }
  /* Xử lý giao dịch sau khi đã chiếm claim (claim mới) hoặc
     giành quyền heal claim 'processing' kẹt (duplicate cùng
     txn, xem đường claim bên dưới): cùng một máy trạng thái
     nguyên tử cho mọi trạng thái paid/failed/refunded, một mốc
     `at` duy nhất xuyên orders/payments/audit/extras/claim.
     takeover=true là duplicate heal: đích đã đạt thì chốt
     processed (không ignored) và không audit trùng nếu lượt
     gốc đã audit trước khi kẹt. */
  /* Mốc họ giao dịch của một claim refund đang processing:
     processed_at là mốc cổng audit của lượt gốc hoặc mốc heal
     của duplicate takeover giành quyền (claim kẹt cũ heal mốc
     mới, không phải created_at cũ của claim); chưa qua cổng
     mà claim còn gần thì created_at là mốc giao dịch gốc.
     Claim kẹt cũ chưa ai giành cổng/mốc hỏng/tương lai xa thì
     chưa có mốc thắng, trả null để caller dùng mốc heal của
     chính lượt này, tuyệt đối không lùi extras về created_at
     cũ tách họ timestamp khỏi orders/audit mốc heal. */
  const claimFamilyAt = (claim) => {
    if (!claim) return null;
    const now = nowIso();
    /* Mốc cổng hỏng ngày/phi ISO không phải mốc thắng: xét
       bằng parser chặt như cổng claim, không Date.parse lỏng
       lăn ngày không tồn tại thành mốc họ giao dịch. */
    const processedMs = claimEpochMs(claim.processed_at);
    if (Number.isFinite(processedMs) &&
        processedMs <= Date.parse(now) + FAMILY_AT_WINDOW_MS) {
      return claim.processed_at;
    }
    const createdMs = claimEpochMs(claim.created_at);
    return Number.isFinite(createdMs) &&
        Math.abs(Date.parse(now) - createdMs) <=
          FAMILY_AT_WINDOW_MS ? claim.created_at : null;
  };
  const processClaim = async (at, duplicate, takeover) => {
  try {
    /* Máy trạng thái nguyên tử (chống race paid+failed song song
       hạ đơn đã paid): một batch gồm (1) UPDATE orders có điều
       kiện trạng thái — paid chỉ khi chưa paid/refunded/hủy,
       failed chỉ khi unpaid và đơn chưa hủy, refunded chỉ khi
       paid; (2) UPDATE payments có điều kiện trạng thái payments
       + EXISTS trạng thái đích của orders, nên request thua race
       không ghi đè payments của request thắng; (3) INSERT payments
       chỉ khi chưa có dòng nào và orders đã ở trạng thái đích.
       Kiểm meta.changes: cổng orders qua + payments ghi được là
       processed; changes=0 phân loại theo trạng thái tươi —
       ignored (paid khi đã paid, failed khi paid/refunded/đơn hủy,
       refunded khi đã refunded) hoặc 409 nhả claim (paid khi đơn
       hủy/đã refunded, refunded khi chưa paid). refunded là trạng
       thái cuối, không đường nào ra. */
    let orderStmt, payStmt, insertStmt, healStmt, targetStatus;
    if (status === 'paid') {
      targetStatus = 'paid';
      orderStmt = env.DB.prepare(
        `UPDATE orders SET payment_status='paid',paid_at=?,
           updated_at=?,updated_by='payment-webhook' WHERE code=?
           AND payment_status NOT IN ('paid','refunded','cancelled')
           AND order_status<>'cancelled'`)
        .bind(at, at, orderCode);
      /* Hòa giải payments legacy lệch + một mốc gốc paid_at
         duy nhất mọi phía. Mốc gốc sau orderStmt trong cùng
         batch: orders.paid_at (mốc webhook khi vừa chuyển
         unpaid->paid, mốc gốc khi đơn đã paid sẵn), thiếu thì
         paid_at non-null đầu tiên của payments (orders NULL +
         payments sentinel không bị ghi đè mốc webhook), thiếu
         cả hai mới mốc webhook. Mọi dòng payments sang paid
         cùng mốc gốc, kể cả dòng đã paid mà paid_at NULL/lệch
         (heal thật thì processed, đã khớp mốc gốc thì không
         ghi nên vẫn ignored); transaction_ref chỉ ghi cho
         dòng đổi trạng thái. Cổng EXISTS orders paid trong
         cùng batch chặn hồi sinh payments khi đơn đã
         refunded/hủy bởi giao dịch thắng race. healStmt dưới
         chốt orders.paid_at NULL về cùng mốc gốc sau khi
         payments đã đồng bộ. */
      const paidRootAt = `COALESCE(
             (SELECT paid_at FROM orders
              WHERE code=payments.order_code),
             (SELECT paid_at FROM payments p2
              WHERE p2.order_code=payments.order_code
                AND p2.paid_at IS NOT NULL ORDER BY p2.id LIMIT 1),
             ?)`;
      payStmt = env.DB.prepare(
        `UPDATE payments SET status='paid',
           paid_at=${paidRootAt},
           transaction_ref=CASE WHEN status<>'paid' THEN ?
             ELSE transaction_ref END
         WHERE order_code=?
           AND EXISTS(SELECT 1 FROM orders WHERE code=?
             AND payment_status='paid')
           AND (status<>'paid' OR paid_at IS NOT ${paidRootAt})`)
        .bind(at, txnId, orderCode, orderCode, at);
      /* Heal đơn đã paid legacy chưa có dòng payments: dòng tạo
         mới lấy orders.paid_at GỐC như đường refunded, không
         mốc webhook làm payments.paid_at lệch orders.paid_at;
         created_at vẫn mốc giao dịch. Đơn vừa chuyển
         unpaid->paid thì orderStmt trong cùng batch đã đặt
         orders.paid_at=at nên COALESCE cho đúng at. */
      insertStmt = env.DB.prepare(
        `INSERT INTO payments(order_code,provider,amount,status,
           transaction_ref,created_at,paid_at)
         SELECT ?,'webhook',?,'paid',?,?,COALESCE(
           (SELECT paid_at FROM orders WHERE code=?),?)
         WHERE NOT EXISTS(SELECT 1 FROM payments WHERE order_code=?)
           AND EXISTS(SELECT 1 FROM orders WHERE code=?
             AND payment_status='paid')`)
        .bind(orderCode, amount, txnId, at, orderCode, at,
          orderCode, orderCode);
      /* Đơn paid legacy paid_at NULL: heal orders.paid_at từ
         dòng payments (gốc) hoặc mốc webhook, không để
         orders/payments lệch một phía NULL. Chỉ khi orders
         còn paid sau batch nên không hồi sinh đơn refunded. */
      healStmt = env.DB.prepare(
        `UPDATE orders SET paid_at=COALESCE(
           (SELECT paid_at FROM payments WHERE order_code=?
             AND paid_at IS NOT NULL ORDER BY id LIMIT 1),?)
         WHERE code=? AND payment_status='paid'
           AND paid_at IS NULL`)
        .bind(orderCode, at, orderCode);
    } else if (status === 'failed') {
      targetStatus = 'unpaid';
      orderStmt = env.DB.prepare(
        `UPDATE orders SET payment_status='unpaid',
           updated_at=?,updated_by='payment-webhook' WHERE code=?
           AND payment_status='unpaid'
           AND order_status<>'cancelled'`)
        .bind(at, orderCode);
      payStmt = env.DB.prepare(
        `UPDATE payments SET status='failed',transaction_ref=?
         WHERE order_code=?
           AND status NOT IN ('paid','refunded','cancelled')
           AND EXISTS(SELECT 1 FROM orders WHERE code=?
             AND payment_status='unpaid'
             AND order_status<>'cancelled')`)
        .bind(txnId, orderCode, orderCode);
      insertStmt = env.DB.prepare(
        `INSERT INTO payments(order_code,provider,amount,status,
           transaction_ref,created_at,paid_at)
         SELECT ?,'webhook',?,'failed',?,?,NULL
         WHERE NOT EXISTS(SELECT 1 FROM payments WHERE order_code=?)
           AND EXISTS(SELECT 1 FROM orders WHERE code=?
             AND payment_status='unpaid'
             AND order_status<>'cancelled')`)
        .bind(orderCode, amount, txnId, at, orderCode, orderCode);
    } else { /* refunded: paid_at giữ nguyên làm mốc đã từng trả */
      targetStatus = 'refunded';
      /* Hủy tay đồng thời đã cancelled + updated_at=mốc hủy mà
         payment còn paid (webhook chen giữa hủy): refund là
         nửa còn lại của cùng họ nên giữ nguyên
         updated_at/updated_by mốc hủy còn gần, không ghi đè
         mốc webhook tách họ. Refund thường/legacy hủy từ lâu
         vẫn updated_at=mốc webhook. */
      const familyThreshold = new Date(
        Date.parse(at) - FAMILY_AT_WINDOW_MS).toISOString();
      orderStmt = env.DB.prepare(
        `UPDATE orders SET payment_status='refunded',
           updated_at=CASE WHEN order_status='cancelled'
             AND updated_at>=? THEN updated_at ELSE ? END,
           updated_by=CASE WHEN order_status='cancelled'
             AND updated_at>=? THEN updated_by
             ELSE 'payment-webhook' END
         WHERE code=? AND payment_status='paid'`)
        .bind(familyThreshold, at, familyThreshold, orderCode);
      /* paid_at gốc giữ nguyên: dòng payments sẵn có lỡ
         paid_at NULL thì lấy orders.paid_at; chưa có dòng
         payments nào thì dòng tạo mới cũng lấy orders.paid_at
         gốc (không NULL mất mốc đã từng trả), created_at là
         mốc giao dịch refund `at`. */
      /* Hòa giải payments legacy lệch + một mốc gốc paid_at
         duy nhất mọi phía như đường paid: orders.paid_at gốc,
         thiếu thì paid_at non-null đầu tiên của payments
         (orders NULL + payments sentinel giữ sentinel, không
         mất mốc đã trả), không phía nào có mốc thì giữ NULL
         (không bịa mốc refund thành mốc đã trả). Mọi dòng
         payments sang refunded cùng mốc gốc, kể cả dòng đã
         refunded mà paid_at NULL/lệch; đã khớp thì không ghi
         nên vẫn ignored. Cổng EXISTS orders refunded trong
         cùng batch giữ nguyên tính nguyên tử race. healStmt
         dưới chốt orders.paid_at NULL về cùng mốc gốc. */
      const refundRootAt = `COALESCE(
             (SELECT paid_at FROM orders
              WHERE code=payments.order_code),
             (SELECT paid_at FROM payments p2
              WHERE p2.order_code=payments.order_code
                AND p2.paid_at IS NOT NULL ORDER BY p2.id LIMIT 1))`;
      payStmt = env.DB.prepare(
        `UPDATE payments SET status='refunded',
           transaction_ref=CASE WHEN status<>'refunded' THEN ?
             ELSE transaction_ref END,
           paid_at=COALESCE(${refundRootAt},paid_at)
         WHERE order_code=?
           AND EXISTS(SELECT 1 FROM orders WHERE code=?
             AND payment_status='refunded')
           AND (status<>'refunded' OR (${refundRootAt} IS NOT NULL
             AND paid_at IS NOT ${refundRootAt}))`)
        .bind(txnId, orderCode, orderCode);
      healStmt = env.DB.prepare(
        `UPDATE orders SET paid_at=
           (SELECT paid_at FROM payments WHERE order_code=?
             AND paid_at IS NOT NULL ORDER BY id LIMIT 1)
         WHERE code=? AND payment_status='refunded'
           AND paid_at IS NULL
           AND EXISTS(SELECT 1 FROM payments WHERE order_code=?
             AND paid_at IS NOT NULL)`)
        .bind(orderCode, orderCode, orderCode);
      insertStmt = env.DB.prepare(
        `INSERT INTO payments(order_code,provider,amount,status,
           transaction_ref,created_at,paid_at)
         SELECT ?,'webhook',?,'refunded',?,?,
           (SELECT paid_at FROM orders WHERE code=?)
         WHERE NOT EXISTS(SELECT 1 FROM payments WHERE order_code=?)
           AND EXISTS(SELECT 1 FROM orders WHERE code=?
             AND payment_status='refunded')`)
        .bind(orderCode, amount, txnId, at, orderCode, orderCode,
          orderCode);
    }
    const [orderRes, payRes, insertRes, healRes] =
      await runBatch(env,
        [orderStmt, payStmt, insertStmt, healStmt].filter(Boolean));
    const changesOf = (r) => (r && r.meta ? Number(r.meta.changes) : 0);
    const orderChanges = changesOf(orderRes);
    const payChanges = changesOf(payRes) + changesOf(insertRes) +
      changesOf(healRes);
    let ignored = false;
    let paymentStatus = targetStatus;
    /* Chuyển trạng thái orders thật (paid/refunded; failed là
       unpaid->unpaid không tính) hoặc hòa giải được payments
       legacy lệch đều là processed, kể cả khi phía còn lại đã
       ở đích từ trước (order paid + payments cancelled ->
       refunded; order unpaid + payments refunded -> paid;
       order chuyển mà payments đã đúng đích). Chỉ khi không
       phía nào đổi mới ignored. */
    const orderTransitioned = orderChanges === 1 &&
      status !== 'failed';
    let freshAfter = null;
    if (orderChanges !== 1 || payChanges === 0) {
      const fresh = await env.DB.prepare(
        'SELECT * FROM orders WHERE code=?').bind(orderCode).first();
      freshAfter = fresh;
      const current = fresh ? fresh.payment_status : order.payment_status;
      paymentStatus = current;
      if (orderChanges !== 1 && payChanges === 0 &&
          status === 'paid' &&
          (current === 'cancelled' ||
           (fresh && fresh.order_status === 'cancelled'))) {
        await audit(env, 'payment-webhook',
          'payment.webhook.cancelled_order',
          orderCode, 'txn=' + txnId + ' amount=' + amount);
        throw httpError(409,
          'Đơn đã hủy, không ghi nhận thanh toán được.');
      }
      if (orderChanges !== 1 && payChanges === 0 &&
          status === 'paid' && current === 'refunded') {
        await audit(env, 'payment-webhook',
          'payment.webhook.paid_after_refund',
          orderCode, 'txn=' + txnId + ' amount=' + amount);
        throw httpError(409,
          'Đơn đã hoàn tiền, không ghi nhận thanh toán lại được.');
      }
      if (orderChanges !== 1 && status === 'refunded' &&
          current !== 'paid' && current !== 'refunded') {
        await audit(env, 'payment-webhook',
          'payment.webhook.refund_unpaid',
          orderCode, 'txn=' + txnId + ' amount=' + amount);
        throw httpError(409,
          'Đơn chưa thanh toán, không hoàn tiền được.');
      }
      /* Còn lại là ignored khi không phía nào đổi: trạng thái
         đích đã đạt từ txn khác, failed đến muộn sau paid/
         refunded/đơn hủy, failed lặp payments đã failed —
         tuyệt đối không ghi đè trạng thái mới hơn, audit ghi
         rõ ignored. Hòa giải payments (payChanges>0) hoặc
         chuyển orders thật thì processed như trên. */
      ignored = !(orderTransitioned || payChanges > 0);
    }
    if (!freshAfter) {
      freshAfter = await env.DB.prepare(
        'SELECT * FROM orders WHERE code=?').bind(orderCode).first();
    }
    /* Mốc audit/extras/processed: thua race đồng thời (snapshot
       lúc đọc chưa ở đích, fresh đã ở đích nhờ hủy tay/txn
       thắng) thì nhận mốc thắng orders.updated_at, không mốc
       riêng tách họ. Ignored/heal tuần tự snapshot đã ở đích
       vẫn mốc riêng của txn này. Refund chuyển trạng thái trên
       đơn vừa hủy đồng thời cũng nhận mốc hủy (orders.updated_at
       đã giữ mốc hủy ở orderStmt). */
    let auditAt = at;
    if (freshAfter && freshAfter.updated_at &&
        freshAfter.updated_at !== at &&
        ((ignored && order.payment_status !== targetStatus &&
          freshAfter.payment_status === targetStatus) ||
         (status === 'refunded' && orderTransitioned &&
          freshAfter.order_status === 'cancelled' &&
          recentFamilyAt(freshAfter.updated_at, at)))) {
      auditAt = freshAfter.updated_at;
    }
    /* Heal claim kẹt: đích giao dịch đã đạt (kể cả do lượt gốc
       chuyển trước khi kẹt, lượt heal chỉ hòa giải
       payments/extras) thì chốt processed, không ignored. */
    if (takeover && freshAfter &&
        freshAfter.payment_status === targetStatus) {
      ignored = false;
    }
    /* Cổng sở hữu audit/extras/chốt claim: lượt gốc ghi
       processed_at=auditAt khi claim còn processing+NULL trước
       audit; duplicate takeover đã giành claim (processed_at
       đặt ở đường claim) thì lượt gốc thua cổng, nhường
       audit/extras/chốt claim cho takeover, không audit trùng
       và không tách họ timestamp. Takeover tự nó đã qua cổng
       ở UPDATE giành claim nên không xét lại. */
    if (!takeover) {
      const gate = await env.DB.prepare(
        `UPDATE payment_webhooks SET processed_at=?
         WHERE txn_id=? AND result='processing'
           AND processed_at IS NULL`)
        .bind(auditAt, txnId).run();
      if (!gate.meta || gate.meta.changes !== 1) {
        return { ok: true, duplicate: false, ignored: false,
          txnId, orderCode, status,
          paymentStatus: freshAfter
            ? freshAfter.payment_status : paymentStatus };
      }
    }
    /* Payments đã đúng đích legacy mà orders vừa chuyển thật:
       đồng bộ paid_at/transaction_ref theo giao dịch này (paid:
       cùng orders.paid_at; refunded: orders.paid_at gốc) để
       hai phía không lệch mốc. Cổng EXISTS trạng thái + mốc
       orders chặn ghi khi giao dịch khác đã chuyển tiếp. */
    if (orderTransitioned && status === 'paid') {
      await env.DB.prepare(
        `UPDATE payments SET paid_at=?,transaction_ref=?
         WHERE order_code=? AND status='paid'
           AND EXISTS(SELECT 1 FROM orders WHERE code=?
             AND payment_status='paid' AND updated_at=?)`)
        .bind(at, txnId, orderCode, orderCode, at).run();
    } else if (orderTransitioned && status === 'refunded') {
      await env.DB.prepare(
        `UPDATE payments SET transaction_ref=?,
           paid_at=COALESCE(
             (SELECT paid_at FROM orders
              WHERE code=payments.order_code),paid_at)
         WHERE order_code=? AND status='refunded'
           AND EXISTS(SELECT 1 FROM orders WHERE code=?
             AND payment_status='refunded' AND updated_at=?)`)
        .bind(txnId, orderCode, orderCode, auditAt).run();
    }
    /* Lượt gốc kẹt sau khi đã audit: heal không audit lần hai
       cho cùng txn (extras vẫn thử hoàn tiếp idempotent). */
    let alreadyAudited = false;
    if (takeover) {
      const prevAudit = await env.DB.prepare(
        `SELECT id FROM audit_log WHERE action=? AND target=?
           AND instr(detail,?)>0 LIMIT 1`)
        .bind('payment.webhook.' + status, orderCode,
          'txn=' + txnId + ' ').first();
      alreadyAudited = !!prevAudit;
    }
    if (!alreadyAudited) {
      await audit(env, 'payment-webhook', 'payment.webhook.' + status,
        orderCode, 'txn=' + txnId + ' amount=' + amount +
          (ignored ? ' ignored' : ''), auditAt);
    }
    if (status === 'refunded') {
      /* Hoàn tiền sau delivered là đường hoàn của máy trạng thái
         (delivered không hủy được): hoàn thẻ quà/điểm đã đổi và
         thu hồi điểm đã tích, mỗi phần đúng một lần. Kể cả khi
         ignored (đơn đã refunded từ txn trước) vẫn thử hoàn tiếp
         phần còn pending do lỗi thoáng qua — idempotent. Race
         hai txn refund khác nhau đồng thời: txn thua (ignored)
         mà claim refund thắng còn 'processing' thì extras dùng
         mốc claim thắng, không mốc riêng; thắng đã xong mà còn
         pending là heal lượt mới với mốc của txn này. */
      const fresh = await env.DB.prepare('SELECT * FROM orders WHERE code=?')
        .bind(orderCode).first();
      if (fresh && fresh.payment_status === 'refunded') {
        let extrasAt = auditAt;
        if (ignored && auditAt === at) {
          const winner = await env.DB.prepare(
            `SELECT created_at,processed_at FROM payment_webhooks
             WHERE order_code=? AND status='refunded'
               AND result='processing' AND txn_id<>?
             ORDER BY (processed_at IS NULL), created_at, txn_id
             LIMIT 1`)
            .bind(orderCode, txnId).first();
          extrasAt = claimFamilyAt(winner) || auditAt;
        }
        await refundOrderExtras(env, fresh, 'payment-webhook',
          extrasAt);
      }
    }
    /* Chốt result SAU extras: trong lúc extras đang chạy claim
       vẫn 'processing' nên duplicate đồng thời nhận diện được
       race và dùng mốc claim gốc (xem đường duplicate); chỉ
       chốt khi claim còn processing, không ghi đè claim đã
       được lượt heal khác chốt. */
    await env.DB.prepare(
      `UPDATE payment_webhooks SET result=?,processed_at=?
       WHERE txn_id=? AND result='processing'`)
      .bind(ignored ? 'ignored' : 'processed', auditAt, txnId).run();
    return { ok: true, duplicate, ignored, txnId, orderCode,
      status, paymentStatus };
  } catch (e) {
    /* Nhả claim còn processing để provider gửi lại/heal được;
       claim đã chốt processed/ignored bởi lượt khác thì giữ. */
    await bestEffortRetry(() => env.DB.prepare(
      `DELETE FROM payment_webhooks WHERE txn_id=?
         AND result='processing'`).bind(txnId).run());
    throw e;
  }
  };
  /* Chiếm txnId nguyên tử trước khi cập nhật: request trùng thua
     INSERT nhận duplicate (cùng payload) hoặc 409 (khác payload),
     không bao giờ cập nhật hai lần. Một mốc `at` duy nhất của
     giao dịch lấy TRƯỚC claim: payment_webhooks.created_at =
     processed_at = orders.updated_at = audit/extras, không lệch
     1ms vì claim gọi nowIso() riêng trước batch. */
  const at = nowIso();
  const claim = await env.DB.prepare(
    `INSERT OR IGNORE INTO payment_webhooks
       (txn_id,order_code,amount,status,result,created_at,processed_at)
     VALUES(?,?,?,?,?,?,NULL)`)
    .bind(txnId, orderCode, amount, status, 'processing', at).run();
  if (claim.meta && claim.meta.changes === 1) {
    return processClaim(at, false, false);
  }
  const existing = await env.DB.prepare(
    'SELECT * FROM payment_webhooks WHERE txn_id=?').bind(txnId).first();
  if (existing && existing.order_code === orderCode &&
      Number(existing.amount) === amount && existing.status === status) {
    /* Claim 'processing' kẹt (lượt gốc crash sau claim, trước/
       giữa batch/extras/chốt claim): duplicate cùng txn giành
       quyền heal bằng UPDATE nguyên tử đặt processed_at khi
       claim còn processing và chưa ai qua cổng audit
       (processed_at NULL), hoặc cổng đã đặt quá 60 giây mà
       chưa chốt (lượt gốc coi như đã chết). Giành được thì xử
       lý giao dịch ĐẦY ĐỦ như claim mới — chuyển
       orders/payments, audit, extras, chốt processed — với một
       mốc heal duy nhất: mốc claim gốc nếu claim còn gần (race
       đồng thời, giữ họ timestamp của người thắng), mốc heal
       mới nếu claim kẹt cũ. Lượt gốc còn sống sẽ thua cổng
       audit trong processClaim nên không audit/hoàn trùng.
       Không giành được (lượt gốc/takeover khác đang xử lý)
       thì duplicate thường bên dưới. */
    if (existing.result === 'processing') {
      const now = nowIso();
      const createdMs = claimEpochMs(existing.created_at);
      const healAt = Number.isFinite(createdMs) &&
          Math.abs(Date.parse(now) - createdMs) <=
            FAMILY_AT_WINDOW_MS ? existing.created_at : now;
      const gate = claimGateStale(existing);
      const takeover = (gate.empty || gate.stale)
        ? await env.DB.prepare(
          `UPDATE payment_webhooks SET processed_at=?
           WHERE txn_id=? AND result='processing'
             AND created_at IS ? AND processed_at IS ?`)
          .bind(healAt, txnId, existing.created_at,
            existing.processed_at).run()
        : null;
      if (takeover && takeover.meta &&
          takeover.meta.changes === 1) {
        return processClaim(healAt, true, true);
      }
    }
    const freshOrder = await env.DB.prepare(
      'SELECT * FROM orders WHERE code=?').bind(orderCode).first();
    /* Webhook refunded gửi lại (duplicate) là đường thử hoàn
       tiếp phần phụ còn pending do lỗi thoáng qua lần đầu;
       idempotent nên không hoàn trùng. */
    if (status === 'refunded' && freshOrder &&
        freshOrder.payment_status === 'refunded') {
      /* Race duplicate đồng thời: đọc LẠI claim tươi (snapshot
         existing có thể trước khi duplicate khác giành takeover
         claim kẹt cũ) — claim còn 'processing' thì extras phần
         nào duplicate giành được cũng dùng mốc họ của người
         thắng: processed_at cổng/heal (claim cũ heal mốc mới,
         không created_at cũ), hoặc created_at khi claim gốc
         còn gần chưa qua cổng. Claim đã processed mà extras
         còn pending là lượt heal mới, dùng một mốc heal mới
         cho cả lượt. Idempotent nên không hoàn trùng dù ai
         giành phần nào. */
      const freshClaim = await env.DB.prepare(
        'SELECT * FROM payment_webhooks WHERE txn_id=?')
        .bind(txnId).first();
      const extrasAt = freshClaim &&
          freshClaim.result === 'processing'
        ? (claimFamilyAt(freshClaim) || nowIso()) : nowIso();
      await refundOrderExtras(env, freshOrder, 'payment-webhook',
        extrasAt);
    }
    return { ok: true, duplicate: true, txnId, orderCode, status,
      paymentStatus: freshOrder
        ? freshOrder.payment_status : order.payment_status };
  }
  await releaseStuckClaim();
  await audit(env, 'payment-webhook', 'payment.webhook.txn_conflict',
    orderCode, 'txn=' + txnId);
  throw httpError(409,
    'txnId đã được dùng cho một payload webhook khác.');
}

/* ---------- Danh sách yêu thích (giai đoạn 5) ----------
   Chỉ khách đã đăng nhập (mọi vai trò có tài khoản). Bảng
   wishlists(user_id=email, product_id, created_at) khóa chính
   (user_id,product_id) nên thêm trùng là idempotent. GET trả kèm
   dữ liệu sản phẩm hiện tại (kể cả sản phẩm đã ngừng bán, gắn cờ
   active:false) để trang tài khoản hiện đúng giá/tồn mới nhất. */
async function listWishlist(env, request) {
  const user = await currentUser(env, request, null);
  const rows = await env.DB.prepare(
    `SELECT w.product_id AS wish_product_id, w.created_at AS wish_created_at,
       p.* FROM wishlists w JOIN products p ON p.id=w.product_id
     WHERE w.user_id=? ORDER BY w.created_at DESC, w.product_id`)
    .bind(user.email).all();
  const products = rows.results;
  const slugs = dedupeProductSlugs(products);
  const variantsByProduct = await loadVariants(env, products);
  const items = products.map((p, i) => ({
    productId: p.wish_product_id,
    addedAt: p.wish_created_at || '',
    product: { ...publicProduct(p, variantsByProduct.get(p.id) || [],
      slugs[i]), active: p.active !== 0 },
  }));
  return { items, productIds: items.map((i) => i.productId) };
}
async function addWishlist(env, request, data) {
  const user = await currentUser(env, request, null);
  const productId = optionalStringField(data, 'productId',
    'Mã sản phẩm', 80);
  if (!productId) throw httpError(400, 'Thiếu mã sản phẩm.');
  const product = await env.DB.prepare(
    'SELECT id,active FROM products WHERE id=?').bind(productId).first();
  if (!product || product.active === 0) {
    throw httpError(404, 'Không tìm thấy sản phẩm đang bán.');
  }
  const res = await env.DB.prepare(
    `INSERT OR IGNORE INTO wishlists(user_id,product_id,created_at)
     VALUES(?,?,?)`).bind(user.email, productId, nowIso()).run();
  return { ok: true, productId, inWishlist: true,
    created: !!(res.meta && res.meta.changes === 1) };
}
async function removeWishlist(env, request, url, pathProductId) {
  const user = await currentUser(env, request, null);
  let productId = clean(pathProductId, 80) ||
    clean(url.searchParams.get('productId'), 80);
  if (!productId) {
    /* DELETE kèm JSON body {productId} cũng được chấp nhận. */
    const text = await request.text();
    if (text.trim()) {
      let parsed;
      try { parsed = JSON.parse(text); } catch {
        throw httpError(400, 'Dữ liệu JSON không hợp lệ.');
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw httpError(400, 'Dữ liệu gửi lên phải là một object JSON.');
      }
      productId = optionalStringField(parsed, 'productId',
        'Mã sản phẩm', 80);
    }
  }
  if (!productId) throw httpError(400, 'Thiếu mã sản phẩm.');
  const res = await env.DB.prepare(
    'DELETE FROM wishlists WHERE user_id=? AND product_id=?')
    .bind(user.email, productId).run();
  return { ok: true, productId, inWishlist: false,
    removed: !!(res.meta && res.meta.changes === 1) };
}

/* ---------- Báo cáo + xuất CSV đơn (giai đoạn 5) ----------
   Quyền report.read (owner/admin/sales/accountant). Doanh thu =
   tổng orders.total của đơn không bị hủy (khớp dashboard hiện
   tại, không phân biệt đã thanh toán hay chưa), theo ngày tạo đơn
   UTC. days mặc định 30, nhận 1-365. */
async function adminReports(env, request, url) {
  await currentUser(env, request, 'report.read');
  const daysRaw = url.searchParams.get('days');
  let days = 30;
  if (daysRaw !== null && daysRaw !== '') {
    if (!/^[0-9]+$/.test(daysRaw.trim())) {
      throw httpError(400, 'days phải là số nguyên từ 1 đến 365.');
    }
    days = Number(daysRaw.trim());
    if (days < 1 || days > 365) {
      throw httpError(400, 'days phải là số nguyên từ 1 đến 365.');
    }
  }
  const today = new Date(nowIso().slice(0, 10) + 'T00:00:00Z');
  const fromDate = new Date(today.getTime() - (days - 1) * 864e5);
  const from = fromDate.toISOString().slice(0, 10);
  const to = today.toISOString().slice(0, 10);
  const byDayRows = await env.DB.prepare(
    `SELECT substr(created_at,1,10) AS day, COUNT(*) AS orders,
       COALESCE(SUM(total),0) AS revenue FROM orders
     WHERE substr(created_at,1,10)>=? AND substr(created_at,1,10)<=?
       AND order_status<>'cancelled'
     GROUP BY day`).bind(from, to).all();
  const byDayMap = new Map(byDayRows.results.map((r) => [r.day, r]));
  const revenueByDay = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(fromDate.getTime() + i * 864e5)
      .toISOString().slice(0, 10);
    const row = byDayMap.get(day);
    revenueByDay.push({ date: day,
      revenue: row ? Number(row.revenue) : 0,
      orders: row ? Number(row.orders) : 0 });
  }
  const statusRows = await env.DB.prepare(
    `SELECT order_status, COUNT(*) AS n FROM orders
     WHERE substr(created_at,1,10)>=? AND substr(created_at,1,10)<=?
     GROUP BY order_status`).bind(from, to).all();
  const ordersByStatus = { new: 0, confirmed: 0, packing: 0,
    shipping: 0, delivered: 0, cancelled: 0 };
  for (const r of statusRows.results) {
    ordersByStatus[r.order_status] = Number(r.n);
  }
  const topRows = await env.DB.prepare(
    `SELECT oi.product_id AS product_id,
       MAX(oi.product_name) AS name,
       COALESCE(SUM(oi.qty),0) AS qty,
       COALESCE(SUM(oi.unit_price*oi.qty),0) AS revenue
     FROM order_items oi JOIN orders o ON o.code=oi.order_code
     WHERE substr(o.created_at,1,10)>=? AND substr(o.created_at,1,10)<=?
       AND o.order_status<>'cancelled'
     GROUP BY oi.product_id
     ORDER BY revenue DESC, qty DESC, name LIMIT 10`)
    .bind(from, to).all();
  const revenue = revenueByDay.reduce((s, d) => s + d.revenue, 0);
  const orderCount = revenueByDay.reduce((s, d) => s + d.orders, 0);
  return {
    days, from, to, revenueByDay, ordersByStatus,
    topProducts: topRows.results.map((r) => ({
      productId: r.product_id || '', name: r.name || '',
      qty: Number(r.qty), revenue: Number(r.revenue),
    })),
    totals: { revenue, orders: orderCount,
      averageOrderValue: orderCount
        ? Math.round(revenue / orderCount) : 0 },
  };
}
/* Ô CSV an toàn: chuỗi bắt đầu bằng = + - @ | % tab CR VT FF
   NBSP (kể cả sau khoảng trắng/tab/VT/FF/NBSP đầu ô mà
   Excel/Sheets có thể tự cắt) được prefix dấu nháy đơn để không
   thành công thức (CSV injection). Số thật giữ nguyên (không
   prefix số âm hợp lệ). */
function csvCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  let text = String(value);
  if (/^[ \t\v\f\u00a0]*[=+\-@|%\t\r\v\f\u00a0]/.test(text)) {
    text = "'" + text;
  }
  if (/[",\n\r]/.test(text)) {
    return '"' + text.replaceAll('"', '""') + '"';
  }
  return text;
}
/* Khoảng ngày xuất CSV ?from=YYYY-MM-DD&to=YYYY-MM-DD (giai đoạn
   6): cả hai tùy chọn, lọc theo ngày tạo (created_at, UTC) gồm
   cả hai đầu; thiếu một đầu là mở đầu đó. Ngày sai định dạng/
   không tồn tại/from sau to -> 400 rõ ràng, không xuất lặng lẽ
   toàn bộ. Không gửi from/to: xuất toàn bộ như giai đoạn 5. */
function parseExportDateRange(url) {
  const parse = (name) => {
    const raw = url ? url.searchParams.get(name) : null;
    if (raw === null || raw === '') return '';
    const value = raw.trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    const date = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
    if (!date || date.getUTCFullYear() !== +m[1] ||
        date.getUTCMonth() !== +m[2] - 1 || date.getUTCDate() !== +m[3]) {
      throw httpError(400, name + ' phải là ngày hợp lệ dạng YYYY-MM-DD.');
    }
    return value;
  };
  const from = parse('from'), to = parse('to');
  if (from && to && from > to) {
    throw httpError(400, 'from phải trước hoặc bằng to.');
  }
  return { from, to };
}
function csvDownloadResponse(lines, filename) {
  return new Response('\ufeff' + lines.join('\r\n') + '\r\n', {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="' + filename + '"',
    },
  });
}
async function adminExportOrdersCsv(env, request, url) {
  const user = await currentUser(env, request, 'report.read');
  const { from, to } = parseExportDateRange(url);
  const where = [], binds = [];
  if (from) { where.push('substr(created_at,1,10)>=?'); binds.push(from); }
  if (to) { where.push('substr(created_at,1,10)<=?'); binds.push(to); }
  const rows = await env.DB.prepare(
    'SELECT * FROM orders' +
    (where.length ? ' WHERE ' + where.join(' AND ') : '') +
    ' ORDER BY created_at,code').bind(...binds).all();
  const header = ['code', 'created_at', 'customer_name',
    'customer_email', 'phone', 'address', 'items', 'subtotal',
    'shipping_fee', 'discount', 'total', 'payment_method',
    'payment_status', 'order_status', 'note'];
  const lines = [header.join(',')];
  for (const o of rows.results) {
    let itemsText = '';
    try {
      const items = JSON.parse(o.items_json || '[]');
      if (Array.isArray(items)) {
        itemsText = items.map((i) => String(i.name || '') +
          (i.size ? ' (size ' + i.size + ')' : '') +
          ' x' + (i.qty || 1)).join('; ');
      }
    } catch { itemsText = ''; }
    lines.push([o.code, o.created_at, o.customer_name,
      o.customer_email, o.phone, o.address, itemsText, o.subtotal,
      o.shipping_fee, o.discount, o.total, o.payment_method,
      o.payment_status, o.order_status, o.note].map(csvCell).join(','));
  }
  await audit(env, user.email, 'report.export_csv', '',
    rows.results.length + ' đơn' +
    (from || to ? ' từ ' + (from || '...') + ' đến ' + (to || '...') : ''));
  const filename = 'kendomart-orders-' +
    (from || to ? (from || 'start') + '_' + (to || 'end')
      : nowIso().slice(0, 10)) + '.csv';
  return csvDownloadResponse(lines, filename);
}
/* Xuất sản phẩm CSV (giai đoạn 6), quyền product.write (owner/
   admin): mỗi variant một dòng với đúng header nhập CSV
   (name,sku,category,price,sale_price,stock,size,brand,image,
   description) cộng created_at/updated_at/active để đối chiếu,
   nên file xuất sửa rồi nhập lại bằng mode update/upsert được.
   Lọc khoảng ngày theo products.created_at như xuất đơn. Sản
   phẩm chưa có variant xuất một dòng theo giá/tồn của sản phẩm. */
async function adminExportProductsCsv(env, request, url) {
  const user = await currentUser(env, request, 'product.write');
  const { from, to } = parseExportDateRange(url);
  const where = [], binds = [];
  if (from) { where.push('substr(p.created_at,1,10)>=?'); binds.push(from); }
  if (to) { where.push('substr(p.created_at,1,10)<=?'); binds.push(to); }
  const rows = await env.DB.prepare(
    `SELECT p.*, v.sku AS variant_sku, v.size AS variant_size,
       v.price AS variant_price, v.compare_at AS variant_compare_at,
       v.stock AS variant_stock, v.active AS variant_active
     FROM products p LEFT JOIN variants v ON v.product_id=p.id` +
    (where.length ? ' WHERE ' + where.join(' AND ') : '') +
    ' ORDER BY p.created_at,p.id,v.created_at,v.id')
    .bind(...binds).all();
  const header = ['name', 'sku', 'category', 'price', 'sale_price',
    'stock', 'size', 'brand', 'image', 'description',
    'created_at', 'updated_at', 'active'];
  const lines = [header.join(',')];
  for (const r of rows.results) {
    const hasVariant = r.variant_sku !== null && r.variant_sku !== undefined;
    const listPrice = hasVariant
      ? (r.variant_compare_at > r.variant_price
          ? r.variant_compare_at : r.variant_price)
      : r.price;
    const salePrice = hasVariant
      ? (r.variant_compare_at > r.variant_price ? r.variant_price : 0)
      : (r.sale_price || 0);
    lines.push([r.name, hasVariant ? r.variant_sku : (r.sku || ''),
      r.category || '', listPrice, salePrice,
      hasVariant ? r.variant_stock : r.stock,
      hasVariant ? (r.variant_size || '') : (r.sizes || ''),
      r.brand || '', r.image_url || '', r.description || '',
      r.created_at || '', r.updated_at || '',
      hasVariant ? (r.variant_active === 0 ? 0 : 1)
        : (r.active === 0 ? 0 : 1)].map(csvCell).join(','));
  }
  await audit(env, user.email, 'product.export_csv', '',
    (rows.results.length) + ' dòng' +
    (from || to ? ' từ ' + (from || '...') + ' đến ' + (to || '...') : ''));
  const filename = 'kendomart-products-' +
    (from || to ? (from || 'start') + '_' + (to || 'end')
      : nowIso().slice(0, 10)) + '.csv';
  return csvDownloadResponse(lines, filename);
}

/* ---------- Nhập sản phẩm CSV (giai đoạn 5+6) ----------
   POST /api/admin/products/import?mode=create|update|upsert,
   quyền product.write, thân là text CSV (chấp nhận thêm JSON
   {csv:"...", mode:"..."}; mode ở query thắng mode trong JSON).
   Header: name,sku,category,price,sale_price,stock,size,brand,
   image,description (cột lạ bị bỏ qua, vd created_at/active của
   file xuất sản phẩm). category nhận id hoặc slug danh mục đang
   bật. Trần 1MB / 1000 dòng dữ liệu. Không tạo dữ liệu mẫu.
   Ba mode (giai đoạn 6), khớp SKU không phân biệt hoa/thường:
   - create (mặc định, hành vi giai đoạn 5): header bắt buộc
     name,sku,category,price; SKU đã có là lỗi dòng. Mỗi dòng
     đúng tạo một sản phẩm + một variant mặc định.
   - update: header chỉ bắt buộc sku; SKU phải đã có (variant,
     hoặc products.sku của sản phẩm cũ chưa có variant thì tạo
     variant mặc định cho nó), chưa có là lỗi dòng. Ô trống =
     giữ nguyên giá trị hiện tại (name/category/price/sale_price/
     stock/size/brand/image/description); sale_price ghi 0 để xóa
     giá khuyến mãi. Slug giữ nguyên khi đổi tên (link cũ không
     vỡ). Giá/tồn/size áp vào đúng variant khớp SKU, products
     đồng bộ lại từ mọi variant của sản phẩm.
   - upsert: SKU đã có thì update như trên, chưa có thì create
     (dòng tạo mới vẫn cần name/category/price hợp lệ).
   Kết quả từng phần (chọn rõ): dòng đúng vào, dòng lỗi ghi
   errors[{row,message}] và không chặn dòng đúng; mỗi dòng ghi
   nguyên tử bằng một batch nên không có dòng ghi dở, nhưng toàn
   file KHÔNG rollback khi có dòng lỗi. Trả {mode, created,
   updated, products[{row,id,sku,slug,action}], errors}. */
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false, line = 1, rowStart = 1;
  const src = String(text).replace(/^\ufeff/, '');
  const endRow = () => {
    row.push(field); field = '';
    rows.push({ row: rowStart, cells: row });
    row = [];
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        if (ch === '\n') line++;
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      endRow();
      line++; rowStart = line;
    } else field += ch;
  }
  if (inQuotes) throw httpError(400, 'CSV có dấu ngoặc kép chưa đóng.');
  if (field !== '' || row.length) endRow();
  return rows;
}
function csvInteger(raw, label) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  /* Nhận số nguyên thuần hoặc dạng nghìn 1.500.000 / 1,500,000. */
  if (/^[0-9]+$/.test(text)) return Number(text);
  if (/^[0-9]{1,3}([.,][0-9]{3})+$/.test(text)) {
    return Number(text.replace(/[.,]/g, ''));
  }
  throw new Error(label + ' phải là số nguyên không âm: "' + text + '".');
}
async function adminImportProducts(env, request, url) {
  const user = await currentUser(env, request, 'product.write');
  let text = await request.text();
  /* Trần 1MB đo byte UTF-8 thật, không đo số ký tự: CSV tiếng
     Việt nhiều dấu có thể dưới 1M ký tự nhưng vượt 1MB byte. */
  const utf8Bytes = (s) => new TextEncoder().encode(s).length;
  if (utf8Bytes(text) > 1024 * 1024) {
    throw httpError(413, 'File CSV vượt quá 1MB.');
  }
  let mode = url ? (url.searchParams.get('mode') || '') : '';
  const contentType = request.headers.get('Content-Type') || '';
  if (contentType.includes('application/json') ||
      text.trim().startsWith('{')) {
    let parsed;
    try { parsed = JSON.parse(text); } catch {
      throw httpError(400, 'Dữ liệu JSON không hợp lệ.');
    }
    if (!parsed || typeof parsed !== 'object' ||
        typeof parsed.csv !== 'string') {
      throw httpError(400,
        'Gửi CSV dạng text, hoặc JSON {"csv":"<nội dung CSV>","mode":"create|update|upsert"}.');
    }
    text = parsed.csv;
    if (!mode && parsed.mode !== undefined) {
      if (typeof parsed.mode !== 'string') {
        throw httpError(400, 'mode phải là create, update hoặc upsert.');
      }
      mode = parsed.mode;
    }
    if (utf8Bytes(text) > 1024 * 1024) {
      throw httpError(413, 'File CSV vượt quá 1MB.');
    }
  }
  mode = String(mode || 'create').trim().toLowerCase();
  if (!['create', 'update', 'upsert'].includes(mode)) {
    throw httpError(400, 'mode nhập CSV không hợp lệ: chỉ nhận create, update hoặc upsert.');
  }
  if (!text.trim()) throw httpError(400, 'CSV trống.');
  const parsedRows = parseCsv(text)
    .filter((r) => r.cells.some((c) => String(c).trim() !== ''));
  if (!parsedRows.length) throw httpError(400, 'CSV trống.');
  const header = parsedRows[0].cells.map((c) =>
    String(c).trim().toLowerCase());
  const required = mode === 'create'
    ? ['name', 'sku', 'category', 'price'] : ['sku'];
  for (const col of required) {
    if (!header.includes(col)) {
      throw httpError(400, 'CSV thiếu cột bắt buộc: ' + col +
        ' (header cần name,sku,category,price,sale_price,stock,' +
        'size,brand,image,description).');
    }
  }
  if (new Set(header).size !== header.length) {
    throw httpError(400, 'Header CSV có cột bị trùng.');
  }
  const dataRows = parsedRows.slice(1);
  if (dataRows.length > 1000) {
    throw httpError(400, 'CSV tối đa 1000 dòng dữ liệu mỗi lần nhập.');
  }
  const cats = await env.DB.prepare(
    'SELECT id,slug,active FROM categories').all();
  const catByKey = new Map();
  for (const c of cats.results) {
    catByKey.set(String(c.id).toLowerCase(), c);
    if (c.slug) catByKey.set(String(c.slug).toLowerCase(), c);
  }
  const seenSku = new Set();
  const errors = [];
  const doneProducts = [];
  let createdCount = 0, updatedCount = 0;
  for (const { row: rowNumber, cells } of dataRows) {
    try {
      if (cells.length > header.length) {
        throw new Error('Dòng có ' + cells.length + ' cột, header có ' +
          header.length + ' cột (kiểm tra dấu phẩy/ngoặc kép).');
      }
      const get = (col) => {
        const idx = header.indexOf(col);
        return idx >= 0 ? String(cells[idx] ?? '').trim() : '';
      };
      const sku = get('sku');
      if (!sku) throw new Error('Thiếu SKU.');
      if (sku.length > 60) throw new Error('SKU tối đa 60 ký tự.');
      /* SKU trùng không phân biệt hoa/thường; seenSku chỉ ghi sau
         khi dòng thành công (cuối vòng lặp) nên dòng lỗi không
         chặn dòng đúng cùng SKU phía sau. */
      const skuKey = sku.toLowerCase();
      if (seenSku.has(skuKey)) {
        throw new Error('SKU trùng với dòng trước trong file: ' + sku);
      }
      const name = get('name');
      const categoryRaw = get('category');
      const size = get('size');
      const brand = get('brand');
      const image = get('image');
      const description = get('description');
      if (name.length > 200) throw new Error('Tên sản phẩm tối đa 200 ký tự.');
      if (size.length > 40) throw new Error('Size tối đa 40 ký tự.');
      if (brand.length > 80) throw new Error('Thương hiệu tối đa 80 ký tự.');
      if (description.length > 2000) {
        throw new Error('Mô tả tối đa 2000 ký tự.');
      }
      if (image && safeImageUrl(image) !== image) {
        throw new Error('URL ảnh không hợp lệ: chỉ nhận https:// ' +
          'hoặc đường dẫn nội bộ an toàn (http:// bị CSP chặn).');
      }
      let category = null;
      if (categoryRaw) {
        category = catByKey.get(categoryRaw.toLowerCase());
        if (!category) {
          throw new Error('Danh mục không tồn tại: "' + categoryRaw +
            '" (dùng id hoặc slug danh mục).');
        }
        if (category.active === 0) {
          throw new Error('Danh mục đang tắt: "' + categoryRaw + '".');
        }
      }
      const priceCell = csvInteger(get('price'), 'Giá (price)');
      const saleCell = csvInteger(get('sale_price'),
        'Giá khuyến mãi (sale_price)');
      const stockCell = csvInteger(get('stock'), 'Tồn kho (stock)');
      /* Tìm bản ghi đã có theo SKU không phân biệt hoa/thường:
         variant khớp SKU thắng; không có variant thì tới
         products.sku (sản phẩm cũ). Dữ liệu legacy mơ hồ — SKU
         khớp variant của một sản phẩm và products.sku của sản
         phẩm khác (hoặc khớp nhiều bản ghi) — là lỗi dòng, tuyệt
         đối không tự chọn một bên làm update trúng sai sản phẩm. */
      const variantRows = (await env.DB.prepare(
        'SELECT * FROM variants WHERE sku=? COLLATE NOCASE')
        .bind(sku).all()).results;
      const productSkuRows = (await env.DB.prepare(
        'SELECT * FROM products WHERE sku=? COLLATE NOCASE')
        .bind(sku).all()).results;
      const ownerIds = new Set([
        ...variantRows.map((v) => v.product_id),
        ...productSkuRows.map((p) => p.id),
      ]);
      if (ownerIds.size > 1) {
        throw new Error('SKU mơ hồ, khớp nhiều sản phẩm khác nhau ' +
          '(variant/products.sku): ' + sku +
          '. Đổi SKU trùng trong quản trị rồi nhập lại.');
      }
      const existingVariant = variantRows[0] || null;
      const existingProduct = existingVariant
        ? await env.DB.prepare('SELECT * FROM products WHERE id=?')
            .bind(existingVariant.product_id).first()
        : (productSkuRows[0] || null);
      const exists = !!(existingVariant || existingProduct);
      if (mode === 'create' && exists) {
        throw new Error('SKU đã tồn tại trong shop: ' + sku);
      }
      if (mode === 'update' && !exists) {
        throw new Error('SKU chưa có trong shop, mode update không tạo mới: ' + sku);
      }
      const now = nowIso();
      if (!exists) {
        /* ---- Tạo mới (mode create, hoặc upsert chưa có SKU) ---- */
        if (!name) throw new Error('Thiếu tên sản phẩm (name).');
        if (!categoryRaw || !category) {
          throw new Error('Danh mục không tồn tại: "' + categoryRaw +
            '" (dùng id hoặc slug danh mục).');
        }
        if (priceCell === null || priceCell <= 0) {
          throw new Error('Giá (price) phải lớn hơn 0.');
        }
        const salePrice = saleCell || 0;
        if (salePrice > 0 && salePrice >= priceCell) {
          throw new Error('Giá khuyến mãi phải nhỏ hơn giá gốc.');
        }
        const stock = stockCell || 0;
        const productId = crypto.randomUUID();
        const slug = await uniqueProductSlug(env, slugify(name), null);
        const variantPrice = salePrice > 0 ? salePrice : priceCell;
        const compareAt = salePrice > 0 ? priceCell : 0;
        try {
          await runBatch(env, [
            env.DB.prepare(
              `INSERT INTO products(id,sku,name,slug,category,brand,price,
                 sale_price,stock,sizes,image_url,description,badge,active,
                 created_at,updated_at,updated_by)
               VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?)`)
              .bind(productId, sku, name, slug, category.id, brand, priceCell,
                salePrice, stock, size, image, description, '', now, now,
                user.email),
            env.DB.prepare(
              `INSERT INTO variants(id,product_id,sku,size,price,compare_at,
                 stock,reserved,weight,active,created_at,updated_at)
               VALUES(?,?,?,?,?,?,?,0,0,1,?,?)`)
              .bind(crypto.randomUUID(), productId, sku, size, variantPrice,
                compareAt, stock, now, now),
          ]);
        } catch (e) {
          /* Race với admin/import khác: index products.sku/
             variants.sku NOCASE hoặc trigger guard chéo chặn ở
             tầng DB, batch rollback toàn bộ -> lỗi dòng, không
             ghi dở. Môi trường không có batch (ghi tuần tự) thì
             bù trừ xóa đúng product/variant vừa tạo của dòng này
             (id mới sinh, không đụng dữ liệu request thắng). */
          try {
            await env.DB.prepare('DELETE FROM variants WHERE product_id=?')
              .bind(productId).run();
            await env.DB.prepare('DELETE FROM products WHERE id=?')
              .bind(productId).run();
          } catch { /* bù trừ best-effort */ }
          if (isSkuConflictError(e) || isUniqueError(e)) {
            throw new Error('SKU hoặc slug vừa bị trùng với request ' +
              'khác: ' + sku);
          }
          throw e;
        }
        seenSku.add(skuKey);
        createdCount++;
        doneProducts.push({ row: rowNumber, id: productId, sku, slug,
          action: 'created' });
      } else {
        /* ---- Cập nhật theo SKU (mode update/upsert đã có) ----
           Ô trống giữ nguyên; sale_price=0 xóa khuyến mãi. */
        if (!existingProduct) {
          throw new Error('Variant ' + sku + ' không còn sản phẩm cha.');
        }
        const prod = existingProduct;
        const curList = existingVariant
          ? (existingVariant.compare_at > existingVariant.price
              ? existingVariant.compare_at : existingVariant.price)
          : prod.price;
        const curSale = existingVariant
          ? (existingVariant.compare_at > existingVariant.price
              ? existingVariant.price : 0)
          : (prod.sale_price || 0);
        const listPrice = priceCell === null ? curList : priceCell;
        if (listPrice <= 0) throw new Error('Giá (price) phải lớn hơn 0.');
        const salePrice = saleCell === null ? curSale : saleCell;
        if (salePrice > 0 && salePrice >= listPrice) {
          throw new Error('Giá khuyến mãi phải nhỏ hơn giá gốc.');
        }
        const variantPrice = salePrice > 0 ? salePrice : listPrice;
        const compareAt = salePrice > 0 ? listPrice : 0;
        const stock = stockCell === null
          ? (existingVariant ? existingVariant.stock : prod.stock)
          : stockCell;
        const variantSize = size ||
          (existingVariant ? (existingVariant.size || '') : '');
        const newName = name || prod.name;
        const newCategory = category ? category.id : prod.category;
        const newBrand = brand || prod.brand || '';
        const newImage = image || prod.image_url || '';
        const newDescription = description || prod.description || '';
        /* Đồng bộ products từ mọi variant sau cập nhật, tính
           trong bộ nhớ để ghi một batch nguyên tử cho cả dòng. */
        const allVariants = (await env.DB.prepare(
          'SELECT * FROM variants WHERE product_id=? ORDER BY created_at')
          .bind(prod.id).all()).results;
        const variantId = existingVariant
          ? existingVariant.id : crypto.randomUUID();
        const merged = allVariants.map((v) => v.id === variantId
          ? { ...v, price: variantPrice, compare_at: compareAt,
              stock, size: variantSize }
          : v);
        if (!existingVariant) {
          merged.push({ id: variantId, price: variantPrice,
            compare_at: compareAt, stock, size: variantSize, active: 1 });
        }
        const act = merged.filter((v) => v.active !== 0);
        const pool = act.length ? act : merged;
        const syncPrice = Math.max(...pool.map((v) =>
          Math.max(v.price, v.compare_at || 0)));
        const syncMin = Math.min(...pool.map((v) => v.price));
        const syncStock = act.reduce((sum, v) =>
          sum + Math.max(0, v.stock || 0), 0);
        const syncSizes = [...new Set(pool.map((v) => v.size)
          .filter(Boolean))].join(',');
        const stmts = [
          env.DB.prepare(
            `UPDATE products SET name=?,category=?,brand=?,price=?,
               sale_price=?,stock=?,sizes=?,image_url=?,description=?,
               updated_at=?,updated_by=? WHERE id=?`)
            .bind(newName, newCategory, newBrand, syncPrice,
              syncMin < syncPrice ? syncMin : 0, syncStock, syncSizes,
              newImage, newDescription, now, user.email, prod.id),
          existingVariant
            ? env.DB.prepare(
                `UPDATE variants SET size=?,price=?,compare_at=?,stock=?,
                   updated_at=? WHERE id=?`)
                .bind(variantSize, variantPrice, compareAt, stock, now,
                  variantId)
            : env.DB.prepare(
                `INSERT INTO variants(id,product_id,sku,size,price,
                   compare_at,stock,reserved,weight,active,created_at,updated_at)
                 VALUES(?,?,?,?,?,?,?,0,0,1,?,?)`)
                .bind(variantId, prod.id, sku, variantSize, variantPrice,
                  compareAt, stock, now, now),
        ];
        try {
          await runBatch(env, stmts);
        } catch (e) {
          /* Batch rollback toàn bộ khi lỗi (kể cả trigger guard
             chéo/index SKU do race) -> lỗi dòng không ghi dở.
             Không có batch thì khôi phục snapshot products/variant
             trước dòng này, variant mặc định vừa chèn (nếu có)
             thì xóa. */
          try {
            if (!existingVariant) {
              await env.DB.prepare('DELETE FROM variants WHERE id=?')
                .bind(variantId).run();
            } else {
              await env.DB.prepare(
                `UPDATE variants SET size=?,price=?,compare_at=?,stock=?,
                   updated_at=? WHERE id=?`)
                .bind(existingVariant.size, existingVariant.price,
                  existingVariant.compare_at, existingVariant.stock,
                  existingVariant.updated_at, variantId).run();
            }
            await env.DB.prepare(
              `UPDATE products SET name=?,category=?,brand=?,price=?,
                 sale_price=?,stock=?,sizes=?,image_url=?,description=?,
                 updated_at=?,updated_by=? WHERE id=?`)
              .bind(prod.name, prod.category, prod.brand, prod.price,
                prod.sale_price, prod.stock, prod.sizes, prod.image_url,
                prod.description, prod.updated_at, prod.updated_by,
                prod.id).run();
          } catch { /* bù trừ best-effort */ }
          if (isSkuConflictError(e) || isUniqueError(e)) {
            throw new Error('SKU vừa bị trùng với request khác: ' + sku);
          }
          throw e;
        }
        seenSku.add(skuKey);
        updatedCount++;
        doneProducts.push({ row: rowNumber, id: prod.id,
          sku: existingVariant ? existingVariant.sku : sku,
          slug: prod.slug, action: 'updated' });
      }
    } catch (e) {
      errors.push({ row: rowNumber,
        message: e.message || 'Dòng không hợp lệ.' });
    }
  }
  await audit(env, user.email, 'product.import_csv', '',
    'mode=' + mode + ' created=' + createdCount +
    ' updated=' + updatedCount + ' errors=' + errors.length);
  /* Nhập CSV cũng là đường tồn 0 -> >0: báo đăng ký hết hàng của
     các sản phẩm vừa tạo/cập nhật. */
  if (doneProducts.length) {
    await notifyStockAlerts(env, request,
      [...new Set(doneProducts.map((d) => d.id))]).catch(() => {});
  }
  return { mode, created: createdCount, updated: updatedCount,
    products: doneProducts, errors };
}

/* ---------- Backup JSON (giai đoạn 4) ---------- */
/* GET /api/admin/backup — chỉ owner/admin (quyền backup.export).
   Xuất các bảng chính để lưu trữ/khôi phục thủ công. TUYỆT ĐỐI
   không xuất password_salt/password_hash, sessions (token hash),
   password_resets/email_verifications (token hash), mail_queue
   (thân mail chờ gửi), idempotency_keys, rate_limits,
   carts/cart_items (session id khách) và payments.raw_payload.
   Riêng payments xuất thêm cờ suy ra cancelled_unpaid (1 chỉ
   khi status cancelled và cột cờ/marker exact-line chứng minh
   dòng hủy-chưa-trả) để restore ghi lại cột cờ mà không cần
   raw_payload/marker; raw_payload đọc nội bộ để suy cờ rồi
   loại khỏi bản xuất. */
async function adminBackup(env, request) {
  const user = await currentUser(env, request, 'backup.export');
  const specs = [
    ['categories', 'SELECT * FROM categories ORDER BY sort,id'],
    ['products', 'SELECT * FROM products ORDER BY created_at,id'],
    ['variants', 'SELECT * FROM variants ORDER BY created_at,id'],
    ['users', `SELECT email,name,role,phone,address,status,
       created_at,last_login_at,email_verified,referral_code
       FROM users ORDER BY email`],
    ['orders', 'SELECT * FROM orders ORDER BY created_at,code'],
    ['order_items', 'SELECT * FROM order_items ORDER BY id'],
    ['coupons', 'SELECT * FROM coupons ORDER BY code'],
    ['coupon_usages', 'SELECT * FROM coupon_usages ORDER BY id'],
    ['payments', `SELECT id,order_code,provider,amount,status,
       transaction_ref,created_at,paid_at,gift_amount,loyalty_discount,
       coupon_discount,bundle_discount,cancelled_unpaid,raw_payload
       FROM payments ORDER BY id`],
    ['settings', 'SELECT * FROM settings ORDER BY key'],
    ['addresses', 'SELECT * FROM addresses ORDER BY user_id,created_at,id'],
    ['reviews', 'SELECT * FROM reviews ORDER BY created_at,id'],
    ['wishlists', 'SELECT * FROM wishlists ORDER BY user_id,created_at,product_id'],
    ['payment_webhooks', `SELECT txn_id,order_code,amount,status,result,
       created_at,processed_at FROM payment_webhooks ORDER BY created_at,txn_id`],
    ['stock_alerts', 'SELECT * FROM stock_alerts ORDER BY created_at,id'],
    ['flash_sales', 'SELECT * FROM flash_sales ORDER BY starts_at,id'],
    ['loyalty_ledger', 'SELECT * FROM loyalty_ledger ORDER BY id'],
    ['gift_card_usages', 'SELECT * FROM gift_card_usages ORDER BY id'],
    ['gift_cards', `SELECT id,code_last4,initial_amount,balance,status,
       expires_at,issued_by,note,created_at,updated_at,disabled_by,
       disabled_at FROM gift_cards ORDER BY created_at,id`],
    ['cart_reminders', 'SELECT * FROM cart_reminders ORDER BY reminded_at,cart_id'],
    ['questions', 'SELECT * FROM questions ORDER BY created_at,id'],
    ['bundle_rules', 'SELECT * FROM bundle_rules ORDER BY priority DESC,created_at,id'],
    ['order_bundle_discounts', 'SELECT * FROM order_bundle_discounts ORDER BY id'],
    ['referrals', 'SELECT * FROM referrals ORDER BY created_at,id'],
    ['audit_log', 'SELECT * FROM audit_log ORDER BY id'],
  ];
  const tables = {};
  const counts = {};
  const missing = [];
  for (const [name, sql] of specs) {
    try {
      const rows = await env.DB.prepare(sql).all();
      tables[name] = rows.results;
      counts[name] = rows.results.length;
    } catch (e) {
      /* Bảng chưa có (chưa áp migration tương ứng): ghi rõ trong
         meta thay vì làm hỏng toàn bộ backup. */
      if (/no such table/i.test(e.message || '')) {
        tables[name] = [];
        counts[name] = 0;
        missing.push(name);
      } else if (name === 'payments' &&
          /no such column:.*(gift_amount|loyalty_discount|coupon_discount|bundle_discount|cancelled_unpaid)/.test(e.message || '')) {
        const rows = await env.DB.prepare(
          `SELECT id,order_code,provider,amount,status,
             transaction_ref,created_at,paid_at,raw_payload
             FROM payments ORDER BY id`).all();
        tables[name] = rows.results;
        counts[name] = rows.results.length;
      } else if (name === 'users' &&
          /no such column:.*referral_code|has no column named referral_code/.test(e.message || '') &&
          !/email_verified/.test(e.message || '')) {
        const rows = await env.DB.prepare(
          `SELECT email,name,role,phone,address,status,
             created_at,last_login_at,email_verified FROM users ORDER BY email`).all();
        tables[name] = rows.results;
        counts[name] = rows.results.length;
      } else if (name === 'users' &&
          /no such column:.*email_verified|has no column named email_verified/.test(e.message || '')) {
        /* Chưa áp migration6: backup users không kèm email_verified
           thay vì đánh dấu cả bảng users là missing. */
        const rows = await env.DB.prepare(
          `SELECT email,name,role,phone,address,status,
             created_at,last_login_at FROM users ORDER BY email`).all();
        tables[name] = rows.results;
        counts[name] = rows.results.length;
      } else throw e;
    }
  }
  /* Suy cờ cancelled_unpaid rồi loại raw_payload khỏi bản
     xuất: restore chỉ cần cờ, marker/raw không bao giờ rời DB
     qua backup. Dòng không phải cancelled luôn cờ 0 kể cả cột
     cũ còn 1 (đã bị webhook lật paid/refunded). */
  if (Array.isArray(tables.payments)) {
    tables.payments = tables.payments.map((p) => {
      const { raw_payload: rawPayload, ...rest } = p;
      return { ...rest,
        cancelled_unpaid: p.status === 'cancelled' &&
            (Number(p.cancelled_unpaid || 0) === 1 ||
              hasCancelledUnpaidMarker(rawPayload)) ? 1 : 0 };
    });
  }
  await audit(env, user.email, 'backup.export', '',
    Object.entries(counts).map(([k, v]) => k + '=' + v).join(' '));
  return {
    meta: { shop: 'KENDOMART', version: 9, exportedAt: nowIso(),
      exportedBy: user.email, counts, missingTables: missing,
      excluded: ['credential hashes', 'session tokens',
        'password reset tokens', 'email verification tokens',
        'mail queue bodies', 'idempotency keys', 'rate limits',
        'guest carts', 'payment raw payloads', 'gift card code hashes'] },
    tables,
  };
}

/* `at` tùy chọn: caller đã có mốc giao dịch duy nhất (patch đơn)
   truyền vào để audit khớp orders/payments; không truyền thì
   lấy nowIso() như cũ. */
async function audit(env, actor, action, target, detail, at) {
  try {
    await env.DB.prepare('INSERT INTO audit_log(at,actor,action,target,detail) VALUES(?,?,?,?,?)')
      .bind(at || nowIso(), actor, action, target, String(detail || '').slice(0, 500)).run();
  } catch { /* audit không chặn nghiệp vụ */ }
}
