-- MENKOTE migration7 — giai đoạn 7: thông báo hết hàng
-- (stock_alerts), nhắc giỏ bỏ quên (cart_reminders), ngưỡng tồn
-- thấp (settings.lowStockThreshold).
--
-- Chạy trên D1 live SAU migration6, TRƯỚC khi deploy code giai
-- đoạn 7:
--   npx wrangler d1 execute kendo-shop-db --remote --file=migration7.sql
-- hoặc dán vào Cloudflare Dashboard > D1 > kendo-shop-db > Console.
--
-- Idempotent hoàn toàn: mọi lệnh đều CREATE ... IF NOT EXISTS /
-- INSERT OR IGNORE, KHÔNG có ALTER TABLE nên chạy lại nguyên file
-- bao nhiêu lần cũng sạch, không lỗi duplicate column, không mất
-- dữ liệu. Đánh dấu giỏ đã nhắc nằm ở bảng riêng cart_reminders
-- (không thêm cột vào carts) chính vì lý do này.

-- Đăng ký nhận email khi sản phẩm/variant có hàng lại.
-- variant_id='' nghĩa là theo dõi cấp sản phẩm (variant đang bán
-- bất kỳ có hàng). status pending -> notified đúng một lần khi
-- tồn lên >0 và mail đã ghi vào mail_queue (migration6).
CREATE TABLE IF NOT EXISTS stock_alerts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  product_id TEXT NOT NULL,
  variant_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','notified')),
  created_at TEXT,
  notified_at TEXT
);
-- Một email chỉ có một đăng ký pending cho cùng sản phẩm+variant:
-- đăng ký trùng là idempotent, không gửi trùng. Đăng ký lại sau
-- khi đã notified được phép (dòng pending mới).
CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_alerts_pending_unique
  ON stock_alerts(email, product_id, variant_id)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_stock_alerts_product_status
  ON stock_alerts(product_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_stock_alerts_email
  ON stock_alerts(email, created_at);

-- Dấu đã nhắc giỏ bỏ quên: một dòng cho mỗi giỏ đã nhắc (cron
-- POST /api/admin/carts/remind-abandoned chiếm bằng INSERT OR
-- IGNORE theo cart_id rồi mới ghi mail_queue, nên hai lượt cron
-- song song không nhắc trùng). Giỏ rỗng/đặt hàng xong thì API
-- xóa dòng này để giỏ chứa hàng lần sau được nhắc lại.
CREATE TABLE IF NOT EXISTS cart_reminders (
  cart_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  reminded_at TEXT,
  cart_updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_cart_reminders_user
  ON cart_reminders(user_id, reminded_at);

-- Ngưỡng cảnh báo tồn thấp cho dashboard quản trị (variant tồn
-- <= ngưỡng). Mặc định 3 như dashboard cũ; admin đổi qua
-- POST /api/admin/settings khóa lowStockThreshold (0-10000).
-- INSERT OR IGNORE: chạy lại migration không ghi đè ngưỡng
-- admin đã cấu hình.
INSERT OR IGNORE INTO settings(key,value) VALUES
  ('lowStockThreshold','3');
