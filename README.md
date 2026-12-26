# KENDOMART — bản test GitHub + Cloudflare

Website bán sản phẩm kendo theo cấu trúc danh mục kendoshop.com
(Bogu / Uniform / Shinai / Bokken / Bag / Kendo goods), viết lại hoàn toàn.

## Thương hiệu KENDOMART (Tiến chốt 26/12/2026)

Logo final: **[Ensō K]ENDOMART** Rampart One Regular (chắp vá) +
triện son 剣道 ở miệng ensō vị trí B; bộ gốc tại
`~/workspace/kendomart-brand-v2/final/` (README/meta/giấy phép OFL
ở đó). Web dùng bản compact nét đậm cho header nhỏ:
`assets/logo-kendomart.svg` (header, nền sáng),
`assets/logo-kendomart-on-dark.svg` (footer chàm), favicon/PWA
`assets/icon.svg` + `icon-192/512/maskable-512.png` + `favicon.ico`
gốc repo. Mặt tiền (title/meta/OG/JSON-LD, header/footer mọi trang
tĩnh + SSR catalog/product, chuỗi giao diện VI/EN, email hệ thống,
manifest, tên file xuất CSV/backup, admin giả định demo,
`settings.shopName` seed trong `schema.sql` + mặc định API/demo)
đã đổi MENKOTE -> KENDOMART. D1 live còn `shopName='MENKOTE'`:
áp `migration11.sql` khi deploy (chỉ đổi khi còn đúng giá trị cũ)
hoặc sửa trong trang quản trị — vòng tách push thương hiệu này
chưa áp D1.

Chỗ còn chữ MENKOTE/menkote là **lịch sử/tương thích, cố ý giữ**:
khóa local/sessionStorage `menkote*` (giỏ/ngôn ngữ/consent/draft —
đổi là mất dữ liệu khách cũ), global `MENKOTE_PROVINCES*`/
`MENKOTE_ANALYTICS`, marker DB `menkote:cancelled-unpaid`, tiền tố
cache SW `menkote-v9-5`, comment đầu `assets/app.css`, migration
cũ 1–9 và các mục lịch sử trong README này. Không chỗ nào trong
số đó hiện ra mặt tiền khách hàng.

## Giao diện (direction)

Thiết kế lại theo đường unslop 9 lượt, giữ nguyên chức năng/API/dữ liệu:

- **Product:** shop trang bị kendo cho người tập thật.
- **Character:** trầm, sắc, có hơi thở võ đường.
- **World:** sàn gỗ dojo lúc sáng sớm, vải chàm aizome, dây himo, da bogu
  sờn, giấy washi.
- **Moments:** ảnh thật khổ lớn bất đối xứng + chữ dọc Nhật như tenugui.
- **Signature:** một nét gạch men-kote (đường chém hai nhịp: đoạn ngắn đỏ
  aka, khoảng lặng, đoạn dài mực sumi) dùng nhất quán làm dấu phân
  đoạn/trạng thái, không trang trí thừa.

Token màu/chữ chỉ khai ở `:root` trong `assets/app.css` (đầu file có ghi
direction + stack serif hệ thống, không tải font ngoài để giữ CSP).
Catalog giữ đặc/gọn dễ mua; bất đối xứng nằm ở hero, lưới danh mục,
sản phẩm nổi bật và khối hướng dẫn trang chủ.

## Kiến trúc bản test

| Lớp | Nơi chạy | Vai trò |
|---|---|---|
| Mã nguồn | GitHub `Neito112/kendo-shop` | Quản lý phiên bản, test giao diện qua GitHub Pages |
| Website | Cloudflare Pages | Phục vụ website nhiều trang, tự deploy khi push GitHub |

Trang: `index.html` (trang chủ), `catalog.html` (danh mục + bộ lọc),
`product.html?id=` (chi tiết), `cart.html`, `checkout.html`, `login.html`,
`account.html`, `admin.html`, `track.html` (tra đơn khách), `guide.html`,
`reset.html` (đặt lại mật khẩu)
(hướng dẫn chọn size). Mọi trang dùng chung `assets/app.js` và
`assets/app.css`; điều hướng bằng link thật giữa các trang.
| Phân quyền + đơn hàng | Cloudflare Pages Functions (`functions/api/[[path]].js`) | Đăng ký/đăng nhập, vai trò, tiếp nhận và xử lý đơn, kiểm quyền phía server |
| Dữ liệu | Cloudflare D1 (`kendo-shop-db`) | users, sessions, products, orders, coupons, settings, audit_log |

## Phân quyền

Tài khoản **đầu tiên** đăng ký là `owner` — đăng ký ngay sau khi deploy,
trước khi chia sẻ link. Tài khoản sau mặc định `customer`.

| Vai trò | Quyền |
|---|---|
| owner | Toàn quyền, gồm cấp admin/owner |
| admin | Sản phẩm, đơn, báo cáo, cấp vai trò nhân viên |
| sales | Xem và cập nhật trạng thái đơn, báo cáo |
| warehouse | Đóng gói/giao hàng, tồn kho |
| accountant | Đánh dấu đã thanh toán, báo cáo |
| customer | Đơn của mình, hồ sơ giao hàng |
| guest | Xem hàng, đặt hàng, tra đơn bằng mã + SĐT |

Mật khẩu băm PBKDF2-SHA256 100.000 vòng, phiên đăng nhập lưu dạng hash
trong D1, hết hạn 7 ngày. Mọi thao tác quản trị kiểm quyền ở server và
ghi `audit_log`.

## Deploy Cloudflare (làm trên Chrome)

1. https://dash.cloudflare.com > Workers & Pages > Create > Pages >
   Connect to Git > chọn repo `Neito112/kendo-shop`.
   Build command để trống, build output directory `/`.
2. Storage & Databases > D1 > Create database `kendo-shop-db`.
3. Mở database > Console, dán toàn bộ `schema.sql`, chạy.
4. Pages project `kendo-shop` > Settings > Bindings > Add >
   D1 database, variable name `DB`, chọn `kendo-shop-db`.
   Làm cho cả Production và Preview.
5. Deployments > Retry deployment (hoặc push commit mới).
6. Mở `https://kendo-shop.pages.dev`, chủ shop đăng ký tài khoản đầu
   tiên (owner) bằng email/mật khẩu của mình, rồi nhập sản phẩm thật
   kèm ảnh thật, giá và tồn thật trong Quản trị. Catalog không seed
   sản phẩm mẫu hay mã giảm giá mẫu.

## Test trên GitHub Pages

Settings > Pages > Deploy from branch `main`, thư mục `/ (root)`.
Trang tại `https://neito112.github.io/kendo-shop/` là bản xem trước
giao diện với dữ liệu trong bộ nhớ trình duyệt (admin giả định);
`config.js` đã cố định API thật `https://kendo-shop.pages.dev` cho
bản live, khách không phải điền địa chỉ API.

## Chạy local

```bash
npx wrangler d1 create kendo-shop-db   # lấy database_id điền vào wrangler.toml
npx wrangler d1 execute kendo-shop-db --local --file=schema.sql
npx wrangler pages dev .
```

## Giới hạn bản test

- Thanh toán: COD + chuyển khoản xác nhận tay, cộng webhook
  thanh toán generic (giai đoạn 5) khi đặt `PAYMENT_WEBHOOK_SECRET`;
  chưa nối nhà cung cấp cụ thể nào (xem mục giai đoạn 5).
- CORS đã thu hẹp: chỉ `https://kendo-shop.pages.dev`,
  `https://neito112.github.io` và `http://localhost:*` /
  `http://127.0.0.1:*` nhận `Access-Control-Allow-Origin`; origin
  khác bị trình duyệt chặn đọc response.
- Quên mật khẩu: API + trang `reset.html` (token hash SHA-256, hạn
  1 giờ, dùng một lần, hủy sessions cũ). Đặt `RESEND_API_KEY` +
  `MAIL_FROM` (giai đoạn 5) thì mail đặt lại mật khẩu và mail xác
  nhận đơn gửi qua Resend; chưa đặt thì API trả
  `mailConfigured:false` và giao diện ghi rõ điều này. Chưa có xác
  thực email khi đăng ký.
- Ảnh sản phẩm dùng URL ngoài hoặc upload R2 qua Quản trị khi đã gắn
  binding `IMAGES` (xem mục giai đoạn 3); chưa gắn thì upload báo 501.

## Giao diện, ảnh và UX/UI

- Bìa và ảnh danh mục là ảnh chụp kendo thật (Pexels, giấy phép miễn phí),
  đặt trong `assets/photos/`.
- Catalog không seed sản phẩm mẫu: chỉ hiện sản phẩm thật chủ shop nhập
  trong Quản trị kèm ảnh thật (`imageUrl`), giá và tồn kho thật.
- Hoạt ảnh nằm ở tầng UX/UI (`assets/app.js`, `assets/app.css`):
  slideshow bìa Ken Burns, hover zoom ảnh, quick-add trượt lên,
  reveal khi cuộn, header đổ bóng, toast, chuyển cảnh modal.
  Tôn trọng `prefers-reduced-motion`.

## Nền kỹ thuật đơn hàng (migration 25/12/2026)

- Chống bán lố: trừ tồn bằng `UPDATE ... WHERE stock>=qty` nguyên tử,
  kiểm tra số dòng thay đổi, hỏng thì hoàn các dòng đã trừ. Hủy đơn
  hoàn kho đúng một lần nhờ cờ `stock_restored`.
- Idempotency: frontend gửi `Idempotency-Key` (tối đa 120 ký tự,
  dài hơn trả 400, không cắt thầm) khi tạo đơn; backend kiểm tra
  key trước khi trừ kho và trước cả rate limit, request lặp có
  response sẵn trả lại đơn cũ kể cả khi IP đã chạm trần đơn,
  request lặp đang xử lý trả 409; race cùng key chỉ tạo một đơn.
- Snapshot: `order_items` lưu cứng tên, SKU, size, đơn giá lúc mua.
- Coupon: giới hạn lượt tổng, lượt theo khách, hạn dùng, đơn tối
  thiểu, giảm tối đa; mỗi lượt dùng ghi `coupon_usages`. Khóa
  `per_user_limit` (`coupon_usages.customer_key`): khách vãng lai
  theo **số điện thoại chuẩn hóa** `0xxxxxxxxx` (đổi email hoặc
  đổi cách viết `+84`/`84`/khoảng trắng cùng một số vẫn là một
  khách, không dùng lại được), user đã đăng nhập theo **tài
  khoản** (email user, không theo phone/email ghi trong đơn).
  Preview guest chưa có phone hợp lệ thì chưa kiểm được
  per-user; tạo đơn luôn cưỡng chế vì phone bắt buộc đã validate.
  Quản trị qua `POST /api/admin/coupons` (quyền `coupon.write`).
- `payments` ghi một bản ghi cho mỗi đơn, cập nhật khi đánh dấu
  đã thanh toán. `POST /api/orders/preview` tính tổng phía server;
  backend không tin giá từ client.
- Rate limit D1: đăng nhập sai 10 lần/15 phút theo IP+email, thử
  coupon sai 20 lần/10 phút theo IP, tạo đơn 20 đơn/giờ theo IP,
  quên mật khẩu 5 lần/giờ theo IP+email, tạo giỏ guest 30 giỏ/giờ
  theo IP. Mọi lượt tăng đếm nguyên tử trong một câu SQL
  (`INSERT ... ON CONFLICT DO UPDATE ... WHERE count<limit
  RETURNING window_start`) nên race song song không vượt trần và
  hoàn lượt không trừ nhầm cửa sổ mới; chỉ thao tác thành công
  mới tính. Riêng đơn hàng giữ chỗ lượt ở điểm cuối trước khi
  ghi đơn (sau validate/trừ kho/tiêu coupon) nên đơn lỗi đồng
  thời nhận đúng lỗi của nó, không bị 429 oan và không chặn đơn
  đúng; đơn đúng vượt trần hoàn tồn/coupon rồi nhận 429. IP
  khách mặc định chỉ lấy `CF-Connecting-IP`; `X-Forwarded-For`
  chỉ được tin khi đặt biến môi trường
  `TRUST_X_FORWARDED_FOR=true` (chỉ đặt khi đứng sau proxy tin
  cậy tự ghi đè header này), khi đó lấy IP đầu chuỗi.
- Slug cho danh mục/sản phẩm sinh tự động từ tên; danh mục có
  `parent_id` đệ quy.
- Đơn chuyển khoản chưa thanh toán hết hạn sau 30 phút
  (`expires_at`). Pages Functions không tự chạy lịch: gọi định kỳ
  `POST /api/admin/orders/expire-unpaid` bằng cron ngoài mỗi 5 phút
  kèm header `X-Cron-Secret` (xem mục giai đoạn 4) để quét hủy đơn
  quá hạn và hoàn kho; admin đăng nhập có quyền `order.update`
  vẫn gọi tay được.

### Áp migration lên D1 live

Chạy `migration.sql` trong D1 Console **trước** khi deploy code API
mới. Phần 1 và 3 idempotent; phần 2 là `ALTER TABLE` thêm cột chỉ
chạy một lần, lệnh nào báo `duplicate column name` thì bỏ qua.
Backfill slug trong migration bỏ dấu tiếng Việt phổ biến và dấu câu
thường gặp; ký tự lạ ngoài bảng thay thế có thể còn sót ở slug cũ.
Slug sinh mới qua API luôn sạch; sản phẩm cũ muốn sạch tuyệt đối thì
mở Quản trị lưu lại để API sinh lại slug.

### Chưa làm (giai đoạn sau)

Chuyển đổi ảnh WebP tự động khi upload, nối nhà cung cấp thanh
toán cụ thể lên webhook generic giai đoạn 5, dữ liệu quận/huyện +
phường/xã chuẩn (hiện nhập tay).

## Biến thể SKU theo size + quên mật khẩu (migration2)

- Bảng `variants(id, product_id, sku UNIQUE, size, price, compare_at,
  stock, reserved, weight, active, ...)`: giá bán + tồn theo từng
  size. Trừ/hoàn kho nguyên tử theo variant; `order_items` snapshot
  `variant_id`/`variant_sku`/size/giá. `products.price/sale_price/
  stock/sizes` được đồng bộ từ variants (giá gạch cao nhất / giá bán
  thấp nhất / tổng tồn variant đang bán) để catalog cũ không vỡ.
- Sản phẩm cũ chưa có variant: `migration2.sql` backfill variant mặc
  định; API cũng tự tạo khi đọc/đặt hàng nếu còn thiếu (SKU trùng thì
  thêm hậu tố). Quản trị sửa variant ngay trong form sản phẩm
  (thêm/sửa/xóa dòng SKU/size/giá/giá gạch/tồn/cân nặng/active).
- `POST /api/auth/forgot` luôn trả ok (không lộ email tồn tại) +
  `mailConfigured:false` khi chưa có provider mail;
  `POST /api/auth/reset` đổi mật khẩu bằng token trong link
  `reset.html?token=...`, hủy mọi sessions cũ.

### Áp migration2 lên D1 live

Chạy `migration2.sql` trong D1 Console **trước** khi deploy code API
mới (code mới đọc/ghi `variants`/`password_resets`). Phần 1 và 3
idempotent; phần 2 `ALTER TABLE order_items ADD COLUMN variant_id`
chỉ chạy một lần, báo `duplicate column name` thì bỏ qua. Cài mới
dùng `schema.sql` (đã gồm cả hai bảng, không cần migration2).

## Giai đoạn 3: SSR, giỏ server, nhiều địa chỉ, upload R2 (migration3)

Trạng thái thật tại thời điểm viết: code đã dựng và test local bằng
D1 giả lập; **chưa push, chưa deploy, chưa áp migration3 lên D1 live**
(theo lệnh giữ ở local chờ vòng kiểm). Thứ tự đưa lên live: chạy
`migration3.sql` trong D1 Console trước, rồi mới deploy code.

