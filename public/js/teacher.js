// 교사 관리실: 학급 만들기·로그인, 현황표, 명단, 활동 기간(1~30일), 기록 확인, 내보내기, 설정
import { api, esc } from './api.js';
import {
  REGIONS, MIN_DAYS, MAX_DAYS, MAX_STUDENTS, generateDates, fmtDate, isDate, addDays, kstDate, SURVEYS, DEFAULT_TITLE, gardenStage, STAGE_NAMES,
} from './shared.js';
import { drawCertificate } from './cert.js';

let root;
const T = { data: null, tab: 'home' };
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const STAMP = { yes: '<img src="/assets/icons/stamp_success.png" alt="">', no: '<img src="/assets/icons/stamp_try_again.png" alt="">' };
const ST = { yes: ['✔', 'yes', '실천'], no: ['△', 'no', '다음에 도전'], excused: ['결', 'exc', '결석·쉬는 날'] };

function msg(el, text, kind = 'err') {
  el.innerHTML = '';
  if (!text) return;
  const m = h(`<div class="t-msg ${kind}" role="${kind === 'err' ? 'alert' : 'status'}"></div>`);
  m.textContent = text;
  el.appendChild(m);
}
function modal(html) {
  const b = h(`<div class="t-modal-back"><div class="t-modal" role="dialog" aria-modal="true">${html}<div class="t-row" style="justify-content:flex-end"><button class="t-btn" data-close>닫기</button></div></div></div>`);
  document.body.appendChild(b);
  const close = () => b.remove();
  b.addEventListener('click', (e) => { if (e.target === b || e.target.closest('[data-close]')) close(); });
  return { el: b.querySelector('.t-modal'), close };
}
function download(name, text, type = 'text/csv;charset=utf-8') {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const toCsv = (rows) => '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
const stamp = () => kstDate(Date.now()).replace(/-/g, '');
const joinUrl = (code) => `${location.origin}/?code=${encodeURIComponent(code)}`;
function qrSvg(text, cell = 6) {
  if (typeof window.qrcode !== 'function') return '<p class="t-help">QR을 불러오는 중이에요. 잠시 뒤 다시 열어 주세요.</p>';
  const q = window.qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: cell, margin: 2, scalable: true });
}
function showQrBig(code) {
  const m = modal(`<div style="text-align:center"><h2 class="no-ico" style="justify-content:center">용기내 챌린지 입장</h2>
    <p style="font-size:20px;margin:0 0 8px">반 코드 <b style="font-family:Galmuri11,monospace;font-size:34px;letter-spacing:3px;background:#ffd21f;padding:2px 10px">${esc(code)}</b></p>
    <div style="width:min(70vh,92%);margin:0 auto">${qrSvg(joinUrl(code), 10)}</div>
    <p class="t-help" style="font-size:15px">휴대폰 카메라로 비추면 바로 우리 반 입장 화면이 열려요 · ${esc(joinUrl(code))}</p></div>`);
  m.el.style.maxWidth = '900px';
}

// ================================================================= 입장 (내 학급 관리 / 새 학급 만들기)
function renderEntry(mode = 'login') {
  root.innerHTML = '';
  const w = h(`<div class="t-scene"><div class="t-entry">
    <div class="logo"><img class="mark" src="/assets/logo.png" alt="용기내 챌린지"><h1>선생님 관리실</h1><span class="ribbon">학급마다 따로 운영돼요 · 다른 학급의 정보는 볼 수 없어요</span></div>
    <div class="t-tabs2" role="tablist"><button type="button" data-m="login" aria-pressed="${mode === 'login'}"><img src="/assets/icons/home_school.png" alt="">내 학급 관리</button><button type="button" data-m="new" aria-pressed="${mode === 'new'}"><img src="/assets/icons/seedling.png" alt="">새 학급 만들기</button></div>
    <div style="position:relative"><img class="buddy l" src="/assets/characters/green_write.png" alt=""><img class="buddy r" src="/assets/characters/pink_idle.png" alt=""><div class="t-card" id="box"></div></div>
    <div class="t-card t-try">
      <h2 style="--ico:url(/assets/icons/star.png)">먼저 둘러보기 <small>(비밀번호 없이 바로)</small></h2>
      <p class="t-help">학생 12명의 약속·날짜별 기록·응원 하트·정원 성장이 미리 채워진 <b>예시 학급</b>을 열어 봐요. 마음껏 눌러도 다른 학급에 영향이 없고, 6시간 뒤 저절로 지워져요.</p>
      <div class="t-try-grid">
        <button type="button" class="t-try-opt" id="exT"><img src="/assets/icons/home_school.png" alt=""><b>선생님 화면 예시</b><span>현황표·명단·기록 보기·인증서까지</span></button>
        <button type="button" class="t-try-opt" id="exS"><img src="/assets/characters/green_wave.png" alt=""><b>학생 화면 예시</b><span>모험 지도·오늘 기록 쓰기·친구들·정원</span></button>
      </div><div id="exM"></div>
    </div>
    <nav class="t-foot-links"><a href="/"><img src="/assets/icons/arrow_back.png" alt="">첫 화면으로</a><a href="/admin"><img src="/assets/icons/medal.png" alt="">전체 관리자</a></nav>
  </div></div>`);
  root.appendChild(w);
  w.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => renderEntry(b.dataset.m)));
  const box = w.querySelector('#box');
  const exM = w.querySelector('#exM');
  w.querySelector('#exT').addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try { await api.post('/api/sample/teacher', {}); await loadDash('home'); }
    catch (er) { msg(exM, er.message); e.currentTarget.disabled = false; }
  });
  w.querySelector('#exS').addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try { await api.post('/api/sample/student', {}); window.tcGo('/'); }
    catch (er) { msg(exM, er.message); e.currentTarget.disabled = false; }
  });
  if (mode === 'login') {
    box.innerHTML = `<form id="f"><h2 style="--ico:url(/assets/icons/lock.png)">우리 반 관리실 열기</h2>
      <label class="t-lb" for="code">학급 코드</label><input class="t-in" id="code" autocapitalize="characters" autocomplete="username" required>
      <label class="t-lb" for="pw">선생님 비밀번호</label><input class="t-in" id="pw" type="password" autocomplete="current-password" required>
      <div id="m"></div><div class="t-row" style="justify-content:center"><button class="t-btn pri" type="submit" style="min-width:220px"><span>관리실 들어가기 ▶</span></button></div></form>`;
    box.querySelector('#f').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api.post('/api/teacher/class-login', { code: box.querySelector('#code').value, password: box.querySelector('#pw').value });
        await loadDash();
      } catch (er) { msg(box.querySelector('#m'), er.message); }
    });
    return;
  }
  let school = null;
  box.innerHTML = `<form id="f"><h2 style="--ico:url(/assets/icons/seedling.png)">새 학급 만들기</h2>
    <label class="t-lb">학교 찾기 (나이스 학교 정보)</label>
    <div class="t-row" style="flex-wrap:nowrap"><select class="t-in" id="rg" style="width:110px">${REGIONS.map(([c, n]) => `<option value="${c}">${n}</option>`).join('')}</select>
      <input class="t-in" id="q" placeholder="예) 행복초등학교"><button type="button" class="t-btn yel" id="sbtn"><span>검색</span></button></div>
    <div id="sl"></div>
    <p class="t-help" id="picked">검색이 안 되면 학교 이름을 직접 적어도 돼요.</p>
    <label class="t-lb" for="cn">학급 이름</label><input class="t-in" id="cn" maxlength="40" placeholder="예) 4학년 4반 사랑가득반" required>
    <label class="t-lb" for="cc">학급 코드 (학생이 입장할 때 쓰는 코드, 영어·숫자 4~12자 · 나중에 바꿀 수 있어요)</label><input class="t-in" id="cc" maxlength="12" placeholder="예) GREEN44 (비우면 자동)" autocapitalize="characters">
    <label class="t-lb" for="pw">선생님 비밀번호 (6자 이상)</label><input class="t-in" id="pw" type="password" autocomplete="new-password" required>
    <label class="t-lb" for="pw2">비밀번호 확인</label><input class="t-in" id="pw2" type="password" autocomplete="new-password" required>
    <p class="t-help">학급 코드 + 비밀번호로 언제든 관리실에 들어올 수 있어요. 비밀번호는 서버에 암호화되어 저장되며 되찾을 수 없으니 꼭 기억해 주세요.</p>
    <div id="m"></div><div class="t-row" style="justify-content:center"><button class="t-btn pri" type="submit" style="min-width:220px"><span>학급 만들기 ▶</span></button></div></form>`;
  const sl = box.querySelector('#sl');
  box.querySelector('#cc').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
  async function search() {
    const q = box.querySelector('#q').value.trim();
    if (q.length < 2) return msg(sl, '학교 이름을 두 글자 이상 넣어 주세요.');
    sl.innerHTML = '<p class="t-help">찾는 중…</p>';
    try {
      const r = await api.get(`/api/schools?q=${encodeURIComponent(q)}&region=${box.querySelector('#rg').value}`);
      if (!r.schools.length) { sl.innerHTML = '<p class="t-help">검색 결과가 없어요. 이름을 직접 적고 그대로 진행해도 돼요.</p>'; school = { name: q }; return; }
      sl.innerHTML = `<div class="school-list">${r.schools.map((s, i) => `<button type="button" data-i="${i}">${esc(s.name)} <small>${esc(s.region_name)} ${esc(s.address)} · ${esc(s.kind)}</small></button>`).join('')}</div>`;
      sl.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
        school = r.schools[+b.dataset.i];
        sl.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        box.querySelector('#picked').textContent = `선택한 학교: ${school.name} (${school.region_name})`;
      }));
    } catch (er) { msg(sl, er.message, 'info'); school = { name: q }; }
  }
  box.querySelector('#sbtn').addEventListener('click', search);
  box.querySelector('#q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
  box.querySelector('#f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = box.querySelector('#q').value.trim();
    const sch = school || (q ? { name: q } : null);
    if (!sch) return msg(box.querySelector('#m'), '학교를 검색해서 고르거나 이름을 적어 주세요.');
    try {
      const r = await api.post('/api/teacher/register-class', {
        school: sch, class_name: box.querySelector('#cn').value, code: box.querySelector('#cc').value,
        password: box.querySelector('#pw').value, password2: box.querySelector('#pw2').value,
      });
      await loadDash();
      const m = modal(`<h2 style="--ico:url(/assets/icons/star.png)">학급을 만들었어요!</h2>
        <p>학급 코드: <b style="font-family:Galmuri11;font-size:22px">${esc(r.code)}</b></p>
        <ol><li><b>학생 명단</b>에서 번호·이름을 붙여 넣어 주세요.</li><li><b>활동 기간</b>에서 시작일과 실천 일수를 정해 주세요. (지금은 다음 평일부터 5일로 되어 있어요)</li><li><b>현황</b> 맨 위의 반 코드·QR을 학생들에게 보여 주세요. 반 코드는 언제든 바꿀 수 있어요.</li></ol>`);
      void m;
    } catch (er) { msg(box.querySelector('#m'), er.message); }
  });
}

