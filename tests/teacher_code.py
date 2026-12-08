# 교사 첫 화면: 반 코드·QR 표시, 코드 바꾸기, QR 크게 보기
import json, random, os
from playwright.sync_api import sync_playwright
B = os.environ.get('BASE', 'http://localhost:8787')
HJ = {'Content-Type': 'application/json', 'X-TC': '1'}
with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(viewport={'width': 1100, 'height': 760})
    code = 'TC' + ''.join(random.choice('ABCDEFGHJKMNPQRSTVWXYZ') for _ in range(5))
    c.request.post(B + '/api/teacher/register-class', headers=HJ, data=json.dumps({'school': {'name': '행복초등학교'}, 'class_name': '4학년 1반', 'code': code, 'password': 'pw123456'}))
    pg = c.new_page()
    pg.goto(B + '/teacher'); pg.wait_for_selector('.code-card svg', timeout=10000)
    pg.screenshot(path='/tmp/tc1.png')
    pg.click('#codeEdit'); pg.fill('#codeIn', 'GREEN' + code[-3:]); pg.click('#codeForm button[type=submit]')
    pg.wait_for_function("() => document.querySelector('#bigCode')?.textContent.startsWith('GREEN')", timeout=10000)
    new = pg.text_content('#bigCode')
    pg.click('#qrBig'); pg.wait_for_selector('.t-modal svg'); pg.wait_for_timeout(300)
    pg.screenshot(path='/tmp/tc2.png')
    print('바꾼 코드:', new, '· 학생 조회:', c.request.get(B + f'/api/class/lookup?code={new}').status)
    b.close()