- **SSR catalog/product**: `functions/catalog.js` phục vụ `/catalog`
  và `functions/product.js` phục vụ `/product?slug=` (hoặc `?id=`),
  server-render meta/OG/canonical/JSON-LD (ItemList/Product/
  Breadcrumb/Organization) + thẻ sản phẩm/chi tiết/size/tồn từ D1,
  escape HTML và JSON-LD chống XSS từ dữ liệu sản phẩm. Trang vẫn nạp
  `assets/app.js` để hydrate lọc/giỏ/chọn size; link hydrate giữ SSR
  (`/catalog`, `/product?slug=`, fallback `?id=`), riêng bản xem trước
  github.io/trang tĩnh `.html` dùng `catalog.html`/`product.html?id=`.
  Danh mục cha gồm sản phẩm danh mục con đệ quy (cả đếm số lượng);
  danh mục không tồn tại trả danh sách rỗng + thông báo + `noindex`
  ở cả SSR lẫn hydrate; `sort=new` theo `created_at` giảm dần.
  Slug sản phẩm duy nhất: admin tạo/sửa trùng tự thêm hậu tố `-2`,
  `-3`... kèm unique index một phần `slug <> ''`. URL ảnh chỉ nhận
  http(s) hoặc đường dẫn nội bộ an toàn (chặn `//`, `/\`, scheme lạ)
  ở admin, bootstrap, SSR và hydrate. D1 lỗi/thiếu bảng: SSR trả
  trang 503 + `noindex` có kiểm soát; sản phẩm không tồn tại/ngừng
  bán trả 404 + `noindex`.
- **Giỏ server**: bảng `carts`/`cart_items`; khách vãng lai dùng
  session id tự sinh 16-80 ký tự ở header `X-Cart-Session`
  (ngoài khoảng hoặc ký tự lạ trả 400, không cắt ngắn session
  dài hơn 80 ký tự thành session khác)
  (tạo giỏ guest giới hạn 30 giỏ/IP/giờ, giỏ guest hết hạn sau 30
  ngày không chạm và bị dọn khi chạm/tạo giỏ mới, dòng giỏ mồ côi
  khi variant mất bị dọn), tài khoản dùng
  `user_id` (email). API `GET/PUT /api/cart`, `POST /api/cart/items`,
  `DELETE /api/cart`, `DELETE /api/cart/items?variantId=`. Kiểm tồn
  variant phía server: vượt tồn/hết hàng/variant ngừng bán trả 409 rõ
  ràng; thêm vào giỏ cộng qty nguyên tử có điều kiện tồn + trần 99
  mỗi dòng, PUT giỏ ghi theo batch/transaction, dòng trùng variant
  cộng vượt trần 99 trả 400 và cộng vượt tồn trả 409, không tự cắt
  số lượng (checkout gộp theo variant với trần 99 như trước). Qty
  ở giỏ và checkout phải là số nguyên (nhận cả chuỗi nguyên `"2"`);
  qty thập phân/chuỗi thập phân trả 400, không floor, checkout
  không bao giờ trừ kho lẻ. Đăng nhập/đăng ký kèm phiên giỏ guest thì giỏ guest gộp vào
  giỏ tài khoản (trùng variant cộng dồn, trần theo tồn, dòng ngừng
  bán/hết hàng bị loại) và API trả kèm `cart`. Frontend đồng bộ giỏ
  server khi có thể, API lỗi thì fallback `localStorage` như cũ.
  Đặt đơn thành công xóa giỏ server.
- **Nhiều địa chỉ**: bảng `addresses(user_id,label,name,phone,
  province,district,ward,address,is_default)`, CRUD
  `GET/POST /api/addresses`, `PUT/DELETE /api/addresses/<id>`,
  `POST /api/addresses/<id>/default`, chỉ chủ sở hữu, mặc định duy
  nhất (unique index một phần trong DB), tối đa 20 địa chỉ/tài khoản
  cưỡng chế nguyên tử trong SQL, tạo mới trùng y hệt dùng lại bản
  cũ, sửa một địa chỉ thành trùng y hệt bản khác của cùng tài
  khoản bị chặn 409 (kể cả race sửa trùng). Còn địa chỉ là còn
  đúng một mặc định: bỏ tick/xóa/đổi mặc định đều thăng bản thay
  thế chọn ngay tại thời điểm ghi trong SQL, bản dự kiến bị xóa
  xen giữa thì bản còn lại tiếp theo được thăng (địa chỉ duy nhất
  giữ mặc định kèm thông báo). Số điện thoại Việt Nam (10 số/`+84`, chuẩn hóa về dạng
  `0xxxxxxxxx`) và tỉnh/thành thuộc danh sách 63 dùng chung
  `assets/provinces.js` được validate phía server cho địa chỉ và
  checkout khách vãng lai. Checkout
  khi đăng nhập chọn được địa chỉ đã lưu, tick lưu địa chỉ mới (chỉ
  lưu khi đặt đơn thành công); trang Tài khoản có tab quản lý địa chỉ.
- **Tỉnh/thành**: `assets/provinces.js` chứa cả 34 đơn vị cấp tỉnh
  hiện hành lẫn 63 tỉnh/thành trước sáp nhập (giai đoạn 4, xem mục
  dưới). Giới hạn: chưa có dữ liệu quận/huyện + phường/xã chuẩn
  trong repo nên hai cấp này nhập tay.
- **Upload ảnh admin**: `POST /api/admin/upload` quyền
  `product.write`, nhận multipart field `file` hoặc body thô; chỉ
  JPEG/PNG/WebP, tối đa 5MB, kiểm cấu trúc sâu hơn magic bytes:
  PNG CRC từng chunk + IDAT gộp phải zlib-inflate được với độ dài
  scanline/filter khớp IHDR (kể cả interlace, trần giải nén
  64MiB) và `IEND` đúng cuối file; JPEG parse DQT/DHT/SOF/SOS,
  bảng Huffman/lượng tử được SOS tham chiếu đúng, quét entropy
  (byte nhồi `FF00`, restart marker đúng thứ tự) và EOI `FFD9`
  đúng cuối file; WebP parse RIFF chunk đầy đủ, VP8 keyframe +
  first partition khớp dữ liệu, VP8L header/version + dữ liệu
  Huffman tối thiểu, VP8X bắt buộc có chunk ảnh khớp canvas.
  Polyglot bị loại khi file (gồm mọi JPEG APP0-APP15 kể cả APP2
  ICC/APP14/APP15 + COM, PNG tEXt/zTXt/iTXt/iCCP đã giải nén,
  WebP EXIF/XMP/ICCP và sub-chunk metadata trong ANMF, kể cả
  UTF-16) sau chuẩn hóa giải mã HTML entity số/thập lục phân
  và gỡ tab/newline/ký tự điều khiển chứa `<script`, `<svg`,
  `<body`, `<html`, `<iframe`, `<object`, `<embed`, thẻ chứa
  event handler `on*=` (`<img onerror=`, `<details ontoggle=`,
  `<input onfocus=`, `<video>`, `<math>`, `<form>`, `<select>`...),
  handler trần `on*=` kèm giá trị dạng code, `href`/`src`/
  `formaction` trỏ `javascript:` (kể cả viết lách entity/tab),
  `<?php`, `<!doctype`, shebang dạng đường dẫn thật (`#!/usr/`,
  `#!/bin/`) hoặc byte thừa sau đuôi ảnh. Metadata FAIL-CLOSED:
  tEXt/zTXt/iTXt/iCCP sai cấu trúc (thiếu NUL keyword/tên
  profile, keyword rỗng/quá 79 ký tự/ký tự điều khiển, thiếu
  trường iTXt, compression flag khác 0/1, compression method
  khác 0, zlib hỏng, iTXt không phải UTF-8) hoặc zTXt/iTXt nén
  giải ra vượt 1MiB/chunk (tổng text nén giải ra vượt 4MiB,
  iCCP vượt 8MiB) đều trả 400, không bỏ qua phần không quét
  được. Chống chẻ payload: ngoài metadata thô nối liền, server
  còn nối **giá trị text đã bỏ keyword/identifier** giữa các
  chunk/segment (kể cả zTXt+tEXt, iCCP+tEXt, APP2/APP14 nối
  tiếp), nối **keyword+language+translated+giá trị** ngay từ
  một text chunk PNG (zTXt/iTXt/iCCP đơn chẻ qua
  keyword/translated/tên profile vẫn bị chặn), và nối **đuôi
  thô segment JPEG trước** (kể cả segment ngắn header-only
  APP14/APP2 mà nửa payload nằm trong byte version/seq-count ở
  đuôi header) với đầu segment kế tại mọi offset trong
  identifier/header của nó, nên payload cắt đôi qua hai chunk,
  qua ranh giới trường trong một chunk, hay qua
  identifier/version bytes đều bị chặn, kể cả khi hai nửa chẻ
  qua số lượng tùy ý segment/chunk trong suốt ở giữa, nửa đầu
  kèm rác in được dài tùy ý trong segment nguồn, hoặc nửa sau
  nằm sau tiền tố byte điều khiển/NUL/entity tab/null dài tùy
  ý ở đầu segment đích (đầu đích được quét xuyên tiền tố,
  byte thô đã quét tính vào trần công việc 32MiB fail-closed).
  Ngân sách segment tính trước: tổng segment/chunk vượt
  32768 bị loại 400 ngay khi parse (file chế 100k segment
  nhỏ không dựng mối nối/quét chẻ theo số segment), mối nối
  JPEG được tính số lượng + tổng byte trước khi dựng và vượt
  trần 32MiB/1 triệu mối nối (file chế hàng loạt segment
  identifier dài) bị loại fail-closed thay vì quét thiếu. PLTE phải đúng cấu trúc màu: một PLTE duy nhất trước
  IDAT, độ dài chia hết 3, không có ở color type 0/4, số màu
  không vượt `2^bitDepth` ở color type 3 (tối đa 256 màu còn
  lại); byte script trong PLTE sai cấu trúc bị loại (PLTE đúng
  cấu trúc là bảng màu nhị phân, không quét như text). Mẫu
  handler/shebang đòi cấu trúc đủ chặt để entropy ảnh nhị phân
  ngẫu nhiên không bị chặn nhầm (đã test ảnh thật trong repo +
  PNG noise). Giới hạn: chưa
  giải mã Huffman/entropy VP8/VP8L/JPEG đầy đủ nên file giả chế
  đúng mọi header + entropy rác đủ dài vẫn có thể qua tầng kiểm
  này; lớp phòng thủ chính là metadata khi lưu R2 (dưới đây).
  Lưu R2 binding `IMAGES` với key `products/<ngày>/<uuid>.<ext>`,
  `httpMetadata.contentType` cố định theo loại đã kiểm và
  `contentDisposition: inline`; URL trả về theo
  `IMAGES_PUBLIC_BASE_URL` nếu đã cấu hình. Header
  `X-Content-Type-Options: nosniff` không đặt được qua R2 `put`:
  khi gắn custom domain cho bucket (không dùng URL `r2.dev` vì
  không thêm được header), vào Cloudflare Dashboard > domain đó >
  Rules > Transform Rules > Modify Response Header, tạo rule cho
  hostname ảnh đặt `X-Content-Type-Options: nosniff` (nên kèm
  `Content-Security-Policy: default-src 'none'; sandbox`) để
  trình duyệt không sniff file thành HTML/SVG. Chưa gắn binding
  `IMAGES` trả 501 "Chưa cấu hình R2" và không lưu/bịa URL; có binding
  mà chưa có public base thì trả `key` + `url:null`. Form sản phẩm
  trong Quản trị có chọn file, xem trước, nút tải lên, lỗi hiển thị rõ.
  Cách gắn R2 ghi trong `wrangler.toml` (đang để comment, chưa bật).

### Áp migration3 lên D1 live

Chạy `migration3.sql` trong D1 Console **trước** khi deploy code giai
đoạn 3. Phần `CREATE TABLE/INDEX IF NOT EXISTS` idempotent; migration
tự dedup slug sản phẩm trùng của DB cũ trước khi tạo unique
index: bản sớm nhất giữ slug, bản trùng nhận hậu tố
`-<hex(id)>-dedup-xxx...` với đệm dài hơn slug dài nhất hiện có
nên không va vào bất kỳ slug có sẵn nào, kể cả chuỗi va chạm
kiểu `a`/`a`/`a-<id>` (chứng minh trong comment migration3;
phần dedup chạy lại idempotent, bảng phụ tạm thời tự DROP). Riêng
`ALTER TABLE carts ADD COLUMN expires_at` ở cuối file chỉ chạy một
lần — lỗi "duplicate column name" nghĩa là cột đã có, bỏ qua lệnh đó
(code cũng tự chịu được DB chưa có cột này). Cài mới dùng
`schema.sql` (đã gồm `carts`/`cart_items`/`addresses` + unique slug).

Siết nhẹ vòng 7: preview đơn validate kiểu `addressId` như tạo
đơn; email ghi trong đơn để trống thì bỏ qua, đã nhập phải đúng
định dạng cơ bản; coupon `value` không âm và percent trong
0-100 (không kẹp thầm); settings `shopName` không
rỗng/null/thiếu.

Validate kiểu API (vòng 6): body JSON của API ghi phải là object
thuần (null/array/chuỗi/số/bool hoặc JSON hỏng trả 400, không
500); item đơn/giỏ `id`/`productId`/`variantId`/`size` chỉ nhận
chuỗi thật (number/array/object/bool trả 400, `items:[null]`
cũng 400); mọi trường text người dùng (name/district/ward/note/
label/address/province/email/password/token/sku/mô tả...),
trường số admin, boolean và enum đều validate kiểu phía server,
không ép kiểu bằng `String()`/`Number()` thành
`[object Object]`/`123`/`1` rồi lưu hoặc va chạm khóa.

Test local: `node harness-r9.mjs` (vòng sửa 9: đầu đích
tiền tố điều khiển/entity dài JPEG/PNG/WebP, ngân sách
segment 100k COM/tEXt/XMP loại sớm + đo thời gian, ảnh
thật/ICC/noise), `node harness-r8.mjs` (vòng sửa 8: chẻ
mẫu qua nhiều segment trong suốt + rác dài trong nguồn),
`node harness-r7.mjs` (vòng sửa 7: PNG một chunk
chẻ keyword/translated/tên profile, JPEG header-only
APP14/APP2 + chẻ identifier/version APPn/COM, siết nhẹ
preview addressId/email đơn/coupon/settings shopName),
`node harness-r6.mjs` (vòng sửa 6: upload
fail-closed text/iCCP/ICCP/APPn/PLTE + chẻ payload, validate
kiểu toàn diện, coupon guest per-user theo phone chuẩn hóa),
`node harness-r5.mjs` (vòng sửa 5: coupon
per_user_limit nguyên tử race 10 đơn, fault injection từng
statement sau trừ kho + fault UPDATE response idempotency cuối
đơn, upload noise 20 seed PNG/JPEG + polyglot metadata, validate
kiểu idempotencyKey/coupon/addressId/session), `node
harness-r4.mjs` (vòng sửa 4: địa chỉ
isDefault race xóa đích + tạo trùng false/true + fuzz ops đồng
thời, rate limit RETURNING/idempotency replay khi chạm trần/
đơn lỗi đồng thời, forgot race 1 token + fault hoàn lượt,
polyglot handler/entity + ảnh thật/noise, clientIp XFF),
`node harness-r3.mjs` (vòng sửa 3) và `node harness-r2.mjs`
(hồi quy vòng 2 + giai đoạn 2/3), đều SQLite thật + barrier ép
race, không đụng D1 live.

## Giai đoạn 4: sitemap/robots, đánh giá, gợi ý tìm kiếm, cron/backup, tỉnh/thành 34 (migration4)

Trạng thái thật tại thời điểm viết: code đã dựng và test local bằng
D1 giả lập (`node harness-r12.mjs`, 80 PASS/0 FAIL); **chưa push,
chưa deploy, chưa áp migration4 lên D1 live, chưa đặt CRON_SECRET
thật** (chờ vòng kiểm độc lập). Thứ tự đưa lên live: chạy
`migration4.sql` trong D1 Console trước, đặt secret `CRON_SECRET`
(nếu dùng cron), rồi mới deploy code.

- **Sitemap + robots động**: `functions/sitemap.xml.js` phục vụ
  `/sitemap.xml`, `functions/robots.txt.js` phục vụ `/robots.txt`
  theo file-based routing của Pages Functions (repo không có file
  tĩnh cùng tên nên không bị che). Sitemap sinh từ D1 lúc request:
  trang tĩnh (`/`, `/catalog`, `/guide.html`), danh mục đang bật
  theo slug (`/catalog?cat=<slug>`), sản phẩm đang bán theo slug
  duy nhất (`/product?slug=...`) kèm `lastmod` từ
  `updated_at`/`created_at` khi parse được; trần 50.000 URL theo
  giao thức sitemap (vượt trần cần sitemap index, chưa làm). D1
  lỗi/thiếu binding trả 503 thay vì sitemap thiếu sản phẩm.
  Robots chặn `/api/`, `/admin.html`, `/account.html`, `/cart.html`,
  `/checkout.html`, `/login.html`, `/reset.html`, `/track.html` và
  trỏ `Sitemap:` về cùng origin.
- **Đánh giá sản phẩm** (`migration4.sql`, bảng `reviews`): chỉ
  khách đăng nhập có đơn thuộc chính tài khoản, đã giao
  (`delivered`) và chứa sản phẩm mới gửi được (`POST /api/reviews`,
  rating nguyên 1-5, nội dung bắt buộc); mỗi đơn+sản phẩm một
  review (UNIQUE ở DB, trùng trả 409), giới hạn 20 review/giờ/tài
  khoản. Review mới `pending`; admin/owner (quyền
  `review.moderate`, tab Đánh giá trong Quản trị) duyệt/từ chối
  qua `GET /api/admin/reviews?status=` +
  `PATCH /api/admin/reviews/<id>`, ghi `moderated_by/at` và audit.
  Công khai `GET /api/products/<id>/reviews` chỉ trả review đã
  duyệt + trung bình sao/số lượng, không lộ email/mã đơn. Trang
  sản phẩm (SSR `functions/product.js` và hydrate `assets/app.js`)
  hiện danh sách đã duyệt, escape HTML chống XSS; JSON-LD
  `aggregateRating` chỉ gắn khi có review thật đã duyệt. Chưa áp
  migration4: API review trả 501 rõ ràng, SSR sản phẩm bỏ qua mục
  đánh giá và vẫn phục vụ bình thường.
- **Gợi ý tìm kiếm**: `GET /api/suggest?q=&limit=` (q tối thiểu 2
  ký tự, ngắn hơn trả rỗng; limit mặc định 8, trần 20) tìm theo
  tên/SKU sản phẩm/SKU variant/thương hiệu/slug (gõ không dấu khớp
  qua slug), chỉ sản phẩm đang bán, trả slug/tên/giá thấp nhất/ảnh
  đã qua `safeImageUrl`; `%`/`_` trong q được escape. Ô tìm kiếm
  header có dropdown gợi ý (debounce 200ms, phím lên/xuống/Enter/
  Esc, đóng khi click ngoài, bỏ response cũ đến muộn); Enter không
  chọn gợi ý vẫn submit tìm kiếm catalog như cũ.
- **Cron hết hạn đơn**: `POST /api/admin/orders/expire-unpaid` nhận
  header `X-Cron-Secret` khớp biến môi trường `CRON_SECRET` (so
  sánh hằng thời gian qua SHA-256; chưa cấu hình mà đã gửi header
  trả 503, secret sai trả 401 và không rơi xuống đường đăng nhập;
  admin có quyền `order.update` vẫn gọi tay được). Đặt secret:
  Cloudflare Dashboard > Workers & Pages > project `kendo-shop` >
  Settings > Variables and secrets > Add > type **Secret**, tên
  `CRON_SECRET`, giá trị tự sinh dài ngẫu nhiên (không ghi vào
  repo), áp cho Production (và Preview nếu cần), rồi redeploy.
  Pages không có Cron Trigger: tạo một Worker riêng (Workers &
  Pages > Create > Worker) với Cron Trigger `*/5 * * * *` và đoạn
  `scheduled` gọi fetch POST tới
  `https://kendo-shop.pages.dev/api/admin/orders/expire-unpaid`
  kèm header `X-Cron-Secret` lấy từ secret cùng tên đặt trên
  Worker đó; hoặc dùng dịch vụ cron ngoài (cron-job.org...) gọi
  cùng URL/header. Chưa đặt secret thì cron chưa chạy, đơn quá hạn
  chỉ được quét khi admin gọi tay.
- **Backup JSON**: `GET /api/admin/backup` chỉ owner/admin (quyền
  `backup.export`, nút tải trong Quản trị > Cài đặt) xuất các bảng
  chính (categories, products, variants, users không kèm
  salt/hash mật khẩu, orders, order_items, coupons, coupon_usages,
  payments không kèm `raw_payload`, settings, addresses, reviews,
  audit_log) kèm meta counts; không xuất sessions, password_resets,
  idempotency_keys, rate_limits, carts/cart_items. Bảng chưa có
  (chưa migration) được ghi vào `meta.missingTables` thay vì làm
  hỏng backup. Đây là bản xuất để lưu trữ/khôi phục thủ công, chưa
  có công cụ import tự động.
- **Tỉnh/thành 34 + 63**: `assets/provinces.js` có
  `MENKOTE_PROVINCES_34` (34 đơn vị hành chính cấp tỉnh sau sắp xếp
  2025 theo Nghị quyết 202/2025/QH15, áp dụng từ 01/7/2025: 28
  tỉnh + 6 thành phố trực thuộc Trung ương) song song
  `MENKOTE_PROVINCES_63` (63 tỉnh/thành trước sáp nhập). Tên gọi
  viết dạng ngắn thống nhất với danh sách cũ (vd `TP Hồ Chí Minh`,
  `Huế`); giới hạn đối chiếu nguồn ghi trong comment file — trước
  khi dùng cho chứng từ pháp lý nên đối chiếu bản Nghị quyết chính
  thức. Server validate chấp nhận cả hai danh sách; checkout/form
  địa chỉ hiện hai nhóm lựa chọn (34 hiện hành trước, 63 cũ sau)
  nên địa chỉ/đơn cũ không vỡ.

### Áp migration4 lên D1 live

Chạy `migration4.sql` trong D1 Console **trước** khi deploy code
giai đoạn 4. Toàn bộ file idempotent (`CREATE TABLE/INDEX IF NOT
EXISTS`), không có `ALTER TABLE`; chạy lại nhiều lần không sao.
Cài mới dùng `schema.sql` (đã gồm `reviews`).

