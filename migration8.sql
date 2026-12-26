-- MENKOTE migration8 — giai đoạn 8: thẻ quà tặng (gift_cards),
-- điểm thưởng (loyalty_ledger), flash sale (flash_sales) và cột
-- snapshot trên orders/payments.
--
-- Chạy trên D1 live SAU migration7, TRƯỚC khi deploy code giai
-- đoạn 8:
--   npx wrangler d1 execute kendo-shop-db --remote --file=migration8.sql
-- hoặc dán vào Cloudflare Dashboard > D1 > kendo-shop-db > Console.
--
-- Phần 1-3 idempotent (CREATE ... IF NOT EXISTS / INSERT OR
-- IGNORE), chạy lại nguyên file không mất dữ liệu. Phần 4 là các
-- lệnh ALTER TABLE orders/payments ADD COLUMN chỉ chạy MỘT lần,
-- đặt ở CUỐI file (như
-- migration3/5/6) và xếp NGƯỢC thứ tự bản đầu (payments trước,
-- orders sau, gift_card_id cuối cùng): nếu bản đầu từng chạy dở
-- giữa phần 4 (mới có một tiền tố cột), chạy lại nguyên file này
-- sẽ bổ sung đúng các cột còn thiếu TRƯỚC khi chạm lệnh duplicate
-- column đầu tiên, kể cả runner dừng ở lỗi đầu tiên — tự lành,
-- không phải chạy tay. Chạy lại sau khi đã hoàn tất chỉ báo
-- "duplicate column name" ở ALTER đầu phần 4, bỏ qua; mọi
-- bảng/index/settings phần 1-3 đã tạo xong trước nên không đối
-- tượng nào bị phá. Giới hạn còn lại: SQLite/D1 không có ADD
-- COLUMN IF NOT EXISTS, nên nếu chính file này chạy dở giữa
-- phần 4 rồi chạy lại nguyên file, runner dừng ở duplicate đầu
-- tiên và cột sau có thể còn thiếu — khi đó chạy tay các ALTER
-- còn thiếu theo thứ tự ngược lại (cuối file lên đầu), lệnh nào
-- báo duplicate column thì cột đã có, bỏ qua.

