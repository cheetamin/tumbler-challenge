// 모험 지도: 교사가 정한 활동 일수(1~30일)만큼 미션 지점을 자동으로 만들고,
// 5일마다 '탐험 구역'을 하나씩 위로 쌓아 세로로 스크롤되는 긴 지도로 이어 붙입니다.
// 텀블러는 지도 그림의 실제 길 좌표(docs/map_coordinates.json)를 따라 걷습니다.
import { zoneSizes, ZONE_NAMES, fmtDate } from './shared.js';
import { sfx } from './audio.js';

const ART = { w: 941, h: 1672, src: '/assets/backgrounds/map_portrait.webp' };
const CROP = 0.22; // 맨 위 구역을 뺀 나머지 구역은 위쪽(학교 건물) 22%를 잘라 다음 구역과 이어 붙임
const TRAIL = [[0.39, 0.99], [0.26, 0.87], [0.31, 0.81], [0.55, 0.77], [0.72, 0.69], [0.70, 0.66], [0.64, 0.63], [0.43, 0.60], [0.27, 0.55], [0.27, 0.51], [0.36, 0.46], [0.55, 0.43], [0.68, 0.38], [0.60, 0.34], [0.43, 0.32], [0.32, 0.26]];
const WAYPOINTS = [[0.264, 0.874], [0.710, 0.666], [0.270, 0.510], [0.687, 0.381], [0.326, 0.259]];
// 한 구역에 m일이 있을 때 쓰는 공터 번호 (마지막 날은 언제나 가장 위 공터)
const PICKS = { 1: [4], 2: [2, 4], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 3, 4] };
// 구역마다 조금씩 다른 장식 (world/ 오브젝트)
const DECOS = [
  [],
  [['water_fountain', 0.86, 0.58, 70], ['flowers', 0.12, 0.70, 64]],
  [['cherry_tree', 0.88, 0.50, 96], ['flowers', 0.50, 0.92, 60]],
  [['forest_tree', 0.10, 0.44, 92], ['flowers', 0.88, 0.86, 64]],
  [['water_fountain', 0.12, 0.66, 70], ['cherry_tree', 0.9, 0.36, 90]],
  [['flowers', 0.15, 0.40, 66], ['forest_tree', 0.9, 0.60, 92]],
];

const STAMP = {
  yes: '/assets/icons/stamp_success.png',
  no: '/assets/icons/stamp_try_again.png',
  excused: '/assets/icons/calendar.png',
  empty: '/assets/icons/stamp_not_recorded.png',
  locked: '/assets/icons/stamp_locked.png',
};
export const stampFor = (rec, state) => (rec ? STAMP[rec.status] : state === 'future' ? STAMP.locked : STAMP.empty);

function walkFrames(avatar) {
  const a = avatar || 'green';
  return [1, 2, 3].map((i) => `/assets/characters/${a}_walk_0${i}.png`);
}

