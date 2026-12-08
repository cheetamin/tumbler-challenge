// 용기내 챌린지: 지구 지킴이의 모험 — Cloudflare Worker (API)
// 정적 화면(public/)은 Workers Static Assets 가 제공하고, /api/* 요청만 이 코드가 처리합니다.
// 날짜 판단(오늘/지난 날/미래)은 언제나 서버 시각(한국 시각)으로 합니다. 기기 시계를 바꿔도 미래 날짜는 열리지 않아요.

import {
  HttpError, json, readJson, getCookie, cookieHeader, hmac, pbkdf2, timingSafeEqualHex,
  randomBytes, b64url, toHex, newId, newPin, newClassCode, str, int, sealSmall, openSmall,
} from './lib.js';
import {
  DEFAULT_TITLE, MISSION, MIN_DAYS, MAX_DAYS, MAX_STUDENTS, AVATAR_IDS, TIMES, LIMITS, isDate, kstDate, addDays,
  generateDates, dayState, gardenStage, checkAlias, SURVEYS, normalizeFeedback, REGIONS,
} from '../public/js/shared.js';
import { SAMPLE_MARK, SAMPLE_TTL, createSampleClass, cleanupSamples } from './sample.js';

const SESSION_COOKIE = { teacher: 'tc_t', student: 'tc_s' };
const SESSION_TTL = { teacher: 12 * 3600e3, student: 45 * 24 * 3600e3 };
const ADMIN_COOKIE = 'tc_a';
const ADMIN_TTL = 4 * 3600e3;
const PBKDF2_ITER = 60000;
const PHOTO_MAX_BYTES = 450 * 1024;
const PHOTO_MAX_PER_STUDENT = 60;
const FEED_PAGE = 8;

let clock = () => Date.now();
export function __setClockForTests(fn) { clock = fn || (() => Date.now()); }
const today = () => kstDate(clock());

// ---------------------------------------------------------------- 공통
function pepper(env) {
  const p = env.PEPPER;
  if (!p || p.length < 16) throw new HttpError(500, 'server_misconfigured', '서버 비밀값(PEPPER)이 설정되지 않았어요.');
  return p;
}
const ip = (req) => req.headers.get('CF-Connecting-IP') || 'local';
const safeParse = (s, d) => { try { const v = JSON.parse(s); return v ?? d; } catch { return d; } };

async function audit(env, { classId = null, role, actorId = null, event, targetId = null }) {
  await env.DB.prepare('INSERT INTO audit_log (class_id, role, actor_id, event, target_id, created_at) VALUES (?,?,?,?,?,?)')
    .bind(classId, role, actorId, event, targetId, clock()).run();
}

// ---------------------------------------------------------------- 실패 제한
async function assertNotLocked(env, key) {
  const row = await env.DB.prepare('SELECT locked_until FROM rate_limits WHERE key = ?').bind(key).first();
  const now = clock();
  if (row && row.locked_until > now) {
    const sec = Math.ceil((row.locked_until - now) / 1000);
    throw new HttpError(429, 'too_many_attempts', `여러 번 틀려서 잠시 잠겼어요. ${Math.ceil(sec / 60)}분 뒤에 다시 해 보세요.`, { retry_after: sec });
  }
}
async function recordFailure(env, key, max, windowMs, lockMs) {
  const now = clock();
  await env.DB.prepare(`
    INSERT INTO rate_limits (key, count, window_start, locked_until) VALUES (?1, 1, ?2, 0)
    ON CONFLICT(key) DO UPDATE SET
      count = CASE WHEN window_start < ?3 THEN 1 ELSE count + 1 END,
      locked_until = CASE WHEN (CASE WHEN window_start < ?3 THEN 1 ELSE count + 1 END) >= ?4 THEN ?5 ELSE locked_until END,
      window_start = CASE WHEN window_start < ?3 THEN ?2 ELSE window_start END
  `).bind(key, now, now - windowMs, max, now + lockMs).run();
}
async function clearFailures(env, key) {
  await env.DB.prepare('DELETE FROM rate_limits WHERE key = ?').bind(key).run();
}

// ---------------------------------------------------------------- 세션
async function createSession(env, role, subjectId) {
  const token = b64url(randomBytes(32));
  const idHash = await hmac(pepper(env), `sess:${token}`);
  const now = clock();
  await env.DB.prepare('INSERT INTO sessions (id_hash, role, subject_id, created_at, expires_at) VALUES (?,?,?,?,?)')
    .bind(idHash, role, subjectId, now, now + SESSION_TTL[role]).run();
  if (Math.random() < 0.05) await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now).run();
  return cookieHeader(SESSION_COOKIE[role], token, SESSION_TTL[role] / 1000);
}
async function readSession(env, request, role) {
  const token = getCookie(request, SESSION_COOKIE[role]);
  if (!token || token.length > 100) return null;
  const idHash = await hmac(pepper(env), `sess:${token}`);
  const row = await env.DB.prepare('SELECT * FROM sessions WHERE id_hash = ? AND role = ? AND expires_at > ?').bind(idHash, role, clock()).first();
  return row ? { ...row, idHash } : null;
}

async function requireTeacher(env, request) {
  const s = await readSession(env, request, 'teacher');
  if (!s) throw new HttpError(401, 'login_required', '선생님 로그인이 필요해요.');
  const row = await env.DB.prepare(`SELECT t.id AS teacher_id, t.display_name, t.school, t.region, t.school_code, c.*
    FROM teachers t JOIN classes c ON c.teacher_id = t.id WHERE t.id = ? ORDER BY c.created_at LIMIT 1`).bind(s.subject_id).first();
  if (!row) throw new HttpError(401, 'login_required', '선생님 로그인이 필요해요.');
  return row; // row.id = class id
}

async function requireStudent(env, request) {
  const s = await readSession(env, request, 'student');
  if (!s) throw new HttpError(401, 'login_required', '다시 입장해 주세요.');
  const row = await env.DB.prepare(`
    SELECT st.id, st.number, st.name, st.alias, st.avatar, st.active, st.is_demo, st.class_id,
      c.name AS class_name, c.title, c.feed_display, c.code AS class_code
    FROM students st JOIN classes c ON c.id = st.class_id WHERE st.id = ?`).bind(s.subject_id).first();
  if (!row || !row.active) throw new HttpError(401, 'login_required', '다시 입장해 주세요.');
  return row;
}

async function classDays(env, classId) {
  const { results } = await env.DB.prepare('SELECT date FROM activity_days WHERE class_id = ? ORDER BY date').bind(classId).all();
  return results.map((r) => r.date);
}

/** 학생에게 보이는 '오늘'. 시연 학생은 모든 날짜가 열린 체험 모드입니다. */
function effectiveToday(student, days) {
  if (student.is_demo && days.length) return days[days.length - 1];
  return today();
}

// ---------------------------------------------------------------- 직렬화
function recordOut(r) {
  return {
    id: r.id, date: r.date, status: r.status, times: safeParse(r.times, []), content: r.content, reflection: r.reflection,
    photo_id: r.photo_id || null, shared: !!r.shared, hidden: !!r.hidden, excused_by_teacher: !!r.excused_by_teacher,
    version: r.version, updated_at: r.updated_at,
  };
}
function countsFor(records, days) {
  const set = new Set(days);
  const inPlan = records.filter((r) => set.has(r.date));
  return {
    total: days.length,
    yes: inPlan.filter((r) => r.status === 'yes').length,
    recorded: inPlan.filter((r) => r.status === 'yes' || r.status === 'no').length,
    excused: inPlan.filter((r) => r.status === 'excused').length,
  };
}

// ---------------------------------------------------------------- 학급 정원 (실제 레코드 기반 집계)
async function gardenFor(env, classId, days) {
  const st = await env.DB.prepare('SELECT COUNT(*) AS n FROM students WHERE class_id = ? AND active = 1 AND is_demo = 0').bind(classId).first();
  const students = st.n;
  if (!days.length) return { students, total_days: 0, yes_total: 0, participants: 0, excused: 0, target: 0, percent: 0, stage: 1, per_day: [] };
  const ph = days.map(() => '?').join(',');
  // (student_id, date) 가 UNIQUE 이므로 한 학생·한 날짜는 한 번만 집계됩니다.
  const { results } = await env.DB.prepare(`
    SELECT r.date, r.status, COUNT(*) AS n, COUNT(DISTINCT r.student_id) AS s
    FROM records r JOIN students st ON st.id = r.student_id
    WHERE r.class_id = ? AND st.active = 1 AND st.is_demo = 0 AND r.date IN (${ph})
    GROUP BY r.date, r.status`).bind(classId, ...days).all();
  const part = await env.DB.prepare(`
    SELECT COUNT(DISTINCT r.student_id) AS n FROM records r JOIN students st ON st.id = r.student_id
    WHERE r.class_id = ? AND st.active = 1 AND st.is_demo = 0 AND r.status IN ('yes','no') AND r.date IN (${ph})`).bind(classId, ...days).first();
  const yesTotal = results.filter((r) => r.status === 'yes').reduce((a, r) => a + r.n, 0);
  const excused = results.filter((r) => r.status === 'excused').reduce((a, r) => a + r.n, 0);
  const target = Math.max(0, students * days.length - excused);
  const percent = target ? Math.min(100, Math.round((yesTotal / target) * 1000) / 10) : 0;
  const perDay = days.map((d) => ({
    date: d,
    yes: (results.find((r) => r.date === d && r.status === 'yes') || {}).n || 0,
    recorded: results.filter((r) => r.date === d && (r.status === 'yes' || r.status === 'no')).reduce((a, r) => a + r.n, 0),
  }));
  return { students, total_days: days.length, yes_total: yesTotal, participants: part.n, excused, target, percent, stage: gardenStage(percent), per_day: perDay };
}

