-- MENKOTE migration 6: SKU duy nhất không phân biệt hoa/thường
-- (COLLATE NOCASE) ở CẢ HAI bảng — unique index variants.sku,
-- unique index một phần products.sku (sku rỗng/NULL không tính)
-- và trigger guard chéo products.sku <-> variants.sku của sản
-- phẩm khác — xác thực email đăng ký (users.email_verified +
-- bảng email_verifications), hàng đợi gửi mail thử lại
-- (mail_queue). Nhập CSV update/upsert, xuất CSV lọc khoảng
-- ngày, truy cập được/hiệu năng không cần bảng mới.
-- Áp lên D1 live đang có dữ liệu, TRƯỚC khi deploy code giai đoạn 6
-- (code mới đọc/ghi các bảng/cột dưới đây; chưa áp thì API xác
-- thực email/hàng đợi mail trả 501 rõ ràng, đăng ký vẫn chạy với
-- trạng thái chưa xác thực, luồng cũ không vỡ). Riêng guard SKU:
-- code giai đoạn 6 precheck NOCASE trả 409 thân thiện, nhưng chỉ
-- index/trigger ở phần 4 mới chốt được race hai request cùng qua
-- precheck — chưa áp phần 4 thì race products.sku vẫn lọt.
--
-- THỨ TỰ CHẠY (quan trọng — runner chạy nguyên file, vd D1
-- Console/exec, DỪNG Ở LỖI ĐẦU TIÊN nên thứ tự lệnh trong file
-- là một phần của migration, không đổi tùy tiện):
--   0. Chạy các câu SELECT kiểm tra trùng SKU ở phần 3 TRƯỚC
--      (3a variant/variant, 3b products/products, 3c chéo
--      products/variant). Nếu có trùng khác hoa/thường (vd ABC-1
--      và abc-1), migration KHÔNG tự xóa/đổi dữ liệu: chủ shop tự
--      quyết giữ bản ghi nào, đổi SKU bản ghi còn lại thành mã
--      sạch hẳn (hoặc gộp tồn rồi xóa tay) trong Quản trị/SQL,
--      chạy lại các SELECT tới khi rỗng rồi mới chạy nguyên
--      file. Đây là đường chuẩn: dedup trước, chạy nguyên file
--      MỘT LẦN là sạch, không lỗi nào. Riêng trùng chéo 3c
--      không chặn tạo index/trigger (trigger không kiểm dữ liệu
--      cũ) nên bỏ qua bước này file vẫn chạy hết mà dữ liệu cũ
--      còn trùng chéo; từ lúc trigger tồn tại, đổi SKU sang mã
--      sạch vẫn qua còn ghi lại SKU đang trùng chéo (kể cả giữ
--      nguyên khi sửa sản phẩm) sẽ bị chặn — đó là dấu hiệu
--      phải dedup xong mới coi migration hoàn tất.
--   1. Phần 1 (bảng/index mới): idempotent, chạy lại không sao.
--   2. Phần 3 chỉ là SELECT chạy tay (đã comment), không ghi gì.
--   3. Phần 4 (unique index + trigger SKU NOCASE): idempotent khi
--      dữ liệu đã sạch (IF NOT EXISTS). Nếu lỡ chạy nguyên file
--      khi dữ liệu còn trùng trong một bảng, index lỗi UNIQUE
--      và runner dừng ngay tại đó (trigger và ALTER phần 5 phía
--      sau chưa chạy, dữ liệu giữ nguyên); dedup xong chạy lại
--      NGUYÊN FILE là sạch hoàn toàn và tạo đủ 2 index + 4
--      trigger + cột email_verified, vì ALTER ở cuối chưa từng
--      chạy trong lần dừng đó.
--   4. Phần 5 (ALTER TABLE users ADD COLUMN email_verified) ở
--      CUỐI FILE, sau phần 4, CHỈ CHẠY MỘT LẦN — đặt cuối cố ý
--      như migration3/5 (trước đây ở phần 2, trước phần 4: lần
--      chạy đầu còn trùng đã thêm cột rồi dừng ở index, lần
--      chạy lại sau dedup dừng ngay ở "duplicate column name"
--      và không bao giờ tới phần 4, index/trigger không bao giờ
--      tạo được). Chạy lại nguyên file sau khi migration đã
--      hoàn tất: mọi lệnh idempotent phía trên chạy qua, chỉ
--      lệnh ALTER cuối báo "duplicate column name" và runner
--      dừng tại đó — lỗi này nghĩa là cột đã có, không phá đối
--      tượng nào đã tạo. Kể cả cột đã có từ trước (vd bản
--      migration6 cũ chạy dở khi ALTER còn ở phần 2, index/
--      trigger chưa tạo): dedup xong chạy nguyên file này vẫn
--      tạo đủ phần 4 trước khi tới lỗi duplicate ở cuối.
-- Lưu ý: COLLATE NOCASE của SQLite chỉ gấp hoa/thường ASCII
-- (A-Z/a-z); SKU chứa ký tự ngoài ASCII vẫn phân biệt hoa/thường
-- theo byte. SKU shop nên dùng ASCII như hiện tại.

