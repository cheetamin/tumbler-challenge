// 학생용 화면: 시작 → 학급 입장 → 캐릭터 → 약속 → 모험 지도 / 나의 기록 / 친구들 / 우리 반 정원 → 일일 실천 → 최종 소감 → 모험 완료
import { api, esc } from './api.js';
import { audio, sfx, unlockAudio } from './audio.js';
import { fade, iris, mosaic, push, curtain, blinds, swirl, bubbles, silhouette, stampPop, sparkles, wait, fxEnabled, setFxEnabled, transitioning } from './fx.js';
import { buildMap, stampFor } from './map.js';
import { drawCertificate, downloadCanvas, printImages } from './cert.js';
import {
  AVATARS, TIMES, LIMITS, MISSION, DEFAULT_TITLE, SURVEYS, checkAlias, fmtDate, fmtDateLong, sceneFor, gardenStage, STAGE_NAMES,
  setupCodeInput,
} from './shared.js';

const A = (p) => `/assets/${p}`;
const ICON = (n) => A(`icons/${n}.png`);
const CHAR = (n) => A(`characters/${n}.png`);
const BG = (n) => A(`backgrounds/${n}.webp`);
const pose = (avatar, p) => {
  const a = avatar || 'green';
  if (p === 'walk') return CHAR(`${a}_walk_01`);
  return a === 'green' ? CHAR(`green_${p}`) : CHAR(`${a}_idle`);
};

let root;
const S = { st: null, tab: 'map', currentIdx: -1, map: null, feedPage: 0, feedDate: '', lookup: null, busy: false, introWalk: false };

// ---------------------------------------------------------------- 작은 도우미
function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
function toast(msg, err = false, ms = 2600) {
  root.querySelectorAll('.toast').forEach((t) => t.remove());
  const t = h(`<div class="toast${err ? ' err' : ''}" role="status"></div>`);
  t.textContent = msg;
  root.appendChild(t);
  if (err) sfx.error();
  setTimeout(() => t.remove(), ms);
}
function loading(on, text = '불러오는 중…') {
  root.querySelectorAll('.loading').forEach((l) => l.remove());
  if (on) root.appendChild(h(`<div class="loading" aria-live="polite"><div class="box"><img class="spr bob" src="${CHAR('green_walk_02')}" alt="">${esc(text)}</div></div>`));
}
function modal(inner, { onClose } = {}) {
  const back = h('<div class="modal-back" role="dialog" aria-modal="true"><div class="modal"></div></div>');
  back.querySelector('.modal').appendChild(inner);
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  function close() { back.remove(); onClose && onClose(); }
  root.appendChild(back);
  const f = back.querySelector('input,textarea,button');
  f && f.focus({ preventScroll: true });
  return close;
}
const dayOf = (date) => S.st.days.findIndex((d) => d.date === date);
const recOf = (date) => S.st.records.find((r) => r.date === date);
const total = () => S.st.days.length;
function clear() {
  // 장면 전환 막(fx-layer)은 남겨 두고 화면만 지움
  [...root.children].forEach((c) => { if (!c.classList.contains('fx-layer')) c.remove(); });
  S.map = null;
}
// ---------------------------------------------------------------- 잘못 들어왔을 때: '내가 아니에요' 로그아웃 창
function meLabel() { const m = S.st.me; return `${m.number ? `${m.number}번 ` : ''}${m.name}`; }
function whoBar() {
  return `<div class="who-bar"><span class="who-nm"><img class="ico" src="${ICON('friends')}" alt=""><span><b>${esc(meLabel())}</b> 친구로<br>들어왔어요</span></span>
    <button type="button" class="who-out" id="notMe"><img class="ico" src="${ICON('exit')}" alt="">내가 아니에요</button></div>`;
}
async function doLogout(to = 'start') {
  try { await api.post('/api/logout', { role: 'student' }); } catch { /* 무시 */ }
  S.st = null; S.currentIdx = -1;
  bubbles(() => go(to, {}, { replace: true }));
}
function confirmLogout() {
  sfx.tap();
  const p = h(`<div class="panel logout-panel">
    <h2 class="panel-title" style="font-size:22px">로그아웃</h2>
    <img class="spr out-hero" src="${CHAR('green_think')}" alt="">
    <p class="who-line">지금 <b class="who-name">${esc(meLabel())}</b><br>친구로 들어와 있어요.</p>
    <p class="panel-note">내 이름이 아니라면 나가서<br>반 코드와 이름을 다시 골라 주세요.</p>
    <div class="btn-col">
      <button type="button" class="btn green" id="outYes"><img class="ico" src="${ICON('exit')}" alt=""><span>나가서 다시 고르기</span></button>
      <button type="button" class="btn" id="outNo"><img class="ico" src="${ICON('check')}" alt=""><span>맞아요, 계속할게요</span></button>
    </div></div>`);
  const close = modal(p);
  p.querySelector('#outNo').addEventListener('click', () => { sfx.tap(); close(); });
  p.querySelector('#outYes').addEventListener('click', () => { close(); doLogout('start'); });
}

