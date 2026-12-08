// 체험용 예시 학급: 선생님들이 비밀번호 없이 관리실·학생 화면을 둘러볼 수 있도록
// 학생 12명·약속·날짜별 기록·응원 하트가 미리 채워진 학급을 그때그때 새로 만듭니다.
// - 방문자마다 따로 만들어지므로 마음껏 눌러 봐도 다른 사람에게 영향이 없습니다.
// - 6시간이 지난 예시 학급은 자동으로 지워집니다.
// - 전체 관리자 통계·만족도 결과에는 들어가지 않습니다 (teachers.display_name = SAMPLE_MARK).
// - D1 쿼리 수를 줄이려고 값은 이 파일 안의 고정 문장·서버가 만든 id 뿐이라 SQL 문자열로 묶어 넣습니다.

import { TIMES, addDays, DEFAULT_TITLE } from '../public/js/shared.js';
import { newId, randomBytes, toHex } from './lib.js';

export const SAMPLE_MARK = '__sample__';
export const SAMPLE_TTL = 6 * 3600e3;

const STUDENTS = [
  ['김하늘', '초록이', 'green'], ['이바다', '파랑물병', 'blue'], ['박숲', '숲지킴이', 'green'], ['최별', '반짝별', 'purple'],
  ['정구름', '구름텀블', 'blue'], ['강나래', '분홍토끼', 'pink'], ['조은솔', '솔솔이', 'green'], ['윤다온', '다온텀블', 'purple'],
  ['장하람', '하람이', 'pink'], ['임새봄', '봄봄이', 'green'], ['한가람', '가람물병', 'blue'], ['오서윤', '윤슬이', 'pink'],
];
const PLANS = [
  ['일회용 컵 쓰레기가 바다 생물을 아프게 한대요.', '아침마다 텀블러에 물을 담아 와요.', '텀블러를 가방 옆 주머니에 꽂아 둬요.'],
  ['우리 학교 쓰레기통에 종이컵이 너무 많았어요.', '정수기 물은 꼭 텀블러로 마셔요.', '책상 위에 텀블러 스티커를 붙여요.'],
  ['지구가 더 더워지지 않게 돕고 싶어요.', '쉬는 시간마다 텀블러로 물을 마셔요.', '현관에 텀블러를 놓아 두고 나가요.'],
  ['엄마랑 환경 영상을 보고 마음먹었어요.', '체육 시간 뒤에 텀블러에 물을 받아요.', '알림장 맨 위에 텀블러 그림을 그려요.'],
  ['동생에게 멋진 누나가 되고 싶어요.', '급식 시간에 텀블러를 들고 가요.', '친구와 서로 텀블러 챙겼는지 물어봐요.'],
];
const YES = [
  ['아침에 텀블러에 물을 받아서 1교시 끝나고 마셨어요.', '종이컵을 하나도 안 써서 뿌듯했어요!'],
  ['점심 먹고 정수기에서 텀블러로 물을 마셨어요.', '친구도 따라 텀블러를 꺼내서 기뻤어요.'],
  ['체육 끝나고 텀블러 물을 시원하게 마셨어요.', '땀 흘린 뒤라 더 맛있었어요.'],
  ['쉬는 시간마다 텀블러로 물을 마셨어요.', '물을 많이 마셔서 몸도 튼튼해질 것 같아요.'],
  ['텀블러를 깨끗이 씻어서 다시 물을 담았어요.', '내 텀블러가 점점 좋아져요.'],
  ['종이컵 대신 텀블러로 우유를 옮겨 마셨어요.', '오늘도 지구를 조금 지킨 것 같아요.'],
];
const NO = [
  ['아침에 늦잠을 자서 텀블러를 깜빡했어요.', '내일은 전날 밤에 가방 옆에 꺼내 둘게요.'],
  ['텀블러를 씻어 놓고 집에 두고 왔어요.', '씻은 뒤에는 바로 가방에 넣을게요.'],
];
const q = (v) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const row = (vals) => `(${vals.map(q).join(',')})`;
const isWeekend = (d) => [0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay());
function stepWeekday(d, dir) { do d = addDays(d, dir); while (isWeekend(d)); return d; }
function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }
function makeRng() { return () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32; }

/** 지난 평일 5일 + 오늘 + 앞으로 평일 4일 = 10일. 오늘은 늘 활동일 (주말에 열어 봐도 오늘 기록을 써 볼 수 있게) */
export function sampleDates(today) {
  const past = []; let d = today;
  for (let i = 0; i < 5; i++) { d = stepWeekday(d, -1); past.unshift(d); }
  const future = []; d = today;
  for (let i = 0; i < 4; i++) { d = stepWeekday(d, 1); future.push(d); }
  return [...past, today, ...future];
}

