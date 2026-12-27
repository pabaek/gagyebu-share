// 휴대폰: 앱처럼 설치 · 뒤로가기 버튼 · 탭별 화면
(() => {
  const $ = (s) => document.querySelector(s), S = GBStore, UA = navigator.userAgent, root = $('.gb');
  const isIOS = /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1), isPhone = isIOS || /Android/.test(UA);
  const kakao = /KAKAOTALK/i.test(UA), inApp = kakao || /NAVER\(|Instagram|FBA[NV]|Twitter|Line\//i.test(UA);
  // 사파리(아이폰의 모든 브라우저 포함)는 한동안 열지 않은 사이트의 내용을 지울 수 있다. 홈 화면·Dock에 추가한 앱은 예외
  const isSafari = isIOS || (/Safari\//.test(UA) && !/Chrome|Chromium|Android/.test(UA));
  const isApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  // 고른 탭을 화면에 표시해 두고(휴대폰에서는 탭마다 필요한 것만 보임), 탭을 누르면 맨 위부터 보여 준다
  const setTab = gb.setTab; gb.setTab = (t) => { setTab(t); root.dataset.tab = t; };
  root.dataset.tab = document.querySelector('.gb-tab[aria-selected=true]')?.dataset.tab || 'month';
  document.querySelectorAll('.gb-tab').forEach((b) => b.addEventListener('click', () => { if (matchMedia('(max-width: 560px)').matches) scrollTo(0, 0); }));

  // 아래 탭이 화면 밖으로 밀려나지 않게, 실제로 보이는 높이에 맞춘다 (키보드가 올라온 동안은 그대로)
  const nav = $('.gb-tabs'), vv = window.visualViewport;
  const fit = () => { const gap = vv && Math.abs(vv.scale - 1) < 0.02 ? Math.round(document.documentElement.clientHeight - vv.offsetTop - vv.height) : 0; nav.style.bottom = gap > 2 && gap < 160 && matchMedia('(max-width: 560px)').matches ? `${gap}px` : ''; };
  if (vv) { ['resize', 'scroll'].forEach((e) => vv.addEventListener(e, fit)); addEventListener('resize', fit); }
  new MutationObserver(() => { if (!root.hidden) { if ($('#gate').contains(document.activeElement)) document.activeElement.blur(); setTimeout(fit, 400); } }).observe(root, { attributeFilter: ['hidden'] });

  /* 뒤로가기: 열린 창, 펼친 카드, 다른 탭을 한 겹씩 세어 방문 기록을 같은 수만큼 쌓는다(state.d).
     뒤로 = 맨 위 한 겹만 닫기. 설치한 앱에서는 맨 아래에 한 칸을 더 두어 꺼지기 전에 묻는다.
     브라우저는 화면을 한 번도 누르지 않은 상태에서 쌓은 기록을 건너뛰므로 첫 터치 뒤부터 쌓는다. */
  let depth = history.state?.d || 0, hot = depth > 0, busy = 0, asking = false, timer = 0;
  history.scrollRestoration = 'manual'; // 기록을 정리할 때 화면이 예전 위치로 튀지 않게
  history.replaceState({ ...history.state, d: depth }, '');
  const dialogs = () => [...document.querySelectorAll('dialog[open]')], cards = () => [...document.querySelectorAll('.gb-rcard.gb-show')];
  const want = () => (hot ? dialogs().length + (cards().length ? 1 : 0) + (!root.hidden && root.dataset.tab !== 'month' ? 1 : 0) + (isApp() && !asking ? 1 : 0) : 0);
  const sync = () => { if (busy) return; const w = want(); if (w > depth) while (depth < w) history.pushState({ d: ++depth }, ''); else if (w < depth) { busy = setTimeout(() => { busy = 0; depth = history.state?.d || 0; }, 800); history.go(w - depth); } };
  const soon = () => { clearTimeout(timer); timer = setTimeout(sync, 0); };
  const ask = (on) => { asking = on; $('#exit-ask').hidden = !on; $('#exit-msg').textContent = '뒤로 버튼을 한 번 더 눌러도 꺼져요.'; $('#exit-go').hidden = false; };
  addEventListener('popstate', (e) => {
    if (!e.state) { history.replaceState({ d: depth }, ''); return; }
    depth = e.state.d || 0; if (busy) { clearTimeout(busy); busy = 0; return sync(); }
    if (depth >= want()) return sync();
    const d = dialogs().pop();
    if (d) d.close(); else if (cards().length) cards().forEach((c) => { c.classList.remove('gb-show'); c.setAttribute('aria-expanded', 'false'); if (c.contains(document.activeElement)) document.activeElement.blur(); });
    else if (!root.hidden && root.dataset.tab !== 'month') { gb.setTab('month'); scrollTo(0, 0); } else if (isApp()) ask(true);
    soon();
  });
  new MutationObserver(soon).observe(document.body, { subtree: true, attributeFilter: ['open', 'data-tab', 'aria-expanded'] });
  document.addEventListener('click', () => { hot = true; soon(); });
  $('#exit-ask').addEventListener('click', (e) => {
    if (e.target.id === 'exit-go') { window.close(); setTimeout(() => { $('#exit-msg').textContent = '뒤로 버튼을 한 번 더 누르면 꺼져요.'; $('#exit-go').hidden = true; }, 300); }
    else if (e.target.id === 'exit-no' || e.target === e.currentTarget) ask(false);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && asking) ask(false); });

  /* [공유로 받기: 시험 기능] 공유 목록에 뜨게 하는 설정은 안드로이드 크롬에만 준다. 삼성 인터넷은 이 설정이 있으면 설치에 실패할 수 있다 */
  if (/Android/.test(navigator.userAgent) && /Chrome\//.test(navigator.userAgent) && !/SamsungBrowser|; wv\)|KAKAOTALK|EdgA|OPR\//i.test(navigator.userAgent)) document.querySelector('link[rel=manifest]').href = 'manifest-share.webmanifest?v=26';

  /* 앱처럼 설치: 휴대폰에서만 권하고, 닫으면 2주 동안 다시 권하지 않는다 */
  let ev = null; const bar = $('#app-bar');
  const later = () => { try { return Number(localStorage.getItem('gb-app')) > Date.now(); } catch { return false; } };
  const hide = (days) => { bar.hidden = true; if (days) try { localStorage.setItem('gb-app', String(Date.now() + days * 864e5)); } catch {} };
  const show = (force) => {
    if (isApp() || (!force && (!isPhone || later() || !(ev || isIOS || inApp)))) return;
    const has = !S.isSample() && S.get().raw.length > 0;
    $('#app-msg').textContent = kakao ? (S.isSync() || S.isDrive() ? '카카오톡 안에서는 구글 로그인이 안 돼요. 다른 브라우저로 열어 주세요.' : '카카오톡 안에서는 넣은 내역이 남지 않을 수 있어요. 다른 브라우저로 열어 주세요.')
      : inApp ? "지금은 다른 앱 안에서 열려 있어요. 메뉴에서 '다른 브라우저로 열기'를 누른 뒤 설치해 주세요."
      : ev ? '홈 화면에서 바로 열 수 있어요. 넣은 내역도 그대로 이어져요.'
      : isIOS ? `공유 버튼을 누르고 '홈 화면에 추가'를 골라 주세요.${S.isSync() ? ' 설치한 앱에서 한 번 더 로그인하면 같은 내역이 보여요.' : S.isDrive() ? ' 설치한 앱에서 드라이브를 한 번 더 연결하면 같은 내역이 보여요.' : ' 지금처럼 쓰면 한동안 열지 않았을 때 내역이 지워질 수 있어요.' + (has ? ' 설치한 앱은 저장 공간이 따로라서, 먼저 관리 탭에서 백업을 만들고 앱에서 불러와야 해요.' : ' 내역은 설치한 앱에서 넣어 주세요.')}`
      : "브라우저 메뉴에서 '홈 화면에 추가' 또는 '앱 설치'를 골라 주세요.";
    $('#app-h').textContent = inApp ? '다른 브라우저에서 열어 주세요' : '앱처럼 설치할 수 있어요';
    $('#app-go').hidden = !(kakao || (ev && !inApp)); $('#app-go').textContent = kakao ? '열기' : '설치'; $('#app-no').textContent = $('#app-go').hidden ? '닫기' : '나중에'; bar.hidden = false;
  };
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ev = e; if (ready) show(); });
  addEventListener('appinstalled', () => { ev = null; hide(0); });
  $('#app-go').addEventListener('click', async () => {
    if (kakao) { location.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(location.href)}`; return; }
    const e = ev; if (!e) return; ev = null; bar.hidden = true; e.prompt(); const c = await e.userChoice.catch(() => null); if (c?.outcome !== 'accepted') hide(14);
  });
  $('#app-no').addEventListener('click', () => hide(14));
  $('#app-btn').addEventListener('click', () => show(true)); if (isApp()) $('#app-box').hidden = true;

  /* 저장 보호: 이 기기에만 저장할 때, 자리가 모자라도 내역을 알아서 지우지 말라고 브라우저에 부탁한다 */
  let asked = -1;
  const guard = async (again) => {
    if (S.isSync() || inApp) return;
    const n = S.isSample() ? 0 : S.get().raw.length + S.get().cash.length, box = $('#keep-state'), risky = isSafari && !isApp() && !S.isDrive();
    if (!again && asked === n) return; asked = n;
    let ok = false; try { ok = await navigator.storage.persisted(); if (!ok && n) ok = await navigator.storage.persist(); } catch {}
    const how = isIOS ? "공유 버튼에서 '홈 화면에 추가'를 고른 뒤" : "사파리의 파일 메뉴에서 'Dock에 추가'를 고른 뒤";
    $('#imp-keepwarn').hidden = !risky; $('#imp-keepwarn').textContent = `여기에 넣은 내역은 한동안 열지 않으면 지워질 수 있어요. ${how} 그 앱에서 넣어 주세요.`;
    box.hidden = !(risky || n); box.classList.toggle('gb-warnbox', risky);
    box.textContent = risky ? `한동안 열지 않으면 내역이 지워질 수 있어요. ${how} 그 앱에서 써 주세요. 이미 넣은 내역은 백업을 만들어 앱에서 불러오면 돼요.`
      : ok ? '저장 보호가 켜져 있어요. 오래 열지 않아도 브라우저가 내역을 알아서 지우지 않아요. 브라우저 데이터를 직접 지우면 함께 사라져요.'
      : isApp() ? '저장 보호를 켜지 못했어요. 기기에 자리가 많이 모자라면 지워질 수 있으니 백업을 만들어 두세요.'
      : '저장 보호가 아직 꺼져 있어요. 가계부를 앱으로 설치하면 켜질 수 있어요. 그 전에는 백업을 만들어 두세요.';
  };
  dash.onData(() => { guard(); }); addEventListener('appinstalled', () => setTimeout(() => guard(true), 1000)); guard();

  /* 새 버전 업데이트 알림: 서비스 워커 버전과 현재 화면 버전을 비교해 다를 때만 배너를 띄운다 */
  const myVer = ($('.gb-ver')?.textContent.match(/v([\d.]+)/) || [])[1] || '', updBar = $('#update-bar'), updChk = $('#upd-check');
  const note = (t) => { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(note.t); note.t = setTimeout(() => { el.hidden = true; }, 5000); };
  const showUpd = (v) => { if (!v || !myVer || v === myVer) return false; updBar.querySelector('span').textContent = `새 버전(v${v})이 있어요. 업데이트하면 바로 적용돼요.`; updBar.hidden = false; return true; };
  const askVer = (sw) => new Promise((ok) => {
    if (!sw) return ok('');
    let done = false; const end = (v) => { if (!done) { done = true; ok(v || ''); } };
    const ch = new MessageChannel(); ch.port1.onmessage = (e) => end(String(e.data || ''));
    try { sw.postMessage('ver', [ch.port2]); } catch { return end(''); }
    setTimeout(() => end(''), 2000);
  });
  $('#upd-go').addEventListener('click', () => location.reload());
  $('#upd-no').addEventListener('click', () => { updBar.hidden = true; });

  let ready = false; setTimeout(() => { ready = true; show(); }, 1500);
  if ('serviceWorker' in navigator && (isSecureContext && location.protocol === 'https:' || location.hostname === '127.0.0.1')) {
    const swc = navigator.serviceWorker;
    swc.addEventListener('message', (e) => { if (e.data?.type === 'gb-ver') showUpd(e.data.ver); });
    swc.addEventListener('controllerchange', async () => { showUpd(await askVer(swc.controller)); });
    swc.register('sw.js').then((reg) => {
      updChk.hidden = false;
      const checkSw = async () => { const w = reg.waiting || reg.active || swc.controller; return showUpd(await askVer(w)); };
      checkSw();
      let lastChk = Date.now();
      const poll = () => { if (Date.now() - lastChk < 60000) return; lastChk = Date.now(); reg.update().then(checkSw).catch(() => {}); };
      document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
      addEventListener('online', poll);
      updChk.addEventListener('click', async () => {
        updChk.disabled = true;
        try {
          await reg.update();
          const sw = reg.installing || reg.waiting;
          if (sw && sw.state !== 'activated') await new Promise((ok) => { const f = () => { if (sw.state === 'activated' || sw.state === 'redundant') { sw.removeEventListener('statechange', f); ok(); } }; sw.addEventListener('statechange', f); setTimeout(ok, 4000); });
          if (await checkSw()) scrollTo({ top: 0, behavior: 'smooth' });
          else note(`이미 최신 버전(v${myVer})이에요.`);
        } catch { note('업데이트를 확인하지 못했어요. 인터넷을 확인해 주세요.'); }
        finally { updChk.disabled = false; }
      });
    }).catch(() => {});
  }
})();