// ================================================================= 대시보드
async function loadDash(tab) {
  T.data = await api.get('/api/teacher/overview', { noAuthHook: true });
  renderDash(tab || T.tab);
}
const NAV = [['home', '현황', 'home_school'], ['students', '학생 명단', 'friends'], ['days', '활동 기간', 'calendar'], ['records', '기록 보기', 'journal'], ['export', '내보내기·인쇄', 'save'], ['settings', '설정', 'settings']];
function renderDash(tab = 'home') {
  T.tab = tab;
  const d = T.data;
  root.innerHTML = '';
  root.appendChild(h(`<header class="t-top"><img class="mark" src="/assets/logo_icon.png" alt=""><h1>${esc(d.class.name)}<small>${esc(d.class.school || '')} · 용기내 챌린지 관리실</small></h1>
    <span class="codebox">반 코드 <span class="code">${esc(d.class.code)}</span></span>
    <span class="t-acts"><button class="t-btn sm" id="copy"><img src="/assets/icons/pencil.png" alt="">안내 문구 복사</button><button class="t-btn sm" id="out"><img src="/assets/icons/exit.png" alt="">로그아웃</button></span></header>`));
  root.appendChild(h(`<div class="t-navbar"><nav class="t-nav">${NAV.map(([id, l, ic]) => `<button data-t="${id}" ${id === tab ? 'aria-current="page"' : ''}><img src="/assets/icons/${ic}.png" alt="">${l}</button>`).join('')}</nav></div>`));
  const wrap = h(`<div class="t-wrap">${d.class.sample ? `<div class="t-msg info t-sample">지금은 <b>예시 학급</b>이에요. 무엇이든 눌러 보고 바꿔 봐도 괜찮아요. (${new Date(d.class.sample_expires_at).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })}쯤 저절로 지워져요)
    <span class="t-row" style="margin:0"><button class="t-btn sm yel" id="exStu"><span>이 학급 학생 화면 보기</span></button><button class="t-btn sm" id="exOut">예시 나가고 내 학급 만들기</button></span></div>` : ''}<div id="pane"></div></div>`);
  root.appendChild(wrap);
  if (d.class.sample) {
    wrap.querySelector('#exStu').addEventListener('click', async () => { await api.post('/api/teacher/demo'); window.tcGo('/'); });
    wrap.querySelector('#exOut').addEventListener('click', async () => { await api.post('/api/logout', { role: 'teacher' }).catch(() => {}); renderEntry('new'); });
  }
  root.querySelectorAll('.t-nav button').forEach((b) => b.addEventListener('click', () => renderDash(b.dataset.t)));
  root.querySelector('#out').addEventListener('click', async () => { await api.post('/api/logout', { role: 'teacher' }).catch(() => {}); window.tcHome(); });
  root.querySelector('#copy').addEventListener('click', async () => {
    const txt = `[용기내 챌린지] 휴대폰으로 ${joinUrl(d.class.code)} 에 들어가서 [활동 시작] → 반 코드 ${d.class.code} → 내 이름 고르기`;
    try { await navigator.clipboard.writeText(txt); alert('복사했어요!\n\n' + txt); } catch { prompt('아래 문구를 복사해 주세요.', txt); }
  });
  const pane = wrap.querySelector('#pane');
  ({ home: paneHome, students: paneStudents, days: paneDays, records: paneRecords, export: paneExport, settings: paneSettings })[tab](pane);
}

