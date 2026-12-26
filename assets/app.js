/* KENDOMART — JS dùng chung cho mọi trang.
   Mỗi trang HTML riêng (index/catalog/product/cart/checkout/login/
   account/admin/track/guide) nạp file này; init chạy theo data-page.
   API Cloudflare giữ nguyên, không đổi hợp đồng gọi. */
(function () {
  'use strict';

  /* Đánh dấu JS đang chạy: trạng thái ẩn của .reveal chỉ áp dưới .js,
     để nội dung không biến mất nếu script lỗi. */
  if (document.documentElement && document.documentElement.classList) {
    document.documentElement.classList.add('js');
  }
  /* Reveal + hero khởi động NGAY sau khi gắn .js, trước mọi
     JSON.parse/localStorage/bootstrap: lỗi ở bất kỳ đâu phía sau
     (giỏ hỏng, storage bị chặn, API sập) không ẩn vĩnh viễn nội
     dung .reveal và không để nút pause chết/dots trống. Mỗi init
     bọc try riêng để lỗi của cái này không chặn cái kia. */
  var revealInitDone = false;
  var heroInitDone = false;
  function initReveal() {
    if (revealInitDone) return;
    revealInitDone = true;
    var items = document.querySelectorAll('.reveal');
    if (!items.length || !('IntersectionObserver' in window)) {
      items.forEach(function (n) { n.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { threshold: 0.12 });
    items.forEach(function (n) { io.observe(n); });
  }
  try { initReveal(); } catch (e) { /* reveal lỗi: nội dung vẫn hiện */ }
  try { initHero(); } catch (e) {
    try {
      var heroControls = document.querySelector('.hero-controls');
      if (heroControls) heroControls.classList.add('hidden');
    } catch (e2) { /* DOM không đủ: bỏ qua, không chặn phần còn lại */ }
  }

  var page = document.body.getAttribute('data-page') || '';
  var params = new URLSearchParams(location.search);
  /* Link cũ catalog?cat=/q=/price=... (trang danh sách cũ) chuyển
     sang trang danh sách riêng products, giữ nguyên query. Catalog
     không tham số lọc là trang mua sắm riêng. */
  if (page === 'catalog' && ['cat','q','brand','price','stock','sort','page']
      .some(function (k) { return params.has(k); })) {
    location.replace((/\.html$/i.test(location.pathname)
      ? 'products.html' : '/products') + location.search);
    return;
  }

  var state = {
    data: null,
    cart: JSON.parse(localStorage.getItem('kendoCart') || '[]'),
    sessionToken: sessionStorage.getItem('kendoSession') || '',
    user: null, permissions: [],
    demo: /\.github\.io$/.test(location.hostname),
    catalog: { cat: params.get('cat') || 'all', q: params.get('q') || '',
               brand: params.get('brand') || '', price: params.get('price') || '',
               inStock: params.get('stock') === '1', sort: params.get('sort') || 'featured',
               pageNo: Math.max(1, parseInt(params.get('page'), 10) || 1) },
    selectedSize: '', selectedVariantId: '',
    addresses: [], cartSyncTimer: null,
    wishlistIds: [], wishlistItems: []
  };
  /* Phiên giỏ khách vãng lai: id ngẫu nhiên lưu localStorage, gửi kèm
     mọi request API qua header X-Cart-Session để server giữ giỏ guest
     và gộp vào tài khoản khi đăng nhập/đăng ký. */
  var cartSessionId = localStorage.getItem('menkoteCartSession') || '';
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(cartSessionId)) {
    cartSessionId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
      : 'cart-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    localStorage.setItem('menkoteCartSession', cartSessionId);
  }

  /* Giai đoạn 8: không còn inline handler (CSP script-src 'self').
     Mọi nút/select sinh động dùng data-action/data-change-action +
     data-arg/data-arg2, một delegated listener ở document dispatch
     theo whitelist cố định dưới đây (không gọi hàm tùy ý từ DOM).
     Bảng whitelist tạo bằng Object.create(null) (không prototype)
     + guard Object.prototype.hasOwnProperty khi dispatch:
     data-action constructor/toString/__proto__ không tra
     được hàm kế thừa, không gọi được, không TypeError. */
  var CLICK_ACTIONS = Object.assign(Object.create(null), {
    doLogout: function () { window.doLogout(); },
    changeQty: function (el) { window.changeQty(Number(el.getAttribute('data-arg')), Number(el.getAttribute('data-arg2'))); },
    removeLine: function (el) { window.removeLine(Number(el.getAttribute('data-arg'))); },
    toggleWishlist: function (el) { window.toggleWishlist(el.getAttribute('data-arg')); },
    addToCart: function (el) { window.addToCart(el.getAttribute('data-arg')); },
    addToCartDetail: function (el) {
      var qtyEl = document.getElementById('pdQty');
      window.addToCart(el.getAttribute('data-arg'), window.__menkoteSize(),
        Number(qtyEl ? qtyEl.value : 1), window.__menkoteVariant());
    },
    pickVariant: function (el) { window.pickVariant(el, el.getAttribute('data-arg')); },
    submitStockAlert: function (el) { window.submitStockAlert(el.getAttribute('data-arg')); },
    submitReview: function (el) { window.submitReview(el.getAttribute('data-arg')); },
    resendVerification: function () { window.resendVerification(); },
    editAddress: function (el) { window.editAddress(el.getAttribute('data-arg')); },
    makeDefaultAddress: function (el) { window.makeDefaultAddress(el.getAttribute('data-arg')); },
    removeAddress: function (el) { window.removeAddress(el.getAttribute('data-arg')); },
    adminTab: function (el) { window.adminTab(el.getAttribute('data-arg'), el); },
    accountTab: function (el) { window.accountTab(el.getAttribute('data-arg'), el); },
    exportOrdersCsv: function () { window.exportOrdersCsv(); },
    editProduct: function (el) { window.editProduct(el.getAttribute('data-arg') || undefined); },
    importProductsCsv: function () { window.importProductsCsv(); },
    exportProductsCsv: function () { window.exportProductsCsv(); },
    editCategory: function (el) { window.editCategory(el.getAttribute('data-arg') || undefined); },
    setRole: function (el) { window.setRole(el.getAttribute('data-arg'), Number(el.getAttribute('data-arg2'))); },
    downloadBackup: function () { window.downloadBackup(); },
    moderateReview: function (el) { window.moderateReview(el.getAttribute('data-arg'), el.getAttribute('data-arg2')); },
    saveSetting: function (el) { window.saveSetting(el.getAttribute('data-arg')); },
    removeVariantRow: function (el) { window.removeVariantRow(el); },
    addVariantRow: function () { window.addVariantRow(); },
    uploadProductImage: function () { window.uploadProductImage(); },
    saveProduct: function (el) { window.saveProduct(el.getAttribute('data-arg') || ''); },
    closeModal: function () { window.closeModal(); },
    closeModalBackdrop: function (el, event) { if (event.target === el) window.closeModal(); },
    saveCategory: function () { window.saveCategory(); },
    saveCoupon: function () { window.saveCoupon(); },
    checkout: function () { window.checkout(); },
    setAuthMode: function (el) { window.setAuthMode(el.getAttribute('data-arg')); },
    doAuth: function () { window.doAuth(); },
    toggleForgot: function () { window.toggleForgot(); },
    doForgot: function () { window.doForgot(); },
    demoAdminLogin: function () { window.demoAdminLogin(); },
    saveProfile: function () { window.saveProfile(); },
    saveAddress: function () { window.saveAddress(); },
    resetAddressForm: function () { window.resetAddressForm(); },
    doLookup: function () { window.doLookup(); },
    doReset: function () { window.doReset(); },
    issueGiftCard: function () { window.issueGiftCard(); },
    disableGiftCard: function (el) { window.disableGiftCard(el.getAttribute('data-arg')); },
    saveFlashSale: function () { window.saveFlashSale(); },
    editFlashSale: function (el) { window.editFlashSale(el.getAttribute('data-arg')); },
    deleteFlashSale: function (el) { window.deleteFlashSale(el.getAttribute('data-arg')); },
    applyCheckoutExtras: function () { window.applyCheckoutExtras(); },
    refundOrderExtras: function (el) { window.refundOrderExtras(el.getAttribute('data-arg')); },
    submitQuestion: function (el) { window.submitQuestion(el.getAttribute('data-arg')); },
    moderateQuestion: function (el) { window.moderateQuestion(el.getAttribute('data-arg'), el.getAttribute('data-arg2')); },
    answerQuestion: function (el) { window.answerQuestion(el.getAttribute('data-arg')); },
    saveBundleRule: function () { window.saveBundleRule(); },
    editBundleRule: function (el) { window.editBundleRule(el.getAttribute('data-arg')); },
    deleteBundleRule: function (el) { window.deleteBundleRule(el.getAttribute('data-arg')); },
    copyReferral: function () { window.copyReferral(); },
    consentAccept: function () { window.setConsent('granted'); },
    consentDecline: function () { window.setConsent('denied'); },
    cookieSettings: function () { window.openCookieSettings(); }
  });
  var CHANGE_ACTIONS = Object.assign(Object.create(null), {
    pickSavedAddress: function (el) { window.pickSavedAddress(el.value); },
    loadAdminReport: function (el) { window.loadAdminReport(el.value); },
    loadAdminReviews: function (el) { window.loadAdminReviews(el.value); },
    previewProductImage: function (el) { window.previewProductImage(el); },
    updateOrderStatus: function (el) { window.updateOrder(el.getAttribute('data-arg'), { orderStatus: el.value }); },
    updateOrderPayment: function (el) { window.updateOrder(el.getAttribute('data-arg'), { paymentStatus: el.value }); },
    flashProductChange: function () { window.flashProductChange(); },
    loadAdminQuestions: function (el) { window.loadAdminQuestions(el.value); }
  });
  document.addEventListener('click', function (event) {
    var el = event.target && event.target.closest
      ? event.target.closest('[data-action]') : null;
    if (!el) return;
    var action = el.getAttribute('data-action');
    var fn = Object.prototype.hasOwnProperty.call(CLICK_ACTIONS, action)
      ? CLICK_ACTIONS[action] : null;
    if (typeof fn === 'function') fn(el, event);
  });
  document.addEventListener('change', function (event) {
    var el = event.target && event.target.closest
      ? event.target.closest('[data-change-action]') : null;
    if (!el) return;
    var changeAction = el.getAttribute('data-change-action');
    var changeFn = Object.prototype.hasOwnProperty.call(
      CHANGE_ACTIONS, changeAction) ? CHANGE_ACTIONS[changeAction] : null;
    if (typeof changeFn === 'function') changeFn(el, event);
  });

  function el(id) { return document.getElementById(id); }
  function fmt(n) { return Number(n || 0).toLocaleString('vi-VN') + '₫'; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function can(p) { return state.permissions.indexOf('*') >= 0 || state.permissions.indexOf(p) >= 0; }
  function eff(p) { return p.salePrice > 0 ? p.salePrice : p.price; }
  /* Biến thể SKU theo size. Sản phẩm cũ chưa có variants (dữ liệu xem
     trước) được coi như một variant mặc định từ giá/tồn của sản phẩm. */
  function variantsOf(p) {
    if (p.variants && p.variants.length) return p.variants;
    return [{ id: '', sku: p.sku || '', size: '', price: eff(p),
      compareAt: p.salePrice > 0 ? p.price : 0, stock: p.stock, active: true }];
  }
  function activeVariants(p) {
    return variantsOf(p).filter(function (v) { return v.active !== false; });
  }
  function findVariant(p, variantId, size) {
    var vs = activeVariants(p);
    if (variantId) {
      var byId = vs.filter(function (v) { return v.id === variantId; })[0];
      if (byId) return byId;
    }
    if (size) {
      var bySize = vs.filter(function (v) { return (v.size || '') === size; })[0];
      if (bySize) return bySize;
    }
    if (vs.length === 1) return vs[0];
    return vs.filter(function (v) { return v.stock > 0; })[0] || vs[0] || null;
  }
  function lineVariant(l) {
    var p = product(l.id);
    return p ? findVariant(p, l.variantId, l.size) : null;
  }
  /* Giá hiệu dụng của variant: flashPrice (server tính, đang trong
     khung flash sale) thắng giá thường v.price. v.price giữ nguyên
     giá thường để form sửa sản phẩm trong quản trị không bị ghi đè
     giá flash. */
  function variantPrice(v) {
    return v && v.flashPrice > 0 ? v.flashPrice : (v ? v.price : 0);
  }
  function flashVariantOf(p) {
    return activeVariants(p).filter(function (v) { return v.flashPrice > 0; })
      .sort(function (a, b) { return a.flashPrice - b.flashPrice; })[0] || null;
  }
  function flashHtml(v) {
    if (!v || !(v.flashPrice > 0) || !v.flashEndsAt) return '';
    return '<span class="flash-badge">Flash sale</span> ' +
      '<span class="flash-countdown" data-flash-ends="' +
      esc(v.flashEndsAt) + '"></span>';
  }
  /* Combo/bundle (giai đoạn 9): rule công khai từ bootstrap.
     Client tính gương đúng thuật toán server để giỏ hiện giảm dự
     kiến; preview/checkout server tự tính lại là số quyết định.
     Thứ tự giảm: flash -> combo -> coupon -> giao hàng -> điểm
     -> thẻ quà. */
  function bundleRules() {
    /* Khớp server (loadBundleRules onlyActiveNow): chỉ rule đang
       bật trong khung giờ, xét priority cao trước (tie-break
       createdAt rồi id như ORDER BY server). Áp cả khi dữ liệu
       demo/bootstrap còn chứa rule hết hạn/chưa bắt đầu/tắt và
       thứ tự lưu khác priority; một đơn vị một bộ do
       computeBundle tiêu thụ remainingQty. Không mutate mảng gốc. */
    var now = Date.now();
    return ((state.data && state.data.bundleRules) || [])
      .filter(function (r) {
        return r.active !== false && r.active !== 0 &&
          (!r.startsAt || new Date(r.startsAt).getTime() <= now) &&
          (!r.endsAt || new Date(r.endsAt).getTime() > now);
      })
      .slice()
      .sort(function (a, b) {
        return (Number(b.priority || 0) - Number(a.priority || 0)) ||
          String(a.createdAt || '').localeCompare(
            String(b.createdAt || '')) ||
          String(a.id || '').localeCompare(String(b.id || ''));
      });
  }
  function bundleSideMatchesProd(prod, type, id) {
    if (!prod) return false;
    if (type === 'product') return prod.id === id;
    return !!categoryDescendants(id)[prod.category];
  }
  /* Bản HTML của mô tả combo: nhãn danh mục bọc span mang
     data-cat-id/data-cat-name (tên gốc DB) để applyCatI18n đổi
     VI<->EN tại chỗ như nav/thẻ sản phẩm — ghép tên danh mục
     vào một chuỗi text duy nhất thì đổi ngôn ngữ không dịch
     được. Danh mục admin tự tạo/đổi tên giữ nguyên tên gốc ở
     cả hai ngôn ngữ (CAT_NAME_EN chỉ khớp id + tên seed).
     Nhãn sản phẩm là dữ liệu: esc + data-no-i18n. Mảnh giảm/
     trần giảm là span riêng, render theo ngôn ngữ hiện tại và
     dịch ngược qua I18N_PATTERNS khi đổi ngôn ngữ. */
  function bundleSideHtml(type, id, label, minQty) {
    var qty = minQty > 1 ? minQty + ' × ' : '';
    if (type === 'category') {
      var attrs = catAttrsById(id);
      if (attrs) {
        return qty + '<span' + attrs + '>' +
          esc(catDisplayNameById(id)) + '</span>';
      }
      return qty + '<span data-no-i18n>' + esc(label || id || '') + '</span>';
    }
    return qty + '<span data-no-i18n>' + esc(label || '') + '</span>';
  }
  function bundleRuleHtml(r) {
    var offValue = r.discountType === 'percent'
      ? r.discountValue + '%' : fmt(r.discountValue);
    var off = lang === 'en' ? offValue + ' off' : 'giảm ' + offValue;
    var cap = r.maxDiscount > 0
      ? ' <span>' + (lang === 'en'
          ? '(up to ' + fmt(r.maxDiscount) + '/set)'
          : '(tối đa ' + fmt(r.maxDiscount) + '/bộ)') + '</span>'
      : '';
    return bundleSideHtml(r.leftType, r.leftId, r.leftLabel,
        r.minQtyLeft) + ' + ' +
      bundleSideHtml(r.rightType, r.rightId, r.rightLabel,
        r.minQtyRight) + ': <span>' + esc(off) + '</span>' + cap;
  }
  function bundleForProduct(prod) {
    return bundleRules().filter(function (r) {
      return bundleSideMatchesProd(prod, r.leftType, r.leftId) ||
        bundleSideMatchesProd(prod, r.rightType, r.rightId);
    });
  }
  function computeBundle() {
    var rules = bundleRules();
    var lines = state.cart.map(function (l) {
      var prod = product(l.id);
      var v = lineVariant(l);
      return { prod: prod, qty: l.qty,
        unitPrice: v ? variantPrice(v) : (prod ? eff(prod) : 0) };
    }).filter(function (l) { return l.prod; });
    var subtotal = lines.reduce(function (sum, l) {
      return sum + l.unitPrice * l.qty;
    }, 0);
    var remainingQty = lines.map(function (l) { return l.qty; });
    var remainingAmt = lines.map(function (l) { return l.unitPrice * l.qty; });
    var totalDiscount = 0;
    var applied = [];
    rules.forEach(function (rule) {
      var sets = 0, ruleDiscount = 0;
      for (;;) {
        var pick = function (type, id, otherType, otherId, need, taken) {
          var candidates = lines.map(function (line, i) {
            return { line: line, i: i };
          }).filter(function (x) {
            return remainingQty[x.i] - (taken[x.i] || 0) > 0 &&
              bundleSideMatchesProd(x.line.prod, type, id);
          }).sort(function (a, b) {
            var ao = bundleSideMatchesProd(a.line.prod, otherType, otherId) ? 1 : 0;
            var bo = bundleSideMatchesProd(b.line.prod, otherType, otherId) ? 1 : 0;
            return ao - bo || a.line.unitPrice - b.line.unitPrice || a.i - b.i;
          });
          var got = {}, left = need;
          candidates.forEach(function (x) {
            if (!left) return;
            var avail = remainingQty[x.i] - (taken[x.i] || 0);
            var take = Math.min(avail, left);
            if (take > 0) { got[x.i] = take; left -= take; }
          });
          return left === 0 ? got : null;
        };
        var taken = {};
        var leftPick = pick(rule.leftType, rule.leftId,
          rule.rightType, rule.rightId, rule.minQtyLeft, taken);
        if (!leftPick) break;
        Object.keys(leftPick).forEach(function (i) {
          taken[i] = (taken[i] || 0) + leftPick[i];
        });
        var rightPick = pick(rule.rightType, rule.rightId,
          rule.leftType, rule.leftId, rule.minQtyRight, taken);
        if (!rightPick) break;
        Object.keys(rightPick).forEach(function (i) {
          taken[i] = (taken[i] || 0) + rightPick[i];
        });
        var base = 0, cap = 0;
        Object.keys(taken).forEach(function (i) {
          base += lines[i].unitPrice * taken[i];
          cap += Math.min(remainingAmt[i], lines[i].unitPrice * taken[i]);
        });
        var setDiscount = rule.discountType === 'percent'
          ? Math.round(base * rule.discountValue / 100)
          : rule.discountValue;
        if (rule.maxDiscount > 0) {
          setDiscount = Math.min(setDiscount, rule.maxDiscount);
        }
        setDiscount = Math.max(0, Math.min(setDiscount, cap,
          subtotal - totalDiscount));
        if (setDiscount <= 0) break;
        var distributed = 0;
        var keys = Object.keys(taken);
        keys.forEach(function (i, idx) {
          remainingQty[i] -= taken[i];
          var share = idx === keys.length - 1
            ? setDiscount - distributed
            : Math.floor(setDiscount * lines[i].unitPrice * taken[i] / base);
          distributed += share;
          remainingAmt[i] = Math.max(0, remainingAmt[i] - share);
        });
        sets++;
        ruleDiscount += setDiscount;
        totalDiscount += setDiscount;
        if (totalDiscount >= subtotal) break;
      }
      if (sets > 0 && ruleDiscount > 0) {
        applied.push({ ruleId: rule.id,
          ruleName: rule.name || (rule.leftLabel + ' + ' + rule.rightLabel),
          sets: sets, discount: ruleDiscount });
      }
    });
    /* Gợi ý: rule đã có một phía trong giỏ nhưng chưa đủ bộ. */
    var appliedIds = {};
    applied.forEach(function (a) { appliedIds[a.ruleId] = true; });
    var suggestions = rules.filter(function (r) {
      if (appliedIds[r.id]) return false;
      var hasLeft = lines.some(function (l) {
        return bundleSideMatchesProd(l.prod, r.leftType, r.leftId);
      });
      var hasRight = lines.some(function (l) {
        return bundleSideMatchesProd(l.prod, r.rightType, r.rightId);
      });
      return hasLeft !== hasRight || (hasLeft && hasRight);
    });
    return { discount: Math.min(totalDiscount, subtotal),
      applied: applied, suggestions: suggestions };
  }
  function bundleHintsHtml() {
    var b = computeBundle();
    var html = '';
    if (b.suggestions.length) {
      html += '<div class="bundle-hints"><b>Combo mua kèm</b>' +
        b.suggestions.map(function (r) {
          return '<p><span>Mua kèm để được giảm combo</span>: ' +
            bundleRuleHtml(r) + '</p>';
        }).join('') + '</div>';
    }
    return html;
  }
  /* Đếm ngược flash sale: tick mỗi giây mọi [data-flash-ends],
     bù lệch đồng hồ khách bằng serverNow từ bootstrap. Hết khung
     thì ghi rõ và tải lại dữ liệu để giá về giá thường. */
  var flashTimer = null, flashReloaded = false;
  function tickFlashCountdowns() {
    var nodes = document.querySelectorAll('[data-flash-ends]');
    if (!nodes.length) return;
    var offset = 0;
    if (state.data && state.data.serverNow && state.data._loadedAt) {
      offset = new Date(state.data.serverNow).getTime() - state.data._loadedAt;
    }
    var now = Date.now() + offset;
    nodes.forEach(function (node) {
      var ends = new Date(node.getAttribute('data-flash-ends')).getTime();
      var left = ends - now;
      if (!(left > 0)) {
        node.textContent = 'Flash sale đã kết thúc';
        if (!flashReloaded) {
          flashReloaded = true;
          setTimeout(function () { location.reload(); }, 1500);
        }
        return;
      }
      var sec = Math.floor(left / 1000);
      var d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600),
        m = Math.floor(sec % 3600 / 60), ss = sec % 60;
      node.textContent = 'Còn ' + (d ? d + ' ngày ' : '') +
        String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') +
        ':' + String(ss).padStart(2, '0');
    });
  }
  function startFlashCountdowns() {
    tickFlashCountdowns();
    if (!flashTimer) flashTimer = setInterval(tickFlashCountdowns, 1000);
  }
  function priceRange(p) {
    var vs = activeVariants(p);
    if (!vs.length) return { min: eff(p), max: eff(p) };
    var prices = vs.map(function (v) { return variantPrice(v); });
    return { min: Math.min.apply(null, prices), max: Math.max.apply(null, prices) };
  }
  function product(id) {
    return state.data ? state.data.products.filter(function (p) { return p.id === id; })[0] : null;
  }
  function catName(id) {
    var c = state.data && state.data.categories.filter(function (x) { return x.id === id; })[0];
    return c ? c.name : id;
  }
  /* Tên EN của đúng 6 danh mục seed, khóa theo id + tên seed gốc
     (bản sao đồng bộ ở functions/_lib/ssr.js cho SSR catalog;
     sửa một nơi phải sửa cả nơi kia): admin đổi tên danh mục
     seed hoặc tự tạo danh mục mới thì tên
     đó là dữ liệu admin nhập, giữ nguyên ở cả hai ngôn ngữ,
     không bịa bản dịch. catName() ở trên giữ tên gốc cho khu
     quản trị (bảng/select/input sửa danh mục); mọi chỗ khách
     thấy dùng catDisplayName()/catAttrs() dưới đây. */
  var CAT_NAME_EN = {
    bogu: ['Bogu (giáp)', 'Bogu'],
    uniform: ['Đồng phục', 'Uniform'],
    shinai: ['Shinai', 'Shinai'],
    bokken: ['Bokken', 'Bokken'],
    bag: ['Túi đựng', 'Bags'],
    goods: ['Phụ kiện kendo', 'Kendo goods']
  };
  function catDisplayName(c) {
    return catDisplayNameLang(c, lang);
  }
  /* Như catDisplayName nhưng chỉ định ngôn ngữ: initCatalog cần
     cả nhãn VI lẫn EN để ghi data-heading-vi/en cho H1. */
  function catDisplayNameLang(c, l) {
    if (!c) return '';
    var m = CAT_NAME_EN[c.id];
    return l === 'en' && m && m[0] === c.name ? m[1] : c.name;
  }
  function catDisplayNameById(id) {
    var c = state.data && state.data.categories.filter(
      function (x) { return x.id === id; })[0];
    return c ? catDisplayName(c) : (id || '');
  }
  /* Thuộc tính để applyI18n đổi tên danh mục tại chỗ khi VI<->EN
     (kể cả markup SSR render sẵn tên gốc trước hydrate) mà không
     render lại trang: data-cat-name luôn là tên gốc trong DB. */
  function catAttrs(c) {
    return c ? ' data-cat-id="' + esc(c.id) + '" data-cat-name="' +
      esc(c.name) + '"' : '';
  }
  function catAttrsById(id) {
    var c = state.data && state.data.categories.filter(
      function (x) { return x.id === id; })[0];
    return c ? catAttrs(c) : '';
  }
  /* Danh mục con đệ quy (parent_id ưu tiên, fallback parent), chống vòng lặp. */
  function categoryDescendants(id) {
    var out = {}, queue = [id];
    while (queue.length) {
      var cur = queue.shift();
      if (!cur || out[cur]) continue;
      out[cur] = true;
      (state.data ? state.data.categories : []).forEach(function (c) {
        if ((c.parent_id || c.parent || '') === cur && !out[c.id]) queue.push(c.id);
      });
    }
    return out;
  }
  function catCount(id) {
    var ids = categoryDescendants(id);
    return state.data.products.filter(function (p) { return ids[p.category]; }).length;
  }
  function totalStock(p) {
    return activeVariants(p).reduce(function (sum, v) {
      return sum + Math.max(0, v.stock || 0);
    }, 0);
  }
  /* Chỉ nhận URL ảnh https:// hoặc đường dẫn nội bộ an toàn; chặn
     http:// (CSP img-src không có http:), protocol-relative //,
     /\ và mọi scheme lạ (khớp server). */
  function safeImageUrl(value) {
    var raw = String(value || '').trim();
    if (!raw) return '';
    if (/[\s\\<>"'`\u0000-\u001f\u007f]/.test(raw)) return '';
    if (/^https:\/\//i.test(raw)) {
      try {
        var u = new URL(raw);
        return u.protocol === 'https:' && u.hostname ? raw : '';
      } catch (e) { return ''; }
    }
    if (raw.indexOf('//') === 0 || raw.indexOf('/\\') === 0) return '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return '';
    if (raw.split(/[?#]/)[0].split('/').indexOf('..') >= 0) return '';
    if (/^\/?[a-z0-9._~%/-]+(\?[a-z0-9._~%&=+-]*)?(#[a-z0-9._~-]*)?$/i.test(raw)) return raw;
    return '';
  }
  /* Link giữ SSR trên Cloudflare (/catalog, /product?slug=); bản xem
     trước github.io và trang tĩnh .html dùng file tĩnh tương ứng. */
  var staticMode = state.demo || /\.html$/i.test(location.pathname);
  function catalogLink() {
    return staticMode ? 'catalog.html' : '/catalog';
  }
  function productsLink(catId) {
    var base = staticMode ? 'products.html' : '/products';
    return catId && catId !== 'all' ? base + '?cat=' + encodeURIComponent(catId) : base;
  }
  function productUrl(p) {
    if (staticMode) return 'product.html?id=' + encodeURIComponent(p.id);
    return p.slug ? '/product?slug=' + encodeURIComponent(p.slug)
      : '/product?id=' + encodeURIComponent(p.id);
  }
  function sanitizeData(data) {
    if (data) data._loadedAt = Date.now();
    if (data && data.products) data.products.forEach(function (p) {
      p.imageUrl = safeImageUrl(p.imageUrl);
    });
    return data;
  }


  /* ---------- Song ngữ VI/EN (giai đoạn 7) ----------
     Mặc định tiếng Việt; nút một ký hiệu hiện tại (VI hoặc EN)
     ở header, bấm để đổi qua lại, chuyển giao diện
     chính (header/nav/catalog/giỏ/thanh toán/tài khoản/trang chủ/
     sản phẩm/đăng nhập/tra đơn/footer) và lưu localStorage
     menkoteLang. Chỉ dịch chuỗi giao diện trong từ điển + mẫu câu
     giao diện; KHÔNG dịch dữ liệu sản phẩm/thương hiệu: tên/mô
     tả/badge sản phẩm, gợi ý tìm kiếm được đánh dấu data-no-i18n
     hoặc nằm trong vùng bỏ qua. Riêng 6 danh mục seed có tên EN
     cố định theo CAT_NAME_EN (id + tên seed gốc); danh mục admin
     tự tạo/đổi tên giữ nguyên tên gốc. Nội dung
     động render sau (app.js chèn HTML tiếng Việt) được
     MutationObserver dịch tiếp; chuyển về VI dịch ngược. */
  var LANG_KEY = 'menkoteLang';
  var lang = 'vi';
  try {
    lang = localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'vi';
  } catch (e) { lang = 'vi'; }
  var I18N_EN = {
    'Bỏ qua tới nội dung chính': 'Skip to main content',
    'Tra đơn hàng': 'Track order', 'Tra đơn': 'Track',
    'Tìm': 'Search', 'Tìm bogu, shinai, hakama...': 'Search bogu, shinai, hakama...',
    'Tìm sản phẩm': 'Search products', 'Danh mục sản phẩm': 'Product categories',
    'Giỏ hàng': 'Cart', 'Giỏ hàng (': 'Cart (',
    'Đăng nhập': 'Sign in', 'Đăng ký': 'Sign up', 'Đăng xuất': 'Sign out',
    'Đăng nhập / Đăng ký': 'Sign in / Sign up', 'Quản trị': 'Admin',
    'Tất cả': 'All', 'Hướng dẫn chọn size': 'Size guide',
    'Trang chủ': 'Home', 'Catalog': 'Catalog',
    'Danh mục': 'Categories', 'Hỗ trợ': 'Support', 'Liên hệ': 'Contact',
    'Tài khoản của tôi': 'My account',
    'Thẻ quà tặng': 'Gift card', 'Điểm thưởng': 'Loyalty points',
    'Đổi điểm thưởng': 'Redeem loyalty points',
    'Áp dụng thẻ quà / điểm': 'Apply gift card / points',
    'Flash sale': 'Flash sale', 'Số dư điểm': 'Points balance',
    'Trang bị kendo.': 'Kendo gear.',
    'Trang bị kendo: bogu, đồng phục, shinai, bokken và phụ kiện, chọn theo cấp độ tập luyện.':
      'Kendo gear: bogu, uniforms, shinai, bokken and accessories, chosen for your level.',
    'Thông tin liên hệ và địa chỉ cửa hàng sẽ được cập nhật khi mở bán.':
      'Contact and store address will be updated when sales open.',
    'Liên hệ cập nhật khi mở bán.': 'Contact details when sales open.',
    /* Nhãn tĩnh ở foot-line (HTML tĩnh + SSR ssr.js) là chữ giao
       diện nên vào từ điển. Tên danh mục lấy từ dữ liệu không
       dịch: các vùng render dữ liệu mang data-no-i18n hoặc nằm
       trong #filterCats (i18nSkipped bỏ qua),
       kể cả khi tên dữ liệu trùng hai nhãn tĩnh dưới đây. */
    'Đồng phục': 'Uniforms', 'Phụ kiện': 'Accessories',
    'Tạm dừng ảnh bìa': 'Pause cover images',
    'Tiếp tục ảnh bìa': 'Resume cover images',
    'Điều hướng chính': 'Main navigation',
    /* Trang chủ */
    'Người tập mặc bogu cầm shinai': 'A practitioner in bogu holding a shinai',
    'Rèn người qua nguyên lý của kiếm':
      'Character disciplined through the principles of the sword',
    'Bogu, đồng phục, shinai, bokken, túi và phụ kiện kendo.':
      'Bogu, uniforms, shinai, bokken, bags and kendo accessories.',
    'Mua sắm ngay': 'Shop now', 'Mua sắm': 'Shop',
    'Trang trước': 'Previous', 'Trang sau': 'Next',
    'Phân trang': 'Pagination',
    'Danh sách sản phẩm — KENDOMART': 'Products — KENDOMART', 'Mua bộ bogu': 'Shop bogu sets',
    'Đo trước khi đặt: bogu, đồng phục, shinai.':
      'Measure before ordering: bogu, uniforms, shinai.',
    'Chiều dài tối đa, cân nặng tối thiểu theo chuẩn thi đấu.':
      'Maximum length, minimum weight by competition rules.',
    'Kiểm tra nan tre trước buổi tập; tra dầu định kỳ để tre không khô nứt.':
      'Check the bamboo before practice; oil it regularly so it does not dry and crack.',
    'Tài khoản': 'Account',
    'Liên kết cuối trang': 'Footer links',
    'Bấm vào từng loại để xem sản phẩm, giá và size.':
      'Tap a category to see products, prices and sizes.',
    'Sản phẩm': 'Products', 'Mua nhiều': 'Best sellers', 'Mới về': 'New arrivals',
    'Xem toàn bộ catalog': 'View full catalog',
    'Xem gần đây': 'Recently viewed',
    'Hướng dẫn': 'Guides',
    'Đo size bogu, shinai và đồng phục trước khi đặt.':
      'Measure bogu, shinai and uniforms before ordering.',
    'Đo bogu': 'Measuring bogu', 'Men, kote, do, tare.': 'Men, kote, do, tare.',
    'Size shinai': 'Shinai sizes',
    '28–39 theo tuổi.': '28–39 by age.',
    'Size đồng phục': 'Uniform sizes',
    'Kendogi, hakama.': 'Kendogi, hakama.',
    'Giao hàng toàn quốc': 'Nationwide delivery',
    'Phí giao rõ trước khi đặt': 'Shipping fee shown before ordering',
    'Thanh toán': 'Payment',
    'COD hoặc chuyển khoản': 'COD or bank transfer',
    'Tra đơn không cần tài khoản': 'Track without an account',
    'Chỉ cần mã đơn và số điện thoại': 'Just your order code and phone number',
    'Tư vấn chọn size': 'Size advice',
    'Theo chiều cao và cấp độ tập luyện': 'By height and training level',
    'Giáp tập, thi đấu': 'Practice and competition armour',
    'Kendogi và hakama': 'Kendogi and hakama',
    'Shinai tre': 'Bamboo shinai',
    'Kiếm gỗ tập kata': 'Wooden swords for kata practice',
    'Túi bogu và shinai': 'Bogu and shinai bags',
    'Tenugui, tsuba': 'Tenugui, tsuba',
    'Chọn ảnh bìa': 'Choose cover image',
    'Sản phẩm sẽ hiện tại đây khi shop nhập hàng.':
      'Products will appear here once the shop adds stock.',
    /* Catalog + thẻ sản phẩm */
    'Tất cả sản phẩm': 'All products',
    'Danh mục không tồn tại': 'Category not found',
    'Đóng bộ lọc': 'Close filters', 'Bộ lọc': 'Filters',
    'Bộ lọc sản phẩm': 'Product filters',
    'Thương hiệu': 'Brand', 'Khoảng giá': 'Price range',
    'Tình trạng': 'Availability', 'Chỉ hiện hàng còn': 'In stock only',
    'Sắp xếp': 'Sort by', 'Nổi bật': 'Featured', 'Mới nhất': 'Newest',
    'Giá thấp đến cao': 'Price: low to high',
    'Giá cao đến thấp': 'Price: high to low', 'Tên A-Z': 'Name A-Z',
    'Mọi mức giá': 'All prices', 'Dưới 500.000₫': 'Under 500,000₫',
    '500.000₫ – 1.500.000₫': '500,000₫ – 1,500,000₫',
    '1.500.000₫ – 4.000.000₫': '1,500,000₫ – 4,000,000₫',
    'Trên 4.000.000₫': 'Over 4,000,000₫',
    'Mọi thương hiệu': 'All brands',
    'Chưa có thương hiệu nào.': 'No brands yet.',
    'Không có sản phẩm phù hợp': 'No matching products',
    /* Nhánh danh mục: "No products yet in <danh mục>"; nhánh
       toàn bộ tách chuỗi riêng để EN không cụt "...yet in". */
    'Chưa có sản phẩm': 'No products yet in',
    'Chưa có sản phẩm nào': 'No products yet',
    'Xem catalog để chọn trang bị theo nhu cầu tập luyện.':
      'Browse the catalog to choose gear for your training.',
    'Thử bỏ bớt bộ lọc hoặc đổi từ khóa tìm kiếm.':
      'Try removing filters or changing your search.',
    'Danh mục bạn tìm không có trong catalog.':
      'The category you are looking for is not in the catalog.',
    'Xem tất cả sản phẩm': 'View all products',
    'Hết hàng': 'Out of stock', 'Còn hàng': 'In stock',
    'Chi tiết': 'Details', 'Thêm vào giỏ': 'Add to cart',
    'Chọn size': 'Choose size', 'Chưa có ảnh': 'No photo yet',
    'Yêu thích': 'Wishlist', 'Đã yêu thích': 'In wishlist',
    'Đăng nhập để lưu sản phẩm yêu thích': 'Sign in to save wishlist items',
    /* Chi tiết sản phẩm */
    'Không tìm thấy sản phẩm': 'Product not found',
    'Sản phẩm có thể đã ngừng bán.': 'This product may no longer be sold.',
    'Quay lại catalog': 'Back to catalog',
    'Chưa có ảnh sản phẩm': 'No product photo yet',
    'Số lượng': 'Quantity', 'Xem giỏ hàng': 'View cart',
    'Thanh toán COD hoặc chuyển khoản. Tra trạng thái đơn bằng mã đơn và số điện thoại, không cần tài khoản.':
      'Pay by COD or bank transfer. Track your order with the order code and phone number, no account needed.',
    'Mặc định': 'Default', 'Mã': 'Code',
    'Đánh giá sản phẩm': 'Product reviews',
    'Đang tải đánh giá...': 'Loading reviews...',
    'Chưa có đánh giá nào cho sản phẩm này.': 'No reviews for this product yet.',
    'Chưa tải được đánh giá lúc này.': 'Reviews could not be loaded right now.',
    'Sản phẩm liên quan': 'Related products',
    'Thông báo khi có hàng': 'Notify me when in stock',
    'Sản phẩm đang hết hàng. Để lại email, KENDOMART sẽ báo khi có hàng lại.':
      'This item is out of stock. Leave your email and KENDOMART will notify you when it returns.',
    'Email nhận thông báo': 'Email for notification',
    'Đăng ký nhận thông báo': 'Notify me',
    /* Giỏ hàng */
    'Sản phẩm trong giỏ': 'Items in your cart', 'Tóm tắt': 'Summary',
    'Mã giảm giá': 'Discount code', 'Áp dụng': 'Apply',
    'Nhập mã nếu có': 'Enter code if you have one',
    'Sang thanh toán': 'Proceed to checkout',
    'Tiếp tục xem sản phẩm': 'Continue shopping',
    'Giỏ hàng trống.': 'Your cart is empty.', 'Xem catalog': 'View catalog',
    'Xóa': 'Remove', 'Tạm tính': 'Subtotal', 'Giao hàng': 'Shipping',
    'Miễn phí': 'Free', 'Tổng dự kiến': 'Estimated total',
    'Giảm giá từ mã được tính khi đặt hàng.':
      'Discount codes are applied when you place the order.',
    'Đã lưu mã giảm giá cho bước thanh toán': 'Discount code saved for checkout',
    /* Thanh toán */
    'Thanh toán': 'Checkout', 'Thông tin giao hàng': 'Shipping information',
    'Địa chỉ đã lưu': 'Saved addresses',
    '— Nhập địa chỉ mới —': '— Enter a new address —',
    'Họ tên *': 'Full name *', 'Họ tên': 'Full name',
    'Số điện thoại *': 'Phone number *', 'Số điện thoại': 'Phone number',
    'Email nhận xác nhận': 'Email for confirmation',
    'Tỉnh/thành phố': 'Province/city',
    'Quận/huyện (nhập tay)': 'District (type manually)',
    'Phường/xã (nhập tay)': 'Ward (type manually)',
    'Địa chỉ cụ thể (số nhà, đường) *': 'Street address (house number, street) *',
    'Lưu địa chỉ này vào tài khoản': 'Save this address to my account',
    'Thanh toán khi nhận hàng (COD)': 'Cash on delivery (COD)',
    'Trả tiền mặt khi nhận đủ hàng.': 'Pay in cash when your order arrives.',
    'Chuyển khoản ngân hàng': 'Bank transfer', 'Ghi chú': 'Note',
    'Đơn hàng': 'Order', 'Đặt hàng': 'Place order',
    'Quay lại giỏ hàng': 'Back to cart',
    'Giảm giá': 'Discount', 'Tổng thanh toán': 'Total to pay',
    'Đang đặt hàng...': 'Placing order...', 'Đã đặt hàng': 'Order placed',
    '— Chọn tỉnh/thành phố —': '— Select province/city —',
    /* Tài khoản / đăng nhập / tra đơn */
    'Tài khoản': 'Account', 'Đơn của tôi': 'My orders',
    'Hồ sơ giao hàng': 'Shipping profile',
    'Đang tải đơn hàng...': 'Loading orders...',
    'Đang tải danh sách yêu thích...': 'Loading wishlist...',
    'Địa chỉ giao hàng': 'Shipping address', 'Lưu hồ sơ': 'Save profile',
    'Đang tải địa chỉ...': 'Loading addresses...',
    'Thêm địa chỉ': 'Add address',
    'Nhãn (Nhà, Công ty...)': 'Label (Home, Office...)',
    'Đặt làm địa chỉ mặc định': 'Set as default address',
    'Lưu địa chỉ': 'Save address', 'Nhập địa chỉ mới': 'Enter a new address',
    'Chưa có đơn nào.': 'No orders yet.',
    'Chưa có sản phẩm yêu thích nào. Bấm nút tim trên thẻ sản phẩm để lưu lại tại đây.':
      'No wishlist items yet. Tap the heart on a product card to save it here.',
    'Email': 'Email', 'Mật khẩu': 'Password', 'Tạo tài khoản': 'Create account',
    'Quên mật khẩu?': 'Forgot password?',
    'Men và kote — giáp bảo hộ khi tập kendo.':
      'Men and kote — protective gear for kendo practice.', 'Email đã đăng ký': 'Registered email',
    'Gửi liên kết đặt lại mật khẩu': 'Send password reset link',
    'Dành cho khách đặt hàng không đăng nhập. Nhập mã đơn trong xác nhận đặt hàng và số điện thoại đã dùng khi đặt.':
      'For guest orders. Enter the order code from your confirmation and the phone number used to order.',
    'Mã đơn': 'Order code', 'Số điện thoại đặt hàng': 'Order phone number',
    'Tra cứu': 'Look up',
    'Mới': 'New', 'Đã xác nhận': 'Confirmed', 'Đang đóng gói': 'Packing',
    'Đang giao': 'Out for delivery', 'Đã giao': 'Delivered', 'Đã hủy': 'Cancelled',
    'Đã thanh toán': 'Paid', 'Chưa thanh toán': 'Unpaid',
    'Đang tải...': 'Loading...', 'Đang tải sản phẩm...': 'Loading product...',
    'sản phẩm': 'products', '/ Giỏ hàng': '/ Cart',
    '/ Thanh toán': '/ Checkout', '/ Tài khoản': '/ Account',
    '/ Tra đơn hàng': '/ Track order',
    '/ Hướng dẫn chọn size': '/ Size guide',
    'Trang bị kendo — KENDOMART': 'Kendo gear — KENDOMART',
    'Catalog sản phẩm — KENDOMART': 'Product catalog — KENDOMART',
    /* Tab title SSR catalog (functions/catalog.js ghi VI): phải có
       cặp đầy đủ kèm "— KENDOMART", nếu không translateText(document
       .title) không khớp và tab giữ tiếng Việt ở EN. */
    'Tất cả sản phẩm — KENDOMART': 'All products — KENDOMART',
    'Danh mục không tồn tại — KENDOMART': 'Category not found — KENDOMART',
    'Giỏ hàng — KENDOMART': 'Cart — KENDOMART',
    'Thanh toán — KENDOMART': 'Checkout — KENDOMART',
    'Tài khoản của tôi — KENDOMART': 'My account — KENDOMART',
    'Đăng nhập — KENDOMART': 'Sign in — KENDOMART',
    'Tra đơn hàng — KENDOMART': 'Track order — KENDOMART',
    'Chi tiết sản phẩm — KENDOMART': 'Product details — KENDOMART',
    'Hướng dẫn chọn size — KENDOMART': 'Size guide — KENDOMART',
    'Quản trị shop — KENDOMART': 'Shop admin — KENDOMART',
    /* Cùng cơ chế title qua từ điển: reset/verify tĩnh, product
       SSR không tìm thấy (functions/product.js) và trang lỗi 503
       (shopErrorResponse trong functions/_lib/ssr.js). Thiếu cặp
       đầy đủ kèm "— KENDOMART" thì đổi VI->EN tại chỗ tab vẫn giữ
       tiếng Việt (EN->VI vẫn đúng vì title gốc là VI). Cặp trần
       đi kèm cho H1 cùng chữ trên các trang đó. */
    'Đặt lại mật khẩu — KENDOMART': 'Reset password — KENDOMART',
    'Đặt lại mật khẩu': 'Reset password',
    'Xác thực email — KENDOMART': 'Verify email — KENDOMART',
    'Xác thực email': 'Verify email',
    'Không tìm thấy sản phẩm — KENDOMART': 'Product not found — KENDOMART',
    'Shop tạm thời không khả dụng — KENDOMART':
      'Shop temporarily unavailable — KENDOMART',
    'Shop tạm thời không khả dụng': 'Shop temporarily unavailable',
    /* Giai đoạn 9: timeline, hỏi đáp, combo, giới thiệu, cookie */
    'Tiến trình đơn hàng': 'Order timeline',
    'Đã đặt hàng': 'Order placed',
    'Đang giao hàng': 'Out for delivery',
    'Đã giao hàng': 'Delivered',
    'Đã hoàn tiền': 'Refund issued',
    'Hỏi đáp sản phẩm': 'Product Q&A',
    'Đang tải hỏi đáp...': 'Loading Q&A...',
    'Chưa có câu hỏi nào được duyệt cho sản phẩm này.':
      'No approved questions for this product yet.',
    'Chưa tải được hỏi đáp lúc này.': 'Q&A could not be loaded right now.',
    'Đặt câu hỏi': 'Ask a question',
    'Tên hiển thị': 'Display name',
    'Câu hỏi của bạn': 'Your question',
    'Gửi câu hỏi': 'Send question',
    'Câu hỏi sẽ hiện sau khi shop trả lời và duyệt.':
      'Your question will appear after the shop answers and approves it.',
    'Shop trả lời': 'Shop answer',
    'Combo mua kèm': 'Bundle deal',
    'Giảm combo': 'Bundle discount',
    'Mua kèm để được giảm combo': 'Add the matching item for a bundle discount',
    'Giảm combo tự áp khi giỏ đủ cặp, tính sau giá flash và trước mã giảm giá.':
      'The bundle discount applies automatically once your cart has a complete set, after flash-sale prices and before discount codes.',
    'Tạm tính (đã gồm giá flash sale nếu có)':
      'Subtotal (flash-sale prices included where applicable)',
    'Giảm giá coupon': 'Coupon discount',
    'Giới thiệu bạn': 'Refer a friend',
    'Mã giới thiệu của bạn': 'Your referral code',
    'Sao chép liên kết giới thiệu': 'Copy referral link',
    'Đã sao chép liên kết giới thiệu': 'Referral link copied',
    'Mã giới thiệu (nếu có)': 'Referral code (if any)',
    'Chúng tôi dùng cookie': 'We use cookies',
    'KENDOMART chỉ tải analytics khi bạn đồng ý. Từ chối thì không có cookie analytics nào được đặt.':
      'KENDOMART only loads analytics with your consent. If you decline, no analytics cookies are set.',
    'Đồng ý': 'Accept',
    'Từ chối': 'Decline',
    'Cài đặt cookie': 'Cookie settings',
    'Hỏi đáp': 'Q&A',
    'Combo': 'Bundles',
  };
  var I18N_VI = {};
  Object.keys(I18N_EN).forEach(function (k) { I18N_VI[I18N_EN[k]] = k; });
  /* Mẫu câu giao diện có số/giá trị chèn giữa: [VI->EN, EN->VI]. */
  var I18N_PATTERNS = [
    [/^Còn (\d+) sản phẩm$/, '$1 in stock', /^(\d+) in stock$/, 'Còn $1 sản phẩm'],
    [/^Còn (\d+)$/, '$1 left', /^(\d+) left$/, 'Còn $1'],
    [/^Miễn phí giao hàng cho đơn từ (.+)$/, 'Free shipping on orders from $1',
     /^Free shipping on orders from (.+)$/, 'Miễn phí giao hàng cho đơn từ $1'],
    [/^(\d+) sản phẩm$/, '$1 products', /^(\d+) products$/, '$1 sản phẩm'],
    [/^Từ (.+₫)$/, 'From $1', /^From (.+₫)$/, 'Từ $1'],
    [/^Số lượng: (\d+)$/, 'Quantity: $1', /^Quantity: (\d+)$/, 'Số lượng: $1'],
    [/^(.+₫) \/ sản phẩm$/, '$1 / item', /^(.+₫) \/ item$/, '$1 / sản phẩm'],
    [/^(.+) \(hết\)$/, '$1 (out)', /^(.+) \(out\)$/, '$1 (hết)'],
    [/^Thêm vào yêu thích: (.+)$/, 'Add to wishlist: $1',
     /^Add to wishlist: (.+)$/, 'Thêm vào yêu thích: $1'],
    [/^Bỏ khỏi yêu thích: (.+)$/, 'Remove from wishlist: $1',
     /^Remove from wishlist: (.+)$/, 'Bỏ khỏi yêu thích: $1'],
    [/^Giảm số lượng (.+)$/, 'Decrease quantity of $1',
     /^Decrease quantity of (.+)$/, 'Giảm số lượng $1'],
    [/^Tăng số lượng (.+)$/, 'Increase quantity of $1',
     /^Increase quantity of (.+)$/, 'Tăng số lượng $1'],
    [/^Xem ảnh bìa (\d+)$/, 'View cover image $1',
     /^View cover image (\d+)$/, 'Xem ảnh bìa $1'],
    [/^giảm ([\d.,]+%|[\d.,]+₫)$/, '$1 off',
     /^([\d.,]+%|[\d.,]+₫) off$/, 'giảm $1'],
    [/^\(tối đa ([\d.,]+₫)\/bộ\)$/, '(up to $1/set)',
     /^\(up to ([\d.,]+₫)\/set\)$/, '(tối đa $1/bộ)'],
    [/^Đổi (\d+) điểm$/, 'Redeem $1 points',
     /^Redeem (\d+) points$/, 'Đổi $1 điểm'],
    [/^Thẻ quà tặng (•+.*)$/, 'Gift card $1',
     /^Gift card (•+.*)$/, 'Thẻ quà tặng $1'],
  ];
  function translateText(text, toEn) {
    var trimmed = text.trim();
    if (!trimmed) return text;
    var dict = toEn ? I18N_EN : I18N_VI;
    var out = null;
    if (Object.prototype.hasOwnProperty.call(dict, trimmed)) {
      out = dict[trimmed];
    } else {
      for (var i = 0; i < I18N_PATTERNS.length; i++) {
        var p = I18N_PATTERNS[i];
        var re = toEn ? p[0] : p[2];
        if (re.test(trimmed)) { out = trimmed.replace(re, toEn ? p[1] : p[3]); break; }
      }
    }
    if (out === null || out === trimmed) return text;
    var lead = text.match(/^\s*/)[0];
    var trail = text.match(/\s*$/)[0];
    return lead + out + trail;
  }
  function i18nSkipped(node) {
    var n = node.nodeType === 1 ? node : node.parentElement;
    if (!n || !n.closest) return true;
    if (n.closest('[data-no-i18n],[data-cat-id],script,style,.lang-toggle,' +
        '.card h3,.card .badge,.card .cat,.card img,.product-photo img,' +
        '.suggest-item img,.product-info h1,' +
        '.suggest-name,.cart-line b,select#coProvince,' +
        'select#pfProvince,select#addrProvince')) return true;
    /* Nav danh mục + bộ lọc danh mục: tên danh mục là dữ liệu,
       chỉ dịch hai mục giao diện cố định. */
    if (n.closest('#filterCats')) {
      var t = (node.textContent || '').trim();
      return ['Tất cả', 'All', 'Chọn size', 'Size guide']
        .indexOf(t) < 0;
    }
    return false;
  }
  /* Đổi tên danh mục seed tại chỗ theo ngôn ngữ hiện tại cho mọi
     phần tử mang data-cat-id (nav/footer/sidebar/tile/breadcrumb/
     thẻ sản phẩm, gồm markup SSR). Tên gốc lấy từ data-cat-name
     nên đổi qua lại VI<->EN không mất tên DB; danh mục ngoài map
     hoặc đã bị admin đổi tên thì giữ nguyên. title đi kèm (nav,
     bộ lọc) đổi theo qua data-cat-title-id trên phần tử cha. */
  /* Đường tĩnh catalog.html?cat=<danh mục> trước khi bootstrap có
     dữ liệu (và vĩnh viễn nếu bootstrap lỗi): H1 tĩnh chỉ là
     placeholder "Tất cả sản phẩm"/"All products", crumb tĩnh
     "Catalog", title tĩnh "Catalog sản phẩm" — khẳng định sai
     danh mục đang xem. Ngay khi app.js chạy (initI18n ->
     applyI18n -> applyCatI18n, trước cả fetch bootstrap) suy
     nhãn đúng từ chính cat param: id seed trong CAT_NAME_EN có
     sẵn tên VI+EN nên đặt đúng H1/crumb/title hai ngôn ngữ;
     param còn lại (danh mục admin tự tạo/đổi tên, slug, hoặc
     không tồn tại) client chưa biết tên thật trước dữ liệu và
     không phân biệt được các trường hợp đó, nên dùng nhãn
     trung tính "Catalog" thay vì khẳng định sai "Tất cả sản
     phẩm" hay "không tồn tại" — initCatalog đặt nhãn chính
     thức khi bootstrap xong. Chỉ chạm đúng placeholder tĩnh
     (data-heading "tất cả", chưa data-cat-id) hoặc nhãn do
     chính hàm này đặt (data-heading-pre-data, để đổi ngôn ngữ
     tại chỗ trong trạng thái chưa-data/bootstrap-lỗi vẫn đúng);
     markup SSR (heading danh mục/không tồn tại, data-cat-*) và
     trạng thái sau bootstrap (state.data) không bị ghi đè. */
  function applyStaticCatalogHeading(root) {
    if (state.data || !root.querySelector) return;
    var h1 = root.querySelector('#catalogTitle');
    if (!h1) return;
    var catParam = null;
    try {
      catParam = new URLSearchParams(location.search).get('cat');
    } catch (e) { catParam = null; }
    if (!catParam || catParam === 'all') return;
    var placeholder =
      h1.getAttribute('data-heading-vi') === 'Tất cả sản phẩm' &&
      h1.getAttribute('data-heading-en') === 'All products' &&
      !h1.getAttribute('data-cat-id');
    if (!placeholder && !h1.getAttribute('data-heading-pre-data')) return;
    /* catParam là input URL: tra CAT_NAME_EN bằng hasOwnProperty
       để ?cat=constructor/__proto__/toString không lấy được
       thuộc tính kế thừa của Object.prototype. */
    var seed = Object.prototype.hasOwnProperty.call(CAT_NAME_EN, catParam)
      ? CAT_NAME_EN[catParam] : null;
    var headingVi = seed ? seed[0] : 'Catalog';
    var headingEn = seed ? seed[1] : 'Catalog';
    h1.setAttribute('data-heading-vi', headingVi);
    h1.setAttribute('data-heading-en', headingEn);
    h1.setAttribute('data-heading-pre-data', '1');
    var crumb = root.querySelector('#catalogCrumb');
    if (seed) {
      /* Gắn data-cat-id/data-cat-name như SSR/initCatalog để
         vòng [data-cat-id] dưới đây và các lần đổi ngôn ngữ sau
         đổi H1 + crumb VI<->EN tại chỗ, i18nSkipped không dịch
         qua từ điển, syncCatalogTitle lấy title theo H1. */
      h1.setAttribute('data-no-i18n', '');
      h1.setAttribute('data-cat-id', catParam);
      h1.setAttribute('data-cat-name', seed[0]);
      if (crumb) {
        crumb.setAttribute('data-no-i18n', '');
        crumb.setAttribute('data-cat-id', catParam);
        crumb.setAttribute('data-cat-name', seed[0]);
      }
    } else if (crumb) {
      crumb.removeAttribute('data-no-i18n');
      crumb.removeAttribute('data-cat-id');
      crumb.removeAttribute('data-cat-name');
      if (crumb.textContent !== 'Catalog') crumb.textContent = 'Catalog';
    }
    var nextHeading = lang === 'en' ? headingEn : headingVi;
    if (h1.textContent !== nextHeading) h1.textContent = nextHeading;
  }
  function applyCatI18n(root) {
    if (!root || !root.querySelectorAll) return;
    applyStaticCatalogHeading(root);
    Array.prototype.forEach.call(
      root.querySelectorAll('[data-cat-id]'), function (node) {
        var name = node.getAttribute('data-cat-name') || '';
        var m = CAT_NAME_EN[node.getAttribute('data-cat-id')];
        var next = lang === 'en' && m && m[0] === name ? m[1] : name;
        if (node.textContent !== next) node.textContent = next;
      });
    Array.prototype.forEach.call(
      root.querySelectorAll('[data-cat-title-id]'), function (node) {
        var name = node.getAttribute('data-cat-title-name') || '';
        var m = CAT_NAME_EN[node.getAttribute('data-cat-title-id')];
        var next = lang === 'en' && m && m[0] === name ? m[1] : name;
        if (node.getAttribute('title') !== next) {
          node.setAttribute('title', next);
        }
      });
    /* H1 catalog mang sẵn nhãn hai ngôn ngữ (SSR functions/
       catalog.js, catalog.html tĩnh, initCatalog cập nhật khi
       đổi danh mục): đặt đúng nhãn theo ngôn ngữ hiện tại ngay
       tại đây, không phụ thuộc từ điển/observer. Nhãn EN danh
       mục seed từ CAT_NAME_EN, danh mục admin giữ tên gốc. */
    var h1 = root.querySelector ? root.querySelector('#catalogTitle') : null;
    if (h1 && h1.getAttribute('data-heading-en')) {
      var nextHeading = lang === 'en'
        ? h1.getAttribute('data-heading-en')
        : (h1.getAttribute('data-heading-vi') || h1.textContent);
      if (h1.textContent !== nextHeading) h1.textContent = nextHeading;
    }
    syncCatalogTitle(root);
  }
  /* Tab title trang catalog luôn theo H1 đang hiện (all / từng
     danh mục / danh mục không tồn tại, cả hai ngôn ngữ). Trả
     false khi không phải trang catalog hoặc H1 chưa phải nhãn
     chính thức: catalog.html tĩnh với ?cat=<danh mục> trước khi
     dữ liệu tải xong vốn chỉ có H1 placeholder "Tất cả sản
     phẩm" — applyStaticCatalogHeading đã thay placeholder đó
     bằng nhãn seed đúng hoặc nhãn trung tính "Catalog" (đánh
     dấu data-heading-pre-data) ngay khi app.js chạy, nên title
     theo H1 đó cả trước bootstrap lẫn khi bootstrap lỗi;
     placeholder chưa qua bước sửa (markup lạ) mới để
     translateText(document.title) dịch qua từ điển. */
  function syncCatalogTitle(root) {
    var h1 = root && root.querySelector
      ? root.querySelector('#catalogTitle') : null;
    if (!h1) return false;
    var heading = (h1.textContent || '').trim();
    if (!heading) return false;
    var known = h1.getAttribute('data-cat-id') ||
      h1.getAttribute('data-heading-en') ||
      ['Tất cả sản phẩm', 'All products',
       'Danh mục không tồn tại', 'Category not found']
        .indexOf(heading) >= 0;
    if (!known) return false;
    if (!state.data && !h1.getAttribute('data-cat-id') &&
        !h1.getAttribute('data-heading-pre-data')) {
      var catParam = null;
      try {
        catParam = new URLSearchParams(location.search).get('cat');
      } catch (e) { catParam = null; }
      if (catParam && catParam !== 'all') return false;
    }
    var catTitle = heading + ' — KENDOMART';
    if (document.title !== catTitle) document.title = catTitle;
    return true;
  }
  var i18nApplying = false;
  function applyI18n(root) {
    if (!root || i18nApplying) return;
    var toEn = lang === 'en';
    i18nApplying = true;
    try {
      applyCatI18n(root);
      var walker = document.createTreeWalker(root,
        NodeFilter.SHOW_TEXT, null);
      var nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach(function (node) {
        if (i18nSkipped(node)) return;
        /* Nhãn giỏ rút gọn trên điện thoại: Giỏ <-> Cart, tách khỏi
           từ điển chung để chiều ngược không thành nhãn dài. */
        if (node.parentElement && node.parentElement.closest &&
            node.parentElement.closest('.cart-label-short')) {
          var shortNext = toEn ? 'Cart' : 'Giỏ';
          if (node.nodeValue.trim() !== shortNext) {
            node.nodeValue = node.nodeValue.replace(/\S+/, shortNext);
          }
          return;
        }
        var next = translateText(node.nodeValue, toEn);
        if (next !== node.nodeValue) node.nodeValue = next;
      });
      var els = root.querySelectorAll ?
        root.querySelectorAll('[placeholder],[aria-label],[title],[alt]') : [];
      Array.prototype.forEach.call(els, function (node) {
        if (i18nSkipped(node)) return;
        ['placeholder', 'aria-label', 'title', 'alt'].forEach(function (attr) {
          var v = node.getAttribute(attr);
          if (!v) return;
          var next = translateText(v, toEn);
          if (next !== v) node.setAttribute(attr, next);
        });
      });
      /* Catalog: tab title theo H1 sau khi đã dịch xong (kể cả
         markup cũ không có data-heading-*); trang khác dịch
         title qua từ điển như cũ. */
      if (!syncCatalogTitle(root) && document.title) {
        document.title = translateText(document.title, toEn);
      }
    } finally { i18nApplying = false; }
  }
  function renderLangToggle() {
    /* Điện thoại <=640: lang là ô đầu hàng nav danh mục (thanh
       trên cùng đã bỏ, hàng logo+actions không còn chỗ); rộng
       hơn: đầu head-actions như cũ. Ô cố định 44px cả hai ngôn
       ngữ nên vị trí không nhảy khi đổi VI/EN. */
    var narrow = window.matchMedia &&
      window.matchMedia('(max-width: 640px)').matches;
    var container = narrow
      ? document.querySelector('header.site .head')
      : document.querySelector('.head-actions');
    if (!container) return;
    var btn = document.querySelector('.lang-toggle');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn lang-toggle';
      btn.addEventListener('click', function () {
        window.setLang(lang === 'en' ? 'vi' : 'en');
      });
    }
    if (btn.parentNode !== container) {
      container.insertBefore(btn, container.firstChild);
    }
    /* Chỉ MỘT ký hiệu: ngôn ngữ hiện tại; bấm đổi qua lại. */
    btn.textContent = lang === 'en' ? 'EN' : 'VI';
    btn.setAttribute('aria-label',
      'Chuyển ngôn ngữ / Switch language (VI/EN)');
    btn.setAttribute('aria-pressed', lang === 'en');
    btn.title = lang === 'en' ? 'Tiếng Việt' : 'English';
  }
  window.setLang = function (next) {
    lang = next === 'en' ? 'en' : 'vi';
    try { localStorage.setItem(LANG_KEY, lang); } catch (e) {}
    document.documentElement.lang = lang;
    renderLangToggle();
    applyI18n(document.body);
  };
  window.getLang = function () { return lang; };
  /* Dịch chuỗi ghép động mà observer không tách được text node
     (trạng thái đơn, vai trò...). Chỉ chuỗi giao diện trong từ
     điển; dữ liệu sản phẩm không đi qua đây. */
  function tr(vi) {
    return lang === 'en' && Object.prototype.hasOwnProperty.call(I18N_EN, vi) ? I18N_EN[vi] : vi;
  }
  var i18nInitialized = false;
  function initI18n() {
    document.documentElement.lang = lang;
    renderLangToggle();
    applyI18n(document.body);
    if (i18nInitialized) return;
    i18nInitialized = true;
    window.addEventListener('resize', renderLangToggle);
    if ('MutationObserver' in window) {
      var pending = false;
      var observer = new MutationObserver(function () {
        if (i18nApplying || pending || lang !== 'en') return;
        pending = true;
        setTimeout(function () {
          pending = false;
          applyI18n(document.body);
        }, 30);
      });
      observer.observe(document.body,
        { childList: true, subtree: true, characterData: true });
    }
  }
  /* PWA: đăng ký service worker CHỈ ở production (https, không
     phải localhost/127.0.0.1, không phải bản xem trước github.io).
     SW không cache API/checkout/account (xem sw.js). */
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    var host = location.hostname;
    var production = location.protocol === 'https:' && !state.demo &&
      host !== 'localhost' && host !== '127.0.0.1' &&
      !/\.github\.io$/.test(host);
    if (!production) return;
    var doRegister = function () {
      navigator.serviceWorker.register('/sw.js', { scope: '/' })
        .catch(function () { /* PWA là tăng cường, lỗi không chặn shop */ });
    };
    /* Script có thể chạy sau sự kiện load (cache/điều hướng SPA
       nội bộ): khi đó đăng ký ngay, không chờ load đã qua. */
    if (document.readyState === 'complete') doRegister();
    else window.addEventListener('load', doRegister);
  }

  /* ---------- Đồng ý cookie / analytics (giai đoạn 9) -----
     Banner tự hiện khi chưa có lựa chọn VÀ bootstrap có GA
     measurement ID thật; chưa cấu hình GA thì không có
     analytics nào để đồng ý nên banner không phủ đáy trang
     (nút Cài đặt cookie ở footer vẫn mở banner chủ động).
     Lựa chọn lưu localStorage menkoteConsent (granted/denied),
     đổi lại bất cứ lúc nào qua nút đó. Analytics CHỈ tải khi
     đồng ý VÀ có GA ID thật (env/settings phía server): không
     ID thì không tải script nào dù đồng ý. Loader
     là assets/analytics.js cùng origin (CSP script-src 'self'
     giữ nguyên, không script bên thứ ba, không unsafe-inline);
     từ chối/rút đồng ý thì không đặt cookie analytics, xóa cid
     và cookie _ga/_gid nếu có. */
  var CONSENT_KEY = 'menkoteConsent';
  var analyticsLoaded = false;
  function consentChoice() {
    try {
      var v = localStorage.getItem(CONSENT_KEY);
      return v === 'granted' || v === 'denied' ? v : '';
    } catch (e) { return ''; }
  }
  function gaId() {
    return state.data && state.data.analytics
      ? String(state.data.analytics.gaMeasurementId || '') : '';
  }
  function analyticsConfigured() {
    return /^G-[A-Z0-9]{4,20}$/i.test(gaId());
  }
  function maybeLoadAnalytics() {
    if (consentChoice() !== 'granted') return;
    var id = gaId();
    if (!analyticsConfigured()) return;
    if (analyticsLoaded) {
      if (window.MENKOTE_ANALYTICS) window.MENKOTE_ANALYTICS.init(id);
      return;
    }
    analyticsLoaded = true;
    var script = document.createElement('script');
    script.src = new URL('assets/analytics.js', location.href).href;
    script.async = true;
    script.addEventListener('load', function () {
      if (consentChoice() === 'granted' && window.MENKOTE_ANALYTICS) {
        window.MENKOTE_ANALYTICS.init(id);
      }
    });
    document.head.appendChild(script);
  }
  function clearAnalyticsCookies() {
    try { localStorage.removeItem('menkoteGaCid'); } catch (e) {}
    if (window.MENKOTE_ANALYTICS) window.MENKOTE_ANALYTICS.disable();
    ['_ga', '_gid', '_gat'].forEach(function (name) {
      document.cookie = name + '=; Max-Age=0; path=/';
      document.cookie = name + '=; Max-Age=0; path=/; domain=' +
        location.hostname;
      document.cookie = name + '=; Max-Age=0; path=/; domain=.' +
        location.hostname;
    });
  }
  var consentForced = false;
  function renderConsentBanner(force) {
    /* Banner khách tự mở qua Cài đặt cookie trước khi bootstrap
       xong không bị lần render sau bootstrap gỡ mất. */
    if (force) consentForced = true;
    else if (consentForced) return;
    var old = el('consentBanner');
    if (old) old.remove();
    if (consentChoice()) return;
    /* Chưa cấu hình GA: không tự hiện banner. force=true chỉ
       khi khách bấm Cài đặt cookie ở footer. Trước bootstrap
       state.data còn null nên lần gọi ở initConsent cũng
       không hiện; sau bootstrap gọi lại mới quyết theo GA ID. */
    if (!force && !analyticsConfigured()) return;
    var banner = document.createElement('div');
    banner.id = 'consentBanner';
    banner.className = 'consent-banner';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-label', 'Chúng tôi dùng cookie');
    banner.innerHTML = '<div><b>Chúng tôi dùng cookie</b><p>' +
      'KENDOMART chỉ tải analytics khi bạn đồng ý. Từ chối thì không có cookie analytics nào được đặt.</p></div>' +
      '<div class="consent-actions">' +
      '<button type="button" class="btn" data-action="consentDecline">Từ chối</button>' +
      '<button type="button" class="btn primary" data-action="consentAccept">Đồng ý</button></div>';
    document.body.appendChild(banner);
    applyI18n(banner);
  }
  window.setConsent = function (choice) {
    consentForced = false;
    try {
      localStorage.setItem(CONSENT_KEY,
        choice === 'granted' ? 'granted' : 'denied');
    } catch (e) {}
    var banner = el('consentBanner');
    if (banner) banner.remove();
    if (choice === 'granted') maybeLoadAnalytics();
    else clearAnalyticsCookies();
  };
  window.openCookieSettings = function () {
    /* Mở cài đặt = rút lựa chọn cũ ngay: tắt analytics, xóa cid
       và cookie _ga/_gid/_gat lập tức, không chờ khách bấm Từ
       chối mới tắt — trong lúc banner đang mở analytics không
       được còn bật/gửi hit. Đồng ý lại mới bật lại (cid mới). */
    try { localStorage.removeItem(CONSENT_KEY); } catch (e) {}
    clearAnalyticsCookies();
    renderConsentBanner(true);
    var banner = el('consentBanner');
    if (banner) {
      var btn = banner.querySelector('[data-action="consentAccept"]');
      if (btn) btn.focus();
    }
  };
  function initConsent() {
    renderConsentBanner();
    var base = document.querySelector('footer.site .base');
    if (base && !base.querySelector('[data-action="cookieSettings"]')) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cookie-settings-btn';
      btn.setAttribute('data-action', 'cookieSettings');
      btn.textContent = 'Cài đặt cookie';
      base.appendChild(btn);
    }
  }

  /* ---------- Toast ---------- */
  var toast = document.createElement('div');
  toast.className = 'toast';
  toast.setAttribute('role', 'status');
  document.body.appendChild(toast);
  var toastTimer = null;
  window.shopToast = function (msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove('show'); }, 2600);
  };

  /* ---------- Truy cập được: bẫy focus modal/drawer ----------
     Khi modal/ngăn lọc mở: Tab/Shift+Tab vòng trong hộp, Esc đóng,
     đóng xong trả focus về phần tử đã mở. Dùng chung cho modal
     quản trị và drawer bộ lọc catalog (giai đoạn 6). */
  var focusTrapState = null;
  function focusableIn(container) {
    return Array.prototype.slice.call(container.querySelectorAll(
      'a[href],button:not([disabled]),input:not([disabled]),' +
      'select:not([disabled]),textarea:not([disabled]),' +
      '[tabindex]:not([tabindex="-1"])')).filter(function (n) {
        return n.getClientRects().length > 0 ||
          n === document.activeElement;
      });
  }
  function trapFocus(container, onClose) {
    releaseFocusTrap(false);
    var previouslyFocused = document.activeElement;
    function onKeydown(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      var items = focusableIn(container);
      if (!items.length) { e.preventDefault(); return; }
      var first = items[0], last = items[items.length - 1];
      /* activeElement không nằm trong danh sách focusable — gồm
         chính container (tabindex=-1, container.contains(container)
         là true nên kiểm contains cũ lọt), phần tử không focusable
         trong hộp, hay phần tử ngoài hộp — thì kéo về first/last
         và chặn Tab thoát ra nền. */
      var at = items.indexOf(document.activeElement);
      if (at < 0) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && at === 0) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && at === items.length - 1) {
        e.preventDefault(); first.focus();
      }
    }
    document.addEventListener('keydown', onKeydown, true);
    focusTrapState = { container: container, onKeydown: onKeydown,
      previouslyFocused: previouslyFocused };
    var items = focusableIn(container);
    (items[0] || container).focus();
  }
  function releaseFocusTrap(restoreFocus) {
    if (!focusTrapState) return;
    document.removeEventListener('keydown', focusTrapState.onKeydown, true);
    var prev = focusTrapState.previouslyFocused;
    focusTrapState = null;
    if (restoreFocus !== false && prev && prev.focus &&
        document.contains(prev)) prev.focus();
  }

  /* ---------- API (giữ nguyên hợp đồng cũ) ---------- */
  var API_BASE = localStorage.getItem('kendoApiBase') || window.KENDO_API_BASE || '';
  function api(method, path, data, extraHeaders) {
    return fetch(API_BASE + '/api/' + path, {
      method: method,
      headers: Object.assign({ 'Content-Type': 'application/json',
          'X-Cart-Session': cartSessionId },
        state.sessionToken ? { 'Authorization': 'Bearer ' + state.sessionToken } : {},
        extraHeaders || {}),
      body: data === undefined ? undefined : JSON.stringify(data)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || ('Lỗi ' + r.status));
        return j;
      });
    });
  }
  function call(fn) {
    var args = Array.prototype.slice.call(arguments, 1);
    if (state.demo) return demoCall(fn, args);
    switch (fn) {
      case 'getBootstrap': return api('GET', 'bootstrap');
      case 'me': return api('GET', 'me');
      case 'logout': return api('POST', 'auth/logout', {});
      case 'updateProfile': return api('POST', 'profile', args[1]);
      case 'createOrder': return api('POST', 'orders', args[1],
          { 'Idempotency-Key': idempotencyKey() });
      case 'previewOrder': return api('POST', 'orders/preview', args[1]);
      case 'lookupOrder': return api('GET', 'orders/lookup?code=' + encodeURIComponent(args[0]) + '&phone=' + encodeURIComponent(args[1]));
      case 'myOrders': return api('GET', 'my/orders');
      case 'adminDashboard': return api('GET', 'admin/dashboard');
      case 'adminListOrders': return api('GET', 'admin/orders');
      case 'adminUpdateOrder': return api('PATCH', 'admin/orders/' + encodeURIComponent(args[1]), args[2]);
      case 'adminRefundOrderExtras': return api('POST', 'admin/orders/' + encodeURIComponent(args[1]) + '/refund-extras', {});
      case 'adminSaveProduct': return api('POST', 'admin/products', args[1]);
      case 'adminSaveCategory': return api('POST', 'admin/categories', args[1]);
      case 'adminListUsers': return api('GET', 'admin/users');
      case 'adminSetUserRole': return api('PATCH', 'admin/users/' + encodeURIComponent(args[1]), { role: args[2], status: args[3] });
      case 'adminSaveSetting': return api('POST', 'admin/settings', { key: args[1], value: args[2] });
      case 'getCart': return api('GET', 'cart');
      case 'putCart': return api('PUT', 'cart', { items: args[0] });
      case 'listAddresses': return api('GET', 'addresses');
      case 'createAddress': return api('POST', 'addresses', args[0]);
      case 'updateAddress': return api('PUT', 'addresses/' + encodeURIComponent(args[0]), args[1]);
      case 'deleteAddress': return api('DELETE', 'addresses/' + encodeURIComponent(args[0]));
      case 'defaultAddress': return api('POST', 'addresses/' + encodeURIComponent(args[0]) + '/default', {});
      case 'suggest': return api('GET', 'suggest?q=' + encodeURIComponent(args[0]) + '&limit=8');
      case 'productReviews': return api('GET', 'products/' + encodeURIComponent(args[0]) + '/reviews?limit=20');
      case 'createReview': return api('POST', 'reviews', args[0]);
      case 'adminListReviews': return api('GET', 'admin/reviews?status=' + encodeURIComponent(args[0] || 'pending'));
      case 'adminModerateReview': return api('PATCH', 'admin/reviews/' + encodeURIComponent(args[0]), { status: args[1] });
      case 'adminBackup': return api('GET', 'admin/backup');
      case 'getWishlist': return api('GET', 'wishlist');
      case 'addWishlist': return api('POST', 'wishlist', { productId: args[0] });
      case 'removeWishlist': return api('DELETE',
        'wishlist?productId=' + encodeURIComponent(args[0]));
      case 'adminReports': return api('GET',
        'admin/reports?days=' + encodeURIComponent(args[0] || 30));
      case 'verifyEmail': return api('POST', 'auth/verify-email',
        { token: args[0] });
      case 'resendVerification': return api('POST',
        'auth/resend-verification', { email: args[0] });
      case 'stockAlert': return api('POST', 'stock-alerts', args[0]);
      case 'myLoyalty': return api('GET', 'loyalty');
      case 'adminListGiftCards': return api('GET', 'admin/gift-cards');
      case 'adminIssueGiftCard': return api('POST', 'admin/gift-cards', args[1]);
      case 'adminDisableGiftCard': return api('POST',
        'admin/gift-cards/' + encodeURIComponent(args[1]) + '/disable', {});
      case 'adminListFlashSales': return api('GET', 'admin/flash-sales');
      case 'adminSaveFlashSale': return api('POST', 'admin/flash-sales', args[1]);
      case 'adminDeleteFlashSale': return api('DELETE',
        'admin/flash-sales/' + encodeURIComponent(args[1]));
      case 'productQuestions': return api('GET',
        'products/' + encodeURIComponent(args[0]) + '/questions?limit=20');
      case 'createQuestion': return api('POST', 'questions', args[0]);
      case 'adminListQuestions': return api('GET',
        'admin/questions?status=' + encodeURIComponent(args[0] || 'pending'));
      case 'adminModerateQuestion': return api('PATCH',
        'admin/questions/' + encodeURIComponent(args[0]), args[1]);
      case 'adminListBundleRules': return api('GET', 'admin/bundle-rules');
      case 'adminSaveBundleRule': return api('POST', 'admin/bundle-rules', args[1]);
      case 'adminDeleteBundleRule': return api('DELETE',
        'admin/bundle-rules/' + encodeURIComponent(args[1]));
      case 'myReferral': return api('GET', 'my/referral');
      case 'adminListReferrals': return api('GET', 'admin/referrals');
      default: return Promise.reject(new Error('Chưa nối API: ' + fn));
    }
  }

  /* ---------- Phiên đăng nhập ---------- */
  function saveSession(token, user, permissions) {
    state.sessionToken = token; state.user = user; state.permissions = permissions || [];
    sessionStorage.setItem('kendoSession', token);
    if (state.demo) sessionStorage.setItem('menkoteDemoUser',
      JSON.stringify({ user: user, permissions: state.permissions }));
  }
  function clearSession() {
    state.sessionToken = ''; state.user = null; state.permissions = [];
    sessionStorage.removeItem('kendoSession');
    sessionStorage.removeItem('menkoteDemoUser');
  }
  function loadSession() {
    if (!state.sessionToken) return Promise.resolve();
    if (state.demo) {
      try {
        var saved = JSON.parse(sessionStorage.getItem('menkoteDemoUser') || 'null');
        if (saved) { state.user = saved.user; state.permissions = saved.permissions || []; }
      } catch (e) { /* phiên xem trước hỏng thì coi như chưa đăng nhập */ }
      return Promise.resolve();
    }
    return call('me', state.sessionToken).then(function (r) {
      state.user = r.user; state.permissions = r.permissions;
    }).catch(function () { clearSession(); });
  }
  window.doLogout = function () {
    var done = function () { clearSession(); location.href = 'index.html'; };
    if (state.demo) return done();
    call('logout', state.sessionToken).then(done, done);
  };

  /* ---------- Header / footer dùng chung ---------- */
  function renderChrome() {
    var q = el('q');
    if (q && page === 'products') q.value = state.catalog.q;
    var searchForm = document.querySelector('form.search');
    if (searchForm) searchForm.setAttribute('action', productsLink('all'));
    initSearchSuggest();
    var bottomCatalog = document.querySelector('.bottom-nav a[data-nav="catalog"]');
    if (bottomCatalog) bottomCatalog.setAttribute('href', catalogLink());
    renderAuth();
    renderCartCount();
    markBottomNav();
    renderLangToggle();
    applyI18n(document.body);
  }
  /* Gợi ý tìm kiếm ở ô header: debounce 200ms, tối thiểu 2 ký tự,
     phím lên/xuống chọn, Enter mở sản phẩm đang chọn (không chọn
     thì submit tìm kiếm catalog như cũ), Esc/click ngoài đóng.
     Mọi dữ liệu gợi ý qua esc()/safeImageUrl() trước khi render. */
  function initSearchSuggest() {
    var input = el('q');
    var form = document.querySelector('form.search');
    if (!input || !form || input.dataset.suggestBound) return;
    input.dataset.suggestBound = '1';
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', 'suggestBox');
    var box = document.createElement('div');
    box.id = 'suggestBox';
    box.className = 'suggest-box hidden';
    box.setAttribute('role', 'listbox');
    form.appendChild(box);
    var items = [], active = -1, timer = null, seq = 0;
    function close(opts) {
      /* Chỉ đóng chủ động (Esc/click ngoài/xóa chữ <2) mới hủy
         debounce + tăng seq để vô hiệu hóa response đang bay.
         Đóng từ render rỗng/catch của response cũ không được hủy
         timer truy vấn mới đang chờ debounce (E2/E3): timer đó
         khi gửi sẽ tự ++seq, response cũ không ghi đè được nữa. */
      if (opts && opts.cancelPending) {
        seq++;
        clearTimeout(timer);
      }
      box.classList.add('hidden');
      input.setAttribute('aria-expanded', 'false');
      active = -1;
    }
    function open() {
      if (!items.length) { close(); return; }
      box.classList.remove('hidden');
      input.setAttribute('aria-expanded', 'true');
    }
    function itemUrl(it) {
      if (staticMode) return 'product.html?id=' + encodeURIComponent(it.id);
      return it.slug ? '/product?slug=' + encodeURIComponent(it.slug)
        : '/product?id=' + encodeURIComponent(it.id);
    }
    function render() {
      box.innerHTML = items.map(function (it, i) {
        var img = safeImageUrl(it.imageUrl);
        return '<a class="suggest-item' + (i === active ? ' on' : '') +
          '" role="option" aria-selected="' + (i === active) + '" href="' +
          esc(itemUrl(it)) + '">' +
          (img ? '<img src="' + esc(img) + '" alt="" loading="lazy" decoding="async">'
               : '<span class="suggest-noimg"></span>') +
          '<span class="suggest-name">' + esc(it.name) +
          (it.brand ? '<small>' + esc(it.brand) + '</small>' : '') + '</span>' +
          '<span class="suggest-price">' + fmt(it.price) + '</span></a>';
      }).join('');
      open();
    }
    input.addEventListener('input', function () {
      var q = input.value.trim();
      clearTimeout(timer);
      /* Xóa chữ: seq++ vô hiệu hóa response đang bay, close hủy debounce. */
      if (q.length < 2) { seq++; items = []; close({ cancelPending: true }); return; }
      timer = setTimeout(function () {
        var mySeq = ++seq;
        call('suggest', q).then(function (r) {
          if (mySeq !== seq) return; /* bỏ response cũ đến muộn */
          items = (r && r.items) || [];
          active = -1;
          render();
        }).catch(function () {
          if (mySeq === seq) { items = []; close(); }
        });
      }, 200);
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { close({ cancelPending: true }); return; }
      if (!items.length || box.classList.contains('hidden')) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        active = e.key === 'ArrowDown'
          ? Math.min(items.length - 1, active + 1)
          : Math.max(-1, active - 1);
        render();
        var on = box.querySelector('.suggest-item.on');
        if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter' && active >= 0 && items[active]) {
        e.preventDefault();
        location.href = itemUrl(items[active]);
      }
    });
    input.addEventListener('focus', function () {
      if (items.length && input.value.trim().length >= 2) open();
    });
    document.addEventListener('click', function (e) {
      if (!form.contains(e.target)) close({ cancelPending: true });
    });
  }
  function renderAuth() {
    var area = el('authArea');
    if (!area) return;
    if (state.user) {
      area.innerHTML =
        '<a class="btn" href="account.html"><span class="auth-name">' +
        esc(state.user.name || state.user.email) + '</span>' +
        ' <span class="role auth-role">' + esc(state.user.role) + '</span></a>' +
        (can('order.read') ? '<a class="btn indigo hide-mobile" href="admin.html">Quản trị</a>' : '') +
        '<button class="btn hide-mobile hide-narrow" data-action="doLogout">Đăng xuất</button>';
    } else {
      area.innerHTML = '<a class="btn indigo" href="login.html">Đăng nhập</a>';
    }
  }
  function markBottomNav() {
    document.querySelectorAll('.bottom-nav a').forEach(function (a) {
      a.classList.toggle('on', a.getAttribute('data-nav') === page);
    });
  }

  /* ---------- Giỏ hàng ---------- */
  function cartCount() { return state.cart.reduce(function (s, l) { return s + l.qty; }, 0); }
  function renderCartCount() {
    document.querySelectorAll('.cart-count').forEach(function (n) { n.textContent = cartCount(); });
  }
  function saveCart(localOnly) {
    localStorage.setItem('kendoCart', JSON.stringify(state.cart));
    renderCartCount();
    if (!localOnly) syncCartToServer();
  }
  /* Đồng bộ giỏ lên server (guest theo X-Cart-Session, đã đăng nhập
     theo tài khoản). API lỗi thì giữ giỏ localStorage như cũ, không
     chặn thao tác mua hàng. Vân tay giỏ đã đồng bộ giúp phân biệt
     giỏ local là bản sao của server (server thắng khi tải trang)
     với thay đổi local chưa đẩy được lên (local thắng, đẩy lại). */
  function cartFingerprint() { return JSON.stringify(state.cart); }
  function markCartSynced() {
    localStorage.setItem('menkoteCartSynced', cartFingerprint());
  }
  function syncCartToServer() {
    if (state.demo) return;
    clearTimeout(state.cartSyncTimer);
    state.cartSyncTimer = setTimeout(function () {
      call('putCart', state.cart).then(function (serverCart) {
        adoptServerCart(serverCart, true);
      }).catch(function () { /* fallback localStorage */ });
    }, 250);
  }
  function adoptServerCart(serverCart, keepLocalOnEmpty) {
    if (!serverCart || !Array.isArray(serverCart.items)) return false;
    var items = serverCart.items.filter(function (i) { return i.available !== false; })
      .map(function (i) {
        return { id: i.id, variantId: i.variantId || '', sku: i.sku || '',
          size: i.size || '', qty: Math.min(99, i.qty, i.stock || i.qty) };
      }).filter(function (i) { return i.qty > 0; });
    if (!items.length && keepLocalOnEmpty && state.cart.length) return false;
    state.cart = items;
    saveCart(true);
    markCartSynced();
    if (page === 'cart') renderCartPage();
    if (page === 'checkout') renderCheckoutSummary();
    return true;
  }
  function loadServerCart() {
    if (state.demo) return Promise.resolve();
    return call('getCart').then(function (serverCart) {
      var localIsMirror =
        localStorage.getItem('menkoteCartSynced') === cartFingerprint();
      if (localIsMirror) { adoptServerCart(serverCart, false); return; }
      /* Thay đổi local chưa đồng bộ (kể cả giỏ cũ trước giai đoạn 3):
         đẩy lên server thay cho giỏ server của phiên/tài khoản này. */
      if (state.cart.length) syncCartToServer();
      else adoptServerCart(serverCart, false);
    }).catch(function () { /* fallback localStorage */ });
  }
  function idempotencyKey() {
    var fingerprint = JSON.stringify(state.cart) + '|' +
      (sessionStorage.getItem('menkoteCoupon') || '');
    var saved = null;
    try { saved = JSON.parse(sessionStorage.getItem('menkoteIdem') || 'null'); } catch (e) {}
    if (saved && saved.fingerprint === fingerprint && saved.key) return saved.key;
    var key = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
      : 'idem-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    sessionStorage.setItem('menkoteIdem', JSON.stringify({ fingerprint: fingerprint, key: key }));
    return key;
  }
  window.addToCart = function (id, size, qty, variantId) {
    var p = product(id);
    if (!p) return;
    var v = findVariant(p, variantId || '', size || '');
    if (!v || v.stock <= 0) { window.shopToast('Size này đã hết hàng'); return; }
    qty = Math.max(1, qty || 1);
    var line = state.cart.filter(function (l) {
      return l.id === id && (l.variantId || '') === (v.id || '') &&
        (l.size || '') === (v.size || '');
    })[0];
    if (line) line.qty = Math.min(99, v.stock, line.qty + qty);
    else state.cart.push({ id: id, variantId: v.id || '', sku: v.sku || '',
      size: v.size || '', qty: Math.min(99, v.stock, qty) });
    saveCart();
    window.shopToast('Đã thêm vào giỏ: ' + p.name + (v.size ? ' size ' + v.size : ''));
  };
  function cartTotals() {
    var subtotal = state.cart.reduce(function (s, l) {
      var v = lineVariant(l); return v ? s + variantPrice(v) * l.qty : s;
    }, 0);
    var bundle = computeBundle();
    var afterBundle = subtotal - bundle.discount;
    var ship = state.cart.length === 0 || afterBundle >= state.data.freeShipFrom
      ? 0 : Number(state.data.shippingFee || 0);
    return { subtotal: subtotal, bundleDiscount: bundle.discount,
      bundleApplied: bundle.applied,
      ship: ship, total: afterBundle + ship };
  }
  function cartLinesHtml(editable) {
    if (!state.cart.length) return '<p>Giỏ hàng trống. <a href="' + catalogLink() + '">Xem catalog</a></p>';
    return state.cart.map(function (l, i) {
      var p = product(l.id);
      if (!p) return '';
      var v = lineVariant(l);
      var unit = v ? variantPrice(v) : eff(p);
      return '<div class="cart-line"><div><b data-no-i18n><a href="' + productUrl(p) + '">' +
        esc(p.name) + '</a></b>' +
        (l.size ? '<div class="meta">Size ' + esc(l.size) + '</div>' : '') +
        ((v && v.sku) || l.sku ? '<div class="meta">SKU ' + esc((v && v.sku) || l.sku) + '</div>' : '') +
        '<div class="meta">' + fmt(unit) + ' / sản phẩm</div>' +
        (editable
          ? '<span class="qty"><button type="button" aria-label="Giảm số lượng ' + esc(p.name) + '" data-action="changeQty" data-arg="' + i + '" data-arg2="-1">−</button>' + l.qty +
            '<button type="button" aria-label="Tăng số lượng ' + esc(p.name) + '" data-action="changeQty" data-arg="' + i + '" data-arg2="1">+</button></span> ' +
            '<button class="btn small" data-action="removeLine" data-arg="' + i + '">Xóa</button>'
          : '<div class="meta">Số lượng: ' + l.qty + '</div>') +
        '</div><div>' + fmt(unit * l.qty) + '</div></div>';
    }).join('');
  }
  function totalsHtml() {
    var t = cartTotals();
    return '<div><span>Tạm tính</span><span>' + fmt(t.subtotal) + '</span></div>' +
      (t.bundleDiscount ? '<div><span>Giảm combo</span><span>-' +
        fmt(t.bundleDiscount) + '</span></div>' : '') +
      '<div><span>Giao hàng</span><span>' + (t.ship === 0 ? 'Miễn phí' : fmt(t.ship)) + '</span></div>' +
      '<div class="grand"><span>Tổng dự kiến</span><span>' + fmt(t.total) + '</span></div>' +
      bundleHintsHtml() +
      '<p class="u-muted u-fs14">Giảm giá từ mã được tính khi đặt hàng.</p>';
  }
  window.changeQty = function (i, d) {
    var l = state.cart[i], v = lineVariant(l);
    l.qty = Math.max(1, Math.min(99, v ? v.stock : 99, l.qty + d));
    saveCart(); renderCartPage(); renderCheckoutSummary();
  };
  window.removeLine = function (i) {
    state.cart.splice(i, 1);
    saveCart(); renderCartPage(); renderCheckoutSummary();
  };

  function cardPriceHtml(p) {
    var r = priceRange(p);
    if (r.min < r.max) return 'Từ ' + fmt(r.min);
    var fv = flashVariantOf(p);
    if (fv) return '<s>' + fmt(fv.price) + '</s>' + fmt(fv.flashPrice);
    return p.salePrice > 0 ? '<s>' + fmt(p.price) + '</s>' + fmt(p.salePrice) : fmt(p.price);
  }
  /* ---------- SEO: JSON-LD + Open Graph chèn động ---------- */
  function setMeta(prop, content) {
    if (!content) return;
    var m = document.querySelector('meta[property="' + prop + '"]');
    if (!m) {
      m = document.createElement('meta');
      m.setAttribute('property', prop);
      document.head.appendChild(m);
    }
    m.setAttribute('content', content);
  }
  function injectJsonLd(id, obj) {
    var old = document.getElementById(id);
    if (old) old.remove();
    var script = document.createElement('script');
    script.type = 'application/ld+json';
    script.id = id;
    script.textContent = JSON.stringify(obj);
    document.head.appendChild(script);
  }
  function organizationLd() {
    return { '@context': 'https://schema.org', '@type': 'Organization',
      name: 'KENDOMART', url: location.origin + '/',
      logo: location.origin + '/assets/logo-kendomart.svg' };
  }
  function breadcrumbLd(items) {
    return { '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: items.map(function (it, i) {
        return { '@type': 'ListItem', position: i + 1, name: it.name, item: it.url };
      }) };
  }
  function homeSeo() {
    injectJsonLd('ld-organization', organizationLd());
    injectJsonLd('ld-breadcrumb', breadcrumbLd([
      { name: 'Trang chủ', url: location.origin + '/index.html' }]));
    setMeta('og:title', 'Trang bị kendo — KENDOMART');
    setMeta('og:description', 'KENDOMART bán bogu, đồng phục, shinai, bokken, túi và phụ kiện kendo. Chọn theo cấp độ tập và ngân sách.');
    setMeta('og:type', 'website');
    setMeta('og:image', location.origin + '/assets/photos/hero-duel.jpg');
    setMeta('og:url', location.href);
  }
  /* aggregate (tùy chọn): {count, average} từ review thật đã duyệt;
     không có review thì JSON-LD tuyệt đối không chứa aggregateRating. */
  function productSeo(p, aggregate) {
    var vs = activeVariants(p);
    var r = priceRange(p);
    var inStock = vs.some(function (v) { return v.stock > 0; });
    var offers = vs.length > 1
      ? { '@type': 'AggregateOffer', priceCurrency: 'VND', lowPrice: r.min,
          highPrice: r.max, offerCount: vs.length,
          availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock' }
      : { '@type': 'Offer', priceCurrency: 'VND', price: r.min,
          sku: vs.length ? vs[0].sku : (p.sku || ''),
          availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
          url: location.href };
    injectJsonLd('ld-product', { '@context': 'https://schema.org', '@type': 'Product',
      name: p.name, sku: p.sku || (vs.length ? vs[0].sku : ''),
      brand: p.brand ? { '@type': 'Brand', name: p.brand } : undefined,
      category: catDisplayNameById(p.category),
      description: p.description || p.name,
      image: safeImageUrl(p.imageUrl) ? [safeImageUrl(p.imageUrl)] : undefined,
      offers: offers,
      aggregateRating: aggregate && aggregate.count > 0 ? {
        '@type': 'AggregateRating', ratingValue: aggregate.average,
        reviewCount: aggregate.count, bestRating: 5, worstRating: 1 } : undefined });
    injectJsonLd('ld-organization', organizationLd());
    injectJsonLd('ld-breadcrumb', breadcrumbLd([
      { name: 'Trang chủ', url: location.origin + '/index.html' },
      { name: catDisplayNameById(p.category),
        url: location.origin + (staticMode ? '/products.html?cat=' : '/products?cat=') + encodeURIComponent(p.category) },
      { name: p.name, url: location.href }]));
    setMeta('og:title', p.name + ' — KENDOMART');
    setMeta('og:description', p.description || (p.name + ' tại KENDOMART, giá ' + fmt(r.min) + '.'));
    setMeta('og:type', 'product');
    var ogImage = 'https://kendo-shop.pages.dev/assets/photos/hero-duel.jpg';
    if (safeImageUrl(p.imageUrl)) {
      try { ogImage = new URL(safeImageUrl(p.imageUrl), location.href).href; } catch (e) { /* giữ ảnh bìa */ }
    }
    setMeta('og:image', ogImage);
    setMeta('og:url', location.href);
  }

  /* ---------- Yêu thích + xem gần đây (giai đoạn 5) ----------
     Yêu thích lưu phía server theo tài khoản (bảng wishlists):
     nút tim trên thẻ/trang sản phẩm bật/tắt, trang tài khoản có
     mục riêng. Chưa đăng nhập bấm tim -> mời đăng nhập. Xem gần
     đây chỉ lưu localStorage trên máy khách (tối đa 12 sản phẩm),
     hiện ở trang chủ và catalog khi còn sản phẩm khớp catalog. */
  function inWishlist(id) { return state.wishlistIds.indexOf(id) >= 0; }
  function loadWishlist() {
    if (!state.user) return Promise.resolve();
    return call('getWishlist').then(function (r) {
      state.wishlistItems = (r && r.items) || [];
      state.wishlistIds = (r && r.productIds) ||
        state.wishlistItems.map(function (i) { return i.productId; });
    }).catch(function () {
      state.wishlistIds = []; state.wishlistItems = [];
    });
  }
  function wishBtnHtml(p) {
    var on = inWishlist(p.id);
    return '<button type="button" class="wish-btn' + (on ? ' on' : '') +
      '" data-wish="' + esc(p.id) + '" aria-pressed="' + on +
      '" aria-label="' + (on ? 'Bỏ khỏi yêu thích: ' : 'Thêm vào yêu thích: ') +
      esc(p.name) + '" title="' + (on ? 'Đã yêu thích' : 'Yêu thích') +
      '" data-action="toggleWishlist" data-arg="' + esc(p.id) + '">' +
      (on ? '♥' : '♡') + '</button>';
  }
  function refreshWishButtons() {
    document.querySelectorAll('[data-wish]').forEach(function (btn) {
      var on = inWishlist(btn.getAttribute('data-wish'));
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on);
      if (btn.id !== 'pdWish') {
        btn.textContent = on ? '♥' : '♡';
        var prod = product(btn.getAttribute('data-wish'));
        if (prod) btn.setAttribute('aria-label',
          (on ? 'Bỏ khỏi yêu thích: ' : 'Thêm vào yêu thích: ') + prod.name);
      }
      btn.title = on ? 'Đã yêu thích' : 'Yêu thích';
    });
    var pd = el('pdWish');
    if (pd) {
      var onPd = inWishlist(pd.getAttribute('data-wish'));
      pd.textContent = (onPd ? '♥ Đã yêu thích' : '♡ Yêu thích');
    }
  }
  window.toggleWishlist = function (id) {
    if (!state.user) {
      window.shopToast('Đăng nhập để lưu sản phẩm yêu thích');
      location.href = 'login.html';
      return;
    }
    var wasOn = inWishlist(id);
    (wasOn ? call('removeWishlist', id) : call('addWishlist', id))
      .then(function () {
        if (wasOn) {
          state.wishlistIds = state.wishlistIds.filter(function (x) {
            return x !== id;
          });
          state.wishlistItems = state.wishlistItems.filter(function (i) {
            return i.productId !== id;
          });
        } else if (!inWishlist(id)) {
          state.wishlistIds.push(id);
        }
        refreshWishButtons();
        window.shopToast(wasOn ? 'Đã bỏ khỏi yêu thích'
          : 'Đã thêm vào yêu thích');
        if (page === 'account' && el('account-wishlist') &&
            !el('account-wishlist').classList.contains('hidden')) {
          loadWishlistPage();
        }
      }).catch(function (e) { window.shopToast(e.message); });
  };
  var RECENT_KEY = 'menkoteRecentViewed';
  function recentIds() {
    try {
      var list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
      return Array.isArray(list)
        ? list.filter(function (x) { return typeof x === 'string'; })
        : [];
    } catch (e) { return []; }
  }
  function recordRecent(id) {
    var list = recentIds().filter(function (x) { return x !== id; });
    list.unshift(id);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 12)));
    } catch (e) { /* localStorage đầy/tắt: bỏ qua */ }
  }
  function renderRecentViewed() {
    var section = el('recentSection'), grid = el('recentGrid');
    if (!section || !grid || !state.data) return;
    var items = recentIds().map(function (id) { return product(id); })
      .filter(Boolean).slice(0, 8);
    if (!items.length) { section.classList.add('hidden'); return; }
    section.classList.remove('hidden');
    grid.innerHTML = items.map(cardHtml).join('');
  }

  /* ---------- Thẻ sản phẩm ---------- */
  function cardHtml(p) {
    var stock = totalStock(p);
    var out = stock <= 0;
    /* Nhiều variant đang bán: khách phải chọn size ở trang chi tiết,
       không tự thêm size đầu tiên vào giỏ. Một variant: thêm thẳng.
       Đúng một nút hành động: ảnh + tiêu đề đã là link chi tiết
       chuẩn thương mại điện tử, không thêm nút Chi tiết trùng đích. */
    var multiVariant = activeVariants(p).length > 1;
    var quickAdd = out
      ? '<button class="btn primary" disabled>Thêm vào giỏ</button>'
      : multiVariant
        ? '<a class="btn indigo" href="' + productUrl(p) + '">Chọn size</a>'
        : '<button class="btn indigo" data-action="addToCart" data-arg="' + esc(p.id) +
          '">Thêm vào giỏ</button>';
    return '<article class="card"><a class="thumb" href="' + productUrl(p) + '">' +
      (p.badge ? '<span class="badge" data-no-i18n>' + esc(p.badge) + '</span>' : '') +
      (safeImageUrl(p.imageUrl) ? '<img src="' + esc(safeImageUrl(p.imageUrl)) + '" alt="' + esc(p.name) + '" loading="lazy" decoding="async">'
                  : '<span>Chưa có ảnh</span>') +
      '</a>' + wishBtnHtml(p) + '<div class="body"><span class="cat" data-no-i18n><span' + catAttrsById(p.category) + '>' + esc(catDisplayNameById(p.category)) + '</span>' +
      (p.brand ? '<span class="brand">' + esc(p.brand) + '</span>' : '') + '</span>' +
      '<h3 data-no-i18n><a href="' + productUrl(p) + '">' + esc(p.name) + '</a></h3>' +
      '<div class="price">' + cardPriceHtml(p) + '</div>' +
      flashHtml(flashVariantOf(p)) +
      (bundleForProduct(p).length
        ? '<span class="bundle-badge"><span>Combo mua kèm</span>: ' +
          bundleRuleHtml(bundleForProduct(p)[0]) + '</span>' : '') +
      '<span class="stock' + (out ? ' out' : '') + '">' + (out ? 'Hết hàng' : 'Còn ' + stock + ' sản phẩm') + '</span>' +
      '<div class="row">' + quickAdd + '</div>' +
      '</div></article>';
  }

  /* ---------- Trang chủ ---------- */
  /* Cả 6 tile là một hệ đồ họa tenugui (mã danh mục + glyph
     kanji + dải lưới men + triện son trong CSS): không tile
     ảnh lẻ trông placeholder, không gán ảnh bogu cho danh mục
     khác, không bịa ảnh sản phẩm. Ảnh thật giữ ở hero/login. */
  /* Ảnh thật từng danh mục (nguồn/giấy phép: assets/photos/CREDITS.md).
     bag chưa có ảnh giấy phép rõ: null = nền giấy + kanji mờ. */
  var CAT_PHOTO = { bogu: 'assets/photos/bogu-stand.jpg',
    uniform: 'assets/photos/cat-uniform.jpg',
    shinai: 'assets/photos/cat-shinai.jpg',
    bokken: 'assets/photos/cat-bokken.jpg', bag: null,
    goods: 'assets/photos/cat-tenugui.jpg' };
  var CAT_GLYPH = { bogu: '防具', uniform: '道着', shinai: '竹刀',
    bokken: '木刀', bag: '袋', goods: '手拭い' };
  var CAT_DESC = { bogu: 'Giáp tập, thi đấu', uniform: 'Kendogi và hakama', shinai: 'Shinai tre',
    bokken: 'Kiếm gỗ tập kata', bag: 'Túi bogu và shinai', goods: 'Tenugui, tsuba' };
  function initHome() {
    /* Trang chủ một màn hình: header + hero + CTA, không phần
       nào dưới hero. Chọn theo trang bị/nổi bật/guide/trust
       chuyển sang trang catalog (initShopSections). */
    homeSeo();
    initHero();
  }
  function initShopSections() {
    var grid = el('catGrid');
    if (grid) grid.innerHTML = state.data.categories.map(function (c) {
      var n = catCount(c.id);
      var photo = Object.prototype.hasOwnProperty.call(CAT_PHOTO, c.id)
        ? CAT_PHOTO[c.id] : null;
      var cls = 'cat-tile cat-tile--' +
        String(c.id).replace(/[^a-z0-9-]/gi, '') + (photo ? '' : ' cat-tile--text');
      return '<a class="' + cls + '" href="' + productsLink(c.id) + '">' +
        '<span class="tile-media">' +
        (photo
          ? '<img src="' + photo + '" alt="" loading="lazy" decoding="async">'
          : '') +
        '<span class="tile-kanji" aria-hidden="true">' +
        esc(CAT_GLYPH[c.id] || '剣道') + '</span></span>' +
        '<span class="meta"><b data-no-i18n' + catAttrs(c) + '>' + esc(catDisplayName(c)) + '</b><span>' + esc(CAT_DESC[c.id] || '') +
        '</span><span class="cat-count">' + n + ' sản phẩm</span></span></a>';
    }).join('');
    /* Mua nhiều: xếp theo soldQty thật từ order_items (đơn không
       hủy) do bootstrap trả về. Chưa có đơn/sản phẩm thì ẩn hẳn
       hàng, không bịa lượt mua. */
    var featured = state.data.products.filter(function (p) {
      return Number(p.soldQty) > 0;
    }).sort(function (a, b) {
      return Number(b.soldQty) - Number(a.soldQty) ||
        String(a.name).localeCompare(String(b.name), 'vi');
    });
    var section = el('featuredSection'), fgrid = el('featuredGrid');
    if (section && fgrid) {
      if (featured.length) {
        section.classList.remove('hidden');
        fgrid.innerHTML = featured.slice(0, 8).map(cardHtml).join('');
      } else section.classList.add('hidden');
    }
    /* Mới về: sản phẩm mới nhất theo createdAt thật; catalog
       trống thì ẩn hẳn. */
    var newSection = el('newSection'), newGrid = el('newGrid');
    if (newSection && newGrid) {
      var arrivals = state.data.products.slice().sort(function (a, b) {
        return String(b.createdAt || '').localeCompare(String(a.createdAt || '')) ||
          String(b.id).localeCompare(String(a.id));
      }).slice(0, 8);
      if (arrivals.length) {
        newSection.classList.remove('hidden');
        newGrid.innerHTML = arrivals.map(cardHtml).join('');
      } else newSection.classList.add('hidden');
    }
    renderRecentViewed();
  }
  function initHero() {
    if (heroInitDone) return;
    heroInitDone = true;
    var slides = Array.prototype.slice.call(document.querySelectorAll('.hero .slides img'));
    var dotsBox = document.querySelector('.hero .dots');
    var pauseBtn = document.querySelector('.hero-pause');
    var hero = document.querySelector('.hero');
    if (!slides.length) return;
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var current = 0, timer = null, pendingShow = 0;
    var hasShown = false, leaveTimer = null, leaveToken = 0;
    /* Ba nguồn dừng độc lập: nút pause của người dùng, hover, focus
       trong hero. Chỉ chạy lại khi cả ba đều nhả. */
    var userPaused = false, hoverPaused = false, focusPaused = false;
    function show(i) {
      pendingShow++;
      var next = (i + slides.length) % slides.length;
      /* Bấm lại dot của slide đang hiện (kể cả đang fade tới nó):
         giữ nguyên .leaving + timer của transition đang chạy,
         không giật nền dưới ra giữa chừng. */
      if (hasShown && next === current) return;
      var prev = current;
      current = next;
      /* Crossfade thật 2 lớp: slide cũ giữ .leaving opacity 1 ở
         lớp dưới (CSS transition:none nên bấm dot liên tục thì
         slide đang fade dở chốt cứng làm nền, slide thứ ba không
         xuyên qua), slide mới .active fade 0.6s lên trên, gỡ
         .leaving sau 650ms. Token + clearTimeout: chỉ timer của
         lần chuyển mới nhất được gỡ, không class/timer rác.
         Reduced-motion (CSS transition:none): đổi tức thì, không
         gắn .leaving. Lần hiện đầu: không leaving, gắn .hero-live
         cùng lượt với .active để tắt rule first-child dự phòng
         no-JS mà không chớp trắng. Pause/hover/focus chỉ dừng
         timer tự chuyển, không đụng leaveTimer nên fade đang chạy
         vẫn kết thúc sạch. */
      clearTimeout(leaveTimer); leaveTimer = null;
      var token = ++leaveToken;
      slides.forEach(function (img, k) {
        img.classList.toggle('active', k === current);
        if (!(hasShown && !reduced && k === prev)) {
          img.classList.remove('leaving');
        }
      });
      if (hasShown && !reduced) {
        slides[prev].classList.add('leaving');
        leaveTimer = setTimeout(function () {
          if (token !== leaveToken) return;
          leaveTimer = null;
          slides[prev].classList.remove('leaving');
        }, 650);
      }
      hasShown = true;
      if (hero) hero.classList.add('hero-live');
      if (dotsBox) Array.prototype.forEach.call(dotsBox.children, function (d, k) {
        d.classList.toggle('active', k === current);
        if (k === current) d.setAttribute('aria-current', 'true');
        else d.removeAttribute('aria-current');
      });
    }
    /* Chỉ chuyển tới slide đã tải + decode xong. Slide chưa sẵn mà
       vẫn gắn .active thì ảnh đầu (opacity nền) hiện xuyên qua,
       chấm chỉ báo chạy nhưng ảnh trông không đổi. Chưa sẵn thì
       chờ decode rồi mới hiện; ảnh hỏng thì giữ nguyên slide cũ. */
    function slideReady(img) { return img.complete && img.naturalWidth > 0; }
    function showWhenReady(i) {
      var idx = (i + slides.length) % slides.length;
      if (slideReady(slides[idx])) { show(idx); return; }
      var token = ++pendingShow;
      var done = function () { if (token === pendingShow) show(idx); };
      if (slides[idx].decode) slides[idx].decode().then(done).catch(function () {});
      else slides[idx].addEventListener('load', done, { once: true });
    }
    if (dotsBox) slides.forEach(function (_, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-label', 'Xem ảnh bìa ' + (i + 1));
      b.addEventListener('click', function () { showWhenReady(i); restart(); });
      dotsBox.appendChild(b);
    });
    function restart() {
      clearTimeout(timer); timer = null;
      if (reduced || userPaused || hoverPaused || focusPaused) return;
      timer = setTimeout(tick, 6000);
    }
    function tick() {
      timer = null;
      if (reduced || userPaused || hoverPaused || focusPaused) return;
      if (document.hidden) { timer = setTimeout(tick, 1000); return; }
      for (var step = 1; step < slides.length; step++) {
        var idx = (current + step) % slides.length;
        if (slideReady(slides[idx])) { show(idx); restart(); return; }
      }
      /* Chưa slide nào sẵn: ở yên, thử lại sau 1 giây thay vì
         chuyển chấm sang ảnh chưa tải. */
      timer = setTimeout(tick, 1000);
    }
    /* Nạp/decode sẵn slide sau ở ưu tiên thấp (HTML đã eager +
       fetchpriority=low) để tới lượt là hiện ngay. */
    slides.slice(1).forEach(function (img) {
      if (img.decode) img.decode().catch(function () {});
    });
    function syncPauseBtn() {
      if (!pauseBtn) return;
      pauseBtn.textContent = userPaused ? '▶' : '❚❚';
      pauseBtn.setAttribute('aria-label', tr(userPaused
        ? 'Tiếp tục ảnh bìa' : 'Tạm dừng ảnh bìa'));
      pauseBtn.title = pauseBtn.getAttribute('aria-label');
      pauseBtn.setAttribute('aria-pressed', userPaused ? 'true' : 'false');
    }
    if (pauseBtn) {
      if (reduced) {
        /* Reduced-motion: ảnh đứng yên sẵn, nút pause không có việc. */
        pauseBtn.classList.add('hidden');
      } else {
        pauseBtn.addEventListener('click', function () {
          userPaused = !userPaused;
          if (userPaused) pendingShow++;
          syncPauseBtn(); restart();
        });
        syncPauseBtn();
      }
    }
    show(0); restart();
    /* Controls chỉ hiện khi đã gắn xong dots + pause (CSS ẩn
       .hero-controls tới khi có .ready). */
    var controls = document.querySelector('.hero-controls');
    if (controls) controls.classList.add('ready');
    if (hero) {
      hero.addEventListener('pointerenter', function () {
        hoverPaused = true; restart();
      });
      hero.addEventListener('pointerleave', function () {
        hoverPaused = false; restart();
      });
      hero.addEventListener('focusin', function () {
        focusPaused = true; restart();
      });
      hero.addEventListener('focusout', function (e) {
        if (!hero.contains(e.relatedTarget)) {
          focusPaused = false; restart();
        }
      });
    }
  }
  /* ---------- Catalog ---------- */
  var PRICE_RANGES = [
    ['', 'Mọi mức giá'], ['0-500000', 'Dưới 500.000₫'], ['500000-1500000', '500.000₫ – 1.500.000₫'],
    ['1500000-4000000', '1.500.000₫ – 4.000.000₫'], ['4000000-', 'Trên 4.000.000₫']
  ];
  function catalogUrl(patch) {
    var c = Object.assign({}, state.catalog, patch);
    var q = new URLSearchParams();
    if (c.cat && c.cat !== 'all') q.set('cat', c.cat);
    if (c.q) q.set('q', c.q);
    if (c.brand) q.set('brand', c.brand);
    if (c.price) q.set('price', c.price);
    if (c.inStock) q.set('stock', '1');
    if (c.sort && c.sort !== 'featured') q.set('sort', c.sort);
    if (c.pageNo && c.pageNo > 1) q.set('page', c.pageNo);
    var s = q.toString();
    return (staticMode ? 'products.html' : '/products') + (s ? '?' + s : '');
  }
  function catalogCategory() {
    if (state.catalog.cat === 'all') return null;
    return state.data.categories.filter(function (c) {
      return c.id === state.catalog.cat || c.slug === state.catalog.cat;
    })[0] || null;
  }
  function filteredProducts() {
    var c = state.catalog;
    var range = c.price ? c.price.split('-') : null;
    var category = catalogCategory();
    var unknownCat = c.cat !== 'all' && !category;
    var catIds = category ? categoryDescendants(category.id) : null;
    var list = state.data.products.filter(function (p) {
      if (unknownCat) return false;
      if (catIds && !catIds[p.category]) return false;
      if (c.brand && p.brand !== c.brand) return false;
      if (c.inStock && totalStock(p) <= 0) return false;
      if (range) {
        var lo = Number(range[0] || 0), hi = range[1] ? Number(range[1]) : Infinity;
        var minPrice = priceRange(p).min;
        if (minPrice < lo || minPrice > hi) return false;
      }
      if (c.q && (p.name + ' ' + p.sku + ' ' + p.brand).toLowerCase()
          .indexOf(c.q.toLowerCase()) < 0) return false;
      return true;
    });
    if (c.sort === 'priceAsc') list.sort(function (a, b) { return eff(a) - eff(b); });
    if (c.sort === 'priceDesc') list.sort(function (a, b) { return eff(b) - eff(a); });
    if (c.sort === 'name') list.sort(function (a, b) { return a.name.localeCompare(b.name, 'vi'); });
    if (c.sort === 'new') list.sort(function (a, b) {
      return String(b.createdAt || '').localeCompare(String(a.createdAt || '')) ||
        String(b.id).localeCompare(String(a.id));
    });
    return list;
  }
  function initProducts() {
    var c = state.catalog;
    var category = catalogCategory();
    var unknownCat = c.cat !== 'all' && !category;
    /* H1 + breadcrumb + tab title theo ngôn ngữ ĐANG chọn và
       danh mục đang xem (all / từng danh mục / không tồn tại),
       đặt đúng ngay khi render, không ghi tiếng Việt rồi chờ
       observer dịch. data-heading-vi/en để đổi ngôn ngữ tại chỗ
       (applyCatI18n) và syncCatalogTitle giữ tab title khớp H1;
       danh mục seed dịch theo CAT_NAME_EN, admin tự tạo/đổi tên
       giữ tên gốc ở cả hai nhãn. */
    var headingVi = unknownCat ? 'Danh mục không tồn tại'
      : c.cat === 'all' ? 'Tất cả sản phẩm' : category.name;
    var headingEn = unknownCat ? 'Category not found'
      : c.cat === 'all' ? 'All products'
      : catDisplayNameLang(category, 'en');
    var title = el('catalogTitle');
    if (title) {
      title.textContent = lang === 'en' ? headingEn : headingVi;
      title.setAttribute('data-heading-vi', headingVi);
      title.setAttribute('data-heading-en', headingEn);
      /* Nhãn chính thức từ dữ liệu thay nhãn pre-data của
         applyStaticCatalogHeading (seed/trung tính). */
      title.removeAttribute('data-heading-pre-data');
      if (!unknownCat && c.cat !== 'all') {
        title.setAttribute('data-no-i18n', '');
        title.setAttribute('data-cat-id', category.id);
        title.setAttribute('data-cat-name', category.name);
      } else {
        title.removeAttribute('data-no-i18n');
        title.removeAttribute('data-cat-id');
        title.removeAttribute('data-cat-name');
      }
    }
    var crumb = el('catalogCrumb');
    if (crumb) {
      /* Crumb khớp H1/SSR: unknownCat không được ghi đè thành
         "Tất cả sản phẩm"; EN qua từ điển (Category not found /
         All products), danh mục qua data-cat-id như cũ. */
      crumb.textContent = unknownCat ? 'Danh mục không tồn tại'
        : c.cat === 'all' ? 'Tất cả sản phẩm'
        : catDisplayName(category);
      if (!unknownCat && c.cat !== 'all') {
        crumb.setAttribute('data-no-i18n', '');
        crumb.setAttribute('data-cat-id', category.id);
        crumb.setAttribute('data-cat-name', category.name);
      } else {
        crumb.removeAttribute('data-no-i18n');
        crumb.removeAttribute('data-cat-id');
        crumb.removeAttribute('data-cat-name');
      }
    }
    /* Chỉ ghi tab title khi trang thật sự có H1 catalog: trang
       lỗi 503 SSR (shopErrorResponse, data-page=catalog nhưng
       không có #catalogTitle) giữ title lỗi của nó, đổi ngôn ngữ
       qua cặp từ điển "Shop tạm thời không khả dụng — KENDOMART". */
    if (title) {
      document.title = (lang === 'en' ? headingEn : headingVi) +
        ' — KENDOMART';
    }

    var catBox = el('filterCats');
    if (catBox) {
      var html = '<a href=\"' + catalogUrl({ cat: 'all', pageNo: 1 }) + '"' + (c.cat === 'all' ? ' class="on" aria-current="true"' : '') +
        '><span class="filter-name">Tất cả</span><span class="n">' +
        state.data.products.length + '</span></a>';
      state.data.categories.forEach(function (cat) {
        html += '<a href=\"' + catalogUrl({ cat: cat.id, pageNo: 1 }) + '"' + (c.cat === cat.id ? ' class="on" aria-current="true"' : '') +
          ' data-cat-title-id="' + esc(cat.id) + '" data-cat-title-name="' +
          esc(cat.name) + '" title="' + esc(catDisplayName(cat)) +
          '"><span class="filter-name"' + catAttrs(cat) + '>' +
          esc(catDisplayName(cat)) + '</span><span class="n">' + catCount(cat.id) +
          '</span></a>';
      });
      catBox.innerHTML = html;
    }
    var brandBox = el('filterBrands');
    if (brandBox) {
      var brands = [];
      state.data.products.forEach(function (p) {
        if (p.brand && brands.indexOf(p.brand) < 0) brands.push(p.brand);
      });
      brands.sort();
      /* Nhóm lọc trống ẩn hẳn, không chiếm vùng sidebar. */
      var brandGroup = el('filterBrandGroup') ||
        (brandBox.closest ? brandBox.closest('.filter-group') : null);
      if (brandGroup) brandGroup.classList.toggle('hidden', !brands.length);
      brandBox.innerHTML = brands.length
        ? '<a href=\"' + catalogUrl({ brand: '', pageNo: 1 }) + '"' + (!c.brand ? ' class="on"' : '') +
          '><span class="filter-name">Mọi thương hiệu</span></a>' +
          brands.map(function (b) {
            var n = state.data.products.filter(function (p) { return p.brand === b; }).length;
            return '<a data-no-i18n href=\"' + catalogUrl({ brand: b, pageNo: 1 }) + '"' + (c.brand === b ? ' class="on"' : '') +
              ' title="' + esc(b) + '"><span class="filter-name">' + esc(b) +
              '</span><span class="n">' + n + '</span></a>';
          }).join('')
        : '';
    }
    var priceBox = el('filterPrices');
    if (priceBox) priceBox.innerHTML = PRICE_RANGES.map(function (r) {
      return '<a href=\"' + catalogUrl({ price: r[0], pageNo: 1 }) + '"' + (c.price === r[0] ? ' class="on" aria-current="true"' : '') +
        '>' + r[1] + '</a>';
    }).join('');
    var stockBox = el('filterStock');
    if (stockBox) {
      stockBox.checked = c.inStock;
      stockBox.addEventListener('change', function () {
        location.href = catalogUrl({ inStock: stockBox.checked, pageNo: 1 });
      });
    }
    var sort = el('sort');
    if (sort) {
      sort.value = c.sort;
      sort.addEventListener('change', function () {
        location.href = catalogUrl({ sort: sort.value, pageNo: 1 });
      });
    }
    var list = filteredProducts();
    var total = el('catalogTotal');
    /* Đếm kèm tên danh mục đang lọc (thấy ngay trên điện thoại,
       nơi sidebar lọc ẩn sau nút Bộ lọc): "0 sản phẩm · Bogu
       (giáp)" khác hẳn "0 sản phẩm" của catalog toàn bộ. Tên
       danh mục mang data-cat-id nên đổi VI/EN tại chỗ, lọc giữ
       nguyên vì state.catalog không đổi theo ngôn ngữ. */
    if (total) total.innerHTML = '<b>' + list.length + '</b> <span>sản phẩm</span>' +
      (category ? ' · <span data-no-i18n' + catAttrs(category) + '>' +
        esc(catDisplayName(category)) + '</span>' : '') +
      (c.q ? ' cho “' + esc(c.q) + '”' : '');
    var grid = el('grid'), empty = el('empty');
    var PER_PAGE = 24;
    var pageCount = Math.max(1, Math.ceil(list.length / PER_PAGE));
    var pageNo = Math.min(c.pageNo || 1, pageCount);
    var pageList = list.slice((pageNo - 1) * PER_PAGE, pageNo * PER_PAGE);
    if (grid) grid.innerHTML = pageList.map(cardHtml).join('');
    var pager = el('pagination');
    if (pager) {
      if (pageCount <= 1) pager.innerHTML = '';
      else {
        var links = '';
        if (pageNo > 1) links += '<a href="' + catalogUrl({ pageNo: pageNo - 1 }) + '">Trang trước</a>';
        for (var pi = 1; pi <= pageCount; pi++) {
          links += pi === pageNo
            ? '<span aria-current="page">' + pi + '</span>'
            : '<a href="' + catalogUrl({ pageNo: pi }) + '">' + pi + '</a>';
        }
        if (pageNo < pageCount) links += '<a href="' + catalogUrl({ pageNo: pageNo + 1 }) + '">Trang sau</a>';
        pager.innerHTML = links;
      }
    }
    if (empty) {
      empty.classList.toggle('hidden', list.length > 0);
      if (!list.length) empty.innerHTML = unknownCat
        ? '<b>Danh mục không tồn tại</b>Danh mục bạn tìm không có trong catalog. <a href="' + productsLink('all') + '">Xem tất cả sản phẩm</a>.'
        : category && catCount(category.id) === 0
        ? '<div class="empty-main"><b><span>Chưa có sản phẩm</span> ' +
          '<span data-no-i18n' + catAttrs(category) + '>' +
          esc(catDisplayName(category)) + '</span></b>' +
          '<p>Xem catalog để chọn trang bị theo nhu cầu tập luyện.</p></div>' +
          '<nav class="empty-links" aria-label="Xem catalog">' +
          '<a href="' + catalogLink() + '">Xem catalog</a></nav>'
        : state.data.products.length
        ? '<b>Không có sản phẩm phù hợp</b>Thử bỏ bớt bộ lọc hoặc đổi từ khóa tìm kiếm.'
        : '<div class="empty-main"><b>Chưa có sản phẩm nào</b>' +
          '<p>Sản phẩm sẽ hiện tại đây khi shop nhập hàng.</p></div>' +
          '<nav class="empty-links" aria-label="Xem catalog">' +
          '<a href="' + catalogLink() + '">Xem catalog</a></nav>';
    }
    var toggle = el('filterToggle'), panel = el('filters'), scrim = el('filterScrim');
    function closeFilters() {
      if (panel) panel.classList.remove('open');
      if (scrim) scrim.classList.remove('open');
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
      releaseFocusTrap(true);
    }
    if (toggle && panel) {
      toggle.setAttribute('aria-controls', 'filters');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.addEventListener('click', function () {
        panel.classList.add('open');
        if (scrim) scrim.classList.add('open');
        toggle.setAttribute('aria-expanded', 'true');
        trapFocus(panel, closeFilters);
      });
    }
    var filterClose = el('filterClose');
    if (filterClose) filterClose.addEventListener('click', closeFilters);
    if (scrim && panel) scrim.addEventListener('click', closeFilters);
  }

  /* ---------- Chi tiết sản phẩm ---------- */
  function sizeGuideHtml(cat) {
    if (cat === 'shinai') return '<h2>Bảng size shinai</h2>' +
      '<p>Chọn theo tuổi và cấp độ; cân nặng là mức tối thiểu theo chuẩn thi đấu, chiều dài là mức tối đa.</p>' +
      shinaiTable();
    if (cat === 'bogu') return '<h2>Cách đo bogu</h2><ul>' +
      '<li><b>Men:</b> đo vòng đầu qua trán và sau gáy, cộng thêm chiều dài từ cằm tới đỉnh đầu.</li>' +
      '<li><b>Kote:</b> đo vòng bàn tay và chiều dài từ đầu ngón giữa tới cổ tay.</li>' +
      '<li><b>Do và tare:</b> theo chiều cao và vòng eo.</li></ul>' +
      '<p>Xem chi tiết tại <a href="guide.html">hướng dẫn chọn size</a>.</p>';
    if (cat === 'uniform') return '<h2>Chọn size đồng phục</h2>' +
      '<p>Kendogi chọn theo chiều cao; hakama đo từ eo tới mắt cá chân. ' +
      'Xem bảng đầy đủ tại <a href="guide.html">hướng dẫn chọn size</a>.</p>';
    return '<h2>Hướng dẫn chọn trang bị</h2>' +
      '<p>Xem <a href="guide.html">hướng dẫn chọn size bogu, shinai và đồng phục</a> trước khi đặt.</p>';
  }
  function shinaiTable() {
    var rows = [
      ['39 nam', 'Người lớn', '120 cm', '510 g'], ['39 nữ', 'Người lớn', '120 cm', '440 g'],
      ['38', 'Khoảng 15–18 tuổi', '117 cm', '480 g'], ['37', 'Khoảng 12–15 tuổi', '114 cm', '440 g'],
      ['36', 'Khoảng 10–12 tuổi', '110 cm', '340 g'], ['34', 'Khoảng 8–10 tuổi', '103 cm', '300 g'],
      ['32', 'Khoảng 7–9 tuổi', '97 cm', '260 g'], ['28', 'Dưới khoảng 6 tuổi', '85 cm', '220 g']
    ];
    return '<div class="table-scroll"><table class="spec-table"><tr><th>Size</th><th>Phù hợp</th>' +
      '<th>Chiều dài tối đa</th><th>Cân nặng tối thiểu</th></tr>' +
      rows.map(function (r) {
        return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>';
      }).join('') + '</table></div>';
  }
  function initProduct() {
    var box = el('productDetail');
    if (!box) return;
    var p = product(params.get('id') || '') ||
      state.data.products.filter(function (x) {
        return params.get('slug') && x.slug === params.get('slug');
      })[0];
    if (!p) {
      box.innerHTML = '<div class="empty-catalog"><b>Không tìm thấy sản phẩm</b>' +
        'Sản phẩm có thể đã ngừng bán. <a href="' + catalogLink() + '">Quay lại catalog</a></div>';
      return;
    }
    document.title = p.name + ' — KENDOMART';
    recordRecent(p.id);
    var crumb = el('productCrumb');
    if (crumb) crumb.innerHTML = '<a href="index.html">Trang chủ</a> / ' +
      '<a data-no-i18n' + catAttrsById(p.category) + ' href="' + productsLink(p.category) + '">' + esc(catDisplayNameById(p.category)) +
      '</a> / ' + esc(p.name);
    productSeo(p);
    var vs = activeVariants(p);
    var first = vs.filter(function (v) { return v.stock > 0; })[0] || vs[0] || null;
    state.selectedVariantId = first ? first.id : '';
    state.selectedSize = first ? (first.size || '') : '';
    var showPills = vs.length > 1 || (vs.length === 1 && vs[0].size);
    box.innerHTML =
      '<div class="product-layout"><div class="product-photo">' +
      (safeImageUrl(p.imageUrl) ? '<img src="' + esc(safeImageUrl(p.imageUrl)) + '" alt="' + esc(p.name) + '" fetchpriority="high" decoding="async">'
                  : '<span>Chưa có ảnh sản phẩm</span>') + '</div>' +
      '<div class="product-info"><span class="cat u-muted meta-line"><span data-no-i18n' + catAttrsById(p.category) + '>' + esc(catDisplayNameById(p.category)) + '</span>' +
      (p.brand ? '<span>' + esc(p.brand) + '</span>' : '') + '<span>Mã <span id="pdSku">' + esc(first ? first.sku : (p.sku || '')) + '</span></span></span>' +
      '<h1 data-no-i18n>' + esc(p.name) + '</h1>' +
      '<div class="price" id="pdPrice"></div>' +
      '<span class="stock" id="pdStock"></span>' +
      (p.description ? '<p data-no-i18n>' + esc(p.description) + '</p>' : '') +
      (showPills ? '<span class="u-size-label" id="sizeLabel">Size</span><div class="size-pills" id="sizePills" role="group" aria-labelledby="sizeLabel">' +
        vs.map(function (v) {
          return '<button type="button" data-variant="' + esc(v.id) + '" aria-pressed="' +
            ((v.id || '') === (state.selectedVariantId || '')) + '"' +
            (v.stock <= 0 ? ' disabled title="Hết hàng"' : '') +
            ' data-action="pickVariant" data-arg="' + esc(v.id) + '">' +
            esc(v.size || v.sku || 'Mặc định') + (v.stock <= 0 ? ' (hết)' : '') + '</button>';
        }).join('') + '</div>' : '') +
      '<label for="pdQty">Số lượng</label><input class="field u-max140" id="pdQty" type="number" min="1" value="1">' +
      '<div class="buy-row"><button class="btn primary" id="pdBuy" ' +
      'data-action="addToCartDetail" data-arg="' + esc(p.id) + '">Thêm vào giỏ</button>' +
      '<button type="button" class="btn wish-wide' +
      (inWishlist(p.id) ? ' on' : '') + '" id="pdWish" data-wish="' +
      esc(p.id) + '" aria-pressed="' + inWishlist(p.id) +
      '" data-action="toggleWishlist" data-arg="' + esc(p.id) + '">' +
      (inWishlist(p.id) ? '♥ Đã yêu thích' : '♡ Yêu thích') + '</button>' +
      '<a class="btn" href="cart.html">Xem giỏ hàng</a></div>' +
      '<div class="stock-alert-box hidden" id="stockAlertBox">' +
      '<p><b>Thông báo khi có hàng</b><br>' +
      'Sản phẩm đang hết hàng. Để lại email, KENDOMART sẽ báo khi có hàng lại.</p>' +
      '<div class="stock-alert-row">' +
      '<input class="field" id="stockAlertEmail" type="email" ' +
      'placeholder="Email nhận thông báo" aria-label="Email nhận thông báo" ' +
      'value="' + esc(state.user ? state.user.email : '') + '">' +
      '<button type="button" class="btn indigo" id="stockAlertBtn" ' +
      'data-action="submitStockAlert" data-arg="' + esc(p.id) + '">Đăng ký nhận thông báo</button></div>' +
      '<div class="msg" id="stockAlertMsg" aria-live="polite"></div></div>' +
      '<p class="u-muted u-fs14">Thanh toán COD hoặc chuyển khoản. ' +
      'Tra trạng thái đơn bằng mã đơn và số điện thoại, không cần tài khoản.</p>' +
      '</div></div>' +
      '<div class="sticky-buy"><div class="sticky-price" id="pdSticky"></div>' +
      '<button class="btn primary" id="pdStickyBuy" ' +
      'data-action="addToCartDetail" data-arg="' + esc(p.id) + '">Thêm vào giỏ</button></div>' +
      '<section class="section">' + sizeGuideHtml(p.category) + '</section>' +
      (bundleForProduct(p).length
        ? '<section class="section bundle-box"><h2>Combo mua kèm</h2>' +
          bundleForProduct(p).map(function (r) {
            return '<p>' + bundleRuleHtml(r) + '</p>';
          }).join('') +
          '<p class="u-muted">Giảm combo tự áp khi giỏ đủ cặp, tính sau giá flash và trước mã giảm giá.</p></section>'
        : '') +
      '<section class="section" id="reviewsSection">' +
      '<h2>Đánh giá sản phẩm</h2><p class="u-muted">Đang tải đánh giá...</p></section>' +
      '<section class="section" id="questionsSection">' +
      '<h2>Hỏi đáp sản phẩm</h2><p class="u-muted">Đang tải hỏi đáp...</p></section>';
    renderVariantSelection(p);
    loadReviews(p);
    loadQuestions(p);
    var related = state.data.products.filter(function (x) {
      return x.category === p.category && x.id !== p.id;
    }).slice(0, 4);
    var relBox = el('relatedSection');
    if (relBox && related.length) {
      relBox.innerHTML = '<h2>Sản phẩm liên quan</h2><div class="grid">' +
        related.map(cardHtml).join('') + '</div>';
    }
  }
  /* Đánh giá sản phẩm: danh sách đã duyệt + trung bình sao từ API;
     aggregateRating vào JSON-LD chỉ khi có review thật. Nội dung
     khách viết luôn qua esc() chống XSS. Form gửi chỉ hiện khi
     đăng nhập và có đơn đã giao chứa sản phẩm (server kiểm lại). */
  function starsHtml(rating) {
    var n = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
    return '<span class="review-stars" aria-label="' + n + ' trên 5 sao">' +
      '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n) + '</span>';
  }
  function loadReviews(p) {
    var box = el('reviewsSection');
    if (!box) return;
    call('productReviews', p.id).then(function (r) {
      var count = r.count || 0;
      if (count > 0) productSeo(p, { count: count, average: r.average });
      var html = '<h2>Đánh giá sản phẩm</h2>' + (count > 0
        ? '<p class="review-summary meta-line"><span>' + starsHtml(r.average) + ' <b>' +
          Number(r.average).toLocaleString('vi-VN') + '/5</b></span><span>' + count +
          ' đánh giá đã duyệt</span></p>'
        : '<p class="u-muted">Chưa có đánh giá nào cho sản phẩm này.</p>');
      html += (r.reviews || []).map(function (rv) {
        return '<article class="review"><p>' + starsHtml(rv.rating) +
          ' <b>' + esc(rv.title || 'Đánh giá của khách hàng') + '</b></p>' +
          '<p>' + esc(rv.body || '') + '</p>' +
          '<p class="review-meta meta-line"><span>' + esc(rv.authorName || 'Khách hàng') + '</span>' +
          (rv.createdAt ? '<span>' + esc(String(rv.createdAt).slice(0, 10)) + '</span>' : '') +
          '</p></article>';
      }).join('');
      html += '<div id="reviewFormBox"></div>';
      box.innerHTML = html;
      renderReviewForm(p);
    }).catch(function () {
      box.innerHTML = '<h2>Đánh giá sản phẩm</h2>' +
        '<p class="u-muted">Chưa tải được đánh giá lúc này.</p>';
    });
  }
  function renderReviewForm(p) {
    var box = el('reviewFormBox');
    if (!box) return;
    if (!state.user) {
      box.innerHTML = '<p class="u-muted">Đã mua sản phẩm này? ' +
        '<a href="login.html?next=' + encodeURIComponent(location.pathname + location.search) +
        '">Đăng nhập</a> để gửi đánh giá sau khi đơn được giao.</p>';
      return;
    }
    call('myOrders').then(function (orders) {
      var eligible = (orders || []).filter(function (o) {
        return o.orderStatus === 'delivered' && (o.items || []).some(function (l) {
          return l.id === p.id;
        });
      });
      if (!eligible.length) {
        box.innerHTML = '<p class="u-muted">Đánh giá chỉ dành cho ' +
          'khách có đơn đã giao chứa sản phẩm này.</p>';
        return;
      }
      box.innerHTML = '<h3>Gửi đánh giá của bạn</h3>' +
        '<label for="rvOrder">Đơn hàng đã giao</label><select class="field" id="rvOrder">' +
        eligible.map(function (o) {
          return '<option value="' + esc(o.code) + '">' + esc(o.code) + '</option>';
        }).join('') + '</select>' +
        '<label for="rvRating">Điểm đánh giá</label><select class="field" id="rvRating">' +
        [5, 4, 3, 2, 1].map(function (n) {
          return '<option value="' + n + '">' + n + ' sao</option>';
        }).join('') + '</select>' +
        '<label for="rvTitle">Tiêu đề</label><input class="field" id="rvTitle" maxlength="120">' +
        '<label for="rvBody">Nội dung *</label><textarea class="field" id="rvBody" maxlength="2000"></textarea>' +
        '<div class="msg" id="rvMsg" aria-live="polite"></div>' +
        '<p><button class="btn primary" id="rvSubmit" data-action="submitReview" data-arg="' +
        esc(p.id) + '">Gửi đánh giá</button></p>';
    }).catch(function () { box.innerHTML = ''; });
  }
  /* Hỏi đáp sản phẩm (giai đoạn 9): chỉ câu đã duyệt kèm trả lời
     hiện công khai; form cho khách đăng nhập lẫn vãng lai (tên
     hiển thị), nội dung qua esc() chống XSS, không lộ email/SĐT. */
  function loadQuestions(p) {
    var box = el('questionsSection');
    if (!box) return;
    call('productQuestions', p.id).then(function (r) {
      var html = '<h2>Hỏi đáp sản phẩm</h2>' + ((r.questions || []).length
        ? r.questions.map(function (q) {
            return '<article class="review"><p class="meta-line"><span><b>' +
              esc(q.authorName || 'Khách hàng') + '</b></span><span>' +
              esc(String(q.createdAt || '').slice(0, 10)) + '</span></p>' +
              '<p>' + esc(q.question || '') + '</p>' +
              (q.answer ? '<p class="qa-answer"><b>Shop trả lời:</b> ' +
                esc(q.answer) + '</p>' : '') + '</article>';
          }).join('')
        : '<p class="u-muted">Chưa có câu hỏi nào được duyệt cho sản phẩm này.</p>');
      html += '<h3>Đặt câu hỏi</h3>' +
        (state.user ? '' :
          '<label for="qaName">Tên hiển thị</label>' +
          '<input class="field" id="qaName" maxlength="60">') +
        '<label for="qaBody">Câu hỏi của bạn</label>' +
        '<textarea class="field" id="qaBody" maxlength="1000"></textarea>' +
        '<p class="u-muted u-fs14">Câu hỏi sẽ hiện sau khi shop trả lời và duyệt.</p>' +
        '<div class="msg" id="qaMsg" aria-live="polite"></div>' +
        '<p><button class="btn primary" type="button" id="qaSubmit" ' +
        'data-action="submitQuestion" data-arg="' + esc(p.id) +
        '">Gửi câu hỏi</button></p>';
      box.innerHTML = html;
    }).catch(function () {
      box.innerHTML = '<h2>Hỏi đáp sản phẩm</h2>' +
        '<p class="u-muted">Chưa tải được hỏi đáp lúc này.</p>';
    });
  }
  window.submitQuestion = function (productId) {
    var btn = el('qaSubmit');
    if (btn && btn.disabled) return;
    if (btn) btn.disabled = true;
    call('createQuestion', {
      productId: productId,
      name: el('qaName') ? el('qaName').value : '',
      question: el('qaBody') ? el('qaBody').value : ''
    }).then(function (r) {
      var m = el('qaMsg');
      if (m) { m.className = 'msg ok'; m.textContent = r.message || 'Đã gửi câu hỏi.'; }
      if (el('qaBody')) el('qaBody').value = '';
      window.shopToast('Đã gửi câu hỏi, chờ shop trả lời');
    }).catch(function (e) {
      var m = el('qaMsg');
      if (m) { m.className = 'msg err'; m.textContent = e.message; }
    }).then(function () { if (btn) btn.disabled = false; });
  };
  window.submitReview = function (productId) {
    var btn = el('rvSubmit');
    if (btn && btn.disabled) return;
    if (btn) btn.disabled = true;
    call('createReview', {
      productId: productId,
      orderCode: el('rvOrder') ? el('rvOrder').value : '',
      rating: Number(el('rvRating') ? el('rvRating').value : 5),
      title: el('rvTitle') ? el('rvTitle').value : '',
      body: el('rvBody') ? el('rvBody').value : ''
    }).then(function (r) {
      var m = el('rvMsg');
      if (m) { m.className = 'msg ok'; m.textContent = r.message || 'Đã gửi đánh giá.'; }
      window.shopToast('Đã gửi đánh giá, chờ shop duyệt');
    }).catch(function (e) {
      var m = el('rvMsg');
      if (m) { m.className = 'msg err'; m.textContent = e.message; }
    }).then(function () { if (btn) btn.disabled = false; });
  };
  window.__menkoteSize = function () { return state.selectedSize; };
  window.__menkoteVariant = function () { return state.selectedVariantId; };
  function renderVariantSelection(p) {
    var v = findVariant(p, state.selectedVariantId, state.selectedSize);
    if (!v) return;
    state.selectedVariantId = v.id || '';
    state.selectedSize = v.size || '';
    document.querySelectorAll('#sizePills button').forEach(function (b) {
      var on = b.getAttribute('data-variant') === (v.id || '');
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    });
    var priceHtml = v.flashPrice > 0
      ? '<s>' + fmt(v.price) + '</s>' + fmt(v.flashPrice)
      : (v.compareAt > v.price
        ? '<s>' + fmt(v.compareAt) + '</s>' + fmt(v.price) : fmt(v.price));
    if (el('pdPrice')) el('pdPrice').innerHTML = priceHtml +
      (v.flashPrice > 0 ? '<br>' + flashHtml(v) : '');
    startFlashCountdowns();
    if (el('pdSku')) el('pdSku').textContent = v.sku || p.sku || '';
    var stockEl = el('pdStock');
    if (stockEl) {
      stockEl.textContent = v.stock <= 0 ? 'Hết hàng' : 'Còn ' + v.stock + ' sản phẩm';
      stockEl.classList.toggle('out', v.stock <= 0);
    }
    var qty = el('pdQty');
    if (qty) qty.max = Math.max(1, v.stock);
    ['pdBuy', 'pdStickyBuy'].forEach(function (id) {
      if (el(id)) el(id).disabled = v.stock <= 0;
    });
    if (el('pdSticky')) el('pdSticky').innerHTML = fmt(variantPrice(v)) +
      '<span>' + (v.stock <= 0 ? 'Hết hàng' : 'Còn ' + v.stock) + '</span>';
    var alertBox = el('stockAlertBox');
    if (alertBox) alertBox.classList.toggle('hidden', v.stock > 0);
  }
  window.submitStockAlert = function (productId) {
    var emailEl = el('stockAlertEmail'), msg = el('stockAlertMsg');
    var btn = el('stockAlertBtn');
    var email = emailEl ? emailEl.value.trim() : '';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      if (msg) { msg.className = 'msg err'; msg.textContent = 'Email không hợp lệ.'; }
      return;
    }
    if (btn) btn.disabled = true;
    call('stockAlert', { email: email, productId: productId,
      variantId: state.selectedVariantId || '' })
      .then(function (r) {
        if (msg) { msg.className = 'msg ok'; msg.textContent = r.message || 'Đã đăng ký.'; }
        window.shopToast(r.message || 'Đã đăng ký nhận thông báo');
      })
      .catch(function (e) {
        if (msg) { msg.className = 'msg err'; msg.textContent = e.message; }
      })
      .then(function () { if (btn) btn.disabled = false; });
  };
  window.pickVariant = function (btn, variantId) {
    var p = product(params.get('id') || '') ||
      state.data.products.filter(function (x) {
        return params.get('slug') && x.slug === params.get('slug');
      })[0];
    if (!p) return;
    state.selectedVariantId = variantId;
    var v = findVariant(p, variantId, '');
    state.selectedSize = v ? (v.size || '') : '';
    renderVariantSelection(p);
  };
  window.pickSize = function (btn, size) {
    state.selectedSize = size;
    document.querySelectorAll('#sizePills button').forEach(function (b) {
      b.classList.toggle('on', b === btn);
    });
  };

  /* ---------- Giỏ hàng / thanh toán ---------- */
  function renderCartPage() {
    var lines = el('cartLines');
    if (!lines) return;
    lines.innerHTML = cartLinesHtml(true);
    var totals = el('cartTotals');
    if (totals) totals.innerHTML = totalsHtml();
    var btn = el('toCheckout');
    if (btn) btn.classList.toggle('hidden', !state.cart.length);
    var coupon = el('coupon');
    if (coupon && !coupon.value) coupon.value = sessionStorage.getItem('menkoteCoupon') || '';
  }
  window.saveCoupon = function () {
    var coupon = el('coupon');
    if (coupon) sessionStorage.setItem('menkoteCoupon', coupon.value.trim());
    window.shopToast('Đã lưu mã giảm giá cho bước thanh toán');
  };
  function renderCheckoutSummary() {
    var lines = el('checkoutLines');
    if (!lines) return;
    lines.innerHTML = cartLinesHtml(false);
    var totals = el('checkoutTotals');
    if (totals) totals.innerHTML = totalsHtml();
    refreshPreview();
  }
  /* Tổng cuối do server tính (preview), không tin giá phía trình duyệt. */
  function refreshPreview() {
    var totals = el('checkoutTotals');
    if (!totals || !state.cart.length || state.demo) return;
    call('previewOrder', state.sessionToken, {
      items: state.cart,
      coupon: el('coupon') ? el('coupon').value : '',
      giftCode: el('giftCode') ? el('giftCode').value.trim() : '',
      loyaltyPoints: el('loyaltyPoints') && el('loyaltyPoints').value
        ? Number(el('loyaltyPoints').value) : 0,
      email: el('coEmail') ? el('coEmail').value : '',
      phone: el('coPhone') ? el('coPhone').value : ''
    }).then(function (q) {
      totals.innerHTML =
        '<div><span>Tạm tính (đã gồm giá flash sale nếu có)</span><span>' + fmt(q.subtotal) + '</span></div>' +
        (q.bundleDiscount ? '<div><span>Giảm combo</span><span>-' +
          fmt(q.bundleDiscount) + '</span></div>' : '') +
        (q.discount ? '<div><span>Giảm giá coupon</span><span>-' + fmt(q.discount) + '</span></div>' : '') +
        '<div><span>Giao hàng</span><span>' + (q.shippingFee === 0 ? 'Miễn phí' : fmt(q.shippingFee)) + '</span></div>' +
        (q.loyaltyDiscount ? '<div><span>Đổi ' + q.loyaltyPoints + ' điểm</span><span>-' + fmt(q.loyaltyDiscount) + '</span></div>' : '') +
        (q.giftAmount ? '<div><span>Thẻ quà tặng ••••' + esc(q.giftLast4 || '') + '</span><span>-' + fmt(q.giftAmount) + '</span></div>' : '') +
        '<div class="grand"><span>Tổng thanh toán</span><span>' + fmt(q.total) + '</span></div>' +
        /* Preview thành công ghi đè #checkoutTotals: nối lại gợi
           ý combo như totalsHtml() để gợi ý không biến mất sau
           khi server trả số (nhãn danh mục trong gợi ý mang
           data-cat-id, dịch VI<->EN tại chỗ). */
        bundleHintsHtml();
    }).catch(function (e) {
      totals.innerHTML = totalsHtml() +
        '<p class="msg err u-block">' + esc(e.message) + '</p>';
    });
  }
  var DRAFT_FIELDS = ['coName', 'coPhone', 'coEmail', 'coAddress', 'coNote',
    'coProvince', 'coDistrict', 'coWard'];
  function saveDraft() {
    var draft = {};
    DRAFT_FIELDS.forEach(function (id) { if (el(id)) draft[id] = el(id).value; });
    localStorage.setItem('menkoteCheckoutDraft', JSON.stringify(draft));
  }
  function loadDraft() {
    var draft = {};
    try { draft = JSON.parse(localStorage.getItem('menkoteCheckoutDraft') || '{}'); } catch (e) {}
    DRAFT_FIELDS.forEach(function (id) {
      if (el(id) && draft[id]) el(id).value = draft[id];
      if (el(id)) el(id).addEventListener('input', saveDraft);
    });
  }
  /* Kiểm tra nhanh phía client (server vẫn là nơi quyết định):
     phone Việt Nam 10 số/+84, tỉnh thuộc danh sách dùng chung. */
  function validatePhoneProvinceClient(phone, province) {
    var v = String(phone || '').replace(/[\s.()-]/g, '');
    if (v.indexOf('+84') === 0) v = '0' + v.slice(3);
    else if (/^84\d{9}$/.test(v)) v = '0' + v.slice(2);
    if (!/^0[1-9]\d{8}$/.test(v)) {
      return 'Số điện thoại không hợp lệ: cần số Việt Nam 10 số bắt đầu bằng 0 (hoặc +84).';
    }
    var list = window.MENKOTE_PROVINCES_ALL || window.MENKOTE_PROVINCES || [];
    if (province && list.length && list.indexOf(province) < 0) {
      return 'Tỉnh/thành phố không thuộc danh sách 34 tỉnh/thành hiện hành hoặc 63 tỉnh/thành trước sáp nhập: ' + province;
    }
    return '';
  }
  /* Dropdown tỉnh/thành từ assets/provinces.js: nhóm 34 đơn vị cấp
     tỉnh hiện hành (Nghị quyết 202/2025/QH15) đứng trước, nhóm 63
     tỉnh/thành trước sáp nhập giữ song song để địa chỉ cũ chọn lại
     được; quận/huyện, phường/xã nhập tay. */
  function fillProvinces(selectId, value) {
    var sel = el(selectId);
    if (!sel) return;
    var list34 = window.MENKOTE_PROVINCES_34 || [];
    var list63 = window.MENKOTE_PROVINCES || [];
    function options(list) {
      return list.map(function (name) {
        return '<option value="' + esc(name) + '">' + esc(name) + '</option>';
      }).join('');
    }
    sel.innerHTML = '<option value="">— Chọn tỉnh/thành phố —</option>' +
      (list34.length
        ? '<optgroup label="34 tỉnh/thành hiện hành (từ 01/7/2025)">' +
          options(list34) + '</optgroup>' : '') +
      (list63.length
        ? '<optgroup label="63 tỉnh/thành trước sáp nhập (địa chỉ cũ)">' +
          options(list63) + '</optgroup>' : '');
    if (value) sel.value = value;
  }
  function addressSummary(a) {
    return [a.address, a.ward, a.district, a.province].filter(Boolean).join(', ');
  }
  window.pickSavedAddress = function (id) {
    var a = state.addresses.filter(function (x) { return x.id === id; })[0];
    var saveRow = el('coSaveAddressRow');
    if (saveRow) saveRow.classList.toggle('hidden', !!a || !state.user);
    if (!a) return;
    if (el('coName')) el('coName').value = a.name || '';
    if (el('coPhone')) el('coPhone').value = a.phone || '';
    if (el('coProvince')) el('coProvince').value = a.province || '';
    if (el('coDistrict')) el('coDistrict').value = a.district || '';
    if (el('coWard')) el('coWard').value = a.ward || '';
    if (el('coAddress')) el('coAddress').value = a.address || '';
    saveDraft();
  };
  function loadCheckoutAddresses() {
    if (!state.user) return;
    var saveRow = el('coSaveAddressRow');
    if (saveRow) saveRow.classList.remove('hidden');
    call('listAddresses').then(function (list) {
      state.addresses = list || [];
      var box = el('savedAddressBox'), sel = el('coSavedAddress');
      if (!box || !sel || !state.addresses.length) return;
      box.classList.remove('hidden');
      sel.innerHTML = '<option value="">— Nhập địa chỉ mới —</option>' +
        state.addresses.map(function (a) {
          return '<option value="' + esc(a.id) + '">' +
            esc((a.label || 'Địa chỉ') + (a.isDefault ? ' (mặc định)' : '') +
              ' — ' + a.name + ', ' + addressSummary(a)) + '</option>';
        }).join('');
      var def = state.addresses.filter(function (a) { return a.isDefault; })[0] ||
        state.addresses[0];
      if (def && !el('coAddress').value) {
        sel.value = def.id;
        window.pickSavedAddress(def.id);
      }
    }).catch(function () { /* chưa migration3/API lỗi: nhập tay như cũ */ });
  }
  function initCheckout() {
    renderCheckoutSummary();
    var bank = el('bankInfo');
    if (bank) bank.textContent = state.data.bankInfo || '';
    var coupon = el('coupon');
    if (coupon) {
      coupon.value = sessionStorage.getItem('menkoteCoupon') || '';
      coupon.addEventListener('change', function () {
        sessionStorage.setItem('menkoteCoupon', coupon.value.trim());
        refreshPreview();
      });
    }
    fillProvinces('coProvince');
    loadDraft();
    loadCheckoutAddresses();
    ['giftCode', 'loyaltyPoints'].forEach(function (id) {
      if (el(id)) el(id).addEventListener('change', refreshPreview);
    });
    var loyaltyBox = el('loyaltyBox');
    if (loyaltyBox) {
      if (!state.user) {
        loyaltyBox.innerHTML = '<p class="u-muted u-fs14">Đăng nhập để tích và đổi điểm thưởng.</p>';
      } else if (state.demo) {
        loyaltyBox.innerHTML = '<p class="u-muted u-fs14">Bản xem trước không áp thẻ quà/điểm thật.</p>';
      } else {
        call('myLoyalty').then(function (r) {
          state.loyaltyBalance = r.balance;
          loyaltyBox.innerHTML = '<p class="u-muted u-fs14">Bạn có <b>' +
            Math.max(0, r.balance) + ' điểm</b> (1 điểm = ' +
            fmt(r.config.pointValueVnd) + ', đổi tối đa ' +
            r.config.redeemMaxPercent + '% số tiền còn phải trả).</p>';
        }).catch(function () { loyaltyBox.innerHTML = ''; });
      }
    }
    if (state.user) {
      if (el('coName') && !el('coName').value) el('coName').value = state.user.name || '';
      if (el('coPhone') && !el('coPhone').value) el('coPhone').value = state.user.phone || '';
      if (el('coEmail') && !el('coEmail').value) el('coEmail').value = state.user.email || '';
      if (el('coAddress') && !el('coAddress').value) el('coAddress').value = state.user.address || '';
    }
    if (!state.cart.length) {
      var msg = el('checkoutMsg');
      if (msg) { msg.className = 'msg err'; msg.innerHTML = 'Giỏ hàng trống. <a href="' + catalogLink() + '">Chọn sản phẩm trước</a>.'; }
      var btn = el('checkoutBtn');
      if (btn) btn.disabled = true;
    }
  }
  window.applyCheckoutExtras = function () { refreshPreview(); };
  window.checkout = function () {
    var msg = el('checkoutMsg');
    if (msg) msg.className = 'msg';
    var pay = document.querySelector('input[name="coPay"]:checked');
    var payload = {
      items: state.cart,
      coupon: el('coupon') ? el('coupon').value : '',
      giftCode: el('giftCode') ? el('giftCode').value.trim() : '',
      loyaltyPoints: el('loyaltyPoints') && el('loyaltyPoints').value
        ? Number(el('loyaltyPoints').value) : 0,
      name: el('coName') ? el('coName').value : '',
      phone: el('coPhone') ? el('coPhone').value : '',
      email: el('coEmail') ? el('coEmail').value : '',
      address: el('coAddress') ? el('coAddress').value : '',
      province: el('coProvince') ? el('coProvince').value : '',
      district: el('coDistrict') ? el('coDistrict').value : '',
      ward: el('coWard') ? el('coWard').value : '',
      addressId: el('coSavedAddress') ? el('coSavedAddress').value : '',
      saveAddress: !!(el('coSaveAddress') && el('coSaveAddress').checked),
      paymentMethod: pay ? pay.value : 'cod',
      note: el('coNote') ? el('coNote').value : ''
    };
    var invalid = validatePhoneProvinceClient(payload.phone, payload.province);
    if (invalid && !payload.addressId) {
      if (msg) { msg.className = 'msg err'; msg.textContent = invalid; }
      return;
    }
    var btn = el('checkoutBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Đang đặt hàng...'; }
    call('createOrder', state.sessionToken, payload).then(function (r) {
      state.cart = []; saveCart();
      sessionStorage.removeItem('menkoteCoupon');
      sessionStorage.removeItem('menkoteIdem');
      localStorage.removeItem('menkoteCheckoutDraft');
      renderCheckoutSummary();
      if (msg) {
        msg.className = 'msg ok';
        msg.innerHTML = 'Đặt hàng thành công. Mã đơn <b>' + esc(r.code) + '</b>, tổng <b>' +
          fmt(r.total) + '</b>. Giữ mã đơn và số điện thoại để <a href="track.html">tra trạng thái</a>.';
      }
      if (btn) { btn.disabled = true; btn.textContent = 'Đã đặt hàng'; }
    }).catch(function (e) {
      if (msg) { msg.className = 'msg err'; msg.textContent = e.message; }
      if (btn) { btn.disabled = false; btn.textContent = 'Đặt hàng'; }
    });
  };

  /* ---------- Đăng nhập / đăng ký ---------- */
  var authMode = params.get('mode') === 'register' ? 'register' : 'login';
  window.setAuthMode = function (mode) {
    authMode = mode;
    var reg = mode === 'register';
    if (el('authTitle')) el('authTitle').textContent = reg ? 'Tạo tài khoản' : 'Đăng nhập';
    if (el('tabLogin')) { el('tabLogin').classList.toggle('on', !reg);
      el('tabLogin').setAttribute('aria-pressed', !reg); }
    if (el('tabRegister')) { el('tabRegister').classList.toggle('on', reg);
      el('tabRegister').setAttribute('aria-pressed', reg); }
    if (el('nameRow')) el('nameRow').classList.toggle('hidden', !reg);
    if (el('refRow')) el('refRow').classList.toggle('hidden', !reg);
    if (el('authSubmit')) el('authSubmit').textContent = reg ? 'Đăng ký' : 'Đăng nhập';
    if (el('auPass')) el('auPass').setAttribute('autocomplete', reg ? 'new-password' : 'current-password');
  };
  window.doAuth = function () {
    var payload = {
      name: el('auName') ? el('auName').value : '',
      email: el('auEmail') ? el('auEmail').value : '',
      password: el('auPass') ? el('auPass').value : ''
    };
    if (authMode === 'register' && el('auRef') && el('auRef').value.trim()) {
      payload.referralCode = el('auRef').value.trim();
    }
    payload.cartSessionId = cartSessionId;
    var localWasMirror =
      localStorage.getItem('menkoteCartSynced') === cartFingerprint();
    var localCart = state.cart.slice();
    api('POST', 'auth/' + authMode, payload).then(function (r) {
      saveSession(r.sessionToken, r.user, r.permissions);
      /* Server đã gộp giỏ guest vào tài khoản và trả về r.cart.
         Thay đổi local chưa đồng bộ được (nếu có) gộp nốt theo
         variant, trần theo tồn, rồi đẩy lại lên giỏ tài khoản. */
      if (r.cart) {
        adoptServerCart(r.cart, false);
        if (!localWasMirror && localCart.length) {
          localCart.forEach(function (l) {
            var prod = product(l.id);
            var variant = prod ? findVariant(prod, l.variantId, l.size) : null;
            var line = state.cart.filter(function (x) {
              return x.id === l.id &&
                (x.variantId || '') === (l.variantId || (variant && variant.id) || '');
            })[0];
            if (line) line.qty = Math.min(99, variant ? variant.stock : 99, line.qty + l.qty);
            else state.cart.push(l);
          });
          saveCart(true);
          syncCartToServer();
        }
      }
      var next = params.get('next');
      location.href = next && /^[a-z]+\.html$/.test(next) ? next
        : (can('order.read') ? 'admin.html' : 'account.html');
    }).catch(function (e) {
      var m = el('auMsg');
      if (m) { m.className = 'msg err'; m.textContent = e.message; }
    });
  };
  function initLogin() {
    if (state.user) {
      location.href = can('order.read') ? 'admin.html' : 'account.html';
      return;
    }
    /* Link giới thiệu ?ref=MÃ: mở sẵn tab đăng ký, điền mã. */
    var ref = params.get('ref') || '';
    if (ref) {
      authMode = 'register';
      if (el('auRef')) el('auRef').value = ref;
    }
    window.setAuthMode(authMode);
    var demoBox = el('demoAdminBox');
    if (demoBox && state.demo) demoBox.classList.remove('hidden');
  }
  window.toggleForgot = function () {
    var box = el('forgotBox');
    if (box) box.classList.toggle('hidden');
  };
  window.doForgot = function () {
    var m = el('fgMsg');
    if (state.demo) {
      if (m) { m.className = 'msg err'; m.textContent = 'Bản xem trước không gửi được email đặt lại mật khẩu.'; }
      return;
    }
    api('POST', 'auth/forgot', { email: el('fgEmail') ? el('fgEmail').value : '' })
      .then(function (r) {
        if (m) {
          m.className = 'msg ok';
          m.textContent = r.message + (r.mailConfigured === false
            ? ' Lưu ý: shop chưa nối dịch vụ gửi email nên email có thể chưa tới; liên hệ shop nếu cần hỗ trợ.'
            : '');
        }
      }).catch(function (e) {
        if (m) { m.className = 'msg err'; m.textContent = e.message; }
      });
  };
  function initReset() {
    var token = params.get('token') || '';
    if (!token) {
      var m = el('rsMsg');
      if (m) { m.className = 'msg err'; m.textContent = 'Thiếu mã đặt lại mật khẩu trong liên kết.'; }
      if (el('rsSubmit')) el('rsSubmit').disabled = true;
    }
  }
  window.doReset = function () {
    var m = el('rsMsg');
    var pass = el('rsPass') ? el('rsPass').value : '';
    var pass2 = el('rsPass2') ? el('rsPass2').value : '';
    if (pass !== pass2) {
      if (m) { m.className = 'msg err'; m.textContent = 'Hai mật khẩu không khớp.'; }
      return;
    }
    api('POST', 'auth/reset', { token: params.get('token') || '', password: pass })
      .then(function () {
        if (m) {
          m.className = 'msg ok';
          m.innerHTML = 'Đã đổi mật khẩu. <a href="login.html">Đăng nhập lại</a>.';
        }
        if (el('rsSubmit')) el('rsSubmit').disabled = true;
      }).catch(function (e) {
        if (m) { m.className = 'msg err'; m.textContent = e.message; }
      });
  };
  window.demoAdminLogin = function () {
    saveSession('demo',
      { email: 'admin@menkote.example', name: 'Admin giả định', role: 'admin', phone: '', address: '', emailVerified: true },
      DEMO_PERMS.admin);
    location.href = 'admin.html';
  };

  /* ---------- Tra đơn / tài khoản ---------- */
  var STATUS = { new: 'Mới', confirmed: 'Đã xác nhận', packing: 'Đang đóng gói',
    shipping: 'Đang giao', delivered: 'Đã giao', cancelled: 'Đã hủy' };
  /* Dòng thời gian đơn (giai đoạn 9): nhãn VI/EN từ API, thời
     gian hiển thị theo giờ địa phương của khách; không có dữ
     liệu nội bộ nào trong timeline để lộ. */
  function timelineHtml(o) {
    if (!o.timeline || !o.timeline.length) return '';
    var en = lang === 'en';
    return '<div class="order-timeline"><b>' +
      esc(tr('Tiến trình đơn hàng')) + '</b><ol>' +
      o.timeline.map(function (ev) {
        var when = ev.at ? new Date(ev.at) : null;
        var whenText = when && !isNaN(when.getTime())
          ? when.toLocaleString(en ? 'en-GB' : 'vi-VN',
              { day: '2-digit', month: '2-digit', year: 'numeric',
                hour: '2-digit', minute: '2-digit' })
          : String(ev.at || '');
        return '<li><span class="tl-dot" aria-hidden="true"></span>' +
          '<span>' + esc(en ? (ev.labelEn || ev.labelVi)
            : (ev.labelVi || ev.labelEn)) +
          '</span><time>' + esc(whenText) + '</time></li>';
      }).join('') + '</ol></div>';
  }
  function orderHtml(o) {
    return '<div class="order-box"><span class="meta-line"><span><b data-no-i18n>' + esc(o.code) + '</b></span><span>' +
      esc(tr(STATUS[o.orderStatus] || o.orderStatus)) + '</span><span>' +
      tr(o.paymentStatus === 'paid' ? 'Đã thanh toán' : 'Chưa thanh toán') + '</span></span>' +
      o.items.map(function (i) {
        return '<span class="meta-line"><span>' + esc(i.name) +
          (i.size ? ' (size ' + esc(i.size) + ')' : '') + '</span>' +
          (i.sku ? '<span>SKU ' + esc(i.sku) + '</span>' : '') +
          '<span>× ' + i.qty + '</span></span>';
      }).join('') +
      (o.bundleDiscount ? '<div>Giảm combo: -' + fmt(o.bundleDiscount) + '</div>' : '') +
      (o.discount ? '<div>Giảm giá coupon: -' + fmt(o.discount) + '</div>' : '') +
      (o.loyaltyDiscount ? '<div>Đổi ' + o.loyaltyPointsUsed +
        ' điểm: -' + fmt(o.loyaltyDiscount) + '</div>' : '') +
      (o.giftAmount ? '<div>Thẻ quà tặng ••••' + esc(o.giftLast4 || '') +
        ': -' + fmt(o.giftAmount) + '</div>' : '') +
      (o.loyaltyPointsEarned ? '<div>Đã tích ' + o.loyaltyPointsEarned +
        ' điểm</div>' : '') +
      '<span class="meta-line"><span><b>' + tr('Tổng') + ': ' + fmt(o.total) + '</b></span><span>' +
      esc(o.customerName) + '</span><span>' + esc(o.phone) + '</span></span>' +
      '<div>' + esc(o.address) + '</div>' + timelineHtml(o) + '</div>';
  }
  window.doLookup = function () {
    var msg = el('lkMsg');
    if (msg) msg.className = 'msg';
    call('lookupOrder', el('lkCode') ? el('lkCode').value : '',
         el('lkPhone') ? el('lkPhone').value : '')
      .then(function (o) { if (el('lkResult')) el('lkResult').innerHTML = orderHtml(o); })
      .catch(function (e) {
        if (msg) { msg.className = 'msg err'; msg.textContent = e.message; }
      });
  };
  window.accountTab = function (tab, btn) {
    if (btn) {
      btn.parentNode.querySelectorAll('button').forEach(function (b) {
        b.classList.remove('on'); b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('on');
      btn.setAttribute('aria-pressed', 'true');
    }
    if (el('account-orders')) el('account-orders').classList.toggle('hidden', tab !== 'orders');
    if (el('account-wishlist')) el('account-wishlist').classList.toggle('hidden', tab !== 'wishlist');
    if (el('account-profile')) el('account-profile').classList.toggle('hidden', tab !== 'profile');
    if (el('account-addresses')) el('account-addresses').classList.toggle('hidden', tab !== 'addresses');
    if (el('account-loyalty')) el('account-loyalty').classList.toggle('hidden', tab !== 'loyalty');
    if (el('account-referral')) el('account-referral').classList.toggle('hidden', tab !== 'referral');
    if (tab === 'addresses') loadAddresses();
    if (tab === 'wishlist') loadWishlistPage();
    if (tab === 'loyalty') loadLoyaltyPage();
    if (tab === 'referral') loadReferralPage();
  };
  var LOYALTY_TYPE = { earn: 'Tích điểm', redeem: 'Đổi điểm',
    redeem_refund: 'Hoàn điểm đã đổi', clawback: 'Thu hồi điểm',
    adjust: 'Điều chỉnh', referral_reward: 'Thưởng giới thiệu',
    referral_bonus: 'Điểm chào mừng giới thiệu',
    referral_clawback: 'Thu hồi thưởng giới thiệu',
    referral_bonus_clawback: 'Thu hồi điểm chào mừng' };
  /* Giới thiệu bạn (giai đoạn 9): mã + link chia sẻ, số lượt, điểm
     đã thưởng; không hiện email người được giới thiệu. */
  function loadReferralPage() {
    var box = el('account-referral');
    if (!box) return;
    box.innerHTML = '<p>Đang tải...</p>';
    call('myReferral').then(function (r) {
      var link = location.origin + r.linkPath;
      var statusText = { pending: 'Đang chờ đơn đầu tiên',
        rewarded: 'Đã thưởng', clawed_back: 'Đã thu hồi',
        ineligible: 'Không đủ điều kiện' };
      box.innerHTML = '<p>Mã giới thiệu của bạn</p>' +
        '<p class="loyalty-balance" data-no-i18n>' + esc(r.code) + '</p>' +
        '<label for="refLink">Liên kết giới thiệu</label>' +
        '<div class="u-flex-gap"><input class="field" id="refLink" readonly value="' +
        esc(link) + '">' +
        '<button class="btn indigo" type="button" data-action="copyReferral">' +
        'Sao chép liên kết giới thiệu</button></div>' +
        '<p class="u-muted">Bạn nhận <b>' + r.config.rewardPoints +
        ' điểm</b>, bạn của bạn nhận <b>' + r.config.refereePoints +
        ' điểm</b> khi đơn đầu tiên của bạn ấy được giao thành công' +
        (r.config.minOrderVnd > 0
          ? ' (tiền hàng từ ' + fmt(r.config.minOrderVnd) + ')' : '') +
        '.</p>' +
        '<p class="meta-line"><span>Đã giới thiệu: <b>' + r.referredCount +
        '</b></span><span>Đã thưởng: <b>' + r.rewardedCount +
        '</b></span><span>Điểm đã nhận: <b>' + r.pointsEarned +
        '</b></span></p>' +
        ((r.referrals || []).length
          ? '<div class="table-scroll"><table class="data">' +
            '<tr><th>Ngày đăng ký</th><th>Trạng thái</th><th>Điểm</th></tr>' +
            r.referrals.map(function (x) {
              return '<tr><td>' + esc(String(x.createdAt).slice(0, 10)) +
                '</td><td>' + esc(statusText[x.status] || x.status) +
                '</td><td>' + (x.rewardPoints || 0) + '</td></tr>';
            }).join('') + '</table></div>'
          : '<p>Chưa có lượt giới thiệu nào. Chia sẻ liên kết trên cho bạn bè.</p>');
    }).catch(function (e) { box.textContent = e.message; });
  }
  window.copyReferral = function () {
    var input = el('refLink');
    if (!input) return;
    var done = function () {
      window.shopToast('Đã sao chép liên kết giới thiệu');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(input.value).then(done, function () {
        input.select();
        document.execCommand('copy');
        done();
      });
    } else {
      input.select();
      document.execCommand('copy');
      done();
    }
  };
  function loadLoyaltyPage() {
    var box = el('account-loyalty');
    if (!box) return;
    if (state.demo) {
      box.innerHTML = '<p>Bản xem trước không có điểm thưởng thật.</p>';
      return;
    }
    box.innerHTML = '<p>Đang tải điểm thưởng...</p>';
    call('myLoyalty').then(function (r) {
      box.innerHTML = '<p>Số dư điểm</p><p class="loyalty-balance">' +
        r.balance + ' điểm</p>' +
        '<p class="u-muted">Tích 1 điểm mỗi ' +
        fmt(r.config.earnVndPerPoint) +
        ' tiền hàng đã trả khi đơn giao thành công; đổi 1 điểm = ' +
        fmt(r.config.pointValueVnd) + ', tối đa ' +
        r.config.redeemMaxPercent + '% số tiền còn phải trả.</p>' +
        (r.history.length
          ? '<div class="table-scroll"><table class="data">' +
            '<tr><th>Thời gian</th><th>Loại</th><th>Đơn</th><th>Điểm</th></tr>' +
            r.history.map(function (h) {
              return '<tr><td>' + esc(String(h.createdAt).slice(0, 10)) +
                '</td><td>' + esc(LOYALTY_TYPE[h.type] || h.type) +
                '</td><td>' + esc(h.orderCode || '—') + '</td><td>' +
                (h.points > 0 ? '+' : '') + h.points + '</td></tr>';
            }).join('') + '</table></div>'
          : '<p>Chưa có giao dịch điểm nào.</p>');
    }).catch(function (e) { box.textContent = e.message; });
  }
  function loadWishlistPage() {
    var box = el('account-wishlist');
    if (!box) return;
    box.innerHTML = '<p>Đang tải danh sách yêu thích...</p>';
    loadWishlist().then(function () {
      if (!state.wishlistItems.length) {
        box.innerHTML = '<p>Chưa có sản phẩm yêu thích nào. Bấm nút tim ' +
          'trên thẻ sản phẩm để lưu lại tại đây. <a href="' +
          catalogLink() + '">Xem catalog</a></p>';
        return;
      }
      var inactive = state.wishlistItems.filter(function (i) {
        return i.product.active === false;
      });
      box.innerHTML = (inactive.length
        ? '<p class="u-muted">Đã ngừng bán: ' +
          inactive.map(function (i) { return esc(i.product.name); })
            .join(', ') + '.</p>'
        : '') + '<div class="grid">' +
        state.wishlistItems.map(function (i) {
          return cardHtml(i.product);
        }).join('') + '</div>';
    });
  }
  function initAccount() {
    if (!state.user) { location.href = 'login.html?next=account.html'; return; }
    if (el('accountInfo')) el('accountInfo').innerHTML =
      '<span class="meta-line"><span>' + esc(state.user.email) +
      '</span><span>vai trò <span class="role">' + esc(state.user.role) + '</span></span>' +
      '<span><span class="role">' +
      (state.user.emailVerified ? 'Email đã xác thực' : 'Email chưa xác thực') +
      '</span></span>' +
      (can('order.read') ? '<a href="admin.html">Vào quản trị</a>' : '') + '</span>';
    var verifyBox = el('verifyBanner');
    if (verifyBox) {
      if (state.user.emailVerified) {
        verifyBox.classList.add('hidden');
        verifyBox.innerHTML = '';
      } else {
        verifyBox.classList.remove('hidden');
        verifyBox.innerHTML = '<b>Email chưa xác thực.</b> ' +
          'Mở liên kết xác thực đã gửi tới ' + esc(state.user.email) +
          ' (hạn 24 giờ), hoặc gửi lại liên kết mới. ' +
          '<button class="btn small indigo" type="button" id="resendVerifyBtn" ' +
          'data-action="resendVerification">Gửi lại email xác thực</button>' +
          '<div class="msg" id="verifyMsg" aria-live="polite"></div>';
      }
    }
    if (el('pfName')) el('pfName').value = state.user.name || '';
    if (el('pfPhone')) el('pfPhone').value = state.user.phone || '';
    if (el('pfAddress')) el('pfAddress').value = state.user.address || '';
    call('myOrders', state.sessionToken).then(function (list) {
      if (el('account-orders')) el('account-orders').innerHTML =
        list.length ? list.map(orderHtml).join('') : '<p>Chưa có đơn nào. <a href="' + catalogLink() + '">Xem catalog</a></p>';
    }).catch(function (e) {
      if (el('account-orders')) el('account-orders').textContent = e.message;
    });
  }
  window.resendVerification = function () {
    var btn = el('resendVerifyBtn'), m = el('verifyMsg');
    var email = state.user ? state.user.email
      : (el('vfEmail') ? el('vfEmail').value : '');
    if (state.demo) {
      if (m) { m.className = 'msg err';
        m.textContent = 'Bản xem trước không gửi được email xác thực.'; }
      return;
    }
    if (btn) btn.disabled = true;
    call('resendVerification', email).then(function (r) {
      if (m) {
        m.className = 'msg ok';
        m.textContent = r.message + (r.mailConfigured === false
          ? ' Lưu ý: shop chưa nối dịch vụ gửi email nên email có thể chưa tới; liên kết sẽ được gửi khi shop cấu hình xong.'
          : '');
      }
    }).catch(function (e) {
      if (m) { m.className = 'msg err'; m.textContent = e.message; }
    }).then(function () { if (btn) btn.disabled = false; });
  };
  /* Trang verify.html: mở link trong email -> xác thực ngay; link
     hết hạn/đã dùng thì hiện form gửi lại theo email. */
  function initVerify() {
    var token = params.get('token') || '';
    var m = el('vfMsg');
    if (!token) {
      if (m) { m.className = 'msg err';
        m.textContent = 'Thiếu mã xác thực trong liên kết. Nhập email để gửi lại liên kết mới.'; }
      return;
    }
    if (state.demo) {
      if (m) { m.className = 'msg err';
        m.textContent = 'Bản xem trước không xác thực được email.'; }
      return;
    }
    call('verifyEmail', token).then(function (r) {
      if (state.user) state.user.emailVerified = true;
      if (m) { m.className = 'msg ok'; m.textContent = r.message; }
      var resend = el('vfResendBox');
      if (resend) resend.classList.add('hidden');
    }).catch(function (e) {
      if (m) { m.className = 'msg err'; m.textContent = e.message; }
    });
  }
  /* ---------- Địa chỉ đã lưu (tài khoản) ---------- */
  function loadAddresses() {
    fillProvinces('adProvince', el('adProvince') ? el('adProvince').value : '');
    var box = el('addressList');
    call('listAddresses').then(function (list) {
      state.addresses = list || [];
      if (!box) return;
      box.innerHTML = state.addresses.length
        ? state.addresses.map(function (a) {
            return '<div class="order-box"><b>' + esc(a.label || 'Địa chỉ') + '</b>' +
              (a.isDefault ? ' <span class="role">mặc định</span>' : '') + '<br>' +
              '<span class="meta-line"><span>' + esc(a.name) + '</span><span>' +
              esc(a.phone) + '</span></span><div>' + esc(addressSummary(a)) + '</div>' +
              '<p class="u-actions-row">' +
              '<button class="btn small" type="button" data-action="editAddress" data-arg="' + esc(a.id) + '">Sửa</button>' +
              (a.isDefault ? '' :
                '<button class="btn small" type="button" data-action="makeDefaultAddress" data-arg="' + esc(a.id) + '">Đặt mặc định</button>') +
              '<button class="btn small" type="button" data-action="removeAddress" data-arg="' + esc(a.id) + '">Xóa</button></p></div>';
          }).join('')
        : '<p>Chưa có địa chỉ đã lưu. Thêm địa chỉ ở form dưới để thanh toán nhanh hơn.</p>';
    }).catch(function (e) {
      if (box) box.innerHTML = '<div class="msg err u-block">' + esc(e.message) + '</div>';
    });
  }
  window.resetAddressForm = function () {
    ['adId', 'adLabel', 'adName', 'adPhone', 'adDistrict', 'adWard', 'adAddress']
      .forEach(function (id) { if (el(id)) el(id).value = ''; });
    fillProvinces('adProvince');
    if (el('adDefault')) el('adDefault').checked = false;
    if (el('addressFormTitle')) el('addressFormTitle').textContent = 'Thêm địa chỉ';
  };
  window.editAddress = function (id) {
    var a = state.addresses.filter(function (x) { return x.id === id; })[0];
    if (!a) return;
    if (el('adId')) el('adId').value = a.id;
    if (el('adLabel')) el('adLabel').value = a.label || '';
    if (el('adName')) el('adName').value = a.name || '';
    if (el('adPhone')) el('adPhone').value = a.phone || '';
    fillProvinces('adProvince', a.province || '');
    if (el('adDistrict')) el('adDistrict').value = a.district || '';
    if (el('adWard')) el('adWard').value = a.ward || '';
    if (el('adAddress')) el('adAddress').value = a.address || '';
    if (el('adDefault')) el('adDefault').checked = !!a.isDefault;
    if (el('addressFormTitle')) el('addressFormTitle').textContent = 'Sửa địa chỉ';
  };
  window.saveAddress = function () {
    var id = el('adId') ? el('adId').value : '';
    var data = {
      label: el('adLabel') ? el('adLabel').value : '',
      name: el('adName') ? el('adName').value : '',
      phone: el('adPhone') ? el('adPhone').value : '',
      province: el('adProvince') ? el('adProvince').value : '',
      district: el('adDistrict') ? el('adDistrict').value : '',
      ward: el('adWard') ? el('adWard').value : '',
      address: el('adAddress') ? el('adAddress').value : '',
      isDefault: !!(el('adDefault') && el('adDefault').checked)
    };
    var m = el('addressMsg');
    var invalid = validatePhoneProvinceClient(data.phone, data.province);
    if (invalid) {
      if (m) { m.className = 'msg err'; m.textContent = invalid; }
      return;
    }
    (id ? call('updateAddress', id, data) : call('createAddress', data))
      .then(function (r) {
        if (m) { m.className = 'msg ok'; m.textContent = (r && r.message) || 'Đã lưu địa chỉ.'; }
        window.resetAddressForm();
        loadAddresses();
      }).catch(function (e) {
        if (m) { m.className = 'msg err'; m.textContent = e.message; }
      });
  };
  window.makeDefaultAddress = function (id) {
    call('defaultAddress', id).then(loadAddresses).catch(function (e) {
      var m = el('addressMsg');
      if (m) { m.className = 'msg err'; m.textContent = e.message; }
    });
  };
  window.removeAddress = function (id) {
    if (!window.confirm('Xóa địa chỉ này?')) return;
    call('deleteAddress', id).then(function () {
      window.resetAddressForm();
      loadAddresses();
    }).catch(function (e) {
      var m = el('addressMsg');
      if (m) { m.className = 'msg err'; m.textContent = e.message; }
    });
  };
  window.saveProfile = function () {
    call('updateProfile', state.sessionToken, {
      name: el('pfName') ? el('pfName').value : '',
      phone: el('pfPhone') ? el('pfPhone').value : '',
      address: el('pfAddress') ? el('pfAddress').value : ''
    }).then(function () {
      var m = el('profileMsg');
      if (m) { m.className = 'msg ok'; m.textContent = 'Đã lưu hồ sơ.'; }
    }).catch(function (e) {
      var m = el('profileMsg');
      if (m) { m.className = 'msg err'; m.textContent = e.message; }
    });
  };

  /* ---------- Quản trị ---------- */
  function initAdmin() {
    if (!state.user) { location.href = 'login.html?next=admin.html'; return; }
    if (!can('order.read')) { location.href = 'account.html'; return; }
    var tabs = [];
    if (can('report.read')) tabs.push(['dashboard', 'Tổng quan']);
    if (can('report.read')) tabs.push(['reports', 'Báo cáo']);
    if (can('order.read')) tabs.push(['orders', 'Đơn hàng']);
    if (can('product.write')) tabs.push(['products', 'Sản phẩm']);
    if (can('category.write')) tabs.push(['categories', 'Danh mục catalog']);
    if (can('review.moderate')) tabs.push(['reviews', 'Đánh giá']);
    if (can('question.moderate')) tabs.push(['questions', 'Hỏi đáp']);
    if (can('giftcard.write')) tabs.push(['giftcards', 'Thẻ quà tặng']);
    if (can('promotion.write')) tabs.push(['flashsales', 'Flash sale']);
    if (can('promotion.write')) tabs.push(['bundles', 'Combo']);
    if (can('user.read')) tabs.push(['referrals', 'Giới thiệu bạn']);
    if (can('user.read')) tabs.push(['users', 'Tài khoản và vai trò']);
    if (state.user.role === 'owner' || state.user.role === 'admin') tabs.push(['settings', 'Cài đặt']);
    var box = el('adminTabs');
    if (box) box.innerHTML = tabs.map(function (t, i) {
      return '<button type="button" class="' + (i === 0 ? 'on' : '') + '" aria-pressed="' + (i === 0) + '" data-action="adminTab" data-arg="' + esc(t[0]) + '">' + t[1] + '</button>';
    }).join('');
    if (tabs.length) window.adminTab(tabs[0][0], document.querySelector('#adminTabs button'));
  }
  function stat(l, n) { return '<div class="stat"><div class="n">' + n + '</div><div class="l">' + l + '</div></div>'; }
  function errInto(body) {
    return function (e) {
      body.innerHTML = '<div class="msg err u-block">' + esc(e.message) + '</div>';
    };
  }
  window.adminTab = function (tab, btn) {
    if (btn) {
      btn.parentNode.querySelectorAll('button').forEach(function (b) {
        b.classList.remove('on'); b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('on');
      btn.setAttribute('aria-pressed', 'true');
    }
    var body = el('adminBody');
    if (!body) return;
    body.innerHTML = '<p>Đang tải...</p>';
    if (tab === 'dashboard') call('adminDashboard', state.sessionToken).then(function (d) {
      body.innerHTML = '<div class="stat-grid">' +
        stat('Đơn hàng', d.orderCount) + stat('Doanh thu hôm nay', fmt(d.todayRevenue)) +
        stat('Doanh thu lũy kế', fmt(d.revenue)) + '</div>' +
        '<h3>Đơn theo trạng thái</h3><p class="meta-line">' + Object.keys(d.byStatus).map(function (k) {
          return '<span>' + esc(STATUS[k] || k) + ': ' + d.byStatus[k] + '</span>';
        }).join('') + '</p>' +
        '<h3>Sắp hết hàng (tồn ≤ ' + (d.lowStockThreshold == null ? 3 : d.lowStockThreshold) + ')</h3>' +
        ((d.lowStockVariants && d.lowStockVariants.length)
          ? '<div class="table-scroll"><table class="data"><tr><th>Sản phẩm</th><th>SKU</th><th>Size</th><th>Tồn</th></tr>' +
            d.lowStockVariants.map(function (v) {
              return '<tr><td>' + esc(v.productName) + '</td><td>' + esc(v.sku) +
                '</td><td>' + esc(v.size || 'Mặc định') + '</td><td>' + v.stock + '</td></tr>';
            }).join('') + '</table></div>'
          : (d.lowStock.length
            ? '<div class="table-scroll"><table class="data"><tr><th>Sản phẩm</th><th>Tồn</th></tr>' +
              d.lowStock.map(function (p) {
                return '<tr><td>' + esc(p.name) + '</td><td>' + p.stock + '</td></tr>';
              }).join('') + '</table></div>'
            : '<p>Không có variant nào tồn thấp theo ngưỡng hiện tại.</p>')) +
        '<p class="u-muted">Đổi ngưỡng cảnh báo tồn thấp ở tab Cài đặt (lowStockThreshold).</p>';
    }).catch(errInto(body));
    if (tab === 'reports') {
      body.innerHTML = '<p class="u-flex-wrap">' +
        '<label class="u-m0">Khoảng thời gian ' +
        '<select id="reportDays" data-change-action="loadAdminReport">' +
        '<option value="7">7 ngày</option>' +
        '<option value="30" selected>30 ngày</option>' +
        '<option value="90">90 ngày</option>' +
        '<option value="365">365 ngày</option></select></label>' +
        '<label class="u-m0" for="exportFrom">Từ ngày ' +
        '<input class="field u-date-field" type="date" id="exportFrom"></label>' +
        '<label class="u-m0" for="exportTo">Đến ngày ' +
        '<input class="field u-date-field" type="date" id="exportTo"></label>' +
        '<button class="btn indigo" type="button" data-action="exportOrdersCsv">' +
        'Xuất đơn hàng CSV</button></p>' +
        '<p class="u-muted u-mt0">Để trống ngày để xuất toàn bộ đơn; ' +
        'có ngày thì chỉ xuất đơn tạo trong khoảng đó (gồm cả hai đầu).</p>' +
        '<div class="msg" id="reportMsg" aria-live="polite"></div>' +
        '<div id="adminReport"><p>Đang tải báo cáo...</p></div>';
      window.loadAdminReport(30);
    }
    if (tab === 'orders') call('adminListOrders', state.sessionToken).then(function (list) {
      body.innerHTML = list.length
        ? '<div class="table-scroll"><table class="data"><tr><th>Mã đơn</th><th>Khách</th><th>Tổng</th><th>Trạng thái</th><th>Thanh toán</th></tr>' +
          list.map(function (o) {
            return '<tr><td><b>' + esc(o.code) + '</b><br>' + esc(String(o.createdAt).slice(0, 10)) + '</td>' +
              '<td>' + esc(o.customerName) + '<br>' + esc(o.phone) + '<br>' + esc(o.customerEmail || '') + '</td>' +
              '<td>' + fmt(o.total) + '</td>' +
              '<td><select aria-label="Trạng thái đơn ' + esc(o.code) + '" data-change-action="updateOrderStatus" data-arg="' + esc(o.code) + '">' +
              Object.keys(STATUS).map(function (s) {
                return '<option value="' + s + '"' + (s === o.orderStatus ? ' selected' : '') + '>' + STATUS[s] + '</option>';
              }).join('') + '</select></td>' +
              '<td><select aria-label="Thanh toán đơn ' + esc(o.code) + '" data-change-action="updateOrderPayment" data-arg="' + esc(o.code) + '">' +
              '<option value="unpaid"' + (o.paymentStatus !== 'paid' ? ' selected' : '') + '>Chưa thanh toán</option>' +
              '<option value="paid"' + (o.paymentStatus === 'paid' ? ' selected' : '') + '>Đã thanh toán</option></select>' +
              (((o.total === 0 && o.paymentStatus === 'paid') ||
                o.orderStatus === 'cancelled' ||
                o.paymentStatus === 'refunded') &&
               (o.giftAmount > 0 || o.loyaltyPointsUsed > 0 ||
                o.loyaltyPointsEarned > 0) && can('giftcard.write')
                ? '<br><button class="btn small" type="button" data-action="refundOrderExtras" data-arg="' +
                  esc(o.code) + '">Hoàn thẻ/điểm</button>' : '') +
              '</td></tr>';
          }).join('') + '</table></div>'
        : '<p>Chưa có đơn.</p>';
    }).catch(errInto(body));
    if (tab === 'products') {
      body.innerHTML = '<p><button class="btn primary" data-action="editProduct">Thêm sản phẩm</button></p>' +
        '<div class="panel-box u-mb24">' +
        '<h2>Nhập sản phẩm từ CSV</h2>' +
        '<p class="u-muted u-mt0">Header: ' +
        '<code>name,sku,category,price,sale_price,stock,size,brand,image,description</code>. ' +
        'category dùng mã hoặc slug danh mục (vd bogu). Khớp SKU không phân biệt hoa/thường. ' +
        'Dòng đúng vào, dòng lỗi báo theo số dòng và không chặn dòng đúng (không rollback toàn file).</p>' +
        '<label for="importMode">Chế độ nhập</label>' +
        '<select class="field" id="importMode">' +
        '<option value="create">create — chỉ tạo mới, SKU đã có là lỗi</option>' +
        '<option value="update">update — chỉ cập nhật theo SKU, ô trống giữ nguyên, sale_price 0 xóa khuyến mãi</option>' +
        '<option value="upsert">upsert — đã có thì cập nhật, chưa có thì tạo mới</option>' +
        '</select>' +
        '<label for="importFile">Chọn file CSV</label>' +
        '<input class="field" id="importFile" type="file" accept=".csv,text/csv">' +
        '<label for="importCsvText">Hoặc dán nội dung CSV</label>' +
        '<textarea class="field csv-input" id="importCsvText" rows="6" ' +
        'placeholder="name,sku,category,price,sale_price,stock,size,brand,image,description"></textarea>' +
        '<p><button class="btn indigo" type="button" id="importBtn" ' +
        'data-action="importProductsCsv">Nhập CSV</button></p>' +
        '<div id="importResult" aria-live="polite"></div>' +
        '<h3>Xuất sản phẩm CSV</h3>' +
        '<p class="u-muted">Mỗi variant một dòng, đúng header nhập CSV để sửa rồi nhập lại bằng update/upsert. ' +
        'Để trống ngày để xuất toàn bộ.</p>' +
        '<p class="u-flex-wrap">' +
        '<label class="u-m0" for="exportProdFrom">Từ ngày ' +
        '<input class="field u-date-field" type="date" id="exportProdFrom"></label>' +
        '<label class="u-m0" for="exportProdTo">Đến ngày ' +
        '<input class="field u-date-field" type="date" id="exportProdTo"></label>' +
        '<button class="btn indigo" type="button" data-action="exportProductsCsv">Xuất sản phẩm CSV</button></p>' +
        '<div class="msg" id="exportProdMsg" aria-live="polite"></div></div>' +
        '<div class="table-scroll"><table class="data"><tr><th>SKU</th><th>Tên</th><th>Danh mục</th><th>Giá</th><th>Tồn</th><th></th></tr>' +
        state.data.products.map(function (p) {
          return '<tr><td>' + esc(p.sku) + '</td><td>' + esc(p.name) + '</td><td data-no-i18n>' + esc(catName(p.category)) + '</td>' +
            '<td>' + fmt(eff(p)) + '</td><td>' + p.stock + '</td>' +
            '<td><button class="btn small" data-action="editProduct" data-arg="' + esc(p.id) + '">Sửa</button></td></tr>';
        }).join('') + '</table></div>';
    }
    if (tab === 'categories') {
      body.innerHTML = '<p><button class="btn primary" data-action="editCategory">Thêm hạng mục catalog</button></p>' +
        '<div class="table-scroll"><table class="data"><tr><th>Mã</th><th>Tên hạng mục</th><th>Thứ tự</th><th>Số sản phẩm</th><th></th></tr>' +
        state.data.categories.map(function (c) {
          return '<tr><td>' + esc(c.id) + '</td><td data-no-i18n>' + esc(c.name) + '</td><td>' + (c.sort || '') + '</td>' +
            '<td>' + catCount(c.id) + '</td>' +
            '<td><button class="btn small" data-action="editCategory" data-arg="' + esc(c.id) + '">Sửa</button></td></tr>';
        }).join('') + '</table></div>';
    }
    if (tab === 'users') call('adminListUsers', state.sessionToken).then(function (list) {
      body.innerHTML = '<p>Người dùng xuất hiện sau khi đăng ký tài khoản. Chỉ owner cấp được admin/owner.</p>' +
        '<div class="table-scroll"><table class="data"><tr><th>Email</th><th>Tên</th><th>Email xác thực</th><th>Vai trò</th><th>Trạng thái</th><th></th></tr>' +
        list.map(function (u, i) {
          return '<tr><td>' + esc(u.email) + '</td><td>' + esc(u.name) + '</td>' +
            '<td><span class="role">' +
            (u.emailVerified ? 'Đã xác thực' : 'Chưa xác thực') + '</span></td>' +
            '<td><select id="role-' + i + '" aria-label="Vai trò của ' + esc(u.email) + '">' +
            ['owner', 'admin', 'sales', 'warehouse', 'accountant', 'customer'].map(function (r) {
              return '<option' + (r === u.role ? ' selected' : '') + '>' + r + '</option>';
            }).join('') + '</select></td>' +
            '<td><select id="st-' + i + '" aria-label="Trạng thái của ' + esc(u.email) + '"><option value="active"' + (u.status !== 'blocked' ? ' selected' : '') + '>active</option>' +
            '<option value="blocked"' + (u.status === 'blocked' ? ' selected' : '') + '>blocked</option></select></td>' +
            '<td><button class="btn small" data-action="setRole" data-arg="' + esc(u.email) + '" data-arg2="' + i + '">Lưu</button></td></tr>';
        }).join('') + '</table></div>';
    }).catch(errInto(body));
    if (tab === 'reviews') {
      body.innerHTML = '<p><label class="u-inline">Trạng thái ' +
        '<select id="rvStatusFilter" data-change-action="loadAdminReviews">' +
        '<option value="pending">Chờ duyệt</option>' +
        '<option value="approved">Đã duyệt</option>' +
        '<option value="rejected">Đã từ chối</option>' +
        '<option value="all">Tất cả</option></select></label></p>' +
        '<div id="adminReviews"><p>Đang tải...</p></div>';
      window.loadAdminReviews('pending');
    }
    if (tab === 'giftcards') {
      body.innerHTML = '<div class="panel-box u-mb24"><h2>Phát hành thẻ quà tặng</h2>' +
        '<p class="u-muted u-mt0">Mã thẻ chỉ hiện đúng một lần khi phát hành; ' +
        'hệ thống chỉ lưu mã băm SHA-256, không xem lại được mã gốc.</p>' +
        '<label for="gcAmount">Mệnh giá (VND) *</label>' +
        '<input class="field" id="gcAmount" type="number" min="1" placeholder="vd: 500000">' +
        '<label for="gcExpires">Hạn dùng (giờ Việt Nam, để trống = không hạn)</label>' +
        '<input class="field" id="gcExpires" type="date">' +
        '<label for="gcNote">Ghi chú</label>' +
        '<input class="field" id="gcNote" maxlength="200">' +
        '<p><button class="btn primary" type="button" data-action="issueGiftCard">Phát hành thẻ</button></p>' +
        '<div id="gcIssued" aria-live="polite"></div></div>' +
        '<div id="gcList"><p>Đang tải danh sách thẻ...</p></div>';
      loadGiftCards();
    }
    if (tab === 'flashsales') {
      body.innerHTML = '<div class="panel-box u-mb24"><h2>Tạo / sửa flash sale</h2>' +
        '<p class="u-muted u-mt0">Thời gian nhập theo giờ Việt Nam (Asia/Ho_Chi_Minh), ' +
        'server lưu UTC và tính giá theo khung giờ đó. Chọn đúng một: giá cố định hoặc % giảm. ' +
        'Để trống variant = áp mọi size của sản phẩm.</p>' +
        '<input type="hidden" id="fsId">' +
        '<label for="fsProduct">Sản phẩm *</label><select class="field" id="fsProduct" data-change-action="flashProductChange">' +
        state.data.products.map(function (prod) {
          return '<option value="' + esc(prod.id) + '">' + esc(prod.name) + '</option>';
        }).join('') + '</select>' +
        '<label for="fsVariant">Variant (mọi size hoặc một size)</label>' +
        '<select class="field" id="fsVariant"></select>' +
        '<label for="fsSalePrice">Giá flash cố định (VND)</label>' +
        '<input class="field" id="fsSalePrice" type="number" min="0" placeholder="Để trống nếu dùng % giảm">' +
        '<label for="fsPercent">Hoặc giảm (%)</label>' +
        '<input class="field" id="fsPercent" type="number" min="0" max="99" placeholder="1-99">' +
        '<label for="fsStarts">Bắt đầu (giờ Việt Nam) *</label>' +
        '<input class="field" id="fsStarts" type="datetime-local">' +
        '<label for="fsEnds">Kết thúc (giờ Việt Nam) *</label>' +
        '<input class="field" id="fsEnds" type="datetime-local">' +
        '<label class="check"><input type="checkbox" id="fsActive" checked> Đang bật</label>' +
        '<p><button class="btn primary" type="button" data-action="saveFlashSale">Lưu flash sale</button></p>' +
        '<div class="msg" id="fsMsg" aria-live="polite"></div></div>' +
        '<div id="fsList"><p>Đang tải flash sale...</p></div>';
      window.flashProductChange();
      loadFlashSales();
    }
    if (tab === 'questions') {
      body.innerHTML = '<p><label class="u-inline">Trạng thái ' +
        '<select id="qaStatusFilter" data-change-action="loadAdminQuestions">' +
        '<option value="pending">Chờ duyệt</option>' +
        '<option value="approved">Đã duyệt</option>' +
        '<option value="rejected">Đã từ chối</option>' +
        '<option value="all">Tất cả</option></select></label></p>' +
        '<div id="adminQuestions"><p>Đang tải...</p></div>';
      window.loadAdminQuestions('pending');
    }
    if (tab === 'bundles') {
      var sideOptions = function (prefix) {
        return '<label for="' + prefix + 'Type">Loại</label>' +
          '<select class="field" id="' + prefix + 'Type">' +
          '<option value="category">Danh mục</option>' +
          '<option value="product">Sản phẩm</option></select>' +
          '<label for="' + prefix + 'Id">Danh mục / sản phẩm</label>' +
          '<select class="field" id="' + prefix + 'Id">' +
          state.data.categories.map(function (c) {
            return '<option value="' + esc(c.id) + '" data-kind="category">Danh mục: ' + esc(c.name) + '</option>';
          }).join('') +
          state.data.products.map(function (prod) {
            return '<option value="' + esc(prod.id) + '" data-kind="product">Sản phẩm: ' + esc(prod.name) + '</option>';
          }).join('') + '</select>';
      };
      body.innerHTML = '<div class="panel-box u-mb24"><h2>Tạo / sửa combo mua kèm</h2>' +
        '<p class="u-muted u-mt0">Đủ cặp hai phía trong giỏ thì giảm theo bộ; ' +
        'thứ tự giảm flash → combo → coupon → giao hàng → điểm → thẻ quà. ' +
        'Chọn đúng loại khớp mục đã chọn ở mỗi phía. Thời gian theo giờ Việt Nam, để trống = không giới hạn.</p>' +
        '<input type="hidden" id="bdId">' +
        '<label for="bdName">Tên combo</label><input class="field" id="bdName" maxlength="120">' +
        '<h3>Phía trái</h3>' + sideOptions('bdLeft') +
        '<label for="bdMinLeft">Số lượng tối thiểu phía trái</label>' +
        '<input class="field" id="bdMinLeft" type="number" min="1" value="1">' +
        '<h3>Phía phải</h3>' + sideOptions('bdRight') +
        '<label for="bdMinRight">Số lượng tối thiểu phía phải</label>' +
        '<input class="field" id="bdMinRight" type="number" min="1" value="1">' +
        '<label for="bdDiscountType">Loại giảm</label>' +
        '<select class="field" id="bdDiscountType">' +
        '<option value="percent">Phần trăm (%)</option>' +
        '<option value="fixed">Số tiền cố định (VND/bộ)</option></select>' +
        '<label for="bdDiscountValue">Giá trị giảm *</label>' +
        '<input class="field" id="bdDiscountValue" type="number" min="1">' +
        '<label for="bdMaxDiscount">Giảm tối đa mỗi bộ (0 = không trần)</label>' +
        '<input class="field" id="bdMaxDiscount" type="number" min="0" value="0">' +
        '<label for="bdPriority">Độ ưu tiên (cao xét trước)</label>' +
        '<input class="field" id="bdPriority" type="number" value="0">' +
        '<label for="bdStarts">Bắt đầu (giờ Việt Nam)</label>' +
        '<input class="field" id="bdStarts" type="datetime-local">' +
        '<label for="bdEnds">Kết thúc (giờ Việt Nam)</label>' +
        '<input class="field" id="bdEnds" type="datetime-local">' +
        '<label class="check"><input type="checkbox" id="bdActive" checked> Đang bật</label>' +
        '<p><button class="btn primary" type="button" data-action="saveBundleRule">Lưu combo</button></p>' +
        '<div class="msg" id="bdMsg" aria-live="polite"></div></div>' +
        '<div id="bdList"><p>Đang tải combo...</p></div>';
      loadBundleRulesAdmin();
    }
    if (tab === 'referrals') {
      body.innerHTML = '<div id="adminReferrals"><p>Đang tải...</p></div>';
      loadAdminReferrals();
    }
    if (tab === 'settings') {
      body.innerHTML = '<div class="u-max560">' +
        settingField('shopName', 'Tên shop', state.data.shopName) +
        settingField('shippingFee', 'Phí giao hàng (VND)', state.data.shippingFee) +
        settingField('freeShipFrom', 'Miễn phí giao từ (VND)', state.data.freeShipFrom) +
        settingField('bankInfo', 'Thông tin chuyển khoản', state.data.bankInfo) +
        settingField('lowStockThreshold', 'Ngưỡng cảnh báo tồn thấp (variant tồn ≤ ngưỡng)', state.data.lowStockThreshold == null ? 3 : state.data.lowStockThreshold) +
        settingField('loyaltyEarnVndPerPoint', 'Tích điểm: VND tiền hàng / 1 điểm (0 = tắt tích)', state.data.loyalty ? state.data.loyalty.earnVndPerPoint : 10000) +
        settingField('loyaltyPointValueVnd', 'Đổi điểm: 1 điểm = VND (0 = tắt đổi)', state.data.loyalty ? state.data.loyalty.pointValueVnd : 1000) +
        settingField('loyaltyRedeemMaxPercent', 'Đổi điểm tối đa % số tiền còn phải trả (0-100)', state.data.loyalty ? state.data.loyalty.redeemMaxPercent : 50) +
        settingField('referralRewardPoints', 'Giới thiệu bạn: điểm cho người giới thiệu', state.data.referral ? state.data.referral.rewardPoints : 50) +
        settingField('referralRefereePoints', 'Giới thiệu bạn: điểm cho người được giới thiệu', state.data.referral ? state.data.referral.refereePoints : 20) +
        settingField('referralMinOrderVnd', 'Giới thiệu bạn: tiền hàng tối thiểu đơn đầu tiên (0 = không ngưỡng)', state.data.referral ? state.data.referral.minOrderVnd : 0) +
        settingField('gaMeasurementId', 'GA measurement ID (G-..., trống = tắt analytics; env GA_MEASUREMENT_ID ưu tiên hơn)', state.data.analytics ? state.data.analytics.gaMeasurementId : '') +
        '<div class="msg" id="setMsg" aria-live="polite"></div>' +
        (can('backup.export')
          ? '<h3>Sao lưu dữ liệu</h3><p class="u-muted">Tải backup ' +
            'JSON các bảng chính (không gồm mật khẩu băm, token phiên hay ' +
            'token đặt lại mật khẩu).</p>' +
            '<p><button class="btn indigo" type="button" data-action="downloadBackup">' +
            'Tải backup JSON</button></p><div class="msg" id="backupMsg" aria-live="polite"></div>'
          : '') +
        '</div>';
    }
  };
  function loadGiftCards() {
    var box = el('gcList');
    if (!box) return;
    if (state.demo) {
      box.innerHTML = '<p>Bản xem trước không phát hành thẻ quà tặng thật.</p>';
      return;
    }
    call('adminListGiftCards', state.sessionToken).then(function (r) {
      box.innerHTML = r.items.length
        ? '<div class="table-scroll"><table class="data">' +
          '<tr><th>Thẻ</th><th>Số dư / mệnh giá</th><th>Trạng thái</th><th>Hạn dùng</th><th>Người phát hành</th><th></th></tr>' +
          r.items.map(function (c) {
            return '<tr><td>••••' + esc(c.last4) +
              (c.note ? '<br>' + esc(c.note) : '') + '</td><td>' +
              fmt(c.balance) + ' / ' + fmt(c.initialAmount) + '</td><td>' +
              esc(c.status) + '</td><td>' + esc(c.expiresAtVn || 'Không hạn') +
              '</td><td>' + esc(c.issuedBy) + '</td><td>' +
              (c.status === 'active'
                ? '<button class="btn small" type="button" data-action="disableGiftCard" data-arg="' +
                  esc(c.id) + '">Vô hiệu</button>' : '') +
              '</td></tr>';
          }).join('') + '</table></div>'
        : '<p>Chưa phát hành thẻ nào.</p>';
    }).catch(errInto(box));
  }
  window.issueGiftCard = function () {
    var box = el('gcIssued');
    if (state.demo) {
      if (box) box.innerHTML = '<div class="msg err u-block">Bản xem trước không phát hành thẻ thật.</div>';
      return;
    }
    call('adminIssueGiftCard', state.sessionToken, {
      amount: Number(v('gcAmount')),
      expiresAt: v('gcExpires'),
      note: v('gcNote')
    }).then(function (r) {
      if (box) box.innerHTML = '<div class="msg ok u-block">' +
        esc(r.message) + '<br><span class="gift-code-once">' +
        esc(r.code) + '</span><span class="meta-line"><span>Mệnh giá ' + fmt(r.amount) + '</span>' +
        (r.expiresAtVn ? '<span>hạn ' + esc(r.expiresAtVn) + '</span>' : '') + '</span></div>';
      loadGiftCards();
    }).catch(function (e) {
      if (box) box.innerHTML = '<div class="msg err u-block">' +
        esc(e.message) + '</div>';
    });
  };
  window.disableGiftCard = function (id) {
    if (!window.confirm('Vô hiệu thẻ quà tặng này? Số dư còn lại sẽ không dùng được nữa.')) return;
    call('adminDisableGiftCard', state.sessionToken, id).then(function () {
      window.shopToast('Đã vô hiệu thẻ quà tặng');
      loadGiftCards();
    }).catch(function (e) { alert(e.message); });
  };
  var flashSalesCache = [];
  function loadFlashSales() {
    var box = el('fsList');
    if (!box) return;
    if (state.demo) {
      box.innerHTML = '<p>Bản xem trước không có flash sale thật.</p>';
      return;
    }
    call('adminListFlashSales', state.sessionToken).then(function (r) {
      flashSalesCache = r.items;
      box.innerHTML = r.items.length
        ? '<div class="table-scroll"><table class="data">' +
          '<tr><th>Sản phẩm</th><th>Giảm</th><th>Khung giờ (Việt Nam)</th><th>Trạng thái</th><th></th></tr>' +
          r.items.map(function (f) {
            return '<tr><td>' + esc(f.productName || f.productId) +
              (f.variantId ? '<br>Variant ' + esc(f.variantId) : '<br>Mọi size') +
              '</td><td>' + (f.salePrice > 0 ? fmt(f.salePrice)
                : ('-' + f.discountPercent + '%')) + '</td><td>' +
              esc(f.startsAtVn) + ' → ' + esc(f.endsAtVn) + '</td><td>' +
              esc(f.status) + '</td><td>' +
              '<button class="btn small" type="button" data-action="editFlashSale" data-arg="' +
              esc(f.id) + '">Sửa</button> ' +
              '<button class="btn small" type="button" data-action="deleteFlashSale" data-arg="' +
              esc(f.id) + '">Xóa</button></td></tr>';
          }).join('') + '</table></div>'
        : '<p>Chưa có flash sale nào.</p>';
    }).catch(errInto(box));
  }
  function toVnLocalInput(iso) {
    if (!iso) return '';
    var parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit',
      hour12: false }).formatToParts(new Date(iso));
    var get = function (t) {
      var part = parts.filter(function (x) { return x.type === t; })[0];
      return part ? part.value : '';
    };
    return get('year') + '-' + get('month') + '-' + get('day') +
      'T' + get('hour') + ':' + get('minute');
  }
  window.flashProductChange = function () {
    var sel = el('fsVariant'), prodSel = el('fsProduct');
    if (!sel || !prodSel) return;
    var prod = product(prodSel.value);
    var vs = prod ? activeVariants(prod) : [];
    sel.innerHTML = '<option value="">Mọi size</option>' + vs.map(function (v) {
      return '<option value="' + esc(v.id) + '">' +
        esc((v.size || 'Mặc định') + (v.sku ? ' (' + v.sku + ')' : '') +
          ' ' + fmt(v.price)) + '</option>';
    }).join('');
  };
  window.editFlashSale = function (id) {
    var f = flashSalesCache.filter(function (x) { return x.id === id; })[0];
    if (!f) return;
    if (el('fsId')) el('fsId').value = f.id;
    if (el('fsProduct')) el('fsProduct').value = f.productId;
    window.flashProductChange();
    if (el('fsVariant')) el('fsVariant').value = f.variantId || '';
    if (el('fsSalePrice')) el('fsSalePrice').value = f.salePrice || '';
    if (el('fsPercent')) el('fsPercent').value = f.discountPercent || '';
    if (el('fsStarts')) el('fsStarts').value = toVnLocalInput(f.startsAt);
    if (el('fsEnds')) el('fsEnds').value = toVnLocalInput(f.endsAt);
    if (el('fsActive')) el('fsActive').checked = f.active;
    window.shopToast('Đang sửa flash sale, lưu để áp dụng');
  };
  window.saveFlashSale = function () {
    var msg = el('fsMsg');
    if (state.demo) {
      if (msg) { msg.className = 'msg err'; msg.textContent = 'Bản xem trước không lưu flash sale thật.'; }
      return;
    }
    call('adminSaveFlashSale', state.sessionToken, {
      id: v('fsId'), productId: v('fsProduct'), variantId: v('fsVariant'),
      salePrice: v('fsSalePrice') ? Number(v('fsSalePrice')) : 0,
      discountPercent: v('fsPercent') ? Number(v('fsPercent')) : 0,
      startsAt: v('fsStarts'), endsAt: v('fsEnds'),
      active: !!(el('fsActive') && el('fsActive').checked)
    }).then(function () {
      if (msg) { msg.className = 'msg ok'; msg.textContent = 'Đã lưu flash sale.'; }
      if (el('fsId')) el('fsId').value = '';
      loadFlashSales();
    }).catch(function (e) {
      if (msg) { msg.className = 'msg err'; msg.textContent = e.message; }
    });
  };
  window.deleteFlashSale = function (id) {
    if (!window.confirm('Xóa flash sale này?')) return;
    call('adminDeleteFlashSale', state.sessionToken, id).then(function () {
      window.shopToast('Đã xóa flash sale');
      loadFlashSales();
    }).catch(function (e) { alert(e.message); });
  };
  /* Hoàn tay thẻ quà/điểm: đơn 0đ đã paid (kể cả delivered) hoặc
     thử lại phần chưa hoàn của đơn đã hủy/đã hoàn tiền. Server
     kiểm quyền giftcard.write + ghi audit; bấm lặp idempotent. */
  window.refundOrderExtras = function (code) {
    if (!window.confirm('Hoàn thẻ quà tặng/điểm cho đơn ' + code + '?')) return;
    call('adminRefundOrderExtras', state.sessionToken, code)
      .then(function (r) {
        window.shopToast(r && r.pending && r.pending.length
          ? 'Còn phần chưa hoàn được: ' + r.pending.join(', ') +
            ' — bấm lại để thử tiếp'
          : 'Đã hoàn thẻ/điểm đơn ' + code);
        initAdmin();
      })
      .catch(function (e) { alert(e.message); });
  };
  window.updateOrder = function (code, patch) {
    call('adminUpdateOrder', state.sessionToken, code, patch)
      .then(function () { window.shopToast('Đã cập nhật đơn ' + code); })
      .catch(function (e) { alert(e.message); initAdmin(); });
  };
  window.setRole = function (email, i) {
    call('adminSetUserRole', state.sessionToken, email,
      el('role-' + i).value, el('st-' + i).value)
      .then(function () { window.shopToast('Đã cập nhật vai trò cho ' + email); })
      .catch(function (e) { alert(e.message); });
  };
  window.loadAdminReviews = function (status) {
    var box = el('adminReviews');
    if (!box) return;
    box.innerHTML = '<p>Đang tải...</p>';
    call('adminListReviews', status).then(function (list) {
      if (!list.length) { box.innerHTML = '<p>Không có đánh giá nào.</p>'; return; }
      box.innerHTML = '<div class="table-scroll"><table class="data">' +
        '<tr><th>Sản phẩm</th><th>Khách / đơn</th><th>Đánh giá</th>' +
        '<th>Trạng thái</th><th></th></tr>' +
        list.map(function (r) {
          return '<tr><td>' + esc(r.productName || r.productId) + '</td>' +
            '<td>' + esc(r.authorName || '') + '<br>' + esc(r.userId) +
            '<br>Đơn ' + esc(r.orderCode) + '</td>' +
            '<td>' + starsHtml(r.rating) + ' <b>' +
            esc(r.title || '') + '</b><br>' + esc(r.body || '') + '</td>' +
            '<td>' + esc(r.status) +
            (r.moderatedBy ? '<br>' + esc(r.moderatedBy) : '') + '</td>' +
            '<td>' +
            (r.status !== 'approved'
              ? '<button class="btn small" data-action="moderateReview" data-arg="' + esc(r.id) +
                '" data-arg2="approved">Duyệt</button> ' : '') +
            (r.status !== 'rejected'
              ? '<button class="btn small" data-action="moderateReview" data-arg="' + esc(r.id) +
                '" data-arg2="rejected">Từ chối</button>' : '') +
            '</td></tr>';
        }).join('') + '</table></div>';
    }).catch(errInto(box));
  };
  window.moderateReview = function (id, status) {
    call('adminModerateReview', id, status).then(function () {
      window.shopToast(status === 'approved' ? 'Đã duyệt đánh giá' : 'Đã từ chối đánh giá');
      var sel = el('rvStatusFilter');
      window.loadAdminReviews(sel ? sel.value : 'pending');
    }).catch(function (e) { alert(e.message); });
  };
  /* Quản trị hỏi đáp (giai đoạn 9, quyền question.moderate). */
  window.loadAdminQuestions = function (status) {
    var box = el('adminQuestions');
    if (!box) return;
    box.innerHTML = '<p>Đang tải...</p>';
    call('adminListQuestions', status).then(function (list) {
      if (!list.length) { box.innerHTML = '<p>Không có câu hỏi nào.</p>'; return; }
      box.innerHTML = list.map(function (q) {
        return '<article class="review"><p class="meta-line"><span><b>' +
          esc(q.productName || q.productId) + '</b></span><span>' +
          esc(q.authorName || 'Khách hàng') +
          (q.userId ? ' (' + esc(q.userId) + ')' : ' (vãng lai)') +
          '</span><span>' + esc(String(q.createdAt || '').slice(0, 10)) +
          '</span><span>' + esc(q.status) + '</span></p>' +
          '<p>' + esc(q.question || '') + '</p>' +
          '<label for="qa-answer-' + esc(q.id) + '">Câu trả lời của shop</label>' +
          '<textarea class="field" id="qa-answer-' + esc(q.id) +
          '" maxlength="2000">' + esc(q.answer || '') + '</textarea>' +
          '<p class="u-actions-row">' +
          '<button class="btn small primary" type="button" data-action="answerQuestion" data-arg="' +
          esc(q.id) + '">Trả lời & duyệt</button>' +
          (q.status !== 'rejected'
            ? '<button class="btn small" type="button" data-action="moderateQuestion" data-arg="' +
              esc(q.id) + '" data-arg2="rejected">Từ chối</button>' : '') +
          (q.status !== 'pending'
            ? '<button class="btn small" type="button" data-action="moderateQuestion" data-arg="' +
              esc(q.id) + '" data-arg2="pending">Đưa về chờ duyệt</button>' : '') +
          '</p></article>';
      }).join('');
    }).catch(errInto(box));
  };
  window.answerQuestion = function (id) {
    var input = el('qa-answer-' + id);
    call('adminModerateQuestion', id,
      { status: 'approved', answer: input ? input.value : '' })
      .then(function () {
        window.shopToast('Đã trả lời và duyệt câu hỏi');
        var sel = el('qaStatusFilter');
        window.loadAdminQuestions(sel ? sel.value : 'pending');
      }).catch(function (e) { alert(e.message); });
  };
  window.moderateQuestion = function (id, status) {
    call('adminModerateQuestion', id, { status: status }).then(function () {
      window.shopToast(status === 'rejected'
        ? 'Đã từ chối câu hỏi' : 'Đã đưa câu hỏi về chờ duyệt');
      var sel = el('qaStatusFilter');
      window.loadAdminQuestions(sel ? sel.value : 'pending');
    }).catch(function (e) { alert(e.message); });
  };
  /* Quản trị combo (giai đoạn 9, quyền promotion.write). */
  var bundleRulesCache = [];
  function loadBundleRulesAdmin() {
    var box = el('bdList');
    if (!box) return;
    call('adminListBundleRules', state.sessionToken).then(function (r) {
      bundleRulesCache = r.items || [];
      box.innerHTML = bundleRulesCache.length
        ? '<div class="table-scroll"><table class="data">' +
          '<tr><th>Combo</th><th>Giảm</th><th>Khung giờ (Việt Nam)</th>' +
          '<th>Trạng thái</th><th></th></tr>' +
          bundleRulesCache.map(function (b) {
            return '<tr><td><b>' + esc(b.name || 'Combo') + '</b><br>' +
              bundleRuleHtml(b) + '</td><td>' +
              (b.discountType === 'percent'
                ? b.discountValue + '%' : fmt(b.discountValue)) +
              '</td><td>' + esc(b.startsAtVn || '—') + ' → ' +
              esc(b.endsAtVn || '—') + '</td><td>' +
              (b.active ? 'Đang bật' : 'Đã tắt') + '</td>' +
              '<td><button class="btn small" type="button" data-action="editBundleRule" data-arg="' +
              esc(b.id) + '">Sửa</button> ' +
              '<button class="btn small" type="button" data-action="deleteBundleRule" data-arg="' +
              esc(b.id) + '">Xóa</button></td></tr>';
          }).join('') + '</table></div>'
        : '<p>Chưa có combo nào.</p>';
    }).catch(errInto(box));
  }
  window.editBundleRule = function (id) {
    var b = bundleRulesCache.filter(function (x) { return x.id === id; })[0];
    if (!b) return;
    if (el('bdId')) el('bdId').value = b.id;
    if (el('bdName')) el('bdName').value = b.name || '';
    if (el('bdLeftType')) el('bdLeftType').value = b.leftType;
    if (el('bdLeftId')) el('bdLeftId').value = b.leftId;
    if (el('bdRightType')) el('bdRightType').value = b.rightType;
    if (el('bdRightId')) el('bdRightId').value = b.rightId;
    if (el('bdMinLeft')) el('bdMinLeft').value = b.minQtyLeft;
    if (el('bdMinRight')) el('bdMinRight').value = b.minQtyRight;
    if (el('bdDiscountType')) el('bdDiscountType').value = b.discountType;
    if (el('bdDiscountValue')) el('bdDiscountValue').value = b.discountValue;
    if (el('bdMaxDiscount')) el('bdMaxDiscount').value = b.maxDiscount;
    if (el('bdPriority')) el('bdPriority').value = b.priority;
    if (el('bdStarts')) el('bdStarts').value = b.startsAt ? toVnLocalInput(b.startsAt) : '';
    if (el('bdEnds')) el('bdEnds').value = b.endsAt ? toVnLocalInput(b.endsAt) : '';
    if (el('bdActive')) el('bdActive').checked = b.active;
    window.shopToast('Đang sửa combo, lưu để áp dụng');
  };
  window.saveBundleRule = function () {
    var sideKind = function (selectId) {
      var sel = el(selectId);
      var opt = sel && sel.options[sel.selectedIndex];
      return opt ? opt.getAttribute('data-kind') : '';
    };
    var payload = {
      id: v('bdId'), name: v('bdName'),
      leftType: sideKind('bdLeftId') || v('bdLeftType'),
      leftId: v('bdLeftId'),
      rightType: sideKind('bdRightId') || v('bdRightType'),
      rightId: v('bdRightId'),
      minQtyLeft: Number(v('bdMinLeft') || 1),
      minQtyRight: Number(v('bdMinRight') || 1),
      discountType: v('bdDiscountType'),
      discountValue: Number(v('bdDiscountValue') || 0),
      maxDiscount: Number(v('bdMaxDiscount') || 0),
      priority: Number(v('bdPriority') || 0),
      startsAt: v('bdStarts'), endsAt: v('bdEnds'),
      active: !!(el('bdActive') && el('bdActive').checked)
    };
    call('adminSaveBundleRule', state.sessionToken, payload).then(function () {
      var m = el('bdMsg');
      if (m) { m.className = 'msg ok'; m.textContent = 'Đã lưu combo.'; }
      if (el('bdId')) el('bdId').value = '';
      loadBundleRulesAdmin();
    }).catch(function (e) {
      var m = el('bdMsg');
      if (m) { m.className = 'msg err'; m.textContent = e.message; }
    });
  };
  window.deleteBundleRule = function (id) {
    if (!window.confirm('Xóa combo này? Đơn đã đặt giữ snapshot giảm giá cũ.')) return;
    call('adminDeleteBundleRule', state.sessionToken, id).then(function () {
      window.shopToast('Đã xóa combo');
      loadBundleRulesAdmin();
    }).catch(function (e) { alert(e.message); });
  };
  /* Quản trị giới thiệu (giai đoạn 9): email người được giới
     thiệu đã che phía server. */
  function loadAdminReferrals() {
    var box = el('adminReferrals');
    if (!box) return;
    call('adminListReferrals').then(function (r) {
      box.innerHTML = '<p class="u-muted">Thưởng ' + r.config.rewardPoints +
        ' điểm cho người giới thiệu, ' + r.config.refereePoints +
        ' điểm cho người được giới thiệu khi đơn đầu tiên delivered' +
        (r.config.minOrderVnd > 0
          ? ' (tiền hàng từ ' + fmt(r.config.minOrderVnd) + ')' : '') +
        '. Đổi mức thưởng ở tab Cài đặt.</p>' +
        ((r.items || []).length
          ? '<div class="table-scroll"><table class="data">' +
            '<tr><th>Mã</th><th>Người giới thiệu</th><th>Người được giới thiệu</th>' +
            '<th>Trạng thái</th><th>Đơn đầu tiên</th><th>Điểm</th></tr>' +
            r.items.map(function (x) {
              return '<tr><td>' + esc(x.code) + '</td><td>' +
                esc(x.referrerEmail) + '</td><td>' +
                esc(x.refereeEmailMasked) + '</td><td>' + esc(x.status) +
                '</td><td>' + esc(x.firstOrderCode || '—') + '</td><td>' +
                x.rewardPoints + ' + ' + x.refereePoints + '</td></tr>';
            }).join('') + '</table></div>'
          : '<p>Chưa có lượt giới thiệu nào.</p>');
    }).catch(errInto(box));
  }
  window.downloadBackup = function () {
    call('adminBackup').then(function (data) {
      var blob = new Blob([JSON.stringify(data, null, 2)],
        { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'kendomart-backup-' +
        new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      window.shopToast('Đã tải backup JSON');
    }).catch(function (e) {
      var m = el('backupMsg');
      if (m) { m.className = 'msg err'; m.textContent = e.message; }
    });
  };
  /* Báo cáo doanh thu/đơn/top sản phẩm + xuất CSV đơn (quyền
     report.read phía server; UI chỉ hiện tab khi có quyền). */
  window.loadAdminReport = function (days) {
    var box = el('adminReport');
    if (!box) return;
    box.innerHTML = '<p>Đang tải báo cáo...</p>';
    call('adminReports', days).then(function (r) {
      var statusRows = Object.keys(STATUS).map(function (s) {
        return '<tr><td>' + STATUS[s] + '</td><td>' +
          ((r.ordersByStatus && r.ordersByStatus[s]) || 0) + '</td></tr>';
      }).join('');
      box.innerHTML = '<p class="u-muted">Từ ' + esc(r.from) +
        ' đến ' + esc(r.to) + ' (' + r.days + ' ngày, doanh thu tính ' +
        'theo đơn không bị hủy).</p>' +
        '<div class="stat-grid">' +
        stat('Doanh thu', fmt(r.totals.revenue)) +
        stat('Đơn (không hủy)', r.totals.orders) +
        stat('Giá trị đơn trung bình', fmt(r.totals.averageOrderValue)) +
        '</div>' +
        '<h3>Doanh thu theo ngày</h3>' +
        '<div class="table-scroll"><table class="data">' +
        '<tr><th>Ngày</th><th>Đơn</th><th>Doanh thu</th></tr>' +
        r.revenueByDay.slice().reverse().map(function (d) {
          return '<tr><td>' + esc(d.date) + '</td><td>' + d.orders +
            '</td><td>' + fmt(d.revenue) + '</td></tr>';
        }).join('') + '</table></div>' +
        '<h3>Đơn theo trạng thái</h3>' +
        '<div class="table-scroll"><table class="data">' +
        '<tr><th>Trạng thái</th><th>Số đơn</th></tr>' + statusRows +
        '</table></div>' +
        '<h3>Sản phẩm bán chạy nhất</h3>' +
        (r.topProducts.length
          ? '<div class="table-scroll"><table class="data">' +
            '<tr><th>Sản phẩm</th><th>Số lượng</th><th>Doanh thu</th></tr>' +
            r.topProducts.map(function (p) {
              return '<tr><td>' + esc(p.name) + '</td><td>' + p.qty +
                '</td><td>' + fmt(p.revenue) + '</td></tr>';
            }).join('') + '</table></div>'
          : '<p>Chưa có đơn nào trong khoảng này.</p>');
    }).catch(errInto(box));
  };
  function downloadCsv(path, fallbackName, msgEl, doneText) {
    if (state.demo) {
      if (msgEl) { msgEl.className = 'msg err';
        msgEl.textContent = 'Bản xem trước không có dữ liệu thật để xuất CSV.'; }
      return;
    }
    fetch(API_BASE + path, {
      headers: Object.assign({ 'X-Cart-Session': cartSessionId },
        state.sessionToken
          ? { 'Authorization': 'Bearer ' + state.sessionToken } : {})
    }).then(function (r) {
      if (!r.ok) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          throw new Error(j.error || ('Lỗi ' + r.status));
        });
      }
      var disposition = r.headers.get('Content-Disposition') || '';
      var match = /filename="([^"]+)"/.exec(disposition);
      var filename = match ? match[1] : fallbackName;
      return r.blob().then(function (blob) { return { blob: blob, filename: filename }; });
    }).then(function (out) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(out.blob);
      a.download = out.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      window.shopToast(doneText);
    }).catch(function (e) {
      if (msgEl) { msgEl.className = 'msg err'; msgEl.textContent = e.message; }
    });
  }
  function exportRangeQuery(fromId, toId) {
    var q = new URLSearchParams();
    var from = el(fromId) ? el(fromId).value : '';
    var to = el(toId) ? el(toId).value : '';
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    var text = q.toString();
    return text ? '?' + text : '';
  }
  window.exportOrdersCsv = function () {
    downloadCsv('/api/admin/orders/export.csv' +
      exportRangeQuery('exportFrom', 'exportTo'),
      'kendomart-orders-' + new Date().toISOString().slice(0, 10) + '.csv',
      el('reportMsg'), 'Đã xuất CSV đơn hàng');
  };
  window.exportProductsCsv = function () {
    downloadCsv('/api/admin/products/export.csv' +
      exportRangeQuery('exportProdFrom', 'exportProdTo'),
      'kendomart-products-' + new Date().toISOString().slice(0, 10) + '.csv',
      el('exportProdMsg'), 'Đã xuất CSV sản phẩm');
  };
  /* Nhập sản phẩm CSV: chọn file hoặc dán text, gửi nguyên văn
     text/csv lên server validate từng dòng, hiện created/errors. */
  window.importProductsCsv = function () {
    var btn = el('importBtn'), box = el('importResult');
    var fileInput = el('importFile');
    var mode = el('importMode') ? el('importMode').value : 'create';
    var file = fileInput && fileInput.files && fileInput.files[0];
    var pasted = el('importCsvText') ? el('importCsvText').value : '';
    var showError = function (text) {
      if (box) box.innerHTML = '<div class="msg err u-block">' +
        esc(text) + '</div>';
    };
    if (!file && !pasted.trim()) {
      showError('Chọn file CSV hoặc dán nội dung CSV trước khi nhập.');
      return;
    }
    if (btn && btn.disabled) return;
    if (btn) { btn.disabled = true; btn.textContent = 'Đang nhập...'; }
    var readText = file ? file.text() : Promise.resolve(pasted);
    readText.then(function (csvText) {
      if (state.demo) return demoImportProducts(csvText, mode);
      return fetch(API_BASE + '/api/admin/products/import?mode=' +
        encodeURIComponent(mode), {
        method: 'POST',
        headers: Object.assign({ 'Content-Type': 'text/csv; charset=utf-8',
            'X-Cart-Session': cartSessionId },
          state.sessionToken
            ? { 'Authorization': 'Bearer ' + state.sessionToken } : {}),
        body: csvText
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) throw new Error(j.error || ('Lỗi ' + r.status));
          return j;
        });
      });
    }).then(function (result) {
      var html = '<div class="msg ok u-block">Chế độ ' +
        esc(result.mode || mode) + ': đã tạo ' + (result.created || 0) +
        ', đã cập nhật ' + (result.updated || 0) + ' sản phẩm' +
        (result.errors && result.errors.length
          ? ', ' + result.errors.length + ' dòng lỗi.' : '.') + '</div>';
      if (result.errors && result.errors.length) {
        html += '<div class="table-scroll"><table class="data">' +
          '<tr><th>Dòng</th><th>Lỗi</th></tr>' +
          result.errors.map(function (e) {
            return '<tr><td>' + e.row + '</td><td>' + esc(e.message) +
              '</td></tr>';
          }).join('') + '</table></div>';
      }
      if (box) box.innerHTML = html;
      window.shopToast('Nhập CSV: tạo ' + (result.created || 0) +
        ', cập nhật ' + (result.updated || 0) + ' sản phẩm');
      /* Nạp lại catalog rồi vẽ lại tab Sản phẩm, giữ nguyên kết quả
         nhập ở đầu khối CSV để admin đối chiếu lỗi. */
      return call('getBootstrap').then(function (data) {
        state.data = sanitizeData(data);
        renderChrome();
        window.adminTab('products',
          document.querySelector('#adminTabs button.on'));
        var freshBox = el('importResult');
        if (freshBox) freshBox.innerHTML = html;
      }).catch(function () { /* kết quả nhập vẫn hiện ở box cũ */ });
    }).catch(function (e) { showError(e.message); })
      .then(function () {
        var freshBtn = el('importBtn');
        if (freshBtn) {
          freshBtn.disabled = false;
          freshBtn.textContent = 'Nhập CSV';
        }
      });
  };
  function settingField(key, label, value) {
    return '<label for="set-' + key + '">' + label + '</label><div class="u-flex-gap">' +
      '<input class="field" id="set-' + key + '" value="' + esc(value == null ? '' : value) + '">' +
      '<button class="btn indigo" type="button" aria-label="Lưu ' + esc(label) + '" data-action="saveSetting" data-arg="' + esc(key) + '">Lưu</button></div>';
  }
  window.saveSetting = function (key) {
    call('adminSaveSetting', state.sessionToken, key, el('set-' + key).value)
      .then(function () {
        var m = el('setMsg');
        if (m) { m.className = 'msg ok'; m.textContent = 'Đã lưu ' + key + '. Tải lại trang để áp dụng.'; }
      })
      .catch(function (e) {
        var m = el('setMsg');
        if (m) { m.className = 'msg err'; m.textContent = e.message; }
      });
  };
  function v(id) { var n = el(id); return n ? n.value : ''; }
  function variantRowHtml(v) {
    v = v || {};
    var skuLabel = v.sku ? ' variant ' + v.sku : ' variant';
    return '<div class="variant-row" data-vid="' + esc(v.id || '') + '">' +
      '<input class="field vr-sku" aria-label="SKU' + esc(skuLabel) + '" placeholder="SKU *" value="' + esc(v.sku || '') + '">' +
      '<input class="field vr-size" aria-label="Size' + esc(skuLabel) + '" placeholder="Size" value="' + esc(v.size || '') + '">' +
      '<input class="field vr-price" aria-label="Giá' + esc(skuLabel) + '" type="number" placeholder="Giá *" value="' + esc(v.price == null ? '' : v.price) + '">' +
      '<input class="field vr-compare" aria-label="Giá gạch' + esc(skuLabel) + '" type="number" placeholder="Giá gạch" value="' + esc(v.compareAt || 0) + '">' +
      '<input class="field vr-stock" aria-label="Tồn kho' + esc(skuLabel) + '" type="number" placeholder="Tồn" value="' + esc(v.stock == null ? 0 : v.stock) + '">' +
      '<input class="field vr-weight" aria-label="Cân nặng gram' + esc(skuLabel) + '" type="number" placeholder="Nặng (g)" value="' + esc(v.weight || 0) + '">' +
      '<label class="vr-active"><input type="checkbox" class="vr-on" aria-label="Đang bán' + esc(skuLabel) + '"' +
      (v.active === false ? '' : ' checked') + '> Bán</label>' +
      '<button type="button" class="btn small" aria-label="Xóa dòng' + esc(skuLabel) + '" data-action="removeVariantRow">Xóa</button></div>';
  }
  window.addVariantRow = function () {
    var box = el('epVariants');
    if (box) box.insertAdjacentHTML('beforeend', variantRowHtml({}));
  };
  window.removeVariantRow = function (btn) {
    var row = btn.closest('.variant-row');
    if (row) row.remove();
  };
  function collectVariants() {
    return Array.prototype.map.call(document.querySelectorAll('#epVariants .variant-row'),
      function (row) {
        function val(cls) { var n = row.querySelector(cls); return n ? n.value : ''; }
        var on = row.querySelector('.vr-on');
        return { id: row.getAttribute('data-vid') || undefined,
          sku: val('.vr-sku').trim(), size: val('.vr-size').trim(),
          price: Number(val('.vr-price')), compareAt: Number(val('.vr-compare')),
          stock: Number(val('.vr-stock')), weight: Number(val('.vr-weight')),
          active: on ? on.checked : true };
      }).filter(function (v) { return v.sku || v.price > 0; });
  }
  window.editProduct = function (id) {
    var p = id ? product(id) : { sku: '', name: '', category: 'bogu', brand: '', price: '',
      salePrice: '', stock: '', sizes: '', imageUrl: '', description: '', badge: '', variants: [] };
    var vs = (p.variants && p.variants.length) ? p.variants
      : [{ sku: p.sku || '', size: '', price: eff(p) || '', compareAt: p.salePrice > 0 ? p.price : 0,
           stock: p.stock || 0, weight: 0, active: true }];
    openModal('<h2>' + (id ? 'Sửa sản phẩm' : 'Thêm sản phẩm') + '</h2>' +
      '<label for="epSku">SKU sản phẩm</label><input class="field" id="epSku" value="' + esc(p.sku) + '">' +
      '<label for="epName">Tên *</label><input class="field" id="epName" value="' + esc(p.name) + '">' +
      '<label for="epCat">Danh mục</label><select class="field" id="epCat">' + state.data.categories.map(function (c) {
        return '<option data-no-i18n value="' + c.id + '"' + (c.id === p.category ? ' selected' : '') + '>' + esc(c.name) + '</option>';
      }).join('') + '</select>' +
      '<label for="epBrand">Thương hiệu</label><input class="field" id="epBrand" value="' + esc(p.brand) + '">' +
      '<h3>Biến thể theo size (SKU / size / giá / giá gạch / tồn / cân nặng g)</h3>' +
      '<div id="epVariants">' + vs.map(variantRowHtml).join('') + '</div>' +
      '<p><button type="button" class="btn small" data-action="addVariantRow">Thêm variant</button></p>' +
      '<label for="epImg">URL ảnh sản phẩm</label><input class="field" id="epImg" value="' + esc(p.imageUrl) + '">' +
      '<label for="epImgFile">Tải ảnh lên (JPEG/PNG/WebP, tối đa 5MB)</label>' +
      '<input class="field" id="epImgFile" type="file" accept="image/jpeg,image/png,image/webp" data-change-action="previewProductImage">' +
      '<p class="u-flex-center-my16">' +
      '<img id="epImgPreview" class="u-preview-img' +
      (p.imageUrl ? '' : ' hidden') + '" alt="Xem trước ảnh sản phẩm" loading="lazy" decoding="async" ' +
      (p.imageUrl ? 'src="' + esc(p.imageUrl) + '" ' : '') + '>' +
      '<button type="button" class="btn indigo" id="epUploadBtn" data-action="uploadProductImage">Tải ảnh lên</button></p>' +
      '<div class="msg" id="epUploadMsg" aria-live="polite"></div>' +
      '<label for="epBadge">Nhãn</label><input class="field" id="epBadge" value="' + esc(p.badge) + '">' +
      '<label for="epDesc">Mô tả</label><textarea class="field" id="epDesc">' + esc(p.description) + '</textarea>' +
      '<div class="msg" id="epMsg" aria-live="polite"></div>' +
      '<p class="u-flex-gap"><button class="btn primary u-flex1" id="epSave" data-action="saveProduct" data-arg="' + esc(id || '') + '">Lưu sản phẩm</button>' +
      '<button type="button" class="btn" data-action="closeModal">Đóng</button></p>', true);
  };
  window.previewProductImage = function (input) {
    var file = input.files && input.files[0];
    var img = el('epImgPreview');
    if (!file || !img) return;
    img.src = URL.createObjectURL(file);
    img.classList.remove('hidden');
  };
  window.uploadProductImage = function () {
    var input = el('epImgFile');
    var file = input && input.files && input.files[0];
    var m = el('epUploadMsg');
    var showErr = function (text) {
      if (m) { m.className = 'msg err'; m.textContent = text; }
    };
    if (!file) { showErr('Chọn file ảnh trước khi tải lên.'); return; }
    if (['image/jpeg', 'image/png', 'image/webp'].indexOf(file.type) < 0) {
      showErr('Chỉ nhận ảnh JPEG, PNG hoặc WebP.'); return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showErr('Ảnh vượt quá dung lượng tối đa 5MB.'); return;
    }
    if (state.demo) {
      showErr('Bản xem trước không tải được ảnh. Đăng nhập shop thật để upload.'); return;
    }
    var btn = el('epUploadBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Đang tải...'; }
    var form = new FormData();
    form.append('file', file);
    fetch(API_BASE + '/api/admin/upload', {
      method: 'POST',
      headers: Object.assign({ 'X-Cart-Session': cartSessionId },
        state.sessionToken ? { 'Authorization': 'Bearer ' + state.sessionToken } : {}),
      body: form
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || ('Lỗi ' + r.status));
        return j;
      });
    }).then(function (j) {
      if (j.url) {
        if (el('epImg')) el('epImg').value = j.url;
        var img = el('epImgPreview');
        if (img) { img.src = j.url; img.classList.remove('hidden'); }
        if (m) { m.className = 'msg ok'; m.textContent = 'Đã tải ảnh lên, URL đã điền vào form.'; }
      } else {
        showErr(j.message || 'Ảnh đã lưu nhưng chưa có URL công khai (chưa cấu hình IMAGES_PUBLIC_BASE_URL).');
      }
    }).catch(function (e) { showErr(e.message); })
      .then(function () {
        if (btn) { btn.disabled = false; btn.textContent = 'Tải ảnh lên'; }
      });
  };
  window.saveProduct = function (id) {
    var saveBtn = el('epSave');
    if (saveBtn && saveBtn.disabled) return;
    if (saveBtn) saveBtn.disabled = true;
    var variants = collectVariants();
    var act = variants.filter(function (v) { return v.active; });
    var pool = act.length ? act : variants;
    var price = pool.length ? Math.max.apply(null, pool.map(function (v) {
      return Math.max(v.price, v.compareAt || 0); })) : 0;
    var minPrice = pool.length ? Math.min.apply(null, pool.map(function (v) { return v.price; })) : 0;
    var p = { id: id || undefined, sku: v('epSku'), name: v('epName'), category: v('epCat'),
      brand: v('epBrand'), price: price, salePrice: minPrice < price ? minPrice : 0,
      stock: act.reduce(function (sum, x) { return sum + Math.max(0, x.stock || 0); }, 0),
      sizes: pool.map(function (x) { return x.size; }).filter(Boolean).join(','),
      imageUrl: v('epImg'), badge: v('epBadge'), description: v('epDesc'), active: true,
      variants: variants };
    call('adminSaveProduct', state.sessionToken, p).then(function (r) {
      closeModal(); refreshData('products');
      window.shopToast(r && r.imageUrlWarning
        ? 'Đã lưu sản phẩm. ' + r.imageUrlWarning : 'Đã lưu sản phẩm');
    }).catch(function (e) {
      var m = el('epMsg');
      if (m) { m.className = 'msg err'; m.textContent = e.message; }
    }).then(function () {
      if (saveBtn) saveBtn.disabled = false;
    });
  };
  window.editCategory = function (id) {
    var c = id ? state.data.categories.filter(function (x) { return x.id === id; })[0]
               : { id: '', name: '', sort: 99, parent_id: '' };
    var curParent = c.parent_id || c.parent || '';
    openModal('<h2>' + (id ? 'Sửa hạng mục' : 'Thêm hạng mục catalog') + '</h2>' +
      '<label for="ecId">Mã hạng mục (chữ thường, không dấu) *</label><input class="field" id="ecId" value="' +
      esc(c.id) + '"' + (id ? ' readonly' : '') + ' placeholder="vd: bogu-cao-cap">' +
      '<label for="ecName">Tên hiển thị *</label><input class="field" id="ecName" value="' + esc(c.name) +
      '" placeholder="vd: Bogu cao cấp">' +
      '<label for="ecParent">Danh mục cha</label><select class="field" id="ecParent">' +
      '<option value="">— Không có (danh mục gốc) —</option>' +
      state.data.categories.filter(function (x) { return x.id !== c.id; }).map(function (x) {
        return '<option value="' + esc(x.id) + '"' + (x.id === curParent ? ' selected' : '') + '>' + esc(x.name) + '</option>';
      }).join('') + '</select>' +
      '<label for="ecSort">Thứ tự hiển thị</label><input class="field" id="ecSort" type="number" value="' + esc(c.sort || 99) + '">' +
      '<div class="msg" id="ecMsg" aria-live="polite"></div>' +
      '<p class="u-flex-gap"><button type="button" class="btn primary u-flex1" data-action="saveCategory">Lưu hạng mục</button>' +
      '<button type="button" class="btn" data-action="closeModal">Đóng</button></p>');
  };
  window.saveCategory = function () {
    var c = { id: v('ecId'), name: v('ecName'), parentId: v('ecParent'), sort: Number(v('ecSort')), active: true };
    call('adminSaveCategory', state.sessionToken, c).then(function () {
      closeModal(); refreshData('categories'); window.shopToast('Đã lưu hạng mục ' + c.name);
    }).catch(function (e) {
      var m = el('ecMsg');
      if (m) { m.className = 'msg err'; m.textContent = e.message; }
    });
  };
  function refreshData(tab) {
    call('getBootstrap').then(function (data) {
      state.data = sanitizeData(data); renderChrome();
      if (tab) window.adminTab(tab, document.querySelector('#adminTabs button.on'));
    });
  }
  function openModal(html, wide) {
    var sheet = el('modalSheet'), modal = el('modal');
    if (!sheet || !modal) return;
    sheet.className = 'sheet' + (wide ? ' wide' : '');
    sheet.innerHTML = html;
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    var heading = sheet.querySelector('h2');
    if (heading) {
      if (!heading.id) heading.id = 'modalTitle';
      sheet.setAttribute('aria-labelledby', heading.id);
    } else {
      sheet.setAttribute('aria-label', 'Hộp thoại quản trị');
    }
    sheet.setAttribute('tabindex', '-1');
    modal.classList.add('open');
    trapFocus(sheet, function () { window.closeModal(); });
  }
  window.closeModal = function () {
    var modal = el('modal');
    if (modal) modal.classList.remove('open');
    releaseFocusTrap(true);
  };

  /* ---------- Dữ liệu xem trước trên github.io ---------- */
  var DEMO_PERMS = { owner: ['*'],
    admin: ['product.read', 'product.write', 'category.write', 'order.read', 'order.update',
      'user.read', 'user.role', 'coupon.write', 'report.read', 'stock.write',
      'review.moderate', 'backup.export', 'giftcard.write', 'promotion.write', 'question.moderate'],
    sales: ['product.read', 'order.read', 'order.update', 'report.read'],
    warehouse: ['product.read', 'order.read', 'order.pack', 'stock.write'],
    accountant: ['order.read', 'order.paid', 'report.read'],
    customer: ['order.own', 'profile.own'] };
  var DEMO_DB = { categories: [
      { id: 'bogu', name: 'Bogu (giáp)', sort: 1 }, { id: 'uniform', name: 'Đồng phục', sort: 2 },
      { id: 'shinai', name: 'Shinai', sort: 3 }, { id: 'bokken', name: 'Bokken', sort: 4 },
      { id: 'bag', name: 'Túi đựng', sort: 5 }, { id: 'goods', name: 'Phụ kiện kendo', sort: 6 }],
    products: [], addresses: [], wishlist: [], questions: [],
    bundleRules: [], referrals: [] };
  try {
    var savedDemo = JSON.parse(sessionStorage.getItem('menkoteDemoDb') || 'null');
    if (savedDemo && savedDemo.categories) DEMO_DB = savedDemo;
  } catch (e) { /* dữ liệu xem trước hỏng thì dùng mặc định */ }
  /* Dữ liệu xem trước cũ (sessionStorage) thiếu mảng giai đoạn 9
     thì bổ sung rỗng, không vỡ trang. */
  ['questions', 'bundleRules', 'referrals', 'addresses', 'wishlist']
    .forEach(function (k) {
      if (!Array.isArray(DEMO_DB[k])) DEMO_DB[k] = [];
    });
  function persistDemo() {
    try { sessionStorage.setItem('menkoteDemoDb', JSON.stringify(DEMO_DB)); } catch (e) { /* bỏ qua */ }
  }
  /* Nhập CSV ở bản xem trước: cùng hợp đồng {mode,created,updated,
     products,errors} và ba mode create/update/upsert như server
     (khớp SKU không phân biệt hoa/thường, ô trống khi update giữ
     nguyên, sale_price 0 xóa khuyến mãi, dòng lỗi không chặn dòng
     đúng), dữ liệu chỉ nằm trong bộ nhớ trình duyệt. Chạy đồng bộ
     một lượt như demoCall nên kiểm SKU + ghi là nguyên tử, tương
     đương guard tầng DB phía server, không có race import/admin. */
  function demoImportProducts(csvText, mode) {
    mode = ['create', 'update', 'upsert'].indexOf(mode) >= 0 ? mode : 'create';
    return new Promise(function (resolve, reject) {
      var rows = [], row = [], field = '', inQ = false;
      var src = String(csvText).replace(/^\ufeff/, '');
      for (var i = 0; i < src.length; i++) {
        var ch = src[i];
        if (inQ) {
          if (ch === '"') {
            if (src[i + 1] === '"') { field += '"'; i++; } else inQ = false;
          } else field += ch;
        } else if (ch === '"' && field === '') inQ = true;
        else if (ch === ',') { row.push(field); field = ''; }
        else if (ch === '\r' || ch === '\n') {
          if (ch === '\r' && src[i + 1] === '\n') i++;
          row.push(field); field = ''; rows.push(row); row = [];
        } else field += ch;
      }
      if (field !== '' || row.length) { row.push(field); rows.push(row); }
      rows = rows.filter(function (r) {
        return r.some(function (c) { return String(c).trim() !== ''; });
      });
      if (!rows.length) return reject(new Error('CSV trống.'));
      var header = rows[0].map(function (c) {
        return String(c).trim().toLowerCase();
      });
      var required = mode === 'create'
        ? ['name', 'sku', 'category', 'price'] : ['sku'];
      for (var k = 0; k < required.length; k++) {
        if (header.indexOf(required[k]) < 0) {
          return reject(new Error('CSV thiếu cột bắt buộc: ' + required[k]));
        }
      }
      function num(raw) {
        var t = String(raw || '').trim();
        if (!t) return null;
        if (/^[0-9]+$/.test(t)) return Number(t);
        if (/^[0-9]{1,3}([.,][0-9]{3})+$/.test(t)) {
          return Number(t.replace(/[.,]/g, ''));
        }
        return NaN;
      }
      var errors = [], created = 0, updated = 0, seen = {}, done = [];
      rows.slice(1).forEach(function (cells, idx) {
        var rowNo = idx + 2;
        function get(col) {
          var at = header.indexOf(col);
          return at >= 0 ? String(cells[at] || '').trim() : '';
        }
        try {
          var sku = get('sku');
          if (!sku) throw new Error('Thiếu SKU.');
          var skuKey = sku.toLowerCase();
          if (seen[skuKey]) {
            throw new Error('SKU trùng với dòng trước trong file: ' + sku);
          }
          var name = get('name');
          var cat = get('category') ? DEMO_DB.categories.filter(function (c) {
            return c.id === get('category').toLowerCase() ||
              (c.slug || '') === get('category').toLowerCase();
          })[0] : null;
          if (get('category') && !cat) {
            throw new Error('Danh mục không tồn tại: "' +
              get('category') + '".');
          }
          var price = num(get('price'));
          var sale = num(get('sale_price'));
          var stock = num(get('stock'));
          if ([price, sale, stock].some(function (n) {
            return n !== null && !Number.isInteger(n);
          })) throw new Error('Giá/tồn kho phải là số nguyên không âm.');
          var image = get('image');
          if (image && safeImageUrl(image) !== image) {
            throw new Error('URL ảnh không hợp lệ.');
          }
          var existing = null, existingVariant = null;
          /* Cùng logic server: SKU khớp variant của một sản phẩm
             và products.sku của sản phẩm khác là mơ hồ, lỗi dòng
             chứ không tự chọn một bên trúng sai sản phẩm. */
          var ownerIds = {};
          DEMO_DB.products.forEach(function (prod) {
            if (String(prod.sku || '').trim().toLowerCase() === skuKey) {
              ownerIds[prod.id] = true;
              if (!existing) existing = prod;
            }
            (prod.variants || []).forEach(function (v) {
              if (String(v.sku || '').trim().toLowerCase() === skuKey) {
                ownerIds[prod.id] = true;
                if (!existingVariant) {
                  existing = prod; existingVariant = v;
                }
              }
            });
          });
          if (Object.keys(ownerIds).length > 1) {
            throw new Error('SKU mơ hồ, khớp nhiều sản phẩm khác nhau ' +
              '(variant/products.sku): ' + sku +
              '. Đổi SKU trùng trong quản trị rồi nhập lại.');
          }
          if (mode === 'create' && existing) {
            throw new Error('SKU đã tồn tại trong shop: ' + sku);
          }
          if (mode === 'update' && !existing) {
            throw new Error('SKU chưa có trong shop, mode update không tạo mới: ' + sku);
          }
          if (!existing) {
            if (!name) throw new Error('Thiếu tên sản phẩm (name).');
            if (!cat) throw new Error('Danh mục không tồn tại: "' +
              get('category') + '".');
            if (price === null || price <= 0) {
              throw new Error('Giá (price) phải lớn hơn 0.');
            }
            var salePrice = sale || 0;
            if (salePrice > 0 && salePrice >= price) {
              throw new Error('Giá khuyến mãi phải nhỏ hơn giá gốc.');
            }
            var id = 'demo-' + Date.now() + '-' + idx;
            DEMO_DB.products.push({ id: id, sku: sku, name: name,
              slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
              category: cat.id, brand: get('brand'), price: price,
              salePrice: salePrice, stock: stock || 0,
              sizes: get('size'), imageUrl: image,
              description: get('description'), badge: '',
              variants: [{ id: 'demo-var-' + id, sku: sku,
                size: get('size'),
                price: salePrice > 0 ? salePrice : price,
                compareAt: salePrice > 0 ? price : 0,
                stock: stock || 0, active: true }] });
            created++;
            done.push({ row: rowNo, id: id, sku: sku, action: 'created' });
          } else {
            var curList = existingVariant
              ? (existingVariant.compareAt > existingVariant.price
                  ? existingVariant.compareAt : existingVariant.price)
              : existing.price;
            var curSale = existingVariant
              ? (existingVariant.compareAt > existingVariant.price
                  ? existingVariant.price : 0)
              : (existing.salePrice || 0);
            var listPrice = price === null ? curList : price;
            if (listPrice <= 0) {
              throw new Error('Giá (price) phải lớn hơn 0.');
            }
            var newSale = sale === null ? curSale : sale;
            if (newSale > 0 && newSale >= listPrice) {
              throw new Error('Giá khuyến mãi phải nhỏ hơn giá gốc.');
            }
            if (name) existing.name = name;
            if (cat) existing.category = cat.id;
            if (get('brand')) existing.brand = get('brand');
            if (image) existing.imageUrl = image;
            if (get('description')) {
              existing.description = get('description');
            }
            if (!existingVariant) {
              existingVariant = { id: 'demo-var-' + existing.id,
                sku: sku, size: '', price: listPrice, compareAt: 0,
                stock: existing.stock || 0, active: true };
              existing.variants = (existing.variants || [])
                .concat([existingVariant]);
            }
            existingVariant.price = newSale > 0 ? newSale : listPrice;
            existingVariant.compareAt = newSale > 0 ? listPrice : 0;
            if (stock !== null) existingVariant.stock = stock;
            if (get('size')) existingVariant.size = get('size');
            var act = existing.variants.filter(function (v) {
              return v.active !== false;
            });
            var pool = act.length ? act : existing.variants;
            existing.price = Math.max.apply(null, pool.map(function (v) {
              return Math.max(v.price, v.compareAt || 0);
            }));
            var minPrice = Math.min.apply(null, pool.map(function (v) {
              return v.price;
            }));
            existing.salePrice = minPrice < existing.price ? minPrice : 0;
            existing.stock = act.reduce(function (sum, v) {
              return sum + Math.max(0, v.stock || 0);
            }, 0);
            existing.sizes = pool.map(function (v) { return v.size; })
              .filter(Boolean).join(',');
            updated++;
            done.push({ row: rowNo, id: existing.id,
              sku: existingVariant.sku, slug: existing.slug,
              action: 'updated' });
          }
          seen[skuKey] = true;
        } catch (e) { errors.push({ row: rowNo, message: e.message }); }
      });
      persistDemo();
      resolve({ mode: mode, created: created, updated: updated,
        products: done, errors: errors });
    });
  }
  function demoCall(fn, args) {
    /* Nhận diện liên hệ demo khớp server contactInfoKind: chuẩn
       hóa NFKC, bỏ zero-width, gập confusable Cyrillic/Greek,
       domain trần mọi TLD, IP trần, email at/dot viết chữ, SĐT.
       Câu hợp lệ size/giá/thập phân không trúng (TLD cần chữ,
       IP cần bốn octet). */
    function demoContactLeak(text) {
      /* Khớp nguyên văn server contactInfoKind: cùng bảng
         confusable (gồm ԁ Cyrillic Komi de, ɡ Latin script g),
         cùng dải zero-width/format (gồm U+2063 invisible
         separator, U+034F, U+180E), cùng mẫu email at/dot mọi
         dạng phân cách, cùng cách bắt SĐT chen chữ. */
      var confusables = { 'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p',
        'с': 'c', 'х': 'x', 'у': 'y', 'і': 'i', 'ј': 'j', 'ѕ': 's',
        'һ': 'h', 'к': 'k', 'м': 'm', 'н': 'h', 'т': 't', 'в': 'b',
        'ԁ': 'd', 'ɡ': 'g',
        'α': 'a', 'ο': 'o', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x',
        'ι': 'i', 'κ': 'k', 'ν': 'v', 'ε': 'e', 'μ': 'u', 'ω': 'w',
        'β': 'b', 'γ': 'r', 'η': 'n', 'π': 'n' };
      /* Chữ số thập phân Nd mọi hệ chữ gập về giá trị ASCII
         như server: dãy mã Nd liên tục bắt đầu từ 0 (dài hơn
         10 khi nhiều bộ số kề nhau, mỗi bộ đúng 10 mã) nên
         giá trị = khoảng cách tới đầu dãy modulo 10, đi ngược
         bằng chính \p{Nd}, không liệt kê hệ; đệm theo ký tự
         nên dãy dài vẫn tuyến tính. SĐT Nd chặn kể cả trộn
         ASCII/+84 Nd, ngày/giờ/giá Nd qua như ASCII. */
      var digitCache = {};
      var ndCharRe = /^\p{Nd}$/u;
      function asciiDigit(ch) {
        if (ch >= '0' && ch <= '9') return ch;
        var folded = digitCache[ch];
        if (folded === undefined) {
          var cp = ch.codePointAt(0), offset = 0;
          while (cp > 0 &&
              ndCharRe.test(String.fromCodePoint(cp - 1))) {
            cp--;
            offset++;
          }
          folded = String(offset % 10);
          digitCache[ch] = folded;
        }
        return folded;
      }
      var t = String(text || '').normalize('NFKC')
        .replace(/\p{Nd}/gu, asciiDigit)
        /* Mọi format/bidi Cf như server (LRM/RLM U+200E/200F,
           embedding/override U+202A-202E, isolate U+2066-2069,
           zero-width/invisible) + U+034F/U+180E + variation
           selector: tiền tố bidi trước TLD IDN không làm lọt. */
        .replace(/[\p{Cf}\u034F\u180E\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu, '')
        /* Ngoặc Unicode gập về [ ] theo tính chất Ps/Pe như
           server (mọi họ 【〈⟦⟪⦃❨⁅⌈⸨⟨...), mọi Pi
           (‘“‛‟⸂...) -> '[' và mọi Pf (’”⸃...) -> ']' theo
           tính chất Unicode; gạch Pd + dấu trừ U+2212 gập về
           '-' (example––dot––com như example--dot--com).
           【39】/⟦39⟧ của size không trúng vì nội dung ngoặc
           phải đúng at/dot/@/. */
        .replace(/\p{Ps}/gu, '[')
        .replace(/\p{Pe}/gu, ']')
        .replace(/\p{Pi}/gu, '[')
        .replace(/\p{Pf}/gu, ']')
        .replace(/[\p{Pd}\u2212]/gu, '-')
        .replace(/[。․]/g, '.')
        .replace(/[аеорсхуіјѕһкмнтвԁɡαορτυχικνεμωβγηπ]/gi,
          function (ch) {
            return confusables[ch.toLowerCase()] || ch;
          });
      var ips = t.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) || [];
      if (ips.some(function (ip) {
        return ip.split('.').every(function (o) {
          return Number(o) <= 255;
        });
      })) return true;
      /* Khớp server: ngoặc nhọn/đôi bọc at/dot, @ trần + domain
         dot-word (spam@example[dot]com, spam@example_dot_com),
         a_cong, và domain dot-only + TLD thật (example dot com,
         shop chấm vn) — TLD bắt buộc nên cham bi/dot pattern/
         38.5cm/giá/ngày không chặn oan. */
      var atWord = '(?:at|a[\\s_-]*còng|a[\\s_-]*cong|acòng|acong)';
      var dotWord = '(?:dot|chấm|cham)';
      /* Gạch lặp quanh at/dot như server: spam--at--example
         --dot--com, example__dot__com, example---dot---com. */
      /* Ngoặc bọc at/dot mọi chiều như server: dãy [\]<>
         bất kỳ hai phía, bắt cả ngoặc ngược spam]at[example
         ]dot[com; [39] của size không trúng. */
      /* Gạch kèm trong/sát ngoài ngoặc như server:
         spam[-at-]example[-dot-]com, [_at_]/[_dot_],
         [–at–] (Pd đã gập '-'), [-at]/[at-], [-@-]/[-.-]. */
      /* Ngoặc-gạch lồng nhau như server: [-‘at’-]/[_‘at’_]/
         [—‘at’—]/[- [at] -]/[- 【at】 -]/[-“at”-]/[-«at»-]
         thành [-[at]-], mở/đóng là dãy ngoặc xen gạch/khoảng
         trắng, ít nhất một ngoặc; [-39-] không trúng. */
      /* Chống ReDoS dãy phân cách như server: dãy [\s\-_]*
         tối đa (dạng gạch bắt buộc ít nhất một gạch/gạch
         dưới), phân cách atomic (?=(sep))\N không quay lui
         thử độ dài ngắn hơn, biên dạng ngoặc/gạch chuẩn hoá
         đầu dãy gạch/gạch dưới bằng (?<![-_]) (gạch cuối
         local/segment chuyển sang phân cách); dạng khoảng
         trắng/@/chấm literal không guard. */
      var dashRun = '(?=[\\s\\-_]*[-_])[\\s\\-_]*';
      var bracketOpen = '[\\s\\-_]*' +
        '(?:[\\[\\]<>][\\s\\-_]*)+';
      var bracketClose = '(?:[\\s\\-_]*[\\[\\]<>])+' +
        '[\\s\\-_]*';
      function sepAtomic(sep, group) {
        return '(?=(' + sep + '))\\' + group;
      }
      var atSep = '(?:(?<![-_])' + bracketOpen + '(?:' +
        atWord + '|@)' + bracketClose + '|\\s*@\\s*|\\s+' +
        atWord + '\\s+|(?<![-_])' + dashRun + atWord +
        dashRun + ')';
      var dotSep = '(?:(?<![-_])' + bracketOpen + '(?:' +
        dotWord + '|\\.)' + bracketClose + '|\\s+' + dotWord +
        '\\s+|(?<![-_])' + dashRun + dotWord + dashRun +
        '|\\s*\\.\\s*)';
      /* Nhãn/TLD IDN Unicode như server: nhãn chữ/số/dấu thanh
         mọi hệ chữ (例子/münchen), TLD Unicode dài 2-47 chứa
         chữ phi-Latin TỔNG QUÁT (chữ \p{L} Script không phải
         Latin/Common/Inherited — Cherokee/Mongolian/Tibetan/
         Bopomofo/Yi/Canadian/Runic/Coptic/Syriac/Tifinagh/Nko/
         Vai/Lisu/Ogham/Glagolitic/Deseret/Adlam mọi hệ chữ,
         không liệt kê), từ Latin có dấu (họa/này/café) không
         thành TLD; biên lookaround Unicode thay \b ASCII cho
         nhãn CJK. Chống ReDoS như server: lớp ký tự gộp một
         lớp duy nhất (không chồng lấn 2 cách parse/chữ), nhãn
         A(?:[\p{M}-]*A)* không mơ hồ, TLD phi-Latin lookahead
         chặn trần 47. */
      var nonLatinLetter =
        '(?:(?=\\p{L})(?=\\P{Script=Latin})' +
        '(?=\\P{Script=Common})(?=\\P{Script=Inherited})[\\s\\S])';
      var nonLatinTld =
        '(?:(?=[\\p{L}\\p{M}]{2,47}(?![\\p{L}\\p{N}\\p{M}_]))' +
        '(?=[\\p{L}\\p{M}]*' + nonLatinLetter + ')' +
        '[\\p{L}\\p{M}]{2,47})';
      var domainLabel =
        '[\\p{L}\\p{N}](?:[\\p{M}-]*[\\p{L}\\p{N}])*';
      var letterLabel = '\\p{L}(?:[\\p{M}-]*[\\p{L}\\p{N}])*';
      var contactStart = '(?<![\\p{L}\\p{N}_])';
      var contactEnd = '(?![\\p{L}\\p{N}\\p{M}_])';
      var emailWordRe = new RegExp(
        contactStart + '[\\w.+\\p{L}\\p{M}-]+' +
        sepAtomic(atSep, 1) +
        '[\\w\\p{L}\\p{M}-]+(?:' + sepAtomic(dotSep, 2) +
        '[\\w\\p{L}\\p{M}-]+)+' + contactEnd, 'iu');
      /* TLD dot-only mọi TLD thật như server (IANA + xn--),
         bỏ mã trùng từ thường (co/me/ai/ca/de/my/us/one/life/
         fun/name/live/bi/bo/la/ma/ba/ve/ga/ky/vu/no/mo/na/nu/
         ni/ne/ke/ki/ly/to/do/so/re/si/su/sa/se/va/cu/mu/im/
         om/am/pm/it/in/is/at/be/as/ong/men/man/kim/day);
         chấm literal cách khoảng chỉ bắt nhãn đầu bằng chữ,
         nhãn số cần phân cách dot viết tránh lọc. */
      var tld = '(?:travelersinsurance|americanexpress|kerryproperties|sandvikcoromant|' +
        'americanfamily|weatherchannel|international|lifeinsurance|construction|' +
        'lplfinancial|scholarships|versicherung|accountants|barclaycard|blackfriday|' +
        'blockbuster|bridgestone|calvinklein|contractors|creditunion|engineering|' +
        'enterprises|investments|kerryhotels|lamborghini|motorcycles|olayangroup|' +
        'photography|playstation|productions|progressive|redumbrella|williamhill|accountant|' +
        'apartments|associates|basketball|bnpparibas|boehringer|capitalone|consulting|' +
        'creditcard|cuisinella|eurovision|extraspace|foundation|healthcare|immobilien|' +
        'industries|management|mitsubishi|nextdirect|properties|protection|prudential|' +
        'realestate|republican|restaurant|schaeffler|tatamotors|technology|university|' +
        'vlaanderen|accenture|allfinanz|amsterdam|analytics|aquarelle|barcelona|bloomberg|' +
        'christmas|community|directory|education|equipment|fairwinds|financial|firestone|' +
        'fresenius|furniture|goldpoint|hisamitsu|homedepot|homegoods|homesense|institute|' +
        'insurance|kuokgroup|landrover|lifestyle|marketing|marshalls|melbourne|microsoft|' +
        'panasonic|richardli|shangrila|solutions|statebank|statefarm|stockholm|travelers|' +
        'vacations|yodobashi|abudhabi|airforce|allstate|attorney|barclays|barefoot|bargains|' +
        'baseball|boutique|bradesco|broadway|brussels|builders|business|capetown|catering|' +
        'catholic|cipriani|cleaning|clinique|clothing|commbank|computer|delivery|deloitte|' +
        'democrat|diamonds|discount|discover|download|engineer|ericsson|exchange|feedback|' +
        'fidelity|firmdale|football|frontier|goodyear|grainger|graphics|hdfcbank|helsinki|' +
        'holdings|hospital|infiniti|ipiranga|istanbul|jpmorgan|lighting|lundbeck|marriott|' +
        'mckinsey|memorial|merckmsd|mortgage|observer|partners|pharmacy|pictures|plumbing|' +
        'property|reliance|saarland|samsclub|security|services|shopping|softbank|software|' +
        'stcgroup|supplies|training|vanguard|ventures|verisign|woodside|yokohama|abogado|' +
        'academy|agakhan|alibaba|android|athleta|auction|audible|auspost|banamex|bauhaus|' +
        'bestbuy|booking|brother|capital|caravan|careers|channel|charity|chintai|citadel|' +
        'clubmed|college|cologne|company|compare|contact|cooking|corsica|country|coupons|' +
        'courses|cricket|cruises|dentist|digital|domains|exposed|express|farmers|fashion|' +
        'ferrari|ferrero|finance|fishing|fitness|flights|florist|flowers|forsale|frogans|' +
        'fujitsu|gallery|genting|godaddy|grocery|guitars|hamburg|hangout|hitachi|holiday|' +
        'hosting|hotmail|hyundai|ismaili|jewelry|juniper|kitchen|komatsu|lacaixa|lanxess|' +
        'lasalle|latrobe|leclerc|limited|lincoln|markets|monster|netbank|netflix|network|' +
        'neustar|okinawa|organic|origins|philips|pioneer|politie|realtor|recipes|rentals|' +
        'reviews|rexroth|samsung|sandvik|schmidt|schwarz|science|shiksha|singles|staples|' +
        'storage|support|surgery|systems|temasek|theater|theatre|tickets|toshiba|trading|' +
        'walmart|wanggou|watches|weather|website|wedding|whoswho|windows|winners|yamaxun|' +
        'youtube|zuerich|abbott|abbvie|africa|agency|airbus|airtel|alipay|alsace|alstom|' +
        'amazon|anquan|aramco|author|bayern|beauty|berlin|bharti|bostik|boston|broker|' +
        'camera|career|casino|center|chanel|chrome|church|circle|claims|clinic|coffee|' +
        'comsec|condos|coupon|credit|cruise|dating|datsun|dealer|degree|dental|design|' +
        'direct|doctor|dupont|durban|emerck|energy|estate|events|expert|family|flickr|' +
        'futbol|gallup|garden|george|giving|global|google|gratis|health|hermes|hiphop|' +
        'hockey|hotels|hughes|imamat|insure|intuit|jaguar|joburg|juegos|kaufen|kindle|' +
        'kosher|latino|lawyer|lefrak|living|locker|london|luxury|madrid|maison|makeup|' +
        'market|mattel|mobile|monash|mormon|moscow|museum|nagoya|nissan|nissay|norton|' +
        'nowruz|office|olayan|online|oracle|orange|otsuka|pfizer|photos|physio|pictet|' +
        'quebec|racing|realty|reisen|repair|report|review|rogers|ryukyu|safety|sakura|' +
        'sanofi|school|schule|search|secure|select|shouji|soccer|social|stream|studio|' +
        'supply|suzuki|swatch|sydney|taipei|taobao|target|tattoo|tennis|tienda|tjmaxx|' +
        'tkmaxx|toyota|travel|unicom|viajes|viking|villas|virgin|vision|voting|voyage|' +
        'walter|webcam|xihuan|yachts|yandex|zappos|actor|adult|aetna|amfam|amica|apple|' +
        'archi|audio|autos|azure|baidu|beats|bible|bingo|black|boats|bosch|build|canon|' +
        'cards|chase|cheap|cisco|citic|click|cloud|coach|codes|crown|cymru|dance|deals|' +
        'delta|drive|dubai|earth|edeka|email|epson|faith|fedex|final|forex|forum|gallo|' +
        'games|gifts|gives|glass|globo|gmail|green|gripe|group|gucci|guide|homes|honda|' +
        'horse|house|hyatt|ikano|irish|jetzt|koeln|kyoto|lamer|lease|legal|lexus|lilly|' +
        'loans|locus|lotte|lotto|mango|media|merck|miami|money|movie|music|nexus|nikon|' +
        'ninja|nokia|nowtv|omega|osaka|paris|parts|party|phone|photo|pizza|place|poker|' +
        'praxi|press|prime|promo|quest|radio|rehab|reise|ricoh|rocks|rodeo|rugby|salon|' +
        'sener|seven|sharp|shell|shoes|skype|sling|smart|smile|solar|space|sport|stada|' +
        'store|study|style|sucks|swiss|tatar|tires|tirol|tmall|today|tokyo|tools|toray|' +
        'total|tours|trade|trust|tunes|tushu|ubank|vegas|video|vodka|volvo|wales|watch|' +
        'weber|weibo|works|world|xerox|yahoo|aarp|able|aero|akdn|ally|amex|arab|army|arpa|' +
        'arte|asda|asia|audi|auto|baby|band|bank|bbva|beer|best|bike|bing|blog|blue|bofa|' +
        'bond|book|buzz|cafe|call|camp|care|cars|casa|case|cash|cbre|cern|chat|citi|city|' +
        'club|cool|coop|cyou|data|date|dclk|deal|dell|desi|diet|dish|docs|dvag|erni|fage|' +
        'fail|fans|farm|fast|fido|film|fire|fish|flir|food|ford|free|fund|game|gbiz|gent|' +
        'ggee|gift|gmbh|gold|golf|goog|guge|guru|hair|haus|hdfc|help|here|host|hsbc|icbc|' +
        'ieee|imdb|immo|info|itau|java|jeep|jobs|jprs|kddi|kids|kiwi|kpmg|kred|land|lego|' +
        'lgbt|lidl|like|limo|link|loan|love|ltda|luxe|maif|meet|meme|menu|mini|mint|mobi|' +
        'moda|moto|navy|news|next|nico|nike|ollo|open|page|pars|pccw|pics|ping|pink|play|' +
        'plus|pohl|porn|post|prod|prof|qpon|read|reit|rent|rest|rich|room|rsvp|ruhr|safe|' +
        'sale|sarl|save|saxo|scot|seat|seek|sexy|shia|shop|show|silk|sina|site|skin|sncf|' +
        'sohu|song|sony|spot|star|surf|talk|taxi|team|tech|teva|tiaa|tips|town|toys|tube|' +
        'vana|visa|viva|vivo|vote|voto|wang|weir|wien|wiki|wine|work|xbox|yoga|zara|zero|' +
        'zone|aaa|abb|abc|aco|ads|aeg|afl|aig|anz|aol|app|art|aws|axa|bar|bbc|bbt|bcg|bcn|' +
        'bet|bid|bio|biz|bms|bmw|bom|boo|bot|box|buy|bzh|cab|cal|cam|car|cat|cba|cbn|ceo|' +
        'cfa|cfd|com|cpa|crs|dad|dds|dev|dhl|diy|dnp|dog|dot|dtv|dvr|eat|eco|edu|esq|eus|' +
        'fan|fit|fly|foo|fox|frl|ftr|fyi|gal|gap|gay|gdn|gea|gle|gmo|gmx|gop|got|gov|hbo|' +
        'hiv|hkt|hot|how|ibm|ice|icu|ifm|inc|ing|ink|int|ist|itv|jcb|jio|jll|jmp|jnj|jot|' +
        'joy|kfh|kia|kpn|krd|lat|law|lds|llc|llp|lol|lpl|ltd|map|mba|med|mil|mit|mlb|mls|' +
        'mma|moe|moi|mom|mov|msd|mtn|mtr|nab|nba|nec|net|new|nfl|ngo|nhk|now|nra|nrw|ntt|' +
        'nyc|obi|onl|ooo|org|ott|ovh|pay|pet|phd|pid|pin|pnc|pro|pru|pub|pwc|red|ren|ril|' +
        'rio|rip|run|rwe|sap|sas|sbi|sbs|scb|sew|sex|sfr|ski|sky|soy|spa|srl|stc|tab|tax|' +
        'tci|tdk|tel|thd|tjx|top|trv|tui|tvs|ubs|uno|uol|ups|vet|vig|vin|vip|wed|win|wme|' +
        'wow|wtc|wtf|xin|xxx|xyz|you|yun|zip|ac|ad|ae|af|ag|al|ao|aq|ar|au|aw|ax|az|bb|bd|' +
        'bf|bg|bh|bj|bm|bn|br|bs|bt|bv|bw|by|bz|cc|cd|cf|cg|ch|ci|ck|cl|cm|cn|cr|cv|cw|cx|' +
        'cy|cz|dj|dk|dm|dz|ec|ee|eg|er|es|et|eu|fi|fj|fk|fm|fo|fr|gb|gd|ge|gf|gg|gh|gi|gl|' +
        'gm|gn|gp|gq|gr|gs|gt|gu|gw|gy|hk|hm|hn|hr|ht|hu|id|ie|il|io|iq|ir|je|jm|jo|jp|kg|' +
        'kh|km|kn|kp|kr|kw|kz|lb|lc|li|lk|lr|ls|lt|lu|lv|mc|md|mg|mh|mk|ml|mm|mn|mp|mq|mr|' +
        'ms|mt|mv|mw|mx|mz|nc|nf|ng|nl|np|nr|nz|pa|pe|pf|pg|ph|pk|pl|pn|pr|ps|pt|pw|py|qa|' +
        'ro|rs|ru|rw|sb|sc|sd|sg|sh|sj|sk|sl|sm|sn|sr|ss|st|sv|sx|sy|sz|tc|td|tf|tg|th|tj|' +
        'tk|tl|tm|tn|tr|tt|tv|tw|tz|ua|ug|uk|uy|uz|vc|vg|vi|vn|wf|ws|ye|yt|za|zm|zw|' +
        'xn--[a-z0-9-]+|mockba|ykp|kom|het|pyc|moh|' +
        'vermögensberatung|' + nonLatinTld + ')';
      var dotObfSep = '(?:(?<![-_])' + bracketOpen + '(?:' +
        dotWord + '|\\.)' + bracketClose + '|\\s+' + dotWord +
        '\\s+|(?<![-_])' + dashRun + dotWord + dashRun + ')';
      var domainWordRe = new RegExp(
        '(?:' + contactStart + domainLabel + '(?:' +
        sepAtomic(dotObfSep, 1) + domainLabel + ')*' +
        sepAtomic(dotObfSep, 2) + tld + contactEnd +
        '|' + contactStart + letterLabel + '(?:' +
        sepAtomic(dotSep, 3) + domainLabel + ')*' +
        sepAtomic(dotSep, 4) + tld + contactEnd + ')',
        'iu');
      var domainLiteralRe = new RegExp(
        contactStart + domainLabel + '(?:\\.' + domainLabel +
        ')*\\.(?:[a-z]{2,24}|' + nonLatinTld + ')' + contactEnd +
        '(?:\\/\\S*)?', 'iu');
      /* Biên trái (?<![\w\p{L}\p{M}]) như server: local kéo
         dài sang trái tới biên mà vị trí @ không đổi, dãy chữ
         dài chỉ xét một điểm bắt đầu. */
      var emailSpacedRe = new RegExp(
        '(?<![\\w\\p{L}\\p{M}])[\\w.+\\p{L}\\p{M}-]+\\s*@\\s*' +
        '[\\w\\p{L}\\p{M}-]+' +
        '(?:\\s*\\.\\s*[\\w\\p{L}\\p{M}-]+)*\\s*\\.\\s*' +
        '(?:[a-z]{2,24}|' + nonLatinTld + ')' + contactEnd,
        'iu');
      /* Bỏ ngày hợp lệ thật trước khi xét SĐT như server
         (DD-MM-YYYY/DD/MM/YYYY/DD.MM.YYYY, YYYY-MM-DD, ngày
         tồn tại kể cả năm nhuận): Sale 01-01-2027 - 02-01-2027
         size 39 không rút thành SĐT; ngày hỏng/SĐT thật cạnh
         ngày vẫn bị bắt. */
      var noDates = t.replace(
        /\b(\d{1,2})([-/.])(\d{1,2})\2(\d{4})\b|\b(\d{4})([-/.])(\d{1,2})\6(\d{1,2})\b/g,
        function (m, d1, s1, mo1, y1, y2, s2, mo2, d2) {
          var d = Number(d1 || d2), mo = Number(mo1 || mo2),
            y = Number(y1 || y2);
          if (mo < 1 || mo > 12 || d < 1) return m;
          var leap = (y % 4 === 0 && y % 100 !== 0) ||
            y % 400 === 0;
          var dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31,
            30, 31, 30, 31][mo - 1];
          return d <= dim ? ' ' : m;
        })
        /* Giờ hợp lệ HH:MM[:SS]/24:00 bỏ như server:
           09:30-21:00 + size 39 không rút thành SĐT. */
        .replace(/\b(?:(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?|24:00)\b/g,
          ' ');
      /* SĐT chen chữ khi câu còn số phụ như server
         hasObfuscatedContactPhone: dãy nhóm số liên tiếp bắt
         đầu 0[1-9] cộng đúng 10 (84[1-9] đúng 11), phân cách
         không số tới 128 ký tự kể cả ;!? (chen dài 'lien he qua
         zalo nhe ban oi'), cổng giờ:phút
         09:30; size/giá/ngày hợp lệ không chặn oan. */
      function hasObfuscatedPhone(t) {
        var groups = [], re = /\d+/g, m;
        while ((m = re.exec(t)) !== null) {
          groups.push({ digits: m[0], start: m.index,
            end: m.index + m[0].length });
        }
        for (var i = 0; i < groups.length; i++) {
          var first = groups[i].digits, target = 0;
          if (first[0] === '0' &&
              (first.length === 1 || first[1] !== '0')) target = 10;
          else if (first.indexOf('84') === 0 &&
              (first.length === 2 || first[2] !== '0')) target = 11;
          if (!target || first.length > target) continue;
          var digits = first;
          for (var j = i + 1; j < groups.length &&
              digits.length < target; j++) {
            /* Cap 128 bằng hiệu vị trí trước khi cắt như
               server: phân cách dài tùy ý không sao chép/quét. */
            if (groups[j].start - groups[j - 1].end > 128) break;
            var sep = t.slice(groups[j - 1].end, groups[j].start);
            if (sep.indexOf(':') >= 0 &&
                groups[j - 1].digits.length === 2 &&
                Number(groups[j - 1].digits) <= 23 &&
                groups[j].digits.length === 2 &&
                Number(groups[j].digits) <= 59) break;
            if (digits.length + groups[j].digits.length > target) {
              break;
            }
            digits += groups[j].digits;
          }
          if (digits.length === target &&
              (/^0[1-9]\d{8}$/.test(digits) ||
               /^84[1-9]\d{8}$/.test(digits))) return true;
        }
        return false;
      }
      /* SĐT chen chữ/zero-width như server: rút ký tự không phải
         số/+ thành khoảng trắng, chuẩn hóa VN (+84 -> 0, đúng
         10 số 0[1-9]...) — 0901 abc 234567 bị bắt; câu còn số
         khác thì mẫu SĐT liền/cách dấu bên dưới bắt. */
      var digitsOnly = noDates.replace(/[^\d+]/g, ' ')
        .replace(/[\s.()-]/g, '');
      if (digitsOnly.indexOf('+84') === 0) {
        digitsOnly = '0' + digitsOnly.slice(3);
      } else if (/^84\d{9}$/.test(digitsOnly)) {
        digitsOnly = '0' + digitsOnly.slice(2);
      }
      /* Chấm kết câu + từ hoa đầu câu không phải domain như
         server: thay chấm biên câu bằng chấm fullwidth cho
         riêng xét domain; email at-sep xét text gốc vẫn chặn. */
      var tDomain = t.replace(/\.\s+(?=[A-Z][a-z])/g, '． ');
      return /https?:\/\/|www\./i.test(t) ||
        domainWordRe.test(tDomain) ||
        domainLiteralRe.test(tDomain) ||
        /(?<![^\s@])[^\s@]+@[^\s@]+\.[^\s@]+/.test(t) ||
        emailSpacedRe.test(t) ||
        emailWordRe.test(t) ||
        /^0[1-9]\d{8}$/.test(digitsOnly) ||
        hasObfuscatedPhone(noDates) ||
        /(?:\+?84|0)[\s.()-]*[1-9](?:[\s.()-]*\d){8}/.test(noDates);
    }
    return new Promise(function (resolve, reject) {
      if (fn === 'getBootstrap') return resolve({ shopName: 'KENDOMART', currency: 'VND',
        googleClientId: '', shippingFee: 0, freeShipFrom: 0, bankInfo: '',
        lowStockThreshold: DEMO_DB.lowStockThreshold == null ? 3 : DEMO_DB.lowStockThreshold,
        loyalty: { earnVndPerPoint: 10000, pointValueVnd: 1000,
          redeemMaxPercent: 50 },
        bundleRules: (DEMO_DB.bundleRules || []).filter(function (r) {
          var nowMs = Date.now();
          return r.active !== false && r.active !== 0 &&
            (!r.startsAt || new Date(r.startsAt).getTime() <= nowMs) &&
            (!r.endsAt || new Date(r.endsAt).getTime() > nowMs);
        }).slice().sort(function (a, b) {
          return (Number(b.priority || 0) - Number(a.priority || 0)) ||
            String(a.createdAt || '').localeCompare(
              String(b.createdAt || '')) ||
            String(a.id || '').localeCompare(String(b.id || ''));
        }),
        referral: { rewardPoints: 50, refereePoints: 20, minOrderVnd: 0 },
        analytics: { gaMeasurementId: '' },
        categories: DEMO_DB.categories, products: DEMO_DB.products });
      if (fn === 'adminSaveProduct') {
        var p = args[1];
        if (!p.name || !(p.price > 0)) return reject(new Error('Sản phẩm cần tên và giá > 0.'));
        /* Cùng logic server: http:// bị từ chối khi lưu (không ghi
           URL, kèm cảnh báo), URL xấu khác vẫn lỗi. */
        var demoImageWarning = '';
        if (/^http:\/\//i.test(String(p.imageUrl || ''))) {
          p.imageUrl = '';
          demoImageWarning = 'URL ảnh http:// đã bị từ chối khi lưu vì bị CSP chặn; hãy dùng https://.';
        }
        if (p.imageUrl && safeImageUrl(p.imageUrl) !== p.imageUrl) {
          return reject(new Error('URL ảnh không hợp lệ: chỉ nhận https:// hoặc đường dẫn nội bộ an toàn.'));
        }
        var seenDemoSku = {}, dupDemoSku = '';
        /* Cùng logic server: SKU cấp sản phẩm (p.sku) khác rỗng
           không được trùng products.sku/variants.sku của sản phẩm
           khác (loại trừ chính mình, trùng variant của chính mình
           thì được); SKU variant cũng không trùng products.sku
           của sản phẩm khác. Kiểm trước khi ghi DEMO_DB. Demo chạy
           đồng bộ trong một lượt JS (kiểm + ghi không có await ở
           giữa) nên không có race như server; kiểm tra này tương
           đương index/trigger guard chéo ở tầng DB phía server. */
        var productSkuKey = String(p.sku || '').trim().toLowerCase();
        if (productSkuKey) {
          DEMO_DB.products.forEach(function (x) {
            if (x.id === p.id) return;
            if (String(x.sku || '').trim().toLowerCase() ===
                productSkuKey) dupDemoSku = p.sku;
            (x.variants || []).forEach(function (xv) {
              if (String(xv.sku || '').trim().toLowerCase() ===
                  productSkuKey) dupDemoSku = p.sku;
            });
          });
        }
        (p.variants || []).forEach(function (v) {
          var key = String(v.sku || '').trim().toLowerCase();
          if (!key) return;
          if (seenDemoSku[key]) dupDemoSku = v.sku;
          seenDemoSku[key] = true;
          DEMO_DB.products.forEach(function (x) {
            if (x.id === p.id) return;
            if (String(x.sku || '').trim().toLowerCase() === key) {
              dupDemoSku = v.sku;
            }
            (x.variants || []).forEach(function (xv) {
              if (String(xv.sku || '').trim().toLowerCase() === key) {
                dupDemoSku = v.sku;
              }
            });
          });
        });
        if (dupDemoSku) {
          return reject(new Error('SKU đã tồn tại (không phân biệt hoa/thường): ' + dupDemoSku));
        }
        var baseSlug = String(p.slug || p.name).normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
          .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'muc';
        var takenSlugs = DEMO_DB.products.filter(function (x) { return x.id !== p.id; })
          .map(function (x) { return x.slug; });
        p.slug = baseSlug;
        for (var sn = 2; takenSlugs.indexOf(p.slug) >= 0; sn++) p.slug = baseSlug + '-' + sn;
        if (!p.createdAt) p.createdAt = new Date().toISOString();
        (p.variants || []).forEach(function (v, i) {
          if (!v.id) v.id = 'demo-var-' + Date.now() + '-' + i;
        });
        if (p.id) DEMO_DB.products = DEMO_DB.products.map(function (x) { return x.id === p.id ? p : x; });
        else { p.id = 'demo-' + Date.now(); DEMO_DB.products.push(p); }
        persistDemo();
        return resolve(demoImageWarning
          ? { id: p.id, imageUrlWarning: demoImageWarning } : { id: p.id });
      }
      if (fn === 'adminSaveCategory') {
        var c = args[1];
        c.id = String(c.id || '').toLowerCase().replace(/[^a-z0-9-]/g, '-');
        if (!c.id || !c.name) return reject(new Error('Danh mục cần mã và tên.'));
        var found = false;
        DEMO_DB.categories = DEMO_DB.categories.map(function (x) {
          if (x.id === c.id) { found = true; return c; } return x;
        });
        if (!found) DEMO_DB.categories.push(c);
        DEMO_DB.categories.sort(function (a, b) { return (a.sort || 99) - (b.sort || 99); });
        persistDemo();
        return resolve({ id: c.id });
      }
      if (fn === 'createOrder' || fn === 'previewOrder') {
        var t = cartTotals();
        return resolve({ code: 'KD-DEMO', total: t.total, subtotal: t.subtotal,
          shippingFee: t.ship, discount: 0,
          bundleDiscount: t.bundleDiscount || 0,
          bundleApplied: t.bundleApplied || [] });
      }
      /* Hỏi đáp xem trước: cùng vòng pending -> duyệt kèm trả lời,
         chỉ câu đã duyệt hiện công khai, dữ liệu trong bộ nhớ. */
      if (fn === 'productQuestions') {
        /* Công khai khớp server publicQuestion: whitelist trường,
           tuyệt đối không userId/email người hỏi; tên chứa
           email/SĐT/link thì che. Admin xem userId qua
           adminListQuestions riêng. */
        var qs = (DEMO_DB.questions || []).filter(function (q) {
          return q.productId === args[0] && q.status === 'approved';
        }).map(function (item) {
          var rawName = item.authorName || 'Khách hàng';
          var leak = demoContactLeak(rawName);
          return { id: item.id, productId: item.productId,
            question: item.question || '', answer: item.answer || '',
            authorName: leak ? 'Khách hàng' : rawName,
            createdAt: item.createdAt || '',
            answeredAt: item.answeredAt || null };
        });
        return resolve({ productId: args[0], count: qs.length,
          questions: qs });
      }
      if (fn === 'createQuestion') {
        /* Kiểm kiểu đúng server createQuestion, không String-hóa
           kiểu lạ thành nội dung: productId/id phải là chuỗi
           (thiếu/rỗng cả hai -> reject, dài >80 -> reject như
           optionalStringField), question/body/content phải là
           chuỗi (số/mảng/object/boolean -> reject, cắt 1000 như
           textField), name/guestName của khách vãng lai phải là
           chuỗi (cắt 60). Trường dự phòng chỉ dùng khi trường
           chính thiếu/rỗng, đúng thứ tự server. */
        var qd = args[0];
        if (!qd || typeof qd !== 'object' || Array.isArray(qd)) {
          return reject(new Error('Thiếu mã sản phẩm.'));
        }
        var demoOptString = function (field, label, max) {
          var v = qd[field];
          if (v === undefined || v === null || v === '') return '';
          if (typeof v !== 'string') {
            throw new Error(label + ' phải là chuỗi.');
          }
          var trimmed = v.trim();
          if (trimmed.length > max) {
            throw new Error(label + ' tối đa ' + max + ' ký tự.');
          }
          return trimmed;
        };
        var demoTextField = function (field, label, max) {
          var v = qd[field];
          if (v === undefined || v === null) return '';
          if (typeof v !== 'string') {
            throw new Error(label + ' phải là chuỗi.');
          }
          return v.trim().slice(0, max);
        };
        var qProductId = '';
        var qbody = '';
        try {
          qProductId = demoOptString('productId', 'Mã sản phẩm', 80) ||
            demoOptString('id', 'Mã sản phẩm', 80);
          if (!qProductId) throw new Error('Thiếu mã sản phẩm.');
          qbody = demoTextField('question', 'Câu hỏi', 1000) ||
            demoTextField('body', 'Câu hỏi', 1000) ||
            demoTextField('content', 'Câu hỏi', 1000);
        } catch (e) { return reject(e); }
        if (qbody.length < 10) {
          return reject(new Error('Câu hỏi cần ít nhất 10 ký tự.'));
        }
        if (demoContactLeak(qbody)) {
          return reject(new Error('Câu hỏi không được chứa liên kết, email hoặc số điện thoại.'));
        }
        var qname = '';
        if (state.user) {
          qname = state.user.name || 'Khách hàng';
        } else {
          try {
            qname = demoTextField('name', 'Tên hiển thị', 60) ||
              demoTextField('guestName', 'Tên hiển thị', 60);
          } catch (e) { return reject(e); }
          if (qname.length < 2) {
            return reject(new Error('Khách vãng lai cần nhập tên hiển thị (tối thiểu 2 ký tự) hoặc đăng nhập.'));
          }
          /* Tên guest chứa liên hệ chặn ngay như server; tên tài
             khoản chứa liên hệ vẫn gửi được nhưng che khi công
             khai ở productQuestions phía trên. */
          if (demoContactLeak(qname)) {
            return reject(new Error('Tên hiển thị không được chứa liên kết, email hoặc số điện thoại.'));
          }
        }
        /* Id duy nhất kể cả tạo nhiều câu cùng mili-giây: mốc thời
           gian + số thứ tự trong kho + ngẫu nhiên, kiểm trùng lặp. */
        var newQId = '';
        do {
          newQId = 'demo-q-' + Date.now() + '-' +
            (DEMO_DB.questions || []).length + '-' +
            Math.floor(Math.random() * 1000000000);
        } while ((DEMO_DB.questions || []).some(function (q) {
          return q.id === newQId;
        }));
        var newQ = { id: newQId, productId: qProductId,
          question: qbody, answer: '', authorName: qname,
          userId: state.user ? state.user.email : '',
          status: 'pending', createdAt: new Date().toISOString(),
          answeredAt: null,
          productName: (product(qProductId) || {}).name || '' };
        DEMO_DB.questions.push(newQ);
        persistDemo();
        return resolve({ id: newQ.id, status: 'pending',
          message: 'Đã gửi câu hỏi. Câu hỏi sẽ hiện sau khi shop trả lời và duyệt.' });
      }
      if (fn === 'adminListQuestions') {
        var qstatus = args[0] || 'pending';
        return resolve((DEMO_DB.questions || []).filter(function (q) {
          return qstatus === 'all' || q.status === qstatus;
        }));
      }
      if (fn === 'adminModerateQuestion') {
        var targetQ = (DEMO_DB.questions || []).filter(function (q) {
          return q.id === args[0];
        })[0];
        if (!targetQ) return reject(new Error('Không tìm thấy câu hỏi.'));
        var patchQ = args[1] || {};
        /* Kiểm tra TOÀN BỘ trước khi mutate (khớp server): duyệt
           không/trắng trả lời, sửa câu đã duyệt thành rỗng, hay
           trạng thái lạ đều reject và bản ghi giữ nguyên, không
           hiện công khai sau reject. answer gửi kèm phải là chuỗi
           thật: null/số/object không được String-hóa thành
           "null"/"123" rồi duyệt công khai. */
        if (patchQ.answer !== undefined &&
            typeof patchQ.answer !== 'string') {
          return reject(new Error('Câu trả lời phải là chuỗi.'));
        }
        var nextAnswer = patchQ.answer !== undefined
          ? patchQ.answer.trim() : (targetQ.answer || '');
        var nextStatus = patchQ.status ||
          (patchQ.answer !== undefined && nextAnswer
            ? 'approved' : targetQ.status);
        if (['pending', 'approved', 'rejected'].indexOf(nextStatus) < 0) {
          return reject(new Error('Trạng thái câu hỏi không hợp lệ.'));
        }
        if (nextStatus === 'approved' && !nextAnswer) {
          return reject(new Error('Duyệt câu hỏi cần kèm câu trả lời.'));
        }
        var answerChanged = patchQ.answer !== undefined &&
          nextAnswer !== (targetQ.answer || '');
        targetQ.answer = nextAnswer;
        targetQ.status = nextStatus;
        if (answerChanged && nextAnswer) {
          targetQ.answeredAt = new Date().toISOString();
        }
        persistDemo();
        return resolve({ ok: true, id: targetQ.id, status: targetQ.status });
      }
      /* Combo xem trước: CRUD trong bộ nhớ, bootstrap phát rule
         đang bật để catalog/giỏ gợi ý + tính giảm như server. */
      if (fn === 'adminListBundleRules') {
        return resolve({ items: DEMO_DB.bundleRules || [],
          timezone: 'Asia/Ho_Chi_Minh' });
      }
      if (fn === 'adminSaveBundleRule') {
        var bd = args[1] || {};
        var labelOf = function (type, id) {
          if (type === 'category') return catName(id);
          var prod = product(id);
          return prod ? prod.name : id;
        };
        if (!bd.leftId || !bd.rightId || !(bd.discountValue > 0)) {
          return reject(new Error('Combo cần đủ hai phía và giá trị giảm lớn hơn 0.'));
        }
        if (bd.discountType === 'percent' && bd.discountValue > 99) {
          return reject(new Error('Giảm combo theo % tối đa 99.'));
        }
        /* Id duy nhất kể cả lưu nhiều rule cùng mili-giây: mốc
           thời gian + số thứ tự trong kho + ngẫu nhiên, kiểm
           trùng lặp — không ghi đè rule vừa tạo. */
        var newRuleId = bd.id || '';
        if (!newRuleId) {
          do {
            newRuleId = 'demo-bundle-' + Date.now() + '-' +
              (DEMO_DB.bundleRules || []).length + '-' +
              Math.floor(Math.random() * 1000000000);
          } while ((DEMO_DB.bundleRules || []).some(function (r) {
            return r.id === newRuleId;
          }));
        }
        var rule = { id: newRuleId,
          name: bd.name || '', leftType: bd.leftType, leftId: bd.leftId,
          leftLabel: labelOf(bd.leftType, bd.leftId),
          rightType: bd.rightType, rightId: bd.rightId,
          rightLabel: labelOf(bd.rightType, bd.rightId),
          minQtyLeft: bd.minQtyLeft || 1, minQtyRight: bd.minQtyRight || 1,
          discountType: bd.discountType || 'percent',
          discountValue: bd.discountValue,
          maxDiscount: bd.maxDiscount || 0, priority: bd.priority || 0,
          startsAt: bd.startsAt || null, endsAt: bd.endsAt || null,
          startsAtVn: '', endsAtVn: '', active: bd.active !== false };
        var foundRule = false;
        DEMO_DB.bundleRules = (DEMO_DB.bundleRules || []).map(function (r) {
          if (r.id === rule.id) { foundRule = true; return rule; }
          return r;
        });
        if (!foundRule) DEMO_DB.bundleRules.push(rule);
        if (state.data) {
          state.data.bundleRules = DEMO_DB.bundleRules.filter(function (r) {
            return r.active !== false;
          });
        }
        persistDemo();
        return resolve({ id: rule.id });
      }
      if (fn === 'adminDeleteBundleRule') {
        DEMO_DB.bundleRules = (DEMO_DB.bundleRules || []).filter(function (r) {
          return r.id !== args[1];
        });
        if (state.data) {
          state.data.bundleRules = DEMO_DB.bundleRules.filter(function (r) {
            return r.active !== false;
          });
        }
        persistDemo();
        return resolve({ ok: true, id: args[1] });
      }
      /* Giới thiệu xem trước: mã cố định theo tài khoản giả định,
         không bịa lượt/điểm. */
      if (fn === 'myReferral') {
        return resolve({ code: 'MKDEMO2026',
          linkPath: '/login.html?mode=register&ref=MKDEMO2026',
          config: { rewardPoints: 50, refereePoints: 20, minOrderVnd: 0 },
          referredCount: 0, rewardedCount: 0, pointsEarned: 0,
          referrals: [], referredByStatus: '' });
      }
      if (fn === 'adminListReferrals') {
        return resolve({ config: { rewardPoints: 50, refereePoints: 20,
          minOrderVnd: 0 }, items: DEMO_DB.referrals || [] });
      }
      if (fn === 'listAddresses') return resolve(DEMO_DB.addresses || []);
      if (fn === 'createAddress' || fn === 'updateAddress' ||
          fn === 'deleteAddress' || fn === 'defaultAddress') {
        DEMO_DB.addresses = DEMO_DB.addresses || [];
        if (fn === 'createAddress') {
          var dup = DEMO_DB.addresses.filter(function (a) {
            return a.name === args[0].name && a.phone === args[0].phone &&
              (a.province || '') === (args[0].province || '') &&
              (a.district || '') === (args[0].district || '') &&
              (a.ward || '') === (args[0].ward || '') &&
              a.address === args[0].address;
          })[0];
          if (dup) {
            if (args[0].isDefault) DEMO_DB.addresses.forEach(function (a) {
              a.isDefault = a.id === dup.id;
            });
            persistDemo();
            return resolve(dup);
          }
          if (DEMO_DB.addresses.length >= 20) {
            return reject(new Error('Mỗi tài khoản lưu tối đa 20 địa chỉ.'));
          }
          var created = Object.assign({}, args[0],
            { id: 'demo-addr-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) });
          if (created.isDefault || !DEMO_DB.addresses.length) {
            DEMO_DB.addresses.forEach(function (a) { a.isDefault = false; });
            created.isDefault = true;
          }
          DEMO_DB.addresses.push(created);
          persistDemo();
          return resolve(created);
        }
        var target = DEMO_DB.addresses.filter(function (a) { return a.id === args[0]; })[0];
        if (!target) return reject(new Error('Không tìm thấy địa chỉ của bạn.'));
        if (fn === 'updateAddress') {
          var wasDefault = !!target.isDefault;
          if (args[1].isDefault === true) {
            DEMO_DB.addresses.forEach(function (a) { a.isDefault = false; });
          }
          Object.assign(target, args[1]);
          if (args[1].isDefault === undefined) target.isDefault = wasDefault;
          if (args[1].isDefault === false && wasDefault) {
            var others = DEMO_DB.addresses.filter(function (a) { return a.id !== target.id; });
            if (others.length) {
              target.isDefault = false;
              others[others.length - 1].isDefault = true;
            } else target.isDefault = true;
          }
        }
        if (fn === 'defaultAddress') {
          DEMO_DB.addresses.forEach(function (a) { a.isDefault = a.id === args[0]; });
        }
        if (fn === 'deleteAddress') {
          var wasDefault = target.isDefault;
          DEMO_DB.addresses = DEMO_DB.addresses.filter(function (a) { return a.id !== args[0]; });
          if (wasDefault && DEMO_DB.addresses.length) {
            DEMO_DB.addresses[DEMO_DB.addresses.length - 1].isDefault = true;
          }
        }
        persistDemo();
        return resolve(target);
      }
      if (fn === 'myOrders' || fn === 'adminListOrders') return resolve([]);
      if (fn === 'adminRefundOrderExtras') return resolve({ ok: true, pending: [] });
      if (fn === 'adminDashboard') {
        var threshold = DEMO_DB.lowStockThreshold == null ? 3 : DEMO_DB.lowStockThreshold;
        var lowVariants = [];
        DEMO_DB.products.forEach(function (prod) {
          (prod.variants || []).forEach(function (v) {
            if (v.active !== false && (v.stock || 0) <= threshold) {
              lowVariants.push({ variantId: v.id, productId: prod.id,
                productName: prod.name, sku: v.sku, size: v.size || '',
                stock: v.stock || 0 });
            }
          });
        });
        lowVariants.sort(function (a, b) { return a.stock - b.stock; });
        return resolve({ orderCount: 0, revenue: 0, todayRevenue: 0, byStatus: {},
          lowStock: DEMO_DB.products.filter(function (prod) {
            return (prod.stock || 0) <= threshold;
          }).map(function (prod) {
            return { id: prod.id, name: prod.name, stock: prod.stock || 0 };
          }),
          lowStockThreshold: threshold, lowStockVariants: lowVariants });
      }
      if (fn === 'adminSaveSetting') {
        if (args[1] === 'lowStockThreshold') {
          var n = Number(args[2]);
          if (!Number.isInteger(n) || n < 0 || n > 10000) {
            return reject(new Error('Ngưỡng tồn thấp phải là số nguyên từ 0 đến 10000.'));
          }
          DEMO_DB.lowStockThreshold = n;
          if (state.data) state.data.lowStockThreshold = n;
          persistDemo();
        }
        return resolve({ ok: true });
      }
      if (fn === 'stockAlert') {
        return resolve({ ok: true, status: 'pending',
          message: 'Bản xem trước: đã ghi nhận đăng ký thông báo (không gửi email thật).' });
      }
      if (fn === 'adminListUsers') return resolve([]);
      if (fn === 'suggest') {
        var q = String(args[0] || '').toLowerCase();
        return resolve({ items: DEMO_DB.products.filter(function (p) {
          return q.length >= 2 && (p.name + ' ' + (p.sku || '') + ' ' +
            (p.brand || '')).toLowerCase().indexOf(q) >= 0;
        }).slice(0, 8).map(function (p) {
          return { id: p.id, slug: p.slug || '', name: p.name,
            sku: p.sku || '', brand: p.brand || '',
            price: eff(p), imageUrl: safeImageUrl(p.imageUrl) };
        }) });
      }
      if (fn === 'productReviews') {
        return resolve({ productId: args[0], count: 0, average: 0, reviews: [] });
      }
      if (fn === 'createReview') {
        return reject(new Error('Bản xem trước không gửi được đánh giá. Đăng nhập shop thật để đánh giá.'));
      }
      if (fn === 'adminListReviews') return resolve([]);
      if (fn === 'getWishlist' || fn === 'addWishlist' ||
          fn === 'removeWishlist') {
        DEMO_DB.wishlist = DEMO_DB.wishlist || [];
        if (fn === 'addWishlist') {
          var wp = DEMO_DB.products.filter(function (x) {
            return x.id === args[0];
          })[0];
          if (!wp) return reject(new Error('Không tìm thấy sản phẩm đang bán.'));
          if (DEMO_DB.wishlist.indexOf(args[0]) < 0) {
            DEMO_DB.wishlist.push(args[0]);
          }
          persistDemo();
          return resolve({ ok: true, productId: args[0], inWishlist: true });
        }
        if (fn === 'removeWishlist') {
          DEMO_DB.wishlist = DEMO_DB.wishlist.filter(function (x) {
            return x !== args[0];
          });
          persistDemo();
          return resolve({ ok: true, productId: args[0], inWishlist: false });
        }
        var wItems = DEMO_DB.wishlist.map(function (id) {
          var prod = DEMO_DB.products.filter(function (x) {
            return x.id === id;
          })[0];
          return prod ? { productId: id, addedAt: '', product: prod } : null;
        }).filter(Boolean);
        return resolve({ items: wItems,
          productIds: wItems.map(function (i) { return i.productId; }) });
      }
      if (fn === 'adminReports') {
        var days = Math.max(1, Math.min(365, Number(args[0]) || 30));
        var series = [];
        for (var di = days - 1; di >= 0; di--) {
          series.push({ date: new Date(Date.now() - di * 864e5)
            .toISOString().slice(0, 10), revenue: 0, orders: 0 });
        }
        return resolve({ days: days, from: series[0].date,
          to: series[series.length - 1].date, revenueByDay: series,
          ordersByStatus: { new: 0, confirmed: 0, packing: 0,
            shipping: 0, delivered: 0, cancelled: 0 },
          topProducts: [],
          totals: { revenue: 0, orders: 0, averageOrderValue: 0 } });
      }
      if (fn === 'adminBackup') {
        return reject(new Error('Bản xem trước không có dữ liệu thật để sao lưu.'));
      }
      if (fn === 'lookupOrder') return reject(new Error('Bản xem trước không có đơn thật.'));
      resolve({ ok: true });
    });
  }

  /* ---------- Khởi động theo trang ---------- */
  /* initReveal đã chạy ở đầu file ngay sau khi gắn .js. */
  window.addEventListener('scroll', function () {
    var header = document.querySelector('header.site');
    if (header) header.classList.toggle('scrolled', window.scrollY > 24);
  }, { passive: true });

  /* Song ngữ + PWA khởi động ngay khi tải trang (mọi trang, không
     chờ refreshData quản trị): html lang + nút VI/EN + observer
     dịch nội dung động render sau theo ngôn ngữ đã lưu, và SW
     đăng ký ở production. */
  initI18n();
  initConsent();
  registerServiceWorker();
  /* F2: reveal chạy ngay, không chờ getBootstrap; bootstrap lỗi
     thì nội dung vẫn hiện thay vì ẩn vĩnh viễn dưới .js .reveal. */
  initReveal();

  call('getBootstrap').then(function (data) {
    state.data = sanitizeData(data);
    maybeLoadAnalytics();
    /* Biết GA ID rồi mới quyết hiện banner: có GA + chưa lựa
       chọn thì hiện, chưa cấu hình GA thì không phủ footer. */
    renderConsentBanner();
    /* SSR /catalog?cat=<slug>: quy về id danh mục cho bộ lọc client. */
    var catBySlug = state.data.categories.filter(function (c) {
      return c.slug && c.slug === state.catalog.cat;
    })[0];
    if (catBySlug) state.catalog.cat = catBySlug.id;
    return loadSession();
  }).then(function () {
    return Promise.all([loadServerCart(), loadWishlist()]);
  }).then(function () {
    renderChrome();
    startFlashCountdowns();
    initReveal();
    switch (page) {
      case 'home': initHome(); break;
      case 'catalog': initShopSections(); break;
      case 'products': initProducts(); break;
      case 'product': initProduct(); break;
      case 'cart': renderCartPage(); break;
      case 'checkout': initCheckout(); break;
      case 'login': initLogin(); break;
      case 'reset': initReset(); break;
      case 'verify': initVerify(); break;
      case 'account': initAccount(); break;
      case 'admin': initAdmin(); break;
      default: break; /* track/guide: nội dung tĩnh, form gọi hàm toàn cục */
    }
  }).catch(function (e) {
    initReveal();
    var main = document.querySelector('main');
    if (main) main.insertAdjacentHTML('afterbegin',
      '<div class="wrap"><div class="msg err u-block">' + esc(e.message) + '</div></div>');
  });
})();