// ================================================================= 학생
async function classLookup(env, request, url) {
  const ipKey = `lookup-ip:${ip(request)}`;
  await assertNotLocked(env, ipKey);
  const code = String(url.searchParams.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const c = code ? await env.DB.prepare('SELECT id, name, title, require_pin FROM classes WHERE code = ?').bind(code).first() : null;
  if (!c) {
    await recordFailure(env, ipKey, 30, 15 * 60e3, 10 * 60e3);
    throw new HttpError(404, 'class_not_found', '학급 코드를 찾을 수 없어요. 선생님께 받은 코드를 다시 확인해 주세요.');
  }
  const { results } = await env.DB.prepare('SELECT id, number, name FROM students WHERE class_id = ? AND active = 1 AND is_demo = 0 ORDER BY number').bind(c.id).all();
  return json({ class: { name: c.name, title: c.title, require_pin: !!c.require_pin }, students: results });
}

async function studentLogin(env, request, body) {
  const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const sid = str(body.student_id, 64, { required: true, label: '이름' });
  const ipKey = `slogin-ip:${ip(request)}`;
  await assertNotLocked(env, ipKey);
  const st = await env.DB.prepare(`SELECT st.*, c.require_pin FROM students st JOIN classes c ON c.id = st.class_id
    WHERE st.id = ? AND c.code = ? AND st.active = 1 AND st.is_demo = 0`).bind(sid, code).first();
  if (!st) throw new HttpError(404, 'student_not_found', '학급 코드와 이름을 다시 골라 주세요.');
  if (st.require_pin) {
    const sKey = `slogin:${st.id}`;
    await assertNotLocked(env, sKey);
    const pin = String(body.pin || '').replace(/\D/g, '').slice(0, 8);
    if (!st.pin_hash) throw new HttpError(403, 'pin_not_issued', '아직 비밀번호(PIN)가 없어요. 선생님께 알려 주세요.');
    const h = await hmac(pepper(env), `pin:${st.id}:${pin}`);
    if (!timingSafeEqualHex(h, st.pin_hash)) {
      await recordFailure(env, sKey, 6, 10 * 60e3, 5 * 60e3);
      await recordFailure(env, ipKey, 60, 15 * 60e3, 10 * 60e3);
      throw new HttpError(401, 'bad_pin', '비밀번호(PIN)가 맞지 않아요. 선생님께 받은 숫자 4개를 확인해 주세요.');
    }
    await clearFailures(env, sKey);
  }
  const cookie = await createSession(env, 'student', st.id);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie });
}

async function studentState(env, request) {
  const me = await requireStudent(env, request);
  const days = await classDays(env, me.class_id);
  const t = effectiveToday(me, days);
  const { results: recs } = await env.DB.prepare('SELECT * FROM records WHERE student_id = ? ORDER BY date').bind(me.id).all();
  const plan = await env.DB.prepare('SELECT reason, method, remember, updated_at FROM plans WHERE student_id = ?').bind(me.id).first();
  const refl = await env.DB.prepare('SELECT memorable, difficulty, promise, learned, updated_at FROM reflections WHERE student_id = ?').bind(me.id).first();
  const fb = await env.DB.prepare("SELECT 1 AS x FROM feedback WHERE role = 'student' AND subject_id = ?").bind(me.id).first();
  const last = days[days.length - 1] || null;
  return json({
    server_now: clock(), today: t, real_today: today(), demo: !!me.is_demo,
    me: { id: me.id, number: me.number, name: me.name, alias: me.alias, avatar: me.avatar },
    class: { name: me.class_name, title: me.title || DEFAULT_TITLE, feed_display: me.feed_display },
    mission: MISSION,
    days: days.map((d, i) => ({ date: d, index: i, state: dayState(d, t) })),
    records: recs.map(recordOut),
    counts: countsFor(recs, days),
    plan: plan || null,
    reflection: refl || null,
    final_open: !!last && t >= last,
    survey_done: !!fb,
  });
}

async function studentProfile(env, request, body) {
  const me = await requireStudent(env, request);
  const a = checkAlias(body.alias);
  if (!a.ok) throw new HttpError(400, 'bad_alias', a.message);
  if (!AVATAR_IDS.includes(body.avatar)) throw new HttpError(400, 'bad_avatar', '텀블러 친구를 골라 주세요.');
  await env.DB.prepare('UPDATE students SET alias = ?, avatar = ?, updated_at = ? WHERE id = ?').bind(a.value, body.avatar, clock(), me.id).run();
  return json({ ok: true, alias: a.value, avatar: body.avatar });
}

function sentence(v, label, max) {
  const s = str(v, max, { required: true, label }).trim();
  if ([...s].length < 2) throw new HttpError(400, 'too_short', `${label}을(를) 한 문장 이상 써 주세요.`);
  return s;
}

async function studentPlan(env, request, body) {
  const me = await requireStudent(env, request);
  const reason = sentence(body.reason, '실천 이유', LIMITS.planField);
  const method = sentence(body.method, '실천 방법', LIMITS.planField);
  const remember = sentence(body.remember, '잊지 않는 방법', LIMITS.planField);
  const now = clock();
  await env.DB.prepare(`INSERT INTO plans (student_id, reason, method, remember, updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(student_id) DO UPDATE SET reason = excluded.reason, method = excluded.method, remember = excluded.remember, updated_at = excluded.updated_at`)
    .bind(me.id, reason, method, remember, now).run();
  return json({ ok: true, plan: { reason, method, remember, updated_at: now } });
}

async function assertOpenDay(env, me, date) {
  if (!isDate(date)) throw new HttpError(400, 'bad_date', '날짜가 올바르지 않아요.');
  const days = await classDays(env, me.class_id);
  if (!days.includes(date)) throw new HttpError(409, 'not_activity_day', '이 날짜는 활동일이 아니에요. 지도를 새로 열어 주세요.');
  const t = effectiveToday(me, days);
  if (dayState(date, t) === 'future') throw new HttpError(403, 'future_locked', '아직 열리지 않은 날이에요. 그날이 되면 기록할 수 있어요.');
  return days;
}

async function studentSaveRecord(env, request, date, body) {
  const me = await requireStudent(env, request);
  const days = await assertOpenDay(env, me, date);
  const status = body.status;
  if (status !== 'yes' && status !== 'no') throw new HttpError(400, 'bad_status', '실천했는지 먼저 골라 주세요.');
  let times = Array.isArray(body.times) ? body.times.filter((x) => TIMES.includes(x)) : [];
  times = [...new Set(times)];
  let content, reflection;
  if (status === 'yes') {
    if (!times.length) throw new HttpError(400, 'times_required', '텀블러를 사용한 때를 하나 이상 골라 주세요.');
    content = sentence(body.content, '실천 내용', LIMITS.content);
    reflection = sentence(body.reflection, '오늘의 소감', LIMITS.reflection);
  } else {
    times = [];
    content = sentence(body.content, '오늘 실천하기 어려웠던 까닭', LIMITS.content);
    reflection = sentence(body.reflection, '내일의 다짐', LIMITS.reflection);
  }
  const shared = body.shared ? 1 : 0;
  let photoId = body.photo_id || null;
  if (photoId) {
    const p = await env.DB.prepare('SELECT id FROM photos WHERE id = ? AND student_id = ?').bind(String(photoId).slice(0, 64), me.id).first();
    if (!p) throw new HttpError(400, 'bad_photo', '사진을 다시 올려 주세요.');
  }
  const prev = await env.DB.prepare('SELECT id, photo_id, version FROM records WHERE student_id = ? AND date = ?').bind(me.id, date).first();
  if (prev && body.base_version !== undefined && body.base_version !== null && Number(body.base_version) !== prev.version) {
    // 다른 기기에서 먼저 고친 경우: 덮어쓰기 전에 알려 줌
    if (!body.force) throw new HttpError(409, 'version_conflict', '다른 기기에서 이 날 기록을 먼저 고쳤어요. 새로 불러온 뒤 다시 저장해 주세요.');
  }
  const now = clock();
  const id = prev ? prev.id : newId();
  await env.DB.prepare(`INSERT INTO records (id, student_id, class_id, date, status, times, content, reflection, photo_id, shared, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(student_id, date) DO UPDATE SET status = excluded.status, times = excluded.times, content = excluded.content,
      reflection = excluded.reflection, photo_id = excluded.photo_id, shared = excluded.shared, excused_by_teacher = 0,
      version = records.version + 1, updated_at = excluded.updated_at`)
    .bind(id, me.id, me.class_id, date, status, JSON.stringify(times), content, reflection, photoId, shared, now, now).run();
  if (prev && prev.photo_id && prev.photo_id !== photoId) await deletePhotoIfUnused(env, prev.photo_id);
  const rec = await env.DB.prepare('SELECT * FROM records WHERE student_id = ? AND date = ?').bind(me.id, date).first();
  const { results: recs } = await env.DB.prepare('SELECT date, status FROM records WHERE student_id = ?').bind(me.id).all();
  return json({ ok: true, record: recordOut(rec), counts: countsFor(recs, days), saved_at: now });
}

