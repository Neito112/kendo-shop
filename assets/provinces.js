/* NGUỒN DÙNG CHUNG duy nhất: trình duyệt nạp bằng <script> (window
   là globalThis), API phía server import file này để validate —
   không nhân bản danh sách ở nơi khác.

   Hai danh sách song song (giai đoạn 4):
   - MENKOTE_PROVINCES_34: 34 đơn vị hành chính cấp tỉnh sau sắp xếp
     năm 2025 theo Nghị quyết số 202/2025/QH15 của Quốc hội (thông
     qua 12/6/2025, áp dụng từ 01/7/2025): 28 tỉnh + 6 thành phố
     trực thuộc Trung ương, gồm 23 đơn vị hình thành sau sáp nhập và
     11 đơn vị không thực hiện sắp xếp (Cao Bằng, Điện Biên, Hà Tĩnh,
     Lai Châu, Lạng Sơn, Nghệ An, Quảng Ninh, Thanh Hóa, Sơn La,
     Hà Nội, Huế). Tên gọi dưới đây viết dạng ngắn thống nhất với
     danh sách cũ trong repo (vd "TP Hồ Chí Minh", "Hà Nội",
     "Hải Phòng", "Đà Nẵng", "Cần Thơ", "Huế"); văn bản gốc dùng
     dạng đầy đủ "thành phố ..." cho 6 thành phố trực thuộc Trung
     ương. Giới hạn: danh sách tên đã đối chiếu với nội dung Nghị
     quyết được báo chí chính thống (Nhân Dân, Hanoionline) và bản
     tổng hợp Thư viện Pháp luật công bố; trước khi dùng cho chứng
     từ pháp lý vẫn nên đối chiếu bản Nghị quyết chính thức.
   - MENKOTE_PROVINCES (alias MENKOTE_PROVINCES_63): 63 tỉnh/thành
     phố trước đợt sắp xếp cấp tỉnh năm 2025 (58 tỉnh + 5 thành phố
     trực thuộc Trung ương), giữ nguyên để địa chỉ/đơn cũ không vỡ.
   Server chấp nhận cả hai danh sách (MENKOTE_PROVINCES_ALL);
   giao diện cho chọn cả hai, nhóm 34 hiện hành đứng trước.
   Quận/huyện và phường/xã khách nhập tay vì repo chưa có bộ dữ
   liệu hành chính cấp dưới tỉnh chuẩn để đóng gói. */
globalThis.MENKOTE_PROVINCES_34 = [
  'Hà Nội', 'Hải Phòng', 'Đà Nẵng', 'Huế', 'TP Hồ Chí Minh', 'Cần Thơ',
  'Tuyên Quang', 'Cao Bằng', 'Lai Châu', 'Điện Biên', 'Sơn La',
  'Lào Cai', 'Thái Nguyên', 'Lạng Sơn', 'Quảng Ninh', 'Phú Thọ',
  'Bắc Ninh', 'Hưng Yên', 'Ninh Bình', 'Thanh Hóa', 'Nghệ An',
  'Hà Tĩnh', 'Quảng Trị', 'Quảng Ngãi', 'Gia Lai', 'Đắk Lắk',
  'Khánh Hòa', 'Lâm Đồng', 'Đồng Nai', 'Tây Ninh', 'Đồng Tháp',
  'An Giang', 'Vĩnh Long', 'Cà Mau'
];
globalThis.MENKOTE_PROVINCES = [
  'Hà Nội', 'Hải Phòng', 'Đà Nẵng', 'TP Hồ Chí Minh', 'Cần Thơ',
  'Hà Giang', 'Cao Bằng', 'Bắc Kạn', 'Tuyên Quang', 'Lào Cai',
  'Điện Biên', 'Lai Châu', 'Sơn La', 'Yên Bái', 'Hòa Bình',
  'Thái Nguyên', 'Lạng Sơn', 'Quảng Ninh', 'Bắc Giang', 'Phú Thọ',
  'Vĩnh Phúc', 'Bắc Ninh', 'Hải Dương', 'Hưng Yên', 'Thái Bình',
  'Hà Nam', 'Nam Định', 'Ninh Bình', 'Thanh Hóa', 'Nghệ An',
  'Hà Tĩnh', 'Quảng Bình', 'Quảng Trị', 'Thừa Thiên Huế', 'Quảng Nam',
  'Quảng Ngãi', 'Bình Định', 'Phú Yên', 'Khánh Hòa', 'Ninh Thuận',
  'Bình Thuận', 'Kon Tum', 'Gia Lai', 'Đắk Lắk', 'Đắk Nông',
  'Lâm Đồng', 'Bình Phước', 'Tây Ninh', 'Bình Dương', 'Đồng Nai',
  'Bà Rịa - Vũng Tàu', 'Long An', 'Tiền Giang', 'Bến Tre', 'Trà Vinh',
  'Vĩnh Long', 'Đồng Tháp', 'An Giang', 'Kiên Giang', 'Hậu Giang',
  'Sóc Trăng', 'Bạc Liêu', 'Cà Mau'
];
globalThis.MENKOTE_PROVINCES_63 = globalThis.MENKOTE_PROVINCES;
globalThis.MENKOTE_PROVINCES_ALL = Array.from(new Set(
  globalThis.MENKOTE_PROVINCES_34.concat(globalThis.MENKOTE_PROVINCES)));