// ---------------------------------------------------------------- 현황
function statusOf(sid, date) { return T.data.records.find((r) => r.student_id === sid && r.date === date); }
function paneHome(pane) {
  const d = T.data, g = d.garden;
  const active = d.students.filter((s) => s.active);
  const todayRec = d.records.filter((r) => r.date === d.today && r.status !== 'excused').length;
  const isDay = d.days.includes(d.today);
  pane.innerHTML = `
    ${d.survey_ready && !d.teacher_feedback ? `<div class="t-msg info">활동 3일차가 지났어요! <button class="t-btn sm yel" id="tsv"><span>선생님 만족도 조사 참여하기</span></button> <span class="t-help">(결과는 프로그램 제작자만 봐요)</span></div>` : ''}
    <div class="t-card code-card"><div class="in">
      <div class="code-main">
        <h2 style="--ico:url(/assets/icons/map_flag.png)">학생 입장 안내</h2>
        <p class="t-help" style="margin:0">학생은 주소에 들어가 <b>반 코드</b>를 넣고 <b>자기 이름</b>만 고르면 입장해요. (비밀번호 없음)</p>
        <div class="big-code" id="bigCode">${esc(d.class.code)}</div>
        <div class="t-row" id="codeView"><button class="t-btn" id="codeEdit">반 코드 바꾸기</button><button class="t-btn" id="copyLink">입장 주소 복사</button><button class="t-btn pri" id="qrBig"><span>QR 크게 보기 (화면에 띄우기)</span></button></div>
        <form class="t-row" id="codeForm" hidden><input class="t-in" id="codeIn" maxlength="12" value="${esc(d.class.code)}" style="max-width:220px;font-family:Galmuri11,monospace;font-size:20px;letter-spacing:2px" autocapitalize="characters" aria-label="새 반 코드"><button class="t-btn pri" type="submit"><span>저장</span></button><button class="t-btn" type="button" id="codeCancel">취소</button></form>
        <div id="codeMsg"></div>
        <p class="t-help">영어·숫자 4~12자. 바꾸면 예전 코드로는 입장할 수 없지만, 이미 들어온 학생은 그대로 이어서 해요. 관리실 로그인도 새 코드로 해 주세요.</p>
        <p class="t-help" style="word-break:break-all">입장 주소: ${esc(joinUrl(d.class.code))}</p>
      </div>
      <div class="code-qr" id="qrBox" title="휴대폰 카메라로 비추면 입장 화면이 열려요">${qrSvg(joinUrl(d.class.code))}</div>
    </div></div>
    <div class="t-grid">
      <div class="t-stat"><img class="ico" src="/assets/icons/friends.png" alt=""><b>${active.length}명</b><span>참여 학생 (최대 ${MAX_STUDENTS}명)</span></div>
      <div class="t-stat"><img class="ico" src="/assets/icons/calendar.png" alt=""><b>${d.days.length}일</b><span>${d.days.length ? `${fmtDate(d.days[0])} ~ ${fmtDate(d.days[d.days.length - 1])}` : '활동 기간 미설정'}</span></div>
      <div class="t-stat"><img class="ico" src="/assets/icons/tumbler.png" alt=""><b>${isDay ? `${todayRec}명` : '-'}</b><span>${isDay ? `오늘(${fmtDate(d.today)}) 기록한 학생` : `오늘(${fmtDate(d.today)})은 활동일이 아니에요`}</span></div>
      <div class="t-stat"><img class="ico" src="/assets/icons/garden_tree.png" alt=""><b>${g.percent}%</b><span>우리 반 정원 · ${STAGE_NAMES[gardenStage(g.percent)]} (실천 ${g.yes_total} / 목표 ${g.target})</span><div class="t-meter" aria-hidden="true"><i style="width:${Math.min(100, g.percent)}%"></i></div></div>
      <div class="t-stat"><img class="ico" src="/assets/icons/medal.png" alt=""><b>${d.students.filter((s) => s.has_reflection).length}명</b><span>최종 소감 완료</span></div>
    </div>
    <div class="t-card" style="margin-top:14px"><h2 style="--ico:url(/assets/icons/stamp_success.png)">일별 실천·기록 현황표</h2>
      <div class="legend-t"><span><i class="cell yes">${STAMP.yes}</i>실천</span><span><i class="cell no">${STAMP.no}</i>다음에 도전(미실천 기록)</span><span><i class="cell exc">결</i>결석·쉬는 날(교사 표시)</span><span><i>·</i>미기록</span><span>칸을 누르면 결석 표시를 넣거나 지울 수 있어요. 학생 이름을 누르면 계획·기록·소감을 볼 수 있어요.</span></div>
      ${d.orphan_records.length ? `<div class="t-msg info">활동 날짜에서 빠진 날의 기록 ${d.orphan_records.length}건이 삭제되지 않고 보관 중이에요. 그 날짜를 다시 넣으면 다시 집계돼요.</div>` : ''}
      <div class="t-table-wrap"><table class="t-table"><thead><tr><th class="sticky">번호·이름</th>${d.days.map((x, i) => `<th class="c">${i + 1}일차<br><small>${fmtDate(x)}</small></th>`).join('')}<th class="c">실천</th><th class="c">기록</th><th class="c">약속</th><th class="c">소감</th></tr></thead>
      <tbody>${active.map((s) => {
        let yes = 0, rec = 0;
        const cells = d.days.map((x) => {
          const r = statusOf(s.id, x);
          if (r && r.status === 'yes') yes++;
          if (r && r.status !== 'excused') rec++;
          if (r) return `<td class="c"><button class="cell ${ST[r.status][1]}" data-s="${s.id}" data-d="${x}" title="${ST[r.status][2]}${r.shared ? ' · 공유' : ''}${r.has_photo ? ' · 사진' : ''}" aria-label="${ST[r.status][2]}">${STAMP[r.status] || ST[r.status][0]}</button></td>`;
          if (x > d.today) return '<td class="c"><span class="cell fut">-</span></td>';
          return `<td class="c"><button class="cell none" data-s="${s.id}" data-d="${x}" title="미기록">·</button></td>`;
        }).join('');
        return `<tr><td class="sticky"><a href="#" data-stu="${s.id}">${s.number}. ${esc(s.name)}</a> ${s.alias ? `<small>(${esc(s.alias)})</small>` : ''}</td>${cells}<td class="c">${yes}</td><td class="c">${rec}</td><td class="c">${s.has_plan ? '✔' : ''}</td><td class="c">${s.has_reflection ? '✔' : ''}</td></tr>`;
      }).join('')}</tbody>
      <tfoot><tr><th class="sticky">실천 / 기록</th>${d.days.map((x) => { const rs = d.records.filter((r) => r.date === x); return `<th class="c">${rs.filter((r) => r.status === 'yes').length}/${rs.filter((r) => r.status !== 'excused').length}</th>`; }).join('')}<th></th><th></th><th></th><th></th></tr></tfoot></table></div>
      ${!active.length ? '<p class="t-help">아직 학생이 없어요. [학생 명단]에서 명단을 붙여 넣어 주세요.</p>' : ''}
    </div>
    <div class="t-card"><h2 style="--ico:url(/assets/icons/star.png)">학생 화면 체험하기</h2>
      <div class="t-demo"><img src="/assets/characters/green_wave.png" alt=""><div><p class="demo-note">시연용 학생으로 학생 화면을 직접 써 볼 수 있어요. <b>모든 날짜가 열려 있고</b>, 시연 기록은 정원 집계·친구 목록·내보내기에 들어가지 않아요. (시연 값)</p>
      <div class="t-row"><button class="t-btn pri" id="demo"><span>학생 화면 체험하기 ▶</span></button><button class="t-btn warn" id="demoReset">체험 기록 지우기</button></div></div></div></div>`;
  // 반 코드 바꾸기 · QR
  const cf = pane.querySelector('#codeForm'), cv = pane.querySelector('#codeView');
  pane.querySelector('#codeEdit').addEventListener('click', () => { cf.hidden = false; cv.hidden = true; pane.querySelector('#codeIn').focus(); });
  pane.querySelector('#codeCancel').addEventListener('click', () => { cf.hidden = true; cv.hidden = false; });
  pane.querySelector('#codeIn').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
  cf.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api.patch('/api/teacher/class', { code: pane.querySelector('#codeIn').value });
      await loadDash('home');
      msg(document.querySelector('#codeMsg'), '반 코드를 바꿨어요. 새 QR을 학생들에게 보여 주세요.', 'ok');
    } catch (er) { msg(pane.querySelector('#codeMsg'), er.message); }
  });
  pane.querySelector('#qrBig').addEventListener('click', () => showQrBig(d.class.code));
  pane.querySelector('#copyLink').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(joinUrl(d.class.code)); msg(pane.querySelector('#codeMsg'), '입장 주소를 복사했어요.', 'ok'); }
    catch { prompt('아래 주소를 복사해 주세요.', joinUrl(d.class.code)); }
  });
  if (typeof window.qrcode !== 'function') setTimeout(() => { const b = pane.querySelector('#qrBox'); if (b) b.innerHTML = qrSvg(joinUrl(d.class.code)); }, 800);
  pane.querySelectorAll('[data-stu]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); openStudent(a.dataset.stu); }));
  pane.querySelectorAll('button.cell').forEach((b) => b.addEventListener('click', (e) => cellMenu(e, b)));
  pane.querySelector('#demo').addEventListener('click', async () => { await api.post('/api/teacher/demo'); window.tcGo('/'); });
  pane.querySelector('#demoReset').addEventListener('click', async () => { if (!confirm('시연 학생의 기록을 모두 지울까요?')) return; await api.post('/api/teacher/demo/reset'); alert('지웠어요.'); });
  const tsv = pane.querySelector('#tsv'); tsv && tsv.addEventListener('click', teacherSurvey);
}
function cellMenu(e, b) {
  document.querySelectorAll('.popover').forEach((p) => p.remove());
  const r = statusOf(b.dataset.s, b.dataset.d);
  const st = T.data.students.find((s) => s.id === b.dataset.s);
  const p = h(`<div class="popover"><div style="font-size:13px;margin:2px 4px 6px"><b>${esc(st.name)}</b> · ${fmtDate(b.dataset.d)}</div></div>`);
  if (!r) p.appendChild(h('<button class="t-btn sm" data-a="ex">결석·쉬는 날로 표시</button>'));
  else if (r.status === 'excused') p.appendChild(h('<button class="t-btn sm" data-a="unex">결석 표시 지우기</button>'));
  else p.appendChild(h('<button class="t-btn sm" data-a="view">학생 기록 보기</button>'));
  p.appendChild(h('<button class="t-btn sm" data-a="x">닫기</button>'));
  const rect = b.getBoundingClientRect();
  Object.assign(p.style, { left: `${rect.left + window.scrollX}px`, top: `${rect.bottom + window.scrollY + 4}px` });
  document.body.appendChild(p);
  p.addEventListener('click', async (ev) => {
    const a = ev.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    p.remove();
    try {
      if (a === 'ex' || a === 'unex') { await api.put('/api/teacher/excuse', { student_id: b.dataset.s, date: b.dataset.d, excused: a === 'ex' }); await loadDash('home'); }
      if (a === 'view') openStudent(b.dataset.s);
    } catch (er) { alert(er.message); }
  });
}

