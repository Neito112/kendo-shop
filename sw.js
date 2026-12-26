/* KENDOMART service worker (giai đoạn 9, cứng hoá từ giai đoạn 8) — cache tĩnh an toàn.
   Nguyên tắc cứng:
   - KHÔNG bao giờ cache /api/, trang checkout/account/admin/cart/
     track/login/reset/verify (kể cả viết HOA, percent-encoding,
     double-encoding, dot-segment, trailing slash/dot, ;param),
     request không phải GET, request mang Authorization/Cookie,
     URL có query/fragment chứa token/secret/... mọi biến thể tên,
     hay response lỗi/private/no-store/no-cache/Set-Cookie/Vary:*.
   - Trang công khai (trang chủ/catalog/product/guide): network-
     first để giá/tồn luôn mới, cache chỉ là dự phòng offline.
   - Tài sản tĩnh cùng origin (/assets/, /config.js, manifest,
     icon, ảnh bìa): stale-while-revalidate trong cache version.
   Đổi CACHE_VERSION mỗi lần đổi danh sách precache/chiến lược. */
'use strict';

/* v9-9: bỏ cột footer Danh mục rỗng, sửa đích empty-state
   danh mục không tồn tại sang /products. v9-6: bỏ thanh trên cùng, trang chủ một màn hình hero,
   danh mục chuyển sang catalog — bump bỏ precache cũ.
   v9-5: thương hiệu KENDOMART (logo/favicon mới).
   v9-4: app.js sửa tab title song ngữ (catalog/reset/verify/...);
   bump version để khách cũ bỏ precache app.js cũ ngay lần tải sau
   deploy, không kẹt bản cũ thêm một lượt stale-while-revalidate. */
var CACHE_VERSION = 'menkote-v9-9';
var STATIC_CACHE = CACHE_VERSION + '-static';
var PAGE_CACHE = CACHE_VERSION + '-pages';

var PRECACHE = [
  '/index.html',
  '/assets/app.css',
  '/assets/app.js',
  '/assets/provinces.js',
  '/config.js',
  '/manifest.webmanifest',
  '/assets/icon.svg',
  '/assets/logo-kendomart.svg',
  '/assets/logo-kendomart-on-dark.svg',
  '/assets/icon-192.png',
  '/assets/icon-512.png',
  '/assets/photos/hero-duel.jpg',
];

/* Segment đường dẫn nhạy cảm: xuất hiện ở bất kỳ vị trí nào trong
   path đã chuẩn hoá (kể cả dạng <segment>.html) đều không cache. */
var SENSITIVE_SEGMENTS = {
  api: true, checkout: true, account: true, admin: true, cart: true,
  track: true, login: true, reset: true, verify: true,
};

/* Giải mã percent-encoding lặp (double/triple-encoding) tối đa 4
   vòng; chuỗi hỏng encoding thì giữ nguyên vòng cuối đọc được. */
function decodeRepeated(value) {
  var out = String(value == null ? '' : value);
  for (var i = 0; i < 4; i++) {
    var next;
    try { next = decodeURIComponent(out.replace(/\+/g, ' ')); }
    catch (e) { break; }
    if (next === out) break;
    out = next;
  }
  return out;
}

/* Chuẩn hoá pathname để so khớp nhạy cảm: giải mã lặp, gạch chéo
   ngược -> gạch chéo, chữ thường, bỏ ;param từng segment, giải
   dot-segment (. và ..), bỏ dấu chấm/khoảng trắng cuối segment.
   Nhờ vậy /CHECKOUT.HTML, /%63heckout, /%2563heckout.html,
   /x/../checkout, /checkout;/, /checkout.html. đều lộ nguyên hình. */
function normalizedPath(pathname) {
  var decoded = decodeRepeated(pathname).replace(/\\/g, '/').toLowerCase();
  var parts = [];
  decoded.split('/').forEach(function (seg) {
    seg = seg.split(';')[0].replace(/[. ]+$/, '');
    if (!seg || seg === '.') return;
    if (seg === '..') { parts.pop(); return; }
    parts.push(seg);
  });
  return '/' + parts.join('/');
}

