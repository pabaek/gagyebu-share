// 저장 방식: 'local'(이 기기에만, 기본) 또는 'sync'(로그인해서 동기화). 화면을 그리기 전에 정한다
window.GBMode = (() => {
  const KEY = 'gb-mode', get = () => { try { return localStorage.getItem(KEY) === 'sync' ? 'sync' : 'local'; } catch { return 'local'; } }, now = get();
  // 이 기기에만 저장할 때는 밖으로 나가는 연결을 브라우저가 막게 한다. 로그인 코드도 받지 않는다
  if (now === 'local') { const m = document.createElement('meta'); m.httpEquiv = 'Content-Security-Policy'; m.content = "script-src 'self'; connect-src 'none'"; document.head.append(m); }
  const add = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.async = false; s.onload = ok; s.onerror = () => no(new Error('net')); document.head.append(s); });
  return {
    now, isSync: now === 'sync',
    set(v) { try { if (v === 'sync') localStorage.setItem(KEY, 'sync'); else localStorage.removeItem(KEY); return get() === v; } catch { return false; } },
    libs: () => Promise.all(['app', 'auth', 'firestore'].map((n) => add(`https://www.gstatic.com/firebasejs/10.12.2/firebase-${n}-compat.js`))),
  };
})();