// 화면마다 어울리는 배경 음악
const SCENE_BGM = { start: 'title', entry: 'title', character: 'title', plan: 'write', daily: 'write', final: 'garden', complete: 'party' };
const TAB_BGM = { map: 'map', journal: 'write', friends: 'friends', garden: 'garden' };
function screen(cls, bg) {
  clear();
  const first = cls.split(' ')[0], tab = (cls.match(/tab-(\w+)/) || [])[1];
  audio.scene(first === 'main' ? TAB_BGM[tab] || 'map' : SCENE_BGM[first] || 'title');
  const s = h(`<section class="scr ${cls}"><div class="scr-bg"></div></section>`);
  if (bg) s.querySelector('.scr-bg').style.backgroundImage = `url('${bg}')`;
  root.appendChild(s);
  return s;
}
function counter(inp, out) {
  const upd = () => { out.textContent = `${[...inp.value].length} / ${inp.maxLength}`; };
  inp.addEventListener('input', upd); upd();
}
function bindCounters(scope) {
  scope.querySelectorAll('[data-count]').forEach((el) => {
    const inp = scope.querySelector(`#${el.dataset.count}`);
    if (inp) counter(inp, el);
  });
}
function textField(id, label, icon, max, { value = '', placeholder = '', rows = 3, multiline = true, hint = '' } = {}) {
  return `<div class="field"><label for="${id}">${icon ? `<img class="ico" src="${ICON(icon)}" alt="">` : ''}${esc(label)}</label>
    ${multiline ? `<textarea class="inp" id="${id}" maxlength="${max}" rows="${rows}" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
    : `<input class="inp" id="${id}" maxlength="${max}" placeholder="${esc(placeholder)}" value="${esc(value)}" autocomplete="off">`}
    <div class="counter" data-count="${id}"></div>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</div>`;
}
function errBox(scope, e, retry) {
  const box = scope.querySelector('.err-slot');
  if (!box) { toast(e.message, true); return; }
  box.innerHTML = '';
  const m = h(`<div class="msg err" role="alert"></div>`);
  m.textContent = e.message;
  if (retry) {
    const b = h('<button type="button" class="btn slim"><span>다시 시도하기</span></button>');
    b.addEventListener('click', () => { box.innerHTML = ''; retry(); });
    m.appendChild(b);
  }
  box.appendChild(m);
  sfx.error();
  m.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
const sameDay = (ms) => new Date(ms).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
function relTime(ms, now) {
  const d = Math.max(0, now - ms) / 1000;
  if (d < 60) return '방금';
  if (d < 3600) return `${Math.floor(d / 60)}분 전`;
  if (d < 86400) return `${Math.floor(d / 3600)}시간 전`;
  if (d < 86400 * 7) return `${Math.floor(d / 86400)}일 전`;
  return new Date(ms).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' });
}

// ---------------------------------------------------------------- 내비게이션 (휴대폰 뒤로 가기 지원)
const routes = {};
function go(name, params = {}, { push = true, replace = false } = {}) {
  if (push && !replace) history.pushState({ g: name, p: params }, '');
  else if (replace) history.replaceState({ g: name, p: params }, '');
  return routes[name](params);
}
window.addEventListener('popstate', (e) => {
  if (!root || !document.body.contains(root)) return;
  const s = e.state;
  if (S.busy) { history.pushState(s, ''); return; }
  if (!S.st) { routes.start({}); return; }
  if (s && s.g && routes[s.g] && !['entry', 'start'].includes(s.g)) routes[s.g](s.p || {});
  else routes.main({ tab: 'map' });
});

async function refresh() {
  S.st = await api.get('/api/student/state', { noAuthHook: true });
  return S.st;
}
function nextScreenAfterLogin() {
  if (!S.st.me.avatar || !S.st.me.alias) return go('character', { first: true }, { replace: true });
  if (!S.st.plan) return go('plan', { first: true }, { replace: true });
  S.introWalk = true;
  return go('main', { tab: 'map' }, { replace: true });
}

// ================================================================= 1. 시작
routes.start = () => {
  const s = screen('start', BG('school_courtyard'));
  const logged = !!S.st;
  const sc = h(`<div class="scr-scroll">
    <div class="start-links" style="margin-top:0">
      <span><a class="link-btn" href="/teacher">선생님 관리실</a><a class="link-btn" href="/admin" style="font-size:14px;opacity:.9">전체 관리자</a></span>
      <button type="button" class="icon-btn" id="snd" aria-label="소리 켜기/끄기"><img class="ico" alt=""></button>
    </div>
    <div class="logo-wrap">
      <h1 class="sr-only">용기내 챌린지</h1>
      <img class="logo-main spr" src="${A('logo.png')}" alt="용기내 챌린지 마크">
      <div class="ribbon cream subtitle-ribbon"><img class="ico" src="${ICON('seedling')}" alt="" style="width:20px;vertical-align:-4px"> 지구 지킴이의 모험 <img class="ico" src="${ICON('seedling')}" alt="" style="width:20px;vertical-align:-4px"></div>
    </div>
    <div class="start-hero" style="min-height:0;max-height:none"></div>
    <div class="start-actions">
      ${logged ? `<p class="who-line" style="color:#fff;text-shadow:2px 2px 0 #12351a">${esc(S.st.me.alias || S.st.me.name)}, 다시 만나서 반가워요!</p>` : ''}
      <button type="button" class="btn" id="go"><img class="ico" src="${ICON('seedling')}" alt=""><span>${logged ? '모험 이어 하기' : '활동 시작'}</span><img class="ico" src="${ICON('arrow_next')}" alt=""></button>
    </div>
  </div>`);
  s.appendChild(sc);
  const snd = sc.querySelector('#snd img');
  const updSnd = () => { snd.src = ICON(audio.state.muted ? 'audio_off' : 'audio_on'); };
  updSnd();
  sc.querySelector('#snd').addEventListener('click', () => { unlockAudio(); audio.setMuted(!audio.state.muted); updSnd(); sfx.tap(); });
  sc.querySelector('#go').addEventListener('click', () => {
    unlockAudio(); sfx.open();
    if (logged) silhouette(() => nextScreenAfterLogin(), { avatar: S.st.me.avatar });
    else fade(() => go('entry'));
  });
};

// ================================================================= 2. 학급 입장
routes.entry = () => {
  const s = screen('entry', BG('school_courtyard'));
  const urlCode = (new URLSearchParams(location.search).get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const last = urlCode || (() => { try { return localStorage.getItem('tc_last_code') || ''; } catch { return ''; } })();
  const sc = h(`<div class="scr-scroll">
    <div class="topbar" style="padding-top:0"><button type="button" class="icon-btn" id="back" aria-label="처음 화면으로"><img class="ico" src="${ICON('arrow_back')}" alt=""></button><div class="ttl"></div><div class="spacer"></div></div>
    <div class="peek"><img class="spr" src="${CHAR('green_wave')}" alt=""></div>
    <div class="panel">
      <h2 class="panel-title">우리 반에<br>입장하기</h2>
      <div class="ribbon">용기내 챌린지를 함께할<br>우리 반을 찾아요!</div>
      <form id="f1" autocomplete="off">
        <div class="field"><label for="code"><img class="ico" src="${ICON('home_school')}" alt="">반 코드 입력</label>
          <input class="inp" id="code" maxlength="12" placeholder="예) GREEN44" value="${esc(last)}" autocapitalize="characters" spellcheck="false" inputmode="text"></div>
        <div id="found"></div>
        <div class="err-slot"></div>
        <div class="btn-col"><button type="submit" class="btn green" id="go"><img class="ico" src="${ICON('exit')}" alt=""><span>우리 반 찾기</span></button></div>
      </form>
    </div>
  </div>`);
  s.appendChild(sc);
  sc.querySelector('#back').addEventListener('click', () => history.back());
  const codeEl = sc.querySelector('#code');
  const found = sc.querySelector('#found');
  const goBtn = sc.querySelector('#go');
  let cls = null;
  setupCodeInput(codeEl); // 한글 자판으로 쳐도 영어로 (ㅎㄱㄷ두 → GREEN)
  codeEl.addEventListener('input', () => {
    if (cls) { cls = null; found.innerHTML = ''; goBtn.querySelector('span').textContent = '우리 반 찾기'; }
  });
  const form = sc.querySelector('#f1');
  if (urlCode) setTimeout(() => form.requestSubmit ? form.requestSubmit() : goBtn.click(), 50); // QR로 들어오면 바로 우리 반 찾기
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    sc.querySelector('.err-slot').innerHTML = '';
    if (!cls) {
      const code = codeEl.value.trim();
      if (code.length < 4) return errBox(sc, { message: '선생님께 받은 반 코드를 입력해 주세요.' });
      goBtn.disabled = true;
      try {
        const r = await api.get(`/api/class/lookup?code=${encodeURIComponent(code)}`);
        if (!r.students.length) throw { message: '아직 선생님이 명단을 올리지 않았어요. 선생님께 알려 주세요.' };
        cls = { code, ...r };
        found.innerHTML = `<p class="who-line">🏫 ${esc(r.class.name)}</p>
          <div class="field"><label for="who"><img class="ico" src="${ICON('friends')}" alt="">내 이름 선택</label>
          <select class="inp" id="who"><option value="">내 이름을 선택하세요</option>${r.students.map((x) => `<option value="${esc(x.id)}">${x.number}번 ${esc(x.name)}</option>`).join('')}</select></div>
          ${r.class.require_pin ? `<div class="field"><label for="pin"><img class="ico" src="${ICON('lock')}" alt="">나의 비밀번호 (숫자 4개)</label>
          <input class="inp" id="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" placeholder="선생님께 받은 숫자 4개"></div>` : ''}`;
        goBtn.querySelector('span').textContent = '우리 반 입장하기';
        sfx.tap();
        found.querySelector('#who').focus();
      } catch (er) { errBox(sc, er); }
      finally { goBtn.disabled = false; }
      return;
    }
    const sid = found.querySelector('#who').value;
    if (!sid) return errBox(sc, { message: '내 이름을 골라 주세요.' });
    const pinEl = found.querySelector('#pin');
    if (pinEl && !/^\d{4}$/.test(pinEl.value)) return errBox(sc, { message: '비밀번호 숫자 4개를 입력해 주세요.' });
    goBtn.disabled = true; goBtn.querySelector('span').textContent = '입장하는 중…';
    try {
      await api.post('/api/student/login', { code: cls.code, student_id: sid, pin: pinEl ? pinEl.value : '' });
      try { localStorage.setItem('tc_last_code', cls.code); } catch { /* 무시 */ }
      await refresh();
      sfx.open();
      await blinds(() => nextScreenAfterLogin());
    } catch (er) {
      errBox(sc, er);
      goBtn.disabled = false; goBtn.querySelector('span').textContent = '우리 반 입장하기';
    }
  });
};

// ================================================================= 3. 캐릭터 선택
routes.character = ({ first } = {}) => {
  const s = screen('character', BG('friends_bench'));
  const me = S.st.me;
  let pick = me.avatar || 'green';
  const sc = h(`<div class="scr-scroll">
    ${first ? whoBar() : `<div class="topbar" style="padding-top:0"><button type="button" class="icon-btn" id="back" aria-label="뒤로"><img class="ico" src="${ICON('arrow_back')}" alt=""></button><div class="ttl">설정</div><div class="spacer"></div></div>`}
    <div class="peek"><img class="spr" src="${CHAR('green_cheer')}" alt=""></div>
    <div class="panel">
      <h2 class="panel-title"><img class="ico" src="${ICON('leaf')}" alt="" style="width:26px;vertical-align:-3px"> 나의 텀블러 <img class="ico" src="${ICON('leaf')}" alt="" style="width:26px;vertical-align:-3px;transform:scaleX(-1)"></h2>
      <div class="ribbon">함께 챌린지를 할<br>나만의 텀블러 친구를 골라요!</div>
      <div class="avatar-grid" role="radiogroup" aria-label="텀블러 친구">
        ${AVATARS.map((a) => `<button type="button" class="avatar-opt" role="radio" aria-checked="${a.id === pick}" data-a="${a.id}">
          <span class="chk"><img class="ico" src="${ICON('check')}" alt=""></span>
          <img class="spr" src="${CHAR(`${a.id}_idle`)}" alt=""><span class="nm">${a.label}</span></button>`).join('')}
      </div>
      ${textField('alias', '나의 텀블러 이름', 'pencil', LIMITS.alias, { value: me.alias, placeholder: '예) 초록이 텀블러', multiline: false, hint: '한글·영어·숫자로 8글자까지, 친구가 들어도 기분 좋은 이름으로!' })}
      <div class="err-slot"></div>
      <div class="btn-col"><button type="button" class="btn" id="ok"><img class="ico" src="${ICON('check')}" alt=""><span>선택 완료</span></button></div>
    </div>
  </div>`);
  s.appendChild(sc);
  bindCounters(sc);
  const back = sc.querySelector('#back');
  const notMe = sc.querySelector('#notMe'); if (notMe) notMe.addEventListener('click', confirmLogout);
  back && back.addEventListener('click', () => history.back());
  sc.querySelectorAll('.avatar-opt').forEach((b) => b.addEventListener('click', () => {
    pick = b.dataset.a; sfx.tap();
    sc.querySelectorAll('.avatar-opt').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    if (!sc.querySelector('#alias').value) sc.querySelector('#alias').placeholder = `예) ${AVATARS.find((a) => a.id === pick).label.split(' ')[0]}이 텀블러`;
  }));
  sc.querySelector('#ok').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const a = checkAlias(sc.querySelector('#alias').value);
    if (!a.ok) return errBox(sc, { message: a.message });
    btn.disabled = true;
    try {
      await api.put('/api/student/profile', { alias: a.value, avatar: pick });
      S.st.me.alias = a.value; S.st.me.avatar = pick;
      sfx.save();
      if (first) await push(() => go('plan', { first: true }, { replace: true }), { dir: 'left' });
      else { toast('텀블러 친구를 바꿨어요!'); history.back(); }
    } catch (er) { errBox(sc, er); btn.disabled = false; }
  });
};

// ================================================================= 4. 나의 지구 지킴이 약속
routes.plan = ({ first } = {}) => {
  const s = screen('plan', BG('school_courtyard'));
  const p = S.st.plan || {};
  const av = S.st.me.avatar;
  const sc = h(`<div class="scr-scroll">
    ${first ? whoBar() : `<div class="topbar" style="padding-top:0"><button type="button" class="icon-btn" id="back" aria-label="뒤로"><img class="ico" src="${ICON('arrow_back')}" alt=""></button><div class="ttl"></div><div class="spacer"></div></div>`}
    <div class="banner small"><h1>나의 지구 지킴이<br>약속</h1></div>
    <div class="plan-hero"><img class="hero spr bob" src="${pose(av, 'wave')}" alt=""><div class="bubble"><span><img class="ico" src="${ICON('water_drop')}" alt="" style="width:22px;vertical-align:-4px"> 학교에서<br>텀블러를<br>사용해요!</span></div></div>
    <div class="panel">
      <div class="goal-box"><span class="ribbon dark">활동 목표</span><p>${esc(MISSION)}</p></div>
      <p class="panel-note">모험은 모두 ${total()}일! 날마다 같은 약속을 지켜요.</p>
      ${textField('reason', '왜 실천하고 싶나요? (실천 이유)', 'earth', LIMITS.planField, { value: p.reason, placeholder: '예) 종이컵 쓰레기를 줄여 지구를 지키고 싶어요.', rows: 2 })}
      ${textField('method', '어떻게 실천할 건가요? (구체적인 방법)', 'tumbler', LIMITS.planField, { value: p.method, placeholder: '예) 물을 마실 때 꼭 내 텀블러에 받아 마셔요.', rows: 2 })}
      ${textField('remember', '잊지 않으려면? (나만의 방법)', 'star', LIMITS.planField, { value: p.remember, placeholder: '예) 전날 밤 가방 옆에 텀블러를 챙겨 둬요.', rows: 2 })}
      <div class="err-slot"></div>
      <div class="btn-col"><button type="button" class="btn" id="ok"><span>${first ? '모험 시작' : '약속 저장하기'}</span><img class="ico" src="${ICON('arrow_next')}" alt=""></button></div>
    </div>
  </div>`);
  s.appendChild(sc);
  bindCounters(sc);
  const back = sc.querySelector('#back');
  const notMe = sc.querySelector('#notMe'); if (notMe) notMe.addEventListener('click', confirmLogout);
  back && back.addEventListener('click', () => history.back());
  sc.querySelector('#ok').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const body = { reason: sc.querySelector('#reason').value.trim(), method: sc.querySelector('#method').value.trim(), remember: sc.querySelector('#remember').value.trim() };
    const miss = [['reason', '실천 이유'], ['method', '실천 방법'], ['remember', '잊지 않는 방법']].find(([k]) => [...body[k]].length < 2);
    if (miss) { errBox(sc, { message: `${miss[1]}을(를) 한 문장 이상 써 주세요.` }); sc.querySelector(`#${miss[0]}`).focus(); return; }
    btn.disabled = true; btn.querySelector('span').textContent = '저장 중…';
    try {
      const r = await api.put('/api/student/plan', body);
      S.st.plan = r.plan;
      sfx.save();
      if (first) { S.introWalk = true; await silhouette(() => go('main', { tab: 'map' }, { replace: true }), { avatar: S.st.me.avatar }); }
      else { toast('약속을 저장했어요!'); history.back(); }
    } catch (er) { errBox(sc, er, () => btn.click()); btn.disabled = false; btn.querySelector('span').textContent = first ? '모험 시작' : '약속 저장하기'; }
  });
};

