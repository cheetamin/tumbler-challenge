// 자체 생성 8비트 효과음·배경음 (WebAudio, 음원 파일 없음 → 저작권 걱정 없음)
// 사용자가 처음 화면을 누른 뒤에만 소리가 나고, 음소거·볼륨 설정은 이 기기에 저장됩니다.

const KEY = 'tc_audio_v2'; // v2: 배경 음악이 기본으로 켜짐
let ctx = null, master = null, bgmGain = null, unlocked = false;
const st = (() => {
  try {
    const old = JSON.parse(localStorage.getItem('tc_audio_v1') || '{}');
    return { muted: !!old.muted, volume: old.volume ?? 0.6, bgm: true, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch { return { muted: false, volume: 0.6, bgm: true }; }
})();
const listeners = new Set();

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* 저장 불가 기기 */ }
  listeners.forEach((f) => f(st));
}
function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = st.muted ? 0 : st.volume * 0.5;
  master.connect(ctx.destination);
  bgmGain = ctx.createGain();
  bgmGain.gain.value = 1.0;
  bgmGain.connect(master);
  return ctx;
}
export function unlockAudio() {
  if (unlocked) return;
  unlocked = true;
  const c = ensure();
  if (c && c.state === 'suspended') c.resume();
  if (st.bgm && !st.muted) startBgm();
}
// 화면을 처음 누르는 순간 소리를 깨움 (브라우저 자동 재생 규칙)
['pointerdown', 'keydown', 'touchstart'].forEach((ev) => document.addEventListener(ev, () => unlockAudio(), { once: true, capture: true }));

function tone(freq, start, dur, { type = 'square', vol = 0.25, slide = 0, dest } = {}) {
  const c = ensure();
  if (!c || st.muted || !unlocked) return;
  const t0 = c.currentTime + start;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.linearRampToValueAtTime(freq + slide, t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g); g.connect(dest || master);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
function noise(start, dur, vol = 0.08) {
  const c = ensure();
  if (!c || st.muted || !unlocked) return;
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const s = c.createBufferSource(), g = c.createGain();
  s.buffer = buf; g.gain.value = vol;
  s.connect(g); g.connect(master);
  s.start(c.currentTime + start);
}

export const sfx = {
  tap: () => tone(880, 0, 0.05, { vol: 0.12 }),
  step: () => noise(0, 0.04, 0.035),
  open: () => { tone(392, 0, 0.08, { vol: 0.12 }); tone(523, 0.07, 0.08, { vol: 0.12 }); tone(784, 0.14, 0.12, { vol: 0.12 }); },
  save: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.08, 0.14, { vol: 0.16 })),
  sprout: () => [392, 523, 659].forEach((f, i) => tone(f, i * 0.1, 0.16, { vol: 0.14, type: 'triangle' })),
  stamp: () => { noise(0, 0.08, 0.12); tone(110, 0, 0.12, { type: 'triangle', vol: 0.35 }); tone(1319, 0.1, 0.2, { vol: 0.09 }); },
  heart: () => { tone(988, 0, 0.07, { vol: 0.12 }); tone(1319, 0.06, 0.12, { vol: 0.12 }); },
  locked: () => tone(220, 0, 0.14, { vol: 0.12, slide: -60 }),
  error: () => { tone(330, 0, 0.12, { vol: 0.14 }); tone(247, 0.12, 0.18, { vol: 0.14 }); },
  fanfare: () => [523, 523, 523, 659, 784, 659, 784, 1047].forEach((f, i) => tone(f, [0, .12, .24, .36, .6, .78, .9, 1.08][i], i === 7 ? 0.5 : 0.14, { vol: 0.16 })),
};

