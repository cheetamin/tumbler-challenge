# 화면 흐름 테스트 (Playwright, 모바일 세로 390×844)
# 사용: BASE=http://127.0.0.1:8787 python3 tests/ui_flow.py  → test-output/*.png
import os, json, time, datetime, random
from playwright.sync_api import sync_playwright

BASE = os.environ.get('BASE', 'http://127.0.0.1:8787')
OUT = os.environ.get('OUT', 'test-output')
W = int(os.environ.get('W', '390'))
H = int(os.environ.get('H', '844'))
NDAYS = int(os.environ.get('NDAYS', '5'))
os.makedirs(OUT, exist_ok=True)
H_JSON = {'Content-Type': 'application/json', 'X-TC': '1'}
log = []

def kst_today():
    return (datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None) + datetime.timedelta(hours=9)).date()

def idle(page):
    # 지도를 열면 물병이 출발 지점에서 걸어오므로, 다 걸을 때까지 기다림
    page.wait_for_timeout(700)
    page.wait_for_function("() => !document.querySelector('.map-scroll.busy')", timeout=20000)

def shot(page, name):
    page.wait_for_timeout(350)
    page.screenshot(path=f'{OUT}/{name}.png')
    log.append(name)

with sync_playwright() as p:
    b = p.chromium.launch()
    # ---- 교사: 학급 만들기 + 명단 + 날짜
    tctx = b.new_context(viewport={'width': 1200, 'height': 900})
    tr = tctx.request
    code = 'UI' + ''.join(random.choice('ABCDEFGHJKMNPQRSTVWXYZ23456789') for _ in range(5))
    r = tr.post(f'{BASE}/api/teacher/register-class', headers=H_JSON, data=json.dumps({'school': {'name': '행복초등학교'}, 'class_name': '4학년 4반 사랑가득반', 'code': code, 'password': 'teacher-pw-1', 'password2': 'teacher-pw-1'}))
    assert r.ok, r.text()
    names = ['김하윤', '박지호', '이서연', '정민준', '최예린', '강도윤', '조수아', '윤시우', '장하린', '임준서', '한지우', '오서준', '서아린', '신유준', '권하은', '황도현', '안지안', '송예준', '전다은', '홍건우', '김민서']
    assert tr.post(f'{BASE}/api/teacher/students', headers=H_JSON, data=json.dumps({'students': [{'number': i + 1, 'name': n} for i, n in enumerate(names)]})).ok
    t = kst_today()
    before = min(2, NDAYS - 1)
    days = [(t + datetime.timedelta(days=i - before)).isoformat() for i in range(NDAYS)]
    rr = tr.put(f'{BASE}/api/teacher/days', headers=H_JSON, data=json.dumps({'dates': days}))
    assert rr.ok, rr.text()
    pins = tr.get(f'{BASE}/api/teacher/pins').json()['pins']
    lookup = tr.get(f'{BASE}/api/class/lookup?code={code}').json()['students']
    # 다른 학생 몇 명이 기록을 남겨 친구들 화면을 채움
    for i in range(1, 9):
        c = b.new_context()
        rq = c.request
        assert rq.post(f'{BASE}/api/student/login', headers=H_JSON, data=json.dumps({'code': code, 'student_id': lookup[i]['id'], 'pin': pins[i]['pin']})).ok
        rq.put(f'{BASE}/api/student/profile', headers=H_JSON, data=json.dumps({'alias': ['초록이', '분홍별', '하늘물', '보라빛', '새싹', '물방울', '푸른숲', '반짝이'][i - 1], 'avatar': ['green', 'pink', 'blue', 'purple'][i % 4]}))
        for d in days[:before + 1]:
            yes = (i + len(d)) % 3 != 0
            rq.put(f'{BASE}/api/student/records/{d}', headers=H_JSON, data=json.dumps({
                'status': 'yes' if yes else 'no', 'times': ['점심시간', '체육 후'] if yes else [],
                'content': '점심을 먹고 텀블러에 물을 받아 마셨어요. 종이컵을 하나도 쓰지 않았어요!' if yes else '아침에 텀블러를 챙기는 걸 깜빡했어요.',
                'reflection': '지구가 조금 더 시원해진 것 같아 뿌듯했어요.' if yes else '내일은 현관에 텀블러를 미리 둘게요.', 'shared': True}))
        c.close()

    # ---- 학생 화면
    ctx = b.new_context(viewport={'width': W, 'height': H}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='ko-KR')
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.goto(BASE + '/')
    page.wait_for_selector('#go')
    page.wait_for_timeout(600)
    shot(page, '01_start')
    page.click('#go')
    page.wait_for_selector('#code')
    page.fill('#code', code)
    shot(page, '02_entry')
    page.click('#go')
    page.wait_for_selector('#who')
    page.select_option('#who', lookup[0]['id'])
    if page.query_selector('#pin'):
        page.fill('#pin', pins[0]['pin'])
    shot(page, '02b_entry_found')
    page.click('#go')
    page.wait_for_selector('.avatar-grid')
    page.wait_for_timeout(500)
    shot(page, '03_character')
    page.click('.avatar-opt[data-a="green"]')
    page.fill('#alias', '초록이 텀블러')
    page.click('#ok')
    page.wait_for_selector('#reason')
    page.wait_for_timeout(500)
    shot(page, '04_plan')
    page.fill('#reason', '종이컵 쓰레기를 줄여서 지구를 지키고 싶어요.')
    page.fill('#method', '물을 마실 때 꼭 내 텀블러에 받아 마셔요.')
    page.fill('#remember', '전날 밤 가방 옆에 텀블러를 챙겨 둬요.')
    page.click('#ok')
    page.wait_for_selector('.node')
    page.wait_for_timeout(1500)
    shot(page, '05a_map_intro_walk')
    idle(page)
    shot(page, '05_map')
    # 미래 날짜 누르기 → 잠김 안내
    nodes = page.query_selector_all('.node.future')
    if nodes:
        nodes[0].click(force=True)
        page.wait_for_timeout(300)
        shot(page, '05b_map_locked')
        page.wait_for_timeout(2600)
    # 오늘의 기록 → 걷기 → 원형 전환
    page.click('.map-foot .btn')
    page.wait_for_timeout(700)
    shot(page, '05c_map_walking')
    page.wait_for_selector('.choice', timeout=8000)
    page.wait_for_timeout(700)
    shot(page, '06_daily')
    page.click('.choice[data-s="yes"]')
    page.click('.chip[data-t="등교 후"]')
    page.click('.chip[data-t="점심시간"]')
    page.fill('#content', '점심을 먹고 텀블러에 물을 받아 마셨어요.')
    page.fill('#reflection', '종이컵을 쓰지 않아서 뿌듯했어요!')
    # 사진 업로드 (캔버스로 만든 JPEG)
    jpg = page.evaluate("""() => { const c=document.createElement('canvas'); c.width=1600; c.height=1200; const x=c.getContext('2d');
      x.fillStyle='#8fd9b0'; x.fillRect(0,0,1600,1200); x.fillStyle='#1d4d22'; x.fillRect(650,250,300,700); return c.toDataURL('image/jpeg',0.9); }""")
    import base64
    with open(f'{OUT}/_t.jpg', 'wb') as f:
        f.write(base64.b64decode(jpg.split(',')[1]))
    page.set_input_files('#pfile', f'{OUT}/_t.jpg')
    page.wait_for_selector('.photo-box img.prev', timeout=10000)
    page.wait_for_timeout(500)
    shot(page, '06b_daily_filled')
    page.evaluate("document.querySelector('.scr-scroll').scrollTop = 99999")
    shot(page, '06c_daily_bottom')
    page.click('#save')
    page.wait_for_timeout(500)
    shot(page, '07_stamp')
    page.wait_for_selector('.node', timeout=8000)
    page.wait_for_timeout(1200)
    shot(page, '08_map_after')
    # 나의 기록
    page.click('.tab[data-tab="journal"]')
    page.wait_for_selector('.stamp-grid')
    page.wait_for_timeout(500)
    shot(page, '09_journal')
    page.evaluate("document.querySelector('.scr-scroll').scrollTop = 600")
    shot(page, '09b_journal_cards')
    # 친구들
    page.click('.tab[data-tab="friends"]')
    page.wait_for_selector('.post', timeout=8000)
    page.wait_for_timeout(500)
    shot(page, '10_friends')
    page.click('.post .heart:not([disabled])')
    page.wait_for_timeout(500)
    shot(page, '10b_friends_heart')
    # 정원
    page.click('.tab[data-tab="garden"]')
    page.wait_for_selector('.leafbar', timeout=8000)
    page.wait_for_timeout(900)
    shot(page, '11_garden')
    page.evaluate("document.querySelector('.scr-scroll').scrollTop = 99999")
    shot(page, '11b_garden_bottom')
    # 설정
    page.click('#set')
    page.wait_for_selector('.modal')
    shot(page, '12_settings')
    page.click('#sClose')
    # 다시 접속 → 같은 기록
    page.reload()
    page.wait_for_selector('.node', timeout=8000)
    idle(page)
    rec_ok = page.evaluate("document.querySelector('.hud .pill').textContent")
    log.append('재접속 후 HUD: ' + rec_ok)

    # ---- 마지막 날로 바꿔 최종 소감·완료 확인
    rr = tr.put(f'{BASE}/api/teacher/days', headers=H_JSON, data=json.dumps({'dates': days[:before + 1]}))
    assert rr.ok
    page.reload()
    page.wait_for_selector('.map-foot .btn', timeout=8000)
    idle(page)
    shot(page, '13_map_final_open')
    page.click('.map-foot .btn')
    page.wait_for_selector('#memorable', timeout=8000)
    page.wait_for_timeout(600)
    shot(page, '14_final')
    page.fill('#memorable', '점심시간에 텀블러에 물을 받아 마신 것')
    page.fill('#difficulty', '깜빡할 때가 있어서 가방에 걸어 두었어요')
    page.fill('#promise', '집에서도 텀블러를 쓸게요')
    page.click('#ok')
    page.wait_for_selector('#certPrev:not([hidden])', timeout=10000)
    page.wait_for_timeout(1500)
    shot(page, '15_complete')
    if page.query_selector('.modal'):
        shot(page, '15b_survey')
        page.click('#svno')
    page.evaluate("document.querySelector('.scr-scroll').scrollTop = 99999")
    shot(page, '15c_complete_bottom')
    tr.put(f'{BASE}/api/teacher/days', headers=H_JSON, data=json.dumps({'dates': days}))

    # ---- 교사 관리실
    tp = tctx.new_page()
    tp.goto(BASE + '/teacher')
    tp.wait_for_selector('.t-nav')
    tp.wait_for_timeout(500)
    tp.screenshot(path=f'{OUT}/20_teacher_home.png', full_page=True)
    tp.click('.t-nav button[data-t="days"]')
    tp.wait_for_selector('#gp')
    tp.screenshot(path=f'{OUT}/21_teacher_days.png', full_page=True)
    tp.click('.t-nav button[data-t="students"]')
    tp.wait_for_timeout(400)
    tp.screenshot(path=f'{OUT}/22_teacher_students.png', full_page=True)
    tp.click('.t-nav button[data-t="records"]')
    tp.wait_for_selector('.rec-item', timeout=8000)
    tp.screenshot(path=f'{OUT}/23_teacher_records.png')
    tp.click('.t-nav button[data-t="export"]')
    with tp.expect_download() as dl:
        tp.click('#c1')
    path = f'{OUT}/daily.csv'
    dl.value.save_as(path)
    raw = open(path, 'rb').read()
    log.append(f'CSV BOM={raw[:3] == bytes([0xEF, 0xBB, 0xBF])} 줄={raw.decode("utf-8-sig").count(chr(10)) + 1}')
    log.append('JS 오류: ' + (' | '.join(errors) if errors else '없음'))
    print('\n'.join(log))
    print('CODE', code)
    b.close()
