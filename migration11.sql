-- KENDOMART migration11 — đổi thương hiệu MENKOTE -> KENDOMART
-- (Tiến chốt logo/tên 26/12/2026). Chỉ đổi settings.shopName khi
-- còn đúng giá trị cũ 'MENKOTE'; nếu owner đã tự đổi tên shop
-- trong trang quản trị thì không ghi đè. Idempotent: chạy lại
-- không đổi gì thêm. Áp độc lập, không đụng bảng/cột nào khác.
-- CHƯA áp lên D1 live trong vòng làm này.
UPDATE settings SET value = 'KENDOMART'
WHERE key = 'shopName' AND value = 'MENKOTE';
