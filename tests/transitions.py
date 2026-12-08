# 장면 전환 9가지가 실제로 재생되는지, 중간 장면을 찍어 확인
import json, random, datetime, os
from playwright.sync_api import sync_playwright
B = os.environ.get('BASE', 'http://localhost:8787')
OUT = os.environ.get('OUT', 'test-output/fx')
os.makedirs(OUT, exist_ok=True)
HJ = {'Content-Type': 'application/json', 'X-TC': '1'}
t = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=9)).date()
days = [(t + datetime.timedelta(days=i - 2)).isoformat() for i in range(3)]
shots = []
with sync_playwright() as p:
    b = p.chromium.launch()
    tc = b.new_context(); r = tc.request
    code = 'FX' + ''.join(random.choice('ABCDEFGHJKMNPQRSTVWXYZ') for _ in range(6))
    r.post(B + '/api/teacher/register-class', headers=HJ, data=json.dumps({'school': {'name': '행복초'}, 'class_name': 'x', 'code': code, 'password': 'pw123456'}))
    r.post(B + '/api/teacher/students', headers=HJ, data=json.dumps({'students': [{'number': 1, 'name': '가나'}, {'number': 2, 'name': '다라'}]}))
    r.put(B + '/api/teacher/days', headers=HJ, data=json.dumps({'dates': days}))
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pg = c.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.type + ': ' + m.text[:200]) if m.type in ('warning', 'error') and '401' not in m.text else None)
    def mid(name, delay):
        pg.wait_for_timeout(delay); pg.screenshot(path=f'{OUT}/{name}.png'); shots.append(name)
    def settle():
        pg.wait_for_function("() => !document.querySelector('.fx-layer.block')", timeout=40000); pg.wait_for_timeout(300)
    def idle():
        pg.wait_for_timeout(700); pg.wait_for_function("() => !document.querySelector('.map-scroll.busy')", timeout=20000)
    pg.goto(B + '/'); pg.wait_for_selector('#go'); pg.wait_for_timeout(2800)  # html2canvas 미리 불러오기
    pg.evaluate('window.__fxSlow = 5; window.__fxDebug = 1')  # 중간 장면을 찍기 위해 5배 느리게
    pg.click('#go'); mid('1_fade', 1200); settle()
    pg.fill('#code', code); pg.click('#go'); pg.wait_for_selector('#who'); pg.select_option('#who', index=1)
    pg.click('#go'); mid('6_blinds', 1600); settle()
    pg.fill('#alias', '하늘'); pg.click('#ok'); mid('4_push', 900); settle()
    pg.fill('#reason', '지구를 지켜요'); pg.fill('#method', '텀블러 써요'); pg.fill('#remember', '가방에 걸어요')
    pg.click('#ok'); mid('9_silhouette_close', 2000); mid('9_silhouette_open', 2600); settle(); idle()
    pg.click('.map-foot .btn'); pg.wait_for_function("() => document.querySelector('.iris')", timeout=20000); mid('2_iris', 1000)
    pg.wait_for_selector('.choice', timeout=15000); settle()
    pg.click('.choice[data-s="yes"]'); pg.click('.chip[data-t="점심시간"]'); pg.fill('#content', '점심에 텀블러로 물을 마셨어요'); pg.fill('#reflection', '뿌듯해요')
    print('저장 전 전환 중?', pg.evaluate("import('/js/fx.js').then(m => [m.transitioning(), m.fxEnabled()])"))
    pg.click('#save')
    pg.wait_for_timeout(1500)
    print('저장 후 1.5초:', pg.evaluate("[document.querySelectorAll('.fx-layer').length, !!document.querySelector('.stamp-pop')]"))
    try:
        pg.wait_for_selector('.fx-canvas', timeout=15000)
    except Exception:
        print('mosaic 캔버스 없음, 로그:', errs); raise
    pg.wait_for_timeout(0); mid('3_mosaic', 700); settle(); idle()
    # 최종 소감은 오늘이 마지막 날이라 열림
    pg.click('.map-foot .btn'); pg.wait_for_selector('.fx-canvas', timeout=15000); mid('7_swirl', 1500); settle()
    pg.fill('#memorable', '점심 물'); pg.fill('#difficulty', '깜빡함, 가방에 걸어 둠'); pg.fill('#promise', '계속 쓰기')
    pg.click('#ok'); mid('5_curtain', 2300); settle()
    pg.click('#home'); settle(); idle()
    pg.click('#set'); pg.wait_for_selector('#sOut'); pg.click('#sOut'); pg.wait_for_selector('#outYes'); pg.click('#outYes'); mid('8_bubbles_in', 2600); mid('8_bubbles_out', 1900); settle()
    print('찍은 장면:', len(shots), shots)
    print('오류:', errs or '없음')
    b.close()