async function openStudent(id) {
  const r = await api.get(`/api/teacher/students/${id}`);
  const s = r.student;
  const m = modal(`<h2 style="--ico:url(/assets/icons/journal.png)">${s.number}번 ${esc(s.name)} <small>${esc(s.alias || '')}</small></h2>
    <h3>지구 지킴이 약속</h3>${r.plan ? `<p><b>이유</b> ${esc(r.plan.reason)}<br><b>방법</b> ${esc(r.plan.method)}<br><b>기억</b> ${esc(r.plan.remember)}</p>` : '<p class="t-help">아직 쓰지 않았어요.</p>'}
    <h3>날짜별 기록</h3><div id="recs"></div>
    <h3>최종 소감</h3>${r.reflection ? `<p><b>기억에 남는 실천</b> ${esc(r.reflection.memorable)}<br><b>어려움과 해결</b> ${esc(r.reflection.difficulty)}<br><b>앞으로의 약속</b> ${esc(r.reflection.promise)}<br><b>친구에게 배운 점</b> ${esc(r.reflection.learned)}</p>` : '<p class="t-help">아직 쓰지 않았어요.</p>'}
`);
  const box = m.el.querySelector('#recs');
  if (!r.records.length) box.innerHTML = '<p class="t-help">기록이 없어요.</p>';
  for (const rec of r.records) box.appendChild(recItem(rec, { name: '' }));
}

function recItem(rec, { name }) {
  const inPlan = T.data.days.includes(rec.date);
  const di = T.data.days.indexOf(rec.date);
  const el = h(`<div class="rec-item ${rec.hidden ? 'hidden' : ''}"><div class="hd">
    <span><span class="badge ${ST[rec.status][1]}">${ST[rec.status][2]}</span> <b>${di >= 0 ? `${di + 1}일차 ` : ''}${fmtDate(rec.date)}</b> ${name ? esc(name) : ''} ${!inPlan ? '<span class="badge gray">활동일에서 빠진 날(보관)</span>' : ''}
    ${rec.status !== 'excused' ? `<span class="badge gray">${rec.shared ? '친구 공개' : '비공개'}</span>` : ''} ${rec.hidden ? '<span class="badge gray">교사가 숨김</span>' : ''} ${rec.hearts ? `<span class="badge gray">♥ ${rec.hearts}</span>` : ''}</span>
    <span class="t-row" style="margin:0">${rec.status !== 'excused' ? `<button class="t-btn sm" data-hide>${rec.hidden ? '숨김 풀기' : '친구 목록에서 숨기기'}</button>` : ''}${rec.photo_id ? '<button class="t-btn sm warn" data-delph>사진 삭제</button>' : ''}</span></div>
    ${rec.status === 'excused' ? '' : `${rec.times && rec.times.length ? `<p><small>${rec.times.map(esc).join(' · ')}</small></p>` : ''}
    <p><b>${rec.status === 'yes' ? '실천 내용' : '어려웠던 까닭'}</b> ${esc(rec.content)}</p><p><b>${rec.status === 'yes' ? '소감' : '내일의 다짐'}</b> ${esc(rec.reflection)}</p>
    ${rec.photo_id ? `<img class="ph" loading="lazy" src="/api/photos/${encodeURIComponent(rec.photo_id)}" alt="학생 사진">` : ''}`}</div>`);
  const hb = el.querySelector('[data-hide]');
  hb && hb.addEventListener('click', async () => {
    await api.patch(`/api/teacher/records/${rec.id}`, { hidden: !rec.hidden });
    rec.hidden = !rec.hidden;
    el.replaceWith(recItem(rec, { name }));
  });
  const pb = el.querySelector('[data-delph]');
  pb && pb.addEventListener('click', async () => {
    if (!confirm('이 사진을 서버에서 지울까요? 되돌릴 수 없어요.')) return;
    await api.del(`/api/teacher/records/${rec.id}/photo`);
    rec.photo_id = null;
    el.replaceWith(recItem(rec, { name }));
  });
  return el;
}