async function studentShare(env, request, date, body) {
  const me = await requireStudent(env, request);
  const r = await env.DB.prepare("UPDATE records SET shared = ?, updated_at = updated_at WHERE student_id = ? AND date = ? AND status IN ('yes','no')")
    .bind(body.shared ? 1 : 0, me.id, String(date).slice(0, 10)).run();
  if (!r.meta.changes) throw new HttpError(404, 'not_found', '기록을 찾을 수 없어요.');
  return json({ ok: true, shared: !!body.shared });
}

// ---------------------------------------------------------------- 사진
function b64ToBytes(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function deletePhotoIfUnused(env, photoId) {
  await env.DB.prepare('DELETE FROM photos WHERE id = ? AND NOT EXISTS (SELECT 1 FROM records WHERE photo_id = ?)').bind(photoId, photoId).run();
}
async function studentUploadPhoto(env, request) {
  const me = await requireStudent(env, request);
  const body = await readJson(request, 700 * 1024);
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
  if (!m) throw new HttpError(400, 'bad_photo', '사진 형식이 올바르지 않아요. 다른 사진으로 해 보세요.');
  let bytes;
  try { bytes = b64ToBytes(m[1]); } catch { throw new HttpError(400, 'bad_photo', '사진을 읽을 수 없어요.'); }
  if (bytes.length > PHOTO_MAX_BYTES) throw new HttpError(413, 'photo_too_large', '사진이 너무 커요. 다시 골라 주세요.');
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) throw new HttpError(400, 'bad_photo', '사진 형식이 올바르지 않아요.');
  // 저장 안 된(기록에 연결되지 않은) 하루 지난 사진 정리
  await env.DB.prepare('DELETE FROM photos WHERE student_id = ? AND created_at < ? AND id NOT IN (SELECT photo_id FROM records WHERE student_id = ? AND photo_id IS NOT NULL)')
    .bind(me.id, clock() - 24 * 3600e3, me.id).run();
  const cnt = await env.DB.prepare('SELECT COUNT(*) AS n FROM photos WHERE student_id = ?').bind(me.id).first();
  if (cnt.n >= PHOTO_MAX_PER_STUDENT) throw new HttpError(429, 'photo_quota', '사진을 너무 많이 올렸어요. 선생님께 알려 주세요.');
  const id = newId();
  await env.DB.prepare('INSERT INTO photos (id, class_id, student_id, mime, size, data, created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(id, me.class_id, me.id, 'image/jpeg', bytes.length, bytes, clock()).run();
  return json({ ok: true, photo_id: id });
}

async function getPhoto(env, request, id) {
  const photo = await env.DB.prepare('SELECT id, class_id, student_id, mime, data FROM photos WHERE id = ?').bind(String(id).slice(0, 64)).first();
  if (!photo) throw new HttpError(404, 'not_found', '사진을 찾을 수 없어요.');
  let ok = false;
  const ss = await readSession(env, request, 'student');
  if (ss) {
    const st = await env.DB.prepare('SELECT id, class_id FROM students WHERE id = ? AND active = 1').bind(ss.subject_id).first();
    if (st && st.id === photo.student_id) ok = true;
    else if (st && st.class_id === photo.class_id) {
      const r = await env.DB.prepare('SELECT 1 AS x FROM records WHERE photo_id = ? AND shared = 1 AND hidden = 0').bind(photo.id).first();
      ok = !!r;
    }
  }
  if (!ok) {
    const ts = await readSession(env, request, 'teacher');
    if (ts) {
      const c = await env.DB.prepare('SELECT 1 AS x FROM classes WHERE id = ? AND teacher_id = ?').bind(photo.class_id, ts.subject_id).first();
      ok = !!c;
    }
  }
  if (!ok) throw new HttpError(403, 'forbidden', '이 사진을 볼 수 없어요.');
  const data = photo.data instanceof Uint8Array ? photo.data : new Uint8Array(photo.data);
  return new Response(data, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' } });
}

// ---------------------------------------------------------------- 친구들
function authorLabel(mode, st) {
  if (mode === 'alias') return st.alias || '지구 지킴이';
  if (mode === 'number') return `${st.number}번 ${st.alias || '지구 지킴이'}`;
  return '익명 친구';
}
async function studentFeed(env, request, url) {
  const me = await requireStudent(env, request);
  const date = url.searchParams.get('date');
  const page = Math.max(0, Math.min(200, parseInt(url.searchParams.get('page') || '0', 10) || 0));
  const days = await classDays(env, me.class_id);
  const args = [me.id, me.class_id];
  let where = 'r.class_id = ? AND r.shared = 1 AND r.hidden = 0 AND st.active = 1 AND r.status IN (\'yes\',\'no\')';
  if (!me.is_demo) where += ' AND st.is_demo = 0';
  if (date && isDate(date)) { where += ' AND r.date = ?'; args.push(date); }
  else if (days.length) { where += ` AND r.date IN (${days.map(() => '?').join(',')})`; args.push(...days); }
  const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM records r JOIN students st ON st.id = r.student_id WHERE ${where}`).bind(...args.slice(1)).first();
  const { results } = await env.DB.prepare(`
    SELECT r.id, r.date, r.status, r.times, r.content, r.reflection, r.photo_id, r.updated_at, r.created_at, r.student_id,
      st.alias, st.avatar, st.number,
      (SELECT COUNT(*) FROM reactions x WHERE x.record_id = r.id) AS hearts,
      EXISTS(SELECT 1 FROM reactions x WHERE x.record_id = r.id AND x.student_id = ?) AS liked
    FROM records r JOIN students st ON st.id = r.student_id WHERE ${where}
    ORDER BY r.created_at DESC LIMIT ? OFFSET ?`).bind(...args, FEED_PAGE, page * FEED_PAGE).all();
  // 오늘 기록한 친구 수 (익명 현황, 실천 여부는 공개하지 않음)
  const t = today();
  const todayCount = await env.DB.prepare(`SELECT COUNT(*) AS n FROM records r JOIN students st ON st.id = r.student_id
    WHERE r.class_id = ? AND r.date = ? AND r.status IN ('yes','no') AND st.is_demo = 0 AND st.active = 1`).bind(me.class_id, t).first();
  return json({
    page, page_size: FEED_PAGE, total: total.n, pages: Math.max(1, Math.ceil(total.n / FEED_PAGE)),
    today_recorded: todayCount.n, is_activity_day: days.includes(t),
    posts: results.map((r) => ({
      id: r.id, date: r.date, status: r.status, times: safeParse(r.times, []), content: r.content, reflection: r.reflection,
      photo_id: r.photo_id || null, at: r.created_at, hearts: r.hearts, liked: !!r.liked, mine: r.student_id === me.id,
      author: authorLabel(me.feed_display, r), avatar: r.avatar || 'green',
    })),
  });
}

async function studentHeart(env, request, recordId) {
  const me = await requireStudent(env, request);
  const r = await env.DB.prepare(`SELECT r.id, r.student_id FROM records r JOIN students st ON st.id = r.student_id
    WHERE r.id = ? AND r.class_id = ? AND r.shared = 1 AND r.hidden = 0`).bind(String(recordId).slice(0, 64), me.class_id).first();
  if (!r) throw new HttpError(404, 'not_found', '이 이야기를 찾을 수 없어요.');
  if (r.student_id === me.id) throw new HttpError(400, 'own_post', '내 이야기에는 응원할 수 없어요. 친구 이야기를 응원해 주세요!');
  const del = await env.DB.prepare('DELETE FROM reactions WHERE record_id = ? AND student_id = ?').bind(r.id, me.id).run();
  let liked = false;
  if (!del.meta.changes) {
    await env.DB.prepare('INSERT OR IGNORE INTO reactions (record_id, student_id, created_at) VALUES (?,?,?)').bind(r.id, me.id, clock()).run();
    liked = true;
  }
  const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM reactions WHERE record_id = ?').bind(r.id).first();
  return json({ ok: true, liked, hearts: c.n });
}

async function studentGarden(env, request) {
  const me = await requireStudent(env, request);
  const days = await classDays(env, me.class_id);
  const g = await gardenFor(env, me.class_id, days);
  const mine = await env.DB.prepare(`SELECT COUNT(*) AS n FROM records WHERE student_id = ? AND status = 'yes' AND date IN (${days.map(() => '?').join(',') || "''"})`)
    .bind(me.id, ...days).first();
  return json({ ...g, mine: mine.n, today: today() });
}

async function studentReflection(env, request, body) {
  const me = await requireStudent(env, request);
  const days = await classDays(env, me.class_id);
  const last = days[days.length - 1];
  if (!last || effectiveToday(me, days) < last) throw new HttpError(403, 'final_locked', '최종 소감은 마지막 활동일부터 쓸 수 있어요.');
  const f = {
    memorable: sentence(body.memorable, '기억에 남는 순간', LIMITS.finalField),
    difficulty: sentence(body.difficulty, '어려웠던 점과 해결한 방법', LIMITS.finalField),
    promise: sentence(body.promise, '앞으로 이어 갈 약속', LIMITS.finalField),
    learned: str(body.learned, LIMITS.finalField, { label: '친구에게 배운 점' }).trim(),
  };
  const now = clock();
  await env.DB.prepare(`INSERT INTO reflections (student_id, memorable, difficulty, promise, learned, updated_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(student_id) DO UPDATE SET memorable = excluded.memorable, difficulty = excluded.difficulty, promise = excluded.promise,
      learned = excluded.learned, updated_at = excluded.updated_at`).bind(me.id, f.memorable, f.difficulty, f.promise, f.learned, now).run();
  return json({ ok: true, reflection: { ...f, updated_at: now } });
}

async function saveFeedback(env, role, subjectId, classId, body) {
  const f = normalizeFeedback(role, body);
  if (!f) throw new HttpError(400, 'bad_input', '모든 질문에 답해 주세요.');
  const now = clock();
  await env.DB.prepare(`INSERT INTO feedback (id, role, subject_id, class_id, answers_json, comment, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(role, subject_id) DO UPDATE SET answers_json = excluded.answers_json, comment = excluded.comment, updated_at = excluded.updated_at`)
    .bind(newId(), role, subjectId, classId, JSON.stringify(f.answers), f.comment, now, now).run();
  return json({ ok: true });
}
async function studentSurvey(env, request, body) {
  const me = await requireStudent(env, request);
  if (me.is_demo) return json({ ok: true, demo: true });
  return saveFeedback(env, 'student', me.id, me.class_id, body);
}

async function handleLogout(env, request, body) {
  const role = body.role === 'teacher' ? 'teacher' : 'student';
  const s = await readSession(env, request, role);
  if (s) await env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(s.idHash).run();
  return json({ ok: true }, 200, { 'Set-Cookie': cookieHeader(SESSION_COOKIE[role], '', 0) });
}

// ================================================================= 교사
const REGION_NAME = Object.fromEntries(REGIONS.filter(([c]) => c));
async function searchSchools(env, request) {
  const u = new URL(request.url);
  const q = (u.searchParams.get('q') || '').trim().slice(0, 30);
  const region = (u.searchParams.get('region') || '').trim();
  if (q.length < 2) throw new HttpError(400, 'bad_input', '학교 이름을 두 글자 이상 넣어 주세요.');
  if (region && !REGION_NAME[region]) throw new HttpError(400, 'bad_input', '시·도를 다시 골라 주세요.');
  const ipKey = `school-search:${ip(request)}`;
  await assertNotLocked(env, ipKey);
  await recordFailure(env, ipKey, 120, 10 * 60e3, 5 * 60e3);
  const neis = new URL('https://open.neis.go.kr/hub/schoolInfo');
  neis.searchParams.set('Type', 'json'); neis.searchParams.set('pIndex', '1'); neis.searchParams.set('pSize', '100');
  neis.searchParams.set('SCHUL_NM', q);
  if (region) neis.searchParams.set('ATPT_OFCDC_SC_CODE', region);
  if (env.NEIS_API_KEY) neis.searchParams.set('KEY', env.NEIS_API_KEY);
  let data = null, why = '';
  for (const scheme of ['https:', 'http:']) {
    neis.protocol = scheme;
    try {
      const res = await fetch(neis.toString(), { headers: { Accept: 'application/json, text/plain, */*', 'User-Agent': 'Mozilla/5.0 (compatible; TumblerChallenge/1.0)', 'Accept-Language': 'ko-KR,ko;q=0.9' } });
      const text = await res.text();
      if (!res.ok) { why = `${scheme}${res.status}`; continue; }
      try { data = JSON.parse(text); break; } catch { why = `${scheme}notjson`; }
    } catch (e) { why = `${scheme}${String(e && e.message || e).slice(0, 80)}`; }
  }
  if (!data) {
    console.log('neis school search failed', why);
    throw new HttpError(503, 'school_search_unavailable', '지금은 학교 검색을 쓸 수 없어요. 학교 이름을 직접 입력해 주세요.');
  }
  const head = data.RESULT;
  if (head && head.CODE && head.CODE !== 'INFO-000' && head.CODE !== 'INFO-200') {
    throw new HttpError(503, 'school_search_unavailable', '지금은 학교 검색을 쓸 수 없어요. 학교 이름을 직접 입력해 주세요.');
  }
  const rows = (data.schoolInfo && data.schoolInfo[1] && data.schoolInfo[1].row) || [];
  rows.sort((x, y) => (x.SCHUL_KND_SC_NM === '초등학교' ? 0 : 1) - (y.SCHUL_KND_SC_NM === '초등학교' ? 0 : 1));
  return json({ schools: rows.slice(0, 30).map((r) => ({
    name: r.SCHUL_NM, code: r.SD_SCHUL_CODE, region: r.ATPT_OFCDC_SC_CODE, region_name: REGION_NAME[r.ATPT_OFCDC_SC_CODE] || r.LCTN_SC_NM || '',
    kind: r.SCHUL_KND_SC_NM || '', address: String(r.ORG_RDNMA || '').split(' ').slice(0, 3).join(' ') })) });
}
function validSchool(body) {
  const s = body.school || {};
  const name = str(s.name, 40, { required: true, label: '학교' }).trim();
  if (name.length < 2) throw new HttpError(400, 'bad_input', '학교를 검색해서 고르거나 이름을 입력해 주세요.');
  const region = REGION_NAME[s.region] ? s.region : '';
  const code = /^[0-9A-Za-z]{1,12}$/.test(String(s.code || '')) ? String(s.code) : '';
  return { name, region, code };
}
function validClassCode(v) {
  const code = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 4 || code.length > 12) throw new HttpError(400, 'bad_code', '학급 코드는 영어·숫자 4~12자로 정해 주세요.');
  return code;
}

function nextWeekdayStart() {
  let d = today();
  while ([0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay())) d = addDays(d, 1);
  return d;
}

async function registerClass(env, request, body) {
  const ipKey = `creg-ip:${ip(request)}`;
  await assertNotLocked(env, ipKey);
  const school = validSchool(body);
  const className = str(body.class_name, 40, { required: true, label: '학급 이름' }).trim();
  if (!className) throw new HttpError(400, 'required', '학급 이름을 적어 주세요.');
  const password = str(body.password, 200, { required: true, label: '선생님 비밀번호' });
  if (password.length < 6) throw new HttpError(400, 'weak_password', '선생님 비밀번호는 6자리 이상으로 정해 주세요.');
  if (body.password2 !== undefined && body.password2 !== password) throw new HttpError(400, 'password_mismatch', '비밀번호가 서로 달라요. 다시 확인해 주세요.');
  const code = body.code ? validClassCode(body.code) : newClassCode();
  const salt = toHex(randomBytes(16));
  const hash = await pbkdf2(`${pepper(env)}:${password}`, salt, PBKDF2_ITER);
  const tid = newId(), cid = newId(), now = clock();
  const start = nextWeekdayStart();
  const dates = generateDates(start, 5, true, []);
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO teachers (id, display_name, pw_hash, pw_salt, school, region, school_code, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(tid, '선생님', hash, salt, school.name, school.region, school.code, now),
      env.DB.prepare(`INSERT INTO classes (id, teacher_id, code, name, title, require_pin, plan_start, plan_count, plan_skip_weekends, plan_excluded, created_at, updated_at)
        VALUES (?,?,?,?,?,0,?,?,?,?,?,?)`).bind(cid, tid, code, className, DEFAULT_TITLE, start, 5, 1, '[]', now, now),
      ...dates.map((d) => env.DB.prepare('INSERT INTO activity_days (class_id, date) VALUES (?,?)').bind(cid, d)),
    ]);
  } catch (e) {
    if (String(e.message || e).includes('UNIQUE')) throw new HttpError(409, 'code_taken', '이미 쓰이고 있는 학급 코드예요. 다른 코드를 정하거나 비워 두세요.');
    throw e;
  }
  await recordFailure(env, ipKey, 20, 60 * 60e3, 60 * 60e3);
  await audit(env, { classId: cid, role: 'teacher', actorId: tid, event: 'class_registered', targetId: cid });
  const cookie = await createSession(env, 'teacher', tid);
  return json({ ok: true, code }, 200, { 'Set-Cookie': cookie });
}

async function classLogin(env, request, body) {
  const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const password = str(body.password, 200, { required: true, label: '선생님 비밀번호' });
  const ipKey = `tlogin-ip:${ip(request)}`;
  await assertNotLocked(env, ipKey);
  const row = code ? await env.DB.prepare('SELECT c.id AS class_id, t.* FROM classes c JOIN teachers t ON t.id = c.teacher_id WHERE c.code = ?').bind(code).first() : null;
  const cKey = `tclogin:${row ? row.class_id : code}`;
  await assertNotLocked(env, cKey);
  const hash = row ? await pbkdf2(`${pepper(env)}:${password}`, row.pw_salt, PBKDF2_ITER) : null;
  if (!row || !timingSafeEqualHex(hash, row.pw_hash)) {
    await recordFailure(env, cKey, 5, 15 * 60e3, 15 * 60e3);
    await recordFailure(env, ipKey, 30, 15 * 60e3, 15 * 60e3);
    throw new HttpError(401, 'bad_login', '학급 코드 또는 선생님 비밀번호가 맞지 않아요.');
  }
  await clearFailures(env, cKey);
  const cookie = await createSession(env, 'teacher', row.id);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie });
}

async function teacherPassword(env, request, body) {
  const c = await requireTeacher(env, request);
  const t = await env.DB.prepare('SELECT pw_hash, pw_salt FROM teachers WHERE id = ?').bind(c.teacher_id).first();
  const cur = await pbkdf2(`${pepper(env)}:${str(body.current, 200, { required: true, label: '지금 비밀번호' })}`, t.pw_salt, PBKDF2_ITER);
  if (!timingSafeEqualHex(cur, t.pw_hash)) throw new HttpError(401, 'bad_password', '지금 비밀번호가 맞지 않아요.');
  const next = str(body.next, 200, { required: true, label: '새 비밀번호' });
  if (next.length < 6) throw new HttpError(400, 'weak_password', '새 비밀번호는 6자리 이상으로 정해 주세요.');
  const salt = toHex(randomBytes(16));
  await env.DB.prepare('UPDATE teachers SET pw_hash = ?, pw_salt = ? WHERE id = ?').bind(await pbkdf2(`${pepper(env)}:${next}`, salt, PBKDF2_ITER), salt, c.teacher_id).run();
  return json({ ok: true });
}

async function teacherOverview(env, request) {
  const c = await requireTeacher(env, request);
  const days = await classDays(env, c.id);
  const { results: students } = await env.DB.prepare(`SELECT id, number, name, alias, avatar, active, is_demo, pin_hash IS NOT NULL AS has_pin, updated_at
    FROM students WHERE class_id = ? AND is_demo = 0 ORDER BY number`).bind(c.id).all();
  const { results: recs } = await env.DB.prepare(`SELECT r.id, r.student_id, r.date, r.status, r.shared, r.hidden, r.photo_id IS NOT NULL AS has_photo, r.updated_at, r.excused_by_teacher
    FROM records r JOIN students st ON st.id = r.student_id WHERE r.class_id = ? AND st.is_demo = 0`).bind(c.id).all();
  const { results: plans } = await env.DB.prepare('SELECT p.student_id FROM plans p JOIN students st ON st.id = p.student_id WHERE st.class_id = ?').bind(c.id).all();
  const { results: refls } = await env.DB.prepare('SELECT r.student_id FROM reflections r JOIN students st ON st.id = r.student_id WHERE st.class_id = ?').bind(c.id).all();
  const daySet = new Set(days);
  const orphan = recs.filter((r) => !daySet.has(r.date));
  const tfb = await env.DB.prepare("SELECT answers_json, comment FROM feedback WHERE role = 'teacher' AND subject_id = ?").bind(c.teacher_id).first();
  const g = await gardenFor(env, c.id, days);
  return json({
    server_now: clock(), today: today(),
    class: { id: c.id, code: c.code, name: c.name, title: c.title, require_pin: !!c.require_pin, feed_display: c.feed_display,
      plan_start: c.plan_start, plan_count: c.plan_count, plan_skip_weekends: !!c.plan_skip_weekends, plan_excluded: safeParse(c.plan_excluded, []),
      school: c.school, region_name: REGION_NAME[c.region] || '', sample: c.display_name === SAMPLE_MARK,
      sample_expires_at: c.display_name === SAMPLE_MARK ? c.created_at + SAMPLE_TTL : null },
    days,
    students: students.map((s) => ({ ...s, has_pin: !!s.has_pin, active: !!s.active, has_plan: plans.some((p) => p.student_id === s.id),
      has_reflection: refls.some((p) => p.student_id === s.id) })),
    records: recs.filter((r) => daySet.has(r.date)).map((r) => ({ ...r, shared: !!r.shared, hidden: !!r.hidden, has_photo: !!r.has_photo, excused_by_teacher: !!r.excused_by_teacher })),
    orphan_records: orphan.map((r) => ({ student_id: r.student_id, date: r.date, status: r.status })),
    garden: g,
    teacher_feedback: tfb ? { answers: safeParse(tfb.answers_json, []), comment: tfb.comment } : null,
    survey_ready: c.display_name !== SAMPLE_MARK && !!days.length && today() >= days[Math.min(2, days.length - 1)] && recs.some((r) => r.status !== 'excused'),
  });
}

async function teacherUpdateClass(env, request, body) {
  const c = await requireTeacher(env, request);
  const name = body.name === undefined ? c.name : str(body.name, 40, { required: true, label: '학급 이름' }).trim();
  let title = body.title === undefined ? c.title : str(body.title, 40, { label: '프로그램 이름' }).trim();
  if (!title) title = DEFAULT_TITLE;
  const requirePin = body.require_pin === undefined ? c.require_pin : (body.require_pin ? 1 : 0);
  const feed = body.feed_display === undefined ? c.feed_display : (['anon', 'alias', 'number'].includes(body.feed_display) ? body.feed_display : 'anon');
  const school = body.school === undefined ? c.school : str(body.school, 40, { label: '학교 이름' }).trim();
  const code = body.code === undefined ? c.code : validClassCode(body.code);
  try {
    await env.DB.batch([
      env.DB.prepare('UPDATE classes SET name = ?, title = ?, require_pin = ?, feed_display = ?, code = ?, updated_at = ? WHERE id = ?').bind(name, title, requirePin, feed, code, clock(), c.id),
      env.DB.prepare('UPDATE teachers SET school = ? WHERE id = ?').bind(school, c.teacher_id),
    ]);
  } catch (e) {
    if (String(e.message || e).includes('UNIQUE')) throw new HttpError(409, 'code_taken', '이미 다른 학급이 쓰고 있는 코드예요. 다른 코드로 정해 주세요.');
    throw e;
  }
  if (code !== c.code) await audit(env, { classId: c.id, role: 'teacher', actorId: c.teacher_id, event: 'code_changed' });
  return json({ ok: true, code });
}

/** 활동 기간 저장. 기존 학생 기록은 절대 지우지 않습니다. */
async function teacherSetDays(env, request, body) {
  const c = await requireTeacher(env, request);
  let dates;
  const settings = {
    start: isDate(body.start) ? body.start : c.plan_start,
    count: Number.isInteger(body.count) ? body.count : c.plan_count,
    skip: body.skip_weekends === undefined ? c.plan_skip_weekends : (body.skip_weekends ? 1 : 0),
    excluded: Array.isArray(body.excluded) ? [...new Set(body.excluded.filter(isDate))].sort().slice(0, 100) : safeParse(c.plan_excluded, []),
  };
  if (settings.count < MIN_DAYS || settings.count > MAX_DAYS) throw new HttpError(400, 'bad_count', `실천 일수는 ${MIN_DAYS}~${MAX_DAYS}일로 정해 주세요.`);
  if (Array.isArray(body.dates)) {
    dates = [...new Set(body.dates.filter((d) => typeof d === 'string'))];
    if (dates.some((d) => !isDate(d))) throw new HttpError(400, 'bad_date', '날짜 형식이 올바르지 않아요.');
    dates.sort();
  } else {
    if (!settings.start) throw new HttpError(400, 'bad_date', '활동 시작일을 골라 주세요.');
    dates = generateDates(settings.start, settings.count, !!settings.skip, settings.excluded);
  }
  if (dates.length < MIN_DAYS || dates.length > MAX_DAYS) throw new HttpError(400, 'bad_count', `활동일은 ${MIN_DAYS}~${MAX_DAYS}일이어야 해요. (지금 ${dates.length}일)`);
  const span = (new Date(dates[dates.length - 1]) - new Date(dates[0])) / 86400e3;
  if (span > 366) throw new HttpError(400, 'bad_range', '활동 기간이 너무 길어요. 1년 안에서 정해 주세요.');
  const old = await classDays(env, c.id);
  const removed = old.filter((d) => !dates.includes(d));
  let keptRecords = 0;
  if (removed.length) {
    const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM records WHERE class_id = ? AND date IN (${removed.map(() => '?').join(',')})`).bind(c.id, ...removed).first();
    keptRecords = r.n;
  }
  const now = clock();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM activity_days WHERE class_id = ?').bind(c.id),
    ...dates.map((d) => env.DB.prepare('INSERT INTO activity_days (class_id, date) VALUES (?,?)').bind(c.id, d)),
    env.DB.prepare('UPDATE classes SET plan_start = ?, plan_count = ?, plan_skip_weekends = ?, plan_excluded = ?, updated_at = ? WHERE id = ?')
      .bind(dates[0], dates.length, settings.skip, JSON.stringify(settings.excluded), now, c.id),
  ]);
  await audit(env, { classId: c.id, role: 'teacher', actorId: c.teacher_id, event: 'days_updated' });
  return json({ ok: true, days: dates, removed, kept_records: keptRecords });
}

