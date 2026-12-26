-- MENKOTE migration9 — giai đoạn 9: hỏi đáp sản phẩm (questions),
-- combo/bundle (bundle_rules + snapshot order_bundle_discounts),
-- giới thiệu bạn (users.referral_code + referrals, thưởng điểm qua
-- loyalty_ledger type referral_*), snapshot bundle_discount trên
-- orders/payments, cài đặt referral + GA measurement ID, cột cờ
-- payments.cancelled_unpaid (phần 5 ALTER + phần 7 backfill từ
-- marker exact-line trong raw_payload) giữ điểm cố định
-- hủy-chưa-trả qua backup/restore không mang raw_payload.
-- Dòng thời gian đơn và banner consent không cần bảng mới (timeline
-- suy từ audit_log + trạng thái đơn; consent lưu phía trình duyệt).
--
-- Chạy trên D1 live SAU migration8, TRƯỚC khi deploy code giai
-- đoạn 9:
--   npx wrangler d1 execute kendo-shop-db --remote --file=migration9.sql
-- hoặc dán vào Cloudflare Dashboard > D1 > kendo-shop-db > Console.
--
-- Phần 1-4 idempotent (CREATE ... IF NOT EXISTS / INSERT OR IGNORE
-- / dựng lại loyalty_ledger giữ nguyên dữ liệu), chạy lại nguyên
-- file không mất dữ liệu. Phần 5 là các lệnh ALTER TABLE ADD COLUMN
-- chỉ chạy MỘT lần, đặt ở CUỐI file (bài học migration6/8: ALTER
-- không được đứng trước phần idempotent, nếu không lần chạy đầu
-- dừng giữa chừng sẽ khiến lần chạy lại dừng ở duplicate column
-- trước khi các đối tượng còn thiếu được tạo). Phần 6 (unique index
-- referral_code + backfill mã giới thiệu) phải đứng sau ALTER vì
-- cột referral_code chỉ tồn tại từ phần 5; backfill cấp mã từ
-- pool ứng viên chưa ai giữ gán theo thứ tự rowid (xem phần 6)
-- nên duy nhất tuyệt đối và chạy lại không đổi mã đã cấp.
-- Chạy lại sau khi đã hoàn tất chỉ báo "duplicate column name" ở
-- ALTER đầu phần 5, bỏ qua; mọi bảng/index/settings phần 1-4 đã
-- tạo xong trước nên không đối tượng nào bị phá, mã giới thiệu đã
-- backfill ở lần chạy hoàn tất đầu tiên vẫn nguyên. Giới hạn còn
-- lại: SQLite/D1 không có ADD COLUMN IF NOT EXISTS, nên nếu chính
-- file này chạy dở giữa phần 5/6 rồi chạy lại nguyên file, runner
-- dừng ở duplicate đầu tiên và cột/index/backfill sau có thể còn
-- thiếu — khi đó chạy tay các lệnh còn thiếu từ cuối file ngược
-- lên (phần 6 trước, rồi các ALTER phần 5), lệnh nào báo duplicate
-- column thì cột đã có, bỏ qua. Code cũng tự sinh mã giới thiệu
-- lười (lazy) cho tài khoản chưa có mã nên thiếu backfill không
-- chặn đăng nhập/tài khoản.

-- ===== Phần 1: hỏi đáp sản phẩm =====
-- Khách đăng nhập (user_id = email tài khoản) hoặc khách vãng lai
-- (user_id rỗng, guest_name là tên hiển thị tự khai). KHÔNG lưu
-- email/SĐT của khách vãng lai ở bảng này. Câu hỏi mới luôn
-- pending; công khai chỉ hiện approved kèm answer. answered_by là
-- email admin trả lời (nội bộ, API công khai không trả trường này).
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