-- ===== Phần 1 (idempotent): bảng xác thực email + hàng đợi mail =====

-- Token xác thực email: DB chỉ lưu SHA-256 của token (token_hash),
-- token gốc chỉ nằm trong link gửi tới hộp thư khách, hạn 24 giờ,
-- dùng một lần (used_at). user_id là email tài khoản (khớp
-- users.email / password_resets.user_id).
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

-- Hàng đợi mail: mail gửi lỗi hoặc chưa cấu hình provider được
-- ghi vào đây thay vì mất, endpoint cron
-- POST /api/admin/mail-queue/process gửi lại theo lô với backoff
-- tăng dần, quá 5 lần thử thì status='failed'. Cột "to" phải viết
-- trong dấu ngoặc kép khi truy vấn tay (to là từ khóa SQL).
-- body/html là thân mail chờ gửi (có thể chứa link đặt lại mật
-- khẩu/xác thực email): bảo vệ quyền đọc D1 như dữ liệu nhạy cảm;
-- code xóa body/html khi mail sent hoặc failed hẳn. last_error chỉ
-- ghi mã lỗi chung (provider_error/not_configured...), không ghi
-- thân mail, không ghi secret.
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

-- ===== Phần 3: kiểm tra trùng SKU khác hoa/thường (chạy tay) =====
-- Chạy các câu này TRƯỚC phần 4. Cả ba nhóm đều chỉ đọc, không
-- sửa dữ liệu. Product trùng SKU variant của CHÍNH mình là bình
-- thường (variant mặc định) và không bị liệt kê ở 3c; products.sku
-- rỗng/NULL không tính trùng ở 3b/3c.
--
-- 3a. Variant trùng variant (nhóm + từng variant trong nhóm):
--   SELECT lower(sku) AS sku_key, COUNT(*) AS n,
--          GROUP_CONCAT(id || ':' || sku, ' | ') AS variants
--   FROM variants GROUP BY lower(sku) HAVING COUNT(*) > 1;
--   SELECT v.id, v.product_id, v.sku, v.size, v.stock, v.active
--   FROM variants v
--   WHERE lower(v.sku) IN (
--     SELECT lower(sku) FROM variants
--     GROUP BY lower(sku) HAVING COUNT(*) > 1)
--   ORDER BY lower(v.sku), v.created_at;
--
-- 3b. Products.sku trùng products.sku (nhóm + từng sản phẩm):
--   SELECT lower(sku) AS sku_key, COUNT(*) AS n,
--          GROUP_CONCAT(id || ':' || sku, ' | ') AS products
--   FROM products WHERE sku <> ''
--   GROUP BY lower(sku) HAVING COUNT(*) > 1;
--   SELECT p.id, p.sku, p.name, p.slug, p.active, p.created_at
--   FROM products p
--   WHERE p.sku <> '' AND lower(p.sku) IN (
--     SELECT lower(sku) FROM products WHERE sku <> ''
--     GROUP BY lower(sku) HAVING COUNT(*) > 1)
--   ORDER BY lower(p.sku), p.created_at;
--
-- 3c. Chéo: products.sku của sản phẩm này trùng variants.sku của
--     sản phẩm KHÁC (mỗi dòng một cặp va chạm):
--   SELECT p.id AS product_id, p.sku AS product_sku, p.name,
--          v.id AS variant_id, v.product_id AS variant_product_id,
--          v.sku AS variant_sku, v.size, v.stock
--   FROM products p
--   JOIN variants v
--     ON v.sku COLLATE NOCASE = p.sku AND v.product_id <> p.id
--   WHERE p.sku <> ''
--   ORDER BY lower(p.sku), p.id, v.id;
--
-- Cách xử lý khi có trùng: giữ một bản ghi làm SKU chuẩn, đổi SKU
-- các bản ghi còn lại thành mã khác hẳn (vd thêm hậu tố -B) hoặc
-- gộp tồn kho vào bản ghi giữ rồi xóa bản ghi thừa trong Quản
-- trị. Với cặp chéo 3c, đổi một trong hai phía (products.sku
-- hoặc variants.sku) là đủ. Không xóa dữ liệu bằng migration.
-- Xong chạy lại 3a/3b/3c tới khi rỗng rồi mới chạy phần 4.

