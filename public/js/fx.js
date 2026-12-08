// 게임형 장면 전환 9가지 + 작은 연출
//  1 페이드 · 2 원형 닫힘 · 3 픽셀 모자이크 · 4 밀어내기 · 5 커튼 · 6 블라인드 · 7 소용돌이 · 8 유리 깨짐 · 9 텀블러 실루엣
// 설정에서 '화면 전환 효과'를 끄면 모두 바로 바뀝니다.

// window.__fxSlow: 검수할 때 전환을 느리게 재생해 중간 장면을 찍기 위한 배율 (기본 1)
const slow = () => (typeof window !== 'undefined' && window.__fxSlow) || 1;
const wait = (ms) => new Promise((r) => setTimeout(r, ms * slow()));
const root = () => document.getElementById('game');
const FX_KEY = 'tc_fx_v1';
export function fxEnabled() { try { return localStorage.getItem(FX_KEY) !== 'off'; } catch { return true; } }
export function setFxEnabled(on) { try { localStorage.setItem(FX_KEY, on ? 'on' : 'off'); } catch { /* 무시 */ } }
const reduced = () => !fxEnabled();
const raf = () => new Promise((r) => requestAnimationFrame(r));
const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);

let busy = false;
export const transitioning = () => busy;
async function guard(run, swap) {
  if (reduced() || busy) { await swap(); return; }
  busy = true;
  if (window.__fxDebug) console.warn('fx start', run.name || '');
  try { await run(); } catch (e) { console.warn('transition', e); } finally { busy = false; if (window.__fxDebug) console.warn('fx end'); document.querySelectorAll('.fx-layer').forEach((l) => l.remove()); }
}
function layer(block = true) {
  const l = document.createElement('div');
  l.className = 'fx-layer' + (block ? ' block' : '');
  root().appendChild(l);
  return l;
}
function tween(ms, fn) {
  ms *= slow();
  return new Promise((res) => {
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      fn(k);
      if (k < 1) requestAnimationFrame(step); else res();
    };
    requestAnimationFrame(step);
  });
}
const currentScreen = () => root().querySelector(':scope > .scr');
function cloneScreen() {
  const s = currentScreen();
  if (!s) return null;
  const c = s.cloneNode(true);
  // 스크롤 위치까지 그대로 보이도록
  const src = s.querySelectorAll('.scr-scroll, .map-scroll');
  const dst = c.querySelectorAll('.scr-scroll, .map-scroll');
  c.style.pointerEvents = 'none';
  return { node: c, scrolls: [...src].map((e) => e.scrollTop), dst };
}
function mountClone(cl, parent) {
  parent.appendChild(cl.node);
  cl.dst.forEach((e, i) => { e.scrollTop = cl.scrolls[i] || 0; });
  return cl.node;
}

// ---------------------------------------------------------------- 화면 사진 (모자이크·소용돌이용)
let h2cPromise = null;
function loadH2C() {
  if (window.html2canvas) return Promise.resolve(window.html2canvas);
  if (!h2cPromise) {
    h2cPromise = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = '/vendor/html2canvas.min.js';
      s.onload = () => res(window.html2canvas);
      s.onerror = rej;
      document.head.appendChild(s);
    });
  }
  return h2cPromise;
}
// 첫 화면이 뜬 뒤 미리 불러 두기
setTimeout(() => { loadH2C().catch(() => {}); }, 2500);
async function snap(scale = 0.5) {
  try {
    const h2c = await Promise.race([loadH2C(), wait(1500).then(() => null)]);
    if (!h2c) return null;
    const g = root();
    const cv = await Promise.race([
      h2c(g, { scale, backgroundColor: '#1d4d22', logging: false, useCORS: true, ignoreElements: (el) => el.classList && (el.classList.contains('fx-layer') || el.classList.contains('toast')) }),
      wait(1200).then(() => null),
    ]);
    return cv;
  } catch (e) { console.warn('snap failed', e && e.message); return null; }
}
/** 새 화면의 그림이 다 그려질 때까지 (최대 0.5초) */
async function imagesReady() {
  const imgs = [...(currentScreen() || document).querySelectorAll('img')].slice(0, 80);
  await Promise.race([Promise.all(imgs.map((i) => (i.decode ? i.decode().catch(() => {}) : null))), wait(500)]);
}
function overlayCanvas(l) {
  const g = root().getBoundingClientRect();
  const cv = document.createElement('canvas');
  cv.className = 'fx-canvas';
  cv.width = Math.round(g.width); cv.height = Math.round(g.height);
  l.appendChild(cv);
  return cv;
}