-- ===== Phần 2: combo/bundle =====
-- Một rule = một cặp hai phía (left/right), mỗi phía là một danh
-- mục (category, gồm danh mục con) hoặc một sản phẩm (product).
-- Đủ min_qty_left đơn vị phía trái + min_qty_right đơn vị phía
-- phải trong giỏ thì thành một "bộ" (set); giảm discount_value
-- (% của tổng giá các đơn vị trong bộ, hoặc số tiền cố định mỗi
-- bộ), trần max_discount mỗi bộ nếu > 0. starts_at/ends_at lưu UTC
-- ISO (admin nhập giờ Việt Nam qua API), NULL = không giới hạn.
-- priority cao xét trước; một đơn vị hàng chỉ thuộc một bộ của
-- một rule duy nhất (không chồng combo trên cùng đơn vị).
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
-- Snapshot giảm combo vào đơn: rule bị sửa/xóa sau này không đổi
-- số tiền đơn đã đặt. detail_json chứa các dòng hàng của bộ đã áp.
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

-- ===== Phần 3: giới thiệu bạn =====
-- Mỗi tài khoản được giới thiệu tối đa một lần (UNIQUE
-- referee_email): đăng ký kèm mã hợp lệ thì ghi một dòng pending.
-- Thưởng điểm khi đơn ĐẦU TIÊN (đơn tài khoản) của người được giới
-- thiệu delivered: status pending -> rewarded đúng một lần (claim
-- nguyên tử + batch cùng dòng loyalty_ledger), hoàn tiền sau
-- delivered thì rewarded -> clawed_back và thu hồi điểm. Đơn đầu
-- tiên delivered nhưng dưới ngưỡng referralMinOrderVnd (mặc định
-- 0 = không ngưỡng) hoặc đã hoàn tiền trước khi thưởng thì
-- ineligible, không thưởng ở đơn sau.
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