// ================================================================= 메인 (상단 HUD + 하단 탭)
const TABS = [
  ['map', '모험 지도', 'map_flag'], ['journal', '나의 기록', 'journal'], ['friends', '친구들', 'friends'], ['garden', '우리 반 정원', 'garden_tree'],
];
routes.main = ({ tab = 'map' } = {}) => {
  S.tab = tab;
  const bgs = { map: 'map_square', journal: 'school_courtyard', friends: 'friends_bench', garden: 'garden_empty' };
  const s = screen(`main has-tabs tab-${tab}`, BG(bgs[tab]));
  const me = S.st.me, c = S.st.counts;
  const hud = h(`<div class="hud">
    <div class="me"><img class="spr" src="${CHAR(`${me.avatar || 'green'}_idle`)}" alt=""><b>${esc(me.alias || me.name)}</b></div>
    <div class="stat">
      <span class="pill" title="실천한 날"><img class="ico" src="${ICON('seedling')}" alt="">실천 ${c.yes}/${c.total}</span>
      <span class="pill" title="기록한 날"><img class="ico" src="${ICON('pencil')}" alt="">기록 ${c.recorded}/${c.total}</span>
    </div>
    <button type="button" class="icon-btn" id="set" aria-label="설정"><img class="ico" src="${ICON('settings')}" alt=""></button>
  </div>`);
  s.appendChild(hud);
  if (S.st.demo) s.appendChild(h(`<div class="demo-flag">선생님 체험 모드 · 모든 날이 열려 있고 집계·친구 목록에 들어가지 않아요 · <a href="/teacher">관리실로</a></div>`));
  hud.querySelector('#set').addEventListener('click', openSettings);
  const bar = h(`<nav class="tabbar" aria-label="메뉴">${TABS.map(([id, label, ic]) => `<button type="button" class="tab" data-tab="${id}" ${id === tab ? 'aria-current="page"' : ''}><img class="ico" src="${ICON(ic)}" alt="">${label}</button>`).join('')}</nav>`);
  bar.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    if (S.map && S.map.walking) return;
    if (b.dataset.tab === S.tab && S.tab !== 'map') return;
    sfx.tap();
    if (b.dataset.tab === 'map') S.introWalk = true; // 모험 지도 버튼: 출발 지점부터 다시 걸어오기
    if (transitioning()) return;
    const order = TABS.map((x) => x[0]);
    const from = order.indexOf(S.tab), to = order.indexOf(b.dataset.tab);
    if (from === to) { go('main', { tab: b.dataset.tab }, { replace: true }); return; }
    push(() => go('main', { tab: b.dataset.tab }, { replace: true }), { dir: to > from ? 'left' : 'right' });
  }));
  ({ map: tabMap, journal: tabJournal, friends: tabFriends, garden: tabGarden })[tab](s);
  s.appendChild(bar);
};

// ---------------------------------------------------------------- 5. 모험 지도
function primaryAction() {
  const st = S.st;
  const days = st.days;
  if (!days.length) return { label: '선생님이 활동 날짜를 정하는 중이에요', disabled: true };
  const ti = days.findIndex((d) => d.state === 'today');
  if (st.final_open && !st.reflection) {
    if (ti >= 0 && !recOf(days[ti].date)) return { label: '오늘의 기록', icon: 'calendar', idx: ti };
    return { label: '최종 소감 쓰기', icon: 'pencil', final: true };
  }
  if (st.final_open && st.reflection) {
    if (ti >= 0 && !recOf(days[ti].date)) return { label: '오늘의 기록', icon: 'calendar', idx: ti };
    return { label: '모험 완료 보기', icon: 'medal', complete: true };
  }
  if (ti >= 0) return { label: recOf(days[ti].date) ? '오늘 기록 다시 보기' : '오늘의 기록', icon: 'calendar', idx: ti };
  const missing = days.findIndex((d) => d.state === 'past' && !recOf(d.date));
  if (missing >= 0) return { label: `${missing + 1}일차 기록 채우기`, icon: 'pencil', idx: missing };
  const next = days.find((d) => d.state === 'future');
  if (next) return { label: `다음 모험은 ${fmtDate(next.date)}에 열려요`, disabled: true };
  return { label: '모험 지도', disabled: true };
}
/** 오늘이 활동일이면 오늘, 아니면 가장 최근에 지난 활동일 (없으면 -1) */
function todayTarget() {
  const days = S.st.days;
  const ti = days.findIndex((d) => d.state === 'today');
  if (ti >= 0) return ti;
  let last = -1;
  days.forEach((d, i) => { if (d.state === 'past') last = i; });
  return last;
}
function currentIdx() {
  if (S.currentIdx >= 0 && S.currentIdx < total()) return S.currentIdx;
  const days = S.st.days;
  const ti = days.findIndex((d) => d.state === 'today');
  if (ti >= 0) return Math.max(-1, ti - 1) >= 0 && !recOf(days[ti].date) ? ti - 1 : ti;
  let last = -1;
  days.forEach((d, i) => { if (d.state === 'past') last = i; });
  return last;
}
function tabMap(s) {
  const st = S.st;
  const wrap = h('<div class="map-wrap"></div>');
  wrap.style.marginBottom = 'calc(var(--tabbar-h) + var(--safe-b) + 78px)';
  s.appendChild(wrap);
  if (st.final_open && !st.reflection) {
    wrap.appendChild(h(`<div class="map-tip"><div class="msg info" style="margin:0">🏁 마지막 모험 날이에요! 최종 소감을 쓰고 인증서를 받아요.</div></div>`));
  }
  const act = primaryAction();
  const foot = h(`<div class="map-foot"><button type="button" class="btn" ${act.disabled ? 'disabled' : ''}>${act.icon ? `<img class="ico" src="${ICON(act.icon)}" alt="">` : ''}<span>${esc(act.label)}</span>${act.disabled ? '' : `<img class="ico" src="${ICON('arrow_next')}" alt="">`}</button></div>`);
  s.appendChild(foot);
  requestAnimationFrame(() => {
    if (!st.days.length) {
      wrap.appendChild(h(`<div class="empty" style="color:#fff">선생님이 아직 활동 날짜를 정하지 않았어요.</div>`));
      return;
    }
    const wantIntro = S.introWalk;
    S.introWalk = false;
    if (wantIntro && todayTarget() >= 0) S.currentIdx = -1;
    S.map = buildMap(wrap, {
      days: st.days, records: st.records, avatar: st.me.avatar, currentIdx: currentIdx(),
      introTo: wantIntro ? todayTarget() : -1,
      onIntroDone: (i) => { S.currentIdx = i; },
      onLocked: (d, i) => toast(`${i + 1}일차는 ${fmtDate(d.date)}에 열려요. 조금만 기다려요!`),
      onOpen: (i, x, y) => openDay(i, x, y),
    });
    wrap.appendChild(h(`<div class="map-badge" aria-hidden="true"><img class="spr" src="${A('logo_icon.png')}" alt=""><span>${total()}일 텀블러 모험</span></div>`));
  });
  foot.querySelector('button').addEventListener('click', async () => {
    if (act.disabled || !S.map || S.map.walking) return;
    unlockAudio(); sfx.tap();
    if (act.final) return swirl(() => go('final'));
    if (act.complete) return curtain(() => go('complete'));
    S.map.nodeEl(act.idx).click();
  });
}
async function openDay(i, x, y) {
  S.currentIdx = i;
  sfx.open();
  S.busy = true;
  try { await iris(() => go('daily', { idx: i }), x, y); } finally { S.busy = false; }
}