Test local giai đoạn 4: `node harness-r12.mjs` (sitemap/robots,
review quyền/điều kiện đơn giao/trùng/duyệt/aggregate/XSS, suggest,
cron secret/backup không lộ hash, tỉnh/thành hai danh sách; SQLite
thật, không đụng D1 live).

## Giai đoạn 5: webhook thanh toán, mail Resend, yêu thích, báo cáo, nhập CSV (migration5)

Trạng thái thật tại thời điểm viết: code đã dựng và test local bằng
D1 giả lập + fetch giả lập (`node harness-r13.mjs`, 107 PASS/0 FAIL
gồm song song paid+failed 40/40 lượt cuối paid; hồi quy
`harness-r12.mjs` 80/80, `harness-r11.mjs` 31/31); **chưa push, chưa deploy, chưa áp
migration5 lên D1 live, chưa đặt secret thật nào** (chờ vòng kiểm
độc lập). Thứ tự đưa lên live: chạy `migration5.sql` trong D1
Console trước (phần bảng/index idempotent; `ALTER TABLE orders ADD
COLUMN paid_at` chỉ chạy một lần, chạy lại báo `duplicate column
name` thì bỏ qua lệnh đó), đặt các biến môi trường bên dưới, rồi
mới deploy code. Chưa áp migration5: API wishlist/webhook trả 501
rõ ràng, luồng cũ (đặt đơn, đánh dấu thanh toán tay, quên mật khẩu)
không vỡ.

### Biến môi trường cần đặt (Cloudflare Pages > Settings > Variables and secrets)

| Biến | Loại | Bắt buộc | Ý nghĩa |
|---|---|---|---|
| `PAYMENT_WEBHOOK_SECRET` | Secret | Khi bật webhook | Khóa HMAC-SHA256 xác thực `X-Signature` của webhook thanh toán. Chưa đặt: webhook trả 503. |
| `RESEND_API_KEY` | Secret | Khi gửi mail | API key Resend. Thiếu một trong hai biến mail: không gửi mail, `mailConfigured:false`. |
| `MAIL_FROM` | Variable | Khi gửi mail | Địa chỉ gửi thuộc domain đã xác thực ở Resend, vd `KENDOMART <shop@domain-cua-ban>`. |
| `SITE_URL` | Variable | Không | Gốc URL công khai cho link trong mail (vd `https://kendo-shop.pages.dev`); không đặt thì lấy origin của request. |

Không ghi giá trị secret vào repo/`wrangler.toml`.

- **Webhook thanh toán generic**: `POST /api/payments/webhook`,
  hợp đồng trung lập, **không gắn nhà cung cấp cụ thể nào** (muốn
  nối VNPay/MoMo/SePay/... cần một lớp dịch payload/chữ ký của nhà
  cung cấp đó về hợp đồng này, hoặc sửa handler). Header
  `X-Signature` là HMAC-SHA256 hex (chấp nhận tiền tố `sha256=`)
  ký trên **raw body** bằng `PAYMENT_WEBHOOK_SECRET`; chưa cấu hình
  secret trả 503, sai/thiếu chữ ký trả 401. Payload JSON
  `{txnId, orderCode, amount, status}` với `status` thuộc
  `paid|failed|refunded`, `amount` số nguyên VND phải khớp
  `orders.total`: lệch tiền trả 409, không cập nhật gì, ghi
  `audit_log` (`payment.webhook.amount_mismatch`) và không chiếm
  `txnId` để provider sửa rồi gửi lại được. Idempotent theo
  `txnId` (bảng `payment_webhooks`, khóa chính `txn_id`): gửi lại
  cùng payload trả 200 `duplicate:true` không cập nhật lần hai
  (kể cả gửi song song cùng `txnId`: đúng một processed);
  cùng `txnId` payload khác trả 409. Máy trạng thái webhook
  (cập nhật bằng UPDATE có điều kiện trạng thái + kiểm
  `meta.changes` trong một batch, nên paid/failed song song
  không hạ đơn đã paid):
  - `paid`: chỉ khi chưa `paid`/`refunded`/hủy -> cập nhật
    `payments.status/paid_at/transaction_ref` và
    `orders.payment_status='paid'` + `orders.paid_at`; đã paid
    từ txn khác -> 200 `ignored:true` giữ `paid_at`/txn gốc; đơn
    đã hủy hoặc đã `refunded` -> 409 kèm audit, không chiếm
    `txnId` (`refunded` là trạng thái cuối, paid txn mới không
    hồi sinh đơn đã hoàn tiền).
  - `failed`: chỉ khi `unpaid` và đơn chưa hủy -> ghi
    `payments.status='failed'`, đơn giữ `unpaid`; đã
    paid/refunded hoặc đơn đã hủy -> 200 `ignored:true`, không
    cập nhật `payments`/`orders`.
  - `refunded`: chỉ khi đã paid -> `refunded`, giữ nguyên
    `paid_at` làm lịch sử; đã refunded -> 200 `ignored:true`;
    chưa paid -> 409 kèm audit, không chiếm `txnId`.
- **Mail qua Resend**: khi có `RESEND_API_KEY` + `MAIL_FROM`, quên
  mật khẩu gửi link `reset.html?token=...` (hạn 1 giờ, một lần) và
  đặt đơn thành công gửi email xác nhận đơn (mã đơn, dòng hàng,
  tổng, phương thức, link tra đơn) tới email khách nhập/ tài
  khoản. Chưa cấu hình giữ nguyên `mailConfigured:false` như
  trước. Token/link reset không ghi log, không vào audit/DB (DB
  chỉ lưu hash token như cũ). Lỗi gửi mail (provider sập/timeout/
  5xx) không làm hỏng luồng đặt đơn hay quên mật khẩu; replay
  idempotency của đơn không gửi mail lần hai. Giới hạn: chưa có
  hàng đợi/thử lại gửi mail, chưa xác thực email khi đăng ký,
  domain gửi phải tự xác thực SPF/DKIM ở Resend.
- **Yêu thích + xem gần đây**: khách đăng nhập bấm nút tim trên thẻ
  sản phẩm/trang chi tiết; `GET/POST/DELETE /api/wishlist` (auth,
  bảng `wishlists` khóa chính `(user_id,product_id)`, thêm/xóa
  idempotent), mục **Yêu thích** trong trang tài khoản hiện giá/
  tồn hiện tại. Xem gần đây lưu `localStorage`
  (`menkoteRecentViewed`, tối đa 12) trên máy khách, hiện ở trang
  chủ và catalog; không đồng bộ giữa thiết bị.
- **Báo cáo admin**: tab **Báo cáo** (quyền `report.read`:
  owner/admin/sales/accountant) gọi `GET /api/admin/reports?days=`
  (mặc định 30, nhận 1-365): doanh thu theo ngày, đơn theo trạng
  thái, top 10 sản phẩm theo doanh thu, tổng/đơn trung bình.
  Doanh thu = `orders.total` của đơn không bị hủy theo ngày tạo
  (UTC), khớp dashboard hiện tại, không phân biệt đã thanh toán.
  `GET /api/admin/orders/export.csv` (cùng quyền) xuất toàn bộ đơn
  CSV UTF-8 có BOM, `Content-Type: text/csv`, filename
  `kendomart-orders-<ngày>.csv`, chống CSV injection bằng prefix
  dấu nháy đơn cho ô bắt đầu `= + - @ | %` tab CR VT FF NBSP
  (kể cả sau khoảng trắng đầu ô). Giới hạn: xuất
  toàn bộ đơn một lần, chưa lọc theo khoảng ngày/trạng thái.
- **Nhập sản phẩm CSV**: tab Sản phẩm trong Quản trị (quyền
  `product.write`) chọn file hoặc dán CSV, gửi
  `POST /api/admin/products/import` dạng text CSV (API cũng nhận
  JSON `{"csv":"..."}`). Header
  `name,sku,category,price,sale_price,stock,size,brand,image,description`
  (bắt buộc `name,sku,category,price`; `category` nhận id hoặc
  slug danh mục đang bật; giá nhận `1500000` hoặc `1.500.000`).
  Validate từng dòng (tên, SKU trùng trong file/đã có trong shop
  không phân biệt hoa/thường, danh mục tồn tại, giá > 0,
  sale < giá, tồn nguyên không âm, URL ảnh an toàn); dòng đúng
  tạo sản phẩm + variant mặc định, dòng lỗi trả trong
  `errors[{row,message}]` và không chặn dòng đúng — kể cả dòng
  đúng cùng SKU nằm sau một dòng lỗi cùng SKU (SKU chỉ ghi nhận
  trùng sau khi tạo thành công). Trần 1MB đo byte UTF-8 thật
  (không đo số ký tự)/1000 dòng mỗi lần; không tạo dữ liệu mẫu. Giới hạn:
  mỗi dòng một variant (nhiều size nhập nhiều dòng SKU khác nhau
  rồi sửa/gộp tay trong form sản phẩm), không cập nhật sản phẩm đã
  có (SKU trùng là lỗi), không nhập ảnh nhị phân (chỉ URL).

### Áp migration5 lên D1 live

Chạy `migration5.sql` trong D1 Console **trước** khi deploy code
giai đoạn 5. Phần 1 (bảng `wishlists`/`payment_webhooks` + index)
idempotent; phần 2 `ALTER TABLE orders ADD COLUMN paid_at` chỉ
chạy một lần, lỗi `duplicate column name` khi chạy lại thì bỏ qua.
Cài mới dùng `schema.sql` (đã gồm cả hai bảng và cột `paid_at`,
không cần migration5). Sau migration mới đặt secret/biến môi
trường ở bảng trên rồi deploy; chưa đặt secret thì webhook 503 và
mail tắt, các tính năng còn lại chạy bình thường.

Test local giai đoạn 5: `node harness-r13.mjs` (webhook
503/401/idempotent/lệch tiền/paid-failed-refunded + máy trạng
thái biên: paid sau refunded 409 không chiếm txn, failed đơn hủy
ignored, song song paid+failed 40 lượt/cùng txn/paid+paid/
refunded+failed; mail chưa cấu hình + fetch giả lập + lỗi gửi;
wishlist auth/unique; báo cáo quyền + CSV injection gồm
`| %` VT FF NBSP; nhập CSV dòng đúng/lỗi/trùng SKU hoa-thường/
dòng lỗi không chặn dòng đúng cùng SKU/trần 1MB byte UTF-8;
migration5 trên DB cũ; SQLite thật, không đụng D1 live, không gọi
Resend thật).

## Giai đoạn 6: SKU NOCASE, xác thực email, nhập/xuất CSV nâng cao, hàng đợi mail, truy cập được/hiệu năng (migration6)

Trạng thái thật tại thời điểm viết: code đã dựng và test local bằng
D1 giả lập + fetch giả lập (`node harness-r14.mjs`, 100 PASS/0 FAIL;
hồi quy `harness-r13.mjs` 107/107, `harness-r12.mjs` 80/80). Sửa
vòng 1 sau kiểm độc lập (SKU cấp sản phẩm + focus trap container,
xem hai mục dưới): `node harness-r15.mjs` 47 PASS/0 FAIL (trước sửa
27 PASS/20 FAIL trên cùng harness), hồi quy r14/r13/r12 giữ nguyên
100/107/80. Sửa vòng 2 sau kiểm độc lập (race `products.sku` qua
precheck ở cả 5 kịch bản barrier): guard tầng DB thật —
`node harness-r16.mjs` 37 PASS/0 FAIL (trước sửa 12 PASS/24 FAIL,
5/5 race đều 200/200; đối chứng race variant 200/409), hồi quy
r15/r14/r13/r12 giữ nguyên 47/100/107/80. Sửa vòng 3 sau kiểm
độc lập (migration6 chạy nguyên file bằng runner dừng ở lỗi đầu
tiên: `ALTER TABLE users ADD COLUMN email_verified` trước đây ở
phần 2, trước phần 4, nên lần chạy đầu còn trùng SKU đã thêm cột
rồi dừng ở lỗi index, dedup xong chạy lại nguyên file dừng ngay
ở `duplicate column name` và index/trigger phần 4 không bao giờ
tạo được): chuyển ALTER xuống cuối file sau phần 4 thành phần 5
(như migration3/5), harness-r16 thêm 6 assert chạy nguyên file
`exec(migration6.sql)` — dedup trước chạy 1 lần sạch; còn trùng
dừng ở lỗi UNIQUE index, cột chưa tạo; dedup xong chạy lại
nguyên file sạch hoàn toàn, đủ 2 bảng + 2 index + 4 trigger +
cột; chạy lại lần nữa chỉ lỗi `duplicate column` ở lệnh cuối,
đối tượng nguyên vẹn; cột đã có từ bản cũ chạy dở cũng khôi
phục được theo cùng đường — `node harness-r16.mjs` 43 PASS/0
FAIL,
hồi quy r14 giữ nguyên 100/100, `node --check` 27 file JS/MJS
sạch; **chưa push, chưa deploy, chưa áp migration6 lên D1 live,
chưa đặt secret thật nào** (chờ kiểm độc lập vòng 4). Thứ tự đưa
lên live: chạy query kiểm tra trùng SKU phần 3 trong
`migration6.sql` trước (xem mục SKU bên dưới), dedup tới khi cả
ba rỗng rồi chạy nguyên `migration6.sql` trong D1 Console một
lần là sạch, rồi mới deploy code; nếu đã lỡ chạy khi còn trùng
và runner dừng ở lỗi index phần 4 thì dedup xong chạy lại
nguyên file (ALTER phần 5 ở cuối chưa chạy nên lần này sạch),
còn chạy lại sau khi migration đã hoàn tất chỉ báo
`duplicate column name` ở lệnh ALTER cuối, không phá đối tượng
đã tạo. Chưa áp migration6: đăng ký/đăng nhập/quản trị vẫn
chạy với trạng thái email chưa xác thực, API xác thực email/hàng
đợi mail trả 501 rõ ràng.

- **SKU duy nhất không phân biệt hoa/thường ở tầng DB**: unique
  index `idx_variants_sku_nocase ON variants(sku COLLATE NOCASE)`
  và unique index một phần `idx_products_sku_nocase ON
  products(sku COLLATE NOCASE) WHERE sku <> ''` (SKU cấp sản phẩm
  rỗng/NULL không tính) ở `migration6.sql`/`schema.sql`, cộng 4
  trigger guard chéo `trg_products_sku_cross_insert/update` +
  `trg_variants_sku_cross_insert/update`: `products.sku` không
  trùng `variants.sku` của sản phẩm khác và ngược lại, loại trừ
  chính chủ (trùng SKU variant của mình, đổi hoa/thường SKU của
  mình đều được), chỉ kích hoạt khi ghi cột `sku` nên update
  giá/tồn/tên không bị chặn. Chọn trigger thay bảng đăng ký SKU:
  chạy trong cùng transaction của `DB.batch`, không cần mọi đường
  ghi nhớ cập nhật bảng phụ nên không lệch, chặn cả ghi thẳng
  SQL. API precheck `COLLATE NOCASE` trả **409** thân thiện trước
  khi ghi (trùng trong form, trùng sản phẩm/variant khác, kể cả
  payload kèm variant khác hay không variant; 409 không mồ côi),
  còn race hai request cùng qua precheck do index/trigger chốt:
  request thua nhận 409 đúng nghĩa SKU (đường không variant không
  còn map nhầm slug/retry slug; va slug thật vẫn retry slug mới),
  batch rollback toàn bộ, import thành lỗi dòng không ghi dở
  (kèm bù trừ khi môi trường không có batch). Đã kiểm barrier ép
  cả hai request qua precheck trước khi ghi: tạo `RACE-1`/`race-1`
  variant khác, không variant `NV-RACE`/`nv-race` (không còn
  variant hậu tố âm thầm), chéo `products.sku X-1` vs variant
  `x-1`, sửa hai sản phẩm thành `SAME-1`/`same-1`, import create
  `IMP-RACE` vs admin `imp-race` — đều đúng một chủ SKU
  200/409 (import: lỗi dòng). Bản xem trước (demo) áp cùng kiểm
  tra và chạy đồng bộ một lượt (kiểm + ghi không có `await` ở
  giữa) nên tương đương nguyên tử, không có race. Nhập CSV: SKU
  legacy mơ hồ (khớp variant của một sản phẩm và `products.sku`
  của sản phẩm khác) là lỗi dòng ở cả ba mode, không tự chọn một
  bên làm update trúng sai sản phẩm; bootstrap sản phẩm legacy
  như vậy vẫn tạo variant mặc định hậu tố thay vì 500. Dữ liệu cũ
  có SKU trùng khác hoa/thường (vd `ABC-1`/`abc-1`): migration
  **không tự xóa/đổi dữ liệu** — chạy SELECT kiểm tra ở phần 3
  của `migration6.sql` gồm 3a variant/variant, 3b
  products/products, 3c chéo products/variant (trùng variant của
  chính mình không liệt kê), chủ shop tự đổi SKU thành mã sạch/
  gộp tồn/xóa tay tới khi cả ba rỗng rồi mới chạy nguyên file
  (index/trigger ở phần 4, ALTER `email_verified` ở phần 5 cuối
  file); nếu chạy nguyên file khi dữ liệu còn trùng trong một
  bảng, runner dừng ở lỗi UNIQUE của index phần 4 (trigger/ALTER
  phía sau chưa chạy, dữ liệu giữ nguyên), dedup xong chạy lại
  nguyên file là sạch và tạo đủ index/trigger/cột; riêng trùng
  chéo 3c không chặn tạo index/trigger nhưng ghi lại SKU đang
  trùng chéo sẽ bị chặn cho tới khi dedup xong. Giới hạn:
  `COLLATE NOCASE` của SQLite chỉ gấp hoa/thường ASCII (A-Z/a-z).
- **Xác thực email đăng ký**: `users.email_verified` (ALTER một lần
  ở cuối migration6, phần 5 sau index/trigger SKU phần 4 — đặt
  cuối để runner chạy nguyên file dừng ở lỗi index khi còn trùng
  không làm lần chạy lại sau dedup chết ở `duplicate column`;
  tài khoản cũ nhận 0 = chưa xác thực) + bảng
  `email_verifications` chỉ lưu SHA-256 của token, hạn **24 giờ**,
  dùng một lần, token mới vô hiệu token cũ. Đăng ký gửi link
  `verify.html?token=...` qua mail abstraction (đã cấu hình Resend
  thì gửi ngay; chưa cấu hình/gửi lỗi thì vào hàng đợi mail);
  **chưa cấu hình mail không chặn đăng ký/đăng nhập**, trạng thái
  `unverified` hiện rõ ở trang tài khoản (banner + nút gửi lại) và
  cột "Email xác thực" trong Quản trị > Tài khoản. `POST
  /api/auth/verify-email {token}` xác thực (token sai/hết hạn/dùng
  lại đều 400 chung), `POST /api/auth/resend-verification {email}`
  gửi lại với rate limit 5 lần/giờ/IP+email và luôn trả ok chung
  chung, không lộ email có tồn tại/đã xác thực hay không.
  `publicUser`/`admin/users` trả `emailVerified` +
  `emailVerificationStatus`. Trang `verify.html` xác thực ngay khi
  mở link và có form gửi lại; robots chặn `/verify.html`.
