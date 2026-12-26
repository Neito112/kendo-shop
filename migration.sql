-- MENKOTE migration: áp lên D1 live đang có dữ liệu.
-- Thứ tự bắt buộc: chạy migration này TRƯỚC khi deploy code API mới.
-- Phần 1 idempotent, chạy lại nhiều lần không sao.
-- Phần 2 là ALTER TABLE thêm cột: SQLite/D1 không hỗ trợ
-- ADD COLUMN IF NOT EXISTS, nên mỗi lệnh chỉ chạy MỘT lần.
-- Nếu Console báo "duplicate column name" nghĩa là cột đã có,
-- bỏ qua lệnh đó và chạy tiếp các lệnh còn lại.

-- ===== Phần 1: bảng và index mới (idempotent) =====
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_code TEXT NOT NULL, product_id TEXT,
  product_name TEXT NOT NULL, variant_sku TEXT DEFAULT '', size TEXT DEFAULT '',
  unit_price INTEGER NOT NULL, qty INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_code TEXT NOT NULL, provider TEXT NOT NULL,
  amount INTEGER NOT NULL, status TEXT DEFAULT 'unpaid', transaction_ref TEXT DEFAULT '',
  created_at TEXT, paid_at TEXT, raw_payload TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS coupon_usages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, coupon_id TEXT NOT NULL, code TEXT NOT NULL,
  order_code TEXT NOT NULL, customer_key TEXT DEFAULT '', discount INTEGER DEFAULT 0, used_at TEXT
);
CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY, order_code TEXT DEFAULT '', response_json TEXT DEFAULT '', created_at TEXT
);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_order_items_code ON order_items(order_code);
CREATE INDEX IF NOT EXISTS idx_payments_code ON payments(order_code);
CREATE INDEX IF NOT EXISTS idx_coupon_usages ON coupon_usages(coupon_id,customer_key);

-- ===== Phần 2: thêm cột (chạy một lần, lỗi duplicate column thì bỏ qua) =====
ALTER TABLE categories ADD COLUMN slug TEXT DEFAULT '';
ALTER TABLE categories ADD COLUMN parent_id TEXT;
ALTER TABLE products ADD COLUMN slug TEXT DEFAULT '';
ALTER TABLE orders ADD COLUMN expires_at TEXT;
ALTER TABLE orders ADD COLUMN stock_restored INTEGER DEFAULT 0;
ALTER TABLE coupons ADD COLUMN max_discount INTEGER DEFAULT 0;
ALTER TABLE coupons ADD COLUMN per_user_limit INTEGER DEFAULT 0;