// ---------------------------------------------------------------- 6. 오늘의 실천
routes.daily = ({ idx }) => {
  const d = S.st.days[idx];
  if (!d) return go('main', { tab: 'map' }, { replace: true });
  if (d.state === 'future') { toast('아직 열리지 않은 날이에요.'); return go('main', { tab: 'map' }, { replace: true }); }
  const scene = sceneFor(idx, total());
  const s = screen('daily', BG(scene.bg));
  const rec = recOf(d.date);
  const draftKey = `tc_draft_${S.st.me.id}_${d.date}`;
  let draft = null;
  try { draft = JSON.parse(sessionStorage.getItem(draftKey) || 'null'); } catch { /* 무시 */ }
  const v = draft || (rec && rec.status !== 'excused' ? { ...rec } : { status: '', times: [], content: '', reflection: '', photo_id: null, shared: true });
  let photoId = v.photo_id || null;
  const av = S.st.me.avatar;
  const heroPose = av === 'green' || !av ? (scene.id === 'spring' ? 'refill' : scene.id === 'plaza' ? 'cheer' : scene.id === 'forest' ? 'write' : 'wave') : null;
  const isToday = d.state === 'today';
  const sc = h(`<div class="scr-scroll">
    <div class="topbar" style="padding-top:0"><button type="button" class="icon-btn" id="back" aria-label="모험 지도로"><img class="ico" src="${ICON('arrow_back')}" alt=""></button><div class="ttl">${idx + 1}일차 · ${esc(scene.name)}</div><div class="spacer"></div></div>
    <div class="banner small"><h1>${isToday ? '오늘의 실천' : `${idx + 1}일차 실천`}</h1><div class="sub">${esc(fmtDateLong(d.date))}</div></div>
    <div class="scene-hero">
      ${heroPose ? '' : `<img class="fountain world" src="${A('world/water_fountain.png')}" alt="">`}
      <img class="hero spr" src="${heroPose ? CHAR(`green_${heroPose}`) : CHAR(`${av}_idle`)}" alt="">
    </div>
    <div class="panel">
      ${rec && rec.excused_by_teacher ? '<div class="msg info">선생님이 이날을 쉬는 날로 표시했어요. 실천했다면 기록해도 좋아요.</div>' : ''}
      <p class="q-title">${isToday ? '오늘' : '이날'} 학교에서 <b>개인 텀블러</b>를 사용했나요?</p>
      <div class="split">
        <button type="button" class="choice" data-s="yes" aria-pressed="${v.status === 'yes'}"><img class="ico" src="${ICON('check')}" alt="">실천했어요!</button>
        <button type="button" class="choice soft" data-s="no" aria-pressed="${v.status === 'no'}"><img class="ico" src="${ICON('seedling')}" alt="">다음에 도전!</button>
      </div>
      <div id="detail"></div>
      <div class="err-slot"></div>
      <div class="save-state" id="saveState">${rec && rec.status !== 'excused' ? `저장된 기록이에요 · 마지막 저장 ${sameDay(rec.updated_at)}` : ''}</div>
      <div class="btn-col"><button type="button" class="btn" id="save" disabled><img class="ico" src="${ICON('save')}" alt=""><span>기록 저장</span></button></div>
    </div>
  </div>`);
  s.appendChild(sc);
  const detail = sc.querySelector('#detail');
  const saveBtn = sc.querySelector('#save');
  const saveDraft = () => {
    try { sessionStorage.setItem(draftKey, JSON.stringify(collect())); } catch { /* 무시 */ }
  };
  function collect() {
    const g = (id) => (detail.querySelector(`#${id}`) || {}).value || '';
    return {
      status: v.status, times: [...detail.querySelectorAll('.chip[aria-pressed="true"]')].map((c) => c.dataset.t),
      content: g('content').trim(), reflection: g('reflection').trim(), photo_id: photoId,
      shared: (detail.querySelector('#share') || {}).getAttribute?.('aria-checked') === 'true',
    };
  }
  function renderDetail() {
    saveBtn.disabled = !v.status;
    if (!v.status) { detail.innerHTML = ''; return; }
    const yes = v.status === 'yes';
    detail.innerHTML = `
      ${yes ? `<div class="field"><span class="field-label"><img class="ico" src="${ICON('calendar')}" alt="">언제 텀블러를 사용했나요? (여러 개 골라도 돼요)</span>
        <div class="chips">${TIMES.map((t) => `<button type="button" class="chip" data-t="${t}" aria-pressed="${(v.times || []).includes(t)}">${t}</button>`).join('')}</div></div>` : ''}
      ${yes ? textField('content', '어떻게 실천했나요? (실천 내용)', 'tumbler', LIMITS.content, { value: v.content, placeholder: '예) 점심을 먹고 텀블러에 물을 받아 마셨어요.' })
        : textField('content', '오늘 실천하기 어려웠던 까닭은?', 'star', LIMITS.content, { value: v.content, placeholder: '예) 아침에 텀블러를 챙기는 걸 깜빡했어요.' })}
      ${yes ? textField('reflection', '오늘의 소감', 'heart', LIMITS.reflection, { value: v.reflection, placeholder: '예) 종이컵을 쓰지 않아서 뿌듯했어요.' })
        : textField('reflection', '내일의 다짐', 'seedling', LIMITS.reflection, { value: v.reflection, placeholder: '예) 내일은 현관에 텀블러를 미리 둘 거예요.' })}
      <div class="field"><span class="field-label"><img class="ico" src="${ICON('camera')}" alt="">활동 사진 (선택)</span>
        <div class="photo-pick">
          <div class="photo-box" id="pbox"></div>
          <div class="hint" style="margin:0">얼굴·이름표가 보이지 않는 <b>텀블러 사진</b>만 올려요. 사진은 꼭 올리지 않아도 돼요.</div>
        </div>
        <input type="file" id="pfile" accept="image/*" class="sr-only" tabindex="-1">
      </div>
      <div class="set-row" style="border:0"><span>친구들에게 이야기 보여 주기 <small style="font-weight:500;color:var(--ink-soft)">(${S.st.class.feed_display === 'anon' ? '이름 없이 익명으로' : '텀블러 이름으로'})</small></span>
        <button type="button" class="switch" id="share" role="switch" aria-checked="${v.shared === undefined ? yes : !!v.shared}" aria-label="친구들에게 보여 주기"></button></div>`;
    bindCounters(detail);
    detail.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => { c.setAttribute('aria-pressed', String(c.getAttribute('aria-pressed') !== 'true')); sfx.tap(); saveDraft(); }));
    detail.querySelectorAll('textarea').forEach((t) => t.addEventListener('input', saveDraft));
    const sw = detail.querySelector('#share');
    sw.addEventListener('click', () => { sw.setAttribute('aria-checked', String(sw.getAttribute('aria-checked') !== 'true')); sfx.tap(); saveDraft(); });
    renderPhoto();
  }
  function renderPhoto(state = '') {
    const box = detail.querySelector('#pbox');
    if (!box) return;
    if (state === 'uploading') { box.innerHTML = `<span class="ph"><img class="spr bob" src="${CHAR('green_walk_02')}" alt="">올리는 중…</span>`; return; }
    if (photoId) {
      box.innerHTML = `<img class="prev" src="/api/photos/${encodeURIComponent(photoId)}" alt="내가 올린 텀블러 사진"><button type="button" class="photo-del" aria-label="사진 지우기">×</button>`;
      box.querySelector('.photo-del').addEventListener('click', (e) => { e.stopPropagation(); photoId = null; renderPhoto(); saveDraft(); });
      box.onclick = null;
    } else {
      box.innerHTML = `<button type="button" class="photo-box" style="outline:0;width:100%;height:100%"><span class="ph"><img class="ico" src="${ICON('camera')}" alt="">사진 추가</span></button>`;
      box.querySelector('button').onclick = () => detail.querySelector('#pfile').click();
    }
    const fileIn = detail.querySelector('#pfile');
    fileIn.onchange = async () => {
      const file = fileIn.files[0];
      fileIn.value = '';
      if (!file) return;
      if (!/^image\//.test(file.type) && !/\.(heic|heif|jpe?g|png|webp)$/i.test(file.name)) return toast('사진 파일만 올릴 수 있어요.', true);
      if (file.size > 25 * 1024 * 1024) return toast('사진이 너무 커요. 다른 사진을 골라 주세요.', true);
      renderPhoto('uploading');
      try {
        const data = await compressImage(file);
        const r = await api.post('/api/student/photos', { data }, { retry: true, timeout: 30000 });
        photoId = r.photo_id;
        renderPhoto(); saveDraft();
        toast('사진을 올렸어요! 기록 저장을 눌러야 함께 저장돼요.');
      } catch (er) {
        renderPhoto();
        toast(er.message || '사진을 올리지 못했어요. 사진 없이 저장해도 괜찮아요.', true, 3600);
      }
    };
  }
  sc.querySelectorAll('.choice').forEach((b) => b.addEventListener('click', () => {
    const keep = collect();
    v.status = b.dataset.s;
    if (keep.status !== v.status) { v.content = ''; v.reflection = ''; v.times = keep.times; v.shared = v.status === 'yes'; }
    sc.querySelectorAll('.choice').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    sfx.tap();
    renderDetail();
    saveDraft();
  }));
  renderDetail();
  sc.querySelector('#back').addEventListener('click', () => { if (!S.busy && !transitioning()) push(() => history.back(), { dir: 'right' }); });

  saveBtn.addEventListener('click', async () => {
    if (S.busy) return;
    const body = collect();
    sc.querySelector('.err-slot').innerHTML = '';
    if (body.status === 'yes' && !body.times.length) return errBox(sc, { message: '텀블러를 사용한 때를 하나 이상 골라 주세요.' });
    const need = body.status === 'yes' ? [['content', '실천 내용'], ['reflection', '오늘의 소감']] : [['content', '어려웠던 까닭'], ['reflection', '내일의 다짐']];
    const miss = need.find(([k]) => [...body[k]].length < 2);
    if (miss) { errBox(sc, { message: `${miss[1]}을(를) 한 문장 이상 써 주세요.` }); detail.querySelector(`#${miss[0]}`).focus(); return; }
    S.busy = true;
    saveBtn.disabled = true; saveBtn.querySelector('span').textContent = '저장 중…';
    sc.querySelector('#saveState').textContent = '서버에 저장하고 있어요…';
    try {
      const r = await api.put(`/api/student/records/${d.date}`, { ...body, base_version: rec ? rec.version : null });
      // 저장 성공을 확인한 뒤에만 연출
      try { sessionStorage.removeItem(draftKey); } catch { /* 무시 */ }
      const i = S.st.records.findIndex((x) => x.date === d.date);
      if (i >= 0) S.st.records[i] = r.record; else S.st.records.push(r.record);
      S.st.counts = r.counts;
      sc.querySelector('#saveState').textContent = `저장 완료 · ${sameDay(r.saved_at)}`;
      if (body.status === 'yes') sfx.stamp(); else sfx.sprout();
      await stampPop(ICON(body.status === 'yes' ? 'stamp_success' : 'stamp_try_again'), body.status === 'yes' ? `${idx + 1}일차 실천 완료!` : '솔직한 기록 완료! 다음에 도전해요');
      if (body.status === 'yes') sfx.save();
      S.currentIdx = idx;
      // 마지막 날 저장 → 최종 소감 열림 여부 새로 확인
      if (idx === total() - 1) { try { await refresh(); } catch { /* 다음에 */ } }
      await mosaic(() => go('main', { tab: 'map' }, { replace: true }));
      S.busy = false;
      // 3일 이상 기록하면 만족도 조사 (한 번만)
      if (S.st.counts.recorded >= 3 && !S.st.survey_done && !S.st.demo) setTimeout(() => openSurvey(), 900);
    } catch (er) {
      S.busy = false;
      saveBtn.disabled = false; saveBtn.querySelector('span').textContent = '기록 저장';
      sc.querySelector('#saveState').textContent = '아직 저장되지 않았어요. 쓴 내용은 이 기기에 임시로 남아 있어요.';
      if (er.code === 'version_conflict') {
        errBox(sc, er, async () => { await refresh(); go('daily', { idx }, { replace: true }); });
        try { sessionStorage.removeItem(draftKey); } catch { /* 무시 */ }
      } else errBox(sc, er, () => saveBtn.click());
    }
  });
};