// ---------------------------------------------------------------- 학생 명단
function parseRoster(text) {
  const rows = [], errors = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    const parts = t.split(/\t|,|\s+/).map((x) => x.trim()).filter(Boolean);
    const n = parseInt(parts[0], 10);
    const name = parts.slice(1).join(' ');
    if (!Number.isInteger(n) || n < 1 || n > 99 || !name) {
      if (i === 0 && !/^\d/.test(t)) return; // 제목 줄(번호, 이름) 건너뛰기
      errors.push(`${i + 1}째 줄 "${t}"`); return;
    }
    rows.push({ number: n, name: name.slice(0, 20) });
  });
  const nums = rows.map((r) => r.number);
  const dups = [...new Set(nums.filter((n, i) => nums.indexOf(n) !== i))];
  return { rows, errors, dups };
}
function paneStudents(pane) {
  const d = T.data;
  pane.innerHTML = `
    <div class="t-card"><h2 style="--ico:url(/assets/icons/pencil.png)">명단 붙여 넣기</h2>
      <p class="t-help">엑셀·한글 표에서 <b>[번호, 이름]</b> 두 칸을 복사해 붙여 넣으세요. (탭·쉼표·띄어쓰기 모두 가능) 이미 있는 번호는 이름이 바뀌고, 새 번호는 추가돼요. 같은 이름도 괜찮아요. (최대 40명)</p>
      <textarea class="t-in" id="paste" placeholder="1\t김하윤&#10;2\t박지호&#10;3\t이서연"></textarea>
      <div id="prev"></div>
      <div class="t-row"><button class="t-btn" id="check">미리 보기·중복 확인</button><button class="t-btn pri" id="save" disabled>명단 등록</button></div>
    </div>
    <div class="t-card"><h2 style="--ico:url(/assets/icons/friends.png)">학생 목록 (${d.students.filter((s) => s.active).length}명 참여 중)</h2>
      <div class="t-row"><button class="t-btn" id="add">학생 한 명 추가</button><span class="t-help">학생은 반 코드를 넣고 이 명단에서 자기 이름을 골라 입장해요.</span></div>
      <div class="t-table-wrap"><table class="t-table"><thead><tr><th>번호</th><th>이름</th><th>텀블러 이름</th><th>캐릭터</th><th>상태</th><th>관리</th></tr></thead><tbody>
      ${d.students.map((s) => `<tr class="${s.active ? '' : 'off'}"><td>${s.number}</td><td>${esc(s.name)}</td><td>${esc(s.alias || '-')}</td><td>${s.avatar ? `<img src="/assets/characters/${s.avatar}_idle.png" alt="${s.avatar}" style="width:28px;height:28px;image-rendering:pixelated">` : '-'}</td>
        <td>${s.active ? '참여' : '비활성'}</td>
        <td><button class="t-btn sm" data-edit="${s.id}">수정</button> <button class="t-btn sm ${s.active ? 'warn' : ''}" data-act="${s.id}">${s.active ? '비활성화' : '다시 참여'}</button></td></tr>`).join('')}
      </tbody></table></div>
      <p class="t-help">비활성화한 학생은 입장할 수 없고 정원 인원에서 빠지지만, 기록은 지워지지 않아요.</p>
    </div>`;
  let parsed = null;
  const prev = pane.querySelector('#prev');
  pane.querySelector('#check').addEventListener('click', () => {
    parsed = parseRoster(pane.querySelector('#paste').value);
    const exist = new Map(d.students.map((s) => [s.number, s]));
    const problems = [];
    if (parsed.errors.length) problems.push(`읽을 수 없는 줄: ${parsed.errors.join(', ')}`);
    if (parsed.dups.length) problems.push(`번호가 겹쳐요: ${parsed.dups.join(', ')}번`);
    prev.innerHTML = `${problems.length ? `<div class="t-msg err">${problems.map(esc).join('<br>')}</div>` : ''}
      <p class="t-help">${parsed.rows.length}명 · 새로 추가 ${parsed.rows.filter((r) => !exist.has(r.number)).length}명 · 이름 변경 ${parsed.rows.filter((r) => exist.has(r.number) && exist.get(r.number).name !== r.name).length}명</p>
      <div class="t-table-wrap" style="max-height:220px"><table class="t-table"><tr><th>번호</th><th>이름</th><th></th></tr>${parsed.rows.map((r) => `<tr><td>${r.number}</td><td>${esc(r.name)}</td><td>${exist.has(r.number) ? (exist.get(r.number).name !== r.name ? `이름 변경 (${esc(exist.get(r.number).name)} →)` : '이미 있음') : '새로 추가'}</td></tr>`).join('')}</table></div>`;
    pane.querySelector('#save').disabled = !!problems.length || !parsed.rows.length;
  });
  pane.querySelector('#save').addEventListener('click', async () => {
    try {
      const r = await api.post('/api/teacher/students', { students: parsed.rows });
      await loadDash('students');
      alert(`등록 완료: 새로 ${r.added}명, 변경 ${r.updated}명`);
    } catch (er) { msg(prev, er.message); }
  });
  pane.querySelector('#add').addEventListener('click', async () => {
    const number = parseInt(prompt('번호를 입력해 주세요.') || '', 10);
    if (!number) return;
    const name = (prompt('이름을 입력해 주세요.') || '').trim();
    if (!name) return;
    try { await api.post('/api/teacher/student', { number, name }); await loadDash('students'); } catch (er) { alert(er.message); }
  });
  pane.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', async () => {
    const s = d.students.find((x) => x.id === b.dataset.edit);
    const m = modal(`<h2 style="--ico:url(/assets/icons/pencil.png);">학생 정보 수정</h2>
      <label class="t-lb">번호</label><input class="t-in" id="n" type="number" min="1" max="99" value="${s.number}">
      <label class="t-lb">이름</label><input class="t-in" id="nm" maxlength="20" value="${esc(s.name)}">
      <label class="t-lb">텀블러 이름 (부적절한 별명을 고칠 때)</label><input class="t-in" id="al" maxlength="8" value="${esc(s.alias)}">
      <div id="m"></div><div class="t-row"><button class="t-btn pri" id="ok">저장</button></div>`);
    m.el.querySelector('#ok').addEventListener('click', async () => {
      try {
        await api.patch(`/api/teacher/students/${s.id}`, { number: +m.el.querySelector('#n').value, name: m.el.querySelector('#nm').value, alias: m.el.querySelector('#al').value.trim() });
        m.close(); await loadDash('students');
      } catch (er) { msg(m.el.querySelector('#m'), er.message); }
    });
  }));
  pane.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => {
    const s = d.students.find((x) => x.id === b.dataset.act);
    if (s.active && !confirm(`${s.name} 학생을 비활성화할까요? (기록은 지워지지 않아요)`)) return;
    try { await api.patch(`/api/teacher/students/${s.id}`, { active: !s.active }); await loadDash('students'); } catch (er) { alert(er.message); }
  }));
}
// ---------------------------------------------------------------- 활동 기간
function paneDays(pane) {
  const d = T.data;
  const cnt = (date) => d.records.filter((r) => r.date === date).length;
  let excluded = [...(d.class.plan_excluded || [])];
  pane.innerHTML = `
    <div class="t-card"><h2 style="--ico:url(/assets/icons/calendar.png)">현재 활동 날짜 (${d.days.length}일)</h2>
      <div class="t-days">${d.days.map((x, i) => `<div class="t-day ${cnt(x) ? 'rec' : ''}"><b>${i + 1}일차</b><span>${fmtDate(x, { year: false })}</span><small>${cnt(x) ? `기록 ${cnt(x)}` : ''}</small></div>`).join('')}</div>
      <p class="t-help">학생 화면의 모험 지도에 이 날짜 수만큼 미션 지점이 자동으로 생겨요. 5일마다 탐험 구역이 하나씩 늘어나요.</p>
    </div>
    <div class="t-card"><h2 style="--ico:url(/assets/icons/map_flag.png)">① 자동으로 만들기</h2>
      <div class="t-grid">
        <div><label class="t-lb" for="st">활동 시작일</label><input class="t-in" type="date" id="st" value="${d.class.plan_start || d.today}"></div>
        <div><label class="t-lb" for="ct">실천 일수 (${MIN_DAYS}~${MAX_DAYS}일)</label><input class="t-in" type="number" id="ct" min="${MIN_DAYS}" max="${MAX_DAYS}" value="${d.days.length || d.class.plan_count || 5}"></div>
        <div><label class="t-lb">&nbsp;</label><label><input type="checkbox" id="sw" ${d.class.plan_skip_weekends ? 'checked' : ''}> 토·일요일 빼기</label></div>
      </div>
      <label class="t-lb">빼는 날짜 (공휴일·재량휴업일·현장체험학습 등)</label>
      <div class="t-row"><input class="t-in" type="date" id="exd" style="max-width:200px"><button class="t-btn" id="exadd">빼는 날 추가</button></div>
      <div id="exl"></div>
      <h3>미리 보기</h3><div id="gp"></div>
      <div id="m1"></div>
      <div class="t-row"><button class="t-btn pri" id="gsave">이 날짜로 저장</button></div>
    </div>
    <div class="t-card"><h2 style="--ico:url(/assets/icons/pencil.png)">② 날짜를 하나씩 고치기</h2>
      <p class="t-help">실제 활동 날짜를 직접 바꾸거나 더하거나 뺄 수 있어요. 날짜 순서대로 1일차, 2일차…가 매겨져요.</p>
      <div class="t-days" id="ml"></div>
      <div class="t-row"><button class="t-btn" id="madd">날짜 더하기</button></div>
      <div id="m2"></div>
      <div class="t-row"><button class="t-btn pri" id="msave">고친 날짜 저장</button></div>
    </div>
    <div class="t-msg info">활동 기간을 바꿔도 학생들이 이미 남긴 기록은 <b>지워지지 않아요.</b> 빠진 날짜의 기록은 보관만 되고, 그 날짜를 다시 넣으면 다시 집계돼요. 마지막 활동일부터 학생 화면에 최종 소감 쓰기가 열려요.</div>`;
  const gp = pane.querySelector('#gp');
  const preview = () => {
    const ds = generateDates(pane.querySelector('#st').value, Math.max(0, Math.min(MAX_DAYS, +pane.querySelector('#ct').value || 0)), pane.querySelector('#sw').checked, excluded);
    pane.querySelector('#exl').innerHTML = excluded.length ? excluded.map((x) => `<span class="t-chip">${fmtDate(x, { year: true })}<button data-rm="${x}" aria-label="빼기 취소">×</button></span>`).join('') : '<span class="t-help">없음</span>';
    pane.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { excluded = excluded.filter((x) => x !== b.dataset.rm); preview(); }));
    const removed = d.days.filter((x) => !ds.includes(x) && cnt(x));
    gp.innerHTML = `<div class="t-days">${ds.map((x, i) => `<div class="t-day"><b>${i + 1}일차</b><span>${fmtDate(x)}</span></div>`).join('')}</div>
      <p class="t-help">${ds.length}일 · ${ds.length ? `${fmtDate(ds[0], { year: true })} ~ ${fmtDate(ds[ds.length - 1], { year: true })}` : ''} · 탐험 구역 ${Math.ceil(ds.length / 5)}개</p>
      ${removed.length ? `<div class="t-msg info">빠지는 날짜 중 학생 기록이 있는 날: ${removed.map((x) => `${fmtDate(x)}(${cnt(x)}건)`).join(', ')} — 기록은 보관돼요.</div>` : ''}`;
    return ds;
  };
  ['st', 'ct', 'sw'].forEach((id) => pane.querySelector(`#${id}`).addEventListener('input', preview));
  pane.querySelector('#exadd').addEventListener('click', () => {
    const v = pane.querySelector('#exd').value;
    if (isDate(v) && !excluded.includes(v)) { excluded.push(v); excluded.sort(); preview(); }
  });
  preview();
  pane.querySelector('#gsave').addEventListener('click', async () => {
    const ct = +pane.querySelector('#ct').value;
    if (!Number.isInteger(ct) || ct < MIN_DAYS || ct > MAX_DAYS) return msg(pane.querySelector('#m1'), `실천 일수는 ${MIN_DAYS}~${MAX_DAYS}일로 정해 주세요.`);
    try {
      const r = await api.put('/api/teacher/days', { start: pane.querySelector('#st').value, count: ct, skip_weekends: pane.querySelector('#sw').checked, excluded });
      await loadDash('days');
      alert(`저장했어요: ${r.days.length}일${r.kept_records ? `\n빠진 날짜의 기록 ${r.kept_records}건은 보관 중이에요.` : ''}`);
    } catch (er) { msg(pane.querySelector('#m1'), er.message); }
  });
  // 수동 편집
  let manual = [...d.days];
  const ml = pane.querySelector('#ml');
  const drawManual = () => {
    const sorted = [...manual].map((x, i) => ({ x, i }));
    ml.innerHTML = sorted.map(({ x, i }) => `<div class="t-day"><input type="date" value="${x}" data-i="${i}" aria-label="활동 날짜"><button class="t-btn sm warn" data-del="${i}" aria-label="이 날짜 빼기">×</button></div>`).join('');
    ml.querySelectorAll('input').forEach((inp) => inp.addEventListener('change', () => { manual[+inp.dataset.i] = inp.value; }));
    ml.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => { manual.splice(+b.dataset.del, 1); drawManual(); }));
  };
  drawManual();
  pane.querySelector('#madd').addEventListener('click', () => {
    if (manual.length >= MAX_DAYS) return msg(pane.querySelector('#m2'), `활동일은 ${MAX_DAYS}일까지예요.`);
    const last = [...manual].sort().pop() || d.today;
    let n = addDays(last, 1);
    while ([0, 6].includes(new Date(n + 'T00:00:00Z').getUTCDay())) n = addDays(n, 1);
    manual.push(n); drawManual();
  });
  pane.querySelector('#msave').addEventListener('click', async () => {
    const ds = manual.filter(isDate);
    if (new Set(ds).size !== ds.length) return msg(pane.querySelector('#m2'), '같은 날짜가 두 번 들어 있어요.');
    if (ds.length < MIN_DAYS) return msg(pane.querySelector('#m2'), '날짜가 하나 이상 있어야 해요.');
    try {
      const r = await api.put('/api/teacher/days', { dates: ds, count: ds.length });
      await loadDash('days');
      alert(`저장했어요: ${r.days.length}일${r.kept_records ? `\n빠진 날짜의 기록 ${r.kept_records}건은 보관 중이에요.` : ''}`);
    } catch (er) { msg(pane.querySelector('#m2'), er.message); }
  });
}

