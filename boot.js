// 저장 방식: 'local'(이 기기에만, 기본), 'drive'(이 기기 + 내 구글 드라이브), 'sync'(등록된 계정으로 동기화). 화면을 그리기 전에 정한다
window.GBMode = (() => {
  const KEY = 'gb-mode', read = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, put = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch {} };
  const get = () => { const v = read(KEY); return v === 'sync' || v === 'drive' ? v : 'local'; };
  // 구글에서 드라이브 권한을 받고 돌아온 길이면, 주소에 붙은 출입증을 챙기고 주소에서 바로 지운다
  const back = (() => {
    let st = {}; try { st = JSON.parse(read('gb-dl') || '{}'); } catch {} const q = new URLSearchParams(location.hash.slice(1)); if (!st.s || q.get('state') !== st.s) return null;
    put('gb-dl', ''); history.replaceState(history.state, '', location.pathname + location.search);
    const ok = !!q.get('access_token') && / ?https:\/\/www\.googleapis\.com\/auth\/drive\.file( |$)/.test(q.get('scope') || '') && Date.now() - st.t < 9e5;
    if (ok) { put('gb-dt', JSON.stringify({ t: q.get('access_token'), e: Date.now() + (Number(q.get('expires_in')) || 3600) * 1000 - 120000 })); put('gb-dfail', ''); put(KEY, 'drive'); } else if (st.quiet) put('gb-dfail', '1');
    return { ok, quiet: !!st.quiet, first: !!st.first, denied: q.get('error') === 'access_denied' };
  })();
  const now = get();
  // 이 기기에만 저장할 때는 밖으로 나가는 연결을 브라우저가 모두 막게 한다. 드라이브를 쓸 때는 구글 드라이브와 로그인 주소만 연다
  if (now !== 'sync') { const m = document.createElement('meta'); m.httpEquiv = 'Content-Security-Policy'; m.content = `script-src 'self'; connect-src ${now === 'drive' ? 'https://www.googleapis.com https://accounts.google.com' : "'none'"}`; document.head.append(m); }
  const add = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.async = false; s.onload = ok; s.onerror = () => no(new Error('net')); document.head.append(s); });
  return {
    now, isSync: now === 'sync', isDrive: now === 'drive', back, read, put,
    set(v) { put(KEY, v === 'local' ? '' : v); return get() === v; },
    libs: () => Promise.all(['app', 'auth', 'firestore'].map((n) => add(`https://www.gstatic.com/firebasejs/10.12.2/firebase-${n}-compat.js`))),
  };
})();
