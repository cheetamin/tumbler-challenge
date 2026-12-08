// 전체 관리자 화면 (치타민 전용): 학교·학급 현황과 만족도 조사 결과. ADMIN_PASSWORD 비밀값으로 서버에서 확인합니다.
import { api, esc } from './api.js';

const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

function login(root, err = '') {
  root.innerHTML = '';
  const w = h(`<div class="t-entry"><div class="logo"><img src="/assets/characters/green_medal.png" alt=""><h1>전체 관리자</h1></div>
    <form class="t-card" id="f"><label class="t-lb" for="pw">관리자 비밀번호</label><input class="t-in" id="pw" type="password" autocomplete="current-password">
    <div id="m">${err ? `<div class="t-msg err">${esc(err)}</div>` : ''}</div><div class="t-row"><button class="t-btn pri">들어가기</button></div></form>
    <p class="t-help" style="text-align:center"><a href="/">← 학생 화면으로</a> · <a href="/teacher">선생님 관리실</a></p></div>`);
  root.appendChild(w);
  w.querySelector('#f').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api.post('/api/admin/login', { password: w.querySelector('#pw').value }); await show(root); }
    catch (er) { login(root, er.message); }
  });
}

async function show(root) {
  const d = await api.get('/api/admin/overview', { noAuthHook: true });
  const s = d.summary;
  const fbBlock = (role, title) => {
    const f = d.feedback[role];
    return `<div class="t-card"><h2>${title} (${f.count}명)</h2>
      <table class="t-table"><tr><th>질문</th><th class="c">평균</th><th>분포 (5→1)</th></tr>${f.questions.map((q, i) => `<tr><td style="white-space:normal">${esc(q)}</td><td class="c"><b>${f.avg[i] ?? '-'}</b></td><td>${f.dist[i].slice().reverse().join(' / ')}</td></tr>`).join('')}</table>
      <h3>남긴 말</h3>${f.responses.filter((r) => r.comment).map((r) => `<p style="margin:4px 0"><small>${esc(r.school)} ${esc(r.class_name)}</small> — ${esc(r.comment)}</p>`).join('') || '<p class="t-help">없음</p>'}</div>`;
  };
  root.innerHTML = '';
  root.appendChild(h(`<header class="t-top"><img src="/assets/icons/earth.png" alt=""><h1>용기내 챌린지 전체 관리자</h1><button class="t-btn sm" id="out">로그아웃</button></header>`));
  root.appendChild(h(`<div class="t-wrap">
    <div class="t-grid">
      <div class="t-stat"><b>${s.schools}</b><span>학교</span></div><div class="t-stat"><b>${s.classes}</b><span>학급</span></div>
      <div class="t-stat"><b>${s.students}</b><span>등록 학생</span></div><div class="t-stat"><b>${s.participants}</b><span>기록한 학생</span></div>
      <div class="t-stat"><b>${s.records}</b><span>전체 기록 (실천 ${s.yes_records})</span></div><div class="t-stat"><b>${s.reflections}</b><span>최종 소감</span></div>
    </div>
    <div class="t-card" style="margin-top:14px"><h2>학교·학급 정보</h2><div class="t-table-wrap"><table class="t-table">
      <tr><th>지역</th><th>학교</th><th>학급</th><th>코드</th><th class="c">활동일</th><th>기간</th><th class="c">학생</th><th class="c">기록 학생</th><th class="c">기록/실천</th><th class="c">소감</th><th class="c">만족도(학생/교사)</th><th>만든 날</th></tr>
      ${d.classes.map((c) => `<tr><td>${esc(c.region_name)}</td><td>${esc(c.school)}</td><td>${esc(c.name)}</td><td>${esc(c.code)}</td><td class="c">${c.days}</td><td>${esc(c.first_day || '')} ~ ${esc(c.last_day || '')}</td><td class="c">${c.students}</td><td class="c">${c.participants}</td><td class="c">${c.records}/${c.yes_records}</td><td class="c">${c.reflections}</td><td class="c">${c.fb_student}/${c.fb_teacher}</td><td>${new Date(c.created_at).toLocaleDateString('ko-KR')}</td></tr>`).join('')}
    </table></div></div>
    ${fbBlock('student', '학생 만족도 조사')}${fbBlock('teacher', '선생님 만족도 조사')}
  </div>`));
  root.querySelector('#out').addEventListener('click', async () => { await api.post('/api/admin/logout').catch(() => {}); login(root); });
}

export async function startAdmin(root) {
  document.body.classList.add('t-body');
  document.title = '용기내 챌린지 전체 관리자';
  try { await show(root); } catch (e) { login(root, e.status === 503 ? e.message : ''); }
}