function pathIsSensitive(pathname) {
  /* Path chứa % thô (mã hoá bất kỳ, kể cả double-encoding) không
     bao giờ cache: trang/tài sản thật của shop dùng slug ASCII
     không cần mã hoá, chặn thẳng là đường an toàn nhất. */
  if (String(pathname).indexOf('%') >= 0) return true;
  var norm = normalizedPath(pathname);
  var segments = norm.split('/').filter(Boolean);
  for (var i = 0; i < segments.length; i++) {
    var seg = segments[i].replace(/\.html$/, '');
    if (SENSITIVE_SEGMENTS[seg]) return true;
  }
  return false;
}

/* Tên query/fragment nhạy cảm mọi biến thể: token, access_token,
   accessToken, auth, authorization, session(_id), key, api_key,
   secret, password/passwd/pwd, otp, code, verification_code,
   jwt, bearer, credential, signature/sig, pin... So trên tên đã
   giải mã lặp + bỏ -/_/. và chữ thường, chứa chuỗi cấm là chặn
   (chặn thừa kiểu ?monkey=1 chỉ mất cache, không mất chức năng). */
var SENSITIVE_KEY_PARTS = [
  'token', 'auth', 'session', 'secret', 'password', 'passwd', 'pwd',
  'otp', 'code', 'key', 'jwt', 'bearer', 'credential', 'signature',
  'sig', 'pin', 'reset', 'verify', 'gift', 'coupon',
];
function keyIsSensitive(rawKey) {
  var name = decodeRepeated(rawKey).toLowerCase().replace(/[-_.\s]/g, '');
  if (!name) return false;
  for (var i = 0; i < SENSITIVE_KEY_PARTS.length; i++) {
    if (name.indexOf(SENSITIVE_KEY_PARTS[i]) >= 0) return true;
  }
  return false;
}

/* Quét cả chuỗi query/fragment thô đã giải mã lặp: bắt cả khóa
   mã hoá (%74oken, %2574oken), khóa lồng trong giá trị có ngăn
   cách (?next=/reset%3Ftoken%3D...) LẪN khóa lồng không ngăn
   cách (?next=token%3Dabc, #next=access_token%3Dabc — giải mã
   thành next=token=abc, khóa nhạy cảm nằm SAU dấu = đầu tiên)
   và fragment kiểu #access_token=... hay #/reset?token=...
   Cách quét: bỏ -_/. /khoảng trắng (access_token/access.token/
   t_o_k_e_n đều thành một chuỗi liền) rồi tìm mọi chuỗi cấm
   xuất hiện ở vị trí khóa: theo sau là [a-z0-9]* rồi tới dấu
   =/:/&/;/?/#/ hoặc hết chuỗi (token=, token123=, mytoken=,
   access_token ở cuối fragment...). Chặn thừa giá trị chứa
   chuỗi cấm (vd ?q=token) chỉ mất cache, không mất chức năng. */
