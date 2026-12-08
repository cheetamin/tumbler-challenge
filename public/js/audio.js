// 자체 생성 8비트 효과음·배경음 (WebAudio, 음원 파일 없음 → 저작권 걱정 없음)
// 사용자가 처음 화면을 누른 뒤에만 소리가 나고, 음소거·볼륨 설정은 이 기기에 저장됩니다.

const KEY = 'tc_audio_v1';
let ctx = null, master = null, bgmGain = null, bgmTimer = null, unlocked = false;
const st = (() => {
  try { return { muted: false, volume: 0.6, bgm: false, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { return { muted: false, volume: 0.6, bgm: false }; }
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
  bgmGain.gain.value = 0.18;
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

// 아주 조용한 숲 배경음 (8마디 반복)
const MELODY = [659, 0, 784, 0, 880, 784, 659, 0, 587, 0, 659, 0, 523, 0, 0, 0, 659, 0, 784, 0, 880, 0, 1047, 0, 988, 880, 784, 0, 659, 0, 0, 0];
const BASS = [131, 131, 196, 196, 175, 175, 196, 196];
function startBgm() {
  if (bgmTimer || !ensure() || st.muted) return;
  let step = 0;
  const beat = 0.22;
  const tick = () => {
    const f = MELODY[step % MELODY.length];
    if (f) tone(f, 0, beat * 0.9, { type: 'square', vol: 0.05, dest: bgmGain });
    if (step % 4 === 0) tone(BASS[(step / 4) % BASS.length], 0, beat * 3.6, { type: 'triangle', vol: 0.12, dest: bgmGain });
    step++;
  };
  tick();
  bgmTimer = setInterval(tick, beat * 1000);
}
function stopBgm() { clearInterval(bgmTimer); bgmTimer = null; }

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
