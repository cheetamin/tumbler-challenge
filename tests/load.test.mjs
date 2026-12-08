// 부하 테스트: 학생 40명이 동시에 사진(약 250KB)을 올리고 기록을 저장 + 친구 목록·정원을 동시에 조회
// 사용: BASE=http://localhost:8787 node tests/load.test.mjs
import { kstDate } from '../public/js/shared.js';
const BASE = process.env.BASE || 'http://localhost:8787';
const N = +(process.env.N || 40);

function client() {
  const jar = new Map();
  return async (method, path, body) => {
    const h = { 'X-TC': '1' };
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (jar.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const t0 = performance.now();
    const res = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data, ms: performance.now() - t0 };
  };
}
// 약 250KB 짜리 JPEG 모양의 데이터 (서버는 JPEG 시작 바이트와 크기만 검사)
const fake = Buffer.alloc(250 * 1024, 7); fake[0] = 0xff; fake[1] = 0xd8; fake[2] = 0xff;
const photo = 'data:image/jpeg;base64,' + fake.toString('base64');

const t = client();
const code = 'LD' + Date.now().toString(36).toUpperCase().slice(-6);
await t('POST', '/api/teacher/register-class', { school: { name: '부하초' }, class_name: '부하 테스트반', code, password: 'pw123456' });
await t('POST', '/api/teacher/students', { students: Array.from({ length: N }, (_, i) => ({ number: i + 1, name: `학생${i + 1}` })) });
const today = kstDate(Date.now());
await t('PUT', '/api/teacher/days', { dates: [today] });
const pins = (await t('GET', '/api/teacher/pins')).data.pins;
const roster = (await t('GET', `/api/class/lookup?code=${code}`)).data.students;
const cs = roster.map(() => client());
await Promise.all(cs.map((c, i) => c('POST', '/api/student/login', { code, student_id: roster[i].id, pin: pins[i].pin })));

const pct = (a, p) => a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(0);
const t0 = performance.now();
const ups = await Promise.all(cs.map((c) => c('POST', '/api/student/photos', { data: photo })));
const saves = await Promise.all(cs.map((c, i) => c('PUT', `/api/student/records/${today}`, { status: 'yes', times: ['점심시간'], content: `${i + 1}번 실천`, reflection: '좋아요', shared: true, photo_id: ups[i].data.photo_id })));
const reads = await Promise.all(cs.flatMap((c) => [c('GET', '/api/student/feed'), c('GET', '/api/student/garden')]));
const total = performance.now() - t0;
const g = (await cs[0]('GET', '/api/student/garden')).data;
const ok = (a) => a.filter((r) => r.status === 200).length;
console.log(`학생 ${N}명 동시 처리 (총 ${total.toFixed(0)}ms)`);
console.log(`- 사진 업로드 ${ok(ups)}/${N} 성공 · 중앙값 ${pct(ups.map((r) => r.ms), 0.5)}ms · 95% ${pct(ups.map((r) => r.ms), 0.95)}ms`);
console.log(`- 기록 저장 ${ok(saves)}/${N} 성공 · 중앙값 ${pct(saves.map((r) => r.ms), 0.5)}ms · 95% ${pct(saves.map((r) => r.ms), 0.95)}ms`);
console.log(`- 친구 목록·정원 조회 ${ok(reads)}/${reads.length} 성공 · 95% ${pct(reads.map((r) => r.ms), 0.95)}ms`);
console.log(`- 정원 집계: 실천 ${g.yes_total} / 목표 ${g.target} (${g.percent}%) — 기대값 ${N}/${N}`);
await t('POST', '/api/teacher/delete-class', { confirm: '부하 테스트반' });
process.exit(ok(ups) === N && ok(saves) === N && g.yes_total === N ? 0 : 1);
