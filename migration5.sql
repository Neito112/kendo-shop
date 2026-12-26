-- MENKOTE migration 5: webhook thanh toán generic, danh sách yêu
-- thích (wishlists). Báo cáo admin/xuất CSV/nhập sản phẩm CSV và
-- gửi mail Resend không cần bảng mới (mail/webhook cấu hình bằng
-- biến môi trường, xem README mục giai đoạn 5).
-- Áp lên D1 live đang có dữ liệu, TRƯỚC khi deploy code giai đoạn 5
-- (code mới đọc/ghi wishlists/payment_webhooks và cột
-- orders.paid_at; chưa áp thì các API đó trả 501 rõ ràng, luồng cũ
-- không vỡ).
-- Phần tạo bảng/index idempotent (CREATE ... IF NOT EXISTS), chạy
-- lại nhiều lần không sao. Riêng ALTER TABLE ở phần 2 CHỈ CHẠY MỘT
-- LẦN: chạy lại báo lỗi "duplicate column name" thì bỏ qua lệnh đó
-- (cột đã có), các lệnh còn lại vẫn chạy bình thường.

-- ===== Phần 1 (idempotent): bảng mới =====

-- Danh sách yêu thích của khách đăng nhập: user_id là email tài
-- khoản (khớp users.email / addresses.user_id / reviews.user_id).
-- Khóa chính (user_id, product_id) bảo đảm mỗi khách một sản phẩm
-- tối đa một dòng; thêm trùng là idempotent ở API.
CREATE TABLE IF NOT EXISTS wishlists (
  user_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  created_at TEXT,
  PRIMARY KEY (user_id, product_id)
);
CREATE INDEX IF NOT EXISTS idx_wishlists_user
  ON wishlists(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_wishlists_product
  ON wishlists(product_id);

-- Sổ webhook thanh toán đã nhận: txn_id là mã giao dịch phía nhà
-- cung cấp (provider txn id), khóa chính để idempotent — cùng
-- txnId gửi lại không cập nhật đơn hai lần. Chỉ lưu trường đã
-- validate (order_code/amount/status), không lưu raw payload,
-- không lưu chữ ký/secret. result: processing/processed/ignored.
CREATE TABLE IF NOT EXISTS payment_webhooks (
  txn_id TEXT PRIMARY KEY,
  order_code TEXT NOT NULL,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('paid','failed','refunded')),
  result TEXT DEFAULT '',
  created_at TEXT,
  processed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_payment_webhooks_order
  ON payment_webhooks(order_code, created_at);

-- Index phục vụ báo cáo doanh thu theo ngày / top sản phẩm.
CREATE INDEX IF NOT EXISTS idx_orders_created
  ON orders(created_at, order_status);
CREATE INDEX IF NOT EXISTS idx_order_items_product
  ON order_items(product_id, order_code);

-- ===== Phần 2 (chạy một lần): cột mốc thanh toán trên đơn =====
-- orders.paid_at ghi thời điểm đơn được ghi nhận đã thanh toán
-- (webhook paid hoặc admin đánh dấu tay); hoàn tiền giữ nguyên
-- mốc này làm lịch sử. Lệnh dưới chỉ chạy một lần, lỗi
-- "duplicate column name" khi chạy lại thì bỏ qua.
ALTER TABLE orders ADD COLUMN paid_at TEXT;
