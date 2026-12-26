-- MENKOTE migration 4: đánh giá sản phẩm (reviews).
-- Áp lên D1 live đang có dữ liệu, TRƯỚC khi deploy code giai đoạn 4
-- (code mới đọc/ghi bảng reviews; sitemap/robots/gợi ý tìm kiếm/
-- cron secret/backup/tỉnh-thành 34 không cần bảng mới).
-- Toàn bộ file idempotent (CREATE TABLE/INDEX IF NOT EXISTS),
-- chạy lại nhiều lần không sao. Không có ALTER TABLE trong file
-- này: giai đoạn 4 không thêm cột vào bảng cũ. Nếu sau này bổ sung
-- ALTER vào đây, ghi rõ lệnh đó chỉ chạy một lần và lỗi
-- "duplicate column name" thì bỏ qua như migration3.

-- ===== Đánh giá sản phẩm =====
-- Chỉ khách có đơn đã giao (orders.order_status='delivered') chứa
-- sản phẩm mới tạo được review (cưỡng chế ở API); mỗi đơn + sản
-- phẩm tối đa một review nhờ UNIQUE(order_code, product_id).
-- status: pending (chờ duyệt) / approved (hiện công khai) /
-- rejected (không hiện). moderated_by/moderated_at ghi người duyệt.
CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  order_code TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title TEXT DEFAULT '',
  body TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected')),
  created_at TEXT,
  moderated_by TEXT DEFAULT '',
  moderated_at TEXT,
  UNIQUE (order_code, product_id)
);
CREATE INDEX IF NOT EXISTS idx_reviews_product_status
  ON reviews(product_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_reviews_status
  ON reviews(status, created_at);
CREATE INDEX IF NOT EXISTS idx_reviews_user ON reviews(user_id);