-- ===== Phần 3: backfill + index (idempotent) =====
UPDATE categories SET slug=id WHERE slug IS NULL OR slug='';
UPDATE categories SET parent_id=NULLIF(parent,'') WHERE parent_id IS NULL;
-- Backfill slug bỏ dấu tiếng Việt phổ biến (à/á/ă/â->a, ê->e, ô/ơ->o,
-- ư->u, đ->d, cả hoa lẫn thường) và dấu câu thường gặp thành '-'.
-- Tách nhiều UPDATE ngắn vì lồng ~140 replace trong một câu sẽ tràn
-- parser stack của SQLite/D1. Chạy lại được: chỉ đụng slug còn chứa
-- ký tự ngoài [a-z0-9-], slug đã sạch giữ nguyên.
-- Giới hạn: ký tự ngoài bảng này (dấu câu lạ, chữ nước ngoài) có thể
-- còn sót trong slug cũ; slug sinh mới qua API slugify() luôn sạch.
-- Muốn làm sạch tuyệt đối một sản phẩm cũ: mở Quản trị, lưu lại sản
-- phẩm đó để API sinh lại slug.
UPDATE products SET slug=name WHERE slug IS NULL OR slug='' OR slug GLOB '*[^a-z0-9-]*';
UPDATE products SET slug=replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(slug,'à','a'),'á','a'),'ả','a'),'ã','a'),'ạ','a'),'ă','a'),'ằ','a'),'ắ','a'),'ẳ','a'),'ẵ','a'),'ặ','a'),'â','a') WHERE slug GLOB '*[^a-z0-9-]*';
UPDATE products SET slug=replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(slug,'ầ','a'),'ấ','a'),'ẩ','a'),'ẫ','a'),'ậ','a'),'À','a'),'Á','a'),'Ả','a'),'Ã','a'),'Ạ','a'),'Ă','a'),'Ằ','a') WHERE slug GLOB '*[^a-z0-9-]*';
UPDATE products SET slug=replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(slug,'Ắ','a'),'Ẳ','a'),'Ẵ','a'),'Ặ','a'),'Â','a'),'Ầ','a'),'Ấ','a'),'Ẩ','a'),'Ẫ','a'),'Ậ','a'),'è','e'),'é','e') WHERE slug GLOB '*[^a-z0-9-]*';
UPDATE products SET slug=replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(slug,'ẻ','e'),'ẽ','e'),'ẹ','e'),'ê','e'),'ề','e'),'ế','e'),'ể','e'),'ễ','e'),'ệ','e'),'È','e'),'É','e'),'Ẻ','e') WHERE slug GLOB '*[^a-z0-9-]*';
UPDATE products SET slug=replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(slug,'Ẽ','e'),'Ẹ','e'),'Ê','e'),'Ề','e'),'Ế','e'),'Ể','e'),'Ễ','e'),'Ệ','e'),'ì','i'),'í','i'),'ỉ','i'),'ĩ','i') WHERE slug GLOB '*[^a-z0-9-]*';
UPDATE products SET slug=replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(slug,'ị','i'),'Ì','i'),'Í','i'),'Ỉ','i'),'Ĩ','i'),'Ị','i'),'ò','o'),'ó','o'),'ỏ','o'),'õ','o'),'ọ','o'),'ô','o') WHERE slug GLOB '*[^a-z0-9-]*';
UPDATE products SET slug=replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(slug,'ồ','o'),'ố','o'),'ổ','o'),'ỗ','o'),'ộ','o'),'ơ','o'),'ờ','o'),'ớ','o'),'ở','o'),'ỡ','o'),'ợ','o'),'Ò','o') WHERE slug GLOB '*[^a-z0-9-]*';
UPDATE products SET slug=replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(slug,'Ó','o'),'Ỏ','o'),'Õ','o'),'Ọ','o'),'Ô','o'),'Ồ','o'),'Ố','o'),'Ổ','o'),'Ỗ','o'),'Ộ','o'),'Ơ','o'),'Ờ','o') WHERE slug GLOB '*[^a-z0-9-]*';
UPDATE products SET slug=replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(slug,'Ớ','o'),'Ở','o'),'Ỡ','o'),'Ợ','o'),'ù','u'),'ú','u'),'ủ','u'),'ũ','u'),'ụ','u'),'ư','u'),'ừ','u'),'ứ','u') WHERE slug GLOB '*[^a-z0-9-]*';
UPDATE products SET slug=replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(slug,'ử','u'),'ữ','u'),'ự','u'),'Ù','u'),'Ú','u'),'Ủ','u'),'Ũ','u'),'Ụ','u'),'Ư','u'),'Ừ','u'),'Ứ','u'),'Ử','u') WHERE slug GLOB '*[^a-z0-9-]*';
UPDATE products SET slug=replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(slug,'Ữ','u'),'Ự','u'),'ỳ','y'),'ý','y'),'ỷ','y'),'ỹ','y'),'ỵ','y'),'Ỳ','y'),'Ý','y'),'Ỷ','y'),'Ỹ','y'),'Ỵ','y') WHERE slug GLOB '*[^a-z0-9-]*';
UPDATE products SET slug=replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(slug,'đ','d'),'Đ','d'),' ','-'),'/','-'),'(','-'),')','-'),',','-'),'.','-'),':','-'),';','-'),'+','-'),'&','-') WHERE slug GLOB '*[^a-z0-9-]*';
UPDATE products SET slug=lower(slug) WHERE slug GLOB '*[^a-z0-9-]*';
CREATE INDEX IF NOT EXISTS idx_products_slug ON products(slug);
CREATE INDEX IF NOT EXISTS idx_categories_slug ON categories(slug);
CREATE INDEX IF NOT EXISTS idx_orders_expires ON orders(expires_at,order_status,payment_status);