- **Nhập CSV cập nhật theo SKU**: `POST
  /api/admin/products/import?mode=create|update|upsert` (quyền
  `product.write`; JSON `{csv, mode}` cũng nhận, mode ở query
  thắng). Khớp SKU không phân biệt hoa/thường. `create` (mặc định,
  hành vi giai đoạn 5): SKU đã có là lỗi dòng. `update`: header chỉ
  bắt buộc `sku`, SKU chưa có là lỗi dòng, ô trống = giữ nguyên
  (name/category/price/sale_price/stock/size/brand/image/
  description), `sale_price=0` xóa khuyến mãi, slug giữ nguyên khi
  đổi tên, giá/tồn/size áp vào đúng variant khớp SKU rồi đồng bộ
  `products` từ mọi variant. `upsert`: đã có thì update, chưa có
  thì create. **Kết quả từng phần**: dòng đúng vào, dòng lỗi báo
  `errors[{row,message}]` không chặn dòng đúng, mỗi dòng ghi
  nguyên tử một batch (không ghi dở) nhưng toàn file không
  rollback. Trả `{mode, created, updated, products[{row,id,sku,
  slug,action}], errors}`. Tab Sản phẩm trong Quản trị có chọn
  chế độ nhập; bản xem trước github.io chạy cùng ba mode trong bộ
  nhớ trình duyệt. Giới hạn: không xóa trắng brand/mô tả/ảnh bằng
  ô trống (sửa tay trong form), mỗi dòng một variant.
- **Xuất CSV lọc khoảng ngày**: `GET
  /api/admin/orders/export.csv?from=YYYY-MM-DD&to=YYYY-MM-DD`
  (quyền `report.read`) và `GET
  /api/admin/products/export.csv?from=&to=` (quyền `product.write`,
  mỗi variant một dòng đúng header nhập CSV cộng
  `created_at/updated_at/active` để sửa rồi nhập lại bằng
  update/upsert). Lọc theo ngày tạo UTC, gồm cả hai đầu, thiếu một
  đầu là mở đầu đó, không gửi from/to là xuất toàn bộ như trước;
  ngày sai định dạng/không tồn tại/from sau to trả 400. Filename
  chứa khoảng ngày. UI: ô Từ ngày/Đến ngày ở tab Báo cáo (đơn) và
  tab Sản phẩm (sản phẩm). Vẫn chống CSV injection như giai đoạn 5.
- **Hàng đợi mail thử lại**: bảng `mail_queue` (`"to"`, `subject`,
  `body`, `html`, `status` pending/sent/failed, `attempts`,
  `next_attempt_at`, `last_error`, mốc tạo/gửi). Mail abstraction
  gửi ngay khi đã cấu hình; **gửi lỗi hoặc chưa cấu hình thì ghi
  queue thay vì mất mail** (xác nhận đơn, quên mật khẩu, xác thực
  email đều qua đường này). `POST /api/admin/mail-queue/process`
  xác thực bằng header `X-Cron-Secret` khớp `CRON_SECRET` như cron
  hết hạn đơn (chưa cấu hình secret mà gửi header 503, sai 401;
  owner/admin đăng nhập gọi tay được), xử lý lô tối đa 50 mail đến
  hạn (`{limit}` 1-50, mặc định 20), chiếm mail nguyên tử bằng
  UPDATE có điều kiện + lease 5 phút nên cron song song không gửi
  trùng. Backoff sau mỗi lần lỗi 1/2/4/8 phút (trần 60), đủ **5
  lần thử thì `failed`**; chưa cấu hình mail thì không đốt lượt
  thử (mail giữ pending, trả `mailConfigured:false`). Cron ngoài
  gọi cùng cách như cron hết hạn đơn (Worker Cron Trigger hoặc
  dịch vụ cron ngoài), vd mỗi 5 phút. Lưu ý bảo mật: thân mail chờ
  gửi trong `mail_queue` có thể chứa link đặt lại mật khẩu (hạn 1
  giờ)/xác thực email (hạn 24 giờ) nên bảo vệ quyền đọc D1 như dữ
  liệu nhạy cảm; `body`/`html` bị xóa khi mail sent hoặc failed
  hẳn, `last_error` chỉ là mã chung, backup JSON không xuất
  `mail_queue`/`email_verifications`. Không có secret thật trong
  mã; secret chỉ đặt ở Cloudflare Variables and secrets.
- **Truy cập được + hiệu năng** (đo bằng kiểm tĩnh trong
  harness-r14): skip-link tới nội dung chính ở 12/12 trang tĩnh +
  SSR; focus trap cho modal quản trị và drawer bộ lọc catalog
  (Tab/Shift+Tab vòng trong — kể cả khi focus đang ở chính hộp
  `tabindex=-1` hoặc phần tử không focusable trong hộp thì
  Tab về phần tử đầu, Shift+Tab về phần tử cuối — Esc đóng, đóng
  trả focus về nút mở,
  `aria-expanded`/`aria-controls`, nút đóng bộ lọc, modal
  `role=dialog aria-modal` gắn `aria-labelledby`); nhãn điều
  khiển: 51 `label for=` (tĩnh + động), 57 `aria-label=` gồm nút
  icon tim/số lượng/dots bìa/xóa variant/đóng lọc/trạng thái đơn/
  vai trò, `aria-pressed` cho tab/size/yêu thích, `aria-live` cho
  19 vùng thông báo, icon điều hướng dưới `aria-hidden`. Tương
  phản màu chính đo theo WCAG: sửa `--muted` `#7a8499`→`#5d687e`
  (3,42→5,10:1 trên nền giấy, 3,70→5,51:1 trên bề mặt) và
  `--orange` `#e07b2a`→`#b85a12` (2,94→4,58:1 trên bề mặt; trên
  nền tối footer 3,65:1 chỉ dùng cho chữ lớn logo 24px, đạt AA chữ
  lớn 3:1); các cặp chính còn lại 6,25–10,82:1, đều ≥4,5:1.
  Ảnh dưới bìa `loading="lazy"` + `decoding="async"` (thẻ sản
  phẩm, ô danh mục, gợi ý tìm kiếm, xem trước ảnh quản trị; ảnh
  bìa phụ), ảnh bìa đầu và ảnh sản phẩm chính
  `fetchpriority="high"` không lazy. Preload đúng mức: CSS 1 lần/
  trang (12 trang tĩnh + SSR catalog/product), ảnh bìa chỉ preload
  ở trang chủ, không preload font vì shop dùng font hệ thống.
  Giới hạn: kiểm tĩnh + tính tương phản từ biến màu, chưa chạy
  trình đọc màn hình/thiết bị thật; chữ trên ảnh bìa phụ thuộc ảnh
  thật (đã có lớp phủ tối).

### Áp migration6 lên D1 live

1. Chạy các SELECT kiểm tra trùng SKU ở phần 3 của
   `migration6.sql` trong D1 Console (3a variant/variant, 3b
   products/products, 3c chéo products/variant); có trùng khác
   hoa/thường thì xử lý tay (đổi SKU thành mã sạch/gộp/xóa bản
   ghi trùng) tới khi cả ba rỗng. Migration không tự xóa dữ liệu.
2. Chạy nguyên `migration6.sql` một lần (runner D1 Console dừng
   ở lỗi đầu tiên, thứ tự trong file đã xếp cho đường này): phần
   1 (bảng `email_verifications`/`mail_queue` + index)
   idempotent; phần 3 chỉ là SELECT đã comment; phần 4 tạo unique
   index `idx_variants_sku_nocase` + `idx_products_sku_nocase`
   (một phần, bỏ qua sku rỗng) và 4 trigger guard chéo SKU;
   phần 5 `ALTER TABLE users ADD COLUMN email_verified` ở
   **cuối file**, **chỉ chạy một lần**. Dedup ở bước 1 xong thì
   lần chạy này sạch hoàn toàn. Nếu đã lỡ chạy khi dữ liệu còn
   trùng trong một bảng, runner dừng ở lỗi UNIQUE của index
   phần 4 (cột chưa tạo, dữ liệu giữ nguyên) — dedup xong chạy
   lại nguyên file là sạch, tạo đủ 2 index + 4 trigger + cột.
   Chạy lại nguyên file sau khi migration đã hoàn tất chỉ báo
   `duplicate column name` ở lệnh ALTER cuối (= cột đã có),
   không phá đối tượng nào đã tạo; đó là dấu hiệu migration đã
   xong từ trước, không phải lỗi cần sửa. Kể cả cột đã có từ bản
   migration6 cũ chạy dở (ALTER còn ở phần 2, index/trigger chưa
   tạo): dedup xong chạy nguyên file này vẫn tạo đủ phần 4
   trước khi tới lỗi `duplicate column` ở cuối.
3. Deploy code giai đoạn 6; đặt `CRON_SECRET` (nếu chưa) và cron
   ngoài gọi `POST /api/admin/mail-queue/process` kèm header
   `X-Cron-Secret` mỗi khoảng 5 phút để hàng đợi mail tự gửi lại.
   Cài mới dùng `schema.sql` (đã gồm sẵn bảng/cột/index/trigger,
   không cần migration6).

Test local giai đoạn 6: `node harness-r14.mjs` (SKU NOCASE
tạo/sửa/form/DB 409; xác thực email chưa cấu hình/vào queue/hash
token/hạn 24 giờ/dùng lại/hết hạn/gửi lại không lộ/rate limit/gửi
ngay khi đã cấu hình; import create/update/upsert + dòng lỗi +
không ghi dở + quyền; export đơn/sản phẩm lọc ngày + ngày sai;
hàng đợi mail cron secret/chưa cấu hình không đốt lượt/backoff
1-2-4-8 phút/failed ở lần 5/sent xóa body; truy cập được kiểm
tĩnh + tương phản WCAG; migration6 trên DB cũ có SKU trùng;
chưa migration6 luồng cũ không vỡ/API mới 501; SQLite thật, không
đụng D1 live, không gọi Resend thật). Sửa vòng 1:
`node harness-r15.mjs` 47/47 (SKU cấp sản phẩm 409 NOCASE
tạo/sửa/kèm variant/không mồ côi/trùng variant chính mình/SKU
rỗng; import create/upsert trúng đúng + SKU mơ hồ legacy lỗi
dòng; demo cùng logic; focus trap hành vi thật trên hàm trích từ
`assets/app.js`: container/non-focusable/ngoài hộp/biên/giữa/Esc).
Sửa vòng 2: `node harness-r16.mjs` 37/37 (barrier race 5 kịch bản
products.sku/chéo/sửa/import + đối chứng variant/slug; index một
phần + 4 trigger ghi thẳng SQL gồm chính chủ/rỗng/NULL/update
không đụng sku; bootstrap legacy; migration6 trên DB cũ trùng
products/chéo/variant không mất dữ liệu, dedup xong tạo được
index/trigger; trước sửa 12 PASS/24 FAIL). Sửa vòng 3:
`node harness-r16.mjs` 43/43 (thêm 6 assert migration6 chạy
nguyên file bằng `exec` — runner dừng ở lỗi đầu tiên: ALTER
`email_verified` là lệnh cuối file sau phần 4; dedup trước chạy
1 lần sạch đủ 2 bảng + 2 index + 4 trigger + cột; còn trùng dừng
ở lỗi UNIQUE index, cột chưa tạo, dữ liệu nguyên; dedup xong
chạy lại nguyên file sạch hoàn toàn; chạy lại lần nữa chỉ lỗi
`duplicate column` ở cuối, đối tượng nguyên vẹn và guard vẫn
chặn; cột đã có từ bản cũ chạy dở khôi phục được), hồi quy r14
100/100, `node --check` 27 file JS/MJS sạch.

## Giai đoạn 7: security headers/CSP, PWA, song ngữ VI/EN, tồn thấp + thông báo hết hàng, nhắc giỏ bỏ quên (migration7)

### 1) Security headers / CSP

- File tĩnh nhận header qua `_headers` ở gốc repo (Cloudflare
  Pages); response Functions (API, SSR `/catalog` + `/product`,
  `sitemap.xml`, `robots.txt`) gắn cùng bộ header qua
  `functions/_lib/security.js` vì `_headers` không áp cho
  Functions. Sửa CSP phải sửa cả hai nơi (harness kiểm khớp).
- CSP: `default-src 'self'`, `object-src 'none'`,
  `base-uri 'self'`, `form-action 'self'`,
  `frame-ancestors 'none'` (+ `X-Frame-Options: DENY`),
  `img-src 'self' https: data:` và `media-src` tương tự để ảnh
  sản phẩm ngoài (R2/custom domain/URL admin nhập) và OG image
  không vỡ, `connect-src 'self' https://kendo-shop.pages.dev`
  (bản xem trước github.io gọi API ở domain đó),
  `manifest-src/worker-src 'self'`, `font-src 'self' data:`.
- Kiểm tra thực tế: giao diện còn inline event handler
  (`onclick=...` trong HTML tĩnh, `assets/app.js`, SSR
  `cardHtml`) và inline style (`style="..."`), nên
  `script-src/style-src` buộc có `'unsafe-inline'` ở giai đoạn
  này; gỡ hết inline handler/style mới siết bỏ được. Không có
  khối inline `<script>` nào ngoài JSON-LD.
- Kèm `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`,
  `Permissions-Policy` tắt camera/microphone/geolocation/
  payment/usb/magnetometer/gyroscope/accelerometer,
  `Cross-Origin-Opener-Policy: same-origin`. Không đặt
  `Cross-Origin-Resource-Policy` để không chặn nhúng ảnh/OG
  cross-site.
- `/sw.js` được `_headers` đặt `Cache-Control: no-cache` +
  `Service-Worker-Allowed: /`; manifest có Content-Type riêng.

### 2) PWA

- `manifest.webmanifest` (name `KENDOMART — Trang bị kendo`,
  short_name KENDOMART, `start_url` `/index.html`, scope `/`,
  display standalone, theme `#131e2e`, nền `#e8e9e3`) + icon
  ensō K cọ + triện son 剣道 của logo KENDOMART final
  (không bịa ảnh sản phẩm):
  `assets/icon.svg`, `icon-192.png`, `icon-512.png`,
  `icon-maskable-512.png`. Mọi trang HTML + SSR `pageShell` có
  `theme-color`, link manifest/icon/apple-touch-icon.
- `sw.js` cache tĩnh an toàn: precache trang chủ (dự phòng offline)/CSS/JS/config/
  manifest/icon/ảnh bìa; tài sản tĩnh cùng origin stale-while-revalidate;
  trang công khai network-first (giá/tồn luôn mới), cache chỉ
  dự phòng offline. **Không bao giờ cache** `/api/`, trang
  checkout/account/admin/cart/track/login/reset/verify, request
  không phải GET, URL chứa token, response lỗi hay origin khác.
  Đổi `CACHE_VERSION` trong `sw.js` khi đổi precache/chiến lược;
  activate tự xóa cache version cũ.
- Đăng ký SW **chỉ production**: https, không localhost/
  127.0.0.1, không bản xem trước github.io.

### 3) Song ngữ VI/EN

- Nút **VI | EN** rõ ràng ở header mọi trang; mặc định VI, lựa
  chọn lưu `localStorage` khóa `menkoteLang`, `<html lang>` đổi
  theo. Chuyển đổi giao diện chính: header/nav, catalog + bộ
  lọc, thẻ/chi tiết sản phẩm, giỏ, thanh toán, tài khoản, đăng
  nhập, tra đơn, trang chủ, footer, bottom-nav, tiêu đề trang.
- Cơ chế: từ điển chuỗi giao diện VI→EN + mẫu câu có số/giá
  (vd "Còn 3 sản phẩm" → "3 in stock") trong `assets/app.js`;
  nội dung động render sau được `MutationObserver` dịch tiếp;
  chuyển về VI dịch ngược. **Không dịch dữ liệu sản phẩm**:
  tên/mô tả/badge sản phẩm, tên danh mục/thương hiệu, gợi ý tìm
  kiếm được đánh dấu `data-no-i18n`/vùng bỏ qua (nav danh mục
  chỉ dịch "Tất cả"/"Hướng dẫn chọn size"). Giá giữ định dạng
  VND; thông báo lỗi từ API giữ nguyên tiếng Việt của server;
  trang hướng dẫn size chi tiết và quản trị giữ tiếng Việt.

### 4) Cảnh báo tồn thấp + thông báo hết hàng

- Ngưỡng cấu hình `settings.lowStockThreshold` (mặc định 3,
  số nguyên 0–10000): admin sửa ở tab Cài đặt hoặc
  `POST /api/admin/settings` khóa `lowStockThreshold` (giá trị
  sai → 400, không kẹp thầm). `GET /api/bootstrap` trả
  `lowStockThreshold`; `GET /api/admin/dashboard` trả thêm
  `lowStockThreshold` + `lowStockVariants` (variant đang bán
  của sản phẩm đang bán, tồn ≤ ngưỡng, kèm productName/SKU/
  size/tồn, tối đa 200) và giữ `lowStock` cấp sản phẩm theo
  cùng ngưỡng. Dashboard quản trị hiện bảng variant tồn thấp.
- `POST /api/stock-alerts` (alias `stock-alert`): khách kể cả
  vãng lai đăng ký `{email, productId, variantId?}`
  (`variantId` rỗng = cấp sản phẩm), rate limit 10/IP/giờ,
  email/sản phẩm/variant kiểm chặt (404/400 rõ). Đăng ký trùng
  email+sản phẩm+variant đang chờ là idempotent một dòng
  (unique index một phần `idx_stock_alerts_pending_unique`).
  Trang sản phẩm hiện hộp đăng ký khi variant đang chọn hết
  hàng. Sản phẩm đang còn hàng: ghi mail queue báo ngay +
  `notified`, không treo chờ.
- Khi tồn lên từ 0 (lưu sản phẩm quản trị, nhập CSV, hoàn kho
  hủy đơn): đăng ký pending khớp variant/cấp sản phẩm được
  chiếm nguyên tử `pending → notified` rồi ghi `mail_queue`
  (cơ chế giai đoạn 6, cron `admin/mail-queue/process` gửi)
  **đúng một lần**; ghi queue thất bại thì trả về pending để
  quét lại. Chưa áp migration7: lưu sản phẩm/nhập CSV/hủy đơn
  không vỡ, riêng endpoint đăng ký trả 501 rõ.

### 5) Nhắc giỏ bỏ quên

- `POST /api/admin/carts/remind-abandoned` (alias
  `admin/cart-reminders/process`): xác thực cron như các cron
  trước — header `X-Cron-Secret` khớp `CRON_SECRET` (chưa cấu
  hình → 503, sai → 401) hoặc owner/admin gọi tay. Body tùy
  chọn `{limit}` 1–500 (mặc định 100).
- Quét giỏ **tài khoản** (`user_id` là email) có hàng, không
  chạm >24 giờ (`carts.updated_at` cũ hơn 24 giờ), chưa nhắc:
  chiếm dấu `cart_reminders` nguyên tử theo `cart_id` rồi ghi
  `mail_queue` **một lần mỗi giỏ** kèm danh sách món + link giỏ.
  Giỏ khách vãng lai không email không bao giờ bị nhắc; giỏ
  trống/giỏ mới <24 giờ không nhắc. Ghi queue thất bại thì xóa
  dấu chiếm để cron sau thử lại. Giỏ bị xóa rỗng/đặt hàng xong
  thì dấu nhắc bị xóa, giỏ chứa hàng lần sau được nhắc lại;
  sửa giỏ sau khi đã nhắc không nhắc lại lần hai cho cùng giỏ.