-- ===== Phần 4: mở rộng loyalty_ledger + cài đặt =====
-- Điểm giới thiệu đi qua chính sổ cái điểm (số dư/đổi điểm/clawback
-- dùng chung một nguồn sự thật) với type riêng để unique index
-- (order_code,type) của migration8 cưỡng chế đúng một lần cho từng
-- phần: referral_reward (người giới thiệu), referral_bonus (người
-- được giới thiệu), referral_clawback, referral_bonus_clawback.
-- CHECK type cũ không chứa các type này nên phải dựng lại bảng:
-- tạo bảng mới đúng định nghĩa schema.sql, chép nguyên dữ liệu
-- (giữ id), xóa bảng cũ, đổi tên, tạo lại index. Chạy lại phần này
-- chỉ dựng lại lần nữa với cùng dữ liệu, không mất dòng nào.
-- Chưa có loyalty_ledger (chưa migration8) thì tạo mới rồi dựng
-- lại vẫn đúng; thứ tự chuẩn vẫn là migration8 trước migration9.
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
DROP TABLE IF EXISTS loyalty_ledger_new9;
CREATE TABLE loyalty_ledger_new9 (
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
INSERT INTO loyalty_ledger_new9
  (id,user_id,order_code,type,points,note,created_by,created_at)
  SELECT id,user_id,order_code,type,points,note,created_by,created_at
  FROM loyalty_ledger;
DROP TABLE loyalty_ledger;
ALTER TABLE loyalty_ledger_new9 RENAME TO loyalty_ledger;
CREATE UNIQUE INDEX IF NOT EXISTS idx_loyalty_order_type_unique
  ON loyalty_ledger(order_code, type) WHERE order_code <> '';
CREATE INDEX IF NOT EXISTS idx_loyalty_user
  ON loyalty_ledger(user_id, created_at, id);

-- Cài đặt giai đoạn 9 (admin đổi qua POST admin/settings,
-- owner/admin): thưởng giới thiệu 50 điểm cho người giới thiệu +
-- 20 điểm cho người được giới thiệu khi đơn đầu tiên delivered;
-- referralMinOrderVnd là ngưỡng tiền hàng thật trả của đơn đầu
-- tiên (0 = không ngưỡng). gaMeasurementId rỗng = analytics tắt
-- hẳn (không tải script nào kể cả khi khách đồng ý cookie); biến
-- môi trường GA_MEASUREMENT_ID trên Cloudflare Pages, nếu đặt,
-- được ưu tiên hơn settings. INSERT OR IGNORE: chạy lại migration
-- không ghi đè cấu hình admin đã đặt.
INSERT OR IGNORE INTO settings(key,value) VALUES
  ('referralRewardPoints','50'),
  ('referralRefereePoints','20'),
  ('referralMinOrderVnd','0'),
  ('gaMeasurementId','');

-- ===== Phần 5: ALTER một lần (duplicate column thì bỏ qua) =====
-- Snapshot giảm combo trên orders/payments để đối soát; mã giới
-- thiệu duy nhất mỗi tài khoản trên users (unique index ở phần 6,
-- chỉ áp cho mã khác rỗng để tài khoản cũ chưa backfill không va).
ALTER TABLE payments ADD COLUMN bundle_discount INTEGER DEFAULT 0;
ALTER TABLE orders ADD COLUMN bundle_discount INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN referral_code TEXT DEFAULT '';
-- Cờ điểm cố định hủy-chưa-trả: dòng payments unpaid chưa từng
-- trả bị hủy chuyển cancelled kèm cancelled_unpaid=1 (cột riêng,
-- không chỉ marker trong raw_payload) để backup/restore không
-- mất dấu phân biệt với dòng cancelled legacy; backup chỉ xuất
-- cờ suy ra này, không xuất raw_payload.
ALTER TABLE payments ADD COLUMN cancelled_unpaid INTEGER DEFAULT 0;

-- ===== Phần 6: chuẩn hóa/dedup + backfill + unique index =====
-- Chỉ chạy được sau phần 5 (cột referral_code đã tồn tại).
-- Dữ liệu dở cũ có thể đã chứa mã trùng nhau, mã viết thường
-- hoặc mã có gạch/khoảng trắng (mk-9e37 79b1, kể cả tab/
-- newline/NBSP và mọi whitespace Unicode mà JS \s/trim nhận:
-- U+0009-U+000D, U+0020, U+00A0, U+1680, U+2000-U+200A,
-- U+2028, U+2029, U+202F, U+205F, U+3000, U+FEFF) trước khi
-- unique index tồn tại: tạo ngay index duy nhất chặt sẽ chết
-- và phần 6 không bao giờ hoàn tất. Vì vậy phần 6 mở đầu bằng
-- index TẠM (referral_code COLLATE NOCASE, email) KHÔNG partial
-- — email là khóa chính nên index tạm không thể va kể cả khi mã
-- trùng/rỗng/NULL, và không partial để tra cứu ứng viên/mã trùng
-- dùng được index seek (index partial WHERE referral_code<>''
-- không dùng được cho phép so với biểu thức ứng viên vì planner
-- không suy ra biểu thức khác rỗng, khiến backfill quét toàn
-- bảng cho từng user: 8571 user mất ~16 giây; index tạm không
-- partial + predicate tường minh đưa toàn bộ migration xuống
-- khoảng 0,1-0,3 giây). Rồi chuẩn hóa mã có sẵn về dạng chuẩn
-- server dùng khi tra cứu (hoa, bỏ mọi whitespace Unicode +
-- gạch, khớp normalizeReferralCode; mã chỉ toàn whitespace/
-- gạch thành rỗng), dedup mã trùng sau chuẩn hóa (giữ tài khoản
-- rowid nhỏ nhất, các tài khoản còn lại xóa mã để backfill cấp
-- mã mới, không mất tài khoản nào), backfill mọi tài khoản
-- rỗng, và CUỐI phần mới thay index tạm bằng unique index chặt
-- COLLATE NOCASE partial. Chạy lại phần 6: index chặt đã có nên
-- index tạm bị bỏ qua (IF NOT EXISTS, các phép tra vẫn seek
-- được index chặt nhờ predicate tường minh referral_code IS
-- NOT NULL AND referral_code<>''), chuẩn hóa/dedup/backfill
-- đều no-op trên dữ liệu đã sạch, index chặt được tạo lại
-- nguyên trạng (idempotent, không đổi mã đã cấp).
--
-- Mã backfill 'MK' + 8 hex của (rowid*2654435761 + k*2246822519)
-- mod 2^32, k = 0..15 vòng ứng viên: hằng số nhân lẻ nên hai
-- rowid khác nhau trong cùng khoảng 2^32 không trùng ứng viên
-- ở cùng vòng; vòng sau dịch ứng viên khi vòng trước đã bị mã
-- có sẵn giữ (so COLLATE NOCASE qua index, mã thường đã chuẩn
-- hóa hoa vẫn tránh đúng). Rowid âm/rất lớn: lấy rowid mod 2^32
-- về khoảng [0,2^32) rồi nhân theo chunk 16-bit (2041643008 =
-- 2654435761*65536 mod 2^32) nên không tràn int64/float, mã
-- luôn đúng dạng MK + 8 hex hoa và khớp công thức toán học
-- (rowid*2654435761 + k*2246822519) mod 2^32 cho mọi rowid.
-- Va cả 16 vòng vẫn còn vòng dự phòng đệ quy quét t dịch dần
-- từ ứng viên vòng 16 lấy mã trống đầu tiên (quét nhiều ứng
-- viên hơn số tài khoản nên luôn tồn tại mã trống). Hai rowid
-- cách nhau đúng bội 2^32 có cùng dãy ứng viên và có thể nhận
-- trùng mã trong cùng một UPDATE (NOT EXISTS không thấy dòng
-- anh em vừa ghi), vòng dự phòng cũng có thể hội tụ trùng:
-- bước dedup + pool cuối phần cứu các trường hợp đó — giữ mã
-- cho rowid nhỏ nhất, các tài khoản trùng còn lại nhận mã từ
-- pool ứng viên chưa ai giữ (t = 0..số rỗng+số mã đã có, nhân
-- hằng số lẻ nên pool đủ mã trống cho mọi tài khoản rỗng, gán
-- theo thứ tự rowid), duy nhất tuyệt đối. Mã là mã chia sẻ
-- công khai (không phải bí mật) nên xác định theo rowid là đủ;
-- tài khoản đăng ký mới/sinh lười dùng mã ngẫu nhiên.
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_referral_code
  ON users(referral_code COLLATE NOCASE, email);
-- Chuẩn hóa mã có sẵn: NULL -> rỗng; còn lại hoa + bỏ mọi
-- whitespace Unicode (char(...) bên dưới) và gạch như
-- normalizeReferralCode phía server. Chỉ ghi dòng thật sự đổi
-- (mã đã sạch/rỗng không bị ghi lại).
UPDATE users SET referral_code =
    upper(replace(
        replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(coalesce(referral_code, ''), char(9), ''), char(10), ''), char(11), ''), char(12), ''), char(13), ''), char(32), ''), char(160), ''), char(5760), ''), char(8192), ''), char(8193), ''), char(8194), ''), char(8195), ''), char(8196), ''), char(8197), ''), char(8198), ''), char(8199), ''), char(8200), ''), char(8201), ''), char(8202), ''), char(8232), ''), char(8233), ''), char(8239), ''), char(8287), ''), char(12288), ''), char(65279), ''), char(45), ''))
  WHERE referral_code IS NULL
     OR referral_code <> upper(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(coalesce(referral_code, ''), char(9), ''), char(10), ''), char(11), ''), char(12), ''), char(13), ''), char(32), ''), char(160), ''), char(5760), ''), char(8192), ''), char(8193), ''), char(8194), ''), char(8195), ''), char(8196), ''), char(8197), ''), char(8198), ''), char(8199), ''), char(8200), ''), char(8201), ''), char(8202), ''), char(8232), ''), char(8233), ''), char(8239), ''), char(8287), ''), char(12288), ''), char(65279), ''), char(45), ''));
