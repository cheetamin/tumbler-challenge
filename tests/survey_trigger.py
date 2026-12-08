# 3일째 기록을 저장하면 학생 만족도 조사가 뜨는지, 이름만 골라 입장하는지 확인
import json, random, datetime, os
from playwright.sync_api import sync_playwright
B = os.environ.get('BASE', 'http://localhost:8787')
HJ = {'Content-Type': 'application/json', 'X-TC': '1'}
t = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=9)).date()
days = [(t + datetime.timedelta(days=i - 2)).isoformat() for i in range(5)]
with sync_playwright() as p:
    b = p.chromium.launch()
    tc = b.new_context()
    r = tc.request
    code = 'SV' + ''.join(random.choice('ABCDEFGHJKMNPQRSTVWXYZ') for _ in range(6))
    r.post(B + '/api/teacher/register-class', headers=HJ, data=json.dumps({'school': {'name': '행복초'}, 'class_name': 'x', 'code': code, 'password': 'pw123456'}))
    r.post(B + '/api/teacher/students', headers=HJ, data=json.dumps({'students': [{'number': 1, 'name': '가나'}]}))
    r.put(B + '/api/teacher/days', headers=HJ, data=json.dumps({'dates': days}))
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pg = c.new_page()
    pg.goto(B + f'/?code={code}')
    pg.wait_for_selector('#go'); pg.click('#go')
    pg.wait_for_selector('#who', timeout=10000)  # QR 주소의 코드로 바로 우리 반 찾기
    has_pin = pg.query_selector('#pin') is not None
    pg.select_option('#who', index=1); pg.click('#go')
    pg.wait_for_selector('.avatar-grid'); pg.fill('#alias', '하늘'); pg.click('#ok')
    pg.wait_for_selector('#reason'); pg.fill('#reason', '지구를 지켜요'); pg.fill('#method', '텀블러 써요'); pg.fill('#remember', '가방에 걸어요'); pg.click('#ok')
    pg.wait_for_selector('.node')
    rq = c.request
    for d in days[:2]:
        rq.put(B + f'/api/student/records/{d}', headers=HJ, data=json.dumps({'status': 'yes', 'times': ['점심시간'], 'content': '텀블러 썼어요', 'reflection': '좋아요', 'shared': True}))
    pg.reload(); pg.wait_for_selector('.node'); pg.wait_for_timeout(700)
    pg.wait_for_function("() => !document.querySelector('.map-scroll.busy')", timeout=20000)
    pg.click('.map-foot .btn')
    pg.wait_for_selector('.choice', timeout=15000)
    pg.click('.choice[data-s="yes"]'); pg.click('.chip[data-t="점심시간"]')
    pg.fill('#content', '점심에 텀블러로 물을 마셨어요'); pg.fill('#reflection', '뿌듯해요'); pg.click('#save')
    pg.wait_for_selector('.modal .survey-scale', timeout=15000)
    pg.wait_for_timeout(500)
    pg.screenshot(path='/tmp/survey.png')
    print('QR 코드로 바로 찾기: 성공 · PIN 칸:', '있음' if has_pin else '없음', '· 3일째 저장 후 만족도 조사: 표시됨')
    b.close()
