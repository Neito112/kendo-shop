/* KENDOMART analytics loader (giai đoạn 9) — cùng origin, chỉ được
   assets/app.js nạp SAU KHI khách đồng ý cookie VÀ shop đã cấu
   hình GA measurement ID (env GA_MEASUREMENT_ID hoặc settings).
   Không đồng ý / chưa cấu hình ID: file này không được tải, không
   cookie/localStorage analytics nào được ghi.

   Cách đo: gửi sự kiện page_view tới Google Analytics 4 qua
   Measurement Protocol (POST https://www.google-analytics.com/
   g/collect) thay vì nạp script gtag.js của bên thứ ba, để CSP
   giữ nguyên script-src 'self' (không unsafe-inline, không mở
   script-src cho domain ngoài). Giới hạn thật: chỉ page_view của
   trang hiện tại, không có enhanced measurement (scroll/click/
   outbound tự động) như gtag.js đầy đủ.

   Client ID sinh ngẫu nhiên lưu localStorage menkoteGaCid chỉ sau
   đồng ý; khách rút đồng ý thì app.js gọi disable() + xóa cid và
   cookie _ga/_gid nếu có, các hit sau bị chặn ngay trong phiên. */
(function () {
  'use strict';
  var CID_KEY = 'menkoteGaCid';
  var state = { id: '', disabled: false, sent: false };

  function clientId() {
    var cid = '';
    try { cid = localStorage.getItem(CID_KEY) || ''; } catch (e) {}
    if (!/^[A-Za-z0-9._-]{8,64}$/.test(cid)) {
      cid = (window.crypto && crypto.randomUUID)
        ? crypto.randomUUID()
        : 'cid-' + Date.now() + '-' + Math.random().toString(36).slice(2, 12);
      try { localStorage.setItem(CID_KEY, cid); } catch (e) {}
    }
    return cid;
  }

  function consentGranted() {
    try {
      return localStorage.getItem('menkoteConsent') === 'granted';
    } catch (e) { return false; }
  }

  function sendPageView() {
    if (!state.id || state.disabled) return;
    if (state.sent) {
      /* Đã gửi page_view của trang này rồi: đồng ý lại sau khi
         rút chỉ tạo lại cid cho các trang sau, không gửi trùng
         page_view trong cùng phiên/trang. */
      clientId();
      return;
    }
    state.sent = true;
    var params = new URLSearchParams({
      v: '2',
      tid: state.id,
      cid: clientId(),
      sid: String(Math.floor(Date.now() / 1000)),
      sct: '1',
      seg: '1',
      dl: location.href,
      dt: document.title || '',
      dr: document.referrer || '',
      ul: (navigator.language || 'vi').toLowerCase(),
      en: 'page_view',
      _p: String(Math.floor(Math.random() * 1e9)),
    });
    var url = 'https://www.google-analytics.com/g/collect';
    try {
      if (navigator.sendBeacon) {
        var blob = new Blob([params.toString()],
          { type: 'text/plain;charset=UTF-8' });
        if (navigator.sendBeacon(url, blob)) return;
      }
      fetch(url, { method: 'POST', mode: 'no-cors', keepalive: true,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: params.toString() }).catch(function () {});
    } catch (e) { /* analytics lỗi không chặn shop */ }
  }

  window.MENKOTE_ANALYTICS = {
    init: function (measurementId) {
      if (!/^G-[A-Z0-9]{4,20}$/i.test(String(measurementId || ''))) return;
      /* Cổng consent ngay trong loader: chưa đồng ý/đã rút đồng
         ý (mở cài đặt cookie) thì init lạc cũng không bật lại
         analytics, không tạo cid, không gửi hit. */
      if (!consentGranted()) { state.disabled = true; return; }
      state.id = String(measurementId).toUpperCase();
      state.disabled = false;
      sendPageView();
    },
    disable: function () {
      state.disabled = true;
      try { localStorage.removeItem(CID_KEY); } catch (e) {}
    },
  };
})();