function textHasSensitivePair(text) {
  if (!text) return false;
  var decoded = decodeRepeated(text).toLowerCase()
    .replace(/[-_.\s]/g, '');
  var pairs = decoded.split(/[&;?#\/]/);
  for (var i = 0; i < pairs.length; i++) {
    var eq = pairs[i].indexOf('=');
    var colon = pairs[i].indexOf(':');
    var cut = eq >= 0 ? eq : colon;
    if (cut > 0 && keyIsSensitive(pairs[i].slice(0, cut))) return true;
    if (cut < 0 && keyIsSensitive(pairs[i])) return true;
  }
  for (var j = 0; j < SENSITIVE_KEY_PARTS.length; j++) {
    var re = new RegExp(SENSITIVE_KEY_PARTS[j] +
      '[a-z0-9]*([=:&;?#/\\\\]|$)');
    if (re.test(decoded)) return true;
  }
  return false;
}

function neverCache(url, request) {
  if (pathIsSensitive(url.pathname)) return true;
  var sensitive = false;
  url.searchParams.forEach(function (value, key) {
    if (keyIsSensitive(key)) sensitive = true;
  });
  if (sensitive) return true;
  if (textHasSensitivePair(url.search)) return true;
  if (textHasSensitivePair(url.hash)) return true;
  /* Request mang phiên đăng nhập: response có thể cá nhân hoá. */
  if (request && request.headers &&
      (request.headers.get('authorization') ||
       request.headers.get('cookie'))) {
    return true;
  }
  return false;
}

/* Chỉ cache response thật sự công khai: ok, không private/no-store/
   no-cache, không Set-Cookie, Vary không chứa * / Authorization /
   Cookie, và không phải JSON (API lọt vào path trang/tĩnh). */
function cacheableResponse(res) {
  if (!res || !res.ok) return false;
  var cc = (res.headers.get('cache-control') || '').toLowerCase();
  if (/(^|,)\s*(private|no-store|no-cache)\b/.test(cc)) return false;
  if (res.headers.get('set-cookie')) return false;
  /* Vary là danh sách: '*' ở bất kỳ vị trí nào (vd
     "Accept-Encoding, *") cũng như Authorization/Cookie trong
     danh sách đều không cache. */
  var varyParts = (res.headers.get('vary') || '').toLowerCase()
    .split(',').map(function (v) { return v.trim(); });
  if (varyParts.indexOf('*') >= 0 ||
      varyParts.indexOf('authorization') >= 0 ||
      varyParts.indexOf('cookie') >= 0) return false;
  var type = (res.headers.get('content-type') || '').toLowerCase();
  if (type.indexOf('application/json') >= 0) return false;
  return true;
}

function isStaticAsset(url) {
  return url.pathname.indexOf('/assets/') === 0 ||
    url.pathname === '/config.js' ||
    url.pathname === '/manifest.webmanifest';
}

/* Khóa cache bỏ fragment: #muc-luc không tạo bản cache riêng và
   fragment nhạy cảm đã bị neverCache chặn từ trước. */
function cacheKey(url) {
  var clean = new URL(url.href);
  clean.hash = '';
  return clean.href;
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then(function (cache) { return cache.addAll(PRECACHE); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys
        .filter(function (k) { return k.indexOf(CACHE_VERSION) !== 0; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return; /* POST/PUT/DELETE: mạng thẳng */
  var url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; /* ảnh ngoài: mạng thẳng */
  if (neverCache(url, request)) return; /* API/checkout/token/...: mạng thẳng */

  if (isStaticAsset(url)) {
    /* Stale-while-revalidate: trả bản cache ngay, nền cập nhật. */
    event.respondWith(
      caches.open(STATIC_CACHE).then(function (cache) {
        return cache.match(cacheKey(url)).then(function (cached) {
          var network = fetch(request).then(function (res) {
            if (cacheableResponse(res)) cache.put(cacheKey(url), res.clone());
            return res;
          }).catch(function () { return cached; });
          return cached || network;
        });
      })
    );
    return;
  }

  if (request.mode === 'navigate' ||
      (request.headers.get('accept') || '').indexOf('text/html') >= 0) {
    /* Trang công khai: network-first, offline mới dùng cache. */
    event.respondWith(
      fetch(request).then(function (res) {
        if (cacheableResponse(res)) {
          var copy = res.clone();
          caches.open(PAGE_CACHE).then(function (cache) {
            cache.put(cacheKey(url), copy);
          });
        }
        return res;
      }).catch(function () {
        return caches.open(PAGE_CACHE).then(function (cache) {
          return cache.match(cacheKey(url));
        }).then(function (cached) {
          if (cached) return cached;
          /* Fallback offline là bản precache ở STATIC_CACHE,
             không nằm trong PAGE_CACHE. */
          return caches.open(STATIC_CACHE).then(function (cache) {
            return cache.match('/index.html');
          });
        });
      })
    );
  }
  /* Còn lại (sitemap/robots...): mạng thẳng, không cache. */
});