async function compressImage(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch {
    bmp = await new Promise((res, rej) => {
      const im = new Image(); const u = URL.createObjectURL(file);
      im.onload = () => { URL.revokeObjectURL(u); res(im); }; im.onerror = () => rej(new Error('이 사진은 열 수 없어요. 다른 사진(JPG·PNG)을 골라 주세요.')); im.src = u;
    });
  }
  // 캔버스에 다시 그리면 위치 정보(EXIF)가 모두 지워집니다.
  let max = 1080, q = 0.78, out = '';
  for (let tries = 0; tries < 6; tries++) {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    const x = cv.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height);
    x.drawImage(bmp, 0, 0, cv.width, cv.height);
    out = cv.toDataURL('image/jpeg', q);
    if (out.length * 0.75 < 380 * 1024) break;
    max = Math.round(max * 0.8); q = Math.max(0.5, q - 0.08);
  }
  if (!out.startsWith('data:image/jpeg')) throw new Error('사진을 바꾸지 못했어요. 다른 사진을 골라 주세요.');
  return out;
}

// ---------------------------------------------------------------- 7. 나의 기록
function tabJournal(s) {
  const st = S.st;
  const sc = h(`<div class="scr-scroll">
    <div class="banner small"><h1>나의 기록</h1></div>
    <div class="panel">
      <p class="panel-note" style="font-size:15px"><img class="ico" src="${ICON('journal')}" alt="" style="width:22px;vertical-align:-5px"> 나의 지구 지킴이 실천 일기 (총 ${total()}일)</p>
      <div class="stamp-grid">${st.days.map((d, i) => {
        const r = recOf(d.date);
        return `<button type="button" class="stamp-cell ${d.state === 'today' ? 'today' : ''} ${r && r.status === 'yes' ? 'on' : ''}" data-i="${i}" aria-label="${i + 1}일차">
          <b>${i + 1}일차</b><img class="ico" src="${stampFor(r, d.state)}" alt=""><span>${fmtDate(d.date)}</span></button>`;
      }).join('')}</div>
      <div class="legend"><span><img class="ico" src="${ICON('stamp_success')}" alt="">실천</span><span><img class="ico" src="${ICON('stamp_try_again')}" alt="">다음에 도전</span><span><img class="ico" src="${ICON('stamp_not_recorded')}" alt="">아직 안 씀</span><span><img class="ico" src="${ICON('stamp_locked')}" alt="">열릴 날</span></div>
      <div class="tally">
        <div><span class="lb"><img class="ico" src="${ICON('seedling')}" alt="">실천하기</span><span class="val">${st.counts.yes}/${st.counts.total}일</span></div>
        <div><span class="lb"><img class="ico" src="${ICON('journal')}" alt="">기록하기</span><span class="val">${st.counts.recorded}/${st.counts.total}일</span></div>
      </div>
      ${st.counts.excused ? `<p class="panel-note">선생님이 쉬는 날로 표시한 날 ${st.counts.excused}일</p>` : ''}
    </div>
    <div id="list"></div>
  </div>`);
  s.appendChild(sc);
  const list = sc.querySelector('#list');
  const recs = st.days.map((d, i) => ({ d, i, r: recOf(d.date) })).filter((x) => x.r);
  if (!recs.length) list.appendChild(h(`<div class="card"><div class="empty"><img class="spr" src="${pose(st.me.avatar, 'write')}" alt="">아직 기록이 없어요. 모험 지도에서 첫 기록을 남겨 볼까요?</div></div>`));
  for (const { d, i, r } of recs) {
    const yes = r.status === 'yes';
    const card = h(`<article class="card" id="rec-${i}"><div class="rec">
      <div class="day"><b>${i + 1}일차</b><img class="ico" src="${stampFor(r, d.state)}" alt=""><span>${fmtDate(d.date)}</span></div>
      <div>
        ${r.status === 'excused' ? '<p>선생님이 쉬는 날로 표시했어요.</p>' : `
        ${yes && r.times.length ? `<div class="meta" style="margin:0 0 4px">${r.times.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
        <p><span class="lbl">${yes ? '실천' : '까닭'}</span>${esc(r.content)}</p>
        <p><span class="lbl">${yes ? '소감' : '다짐'}</span>${esc(r.reflection)}</p>
        ${r.photo_id ? `<img class="photo" loading="lazy" src="/api/photos/${encodeURIComponent(r.photo_id)}" alt="내 텀블러 사진">` : ''}
        <div class="meta">${r.hidden ? '<span class="tag gray">선생님이 친구 목록에서 숨김</span>' : `<span class="tag ${r.shared ? '' : 'gray'}">${r.shared ? '친구들에게 공개' : '나만 보기'}</span>`}<span>저장 ${new Date(r.updated_at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></div>
        <div class="row-btns"><button type="button" class="mini-btn" data-edit="${i}"><img class="ico" src="${ICON('pencil')}" alt="">고치기</button>
          <button type="button" class="mini-btn" data-share="${d.date}" data-on="${r.shared ? 1 : 0}">${r.shared ? '공유 끄기' : '친구에게 공유'}</button></div>`}
      </div></div></article>`);
    list.appendChild(card);
  }
  // 활동일에서 빠진 날의 기록 (보관)
  const dayset = new Set(st.days.map((d) => d.date));
  const orphan = st.records.filter((r) => !dayset.has(r.date) && r.status !== 'excused');
  if (orphan.length) {
    list.appendChild(h(`<div class="card"><p class="sec-title" style="margin-top:0"><img class="ico" src="${ICON('save')}" alt="">활동 날짜가 바뀌어 보관 중인 기록</p>
      ${orphan.map((r) => `<p style="margin:4px 0;font-size:14px"><b>${fmtDate(r.date)}</b> · ${r.status === 'yes' ? '실천' : '다음에 도전'} — ${esc(r.content)}</p>`).join('')}
      <p class="panel-note" style="text-align:left">선생님이 활동 날짜를 바꿔서 지금 모험에는 들어가지 않지만, 기록은 그대로 남아 있어요.</p></div>`));
  }
  // 약속·최종 소감
  if (st.plan) {
    list.appendChild(h(`<div class="card"><p class="sec-title" style="margin-top:0"><img class="ico" src="${ICON('earth')}" alt="">나의 지구 지킴이 약속</p>
      <div class="rec" style="grid-template-columns:1fr"><div><p><span class="lbl">이유</span>${esc(st.plan.reason)}</p><p><span class="lbl">방법</span>${esc(st.plan.method)}</p><p><span class="lbl">기억</span>${esc(st.plan.remember)}</p>
      <div class="row-btns"><button type="button" class="mini-btn" id="editPlan"><img class="ico" src="${ICON('pencil')}" alt="">약속 고치기</button></div></div></div></div>`));
  }
  if (st.reflection) {
    list.appendChild(h(`<div class="card"><p class="sec-title" style="margin-top:0"><img class="ico" src="${ICON('medal')}" alt="">최종 소감</p>
      <div class="rec" style="grid-template-columns:1fr"><div><p><span class="lbl">기억</span>${esc(st.reflection.memorable)}</p><p><span class="lbl">극복</span>${esc(st.reflection.difficulty)}</p><p><span class="lbl">약속</span>${esc(st.reflection.promise)}</p>${st.reflection.learned ? `<p><span class="lbl">배움</span>${esc(st.reflection.learned)}</p>` : ''}
      <div class="row-btns"><button type="button" class="mini-btn" id="editFinal"><img class="ico" src="${ICON('pencil')}" alt="">소감 고치기</button><button type="button" class="mini-btn" id="toComplete"><img class="ico" src="${ICON('medal')}" alt="">모험 완료 화면</button></div></div></div></div>`));
  }
  sc.querySelectorAll('.stamp-cell').forEach((b) => b.addEventListener('click', () => {
    const i = +b.dataset.i, d = st.days[i];
    if (d.state === 'future') { sfx.locked(); return toast(`${i + 1}일차는 ${fmtDate(d.date)}에 열려요.`); }
    const card = sc.querySelector(`#rec-${i}`);
    if (card) { card.scrollIntoView({ behavior: 'smooth', block: 'center' }); sparkles(root.querySelector('.fx-layer') || root, card, 4); }
    else { S.currentIdx = i; const g = root.getBoundingClientRect(), r = b.getBoundingClientRect(); iris(() => go('daily', { idx: i }), r.left - g.left + r.width / 2, r.top - g.top + r.height / 2); }
  }));
  sc.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => { S.currentIdx = +b.dataset.edit; push(() => go('daily', { idx: +b.dataset.edit }), { dir: 'left' }); }));
  sc.querySelectorAll('[data-share]').forEach((b) => b.addEventListener('click', async () => {
    const on = b.dataset.on !== '1';
    b.disabled = true;
    try {
      await api.patch(`/api/student/records/${b.dataset.share}/share`, { shared: on });
      const r = recOf(b.dataset.share); if (r) r.shared = on;
      toast(on ? '친구들에게 공유했어요.' : '이제 나만 볼 수 있어요.');
      go('main', { tab: 'journal' }, { replace: true });
    } catch (er) { toast(er.message, true); b.disabled = false; }
  }));
  const ep = sc.querySelector('#editPlan'); ep && ep.addEventListener('click', () => go('plan', {}));
  const ef = sc.querySelector('#editFinal'); ef && ef.addEventListener('click', () => go('final'));
  const tc = sc.querySelector('#toComplete'); tc && tc.addEventListener('click', () => curtain(() => go('complete')));
}