export function buildMap(host, { days, records, avatar, currentIdx, introTo = -1, onOpen, onLocked, onIntroDone }) {
  const scroll = document.createElement('div');
  scroll.className = 'map-scroll';
  const world = document.createElement('div');
  world.className = 'map-world';
  scroll.appendChild(world);
  host.appendChild(scroll);
  // 그림 너비와 좌표 계산 너비를 똑같이 맞춤 (스크롤 막대 폭 제외)
  const W = world.getBoundingClientRect().width || scroll.clientWidth || host.clientWidth || 360;
  const Hf = W * (ART.h / ART.w), Hc = Hf * (1 - CROP);
  const sizes = zoneSizes(days.length);
  const Z = sizes.length;
  const worldH = Hf + (Z - 1) * Hc;
  const zoneTop = (z) => (z === Z - 1 ? 0 : Hf + (Z - 2 - z) * Hc);
  const toWorld = (z, nx, ny) => ({ x: nx * W, y: zoneTop(z) + ny * Hf - (z === Z - 1 ? 0 : CROP * Hf) });
  world.style.height = `${worldH}px`;

  // 구역 그림
  for (let z = 0; z < Z; z++) {
    const top = zoneTop(z), h = z === Z - 1 ? Hf : Hc;
    const zone = document.createElement('div');
    zone.className = 'zone';
    Object.assign(zone.style, { top: `${top}px`, height: `${h + 1}px` });
    const img = document.createElement('img');
    img.className = 'zone-art'; img.src = ART.src; img.alt = ''; img.decoding = 'async';
    img.style.top = `${z === Z - 1 ? 0 : -CROP * Hf}px`;
    img.style.height = `${Hf}px`;
    zone.appendChild(img);
    world.appendChild(zone);
    for (const [name, nx, ny, w] of DECOS[z % DECOS.length]) {
      const d = document.createElement('img');
      d.className = 'deco world'; d.src = `/assets/world/${name}.png`; d.alt = '';
      const p = toWorld(z, nx, ny);
      Object.assign(d.style, { left: `${p.x}px`, top: `${p.y}px`, width: `${w}px` });
      world.appendChild(d);
    }
    if (z > 0) {
      // 아래 구역과 이어지는 곳: 풀숲 띠 + 구역 표지판
      const y = top + h;
      const seam = document.createElement('div');
      seam.className = 'seam'; seam.style.top = `${y}px`;
      world.appendChild(seam);
    }
    if (z > 0) {
      const gate = document.createElement('div');
      gate.className = 'zone-gate';
      gate.style.top = `${top + h}px`;
      const nm = z === Z - 1 ? ZONE_NAMES[ZONE_NAMES.length - 1] : ZONE_NAMES[Math.min(z, ZONE_NAMES.length - 2)];
      gate.innerHTML = `<small>${z + 1}구역</small>${nm}`;
      world.appendChild(gate);
    }
  }

  // 길(경로)과 미션 지점
  const path = [];
  const nodes = [];
  let dayCursor = 0;
  for (let z = 0; z < Z; z++) {
    const zonePts = TRAIL.map(([x, y]) => ({ ...toWorld(z, x, y), wp: -1 }));
    const picks = PICKS[sizes[z]];
    picks.forEach((wpi, k) => {
      const [nx, ny] = WAYPOINTS[wpi];
      const p = toWorld(z, nx, ny);
      // 가장 가까운 길 구간 뒤에 미션 지점을 끼워 넣어, 캐릭터가 정확히 그 위에 서게 함
      let best = 0, bd = Infinity;
      for (let i = 0; i < zonePts.length - 1; i++) {
        const d = segDist(p, zonePts[i], zonePts[i + 1]);
        if (d < bd) { bd = d; best = i; }
      }
      const idx = dayCursor + k;
      zonePts.splice(best + 1, 0, { ...p, wp: idx });
      nodes[idx] = { x: p.x, y: p.y, side: nx < 0.5 ? 'right' : 'left' };
    });
    dayCursor += picks.length;
    // 같은 지점에 두 번 끼워진 경우(가까운 공터)를 대비해 순서대로 정리
    path.push(...zonePts);
    if (z < Z - 1) path.push({ ...toWorld(z, 0.45, CROP), wp: -1 });
  }
  // 경로 누적 길이
  const acc = [0];
  for (let i = 1; i < path.length; i++) acc[i] = acc[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  const sOfDay = days.map((_, i) => acc[path.findIndex((p) => p.wp === i)]);
  const pointAt = (s) => {
    if (s <= 0) return { ...path[0], dx: 1 };
    for (let i = 1; i < path.length; i++) {
      if (acc[i] >= s) {
        const k = (s - acc[i - 1]) / Math.max(0.0001, acc[i] - acc[i - 1]);
        return { x: path[i - 1].x + (path[i].x - path[i - 1].x) * k, y: path[i - 1].y + (path[i].y - path[i - 1].y) * k, dx: path[i].x - path[i - 1].x };
      }
    }
    return { ...path[path.length - 1], dx: 1 };
  };

  // 출발 표시
  const sf = document.createElement('div');
  sf.className = 'start-flag';
  const s0 = toWorld(0, 0.47, 0.965);
  Object.assign(sf.style, { left: `${s0.x}px`, top: `${s0.y}px` });
  sf.textContent = '출발!';
  world.appendChild(sf);

  const recMap = new Map(records.map((r) => [r.date, r]));
  const nodeEls = [];
  days.forEach((d, i) => {
    const n = nodes[i];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `node ${d.state} ${n.side}`;
    Object.assign(b.style, { left: `${n.x}px`, top: `${n.y}px` });
    const rec = recMap.get(d.date);
    const label = `${i + 1}일차 ${fmtDate(d.date)} ${d.state === 'future' ? '아직 열리지 않음' : rec ? (rec.status === 'yes' ? '실천 완료' : rec.status === 'no' ? '기록 완료' : '쉬는 날') : '아직 기록 안 함'}`;
    b.setAttribute('aria-label', label);
    b.innerHTML = `
      <img class="stone world" src="/assets/world/checkpoint_stone.png" alt="">
      <img class="stamp ico" src="${stampFor(rec, d.state)}" alt="">
      <span class="sign"><img class="world" src="/assets/world/waypoint_sign_blank.png" alt=""><span class="t"><b>${i + 1}일차</b><span>${fmtDate(d.date)}</span></span></span>
      ${d.state === 'today' ? '<span class="today-tag">오늘</span>' : ''}`;
    b.addEventListener('click', () => {
      if (walking) return;
      if (d.state === 'future') { sfx.locked(); onLocked && onLocked(d, i); return; }
      walkTo(i).then(() => {
        const g = document.getElementById('game').getBoundingClientRect();
        const r = walker.getBoundingClientRect();
        onOpen(i, r.left - g.left + r.width / 2, r.top - g.top + r.height * 0.4);
      });
    });
    world.appendChild(b);
    nodeEls.push(b);
  });

  // 걷는 텀블러
  const frames = walkFrames(avatar);
  frames.forEach((f) => { const im = new Image(); im.src = f; });
  const idle = `/assets/characters/${avatar || 'green'}_idle.png`;
  const walker = document.createElement('div');
  walker.className = 'walker';
  walker.innerHTML = `<img class="spr" src="${idle}" alt="나의 텀블러">`;
  world.appendChild(walker);
  const wimg = walker.querySelector('img');
  // 걷기는 이 게임의 핵심 장면이라 '동작 줄이기' 설정에서도 그대로 보여 줍니다 (깜빡임 없는 느린 이동)
  const intro = introTo >= 0 && introTo < days.length;
  let s = intro ? 0 : currentIdx >= 0 && currentIdx < days.length ? sOfDay[currentIdx] : (introTo >= 0 ? sOfDay[introTo] : 0);
  let walking = false;
  const place = (p) => { walker.style.left = `${p.x}px`; walker.style.top = `${p.y}px`; };
  place(pointAt(s));

  function follow(y, smooth = false) {
    const target = Math.max(0, y - scroll.clientHeight * 0.55);
    if (smooth) scroll.scrollTo({ top: target, behavior: 'smooth' }); else scroll.scrollTop = target;
  }
  requestAnimationFrame(() => follow(pointAt(s).y));
  // 지도를 열 때: 출발 지점에서 오늘(또는 가장 최근 활동일)까지 걸어오기
  if (intro) {
    setTimeout(() => {
      if (walking || !document.body.contains(scroll)) return;
      walkTo(introTo, { pxPerSec: 85, minDur: 3000, maxDur: 14000 }).then(() => onIntroDone && onIntroDone(introTo));
    }, 450);
  }

  // 걷기: 일정한 걸음 속도(초당 px)로 이동하고, 발을 디딜 때마다 통통 튀어 '날아가는' 느낌이 없게 합니다.
  const STEP_MS = 220; // 한 걸음 0.22초
  function walkTo(i, { pxPerSec = 95, minDur = 1500, maxDur = 5000 } = {}) {
    const target = sOfDay[i];
    if (Math.abs(target - s) < 2) {
      s = target; place(pointAt(s)); follow(pointAt(s).y);
      return Promise.resolve();
    }
    walking = true;
    scroll.classList.add('busy');
    const from = s, dist = Math.abs(target - from);
    const dur = Math.max(minDur, Math.min(maxDur, (dist / pxPerSec) * 1000));
    return new Promise((res) => {
      const t0 = performance.now();
      let lastFrame = -1;
      const step = (t) => {
        const el = t - t0;
        const k = Math.min(1, el / dur);
        // 처음과 끝만 살짝 부드럽게, 나머지는 같은 빠르기
        const e = k < 0.08 ? (k * k) / 0.16 : k > 0.92 ? 1 - ((1 - k) * (1 - k)) / 0.16 : 0.04 + (k - 0.08) * (0.92 / 0.84);
        s = from + (target - from) * Math.min(1, Math.max(0, e));
        const p = pointAt(s);
        place(p);
        const flip = (target > from ? 1 : -1) * Math.sign(p.dx || 1) < 0;
        const phase = (el % STEP_MS) / STEP_MS;
        const hop = Math.round(Math.sin(phase * Math.PI) * 6); // 걸음마다 6px 통통
        wimg.style.transform = `translateY(${-hop}px)${flip ? ' scaleX(-1)' : ''}`;
        const f = Math.floor(el / STEP_MS) % 3;
        if (f !== lastFrame) { lastFrame = f; wimg.src = frames[f]; sfx.step(); }
        follow(p.y);
        if (k < 1) requestAnimationFrame(step);
        else {
          wimg.src = idle; wimg.style.transform = '';
          walking = false; scroll.classList.remove('busy');
          res();
        }
      };
      requestAnimationFrame(step);
    });
  }

  return {
    el: scroll,
    walkTo,
    get walking() { return walking; },
    focus(i) { if (nodeEls[i]) follow(nodes[i].y); },
    nodeEl: (i) => nodeEls[i],
  };
}

function segDist(p, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
}
