// KENDOMART sitemap.xml + robots.txt động (giai đoạn 4).
// Route: functions/sitemap.xml.js phục vụ /sitemap.xml và
// functions/robots.txt.js phục vụ /robots.txt theo file-based
// routing của Cloudflare Pages Functions (tên file gồm cả phần mở
// rộng). Repo không có file tĩnh sitemap.xml/robots.txt nên hai
// route này không bị file tĩnh che.
import { dedupeProductSlugs } from './ssr.js';

export function xmlEsc(value) {
  return String(value == null ? '' : value).replace(/[<>&"']/g, (c) => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
  }[c]));
}

/* lastmod chỉ ghi khi ngày trong DB parse được; trả dạng
   YYYY-MM-DD (đủ cho sitemap, tránh giờ giấc không chắc). */
export function lastmod(value) {
  if (!value) return '';
  const t = Date.parse(value);
  if (Number.isNaN(t)) return '';
  return new Date(t).toISOString().slice(0, 10);
}

const STATIC_PAGES = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/catalog', changefreq: 'daily', priority: '0.9' },
  { path: '/products', changefreq: 'daily', priority: '0.9' },
  { path: '/guide.html', changefreq: 'monthly', priority: '0.5' },
];

/* Sitemap gồm trang tĩnh + danh mục đang bật (link theo slug,
   fallback id) + sản phẩm đang bán (link theo slug duy nhất như
   SSR /product?slug=). Trần giao thức sitemap là 50.000 URL/file;
   shop vượt trần đó cần tách sitemap index (chưa làm). */
export async function buildSitemap(env, origin) {
  const cats = await env.DB.prepare(
    'SELECT id,slug FROM categories WHERE active=1 ORDER BY sort,id').all();
  const prods = await env.DB.prepare(
    `SELECT id,name,slug,created_at,updated_at FROM products
     WHERE active=1 ORDER BY created_at,id`).all();
  const slugs = dedupeProductSlugs(prods.results);
  const urls = [];
  for (const p of STATIC_PAGES) {
    urls.push({ loc: origin + p.path, changefreq: p.changefreq,
      priority: p.priority });
  }
  /* Slug danh mục trùng/va chạm chéo slug↔id (dữ liệu legacy):
     loc không được trùng và phải trỏ đúng danh mục. Catalog
     resolve cat theo danh mục đầu tiên khớp id HOẶC slug, nên:
     slug bằng id danh mục khác thì fallback cat=<id>; param đã
     dùng hoặc resolve sang danh mục khác thì thử id; cả slug
     lẫn id đều không resolve về chính nó (va chạm không gỡ
     được bằng param) thì bỏ qua thay vì ghi loc trỏ sai. */
  const catIds = new Set(cats.results.map((c) => c.id));
  const seenCatParams = new Set();
  for (const c of cats.results) {
    const preferred = (c.slug && !(c.slug !== c.id && catIds.has(c.slug)))
      ? c.slug : c.id;
    let param = null;
    for (const cand of [preferred, c.id]) {
      if (seenCatParams.has(cand)) continue;
      const resolvesTo = cats.results.find(
        (x) => x.id === cand || x.slug === cand);
      if (resolvesTo === c) { param = cand; break; }
    }
    if (!param) continue;
    seenCatParams.add(param);
    urls.push({
      loc: origin + '/products?cat=' + encodeURIComponent(param),
      changefreq: 'weekly', priority: '0.8',
    });
  }
  prods.results.forEach((p, i) => {
    urls.push({
      loc: origin + '/product?slug=' + encodeURIComponent(slugs[i]),
      /* updated_at rác/không parse được thì fallback created_at. */
      lastmod: lastmod(p.updated_at) || lastmod(p.created_at),
      changefreq: 'weekly', priority: '0.7',
    });
  });
  const body = urls.slice(0, 50000).map((u) =>
    '  <url>\n    <loc>' + xmlEsc(u.loc) + '</loc>\n' +
    (u.lastmod ? '    <lastmod>' + u.lastmod + '</lastmod>\n' : '') +
    (u.changefreq ? '    <changefreq>' + u.changefreq + '</changefreq>\n' : '') +
    (u.priority ? '    <priority>' + u.priority + '</priority>\n' : '') +
    '  </url>').join('\n');
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    body + '\n</urlset>\n';
}

export function buildRobots(origin) {
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /admin.html',
    'Disallow: /account.html',
    'Disallow: /cart.html',
    'Disallow: /checkout.html',
    'Disallow: /login.html',
    'Disallow: /reset.html',
    'Disallow: /verify.html',
    'Disallow: /track.html',
    '',
    'Sitemap: ' + origin + '/sitemap.xml',
    '',
  ].join('\n');
}