- Cron ngoài nên gọi endpoint này khoảng mỗi giờ (cùng
  `CRON_SECRET`), và `admin/mail-queue/process` mỗi ~5 phút để
  mail nhắc/thông báo có hàng được gửi.

### Áp migration7 lên D1 live

1. Chạy `migration7.sql` trên D1 (sau migration6, trước deploy
   code giai đoạn 7). File **idempotent hoàn toàn** (chỉ
   `CREATE ... IF NOT EXISTS` + `INSERT OR IGNORE`, không
   `ALTER`): chạy lại nguyên file bao nhiêu lần cũng sạch,
   không ghi đè ngưỡng `lowStockThreshold` admin đã đổi.
2. Deploy code giai đoạn 7 (gồm `_headers`, `sw.js`,
   `manifest.webmanifest`, icon). Cài mới dùng `schema.sql`
   (đã gồm sẵn `stock_alerts`/`cart_reminders`/ngưỡng mặc định).
3. Đặt cron ngoài gọi `POST /api/admin/carts/remind-abandoned`
   mỗi giờ kèm `X-Cron-Secret` (không ghi secret vào repo).

Test local giai đoạn 7: `node harness-r17.mjs` (CSP/_headers
khớp Functions + API/SSR/sitemap/robots mang header, không phá
OG/ảnh ngoài; manifest/icon/SW không cache API/checkout/account
+ đăng ký chỉ production; song ngữ từ điển/mẫu câu/dịch ngược/
không dịch dữ liệu sản phẩm bằng DOM giả lập; ngưỡng tồn thấp
cấu hình + dashboard variant; stock-alerts đăng ký/trùng/rate
limit/còn hàng báo ngay/tồn 0→>0 qua admin+import+hoàn kho đúng
một mail; nhắc giỏ cron secret/>24 giờ/guest không nhắc/một lần
mỗi giỏ; migration7 chạy lại nguyên file nhiều lần; hồi quy
bootstrap/đơn/giỏ; SQLite thật, không đụng D1 live, không gọi
Resend thật).

## Giai đoạn 8: SW cứng hoá, CSP bỏ unsafe-inline, thẻ quà tặng, điểm thưởng, flash sale (migration8)

Trạng thái thật tại thời điểm viết: code đã dựng và test local
bằng D1 giả lập; vòng sửa 2 sau kiểm độc lập vòng 1 (FIX 13 ca)
đạt `harness-check8-r1.mjs` 188 PASS/0 FAIL,
`harness-fix8-r2.mjs` 66/66 (fault injection hoàn thẻ/điểm,
hoàn tay đơn 0đ, biến thể SW/CSP/ngày/flash/migration),
`harness-r18.mjs` 124/124; hồi quy `harness-r17.mjs` 109/109,
`harness-r16.mjs` 43/43, `harness-r15.mjs` 47/47,
`harness-r14.mjs` 100/100, `harness-r13.mjs` 107/107,
`harness-r12.mjs` 80/80; **chưa push, chưa deploy, chưa áp
migration8 lên D1 live, chưa đặt secret thật nào** (chờ kiểm
độc lập vòng 2). Thứ tự đưa lên live: chạy `migration8.sql`
trong D1 Console trước (phần 1-3 idempotent; phần 4 ALTER
snapshot ở cuối file chỉ chạy một lần, lệnh nào báo
`duplicate column name` thì bỏ qua lệnh đó), rồi mới deploy code.
Chưa áp migration8: catalog/checkout/đơn thường vẫn chạy giá
thường; dùng thẻ quà/đổi điểm/API thẻ-flash-điểm trả 501 rõ.

### Thứ tự giảm giá (cố định, chống chồng sai)

1. **Flash sale** là đơn giá dòng hàng → `subtotal` đã là giá flash.
2. **Coupon** tính trên subtotal flash (kể cả `min_subtotal`/
   `max_discount`).
3. **Phí giao hàng**: miễn phí khi `subtotal - coupon >=
   freeShipFrom` (điểm/thẻ không đổi ngưỡng này).
4. **Điểm thưởng** đổi trên số còn phải trả sau coupon + giao
   hàng, tối đa `loyaltyRedeemMaxPercent`% số đó; điểm thừa so
   với trần không bị đốt.
5. **Thẻ quà tặng** trừ cuối cùng như phương thức thanh toán,
   tối đa số dư thẻ và số còn phải trả. Tổng không bao giờ âm;
   tổng 0đ coi như đã thanh toán ngay, không đặt hạn chuyển
   khoản (cron expire không hủy đơn 0đ).

### 1) Service worker cứng hoá (`sw.js`, cache `menkote-v8-2`)

- Không cache `/api/` và trang checkout/account/admin/cart/
  track/login/reset/verify ở **mọi dạng viết**: chữ hoa
  (`/CHECKOUT.HTML`), percent-encoding (`/%63heckout.html`),
  double/triple-encoding (`/%2563heckout`), dot-segment
  (`/x/../checkout`), trailing slash/dot, `;param`, segment nhạy
  cảm nằm giữa path. Path chứa `%` thô bất kỳ không bao giờ vào
  cache (slug/tài sản thật của shop là ASCII không cần mã hoá).
- Query/fragment chứa tên nhạy cảm mọi biến thể đều chặn:
  `token`, `access_token`/`accessToken`, `auth`, `authorization`,
  `session(_id)`, `key`/`api_key`, `secret`, `password`/`passwd`,
  `otp`, `code`, `verification_code`, `jwt`, `bearer`,
  `credential`, `signature`, `giftCode`... kể cả khóa mã hoá
  (`%74oken`, `%2574oken`), khóa lồng trong giá trị có ngăn cách
  (`?next=/reset%3Ftoken%3D...`) lẫn không ngăn cách
  (`?next=token%3D...`, `#next=access_token%3D...` — khóa nhạy
  cảm nằm sau dấu `=` đầu tiên vẫn chặn) và fragment
  (`#access_token=...`). Chặn thừa (vd `?monkey=1`, `#shipping`)
  chỉ mất cache, không mất chức năng.
- Request mang `Authorization`/`Cookie` không cache; response
  `private`/`no-store`/`no-cache`, có `Set-Cookie`, `Vary` chứa
  `*`/`Authorization`/`Cookie` ở bất kỳ vị trí nào trong danh
  sách (vd `Vary: Accept-Encoding, *`), JSON hoặc lỗi đều không
  vào cache. Trang công khai network-first, tĩnh
  stale-while-revalidate như trước; khóa cache bỏ fragment.

### 2) CSP bỏ `unsafe-inline`

- Toàn bộ inline `onclick`/`onchange`/`style=` trong HTML tĩnh,
  `assets/app.js` (DOM sinh động) và SSR đã refactor sang
  `data-action`/`data-change-action` + một delegated listener
  dispatch theo whitelist cố định (bảng `Object.create(null)` +
  guard `Object.prototype.hasOwnProperty` cho cả
  `data-action`/`data-change-action`: giá trị
  `constructor`/`toString`/`__proto__` không tra được hàm kế
  thừa, không gọi được, không TypeError), và class utility `u-*`
  trong
  `assets/app.css`. Grep chứng minh 0 inline handler/style/
  `<style>` còn lại trong HTML/JS/SSR (harness-r18 kiểm tự động).
- CSP (`_headers` + `functions/_lib/security.js`, hai nơi khớp
  nhau): `script-src 'self'; style-src 'self'` — **không còn
  `unsafe-inline`**. Ngoại lệ duy nhất: khối JSON-LD
  `<script type="application/ld+json">` trong SSR là data block
  không thực thi, trình duyệt không đòi `unsafe-inline` cho nó;
  nội dung đã escape chống phá thẻ.

### 3) Thẻ quà tặng (`gift_cards`, `gift_card_usages`)

- Admin/owner (quyền mới `giftcard.write`) phát hành ở Quản trị >
  Thẻ quà tặng hoặc `POST /api/admin/gift-cards {amount,
  expiresAt?, note?}` (mệnh giá nguyên VND 1–100.000.000; hạn
  nhập giờ Việt Nam). Mã dạng `MK-XXXX-XXXX-XXXX-XXXX` sinh
  ngẫu nhiên, **chỉ hiện đúng một lần** trong response phát
  hành; DB chỉ lưu SHA-256 hash + 4 ký tự cuối, danh sách/audit/
  backup không chứa mã gốc (backup cũng loại `code_hash`).
- `GET /api/admin/gift-cards` xem số dư/trạng thái (active/
  depleted/expired/disabled)/người phát hành;
  `POST /api/admin/gift-cards/<id>/disable` vô hiệu (idempotent).
  Sales/customer không có quyền này (403).
- Checkout nhập `giftCode`: preview kiểm tra + tính số trừ dự
  kiến (không trừ), tạo đơn trừ số dư **nguyên tử có điều kiện**
  trạng thái/hạn/số dư — race hai đơn cùng thẻ không âm, tổng
  trừ không vượt số dư (đơn thua nhận phần số dư còn lại).
  Đoán mã sai tính lượt 20/10 phút/IP như coupon.
- Hủy đơn (tay hoặc expire chuyển khoản) và webhook hoàn tiền
  hoàn số dư **đúng một lần**: chiếm `gift_card_usages.status`
  `applied → refunded` và cộng số dư trong cùng một batch
  nguyên tử (cộng lỗi thì claim rollback, usage vẫn `applied`
  để lần lặp hoàn tiếp — lỗi thoáng qua không mất hoàn vĩnh
  viễn); thẻ đã vô hiệu/hết hạn sau khi dùng vẫn được cộng số
  dư để đối soát nhưng không tiêu lại được. Snapshot
  `gift_amount`/`gift_card_last4` vào `orders` và `gift_amount`
  vào `payments`. Một đơn dùng tối đa một thẻ. Hạn thẻ nhập
  ngày không tồn tại (`2028-02-30`) bị 400, không lăn sang
  tháng sau (parser ngày nghiêm ngặt, xem mục flash sale).
- Đơn **0đ** (thẻ/điểm phủ hết) đã `delivered` không hủy được
  vẫn hoàn được thẻ/điểm bằng hai đường: webhook `refunded`
  với `amount=0` khi `total=0` (`amount=0` trường hợp khác vẫn
  400), hoặc admin/owner bấm **Hoàn thẻ/điểm** ở Quản trị > Đơn
  hàng / `POST /api/admin/orders/<code>/refund-extras` (quyền
  `giftcard.write`, ghi audit, idempotent; đơn >0đ chưa hoàn
  tiền bị 409 — tiền thật đi qua hủy/webhook).

### 4) Điểm thưởng (`loyalty_ledger`)

- Cấu hình ở `settings` (Quản trị > Cài đặt, owner/admin):
  `loyaltyEarnVndPerPoint` (mặc định 10000: tích 1 điểm mỗi
  10.000đ tiền hàng thật trả sau coupon/điểm/thẻ, không tính
  phí giao hàng; 0 = tắt tích), `loyaltyPointValueVnd` (mặc
  định 1000: 1 điểm = 1.000đ; 0 = tắt đổi),
  `loyaltyRedeemMaxPercent` (mặc định 50).
- Tích điểm khi đơn chuyển `delivered`, **đúng một lần** nhờ
  unique index `(order_code, type='earn')` — chuyển trạng thái
  lặp không cộng trùng. Chỉ tài khoản đăng nhập lúc đặt đơn
  (`orders.loyalty_user_id`) mới tích; khách vãng lai không tích
  kể cả email trùng tài khoản.
- Đổi điểm ở checkout (`loyaltyPoints`, chỉ tài khoản đăng
  nhập): trừ **nguyên tử một câu SQL** có điều kiện tổng sổ cái
  ≥ số điểm đổi, race hai đơn không âm điểm. Hủy/hết hạn/hoàn
  tiền đơn hoàn điểm đã đổi đúng một lần (`redeem_refund`).
- Máy trạng thái hiện tại: `delivered` là trạng thái cuối,
  **không hủy được sau delivered**; đường hoàn là webhook
  `refunded` sau delivered (đơn 0đ: `amount=0`) hoặc hoàn tay
  admin cho đơn 0đ — khi đó hoàn thẻ/điểm đã đổi và **thu hồi
  điểm đã tích** (`clawback`, đúng một lần). Nếu điểm đã tiêu,
  số dư có thể âm (nợ điểm): đổi điểm bị chặn tới khi số dư
  dương trở lại.
- Hoàn phần phụ (thẻ/điểm/clawback) **không nuốt lỗi**: mỗi
  phần thử tối đa 3 lần trong request, phần vẫn lỗi ghi audit
  `order.extras_refund_pending` và các đường lặp thử lại phần
  chưa hoàn (idempotent, không hoàn trùng): hủy lại đơn đã hủy,
  webhook `refunded` gửi lại kể cả duplicate/ignored, cron
  `expire-unpaid` quét đơn đã hủy/đã hoàn tiền còn pending mỗi
  lượt, và nút hoàn tay admin. Tích điểm lỗi thoáng qua cũng
  vậy: `delivered` lặp tích bù đúng một lần. Giới hạn: usage
  thẻ đã `refunded` từ trước vòng sửa này mà số dư chưa từng
  được cộng (kẹt do code cũ) không phân biệt được với hoàn
  thành công nên không tự cộng lại — đối soát tay qua audit.
- Khách xem số dư + lịch sử ở Tài khoản > Điểm thưởng
  (`GET /api/loyalty`).

### 5) Flash sale (`flash_sales`)

- Admin/owner (quyền mới `promotion.write`) CRUD ở Quản trị >
  Flash sale hoặc `GET/POST /api/admin/flash-sales`,
  `DELETE /api/admin/flash-sales/<id>`: theo sản phẩm hoặc một
  variant (`variantId` rỗng = mọi size), đúng một trong
  `salePrice` cố định (phải thấp hơn giá bán hiện tại) hoặc
  `discountPercent` 1–99, `startsAt`/`endsAt` nhập **giờ Việt
  Nam (Asia/Ho_Chi_Minh)**, server lưu UTC ISO và so sánh theo
  epoch UTC nên khung đúng bất kể múi giờ máy khách. Parser
  ngày nghiêm ngặt (dùng chung hạn thẻ quà): ngày không tồn
  tại (`2027-02-30`), giờ `24:00`, chuỗi không ISO đều 400;
  naive kèm mili-giây (`2027-06-07T09:00:00.500`) hiểu đúng giờ
  Việt Nam (`02:00:00.500Z`). Clamp giá flash: `salePrice` cố
  định ≥ giá variant hiện tại (giá đã giảm sau khi tạo flash)
  thì flash **không áp dụng** (về giá thường, không tự ép
  `price-1`); giảm % làm tròn **tối thiểu 1đ**, không bao giờ
  0đ miễn phí (40đ −99% → 1đ; variant 1đ thì flash không áp).
- Trong khung: bootstrap trả `flashPrice`/`flashEndsAt` theo
  variant (giá thường `price` giữ nguyên để form sửa sản phẩm
  không bị ghi đè), catalog/product (SSR + hydrate) hiện giá
  gạch + nhãn Flash sale + **đếm ngược** (bù lệch đồng hồ khách
  bằng `serverNow` từ bootstrap; hết khung tự tải lại về giá
  thường), suggest/preview/checkout dùng giá flash phía server.
  Hết khung hoặc tắt (`active=false`) về giá thường. Nhiều flash
  chồng nhau lấy giá hiệu dụng thấp nhất.

### Áp migration8 lên D1 live

1. Chạy `migration8.sql` trên D1 (sau migration7, trước deploy
   code giai đoạn 8). Phần 1-3 (bảng/index/settings) idempotent;
   phần 4 ALTER snapshot `orders`/`payments` ở cuối file chỉ chạy
   một lần, xếp ngược thứ tự bản đầu — nếu bản đầu từng chạy dở
   giữa phần 4, chạy lại nguyên file tự bổ sung cột còn thiếu
   trước khi chạm `duplicate column name`. Chạy lại sau khi hoàn
   tất chỉ lỗi duplicate ở ALTER đầu phần 4, bỏ qua. Giới hạn:
   SQLite/D1 không có `ADD COLUMN IF NOT EXISTS`, nên nếu chính
   file hiện tại chạy dở giữa phần 4 rồi chạy lại nguyên file,
   runner dừng ở duplicate đầu tiên — khi đó chạy tay các ALTER
   còn thiếu theo thứ tự ngược lại (cuối file lên đầu), lệnh nào
   báo duplicate thì cột đã có, bỏ qua.
2. Deploy code giai đoạn 8. Cài mới dùng `schema.sql` (đã gồm
   sẵn bảng + cột snapshot + settings điểm mặc định).
3. Không cần secret mới. Kiểm tra sau deploy: phát hành thẻ thử
   mệnh giá nhỏ, đặt đơn dùng thẻ/điểm, tạo flash sale khung
   ngắn và xem đếm ngược/giá gạch trên catalog.

Test local giai đoạn 8: `node harness-check8-r1.mjs` (kiểm độc
lập vòng 1, 188 PASS), `node harness-fix8-r2.mjs` (tự kiểm vòng
sửa 2: fault injection lỗi thoáng qua hoàn thẻ/điểm + đường lặp
hủy/webhook/cron, hoàn tay đơn 0đ, SW token lồng/Vary danh sách,
CSP dispatch constructor/toString/__proto__, ngày không tồn
tại/fractional, flash clamp/1đ, migration dở dang; 66 PASS),
`node harness-r18.mjs` (SW bypass
hoa/mã hoá/double-encoding/query/fragment/token mọi biến thể +
response private/no-store/Set-Cookie/JSON không cache; CSP
`'self'` + grep 0 inline; flash giờ VN→UTC/chồng flash/SSR giá
gạch đếm ngược/ngoài khung giá thường/CRUD quyền; thẻ phát hành
hash-only/preview không trừ/race cùng thẻ/hủy+expire hoàn đúng
một lần/vô hiệu/hết hạn/đơn 0đ; điểm tích delivered idempotent/
trần đổi/race đổi/hủy hoàn/clawback webhook refund sau delivered
số dư âm chặn đổi/tỷ lệ settings; thứ tự flash→coupon→điểm→thẻ;
migration8 DB cũ + chạy lại duplicate column; chưa migration8
luồng thường chạy, thẻ/điểm 501; SQLite thật, không đụng D1
live).

## Giai đoạn 9: timeline đơn, hỏi đáp, combo, giới thiệu bạn, consent/analytics (migration9)

