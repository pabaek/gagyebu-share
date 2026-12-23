// 내 구글 드라이브에 자동 저장. 파일은 숫자 비밀번호로 잠근다(store.js). 내역은 늘 이 기기에 먼저 저장하고, 드라이브의 파일 하나와 맞춘다.
// 권한은 drive.file 하나만 받는다: 이 앱이 만든 파일만 볼 수 있고, 다른 파일은 볼 수 없다. 출입증은 1시간짜리라 열 때 조용히 다시 받는다
window.GBDrive = (() => {
  const S = GBStore, M = GBMode, ON = M.isDrive, SCOPE = 'https://www.googleapis.com/auth/drive.file', API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3/files';
  const here = location.origin + location.pathname.replace(/index\.html$/, ''), rnd = (n = 16) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const fail = (code, m) => Object.assign(new Error(m || code), { code });

  /* ---------- 합치기 ---------- */
  const flat = (v) => (Array.isArray(v) ? `[${v.map(flat)}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${k}:${flat(v[k])}`)}}` : JSON.stringify(v)), eq = (a, b) => flat(a) === flat(b);
  const pack = (s) => { const { filePw, lastBackup, ...o } = S.clean(s); return o; }; // 파일 비밀번호와 이 기기의 백업 날짜는 올리지 않는다
  const byId = (v) => [...v].sort((a, b) => (a.id < b.id ? -1 : 1)), norm = (s) => flat({ ...s, raw: s.raw.map(flat).sort(), edits: byId(s.edits), cash: byId(s.cash), okCards: [...s.okCards].sort() });
  // 기준(b)에서 양쪽이 무엇을 바꿨는지 보고 합친다. 같은 것을 양쪽에서 고쳤으면 나중에 고친 쪽을 쓴다
  const list = (b, l, r, key) => {
    const m = (v) => new Map(v.map((x) => [key(x), x])), B = m(b), L = m(l), R = m(r), out = [];
    for (const k of new Set([...L.keys(), ...R.keys()])) { const x = B.get(k), y = L.get(k), z = R.get(k); const v = eq(y, x) ? z : eq(z, x) ? y : !y ? z : !z ? y : (z.ts || 0) > (y.ts || 0) ? z : y; if (v) out.push(v); }
    return out;
  };
  // 양쪽 모두 새 파일을 넣었으면, 나중에 넣은 쪽이 다루는 기간은 그쪽 내역을 쓴다 (같은 거래가 두 번 들어가지 않게)
  const rows = (b, l, r) => {
    const f = (s) => flat(s.raw.map(flat).sort()), [fb, fl, fr] = [b, l, r].map(f); if (fl === fr || fr === fb) return l.raw; if (fl === fb) return r.raw;
    if (!l.raw.length) return r.raw; if (!r.raw.length) return l.raw;
    const [neu, old] = l.updated >= r.updated ? [l.raw, r.raw] : [r.raw, l.raw], ds = neu.map((x) => x.date).sort(), lo = ds[0], hi = ds[ds.length - 1], pays = new Set(neu.map((x) => x.pay));
    return [...old.filter((x) => x.date < lo || x.date > hi || !pays.has(x.pay)), ...neu];
  };
  const merge = (b, l, r) => {
    const one = (k) => (eq(l[k], b[k]) ? r[k] : l[k]);
    return { raw: rows(b, l, r), edits: list(b.edits, l.edits, r.edits, (x) => x.id), cash: list(b.cash, l.cash, r.cash, (x) => x.id), okCards: list(b.okCards, l.okCards, r.okCards, (x) => x), sites: list(b.sites, l.sites, r.sites, (x) => x.word), name: one('name'), askMin: one('askMin'), rules: one('rules'), updated: l.updated > r.updated ? l.updated : r.updated };
  };
  const EMPTY = pack({});

  /* ---------- 구글 ---------- */
  const token = () => { try { const d = JSON.parse(M.read('gb-dt') || '{}'); return d.e > Date.now() ? d.t : ''; } catch { return ''; } };
  function connect(quiet) {
    const st = { s: rnd(), t: Date.now(), quiet: quiet ? 1 : 0, first: ON ? 0 : 1 }, mail = M.read('gb-dm'); M.put('gb-dl', JSON.stringify(st)); if (!M.read('gb-dl')) throw fail('nosave');
    location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: GBCONFIG.googleClientId, redirect_uri: here, response_type: 'token', scope: SCOPE, state: st.s, ...(quiet ? { prompt: 'none' } : mail ? {} : { prompt: 'select_account' }), ...(mail ? { login_hint: mail } : {}) })}`);
  }
  async function call(url, o = {}) {
    const t = token(); if (!t) throw fail('need'); let r;
    try { r = await fetch(url, { ...o, headers: { ...o.headers, Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(45000), cache: 'no-store' }); } catch { throw fail('net'); }
    if (r.ok) return r; if (r.status === 401) { M.put('gb-dt', ''); throw fail('need'); } if (r.status === 404) throw fail('gone');
    const why = await r.json().then((d) => d.error?.errors?.[0]?.reason || '').catch(() => ''); if (/storageQuota/.test(why)) throw fail('full'); throw fail(r.status === 429 || r.status >= 500 || /rateLimit/i.test(why) ? 'net' : 'other', `${r.status} ${why}`);
  }
  const json = async (...a) => (await call(...a)).json(), META = 'id,headRevisionId,trashed', JS = { 'Content-Type': 'application/json' };
  const find = async (v) => (await json(`${API}/files?${new URLSearchParams({ q: `appProperties has { key='gagyebu' and value='${v}' } and trashed=false`, orderBy: 'createdTime', fields: `files(${META})`, pageSize: '5' })}`)).files;
  const peek = async (id) => { try { const f = await json(`${API}/files/${id}?fields=${META}`); return f.trashed ? null : f; } catch (e) { if (e.code === 'gone') return null; throw e; } };
  async function send(id, body) {
    const b = `gb${rnd(8)}`, head = id ? {} : { name: '가계부 자동 저장.json', mimeType: 'application/json', description: '가계부 앱이 저장하는 파일이에요. 지우거나 고치지 마세요.', appProperties: { gagyebu: 'data' }, parents: [(await find('folder'))[0]?.id || (await json(`${API}/files?fields=id`, { method: 'POST', headers: JS, body: JSON.stringify({ name: '가계부', mimeType: 'application/vnd.google-apps.folder', appProperties: { gagyebu: 'folder' } }) })).id] };
    return json(`${UP}${id ? `/${id}` : ''}?uploadType=multipart&fields=${META}`, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body: `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(head)}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(body)}\r\n--${b}--` });
  }

  // 드라이브 파일 읽기. v1은 잠그지 않던 첫 버전
  const grab = async (id) => { let v; try { v = await json(`${API}/files/${id}?alt=media`); } catch (e) { if (e.code) throw e; throw fail('file'); } if (v?.app !== 'gagyebu-share' || !(v.v === 1 ? Array.isArray(v.raw) : v.v === 2 && v.pin && v.data)) throw fail('file'); if (v.v === 2) v.pin = S.file.read(v.pin); return v; };

  /* ---------- 맞추기 ---------- */
  let st = { p: ON ? 'wait' : 'off', at: 0 }, subs = [], timer = 0, running = null, again = false, tries = 0;
  const tell = (p, x = {}) => { st = { ...st, ...x, p }; subs.forEach((f) => f(st)); };
  const dirty = async () => { const { state, d } = await S.driveGet(); return norm(pack(state)) !== norm(d ? d.base : EMPTY); };
  async function round() {
    let { d } = await S.driveGet(), got = 0;
    if (!d) { const mail = (await json(`${API}/about?fields=user(emailAddress)`)).user.emailAddress; M.put('gb-dm', mail); d = { mail }; }
    else if (M.back?.ok && !M.back.quiet && !round.seen) { const mail = (await json(`${API}/about?fields=user(emailAddress)`)).user.emailAddress; if (mail !== d.mail) { if (!M.back.first) { M.put('gb-dt', ''); M.put('gb-dm', d.mail); throw fail('who', d.mail); } d = { mail }; } M.put('gb-dm', mail); round.seen = 1; }
    for (let i = 0; i < 6; i++) {
      let f = d.id ? await peek(d.id) : null; if (!f) { f = (await find('data'))[0] || null; if (d.id && (!f || f.id !== d.id)) d = { mail: d.mail }; }
      if (f && f.headRevisionId !== d.head) { // 다른 기기가 올린 것이 있다
        const v = await grab(f.id); if (v.v === 2 && v.pin.id !== S.file.id()) { S.file.other(v.pin); throw fail('pin'); }
        if (v.v === 2 && v.pin.t > S.file.t()) await S.file.take(v.pin);
        const R = pack(v.v === 2 ? await S.file.open(v) : v), revs = Array.isArray(v.revs) ? v.revs.slice(-40) : [], n = (await S.driveGet()).state.raw.length;
        // 내가 마지막으로 올린 것이 상대가 올리면서 덮였으면(거의 동시에 올린 경우) 그 앞의 것을 기준으로 다시 합친다
        const base = d.base && revs.includes(d.rev) ? d.base : d.prev && revs.includes(d.prev.rev) ? d.prev.base : EMPTY;
        d = { mail: d.mail, id: f.id, head: f.headRevisionId, rev: v.rev || '', revs, base: R, prev: null, pinT: v.v === 2 ? v.pin.t : 0 };
        await S.driveTx((s) => ({ state: { ...S.blank(), ...merge(base, pack(s), R), filePw: s.filePw, lastBackup: s.lastBackup }, d })); got = Math.max(got, R.raw.length - n);
      }
      const { state } = await S.driveGet(), mine = pack(state); if (f && d.pinT === S.file.t() && norm(mine) === norm(d.base)) return got;
      const now = f && await peek(f.id); if (f && (!now || now.headRevisionId !== d.head)) continue;
      const rev = rnd(6), revs = [...(d.revs || []), rev].slice(-40), up = await send(f && f.id, { app: 'gagyebu-share', v: 2, savedAt: new Date().toISOString(), pin: S.file.pin(), ...(await S.file.seal(mine)), rev, revs }), pinT = S.file.t();
      if (!f) { const first = (await find('data'))[0]; if (first && first.id !== up.id) { await json(`${API}/files/${up.id}?fields=id`, { method: 'PATCH', headers: JS, body: '{"trashed":true}' }); continue; } } // 두 기기가 함께 처음 만들었으면 먼저 만든 것을 같이 쓴다
      d = { mail: d.mail, id: up.id, head: up.headRevisionId, rev, revs, pinT, base: mine, prev: { rev: d.rev || '', base: d.base || EMPTY } }; await S.driveTx((s) => ({ d }));
    }
    return got;
  }
  const locked = (f) => (navigator.locks ? navigator.locks.request('gb-drive', f) : f());
  function sync() {
    clearTimeout(timer); if (!ON) return Promise.resolve(); if (running) { again = true; return running; }
    running = (async () => {
      tell('busy');
      try { const got = await locked(round); tries = 0; const { d } = await S.driveGet(); tell('ok', { at: Date.now(), mail: d.mail, got, dirty: false }); }
      catch (e) {
        if (e.code === 'pin') return; const p = { need: 'need', net: 'net', full: 'full', file: 'file', who: 'who' }[e.code] || 'error'; if (p === 'error') console.error(e);
        tell(p, { mail: e.code === 'who' ? e.message : st.mail, dirty: await dirty().catch(() => true) }); if (p === 'net' && tries++ < 6) timer = setTimeout(sync, Math.min(3e5, 8000 * 2 ** tries));
      } finally { running = null; if (again) { again = false; if (st.p === 'ok') timer = setTimeout(sync, 1000); } }
    })(); return running;
  }
  // 조용히 다시 잇기: 구글 화면을 잠깐 다녀온다. 한 번 실패하면 직접 누를 때까지 다시 하지 않는다. 인터넷이 정말 되는지 먼저 본다
  async function renew() {
    if (M.read('gb-dfail') || M.read('gb-dq') > Date.now() - 6e4) return false;
    try { await fetch('https://accounts.google.com/generate_204', { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(4000) }); } catch { return null; }
    if (document.querySelector('dialog[open]') || S.isSample() || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) return false;
    M.put('gb-dq', String(Date.now())); connect(true); return true;
  }
  async function wake() { if (token()) return sync(); const r = await renew(); if (r) return; const { d } = await S.driveGet(); tell(r === null ? 'net' : 'need', { mail: d?.mail, dirty: await dirty() }); }
  let seen = Date.now(), started = false;
  return {
    on: ON, connect, sync,
    // 잠금 화면을 띄우기 전에: 출입증이 끝났으면 구글을 먼저 다녀와서, 비밀번호를 두 번 묻지 않게 한다
    async ready() { if (!token() && await renew()) await new Promise(() => {}); },
    async remotePin() { if (!token()) { const r = await renew(); if (r) await new Promise(() => {}); throw fail(r === null ? 'net' : 'need'); } const mail = (await json(`${API}/about?fields=user(emailAddress)`)).user.emailAddress; M.put('gb-dm', mail); const f = (await find('data'))[0], v = f && await grab(f.id); return v && v.v === 2 ? v.pin : null; },
    // 비밀번호를 잊어 새로 시작할 때: 드라이브의 파일은 휴지통으로 옮긴다 (30일 안에는 드라이브에서 되살릴 수 있다)
    async erase() { for (const f of await find('data')) await json(`${API}/files/${f.id}?fields=id`, { method: 'PATCH', headers: JS, body: '{"trashed":true}' }); }, merge: (b, l, r) => merge(b ? pack(b) : EMPTY, pack(l), pack(r)), status: () => st, onStatus(f) { subs.push(f); f(st); },
    changed() { if (!ON) return; if (!token()) return void tell('need', { dirty: true }); st.dirty = true; clearTimeout(timer); timer = setTimeout(sync, 2500); },
    async start() {
      if (!ON) return; await wake(); if (started) return; started = true;
      addEventListener('online', wake);
      document.addEventListener('visibilitychange', () => { if (document.hidden) { seen = Date.now(); if (st.dirty && token()) sync(); } else if (Date.now() - seen > 6e4) wake(); });
    },
    // 끄기: 이 기기의 내역은 잠금을 풀어 두고, 드라이브의 파일은 그대로 둔다. fresh: 아직 비밀번호를 정하거나 넣기 전
    async off(fresh) { if (!fresh) await S.driveOff(); ['gb-dt', 'gb-dfail', 'gb-dm', 'gb-dq'].forEach((k) => M.put(k, '')); M.set('local'); location.reload(); },
  };
})();