// ---------------------------------------------------------------- 명단
async function teacherImportStudents(env, request, body) {
  const c = await requireTeacher(env, request);
  const rows = Array.isArray(body.students) ? body.students : [];
  if (!rows.length) throw new HttpError(400, 'empty', '붙여 넣은 명단이 비어 있어요.');
  const seen = new Set();
  const clean = rows.map((r, i) => {
    const number = int(r.number, { min: 1, max: 99, label: `${i + 1}번째 줄 번호` });
    const name = str(r.name, 20, { required: true, label: `${i + 1}번째 줄 이름` }).trim();
    if (seen.has(number)) throw new HttpError(400, 'dup_number', `${number}번이 두 번 들어 있어요.`);
    seen.add(number);
    return { number, name };
  });
  const { results: existing } = await env.DB.prepare('SELECT id, number, name, active FROM students WHERE class_id = ? AND is_demo = 0').bind(c.id).all();
  const byNum = new Map(existing.map((s) => [s.number, s]));
  const newOnes = clean.filter((r) => !byNum.has(r.number));
  const activeAfter = existing.filter((s) => s.active).length + newOnes.length;
  if (activeAfter > MAX_STUDENTS) throw new HttpError(400, 'too_many', `학생은 한 학급에 ${MAX_STUDENTS}명까지 등록할 수 있어요.`);
  const now = clock();
  const stmts = [];
  let added = 0, renamed = 0;
  for (const r of clean) {
    const ex = byNum.get(r.number);
    if (ex) {
      if (ex.name !== r.name || !ex.active) { stmts.push(env.DB.prepare('UPDATE students SET name = ?, active = 1, updated_at = ? WHERE id = ?').bind(r.name, now, ex.id)); renamed++; }
    } else {
      stmts.push(env.DB.prepare('INSERT INTO students (id, class_id, number, name, created_at, updated_at) VALUES (?,?,?,?,?,?)').bind(newId(), c.id, r.number, r.name, now, now));
      added++;
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
  if (c.require_pin) await issueMissingPins(env, c.id);
  return json({ ok: true, added, updated: renamed });
}

async function issueMissingPins(env, classId, onlyId = null) {
  const { results } = await env.DB.prepare(`SELECT id FROM students WHERE class_id = ? AND is_demo = 0 AND ${onlyId ? 'id = ?' : 'pin_hash IS NULL'}`)
    .bind(...(onlyId ? [classId, onlyId] : [classId])).all();
  const stmts = [];
  for (const s of results) {
    const pin = newPin();
    stmts.push(env.DB.prepare('UPDATE students SET pin_hash = ?, pin_enc = ?, updated_at = ? WHERE id = ?')
      .bind(await hmac(pepper(env), `pin:${s.id}:${pin}`), await sealSmall(pepper(env), pin, `pin:${s.id}`), clock(), s.id));
  }
  if (stmts.length) await env.DB.batch(stmts);
  return results.length;
}

async function teacherStudentOf(env, c, id) {
  const st = await env.DB.prepare('SELECT * FROM students WHERE id = ? AND class_id = ? AND is_demo = 0').bind(String(id).slice(0, 64), c.id).first();
  if (!st) throw new HttpError(404, 'not_found', '학생을 찾을 수 없어요.');
  return st;
}

async function teacherUpdateStudent(env, request, id, body) {
  const c = await requireTeacher(env, request);
  const st = await teacherStudentOf(env, c, id);
  const number = body.number === undefined ? st.number : int(body.number, { min: 1, max: 99, label: '번호' });
  const name = body.name === undefined ? st.name : str(body.name, 20, { required: true, label: '이름' }).trim();
  const active = body.active === undefined ? st.active : (body.active ? 1 : 0);
  let alias = st.alias;
  if (body.alias !== undefined) {
    if (body.alias === '') alias = '';
    else { const a = checkAlias(body.alias); if (!a.ok) throw new HttpError(400, 'bad_alias', a.message); alias = a.value; }
  }
  if (active && !st.active) {
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM students WHERE class_id = ? AND active = 1 AND is_demo = 0').bind(c.id).first();
    if (n.n >= MAX_STUDENTS) throw new HttpError(400, 'too_many', `학생은 ${MAX_STUDENTS}명까지예요.`);
  }
  try {
    await env.DB.prepare('UPDATE students SET number = ?, name = ?, active = ?, alias = ?, updated_at = ? WHERE id = ?').bind(number, name, active, alias, clock(), st.id).run();
  } catch (e) {
    if (String(e.message || e).includes('UNIQUE')) throw new HttpError(409, 'dup_number', `${number}번은 이미 다른 학생이 쓰고 있어요.`);
    throw e;
  }
  if (!active) await env.DB.prepare("DELETE FROM sessions WHERE role = 'student' AND subject_id = ?").bind(st.id).run();
  return json({ ok: true });
}

async function teacherAddStudent(env, request, body) {
  return teacherImportStudents(env, request, { students: [{ number: body.number, name: body.name }] });
}

async function teacherResetPin(env, request, id) {
  const c = await requireTeacher(env, request);
  const st = await teacherStudentOf(env, c, id);
  await issueMissingPins(env, c.id, st.id);
  await env.DB.prepare("DELETE FROM sessions WHERE role = 'student' AND subject_id = ?").bind(st.id).run();
  const row = await env.DB.prepare('SELECT pin_enc FROM students WHERE id = ?').bind(st.id).first();
  return json({ ok: true, pin: await openSmall(pepper(env), row.pin_enc, `pin:${st.id}`) });
}

async function teacherPins(env, request) {
  const c = await requireTeacher(env, request);
  await issueMissingPins(env, c.id);
  const { results } = await env.DB.prepare('SELECT id, number, name, pin_enc FROM students WHERE class_id = ? AND active = 1 AND is_demo = 0 ORDER BY number').bind(c.id).all();
  const out = [];
  for (const s of results) out.push({ number: s.number, name: s.name, pin: await openSmall(pepper(env), s.pin_enc, `pin:${s.id}`) });
  return json({ class_name: c.name, code: c.code, require_pin: !!c.require_pin, pins: out });
}

async function teacherStudentDetail(env, request, id) {
  const c = await requireTeacher(env, request);
  const st = await teacherStudentOf(env, c, id);
  const { results: recs } = await env.DB.prepare(`SELECT r.*, (SELECT COUNT(*) FROM reactions x WHERE x.record_id = r.id) AS hearts FROM records r WHERE r.student_id = ? ORDER BY r.date`).bind(st.id).all();
  const plan = await env.DB.prepare('SELECT reason, method, remember, updated_at FROM plans WHERE student_id = ?').bind(st.id).first();
  const refl = await env.DB.prepare('SELECT memorable, difficulty, promise, learned, updated_at FROM reflections WHERE student_id = ?').bind(st.id).first();
  return json({
    student: { id: st.id, number: st.number, name: st.name, alias: st.alias, avatar: st.avatar, active: !!st.active },
    plan: plan || null, reflection: refl || null, records: recs.map((r) => ({ ...recordOut(r), hearts: r.hearts })),
  });
}

/** 결석·쉬는 날 표시 (학생이 이미 기록한 날은 바꾸지 않음) */
async function teacherExcuse(env, request, body) {
  const c = await requireTeacher(env, request);
  const st = await teacherStudentOf(env, c, body.student_id);
  if (!isDate(body.date)) throw new HttpError(400, 'bad_date', '날짜가 올바르지 않아요.');
  const prev = await env.DB.prepare('SELECT id, status FROM records WHERE student_id = ? AND date = ?').bind(st.id, body.date).first();
  if (body.excused) {
    if (prev && prev.status !== 'excused') throw new HttpError(409, 'already_recorded', '학생이 이미 이 날 기록을 남겼어요. 학생 기록은 그대로 둘게요.');
    if (!prev) {
      const now = clock();
      await env.DB.prepare(`INSERT INTO records (id, student_id, class_id, date, status, excused_by_teacher, created_at, updated_at) VALUES (?,?,?,?, 'excused', 1, ?, ?)`)
        .bind(newId(), st.id, c.id, body.date, now, now).run();
    }
  } else if (prev && prev.status === 'excused') {
    await env.DB.prepare('DELETE FROM records WHERE id = ?').bind(prev.id).run();
  }
  return json({ ok: true });
}

async function teacherRecordOf(env, c, id) {
  const r = await env.DB.prepare('SELECT * FROM records WHERE id = ? AND class_id = ?').bind(String(id).slice(0, 64), c.id).first();
  if (!r) throw new HttpError(404, 'not_found', '기록을 찾을 수 없어요.');
  return r;
}
async function teacherHideRecord(env, request, id, body) {
  const c = await requireTeacher(env, request);
  const r = await teacherRecordOf(env, c, id);
  await env.DB.prepare('UPDATE records SET hidden = ? WHERE id = ?').bind(body.hidden ? 1 : 0, r.id).run();
  await audit(env, { classId: c.id, role: 'teacher', actorId: c.teacher_id, event: body.hidden ? 'record_hidden' : 'record_unhidden', targetId: r.id });
  return json({ ok: true });
}
async function teacherDeletePhoto(env, request, id) {
  const c = await requireTeacher(env, request);
  const r = await teacherRecordOf(env, c, id);
  if (r.photo_id) {
    await env.DB.prepare('UPDATE records SET photo_id = NULL WHERE id = ?').bind(r.id).run();
    await deletePhotoIfUnused(env, r.photo_id);
    await audit(env, { classId: c.id, role: 'teacher', actorId: c.teacher_id, event: 'photo_deleted', targetId: r.id });
  }
  return json({ ok: true });
}

async function teacherExport(env, request) {
  const c = await requireTeacher(env, request);
  const days = await classDays(env, c.id);
  const { results: students } = await env.DB.prepare('SELECT id, number, name, alias, avatar, active FROM students WHERE class_id = ? AND is_demo = 0 ORDER BY number').bind(c.id).all();
  const { results: recs } = await env.DB.prepare(`SELECT r.*, (SELECT COUNT(*) FROM reactions x WHERE x.record_id = r.id) AS hearts FROM records r
    JOIN students st ON st.id = r.student_id WHERE r.class_id = ? AND st.is_demo = 0 ORDER BY r.date`).bind(c.id).all();
  const { results: plans } = await env.DB.prepare('SELECT p.* FROM plans p JOIN students st ON st.id = p.student_id WHERE st.class_id = ? AND st.is_demo = 0').bind(c.id).all();
  const { results: refls } = await env.DB.prepare('SELECT r.* FROM reflections r JOIN students st ON st.id = r.student_id WHERE st.class_id = ? AND st.is_demo = 0').bind(c.id).all();
  await audit(env, { classId: c.id, role: 'teacher', actorId: c.teacher_id, event: 'class_exported' });
  return json({
    exported_at: clock(), format: 'tumbler-challenge/v1',
    class: { name: c.name, code: c.code, title: c.title, school: c.school },
    days,
    garden: await gardenFor(env, c.id, days),
    students: students.map((s) => ({
      ...s, active: !!s.active,
      plan: plans.find((p) => p.student_id === s.id) || null,
      reflection: refls.find((p) => p.student_id === s.id) || null,
      records: recs.filter((r) => r.student_id === s.id).map((r) => ({ ...recordOut(r), hearts: r.hearts, in_plan: days.includes(r.date) })),
    })),
    note: '사진 파일과 PIN 은 내보내기에 포함되지 않습니다.',
  });
}

async function teacherResetClass(env, request, body) {
  const c = await requireTeacher(env, request);
  if (body.confirm !== '초기화') throw new HttpError(400, 'confirm_required', '확인 칸에 "초기화"라고 적어 주세요.');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM reactions WHERE record_id IN (SELECT id FROM records WHERE class_id = ?)').bind(c.id),
    env.DB.prepare('DELETE FROM records WHERE class_id = ?').bind(c.id),
    env.DB.prepare('DELETE FROM photos WHERE class_id = ?').bind(c.id),
    env.DB.prepare('DELETE FROM plans WHERE student_id IN (SELECT id FROM students WHERE class_id = ?)').bind(c.id),
    env.DB.prepare('DELETE FROM reflections WHERE student_id IN (SELECT id FROM students WHERE class_id = ?)').bind(c.id),
    env.DB.prepare("DELETE FROM feedback WHERE role = 'student' AND class_id = ?").bind(c.id),
    env.DB.prepare("UPDATE students SET alias = '', avatar = '' WHERE class_id = ?").bind(c.id),
  ]);
  await audit(env, { classId: c.id, role: 'teacher', actorId: c.teacher_id, event: 'class_reset' });
  return json({ ok: true });
}