Trạng thái thật tại thời điểm viết: code dựng và test local bằng
D1 giả lập vòng 1, `harness-r19.mjs` 80/80, hồi quy
`harness-r18.mjs` 124/124 + `harness-r17.mjs` 109/109 (assert
backup version trong r17 đã cập nhật 8 -> 9 theo giai đoạn này);
**chưa push, chưa deploy, chưa áp migration9 lên D1 live, chưa
đặt secret/GA ID thật nào** (chờ kiểm độc lập vòng 1). Thứ tự đưa
lên live: chạy `migration9.sql` trên D1 sau migration8, trước
deploy code giai đoạn 9. Phần 1-4 idempotent (bảng/index/settings
+ dựng lại `loyalty_ledger` mở rộng type điểm giới thiệu, giữ
nguyên dữ liệu); phần 5 ALTER một lần ở cuối file, lệnh nào báo
`duplicate column name` thì bỏ qua; phần 6 unique index +
backfill mã giới thiệu chạy sau ALTER. Nếu file chạy dở giữa
phần 5/6 rồi chạy lại nguyên file dừng ở duplicate đầu tiên thì
chạy tay các lệnh còn thiếu từ cuối file ngược lên (xem ghi chú
đầu `migration9.sql`). Chưa áp migration9: catalog/checkout/đơn
thường/đăng ký thường vẫn chạy; API hỏi đáp/combo/giới thiệu trả
501 rõ, combo không áp, đăng ký kèm mã giới thiệu bị 501.

### 1) Dòng thời gian trạng thái đơn

Tra đơn (mã + SĐT) và đơn trong tài khoản kèm `timeline`: mốc
tạo đơn, xác nhận, đóng gói, giao, đã giao, hủy, thanh toán,
hoàn tiền suy từ `audit_log` của chính đơn, nhãn VI/EN + thời
gian. Không trả actor/email/IP/ghi chú admin. Đơn cũ thiếu audit
chỉ suy tối thiểu mốc tạo + trạng thái hiện tại + thanh toán nếu
có, không bịa mốc trung gian.

### 2) Hỏi đáp sản phẩm

Bảng `questions`: khách đăng nhập hoặc vãng lai (tên hiển thị,
không thu email/SĐT) gửi câu hỏi 10-1000 ký tự, cấm link/email/
SĐT trong nội dung, rate limit 5/giờ/IP (+10/giờ/tài khoản).
Câu mới `pending`; admin/owner quyền mới `question.moderate`
trả lời + duyệt (duyệt bắt buộc có trả lời) ở tab Quản trị >
Hỏi đáp. Công khai ở trang sản phẩm chỉ hiện câu đã duyệt kèm
trả lời, không lộ email/SĐT/userId (tên hiển thị lỡ là email bị
che), nội dung escape XSS. Demo xem trước tương đương trong bộ
nhớ trình duyệt.

### 3) Combo/bundle

Bảng `bundle_rules` (quản trị CRUD, quyền `promotion.write`):
một cặp hai phía, mỗi phía là danh mục (gồm danh mục con) hoặc
sản phẩm, số lượng tối thiểu mỗi phía, giảm % hoặc cố định mỗi
bộ, trần mỗi bộ, ưu tiên, khung giờ Việt Nam tùy chọn. Server
tính tại preview + checkout, snapshot vào
`orders.bundle_discount`, `payments.bundle_discount` và bảng
`order_bundle_discounts` theo từng rule. Một đơn vị hàng chỉ
thuộc một bộ của một rule (không chồng combo), ghép bộ từ đơn
vị rẻ nhất còn lại mỗi phía, giảm không vượt giá các dòng trong
bộ và không vượt subtotal. Catalog/thẻ sản phẩm/trang sản phẩm/
giỏ/thanh toán hiện gợi ý combo và dòng giảm; demo tương đương
bộ nhớ.

Thứ tự giảm giá cố định từ giai đoạn 9:

1. **Flash sale** là đơn giá dòng hàng.
2. **Combo** trên giá flash của các đơn vị trong bộ.
3. **Coupon** trên số còn lại sau combo (`min_subtotal`/
   `max_discount` theo số sau combo).
4. **Giao hàng**: miễn phí khi subtotal - combo - coupon đạt
   `freeShipFrom`.
5. **Điểm thưởng** trên số còn phải trả, trần % cấu hình.
6. **Thẻ quà tặng** trừ cuối cùng; tổng không bao giờ âm.
   Hủy/hết hạn đơn combo hoàn kho/coupon/thẻ/điểm như cũ,
   snapshot combo giữ nguyên để đối soát.

### 4) Giới thiệu bạn

Mỗi tài khoản một mã duy nhất `MK...` (sinh lúc đăng ký,
backfill migration9 cho tài khoản cũ, sinh lười qua `/me`/trang
tài khoản). Đăng ký nhập mã tay hoặc mở link
`/login.html?mode=register&ref=MÃ`. Mã sai/tự giới thiệu/vòng
lặp A->B->A/chuỗi vòng bị 400 trước khi tạo tài khoản; mỗi tài
khoản được giới thiệu tối đa một lần. Khi đơn tài khoản **đầu
tiên** của người được giới thiệu delivered: người giới thiệu
nhận **50 điểm**, người được giới thiệu nhận **20 điểm** (settings
`referralRewardPoints`/`referralRefereePoints`, ngưỡng tiền hàng
đơn đầu tiên `referralMinOrderVnd` mặc định 0) qua
`loyalty_ledger` type `referral_reward`/`referral_bonus`, đúng
một lần nhờ claim `referrals` + unique ledger; delivered lặp/
webhook lặp/cron quét pending không thưởng trùng. Hoàn tiền/hủy
sau delivered thu hồi cả hai phần (`referral_clawback`/
`referral_bonus_clawback`, số dư có thể âm như điểm tích). Hủy
đơn trước delivered không tiêu lượt thưởng; đơn đầu tiên dưới
ngưỡng hoặc đã hoàn tiền thì `ineligible`, không thưởng ở đơn
sau; đơn khách vãng lai không quy thuộc giới thiệu. Trang tài
khoản > Giới thiệu bạn hiện mã/link/số lượt/điểm đã thưởng,
không lộ email người được giới thiệu; Quản trị > Giới thiệu bạn
xem toàn bộ với email người được giới thiệu đã che.

### 5) Đồng ý cookie / analytics

Banner VI/EN hiện khi chưa chọn, lưu lựa chọn ở localStorage
`menkoteConsent`, đổi lại qua nút **Cài đặt cookie** ở footer.
Analytics chỉ tải khi khách đồng ý **và** shop đã cấu hình GA
measurement ID qua env `GA_MEASUREMENT_ID` (ưu tiên) hoặc
settings `gaMeasurementId` (Quản trị > Cài đặt); chưa cấu hình
thì không tải script nào dù đồng ý, không bịa ID. Loader là
`assets/analytics.js` cùng origin, chỉ nạp sau đồng ý, gửi
`page_view` tới Google Analytics 4 qua Measurement Protocol;
CSP giữ `script-src 'self'` (không unsafe-inline, không mở
script bên thứ ba), `connect-src` thêm domain collect của
Google Analytics trong cả `_headers` và
`functions/_lib/security.js`. Từ chối/rút đồng ý: không cookie
analytics, xóa client ID + cookie `_ga/_gid` nếu có. Giới hạn
thật: chỉ `page_view`, không có enhanced measurement như
gtag.js đầy đủ; chưa kiểm chứng với GA property thật vì chưa có
ID thật.

Test local giai đoạn 9: `node harness-r19.mjs` (timeline
audit/suy tối thiểu/không lộ nội bộ; hỏi đáp guest/user/spam/
rate limit/duyệt/XSS; combo cặp danh mục/con/sản phẩm/trần/
không chồng/flash/coupon/điểm/snapshot/hủy hoàn kho; referral
mã/vòng lặp/thưởng đúng một lần/clawback/ngưỡng/che email;
consent/GA env-settings/CSP; migration9 trên DB kiểu giai đoạn
8 + chạy lại duplicate column + chưa migration9 luồng thường;
SQLite thật, không đụng D1 live, không gọi Google thật).

Sửa vòng 2 giai đoạn 9 (kiểm độc lập vòng 1 FIX 57/69,
`harness-check9-r1.mjs`, referral + consent PASS giữ nguyên):
**refunded là trạng thái thanh toán cuối trên toàn hệ** — admin
đánh dấu paid/unpaid từ refunded bị 409 như webhook paid sau
refunded (kiểm trước mọi ghi, thu tiền lại phải tạo đơn/giao
dịch mới); timeline giữ thứ tự ghi audit khi cùng timestamp
(không xếp rank), `order.update` chỉ whitelist trạng thái đơn
thật (detail `orderStatus='paid'` không bịa mốc thanh toán),
mốc paid/refunded luân phiên được lặp cho dữ liệu cũ để mốc
cuối khớp trạng thái hiện tại. Hỏi đáp: tên hiển thị chứa
SĐT/email/link bị che công khai; chống spam chuẩn hóa NFKC
(fullwidth), chặn domain trần/link rút gọn (bit.ly, t.co...),
email dạng `spam[at]example.com`, không chặn oan số size/giá.
Bootstrap công khai không còn `createdBy` (email admin) của
combo và flash sale (đường admin vẫn xem). Demo khớp server:
hỏi đáp công khai whitelist trường không userId/email + che
tên, duyệt kiểm trước khi mutate (reject không đổi trạng
thái), id câu hỏi duy nhất kể cả cùng mili-giây, bundle demo
lọc active/khung giờ + sắp priority + một đơn vị một bộ như
server (giảm theo rule priority cao). Migration9 backfill mã
giới thiệu 16 vòng ứng viên `NOT EXISTS` tránh va mã có sẵn
(một va chạm không chết toàn bộ backfill), idempotent, mã
vẫn `MK` + 8 hex duy nhất, schema khớp. Đo thật sau sửa:
`harness-check9-r1.mjs` 69/69 (trước sửa 57/69, biến thể
email `[at]` từ NOTE 200 thành 400), hồi quy `harness-r19`
80/80 + `harness-r18` 124/124 + `harness-r17` 109/109,
`node --check` sạch. Vẫn **chưa push/deploy/áp migration9
live/secret**; chờ kiểm độc lập vòng 2.

Sửa vòng 3 giai đoạn 9 (kiểm độc lập vòng 2 FIX 71/95,
`harness-check9-r2.mjs`): **PATCH đơn gộp nguyên tử mọi đường
lỗi** — validate toàn bộ patch (quyền từng trường, máy trạng
thái, quyền + xung đột thanh toán kể cả chính patch hủy đơn)
trước mọi ghi/hoàn kho; `{cancelled,paid}` 409 không hủy dở,
warehouse `{packing,paid}` 403 không ghi packing dở. Timeline:
mốc thanh toán suy luận khớp trạng thái hiện tại ở cuối dòng
thanh toán (audit dừng refunded/hiện paid với `paid_at` cũ
không còn trùng paid cũ hay kết thúc refunded, và ngược lại);
mốc `created` suy luận cùng timestamp đứng trước mốc audit đầu.
Hỏi đáp: chuẩn hóa confusable Cyrillic/Greek + bỏ zero-width,
domain trần mọi TLD hợp lệ (`.museum`/`.sale`...) và IP trần
bốn octet bị chặn/che ở thân câu, tên guest, tên user; email
`at`/`dot` viết chữ bị chặn; câu hợp lệ size/giá/năm/thập
phân/% vẫn qua. Demo khớp server: `answer: null` (và mọi kiểu
không phải chuỗi) reject không mutate thay vì thành `"null"`
duyệt công khai, spam/tên domain (`.shop`/`.app`/`.pro`...)
chặn/che như server, id bundle rule duy nhất cùng mili-giây.
Migration9 phần 6 tự lành dữ liệu dở: index tạm
`(referral_code, email)` không thể va, chuẩn hóa mã có sẵn
(hoa, bỏ gạch/khoảng trắng) + dedup mã trùng giữ rowid nhỏ
nhất (không mất tài khoản) trước unique index chặt
`COLLATE NOCASE` cuối phần; backfill 16 vòng so NOCASE (mã
thường `mk9e3779b1` va ứng viên hoa được tránh) + vòng dự
phòng đệ quy quét ứng viên dịch dần bảo đảm cấp mã duy nhất
kể cả va cả 16 vòng; idempotent chạy lại, schema khớp.
Consent: mở cài đặt cookie rút lựa chọn đồng thời tắt
analytics + xóa cid/cookie ngay (không chờ Từ chối), loader
tự cổng consent khi init; đồng ý lại tạo cid mới, không gửi
trùng page_view trong phiên. Đo thật sau sửa:
`harness-check9-r2.mjs` 95/95 (trước sửa 71/95), đối chứng
`harness-check9-r1.mjs` 69/69 + `harness-r19` 80/80 +
`harness-r18` 124/124 + `harness-r17` 109/109, `node --check`
sạch. Vẫn **chưa push/deploy/áp migration9 live/secret**;
chờ kiểm độc lập vòng 3.

Sửa vòng 4 giai đoạn 9 (kiểm độc lập vòng 3 FIX 119/142,
`harness-check9-r3.mjs`, consent + stack PASS giữ nguyên):
**PATCH đơn rỗng/rác** không còn 200 + ghi audit giả — customer
(không quyền sửa đơn nào) bị 403 với mọi patch quản trị kể cả
rỗng/rác/enum sai, guest 401, vai có quyền mà patch không có
trường hợp lệ nào (`orderStatus`/`paymentStatus`) bị 400, không
ghi audit. **Timeline** xử lý `payment.unpaid`: kế toán đánh dấu
chưa thanh toán lại sau paid/refunded thì dòng thanh toán kết
thúc ở mốc "Chưa thanh toán"/"Unpaid" (không còn khẳng định đã
thanh toán/hoàn tiền), chiều ngược lại paid lại sau unpaid kết
thúc ở mốc paid; audit `cancelled` lệch trạng thái hiện tại
(confirmed...) bị bỏ để không hiện cả hai, mốc audit `at`
rỗng/hỏng/trước lúc tạo đơn được kẹp về `created_at` và
`created` luôn đứng đầu, mốc suy luận khớp trạng thái hiện tại.
Hỏi đáp chặn thêm email at/dot mọi dạng phân cách
(`spam[at]example[chấm]com`, `spam (a còng) example (chấm) com`,
`spam @ example . com`, gạch nối/gạch dưới/bọc ngoặc) mà không
chặn oan câu hợp lệ size/giá/thập phân/"at"/"dot" đơn lẻ; demo
khớp nguyên văn server (confusable `ԁ`/`ɡ`, zero-width gồm
U+2063/U+034F/U+180E, SĐT chen chữ `0901 abc 234567`) và demo
`createQuestion` reject kiểu lạ/thiếu `productId` như server
400 thay vì String-hóa (kể cả trường dự phòng `id`/`body`/
`content`/`guestName`). Migration9 phần 6 chuẩn hóa mã theo
mọi whitespace Unicode của JS `\s` (tab/newline/NBSP/U+2000-
U+200A/U+2028/U+2029/U+202F/U+205F/U+3000/U+FEFF...) + gạch
trước dedup/backfill; ứng viên backfill tính theo rowid mod
2^32 nhân chunk 16-bit nên rowid âm/rất lớn/cách nhau bội 2^32
vẫn ra mã `MK` + 8 hex duy nhất (dedup + pool cứu va trùng còn
sót), giữ nguyên ứng viên vòng k cho rowid thường. Index tạm
phần 6 đổi sang không partial `COLLATE NOCASE` + predicate
tường minh để tra ứng viên dùng index seek thay vì quét toàn
bảng từng user: migration9 toàn file trên 8571 user đo thật
khoảng 0,09-0,12 giây (trước khoảng 16,2 giây), mã duy nhất
đúng dạng, chạy lại idempotent, schema khớp. Đo thật sau sửa:
`harness-check9-r3.mjs` 142/142 (trước sửa 119/142), đối chứng
`harness-check9-r2.mjs` 95/95 + `harness-check9-r1.mjs` 69/69 +
`harness-r19` 80/80 + `harness-r18` 124/124 + `harness-r17`
109/109, `node --check` sạch. Vẫn **chưa push/deploy/áp
migration9 live/secret**; chờ kiểm độc lập vòng 4.

Sửa vòng 5 giai đoạn 9 (kiểm độc lập vòng 4 FIX 205/235,
`harness-check9-r4.mjs`, demo/migration/spot PASS giữ nguyên):
**PATCH đơn no-op** (gửi `orderStatus`/`paymentStatus` trùng
trạng thái hiện tại, kể cả cả hai trường và warehouse lặp
`packing`) trả 200 mà không ghi gì — không audit thừa, không
ghi đè `paid_at`/`updated_at`; no-op `unpaid` trên đơn mới
không còn ghi `payment.unpaid` + `order.update` giả nên
timeline không hiện mốc "Chưa thanh toán". Patch một trường
no-op một trường đổi chỉ ghi + audit phần đổi (chỉ đổi đơn: 1
audit `order.update` detail chỉ trường đổi; chỉ đổi thanh
toán: 1 audit `payment.*`; đổi cả hai: 2 audit). Kiểm quyền/
máy trạng thái/refunded/hủy+thanh toán vẫn áp cho patch no-op
(accountant `confirmed`(same)+`paid` vẫn 403, thanh toán trên
đơn đã hủy vẫn 409); hủy/`delivered` lặp vẫn chạy đường bù
idempotent (hoàn phần phụ pending/tích điểm-thưởng còn thiếu),
không còn việc bù thì không ghi gì. **Timeline**: audit chỉ có
`payment.unpaid` (chưa từng paid/refunded) không còn hiện mốc
unpaid ở mọi trạng thái hiện tại, mốc unpaid sau paid/refunded
thật vẫn giữ; `at` chỉ nhận ISO thật ngày tồn tại trên lịch
(`2026-02-30`, `Jan 5 2026`, `2026/01/03` bị kẹp về
`created_at`, không lộ nguyên văn), mốc hợp lệ chuẩn hóa về
UTC ISO và toàn bộ thứ tự audit/timeline sắp theo thời gian
thật (offset `+07` không xếp theo chuỗi). **Hỏi đáp** chặn
thêm email/domain viết tránh lọc: ngoặc nhọn/đôi
(`spam<at>example<dot>com`, `spam[[at]]example[[dot]]com`), @
thật + domain dot-word (`spam@example_dot_com`,
`spam@example[dot]com`, `spam@ example dot com`), `a_cong`, và
domain dot-only không có at (`example dot com`,
`example[dot]com`, `example(dot)com`, `example [.] com`,
`example{dot}com`, `example<dot>com`, `www example dot com`,
`shop chấm vn`, `example chấm com`, `example[.]com`,
`example dot vn`, kể cả trong tên guest) — domain dot-only
bắt buộc TLD thật (bỏ TLD trùng từ thường như co/me/ai) nên 20
câu hợp lệ ngoặc size `[39]`/`(39)`/`{39}`/`<40>`, giá/ngày/
thập phân, "cham bi"/"dot pattern"/"at"/"a còng" đơn lẻ không
bị chặn oan; demo khớp nguyên văn server. Đo thật sau sửa:
`harness-check9-r4.mjs` 235/235 (trước sửa 205/235: patch
39/39, timeline 41/41, contact 60/60, demo 78/78, migration9
12/12, spot 5/5), đối chứng `harness-check9-r3.mjs` 142/142 +
`harness-check9-r2.mjs` 95/95 + `harness-check9-r1.mjs` 69/69 +
`harness-r19` 80/80 + `harness-r18` 124/124 + `harness-r17`
109/109, `node --check` sạch. Vẫn **chưa push/deploy/áp
migration9 live/secret**; chờ kiểm độc lập vòng 5.

