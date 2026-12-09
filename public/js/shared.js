// 서버(Worker)와 화면이 함께 쓰는 규칙 — 활동 기간 계산, 입력 제한, 표시 문구
// 표준 JS 만 사용합니다 (Workers·브라우저 양쪽에서 동작).

export const DEFAULT_TITLE = '용기내 챌린지: 지구 지킴이의 모험';
export const MISSION = '학교에서 일회용 컵 대신 개인 텀블러를 사용하겠습니다.';
export const MISSION_SHORT = '학교에서 개인 텀블러 사용하기';
export const MIN_DAYS = 1;
export const MAX_DAYS = 30;
export const MAX_STUDENTS = 40;

export const AVATARS = [
  { id: 'green', label: '초록 텀블러', color: '#8fd9b0' },
  { id: 'pink', label: '분홍 텀블러', color: '#f5a9c3' },
  { id: 'blue', label: '하늘 텀블러', color: '#9ccbf2' },
  { id: 'purple', label: '보라 텀블러', color: '#c3a6ef' },
];
export const AVATAR_IDS = AVATARS.map((a) => a.id);

export const TIMES = ['등교 후', '쉬는 시간', '점심시간', '체육 후', '하교 전', '기타'];

export const LIMITS = {
  alias: 8, planField: 120, content: 300, reflection: 300, finalField: 300, comment: 300,
};

// 날짜별 장면 (같은 미션, 다른 장소). 마지막 날은 언제나 지구 지킴이 광장.
export const SCENES = [
  { id: 'school', name: '학교 출발', bg: 'school_courtyard' },
  { id: 'spring', name: '샘터', bg: 'water_station' },
  { id: 'forest', name: '숲길', bg: 'friends_bench' },
  { id: 'garden', name: '함께하는 정원', bg: 'garden_empty' },
];
export const FINAL_SCENE = { id: 'plaza', name: '지구 지킴이 광장', bg: 'celebration_podium' };
export function sceneFor(dayIndex, total) {
  if (dayIndex === total - 1) return FINAL_SCENE;
  return SCENES[dayIndex % SCENES.length];
}

// 지도 탐험 구역 이름 (5일마다 1구역)
export const ZONE_NAMES = ['새싹 숲길', '맑은 샘터 계곡', '벚꽃 언덕', '초록 정원 마을', '반짝 시냇가', '지구 지킴이 광장'];
export const DAYS_PER_ZONE = 5;
export function zoneSizes(total) {
  const zones = Math.max(1, Math.ceil(total / DAYS_PER_ZONE));
  const base = Math.floor(total / zones), extra = total % zones;
  // 앞 구역부터 하루씩 더 (예: 7일 → 4, 3)
  return Array.from({ length: zones }, (_, i) => base + (i < extra ? 1 : 0));
}