async function teacherDeleteClass(env, request, body) {
  const c = await requireTeacher(env, request);
  if (String(body.confirm || '').trim() !== c.name) throw new HttpError(400, 'confirm_required', '확인 칸에 학급 이름을 똑같이 적어 주세요.');
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE role = 'student' AND subject_id IN (SELECT id FROM students WHERE class_id = ?)").bind(c.id),
    env.DB.prepare('DELETE FROM reactions WHERE record_id IN (SELECT id FROM records WHERE class_id = ?)').bind(c.id),
    env.DB.prepare('DELETE FROM records WHERE class_id = ?').bind(c.id),
    env.DB.prepare('DELETE FROM photos WHERE class_id = ?').bind(c.id),
    env.DB.prepare('DELETE FROM plans WHERE student_id IN (SELECT id FROM students WHERE class_id = ?)').bind(c.id),
    env.DB.prepare('DELETE FROM reflections WHERE student_id IN (SELECT id FROM students WHERE class_id = ?)').bind(c.id),
    env.DB.prepare('DELETE FROM feedback WHERE class_id = ?').bind(c.id),
    env.DB.prepare('DELETE FROM students WHERE class_id = ?').bind(c.id),
    env.DB.prepare('DELETE FROM activity_days WHERE class_id = ?').bind(c.id),
    env.DB.prepare('DELETE FROM classes WHERE id = ?').bind(c.id),
    env.DB.prepare("DELETE FROM feedback WHERE role = 'teacher' AND subject_id = ?").bind(c.teacher_id),
    env.DB.prepare("DELETE FROM sessions WHERE role = 'teacher' AND subject_id = ?").bind(c.teacher_id),
    env.DB.prepare('DELETE FROM teachers WHERE id = ?').bind(c.teacher_id),
  ]);
  return json({ ok: true }, 200, { 'Set-Cookie': cookieHeader(SESSION_COOKIE.teacher, '', 0) });
}

