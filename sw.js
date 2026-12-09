const CACHE = 'dul-v8';
const META = 'dul-meta';
// 앱 알림처럼 보이도록: 상태 표시줄엔 흰색 로고(badge), 알림 안엔 앱 아이콘(icon), 진동과 '달력 보기' 버튼
const NOTI = { badge: 'badge-96.png', vibrate: [120, 60, 120], actions: [{ action: 'open', title: '달력 보기' }] };
const SHELL = ['./', './index.html', './config.js', './manifest.json', './icon-192.png', './icon-512.png', './badge-96.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== META).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// 같은 도메인의 앱 파일만 다뤄요. 항상 서버에 새 버전이 있는지 먼저 확인하고(브라우저 캐시 무시),
// 오프라인일 때만 저장해 둔 사본을 보여줘요. 동기화 요청은 건드리지 않아요.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
  );
});

// ---------- 생리 예정 알림 ----------
// 앱이 저장해 둔 알림 일정(날짜와 문구)을 읽어서, 시간이 된 알림을 한 번씩만 보여줘요.
async function readJSON(key) { const c = await caches.open(META); const r = await c.match(key); return r ? r.json() : null; }
async function writeJSON(key, v) { const c = await caches.open(META); await c.put(key, new Response(JSON.stringify(v), { headers: { 'Content-Type': 'application/json' } })); }
async function checkReminders() {
  const data = await readJSON('./__reminders'); if (!data || !Array.isArray(data.list)) return;
  const shown = (await readJSON('./__shown')) || []; const now = Date.now(); let changed = false;
  for (const r of data.list) {
    if (r.at <= now && now - r.at < 3 * 864e5 && !shown.includes(r.id)) {
      await self.registration.showNotification(r.title, { ...NOTI, body: r.body, tag: r.id, timestamp: r.at, data: { url: './?tab=cal' } });
      shown.push(r.id); changed = true;
    }
  }
  if (changed) await writeJSON('./__shown', shown.slice(-60));
}
// ---------- 연인 생리 시작 알림 ----------
// 연인의 암호화된 기록을 서버에서 받아 이 폰에서 풀고, 새로 기록된 생리 시작일이 있으면 알려줘요.
// 앱이 알려 준 연결 정보(./__partner)와, 이미 알고 있는 시작일 목록(./__pstarts)을 써요.
const TE = new TextEncoder(), TD = new TextDecoder();
const b64d = str => { let s = str.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const hex = u => Array.from(u, b => b.toString(16).padStart(2, '0')).join('');
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parseD = s => { const [a, b, c] = s.split('-').map(Number); return new Date(a, b - 1, c); };
const dayDiff = (a, b) => Math.round((Date.UTC(...ymdParts(b)) - Date.UTC(...ymdParts(a))) / 864e5);
const ymdParts = s => { const d = parseD(s); return [d.getFullYear(), d.getMonth(), d.getDate()]; };
function periodStarts(days) {
  const s = [...new Set(days.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort(); const out = []; let prev = null;
  for (const d of s) { if (!prev || dayDiff(prev, d) > 2) out.push(d); prev = d; }
  return out;
}
async function checkPartner() {
  const cfg = await readJSON('./__partner'); if (!cfg || !cfg.on) return;
  const secret = b64d(cfg.secret), other = cfg.role === 'A' ? 'B' : 'A';
  const slotRaw = new Uint8Array([...secret, ...TE.encode('slot-' + other)]);
  const slot = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', slotRaw)));
  const h = { 'Content-Type': 'application/json', apikey: cfg.key };
  if (cfg.key.startsWith('eyJ')) h.Authorization = 'Bearer ' + cfg.key;
  const res = await fetch(cfg.url.replace(/\/+$/, '') + '/rest/v1/rpc/get_vault', { method: 'POST', headers: h, body: JSON.stringify({ p_id: slot }) });
  if (!res.ok) return;
  const rows = await res.json(); const row = Array.isArray(rows) ? rows[0] : rows; if (!row || !row.data) return;
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  const aes = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: TE.encode('dul-calendar'), info: TE.encode('enc-v1') }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(row.iv), additionalData: TE.encode(slot) }, aes, b64d(row.data));
  const o = JSON.parse(TD.decode(pt));
  const starts = periodStarts(Array.isArray(o.days) ? o.days : []);
  const known = await readJSON('./__pstarts');
  await writeJSON('./__pstarts', [...new Set((known || []).concat(starts))].sort().slice(-60));
  if (!known) return;
  const today = ymd(new Date()), from = ymd(new Date(Date.now() - 3 * 864e5));
  const fresh = starts.filter(x => !known.includes(x) && x >= from && x <= today);
  if (!fresh.length) return;
  const st = fresh[fresh.length - 1], d = parseD(st), name = (typeof o.name === 'string' && o.name) || cfg.name || '연인';
  await self.registration.showNotification(name + '님 생리가 시작됐어요', {
    body: (st === today ? '오늘' : (d.getMonth() + 1) + '월 ' + d.getDate() + '일') + '부터 시작했어요. 따뜻하게 챙겨 주세요.',
    ...NOTI, tag: 'ps-' + st, data: { url: './?tab=cal' }
  });
}
async function backgroundCheck() {
  try { await checkReminders(); } catch (e) {}
  try { await checkPartner(); } catch (e) {}
}
self.addEventListener('periodicsync', e => { if (e.tag === 'dul-reminders') e.waitUntil(backgroundCheck()); });

// ---------- 즉시 알림(서버 푸시) ----------
// 서버는 암호문만 전달해요. 연결 코드로 만든 열쇠로 이 폰에서 풀어서 보여줘요.
async function onPush(e) {
  let title = '둘의 달력', body = '연인의 달력이 업데이트됐어요.', tag = 'dul-push', start = null;
  try {
    const p = e.data ? e.data.json() : null, k = await readJSON('./__keys');
    if (p && k && k.secret) {
      const secret = b64d(k.secret);
      const inbox = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array([...secret, ...TE.encode('inbox-' + k.role)]))));
      const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
      const aes = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: TE.encode('dul-calendar'), info: TE.encode('enc-v1') }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      const m = JSON.parse(TD.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(p.iv), additionalData: TE.encode('push-' + inbox) }, aes, b64d(p.data))));
      if (typeof m.title === 'string') title = m.title.slice(0, 80);
      if (typeof m.body === 'string') body = m.body.slice(0, 200);
      if (m.k === 'ps' && /^\d{4}-\d{2}-\d{2}$/.test(m.start || '')) { start = m.start; tag = 'ps-' + start; }
    }
  } catch (err) {}
  if (start) {
    const known = (await readJSON('./__pstarts')) || [];
    if (!known.includes(start)) await writeJSON('./__pstarts', known.concat(start).sort().slice(-60));
  }
  await self.registration.showNotification(title, { ...NOTI, body, tag, data: { url: './?tab=cal' } });
}
self.addEventListener('push', e => e.waitUntil(onPush(e)));
self.addEventListener('message', e => { if (e.data === 'check-reminders') e.waitUntil(checkReminders()); });
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    for (const c of cs) { if ('focus' in c) { c.postMessage({ open: url }); return c.focus(); } }
    return clients.openWindow(url);
  }));
});