// ---------------------------------------------------------------- 기록 보기
async function paneRecords(pane) {
  pane.innerHTML = '<div class="t-card"><p class="t-help">불러오는 중…</p></div>';
  const ex = await api.get('/api/teacher/export');
  const d = T.data;
  pane.innerHTML = `<div class="t-card"><h2 style="--ico:url(/assets/icons/journal.png)">기록 보기</h2>
    <div class="t-row"><select class="t-in" id="fs" style="max-width:220px"><option value="">학생 전체</option>${ex.students.map((s) => `<option value="${s.id}">${s.number}번 ${esc(s.name)}</option>`).join('')}</select>
    <select class="t-in" id="fd" style="max-width:220px"><option value="">날짜 전체</option>${d.days.map((x, i) => `<option value="${x}">${i + 1}일차 ${fmtDate(x)}</option>`).join('')}</select>
    <label><input type="checkbox" id="fsh"> 친구 공개 글만</label><label><input type="checkbox" id="fph"> 사진 있는 글만</label></div>
    <p class="t-help">게시글이 부적절하면 [친구 목록에서 숨기기], 얼굴·이름이 보이는 사진은 [사진 삭제]를 눌러 주세요.</p><div id="list"></div></div>`;
  const draw = () => {
    const fs = pane.querySelector('#fs').value, fd = pane.querySelector('#fd').value;
    const onlySh = pane.querySelector('#fsh').checked, onlyPh = pane.querySelector('#fph').checked;
    const list = pane.querySelector('#list');
    list.innerHTML = '';
    let n = 0;
    for (const s of ex.students) {
      if (fs && s.id !== fs) continue;
      for (const r of s.records) {
        if (fd && r.date !== fd) continue;
        if (onlySh && !r.shared) continue;
        if (onlyPh && !r.photo_id) continue;
        list.appendChild(recItem(r, { name: `${s.number}번 ${s.name}` }));
        n++;
      }
    }
    if (!n) list.innerHTML = '<p class="t-help">조건에 맞는 기록이 없어요.</p>';
  };
  ['fs', 'fd', 'fsh', 'fph'].forEach((id) => pane.querySelector(`#${id}`).addEventListener('change', draw));
  draw();
}