/** 교사 체험: 시연용 학생(집계·친구 목록·내보내기 제외)으로 학생 화면을 열어 봅니다. 모든 날짜가 열립니다. */
async function teacherDemo(env, request) {
  const c = await requireTeacher(env, request);
  if (c.display_name === SAMPLE_MARK) { // 예시 학급은 기록이 쌓인 1번 학생으로 보여 줌
    const one = await env.DB.prepare('SELECT id FROM students WHERE class_id = ? AND number = 1').bind(c.id).first();
    if (one) return json({ ok: true }, 200, { 'Set-Cookie': await createSession(env, 'student', one.id) });
  }
  let st = await env.DB.prepare('SELECT id FROM students WHERE class_id = ? AND is_demo = 1').bind(c.id).first();
  if (!st) {
    const id = newId(), now = clock();
    await env.DB.prepare("INSERT INTO students (id, class_id, number, name, is_demo, created_at, updated_at) VALUES (?,?,0,'시연 학생',1,?,?)").bind(id, c.id, now, now).run();
    st = { id };
  }
  const cookie = await createSession(env, 'student', st.id);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie });
}
async function teacherDemoReset(env, request) {
  const c = await requireTeacher(env, request);
  const st = await env.DB.prepare('SELECT id FROM students WHERE class_id = ? AND is_demo = 1').bind(c.id).first();
  if (st) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM reactions WHERE student_id = ? OR record_id IN (SELECT id FROM records WHERE student_id = ?)').bind(st.id, st.id),
      env.DB.prepare('DELETE FROM records WHERE student_id = ?').bind(st.id),
      env.DB.prepare('DELETE FROM photos WHERE student_id = ?').bind(st.id),
      env.DB.prepare('DELETE FROM plans WHERE student_id = ?').bind(st.id),
      env.DB.prepare('DELETE FROM reflections WHERE student_id = ?').bind(st.id),
      env.DB.prepare("DELETE FROM sessions WHERE role = 'student' AND subject_id = ?").bind(st.id),
      env.DB.prepare('DELETE FROM students WHERE id = ?').bind(st.id),
    ]);
  }
  return json({ ok: true });
}

