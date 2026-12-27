// 파일 넣기 · 백업 · 이름 · 지우기
(() => {
  const $ = (s) => document.querySelector(s), S = GBStore;
  const ymd = (d) => (d ? `${+d.slice(0, 4)}.${+d.slice(5, 7)}.${+d.slice(8, 10)}` : '');
  const say = (el, t, bad) => { el.textContent = t; el.hidden = !t; el.classList.toggle('gb-msg', !!bad); el.classList.toggle('gb-okmsg', !bad); };
  let toastT; const toast = (t) => { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 7000); };
  const importDlg = $('#dlg-import'), restoreDlg = $('#dlg-restore');

  // 저장 방식에 따라 보일 것
  const SYNC = S.isSync(), DRIVE = S.isDrive(), all = (s, f) => document.querySelectorAll(s).forEach(f), why = (e, t) => (e && e.code && !/^(permission|unavailable|failed|aborted|auth)/.test(e.code) ? e.message : t);
  const pinUI = () => {
    const has = S.hasPin(), loc = !SYNC && !DRIVE && has;
    all('[data-pin]', (el) => { el.hidden = !has; });
    all('[data-local-nopin]', (el) => { el.hidden = SYNC || DRIVE || has; });
    all('[data-local-pin]', (el) => { el.hidden = !loc; });
    if (loc) $('#local-pin-state').textContent = S.isKept() ? '이 기기에서는 비밀번호를 묻지 않아요. 폰을 잃어버릴 때가 걱정되면 오른쪽 위 자물쇠로 잠가 주세요.' : '5분 넘게 닫아 두면 비밀번호를 다시 물어요.';
    $('#pw-now').inputMode = S.pin() ? 'numeric' : 'text';
  };
  all('[data-local]', (el) => { el.hidden = SYNC || DRIVE; }); all('[data-drive]', (el) => { el.hidden = !DRIVE; }); all('[data-sync]', (el) => { el.hidden = !SYNC; }); pinUI();
  if (!SYNC) ['#new-keep', '#lock-keep'].forEach((s) => { $(s).checked = $(s).defaultChecked = false; }); // 폰을 주운 사람이 열지 못하게, 묻지 않기는 직접 고를 때만
  /* ---------- 잠금 화면 ---------- */
  let opened = false, carry = null;
  const show = (p, x) => {
    const open = p === 'open'; opened = open; $('#gate').hidden = open; if (!open) { $('.gb').hidden = true; $('#welcome').hidden = true; [importDlg, restoreDlg].forEach((d) => d.open && d.close()); }
    all('#sample-bar', (el) => { el.hidden = true; }); all('[data-gate]', (el) => { el.hidden = el.dataset.gate !== p; });
    if (p === 'new' && SYNC) S.localGet().then((s) => { const n = s.raw.length, box = $('#new-carry'); carry = n || s.cash.length ? s : null; box.hidden = !carry; box.querySelector('span').textContent = `이 기기에 있던 내역 ${n.toLocaleString('ko-KR')}건과 고친 내용을 함께 옮기기`; }).catch(() => {});
    if (p === 'error') $('#gate-error').textContent = x; if (p === 'locked' && x) say($('#lock-msg'), x); if (p === 'out') say($('#out-msg'), x || '', true);
    const u = S.user(); $('#gate-who').hidden = !u || !u.email || p === 'busy' || p === 'error' || (DRIVE && !S.isFresh()); if (u) { $('#gate-who span').textContent = u.email; all('.gate-mail', (i) => { i.value = u.email; }); all('.gate-mailtext', (i) => { i.textContent = u.email; }); }
    if (p === 'locked') { const n = S.pin(), i = $('#lock-pw'); i.inputMode = n ? 'numeric' : 'text'; i.maxLength = n || 200; i.placeholder = n ? `숫자 ${n}자리` : ''; setTimeout(() => i.focus(), 0); }
    pinUI(); if (p === 'new') setTimeout(() => $('#new-pw').focus(), 0);
    if (open) { $('#volatile').hidden = !S.isVolatile(); received(); }
  };
  const busy = async (form, msg, f) => { const b = form.querySelector('[type=submit]'); b.disabled = true; say(msg, '잠시만요…'); try { await f(); say(msg, ''); form.reset(); } catch (e) { console.error(e); say(msg, why(e, '저장하지 못했어요. 인터넷을 확인하고 다시 해 주세요.'), true); } finally { b.disabled = false; } };
  addEventListener('gb-nosave', () => toast('이 브라우저가 로그인을 저장하지 못했어요. 시크릿 모드라면 일반 창에서 열어 주세요.'));
  $('#gate-login').addEventListener('click', () => S.login()); $('#gate-retry').addEventListener('click', () => { if (DRIVE && /다시 연결/.test($('#gate-error').textContent)) join(); else location.reload(); });
  $('#new-form').addEventListener('submit', (e) => { e.preventDefault(); const pw = $('#new-pw').value; if (pw !== $('#new-pw2').value) return say($('#new-msg'), '두 비밀번호가 달라요.', true); busy(e.target, $('#new-msg'), async () => { await S.create(pw, $('#new-keep').checked, carry && $('#new-carry input').checked ? carry : {}); try { navigator.storage?.persist?.(); } catch {} }); });
  // 다섯 번 틀리면 1분 쉬게 해서, 기기를 주운 사람이 숫자를 하나씩 눌러 보기 어렵게 한다
  const miss = (v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem('gb-miss') || '{"n":0,"t":0}'); localStorage.setItem('gb-miss', JSON.stringify(v)); } catch {} return { n: 0, t: 0 }; };
  let opening = false; const tryOpen = async () => {
    if (opening) return; const m = miss(), left = m.n >= 5 && m.n % 5 === 0 ? Math.ceil((m.t + 60000 - Date.now()) / 1000) : 0; if (left > 0) { $('#lock-pw').value = ''; return say($('#lock-msg'), `여러 번 틀렸어요. ${left}초 뒤에 다시 해 주세요.`, true); }
    opening = true; const pw = $('#lock-pw').value, keep = $('#lock-keep').checked;
    await busy($('#lock-form'), $('#lock-msg'), async () => { try { await S.unlock(pw, keep); miss({ n: 0, t: 0 }); } catch (e) { if (e.code === 'password') miss({ n: m.n + 1, t: Date.now() }); throw e; } });
    opening = false; if (!$('#lock-msg').hidden) { $('#lock-pw').value = ''; $('#lock-pw').focus(); }
  };
  $('#lock-form').addEventListener('submit', (e) => { e.preventDefault(); tryOpen(); });
  $('#lock-pw').addEventListener('input', (e) => { const n = S.pin(); if (n && e.target.value.length === n) tryOpen(); }); // 자릿수를 다 누르면 바로 연다
  ['#new-pw', '#new-pw2', '#pw-next', '#pw-again', '#lpin-pw', '#lpin-pw2'].forEach((s) => $(s).addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, ''); }));
  $('#lost-word').addEventListener('input', (e) => { $('#lost-go').disabled = e.target.value.trim() !== '지우기'; });
  $('#lost-word').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  $('#lost-go').addEventListener('click', async () => { try { await S.wipe(); $('#lost-word').value = ''; } catch { say($('#lock-msg'), '지우지 못했어요. 인터넷을 확인해 주세요.', true); } });
  all('[data-act=lock]', (b) => b.addEventListener('click', () => S.lock())); all('[data-act=logout]', (b) => b.addEventListener('click', () => S.logout()));
  $('#local-pin-form').addEventListener('submit', (e) => {
    e.preventDefault(); const pw = $('#lpin-pw').value, msg = $('#lpin-msg');
    if (S.isSample()) return say(msg, '견본에는 잠금을 걸지 않아요. 내 내역을 넣은 뒤에 쓸 수 있어요.', true);
    if (S.isVolatile()) return say(msg, '이 브라우저에는 저장할 수 없어 잠금을 켤 수 없어요.', true);
    if (pw !== $('#lpin-pw2').value) return say(msg, '두 비밀번호가 달라요.', true);
    busy(e.target, msg, () => S.setLocalPin(pw, $('#lpin-keep').checked)).then(() => { if (msg.hidden) { pinUI(); toast('비밀번호 잠금을 켰어요.'); } });
  });
  $('#lpin-off').addEventListener('click', async () => {
    const now = $('#pw-now').value, msg = $('#pw-msg');
    if (!now) { $('#pw-now').focus(); return say(msg, '잠금을 끄려면 지금 비밀번호를 넣어 주세요.', true); }
    const b = $('#lpin-off'); b.disabled = true; say(msg, '잠시만요…');
    try { await S.clearLocalPin(now); $('#pw-form').reset(); say(msg, ''); pinUI(); toast('비밀번호 잠금을 껐어요.'); }
    catch (e) { console.error(e); say(msg, why(e, '잠금을 끄지 못했어요. 다시 시도해 주세요.'), true); }
    finally { b.disabled = false; }
  });
  $('#pw-form').addEventListener('submit', (e) => { e.preventDefault(); const next = $('#pw-next').value, msg = $('#pw-msg'); if (next !== $('#pw-again').value) return say(msg, '새 비밀번호 두 개가 달라요.', true); busy(e.target, msg, () => S.changePw($('#pw-now').value, next)).then(() => { if (msg.hidden) { pinUI(); say(msg, '비밀번호를 바꿨어요. 새 비밀번호를 안전한 곳에 적어 두세요.'); } }); });
  // 기억하지 않기로 한 기기는 5분 넘게 다른 화면에 있다가 돌아오면 다시 잠근다
  let away = 0; document.addEventListener('visibilitychange', () => { if (document.hidden) away = Date.now(); else if (opened && S.hasPin() && !S.isKept() && away && Date.now() - away > 3e5) location.reload(); });

  // 저장 방식 바꾸기
  all('[data-act=to-sync]', (b) => b.addEventListener('click', () => { try { S.toSync(); } catch { toast('이 브라우저에서는 바꿀 수 없어요. 시크릿 모드인지 확인해 주세요.'); } }));
  all('[data-act=to-local-gate]', (b) => b.addEventListener('click', () => { if (GBMode.set('local')) location.reload(); }));
  let armedLocal = 0; $('#to-local').addEventListener('click', async (e) => {
    const b = e.target, msg = $('#mode-msg'); if (!armedLocal) {
      const s = await S.localGet().catch(() => null); if (s && s.raw.length) say(msg, `이 기기에 따로 저장돼 있던 내역 ${s.raw.length.toLocaleString('ko-KR')}건은 지금 보이는 내역으로 바뀌어요.`, true); else say(msg, '지금 내역을 이 기기에 복사하고, 다른 기기와는 더 맞추지 않아요. 저장소에 있는 것은 그대로 남아요.');
      b.textContent = '한 번 더 누르면 바꿔요'; armedLocal = setTimeout(() => { armedLocal = 0; b.textContent = '이 기기에만 저장으로 바꾸기'; msg.hidden = true; }, 8000); return;
    }
    clearTimeout(armedLocal); try { await S.toLocal(); } catch { armedLocal = 0; b.textContent = '이 기기에만 저장으로 바꾸기'; say(msg, '바꾸지 못했어요. 다시 시도해 주세요.', true); }
  });

  /* ---------- [공유로 받기: 시험 기능] 다른 앱에서 '공유 → 가계부'로 온 파일 ---------- */
  let gift = null; const INBOX = 'gagyebu-share-inbox';
  const dropGift = async () => { gift = null; $('#imp-shared').hidden = true; $('#imp-filebox').hidden = false; try { await caches.delete(INBOX); } catch {} };
  async function received() {
    const came = new URLSearchParams(location.search).has('received'); if (came) history.replaceState(history.state, '', location.pathname);
    try { const c = await caches.open(INBOX), r = await c.match('./inbox'); if (!r) { if (came) toast('공유한 파일을 받지 못했어요. 내역 넣기에서 파일을 골라 주세요.'); return; }
      if (Date.now() - Number(r.headers.get('x-at')) > 864e5) return dropGift(); gift = new File([await r.blob()], decodeURIComponent(r.headers.get('x-name') || '내역 파일')); } catch { return; }
    const b = document.createElement('b'), t = document.createElement('span'); t.className = 'gb-testtag'; t.textContent = '시험 기능'; b.textContent = `공유로 받은 파일: ${gift.name}`; $('#imp-shared').replaceChildren(b, ' ', t); $('#imp-shared').hidden = false; $('#imp-filebox').hidden = true;
    if (!$('.gb').hidden) openImport();
  }
  $('#share-state').textContent = matchMedia('(display-mode: standalone)').matches && /Android/.test(navigator.userAgent) ? '지금 설치한 앱으로 열려 있어서 쓸 수 있어요.' : '';
  gb.onState = (has) => {
    if (!opened) return;
    $('#welcome').hidden = has; $('.gb').hidden = !has; $('#sample-bar').hidden = !S.isSample();
    const f = $('#import-form'), home = has ? $('#dlg-import-slot') : $('#welcome-slot');
    if (f.parentNode !== home) home.appendChild(f);
    $('#import-close').hidden = !has;
  };

  // 내역이 줄어들 때 묻기
  const ask = (loss) => new Promise((done) => {
    const box = $('#imp-ask'); box.hidden = false; $('#imp-go').hidden = true;
    $('#imp-ask-text').textContent = `이 파일을 넣으면 같은 기간 내역이 ${loss.before.toLocaleString('ko-KR')}건에서 ${loss.after.toLocaleString('ko-KR')}건으로 바뀌어요.` + (loss.gone.length ? ' 새 파일에 없는 결제수단이 있어요. 뱅크샐러드에서 연결이 끊겼을 수 있어요.' : ' 이전보다 많이 줄어드니 맞는 파일인지 확인해 주세요.');
    $('#imp-ask-list').replaceChildren(...loss.gone.map((g) => { const li = document.createElement('li'); li.textContent = `${g.pay} ${g.count}건`; return li; }));
    box.querySelector('[data-ans=keep]').hidden = !loss.gone.length;
    const end = (v) => { box.hidden = true; $('#imp-go').hidden = false; box.onclick = null; importDlg.removeEventListener('close', off); done(v); }, off = () => end('cancel');
    box.onclick = (e) => { const v = e.target.dataset.ans; if (v) end(v); }; importDlg.addEventListener('close', off); box.focus();
  });

  // 처음 넣을 때 이름이 비어 있으면 한 번 권한다. 이름을 돌려주고, 직접 넣겠다고 하면 null
  const askName = (guess) => new Promise((done) => {
    const box = $('#name-ask'); box.hidden = false; $('#imp-go').hidden = true; $('#name-ask-h').textContent = guess ? `본인 이름이 ${guess}인가요?` : '본인 이름을 넣고 시작할까요?';
    const yes = box.querySelector('[data-nm=yes]'); yes.hidden = !guess; yes.textContent = guess ? '네, 맞아요' : ''; box.querySelector('[data-nm=type]').className = guess ? 'gb-btn gb-btn2' : 'gb-btn';
    const end = (v) => { box.hidden = true; $('#imp-go').hidden = false; box.onclick = null; importDlg.removeEventListener('close', off); done(v); }, off = () => end(null);
    box.onclick = (e) => { const v = e.target.dataset.nm; if (v) end(v === 'yes' ? guess : v === 'skip' ? '' : null); }; importDlg.addEventListener('close', off); box.focus(); box.scrollIntoView({ block: 'nearest' });
  });

  // 내역 파일
  $('#import-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target, file = gift || $('#imp-file').files[0], msg = $('#imp-msg'), btn = $('#imp-go');
    if (!file) return say(msg, '파일을 먼저 골라 주세요.', true);
    btn.disabled = true; say(msg, '파일을 읽고 있어요…');
    try {
      const pw = $('#imp-pw').value, rows = await GBCore.readFile(await file.arrayBuffer(), pw);
      if (!rows.length) throw new Error('파일에 거래 내역이 없어요.');
      let name = $('#imp-name').value.trim();
      if (S.isSample()) await S.endSample();
      if (!name && !S.get().name && !S.get().raw.length) { say(msg, ''); name = await askName(GBCore.guessName(rows)); if (name === null) { $('#imp-name').focus(); return; } }
      const had = S.get().raw.length, gap = GBCore.gapBefore(S.get().raw, rows), loss = GBCore.mergeLoss(S.get().raw, rows); let keep = [];
      const last = (v) => v.reduce((m, r) => (r.date > m ? r.date : m), ''), end0 = last(rows), end1 = last(S.get().raw);
      if (had && end0 < end1 && S.get().raw.some((r) => r.fix)) throw new Error(`이 파일은 ${ymd(end0)}까지라 지금 내역(${ymd(end1)}까지)보다 오래됐어요. 새로 내보낸 파일인지 확인해 주세요.`);
      if (loss) { say(msg, ''); const a = await ask(loss); if (a === 'cancel') return say(msg, '넣지 않았어요. 기존 내역은 그대로예요.'); if (a === 'keep') keep = loss.gone.map((g) => g.pay); }
      await S.update((s) => ({ ...s, raw: GBCore.mergeRaw(s.raw, rows, keep, s.rules), name: name || s.name, filePw: SYNC && $('#imp-keep').checked ? pw : '', updated: new Date().toISOString() }));
      try { navigator.storage?.persist?.(); } catch {}
      const ds = rows.map((r) => r.date).sort();
      dash.setParams({ rv: 'month' }); form.reset(); say(msg, ''); await dropGift(); if (importDlg.open) importDlg.close();
      toast(`${rows.length.toLocaleString('ko-KR')}건을 넣었어요 (${ymd(ds[0])} ~ ${ymd(ds[ds.length - 1])}).${keep.length ? ' 새 파일에 없는 결제수단의 이전 내역은 남겼어요.' : gap ? ` 이전 내역(${ymd(gap)}까지)과 새 파일 사이 기간은 비어 있어요.` : had ? ' 겹치는 기간은 새 파일 내용으로 바꿨어요.' : ''}`);
      scrollTo(0, 0);
    } catch (x) {
      say(msg, x.message || '파일을 읽지 못했어요.', true);
      if (x.code === 'password' || x.code === 'need-password') { $('#imp-pw').focus(); $('#imp-pw').select(); }
    } finally { btn.disabled = false; }
  });
  const openImport = () => { $('#imp-name').value = S.isSample() ? '' : S.get().name; const p = S.get().filePw || ''; $('#imp-pw').value = p; $('#imp-keep').checked = !!p; say($('#imp-msg'), ''); if (!importDlg.open) importDlg.showModal(); };
  document.querySelectorAll('[data-act=import]').forEach((b) => b.addEventListener('click', openImport));
  importDlg.addEventListener('close', () => { if (gift) dropGift(); });
  document.querySelectorAll('[data-act=sample]').forEach((b) => b.addEventListener('click', () => { S.startSample(); dash.refresh(); scrollTo(0, 0); }));
  document.querySelectorAll('[data-act=sample-end]').forEach((b) => b.addEventListener('click', async () => { await S.endSample(); dash.refresh(); scrollTo(0, 0); }));
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

  // 백업 (비밀번호를 넣으면 AES-256으로 잠금)
  const b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
  const un64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const keyOf = async (pw, salt, n = 310000) => crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: n }, await crypto.subtle.importKey('raw', new TextEncoder().encode(pw.normalize('NFC')), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  $('#backup-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const msg = $('#backup-msg');
    if (S.isSample()) return say(msg, '견본은 백업하지 않아요. 내 내역을 넣은 뒤에 쓸 수 있어요.', true);
    try {
      const { raw, edits, cash, okCards, name, askMin, sites, rules, updated } = S.get(), pw = $('#backup-pw').value; $('#backup-pw').value = '';
      let body = { app: 'gagyebu-share', v: 1, savedAt: new Date().toISOString(), raw, edits, cash, okCards, name, askMin, sites, ...(rules.list.length ? { rules } : {}), updated };
      if (pw) { const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)); body = { app: 'gagyebu-share', v: 1, locked: true, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyOf(pw, salt), new TextEncoder().encode(JSON.stringify(body))))) }; }
      const file = new File([JSON.stringify(body)], `가계부 백업 ${gb.today()}.json`, { type: 'application/json' });
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
      await S.update((s) => ({ ...s, lastBackup: new Date().toISOString() }));
      say(msg, pw ? '비밀번호로 잠근 백업을 만들었어요. 비밀번호를 잊으면 열 수 없어요.' : '백업을 만들었어요. 거래 내역이 그대로 들어 있으니 다른 사람에게 보내지 마세요.');
    } catch (x) { if (x.name !== 'AbortError') say(msg, '백업을 만들지 못했어요. 비밀번호를 다시 넣고 시도해 주세요.', true); }
  });
  document.querySelectorAll('[data-act=restore]').forEach((b) => b.addEventListener('click', () => { say($('#rst-msg'), ''); $('#rst-warn').hidden = S.isSample() || !S.get().raw.length; restoreDlg.showModal(); }));
  $('#restore-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const msg = $('#rst-msg'), file = $('#rst-file').files[0];
    if (!file) return say(msg, '백업 파일을 골라 주세요.', true);
    try {
      let d; try { d = JSON.parse(await file.text()); } catch { throw new Error('이 가계부에서 만든 백업 파일이 아니에요.'); }
      if (!['gagyebu-share', 'gagyebu'].includes(d?.app)) throw new Error('이 가계부에서 만든 백업 파일이 아니에요.');
      if (d.locked) {
        if (!$('#rst-pw').value) throw new Error('비밀번호로 잠근 백업이에요. 비밀번호를 넣어 주세요.');
        try { d = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(d.iv) }, await keyOf($('#rst-pw').value, un64(d.salt), d.app === 'gagyebu' ? Number(d.iter) || 600000 : 310000), un64(d.data)))); } catch { throw new Error('비밀번호가 맞지 않아요.'); }
      }
      if (d.app === 'gagyebu') d = { ...GBCore.fromOld(d).state, savedAt: d.savedAt }; // 예전 웹 가계부의 백업
      const next = S.clean(d); if (!next.raw.length && !next.cash.length) throw new Error('백업에 내역이 없어요.');
      if (S.isSample()) await S.endSample();
      next.lastBackup = String(d.savedAt || ''); await S.update(() => next);
      e.target.reset(); restoreDlg.close(); toast(`백업을 불러왔어요 (${next.raw.length.toLocaleString('ko-KR')}건).`);
    } catch (x) { say(msg, x.message, true); }
  });

  // 한 사람에게 보낸 돈의 항목을 정하면, 같은 사람의 나머지 송금에도 적용할지 묻는다
  const personDlg = $('#dlg-person'); let person = null;
  gb.onEdit = (id) => {
    const t = dash.data('tx').data, r = t.find((x) => x.ekey === id); if (!r || !r.who || r.edited !== 'one' || r.cat === '확인 필요') return;
    const same = (x) => (r.kind === '이체' ? x.kind === '이체' : x.kind === r.kind && x.cat === r.cat), rest = t.filter((x) => x !== r && x.kind0 === r.kind0 && x.who === r.who && x.edited !== 'one' && !same(x)); if (!rest.length) return;
    person = r; const inn = r.kind0 === '수입', cat = r.kind === '이체' ? '내부 이체' : gb.tax(S.get().edits).name(r.kind, r.cat);
    $('#dlg-person-h').textContent = `${r.who}님${inn ? '이 보낸' : '에게 보낸'} 돈이 ${rest.length}건 더 있어요`;
    $('#person-text').textContent = `모두 ${gb.won(rest.reduce((s, x) => s + Math.abs(x.amt), 0))}원이에요. 이것도 '${cat}'로 바꿀까요?`;
    personDlg.showModal();
  };
  $('#person-all').addEventListener('click', async () => { const r = person; if (!r) return; try { await S.db.doc(`edits/${r.pkey}`).set({ name: r.who, cat: r.kind === '이체' ? '내부 이체' : r.cat, sub: '', ts: Date.now() }); personDlg.close(); toast(`${r.who}님 내역을 모두 바꿨어요.`); } catch { toast('저장하지 못했어요. 다시 시도해 주세요.'); } });

  // 이름
  $('#name-form').addEventListener('submit', async (e) => { e.preventDefault(); try { await S.update((s) => ({ ...s, name: $('#own-name').value.trim() })); say($('#name-msg'), '바꿨어요. 이 이름으로 보낸 이체를 합계에서 뺐어요.'); } catch { say($('#name-msg'), '저장하지 못했어요.', true); } });

  // 확인할 금액
  $('#ask-min').addEventListener('change', async (e) => { try { await S.update((s) => ({ ...s, askMin: Number(e.target.value) })); say($('#ask-msg'), `바꿨어요. 확인할 내역은 전체 ${dash.data('reviewall').data.length}건이에요.`); } catch { say($('#ask-msg'), '저장하지 못했어요.', true); } });
  dash.onData(() => { $('#ask-min').value = String(S.get().askMin); });

  // AI로 상품명 붙이기
  const lb = { kind: $('#lb-kind'), prompt: $('#lb-prompt'), answer: $('#lb-answer'), pre: $('#lb-pre'), msg: $('#lb-msg'), apply: $('#lb-apply'), undo: $('#lb-undo') };
  let lbHits = [], lbBefore = null;
  const txs = () => dash.data('tx').data || [];
  const lbSites = () => [...Object.entries(GBCore.SHOPS).map(([k, v]) => ({ key: k, site: v })), ...S.get().sites.map((v) => ({ key: `my:${v.word}`, site: GBCore.siteOf(v), mine: true }))].map((o) => ({ ...o, n: GBCore.labelTargets(txs(), o.site).length }));
  const lbSite = () => lbSites().find((o) => o.key === lb.kind.value);
  const lbList = () => { const o = lbSite(); return o ? GBCore.labelTargets(txs(), o.site) : []; };
  const lbCats = () => gb.tax(S.get().edits).list('지출'); // 이름을 바꾸거나 새로 만든 항목도 쓴다
  const catName = (id) => gb.tax(S.get().edits).name('지출', id);
  const lbRead = () => {
    const { hits, miss } = GBCore.readLabels(lb.answer.value, lbList(), lbCats().map((c) => c.name));
    hits.forEach((h) => { const c = h.cat && lbCats().find((x) => x.name === h.cat); h.cat = c ? c.id : h.row.cat; }); lbHits = hits; lb.apply.disabled = !hits.length;
    lb.apply.textContent = hits.length ? `${hits.length}건에 상품명 붙이기` : '상품명 붙이기';
    lb.pre.hidden = !hits.length; lb.pre.replaceChildren(...hits.slice(0, 5).map((h) => { const li = document.createElement('li'); li.textContent = `${ymd(h.row.date)} · ${gb.won(h.row.amt)}원 → ${h.sub} (${catName(h.cat)})`; return li; }), ...(hits.length > 5 ? [Object.assign(document.createElement('li'), { textContent: `외 ${hits.length - 5}건` })] : []));
    say(lb.msg, !lb.answer.value.trim() ? '' : !hits.length ? '날짜와 금액이 맞는 결제를 찾지 못했어요. AI에게 형식을 지켜 다시 답해 달라고 해 주세요.' : miss.length ? `${miss.length}줄은 맞는 결제가 없어 건너뛰어요.` : '', !hits.length);
  };
  let lbPick = '', lbAdding = false; // lbAdding: '다른 곳 더하기'를 직접 골랐을 때만 참
  const lbShow = () => {
    // 내 내역에 있는 곳만 고를 수 있게 하고, 없는 곳은 직접 더한다
    const list = lbSites().filter((o) => o.n || o.mine || o.key === lbPick); if (!lbAdding && !list.some((o) => o.key === lbPick)) lbPick = list.length ? list[0].key : '+';
    lb.kind.replaceChildren(...list.map((o) => new Option(`${o.site.title} (${o.n}건)`, o.key)), new Option('다른 곳 더하기…', '+')); lb.kind.value = lbPick;
    const add = lbPick === '+', o = lbSite(), v = add ? [] : lbList();
    $('#lb-add').hidden = !add; $('#lb-steps').hidden = add; $('#lb-del').hidden = !(o && o.mine);
    $('#lb-names').replaceChildren(...GBCore.hardNames(txs(), S.get().sites).map((h) => { const p = new Option(`${h.n}건 · ${gb.won(h.amt)}원`, h.name); return p; }));
    lb.prompt.value = v.length ? GBCore.labelPrompt(v, o.site, lbCats().map((c) => c.name)) : add ? '' : '이름을 붙일 결제가 없어요.'; $('#lb-copy').disabled = !v.length;
  };
  const lbFind = () => { const word = $('#lb-word').value.trim(), v = word.length >= 2 ? GBCore.labelTargets(txs(), GBCore.siteOf({ word })) : []; $('#lb-found').textContent = word.length < 2 ? '' : v.length ? `${v.length}건을 찾았어요.` : '이 이름으로 찍힌 결제가 없어요.'; return v.length; };
  $('#lb-word').addEventListener('input', lbFind);
  $('#lb-add').addEventListener('submit', async (e) => {
    e.preventDefault(); if (!lbFind()) return; const word = $('#lb-word').value.trim(), site = { word, where: $('#lb-where').value.trim(), abroad: $('#lb-abroad').checked ? 1 : 0 };
    lbPick = `my:${word}`; lbAdding = false; try { await S.update((s) => ({ ...s, sites: [...s.sites.filter((v) => v.word !== word), site] })); e.target.reset(); $('#lb-found').textContent = ''; } catch { lbPick = '+'; lbAdding = true; $('#lb-found').textContent = '저장하지 못했어요.'; }
  });
  $('#lb-del').addEventListener('click', async () => { const o = lbSite(); if (!o || !o.mine) return; try { await S.update((s) => ({ ...s, sites: s.sites.filter((v) => `my:${v.word}` !== o.key) })); } catch { say(lb.msg, '저장하지 못했어요.', true); } });
  dash.onData(lbShow); lb.kind.addEventListener('change', () => { lbPick = lb.kind.value; lbAdding = lbPick === '+'; lbShow(); lbRead(); }); lb.answer.addEventListener('input', lbRead);
  $('#lb-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(lb.prompt.value); say(lb.msg, '복사했어요. AI에게 붙여 넣어 주세요.'); } catch { lb.prompt.focus(); lb.prompt.select(); say(lb.msg, '자동으로 복사하지 못했어요. 글을 선택해 두었으니 직접 복사해 주세요.', true); } });
  lb.apply.addEventListener('click', async () => {
    const hits = lbHits; if (!hits.length) return; const ids = new Set(hits.map((h) => h.row.ekey)); let before;
    try {
      await S.update((s) => { before = s.edits.filter((e) => ids.has(e.id)); return { ...s, edits: [...s.edits.filter((e) => !ids.has(e.id)), ...new Map(hits.map((h) => [h.row.ekey, { id: h.row.ekey, cat: h.cat, sub: h.sub, name: h.row.name, ts: Date.now() }])).values()] }; });
      lbBefore = { ids, before }; lb.answer.value = ''; lbRead(); lb.undo.hidden = false; say(lb.msg, `${hits.length}건에 상품명을 붙였어요.`);
    } catch { say(lb.msg, '저장하지 못했어요. 다시 시도해 주세요.', true); }
  });
  lb.undo.addEventListener('click', async () => { const u = lbBefore; if (!u) return; try { await S.update((s) => ({ ...s, edits: [...s.edits.filter((e) => !u.ids.has(e.id)), ...u.before] })); lbBefore = null; lb.undo.hidden = true; say(lb.msg, '되돌렸어요.'); } catch { say(lb.msg, '되돌리지 못했어요.', true); } });

  // 모두 지우기 (두 번 눌러야 지움)
  const wipe = $('#wipe'); let armed;
  wipe.addEventListener('click', async () => {
    if (S.isSample()) return say($('#wipe-msg'), '견본에는 지울 내용이 없어요.', true);
    if (!armed) { wipe.textContent = '한 번 더 누르면 모두 지워져요'; armed = setTimeout(() => { armed = null; wipe.textContent = '모두 지우기'; }, 5000); return; }
    clearTimeout(armed); armed = null; wipe.textContent = '모두 지우기';
    try { await S.update(() => S.blank()); toast('모두 지웠어요.'); scrollTo(0, 0); } catch { say($('#wipe-msg'), '지우지 못했어요.', true); }
  });

  dash.onData(() => {
    const s = S.get(), c = gb.cover;
    $('#data-state').textContent = `${s.raw.length.toLocaleString('ko-KR')}건 · ${ymd(c.from)} ~ ${ymd(c.to)}`;
    const days = s.lastBackup ? Math.floor((Date.now() - Date.parse(s.lastBackup)) / 864e5) : null;
    $('#backup-state').textContent = S.isSample() ? '' : days == null ? '아직 백업이 없어요.' : days < 1 ? '마지막 백업: 오늘' : `마지막 백업: ${days}일 전`;
    all('[data-rules]', (el) => { el.hidden = !s.rules.list.length; }); if (SYNC && S.user()) $('#dev-state').textContent = `${S.user().email} · ${S.isKept() ? '이 기기에서는 비밀번호를 묻지 않아요. 다른 사람과 같이 쓰는 기기라면 잠가 주세요.' : '새로 열 때마다 비밀번호를 물어요.'}`;
    const n = $('#own-name'); if (document.activeElement !== n) n.value = s.name; $('#imp-namebox').classList.toggle('done', !!s.name && !S.isSample());
    document.querySelectorAll('.gb-rfrom, .gb-rto').forEach((i) => { i.min = c.from.slice(0, 7); i.max = c.to.slice(0, 7); });
  });

  const mk = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
  const act = (t, cls, f) => { const x = mk('button', cls, t); x.type = 'button'; x.addEventListener('click', async () => { try { await f(); } catch { toast('저장하지 못했어요. 다시 시도해 주세요.'); } }); return x; };
  // 본인 이름이 비어 있을 때
  const nameNotice = () => {
    const g = gb.nameGuess; if (!g) return [];
    const no = () => S.update((s) => ({ ...s, okCards: [...new Set([...s.okCards, '#이름'])] }));
    const p = mk('p', '', mk('b', '', g.name ? `혹시 본인 이름이 ${g.name}인가요?` : '본인 이름이 비어 있어요.'), ' 이름을 모르면 내 계좌끼리 옮긴 돈이 지출로 잡혀 합계가 크게 늘어날 수 있어요.');
    const d = mk('div', 'gb-notice', p, mk('div', 'gb-acts', g.name ? act('맞아요', 'gb-btn', async () => { await S.update((s) => ({ ...s, name: g.name })); toast('본인 이름을 넣었어요. 관리 탭에서 바꿀 수 있어요.'); }) : act('이름 넣기', 'gb-btn', async () => { gb.setTab('manage'); $('#own-name').scrollIntoView({ block: 'center' }); $('#own-name').focus(); }), act(g.name ? '아니에요' : '넣지 않을게요', 'gb-btn gb-btn2', no)));
    d.id = 'n-name'; return [d];
  };
  // 쓴 내역이 없는 카드 안내
  dash.onData(() => {
    $('#notices').replaceChildren(...nameNotice(), ...(gb.unlinked || []).map((c) => {
      const d = document.createElement('div'); d.className = 'gb-notice';
      const p = document.createElement('p'), b = document.createElement('b'); b.textContent = `${c.name}: 대금은 나갔는데 이 카드로 쓴 내역을 못 찾았어요.`;
      p.append(b, ` ${c.n}번, 모두 ${gb.won(c.amt)}원이에요. 뱅크샐러드에 ${c.card} 카드가 연결돼 있지 않으면 이만큼이 지출에서 빠져요. 이미 연결한 카드의 대금을 지출로 넣으면 두 번 계산되니 먼저 확인해 주세요.` + (c.other.length ? ` 짝을 못 찾은 카드: ${c.other.slice(0, 3).join(', ')}` : ''));
      const acts = document.createElement('div'); acts.className = 'gb-acts';
      const btn = (t, cls, f) => { const x = document.createElement('button'); x.type = 'button'; x.className = cls; x.textContent = t; x.addEventListener('click', async () => { try { await f(); } catch { toast('저장하지 못했어요. 다시 시도해 주세요.'); } }); return x; };
      acts.append(btn('연결 안 한 카드예요, 지출로 넣기', 'gb-btn gb-btn2', async () => { await S.db.doc(`edits/${c.nkey}`).set({ name: c.name, cat: '확인 필요', sub: '카드대금 (사용처 미확인)', routine: 0, ts: Date.now() }); toast(`${c.name}을 지출의 '확인 필요'에 넣었어요. 나중에 카드를 연결하면 ✎에서 '내부 이체'로 되돌려 주세요.`); }),
        btn('연결돼 있어요', 'gb-btn gb-btn2 gb-linked', () => S.update((s) => ({ ...s, okCards: [...new Set([...s.okCards, c.name])] }))));
      d.append(p, acts); return d;
    }));
  });

  dash.onData(() => { const p = $('#card-pairs'), v = gb.cardPairs || []; p.hidden = !v.length; p.textContent = v.length ? `카드대금 짝짓기(금액으로 추정): ${v.map((x) => `${x.name} ↔ ${x.pay}`).join(', ')}. 짝이 틀렸고 연결하지 않은 카드라면 ✎에서 '확인 필요'와 '전부 적용'으로 지출에 넣어 주세요.` : ''; });

  let w = 0; new ResizeObserver(() => { const n = document.documentElement.clientWidth; if (n === w) return; w = n; if (!document.querySelector('.gb-editor')) dash.paint(); }).observe(document.documentElement);
  const picks = document.querySelectorAll('[data-theme-set]'), mark = () => picks.forEach((b) => { const on = b.dataset.themeSet === GBTheme.get(); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('gb-btn2', !on); });
  picks.forEach((b) => b.addEventListener('click', () => { GBTheme.set(b.dataset.themeSet); mark(); })); mark();

  /* ---------- 내 구글 드라이브 ---------- */
  const D = GBDrive, inApp = /KAKAOTALK|NAVER\(|Instagram|FBA[NV]|Twitter|Line\//i.test(navigator.userAgent), join = () => {
    if (inApp) return toast('다른 앱 안에서는 구글에 로그인할 수 없어요. 크롬이나 사파리에서 열어 주세요.'); if (S.isVolatile()) return toast('이 브라우저에는 저장할 수 없어요. 시크릿 모드라면 일반 창에서 열어 주세요.');
    try { D.connect(); } catch { toast('이 브라우저에서는 연결할 수 없어요. 시크릿 모드인지 확인해 주세요.'); }
  };
  all('[data-act=to-drive]', (b) => b.addEventListener('click', join));
  let hello = !!GBMode.back?.ok && GBMode.back.first;
  D.onStatus((st) => {
    if (!D.on) return; const bar = $('#drive-bar'), at = st.at ? new Date(st.at).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }) : '', left = st.dirty ? '아직 드라이브에 안 올라간 내용이 있어요. ' : '';
    const T = { wait: '드라이브를 확인하고 있어요…', busy: '드라이브와 맞추고 있어요…', ok: `드라이브에 저장돼 있어요. (${at} 확인)`, net: `${left}인터넷에 연결되면 자동으로 맞춰요.`, need: `${left}드라이브 연결이 풀렸어요. 내역은 이 기기에 그대로 있어요.`, full: `${left}구글 드라이브에 남은 공간이 없어요. 공간을 비운 뒤 다시 맞춰 주세요.`, file: `${left}드라이브의 가계부 파일을 읽지 못했어요. 파일을 고쳤다면 드라이브의 버전 기록에서 되돌려 주세요.`, who: `처음 연결한 계정(${st.mail})과 다른 계정이에요. 같은 계정으로 다시 연결하거나, 연결을 끄고 새로 연결해 주세요.`, error: `${left}드라이브와 맞추지 못했어요. 잠시 뒤 다시 해 주세요.` };
    $('#drive-state').textContent = T[st.p] || ''; $('#drive-who').textContent = st.mail && st.p !== 'who' ? st.mail : '';
    const redo = ['need', 'who'].includes(st.p), show1 = redo || ['full', 'file', 'error'].includes(st.p) || (st.p === 'busy' && !S.isSample() && !S.get().raw.length); bar.hidden = !show1;
    bar.querySelector('span').textContent = st.p === 'busy' ? '드라이브에서 내역을 가져오고 있어요…' : T[st.p]; const b = bar.querySelector('button'); b.hidden = st.p === 'busy'; b.textContent = redo ? '다시 연결하기' : '다시 하기'; b.onclick = () => (redo ? join() : D.sync());
    $('#drive-now').textContent = redo ? '다시 연결하기' : '지금 맞추기'; $('#drive-now').disabled = st.p === 'busy';
    if (st.p === 'ok') { if (hello) toast(st.got > 0 ? `드라이브에 있던 내역 ${st.got.toLocaleString('ko-KR')}건을 가져왔어요.` : S.get().raw.length ? '이제 내 구글 드라이브에 자동으로 저장돼요.' : '드라이브를 연결했어요. 이제 내역을 넣으면 드라이브에도 저장돼요.'); hello = false; }
  });
  if (DRIVE) dash.onData(() => { $('#drive-pin').textContent = S.isKept() ? '이 기기에서는 비밀번호를 묻지 않아요. 폰을 잃어버릴 때가 걱정되면 오른쪽 위 자물쇠로 잠가 주세요.' : '5분 넘게 닫아 두면 비밀번호를 다시 물어요.'; });
  $('#drive-now').addEventListener('click', () => (['need', 'who'].includes(D.status().p) ? join() : D.sync()));
  let offT = 0; $('#drive-off').addEventListener('click', (e) => {
    if (offT) return D.off().catch(() => say($('#drive-msg'), '끄지 못했어요. 다시 해 주세요.', true)); say($('#drive-msg'), '이 기기에만 저장하는 방식으로 바뀌고, 비밀번호 잠금도 풀려요. 이 기기의 내역과 드라이브에 있는 파일은 그대로 남아요.'); e.target.textContent = '한 번 더 누르면 꺼요';
    offT = setTimeout(() => { offT = 0; e.target.textContent = '드라이브 연결 끄기'; $('#drive-msg').hidden = true; }, 8000);
  });
  if (GBMode.back && !GBMode.back.ok && !GBMode.back.quiet) setTimeout(() => toast(GBMode.back.denied ? '드라이브 연결을 취소했어요. 내역은 이 기기에 그대로 있어요.' : '드라이브를 연결하지 못했어요. 다시 해 주세요.'), 300);

  if (SYNC) S.start(show); else if (DRIVE) S.startDrive(show); else S.startLocal(show);
})();
