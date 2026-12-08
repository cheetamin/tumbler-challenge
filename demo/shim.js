// 미리보기 데모 전용: 실제 서버 코드(worker)를 브라우저 안에서 그대로 실행합니다.
// - D1 대신 sql.js(브라우저용 SQLite)를 쓰고, 데이터는 이 브라우저에만 남습니다.
// - 여러 기기 사이의 공유는 Cloudflare 에 배포한 실제 버전에서만 됩니다.
import { handleApi } from './server.js';

window.TC_DEMO = true;
// 미리보기 창(샌드박스)에서는 alert·confirm 창이 막혀 있어 화면 안내로 바꿉니다.
window.alert = (m) => {
  const d = document.createElement('div');
  d.textContent = String(m);
  d.style.cssText = 'position:fixed;left:50%;top:40px;transform:translateX(-50%);z-index:2000;background:#1d4d22;color:#fff;padding:10px 14px;font:600 14px/1.45 system-ui;white-space:pre-wrap;max-width:90%;box-shadow:0 0 0 3px #fff';
  document.body.appendChild(d); setTimeout(() => d.remove(), 3500);
};
window.confirm = () => true;
globalThis.__TC_DEMO_COOKIE = true;
const STORE = 'tc-demo-db-v1';
const JAR = 'tc-demo-jar-v1';
const env = { PEPPER: 'demo-only-pepper-not-secret-000000', ADMIN_PASSWORD: 'admin1234' };
let db;
const jar = new Map(Object.entries((() => { try { return JSON.parse(localStorage.getItem(JAR) || '{}'); } catch { return {}; } })()));
const saveJar = () => { try { localStorage.setItem(JAR, JSON.stringify(Object.fromEntries(jar))); } catch { /* 무시 */ } };

const norm = (a) => a.map((x) => (x === undefined ? null : typeof x === 'boolean' ? (x ? 1 : 0) : x));
class Stmt {
  constructor(sql) { this.sql = sql; this.args = []; }
  bind(...a) { this.args = norm(a); return this; }
  async first() { const s = db.prepare(this.sql); s.bind(this.args); const r = s.step() ? s.getAsObject() : null; s.free(); return r; }
  async all() { const s = db.prepare(this.sql); s.bind(this.args); const out = []; while (s.step()) out.push(s.getAsObject()); s.free(); return { results: out }; }
  async run() { db.run(this.sql, this.args); return { meta: { changes: db.getRowsModified() } }; }
  _runSync() { db.run(this.sql, this.args); return { meta: { changes: db.getRowsModified() } }; }
}
env.DB = {
  prepare: (sql) => new Stmt(sql),
  async batch(stmts) {
    db.run('BEGIN');
    try { const r = stmts.map((s) => s._runSync()); db.run('COMMIT'); return r; } catch (e) { db.run('ROLLBACK'); throw e; }
  },
};
let saveTimer = null;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const bytes = db.export();
      let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      localStorage.setItem(STORE, btoa(s));
    } catch { /* 저장 공간 부족: 이번 방문 동안만 유지 */ }
  }, 200);
}
async function call(method, url, body, headers = {}) {
  const h = { 'X-TC': '1', ...headers };
  if (jar.size) h['X-Demo-Cookie'] = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const sets = [];
  globalThis.__tcCookieSink = (v) => (Array.isArray(v) ? sets.push(...v) : sets.push(v));
  const res = await handleApi(new Request(new URL(url, 'https://demo.local').toString(), { method, headers: h, body }), env);
  globalThis.__tcCookieSink = null;
  for (const c of sets) {
    const [kv] = c.split(';'); const i = kv.indexOf('=');
    if (/Max-Age=0/.test(c)) jar.delete(kv.slice(0, i)); else jar.set(kv.slice(0, i), kv.slice(i + 1));
  }
  if (sets.length) saveJar();
  if (method !== 'GET') persist();
  return res;
}
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  const u = new URL(url, location.href);
  const i = u.pathname.indexOf('/api/');
  if (i < 0) return realFetch(input, init);
  await ready;
  return call(init.method || 'GET', u.pathname.slice(i) + u.search, init.body, init.headers || {});
};

// <img src="/api/photos/..."> 는 fetch 를 거치지 않으므로 blob 주소로 바꿔 줍니다.
const blobCache = new Map();
async function fixImg(img) {
  const src = img.getAttribute('src') || '';
  const k = src.indexOf('api/photos/');
  if (k < 0 || img.dataset.demoFixed) return;
  img.dataset.demoFixed = '1';
  const path = '/' + src.slice(k);
  if (!blobCache.has(path)) blobCache.set(path, (async () => { await ready; const r = await call('GET', path); return r.ok ? URL.createObjectURL(await r.blob()) : ''; })());
  const b = await blobCache.get(path);
  if (b) img.src = b;
}
new MutationObserver((ms) => {
  for (const m of ms) for (const n of m.addedNodes) {
    if (n.nodeType !== 1) continue;
    if (n.tagName === 'IMG') fixImg(n);
    n.querySelectorAll && n.querySelectorAll('img[src*="api/photos/"]').forEach(fixImg);
  }
}).observe(document.documentElement, { childList: true, subtree: true });