// ================================================================= 1. 페이드
export function fade(swap, { color = '#000', ms = 320 } = {}) {
  return guard(async () => {
    const l = layer();
    const d = document.createElement('div');
    d.className = 'fx-solid'; d.style.background = color; d.style.opacity = '0';
    l.appendChild(d);
    await tween(ms, (k) => { d.style.opacity = String(k); });
    await swap(); await wait(60);
    await tween(ms, (k) => { d.style.opacity = String(1 - k); });
  }, swap);
}

// ================================================================= 2. 원형 닫힘 (캐릭터를 중심으로 닫혔다가, 새 화면 가운데에서 열림)
export function iris(swap, x, y) {
  return guard(async () => {
    const g = root().getBoundingClientRect();
    const cx = x ?? g.width / 2, cy = y ?? g.height / 2;
    const R = Math.hypot(Math.max(cx, g.width - cx), Math.max(cy, g.height - cy)) * 2 + 20;
    const l = layer();
    const c = document.createElement('div');
    c.className = 'iris';
    Object.assign(c.style, { left: `${cx}px`, top: `${cy}px`, width: `${R}px`, height: `${R}px` });
    l.appendChild(c);
    await tween(420, (k) => { const s = R * (1 - ease(k)); c.style.width = c.style.height = `${s}px`; });
    await swap(); await wait(80);
    const R2 = Math.hypot(g.width, g.height) + 20;
    Object.assign(c.style, { left: `${g.width / 2}px`, top: `${g.height / 2}px` });
    await tween(420, (k) => { const s = R2 * ease(k); c.style.width = c.style.height = `${s}px`; });
  }, swap);
}

// ================================================================= 3. 픽셀 모자이크 (화면이 실제로 큰 픽셀로 뭉개졌다가 새 화면으로 또렷해짐)
export function mosaic(swap) {
  return guard(async () => {
    const before = await snap(0.5);
    if (!before) { console.warn('mosaic: no snapshot'); busy = false; return fade(swap); }
    const l = layer();
    const cv = overlayCanvas(l);
    const x = cv.getContext('2d');
    const tmp = document.createElement('canvas');
    const t = tmp.getContext('2d');
    const draw = (img, block) => {
      const w = Math.max(1, Math.round(cv.width / block)), h = Math.max(1, Math.round(cv.height / block));
      tmp.width = w; tmp.height = h;
      t.imageSmoothingEnabled = true;
      t.drawImage(img, 0, 0, w, h);
      x.imageSmoothingEnabled = false;
      x.clearRect(0, 0, cv.width, cv.height);
      x.drawImage(tmp, 0, 0, w, h, 0, 0, cv.width, cv.height);
    };
    const steps = [1, 3, 6, 10, 16, 26, 40];
    for (const b of steps) { draw(before, b); await wait(45); }
    await swap();
    await raf();
    await imagesReady();
    const after = await snap(0.5);
    if (after) {
      for (const b of [...steps].reverse().slice(0, -2)) { draw(after, b); await wait(45); }
      await tween(120, (k) => { cv.style.opacity = String(1 - k); });
    } else {
      await tween(250, (k) => { cv.style.opacity = String(1 - k); });
    }
  }, swap);
}