Sửa vòng 6 giai đoạn 9 (kiểm độc lập vòng 5 FIX 490/505,
`harness-check9-r5.mjs`, timeline/demo/spot/migration PASS giữ
nguyên): **PATCH đơn đổi paid một mốc thời gian duy nhất** —
`adminUpdateOrder` lấy một biến `at` (như webhook thanh toán)
dùng chung cho `orders.updated_at`/`paid_at`,
`payments.paid_at`/`created_at` và audit `payment.*`/
`order.update` của cùng giao dịch, không gọi `nowIso()` riêng
từng UPDATE nữa nên `orders.paid_at` khớp `payments.paid_at`
20/20 lần đổi paid (trước lệch 1-2ms 20/20); patch no-op vẫn
không ghi gì. **Hỏi đáp** chặn/che thêm email/domain bọc ngoặc
Unicode (`spam【at】example【dot】com`,
`spam〈at〉example〈dot〉com`, `spam«at»example«dot»com` và
`【dot】`/`〈dot〉`/`«dot»` dot-only, kể cả trong tên guest và
che tên hiển thị công khai) bằng cách gập ngoặc Unicode
(【〈«《〔「『〖〘〚‹ / 】〉»》〕」』〗〙〛›) về ngoặc vuông trong
chuẩn hóa, và gạch nối/gạch dưới lặp quanh at/dot
(`example--dot--com`, `example__dot__com`,
`example---dot---com`, `spam--at--example--dot--com`) bằng
phân cách `(?:\s*[-_])+` thay một `[-_]` duy nhất ở cả
`CONTACT_AT_SEP`/`CONTACT_DOT_SEP`/`CONTACT_DOT_OBF_SEP`;
demo `demoContactLeak` đồng bộ nguyên văn server. Vẫn cần đủ
cặp at + dot (email) hoặc TLD thật không trùng từ thường
(domain dot-only) nên câu hợp lệ `Size 【39】`, `example dot
co`/`example[dot]co`, giá/ngày/thập phân, "cham bi"/"dot
pattern"/"at" đơn lẻ không bị chặn oan. Đo thật sau sửa:
`harness-check9-r5.mjs` 505/505 (trước sửa 490/505: patch
67/67, timeline 85/85, contact 172/172, demo 171/171, spot
6/6, migration9 4/4; `paid_at` orders!=payments 0/20), đối
chứng `harness-check9-r4.mjs` 235/235 +
`harness-check9-r3.mjs` 142/142 + `harness-check9-r2.mjs`
95/95 + `harness-check9-r1.mjs` 69/69 + `harness-r19` 80/80 +
`harness-r18` 124/124 + `harness-r17` 109/109,
`node --check` 41 file JS/MJS sạch. Vẫn **chưa push/deploy/áp
migration9 live/secret**; chờ kiểm độc lập vòng 6.

Sửa vòng 7 giai đoạn 9 (kiểm độc lập vòng 6 FIX 336/378,
`harness-check9-r6.mjs`, demo đồng bộ + migration PASS giữ
nguyên): **Refund/hủy tay một mốc `at` duy nhất** —
`cancelOrderOnce(env, order, actor, at)` nhận mốc của patch
đơn (cron expire không truyền thì lấy `nowIso()` một lần tại
đó) dùng chung cho `orders.updated_at`, variants/products
`updated_at` khi hoàn kho, audit `payment.refund`/`order.cancel`
và xuyên `refundOrderExtras(env, order, actor, at)` tới mọi
audit/ledger phần phụ (giftcard/loyalty/clawback/referral);
`adminRefundOrderExtras` một mốc cho `orders.updated_at` +
audit `payment.refund` + extras + audit `order.refund_extras`
(lượt lặp alreadyRefunded không ghi orders, `updated_at` giữ
nguyên); webhook refund cũng truyền mốc giao dịch vào audit
`payment.webhook.*`/`processed_at`/extras. `payments.paid_at`
gốc giữ nguyên mọi đường. Hủy paid/unpaid và hoàn tay 0đ lệch
timestamp 0/10 (trước 10/10, lệch 4-5ms), timeline mốc
refunded/cancelled khớp audit/`updated_at`. **Hỏi đáp** gập
ngoặc Unicode theo tính chất chứ không liệt kê họ: mọi ký tự
Ps -> `[`, Pe -> `]` (⟦⟧⟪⟫⦃⦄⦅⦆❨❩❪❫❬❭❮❯⁅⁆⦗⦘⌈⌉⌊⌋⸨⸩⟨⟩ và
mọi họ Ps/Pe khác), «‹/»› (Pi/Pf) gập riêng, gạch mọi họ Pd +
dấu trừ U+2212 gập về `-` (`example––dot––com`,
`example——dot——com`, `example−−dot−−com`, trộn `-–dot–-`), và
phân cách at/dot nhận dãy ngoặc mọi chiều nên ngoặc ngược
`spam】at【example】dot【com`/`spam]at[example]dot[com` bị
chặn/che ở thân câu, tên guest và tên tài khoản công khai;
nội dung ngoặc vẫn phải đúng at/dot/@/. nên `Size ⟦39⟧`,
`39–40`, TLD từ thường dot-only không chặn oan. **Ngày hợp lệ
không rút thành SĐT**: bỏ ngày tồn tại thật
(DD-MM-YYYY/DD/MM/YYYY/DD.MM.YYYY, YYYY-MM-DD, kể cả năm
nhuận) trước khi xét SĐT nên `Sale 01-01-2027 - 02-01-2027
con size 39` qua, ngày hỏng (01-13-2027) và SĐT thật đứng
cạnh ngày hợp lệ vẫn bị chặn. Demo `demoContactLeak` đồng bộ
nguyên logic server. Đo thật sau sửa: `harness-check9-r6.mjs`
378/378 (trước sửa 336/378: patch 36/36, contact 162/162,
demo 161/161, timeline 4/4, spot 11/11, migration9 4/4; lệch
timestamp hủy paid 0/10, hủy unpaid 0/10, hoàn tay 0đ 0/10),
đối chứng `harness-check9-r5.mjs` 505/505 +
`harness-check9-r4.mjs` 235/235 + `harness-check9-r3.mjs`
142/142 + `harness-check9-r2.mjs` 95/95 +
`harness-check9-r1.mjs` 69/69 + `harness-r19` 80/80 +
`harness-r18` 124/124 + `harness-r17` 109/109,
`node --check` 42 file JS/MJS sạch. Vẫn **chưa push/deploy/áp
migration9 live/secret**; chờ kiểm độc lập vòng 7.

Sửa vòng 8 giai đoạn 9 (kiểm độc lập vòng 7 FIX 705/779,
`harness-check9-r7.mjs`, refund-extras/cron/demo đồng bộ/
migration PASS giữ nguyên): **Hỏi đáp** gập ngoặc/trích theo
tính chất Unicode toàn bộ: Ps/Pe như vòng 7 cộng mọi Pi
(‘“‛‟⸂⸄⸉⸌⸜⸠...) -> `[` và mọi Pf (’”⸃⸅⸊⸍⸝⸡...) -> `]`
(server + demo `demoContactLeak` đồng bộ), nên
`spam‘at’example‘dot’com`, `spam“at”example“dot”com`, lồng
`【‘at’】`/`‘【at】’` bị chặn/che ở thân câu, tên guest và tên
tài khoản công khai; gạch/gạch dưới kèm trong ngoặc hoặc sát
ngoài ngoặc cũng là phân cách (`spam[-at-]example[-dot-]com`,
`[_at_]`/`[_dot_]`, `[–at–]` (Pd đã gập `-`), `[-at]`/`[at-]`,
`[-@-]`/`[-.-]`, `example[-dot-]com` dot-only), nội dung ngoặc
vẫn phải đúng at/dot/@/. nên `Size ‘39’`, `[-39-]` không chặn
oan. **Ngày/giờ hợp lệ không rút thành SĐT**: khoảng năm mở
1000-2999 (01-01-1899 và 01-01-2100 qua, không bó 1900-2099),
giờ HH:MM[:SS]/24:00 cũng bỏ trước xét SĐT
(`09:30-21:00 size 39` qua). **SĐT chen chữ bất kể số phụ**:
xét dãy nhóm số liên tiếp bắt đầu 0[1-9] cộng đúng 10 số
(84[1-9] đúng 11) với phân cách không số ngắn giữa các nhóm,
nên `0901 abc 234567 size 39`, ngày hợp lệ + `0901 xyz 234 567
size 39`, `+84 901 abc 234567` bị chặn, trong khi size/giá/
thập phân/năm/giờ không chặn oan. **Một mốc timestamp**: hủy
legacy không variantId ghi `products.updated_at` cùng mốc đơn;
hủy đơn paid không có dòng payments vẫn chuyển
`payment_status='refunded'` + audit `payment.refund` (không
treo `paid`), `payments.paid_at` NULL legacy lấy
`orders.paid_at` gốc; webhook lấy một mốc `at` trước claim nên
`payment_webhooks.created_at = processed_at =
orders.updated_at` (claim lệch 0/10), refund không có dòng
payments thì dòng tạo mới lấy `orders.paid_at` gốc (không
NULL); duplicate webhook đồng thời (claim còn `processing`)
và txn refund thua race dùng mốc claim thắng cho extras,
`processed_at` chốt sau extras, không hoàn trùng; patch đơn
transition có điều kiện trạng thái gốc nên hủy/delivered/paid
đồng thời chỉ lượt thắng ghi + audit, lượt thua dùng mốc
thắng cho phần bù; delivered truyền mốc patch vào ledger
earn/referral + audit (hết lệch 6-17ms); hoàn tay 0đ thua
race dùng mốc lượt thắng. Đo thật sau sửa:
`harness-check9-r7.mjs` 779/779 (trước sửa 705/779: cancel
17/17, refund-extras 10/10, webhook 13/13, cron 13/13,
contact-bracket 235/235, contact-dash 77/77, contact-date
41/41, demo 353/353, spot 16/16, migration9 4/4; lặp 5 lượt
đều 779/779), đối chứng `harness-check9-r6.mjs` 378/378 +
`harness-check9-r5.mjs` 505/505 + `harness-check9-r4.mjs`
235/235 + `harness-check9-r3.mjs` 142/142 +
`harness-check9-r2.mjs` 95/95 + `harness-check9-r1.mjs` 69/69
+ `harness-r19` 80/80 + `harness-r18` 124/124 +
`harness-r17` 109/109, tự kiểm contact biến thể ngoài harness
37/37 server=demo, `node --check` 43 file JS/MJS sạch. Vẫn
**chưa push/deploy/áp migration9 live/secret**; chờ kiểm độc
lập vòng 8.

Sửa vòng 9 giai đoạn 9 (kiểm độc lập vòng 8 FIX 384/423,
`harness-check9-r8.mjs`, delivered/demo đồng bộ/migration PASS
giữ nguyên): **Hỏi đáp ngoặc-gạch lồng nhau** (server + demo
`demoContactLeak` đồng bộ): phân cách mở/đóng at/dot là dãy
ngoặc xen gạch/gạch dưới/khoảng trắng lặp lại (ít nhất một
ngoặc), nên `spam[-‘at’-]example[-‘dot’-]com`,
`[_‘at’_]`/`[—‘at’—]`/`[- [at] -]`/`[- 【at】 -]`/`[-“at”-]`/
`[-«at»-]`, trộn `spam@example[-‘dot’-]com`,
`spam[-‘a còng’-]example[-‘chấm’-]com` và dot-only
`example[-‘dot’-]com` bị chặn ở thân câu/tên guest và che tên
tài khoản công khai; nội dung ngoặc vẫn phải đúng at/dot/@/.
nên `[-39-]`/`[‘40’]` không chặn oan. **SĐT chen dài/dấu câu**:
phân cách giữa các nhóm số tới 64 ký tự kể cả `;!?`, nên
`0901 lien he qua zalo nhe ban oi 234567` (phân cách 29 ký
tự), `0901; 234567`, `0901! 234567`, `0901? 234567` bị chặn,
câu hợp lệ size/giá/giờ/mã số phụ không chặn oan. **Ngày hợp
lệ mọi năm 4 chữ số** 0000-9999 (01-01-0999, 01-01-3000 qua;
ngày lịch không tồn tại vẫn không bỏ). **Webhook hòa giải
payments legacy lệch**: order paid + payments cancelled/
failed/unpaid + webhook refunded -> payments `refunded`,
`paid_at` lấy `orders.paid_at` gốc, processed không ignored;
order unpaid + payments refunded/cancelled/failed + webhook
paid -> payments `paid` cùng `orders.paid_at`, không ignored;
heal khi orders đã ở đích mà payments lệch cũng processed,
chỉ không phía nào đổi mới ignored (failed lặp/paid-refunded
tuần tự giữ ignored), cổng EXISTS trạng thái orders trong
cùng batch chặn hồi sinh payments khi thua race
refunded/hủy. **Hủy trộn variant+legacy cùng sản phẩm**:
dòng legacy không còn xóa sync nên `products.stock` về tổng
tồn variant xác định bất kể thứ tự dòng (12 cả hai thứ tự,
trước 13 vs 12); đơn toàn legacy vẫn hoàn `products.stock`
không sync như cũ. **Race hủy/webhook một mốc thắng**: hủy
lặp thua race hủy đồng thời, 4 hủy đồng thời và webhook
refund race hủy tay dùng mốc thắng `orders.updated_at` cho
audit/ledger/gift/referral/`order.update` (hủy tay nhận mốc
webhook refund đồng thời, webhook thua hủy nhận mốc hủy,
extras nhận mốc thắng còn gần; heal tuần tự đơn cũ/đã
`extras_refund_pending` vẫn mốc heal mới, orders nguyên),
không hoàn trùng. Đo thật sau sửa: `harness-check9-r8.mjs`
423/423 lặp 10 lượt (webhook-race 40/40, cancel-legacy 17/17,
delivered 10/10, contact-bracket 117/117, contact-phone
25/25, contact-date 29/29, demo 171/171, spot 11/11,
migration9 3/3), đối chứng `harness-check9-r7.mjs` 779/779 +
r6 378/378 + r5 505/505 + r4 235/235 + r3 142/142 + r2
95/95 + r1 69/69 + `harness-r19` 80/80 + `harness-r18`
124/124 + `harness-r17` 109/109, tự kiểm biến thể ngoài
harness 56/56 (contact lồng sâu/phone dài-dấu câu/ngày biên
server=demo + ma trận webhook legacy), `node --check` 44 file
JS/MJS sạch. Vẫn **chưa push/deploy/áp migration9
live/secret**; chờ kiểm độc lập vòng 9.

Sửa vòng 10 giai đoạn 9 (kiểm độc lập vòng 9 FIX 449/461,
`harness-check9-r9.mjs`, race/cancel-mixed/contact-deep/
phone/demo/spot/migration PASS giữ nguyên): **Claim
`processing` kẹt heal đầy đủ**: duplicate cùng txn giành
quyền heal bằng UPDATE nguyên tử đặt `processed_at` khi claim
còn `processing` và chưa ai qua cổng audit (`processed_at`
NULL), hoặc cổng đã đặt quá 60 giây mà chưa chốt (lượt gốc
coi như đã chết); giành được thì xử lý giao dịch đầy đủ như
claim mới cho cả paid/failed/refunded (chuyển
orders/payments, audit, extras, chốt `processed`) với một
mốc heal duy nhất — mốc claim gốc nếu claim còn gần (race
đồng thời giữ họ timestamp người thắng), mốc heal mới nếu
claim kẹt cũ — nên wh paid/đơn unpaid, failed/unpaid,
refunded/đơn paid (hoàn extras đúng một lần), paid/đơn
paid/payments cancelled, refunded/đơn refunded/payments
cancelled đều về đích, duplicate lần hai không ghi/hoàn
trùng; lượt gốc còn sống thua cổng audit (ghi
`processed_at=auditAt` trước audit khi còn NULL) nên không
audit trùng, lượt gốc đã audit trước khi kẹt thì heal không
audit lần hai cho cùng txn. **Hủy hòa giải payments legacy
mọi cặp**: bằng chứng đã trả là orders paid/refunded hoặc có
dòng payments paid/refunded — có bằng chứng thì orders sang
`refunded` và payments paid/refunded/cancelled/failed sang
`refunded` (hủy paid+payments cancelled/failed, refunded+
payments cancelled/failed, unpaid+payments refunded đều
nhất quán), dòng payments unpaid sang `cancelled`; không
bằng chứng (unpaid + none/unpaid/cancelled/failed) orders
giữ unpaid, cancelled/failed giữ nguyên; `paid_at` gốc giữ,
thiếu thì lấy phía còn lại. **Heal paid không payments row**:
dòng payments tạo mới lấy `orders.paid_at` gốc như refunded
(`created_at` vẫn mốc webhook), đơn paid legacy `paid_at`
NULL được heal từ payments/mốc webhook. **Contact biên câu**
(server + demo đồng bộ): chấm kết thúc câu + khoảng trắng +
từ viết hoa đầu câu (Titlecase) không phải domain (`Mau nay
dep lam. Com ga ngon, size 39` qua; chỉ thay chấm biên câu
cho riêng phép xét domain), domain thật vẫn chặn
(`example.com`/`example. com`/`example . com`/
`example.Com`/`EXAMPLE.COM`, phân cách `[.]`/dot/chấm/gạch
kể cả TLD hoa, email at-sep `spam at example. Com` vẫn
chặn). **SĐT chen nâng cap phân cách 64 -> 128 ký tự**
(server + demo): phân cách 65/66/67/82 ký tự (NOTE vòng 9)
nay bị chặn, câu hợp lệ size/giá/ngày/giờ/mã mẫu + size cách
trên 128 ký tự không chặn oan; phân cách trên 128 ký tự vẫn
lọt (biên cap giữ để tránh chặn oan câu dài có số phụ).
Đo thật sau sửa: `harness-check9-r9.mjs` 461/461 lặp 5 lượt
(webhook-matrix 76/76, webhook-heal 10/10, webhook-race
25/25, cancel-mixed 31/31, cancel-payments 16/16,
cancel-webhook-race 35/35, contact-deep 81/81,
contact-phone 13/13, contact-date 31/31, demo 130/130,
spot 10/10, migration9 3/3), đối chứng
`harness-check9-r8.mjs` 423/423 lặp 3 lượt + r7 779/779 +
r6 378/378 + r5 505/505 + r4 235/235 + r3 142/142 + r2
95/95 + r1 69/69 + `harness-r19` 80/80 + `harness-r18`
124/124 + `harness-r17` 109/109, tự kiểm ngoài harness
95/95 (contact biên câu/domain thật/SĐT cap 65-128/câu hợp
lệ dài 35/35 + claim kẹt mốc mới/processed_at cũ/audit sẵn/
race duplicate paid-failed-refunded/hủy nhiều dòng payments
trộn/contact biên thêm 60/60), `node --check` 45 file
JS/MJS sạch. Vẫn **chưa push/deploy/áp migration9
live/secret**; chờ kiểm độc lập vòng 10.