// ---------------------------------------------------------------- 8. 친구들
function tabFriends(s) {
  const st = S.st;
  const label = st.class.feed_display === 'anon' ? '(익명으로 공유돼요!)' : '(텀블러 이름으로 공유돼요!)';
  const open = st.days.map((d, i) => ({ d, i })).filter((x) => x.d.state !== 'future' && !st.demo || st.demo);
  const sc = h(`<div class="scr-scroll">
    <div class="banner small"><h1>친구들의 이야기</h1></div>
    <div class="panel" id="fp">
      <p class="panel-note" style="font-size:15px"><img class="ico" src="${ICON('friends')}" alt="" style="width:24px;vertical-align:-6px"> 우리 반 친구들의 지구 지킴이 실천 이야기<br>${label}</p>
      <div class="filter-row" role="group" aria-label="날짜 고르기">
        <button type="button" class="chip" data-d="" aria-pressed="${!S.feedDate}">최신순</button>
        ${open.map(({ d, i }) => `<button type="button" class="chip" data-d="${d.date}" aria-pressed="${S.feedDate === d.date}">${i + 1}일차</button>`).join('')}
      </div>
      <div id="status" class="panel-note"></div>
      <div id="posts"><div class="empty">불러오는 중…</div></div>
      <div class="pager" id="pager" hidden>
        <button type="button" class="btn slim" id="prev"><img class="ico" src="${ICON('arrow_back')}" alt=""><span>이전</span></button>
        <span class="num" id="pnum">1 / 1</span>
        <button type="button" class="btn slim" id="next"><span>다음</span><img class="ico" src="${ICON('arrow_next')}" alt=""></button>
      </div>
      <p class="panel-note" style="font-size:13px">응원 하트는 이야기마다 한 번씩 누를 수 있어요. 순위는 없어요!</p>
    </div>
  </div>`);
  s.appendChild(sc);
  sc.querySelectorAll('.filter-row .chip').forEach((c) => c.addEventListener('click', () => {
    S.feedDate = c.dataset.d; S.feedPage = 0; sfx.tap();
    sc.querySelectorAll('.filter-row .chip').forEach((x) => x.setAttribute('aria-pressed', String(x === c)));
    load();
  }));
  sc.querySelector('#prev').addEventListener('click', () => { if (S.feedPage > 0) { S.feedPage--; load(); } });
  sc.querySelector('#next').addEventListener('click', () => { S.feedPage++; load(); });
  async function load() {
    const box = sc.querySelector('#posts');
    box.innerHTML = '<div class="empty">불러오는 중…</div>';
    try {
      const q = new URLSearchParams({ page: S.feedPage });
      if (S.feedDate) q.set('date', S.feedDate);
      const f = await api.get(`/api/student/feed?${q}`);
      if (S.feedPage >= f.pages && f.pages > 0 && S.feedPage > 0) { S.feedPage = f.pages - 1; return load(); }
      sc.querySelector('#status').textContent = f.is_activity_day ? `오늘 ${f.today_recorded}명의 친구가 기록을 남겼어요.` : '';
      box.innerHTML = '';
      if (!f.posts.length) box.appendChild(h(`<div class="empty"><img class="spr" src="${CHAR('green_think')}" alt="">아직 공유된 이야기가 없어요.<br>내 이야기를 먼저 들려줄까요?</div>`));
      const now = Date.now();
      for (const p of f.posts) {
        const di = dayOf(p.date);
        const card = h(`<article class="card"><div class="post">
          <div class="ava"><img class="spr" src="${CHAR(`${p.avatar}_idle`)}" alt=""></div>
          <div>
            <div class="who"><b>${esc(p.author)} <img class="ico" src="${ICON(p.status === 'yes' ? 'seedling' : 'star')}" alt="" style="width:18px;vertical-align:-3px"></b><time>${relTime(p.at, now)}</time></div>
            <div class="meta" style="margin:0 0 2px"><span class="tag">${di >= 0 ? `${di + 1}일차` : fmtDate(p.date)}</span>${p.status === 'yes' ? '<span class="tag">실천 이야기</span>' : '<span class="tag gray">다짐 이야기</span>'}${p.mine ? '<span class="tag gray">내 이야기</span>' : ''}</div>
            <p>${esc(p.content)}</p>
            <p style="color:var(--ink-soft)">${esc(p.reflection)}</p>
            ${p.photo_id ? `<img class="photo" style="width:100%;max-height:200px;object-fit:cover;box-shadow:0 0 0 3px var(--forest);margin:4px 0" loading="lazy" src="/api/photos/${encodeURIComponent(p.photo_id)}" alt="친구의 텀블러 사진">` : ''}
            <button type="button" class="heart" aria-pressed="${p.liked}" ${p.mine ? 'disabled' : ''} aria-label="응원해요"><img class="ico" src="${ICON('heart')}" alt="">응원해요! <b>${p.hearts}</b></button>
          </div></div></article>`);
        const hb = card.querySelector('.heart');
        if (!p.mine) hb.addEventListener('click', async () => {
          hb.disabled = true;
          try {
            const r = await api.post(`/api/student/hearts/${p.id}`, {}, { retry: false });
            hb.setAttribute('aria-pressed', String(r.liked));
            hb.querySelector('b').textContent = r.hearts;
            if (r.liked) sfx.heart();
          } catch (er) { toast(er.message, true); }
          hb.disabled = false;
        });
        box.appendChild(card);
      }
      const pg = sc.querySelector('#pager');
      pg.hidden = f.pages <= 1;
      sc.querySelector('#pnum').textContent = `${S.feedPage + 1} / ${f.pages}`;
      sc.querySelector('#prev').disabled = S.feedPage === 0;
      sc.querySelector('#next').disabled = S.feedPage >= f.pages - 1;
    } catch (er) {
      box.innerHTML = '';
      const m = h('<div class="msg err"></div>'); m.textContent = er.message;
      const b = h('<button type="button" class="btn slim"><span>다시 불러오기</span></button>'); b.onclick = load;
      m.appendChild(b); box.appendChild(m);
    }
  }
  load();
}