-- Dedup sau chuẩn hóa: mã trùng giữ rowid nhỏ nhất (chủ mã gốc
-- đã chia sẻ), các tài khoản còn lại về rỗng để backfill cấp mã
-- mới — không xóa tài khoản, không chết unique index cuối phần.
UPDATE users SET referral_code = ''
  WHERE referral_code <> ''
    AND EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = users.referral_code
        AND u2.rowid < users.rowid);
-- Backfill 16 vòng ứng viên theo rowid (xem chú thích đầu phần).
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008) % 4294967296)
  WHERE (referral_code IS NULL OR referral_code = '')
    AND NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008) % 4294967296));
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 1 * 2246822519) % 4294967296)
  WHERE (referral_code IS NULL OR referral_code = '')
    AND NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 1 * 2246822519) % 4294967296));
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 2 * 2246822519) % 4294967296)
  WHERE (referral_code IS NULL OR referral_code = '')
    AND NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 2 * 2246822519) % 4294967296));
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 3 * 2246822519) % 4294967296)
  WHERE (referral_code IS NULL OR referral_code = '')
    AND NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 3 * 2246822519) % 4294967296));
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 4 * 2246822519) % 4294967296)
  WHERE (referral_code IS NULL OR referral_code = '')
    AND NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 4 * 2246822519) % 4294967296));
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 5 * 2246822519) % 4294967296)
  WHERE (referral_code IS NULL OR referral_code = '')
    AND NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 5 * 2246822519) % 4294967296));
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 6 * 2246822519) % 4294967296)
  WHERE (referral_code IS NULL OR referral_code = '')
    AND NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 6 * 2246822519) % 4294967296));
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 7 * 2246822519) % 4294967296)
  WHERE (referral_code IS NULL OR referral_code = '')
    AND NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 7 * 2246822519) % 4294967296));
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 8 * 2246822519) % 4294967296)
  WHERE (referral_code IS NULL OR referral_code = '')
    AND NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 8 * 2246822519) % 4294967296));
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 9 * 2246822519) % 4294967296)
  WHERE (referral_code IS NULL OR referral_code = '')
    AND NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 9 * 2246822519) % 4294967296));
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 10 * 2246822519) % 4294967296)
  WHERE (referral_code IS NULL OR referral_code = '')
    AND NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 10 * 2246822519) % 4294967296));
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 11 * 2246822519) % 4294967296)
  WHERE (referral_code IS NULL OR referral_code = '')
    AND NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 11 * 2246822519) % 4294967296));
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 12 * 2246822519) % 4294967296)
  WHERE (referral_code IS NULL OR referral_code = '')
    AND NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 12 * 2246822519) % 4294967296));
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 13 * 2246822519) % 4294967296)
  WHERE (referral_code IS NULL OR referral_code = '')
    AND NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 13 * 2246822519) % 4294967296));
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 14 * 2246822519) % 4294967296)
  WHERE (referral_code IS NULL OR referral_code = '')
    AND NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 14 * 2246822519) % 4294967296));
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 15 * 2246822519) % 4294967296)
  WHERE (referral_code IS NULL OR referral_code = '')
    AND NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 15 * 2246822519) % 4294967296));