-- ===== Phần 4 (idempotent khi dữ liệu sạch): SKU NOCASE =====
-- 4a. Bổ sung trên UNIQUE(sku) sẵn có của bảng variants: ABC-1 và
--     abc-1 không cùng tồn tại được nữa ở tầng DB.
CREATE UNIQUE INDEX IF NOT EXISTS idx_variants_sku_nocase
  ON variants(sku COLLATE NOCASE);
-- 4b. SKU cấp sản phẩm duy nhất NOCASE, index một phần bỏ qua
--     sku rỗng (NULL cũng không vào index): nhiều sản phẩm chưa
--     có SKU vẫn cùng tồn tại. Đây là chốt race products.sku —
--     hai request tạo/sửa/import cùng SKU khác hoa/thường qua
--     được precheck API thì request ghi sau chạm index này.
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_sku_nocase
  ON products(sku COLLATE NOCASE) WHERE sku <> '';
-- 4c. Guard chéo hai bảng bằng trigger (chọn trigger thay bảng
--     đăng ký SKU: chạy trong cùng transaction của DB.batch,
--     không cần mọi đường ghi nhớ cập nhật bảng phụ nên không
--     lệch dữ liệu, và chặn cả ghi thẳng bằng SQL). Loại trừ
--     chính chủ: product trùng SKU variant của mình và đổi
--     hoa/thường SKU của mình đều được; chỉ kích hoạt khi ghi
--     cột sku nên update giá/tồn/tên không bị chặn. RAISE(ABORT)
--     mang mã 'sku_cross_conflict' để API map thành 409 đúng
--     nghĩa SKU (import: lỗi dòng, batch rollback không ghi dở).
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

-- ===== Phần 5 (chạy một lần, CUỐI FILE): cờ email đã xác thực =====
-- Tài khoản cũ nhận 0 (chưa xác thực: trước đây shop chưa có xác
-- thực email nên không tự coi là đã xác thực); khách/admin gửi lại
-- link xác thực từ trang tài khoản. Lệnh dưới CHỈ CHẠY MỘT LẦN và
-- cố ý là lệnh CUỐI CÙNG của file, sau phần 4 (như migration3/5):
-- runner chạy nguyên file dừng ở lỗi đầu tiên, nên nếu ALTER nằm
-- trước phần 4 thì lần chạy đầu còn trùng SKU đã thêm cột rồi
-- dừng ở index, lần chạy lại sau dedup dừng ngay ở "duplicate
-- column name" và index/trigger phần 4 không bao giờ tạo được.
-- Ở cuối file: còn trùng thì runner dừng ở index phần 4 trước khi
-- tới lệnh này, dedup xong chạy lại nguyên file sạch hoàn toàn;
-- chạy lại sau khi đã hoàn tất thì chỉ lệnh này báo "duplicate
-- column name" (= cột đã có), mọi đối tượng phía trên nguyên vẹn.
ALTER TABLE users ADD COLUMN email_verified INTEGER DEFAULT 0;