// ================================================================= 4. 밀어내기 (새 화면이 옛 화면을 옆으로 밀어냄)
export function push(swap, { dir = 'left' } = {}) {
  return guard(async () => {
    const cl = cloneScreen();
    if (!cl) { await swap(); return; }
    const l = layer();
    const old = mountClone(cl, l);
    old.classList.add('fx-abs');
    await swap();
    const neu = currentScreen();
    const sign = dir === 'left' ? 1 : -1;
    if (neu) neu.style.transform = `translateX(${sign * 100}%)`;
    await tween(380, (k) => {
      const e = ease(k);
      old.style.transform = `translateX(${-sign * 100 * e}%)`;
      if (neu) neu.style.transform = `translateX(${sign * 100 * (1 - e)}%)`;
    });
    if (neu) neu.style.transform = '';
  }, swap);
}

// ================================================================= 5. 커튼 (빨간 무대 커튼이 닫혔다 열리고 꽃가루)
export function curtain(swap) {
  return guard(async () => {
    const l = layer();
    const a = document.createElement('div'), b = document.createElement('div'), v = document.createElement('div');
    a.className = 'curtain l'; b.className = 'curtain r'; v.className = 'curtain-top';
    l.append(a, b, v);
    await tween(420, (k) => { const e = ease(k); a.style.transform = `translateX(${-100 + 100 * e}%)`; b.style.transform = `translateX(${100 - 100 * e}%)`; });
    await swap();
    await wait(250);
    await tween(700, (k) => { const e = ease(k); a.style.transform = `translateX(${-100 * e}%)`; b.style.transform = `translateX(${100 * e}%)`; });
  }, swap).then(() => { if (!reduced()) confetti(); });
}

// ================================================================= 6. 블라인드 (가로 띠가 차례로 닫히고 열림)
export function blinds(swap, { bars = 9 } = {}) {
  return guard(async () => {
    const l = layer();
    const els = Array.from({ length: bars }, (_, i) => {
      const d = document.createElement('div');
      d.className = 'blind';
      Object.assign(d.style, { top: `${(100 / bars) * i}%`, height: `${100 / bars + 0.3}%`, transform: 'scaleY(0)' });
      l.appendChild(d);
      return d;
    });
    await tween(420, (k) => els.forEach((d, i) => { const kk = Math.min(1, Math.max(0, k * 1.6 - i * 0.06)); d.style.transform = `scaleY(${ease(kk)})`; }));
    await swap(); await wait(80);
    await tween(420, (k) => els.forEach((d, i) => { const kk = Math.min(1, Math.max(0, k * 1.6 - i * 0.06)); d.style.transform = `scaleY(${1 - ease(kk)})`; }));
  }, swap);
}

