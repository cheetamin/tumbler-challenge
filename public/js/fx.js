// 게임형 장면 전환과 작은 연출 (원형 닫힘, 픽셀 모자이크, 커튼, 스탬프, 반짝임, 꽃가루)
// prefers-reduced-motion 이면 모두 즉시 전환합니다.

const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const root = () => document.getElementById('game');

function layer(block = true) {
  const l = document.createElement('div');
  l.className = 'fx-layer' + (block ? ' block' : '');
  root().appendChild(l);
  return l;
}

/** 원형 닫힘(0.4초) → swap() 실행 → 원형 열림(0.4초). (x, y)는 #game 기준 좌표 */
export async function iris(swap, x, y) {
  if (reduced()) { await swap(); return; }
  const g = root().getBoundingClientRect();
  const cx = x ?? g.width / 2, cy = y ?? g.height / 2;
  const R = Math.hypot(Math.max(cx, g.width - cx), Math.max(cy, g.height - cy)) * 2 + 20;
  const l = layer();
  const c = document.createElement('div');
  c.className = 'iris';
  Object.assign(c.style, { left: `${cx}px`, top: `${cy}px`, width: `${R}px`, height: `${R}px` });
  l.appendChild(c);
  await c.animate([{ width: `${R}px`, height: `${R}px` }, { width: '0px', height: '0px' }], { duration: 400, easing: 'steps(8, end)', fill: 'forwards' }).finished;
  await swap();
  await wait(60);
  const mx = g.width / 2, my = g.height / 2;
  Object.assign(c.style, { left: `${mx}px`, top: `${my}px` });
  const R2 = Math.hypot(g.width, g.height) + 20;
  await c.animate([{ width: '0px', height: '0px' }, { width: `${R2}px`, height: `${R2}px` }], { duration: 400, easing: 'steps(8, end)', fill: 'forwards' }).finished;
  l.remove();
}

/** 픽셀 모자이크 (덮기 0.25초 + 걷기 0.25초) */
export async function mosaic(swap) {
  if (reduced()) { await swap(); return; }
  const g = root().getBoundingClientRect();
  const l = layer();
  const cv = document.createElement('canvas');
  cv.className = 'mosaic';
  const cols = 12, rows = Math.ceil((g.height / g.width) * cols);
  cv.width = cols; cv.height = rows;
  l.appendChild(cv);
  const x = cv.getContext('2d');
  const cells = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push([c, r]);
  cells.sort(() => Math.random() - 0.5);
  const colors = ['#1d4d22', '#2f6b2c', '#3e8c2b', '#58b031'];
  const run = (fill) => new Promise((res) => {
    const t0 = performance.now(), D = 250;
    const frame = (t) => {
      const k = Math.min(1, (t - t0) / D);
      const n = Math.floor(k * cells.length);
      for (let i = 0; i < n; i++) {
        const [c, r] = cells[i];
        if (fill) { x.fillStyle = colors[(c + r) % colors.length]; x.fillRect(c, r, 1, 1); } else x.clearRect(c, r, 1, 1);
      }
      if (k < 1) requestAnimationFrame(frame); else res();
    };
    requestAnimationFrame(frame);
  });
  await run(true);
  await swap();
  cells.sort(() => Math.random() - 0.5);
  await run(false);
  l.remove();
}

/** 모험 완료: 커튼이 열리고 꽃가루 */
export async function curtain(swap) {
  if (reduced()) { await swap(); return; }
  const l = layer();
  const a = document.createElement('div'), b = document.createElement('div');
  a.className = 'curtain l'; b.className = 'curtain r';
  l.append(a, b);
  await Promise.all([
    a.animate([{ transform: 'translateX(-100%)' }, { transform: 'translateX(0)' }], { duration: 300, easing: 'steps(6)', fill: 'forwards' }).finished,
    b.animate([{ transform: 'translateX(100%)' }, { transform: 'translateX(0)' }], { duration: 300, easing: 'steps(6)', fill: 'forwards' }).finished,
  ]);
  await swap();
  await wait(150);
  await Promise.all([
    a.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-100%)' }], { duration: 650, easing: 'steps(10)', fill: 'forwards' }).finished,
    b.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(100%)' }], { duration: 650, easing: 'steps(10)', fill: 'forwards' }).finished,
  ]);
  l.remove();
  confetti();
}

export function confetti(n = 36) {
  if (reduced()) return;
  const l = layer(false);
  const cols = ['#ffd21f', '#f58fb1', '#8fd3ff', '#a5dc5b', '#ffffff'];
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    p.className = 'confetti';
    p.style.left = `${Math.random() * 100}%`;
    p.style.background = cols[i % cols.length];
    p.style.animationDuration = `${1.6 + Math.random() * 1.4}s`;
    p.style.animationDelay = `${Math.random() * 0.5}s`;
    l.appendChild(p);
  }
  setTimeout(() => l.remove(), 3600);
}

/** 저장 성공 후에만 호출: 스탬프 쾅 + 반짝임 */
export async function stampPop(src, caption) {
  const l = layer(false);
  const w = document.createElement('div');
  w.className = 'stamp-pop';
  w.innerHTML = `<img class="st ico" src="${src}" alt=""><div class="cap"></div>`;
  w.querySelector('.cap').textContent = caption;
  l.appendChild(w);
  if (!reduced()) sparkles(l, w, 8);
  await wait(reduced() ? 700 : 1100);
  l.remove();
}

export function sparkles(container, around, n = 6) {
  if (reduced()) return;
  const g = root().getBoundingClientRect();
  const r = around.getBoundingClientRect();
  const cx = r.left - g.left + r.width / 2, cy = r.top - g.top + r.height / 2;
  for (let i = 0; i < n; i++) {
    const s = document.createElement('img');
    s.src = '/assets/world/sparkles.png'; s.className = 'spark ico'; s.alt = '';
    const a = (Math.PI * 2 * i) / n;
    s.style.left = `${cx - 18}px`; s.style.top = `${cy - 18}px`;
    s.style.setProperty('--dx', `${Math.cos(a) * 90}px`);
    s.style.setProperty('--dy', `${Math.sin(a) * 90}px`);
    container.appendChild(s);
  }
}
export { wait, reduced };