// ---------------------------------------------------------------- 9. 우리 반 정원
function tabGarden(s) {
  const sc = h(`<div class="scr-scroll">
    <div class="scene-block garden">
      <div class="banner small"><h1>우리 반<br>지구 지킴이 정원</h1></div>
      <div class="ribbon cream" style="font-size:14px">우리 반의 에코 실천이 모여<br>지구를 푸르게 만드는 특별한 정원이에요!</div>
      <div id="gs" style="min-height:330px"></div>
    </div>
    <div id="g"><div class="empty" style="color:#fff">정원을 둘러보는 중…</div></div>
  </div>`);
  s.appendChild(sc);
  (async () => {
    const box = sc.querySelector('#g');
    try {
      const g = await api.get('/api/student/garden');
      const stage = gardenStage(g.percent);
      const treeW = [0, 110, 170, 240, 320][stage];
      const leaves = Math.round(g.percent / 10);
      const stageHtml = `
        <div class="garden-stage">
          <div class="ground"></div>
          ${stage >= 3 ? `<img class="sparkle world" src="${A('world/sparkles.png')}" style="left:14%;top:16%" alt=""><img class="sparkle world" src="${A('world/sparkles.png')}" style="right:12%;top:28%;animation-delay:.8s" alt="">` : ''}
          ${stage >= 2 ? `<img class="world" src="${A('world/flowers.png')}" style="position:absolute;left:4%;bottom:24px;width:86px" alt="">` : ''}
          ${stage >= 4 ? `<img class="world" src="${A('world/flowers.png')}" style="position:absolute;right:4%;bottom:30px;width:86px" alt="">` : ''}
          <img class="tree world grow" src="${A(`world/tree_stage_${stage}_${['', 'seedling', 'young', 'medium', 'mature'][stage]}.png`)}" style="width:${treeW}px" alt="${STAGE_NAMES[stage]}">
          <img class="friend spr" src="${CHAR('pink_idle')}" style="left:2%" alt="">
          <img class="friend spr bob" src="${CHAR(`${S.st.me.avatar || 'green'}_idle`)}" style="left:20%;bottom:2px;width:100px;z-index:2" alt="">
          <img class="friend spr" src="${CHAR('blue_idle')}" style="right:2%" alt="">
        </div>`;
      sc.querySelector('#gs').outerHTML = stageHtml;
      box.innerHTML = `
        <div class="panel" style="margin-top:-10px">
          <p class="q-title" style="margin:0">지금 우리 정원: <b>${STAGE_NAMES[stage]}</b></p>
          <div class="tally wide">
            <div><span class="lb"><img class="ico" src="${ICON('seedling')}" alt="">우리 반 실천 횟수</span><span class="val">${g.yes_total}회</span></div>
            <div><span class="lb"><img class="ico" src="${ICON('friends')}" alt="">참여한 친구</span><span class="val">${g.participants}명</span></div>
          </div>
          <p class="sec-title" style="justify-content:center;margin:8px 0 0"><img class="ico" src="${ICON('leaf')}" alt="">우리 반 정원 성장도<img class="ico" src="${ICON('leaf')}" alt="" style="transform:scaleX(-1)"></p>
          <div class="leafbar"><div class="bar" role="img" aria-label="성장도 ${g.percent}%">${Array.from({ length: 10 }, (_, i) => `<img class="ico ${i < leaves ? '' : 'off'}" src="${ICON('leaf')}" alt="">`).join('')}</div><span class="pct">${g.percent}%</span></div>
          <p class="panel-note" style="font-size:13px;text-align:left">성장도 = 우리 반이 실천한 날을 모두 더한 수 ÷ (친구 ${g.students}명 × ${g.total_days}일${g.excused ? ` − 쉬는 날 ${g.excused}` : ''}) 이에요. 아직 오지 않은 날까지 포함한 <b>전체 ${g.total_days}일 목표</b>와 비교한 값이고, 실제로 줄인 컵 개수와는 달라요.</p>
          <p class="sec-title"><img class="ico" src="${ICON('calendar')}" alt="">날마다 실천한 친구 수</p>
          <div class="mini-bars">${g.per_day.map((d) => `<div class="${d.date > g.today ? 'future' : ''}" style="height:${g.students ? Math.max(3, (d.yes / g.students) * 100) : 3}%" title="${fmtDate(d.date)} ${d.yes}명"></div>`).join('')}</div>
          <div class="mini-x">${g.per_day.map((d, i) => `<span>${g.per_day.length > 12 ? (i % 5 === 0 ? i + 1 : '') : i + 1}</span>`).join('')}</div>
          <p class="who-line" style="margin-top:12px"><img class="ico" src="${ICON('heart')}" alt="" style="width:24px;vertical-align:-5px"> 내가 정원에 보탠 실천: ${g.mine}회</p>
        </div>`;
    } catch (er) {
      box.innerHTML = '';
      const m = h('<div class="msg err"></div>'); m.textContent = er.message; box.appendChild(m);
    }
  })();
}

// ================================================================= 10. 최종 소감
routes.final = () => {
  if (!S.st.final_open) { toast('최종 소감은 마지막 활동일부터 쓸 수 있어요.'); return go('main', { tab: 'map' }, { replace: true }); }
  const s = screen('final', BG('garden_empty'));
  const r = S.st.reflection || {};
  const sc = h(`<div class="scr-scroll">
    <div class="topbar" style="padding-top:0"><button type="button" class="icon-btn" id="back" aria-label="뒤로"><img class="ico" src="${ICON('arrow_back')}" alt=""></button><div class="ttl"></div><div class="spacer"></div></div>
    <div class="peek"><img class="spr" src="${pose(S.st.me.avatar, 'think')}" alt=""></div>
    <div class="panel">
      <h2 class="panel-title">${total()}일간의 모험을<br>돌아봐요</h2>
      <div class="stamp-grid">${S.st.days.map((d, i) => `<div class="stamp-cell ${recOf(d.date)?.status === 'yes' ? 'on' : ''}"><b>${i + 1}일차</b><img class="ico" src="${stampFor(recOf(d.date), d.state)}" alt=""></div>`).join('')}</div>
      ${textField('memorable', '이 모험을 하며 가장 기억에 남는 실천은 무엇인가요?', 'seedling', LIMITS.finalField, { value: r.memorable, placeholder: '여기에 생각을 적어 보세요.' })}
      ${textField('difficulty', '어려웠던 점은 무엇이고, 어떻게 해결했나요?', 'star', LIMITS.finalField, { value: r.difficulty, placeholder: '여기에 생각을 적어 보세요.' })}
      ${textField('promise', '앞으로 지구를 위해 어떤 노력을 이어 가고 싶나요?', 'heart', LIMITS.finalField, { value: r.promise, placeholder: '여기에 생각을 적어 보세요.' })}
      ${textField('learned', '친구들의 이야기에서 배운 점이 있나요? (선택)', 'friends', LIMITS.finalField, { value: r.learned, placeholder: '친구의 좋은 아이디어를 적어도 좋아요.' })}
      <div class="err-slot"></div>
      <div class="btn-col"><button type="button" class="btn green" id="ok"><img class="ico" src="${ICON('seedling')}" alt=""><span>마무리하기</span></button></div>
    </div>
  </div>`);
  s.appendChild(sc);
  bindCounters(sc);
  sc.querySelector('#back').addEventListener('click', () => history.back());
  sc.querySelector('#ok').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const body = Object.fromEntries(['memorable', 'difficulty', 'promise', 'learned'].map((k) => [k, sc.querySelector(`#${k}`).value.trim()]));
    const miss = [['memorable', '기억에 남는 실천'], ['difficulty', '어려웠던 점과 해결 방법'], ['promise', '앞으로의 약속']].find(([k]) => [...body[k]].length < 2);
    if (miss) { errBox(sc, { message: `${miss[1]}을(를) 한 문장 이상 써 주세요.` }); sc.querySelector(`#${miss[0]}`).focus(); return; }
    btn.disabled = true; btn.querySelector('span').textContent = '저장 중…';
    try {
      const res = await api.put('/api/student/reflection', body);
      S.st.reflection = res.reflection;
      sfx.fanfare();
      await curtain(() => go('complete', { fresh: true }, { replace: true }));
    } catch (er) { errBox(sc, er, () => btn.click()); btn.disabled = false; btn.querySelector('span').textContent = '마무리하기'; }
  });
};