// ---------------------------------------------------------------- 체험용 예시 학급 (비밀번호 없이 둘러보기)
async function makeSample(env, request) {
  const ipKey = `sample-ip:${ip(request)}`;
  await assertNotLocked(env, ipKey);
  const now = clock();
  try { await cleanupSamples(env, now); } catch (e) { console.warn('sample cleanup', e && e.message); }
  const r = await createSampleClass(env, { today: today(), now, pwHash: toHex(randomBytes(32)) });
  await recordFailure(env, ipKey, 30, 60 * 60e3, 30 * 60e3); // 한 기기에서 1시간에 30번까지
  return r;
}
/** 예시 학급 관리실: 학생 12명·기록이 채워진 학급에 선생님으로 들어갑니다. */
async function sampleTeacher(env, request) {
  const r = await makeSample(env, request);
  const cookie = await createSession(env, 'teacher', r.teacherId);
  return json({ ok: true, code: r.code }, 200, { 'Set-Cookie': cookie });
}
/** 예시 학생 화면: 같은 예시 학급의 1번 학생(지난 기록 있음, 오늘은 아직 안 씀)으로 들어갑니다. */
async function sampleStudent(env, request) {
  const r = await makeSample(env, request);
  const cookie = await createSession(env, 'student', r.studentIds[0]);
  return json({ ok: true, code: r.code }, 200, { 'Set-Cookie': cookie });
}

async function teacherFeedback(env, request, body) {
  const c = await requireTeacher(env, request);
  if (c.display_name === SAMPLE_MARK) return json({ ok: true, sample: true }); // 예시 학급 응답은 결과에 넣지 않음
  return saveFeedback(env, 'teacher', c.teacher_id, c.id, body);
}