-- Vòng dự phòng: va cả 16 vòng thì quét đệ quy t = 0..(số user
-- + 1) từ ứng viên vòng 16 dịch dần từng đơn vị, lấy t nhỏ nhất
-- mà mã chưa ai giữ (so COLLATE NOCASE qua index).
UPDATE users
  SET referral_code = 'MK' || printf('%08X', (((((rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 16 * 2246822519 + (SELECT MIN(t) FROM (WITH RECURSIVE seq(t) AS (SELECT 0 UNION ALL SELECT t + 1 FROM seq WHERE t <= (SELECT COUNT(*) FROM users)) SELECT t FROM seq WHERE NOT EXISTS (SELECT 1 FROM users u2 WHERE u2.referral_code IS NOT NULL AND u2.referral_code <> '' AND u2.referral_code COLLATE NOCASE = 'MK' || printf('%08X', (((((users.rowid % 4294967296) + 4294967296) % 4294967296) % 65536) * 2654435761 + ((((users.rowid % 4294967296) + 4294967296) % 4294967296) / 65536) * 2041643008 + 16 * 2246822519 + t) % 4294967296))))) % 4294967296)
  WHERE referral_code IS NULL OR referral_code = '';
-- Cứu va trùng còn sót (rowid cách nhau bội 2^32 cùng dãy ứng
-- viên, hoặc vòng dự phòng hội tụ): dedup giữ rowid nhỏ nhất,
-- tài khoản trùng còn lại về rỗng rồi nhận mã pool chưa ai giữ.
UPDATE users SET referral_code = ''
  WHERE referral_code <> ''
    AND EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = users.referral_code
        AND u2.rowid < users.rowid);
WITH RECURSIVE
  empty_users AS MATERIALIZED (
    SELECT rowid AS rid,
      ROW_NUMBER() OVER (ORDER BY rowid) AS rn
    FROM users
    WHERE referral_code IS NULL OR referral_code = ''),
  counts AS MATERIALIZED (
    SELECT (SELECT COUNT(*) FROM empty_users) AS n_empty,
      (SELECT COUNT(*) FROM users
        WHERE referral_code IS NOT NULL
          AND referral_code <> '') AS n_taken),
  seq(t) AS (
    SELECT 0
    UNION ALL
    SELECT t + 1 FROM seq
    WHERE t < (SELECT CASE WHEN n_empty = 0 THEN 0
        ELSE n_empty + n_taken END FROM counts)),
  pool AS MATERIALIZED (
    SELECT code, ROW_NUMBER() OVER (ORDER BY t) AS rn
    FROM (SELECT t,
        'MK' || printf('%08X',
          ((t % 65536) * 2654435761
            + (t / 65536) * 2041643008
            + 2246822519) % 4294967296) AS code
      FROM seq)
    WHERE NOT EXISTS (SELECT 1 FROM users u2
      WHERE u2.referral_code IS NOT NULL
        AND u2.referral_code <> ''
        AND u2.referral_code COLLATE NOCASE = code)),
  assign AS MATERIALIZED (
    SELECT e.rid AS rid, p.code AS code
    FROM empty_users e JOIN pool p ON p.rn = e.rn)
UPDATE users SET referral_code = assign.code
  FROM assign
  WHERE assign.rid = users.rowid
    AND (users.referral_code IS NULL OR users.referral_code = '');
-- Dữ liệu đã sạch (chuẩn hóa + dedup + backfill đủ): thay index
-- tạm đầu phần bằng unique index chặt COLLATE NOCASE — từ đây
-- mã trùng kể cả khác hoa/thường bị DB chặn thật. Định nghĩa
-- khớp schema.sql.
DROP INDEX IF EXISTS idx_users_referral_code;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_referral_code
  ON users(referral_code COLLATE NOCASE)
  WHERE referral_code IS NOT NULL AND referral_code <> '';

-- ===== Phần 7: backfill cờ cancelled_unpaid từ marker cũ =====
-- Dòng cancelled sinh từ unpaid ở code trước mang marker
-- 'menkote:cancelled-unpaid' trong raw_payload: nhận diện marker
-- là MỘT DÒNG nguyên vẹn (exact line, không phải chuỗi con như
-- 'xmenkote:cancelled-unpaid2') rồi ghi sang cột cancelled_unpaid
-- để restore từ backup (không mang raw_payload) không mất điểm
-- cố định. Idempotent: chỉ nâng cờ 0 -> 1 cho dòng cancelled.
UPDATE payments SET cancelled_unpaid = 1
  WHERE status = 'cancelled'
    AND COALESCE(cancelled_unpaid, 0) = 0
    AND (replace(COALESCE(raw_payload, ''), char(13), '') =
           'menkote:cancelled-unpaid'
      OR replace(COALESCE(raw_payload, ''), char(13), '') LIKE
           'menkote:cancelled-unpaid' || char(10) || '%'
      OR replace(COALESCE(raw_payload, ''), char(13), '') LIKE
           '%' || char(10) || 'menkote:cancelled-unpaid'
      OR replace(COALESCE(raw_payload, ''), char(13), '') LIKE
           '%' || char(10) || 'menkote:cancelled-unpaid' ||
           char(10) || '%');