// ================================================================= 7. 소용돌이 (화면이 빙글빙글 말려 들어갔다가 풀리며 새 화면)
function swirlFrame(src, out, strength, zoom) {
  const { width: w, height: h } = src;
  const s = src.data, o = out.data;
  const cx = w / 2, cy = h / 2, R = Math.hypot(cx, cy);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x - cx) / zoom, dy = (y - cy) / zoom;
      const r = Math.hypot(dx, dy);
      const f = Math.max(0, 1 - r / R);
      const a = Math.atan2(dy, dx) + strength * f * f;
      let sx = Math.round(cx + Math.cos(a) * r), sy = Math.round(cy + Math.sin(a) * r);
      sx = sx < 0 ? 0 : sx >= w ? w - 1 : sx; sy = sy < 0 ? 0 : sy >= h ? h - 1 : sy;
      const si = (sy * w + sx) * 4, oi = (y * w + x) * 4;
      o[oi] = s[si]; o[oi + 1] = s[si + 1]; o[oi + 2] = s[si + 2]; o[oi + 3] = 255;
    }
  }
}
export function swirl(swap) {
  return guard(async () => {
    const before = await snap(0.35);
    if (!before) { busy = false; return fade(swap); }
    const l = layer();
    const cv = overlayCanvas(l);
    const x = cv.getContext('2d');
    const small = document.createElement('canvas');
    small.width = before.width; small.height = before.height;
    const sx = small.getContext('2d', { willReadFrequently: true });
    sx.drawImage(before, 0, 0);
    let src = sx.getImageData(0, 0, small.width, small.height);
    const out = sx.createImageData(small.width, small.height);
    const dark = document.createElement('div');
    dark.className = 'fx-solid'; dark.style.background = '#0f2c15'; dark.style.opacity = '0';
    const render = (k, inward) => {
      swirlFrame(src, out, (inward ? k : 1 - k) * 9, 1 + (inward ? k : 1 - k) * 0.25);
      sx.putImageData(out, 0, 0);
      x.imageSmoothingEnabled = true;
      x.drawImage(small, 0, 0, cv.width, cv.height);
    };
    l.appendChild(dark);
    await tween(560, (k) => { render(ease(k), true); dark.style.opacity = String(Math.max(0, k - 0.55) * 1.8); });
    await swap();
    await raf();
    await imagesReady();
    const after = await snap(0.35);
    if (after) {
      sx.clearRect(0, 0, small.width, small.height);
      small.width = after.width; small.height = after.height;
      sx.drawImage(after, 0, 0);
      src = sx.getImageData(0, 0, small.width, small.height);
      const out2 = sx.createImageData(small.width, small.height);
      await tween(560, (k) => {
        const e = ease(k);
        swirlFrame(src, out2, (1 - e) * 9, 1 + (1 - e) * 0.25);
        sx.putImageData(out2, 0, 0);
        x.drawImage(small, 0, 0, cv.width, cv.height);
        dark.style.opacity = String(Math.max(0, 0.8 - k * 2));
      });
    } else {
      await tween(300, (k) => { cv.style.opacity = String(1 - k); dark.style.opacity = String(1 - k); });
    }
  }, swap);
}

