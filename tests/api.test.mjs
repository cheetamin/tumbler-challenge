// API 통합 테스트 — 실행 중인 서버(wrangler dev 등)를 대상으로 실제 요청을 보냅니다.
// 사용: BASE=http://127.0.0.1:8787 node tests/api.test.mjs
import assert from 'node:assert/strict';
import { addDays, kstDate } from '../public/js/shared.js';

const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const results = [];
let failed = 0;

class Client {
  constructor() { this.jar = new Map(); }
  async req(method, path, body, { raw = false, headers = {} } = {}) {
    const h = { 'X-TC': '1', ...headers };
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (this.jar.size) h.Cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie?.() || []) {
      const [kv] = c.split(';'); const i = kv.indexOf('=');
      if (/Max-Age=0/.test(c)) this.jar.delete(kv.slice(0, i)); else this.jar.set(kv.slice(0, i), kv.slice(i + 1));
    }
    if (raw) return res;
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }
  get(p) { return this.req('GET', p); }
  post(p, b = {}) { return this.req('POST', p, b); }
  put(p, b = {}) { return this.req('PUT', p, b); }
  patch(p, b = {}) { return this.req('PATCH', p, b); }
}

async function test(name, fn) {
  const t0 = Date.now();
  try { await fn(); results.push(`✅ ${name} (${Date.now() - t0}ms)`); }
  catch (e) { failed++; results.push(`❌ ${name}\n   ${e && e.message}`); }
}

const today = kstDate(Date.now());
const DAYS = [addDays(today, -2), addDays(today, -1), today, addDays(today, 1), addDays(today, 2)];
const uniq = Date.now().toString(36).toUpperCase().slice(-5);
const CODE_A = `TA${uniq}`, CODE_B = `TB${uniq}`;
const teacherA = new Client(), teacherB = new Client();
let roster = [], pins = [];
const students = [];
const tinyJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