Sửa vòng 11 giai đoạn 9 (kiểm độc lập vòng 10 FIX 416/448,
`harness-check9-r10.mjs`, contact/demo/spot/migration PASS giữ
nguyên): **Claim `processing` kẹt gặp trạng thái cuối không
treo vĩnh viễn**: mọi 409 pre-check (paid trên đơn
refunded/cancelled, refunded trên đơn unpaid/cancelled, lệch
số tiền) và 409 trùng txn khác payload đều nhả claim kẹt của
chính txn đó theo bất biến 409 không chiếm txn — claim khớp
payload nhả theo cổng takeover (`processed_at` NULL hoặc cổng
quá 60 giây), claim khác payload chỉ nhả khi đã kẹt cũ thật
(cổng/created quá 60 giây) để không xóa claim lượt gốc còn
sống; claim đã chốt processed/ignored và cổng còn gần giữ
nguyên, không ghi orders/payments. **Race duplicate heal một
họ mốc**: duplicate thua takeover đọc lại claim tươi, extras
dùng `processed_at` cổng/heal của người thắng (claim kẹt cũ
heal mốc mới, không lùi extras về `created_at` cũ tách họ
khỏi orders/audit), claim gốc còn gần chưa qua cổng dùng
`created_at`, claim đã processed còn pending extras mới mốc
heal mới; txn refund ignored cũng lấy mốc claim thắng theo
cùng quy tắc. **Hủy lặp hòa giải payments legacy lệch như
lần đầu**: tách hòa giải hủy thành helper dùng chung hủy lần
đầu/thua race hủy/hủy lặp/refund-extras/cron quét pending —
đơn đã hủy mà orders/payments lệch (unpaid+paid,
unpaid+[refunded,unpaid], paid+[cancelled,failed],
refunded+[unpaid], unpaid+[unpaid,failed]) được hòa giải
idempotent cùng mốc heal/thắng với extras, không hoàn kho,
không audit `order.cancel` trùng, chỉ lượt chuyển orders
sang refunded mới audit `payment.refund` một lần; cặp
orders/payments nhất quán (cancelled+paid/payments paid cùng
mốc, cancelled+unpaid/payments unpaid) giữ no-op trạng thái
thanh toán như cũ, chỉ heal extras pending. **Heal `paid_at`
một mốc gốc mọi phía**: webhook paid/refunded và hủy thống
nhất mốc gốc là `orders.paid_at` nếu có, thiếu thì
`paid_at` non-null đầu tiên của payments, paid thiếu cả hai
mới mốc webhook, refunded/hủy thiếu cả hai giữ NULL không
bịa mốc; orders NULL + payments sentinel không bị ghi đè mốc
webhook, payments đã đúng đích mà `paid_at` NULL/lệch được
đồng bộ (heal thật thì processed, đã khớp thì vẫn ignored),
nhiều dòng payments null/sentinel/lệch cùng về mốc gốc,
hủy orders refunded NULL + payments cancelled sentinel heal
cả hai phía. Đo thật sau sửa: `harness-check9-r10.mjs`
448/448 lặp 5 lượt (claim-stuck 100/100, claim-terminal
12/12, claim-moc 14/14, claim-race 27/27, cancel-legacy
85/85, heal-paid-at 24/24, contact-cau 21/21, contact-hoa
37/37, contact-phone128 23/23, contact-dai 2/2, demo 89/89,
spot 11/11, migration9 3/3), đối chứng
`harness-check9-r9.mjs` 461/461 + r8 423/423 + r7 779/779 +
r6 378/378 + r5 505/505 + r4 235/235 + r3 142/142 + r2
95/95 + r1 69/69 + `harness-r19` 80/80 + `harness-r18`
124/124 + `harness-r17` 109/109, tự kiểm ngoài harness
64/64 (claim terminal cổng gần/cũ/tương lai, lệch tiền/trùng
txn khác payload claim sống/kẹt, paid_at nhiều dòng lệch hai
chiều, hủy lặp ma trận nhất quán/lệch + lặp hai ổn định,
refund-extras lệch/nhất quán, race duplicate claim cũ 10
lượt + heal đấu txn mới 5 lượt), `node --check` 46 file
JS/MJS sạch. Vẫn **chưa push/deploy/áp migration9
live/secret**; chờ kiểm độc lập vòng 11.

**Giai đoạn 9 sửa vòng 12** (kiểm độc lập vòng 11 FIX 549/634
`harness-check9-r11.mjs`; heal-race/claim-finalized/spot/
migration PASS giữ). **Hủy lặp idempotent điểm cố định**:
dòng `unpaid` chưa từng trả chuyển `cancelled` kèm marker
nội bộ `menkote:cancelled-unpaid` trong `payments.raw_payload`
(không lộ ở export/API thanh toán) để phân biệt với dòng
`cancelled` legacy có sẵn — orders `refunded` + payments chỉ
`refunded`/`cancelled`-có-marker là nhất quán, không hòa lại,
không lật lặng lẽ `cancelled`->`refunded` kèm `paid_at` mà
thiếu audit/`updated_at` ở lượt hủy lặp thứ hai; `cancelled`
legacy vẫn lật `refunded` ở lượt hòa giải đầu khi orders
`paid`/`unpaid`/`cancelled`/`refunded` có bằng chứng đã trả,
`paid_at` của dòng `cancelled`/`unpaid` không thuộc mốc gốc
nên không kích hoạt hòa giải lại. Mọi cặp hủy lặp x3, hủy lần
đầu rồi lặp, extras `unpaid`/`[paid,unpaid]` ổn định ngay từ
lượt đầu. **Cổng claim parse epoch**: nhả claim kẹt/takeover
xét epoch parse từ `processed_at`/`created_at`, không so chuỗi
ISO — mốc offset +07 cũ 2h được nhả/heal, mốc -05 gần/tương
lai giữ claim sống; `processed_at` NULL/rỗng là chưa qua cổng
audit (khớp payload nhả, khác payload xét `created_at`,
takeover giành được), mốc không rỗng không parse được
(`khong-phai-ngay`) và `created_at` hỏng/rỗng ở đường khác
payload không chứng minh claim chết nên giữ nguyên, không
xóa/giành claim có thể còn sống; xóa/giành kèm guard đúng
`created_at`/`processed_at` vừa đọc. **Contact dot-obfuscated
TLD dài**: `CONTACT_TLD` server + demo phủ mọi TLD thật như
domain trần (1.230 TLD IANA không punycode xếp dài trước +
mẫu `xn--` IDN), chỉ bỏ mã trùng từ Việt/Anh thường
(co/me/ai/ca/de/my/us/one/life/fun/name/live/bi/bo/la/ma/ba/
ve/ga/ky/vu/no/mo/na/nu/ni/ne/ke/ki/ly/to/do/so/re/si/su/sa/
se/va/cu/mu/im/om/am/pm/it/in/is/at/be/as/ong/men/man/kim/
day) nên `example--dot--museum`/`example dot museum` bị chặn
còn `van cham co gian`/`hoa van cham bi`/`mau dot pattern`
không chặn oan. Đo thật sau sửa: `harness-check9-r11.mjs`
634/634 lặp 5 lượt (claim-terminal-gate 140/140,
claim-amount-gate 56/56, claim-diff-gate 84/84,
claim-finalized 24/24, claim-seq 21/21, heal-race 40/40,
cancel-repeat 161/161, heal-paid-at 64/64, spot-contact
34/34, spot 8/8, spot-migration 2/2), đối chứng
`harness-check9-r10.mjs` 448/448 lặp 5 lượt + r9 461/461 +
r8 423/423 + r7 779/779 + r6 378/378 + r5 505/505 + r4
235/235 + r3 142/142 + r2 95/95 + r1 69/69 + `harness-r19`
80/80 + `harness-r18` 124/124 + `harness-r17` 109/109, tự
kiểm ngoài harness 277/277 (contact dot-only 140 TLD dài/thật
chặn + 20 câu từ thường qua + demo khớp, claim gate
hỏng/rỗng/offset matched/diff/takeover, hủy lặp
refunded/[unpaid] x3 + refunded/[cancelled legacy] +
hủy đầu rồi lặp ổn định), `node --check` 47 file JS/MJS
sạch. Vẫn **chưa push/deploy/áp migration9 live/secret**;
chờ kiểm độc lập vòng 12.

**Giai đoạn 9 sửa vòng 13** (kiểm độc lập vòng 12 FIX 453/494
`harness-check9-r12.mjs`; cancel-marker/export/demo/spot PASS
giữ). **Restore không mất điểm cố định hủy-chưa-trả**: cột
riêng `payments.cancelled_unpaid` (migration9 phần 5 ALTER +
phần 7 backfill, `schema.sql` khớp; chạy migration9 sau
migration8 trước deploy code giai đoạn 9 như cũ) ghi cờ 1 khi
dòng `unpaid` chưa từng trả chuyển `cancelled`, kèm marker
`menkote:cancelled-unpaid` trong `raw_payload` như trước.
Marker nhận diện **exact-line** (một dòng nguyên vẹn, bỏ CR)
chứ không so chuỗi con: `note\n<marker>` là marker,
`x<marker>2` là legacy vẫn lật `refunded`. Marker cũ được
nâng sang cột (adoption) ở lượt hòa giải đầu kể cả khi cổng
mismatch kết luận nhất quán, nên strip `raw_payload` sau đó
không mất điểm cố định. Backup **không xuất `raw_payload`/
marker** nhưng xuất cờ suy ra `cancelled_unpaid` (1 chỉ khi
status `cancelled` và cột cờ/marker exact-line chứng minh;
dòng đã bị webhook lật paid/refunded luôn cờ 0) để đường
restore ghi lại cột cờ; restore kiểu cũ mất cả cờ lẫn raw thì
đơn đã `refunded` + dòng `cancelled` `paid_at` NULL + đã có
audit `payment.refund` ở đường heal lặp được coi là điểm cố
định và chốt vào cột, không lật lặng lẽ — hủy lần đầu/hoàn
tay vẫn lật `cancelled` legacy như cũ. Restore x3 ổn định,
export/API/CSV/timeline không lộ raw/marker. **Cổng claim mốc
hỏng**: `claimEpochMs` validate chặt ISO đầy đủ
`YYYY-MM-DD[Tt ]HH:MM[:SS[.fraction]]` kèm `Z/z`/offset
`±HH:MM`/`±HHMM` hợp lệ (+14:00..-12:00, offset chỉ giờ
không nhận) hoặc space-legacy không offset hiểu UTC, ngày/
tháng/giờ/phút/giây tồn tại thật kể cả năm nhuận; ngày không
tồn tại (`2026-11-31`, `2026-02-30`) và phi ISO
(`Jan 5 2026`, `2026/01/03`, `0`) không khớp thì giữ claim —
không xóa ở đường matched terminal/lệch tiền/khác payload,
không giành takeover xử lý paid thật; `claimFamilyAt`/mốc
heal takeover cũng dùng parser chặt thay `Date.parse` lỏng.
**Contact IDN Unicode** server + demo: nhãn domain chữ/số/
dấu thanh mọi hệ chữ (`例子 dot com`, `münchen dot museum`),
TLD Unicode chứa chữ phi-Latin tối thiểu 2 (`example dot
中国`/`みんな`/`рф`/`한국`/`ไทย`/`भारत`, kể cả TLD Cyrillic
gập confusable thành ASCII `москва->mockba`, `укр->ykp`,
`ком->kom`, `нет->het`, `рус->pyc`, `мон->moh` và
`vermögensberatung`), domain literal `example.中国`/
`例子.com`, email at/dot IDN, tên guest IDN bị chặn/che như
server; từ Latin có dấu (`họa`, `này`) không thành TLD nên
câu hợp lệ chứa dot/chấm + từ có dấu, size/giá/giờ/ngày
không chặn oan. Đo thật sau sửa: `harness-check9-r12.mjs`
494/494 (cancel-marker 227/227, export-marker 7/7,
restore-marker 7/7, claim-gate12 116/116, claim-takeover12
29/29, contact-dot12 51/51, contact-demo12 48/48, spot12
9/9), đối chứng r11 634/634 + r10 448/448 + r9 461/461 +
r8 423/423 + r7 779/779 + r6 378/378 + r5 505/505 + r4
235/235 + r3 142/142 + r2 95/95 + r1 69/69 + `harness-r19`
80/80 + `harness-r18` 124/124 + `harness-r17` 109/109, tự
kiểm ngoài harness 72/72 (contact IDN chặn/qua server=demo,
tên guest IDN, backup cờ suy ra + restore chỉ-cờ x3, marker
exact-line/strip raw, claim ngày biên/offset/space-legacy),
`node --check` 48 file JS/MJS sạch. Vẫn **chưa
push/deploy/áp migration9 live/secret**; chờ kiểm độc lập
vòng 13.

**Giai đoạn 9 sửa vòng 14** (kiểm độc lập vòng 13 FIX 623/663
`harness-check9-r13.mjs`; restore/claim/spot/migration PASS
giữ). **Contact server + demo đồng bộ, ba phiếu**: (1) TLD
phi-Latin nhận diện bằng tính chất chữ tổng quát — chữ
`\p{L}` mà Script không phải Latin/Common/Inherited, không
liệt kê hệ chữ — nên Cherokee/Mongolian/Tibetan/Bopomofo/Yi/
Canadian/Runic/Coptic/Syriac/Tifinagh/Nko/Vai/Lisu/Ogham/
Glagolitic/Deseret/Adlam chặn ở dot-word, domain literal và
tên guest như Han/Cyrillic; từ Latin có dấu (`họa`, `này`,
`mẫu`, `café`, `über`) mọi chữ Script=Latin nên câu hợp lệ
vẫn qua. (2) Chuẩn hóa bỏ mọi ký tự format/bidi `Cf` (LRM/
RLM U+200E/U+200F, embedding/override U+202A-202E, isolate
U+2066-2069, zero-width/invisible) + variation selector nên
tiền tố bidi trước TLD IDN (`example dot <RLM>ישראל`,
`example.<RLO>ישראל`) không lọt. (3) Chống ReDoS contact:
lớp ký tự email gộp một lớp duy nhất (không chồng lấn hai
cách parse/chữ), nhãn domain dạng không mơ hồ
`A(?:[\p{M}-]*A)*`, TLD phi-Latin lookahead chặn trần 47,
phân cách at/dot atomic không quay lui thử độ dài ngắn hơn
+ biên chuẩn đầu dãy gạch/gạch dưới, biên trái email
literal/spaced, cap phân cách SĐT 128 xét bằng hiệu vị trí
trước khi cắt chuỗi — `Goi 0901` + `x`*24 + `234567` từ
~8,9s xuống 0ms server + 0ms demo, x129 0ms/0ms, x1000
0ms/1ms (phân cách >128 vẫn ngoài cap SĐT như cũ, đúng 128
vẫn chặn), dãy gạch/gạch dưới 400 quanh at/dot <10ms. Đo
thật sau sửa: `harness-check9-r13.mjs` 663/663
(contact-idn13 162/162, contact-demo13 162/162,
contact-guest13 11/11, contact-perf13 2/2 serverMs=0
demoMs=0), đối chứng r11 634/634 + r10 448/448 + r9 461/461
+ r4 235/235 hoàn tất (trước treo >900s do ReDoS) + r12
494/494 + r8 423/423 + r7 779/779 + r6 378/378 + r5 505/505
+ r3 142/142 + r2 95/95 + r1 69/69 + `harness-r19` 80/80 +
`harness-r18` 124/124 + `harness-r17` 109/109, tự kiểm
ngoài harness 88/88 đồng bộ server=demo (17 hệ chữ mới
dot/literal/tên guest, bidi mọi mã U+200E/200F/202A-202E/
2066-2069, câu Latin có dấu qua), `node --check` 49 file
JS/MJS sạch. Vẫn **chưa push/deploy/áp migration9
live/secret**; chờ kiểm độc lập vòng 14.

**Giai đoạn 9 sửa vòng 15** (kiểm độc lập vòng 14 FIX 706/733
`harness-check9-r14.mjs`; script/CfVS/latin/perf/spot/migration
PASS giữ). **Một gốc: SĐT chữ số thập phân Unicode `\p{Nd}` hệ
chữ khác lọt server + demo + tên guest/tên tài khoản công
khai.** Chuẩn hoá contact cả server (`normalizeContactText`)
lẫn demo (`demoContactLeak`) nay gập mọi `\p{Nd}` về giá trị số
ASCII theo tính chất Unicode, không liệt kê hệ: Unicode mã hoá
chữ số thập phân thành dãy mã liên tục bắt đầu từ số 0 (dãy dài
hơn 10 chỉ khi nhiều bộ số kề nhau, mỗi bộ đúng 10 mã 0-9) nên
giá trị của một chữ số là khoảng cách từ đầu dãy Nd liên tục
chứa nó, modulo 10 — đi ngược tới đầu dãy bằng chính tính chất
`\p{Nd}`, đệm theo từng ký tự nên dãy số dài lặp lại vẫn tuyến
tính. Gập ngay trong chuẩn hoá nên mọi phép xét phía sau (SĐT,
IP, bỏ ngày/giờ hợp lệ, giá/size) thấy chữ số Nd đúng như
ASCII: SĐT Nd chặn kể cả trộn ASCII/+84 Nd/chen chữ/tên guest/
che tên tài khoản, ngày/giờ/giá Nd hợp lệ qua strip-date như
bản ASCII không chặn oan, ngày hỏng Nd chặn như ASCII. Đo thật
sau sửa: `harness-check9-r14.mjs` 733/733 (contact-script14
170/170, contact-cfvs14 85/85, contact-nd14 28/28,
contact-latin14 32/32, contact-demo14 315/315,
contact-guest14 14/14, perf14 46/46 max serverMs=41,1
demoMs=37,0 <2s, spot-restore14 11/11, spot-claim14 14/14,
spot14 14/14, migration14 4/4), đối chứng r13 663/663 + r11
634/634 + r10 448/448 + r9 461/461 + r4 235/235 + r12 494/494
+ r8 423/423 + r7 779/779 + r6 378/378 + r5 505/505 + r3
142/142 + r2 95/95 + r1 69/69 + `harness-r19` 80/80 +
`harness-r18` 124/124 + `harness-r17` 109/109, tự kiểm ngoài
harness 653/653 (toàn bộ 770 chữ số Nd thuộc 77 bộ số gập đúng
giá trị; SĐT từng bộ chặn server=demo, khoảng ngày/giờ/giá
từng bộ qua server=demo, trộn hệ/+84/IP/ngày hỏng/tên guest,
perf dãy Nd dài <1ms), `node --check` 50 file JS/MJS sạch.
Vẫn **chưa push/deploy/áp migration9 live/secret**; chờ kiểm
độc lập vòng 15.

## Nguồn ảnh tile Danh mục

Chi tiết từng ảnh (tác giả, URL file, tên giấy phép, nghĩa vụ ghi
công) tại `assets/photos/CREDITS.md`: bogu/đồng phục/hero là ảnh
Pexels sẵn có (Pexels License, không bắt buộc ghi công; nợ hồ sơ
tác giả/URL trang ảnh cụ thể — hồ sơ cũ không ghi, không bịa);
shinai "Shinai.jpg" của Pacifier và tenugui "Tenugui.jpg" của
Rikaris đều CC BY-SA 3.0 (xác minh Commons API 26/12/2026), ghi
công trên site tại `guide.html#photo-credits`; bokken CC0 1.0
Ninosan; túi chưa có ảnh thật giấy phép rõ nên tile nền giấy +
kanji mờ, khai nợ trong CREDITS.md; đồng phục tạm trùng ảnh hero
(chưa có ảnh keikogi riêng đúng kendo giấy phép rõ).