// ================================================================= 배경 음악 (직접 작곡한 8비트 곡 6개, 장면마다 바뀜)
// 표기: 한 칸 = 8분음표(왈츠는 한 마디 6칸). '-' 는 앞 음을 늘임, '.' 은 쉼.
// 드럼: k 북, s 작은북, h 하이햇. 화음은 마디마다 하나 (아르페지오·베이스가 따라감).
const TRACKS = {
  // 시작·입장: 해 뜨는 학교 마당 같은 밝은 행진곡
  title: {
    bpm: 132, bar: 8, lead: 'square', drums: 'k.h.s.hkh',
    chords: 'C G Am F C F G C',
    mel: `E5 - G5 - C6 - G5 - | D5 - G5 - B5 - G5 A5 | C6 - B5 A5 E5 - A5 - | F5 - A5 - G5 F5 E5 D5 |
          E5 G5 C6 - E6 - D6 C6 | A5 - C6 - F5 - A5 - | G5 - B5 D6 - C6 B5 A5 | C6 - G5 - C6 - . .`,
  },
  // 모험 지도: 통통 걷는 소풍 노래
  map: {
    bpm: 118, bar: 8, lead: 'square', drums: 'k.hsk.hs', swing: 0.12,
    chords: 'C Am F G C Em F G',
    mel: `C5 . E5 . G5 . E5 . | A5 . C6 . A5 . E5 . | F5 . A5 . C6 - A5 . | G5 . B5 . D6 - B5 . |
          C6 . B5 . A5 . G5 . | E5 . G5 . B5 - G5 . | F5 . E5 . D5 . F5 . | D5 - G5 - B5 - . .`,
  },
  // 약속·기록 쓰기: 오르골처럼 잔잔하게 (생각할 때 방해되지 않게)
  write: {
    bpm: 88, bar: 8, lead: 'triangle', drums: '....h...', soft: true,
    chords: 'C Em F G Am Em F G',
    mel: `E5 - - - G5 - C6 - | B5 - - - G5 - E5 - | A5 - - - C6 - A5 - | G5 - - - - - D5 - |
          E5 - C5 - E5 - A5 - | G5 - - - E5 - B4 - | C5 - F5 - A5 - C6 - | B5 - - - D5 - G5 -`,
  },
  // 친구들: 깡충깡충 장난꾸러기 셔플
  friends: {
    bpm: 140, bar: 8, lead: 'square', drums: 'k.hsk.hs', swing: 0.18,
    chords: 'C A7 Dm G C A7 Dm G',
    mel: `G5 E5 . G5 . E5 C5 . | A5 . G5 . E5 . C#5 . | D5 . F5 . A5 . F5 . | G5 . F5 . E5 . D5 . |
          G5 E5 . G5 . C6 . . | A5 . C#6 . E6 . C#6 . | D6 . A5 . F5 . D5 . | G5 - B5 - D6 - . .`,
  },
  // 우리 반 정원: 꽃밭 왈츠 (3/4)
  garden: {
    bpm: 140, bar: 6, lead: 'triangle', drums: 'k.h.h.',
    chords: 'C F G C Am F G C',
    mel: `E5 - - G5 - C6 | A5 - - - C6 A5 | G5 - - B5 - D6 | C6 - - - - . |
          E6 - - D6 - C6 | A5 - - C6 - A5 | G5 - D5 - B5 - | C6 - - - - .`,
  },
  // 완주·축하: 반짝반짝 축제
  party: {
    bpm: 150, bar: 8, lead: 'square', drums: 'kkhsk.hs',
    chords: 'C F G C C F G C',
    mel: `C5 E5 G5 C6 - G5 C6 - | A5 - F5 - A5 C6 A5 - | B5 - G5 - D6 - B5 - | C6 - E6 - C6 - . . |
          E6 D6 C6 D6 E6 - E6 - | F6 - C6 - A5 - F5 - | G5 A5 B5 C6 D6 - B5 - | C6 - G5 - C6 - . .`,
  },
};
const CHORD = {
  C: ['C4', 'E4', 'G4'], G: ['G3', 'B3', 'D4'], Am: ['A3', 'C4', 'E4'], F: ['F3', 'A3', 'C4'],
  Em: ['E3', 'G3', 'B3'], Dm: ['D4', 'F4', 'A4'], A7: ['A3', 'C#4', 'E4', 'G4'],
};
const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function hz(n) {
  const m = /^([A-G])(#?)(\d)$/.exec(n);
  if (!m) return 0;
  const midi = 12 * (+m[3] + 1) + SEMI[m[1]] + (m[2] ? 1 : 0);
  return 440 * Math.pow(2, (midi - 69) / 12);
}
// 곡을 칸 단위 목록으로 풀어 두기
for (const t of Object.values(TRACKS)) {
  const toks = t.mel.replace(/\|/g, ' ').trim().split(/\s+/);
  t.steps = toks.map((tok, i) => {
    if (tok === '-' || tok === '.') return null;
    let len = 1;
    while (toks[i + len] === '-') len++;
    return { f: hz(tok), len };
  });
  t.chordList = t.chords.split(' ').map((c) => ({ notes: CHORD[c].map(hz), root: hz(CHORD[c][0]) / 2 }));
}

let bgmBus = null, scene = 'title', player = null;
function bus() {
  const c = ensure();
  if (!c) return null;
  if (bgmBus) return bgmBus;
  // 부드럽게 (높은 소리 깎기) + 살짝 메아리
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3600;
  const delay = c.createDelay(1); delay.delayTime.value = 0.27;
  const fb = c.createGain(); fb.gain.value = 0.22;
  const wet = c.createGain(); wet.gain.value = 0.22;
  delay.connect(fb); fb.connect(delay); delay.connect(wet);
  lp.connect(bgmGain); wet.connect(bgmGain);
  bgmBus = { dry: lp, echo: delay };
  return bgmBus;
}
function voice(out, f, t0, dur, { type = 'square', vol = 0.05, attack = 0.008, echo = false } = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + attack);
  g.gain.setValueAtTime(vol, t0 + Math.max(attack, dur * 0.55));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(out.gain);
  if (echo) g.connect(bgmBus.echo);
  o.start(t0); o.stop(t0 + dur + 0.03);
}
function drum(out, kind, t0, soft) {
  const k = soft ? 0.5 : 1;
  if (kind === 'k') { // 통통한 북
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(150, t0); o.frequency.exponentialRampToValueAtTime(48, t0 + 0.12);
    g.gain.setValueAtTime(0.32 * k, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.14);
    o.connect(g); g.connect(out.gain); o.start(t0); o.stop(t0 + 0.16);
    return;
  }
  const len = kind === 's' ? 0.09 : 0.03;
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * len), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = ctx.createBufferSource(), g = ctx.createGain(), hp = ctx.createBiquadFilter();
  hp.type = 'highpass'; hp.frequency.value = kind === 's' ? 1500 : 6500;
  src.buffer = buf; g.gain.value = (kind === 's' ? 0.11 : 0.05) * k;
  src.connect(hp); hp.connect(g); g.connect(out.gain); src.start(t0);
}
function makePlayer(name) {
  const t = TRACKS[name] || TRACKS.title;
  const b = bus();
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  gain.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.6);
  gain.connect(b.dry);
  const out = { gain };
  const stepDur = 60 / t.bpm / 2;
  let i = 0, next = ctx.currentTime + 0.08;
  const total = t.steps.length;
  const schedule = () => {
    if (next < ctx.currentTime) next = ctx.currentTime + 0.05; // 탭이 잠들었다 깨어났을 때
    while (next < ctx.currentTime + 0.15) {
      const s = i % total, inBar = s % t.bar, barNo = Math.floor(s / t.bar) % t.chordList.length;
      const ch = t.chordList[barNo];
      const at = next + (t.swing && inBar % 2 ? t.swing * stepDur : 0);
      const n = t.steps[s];
      if (n) voice(out, n.f, at, n.len * stepDur * 0.95, { type: t.lead, vol: t.lead === 'square' ? 0.045 : 0.11, echo: true });
      // 반짝이는 아르페지오 (한 옥타브 위, 아주 작게)
      voice(out, ch.notes[inBar % ch.notes.length] * 2, at, stepDur * 0.8, { type: 'sine', vol: t.soft ? 0.03 : 0.022 });
      // 베이스: 마디 첫 칸은 길게, 중간에 5도로 통통
      if (inBar === 0) voice(out, ch.root, at, stepDur * (t.bar === 6 ? 2 : 3), { type: 'triangle', vol: 0.16 });
      else if (inBar === t.bar / 2 || (t.bar === 6 && inBar % 2 === 0)) voice(out, ch.root * 1.5, at, stepDur * 1.6, { type: 'triangle', vol: 0.11 });
      const dk = t.drums[inBar % t.drums.length];
      if (dk && dk !== '.') drum(out, dk, at, t.soft);
      next += stepDur; i++;
    }
  };
  schedule();
  const timer = setInterval(schedule, 40);
  return {
    name,
    stop(fade = 0.45) {
      clearInterval(timer);
      const now = ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0.0001, now + fade);
      setTimeout(() => gain.disconnect(), (fade + 0.3) * 1000);
    },
  };
}
function startBgm() {
  if (!ensure() || st.muted || !st.bgm || !unlocked) return;
  if (player && player.name === scene) return;
  if (player) player.stop();
  player = makePlayer(scene);
}
function stopBgm() { if (player) { player.stop(0.3); player = null; } }

export const audio = {
  get state() { return { ...st }; },
  onChange(f) { listeners.add(f); return () => listeners.delete(f); },
  setMuted(m) {
    st.muted = !!m;
    if (master) master.gain.value = st.muted ? 0 : st.volume * 0.5;
    if (st.muted) stopBgm(); else if (st.bgm && unlocked) startBgm();
    save();
  },
  setVolume(v) {
    st.volume = Math.max(0, Math.min(1, v));
    if (master && !st.muted) master.gain.value = st.volume * 0.5;
    save();
  },
  /** 장면에 맞는 곡으로 바꾸기: title · map · write · friends · garden · party */
  scene(name) {
    if (!TRACKS[name] || name === scene) return;
    scene = name;
    if (player) startBgm();
  },
  setBgm(on) {
    st.bgm = !!on;
    if (on && !st.muted && unlocked) startBgm(); else stopBgm();
    save();
  },
};
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend(); else if (unlocked) ctx.resume();
});
