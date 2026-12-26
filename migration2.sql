-- MENKOTE migration 2: biến thể SKU theo size + quên mật khẩu.
-- Áp lên D1 live đang có dữ liệu, TRƯỚC khi deploy code API mới
-- (code mới đọc/ghi bảng variants và password_resets).
-- Phần 1 idempotent, chạy lại nhiều lần không sao.
-- Phần 2 là ALTER TABLE thêm cột: SQLite/D1 không hỗ trợ
-- ADD COLUMN IF NOT EXISTS, nên mỗi lệnh chỉ chạy MỘT lần.
-- Nếu Console báo "duplicate column name" nghĩa là cột đã có,
-- bỏ qua lệnh đó và chạy tiếp các lệnh còn lại.
-- Phần 3 backfill variant mặc định, idempotent.

-- ===== Phần 1: bảng và index mới (idempotent) =====
CREATE TABLE IF NOT EXISTS variants (
  id TEXT PRIMARY KEY, product_id TEXT NOT NULL, sku TEXT UNIQUE NOT NULL,
  size TEXT DEFAULT '', price INTEGER NOT NULL, compare_at INTEGER DEFAULT 0,
  stock INTEGER DEFAULT 0, reserved INTEGER DEFAULT 0, weight INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1, created_at TEXT, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_variants_product ON variants(product_id);
CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL,
  expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);

-- ===== Phần 2: thêm cột (chạy một lần, lỗi duplicate column thì bỏ qua) =====
ALTER TABLE order_items ADD COLUMN variant_id TEXT DEFAULT '';

-- ===== Phần 3: backfill variant mặc định (idempotent) =====
-- Mỗi sản phẩm chưa có variant nào nhận một variant mặc định
-- id='var-<product_id>', giá = sale_price nếu có else price,
-- compare_at = price khi đang sale, tồn = products.stock.
-- SKU lấy từ products.sku; sản phẩm không SKU dùng 'P-<id>'.
-- Nếu hai sản phẩm cũ trùng SKU, INSERT OR IGNORE sẽ bỏ qua sản phẩm
-- sau; API ensureDefaultVariant() tự tạo nốt với SKU thêm hậu tố khi
-- sản phẩm đó được đọc/đặt hàng lần đầu.
INSERT OR IGNORE INTO variants
  (id,product_id,sku,size,price,compare_at,stock,reserved,weight,active,created_at,updated_at)
SELECT 'var-' || p.id, p.id,
  CASE WHEN p.sku IS NOT NULL AND p.sku <> '' THEN p.sku ELSE 'P-' || p.id END,
  CASE WHEN p.sizes IS NOT NULL AND p.sizes <> '' AND instr(p.sizes, ',') = 0
       THEN trim(p.sizes) ELSE '' END,
  CASE WHEN p.sale_price > 0 THEN p.sale_price ELSE p.price END,
  CASE WHEN p.sale_price > 0 THEN p.price ELSE 0 END,
  COALESCE(p.stock, 0), 0, 0, 1,
  COALESCE(p.created_at, ''), COALESCE(p.updated_at, '')
FROM products p
WHERE NOT EXISTS (SELECT 1 FROM variants v WHERE v.product_id = p.id);
