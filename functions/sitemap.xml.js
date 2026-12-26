// KENDOMART sitemap động — route /sitemap.xml (Pages Functions).
// Nội dung sinh từ D1 lúc request: trang tĩnh + danh mục + sản
// phẩm đang bán. D1 lỗi/thiếu binding: trả 503 rõ ràng thay vì
// sitemap thiếu sản phẩm khiến crawler hiểu nhầm catalog trống.
import { buildSitemap } from './_lib/site.js';
import { withSecurityHeaders } from './_lib/security.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const origin = new URL(request.url).origin;
  if (!env.DB) {
    return withSecurityHeaders(new Response('Sitemap temporarily unavailable\n', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store' },
    }));
  }
  try {
    const xml = await buildSitemap(env, origin);
    return withSecurityHeaders(new Response(xml, {
      status: 200,
      headers: { 'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=300, s-maxage=3600' },
    }));
  } catch {
    return withSecurityHeaders(new Response('Sitemap temporarily unavailable\n', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store' },
    }));
  }
}
