/* RODEM 영수증 레이아웃 (5단계)
 * 설정(서버 app:receipt) + 주문 → 출력 명령 목록(ops)
 *   ops = [['init'], ['align', 0|1|2], ['size', 0x00|0x01|0x10|0x11|0x22], ['text', '...'], ['cut', 줄수]]
 * - 관리자 앱(v1.2.0~)은 ops 를 받아 ESC/POS(euc-kr)로 바꿔 프린터로 보냄 → 레이아웃을 바꿔도 앱 재설치 필요 없음
 * - 영수증 탭 미리보기도 같은 ops 로 그림 → 미리보기 = 실제 출력
 * - 기본값은 기존 프린트 서버(server.js)와 바이트 단위로 같은 출력
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RODEM_RECEIPT = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var SIZES = { '1x': 0x00, 'h2': 0x01, 'w2': 0x10, '2x': 0x11, '3x': 0x22 };
  var SIZE_LABELS = [['1x', '기본'], ['h2', '세로 2배'], ['w2', '가로 2배'], ['2x', '2배'], ['3x', '3배']];
  var ALIGNS = { left: 0, center: 1, right: 2 };

  var DEFAULTS = {
    v: 1,
    paperCols: 48,          // 종이 한 줄 글자 수 (영문 기준, 80mm = 48)
    lineLen: 32,            // 구분선 길이
    autoMode: 'ticket',     // 새 주문 자동출력: ticket | receipt | both
    reprintMode: 'both',    // 재출력
    ticket: {
      title: '[ 주문증 ]', titleSize: '2x',
      bellLabel: '진동벨', bellSize: '3x',
      showOrderNo: true, showTime: true,
      itemSize: '2x', optSize: 'h2',
      showNotes: true,
      showTotal: true, totalSize: '1x', totalAlign: 'right',
      footer: '', feed: 3
    },
    receipt: {
      name: '로뎀카페', nameSize: '2x',
      sub: 'RODEM CAFE', subSize: '1x',
      bellSize: 'h2',
      showOrderNo: true, showTime: true,
      itemSize: '1x', priceStyle: 'below',   // below: 금액을 다음 줄 | right: 같은 줄 오른쪽
      totalSize: 'h2',
      showNotes: true,
      footer: '', feed: 3
    }
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  /** 저장된 설정 + 기본값 (빠진 값은 기본값으로) */
  function normalize(s) {
    var d = clone(DEFAULTS); s = s && typeof s === 'object' ? s : {};
    ['paperCols', 'lineLen', 'autoMode', 'reprintMode'].forEach(function (k) { if (s[k] != null) d[k] = s[k]; });
    ['ticket', 'receipt'].forEach(function (doc) {
      var src = s[doc] || {};
      Object.keys(d[doc]).forEach(function (k) { if (src[k] != null && typeof src[k] === typeof d[doc][k]) d[doc][k] = src[k]; });
    });
    d.paperCols = [32, 48].indexOf(+d.paperCols) >= 0 ? +d.paperCols : 48;
    d.lineLen = Math.max(8, Math.min(d.paperCols, Math.round(+d.lineLen) || 32));
    ['autoMode', 'reprintMode'].forEach(function (k) { if (['ticket', 'receipt', 'both'].indexOf(d[k]) < 0) d[k] = DEFAULTS[k]; });
    ['ticket', 'receipt'].forEach(function (doc) {
      var o = d[doc];
      Object.keys(o).forEach(function (k) { if (/Size$/.test(k) && !(o[k] in SIZES)) o[k] = DEFAULTS[doc][k]; });
      o.feed = Math.max(0, Math.min(10, Math.round(o.feed)));
      ['title', 'bellLabel', 'name', 'sub', 'footer'].forEach(function (k) { if (k in o) o[k] = String(o[k]).slice(0, 200); });
    });
    if (!(d.ticket.totalAlign in ALIGNS)) d.ticket.totalAlign = 'right';
    if (['below', 'right'].indexOf(d.receipt.priceStyle) < 0) d.receipt.priceStyle = 'below';
    return d;
  }

  /* ---------- 글자 폭 ---------- */
  // EUC-KR 에서 2바이트인 글자(한글·한자·· 같은 기호)는 프린터에서 2칸을 차지함
  function isWide(ch) { return ch.codePointAt(0) > 0x7e; }
  function colsOf(str) { var n = 0; for (var ch of String(str)) n += isWide(ch) ? 2 : 1; return n; }
  function hmul(code) { return ((code >> 4) & 0x0f) + 1; }   // 가로 배율
  function vmul(code) { return (code & 0x0f) + 1; }          // 세로 배율

  function won(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function nowStr(d) { return (d || new Date()).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }); }
  function bellOf(o) { return o.bell != null && o.bell !== '' ? o.bell : (o.name != null && o.name !== '' ? o.name : '-'); }
  function noOf(o) { return o.orderNumber != null ? o.orderNumber : '-'; }

  /* ---------- 주문 → ops ----------
   * order: 기존 출력 payload 형식 { orderNumber, bell, items:[{name, quantity, price, options}], total, cash, coupon }
   * opts.now: 시각 고정(미리보기·테스트용) */
  function ticketOps(order, s, opts) {
    var t = s.ticket, LINE = repeat('-', s.lineLen) + '\n', o = [], now = nowStr(opts && opts.now);
    o.push(['init']);
    if (t.title) {
      o.push(['align', 1], ['size', SIZES[t.titleSize]], ['text', t.title + '\n'], ['size', 0]);
    }
    o.push(['text', LINE]);
    o.push(['align', 1]);
    if (t.bellLabel) o.push(['text', t.bellLabel + '\n']);
    o.push(['size', SIZES[t.bellSize]], ['text', bellOf(order) + '번\n'], ['size', 0]);
    o.push(['align', 0]);
    if (t.showOrderNo) o.push(['text', '주문번호  ' + noOf(order) + '번\n']);
    if (t.showTime) o.push(['text', '시간  ' + now + '\n']);
    o.push(['text', LINE]);
    (order.items || []).forEach(function (it) {
      o.push(['size', SIZES[t.itemSize]], ['text', (it.name || '') + ' x' + (it.quantity || 1) + '\n']);
      if (it.options) o.push(['size', SIZES[t.optSize]], ['text', '  ' + it.options + '\n']);
      o.push(['size', 0]);
    });
    o.push(['text', LINE]);
    if (t.showNotes) {
      if (order.cash) o.push(['text', '* 현금결제 예정\n']);
      if (order.coupon) o.push(['text', '* 쿠폰 사용 예정\n']);
    }
    if (t.showTotal) {
      o.push(['align', ALIGNS[t.totalAlign]]);
      if (t.totalSize !== '1x') o.push(['size', SIZES[t.totalSize]]);
      o.push(['text', '합계  ' + won(order.total) + '원\n']);
      if (t.totalSize !== '1x') o.push(['size', 0]);
      o.push(['align', 0]);
    }
    footerOps(o, t.footer);
    o.push(['cut', t.feed]);
    return o;
  }

  function receiptOps(order, s, opts) {
    var r = s.receipt, LINE = repeat('-', s.lineLen) + '\n', o = [], now = nowStr(opts && opts.now);
    o.push(['init'], ['align', 1]);
    if (r.name) o.push(['size', SIZES[r.nameSize]], ['text', r.name + '\n']);
    o.push(['size', SIZES[r.subSize]]);
    if (r.sub) o.push(['text', r.sub + '\n']);
    if (r.subSize !== '1x') o.push(['size', 0]);
    o.push(['text', LINE]);
    o.push(['align', 0], ['size', SIZES[r.bellSize]], ['text', '진동벨  ' + bellOf(order) + '번\n'], ['size', 0]);
    if (r.showOrderNo) o.push(['text', '주문번호  ' + noOf(order) + '번\n']);
    if (r.showTime) o.push(['text', '시간  ' + now + '\n']);
    o.push(['text', LINE]);
    var isz = SIZES[r.itemSize], cols = Math.floor(s.paperCols / hmul(isz));
    if (isz) o.push(['size', isz]);
    (order.items || []).forEach(function (it) {
      var qty = it.quantity || 1, price = won((it.price || 0) * qty) + '원', head = (it.name || '') + '  x' + qty;
      if (r.priceStyle === 'right') {
        var gap = cols - colsOf(head) - colsOf(price);
        if (gap >= 2) o.push(['text', head + repeat(' ', gap) + price + '\n']);
        else o.push(['text', head + '\n'], ['text', repeat(' ', Math.max(0, cols - colsOf(price))) + price + '\n']);
        if (it.options) o.push(['text', '   (' + it.options + ')\n']);
      } else {
        o.push(['text', head + '\n']);
        if (it.options) o.push(['text', '   (' + it.options + ')\n']);
        o.push(['text', '   ' + price + '\n']);
      }
    });
    if (isz) o.push(['size', 0]);
    o.push(['text', LINE]);
    o.push(['size', SIZES[r.totalSize]], ['text', '합계  ' + won(order.total) + '원\n'], ['size', 0]);
    if (r.showNotes) {
      if (order.cash) o.push(['text', '* 현금결제 예정\n']);
      if (order.coupon) o.push(['text', '* 쿠폰 사용 예정\n']);
    }
    footerOps(o, r.footer);
    o.push(['cut', r.feed]);
    return o;
  }

  function footerOps(o, footer) {
    if (!footer) return;
    o.push(['align', 1], ['text', footer.replace(/\r/g, '') + '\n'], ['align', 0]);
  }
  function repeat(ch, n) { var r = ''; for (var i = 0; i < n; i++) r += ch; return r; }

  /** mode: ticket | receipt | both → 출력할 종이 목록 */
  function build(order, settings, mode, opts) {
    var s = normalize(settings), m = mode || 'both', jobs = [];
    if (m === 'ticket' || m === 'both') jobs.push(ticketOps(order, s, opts));
    if (m === 'receipt' || m === 'both') jobs.push(receiptOps(order, s, opts));
    return jobs;
  }

  /* ---------- 미리보기: ops → 줄 목록 (프린터처럼 폭을 넘으면 다음 줄로) ----------
   * 반환: [{ align, height, segs:[{ch, wide, size}] }] */
  function layoutLines(ops, paperCols) {
    var lines = [], align = 0, size = 0, cur = null, used = 0;
    function newLine() { cur = { align: align, segs: [], height: vmul(size) }; used = 0; }
    function flush() { if (!cur) newLine(); lines.push(cur); cur = null; }
    ops.forEach(function (op) {
      if (op[0] === 'init') { align = 0; size = 0; }
      else if (op[0] === 'align') { align = op[1]; if (cur && !cur.segs.length) cur.align = align; }
      else if (op[0] === 'size') size = op[1];
      else if (op[0] === 'text') {
        for (var ch of String(op[1])) {
          if (ch === '\n') { flush(); continue; }
          if (!cur) newLine();
          var w = (isWide(ch) ? 2 : 1) * hmul(size);
          if (used + w > paperCols && cur.segs.length) { flush(); newLine(); }
          cur.segs.push({ ch: ch, wide: isWide(ch), size: size });
          used += w; cur.height = Math.max(cur.height, vmul(size));
        }
      } else if (op[0] === 'cut') {
        if (cur) flush();
        for (var i = 0; i < op[1]; i++) lines.push({ align: 0, segs: [], height: 1 });
        lines.push({ cut: true });
      }
    });
    if (cur) flush();
    return lines;
  }

  var SAMPLE = {
    orderNumber: 12, bell: 7, total: 9500, cash: true, coupon: false,
    items: [
      { name: '아메리카노', quantity: 2, price: 2500, options: 'ICE · 샷추가' },
      { name: '카페라떼', quantity: 1, price: 2000, options: 'HOT · 연하게' },
      { name: '크로플', quantity: 1, price: 2500, options: '' }
    ]
  };

  return { DEFAULTS: DEFAULTS, SIZES: SIZES, SIZE_LABELS: SIZE_LABELS, normalize: normalize, build: build,
    ticketOps: ticketOps, receiptOps: receiptOps, layoutLines: layoutLines, colsOf: colsOf, SAMPLE: SAMPLE, nowStr: nowStr };
});