// ---------------------------------------------------------------- 날짜 (모두 한국 시각 기준 'YYYY-MM-DD')
const KST = 9 * 3600e3;
export function kstDate(ms) {
  return new Date(ms + KST).toISOString().slice(0, 10);
}
export function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export function addDays(s, n) {
  const d = new Date(s + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function weekday(s) {
  return new Date(s + 'T00:00:00Z').getUTCDay(); // 0=일
}
const WD = ['일', '월', '화', '수', '목', '금', '토'];
export function fmtDate(s, { year = false } = {}) {
  if (!isDate(s)) return '';
  const [y, m, d] = s.split('-').map(Number);
  return `${year ? `${y}. ` : ''}${m}/${d}(${WD[weekday(s)]})`;
}
export function fmtDateLong(s) {
  if (!isDate(s)) return '';
  const [y, m, d] = s.split('-').map(Number);
  return `${y}년 ${m}월 ${d}일 ${WD[weekday(s)]}요일`;
}

/** 시작일·일수·주말 제외·제외 날짜로 실제 활동 날짜 목록을 만듭니다. */
export function generateDates(start, count, skipWeekends, excluded = []) {
  if (!isDate(start)) return [];
  const ex = new Set(excluded.filter(isDate));
  const out = [];
  let d = start;
  for (let guard = 0; out.length < count && guard < 400; guard++, d = addDays(d, 1)) {
    const w = weekday(d);
    if (skipWeekends && (w === 0 || w === 6)) continue;
    if (ex.has(d)) continue;
    out.push(d);
  }
  return out;
}

/** 활동일 상태: past / today / future (서버 시각 기준) */
export function dayState(date, today) {
  return date < today ? 'past' : date === today ? 'today' : 'future';
}

// ---------------------------------------------------------------- 정원 성장
export function gardenStage(percent) {
  if (percent >= 75) return 4;
  if (percent >= 50) return 3;
  if (percent >= 25) return 2;
  return 1;
}
export const STAGE_NAMES = ['', '새싹 나무', '어린 나무', '쑥쑥 나무', '큰 정원 나무'];

// ---------------------------------------------------------------- 별명 필터 (아주 기본적인 비속어·개인정보 차단)
const BAD = ['시발', '씨발', 'ㅅㅂ', '병신', 'ㅂㅅ', '개새', '새끼', '존나', 'ㅈㄴ', '미친', '꺼져', '닥쳐', '죽어', '바보', '멍청', '찐따', '애미', '느금', 'fuck', 'shit', 'sex', '섹스'];
export function checkAlias(raw) {
  const v = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!v) return { ok: false, message: '텀블러 이름을 지어 주세요.' };
  if ([...v].length > LIMITS.alias) return { ok: false, message: `텀블러 이름은 ${LIMITS.alias}글자까지 쓸 수 있어요.` };
  if (!/^[가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9 ]+$/.test(v)) return { ok: false, message: '한글, 영어, 숫자로만 지어 주세요.' };
  if (/\d{3,}/.test(v)) return { ok: false, message: '숫자는 두 개까지만 넣을 수 있어요.' };
  const low = v.toLowerCase().replace(/\s/g, '');
  if (BAD.some((w) => low.includes(w))) return { ok: false, message: '친구가 들어도 기분 좋은 이름으로 지어 주세요.' };
  return { ok: true, value: v };
}

// ---------------------------------------------------------------- 만족도 조사
export const SURVEYS = {
  student: {
    title: '지구 지킴이 만족도 조사',
    intro: '벌써 3일이나 기록했어요! 지금까지 챌린지가 어땠는지 알려 주세요.',
    questions: ['용기내 챌린지 활동이 재미있었나요?', '학교에서 텀블러를 쓰는 습관을 기르는 데 도움이 되었나요?', '친구들의 실천 이야기를 보며 힘이 났나요?', '다음에도 이런 환경 챌린지에 참여하고 싶나요?'],
    commentLabel: '더 좋아졌으면 하는 점 (선택)',
  },
  teacher: {
    title: '선생님 만족도 조사',
    intro: '활동 3일차가 지났어요! 지금까지 사용해 보신 느낌을 알려 주세요. (결과는 프로그램 제작자만 봅니다)',
    questions: ['학생들의 텀블러 사용 실천 습관 형성에 도움이 되었나요?', '활동 기간 설정·명단·기록 확인 기능이 편리했나요?', '학생들이 화면을 쉽게 사용했나요?', '다른 선생님께 추천하고 싶으신가요?'],
    commentLabel: '개선 의견이나 바라는 점 (선택)',
  },
};
export function normalizeFeedback(role, body) {
  const s = SURVEYS[role];
  const a = Array.isArray(body && body.answers) ? body.answers : [];
  if (a.length !== s.questions.length || !a.every((x) => Number.isInteger(x) && x >= 1 && x <= 5)) return null;
  return { answers: a, comment: String((body && body.comment) || '').slice(0, 500) };
}

// 시·도 교육청 코드 (나이스 학교 검색용)
export const REGIONS = [
  ['', '전체'], ['B10', '서울'], ['C10', '부산'], ['D10', '대구'], ['E10', '인천'], ['F10', '광주'], ['G10', '대전'], ['H10', '울산'], ['I10', '세종'],
  ['J10', '경기'], ['K10', '강원'], ['M10', '충북'], ['N10', '충남'], ['P10', '전북'], ['Q10', '전남'], ['R10', '경북'], ['S10', '경남'], ['T10', '제주'],
];

// ---------------------------------------------------------------- 반 코드 입력: 한글 자판으로 쳐도 영어로
// 웹 페이지는 컴퓨터의 한/영 키를 직접 바꿀 수 없어서,
// ① 휴대폰 자판이 영어로 열리도록 알려 주고 ② 한글로 쳐진 글자는 같은 자리의 영어 자판 글자로 바꿔 줍니다.
//    (두벌식 기준: ㅎㄱㄷ두 → GREEN, 햐 → GI)
const CHO = 'rRseEfaqQtTdwWczxvg';
const JUNG = ['k', 'o', 'i', 'O', 'j', 'p', 'u', 'P', 'h', 'hk', 'ho', 'hl', 'y', 'n', 'nj', 'np', 'nl', 'b', 'm', 'ml', 'l'];
const JONG = ['', 'r', 'R', 'rt', 's', 'sw', 'sg', 'e', 'f', 'fr', 'fa', 'fq', 'ft', 'fx', 'fv', 'fg', 'a', 'q', 'qt', 't', 'T', 'd', 'w', 'c', 'z', 'x', 'v', 'g'];
// 낱자 (ㄱ~ㅣ, U+3131~U+3163)
const JAMO = { 'ㄱ': 'r', 'ㄲ': 'R', 'ㄳ': 'rt', 'ㄴ': 's', 'ㄵ': 'sw', 'ㄶ': 'sg', 'ㄷ': 'e', 'ㄸ': 'E', 'ㄹ': 'f', 'ㄺ': 'fr', 'ㄻ': 'fa', 'ㄼ': 'fq', 'ㄽ': 'ft', 'ㄾ': 'fx', 'ㄿ': 'fv', 'ㅀ': 'fg', 'ㅁ': 'a', 'ㅂ': 'q', 'ㅃ': 'Q', 'ㅄ': 'qt', 'ㅅ': 't', 'ㅆ': 'T', 'ㅇ': 'd', 'ㅈ': 'w', 'ㅉ': 'W', 'ㅊ': 'c', 'ㅋ': 'z', 'ㅌ': 'x', 'ㅍ': 'v', 'ㅎ': 'g',
  'ㅏ': 'k', 'ㅐ': 'o', 'ㅑ': 'i', 'ㅒ': 'O', 'ㅓ': 'j', 'ㅔ': 'p', 'ㅕ': 'u', 'ㅖ': 'P', 'ㅗ': 'h', 'ㅘ': 'hk', 'ㅙ': 'ho', 'ㅚ': 'hl', 'ㅛ': 'y', 'ㅜ': 'n', 'ㅝ': 'nj', 'ㅞ': 'np', 'ㅟ': 'nl', 'ㅠ': 'b', 'ㅡ': 'm', 'ㅢ': 'ml', 'ㅣ': 'l' };
export function hangulToKeys(str) {
  let out = '';
  for (const ch of String(str)) {
    const c = ch.charCodeAt(0);
    if (c >= 0xac00 && c <= 0xd7a3) {
      const i = c - 0xac00;
      out += CHO[Math.floor(i / 588)] + JUNG[Math.floor((i % 588) / 28)] + JONG[i % 28];
    } else out += JAMO[ch] ?? ch;
  }
  return out;
}
/** 반 코드처럼 영어 대문자·숫자만 받는 칸 */
export function cleanCode(str, max = 12) {
  return hangulToKeys(str).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, max);
}
export function setupCodeInput(el, { max = 12, onChange } = {}) {
  if (!el) return;
  el.setAttribute('lang', 'en');
  el.setAttribute('inputmode', 'email'); // 대부분의 휴대폰 자판이 영어 배열로 열림
  el.setAttribute('autocapitalize', 'characters');
  el.setAttribute('autocorrect', 'off');
  el.setAttribute('spellcheck', 'false');
  el.style.imeMode = 'disabled'; // 지원하는 브라우저에서는 한글 입력을 막음
  let composing = false;
  const fix = () => {
    const v = cleanCode(el.value, max);
    if (v !== el.value) {
      const atEnd = el.selectionStart === el.value.length;
      el.value = v;
      if (atEnd) try { el.setSelectionRange(v.length, v.length); } catch { /* 무시 */ }
    }
    if (onChange) onChange(v);
  };
  el.addEventListener('compositionstart', () => { composing = true; });
  el.addEventListener('compositionend', () => { composing = false; setTimeout(fix, 0); });
  el.addEventListener('input', (e) => { if (!composing && !e.isComposing) fix(); });
  el.addEventListener('blur', fix);
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') fix(); });
  fix();
}
