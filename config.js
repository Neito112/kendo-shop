// API của shop trên Cloudflare. Trên pages.dev dùng cùng domain.
window.KENDO_API_BASE = location.hostname.endsWith('.pages.dev') ? '' : 'https://kendo-shop.pages.dev';
