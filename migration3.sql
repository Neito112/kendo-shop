-- MENKOTE migration 3: giỏ hàng phía server + nhiều địa chỉ mỗi khách.
-- Áp lên D1 live đang có dữ liệu, TRƯỚC khi deploy code giai đoạn 3
-- (code mới đọc/ghi carts, cart_items, addresses; SSR catalog/product
-- chỉ đọc products/variants/categories nên không cần migration riêng).
-- Phần CREATE TABLE/INDEX idempotent, chạy lại nhiều lần không sao.
-- Riêng ALTER TABLE carts ADD COLUMN expires_at ở cuối chỉ chạy một
-- lần: lỗi "duplicate column name" nghĩa là cột đã có, bỏ qua lệnh
-- đó và chạy tiếp các lệnh còn lại. Code cũng tự chịu được DB chưa
-- có cột expires_at (hết hạn giỏ guest theo updated_at).

-- ===== Giỏ hàng phía server =====
-- Một giỏ cho mỗi khách vãng lai (session_id) hoặc mỗi tài khoản
-- (user_id = email, khóa chính của bảng users).
CREATE TABLE IF NOT EXISTS carts (
  id TEXT PRIMARY KEY,
  session_id TEXT,
  user_id TEXT,
  created_at TEXT,
  updated_at TEXT
  -- expires_at được thêm bằng ALTER ở cuối file (cả DB mới lẫn cũ).
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_carts_session
  ON carts(session_id) WHERE session_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_carts_user
  ON carts(user_id) WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS cart_items (
  id TEXT PRIMARY KEY,
  cart_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1,
  created_at TEXT,
  updated_at TEXT,
  UNIQUE(cart_id, variant_id)
);
CREATE INDEX IF NOT EXISTS idx_cart_items_cart ON cart_items(cart_id);
CREATE INDEX IF NOT EXISTS idx_cart_items_variant ON cart_items(variant_id);

-- ===== Nhiều địa chỉ giao hàng mỗi khách =====
CREATE TABLE IF NOT EXISTS addresses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  label TEXT DEFAULT '',
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  province TEXT DEFAULT '',
  district TEXT DEFAULT '',
  ward TEXT DEFAULT '',
  address TEXT NOT NULL,
  is_default INTEGER DEFAULT 0,
  created_at TEXT,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_addresses_user ON addresses(user_id);
-- Mặc định duy nhất cho mỗi tài khoản, cưỡng chế ngay ở tầng DB.
CREATE UNIQUE INDEX IF NOT EXISTS idx_addresses_one_default
  ON addresses(user_id) WHERE is_default = 1;

-- ===== Slug sản phẩm duy nhất (vòng sửa 2+3 giai đoạn 3) =====
-- DB cũ có thể còn slug trùng, kể cả chuỗi va chạm hậu tố kiểu
-- a / a / a-<id của bản trùng> / a-<id>-dedup-xxx...: hậu tố đơn
-- giản slug||'-'||id vẫn va vào slug có sẵn. Thuật toán thuần SQL:
-- bản sớm nhất (created_at, rồi id) của mỗi slug giữ slug gốc;
-- các bản trùng nhận
--   slug || '-' || hex(id) || '-dedup-' || 'x' lặp (max_len+1)
-- trong đó max_len là độ dài slug dài nhất hiện có (lưu ở bảng
-- phụ tạm thời bên dưới để mọi dòng dùng cùng một độ dài đệm,
-- không đổi trong lúc UPDATE). Chứng minh không va chạm:
-- 1) Slug mới dài hơn max_len nên không thể bằng bất kỳ slug gốc
--    nào đang được giữ (mọi slug gốc đều dài <= max_len).
-- 2) Hai slug mới bằng nhau thì bỏ đệm '-dedup-xxx...' cố định ở
--    cuối còn slug||'-'||hex(id) bằng nhau; hex(id) không chứa
--    '-' nên dấu '-' cuối cùng tách duy nhất slug gốc và hex(id),
--    suy ra cùng slug gốc và cùng id, tức cùng một dòng.
-- Vậy sau UPDATE mọi slug không rỗng đều duy nhất và unique index
-- tạo thành công. Chạy lại phần dedup là idempotent: không còn
-- slug trùng thì UPDATE không chạm dòng nào. Slug rỗng/NULL giữ
-- nguyên (index một phần bỏ qua). Admin sửa lại sản phẩm sẽ rút
-- gọn slug thành dạng -2, -3... qua dedup phía code.
-- Bảng phụ chỉ chứa một số nguyên, bị DROP ngay trong file này;
-- nếu migration dừng giữa chừng, chạy lại từ đầu file là an toàn.
DROP TABLE IF EXISTS _menkote_slug_dedup;
CREATE TABLE _menkote_slug_dedup (max_len INTEGER);
INSERT INTO _menkote_slug_dedup
  SELECT COALESCE(MAX(length(slug)), 0) FROM products
  WHERE slug IS NOT NULL AND slug <> '';
UPDATE products
SET slug = slug || '-' || hex(id) || '-dedup-' ||
  replace(hex(zeroblob((SELECT max_len + 1 FROM _menkote_slug_dedup))), '00', 'x')
WHERE slug IS NOT NULL AND slug <> ''
  AND EXISTS (SELECT 1 FROM products p2 WHERE p2.slug = products.slug
    AND (COALESCE(p2.created_at, '') < COALESCE(products.created_at, '')
      OR (COALESCE(p2.created_at, '') = COALESCE(products.created_at, '')
          AND p2.id < products.id)));
DROP TABLE _menkote_slug_dedup;
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_slug_unique
  ON products(slug) WHERE slug IS NOT NULL AND slug <> '';

-- ===== Hạn giỏ khách vãng lai =====
-- Chỉ chạy một lần; "duplicate column name" = cột đã có, bỏ qua.
ALTER TABLE carts ADD COLUMN expires_at TEXT;