// ================================================================= 전체 관리자 (ADMIN_PASSWORD 비밀값)
async function adminToken(env, exp) {
  return `${exp}.${await hmac(pepper(env), `admin:${exp}`)}`;
}
async function requireAdmin(env, request) {
  const v = getCookie(request, ADMIN_COOKIE) || '';
  const [e, sig] = v.split('.');
  if (!e || !sig || Number(e) < clock()) throw new HttpError(401, 'admin_login_required', '관리자 로그인이 필요해요.');
  const want = (await adminToken(env, e)).split('.')[1];
  if (!timingSafeEqualHex(sig, want)) throw new HttpError(401, 'admin_login_required', '관리자 로그인이 필요해요.');
}
// 전체 관리자 비밀번호: Cloudflare 비밀값 ADMIN_PASSWORD 가 있으면 그것을, 없으면 아래 해시(PBKDF2-SHA256 10만 회)와 비교합니다.
// (공개 저장소에 비밀번호 원문이 남지 않도록 해시만 둡니다)
const ADMIN_PW_SALT = '74756d626c65722d61646d696e2d7631';
const ADMIN_PW_HASH = '701781eda538767ac8f48b2a107734f9fea4a5a48b09f62ad4b00c2f958a0e71';
async function adminLogin(env, request, body) {
  const ipKey = `admin-ip:${ip(request)}`;
  await assertNotLocked(env, ipKey);
  const pw = str(body.password, 200, { required: true, label: '관리자 비밀번호' });
  const p = pepper(env);
  const ok = env.ADMIN_PASSWORD
    ? timingSafeEqualHex(await hmac(p, `adminpw:${pw}`), await hmac(p, `adminpw:${env.ADMIN_PASSWORD}`))
    : timingSafeEqualHex(await pbkdf2(pw, ADMIN_PW_SALT, 100000), ADMIN_PW_HASH);
  if (!ok) {
    await recordFailure(env, ipKey, 5, 30 * 60e3, 30 * 60e3);
    throw new HttpError(401, 'bad_admin_password', '관리자 비밀번호가 맞지 않아요.');
  }
  await clearFailures(env, ipKey);
  const exp = clock() + ADMIN_TTL;
  return json({ ok: true }, 200, { 'Set-Cookie': cookieHeader(ADMIN_COOKIE, await adminToken(env, exp), ADMIN_TTL / 1000) });
}
async function adminLogout() {
  return json({ ok: true }, 200, { 'Set-Cookie': cookieHeader(ADMIN_COOKIE, '', 0) });
}
async function adminOverview(env, request) {
  await requireAdmin(env, request);
  const { results: classes } = await env.DB.prepare(`
    SELECT c.id, c.name, c.code, c.created_at, c.plan_count, t.school, t.region,
      (SELECT COUNT(*) FROM activity_days d WHERE d.class_id = c.id) AS days,
      (SELECT MIN(date) FROM activity_days d WHERE d.class_id = c.id) AS first_day,
      (SELECT MAX(date) FROM activity_days d WHERE d.class_id = c.id) AS last_day,
      (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.is_demo = 0 AND s.active = 1) AS students,
      (SELECT COUNT(DISTINCT r.student_id) FROM records r JOIN students s ON s.id = r.student_id WHERE r.class_id = c.id AND s.is_demo = 0 AND r.status IN ('yes','no')) AS participants,
      (SELECT COUNT(*) FROM records r JOIN students s ON s.id = r.student_id WHERE r.class_id = c.id AND s.is_demo = 0 AND r.status = 'yes') AS yes_records,
      (SELECT COUNT(*) FROM records r JOIN students s ON s.id = r.student_id WHERE r.class_id = c.id AND s.is_demo = 0 AND r.status IN ('yes','no')) AS records,
      (SELECT COUNT(*) FROM reflections f JOIN students s ON s.id = f.student_id WHERE s.class_id = c.id AND s.is_demo = 0) AS reflections,
      (SELECT COUNT(*) FROM feedback f WHERE f.class_id = c.id AND f.role = 'student') AS fb_student,
      (SELECT COUNT(*) FROM feedback f WHERE f.class_id = c.id AND f.role = 'teacher') AS fb_teacher
    FROM classes c JOIN teachers t ON t.id = c.teacher_id WHERE t.display_name != ? ORDER BY t.school, c.name`).bind(SAMPLE_MARK).all();
  const { results: fbRows } = await env.DB.prepare(`
    SELECT f.role, f.answers_json, f.comment, f.updated_at, c.name AS class_name, t.school
    FROM feedback f LEFT JOIN classes c ON c.id = f.class_id LEFT JOIN teachers t ON t.id = c.teacher_id
    WHERE t.display_name IS NULL OR t.display_name != ? ORDER BY f.updated_at DESC`).bind(SAMPLE_MARK).all();
  const feedback = {};
  for (const role of ['student', 'teacher']) {
    const rows = fbRows.filter((r) => r.role === role).map((r) => ({ ...r, answers: safeParse(r.answers_json, []) }));
    const qn = SURVEYS[role].questions.length;
    feedback[role] = {
      count: rows.length, questions: SURVEYS[role].questions,
      avg: Array.from({ length: qn }, (_, i) => rows.length ? +(rows.reduce((a, r) => a + (r.answers[i] || 0), 0) / rows.length).toFixed(2) : null),
      dist: Array.from({ length: qn }, (_, i) => [1, 2, 3, 4, 5].map((v) => rows.filter((r) => r.answers[i] === v).length)),
      responses: rows.map((r) => ({ school: r.school || '', class_name: r.class_name || '', answers: r.answers, comment: r.comment, at: r.updated_at })),
    };
  }
  for (const c of classes) c.region_name = REGION_NAME[c.region] || '';
  const sum = (k) => classes.reduce((a, c) => a + c[k], 0);
  return json({
    server_now: clock(),
    summary: { schools: new Set(classes.map((c) => c.school || '(학교 미입력)')).size, classes: classes.length, students: sum('students'),
      participants: sum('participants'), records: sum('records'), yes_records: sum('yes_records'), reflections: sum('reflections') },
    classes, feedback,
  });
}

// ================================================================= 라우터
const routes = [];
function route(method, pattern, handler, { csrf = method !== 'GET', raw = false } = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, csrf, raw });
}

route('GET', '/api/time', () => json({ server_now: clock(), today: today() }));
route('POST', '/api/logout', (env, req, p, body) => handleLogout(env, req, body));
// 학생
route('GET', '/api/class/lookup', (env, req, p, b, url) => classLookup(env, req, url));
route('POST', '/api/student/login', (env, req, p, body) => studentLogin(env, req, body));
route('GET', '/api/student/state', (env, req) => studentState(env, req));
route('PUT', '/api/student/profile', (env, req, p, body) => studentProfile(env, req, body));
route('PUT', '/api/student/plan', (env, req, p, body) => studentPlan(env, req, body));
route('PUT', '/api/student/records/:date', (env, req, p, body) => studentSaveRecord(env, req, p.date, body));
route('PATCH', '/api/student/records/:date/share', (env, req, p, body) => studentShare(env, req, p.date, body));
route('POST', '/api/student/photos', (env, req) => studentUploadPhoto(env, req), { raw: true });
route('GET', '/api/photos/:id', (env, req, p) => getPhoto(env, req, p.id));
route('GET', '/api/student/feed', (env, req, p, b, url) => studentFeed(env, req, url));
route('POST', '/api/student/hearts/:id', (env, req, p) => studentHeart(env, req, p.id));
route('GET', '/api/student/garden', (env, req) => studentGarden(env, req));
route('PUT', '/api/student/reflection', (env, req, p, body) => studentReflection(env, req, body));
route('POST', '/api/student/survey', (env, req, p, body) => studentSurvey(env, req, body));
// 교사
route('GET', '/api/schools', (env, req) => searchSchools(env, req));
route('POST', '/api/teacher/register-class', (env, req, p, body) => registerClass(env, req, body));
route('POST', '/api/teacher/class-login', (env, req, p, body) => classLogin(env, req, body));
route('PATCH', '/api/teacher/password', (env, req, p, body) => teacherPassword(env, req, body));
route('GET', '/api/teacher/overview', (env, req) => teacherOverview(env, req));
route('PATCH', '/api/teacher/class', (env, req, p, body) => teacherUpdateClass(env, req, body));
route('PUT', '/api/teacher/days', (env, req, p, body) => teacherSetDays(env, req, body));
route('POST', '/api/teacher/students', (env, req, p, body) => teacherImportStudents(env, req, body));
route('POST', '/api/teacher/student', (env, req, p, body) => teacherAddStudent(env, req, body));
route('GET', '/api/teacher/students/:id', (env, req, p) => teacherStudentDetail(env, req, p.id));
route('PATCH', '/api/teacher/students/:id', (env, req, p, body) => teacherUpdateStudent(env, req, p.id, body));
route('POST', '/api/teacher/students/:id/pin', (env, req, p) => teacherResetPin(env, req, p.id));
route('GET', '/api/teacher/pins', (env, req) => teacherPins(env, req));
route('PUT', '/api/teacher/excuse', (env, req, p, body) => teacherExcuse(env, req, body));
route('PATCH', '/api/teacher/records/:id', (env, req, p, body) => teacherHideRecord(env, req, p.id, body));
route('DELETE', '/api/teacher/records/:id/photo', (env, req, p) => teacherDeletePhoto(env, req, p.id));
route('GET', '/api/teacher/export', (env, req) => teacherExport(env, req));
route('POST', '/api/teacher/reset', (env, req, p, body) => teacherResetClass(env, req, body));
route('POST', '/api/teacher/delete-class', (env, req, p, body) => teacherDeleteClass(env, req, body));
route('POST', '/api/teacher/demo', (env, req) => teacherDemo(env, req));
route('POST', '/api/teacher/demo/reset', (env, req) => teacherDemoReset(env, req));
route('POST', '/api/sample/teacher', (env, req) => sampleTeacher(env, req));
route('POST', '/api/sample/student', (env, req) => sampleStudent(env, req));
route('POST', '/api/teacher/feedback', (env, req, p, body) => teacherFeedback(env, req, body));
// 전체 관리자
route('POST', '/api/admin/login', (env, req, p, body) => adminLogin(env, req, body));
route('POST', '/api/admin/logout', (env, req) => adminLogout(env, req));
route('GET', '/api/admin/overview', (env, req) => adminOverview(env, req));

export async function handleApi(request, env) {
  const url = new URL(request.url);
  try {
    const m = routes.find((r) => r.method === request.method && r.re.test(url.pathname));
    if (!m) {
      const exists = routes.some((r) => r.re.test(url.pathname));
      throw new HttpError(exists ? 405 : 404, exists ? 'method_not_allowed' : 'not_found', '요청한 기능을 찾을 수 없어요.');
    }
    if (m.csrf) {
      // CSRF 방지: SameSite=Strict 쿠키 + 사용자 정의 헤더 + Origin 확인
      if (request.headers.get('X-TC') !== '1') throw new HttpError(403, 'csrf', '허용되지 않은 요청이에요.');
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin) throw new HttpError(403, 'csrf', '허용되지 않은 요청이에요.');
    }
    const params = {};
    const mm = url.pathname.match(m.re);
    m.keys.forEach((k, i) => { params[k] = decodeURIComponent(mm[i + 1]); });
    const body = m.raw || request.method === 'GET' || request.method === 'DELETE' ? {} : await readJson(request);
    const res = await m.handler(env, request, params, body, url);
    res.headers.set('X-Server-Time', String(clock()));
    return res;
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code, message: e.message, ...e.extra }, e.status);
    console.error('api_error', request.method, url.pathname, e && e.name, e && String(e.message).slice(0, 200));
    return json({ error: 'server_error', message: '서버에 잠시 문제가 생겼어요. 잠시 후 다시 시도해 주세요.' }, 500);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env);
    return env.ASSETS.fetch(request);
  },
};