async function seed() {
  const j = async (m, p, b) => { const r = await call(m, p, b ? JSON.stringify(b) : undefined, b ? { 'Content-Type': 'application/json' } : {}); const d = await r.json(); if (!r.ok) throw new Error(d.message); return d; };
  const kst = (d) => new Date(Date.now() + 9 * 3600e3 + d * 86400e3).toISOString().slice(0, 10);
  await j('POST', '/api/teacher/register-class', { school: { name: '행복초등학교 (예시)' }, class_name: '4학년 4반 사랑가득반 (예시)', code: 'DEMO44', password: 'demo1234' });
  const names = ['김하윤', '박지호', '이서연', '정민준', '최예린', '강도윤', '조수아', '윤시우', '장하린', '임준서', '한지우', '오서준', '서아린', '신유준', '권하은', '황도현', '안지안', '송예준', '전다은', '홍건우', '김민서'];
  await j('POST', '/api/teacher/students', { students: names.map((name, i) => ({ number: i + 1, name })) });
  await j('PATCH', '/api/teacher/class', { require_pin: false });
  // 오늘 앞뒤 평일 (지난 2일 + 오늘 + 앞으로 2일)
  const wd = (s) => new Date(s + 'T00:00:00Z').getUTCDay() % 6 !== 0;
  const before = []; for (let k = -1; before.length < 2; k--) if (wd(kst(k))) before.unshift(kst(k));
  const after = []; for (let k = 1; after.length < 2; k++) if (wd(kst(k))) after.push(kst(k));
  const days = [...before, kst(0), ...after];
  await j('PUT', '/api/teacher/days', { dates: days });
  const { students } = await j('GET', '/api/class/lookup?code=DEMO44');
  const aliases = ['초록이', '분홍별', '하늘물', '보라빛', '새싹', '물방울', '푸른숲', '반짝이'];
  const texts = [
    ['점심을 먹고 텀블러에 물을 받아 마셨어요. 종이컵을 하나도 안 썼어요!', '지구가 조금 더 시원해진 것 같아요.'],
    ['체육 시간 끝나고 텀블러 물을 마셨어요.', '시원하고 뿌듯했어요!'],
    ['쉬는 시간마다 텀블러를 챙겨서 음수대에 갔어요.', '친구도 따라 해서 기뻤어요.'],
  ];
  for (let i = 1; i <= 8; i++) {
    jar.clear();
    await j('POST', '/api/student/login', { code: 'DEMO44', student_id: students[i].id });
    await j('PUT', '/api/student/profile', { alias: aliases[i - 1], avatar: ['green', 'pink', 'blue', 'purple'][i % 4] });
    for (const d of days.slice(0, 3)) {
      const yes = (i + d.charCodeAt(9)) % 4 !== 0;
      const [c, r] = texts[(i + d.charCodeAt(9)) % 3];
      await j('PUT', `/api/student/records/${d}`, yes ? { status: 'yes', times: ['점심시간'], content: c, reflection: r, shared: true }
        : { status: 'no', content: '아침에 텀블러를 챙기는 걸 깜빡했어요.', reflection: '내일은 현관에 미리 둘게요.', shared: i % 2 === 0 });
    }
  }
  jar.clear(); saveJar();
  try { localStorage.setItem('tc_last_code', 'DEMO44'); } catch { /* 무시 */ }
}

const ready = (async () => {
  const SQL = await window.initSqlJs({});
  let saved = null;
  try { saved = localStorage.getItem(STORE); } catch { /* 저장소를 못 쓰는 창: 이번 방문 동안만 */ }
  if (saved) {
    const bin = atob(saved); const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    db = new SQL.Database(u);
  } else {
    db = new SQL.Database();
    db.exec(await (await realFetch('./migrations/0001_init.sql')).text());
    await seed();
    persist();
  }
})();

// 안내 띠
window.addEventListener('DOMContentLoaded', () => {
  const bar = document.createElement('div');
  bar.className = 'demo-bar';
  bar.innerHTML = `<span><b>미리보기</b>·이 기기에만 저장 · 반 코드 <code>DEMO44</code> · 관리실 비밀번호 <code>demo1234</code></span>
    <button type="button" id="demoReset">처음부터</button><button type="button" id="demoHide" aria-label="안내 닫기">×</button>`;
  document.body.appendChild(bar);
  document.body.classList.add('has-demo');
  bar.querySelector('#demoReset').onclick = () => { if (confirm('미리보기 데이터를 처음 상태로 되돌릴까요?')) { try { localStorage.removeItem(STORE); localStorage.removeItem(JAR); } catch { /* 무시 */ } location.hash = ''; location.reload(); } };
  bar.querySelector('#demoHide').onclick = () => { bar.remove(); document.body.classList.remove('has-demo'); };
});
