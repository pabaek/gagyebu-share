// 저장과 화면 갱신. 저장 방식은 boot.js의 GBMode가 정한다.
//  - 이 기기에만: 이 브라우저의 IndexedDB(gagyebu-share)에만 둔다
//  - 구글 드라이브: 숫자 비밀번호로 잠가 이 기기에 저장한 뒤, drive.js가 내 드라이브의 잠긴 파일과 맞춘다
//  - 동기화: 숫자 비밀번호로 잠근 뒤 로그인한 계정의 저장소에 둔다. 비밀번호와 풀린 내역은 보내지 않는다
window.GBStore = (() => {
  const SYNC = GBMode.isSync, DRIVE = GBMode.isDrive;
  const blank = () => ({ raw: [], edits: [], cash: [], okCards: [], name: '', askMin: 50000, sites: [], rules: { list: [] }, filePw: '', lastBackup: '', updated: '' });
  const fail = (code, message) => Object.assign(new Error(message), { code });
  let state = blank(), sampleMode = false, volatile = false;
  let Cl = null, key = null, meta = null, user = null, seen = {}, stops = [], kept = false, listener = () => {};

  /* ---------- 이 기기에만 ---------- */
  const openDb = () => new Promise((ok, no) => { const q = indexedDB.open('gagyebu-share', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  let dbp = null; const db = () => (dbp ||= openDb());
  // 읽고-고치고-쓰기를 한 묶음으로 처리해, 탭을 두 개 열어 둬도 서로 덮어쓰지 않는다.
  const localTx = async (fn) => {
    const d = await db();
    return new Promise((ok, no) => {
      const t = d.transaction('kv', 'readwrite'), s = t.objectStore('kv'), g = s.get('state'); let next;
      g.onsuccess = () => { try { next = fn(clean(g.result)); s.put(next, 'state'); } catch (e) { t.abort(); no(e); } };
      t.oncomplete = () => ok(next); t.onerror = () => no(t.error); t.onabort = () => no(t.error || new Error('저장 실패'));
    });
  };
  const localGet = async () => { const d = await db(); const r = await new Promise((ok, no) => { const g = d.transaction('kv').objectStore('kv').get('state'); g.onsuccess = () => ok(g.result); g.onerror = () => no(g.error); }); return r && r.lock ? blank() : clean(r); };

  /* ---------- 자료 다듬기 ---------- */
  const str = (v, n = 200) => String(v ?? '').slice(0, n);
  const okDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  // 고친 내용 한 건: 분류(한 건·이름), 한꺼번에 옮긴 묶음(pack), 항목 목록(cats), 표시 설정(set)
  const json = (t) => { try { return typeof t === 'string' ? JSON.parse(t) : t; } catch { return null; } };
  function cleanEdit(e) {
    const id = str(e.id, 40), ts = { ...(Number(e.ts) > 0 ? { ts: Math.round(Number(e.ts)) } : {}), ...(okDate(e.upto) && id !== 'cats' && id !== 'set' ? { upto: e.upto } : {}) }; if (!id) return null; // upto: 고칠 때 있던 내역의 마지막 날
    if (e.type === 'pack') {
      const rows = json(e.rows), names = json(e.names);
      return { id, type: 'pack', to: str(e.to, 60), rows: JSON.stringify((Array.isArray(rows) ? rows : []).filter((k) => typeof k === 'string').map((k) => str(k, 40))), names: JSON.stringify((Array.isArray(names) ? names : []).filter((v) => Array.isArray(v) && v.length === 2).map(([k, n]) => [str(k, 10), str(n)])), ts: 0, ...ts };
    }
    if (id === 'cats') {
      const t = json(e.json) || {}, list = (v) => (Array.isArray(v) ? v : []).filter((c) => c && c.id && c.name).map((c) => ({ id: str(c.id, 60), name: str(c.name, 20), ...(c.to ? { to: str(c.to, 60) } : {}) }));
      return { id, type: 'cats', json: JSON.stringify({ 지출: list(t.지출), 수입: list(t.수입) }), ...ts };
    }
    if (id === 'set') return { id, type: 'set', big: Number(e.big) >= 10000 ? Math.round(Number(e.big)) : 100000, ...(e.bigOff ? { bigOff: true } : {}), ...ts };
    if (!e.cat) return null;
    return { id, cat: str(e.cat, 60), sub: str(e.sub, 40), name: str(e.name), ...([0, 1, 2].includes(e.routine) ? { routine: e.routine } : {}), ...(e.own ? { own: 1 } : {}), ...ts };
  }
  // 굳혀 둔 분류와 내 규칙. 없는 사람이 대부분이다
  const cleanFix = (f) => (f && ['지출', '수입', '이체'].includes(f.kind) && f.cat ? { fix: { kind: f.kind, cat: str(f.cat, 60), cat0: str(f.cat0 || f.cat, 60), sub: str(f.sub, 80), ...(f.routine ? { routine: str(f.routine, 80) } : {}), ...(f.flag ? { flag: str(f.flag, 20) } : {}), ...(f.annual ? { annual: 1 } : {}), ...(f.review ? { review: 1 } : {}), ...(f.unsure ? { unsure: 1 } : {}) } } : {});
  const cleanRules = (r) => ({ list: (r && Array.isArray(r.list) ? r.list : []).filter((u) => u && ['skip', 'rename', 'move', 'income', 'spend'].includes(u.on)).slice(0, 500) });
  // 저장본·백업 파일의 모양을 확인하고 필요한 값만 남긴다.
  function clean(s) {
    const o = blank(); if (!s || typeof s !== 'object') return o;
    const arr = (v) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === 'object');
    o.raw = arr(s.raw).map((r) => ({ date: str(r.date, 10), time: str(r.time, 5), type: str(r.type, 10), bs: str(r.bs, 30), bs2: str(r.bs2, 30), name: str(r.name), amt: Math.round(Number(r.amt)), cur: str(r.cur, 5), pay: str(r.pay, 100), ...cleanFix(r.fix) })).filter((r) => okDate(r.date) && Number.isFinite(r.amt));
    o.edits = arr(s.edits).map(cleanEdit).filter(Boolean);
    o.cash = arr(s.cash).map((c) => ({ id: str(c.id, 40), date: str(c.date, 10), kind: c.kind === '지출' ? '지출' : '수입', cat: str(c.cat, 60), name: str(c.name, 40), amt: Math.round(Number(c.amt)), ...(Number(c.ts) > 0 ? { ts: Number(c.ts) } : {}) })).filter((c) => c.id && okDate(c.date) && c.amt > 0);
    o.okCards = (Array.isArray(s.okCards) ? s.okCards : []).filter((x) => typeof x === 'string').map((x) => str(x));
    o.askMin = [0, 10000, 30000, 50000, 100000].includes(s.askMin) ? s.askMin : 50000;
    o.sites = arr(s.sites).map((v) => ({ word: str(v.word, 40).trim(), where: str(v.where, 40).trim(), abroad: v.abroad ? 1 : 0 })).filter((v) => v.word.length >= 2).slice(0, 30);
    o.rules = cleanRules(s.rules); o.filePw = str(s.filePw, 100);
    o.name = str(s.name, 100); o.lastBackup = str(s.lastBackup, 30); o.updated = str(s.updated, 30);
    return o;
  }

  /* ---------- 암호 ---------- */
  const enc = new TextEncoder(), dec = new TextDecoder(), ITER = 600000, rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
  const pipe = async (u, s) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(s)).arrayBuffer());
  const kek = async (pw, salt, iter) => crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, await crypto.subtle.importKey('raw', enc.encode(pw.normalize('NFC')), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
  const aad = (n, id) => enc.encode(`gagyebu|${id}|${n}`);
  const b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }, un64 = (s) => Uint8Array.from(atob(String(s)), (c) => c.charCodeAt(0));
  const seal = async (n, v, max = 1000000) => { const iv = rnd(12), z = await pipe(enc.encode(JSON.stringify(v)), new CompressionStream('gzip')), data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(n, meta.id) }, key, z)); if (data.length > max) throw fail('big', '내역이 저장 한도를 넘었어요.'); return { v: 1, id: meta.id, iv, data, rev: [...rnd(8)].map((x) => x.toString(16).padStart(2, '0')).join('') }; };
  const unseal = async (n, d) => JSON.parse(dec.decode(await pipe(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d.iv, additionalData: aad(n, meta.id) }, key, d.data)), new DecompressionStream('gzip'))));
  const wrap = async (pw, dk, id, extra = {}) => { const salt = rnd(16), iv = rnd(12); return { v: 1, id, pin: pw.length, ...(!SYNC ? { t: Date.now() } : {}), ...extra, salt, iter: ITER, iv, key: new Uint8Array(await crypto.subtle.wrapKey('raw', dk, await kek(pw, salt, ITER), { name: 'AES-GCM', iv, additionalData: aad('key', id) })) }; };
  const unwrap = async (pw, m, open = false) => { try { return await crypto.subtle.unwrapKey('raw', m.key, await kek(pw, m.salt, m.iter), { name: 'AES-GCM', iv: m.iv, additionalData: aad('key', m.id) }, 'AES-GCM', open, ['encrypt', 'decrypt']); } catch { throw fail('password', '비밀번호가 맞지 않아요.'); } };

  /* ---------- 이 기기에 열쇠 기억 (꺼낼 수 없는 형태로) ---------- */
  const idb = (mode, f) => new Promise((ok, no) => { const q = indexedDB.open('gagyebu', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onerror = () => no(q.error); q.onsuccess = () => { const t = q.result.transaction('kv', mode), r = f(t.objectStore('kv')); t.oncomplete = () => { q.result.close(); ok(r && r.result); }; t.onerror = () => { q.result.close(); no(t.error); }; }; });
  const keep = async (yes) => { kept = yes; try { await idb('readwrite', (s) => (yes ? s.put({ uid: user.uid, id: meta.id, key }, 'key') : s.delete('key'))); } catch { kept = false; } };


  /* ---------- 구글 드라이브를 쓸 때: 이 기기의 내역도 비밀번호로 잠가 둔다 ----------
     kv에 state(내역), drive(드라이브와 맞춘 기록), pin(비밀번호로 감싼 열쇠). 브라우저가 지우면 셋이 함께 지워져서, 빈 내역이 드라이브를 덮지 않는다 */
  const kvGet = async (names) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('kv'), s = t.objectStore('kv'), q = names.map((n) => s.get(n)); t.oncomplete = () => ok(q.map((x) => x.result)); t.onerror = t.onabort = () => no(t.error); }); };
  const kvPut = async (set, same) => { const d = await db(); return new Promise((ok, no) => {
    const t = d.transaction('kv', 'readwrite'), s = t.objectStore('kv'), a = s.get('state'), b = s.get('drive'); let done = false;
    b.onsuccess = () => { if (same && (same[0] !== (a.result && a.result.rev) || same[1] !== (b.result && b.result.rev))) return; done = true; for (const [n, v] of Object.entries(set)) { if (v == null) s.delete(n); else s.put(v, n); } };
    t.oncomplete = () => ok(done); t.onerror = () => no(t.error); t.onabort = () => no(t.error || new Error('저장 실패'));
  }); };
  const openBox = async (n, r) => { if (!r || !r.lock) return r; if (!key || r.id !== meta.id) throw fail('locked', '잠겨 있어요. 새로 고쳐 주세요.'); return unseal(n, r); };
  const closeBox = async (n, v) => (v == null ? null : key ? { ...(await seal(n, v, 5e7)), lock: 1 } : v);
  const driveGet = async () => { const [a, b] = await kvGet(['state', 'drive']); return { state: clean(await openBox('state', a)), d: (await openBox('drive', b)) || null }; };
  // 읽고-고치고-쓰는 사이에 다른 탭이 먼저 썼으면 다시 한다
  async function driveTx(fn) {
    for (let i = 0; i < 12; i++) {
      const [a, b] = await kvGet(['state', 'drive']), v = fn(clean(await openBox('state', a))), set = {};
      if (v.state) { v.state = clean(v.state); set.state = await closeBox('state', v.state); } if (v.d !== undefined) set.drive = await closeBox('drive', v.d);
      if (!(await kvPut(set, [a && a.rev, b && b.rev]))) continue;
      if (v.state && !sampleMode) { state = v.state; if (!v.quiet) dash.refresh(); } return;
    }
    throw new Error('busy');
  }
  // 비밀번호를 새로 정하거나 다른 기기에서 정한 비밀번호를 받으면, 이 기기의 내역을 그 열쇠로 다시 잠근다
  async function rekey(m, k) { const { state: s, d } = await driveGet(), old = [meta, key]; meta = m; key = k; try { await kvPut({ state: await closeBox('state', s), drive: await closeBox('drive', d && { ...d, pinT: -1 }), pin: m }); } catch (e) { [meta, key] = old; throw e; } }
  // 열쇠를 이 기기에 둔다. '묻지 않기'를 고르지 않았으면 5분만 쓸 수 있다 (새로 고침이나 구글 화면을 다녀올 때 다시 묻지 않으려고)
  const HOLD = 3e5, hold = () => idb('readwrite', (s) => s.put({ id: meta.id, key, keep: kept, t: Date.now() }, 'dkey')).catch(() => { kept = false; });
  const held = async () => { try { const r = await Promise.race([idb('readonly', (s) => s.get('dkey')), new Promise((ok) => setTimeout(ok, 3000))]); if (r && r.id === meta.id && (r.keep || Math.abs(Date.now() - r.t) < HOLD)) { kept = !!r.keep; return r.key; } if (r) await idb('readwrite', (s) => s.delete('dkey')); } catch {} return null; };
  let pend = null, beat = 0;
  async function driveOpen() { await hold(); clearInterval(beat); beat = setInterval(() => { if (!document.hidden && key) hold(); }, 60000); state = (await driveGet()).state; phase('open'); if (!sampleMode) dash.refresh(); GBDrive.start(); }
  async function localOpen() { await hold(); clearInterval(beat); beat = setInterval(() => { if (!document.hidden && key) hold(); }, 60000); state = (await driveGet()).state; phase('open'); if (!sampleMode) dash.refresh(); }
  async function startLocal(f) {
    listener = f;
    try {
      const [a, b, p] = await kvGet(['state', 'drive', 'pin']);
      if (a && a.lock && b && !p?.local && GBMode.set('drive')) { location.reload(); return new Promise(() => {}); }
      if (p) { meta = p; key = await held(); if (key) return await localOpen(); return phase('locked'); }
      state = clean(a); phase('open'); dash.refresh();
    } catch { volatile = true; phase('open'); dash.refresh(); }
  }
  async function setLocalPin(pw, remember) {
    strong(pw); const id = [...rnd(8)].map((x) => x.toString(16).padStart(2, '0')).join(''), dk = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']), m = await wrap(pw, dk, id, { local: 1 });
    const safe = await crypto.subtle.importKey('raw', await crypto.subtle.exportKey('raw', dk), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const s = await localGet(), old = [meta, key]; meta = m; key = safe;
    try { await kvPut({ state: await closeBox('state', s), pin: m }); } catch (e) { [meta, key] = old; throw e; }
    kept = remember; await hold(); clearInterval(beat); beat = setInterval(() => { if (!document.hidden && key) hold(); }, 60000);
  }
  async function clearLocalPin(now) {
    if (!meta || SYNC || DRIVE) return;
    await unwrap(now, meta); const { state: s } = await driveGet();
    await kvPut({ state: s, pin: null }); await idb('readwrite', (x) => x.delete('dkey')).catch(() => {});
    clearInterval(beat); key = null; meta = null; kept = false;
  }
  async function startDrive(f) {
    listener = f; phase('busy');
    try {
      const [p] = await kvGet(['pin']);
      if (p) { meta = p; key = await held(); if (key) return await driveOpen(); await GBDrive.ready(); return phase('locked'); }
      pend = await GBDrive.remotePin(); phase(pend ? 'locked' : 'new');
    } catch (e) { console.error(e); phase('error', e.code === 'need' ? '구글 드라이브 연결이 풀렸어요. 다시 연결해 주세요. 내역은 그대로 있어요.' : e.code === 'file' ? '드라이브의 가계부 파일을 읽지 못했어요. 드라이브의 버전 기록에서 되돌린 뒤 새로 고쳐 주세요.' : '구글 드라이브를 확인하지 못했어요. 인터넷을 확인하고 새로 고쳐 주세요.'); }
  }
  document.addEventListener('visibilitychange', () => { if ((DRIVE || (!SYNC && meta)) && document.hidden && key) hold(); });
  const file = { // 드라이브에 올리는 파일도 같은 열쇠로 잠근다
    seal: async (v) => { const r = await seal('file', v, 5e7); return { iv: b64(r.iv), data: b64(r.data) }; }, open: async (v) => { try { return await unseal('file', { iv: un64(v.iv), data: un64(v.data) }); } catch { throw fail('file'); } },
    pin: () => { const { local, ...p } = meta; return { ...p, t: p.t || Date.now(), salt: b64(p.salt), iv: b64(p.iv), key: b64(p.key) }; }, read: (p) => { const n = Number(p.iter); if (!/^[0-9a-f]{16}$/.test(p.id) || ![4, 6].includes(p.pin) || !(n >= 1e5 && n <= 5e6)) throw fail('file'); return { v: 1, id: p.id, pin: p.pin, iter: n, t: Number(p.t) || 0, salt: un64(p.salt), iv: un64(p.iv), key: un64(p.key) }; },
    id: () => meta.id, t: () => meta.t || 0, take: async (p) => { meta = p; await kvPut({ pin: p }); }, // 다른 기기에서 비밀번호를 바꿨다
    other: (p) => { pend = p; phase('locked', '다른 기기에서 비밀번호를 새로 정했어요. 그 비밀번호를 넣어 주세요. 이 기기의 내역은 그대로 있고, 열면 합쳐져요.'); },
  };
  const driveOff = async () => { const { state: s, d } = await driveGet(); await kvPut({ state: s, drive: d, pin: null }); await idb('readwrite', (x) => x.delete('dkey')).catch(() => {}); };

  /* ---------- 동기화: 로그인 → 비밀번호 → 열림 ---------- */
  let slow = 0; // '여는 중'에서 15초 넘게 멈추면 그대로 두지 않고 다시 할 수 있게 알린다
  const phase = (p, x) => { clearTimeout(slow); if (p === 'busy') slow = setTimeout(() => listener('error', `여는 데 너무 오래 걸려요. 인터넷을 확인하고 새로 고쳐 주세요. (${user ? (meta ? '내역' : '저장소') : '로그인'} 단계)`), 15000); listener(p, x); };
  const stop = () => { stops.forEach((f) => f()); stops = []; seen = {}; if (!sampleMode) state = blank(); key = null; };
  const bad = (e) => phase('error', e && e.code === 'permission-denied' ? '이 구글 계정으로는 쓸 수 없는 가계부예요. 다른 계정으로 로그인해 주세요.' : '저장소에 연결하지 못했어요. 인터넷을 확인하고 새로 고쳐 주세요.');
  const take = (n, v) => { const c = clean(v); state = n === 'raw' ? { ...state, raw: c.raw } : { ...c, raw: state.raw }; }; // raw: 거래, data: 나머지
  let queue = Promise.resolve();
  function open() {
    const got = new Set(), id = meta.id;
    ['raw', 'data'].forEach((n) => stops.push(Cl.watch(n, (d) => { queue = queue.then(async () => { try {
      if (!key || meta.id !== id) return; if (d && d.id !== id) return;
      if (!d && !(await moveOld(id))) return; // 예전 방식으로 저장된 가계부면 옮기고, 옮긴 것이 다시 들어온다
      if (!d || seen[n] !== d.rev) { try { if (d) take(n, await unseal(n, d)); else take(n, {}); seen[n] = d ? d.rev : ''; } catch { return phase('error', '저장된 내용을 풀지 못했어요. 새로 고쳐 주세요.'); } } else if (got.has(n)) return;
      got.add(n); if (got.size === 2) { phase('open'); dash.refresh(); }
    } catch (e) { console.error(e); phase('error', '예전 내역을 새 방식으로 옮기지 못했어요. 원래 내역은 그대로 있어요. 인터넷을 확인하고 새로 고쳐 주세요.'); } }); }, bad)));
  }
  // 예전 웹 가계부의 tx·user를 새 방식의 raw·data로 한 번만 옮긴다. 예전 것은 지우지 않는다. 옮길 것이 없으면 true
  let moving = null;
  const moveOld = (id) => (moving ||= Cl.transact(['raw', 'data', 'tx', 'user'], async (g) => {
    if (g.raw || g.data || !g.tx || g.tx.id !== id || (g.user && g.user.id !== id)) return { value: !g.raw && !g.data };
    const { tx } = await unseal('tx', g.tx), user1 = g.user ? await unseal('user', g.user) : {}, { state: s, lost } = GBCore.fromOld({ ...user1, tx }), { raw, ...rest } = clean(s);
    if (raw.length !== tx.length || lost.length) throw new Error('move');
    return { set: { raw: await seal('raw', { raw }), data: await seal('data', rest) }, value: false };
  }).catch((e) => { moving = null; throw e; }));
  async function onMeta(m) {
    if (!m) { if (key) { stop(); await keep(false); } meta = null; return phase('new'); }
    const fresh = !meta || meta.id !== m.id; meta = m; if (!fresh) return;
    if (key) stop();
    let k = null; try { k = await Promise.race([idb('readonly', (s) => s.get('key')), new Promise((ok) => setTimeout(ok, 4000))]); } catch {}
    if (k && k.uid === user.uid && k.id === m.id) { key = k.key; kept = true; phase('busy'); open(); } else phase('locked');
  }
  let offMeta = null;
  const watch0 = () => { offMeta?.(); offMeta = Cl.watch('meta', (m) => { onMeta(m).catch(bad); }, bad); };
  async function start(f) {
    listener = f; phase('busy'); try { if (!window.GBCloud) { await GBMode.libs(); window.GBCloud = GBCloudMake(); } } catch { return phase('error', '로그인에 필요한 파일을 받지 못했어요. 인터넷을 확인하고 새로 고쳐 주세요.'); }
    Cl = window.GBCloud; if (!Cl.ready) return phase('error', '아직 저장소가 연결되지 않았어요.');
    phase('busy'); let note = ''; Cl.back().then((saved) => {
      if (saved && matchMedia('(display-mode: standalone)').matches) { location.replace(location.pathname + location.search); return new Promise(() => {}); } // 설치한 앱은 구글 화면을 다녀오면 화면 높이가 어긋날 수 있어 깨끗하게 다시 연다
      if (saved === false) note = 'nosave';
    }).catch((e) => { note = e.message; }).then(() => Cl.onUser((u) => { offMeta?.(); offMeta = null; stop(); meta = null; user = u; if (!u) { if (!note && Cl.canResume?.()) return Cl.login(true); return phase('out', note && note !== 'nosave' ? note : ''); } Cl.remember?.(u.email); navigator.storage?.persist?.().catch(() => {}); if (note === 'nosave') setTimeout(() => dispatchEvent(new Event('gb-nosave')), 3000); note = ''; phase('busy'); watch0(); }));
  }
  const strong = (pw) => { if (!/^(\d{4}|\d{6})$/.test(pw)) throw fail('weak', '숫자 4자리나 6자리로 정해 주세요.'); };
  async function create(pw, remember, first = {}) {
    strong(pw); const id = [...rnd(8)].map((x) => x.toString(16).padStart(2, '0')).join(''), dk = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']), m = await wrap(pw, dk, id);
    const safe = await crypto.subtle.importKey('raw', await crypto.subtle.exportKey('raw', dk), 'AES-GCM', false, ['encrypt', 'decrypt']);
    if (DRIVE) { await rekey(m, safe); kept = remember; return driveOpen(); }
    meta = m; key = safe; let ok = false;
    try { const { raw: r0, ...rest } = clean(first), [a, b] = [await seal('raw', { raw: r0 }), await seal('data', rest)]; ok = await Cl.transact(['meta'], async (g) => (g.meta ? { value: false } : { set: { meta: m, raw: a, data: b, tx: null, user: null }, value: true })); } catch (e) { key = null; meta = null; throw e; }
    if (!ok) { key = null; meta = null; watch0(); throw fail('exists', '다른 기기에서 이미 비밀번호를 정했어요. 그 비밀번호를 넣어 주세요.'); }
    await keep(remember); open();
  }
  async function unlock(pw, remember) {
    if (DRIVE) { if (pend) { await rekey(pend, await unwrap(pw, pend)); pend = null; } else key = await unwrap(pw, meta); kept = remember; return driveOpen(); }
    if (!SYNC) { key = await unwrap(pw, meta); kept = remember; return localOpen(); }
    const k = await unwrap(pw, meta); key = k; await keep(remember); phase('busy'); open(); }
  async function changePw(now, next) { strong(next); const dk = await unwrap(now, meta, true), m = await wrap(next, dk, meta.id, !SYNC && !DRIVE ? { local: 1 } : {}); if (DRIVE) { await file.take(m); GBDrive.sync(); return; } if (!SYNC) { await kvPut({ pin: m }); meta = m; return; } await Cl.transact(['meta'], async (g) => { if (!g.meta || g.meta.id !== m.id) throw new Error('changed'); return { set: { meta: m } }; }); meta = m; }
  const lock = async () => { if (!SYNC) { const k = key; key = null; clearInterval(beat); if (k) await idb('readwrite', (s) => s.delete('dkey')).catch(() => {}); } else await keep(false); location.reload(); };
  const wipe = async () => { if (DRIVE) { await GBDrive.erase(); await kvPut({ state: null, drive: null, pin: null }); await idb('readwrite', (s) => s.delete('dkey')).catch(() => {}); key = null; meta = null; pend = null; state = blank(); return phase('new'); } if (!SYNC) { await kvPut({ state: null, pin: null }); await idb('readwrite', (s) => s.delete('dkey')).catch(() => {}); clearInterval(beat); key = null; meta = null; kept = false; state = blank(); phase('open'); dash.refresh(); return; } return Cl.transact(['meta'], async () => ({ set: { meta: null, raw: null, data: null, tx: null, user: null } })); };


  // 폰과 PC에서 함께 고쳐도 서로 덮어쓰지 않게 한 묶음으로 처리한다. 거래(raw)는 바뀌었을 때만 쓴다
  async function syncUpdate(fn) {
    if (!key) throw new Error('locked');
    const run = (withRaw) => Cl.transact(withRaw ? ['raw', 'data'] : ['data'], async (g) => {
      if (['raw', 'data'].some((n) => g[n] && g[n].id !== meta.id)) throw new Error('changed');
      const raw0 = withRaw ? clean(g.raw ? await unseal('raw', g.raw) : {}).raw : state.raw, data0 = g.data ? await unseal('data', g.data) : {};
      const before = { ...clean(data0), raw: raw0 }, got = fn(before); if (!withRaw && got.raw !== before.raw) return { value: null }; // 거래도 바꾸는 일이면 거래까지 읽고 다시 한다
      const { raw, ...rest } = clean(got), set = { data: await seal('data', rest) }; if (withRaw) set.raw = await seal('raw', { raw });
      return { set, value: { raw, rest, rev: Object.fromEntries(Object.entries(set).map(([n, v]) => [n, v.rev])) } };
    });
    const done = await run(false) || await run(true); state = { ...done.rest, raw: done.rev.raw ? done.raw : state.raw }; Object.assign(seen, done.rev);
  }
  async function update(fn) {
    if (sampleMode || (volatile && !SYNC)) state = fn(state);
    else if (SYNC) await syncUpdate(fn);
    else if (DRIVE) { if (!key) throw new Error('locked'); await driveTx((s) => ({ state: fn(s), quiet: 1 })); GBDrive.changed(); }
    else if (meta) { if (!key) throw new Error('locked'); await driveTx((s) => ({ state: fn(s), quiet: 1 })); }
    else state = await localTx(fn);
    dash.refresh();
  }
  // 저장 방식 바꾸기. 원래 있던 곳의 내역은 지우지 않는다
  const toSync = () => { ['gb-dt', 'gb-dfail', 'gb-dm', 'gb-dq'].forEach((k) => GBMode.put(k, '')); if (!GBMode.set('sync')) throw new Error('mode'); location.reload(); };
  async function toLocal() { const s = { ...state, filePw: '' }; if (key) await localTx(() => s); await kvPut({ drive: null, pin: null }); await keep(false); if (!GBMode.set('local')) throw new Error('mode'); location.reload(); }
  return {
    get: () => state, update, clean, blank, isSync: () => SYNC, toSync, toLocal, localGet, driveGet, driveTx, startDrive, startLocal, setLocalPin, clearLocalPin, driveOff, file, isDrive: () => DRIVE, hasPin: () => SYNC || DRIVE || !!meta, isFresh: () => DRIVE && (!meta || !!pend),
    isSample: () => sampleMode, isVolatile: () => volatile,
    start, create, unlock, changePw, lock, wipe, user: () => (DRIVE ? { email: GBMode.read('gb-dm') } : user), isKept: () => kept, isOpen: () => (!SYNC && !DRIVE && !meta) || !!key, pin: () => ((pend || meta || {}).pin) || 0, login: () => Cl.login(),
    logout: async () => { if (DRIVE) return GBDrive.off(true); await keep(false); await Cl.logout(); await Cl.clearLocal?.(); location.reload(); },
    async load() { try { const [a, b, p] = await kvGet(['state', 'drive', 'pin']); if (a && a.lock && b && !p?.local && GBMode.set('drive')) { location.reload(); return new Promise(() => {}); } state = await localGet(); } catch { volatile = true; } },
    startSample() {
      sampleMode = true; state = { ...blank(), raw: GBCore.sample(), name: '홍길동' };
      const y = GBCore.classify(state.raw, state).find((r) => r.name === '클라우드 저장공간 1년권'); // 연간 구독을 보여 주려고 '1년마다'로 골라 둔 상태로 시작한다
      if (y) state.edits = [{ id: y.ekey, cat: '주거·고정비', sub: '구독', name: y.name, routine: 2 }];
    },
    async endSample() { sampleMode = false; state = blank(); if (DRIVE || (!SYNC && meta)) { if (key) state = (await driveGet()).state; } else if (!SYNC) state = await localGet(); },
    // 화면 코드가 쓰는 저장 통로: edits/<id>, cash/<id>
    db: { doc: (path) => { const [c, id] = path.split('/'); return {
      set: async (v) => { // 화면 코드가 무엇을 넘기든 저장본·백업과 같은 모양으로 다듬어 넣는다
        const row = clean({ [c]: [{ ...(c === 'edits' ? { upto: window.gb.cover?.to } : {}), ...v, id }] })[c][0]; if (!row) throw new Error('저장할 수 없는 값');
        await update((s) => ({ ...s, [c]: [...s[c].filter((x) => x.id !== id), row] }));
        if (c === 'edits') window.gb.onEdit?.(id);
      },
      delete: () => update((s) => ({ ...s, [c]: s[c].filter((x) => x.id !== id) })) }; } },
  };
})();

