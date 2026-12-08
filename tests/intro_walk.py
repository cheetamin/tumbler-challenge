# 지도 첫 걷기 확인: 새로고침·모험 지도 버튼을 누르면 출발 지점에서 오늘 지점까지 걸어오는지
import json, random, datetime, os
from playwright.sync_api import sync_playwright
B = os.environ.get('BASE', 'http://localhost:8787')
HJ = {'Content-Type': 'application/json', 'X-TC': '1'}
t = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=9)).date()
days = [(t + datetime.timedelta(days=i - 6)).isoformat() for i in range(12)]
with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    r = c.request
    code = 'IN' + ''.join(random.choice('ABCDEFGHJKMNPQRSTVWXYZ') for _ in range(6))
    r.post(B + '/api/teacher/register-class', headers=HJ, data=json.dumps({'school': {'name': '행복초'}, 'class_name': 'x', 'code': code, 'password': 'pw123456'}))
    r.post(B + '/api/teacher/students', headers=HJ, data=json.dumps({'students': [{'number': 1, 'name': '가'}]}))
    r.put(B + '/api/teacher/days', headers=HJ, data=json.dumps({'dates': days}))
    pin = r.get(B + '/api/teacher/pins').json()['pins'][0]['pin']
    sid = r.get(B + f'/api/class/lookup?code={code}').json()['students'][0]['id']
    r.post(B + '/api/student/login', headers=HJ, data=json.dumps({'code': code, 'student_id': sid, 'pin': pin}))
    r.put(B + '/api/student/profile', headers=HJ, data=json.dumps({'alias': '하늘', 'avatar': 'blue'}))
    r.put(B + '/api/student/plan', headers=HJ, data=json.dumps({'reason': '지구', 'method': '텀블러', 'remember': '가방'}))
    pg = c.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pos = lambda: pg.evaluate("(()=>{const w=document.querySelector('.walker');return [Math.round(parseFloat(w.style.left)),Math.round(parseFloat(w.style.top))]})()")
    pg.goto(B + '/')
    pg.wait_for_selector('.walker')
    pg.wait_for_timeout(250); a = pos(); pg.screenshot(path='/tmp/in1.png')
    pg.wait_for_timeout(1800); m = pos(); pg.screenshot(path='/tmp/in2.png')
    pg.wait_for_timeout(3500); e = pos(); pg.screenshot(path='/tmp/in3.png')
    tn = pg.evaluate("(()=>{const n=document.querySelector('.node.today');return [Math.round(parseFloat(n.style.left)),Math.round(parseFloat(n.style.top))]})()")
    pg.click('.tab[data-tab="journal"]'); pg.wait_for_timeout(500)
    pg.click('.tab[data-tab="map"]'); pg.wait_for_timeout(300); a2 = pos()
    pg.wait_for_timeout(5000); e2 = pos()
    print('새로고침: 시작', a, '중간', m, '끝', e, '오늘 지점', tn)
    print('지도 버튼: 시작', a2, '끝', e2, '오류', errs or '없음')
    b.close()
