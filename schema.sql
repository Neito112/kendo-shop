-- KENDOMART — Cloudflare D1 schema + seed danh mục/cài đặt (không seed sản phẩm)
-- Chạy trong Cloudflare Dashboard > D1 > kendo-shop-db > Console,
-- hoặc: npx wrangler d1 execute kendo-shop-db --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT DEFAULT '', parent TEXT DEFAULT '', parent_id TEXT,
  sort INTEGER DEFAULT 0, active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY, sku TEXT, name TEXT NOT NULL, slug TEXT DEFAULT '', category TEXT, brand TEXT DEFAULT '',
  price INTEGER NOT NULL, sale_price INTEGER DEFAULT 0, stock INTEGER DEFAULT 0,
  sizes TEXT DEFAULT '', image_url TEXT DEFAULT '', description TEXT DEFAULT '',
  badge TEXT DEFAULT '', active INTEGER DEFAULT 1,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE TABLE IF NOT EXISTS users (
  email TEXT PRIMARY KEY, name TEXT, role TEXT NOT NULL DEFAULT 'customer',
  phone TEXT DEFAULT '', address TEXT DEFAULT '', status TEXT DEFAULT 'active',
  password_salt TEXT, password_hash TEXT, created_at TEXT, last_login_at TEXT,
  email_verified INTEGER DEFAULT 0, referral_code TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, created_at TEXT,
  customer_email TEXT, customer_name TEXT, phone TEXT, address TEXT,
  items_json TEXT, subtotal INTEGER, shipping_fee INTEGER, discount INTEGER, total INTEGER,
  payment_method TEXT, payment_status TEXT DEFAULT 'unpaid', paid_at TEXT, expires_at TEXT, stock_restored INTEGER DEFAULT 0,
  order_status TEXT DEFAULT 'new', note TEXT, updated_at TEXT, updated_by TEXT,
  gift_card_id TEXT DEFAULT '', gift_card_last4 TEXT DEFAULT '',
  gift_amount INTEGER DEFAULT 0, loyalty_user_id TEXT DEFAULT '',
  loyalty_points_used INTEGER DEFAULT 0, loyalty_discount INTEGER DEFAULT 0,
  loyalty_points_earned INTEGER DEFAULT 0, bundle_discount INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS coupons (
  id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, type TEXT DEFAULT 'percent',
  value INTEGER DEFAULT 0, min_subtotal INTEGER DEFAULT 0,
  starts_at TEXT, ends_at TEXT, usage_limit INTEGER DEFAULT 0,
  used_count INTEGER DEFAULT 0, max_discount INTEGER DEFAULT 0, per_user_limit INTEGER DEFAULT 0, active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, actor TEXT, action TEXT, target TEXT, detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_orders_email ON orders(customer_email);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(order_status);
CREATE INDEX IF NOT EXISTS idx_sessions_email ON sessions(email);


CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_code TEXT NOT NULL, product_id TEXT,
  product_name TEXT NOT NULL, variant_id TEXT DEFAULT '', variant_sku TEXT DEFAULT '', size TEXT DEFAULT '',
  unit_price INTEGER NOT NULL, qty INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS variants (
  id TEXT PRIMARY KEY, product_id TEXT NOT NULL, sku TEXT UNIQUE NOT NULL,
  size TEXT DEFAULT '', price INTEGER NOT NULL, compare_at INTEGER DEFAULT 0,
  stock INTEGER DEFAULT 0, reserved INTEGER DEFAULT 0, weight INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1, created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL,
  expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_code TEXT NOT NULL, provider TEXT NOT NULL,
  amount INTEGER NOT NULL, status TEXT DEFAULT 'unpaid', transaction_ref TEXT DEFAULT '',
  created_at TEXT, paid_at TEXT, raw_payload TEXT DEFAULT '',
  gift_amount INTEGER DEFAULT 0, loyalty_discount INTEGER DEFAULT 0,
  coupon_discount INTEGER DEFAULT 0, bundle_discount INTEGER DEFAULT 0,
  cancelled_unpaid INTEGER DEFAULT 0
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
CREATE INDEX IF NOT EXISTS idx_variants_product ON variants(product_id);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);
CREATE INDEX IF NOT EXISTS idx_payments_code ON payments(order_code);
CREATE INDEX IF NOT EXISTS idx_coupon_usages ON coupon_usages(coupon_id,customer_key);
-- Slug sản phẩm duy nhất (bỏ qua slug rỗng của dữ liệu cũ). Định
-- nghĩa index khớp migration3.sql; DB cũ có slug trùng chạy
-- migration3.sql để dedup (kể cả chuỗi va chạm hậu tố) trước.
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_slug_unique
  ON products(slug) WHERE slug IS NOT NULL AND slug <> '';
CREATE INDEX IF NOT EXISTS idx_categories_slug ON categories(slug);
CREATE INDEX IF NOT EXISTS idx_orders_expires ON orders(expires_at,order_status,payment_status);

-- Giai đoạn 3: giỏ hàng phía server + nhiều địa chỉ mỗi khách
-- (cài mới gồm sẵn; D1 live cũ chạy migration3.sql).
CREATE TABLE IF NOT EXISTS carts (
  id TEXT PRIMARY KEY, session_id TEXT, user_id TEXT,
  created_at TEXT, updated_at TEXT, expires_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_carts_session
  ON carts(session_id) WHERE session_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_carts_user
  ON carts(user_id) WHERE user_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS cart_items (
  id TEXT PRIMARY KEY, cart_id TEXT NOT NULL, product_id TEXT NOT NULL,
  variant_id TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1,
  created_at TEXT, updated_at TEXT, UNIQUE(cart_id, variant_id)
);
CREATE INDEX IF NOT EXISTS idx_cart_items_cart ON cart_items(cart_id);
CREATE INDEX IF NOT EXISTS idx_cart_items_variant ON cart_items(variant_id);
CREATE TABLE IF NOT EXISTS addresses (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, label TEXT DEFAULT '',
  name TEXT NOT NULL, phone TEXT NOT NULL, province TEXT DEFAULT '',
  district TEXT DEFAULT '', ward TEXT DEFAULT '', address TEXT NOT NULL,
  is_default INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_addresses_user ON addresses(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_addresses_one_default
  ON addresses(user_id) WHERE is_default = 1;

-- Giai đoạn 4: đánh giá sản phẩm (cài mới gồm sẵn; D1 live cũ
-- chạy migration4.sql). Định nghĩa khớp migration4.sql.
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

-- Giai đoạn 5: yêu thích + sổ webhook thanh toán (cài mới gồm sẵn;
-- D1 live cũ chạy migration5.sql, trong đó ALTER orders.paid_at
-- chỉ chạy một lần). Định nghĩa khớp migration5.sql.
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
CREATE INDEX IF NOT EXISTS idx_orders_created
  ON orders(created_at, order_status);
CREATE INDEX IF NOT EXISTS idx_order_items_product
  ON order_items(product_id, order_code);

-- Giai đoạn 6: xác thực email + hàng đợi mail + SKU duy nhất
-- không phân biệt hoa/thường ở cả hai bảng (cài mới gồm sẵn; D1
-- live cũ chạy migration6.sql, trong đó ALTER
-- users.email_verified chỉ chạy một lần và phải dedup SKU trùng
-- khác hoa/thường — variant/variant, products/products và chéo
-- products/variant — trước khi tạo index/trigger). Định nghĩa
-- khớp migration6.sql.
CREATE TABLE IF NOT EXISTS email_verifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_email_verifications_user
  ON email_verifications(user_id, created_at);
CREATE TABLE IF NOT EXISTS mail_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  "to" TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT DEFAULT '',
  html TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','sent','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT,
  last_error TEXT DEFAULT '',
  created_at TEXT,
  updated_at TEXT,
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_mail_queue_due
  ON mail_queue(status, next_attempt_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_variants_sku_nocase
  ON variants(sku COLLATE NOCASE);
-- SKU cấp sản phẩm cũng duy nhất NOCASE ở tầng DB (index một
-- phần: sku rỗng/NULL không tính, nhiều sản phẩm cùng rỗng được).
-- Precheck ở API chỉ cho lỗi 409 thân thiện; index này mới là
-- chốt chặn race hai request cùng qua precheck.
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_sku_nocase
  ON products(sku COLLATE NOCASE) WHERE sku <> '';
-- Guard chéo hai bảng: products.sku không trùng variants.sku của
-- sản phẩm KHÁC và ngược lại (loại trừ chính chủ: product trùng
-- SKU variant của mình, đổi hoa/thường SKU của mình đều được).
-- Trigger chạy trong cùng transaction của DB.batch nên batch
-- thua race rollback toàn bộ, không mồ côi/ghi dở. Chỉ kích hoạt
-- khi ghi cột sku (update giá/tồn/tên không đụng sku không bị
-- chặn). RAISE(ABORT) cho mã 'sku_cross_conflict' để API map 409.
CREATE TRIGGER IF NOT EXISTS trg_products_sku_cross_insert
BEFORE INSERT ON products
WHEN NEW.sku IS NOT NULL AND NEW.sku <> ''
  AND EXISTS (SELECT 1 FROM variants
    WHERE sku = NEW.sku COLLATE NOCASE AND product_id <> NEW.id)
BEGIN
  SELECT RAISE(ABORT,
    'sku_cross_conflict: products.sku trùng variants.sku của sản phẩm khác');
END;
CREATE TRIGGER IF NOT EXISTS trg_products_sku_cross_update
BEFORE UPDATE OF sku ON products
WHEN NEW.sku IS NOT NULL AND NEW.sku <> ''
  AND EXISTS (SELECT 1 FROM variants
    WHERE sku = NEW.sku COLLATE NOCASE AND product_id <> NEW.id)
BEGIN
  SELECT RAISE(ABORT,
    'sku_cross_conflict: products.sku trùng variants.sku của sản phẩm khác');
END;
CREATE TRIGGER IF NOT EXISTS trg_variants_sku_cross_insert
BEFORE INSERT ON variants
WHEN NEW.sku IS NOT NULL AND NEW.sku <> ''
  AND EXISTS (SELECT 1 FROM products
    WHERE sku = NEW.sku COLLATE NOCASE AND id <> NEW.product_id)
BEGIN
  SELECT RAISE(ABORT,
    'sku_cross_conflict: variants.sku trùng products.sku của sản phẩm khác');
END;
CREATE TRIGGER IF NOT EXISTS trg_variants_sku_cross_update
BEFORE UPDATE OF sku, product_id ON variants
WHEN NEW.sku IS NOT NULL AND NEW.sku <> ''
  AND EXISTS (SELECT 1 FROM products
    WHERE sku = NEW.sku COLLATE NOCASE AND id <> NEW.product_id)
BEGIN
  SELECT RAISE(ABORT,
    'sku_cross_conflict: variants.sku trùng products.sku của sản phẩm khác');
END;

-- Giai đoạn 7: thông báo hết hàng + nhắc giỏ bỏ quên (cài mới gồm
-- sẵn; D1 live cũ chạy migration7.sql). Định nghĩa khớp
-- migration7.sql, idempotent, không ALTER.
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
CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_alerts_pending_unique
  ON stock_alerts(email, product_id, variant_id)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_stock_alerts_product_status
  ON stock_alerts(product_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_stock_alerts_email
  ON stock_alerts(email, created_at);
CREATE TABLE IF NOT EXISTS cart_reminders (
  cart_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  reminded_at TEXT,
  cart_updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_cart_reminders_user
  ON cart_reminders(user_id, reminded_at);

-- Giai đoạn 8: thẻ quà tặng + điểm thưởng + flash sale (cài mới
-- gồm sẵn; D1 live cũ chạy migration8.sql). Định nghĩa khớp
-- migration8.sql phần 1-3; cột snapshot orders/payments nằm ngay
-- trong CREATE TABLE ở trên.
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
CREATE TABLE IF NOT EXISTS loyalty_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  order_code TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL
    CHECK (type IN ('earn','redeem','redeem_refund','clawback','adjust',
      'referral_reward','referral_bonus','referral_clawback',
      'referral_bonus_clawback')),
  points INTEGER NOT NULL,
  note TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_loyalty_order_type_unique
  ON loyalty_ledger(order_code, type) WHERE order_code <> '';
CREATE INDEX IF NOT EXISTS idx_loyalty_user
  ON loyalty_ledger(user_id, created_at, id);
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

-- Giai đoạn 9: hỏi đáp sản phẩm + combo/bundle + giới thiệu bạn
-- (cài mới gồm sẵn; D1 live cũ chạy migration9.sql). Định nghĩa
-- khớp migration9.sql phần 1-3 + phần 6; cột users.referral_code
-- và snapshot bundle_discount orders/payments nằm ngay trong
-- CREATE TABLE ở trên, type điểm referral_* trong loyalty_ledger.
CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  user_id TEXT NOT NULL DEFAULT '',
  guest_name TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  answer TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected')),
  created_at TEXT,
  updated_at TEXT,
  answered_by TEXT NOT NULL DEFAULT '',
  answered_at TEXT,
  moderated_by TEXT NOT NULL DEFAULT '',
  moderated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_questions_product_status
  ON questions(product_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_questions_status
  ON questions(status, created_at);
CREATE TABLE IF NOT EXISTS bundle_rules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  left_type TEXT NOT NULL CHECK (left_type IN ('category','product')),
  left_id TEXT NOT NULL,
  right_type TEXT NOT NULL CHECK (right_type IN ('category','product')),
  right_id TEXT NOT NULL,
  min_qty_left INTEGER NOT NULL DEFAULT 1 CHECK (min_qty_left >= 1),
  min_qty_right INTEGER NOT NULL DEFAULT 1 CHECK (min_qty_right >= 1),
  discount_type TEXT NOT NULL DEFAULT 'percent'
    CHECK (discount_type IN ('percent','fixed')),
  discount_value INTEGER NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  max_discount INTEGER NOT NULL DEFAULT 0 CHECK (max_discount >= 0),
  priority INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT,
  ends_at TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT,
  updated_at TEXT,
  CHECK ((discount_type = 'percent' AND discount_value BETWEEN 1 AND 99)
      OR (discount_type = 'fixed' AND discount_value > 0)),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_bundle_rules_active
  ON bundle_rules(active, priority, created_at);
CREATE TABLE IF NOT EXISTS order_bundle_discounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_code TEXT NOT NULL,
  rule_id TEXT NOT NULL DEFAULT '',
  rule_name TEXT NOT NULL DEFAULT '',
  sets INTEGER NOT NULL DEFAULT 1 CHECK (sets >= 1),
  discount INTEGER NOT NULL CHECK (discount > 0),
  detail_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_order_bundle_code
  ON order_bundle_discounts(order_code);
CREATE TABLE IF NOT EXISTS referrals (
  id TEXT PRIMARY KEY,
  referrer_email TEXT NOT NULL,
  referee_email TEXT UNIQUE NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','rewarded','clawed_back','ineligible')),
  first_order_code TEXT NOT NULL DEFAULT '',
  reward_points INTEGER NOT NULL DEFAULT 0,
  referee_points INTEGER NOT NULL DEFAULT 0,
  created_at TEXT,
  rewarded_at TEXT,
  clawed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_referrals_referrer
  ON referrals(referrer_email, created_at);
CREATE INDEX IF NOT EXISTS idx_referrals_status
  ON referrals(status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_referral_code
  ON users(referral_code COLLATE NOCASE)
  WHERE referral_code IS NOT NULL AND referral_code <> '';


INSERT OR IGNORE INTO categories(id,name,slug,parent,parent_id,sort,active) VALUES
  ('bogu','Bogu (giáp)','bogu','',NULL,1,1),
  ('uniform','Đồng phục','dong-phuc','',NULL,2,1),
  ('shinai','Shinai','shinai','',NULL,3,1),
  ('bokken','Bokken','bokken','',NULL,4,1),
  ('bag','Túi đựng','tui-dung','',NULL,5,1),
  ('goods','Phụ kiện kendo','phu-kien-kendo','',NULL,6,1);

INSERT OR IGNORE INTO settings(key,value) VALUES
  ('shopName','KENDOMART'),
  ('shippingFee','0'),
  ('freeShipFrom','0'),
  ('bankInfo',''),
  ('lowStockThreshold','3'),
  ('loyaltyEarnVndPerPoint','10000'),
  ('loyaltyPointValueVnd','1000'),
  ('loyaltyRedeemMaxPercent','50'),
  ('referralRewardPoints','50'),
  ('referralRefereePoints','20'),
  ('referralMinOrderVnd','0'),
  ('gaMeasurementId','');

-- Không seed sản phẩm: catalog chỉ chứa sản phẩm thật do chủ shop nhập trong Quản trị.