// ================================================================= 8. 유리 깨짐 (옛 화면이 금 가며 조각나 떨어지고 새 화면이 드러남)
function shardPolys() {
  // 가운데에서 갈라지는 불규칙한 조각 (퍼센트 좌표)
  const cx = 48 + Math.random() * 6, cy = 44 + Math.random() * 8;
  const rim = [];
  const pts = 14;
  for (let i = 0; i < pts; i++) {
    const a = (Math.PI * 2 * i) / pts + (Math.random() - 0.5) * 0.25;
    // 사각형 테두리와 만나는 점
    const dx = Math.cos(a), dy = Math.sin(a);
    const tx = dx > 0 ? (100 - cx) / dx : dx < 0 ? -cx / dx : Infinity;
    const ty = dy > 0 ? (100 - cy) / dy : dy < 0 ? -cy / dy : Infinity;
    const t = Math.min(tx, ty);
    rim.push([cx + dx * t, cy + dy * t, a]);
  }
  const corners = [[100, 100], [0, 100], [0, 0], [100, 0]].map(([x, y]) => [x, y, Math.atan2(y - cy, x - cx)]);
  const polys = [];
  const ring = [...rim, ...corners].map((p) => [p[0], p[1], (p[2] + Math.PI * 2) % (Math.PI * 2)]).sort((p, q) => p[2] - q[2]);
  // 바깥 조각: 중심-테두리점-다음 테두리점(사이 모서리 포함)
  let cur = [];
  for (let i = 0; i <= ring.length; i++) {
    const p = ring[i % ring.length];
    const isRim = rim.some((r) => r[0] === p[0] && r[1] === p[1]);
    cur.push(p);
    if (isRim && cur.length > 1) {
      // 중간에 한 번 더 금: 가까운 반지름에서 둘로 나눔
      const mid = cur.length > 2 ? cur : null;
      const poly = [[cx, cy], ...cur.map((q) => [q[0], q[1]])];
      if (mid) polys.push(poly);
      else {
        const a = cur[0], b = cur[1];
        const m = [cx + (a[0] + b[0] - 2 * cx) * 0.45, cy + (a[1] + b[1] - 2 * cy) * 0.45];
        polys.push([[cx, cy], [a[0], a[1]], m]);
        polys.push([m, [a[0], a[1]], [b[0], b[1]]]);
        polys.push([[cx, cy], m, [b[0], b[1]]]);
      }
      cur = [p];
    }
  }
  return { polys, cx, cy };
}
export function shatter(swap) {
  return guard(async () => {
    const cl = cloneScreen();
    if (!cl) { await swap(); return; }
    const l = layer();
    const { polys, cx, cy } = shardPolys();
    // 금 간 모습 (잠깐 멈춤)
    const pieces = polys.map(() => {
      const c = cl.node.cloneNode(true);
      c.classList.add('fx-abs', 'shard');
      l.appendChild(c);
      c.querySelectorAll('.scr-scroll, .map-scroll').forEach((e, i) => { e.scrollTop = cl.scrolls[i] || 0; });
      return c;
    });
    pieces.forEach((c, i) => { c.style.clipPath = `polygon(${polys[i].map(([x, y]) => `${x}% ${y}%`).join(',')})`; });
    const cracks = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    cracks.setAttribute('viewBox', '0 0 100 100'); cracks.setAttribute('preserveAspectRatio', 'none');
    cracks.classList.add('fx-cracks');
    cracks.innerHTML = polys.map((p) => `<polygon points="${p.map(([x, y]) => `${x},${y}`).join(' ')}" />`).join('');
    l.appendChild(cracks);
    await wait(380);
    await swap();
    cracks.remove();
    const g = root().getBoundingClientRect();
    const motion = polys.map((p) => {
      const mx = p.reduce((a, q) => a + q[0], 0) / p.length, my = p.reduce((a, q) => a + q[1], 0) / p.length;
      return { vx: (mx - cx) * 0.06 * g.width / 100, vy: -(2 + Math.random() * 3), rot: (Math.random() - 0.5) * 50, ox: mx, oy: my, delay: Math.random() * 120 };
    });
    await tween(900, (k) => {
      pieces.forEach((c, i) => {
        const m = motion[i];
        const t = Math.max(0, k * 900 - m.delay) / 900;
        const x = m.vx * t * 60, y = (m.vy * t + 9 * t * t) * 60;
        c.style.transformOrigin = `${m.ox}% ${m.oy}%`;
        c.style.transform = `translate(${x}px, ${y}px) rotate(${m.rot * t}deg)`;
        c.style.opacity = String(1 - Math.max(0, t - 0.6) * 2.5);
      });
    });
  }, swap);
}

// ================================================================= 9. 텀블러 실루엣 (텀블러 모양 구멍이 줄어들어 닫혔다가 커지며 열림)
export function silhouette(swap, { avatar = 'green' } = {}) {
  return guard(async () => {
    const g = root().getBoundingClientRect();
    const l = layer();
    const d = document.createElement('div');
    d.className = 'fx-silhouette';
    const url = `url('/assets/characters/${avatar || 'green'}_idle.png')`;
    d.style.webkitMaskImage = `${url}, linear-gradient(#000 0 0)`;
    d.style.maskImage = `${url}, linear-gradient(#000 0 0)`;
    l.appendChild(d);
    const big = Math.max(g.width, g.height) * 9;
    const setSize = (px) => {
      const v = `${px}px ${px}px, 100% 100%`;
      d.style.webkitMaskSize = v; d.style.maskSize = v;
    };
    setSize(big);
    await raf();
    await tween(620, (k) => setSize(Math.max(0, big * Math.pow(1 - k, 3))));
    d.style.webkitMaskImage = 'none'; d.style.maskImage = 'none';
    await swap(); await wait(140);
    d.style.webkitMaskImage = `${url}, linear-gradient(#000 0 0)`;
    d.style.maskImage = `${url}, linear-gradient(#000 0 0)`;
    setSize(0);
    await tween(620, (k) => setSize(big * Math.pow(k, 3)));
  }, swap);
}

// ---------------------------------------------------------------- 연출
export function confetti(n = 40) {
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
