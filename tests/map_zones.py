# 긴 활동 기간(여러 탐험 구역) 지도 확인: NDAYS=12 / 30
import os, json, datetime, random
from playwright.sync_api import sync_playwright
BASE = os.environ.get('BASE', 'http://localhost:8787'); OUT = os.environ.get('OUT', 'test-output')
N = int(os.environ.get('NDAYS', '12')); W = int(os.environ.get('W', '390')); H = int(os.environ.get('H', '844'))
HJ = {'Content-Type': 'application/json', 'X-TC': '1'}
t = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=9)).date()
past = int(os.environ.get('PAST', str(N // 2)))
days = [(t + datetime.timedelta(days=i - past)).isoformat() for i in range(N)]
with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(viewport={'width': W, 'height': H}, device_scale_factor=2, is_mobile=True, has_touch=True)
    r = c.request
    code = 'MZ' + ''.join(random.choice('ABCDEFGHJKMNPQRSTVWXYZ23456789') for _ in range(6))
    assert r.post(f'{BASE}/api/teacher/register-class', headers=HJ, data=json.dumps({'school': {'name': '푸른초등학교'}, 'class_name': f'{N}일 테스트반', 'code': code, 'password': 'pw123456'})).ok
    r.post(f'{BASE}/api/teacher/students', headers=HJ, data=json.dumps({'students': [{'number': 1, 'name': '테스트'}]}))
    assert r.put(f'{BASE}/api/teacher/days', headers=HJ, data=json.dumps({'dates': days})).ok
    pin = r.get(f'{BASE}/api/teacher/pins').json()['pins'][0]['pin']
    sid = r.get(f'{BASE}/api/class/lookup?code={code}').json()['students'][0]['id']
    assert r.post(f'{BASE}/api/student/login', headers=HJ, data=json.dumps({'code': code, 'student_id': sid, 'pin': pin})).ok
    r.put(f'{BASE}/api/student/profile', headers=HJ, data=json.dumps({'alias': '보라빛', 'avatar': os.environ.get('AV', 'purple')}))
    r.put(f'{BASE}/api/student/plan', headers=HJ, data=json.dumps({'reason': '지구를 지키려고', 'method': '텀블러 쓰기', 'remember': '가방에 걸기'}))
    for i, d in enumerate(days[:past]):
        if i % 4 == 3: continue
        r.put(f'{BASE}/api/student/records/{d}', headers=HJ, data=json.dumps({'status': 'yes' if i % 3 else 'no', 'times': ['점심시간'], 'content': '텀블러로 물을 마셨어요', 'reflection': '뿌듯해요', 'shared': True}))
    pg = c.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(BASE + '/')
    pg.wait_for_selector('.node')
    pg.wait_for_timeout(1200)
    pg.screenshot(path=f'{OUT}/z{N}_a_current.png')
    pg.evaluate("document.querySelector('.map-scroll').scrollTop = 0")
    pg.wait_for_timeout(400)
    pg.screenshot(path=f'{OUT}/z{N}_b_top.png')
    pg.evaluate("const s=document.querySelector('.map-scroll'); s.scrollTop = s.scrollHeight")
    pg.wait_for_timeout(400)
    pg.screenshot(path=f'{OUT}/z{N}_c_bottom.png')
    n_nodes = pg.evaluate("document.querySelectorAll('.node').length")
    n_gates = pg.evaluate("document.querySelectorAll('.zone-gate').length")
    # 1일차로 걸어가기 (먼 거리)
    pg.evaluate("document.querySelectorAll('.node')[0].scrollIntoView({block:'center'})")
    pg.click('.node >> nth=0', force=True)
    pg.wait_for_timeout(900)
    pg.screenshot(path=f'{OUT}/z{N}_d_walking.png')
    pg.wait_for_selector('.choice', timeout=10000)
    print(f'N={N} nodes={n_nodes} gates={n_gates} errors={errs or "없음"}')
    b.close()
