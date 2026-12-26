// KENDOMART robots.txt động — route /robots.txt (Pages Functions).
// Không cần D1: chặn /api/ và trang quản trị/tài khoản/giỏ/thanh
// toán/đăng nhập/tra đơn, trỏ về sitemap cùng origin.
import { buildRobots } from './_lib/site.js';
import { withSecurityHeaders } from './_lib/security.js';

export async function onRequestGet(context) {
  const origin = new URL(context.request.url).origin;
  return withSecurityHeaders(new Response(buildRobots(origin), {
    status: 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400' },
  }));
}