-- ===== Phần 1: thẻ quà tặng =====
-- Mã thẻ CHỈ lưu SHA-256 hash (code_hash), không lưu mã gốc ở bất
-- kỳ đâu; mã gốc chỉ trả đúng một lần lúc admin phát hành.
-- code_last4 để admin/khách đối chiếu mà không lộ mã. Số dư trừ
-- nguyên tử bằng UPDATE ... WHERE balance>=? AND status='active'
-- AND chưa hết hạn; hoàn khi hủy/hết hạn đơn đúng một lần nhờ
-- gift_card_usages.status applied -> refunded có điều kiện.
CREATE TABLE IF NOT EXISTS gift_cards (
  id TEXT PRIMARY KEY,
  code_hash TEXT UNIQUE NOT NULL,
  code_last4 TEXT DEFAULT '',
  initial_amount INTEGER NOT NULL CHECK (initial_amount > 0),
  balance INTEGER NOT NULL CHECK (balance >= 0),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','disabled')),
  expires_at TEXT,
  issued_by TEXT DEFAULT '',
  note TEXT DEFAULT '',
  created_at TEXT,
  updated_at TEXT,
  disabled_by TEXT DEFAULT '',
  disabled_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_gift_cards_status
  ON gift_cards(status, created_at);
-- Một đơn dùng tối đa một thẻ (UNIQUE order_code); status là cổng
-- hoàn tiền đúng một lần. Đơn đang tạo dùng order_code tạm
-- '__gift_pending__:<uuid>' rồi đổi sang mã đơn thật trước INSERT.
CREATE TABLE IF NOT EXISTS gift_card_usages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gift_card_id TEXT NOT NULL,
  order_code TEXT UNIQUE NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL DEFAULT 'applied'
    CHECK (status IN ('applied','refunded')),
  created_at TEXT,
  refunded_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_gift_usages_card
  ON gift_card_usages(gift_card_id, created_at);

-- ===== Phần 2: điểm thưởng =====
-- Sổ cái cộng/trừ điểm: số dư = SUM(points) của user. Đổi điểm
-- trừ nguyên tử bằng INSERT ... SELECT ... WHERE SUM >= số điểm
-- đổi trong cùng một câu nên race không âm. Mỗi đơn tối đa một
-- dòng earn / redeem / redeem_refund / clawback nhờ unique index
-- một phần (order_code rỗng cho điều chỉnh tay nhiều lần).
-- clawback (thu hồi điểm đã tích khi đơn delivered bị hoàn tiền
-- qua webhook) có thể đưa số dư âm nếu điểm đã tiêu: đó là nợ
-- điểm có chủ đích, đổi điểm bị chặn tới khi số dư dương trở lại.
CREATE TABLE IF NOT EXISTS loyalty_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  order_code TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL
    CHECK (type IN ('earn','redeem','redeem_refund','clawback','adjust')),
  points INTEGER NOT NULL,
  note TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_loyalty_order_type_unique
  ON loyalty_ledger(order_code, type) WHERE order_code <> '';
CREATE INDEX IF NOT EXISTS idx_loyalty_user
  ON loyalty_ledger(user_id, created_at, id);

-- ===== Phần 3: flash sale + cài đặt điểm =====
-- starts_at/ends_at lưu UTC ISO; admin nhập giờ Việt Nam
-- (Asia/Ho_Chi_Minh) qua API, server quy đổi sang UTC khi lưu và
-- so sánh theo epoch UTC nên khung giờ đúng bất kể múi giờ máy
-- khách. variant_id rỗng = áp mọi variant của sản phẩm. Đúng một
-- trong sale_price (>0) hoặc discount_percent (1-99). Nhiều flash
-- chồng nhau: server lấy giá hiệu dụng thấp nhất.
CREATE TABLE IF NOT EXISTS flash_sales (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  variant_id TEXT NOT NULL DEFAULT '',
  sale_price INTEGER NOT NULL DEFAULT 0 CHECK (sale_price >= 0),
  discount_percent INTEGER NOT NULL DEFAULT 0
    CHECK (discount_percent BETWEEN 0 AND 99),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT DEFAULT '',
  created_at TEXT,
  updated_at TEXT,
  CHECK ((sale_price > 0 AND discount_percent = 0)
      OR (sale_price = 0 AND discount_percent BETWEEN 1 AND 99)),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_flash_sales_window
  ON flash_sales(active, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS idx_flash_sales_product
  ON flash_sales(product_id, variant_id, active);

-- Tỷ lệ điểm (admin đổi qua POST admin/settings, owner/admin):
-- tích 1 điểm mỗi loyaltyEarnVndPerPoint VND tiền hàng đã trả
-- (sau coupon/điểm/thẻ, không tính phí giao hàng); đổi 1 điểm =
-- loyaltyPointValueVnd VND, tối đa loyaltyRedeemMaxPercent % số
-- tiền còn phải trả sau coupon + giao hàng. INSERT OR IGNORE:
-- chạy lại migration không ghi đè cấu hình admin đã đặt.
INSERT OR IGNORE INTO settings(key,value) VALUES
  ('loyaltyEarnVndPerPoint','10000'),
  ('loyaltyPointValueVnd','1000'),
  ('loyaltyRedeemMaxPercent','50');

-- ===== Phần 4: ALTER một lần (duplicate column thì bỏ qua) =====
-- Snapshot thẻ quà/điểm vào đơn + payments để đối soát kể cả khi
-- thẻ bị vô hiệu/hết hạn hay tỷ lệ điểm đổi sau này.
-- loyalty_user_id là tài khoản tích/đổi điểm của đơn (rỗng =
-- khách vãng lai, không tích điểm kể cả khi email trùng tài khoản).
-- Thứ tự ngược bản đầu để tự bổ sung cột thiếu sau chạy dở (xem
-- ghi chú đầu file): payments trước, orders sau.
ALTER TABLE payments ADD COLUMN coupon_discount INTEGER DEFAULT 0;
ALTER TABLE payments ADD COLUMN loyalty_discount INTEGER DEFAULT 0;
ALTER TABLE payments ADD COLUMN gift_amount INTEGER DEFAULT 0;
ALTER TABLE orders ADD COLUMN loyalty_points_earned INTEGER DEFAULT 0;
ALTER TABLE orders ADD COLUMN loyalty_discount INTEGER DEFAULT 0;
ALTER TABLE orders ADD COLUMN loyalty_points_used INTEGER DEFAULT 0;
ALTER TABLE orders ADD COLUMN loyalty_user_id TEXT DEFAULT '';
ALTER TABLE orders ADD COLUMN gift_amount INTEGER DEFAULT 0;
ALTER TABLE orders ADD COLUMN gift_card_last4 TEXT DEFAULT '';
ALTER TABLE orders ADD COLUMN gift_card_id TEXT DEFAULT '';