// ================================================================= 11. 모험 완료
routes.complete = ({ fresh } = {}) => {
  if (!S.st.reflection) return go('main', { tab: 'map' }, { replace: true });
  const st = S.st;
  const s = screen('complete', BG('celebration_podium'));
  const sc = h(`<div class="scr-scroll">
    <div class="scene-block podium">
      <div class="topbar" style="padding-top:0"><button type="button" class="icon-btn" id="home" aria-label="모험 지도로"><img class="ico" src="${ICON('map_flag')}" alt=""></button><div class="ttl"></div><div class="spacer"></div></div>
      <div class="banner"><h1>지구 지킴이<br>모험 완료!</h1></div>
      <div class="complete-stage"><div class="podium"></div>
        <img class="hero spr" src="${pose(st.me.avatar, 'medal')}" alt="메달을 든 텀블러">
        ${st.me.avatar && st.me.avatar !== 'green' ? `<img class="medal ico" src="${ICON('medal')}" alt="">` : ''}
      </div>
    </div>
    <div class="panel" style="margin-top:-14px">
      <div class="tally">
        <div><span class="lb"><img class="ico" src="${ICON('seedling')}" alt="">실천하기</span><span class="val">${st.counts.yes}/${st.counts.total}일</span></div>
        <div><span class="lb"><img class="ico" src="${ICON('journal')}" alt="">기록하기</span><span class="val">${st.counts.recorded}/${st.counts.total}일</span></div>
      </div>
      <p class="who-line"><img class="ico" src="${ICON('check')}" alt="" style="width:22px;vertical-align:-4px"> 최종 소감 완료</p>
      <p class="panel-note">실천한 날도, 솔직하게 '다음에 도전!'을 적은 날도 모두 소중한 모험이었어요. ${esc(st.me.alias || '')}의 약속을 앞으로도 이어 가요!</p>
      <div class="set-row"><span>인증서에 내 이름 넣기<br><small style="font-weight:500;color:var(--ink-soft)">끄면 텀블러 이름으로 나와요</small></span><button type="button" class="switch" id="nm" role="switch" aria-checked="false" aria-label="인증서에 이름 넣기"></button></div>
      <img id="certPrev" class="cert-preview" alt="지구 지킴이 인증서 미리보기" hidden>
      <div class="btn-col">
        <button type="button" class="btn" id="save"><img class="ico" src="${ICON('save')}" alt=""><span>인증서 저장</span></button>
        <div class="btn-row" style="margin:0">
          <button type="button" class="btn slim green" id="print"><span>인쇄하기</span></button>
          <button type="button" class="btn slim green" id="journal"><span>기록 보기</span></button>
        </div>
      </div>
    </div>
  </div>`);
  s.appendChild(sc);
  const nm = sc.querySelector('#nm');
  let cv = null;
  const make = async () => {
    const days = st.days;
    cv = await drawCertificate({
      name: st.me.name, alias: st.me.alias, avatar: st.me.avatar, className: st.class.name, title: st.class.title || DEFAULT_TITLE,
      start: days[0].date, end: days[days.length - 1].date, total: st.counts.total, yes: st.counts.yes, recorded: st.counts.recorded,
      promise: st.reflection.promise, showName: nm.getAttribute('aria-checked') === 'true', issued: st.real_today || st.today,
    });
    const img = sc.querySelector('#certPrev');
    img.src = cv.toDataURL('image/png'); img.hidden = false;
  };
  make();
  nm.addEventListener('click', () => { nm.setAttribute('aria-checked', String(nm.getAttribute('aria-checked') !== 'true')); sfx.tap(); make(); });
  sc.querySelector('#save').addEventListener('click', async () => { if (!cv) await make(); await downloadCanvas(cv, `지구지킴이_인증서_${st.me.alias || st.me.number}.png`); toast('인증서를 저장했어요! (휴대폰은 사진을 길게 눌러 저장할 수도 있어요)', false, 3600); });
  sc.querySelector('#print').addEventListener('click', async () => { if (!cv) await make(); printImages([cv.toDataURL('image/png')]); });
  sc.querySelector('#journal').addEventListener('click', () => go('main', { tab: 'journal' }, { replace: true }));
  sc.querySelector('#home').addEventListener('click', () => { S.introWalk = true; silhouette(() => go('main', { tab: 'map' }, { replace: true }), { avatar: st.me.avatar }); });
};

// ---------------------------------------------------------------- 만족도 조사 (학생)
function openSurvey() {
  const sv = SURVEYS.student;
  const ans = [];
  const p = h(`<div class="panel"><h2 class="panel-title" style="font-size:22px">${sv.title}</h2><p class="panel-note">${sv.intro}</p>
    ${sv.questions.map((q, i) => `<div class="field"><span class="field-label">${i + 1}. ${esc(q)}</span><div class="chips survey-scale" data-q="${i}">${[['5', '아주 그래요'], ['4', '그래요'], ['3', '보통'], ['2', '아니요'], ['1', '전혀 아니요']].map(([v, l]) => `<button type="button" class="chip" data-v="${v}" aria-pressed="false">${l}</button>`).join('')}</div></div>`).join('')}
    ${textField('svc', sv.commentLabel, 'pencil', 300, { rows: 2 })}
    <div class="err-slot"></div>
    <div class="btn-col"><button type="button" class="btn" id="svok"><span>보내기</span></button><button type="button" class="link-btn" id="svno" style="color:var(--forest);text-shadow:none">다음에 할게요</button></div></div>`);
  const close = modal(p);
  bindCounters(p);
  p.querySelectorAll('.chips').forEach((row) => row.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => {
    ans[+row.dataset.q] = +c.dataset.v;
    row.querySelectorAll('.chip').forEach((x) => x.setAttribute('aria-pressed', String(x === c)));
  })));
  p.querySelector('#svno').addEventListener('click', close);
  p.querySelector('#svok').addEventListener('click', async () => {
    if (sv.questions.some((_, i) => !ans[i])) return errBox(p, { message: '모든 질문에 답해 주세요.' });
    try {
      await api.post('/api/student/survey', { answers: ans, comment: p.querySelector('#svc').value }, { retry: true });
      S.st.survey_done = true; close(); toast('고마워요! 더 재미있는 모험을 만드는 데 쓸게요.');
    } catch (er) { errBox(p, er); }
  });
}

// ---------------------------------------------------------------- 설정
function openSettings() {
  const st = audio.state;
  const p = h(`<div class="panel">
    <h2 class="panel-title" style="font-size:22px">설정</h2>
    <p class="who-line">${esc(S.st.class.name)} · ${S.st.me.number ? `${S.st.me.number}번 ` : ''}${esc(S.st.me.name)}</p>
    <div class="set-row"><span>효과음·소리</span><button type="button" class="switch" id="sSnd" role="switch" aria-checked="${!st.muted}" aria-label="소리"></button></div>
    <div class="set-row"><span>배경 음악</span><button type="button" class="switch" id="sBgm" role="switch" aria-checked="${st.bgm}" aria-label="배경 음악"></button></div>
    <div class="set-row"><span>화면 전환 효과</span><button type="button" class="switch" id="sFx" role="switch" aria-checked="${fxEnabled()}" aria-label="화면 전환 효과"></button></div>
    <div class="set-row" style="display:block"><label for="sVol">소리 크기</label><input type="range" id="sVol" min="0" max="1" step="0.1" value="${st.volume}"></div>
    <div class="btn-col">
      <button type="button" class="btn slim" id="sChar"><img class="ico" src="${ICON('tumbler')}" alt=""><span>텀블러 친구 바꾸기</span></button>
      <button type="button" class="btn slim" id="sPlan"><img class="ico" src="${ICON('earth')}" alt=""><span>나의 약속 보기·고치기</span></button>
      <button type="button" class="btn slim green" id="sOut"><img class="ico" src="${ICON('exit')}" alt=""><span>나가기 (로그아웃)</span></button>
      <button type="button" class="link-btn" id="sClose" style="color:var(--forest);text-shadow:none">닫기</button>
    </div></div>`);
  const close = modal(p);
  p.querySelector('#sSnd').addEventListener('click', (e) => { unlockAudio(); audio.setMuted(audio.state.muted ? false : true); e.currentTarget.setAttribute('aria-checked', String(!audio.state.muted)); sfx.tap(); });
  p.querySelector('#sBgm').addEventListener('click', (e) => { unlockAudio(); audio.setBgm(!audio.state.bgm); e.currentTarget.setAttribute('aria-checked', String(audio.state.bgm)); });
  p.querySelector('#sFx').addEventListener('click', (e) => { setFxEnabled(!fxEnabled()); e.currentTarget.setAttribute('aria-checked', String(fxEnabled())); sfx.tap(); });
  p.querySelector('#sVol').addEventListener('input', (e) => { audio.setVolume(+e.target.value); });
  p.querySelector('#sVol').addEventListener('change', () => sfx.tap());
  p.querySelector('#sChar').addEventListener('click', () => { close(); go('character', {}); });
  p.querySelector('#sPlan').addEventListener('click', () => { close(); go('plan', {}); });
  p.querySelector('#sClose').addEventListener('click', close);
  p.querySelector('#sOut').addEventListener('click', () => { close(); confirmLogout(); });
}

// ================================================================= 시작
export async function startGame(el) {
  root = el;
  document.body.classList.add('game-body');
  api.onAuthLost = () => {
    if (!S.st) return;
    S.st = null;
    toast('입장 시간이 지났어요. 다시 입장해 주세요.', true, 3200);
    go('entry', {}, { replace: true });
  };
  const off = h('<div class="offline" hidden>인터넷이 끊겼어요. 연결되면 다시 저장해 주세요.</div>');
  root.parentElement.appendChild(off);
  const upd = () => { off.hidden = navigator.onLine; };
  window.addEventListener('online', upd); window.addEventListener('offline', upd); upd();
  document.addEventListener('pointerdown', unlockAudio, { once: true });
  root.addEventListener('click', (e) => { if (e.target.closest('.btn, .chip, .tab, .choice')) unlockAudio(); }, true);
  loading(true, '모험 준비 중…');
  try { await refresh(); } catch { S.st = null; }
  loading(false);
  history.replaceState({ g: 'start', p: {} }, '');
  let home = false;
  try { home = sessionStorage.getItem('tc_home') === '1'; sessionStorage.removeItem('tc_home'); } catch { /* 무시 */ }
  if (S.st && !home) nextScreenAfterLogin(); else routes.start({});
}
