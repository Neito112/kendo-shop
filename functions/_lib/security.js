// MENKOTE security headers dùng chung (giai đoạn 7).
// File tĩnh nhận header qua _headers ở gốc repo (Cloudflare Pages);
// response do Functions sinh (API, SSR catalog/product, sitemap,
// robots) KHÔNG đi qua _headers nên phải gắn tại đây. Hai nơi phải
// khớp nhau — harness-r17 kiểm tra _headers chứa đúng CSP này.
//
// CSP giai đoạn 8: đã gỡ toàn bộ inline event handler + inline
// style trong HTML tĩnh, assets/app.js (data-action + delegated
// listener, class utility trong app.css) và SSR, nên script-src/
// style-src chỉ còn 'self', KHÔNG 'unsafe-inline'. Ngoại lệ duy
// nhất còn lại: khối JSON-LD <script type="application/ld+json">
// trong SSR — đây là data block không thực thi, trình duyệt không
// đòi 'unsafe-inline' cho nó; nội dung đã escape chống phá thẻ.
// img-src cho https:/data: để ảnh sản phẩm ngoài (R2/custom domain/
// URL admin nhập) và OG image không vỡ; connect-src cho API cùng
// origin + domain pages.dev (bản xem trước github.io gọi API ở đó).
// Giai đoạn 9 analytics: KHÔNG mở script-src cho bên thứ ba —
// loader analytics cùng origin (assets/analytics.js) chỉ được nạp
// sau khi khách đồng ý cookie VÀ shop đã cấu hình GA measurement
// ID, rồi gửi page_view tới Google Analytics qua connect-src các
// domain collect dưới đây. Chưa đồng ý/chưa cấu hình ID thì không
// script analytics nào được tải, CSP allowlist tự nó không tải gì.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' https: data:",
  "font-src 'self' data:",
  "connect-src 'self' https://kendo-shop.pages.dev https://www.google-analytics.com https://region1.google-analytics.com https://analytics.google.com",
  "media-src 'self' https: data:",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const SECURITY_HEADERS = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), ' +
    'magnetometer=(), gyroscope=(), accelerometer=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

/* Gắn security header vào response Functions, giữ nguyên status/
   body/header nghiệp vụ (Content-Type, Cache-Control, CORS...).
   Không ghi đè header đã có chủ đích từ handler. */
export function withSecurityHeaders(res) {
  const headers = new Headers(res.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(name)) headers.set(name, value);
  }
  return new Response(res.body, { status: res.status, headers });
}
