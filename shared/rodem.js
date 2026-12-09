/* =========================================================
 * RODEM 공통 클라이언트 (관리자 화면 · 키오스크 화면이 함께 사용)
 *  - 서버 통신, 상태 확인(폴링), 금액·옵션 표시, 품절 규칙, 영수증 출력 연결
 * 앱(Electron/안드로이드)에서는 window.RODEM_SERVER 에 서버 주소를 넣어 둡니다.
 * ========================================================= */
(function () {
  var SERVER = (window.RODEM_SERVER || '').replace(/\/$/, '');
  var PW_KEY = 'rodem.adminPw';

  /* ---------- 표시 ---------- */
  function fmt(n) { return (n || 0).toLocaleString('ko-KR'); }
  function won(n) { return fmt(n) + '원'; }
  function timeStr(ts) { var d = new Date(ts); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
  function fmtDate(d) {
    var p = d.split('-'); var dt = new Date(+p[0], +p[1] - 1, +p[2]);
    return +p[1] + '/' + +p[2] + ' (' + '일월화수목금토'[dt.getDay()] + ')';
  }
  function shotsOf(it) { return it.shots != null ? it.shots : (it.shot ? 1 : 0); }
  function optLabel(it) {
    var p = [];
    if (it.temp) p.push(it.temp.toUpperCase());
    var s = shotsOf(it); if (s) p.push(s > 1 ? '샷추가 ' + s : '샷추가');
    if (it.light) p.push('연하게');
    return p.join(' · ');
  }
  function labelOf(it) { var o = optLabel(it); return it.name + (o ? ' (' + o + ')' : ''); }
  function lineText(it) { return labelOf(it) + ' ×' + (it.qty || 1); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function asset(p) { return p && p.charAt(0) === '/' ? SERVER + p : p; }

  /* ---------- 메뉴·품절 ---------- */
  function allItems(menu) { var r = []; (menu ? menu.categories : []).forEach(function (c) { c.items.forEach(function (it) { r.push(Object.assign({ cat: c.cat }, it)); }); }); return r; }
  function temps(it) { var t = []; if (it.hot != null) t.push('hot'); if (it.ice != null) t.push('ice'); return t; }
  /** 메뉴 전체가 품절인지 (서버 lib/core.js isItemSoldout 과 같은 규칙) */
  function itemSoldout(it, so) {
    so = so || {}; var items = so.items || {}, tp = so.temps || {}, ing = so.ingredients || {};
    if (items[it.id]) return true;
    if ((it.ing || []).some(function (i) { return ing[i]; })) return true;
    var t = temps(it); return t.length > 0 && t.every(function (x) { return tp[x]; });
  }
  /** 품절 이유 (표시용) */
  function soldoutReason(it, so) {
    so = so || {}; var r = [];
    if ((so.items || {})[it.id]) r.push('직접 품절');
    (it.ing || []).forEach(function (i) { if ((so.ingredients || {})[i]) r.push(i + ' 소진'); });
    temps(it).forEach(function (t) { if ((so.temps || {})[t]) r.push(t.toUpperCase() + ' 불가'); });
    return r;
  }
  /** 메뉴별 옵션 허용 (편집 탭의 체크) — 값이 없으면 예전 규칙(샷: 분류 / 연하게: 항상) */
  function canShot(menu, it) { return it.shotOk != null ? !!it.shotOk : ((menu && menu.shotCats) || []).indexOf(it.cat) >= 0; }
  function canLight(it) { return it.lightOk != null ? !!it.lightOk : true; }
  function priceOf(menu, it, temp, shots) {
    var base = temp === 'hot' ? it.hot : temp === 'ice' ? it.ice : it.single;
    return (base || 0) + (Number(shots) || 0) * (menu.shotPrice || 0);
  }

  /* ---------- 서버 통신 ---------- */
  // 로그인 유지: 관리자 앱(4단계)에서는 컴퓨터를 껐다 켜기 전까지 유지(부팅 ID 비교),
  // 브라우저에서는 창을 닫으면 다시 로그인.
  function bootId() { return window.rodemNative && window.rodemNative.bootId ? String(window.rodemNative.bootId) : ''; }
  function getPw() {
    try {
      var b = bootId();
      if (b) { var v = JSON.parse(localStorage.getItem(PW_KEY) || 'null'); if (v && v.boot === b) return v.pw; localStorage.removeItem(PW_KEY); }
      return sessionStorage.getItem(PW_KEY) || '';
    } catch (e) { return ''; }
  }
  function setPw(pw) {
    try {
      var b = bootId();
      if (b) localStorage.setItem(PW_KEY, JSON.stringify({ pw: pw, boot: b }));
      else sessionStorage.setItem(PW_KEY, pw);
    } catch (e) {}
  }
  function clearPw() { try { localStorage.removeItem(PW_KEY); sessionStorage.removeItem(PW_KEY); } catch (e) {} }

  function request(method, path, body, admin) {
    var headers = { 'Content-Type': 'application/json' };
    if (admin) headers['X-Admin-Password'] = typeof admin === 'string' ? admin : getPw();
    return fetch(SERVER + path, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) { var e = new Error(data.error || ('HTTP ' + res.status)); e.status = res.status; e.data = data; throw e; }
          return data;
        });
      });
  }
  var api = {
    login: function (pw) { return request('POST', '/api/admin', { action: 'login' }, pw); },
    state: function (q, admin) { return request('GET', '/api/state?' + new URLSearchParams(q).toString(), null, admin); },
    placeOrder: function (o) { return request('POST', '/api/orders', o); },
    updateOrder: function (id, patch) { return request('PUT', '/api/orders', Object.assign({ id: id }, patch), true); },
    deleteOrder: function (id) { return request('DELETE', '/api/orders', { id: id }, true); },
    setOpen: function (open) { return request('POST', '/api/orders', { action: 'setOpen', open: open }, true); },
    clearOverride: function () { return request('POST', '/api/orders', { action: 'clearOverride' }, true); },
    resetNumber: function () { return request('POST', '/api/orders', { action: 'resetNumber' }, true); },
    saveMenu: function (menu) { return request('PUT', '/api/admin', { type: 'menu', menu: menu }, true); },
    saveSoldout: function (so) { return request('PUT', '/api/admin', { type: 'soldout', soldout: so }, true); },
    saveReceipt: function (r) { return request('PUT', '/api/admin', { type: 'receipt', receipt: r }, true); },
    uploadPhoto: function (id, dataUrl) { return request('POST', '/api/admin', { action: 'photo', id: id, dataUrl: dataUrl }, true); },
    getSales: function () { return request('GET', '/api/sales', null, true); },
    saveCosts: function (costs) { return request('POST', '/api/sales', { action: 'cost', costs: costs }, true); },
    importSales: function () { return request('POST', '/api/sales', { action: 'import' }, true); },
    restoreSales: function (salesByDate, costs) { return request('POST', '/api/sales', { action: 'restore', salesByDate: salesByDate, costs: costs }, true); },
    updateSale: function (date, id, items, total) { return request('PUT', '/api/sales', { saleDate: date, id: id, items: items, total: total }, true); },
    deleteSale: function (date, id) { return request('DELETE', '/api/sales', { saleDate: date, id: id }, true); }
  };

  /* ---------- 운영 시간 (서버가 보내준 schedule 로 계산) ---------- */
  function kstParts(ts) { var d = new Date(ts + 9 * 3600000); return { day: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes() }; }
  function inSchedule(schedule, ts) {
    if (!schedule) return false; var p = kstParts(ts);
    return p.day === schedule.weekday && schedule.windows.some(function (w) { return p.min >= w.start && p.min < w.end; });
  }

  /* ---------- 상태 확인(폴링) ----------
   * 영업중이거나 운영시간이면 4초마다 서버를 확인합니다.
   * 마감 중에는 일요일 8~15시(한국)에 15초마다, 그 밖에는 1분마다 확인합니다 → 관리자가 직접 '영업중'을 눌러도 키오스크가 금방 열림.
   * 바뀐 게 없으면 서버는 Redis 명령 1회만 씁니다(무료 한도 월 50만 회). 운영시간 시작·수동 설정이 끝나는 시각에는 바로 다시 확인합니다. */
  var FAST = 4000, SUNDAY = 15 * 1000, SLOW = 60 * 1000;
  function sundayDaytime(ts) { var p = kstParts(ts); return p.day === 0 && p.min >= 8 * 60 && p.min < 15 * 60; }
  function createPoller(opts) {
    var st = { ver: null, open: null, soldout: null, menu: null, receipt: null, orders: [], schedule: null, now: 0 };
    var timer = null, stopped = false, busy = false, offset = 0;
    function interval() {
      var now = Date.now() + offset;
      if ((st.open && st.open.isOpen) || inSchedule(st.schedule, now)) return FAST;
      var wait = sundayDaytime(now) ? SUNDAY : SLOW;
      if (st.open && st.open.until) wait = Math.min(wait, Math.max(1000, st.open.until - now + 1500));
      return wait;
    }
    function schedule(ms) { clearTimeout(timer); if (!stopped) timer = setTimeout(tick, ms); }
    function tick(force) {
      if (busy) return Promise.resolve(st);
      busy = true;
      var q = {};
      if (st.ver && !force) { q.live = st.ver.live; q.menu = st.ver.menu; }
      if (opts.orders) q.orders = '1';
      return api.state(q, !!opts.orders).then(function (s) {
        if (s.changed) {
          st.ver = s.ver; st.open = s.open; st.soldout = s.soldout; st.schedule = s.schedule;
          if (s.now) { offset = s.now - Date.now(); st.now = s.now; }
          if (s.menu) { st.menu = s.menu; st.receipt = s.receipt; }
          if (s.orders) st.orders = s.orders;
          opts.onState && opts.onState(st, s);
        } else if (st.open && st.open.until && Date.now() + offset >= st.open.until) {
          // 시간이 지나 영업 상태가 바뀔 시점 → 강제로 전체 다시 받기
          busy = false; return tick(true);
        }
        opts.onOk && opts.onOk();
        return st;
      }).catch(function (e) { opts.onError && opts.onError(e); return st; })
        .then(function (r) { busy = false; schedule(interval()); return r; });
    }
    return {
      state: st,
      start: function () { stopped = false; return tick(true); },
      refresh: function () { return tick(true); },
      stop: function () { stopped = true; clearTimeout(timer); }
    };
  }

  /* ---------- 영수증 출력 ----------
   * 관리자 앱 v1.2~: 영수증 설정(layout)으로 화면에서 출력 명령을 만들어 앱에 넘김 (shared/receipt.js)
   * 관리자 앱 v1.0~1.1: 앱 안의 고정 레이아웃
   * 브라우저: 기존 프린트 서버(localhost:4000, start.bat) */
  function printPayload(order, mode) {
    return {
      mode: mode, orderNumber: order.number, name: order.bell, bell: order.bell,
      items: (order.items || []).map(function (it) { return { name: it.name, quantity: it.qty, price: it.price, options: optLabel(it) }; }),
      total: order.total, cash: order.cash, coupon: order.coupon
    };
  }
  /** mode: 'ticket' | 'receipt' | 'both' | 'auto'(설정의 자동출력) | 'reprint'(설정의 재출력) */
  function printOrder(order, mode, layout) {
    var N = window.rodemNative, RC = window.RODEM_RECEIPT;
    var s = RC ? RC.normalize(layout) : null;
    if (mode === 'auto') mode = s ? s.autoMode : 'ticket';
    if (mode === 'reprint') mode = s ? s.reprintMode : 'both';
    var payload = printPayload(order, mode);
    if (N && N.printJobs && RC) return N.printJobs(RC.build(payload, s, mode));
    if (N && N.print) return N.print(payload);
    return fetch('http://localhost:4000/print', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      .then(function (r) { return r.json(); }).then(function (d) { if (!d.success) throw new Error(d.error || '출력 실패'); return d; });
  }

  window.RODEM = {
    SERVER: SERVER, fmt: fmt, won: won, timeStr: timeStr, fmtDate: fmtDate, esc: esc, asset: asset,
    shotsOf: shotsOf, optLabel: optLabel, labelOf: labelOf, lineText: lineText,
    allItems: allItems, temps: temps, canShot: canShot, canLight: canLight, itemSoldout: itemSoldout, soldoutReason: soldoutReason, priceOf: priceOf,
    api: api, getPw: getPw, setPw: setPw, clearPw: clearPw, inSchedule: inSchedule, createPoller: createPoller, printOrder: printOrder, printPayload: printPayload
  };
})();