window.dash = (() => {
  const P = { month: '', min: 0, cats: null, cmp: 1, csum: false, rfrom: null, rto: null, rv: 'month', span: 12, spread: false, all: false };
  const calcs = new Map(), draws = new Map(), subs = []; let cache = new Map(), rows = null, on = false;
  const base = { tx: () => rows || [], cash: () => GBStore.get().cash, edits: () => GBStore.get().edits };
  const data = (id) => {
    if (base[id]) return { status: on ? 'ok' : 'loading', data: base[id]() };
    if (!cache.has(id)) { const c = calcs.get(id); let r; try { r = { status: on ? 'ok' : 'loading', data: on ? c.fn(...c.inputs.map((i) => data(i).data)) : [] }; } catch (e) { console.error(id, e); r = { status: 'error', data: [] }; } cache.set(id, r); }
    return cache.get(id);
  };
  const run = (name) => document.querySelectorAll(`[data-draw="${name}"]`).forEach((el) => { try { draws.get(name)(el); } catch (e) { console.error(name, e); } });
  const paint = () => { cache = new Map(); subs.forEach((f) => { try { f(); } catch (e) { console.error(e); } }); for (const n of draws.keys()) run(n); };
  return {
    colors: ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)'],
    params: () => ({ ...P }), data,
    setParams(p) { Object.assign(P, p); if (on) paint(); },
    calc: (id, o) => calcs.set(id, o),
    onData: (f) => subs.push(f),
    draw(name, fn) { if (fn) draws.set(name, fn); else run(name); },
    paint: () => { if (on) paint(); },
    refresh() {
      const s = GBStore.get();
      rows = GBCore.classify(s.raw, s);
      window.gb.unsure = rows.filter((r) => r.unsure); window.gb.nameGuess = !s.name && s.raw.length && !s.okCards.includes('#이름') ? { name: GBCore.guessName(s.raw) } : null;
      const cards = GBCore.unlinkedCards(rows, s.okCards); window.gb.unlinked = cards.missing; window.gb.cardPairs = cards.pairs;
      const ds = s.raw.map((r) => r.date).sort(); window.gb.cover = { from: ds[0] || '', to: ds[ds.length - 1] || '' };
      const ms = [...new Set([...rows, ...s.cash].map((r) => r.date.slice(0, 7)))].sort();
      if (!ms.includes(P.month)) P.month = ms[ms.length - 1] || '';
      on = ms.length > 0; window.gb.onState?.(on);
      if (on) paint();
    },
  };
})();
