// 주소에 따라 학생 게임 / 교사 관리실 / 전체 관리자 화면을 엽니다.
// (미리보기 데모에서는 #teacher, #admin 주소를 씁니다)
const path = location.pathname.replace(/\/+$/, '');
const hashView = (location.hash.match(/^#\/?(teacher|admin)$/) || [])[1];
const view = hashView || (path.endsWith('/teacher') ? 'teacher' : path.endsWith('/admin') ? 'admin' : 'game');
const mount = document.getElementById('app');

// '첫 화면으로'·로그아웃: 학생 세션이 남아 있어도 첫 화면(로고·활동 시작)을 보여 줌
window.tcHome = () => { try { sessionStorage.setItem('tc_home', '1'); } catch { /* 무시 */ } window.tcGo('/'); };
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href="/"]');
  if (a) { try { sessionStorage.setItem('tc_home', '1'); } catch { /* 무시 */ } }
}, true);
window.tcGo = (p) => {
  if (window.TC_DEMO) { location.hash = p === '/' ? '' : p.slice(1); location.reload(); } else location.href = p;
};
if (window.TC_DEMO) {
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (!a) return;
    const href = a.getAttribute('href');
    if (href === '/' || href === '/teacher' || href === '/admin') { e.preventDefault(); window.tcGo(href); }
  }, true);
}
const css = (name) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = new URL(`../css/${name}`, import.meta.url).href; document.head.appendChild(l); };
if (view === 'teacher') {
  css('teacher.css');
  const q = document.createElement('script'); q.src = '/vendor/qrcode.js'; document.head.appendChild(q); // 학급 입장 QR (MIT, Kazuhiko Arase)
  import('./teacher.js').then((m) => m.startTeacher(mount));
}
else if (view === 'admin') { css('teacher.css'); import('./admin.js').then((m) => m.startAdmin(mount)); }
else { css('game.css'); mount.id = 'game'; import('./game.js').then((m) => m.startGame(mount)); }