/** 예시 학급을 새로 만들고 { teacherId, classId, code, studentIds } 를 돌려줍니다. */
export async function createSampleClass(env, opts, tries = 2) {
  try { return await buildSample(env, opts); } catch (e) {
    if (tries > 1 && String(e.message || e).includes('UNIQUE')) return createSampleClass(env, opts, tries - 1); // 반 코드가 우연히 겹치면 한 번 더
    throw e;
  }
}
async function buildSample(env, { today, now, pwHash }) {
  const rng = makeRng();
  const tid = newId(), cid = newId();
  const code = 'EX' + Array.from({ length: 5 }, () => 'ABCDEFGHJKMNPQRSTVWXYZ23456789'[Math.floor(rng() * 30)]).join('');
  const dates = sampleDates(today);
  const sids = STUDENTS.map(() => newId());
  const stmts = [];
  stmts.push(`INSERT INTO teachers (id, display_name, pw_hash, pw_salt, school, region, school_code, created_at) VALUES ${row([tid, SAMPLE_MARK, pwHash, toHex(randomBytes(16)), '행복초등학교', '', '', now])}`);
  stmts.push(`INSERT INTO classes (id, teacher_id, code, name, title, require_pin, plan_start, plan_count, plan_skip_weekends, plan_excluded, created_at, updated_at) VALUES ${row([cid, tid, code, '4학년 1반 지구반 (예시)', DEFAULT_TITLE, 0, dates[0], dates.length, 1, '[]', now, now])}`);
  stmts.push(`INSERT INTO activity_days (class_id, date) VALUES ${dates.map((d) => row([cid, d])).join(',')}`);
  stmts.push(`INSERT INTO students (id, class_id, number, name, alias, avatar, created_at, updated_at) VALUES ${STUDENTS.map(([n, a, av], i) => row([sids[i], cid, i + 1, n, a, av, now, now])).join(',')}`);
  // 약속: 11번 학생만 아직 안 씀 (현황표에서 빈칸이 어떻게 보이는지 볼 수 있게)
  stmts.push(`INSERT INTO plans (student_id, reason, method, remember, updated_at) VALUES ${sids.filter((_, i) => i !== 10).map((id, i) => row([id, ...PLANS[i % PLANS.length], now])).join(',')}`);
  // 날짜별 기록: 지난날은 대부분 기록, 오늘은 절반쯤만 (1번 김하늘은 오늘 아직 안 써서 학생 체험 때 직접 써 볼 수 있음)
  const recs = [], shared = [];
  const todayIdx = dates.indexOf(today);
  sids.forEach((sid, si) => {
    dates.slice(0, todayIdx + 1).forEach((date, di) => {
      const isToday = di === todayIdx;
      if (isToday && si % 3 === 0) return; // 오늘은 1·4·7·10번이 아직 안 씀 (8명 기록)
      if (!isToday && si !== 0 && rng() < 0.08) return; // 가끔 미기록
      if (si === 7 && di === 2) { recs.push(row([newId(), sid, cid, date, 'excused', '[]', '', '', null, 0, 0, 1, 1, now, now])); return; }
      const yes = si === 0 ? di !== 1 : rng() < 0.84;
      const [content, refl] = yes ? pick(rng, YES) : pick(rng, NO);
      const times = yes ? [...new Set([pick(rng, TIMES.slice(0, 5)), pick(rng, TIMES.slice(0, 5))])] : [];
      const sh = si === 0 || rng() < 0.75 ? 1 : 0;
      const id = newId();
      const at = Math.round(now - (todayIdx - di) * 864e5 - (10 + rng() * 170) * 60e3); // 하루 전·이틀 전 … 몇 분~몇 시간 전
      recs.push(row([id, sid, cid, date, yes ? 'yes' : 'no', JSON.stringify(times), content, refl, null, sh, 0, 0, 1, at, at]));
      if (sh) shared.push({ id, si });
    });
  });
  stmts.push(`INSERT INTO records (id, student_id, class_id, date, status, times, content, reflection, photo_id, shared, hidden, excused_by_teacher, version, created_at, updated_at) VALUES ${recs.join(',')}`);
  // 응원 하트
  const hearts = [];
  for (const r of shared) {
    const n = Math.floor(rng() * 5);
    const fans = new Set();
    for (let k = 0; k < n; k++) { const f = Math.floor(rng() * sids.length); if (f !== r.si) fans.add(f); }
    fans.forEach((f) => hearts.push(row([r.id, sids[f], now])));
  }
  if (hearts.length) stmts.push(`INSERT INTO reactions (record_id, student_id, created_at) VALUES ${hearts.join(',')}`);
  await env.DB.batch(stmts.map((s) => env.DB.prepare(s)));
  return { teacherId: tid, classId: cid, code, studentIds: sids };
}

/** 오래된 예시 학급 정리 (모든 표를 한 번씩만 지움) */
export async function cleanupSamples(env, now) {
  const cutoff = now - SAMPLE_TTL;
  const old = await env.DB.prepare('SELECT COUNT(*) AS n FROM teachers WHERE display_name = ? AND created_at < ?').bind(SAMPLE_MARK, cutoff).first();
  if (!old || !old.n) return 0;
  const T = `SELECT id FROM teachers WHERE display_name = '${SAMPLE_MARK}' AND created_at < ${Number(cutoff)}`;
  const C = `SELECT id FROM classes WHERE teacher_id IN (${T})`;
  const S = `SELECT id FROM students WHERE class_id IN (${C})`;
  await env.DB.batch([
    `DELETE FROM sessions WHERE role = 'student' AND subject_id IN (${S})`,
    `DELETE FROM reactions WHERE record_id IN (SELECT id FROM records WHERE class_id IN (${C}))`,
    `DELETE FROM records WHERE class_id IN (${C})`,
    `DELETE FROM photos WHERE class_id IN (${C})`,
    `DELETE FROM plans WHERE student_id IN (${S})`,
    `DELETE FROM reflections WHERE student_id IN (${S})`,
    `DELETE FROM feedback WHERE class_id IN (${C}) OR (role = 'teacher' AND subject_id IN (${T}))`,
    `DELETE FROM students WHERE class_id IN (${C})`,
    `DELETE FROM activity_days WHERE class_id IN (${C})`,
    `DELETE FROM sessions WHERE role = 'teacher' AND subject_id IN (${T})`,
    `DELETE FROM classes WHERE teacher_id IN (${T})`,
    `DELETE FROM teachers WHERE display_name = '${SAMPLE_MARK}' AND created_at < ${Number(cutoff)}`,
  ].map((s) => env.DB.prepare(s)));
  return old.n;
}