await test('교사 A 학급 만들기 (학교·학급 코드·비밀번호)', async () => {
  const r = await teacherA.post('/api/teacher/register-class', { school: { name: '행복초등학교' }, class_name: '4학년 4반 사랑가득반', code: CODE_A, password: 'teacher-a-pw', password2: 'teacher-a-pw' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const o = await teacherA.get('/api/teacher/overview');
  assert.equal(o.data.class.code, CODE_A);
  assert.equal(o.data.days.length, 5, '기본 5일 자동 생성');
});
await test('같은 학급 코드로 중복 생성 불가', async () => {
  const r = await new Client().post('/api/teacher/register-class', { school: { name: '다른초' }, class_name: 'x', code: CODE_A, password: 'pw123456' });
  assert.equal(r.status, 409);
});
await test('교사 B 학급 만들기 (다른 반 독립 운영)', async () => {
  const r = await teacherB.post('/api/teacher/register-class', { school: { name: '푸른초등학교' }, class_name: '4학년 1반', code: CODE_B, password: 'teacher-b-pw' });
  assert.equal(r.status, 200);
});
await test('학급 코드 + 비밀번호 로그인 / 틀린 비밀번호 거절', async () => {
  const bad = await new Client().post('/api/teacher/class-login', { code: CODE_A, password: 'wrong' });
  assert.equal(bad.status, 401);
  const ok = await new Client().post('/api/teacher/class-login', { code: CODE_A, password: 'teacher-a-pw' });
  assert.equal(ok.status, 200);
});
await test('새 학급은 비밀번호(PIN) 없이 이름만 골라 입장', async () => {
  const l = await new Client().get(`/api/class/lookup?code=${CODE_A}`);
  assert.equal(l.data.class.require_pin, false);
});
await test('교사가 반 코드를 바꾸면 새 코드로만 조회, 다른 반 코드와 중복 불가', async () => {
  const NEW = CODE_A + 'X';
  assert.equal((await teacherA.patch('/api/teacher/class', { code: CODE_B })).status, 409);
  assert.equal((await teacherA.patch('/api/teacher/class', { code: 'ab' })).status, 400);
  assert.equal((await teacherA.patch('/api/teacher/class', { code: NEW.toLowerCase() })).status, 200);
  assert.equal((await new Client().get(`/api/class/lookup?code=${CODE_A}`)).status, 404);
  assert.equal((await new Client().get(`/api/class/lookup?code=${NEW}`)).status, 200);
  assert.equal((await new Client().post('/api/teacher/class-login', { code: NEW, password: 'teacher-a-pw' })).status, 200);
  assert.equal((await teacherA.patch('/api/teacher/class', { code: CODE_A })).status, 200);
});
await test('전체 관리자: 틀린 비밀번호 거절 (맞는 비밀번호는 ADMIN_PW 환경 변수로 줄 때만 검사)', async () => {
  const adm = new Client();
  assert.equal((await adm.post('/api/admin/login', { password: 'wrong-pw' })).status, 401);
  assert.equal((await adm.get('/api/admin/overview')).status, 401);
  if (process.env.ADMIN_PW) {
    assert.equal((await adm.post('/api/admin/login', { password: process.env.ADMIN_PW })).status, 200);
    const o = await adm.get('/api/admin/overview');
    assert.ok(o.data.classes.some((c) => c.code === CODE_A));
  }
});
await test('명단 붙여넣기 (21명) + 같은 번호 중복 검사 + 같은 이름 허용', async () => {
  const names = ['김하윤', '박지호', '이서연', '정민준', '최예린', '강도윤', '조수아', '윤시우', '장하린', '임준서', '한지우', '오서준', '서아린', '신유준', '권하은', '황도현', '안지안', '송예준', '전다은', '홍건우', '김하윤'];
  const dup = await teacherA.post('/api/teacher/students', { students: [{ number: 1, name: 'a' }, { number: 1, name: 'b' }] });
  assert.equal(dup.status, 400);
  const r = await teacherA.post('/api/teacher/students', { students: names.map((name, i) => ({ number: i + 1, name })) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.added, 21);
  await teacherA.patch('/api/teacher/class', { require_pin: true }); // PIN 기능은 서버에 남아 있어 함께 검사
  const p = await teacherA.get('/api/teacher/pins');
  pins = p.data.pins;
  assert.equal(pins.length, 21);
  assert.ok(pins.every((x) => /^\d{4}$/.test(x.pin)));
});
await test('41명 초과 등록 거절', async () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ number: 50 + i, name: `학생${i}` }));
  const r = await teacherA.post('/api/teacher/students', { students: many });
  assert.equal(r.status, 400);
});
await test('활동 기간: 1~30일 범위 밖 거절', async () => {
  const r0 = await teacherA.put('/api/teacher/days', { start: today, count: 0, skip_weekends: true });
  assert.equal(r0.status, 400);
  const r31 = await teacherA.put('/api/teacher/days', { start: today, count: 31, skip_weekends: true });
  assert.equal(r31.status, 400);
});
await test('활동 기간: 주말 제외 + 특정 날짜 제외 자동 생성 (12일)', async () => {
  const start = '2027-03-02'; // 화요일
  const r = await teacherA.put('/api/teacher/days', { start, count: 12, skip_weekends: true, excluded: ['2027-03-03'] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.days.length, 12);
  assert.ok(!r.data.days.includes('2027-03-03'), '제외 날짜 빠짐');
  assert.ok(r.data.days.every((d) => ![0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay())), '주말 없음');
});
await test('활동 기간: 교사가 실제 날짜를 직접 지정 (어제·오늘 포함 5일)', async () => {
  const r = await teacherA.put('/api/teacher/days', { dates: DAYS });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.days, DAYS);
});
await test('학급 코드로 명단 조회 (다른 반 명단 노출 없음)', async () => {
  const r = await new Client().get(`/api/class/lookup?code=${CODE_A}`);
  assert.equal(r.status, 200);
  roster = r.data.students;
  assert.equal(roster.length, 21);
  const b = await new Client().get(`/api/class/lookup?code=${CODE_B}`);
  assert.equal(b.data.students.length, 0);
  const none = await new Client().get('/api/class/lookup?code=NOPE99');
  assert.equal(none.status, 404);
});
await test('학생 PIN 로그인: 틀린 PIN 거절, 맞는 PIN 통과', async () => {
  const s = new Client();
  const bad = await s.post('/api/student/login', { code: CODE_A, student_id: roster[0].id, pin: pins[0].pin === '0000' ? '1111' : '0000' });
  assert.equal(bad.status, 401);
  for (let i = 0; i < 21; i++) {
    const c = new Client();
    const r = await c.post('/api/student/login', { code: CODE_A, student_id: roster[i].id, pin: pins[i].pin });
    assert.equal(r.status, 200, `${i + 1}번 ${JSON.stringify(r.data)}`);
    students.push(c);
  }
});
await test('다른 반 코드로 이 반 학생 로그인 불가', async () => {
  const r = await new Client().post('/api/student/login', { code: CODE_B, student_id: roster[0].id, pin: pins[0].pin });
  assert.equal(r.status, 404);
});
await test('로그인 없이 학생 API 접근 거절 / CSRF 헤더 없으면 거절', async () => {
  const r = await new Client().get('/api/student/state');
  assert.equal(r.status, 401);
  const res = await fetch(BASE + '/api/student/plan', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 403);
});
await test('캐릭터·별명 저장 + 비속어 필터', async () => {
  const bad = await students[0].put('/api/student/profile', { alias: '바보텀블러', avatar: 'green' });
  assert.equal(bad.status, 400);
  const long = await students[0].put('/api/student/profile', { alias: '아주아주긴텀블러이름', avatar: 'green' });
  assert.equal(long.status, 400);
  const ok = await students[0].put('/api/student/profile', { alias: '초록이', avatar: 'pink' });
  assert.equal(ok.status, 200);
});
await test('지구 지킴이 약속 저장·수정', async () => {
  const empty = await students[0].put('/api/student/plan', { reason: '', method: '', remember: '' });
  assert.equal(empty.status, 400);
  const r = await students[0].put('/api/student/plan', { reason: '일회용 컵 쓰레기를 줄이고 싶어서요.', method: '물을 마실 때 텀블러를 써요.', remember: '가방 옆에 텀블러를 걸어 둬요.' });
  assert.equal(r.status, 200);
});
await test('상태: 지난 날·오늘 열림, 미래 잠김 (서버 시각 기준)', async () => {
  const r = await students[0].get('/api/student/state');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.days.map((d) => d.state), ['past', 'past', 'today', 'future', 'future']);
  assert.equal(r.data.final_open, false);
  assert.equal(r.data.counts.total, 5);
});
await test('미래 날짜 기록 거절 / 활동일 아닌 날짜 거절', async () => {
  const f = await students[0].put(`/api/student/records/${DAYS[3]}`, { status: 'yes', times: ['등교 후'], content: '텀블러 사용', reflection: '좋았다' });
  assert.equal(f.status, 403);
  const n = await students[0].put(`/api/student/records/${addDays(today, -10)}`, { status: 'yes', times: ['등교 후'], content: '텀블러 사용', reflection: '좋았다' });
  assert.equal(n.status, 409);
});
await test('실천 기록 저장 (시간대·내용·소감) + 필수 항목 검사', async () => {
  const miss = await students[0].put(`/api/student/records/${today}`, { status: 'yes', times: [], content: 'a', reflection: 'b' });
  assert.equal(miss.status, 400);
  const r = await students[0].put(`/api/student/records/${today}`, { status: 'yes', times: ['등교 후', '점심시간', '없는값'], content: '점심 먹고 텀블러에 물을 받아 마셨어요.', reflection: '종이컵을 안 써서 뿌듯했어요.', shared: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.record.times, ['등교 후', '점심시간']);
  assert.equal(r.data.counts.yes, 1);
});
await test('미실천 기록 (이유 + 내일의 다짐) — 다음 모험 계속 가능', async () => {
  const r = await students[0].put(`/api/student/records/${DAYS[0]}`, { status: 'no', content: '텀블러를 집에 두고 왔어요.', reflection: '내일은 현관에 미리 둘게요.', shared: false });
  assert.equal(r.status, 200);
  assert.equal(r.data.counts.recorded, 2);
  assert.equal(r.data.counts.yes, 1);
});
await test('같은 날 다시 저장해도 1건 (UPSERT, 버전 증가)', async () => {
  const a = await students[0].put(`/api/student/records/${today}`, { status: 'yes', times: ['쉬는 시간'], content: '쉬는 시간에도 사용했어요.', reflection: '습관이 되는 것 같아요.', shared: true });
  assert.equal(a.data.record.version, 2);
  const st = await students[0].get('/api/student/state');
  assert.equal(st.data.records.filter((x) => x.date === today).length, 1);
});
await test('다른 기기에서 먼저 고친 경우 충돌 알림 (base_version)', async () => {
  const r = await students[0].put(`/api/student/records/${today}`, { status: 'yes', times: ['쉬는 시간'], content: '옛날 화면에서 저장', reflection: '옛날 화면', base_version: 1 });
  assert.equal(r.status, 409);
});
await test('사진 업로드 (JPEG만, 크기 제한) + 기록에 연결', async () => {
  const bad = await students[1].post('/api/student/photos', { data: 'data:image/png;base64,iVBORw0KGgo=' });
  assert.equal(bad.status, 400);
  const fake = await students[1].post('/api/student/photos', { data: 'data:image/jpeg;base64,' + Buffer.from('not a jpeg').toString('base64') });
  assert.equal(fake.status, 400);
  const up = await students[1].post('/api/student/photos', { data: tinyJpeg });
  assert.equal(up.status, 200, JSON.stringify(up.data));
  const r = await students[1].put(`/api/student/records/${today}`, { status: 'yes', times: ['체육 후'], content: '체육 끝나고 텀블러 물을 마셨어요.', reflection: '시원했어요.', shared: true, photo_id: up.data.photo_id });
  assert.equal(r.status, 200);
  const other = await students[2].put(`/api/student/records/${today}`, { status: 'yes', times: ['체육 후'], content: '친구 사진 훔치기', reflection: '안 돼요', photo_id: up.data.photo_id });
  assert.equal(other.status, 400, '남의 사진 연결 불가');
  const img = await students[3].req('GET', `/api/photos/${up.data.photo_id}`, undefined, { raw: true });
  assert.equal(img.status, 200, '같은 반 친구는 공유된 사진 보기 가능');
  const outsider = await teacherB.req('GET', `/api/photos/${up.data.photo_id}`, undefined, { raw: true });
  assert.equal(outsider.status, 403, '다른 반 교사는 볼 수 없음');
});
await test('학생 21명 동시 저장 (같은 날, 중복 클릭 포함)', async () => {
  const t0 = Date.now();
  const jobs = [];
  for (let i = 2; i < 21; i++) {
    const body = { status: i % 4 === 0 ? 'no' : 'yes', times: ['점심시간'], content: `${i + 1}번이 텀블러를 썼어요.`, reflection: '내일도 할래요.', shared: true };
    jobs.push(students[i].put(`/api/student/records/${today}`, body));
    jobs.push(students[i].put(`/api/student/records/${today}`, body)); // 중복 클릭
  }
  const rs = await Promise.all(jobs);
  assert.ok(rs.every((r) => r.status === 200), rs.filter((r) => r.status !== 200).map((r) => r.status + r.data.message).join(','));
  const o = await teacherA.get('/api/teacher/overview');
  const todays = o.data.records.filter((r) => r.date === today);
  assert.equal(todays.length, 21, '학생당 하루 1건');
  results.push(`   ↳ 동시 요청 ${jobs.length}건 ${Date.now() - t0}ms`);
});
await test('친구들: 공유한 기록만 보임, 미공유 기록 숨김', async () => {
  const f = await students[5].get('/api/student/feed');
  assert.equal(f.status, 200);
  assert.ok(f.data.total >= 20);
  const all = [];
  for (let p = 0; p < f.data.pages; p++) all.push(...(await students[5].get(`/api/student/feed?page=${p}`)).data.posts);
  assert.ok(!all.some((p) => p.date === DAYS[0] && p.content.includes('집에 두고')), '미공유 기록 없음');
  assert.ok(all.every((p) => p.author === '익명 친구'), '기본 익명');
  const byDate = await students[5].get(`/api/student/feed?date=${today}`);
  assert.ok(byDate.data.posts.every((p) => p.date === today));
});
await test('응원 하트 1인 1회 토글, 내 글엔 불가', async () => {
  const f = await students[5].get(`/api/student/feed?date=${today}`);
  const post = f.data.posts.find((p) => !p.mine);
  const a = await students[5].post(`/api/student/hearts/${post.id}`);
  assert.equal(a.data.liked, true);
  const b = await students[5].post(`/api/student/hearts/${post.id}`);
  assert.equal(b.data.liked, false);
  const c = await students[5].post(`/api/student/hearts/${post.id}`);
  const d = await students[6].post(`/api/student/hearts/${post.id}`);
  assert.equal(d.data.hearts, c.data.hearts + 1);
  const mine = f.data.posts.find((p) => p.mine);
  if (mine) assert.equal((await students[5].post(`/api/student/hearts/${mine.id}`)).status, 400);
});
await test('공유 끄기 → 친구 목록에서 사라짐', async () => {
  await students[0].patch(`/api/student/records/${today}/share`, { shared: false });
  const f = await students[5].get(`/api/student/feed?date=${today}`);
  const all = [];
  for (let p = 0; p < f.data.pages; p++) all.push(...(await students[5].get(`/api/student/feed?date=${today}&page=${p}`)).data.posts);
  assert.ok(!all.some((p) => p.content.includes('쉬는 시간에도')));
});
await test('우리 반 정원: 실제 레코드 기반 성장도 = 실천일수 합계 / (인원 × 일수)', async () => {
  const g = await students[0].get('/api/student/garden');
  const o = await teacherA.get('/api/teacher/overview');
  const yes = o.data.records.filter((r) => r.status === 'yes').length;
  assert.equal(g.data.yes_total, yes);
  assert.equal(g.data.target, 21 * 5);
  assert.equal(g.data.percent, Math.round((yes / 105) * 1000) / 10);
});
await test('교사: 결석 표시 → 정원 목표에서 제외, 학생 기록 있는 날은 보호', async () => {
  const before = (await students[0].get('/api/student/garden')).data;
  const r = await teacherA.put('/api/teacher/excuse', { student_id: roster[20].id, date: DAYS[1], excused: true });
  assert.equal(r.status, 200);
  const after = (await students[0].get('/api/student/garden')).data;
  assert.equal(after.target, before.target - 1);
  const protect = await teacherA.put('/api/teacher/excuse', { student_id: roster[0].id, date: today, excused: true });
  assert.equal(protect.status, 409);
});
await test('교사: 게시글 숨김 / 사진 삭제', async () => {
  const o = await teacherA.get('/api/teacher/overview');
  const withPhoto = o.data.records.find((r) => r.has_photo);
  assert.ok(withPhoto);
  assert.equal((await teacherA.patch(`/api/teacher/records/${withPhoto.id}`, { hidden: true })).status, 200);
  const f = await students[5].get(`/api/student/feed?date=${today}`);
  assert.ok(!f.data.posts.some((p) => p.id === withPhoto.id));
  assert.equal((await teacherA.req('DELETE', `/api/teacher/records/${withPhoto.id}/photo`)).status, 200);
  const d = await teacherA.get(`/api/teacher/students/${withPhoto.student_id}`);
  assert.equal(d.data.records.find((r) => r.id === withPhoto.id).photo_id, null);
});
await test('다른 교사가 이 반 학생·기록에 접근 불가', async () => {
  assert.equal((await teacherB.get(`/api/teacher/students/${roster[0].id}`)).status, 404);
  const o = await teacherA.get('/api/teacher/overview');
  assert.equal((await teacherB.patch(`/api/teacher/records/${o.data.records[0].id}`, { hidden: true })).status, 404);
});
await test('활동 기간 변경해도 기존 기록 보존 (빠진 날짜 기록은 보관)', async () => {
  const shorter = DAYS.slice(1);
  const r = await teacherA.put('/api/teacher/days', { dates: shorter });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.removed, [DAYS[0]]);
  assert.ok(r.data.kept_records >= 1);
  const st = await students[0].get('/api/student/state');
  assert.equal(st.data.days.length, 4);
  assert.ok(st.data.records.some((x) => x.date === DAYS[0]), '빠진 날 기록이 DB에 남아 있음');
  assert.equal(st.data.counts.total, 4);
  const back = await teacherA.put('/api/teacher/days', { dates: DAYS });
  assert.equal(back.status, 200);
  const st2 = await students[0].get('/api/student/state');
  assert.equal(st2.data.counts.recorded, 2, '날짜를 되돌리면 기록이 다시 집계됨');
});
await test('최종 소감: 마지막 날 전에는 잠김 → 오늘을 마지막 날로 바꾸면 열림', async () => {
  const locked = await students[0].put('/api/student/reflection', { memorable: '점심 물', difficulty: '깜빡함', promise: '계속 쓰기' });
  assert.equal(locked.status, 403);
  await teacherA.put('/api/teacher/days', { dates: DAYS.slice(0, 3) });
  const st = await students[0].get('/api/student/state');
  assert.equal(st.data.final_open, true);
  const ok = await students[0].put('/api/student/reflection', { memorable: '점심시간에 물 받기', difficulty: '깜빡해서 가방에 걸어 둠', promise: '집에서도 텀블러 쓰기', learned: '친구 아이디어' });
  assert.equal(ok.status, 200);
  await teacherA.put('/api/teacher/days', { dates: DAYS });
});
await test('만족도 조사 저장 (학생·교사)', async () => {
  assert.equal((await students[0].post('/api/student/survey', { answers: [5, 4, 5, 5], comment: '재밌어요' })).status, 200);
  assert.equal((await students[0].post('/api/student/survey', { answers: [5] })).status, 400);
  assert.equal((await teacherA.post('/api/teacher/feedback', { answers: [5, 5, 4, 5], comment: '' })).status, 200);
});
await test('교사 체험(시연 학생): 모든 날짜 열림, 집계·친구 목록 제외', async () => {
  const demo = new Client();
  demo.jar = new Map(teacherA.jar);
  const r = await demo.post('/api/teacher/demo');
  assert.equal(r.status, 200);
  const st = await demo.get('/api/student/state');
  assert.equal(st.data.demo, true);
  assert.ok(st.data.days.every((d) => d.state !== 'future'));
  const before = (await demo.get('/api/student/garden')).data.yes_total;
  await demo.put('/api/student/profile', { alias: '시연', avatar: 'blue' });
  const s = await demo.put(`/api/student/records/${DAYS[4]}`, { status: 'yes', times: ['하교 전'], content: '시연 기록입니다', reflection: '시연', shared: true });
  assert.equal(s.status, 200);
  assert.equal((await demo.get('/api/student/garden')).data.yes_total, before, '정원 집계 제외');
  const f = await students[5].get(`/api/student/feed?date=${DAYS[4]}`);
  assert.equal(f.data.total, 0, '실제 학생 친구 목록에 안 보임');
  const ex = await teacherA.get('/api/teacher/export');
  assert.ok(!ex.data.students.some((x) => x.name === '시연 학생'));
});
await test('교사 내보내기 데이터 (명단·계획·기록·소감)', async () => {
  const ex = await teacherA.get('/api/teacher/export');
  assert.equal(ex.status, 200);
  assert.equal(ex.data.students.length, 21);
  assert.ok(ex.data.students[0].plan);
  assert.ok(ex.data.students[0].reflection);
  assert.ok(ex.data.students[0].records.length >= 2);
});
await test('학생 비활성화 → 세션 끊김·명단 제외·정원 인원 제외', async () => {
  const r = await teacherA.patch(`/api/teacher/students/${roster[19].id}`, { active: false });
  assert.equal(r.status, 200);
  assert.equal((await students[19].get('/api/student/state')).status, 401);
  const l = await new Client().get(`/api/class/lookup?code=${CODE_A}`);
  assert.equal(l.data.students.length, 20);
  const g = (await students[0].get('/api/student/garden')).data;
  assert.equal(g.students, 20);
});
await test('PIN 재발급 → 예전 PIN 불가, 새 PIN 가능', async () => {
  const r = await teacherA.post(`/api/teacher/students/${roster[1].id}/pin`);
  assert.equal(r.status, 200);
  const newPin = r.data.pin;
  if (newPin !== pins[1].pin) {
    assert.equal((await new Client().post('/api/student/login', { code: CODE_A, student_id: roster[1].id, pin: pins[1].pin })).status, 401);
  }
  assert.equal((await new Client().post('/api/student/login', { code: CODE_A, student_id: roster[1].id, pin: newPin })).status, 200);
});
await test('PIN 끄기 설정 → 이름만으로 입장', async () => {
  await teacherA.patch('/api/teacher/class', { require_pin: false });
  const r = await new Client().post('/api/student/login', { code: CODE_A, student_id: roster[3].id });
  assert.equal(r.status, 200);
  await teacherA.patch('/api/teacher/class', { require_pin: true });
});
await test('학급 초기화는 확인 문구 필요', async () => {
  assert.equal((await teacherB.post('/api/teacher/reset', { confirm: '' })).status, 400);
  assert.equal((await teacherB.post('/api/teacher/reset', { confirm: '초기화' })).status, 200);
});
await test('입력 길이 제한 (XSS 문자열은 그대로 텍스트 저장)', async () => {
  const long = 'ㄱ'.repeat(400);
  assert.equal((await students[4].put(`/api/student/records/${today}`, { status: 'yes', times: ['기타'], content: long, reflection: 'x' })).status, 400);
  const xss = '<img src=x onerror=alert(1)>텀블러';
  const r = await students[4].put(`/api/student/records/${today}`, { status: 'yes', times: ['기타'], content: xss, reflection: '좋아요', shared: true });
  assert.equal(r.data.record.content, xss);
});
await test('학급 삭제 (확인 문구 = 학급 이름)', async () => {
  assert.equal((await teacherB.post('/api/teacher/delete-class', { confirm: '틀림' })).status, 400);
  assert.equal((await teacherB.post('/api/teacher/delete-class', { confirm: '4학년 1반' })).status, 200);
  assert.equal((await new Client().get(`/api/class/lookup?code=${CODE_B}`)).status, 404);
});

console.log(results.join('\n'));
console.log(`\n${results.filter((r) => r.startsWith('✅')).length} 통과 / ${failed} 실패`);
process.exit(failed ? 1 : 0);
