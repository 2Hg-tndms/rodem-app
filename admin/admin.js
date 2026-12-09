/* =========================================================
 * RODEM 관리자 화면
 *  카운터(주문 / 품절) · 매출 · 편집(메뉴·가격·사진)
 *  비밀번호는 서버가 확인합니다 (Vercel 환경변수 ADMIN_PASSWORD).
 * ========================================================= */
(function () {
  var R = window.RODEM, api = R.api, esc = R.esc, won = R.won;
  var $app = document.getElementById('app'), $modal = document.getElementById('modal'), $toast = document.getElementById('toast');

  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem('rodem.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('rodem.' + k, JSON.stringify(v)); } catch (e) {} }
  };

  var S = {
    authed: false, tab: 'counter', sub: 'orders', filter: 'pending',
    autoPrint: LS.get('autoPrint', true), printHere: LS.get('printHere', true),
    st: null, netOk: true,
    edit: null,                    // 주문 수정 창 {ctx, date, order, shot, light, saving}
    sales: null, salesView: 'week', openKey: null, ordersOpen: false, collapsed: {}, costs: {}, costLabel: '원가 저장',
    draft: null, dirty: false, saving: false,
    rc: null, rcBase: null, rcDirty: false, rcSaving: false, rcDoc: 'ticket', rcSample: 'sample'
  };
  var poller = null, printed = {}, primed = false;

  function toast(msg) {
    var d = document.createElement('div'); d.textContent = msg; $toast.appendChild(d);
    setTimeout(function () { d.remove(); }, 2600);
  }
  /* ---------- 확인·안내 창 (브라우저 기본 창 대신, 화면 디자인 그대로) ---------- */
  var $dlg = document.createElement('div'); $dlg.id = 'dialog'; document.body.appendChild($dlg);
  function dialog(msg, buttons) {
    return new Promise(function (resolve) {
      var lines = String(msg).split('\n'), title = lines.shift(), body = lines.join('\n').trim();
      $dlg.innerHTML = '<div class="scrim dlg-scrim"><div class="card dlg">' +
        '<div class="dlg-eye">' + (buttons.length > 1 ? 'CONFIRM' : 'NOTICE') + '</div>' +
        '<div class="dlg-title">' + esc(title) + '</div>' + (body ? '<div class="dlg-body">' + esc(body) + '</div>' : '') +
        '<div class="dlg-btns">' + buttons.map(function (b, i) {
          return '<button class="btn ' + (b.cls || '') + '" data-dlg="' + i + '">' + esc(b.label) + '</button>';
        }).join('') + '</div></div></div>';
      var done = function (v) { document.removeEventListener('keydown', key, true); $dlg.innerHTML = ''; resolve(v); };
      var key = function (e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(buttons.length > 1 ? false : true); }
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(true); }
      };
      document.addEventListener('keydown', key, true);
      $dlg.querySelector('.dlg-scrim').addEventListener('click', function (e) {
        var b = e.target.closest('[data-dlg]');
        if (b) { e.stopPropagation(); done(buttons[+b.dataset.dlg].value); }
        else if (e.target.classList.contains('dlg-scrim')) { e.stopPropagation(); done(buttons.length > 1 ? false : true); }
      });
      var last = $dlg.querySelectorAll('[data-dlg]'); last[last.length - 1].focus();
    });
  }
  /** 확인 창: 예 → true, 아니오 → false */
  function ask(msg, okLabel, danger) { return dialog(msg, [{ label: '취소', value: false }, { label: okLabel || '확인', value: true, cls: danger ? 'dangerfill' : 'primary' }]); }
  /** 안내 창 */
  function say(msg) { return dialog(msg, [{ label: '확인', value: true, cls: 'primary' }]); }

  /* ---------- 프린터 (관리자 앱에서만): 드라이버 확인 · 설치 안내 · 프린터 선택 · 테스트 출력 ---------- */
  var NP = window.rodemNative && window.rodemNative.printer;
  var $pm = document.createElement('div'); $pm.id = 'printer-modal'; document.body.appendChild($pm);
  var PRN = { st: null, busy: false, open: false, autoShown: false, msg: '' };
  // SLK-TS400 제품 페이지 (드라이버 다운로드). window.open → 앱이 기본 인터넷 창으로 엶
  var DRIVER_URL = 'https://qr-sewoo.com/product/slk-ts400';
  function cleanErr(e) { return String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); }
  function checkPrinter(auto) {
    if (!NP) return Promise.resolve(null);
    PRN.busy = true; if (PRN.open) renderPrinter();
    return NP.status().then(function (st) { PRN.st = st; }, function (e) { PRN.st = { ok: false, state: 'error', error: cleanErr(e), printers: [] }; })
      .then(function () {
        PRN.busy = false; renderTop(); if (PRN.open) renderPrinter();
        // 드라이버가 없거나 프린터를 못 찾으면, 출력 담당 컴퓨터에서는 안내 창을 한 번 띄움
        if (auto && !PRN.autoShown && S.printHere && PRN.st && !PRN.st.ok && PRN.st.state !== 'unsupported') { PRN.autoShown = true; openPrinter(); }
        return PRN.st;
      });
  }
  /* ---------- 앱 자동 업데이트 (관리자 앱 v1.4~) ---------- */
  var NU = window.rodemNative && window.rodemNative.update;
  var UPD = null;
  if (NU) {
    NU.status().then(function (st) { UPD = st; renderTop(); }, function () {});
    NU.onStatus(function (st) { var was = UPD && UPD.state; UPD = st; if (was !== st.state) renderTop(); });
  }
  function updChip() {
    if (!UPD || UPD.state !== 'ready') return '';
    return '<button class="btn sm upd-chip" data-act="updInstall" title="새 버전으로 업데이트">새 버전 ' + esc(UPD.version) + ' 준비됨</button>';
  }
  async function updInstall() {
    if (!UPD || UPD.state !== 'ready') return;
    if (!await ask('RODEM ' + UPD.version + ' 으로 업데이트할까요?\n앱이 잠깐 꺼졌다가 다시 켜져요 (10초쯤)\n지금 안 해도 다음에 앱을 끌 때 저절로 설치돼요')) return;
    NU.install();
  }
  if (window.rodemNative && window.rodemNative.version) {
    var $ver = document.createElement('div'); $ver.className = 'app-ver'; $ver.textContent = 'RODEM v' + window.rodemNative.version;
    document.body.appendChild($ver);
  }

  function prnChip() {
    if (!NP) return '';
    var st = PRN.st, cls = 'prn-chip', label;
    if (!st) label = '프린터 확인 중…';
    else if (st.ok) { cls += ' ok'; label = '프린터 연결됨'; }
    else if (st.state === 'no-driver') { cls += ' bad'; label = '⚠ 프린터 드라이버 없음'; }
    else if (st.state === 'no-printer') { cls += ' bad'; label = '⚠ 프린터 없음'; }
    else { cls += ' bad'; label = '⚠ 프린터 확인 필요'; }
    return '<button class="btn sm ' + cls + '" data-act="prnOpen" title="프린터 설정">' + label + '</button>';
  }
  function openPrinter() { PRN.open = true; PRN.msg = ''; renderPrinter(); }
  function closePrinter() { PRN.open = false; $pm.innerHTML = ''; }
  function prnSteps() {
    return '<ol class="prn-steps">' +
      '<li>아래 <b>드라이버 받으러 가기</b>를 누르면 세우테크 SLK-TS400 페이지가 열려요. 거기서 <b>SEWOO TECH Lite Printer Driver</b>를 받아요.</li>' +
      '<li>프린터를 USB로 연결하고 전원을 켜요.</li>' +
      '<li>받은 파일을 실행해 설치해요. 기종은 <b>SLK-TS400</b>, 포트는 <b>USB</b>를 골라요.</li>' +
      '<li>설치가 끝나면 아래 <b>다시 확인</b>을 눌러요.</li></ol>';
  }
  function renderPrinter() {
    if (!PRN.open) return;
    var st = PRN.st, h = '<div class="scrim prn-scrim" data-act="prnScrim"><div class="card dialog prn">' +
      '<div class="dlg-eye">PRINTER</div><h3>프린터</h3>';
    if (PRN.busy && !st) h += '<p class="prn-state">확인하는 중…</p>';
    else if (!st) h += '';
    else if (st.ok) {
      h += '<p class="prn-state ok">● 출력 준비됨</p><div class="prn-info"><div><span>사용할 프린터</span><b>' + esc(st.printer) + '</b></div>' +
        '<div><span>포트</span><b>' + esc(st.port || '-') + '</b></div>' +
        (st.printerStatus && !/normal/i.test(st.printerStatus) ? '<div><span>상태</span><b>' + esc(st.printerStatus) + '</b></div>' : '') +
        '<div><span>드라이버</span><b>' + (st.driverInstalled ? '설치됨' : '세우테크 드라이버는 확인 안 됨') + '</b></div></div>';
    } else if (st.state === 'no-driver') {
      h += '<p class="prn-state bad">⚠ 이 컴퓨터에 SEWOO 프린터 드라이버가 설치되어 있지 않아요</p>' +
        '<p class="prn-desc">SEWOO 프린터는 드라이버가 있어야 출력돼요. 한 번만 설치하면 돼요.</p>' + prnSteps();
    } else if (st.state === 'no-printer') {
      h += '<p class="prn-state bad">⚠ 드라이버는 있지만 SEWOO 프린터를 찾지 못했어요</p>' +
        '<p class="prn-desc">프린터의 USB 연결과 전원을 확인하고 다시 확인을 눌러 주세요. 그래도 없으면 드라이버 설치 프로그램을 다시 실행해 프린터를 추가해 주세요. 아래 목록에서 직접 골라도 돼요.</p>';
    } else if (st.state === 'spooler') {
      h += '<p class="prn-state bad">⚠ Windows 인쇄 기능(Print Spooler)이 꺼져 있어요</p><p class="prn-desc">컴퓨터를 다시 시작해 보세요.</p>';
    } else {
      h += '<p class="prn-state bad">⚠ 프린터를 확인하지 못했어요</p><p class="prn-desc">' + esc(st.error || '') + '</p>';
    }
    if (st && (st.printers || []).length) {
      h += '<label class="prn-pick"><span>프린터 직접 고르기</span><select id="prn-select"' + (PRN.busy ? ' disabled' : '') + '>' +
        '<option value="">자동 선택 (SEWOO 프린터 찾기)</option>' +
        st.printers.map(function (p) {
          return '<option value="' + esc(p.name) + '"' + (st.manual && st.printer === p.name ? ' selected' : '') + '>' + esc(p.name) + ' — ' + esc(p.port) + (p.sewoo ? ' (SEWOO)' : '') + '</option>';
        }).join('') + '</select></label>';
    }
    if (PRN.msg) h += '<p class="prn-msg">' + esc(PRN.msg) + '</p>';
    h += '<div class="foot">' +
      (st && !st.ok && st.state !== 'spooler' ? '<button class="btn" data-act="prnDriver">드라이버 받으러 가기</button>' : '') +
      '<button class="btn" data-act="prnRecheck"' + (PRN.busy ? ' disabled' : '') + '>' + (PRN.busy ? '확인 중…' : '다시 확인') + '</button>' +
      (st && st.ok ? '<button class="btn" data-act="prnTest"' + (PRN.busy ? ' disabled' : '') + '>테스트 출력</button>' : '') +
      '<button class="btn primary" data-act="prnClose">닫기</button></div></div></div>';
    $pm.innerHTML = h;
    var sel = document.getElementById('prn-select');
    if (sel) sel.addEventListener('change', function () {
      PRN.busy = true; PRN.msg = ''; renderPrinter();
      NP.select(sel.value || null).then(function (r) { PRN.st = r; }, function (e) { PRN.msg = cleanErr(e); })
        .then(function () { PRN.busy = false; renderTop(); renderPrinter(); });
    });
  }
  function printFailed(msg) {
    if (!NP) return say('출력 실패: 프린터 연결을 확인해 주세요.\n(브라우저에서는 노트북의 start.bat 프린트 서버가 켜져 있어야 해요)');
    return dialog('출력하지 못했어요\n' + msg, [{ label: '닫기', value: false }, { label: '프린터 확인', value: true, cls: 'primary' }])
      .then(function (go) { if (go) { openPrinter(); checkPrinter(); } });
  }
  if (NP) window.addEventListener('focus', function () { if (S.authed && !PRN.busy) checkPrinter(); });

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function menu() { return S.st && S.st.menu; }

  /* =====================================================
   * 로그인
   * ===================================================== */
  function renderLogin(err) {
    $app.innerHTML =
      '<div class="login"><div class="card">' +
      '<h1>RODEM</h1><p>관리자 비밀번호를 입력해 주세요</p>' +
      '<input id="pw" type="password" autocomplete="current-password" placeholder="비밀번호">' +
      '<div id="caps" class="caps">⚠ Caps Lock 이 켜져 있어요</div>' +
      '<p class="hint">컴퓨터를 껐다 켜기 전까지 로그인이 유지돼요</p>' +
      '<button class="btn primary" style="width:100%" data-act="login">들어가기</button>' +
      '<div class="err">' + esc(err || '') + '</div></div></div>';
    var pw = document.getElementById('pw'); pw.focus();
    var caps = document.getElementById('caps');
    var capsCheck = function (e) { if (e.getModifierState) caps.classList.toggle('show', e.getModifierState('CapsLock')); };
    pw.addEventListener('keydown', function (e) { capsCheck(e); if (e.key === 'Enter') doLogin(); });
    pw.addEventListener('keyup', capsCheck);
    pw.addEventListener('mousedown', capsCheck);
  }
  function doLogin() {
    var pw = document.getElementById('pw').value;
    api.login(pw).then(function () { R.setPw(pw); enter(); })
      .catch(function (e) { renderLogin(e.status === 401 ? '비밀번호가 틀렸어요' : '서버에 연결할 수 없어요 (' + e.message + ')'); });
  }
  async function logout() {
    if ((S.dirty || S.rcDirty) && !await ask('저장하지 않은 내용이 있어요. 그래도 나갈까요?')) return;
    R.clearPw(); if (poller) poller.stop(); poller = null; S.authed = false; S.st = null; renderLogin();
  }
  /* ---------- 사용 설명서: 오른쪽 아래 버튼 → 비밀번호 다시 입력 → PDF 내려받기 ---------- */
  var $gd = null, $gdBtn = null;
  function showGuideBtn() {
    if ($gdBtn) return;
    $gdBtn = document.createElement('button'); $gdBtn.className = 'guide-btn'; $gdBtn.type = 'button';
    $gdBtn.innerHTML = '<span class="q">?</span>사용 설명서'; $gdBtn.title = '사용 설명서 (PDF) 내려받기';
    $gdBtn.addEventListener('click', openGuide);
    document.body.appendChild($gdBtn);
  }
  function openGuide() {
    if ($gd) return;
    $gd = document.createElement('div');
    $gd.innerHTML = '<div class="scrim gd-scrim"><form class="card dialog gd" autocomplete="off">' +
      '<h3>사용 설명서 내려받기</h3>' +
      '<p class="gd-desc">설치·일요일 운영·화면 버튼·문제 해결을 사진과 함께 정리한 PDF예요.<br>관리자 비밀번호를 한 번 더 넣어 주세요.</p>' +
      '<input type="password" class="gd-pw" placeholder="관리자 비밀번호" autocomplete="off">' +
      '<div class="gd-msg"></div>' +
      '<div class="row gd-btns"><button type="button" class="gd-up" data-gd="up">설명서 파일 바꾸기</button><span class="spacer"></span><button type="button" class="btn" data-gd="close">닫기</button>' +
      '<input type="file" accept="application/pdf,.pdf" class="gd-file" hidden>' +
      '<button type="submit" class="btn primary gd-go">내려받기</button></div></form></div>';
    document.body.appendChild($gd);
    var form = $gd.querySelector('form'), pw = $gd.querySelector('.gd-pw');
    $gd.querySelector('.gd-scrim').addEventListener('click', function (e) { if (e.target === e.currentTarget) closeGuide(); });
    $gd.querySelector('[data-gd=close]').addEventListener('click', closeGuide);
    form.addEventListener('submit', function (e) { e.preventDefault(); downloadGuide(pw.value); });
    var file = $gd.querySelector('.gd-file');
    $gd.querySelector('[data-gd=up]').addEventListener('click', function () {
      var m = $gd.querySelector('.gd-msg');
      if (!pw.value) { m.textContent = '먼저 관리자 비밀번호를 넣어 주세요'; m.className = 'gd-msg err'; pw.focus(); return; }
      file.click();
    });
    file.addEventListener('change', function () { if (file.files[0]) uploadGuide(pw.value, file.files[0]); file.value = ''; });
    setTimeout(function () { pw.focus(); }, 30);
  }
  function closeGuide() { if ($gd) { $gd.remove(); $gd = null; } }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $gd) closeGuide(); });
  function uploadGuide(pw, f) {
    var msg = $gd.querySelector('.gd-msg');
    if (f.size > 3 * 1024 * 1024) { msg.textContent = '파일이 너무 커요 (3MB 이하)'; msg.className = 'gd-msg err'; return; }
    msg.textContent = '올리는 중…'; msg.className = 'gd-msg';
    var rd = new FileReader();
    rd.onload = function () {
      fetch(R.SERVER + '/api/guide', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Password': pw },
        body: JSON.stringify({ action: 'upload', pdf: String(rd.result).split(',')[1] || '', name: f.name }) })
        .then(function (res) { return res.json().catch(function () { return {}; }).then(function (d) {
          if (res.status === 401) throw new Error('비밀번호가 맞지 않아요');
          if (!res.ok) throw new Error(d.error || '올리지 못했어요 (' + res.status + ')');
          if ($gd) { msg.textContent = '새 설명서를 올렸어요 (' + (d.meta.bytes / 1048576).toFixed(1) + 'MB). 이제 모든 컴퓨터에서 이 파일을 받아요'; msg.className = 'gd-msg ok'; }
        }); })
        .catch(function (err) { if ($gd) { msg.textContent = String((err && err.message) || err); msg.className = 'gd-msg err'; } });
    };
    rd.readAsDataURL(f);
  }
  function downloadGuide(pw) {
    var msg = $gd.querySelector('.gd-msg'), go = $gd.querySelector('.gd-go');
    if (!pw) { msg.textContent = '비밀번호를 넣어 주세요'; return; }
    go.disabled = true; go.textContent = '받는 중…'; msg.textContent = ''; msg.className = 'gd-msg';
    fetch(R.SERVER + '/api/guide', { headers: { 'X-Admin-Password': pw } }).then(function (res) {
      if (res.status === 401) throw new Error('비밀번호가 맞지 않아요');
      if (res.status === 404) throw new Error('아직 설명서 파일이 없어요. 왼쪽 아래 "설명서 파일 바꾸기"로 PDF를 올려 주세요');
      if (!res.ok) return res.json().catch(function () { return {}; }).then(function (d) { throw new Error(d.error || '내려받지 못했어요 (' + res.status + ')'); });
      return res.blob();
    }).then(function (blob) {
      var url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = 'RODEM 사용설명서.pdf'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
      closeGuide(); toast('사용 설명서를 내려받았어요');
    }).catch(function (err) {
      if (!$gd) return;
      msg.textContent = err && err.message === 'Failed to fetch' ? '인터넷 연결을 확인해 주세요' : String((err && err.message) || err);
      msg.className = 'gd-msg err'; go.disabled = false; go.textContent = '내려받기';
      var p = $gd.querySelector('.gd-pw'); p.select(); p.focus();
    });
  }

  function enter() {
    S.authed = true;
    showGuideBtn();
    poller = R.createPoller({
      orders: true,
      onState: function (st) { if (S.soLocal) st.soldout = S.soLocal; S.st = st; S.netOk = true; autoPrint(st.orders); render(); },
      onOk: function () { if (!S.netOk) { S.netOk = true; renderTop(); } },
      onError: function (e) {
        if (e.status === 401) { R.clearPw(); poller.stop(); S.authed = false; renderLogin('비밀번호가 바뀌었어요. 다시 입력해 주세요'); return; }
        S.netOk = false; renderTop();
      }
    });
    $app.innerHTML = '<div class="empty">불러오는 중…</div>';
    poller.start();
    checkPrinter(true);
    setTimeout(autoBackup, 8000);
  }

  /* =====================================================
   * 자동 출력 (새 주문 → 주문증)
   * ===================================================== */
  function autoPrint(orders) {
    orders = orders || [];
    if (!primed) { orders.forEach(function (o) { printed[o.id] = 1; }); primed = true; return; }
    var todo = orders.filter(function (o) { return o.status === 'pending' && !printed[o.id]; })
      .sort(function (a, b) { return a.createdAt - b.createdAt; });
    todo.forEach(function (o) { printed[o.id] = 1; });
    if (!S.autoPrint || !S.printHere) return;
    todo.reduce(function (p, o) {
      return p.then(function () { return R.printOrder(o, 'auto', S.st.receipt).catch(function (e) { toast(o.number + '번 자동출력 실패 — 프린터를 확인해 주세요'); if (NP) checkPrinter(); }); });
    }, Promise.resolve());
  }
  function reprint(o) {
    R.printOrder(o, 'reprint', S.st.receipt).then(function () { toast(o.number + '번 출력했어요'); })
      .catch(function (e) { printFailed(cleanErr(e)); });
  }

  /* =====================================================
   * 화면 그리기
   * ===================================================== */
  function render() {
    if (!S.authed) return;
    if (!S.st || !S.st.menu) { $app.innerHTML = '<div class="empty">불러오는 중…</div>'; return; }
    if (!document.getElementById('top')) $app.innerHTML = '<header class="top" id="top"></header><main id="main"></main>';
    renderTop();
    // 편집 탭은 입력 중인 내용을 지키기 위해 폴링으로 다시 그리지 않음
    if (S.tab === 'edit' && document.getElementById('editor')) return;
    if (S.tab === 'receipt' && document.getElementById('rc-form')) {
      // 다른 컴퓨터에서 저장했고 여기서 고치는 중이 아니면 새 설정으로
      if (!S.rcDirty && !S.rcSaving && JSON.stringify(S.st.receipt || null) !== S.rcBase) { rcStart(); rerenderReceipt(); }
      return;
    }
    renderMain();
  }
  function tabBtn(id, label, cur) { return '<button class="btn ' + (cur === id ? 'on' : '') + '" data-act="tab" data-v="' + id + '">' + label + '</button>'; }
  function renderTop() {
    var el = document.getElementById('top'); if (!el || !S.st) return;
    var o = S.st.open || {}, pending = (S.st.orders || []).filter(function (x) { return x.status === 'pending'; }).length;
    var h = '<div class="top-row"><span class="brand">RODEM</span><div class="tabs">' +
      tabBtn('counter', '카운터' + (pending ? ' · ' + pending : ''), S.tab) + tabBtn('sales', '매출', S.tab) + tabBtn('edit', '편집', S.tab) + tabBtn('receipt', '영수증', S.tab) +
      '</div><span class="spacer"></span>' +
      '<span class="net ' + (S.netOk ? '' : 'bad') + '">' + (S.netOk ? '서버 연결됨' : '⚠ 서버 연결 끊김 — 다시 시도 중') + '</span>' +
      '<button class="btn ' + (o.isOpen ? 'green' : 'dark') + '" data-act="toggleOpen"><span class="dot" style="opacity:' + (o.isOpen ? 1 : .45) + '"></span>' + (o.isOpen ? '영업중' : '마감') + '</button>' +
      '<button class="btn sm" data-act="logout">나가기</button></div>';
    if (S.tab === 'counter') {
      h += '<div class="sub"><span class="meta">' +
        (o.manual ? '수동 설정 중 · ' + R.timeStr(o.until) + '에 자동으로 돌아가요 <button class="btn sm" data-act="clearOverride">지금 자동으로</button>'
          : '자동 운영 중 · 일요일 09:30~10:35, 13:00~13:40') + '</span>' +
        '<span class="subright">' + updChip() + prnChip() +
        '<button class="btn sm ' + (S.autoPrint ? 'on' : '') + '" data-act="autoPrint">자동출력 ' + (S.autoPrint ? 'ON' : 'OFF') + '</button>' +
        '<button class="btn sm ' + (S.printHere ? 'on' : '') + '" data-act="printHere" title="프린터가 연결된 컴퓨터 한 대만 켜 두세요">이 컴퓨터에서 출력 ' + (S.printHere ? 'ON' : 'OFF') + '</button>' +
        '<button class="btn sm" data-act="resetNumber">번호 초기화</button></span></div>';
    }
    el.innerHTML = h;
  }
  function tabBtn2(act, v, label, cur) { return '<button class="btn sm ' + (cur === v ? 'on' : '') + '" data-act="' + act + '" data-v="' + v + '">' + label + '</button>'; }
  function soldCount() {
    var so = S.st.soldout, n = R.allItems(menu()).filter(function (it) { return R.itemSoldout(it, so); }).length;
    var t = Object.keys(so.temps || {}).length;
    return n || t ? ' · ' + (n + t) : '';
  }
  function renderMain() {
    var el = document.getElementById('main'); if (!el) return;
    if (S.tab === 'counter') { el.innerHTML = viewOrders(); renderSoModal(); }
    else if (S.tab === 'sales') el.innerHTML = viewSales();
    else if (S.tab === 'receipt') { el.innerHTML = viewReceipt(); rcPreview(); }
    else el.innerHTML = viewEditor();
  }

  /* ---------- 카운터: 주문 ---------- */
  function viewOrders() {
    var list = (S.st.orders || []).filter(function (o) { return S.filter === 'all' || o.status === S.filter; });
    var sc = soldCount();
    var h = '<div class="chips order-bar">' +
      [['pending', '대기중'], ['done', '완료'], ['all', '전체']].map(function (f) { return tabBtn2('filter', f[0], f[1], S.filter); }).join('') +
      '<span class="spacer"></span><button class="btn so-open ' + (sc ? 'has' : '') + '" data-act="soOpen">품절' + sc + '</button></div>';
    if (!list.length) return h + '<div class="empty">' + (S.filter === 'pending' ? '대기 중인 주문이 없어요' : '주문이 없어요') + '</div>';
    return h + '<div class="orders">' + list.map(function (o) {
      var flags = [o.cash ? '현금결제 예정' : '', o.coupon ? '쿠폰 사용 예정' : ''].filter(Boolean).join(' · ');
      return '<div class="card order ' + (o.status === 'done' ? 'done' : '') + '">' +
        '<div class="head"><span class="num">' + o.number + '번</span><span class="time">' + R.timeStr(o.createdAt) + '</span></div>' +
        '<div class="bell">진동벨 ' + esc(o.bell || o.name) + '번</div>' + (flags ? '<div class="flag">' + flags + '</div>' : '') +
        '<div class="lines">' + (o.items || []).map(function (it) { return '<div>' + esc(R.lineText(it)) + '</div>'; }).join('') + '</div>' +
        '<div class="total">' + won(o.total) + '</div>' +
        '<div class="acts"><button class="btn sm" data-act="reprint" data-id="' + o.id + '">재출력</button>' +
        '<button class="btn sm" data-act="editOrder" data-id="' + o.id + '">수정</button>' +
        '<button class="btn sm ' + (o.status === 'pending' ? 'primary' : '') + '" data-act="toggleStatus" data-id="' + o.id + '">' + (o.status === 'pending' ? '완료 처리' : '대기로') + '</button>' +
        '<button class="btn sm danger" data-act="deleteOrder" data-id="' + o.id + '">삭제</button></div></div>';
    }).join('') + '</div>';
  }
  function findOrder(id) { return (S.st.orders || []).find(function (o) { return o.id === id; }); }

  /* ---------- 카운터: 품절 (주문 화면 위에 뜨는 창) ---------- */
  var $so = document.createElement('div'); $so.id = 'soldout-modal'; document.body.appendChild($so);
  function renderSoModal() {
    if (!S.soOpen || S.tab !== 'counter') { if ($so.innerHTML) $so.innerHTML = ''; return; }
    var body = $so.querySelector('.so-body'), y = body ? body.scrollTop : 0;
    $so.innerHTML = '<div class="scrim so-scrim" data-act="soScrim"><div class="card so-modal">' +
      '<div class="so-head"><h2>품절' + soldCount() + '</h2><span class="spacer"></span><button class="btn sm" data-act="soClose">닫기</button></div>' +
      '<div class="so-body">' + viewSoldout() + '</div></div></div>';
    var nb = $so.querySelector('.so-body'); if (nb) nb.scrollTop = y;
  }
  function openSo() { S.soOpen = true; renderSoModal(); }
  function closeSo() { S.soOpen = false; renderSoModal(); }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.soOpen && !$dlg.innerHTML) closeSo(); });
  function viewSoldout() {
    var so = S.st.soldout, m = menu();
    var sw = function (kind, key, label) {
      var on = !!(so[kind] || {})[key];
      return '<button class="sw ' + (on ? 'on' : '') + '" data-act="soToggle" data-kind="' + kind + '" data-key="' + esc(key) + '"><span class="tog"></span>' + esc(label) + (on ? ' · 품절' : '') + '</button>';
    };
    var h = '<h2 class="sec" style="margin-top:0">빠른 스위치</h2><div class="quick">' + sw('temps', 'ice', '얼음 소진 (ICE 전체 불가)') + sw('temps', 'hot', 'HOT 전체 불가') +
      (m.ingredients || []).map(function (i) { return sw('ingredients', i, i + ' 소진'); }).join('') +
      '<button class="btn sm" data-act="soClear" style="align-self:center">품절 모두 해제</button></div>' +
      '<p style="color:var(--mocha);font-size:14px;margin:10px 0 0">재료와 메뉴 연결은 편집 탭에서 바꿀 수 있어요. 품절은 직접 해제할 때까지 유지돼요.</p>';
    m.categories.forEach(function (c) {
      h += '<h2 class="sec">' + esc(c.cat) + '</h2><div class="so-grid">' + c.items.map(function (it) {
        var out = R.itemSoldout(it, so), why = R.soldoutReason(it, so), partial = !out && why.length;
        return '<button class="so-item ' + (out ? 'out' : partial ? 'partial' : '') + '" data-act="soItem" data-id="' + it.id + '">' +
          '<div class="n">' + esc(it.name) + '</div><div class="s">' + (out ? '품절 · ' + why.join(', ') : partial ? '일부 불가 · ' + why.join(', ') : '판매중') + '</div></button>';
      }).join('') + '</div>';
    });
    return h;
  }
  // 품절 저장: 빠르게 여러 번 눌러도 누른 순서대로 하나씩 저장하고,
  // 저장이 끝나기 전에는 서버에서 받은 (예전) 품절 상태로 화면을 되돌리지 않음
  var soQueue = Promise.resolve(), soPending = 0;
  function saveSoldout(so) {
    S.st.soldout = so; S.soLocal = so; soPending++;
    renderTop(); renderMain();
    soQueue = soQueue.then(function () { return api.saveSoldout(so); })
      .catch(function (e) { toast('품절 저장 실패: ' + e.message); })
      .then(function () { if (--soPending === 0) { S.soLocal = null; poller.refresh(); } });
  }

  /* ---------- 매출 ---------- */
  /* ---------- 매출: 기존 매출 가져오기 · 백업 (6단계) ---------- */
  var NB = window.rodemNative && window.rodemNative.backup;
  var BK = { info: null, busy: '', lastAuto: 0 };
  function fmtTime(ts) {
    if (!ts) return '-';
    var d = new Date(ts + 9 * 3600000);
    return (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일 ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
  }
  function salesCount(d) { return Object.values((d && d.salesByDate) || {}).reduce(function (s, l) { return s + l.length; }, 0); }
  function viewSalesData() {
    var h = '<div class="data-grid">';
    h += '<div class="card data-card"><h2 class="sec">기존 사이트 매출 가져오기</h2>' +
      '<p>예전 로뎀카페 사이트(rodem-cafe)의 매출 기록과 원가를 이 앱으로 복사해요. 예전 사이트의 기록은 그대로 남아요.</p>' +
      '<ul class="data-notes"><li>이미 가져온 기록은 건너뛰어서 <b>여러 번 눌러도 두 번 들어가지 않아요</b>.</li>' +
      '<li>예전 사이트로 영업한 날이 있으면 다시 눌러서 새 기록만 더 가져오면 돼요.</li>' +
      '<li>이 앱에서 고치거나 지운 기록은 다시 가져와도 바뀌지 않아요.</li>' +
      '<li>원가는 이 앱에 아직 원가가 없을 때만 가져와요.</li></ul>' +
      '<button class="btn primary" data-act="importSales"' + (BK.busy ? ' disabled' : '') + '>' + (BK.busy === 'import' ? '가져오는 중…' : '기존 매출 가져오기') + '</button></div>';
    h += '<div class="card data-card"><h2 class="sec">백업 (앱 내부 사본)</h2>';
    if (NB) {
      var i = BK.info, last = i && i.last;
      h += '<p>매출 전체를 <b>이 컴퓨터</b>에도 파일로 저장해 둬요. 앱을 켤 때, 2시간마다, 매출 화면을 열 때 자동으로 저장하고 최근 ' + ((i && i.keep) || 30) + '개를 보관해요.</p>' +
        '<div class="prn-info"><div><span>마지막 저장</span><b>' + (last ? fmtTime(last.savedAt) + (last.records != null ? ' · ' + last.records + '건' : '') : (i ? '아직 없음' : '확인 중…')) + '</b></div>' +
        '<div><span>보관 중</span><b>' + (i ? i.count + '개' : '-') + '</b></div></div>' +
        '<div class="data-btns"><button class="btn" data-act="backupNow"' + (BK.busy ? ' disabled' : '') + '>' + (BK.busy === 'backup' ? '저장 중…' : '지금 백업') + '</button>' +
        '<button class="btn" data-act="backupOpen">백업 폴더 열기</button></div>';
    } else {
      h += '<p>' + (window.rodemNative ? '자동 백업은 관리자 앱을 v1.3.0 이상으로 업데이트하면 돼요.' : '자동 백업은 관리자 앱(RODEM)에서 돼요.') + ' 아래 버튼으로 파일을 직접 받아 둘 수도 있어요.</p>';
    }
    h += '<h2 class="sec" style="margin-top:22px">파일로 받기 · 되살리기</h2>' +
      '<p>백업 파일은 다른 곳(USB, 구글 드라이브 등)에 보관해 두면 더 안전해요. 되살리기는 서버에 <b>없는 기록만</b> 다시 넣어요(있는 기록은 그대로).</p>' +
      '<div class="data-btns"><button class="btn" data-act="backupDownload"' + (BK.busy ? ' disabled' : '') + '>백업 파일 내려받기</button>' +
      '<button class="btn" data-act="restorePick"' + (BK.busy ? ' disabled' : '') + '>' + (BK.busy === 'restore' ? '되살리는 중…' : '백업 파일로 되살리기') + '</button></div></div>';
    return h + '</div>';
  }
  function rerenderSalesData() { if (S.tab === 'sales' && S.salesView === 'data') renderMain(); }
  function refreshBackupInfo() {
    if (!NB) return Promise.resolve();
    return NB.info().then(function (i) { BK.info = i; }, function () {}).then(rerenderSalesData);
  }
  /** 매출 전체를 이 컴퓨터에 저장 (data 가 있으면 다시 받지 않음) */
  function backupNow(data, quiet) {
    if (!NB) return Promise.resolve();
    var p = data ? Promise.resolve(data) : api.getSales();
    return p.then(function (d) { return NB.save(d); })
      .then(function (r) { BK.lastAuto = Date.now(); if (!quiet) toast('백업했어요 · ' + r.records + '건'); return refreshBackupInfo(); },
        function (e) { if (!quiet) say('백업하지 못했어요\n' + cleanErr(e)); });
  }
  function autoBackup() {
    if (!NB || !S.authed) return;
    NB.info().then(function (i) {
      BK.info = i;
      var last = i.last ? i.last.savedAt : 0;
      if (Date.now() - last > 60 * 60 * 1000) return backupNow(null, true);   // 1시간 넘었으면 저장
    }, function () {});
  }
  if (NB) setInterval(autoBackup, 2 * 60 * 60 * 1000);
  function downloadBackup() {
    BK.busy = 'download'; rerenderSalesData();
    api.getSales().then(function (d) {
      var out = { app: 'RODEM', kind: 'sales-backup', v: 1, savedAt: Date.now(), dates: d.dates, salesByDate: d.salesByDate, costs: d.costs || {} };
      var a = document.createElement('a'), url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }));
      var k = new Date(Date.now() + 9 * 3600000).toISOString();
      a.href = url; a.download = 'RODEM-매출백업-' + k.slice(0, 10) + '_' + k.slice(11, 13) + k.slice(14, 16) + '.json';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
      toast('백업 파일을 내려받았어요 · ' + salesCount(d) + '건');
    }).catch(function (e) { say('내려받지 못했어요\n' + e.message); })
      .then(function () { BK.busy = ''; rerenderSalesData(); });
  }
  function pickRestore() {
    var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = function () {
      var f = inp.files[0]; if (!f) return;
      var rd = new FileReader();
      rd.onload = async function () {
        var j; try { j = JSON.parse(rd.result); } catch (e) { return say('백업 파일을 읽지 못했어요\nRODEM 백업 파일(.json)이 맞는지 확인해 주세요'); }
        if (!j || !j.salesByDate || typeof j.salesByDate !== 'object') return say('RODEM 매출 백업 파일이 아니에요');
        var n = salesCount(j), dates = Object.keys(j.salesByDate).length;
        if (!await ask('이 백업으로 되살릴까요?\n' + (j.savedAt ? fmtTime(j.savedAt) + ' 저장 · ' : '') + dates + '일 · ' + n + '건\n서버에 없는 기록만 넣고, 있는 기록은 그대로 둬요')) return;
        BK.busy = 'restore'; rerenderSalesData();
        api.restoreSales(j.salesByDate, j.costs).then(function (r) {
          say('되살리기 끝\n새로 넣은 기록 ' + r.added + '건 · 이미 있던 기록 ' + r.kept + '건' + (r.bad ? ' · 읽을 수 없는 기록 ' + r.bad + '건' : '') + (r.costsRestored ? '\n원가도 되살렸어요' : ''));
          loadSales();
        }).catch(function (e) { say('되살리지 못했어요\n' + e.message); })
          .then(function () { BK.busy = ''; rerenderSalesData(); });
      };
      rd.readAsText(f);
    };
    inp.click();
  }
  async function importOld() {
    if (!await ask('기존 사이트의 매출을 가져올까요?\n이미 가져온 기록은 건너뛰고 새 기록만 추가해요')) return;
    BK.busy = 'import'; rerenderSalesData();
    api.importSales().then(function (r) {
      say('가져오기 끝\n새로 가져온 기록 ' + r.added + '건' + (r.kept ? ' · 이미 있던 기록 ' + r.kept + '건' : '') +
        (r.skipped ? ' · 이 앱에서 지운 기록 ' + r.skipped + '건은 건너뜀' : '') + (r.costsCopied ? '\n원가도 가져왔어요' : ''));
      return loadSales();
    }).catch(function (e) { say('가져오지 못했어요\n' + e.message); })
      .then(function () { BK.busy = ''; rerenderSalesData(); });
  }

  function loadSales() {
    return api.getSales().then(function (d) {
      S.sales = d; S.costs = Object.assign({}, d.costs || {}); if (S.tab === 'sales') renderMain();
      if (NB && Date.now() - BK.lastAuto > 10 * 60 * 1000) backupNow(d, true);   // 받은 김에 이 컴퓨터에도 저장
    }).catch(function (e) { toast('매출을 불러오지 못했어요: ' + e.message); });
  }
  function aggregate(recs) {
    var by = {}, total = 0;
    recs.forEach(function (r) {
      total += r.total || 0;
      (r.items || []).forEach(function (it) {
        var label = R.labelOf(it), q = it.qty || 1;
        if (!by[label]) by[label] = { qty: 0, amount: 0, base: it.name, label: label };
        by[label].qty += q; by[label].amount += (it.price || 0) * q;
      });
    });
    return { by: by, total: total, count: recs.length };
  }
  function nameToCat() { var r = {}; R.allItems(menu()).forEach(function (it) { r[it.name] = it.cat; }); return r; }
  function salesDetail(recs, date, showOrders) {
    var a = aggregate(recs), n2c = nameToCat(), cats = {}, cost = 0, hasCost = false;
    Object.keys(a.by).forEach(function (k) {
      var e = a.by[k], c = n2c[e.base] || '기타';
      (cats[c] = cats[c] || { items: [], qty: 0, amount: 0 }).items.push(e); cats[c].qty += e.qty; cats[c].amount += e.amount;
      var cv = S.costs[e.base]; if (cv != null && cv !== '') { cost += Number(cv) * e.qty; hasCost = true; }
    });
    var order = menu().categories.map(function (c) { return c.cat; }).concat(['기타']);
    var h = '<div class="kpis"><div class="kpi"><div class="l">매출</div><div class="v">' + won(a.total) + '</div></div>' +
      '<div class="kpi"><div class="l">주문 수</div><div class="v">' + a.count + '건</div></div>' +
      '<div class="kpi"><div class="l">원가 · 순이익</div><div class="v" style="font-size:16px">' + (hasCost ? '원가 ' + won(cost) + ' · 순이익 약 ' + won(a.total - cost) : '원가를 입력하면 계산돼요') + '</div></div></div>';
    order.filter(function (c) { return cats[c]; }).forEach(function (c) {
      var groups = {}, seq = [];
      cats[c].items.forEach(function (m) { if (!groups[m.base]) { groups[m.base] = []; seq.push(m.base); } groups[m.base].push(m); });
      var rows = '';
      seq.forEach(function (b) {
        var vs = groups[b];
        if (vs.length === 1) rows += '<tr><td>' + esc(vs[0].label) + '</td><td class="r">' + vs[0].qty + '</td><td class="r">' + R.fmt(vs[0].amount) + '</td></tr>';
        else {
          var col = !!S.collapsed[b];
          rows += '<tr class="grp" data-act="collapse" data-v="' + esc(b) + '"><td>' + (col ? '▶ ' : '▼ ') + esc(b) + '</td><td class="r">' +
            vs.reduce(function (s, v) { return s + v.qty; }, 0) + '</td><td class="r">' + R.fmt(vs.reduce(function (s, v) { return s + v.amount; }, 0)) + '</td></tr>';
          if (!col) vs.forEach(function (m) { rows += '<tr><td>· ' + esc(m.label) + '</td><td class="r">' + m.qty + '</td><td class="r">' + R.fmt(m.amount) + '</td></tr>'; });
        }
      });
      rows += '<tr class="subt"><td>' + esc(c) + ' 소계</td><td class="r">' + cats[c].qty + '</td><td class="r">' + R.fmt(cats[c].amount) + '</td></tr>';
      h += '<div class="catblk"><div class="ch"><span>' + esc(c) + '</span><span>' + won(cats[c].amount) + '</span></div><table class="agg">' + rows + '</table></div>';
    });
    if (showOrders) {
      h += '<button class="btn sm" data-act="ordersOpen">주문 내역 ' + recs.length + '건 ' + (S.ordersOpen ? '접기' : '펼치기') + '</button>';
      if (S.ordersOpen) h += '<div class="olist">' + recs.map(function (o) {
        return '<div class="orec"><b>' + o.number + '번</b><div class="info">' + R.timeStr(o.completedAt || o.createdAt) + ' · ' +
          (o.items || []).map(function (it) { return esc(R.lineText(it)); }).join(', ') + '<br><b>' + won(o.total) + '</b></div>' +
          '<button class="btn sm" data-act="editSale" data-date="' + date + '" data-id="' + o.id + '">수정</button>' +
          '<button class="btn sm danger" data-act="deleteSale" data-date="' + date + '" data-id="' + o.id + '">삭제</button></div>';
      }).join('') + '</div>';
    }
    return h;
  }
  function viewSales() {
    var h = '<div class="sales-wrap"><div class="chips" style="margin-bottom:18px">' +
      [['week', '주별'], ['month', '월별'], ['cost', '원가'], ['data', '가져오기·백업']].map(function (t) { return tabBtn2('salesView', t[0], t[1], S.salesView); }).join('') +
      '<span class="spacer"></span><button class="btn sm" data-act="reloadSales">새로고침</button></div>';
    if (S.salesView === 'data') return h + viewSalesData() + '</div>';
    if (!S.sales) return h + '<div class="empty">불러오는 중…</div></div>';
    var d = S.sales, byDate = d.salesByDate || {};
    if (S.salesView === 'cost') {
      h += '<p style="color:var(--mocha)">메뉴 1개당 원가를 적으면 순이익이 계산돼요.</p>';
      menu().categories.forEach(function (c) {
        h += '<h2 class="sec">' + esc(c.cat) + '</h2><div class="costs">' + c.items.map(function (it) {
          return '<label class="cost"><span>' + esc(it.name) + '</span><input class="in num" inputmode="numeric" data-cost="' + esc(it.name) + '" value="' + (S.costs[it.name] != null ? S.costs[it.name] : '') + '" placeholder="원"></label>';
        }).join('') + '</div>';
      });
      return h + '<div style="margin-top:20px"><button class="btn primary" data-act="saveCosts">' + S.costLabel + '</button></div></div>';
    }
    var rows = [];
    if (S.salesView === 'week') {
      (d.dates || []).slice().sort().reverse().forEach(function (dt) { rows.push({ key: dt, label: R.fmtDate(dt), recs: byDate[dt] || [], date: dt }); });
    } else {
      var months = {};
      (d.dates || []).forEach(function (dt) { var m = dt.slice(0, 7); (months[m] = months[m] || []).push.apply(months[m], byDate[dt] || []); });
      Object.keys(months).sort().reverse().forEach(function (m) { var p = m.split('-'); rows.push({ key: 'M' + m, label: p[0] + '년 ' + +p[1] + '월', recs: months[m], date: null }); });
    }
    if (!rows.length) return h + '<div class="empty">아직 매출 기록이 없어요</div></div>';
    rows.forEach(function (r) {
      var open = S.openKey === r.key;
      h += '<div class="card sacc"><button class="srow" data-act="openKey" data-v="' + r.key + '"><span>' + r.label + '</span><span class="amt">' + won(aggregate(r.recs).total) + '</span></button>' +
        (open ? '<div class="sdetail">' + salesDetail(r.recs, r.date, !!r.date) + '</div>' : '') + '</div>';
    });
    return h + '</div>';
  }

  /* ---------- 주문 수정 창 (카운터·매출 공통) ---------- */
  function openEdit(ctx, order, date) { S.edit = { ctx: ctx, date: date, order: clone(order), shot: false, light: false, saving: false }; renderModal(); }
  function renderModal() {
    var e = S.edit; if (!e) { $modal.innerHTML = ''; return; }
    var m = menu(), its = e.order.items || [], total = its.reduce(function (s, it) { return s + (it.price || 0) * (it.qty || 1); }, 0);
    var h = '<div class="scrim" data-act="scrim"><div class="card dialog"><h3>' + e.order.number + '번 주문 수정</h3>';
    h += its.length ? its.map(function (it, i) {
      return '<div class="erow"><span class="l">' + esc(R.labelOf(it)) + '</span><span>' + won((it.price || 0) * (it.qty || 1)) + '</span>' +
        '<span class="step"><button data-act="eQty" data-i="' + i + '" data-d="-1">−</button><b>' + (it.qty || 1) + '</b><button data-act="eQty" data-i="' + i + '" data-d="1">+</button></span></div>';
    }).join('') : '<div class="empty" style="padding:20px">메뉴가 없어요</div>';
    h += '<h2 class="sec">메뉴 추가</h2><div class="chips"><button class="chip ' + (e.shot ? 'on' : '') + '" data-act="eShot">샷 추가로 담기</button>' +
      '<button class="chip ' + (e.light ? 'on' : '') + '" data-act="eLight">연하게</button></div><div class="addgrid">';
    m.categories.forEach(function (c) {
      h += '<div style="font-family:var(--font-display);margin-top:8px">' + esc(c.cat) + '</div>';
      c.items.forEach(function (it) {
        var adds = it.single != null ? [['', '담기']] : [].concat(it.hot != null ? [['hot', 'HOT']] : [], it.ice != null ? [['ice', 'ICE']] : []);
        h += '<div class="addrow"><span class="n">' + esc(it.name) + '</span>' + adds.map(function (a) {
          return '<button class="btn sm" data-act="eAdd" data-id="' + it.id + '" data-t="' + a[0] + '">' + a[1] + '</button>';
        }).join('') + '</div>';
      });
    });
    h += '</div><div class="foot"><span class="tot">' + won(total) + '</span><button class="btn" data-act="eClose">취소</button>' +
      '<button class="btn primary" data-act="eSave" ' + (e.saving ? 'disabled' : '') + '>' + (e.saving ? '저장 중…' : '저장') + '</button></div></div></div>';
    $modal.innerHTML = h;
  }
  function editAdd(id, temp) {
    var m = menu(), it = R.allItems(m).find(function (x) { return x.id === id; }), e = S.edit;
    var shots = e.shot && R.canShot(m, it) ? 1 : 0, light = !!e.light && R.canLight(it);
    var ex = e.order.items.find(function (x) { return x.name === it.name && (x.temp || null) === (temp || null) && R.shotsOf(x) === shots && !!x.light === light; });
    if (ex) ex.qty = (ex.qty || 1) + 1;
    else e.order.items.push({ id: it.id, name: it.name, temp: temp || null, shot: shots > 0, shots: shots, light: light, price: R.priceOf(m, it, temp, shots), qty: 1 });
    renderModal();
  }
  function saveEdit() {
    var e = S.edit, items = e.order.items;
    if (!items.length) { say('메뉴가 최소 1개는 있어야 해요. 주문을 없애려면 삭제 버튼을 사용하세요.'); return; }
    var total = items.reduce(function (s, it) { return s + (it.price || 0) * (it.qty || 1); }, 0);
    e.saving = true; renderModal();
    var p = e.ctx === 'sales' ? api.updateSale(e.date, e.order.id, items, total) : api.updateOrder(e.order.id, { items: items, total: total });
    p.then(function () { S.edit = null; renderModal(); poller.refresh(); if (e.ctx === 'sales') loadSales(); toast('저장했어요'); })
      .catch(function (err) { e.saving = false; renderModal(); say('저장 실패: ' + err.message); });
  }

  /* ---------- 영수증 (5단계): 주문증·영수증 디자인 + 미리보기 + 테스트 출력 ----------
   * 설정은 서버(app:receipt)에 저장 → 모든 컴퓨터의 관리자 앱에 적용. 출력 명령은 shared/receipt.js 가 만듦 */
  var RC = window.RODEM_RECEIPT;
  function rcStart() { S.rc = RC.normalize(S.st.receipt); S.rcBase = JSON.stringify(S.st.receipt || null); S.rcDirty = false; }
  function rcMark() {
    S.rcDirty = true;
    var s = document.getElementById('rcState'); if (s) { s.textContent = '저장하지 않은 변경이 있어요'; s.className = 'state dirty'; }
    var b = document.getElementById('rcSave'); if (b) b.disabled = false;
  }
  function rcSel(path, val, opts) {
    return '<select class="in" data-rc="' + path + '">' + opts.map(function (o) {
      return '<option value="' + o[0] + '"' + (String(o[0]) === String(val) ? ' selected' : '') + '>' + o[1] + '</option>';
    }).join('') + '</select>';
  }
  function rcSize(path, val) { return rcSel(path, val, RC.SIZE_LABELS); }
  function rcText(path, val, ph) { return '<input class="in" data-rc="' + path + '" value="' + esc(val) + '" placeholder="' + esc(ph || '') + '">'; }
  function rcNum(path, val, min, max) { return '<input class="in num" type="number" min="' + min + '" max="' + max + '" data-rc="' + path + '" value="' + val + '">'; }
  function rcChk(path, val, label) { return '<label class="rc-chk"><input type="checkbox" data-rc="' + path + '"' + (val ? ' checked' : '') + '> ' + label + '</label>'; }
  function rcRow(label, inner) { return '<div class="rc-row"><span class="rc-l">' + label + '</span><span class="rc-v">' + inner + '</span></div>'; }
  var MODES = [['ticket', '주문증만'], ['receipt', '영수증만'], ['both', '주문증 + 영수증']];

  function viewReceipt() {
    if (!S.rc) rcStart();
    var r = S.rc, doc = S.rcDoc, d = r[doc], N = window.rodemNative;
    var canPrint = !!(N && N.printJobs);
    var h = '<div id="rc-form"><div class="ed-bar"><span id="rcState" class="state ' + (S.rcDirty ? 'dirty' : '') + '">' +
      (S.rcDirty ? '저장하지 않은 변경이 있어요' : '저장된 상태예요 · 저장하면 모든 컴퓨터의 출력에 바로 적용돼요') + '</span>' +
      '<button class="btn" data-act="rcDefault">기본값으로</button><button class="btn" data-act="rcRevert">되돌리기</button>' +
      '<button class="btn primary" id="rcSave" data-act="rcSave" ' + (S.rcDirty && !S.rcSaving ? '' : 'disabled') + '>' + (S.rcSaving ? '저장 중…' : '저장') + '</button></div>';
    h += '<div class="rc-wrap"><div class="rc-left">';
    h += '<div class="card rc-card"><h2 class="sec">출력 방식</h2>' +
      rcRow('새 주문 자동출력', rcSel('autoMode', r.autoMode, MODES)) +
      rcRow('재출력 버튼', rcSel('reprintMode', r.reprintMode, MODES)) +
      rcRow('종이 폭', rcSel('paperCols', r.paperCols, [[48, '80mm (한 줄 48칸)'], [32, '58mm (한 줄 32칸)']])) +
      rcRow('구분선 길이', rcNum('lineLen', r.lineLen, 8, r.paperCols) + ' <span class="rc-hint">칸 (최대 ' + r.paperCols + ')</span>') + '</div>';
    h += '<div class="rc-doctabs">' + tabBtn2('rcDoc', 'ticket', '주문증 (주방용)', doc) + tabBtn2('rcDoc', 'receipt', '영수증 (손님용)', doc) + '</div>';
    h += '<div class="card rc-card">';
    if (doc === 'ticket') {
      h += rcRow('제목', rcText('ticket.title', d.title, '비우면 제목 없음') + rcSize('ticket.titleSize', d.titleSize)) +
        rcRow('진동벨', rcText('ticket.bellLabel', d.bellLabel, '비우면 글자 없이 번호만') + rcSize('ticket.bellSize', d.bellSize)) +
        rcRow('표시', rcChk('ticket.showOrderNo', d.showOrderNo, '주문번호') + rcChk('ticket.showTime', d.showTime, '시간') + rcChk('ticket.showNotes', d.showNotes, '현금·쿠폰 표시')) +
        rcRow('메뉴 글자', rcSize('ticket.itemSize', d.itemSize)) +
        rcRow('옵션 글자', rcSize('ticket.optSize', d.optSize) + ' <span class="rc-hint">ICE · 샷추가 같은 줄</span>') +
        rcRow('합계', rcChk('ticket.showTotal', d.showTotal, '보이기') + rcSize('ticket.totalSize', d.totalSize) +
          rcSel('ticket.totalAlign', d.totalAlign, [['left', '왼쪽'], ['center', '가운데'], ['right', '오른쪽']])) +
        rcRow('아래 문구', '<textarea class="in rc-ta" data-rc="ticket.footer" rows="2" placeholder="예: 맛있게 만들어 주세요">' + esc(d.footer) + '</textarea>') +
        rcRow('자르기 전 빈 줄', rcNum('ticket.feed', d.feed, 0, 10));
    } else {
      h += rcRow('가게 이름', rcText('receipt.name', d.name, '비우면 없음') + rcSize('receipt.nameSize', d.nameSize)) +
        rcRow('영문 이름', rcText('receipt.sub', d.sub, '비우면 없음') + rcSize('receipt.subSize', d.subSize)) +
        rcRow('진동벨 글자', rcSize('receipt.bellSize', d.bellSize)) +
        rcRow('표시', rcChk('receipt.showOrderNo', d.showOrderNo, '주문번호') + rcChk('receipt.showTime', d.showTime, '시간') + rcChk('receipt.showNotes', d.showNotes, '현금·쿠폰 표시')) +
        rcRow('메뉴 글자', rcSize('receipt.itemSize', d.itemSize)) +
        rcRow('금액 위치', rcSel('receipt.priceStyle', d.priceStyle, [['below', '메뉴 아래 줄'], ['right', '같은 줄 오른쪽']])) +
        rcRow('합계 글자', rcSize('receipt.totalSize', d.totalSize)) +
        rcRow('아래 문구', '<textarea class="in rc-ta" data-rc="receipt.footer" rows="2" placeholder="예: 감사합니다 :)">' + esc(d.footer) + '</textarea>') +
        rcRow('자르기 전 빈 줄', rcNum('receipt.feed', d.feed, 0, 10));
    }
    h += '</div></div>';
    var latest = (S.st.orders || [])[0];
    h += '<div class="rc-right"><div class="rc-pv-bar">' +
      tabBtn2('rcSample', 'sample', '예시 주문', S.rcSample) +
      (latest ? tabBtn2('rcSample', 'latest', '최근 주문 (' + latest.number + '번)', S.rcSample) : '') +
      '<span class="spacer"></span><button class="btn sm" data-act="rcTest" ' + (canPrint ? '' : 'disabled title="관리자 앱 v1.2.0 이상에서 할 수 있어요"') + '>이 종이 테스트 출력</button></div>' +
      (canPrint ? '' : '<p class="rc-hint">' + (N ? '테스트 출력은 관리자 앱을 v1.2.0 이상으로 업데이트하면 할 수 있어요' : '테스트 출력은 관리자 앱(RODEM)에서 할 수 있어요') + '</p>') +
      '<div id="rc-preview"></div><p class="rc-hint">미리보기는 실제 종이와 거의 같지만 글꼴 모양은 조금 달라요</p></div></div></div>';
    return h;
  }
  function rcOrder() {
    var latest = (S.st.orders || [])[0];
    if (S.rcSample === 'latest' && latest) return R.printPayload(latest, S.rcDoc);
    return RC.SAMPLE;
  }
  function paperHTML(ops, cols) {
    var lines = RC.layoutLines(ops, cols), W = cols === 32 ? 280 : 400, cell = W / cols, lh = cell * 2.5, fs = cell * 1.78;
    var h = '<div class="paper" style="width:' + (W + 36) + 'px">';
    lines.forEach(function (ln) {
      if (ln.cut) { h += '<div class="pv-cut"><span>✂ 자르는 곳</span></div>'; return; }
      h += '<div class="pv-line" style="height:' + (lh * ln.height) + 'px;justify-content:' + ['flex-start', 'center', 'flex-end'][ln.align] + '">';
      ln.segs.forEach(function (g) {
        var hm = ((g.size >> 4) & 15) + 1, vm = (g.size & 15) + 1, w = cell * (g.wide ? 2 : 1) * hm;
        h += '<span class="pv-ch" style="width:' + w + 'px;height:' + (lh * vm) + 'px;font-size:' + (fs * vm) + 'px">' +
          '<i style="transform:scaleX(' + (hm / vm) + ')">' + (g.ch === ' ' ? '&nbsp;' : esc(g.ch)) + '</i></span>';
      });
      h += '</div>';
    });
    return h + '</div>';
  }
  function rcPreview() {
    var el = document.getElementById('rc-preview'); if (!el || !S.rc) return;
    var r = RC.normalize(S.rc), ops = RC.build(rcOrder(), r, S.rcDoc)[0];
    el.innerHTML = paperHTML(ops, r.paperCols);
  }
  function rcSet(path, val) {
    var p = path.split('.'), o = S.rc;
    for (var i = 0; i < p.length - 1; i++) o = o[p[i]];
    o[p[p.length - 1]] = val;
  }
  function rcInput(t) {
    var path = t.dataset.rc, v;
    if (t.type === 'checkbox') v = t.checked;
    else if (t.type === 'number' || path === 'paperCols') v = Number(t.value);
    else v = t.value;
    rcSet(path, v); rcMark();
    if (path === 'paperCols') { S.rc = RC.normalize(S.rc); rerenderReceipt(); } else rcPreview();
  }
  function rerenderReceipt() {
    var el = document.getElementById('main'); if (!el || S.tab !== 'receipt') return;
    var y = window.scrollY; el.innerHTML = viewReceipt(); rcPreview(); window.scrollTo(0, y);
  }
  function rcSave() {
    var clean = RC.normalize(S.rc);
    S.rcSaving = true; rerenderReceipt();
    api.saveReceipt(clean).then(function () {
      S.rcSaving = false; S.rcDirty = false; toast('저장했어요 · 모든 컴퓨터의 출력에 적용돼요');
      return poller.refresh();
    }).then(function () { rcStart(); rerenderReceipt(); })
      .catch(function (e) { S.rcSaving = false; rerenderReceipt(); say('저장 실패: ' + e.message); });
  }
  function rcTest() {
    var r = RC.normalize(S.rc), jobs = RC.build(rcOrder(), r, S.rcDoc);
    window.rodemNative.printJobs(jobs).then(function () { toast((S.rcDoc === 'ticket' ? '주문증' : '영수증') + ' 테스트 출력을 보냈어요'); },
      function (e) { printFailed(cleanErr(e)); });
  }

  /* ---------- 편집 (메뉴·가격·사진) ---------- */
  function startDraft() { S.draft = clone(menu()); S.dirty = false; }
  function markDirty() {
    S.dirty = true;
    var s = document.getElementById('edState'); if (s) { s.textContent = '저장하지 않은 변경이 있어요'; s.className = 'state dirty'; }
    var b = document.getElementById('edSave'); if (b) b.disabled = false;
  }
  function priceMode(it) { return it.single != null ? 'single' : it.hot != null && it.ice != null ? 'both' : it.hot != null ? 'hot' : 'ice'; }
  function viewEditor() {
    if (!S.draft) startDraft();
    var d = S.draft;
    var h = '<div id="editor"><div class="ed-bar"><span id="edState" class="state ' + (S.dirty ? 'dirty' : '') + '">' +
      (S.dirty ? '저장하지 않은 변경이 있어요' : '저장된 상태예요 · 저장하면 모든 키오스크에 바로 반영돼요') + '</span>' +
      '<button class="btn" data-act="edRevert">되돌리기</button><button class="btn primary" id="edSave" data-act="edSave" ' + (S.dirty && !S.saving ? '' : 'disabled') + '>' + (S.saving ? '저장 중…' : '저장') + '</button></div>';
    h += '<div class="card ed-set">' +
      field('샷 추가 가격(원)', '<input class="in num" data-ed="shotPrice" inputmode="numeric" value="' + d.shotPrice + '">') +
      field('진동벨 개수', '<input class="in num" data-ed="bellMax" inputmode="numeric" value="' + (d.bellMax || 10) + '">') +
      field('입금 은행', '<input class="in" data-ed="account.bank" value="' + esc(d.account.bank) + '">') +
      field('계좌번호', '<input class="in" data-ed="account.number" value="' + esc(d.account.number) + '">') +
      field('예금주', '<input class="in" data-ed="account.holder" value="' + esc(d.account.holder) + '">') +
      field('품절 재료 (빠른 스위치)', '<div class="chips">' + (d.ingredients || []).map(function (i) {
        return '<span class="chip">' + esc(i) + '<button data-act="edIngDel" data-v="' + esc(i) + '" title="삭제">✕</button></span>';
      }).join('') + '<input class="in" id="newIng" placeholder="예: 얼음컵" style="width:120px"><button class="btn sm" data-act="edIngAdd">추가</button></div>') +
      '</div>';
    d.categories.forEach(function (c, ci) {
      h += '<div class="card ed-cat"><div class="ed-cat-head"><input class="in" data-cat="' + ci + '" value="' + esc(c.cat) + '">' +
        '<button class="btn sm" data-act="edCatMove" data-ci="' + ci + '" data-d="-1">↑</button><button class="btn sm" data-act="edCatMove" data-ci="' + ci + '" data-d="1">↓</button>' +
        '<span class="spacer"></span><button class="btn sm primary" data-act="edAddItem" data-ci="' + ci + '">+ 메뉴 추가</button>' +
        '<button class="btn sm danger" data-act="edCatDel" data-ci="' + ci + '">분류 삭제</button></div>';
      c.items.forEach(function (it, ii) { h += editItem(d, it, ci, ii); });
      if (!c.items.length) h += '<div style="color:var(--mocha);padding:8px 0">메뉴가 없어요. "+ 메뉴 추가"를 눌러 주세요.</div>';
      h += '</div>';
    });
    h += '<button class="btn" data-act="edAddCat">+ 분류 추가</button></div>';
    return h;
  }
  function field(label, inner) { return '<label class="field">' + label + inner + '</label>'; }
  function editItem(d, it, ci, ii) {
    var mode = priceMode(it), k = ci + ':' + ii;
    var price = function (key, label) { return '<span class="lbl">' + label + '</span><input class="in num" inputmode="numeric" data-price="' + k + ':' + key + '" value="' + (it[key] != null ? it[key] : '') + '">'; };
    return '<div class="ed-item"><button class="ed-photo" data-act="edPhoto" data-k="' + k + '" style="background-image:url(\'' + esc(R.asset(it.photo || '')) + '\')"><span>사진 변경</span></button>' +
      '<div class="ed-fields"><div class="ed-line"><input class="in name" data-f="' + k + ':name" value="' + esc(it.name) + '" placeholder="메뉴 이름">' +
      '<input class="in en" data-f="' + k + ':en" value="' + esc(it.en || '') + '" placeholder="영문 이름"></div>' +
      '<div class="ed-line"><select class="in" data-mode="' + k + '">' +
      [['both', 'HOT + ICE'], ['hot', 'HOT만'], ['ice', 'ICE만'], ['single', '단일 가격']].map(function (o) { return '<option value="' + o[0] + '"' + (mode === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
      (mode === 'single' ? price('single', '가격') : (mode !== 'ice' ? price('hot', 'HOT') : '') + (mode !== 'hot' ? price('ice', 'ICE') : '')) + '</div>' +
      '<div class="ed-line"><span class="lbl">옵션</span>' +
      '<button class="chip check ' + (it.shotOk ? 'on' : '') + '" data-act="edOpt" data-k="' + k + '" data-v="shotOk">' + (it.shotOk ? '✓ ' : '') + '샷 추가</button>' +
      '<button class="chip check ' + (it.lightOk ? 'on' : '') + '" data-act="edOpt" data-k="' + k + '" data-v="lightOk">' + (it.lightOk ? '✓ ' : '') + '연하게</button>' +
      '<span class="lbl" style="margin-left:14px">재료</span>' + (d.ingredients || []).map(function (g) {
        return '<button class="chip ' + ((it.ing || []).indexOf(g) >= 0 ? 'on' : '') + '" data-act="edIng" data-k="' + k + '" data-v="' + esc(g) + '">' + esc(g) + '</button>';
      }).join('') + '<span class="spacer"></span><select class="in" data-movecat="' + k + '">' + d.categories.map(function (c, j) {
        return '<option value="' + j + '"' + (j === ci ? ' selected' : '') + '>' + esc(c.cat) + '</option>';
      }).join('') + '</select><button class="btn sm" data-act="edItemMove" data-k="' + k + '" data-d="-1">↑</button><button class="btn sm" data-act="edItemMove" data-k="' + k + '" data-d="1">↓</button>' +
      '<button class="btn sm danger" data-act="edItemDel" data-k="' + k + '">삭제</button></div></div></div>';
  }
  function itemAt(k) { var p = k.split(':'); return S.draft.categories[+p[0]].items[+p[1]]; }
  function rerenderEditor() { var y = window.scrollY; renderMain(); window.scrollTo(0, y); }
  function setPath(obj, path, v) { var p = path.split('.'); while (p.length > 1) obj = obj[p.shift()]; obj[p[0]] = v; }
  function validateDraft(d) {
    for (var ci = 0; ci < d.categories.length; ci++) {
      var c = d.categories[ci]; if (!c.cat.trim()) return (ci + 1) + '번째 분류 이름이 비어 있어요';
      for (var i = 0; i < c.items.length; i++) {
        var it = c.items[i]; if (!it.name.trim()) return c.cat + ' 분류에 이름 없는 메뉴가 있어요';
        var keys = ['hot', 'ice', 'single'].filter(function (k) { return it[k] != null; });
        if (!keys.length || keys.some(function (k) { return !(it[k] >= 0); })) return it.name + ' 가격을 확인해 주세요';
      }
    }
    return null;
  }
  function saveDraft() {
    var err = validateDraft(S.draft); if (err) { say(err); return; }
    S.saving = true; rerenderEditor();
    api.saveMenu(S.draft).then(function () {
      S.saving = false; S.dirty = false; toast('저장했어요 · 키오스크에 곧 반영돼요');
      return poller.refresh();
    }).then(function () { startDraft(); rerenderEditor(); })
      .catch(function (e) { S.saving = false; rerenderEditor(); say('저장 실패: ' + e.message); });
  }
  function pickPhoto(k) {
    var inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = function () {
      var f = inp.files[0]; if (!f) return;
      var img = new Image(); img.onload = function () {
        var c = document.createElement('canvas'); c.width = c.height = 256;
        var s = Math.min(img.width, img.height), x = c.getContext('2d');
        x.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 256, 256);
        var data = c.toDataURL('image/webp', 0.82); if (data.indexOf('data:image/webp') !== 0) data = c.toDataURL('image/png');
        var it = itemAt(k); toast('사진 올리는 중…');
        api.uploadPhoto(it.id, data).then(function (r) { it.photo = r.url; markDirty(); rerenderEditor(); toast('사진을 바꿨어요 · 저장을 눌러야 반영돼요'); })
          .catch(function (e) { say('사진 저장 실패: ' + e.message); });
        URL.revokeObjectURL(img.src);
      };
      img.src = URL.createObjectURL(f);
    };
    inp.click();
  }

  /* =====================================================
   * 이벤트
   * ===================================================== */
  function num(v) { v = String(v).replace(/[^0-9]/g, ''); return v === '' ? null : Number(v); }
  document.addEventListener('click', async function (ev) {
    var t = ev.target.closest('[data-act]'); if (!t) return;
    var a = t.dataset.act, v = t.dataset.v, d = S.draft;
    if (a === 'scrim') { if (ev.target === t) { S.edit = null; renderModal(); } return; }
    if (a === 'prnScrim') { if (ev.target === t) closePrinter(); return; }
    if (a === 'soScrim') { if (ev.target === t) closeSo(); return; }
    switch (a) {
      case 'login': return doLogin();
      case 'logout': return logout();
      case 'tab':
        if (S.tab === 'edit' && v !== 'edit' && S.dirty && !await ask('편집 내용이 저장되지 않았어요. 다른 탭으로 갈까요? (편집 내용은 그대로 남아 있어요)')) return;
        if (S.tab === 'receipt' && v !== 'receipt' && S.rcDirty && !await ask('영수증 설정이 저장되지 않았어요. 다른 탭으로 갈까요? (바꾼 내용은 그대로 남아 있어요)')) return;
        S.tab = v; if (v !== 'counter' && S.soOpen) closeSo(); if (v === 'sales' && !S.sales) loadSales(); if (v === 'edit' && !S.dirty) S.draft = null;
        document.getElementById('main').innerHTML = ''; render(); window.scrollTo(0, 0); return;
      case 'filter': S.filter = v; renderMain(); return;
      case 'autoPrint': S.autoPrint = !S.autoPrint; LS.set('autoPrint', S.autoPrint); renderTop(); return;
      case 'printHere': S.printHere = !S.printHere; LS.set('printHere', S.printHere); renderTop(); return;
      case 'toggleOpen': {
        var o = S.st.open, will = !o.isOpen;
        if (!await ask((will ? '지금 바로 오픈할까요?' : '지금 바로 마감할까요?') + '\n(' + R.timeStr(o.until) + '까지 유지되고 이후 자동 운영으로 돌아가요)')) return;
        api.setOpen(will).then(function () { poller.refresh(); }).catch(function (e) { say('실패: ' + e.message); }); return;
      }
      case 'clearOverride':
        if (!await ask('수동 설정을 풀고 운영시간대로 자동 운영할까요?')) return;
        api.clearOverride().then(function () { poller.refresh(); }); return;
      case 'resetNumber':
        if (!await ask('주문번호를 1번부터 다시 시작할까요? (진행 중인 주문은 그대로예요)')) return;
        api.resetNumber().then(function () { toast('다음 주문부터 1번이에요'); }).catch(function (e) { say('실패: ' + e.message); }); return;
      case 'reprint': return reprint(findOrder(t.dataset.id));
      case 'importSales': return importOld();
      case 'backupNow': BK.busy = 'backup'; rerenderSalesData(); return backupNow().then(function () { BK.busy = ''; rerenderSalesData(); });
      case 'backupOpen': return NB.openFolder().catch(function (e) { say('폴더를 열지 못했어요\n' + cleanErr(e)); });
      case 'backupDownload': return downloadBackup();
      case 'restorePick': return pickRestore();
      case 'rcDoc': S.rcDoc = v; return rerenderReceipt();
      case 'rcSample': S.rcSample = v; return rerenderReceipt();
      case 'rcSave': return rcSave();
      case 'rcTest': return rcTest();
      case 'rcRevert': if (!S.rcDirty || await ask('저장하지 않은 변경을 모두 되돌릴까요?')) { rcStart(); rerenderReceipt(); } return;
      case 'rcDefault':
        if (!await ask('주문증·영수증 설정을 처음 기본값으로 바꿀까요?\n저장을 눌러야 실제로 적용돼요')) return;
        S.rc = RC.normalize(null); rcMark(); return rerenderReceipt();
      case 'updInstall': return updInstall();
      case 'prnOpen': openPrinter(); return checkPrinter();
      case 'prnClose': return closePrinter();
      case 'prnRecheck': PRN.msg = ''; return checkPrinter();
      case 'prnDriver':
        window.open(DRIVER_URL, '_blank');
        PRN.msg = '인터넷 창에서 세우테크 SLK-TS400 페이지를 열었어요. 안 보이면 아래 작업 표시줄을 확인해 주세요.';
        return renderPrinter();
      case 'prnTest':
        PRN.busy = true; PRN.msg = ''; renderPrinter();
        return NP.test().then(function () { PRN.msg = '테스트 종이를 보냈어요. 프린터에서 나오는지 확인해 주세요.'; },
          function (e) { PRN.msg = '테스트 출력 실패: ' + cleanErr(e); return checkPrinter(); })
          .then(function () { PRN.busy = false; renderPrinter(); });
      case 'editOrder': return openEdit('counter', findOrder(t.dataset.id));
      case 'toggleStatus': {
        var od = findOrder(t.dataset.id);
        api.updateOrder(od.id, { status: od.status === 'pending' ? 'done' : 'pending' }).then(function () { poller.refresh(); if (S.sales) loadSales(); })
          .catch(function (e) { say('실패: ' + e.message); }); return;
      }
      case 'deleteOrder': {
        var dl = findOrder(t.dataset.id);
        if (!await ask(dl.number + '번 주문을 목록에서 지울까요?' + (dl.status === 'done' ? '\n완료된 주문이라 매출 기록에는 그대로 남아요' : ''), '삭제', true)) return;
        api.deleteOrder(dl.id).then(function () { poller.refresh(); }); return;
      }
      case 'soOpen': return openSo();
      case 'soClose': return closeSo();
      case 'soToggle': {
        var so = clone(S.st.soldout), grp = so[t.dataset.kind] = so[t.dataset.kind] || {}, key = t.dataset.key;
        if (grp[key]) delete grp[key]; else grp[key] = true; return saveSoldout(so);
      }
      case 'soItem': {
        var s2 = clone(S.st.soldout), id = t.dataset.id;
        if (s2.items[id]) delete s2.items[id]; else s2.items[id] = true; return saveSoldout(s2);
      }
      case 'soClear': if (await ask('모든 품절을 해제할까요?')) saveSoldout({ items: {}, temps: {}, ingredients: {} }); return;
      // 매출
      case 'salesView': S.salesView = v; S.openKey = null; renderMain(); if (v === 'data') refreshBackupInfo(); return;
      case 'reloadSales': S.sales = null; renderMain(); loadSales(); return;
      case 'openKey': S.openKey = S.openKey === v ? null : v; S.ordersOpen = false; renderMain(); return;
      case 'ordersOpen': S.ordersOpen = !S.ordersOpen; renderMain(); return;
      case 'collapse': S.collapsed[v] = !S.collapsed[v]; renderMain(); return;
      case 'saveCosts':
        S.costLabel = '저장 중…'; renderMain();
        api.saveCosts(S.costs).then(function () { S.costLabel = '저장됨'; }).catch(function () { S.costLabel = '저장 실패'; })
          .then(function () { renderMain(); setTimeout(function () { S.costLabel = '원가 저장'; if (S.tab === 'sales') renderMain(); }, 1500); }); return;
      case 'editSale': {
        var rec = (S.sales.salesByDate[t.dataset.date] || []).find(function (r) { return r.id === t.dataset.id; });
        return openEdit('sales', rec, t.dataset.date);
      }
      case 'deleteSale': {
        var rc = (S.sales.salesByDate[t.dataset.date] || []).find(function (r) { return r.id === t.dataset.id; });
        if (!await ask(rc.number + '번 주문을 매출에서 삭제할까요?\n되돌릴 수 없어요', '삭제', true)) return;
        api.deleteSale(t.dataset.date, rc.id).then(loadSales); return;
      }
      // 주문 수정 창
      case 'eQty': { var it = S.edit.order.items[+t.dataset.i], q = (it.qty || 1) + Number(t.dataset.d); if (q <= 0) S.edit.order.items.splice(+t.dataset.i, 1); else it.qty = q; return renderModal(); }
      case 'eShot': S.edit.shot = !S.edit.shot; return renderModal();
      case 'eLight': S.edit.light = !S.edit.light; return renderModal();
      case 'eAdd': return editAdd(t.dataset.id, t.dataset.t || null);
      case 'eClose': S.edit = null; return renderModal();
      case 'eSave': return saveEdit();
      // 편집
      case 'edSave': return saveDraft();
      case 'edRevert': if (!S.dirty || await ask('저장하지 않은 변경을 모두 되돌릴까요?')) { startDraft(); rerenderEditor(); } return;
      case 'edOpt': { var oi = itemAt(t.dataset.k); oi[v] = !oi[v]; markDirty(); return rerenderEditor(); }
      case 'edIngAdd': {
        var nv = (document.getElementById('newIng').value || '').trim(); if (!nv) return;
        d.ingredients = d.ingredients || []; if (d.ingredients.indexOf(nv) < 0) d.ingredients.push(nv); markDirty(); return rerenderEditor();
      }
      case 'edIngDel':
        if (!await ask('"' + v + '" 재료를 목록에서 뺄까요? (메뉴 연결도 함께 풀려요)')) return;
        d.ingredients = d.ingredients.filter(function (x) { return x !== v; });
        d.categories.forEach(function (c) { c.items.forEach(function (it) { it.ing = (it.ing || []).filter(function (x) { return x !== v; }); }); });
        markDirty(); return rerenderEditor();
      case 'edIng': { var ti = itemAt(t.dataset.k); ti.ing = ti.ing || []; var j = ti.ing.indexOf(v); if (j >= 0) ti.ing.splice(j, 1); else ti.ing.push(v); markDirty(); return rerenderEditor(); }
      case 'edCatMove': { var ci = +t.dataset.ci, to = ci + Number(t.dataset.d); if (to < 0 || to >= d.categories.length) return; d.categories.splice(to, 0, d.categories.splice(ci, 1)[0]); markDirty(); return rerenderEditor(); }
      case 'edCatDel': {
        var cc = d.categories[+t.dataset.ci];
        if (d.categories.length === 1) { say('분류는 최소 1개 있어야 해요'); return; }
        if (!await ask('"' + cc.cat + '" 분류' + (cc.items.length ? '와 메뉴 ' + cc.items.length + '개를' : '를') + ' 삭제할까요?')) return;
        d.categories.splice(+t.dataset.ci, 1); markDirty(); return rerenderEditor();
      }
      case 'edAddCat': d.categories.push({ cat: '새 분류', items: [] }); markDirty(); return rerenderEditor();
      case 'edAddItem':
        d.categories[+t.dataset.ci].items.push({ id: 'm' + Date.now().toString(36), name: '새 메뉴', en: '', single: 2000, photo: '', ing: [], shotOk: false, lightOk: false });
        markDirty(); return rerenderEditor();
      case 'edItemMove': {
        var p = t.dataset.k.split(':'), arr = d.categories[+p[0]].items, ii = +p[1], tt = ii + Number(t.dataset.d);
        if (tt < 0 || tt >= arr.length) return; arr.splice(tt, 0, arr.splice(ii, 1)[0]); markDirty(); return rerenderEditor();
      }
      case 'edItemDel': {
        var pp = t.dataset.k.split(':'), del = itemAt(t.dataset.k);
        if (!await ask('"' + del.name + '" 메뉴를 삭제할까요?\n저장을 눌러야 반영돼요', '삭제', true)) return;
        d.categories[+pp[0]].items.splice(+pp[1], 1); markDirty(); return rerenderEditor();
      }
      case 'edPhoto': return pickPhoto(t.dataset.k);
    }
  });
  document.addEventListener('input', function (ev) {
    var t = ev.target;
    if (t.dataset.cost !== undefined) { var n = num(t.value); if (n == null) delete S.costs[t.dataset.cost]; else S.costs[t.dataset.cost] = n; return; }
    if (!S.draft) return;
    if (t.dataset.ed) { setPath(S.draft, t.dataset.ed, /shotPrice|bellMax/.test(t.dataset.ed) ? (num(t.value) || 0) : t.value); return markDirty(); }
    if (t.dataset.cat) { S.draft.categories[+t.dataset.cat].cat = t.value; return markDirty(); }
    if (t.dataset.f) { var p = t.dataset.f.split(':'); itemAt(p[0] + ':' + p[1])[p[2]] = t.value; return markDirty(); }
    if (t.dataset.price) { var q = t.dataset.price.split(':'); itemAt(q[0] + ':' + q[1])[q[2]] = num(t.value); return markDirty(); }
  });
  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (t.dataset.mode) {
      var it = itemAt(t.dataset.mode), base = it.single != null ? it.single : (it.hot != null ? it.hot : it.ice) || 0;
      delete it.hot; delete it.ice; delete it.single;
      if (t.value === 'single') it.single = base;
      if (t.value === 'both' || t.value === 'hot') it.hot = base;
      if (t.value === 'both' || t.value === 'ice') it.ice = base + (t.value === 'both' ? 500 : 0);
      markDirty(); return rerenderEditor();
    }
    if (t.dataset.movecat) {
      var p = t.dataset.movecat.split(':'), from = S.draft.categories[+p[0]].items, moved = from.splice(+p[1], 1)[0];
      S.draft.categories[+t.value].items.push(moved); markDirty(); return rerenderEditor();
    }
  });
  document.addEventListener('input', function (ev) { var t = ev.target; if (t.dataset && t.dataset.rc && t.tagName !== 'SELECT' && t.type !== 'checkbox') rcInput(t); });
  document.addEventListener('change', function (ev) { var t = ev.target; if (t.dataset && t.dataset.rc && (t.tagName === 'SELECT' || t.type === 'checkbox')) rcInput(t); });
  window.addEventListener('beforeunload', function (e) { if (S.dirty || S.rcDirty) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------- 시작 ---------- */
  if (R.getPw()) api.login(R.getPw()).then(enter).catch(function () { R.clearPw(); renderLogin(); });
  else renderLogin();
})();