// ---------------------------------------------------------------- 내보내기·인쇄
function paneExport(pane) {
  pane.innerHTML = `<div class="t-card"><h2 style="--ico:url(/assets/icons/save.png)">내려받기</h2>
    <p class="t-help">엑셀에서 바로 열리는 CSV(UTF-8, 한글 깨짐 방지)로 내려받아요. 사진 파일은 포함되지 않아요.</p>
    <div class="t-row"><button class="t-btn pri" id="c1">일별 현황표 CSV</button><button class="t-btn pri" id="c2">전체 기록 CSV</button><button class="t-btn pri" id="c3">계획·최종 소감 CSV</button><button class="t-btn" id="j1">전체 백업 (JSON)</button></div><div id="m"></div></div>
    <div class="t-card"><h2 style="--ico:url(/assets/icons/medal.png)">인증서 한꺼번에 인쇄</h2>
      <div class="t-row"><label><input type="radio" name="who" value="done" checked> 최종 소감을 쓴 학생</label><label><input type="radio" name="who" value="all"> 모든 참여 학생</label></div>
      <div class="t-row"><label><input type="checkbox" id="nm" checked> 인증서에 실명 넣기</label></div>
      <div class="t-row"><button class="t-btn yel" id="cert">인증서 만들어 인쇄하기</button></div><div id="cm"></div></div>
    <div class="t-card"><h2 style="--ico:url(/assets/icons/lock.png)">개인정보 보관 안내</h2><p class="t-help">학생 이름·기록·사진은 이 학급에만 보관되며 다른 학급·교사는 볼 수 없어요. 활동이 끝나면 내려받은 뒤 [설정 → 학급 기록 초기화] 또는 [학급 삭제]로 서버에서 지워 주세요. (권장: 활동 종료 후 1개월 이내)</p></div>`;
  const getEx = () => api.get('/api/teacher/export');
  pane.querySelector('#c1').addEventListener('click', async () => {
    const ex = await getEx();
    const rows = [['번호', '이름', '텀블러 이름', ...ex.days.map((x, i) => `${i + 1}일차(${x})`), '실천일수', '기록일수', '결석·쉬는 날', '최종 소감']];
    for (const s of ex.students) {
      let y = 0, r = 0, e = 0;
      const cells = ex.days.map((x) => { const rec = s.records.find((q) => q.date === x); if (!rec) return ''; if (rec.status === 'yes') { y++; r++; return '실천'; } if (rec.status === 'no') { r++; return '다음에 도전'; } e++; return '결석'; });
      rows.push([s.number, s.name, s.alias, ...cells, y, r, e, s.reflection ? 'O' : '']);
    }
    rows.push([], ['정원 성장도', `${ex.garden.percent}%`, `실천 합계 ${ex.garden.yes_total}`, `목표 ${ex.garden.target}`]);
    download(`용기내챌린지_일별현황_${stamp()}.csv`, toCsv(rows));
  });
  pane.querySelector('#c2').addEventListener('click', async () => {
    const ex = await getEx();
    const rows = [['번호', '이름', '날짜', '일차', '상태', '사용 시간대', '실천 내용/어려웠던 까닭', '소감/내일의 다짐', '친구 공개', '교사 숨김', '사진', '응원 수', '활동일 포함', '마지막 저장']];
    for (const s of ex.students) for (const r of s.records) {
      rows.push([s.number, s.name, r.date, ex.days.indexOf(r.date) + 1 || '', ST[r.status][2], r.times.join('/'), r.content, r.reflection, r.shared ? 'O' : '', r.hidden ? 'O' : '', r.photo_id ? 'O' : '', r.hearts, r.in_plan ? 'O' : '보관', new Date(r.updated_at).toLocaleString('ko-KR')]);
    }
    download(`용기내챌린지_전체기록_${stamp()}.csv`, toCsv(rows));
  });
  pane.querySelector('#c3').addEventListener('click', async () => {
    const ex = await getEx();
    const rows = [['번호', '이름', '실천 이유', '실천 방법', '잊지 않는 방법', '기억에 남는 실천', '어려움과 해결', '앞으로의 약속', '친구에게 배운 점']];
    for (const s of ex.students) rows.push([s.number, s.name, s.plan?.reason, s.plan?.method, s.plan?.remember, s.reflection?.memorable, s.reflection?.difficulty, s.reflection?.promise, s.reflection?.learned]);
    download(`용기내챌린지_계획소감_${stamp()}.csv`, toCsv(rows));
  });
  pane.querySelector('#j1').addEventListener('click', async () => { const ex = await getEx(); download(`용기내챌린지_백업_${stamp()}.json`, JSON.stringify(ex, null, 2), 'application/json'); });
  pane.querySelector('#cert').addEventListener('click', async () => {
    const cm = pane.querySelector('#cm');
    msg(cm, '인증서를 만드는 중이에요…', 'info');
    const ex = await getEx();
    const who = pane.querySelector('input[name=who]:checked').value;
    const list = ex.students.filter((s) => s.active && (who === 'all' || s.reflection));
    if (!list.length) return msg(cm, '인쇄할 학생이 없어요.');
    const urls = [];
    for (const s of list) {
      const inPlan = s.records.filter((r) => ex.days.includes(r.date));
      const cv = await drawCertificate({
        name: s.name, alias: s.alias, avatar: s.avatar || 'green', className: ex.class.name, title: ex.class.title || DEFAULT_TITLE,
        start: ex.days[0], end: ex.days[ex.days.length - 1], total: ex.days.length,
        yes: inPlan.filter((r) => r.status === 'yes').length, recorded: inPlan.filter((r) => r.status !== 'excused').length,
        promise: s.reflection?.promise || s.plan?.method || '', showName: pane.querySelector('#nm').checked, issued: kstDate(Date.now()),
      });
      urls.push(cv.toDataURL('image/png'));
    }
    msg(cm, `${urls.length}장을 만들었어요. 인쇄 창이 열려요.`, 'ok');
    let area = document.getElementById('print-area');
    if (!area) { area = document.createElement('div'); area.id = 'print-area'; document.body.appendChild(area); }
    area.innerHTML = urls.map((u) => `<img src="${u}" alt="">`).join('');
    document.body.classList.add('printing-certs');
    const done = () => { document.body.classList.remove('printing-certs'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 400);
  });
}

// ---------------------------------------------------------------- 설정
function paneSettings(pane) {
  const c = T.data.class;
  pane.innerHTML = `<div class="t-card"><h2 style="--ico:url(/assets/icons/settings.png)">학급 설정</h2>
      <label class="t-lb" for="nm">학급 이름</label><input class="t-in" id="nm" maxlength="40" value="${esc(c.name)}">
      <label class="t-lb" for="ti">프로그램 이름</label><input class="t-in" id="ti" maxlength="40" value="${esc(c.title)}" placeholder="${esc(DEFAULT_TITLE)}">
      <label class="t-lb" for="sc">학교 이름</label><input class="t-in" id="sc" maxlength="40" value="${esc(c.school || '')}">
      <label class="t-lb">친구들 화면에 보이는 이름</label>
      <label><input type="radio" name="fd" value="anon" ${c.feed_display === 'anon' ? 'checked' : ''}> 익명 친구 (기본)</label><br>
      <label><input type="radio" name="fd" value="alias" ${c.feed_display === 'alias' ? 'checked' : ''}> 텀블러 이름(별명)</label><br>
      <label><input type="radio" name="fd" value="number" ${c.feed_display === 'number' ? 'checked' : ''}> 번호 + 텀블러 이름</label>
      <div id="m1"></div><div class="t-row"><button class="t-btn pri" id="s1">설정 저장</button></div></div>
    <div class="t-card"><h2 style="--ico:url(/assets/icons/lock.png)">비밀번호 바꾸기</h2>
      <label class="t-lb" for="p0">지금 비밀번호</label><input class="t-in" id="p0" type="password" autocomplete="current-password">
      <label class="t-lb" for="p1">새 비밀번호 (6자 이상)</label><input class="t-in" id="p1" type="password" autocomplete="new-password">
      <div id="m2"></div><div class="t-row"><button class="t-btn pri" id="s2">비밀번호 바꾸기</button></div></div>
    <div class="t-card"><h2 style="--ico:url(/assets/icons/heart.png)">선생님 만족도 조사</h2><p class="t-help">${T.data.teacher_feedback ? '응답해 주셔서 고맙습니다. 다시 내면 고쳐져요.' : '사용해 보신 느낌을 알려 주시면 프로그램을 더 좋게 만드는 데 큰 도움이 돼요.'} 학생·선생님 응답은 프로그램 제작자의 전체 관리자 화면에서만 볼 수 있어요.</p><button class="t-btn yel" id="sv">만족도 조사 ${T.data.teacher_feedback ? '다시 내기' : '참여하기'}</button></div>
    <div class="t-card"><h2 style="--ico:url(/assets/icons/stamp_not_recorded.png);color:#b6412b">학급 기록 초기화</h2>
      <p class="t-help">학생 명단·반 코드·활동 날짜는 그대로 두고, 모든 학생의 약속·기록·사진·응원·소감·캐릭터를 지워요. <b>먼저 [내보내기·인쇄]에서 내려받아 주세요.</b> 되돌릴 수 없어요.</p>
      <label class="t-lb" for="rc">확인을 위해 "초기화"라고 적어 주세요</label><input class="t-in" id="rc" style="max-width:240px">
      <div id="m3"></div><div class="t-row"><button class="t-btn warn pri" id="s3">기록 초기화</button></div></div>
    <div class="t-card"><h2 style="--ico:url(/assets/icons/exit.png);color:#b6412b">학급 삭제</h2>
      <p class="t-help">학급과 학생 명단, 모든 기록·사진을 서버에서 완전히 지워요. 학년 말이나 활동이 끝난 뒤 개인정보를 지울 때 사용해 주세요.</p>
      <label class="t-lb" for="dc">확인을 위해 학급 이름(${esc(c.name)})을 똑같이 적어 주세요</label><input class="t-in" id="dc" style="max-width:320px">
      <div id="m4"></div><div class="t-row"><button class="t-btn warn pri" id="s4">학급 삭제</button></div></div>`;
  pane.querySelector('#s1').addEventListener('click', async () => {
    try {
      await api.patch('/api/teacher/class', { name: pane.querySelector('#nm').value, title: pane.querySelector('#ti').value, school: pane.querySelector('#sc').value,
        require_pin: false, feed_display: pane.querySelector('input[name=fd]:checked').value });
      await loadDash('settings');
      msg(document.querySelector('#m1'), '저장했어요.', 'ok');
    } catch (er) { msg(pane.querySelector('#m1'), er.message); }
  });
  pane.querySelector('#s2').addEventListener('click', async () => {
    try { await api.patch('/api/teacher/password', { current: pane.querySelector('#p0').value, next: pane.querySelector('#p1').value }); msg(pane.querySelector('#m2'), '비밀번호를 바꿨어요.', 'ok'); }
    catch (er) { msg(pane.querySelector('#m2'), er.message); }
  });
  pane.querySelector('#sv').addEventListener('click', teacherSurvey);
  pane.querySelector('#s3').addEventListener('click', async () => {
    if (!confirm('정말 모든 학생 기록을 지울까요?')) return;
    try { await api.post('/api/teacher/reset', { confirm: pane.querySelector('#rc').value.trim() }); await loadDash('settings'); alert('초기화했어요.'); }
    catch (er) { msg(pane.querySelector('#m3'), er.message); }
  });
  pane.querySelector('#s4').addEventListener('click', async () => {
    if (!confirm('학급을 완전히 삭제할까요? 되돌릴 수 없어요.')) return;
    try { await api.post('/api/teacher/delete-class', { confirm: pane.querySelector('#dc').value }); alert('삭제했어요.'); renderEntry(); }
    catch (er) { msg(pane.querySelector('#m4'), er.message); }
  });
}

function teacherSurvey() {
  const sv = SURVEYS.teacher;
  const prev = T.data.teacher_feedback || { answers: [], comment: '' };
  const m = modal(`<h2 style="--ico:url(/assets/icons/heart.png);">${sv.title}</h2><p class="t-help">${sv.intro}</p>
    ${sv.questions.map((q, i) => `<label class="t-lb">${i + 1}. ${esc(q)}</label><div class="t-row">${[5, 4, 3, 2, 1].map((v) => `<label><input type="radio" name="q${i}" value="${v}" ${prev.answers[i] === v ? 'checked' : ''}> ${['', '전혀 아니다', '아니다', '보통', '그렇다', '매우 그렇다'][v]}</label>`).join('')}</div>`).join('')}
    <label class="t-lb">${sv.commentLabel}</label><textarea class="t-in" id="cm" maxlength="500">${esc(prev.comment)}</textarea><div id="m"></div>
    <div class="t-row"><button class="t-btn pri" id="ok">보내기</button></div>`);
  m.el.querySelector('#ok').addEventListener('click', async () => {
    const answers = sv.questions.map((_, i) => +(m.el.querySelector(`input[name=q${i}]:checked`) || {}).value || 0);
    if (answers.some((a) => !a)) return msg(m.el.querySelector('#m'), '모든 질문에 답해 주세요.');
    try { await api.post('/api/teacher/feedback', { answers, comment: m.el.querySelector('#cm').value }); m.close(); await loadDash(T.tab); alert('고맙습니다!'); }
    catch (er) { msg(m.el.querySelector('#m'), er.message); }
  });
}

export async function startTeacher(el) {
  root = el;
  document.body.classList.add('t-body');
  document.title = '용기내 챌린지 관리실';
  api.onAuthLost = () => { alert('로그인 시간이 지났어요. 다시 들어와 주세요.'); renderEntry(); };
  try { await loadDash(); } catch { renderEntry(); }
}
