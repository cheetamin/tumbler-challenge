# 미리보기(데모) 빌드에서 지도 첫 걷기 확인
import os
from playwright.sync_api import sync_playwright
B = os.environ.get('DEMO', 'http://localhost:8799/')
RM = os.environ.get('RM', 'no-preference')
with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, reduced_motion=RM)
    pg = c.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto(B)
    pg.wait_for_selector('#go', timeout=30000)
    pg.click('#go'); pg.wait_for_selector('#code'); pg.click('#go'); pg.wait_for_selector('#who', timeout=20000)
    opts = pg.eval_on_selector_all('#who option', 'e=>e.map(o=>o.value)')
    pg.select_option('#who', opts[1]); pg.click('#go')
    pg.wait_for_selector('.avatar-grid', timeout=20000); pg.fill('#alias', '테스트'); pg.click('#ok')
    pg.wait_for_selector('#reason'); pg.fill('#reason', '지구를 지켜요'); pg.fill('#method', '텀블러 써요'); pg.fill('#remember', '가방에 걸어요'); pg.click('#ok')
    pos = lambda: pg.evaluate("(()=>{const w=document.querySelector('.walker');return w?[Math.round(parseFloat(w.style.left)),Math.round(parseFloat(w.style.top))]:null})()")
    pg.wait_for_selector('.walker', timeout=20000)
    seq = []
    for _ in range(12):
        seq.append(pos()); pg.wait_for_timeout(400)
    print('첫 입장:', seq)
    pg.reload()
    pg.wait_for_selector('.walker', timeout=20000)
    seq = []
    for _ in range(12):
        seq.append(pos()); pg.wait_for_timeout(400)
    print('새로고침:', seq)
    pg.click('.tab[data-tab="journal"]'); pg.wait_for_timeout(600)
    pg.click('.tab[data-tab="map"]')
    pg.wait_for_selector('.walker')
    seq = []
    for _ in range(12):
        seq.append(pos()); pg.wait_for_timeout(400)
    print('지도 버튼:', seq)
    print('오류:', errs or '없음')
    b.close()
