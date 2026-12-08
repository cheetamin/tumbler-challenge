# 용기내 챌린지: 지구 지킴이의 모험

초등학생이 **학교에서 일회용 컵 대신 개인 텀블러를 사용하는 습관**을 기르는 16비트 픽셀 RPG 모바일 웹앱입니다.
교사가 정한 활동 기간(1~30일) 동안 학생은 텀블러 캐릭터와 함께 모험 지도를 걸으며 날마다 실천 여부·내용·소감을 기록하고, 같은 반 친구의 이야기를 응원하며, 학급 공동 정원을 키웁니다.

- 학생: 시작 → 학급 입장(반 코드 + 이름 + PIN) → 텀블러 친구 고르기 → 나의 지구 지킴이 약속 → 모험 지도 → 오늘의 실천 → 나의 기록 / 친구들 / 우리 반 정원 → 최종 소감 → 모험 완료·인증서
- 교사(`/teacher`): 학급 만들기(나이스 학교 검색), 명단 붙여넣기·PIN 발급·카드 인쇄, **활동 기간(시작일·1~30일·주말 제외·공휴일 제외·날짜 개별 수정)**, 일별 현황표·결석 표시, 기록·사진 관리, CSV(UTF-8 BOM)·JSON 내보내기, 인증서 일괄 인쇄, 학생 화면 체험(시연 학생), 만족도 조사
- 전체 관리자(`/admin`): 학교·학급 현황과 학생·교사 만족도 조사 결과

순위·벌점·실패 잠금은 없습니다. 실천하지 못한 날은 "다음에 도전!"으로 솔직하게 기록해도 모험이 그대로 이어집니다.

| 화면 | |
|---|---|
| ![시작](docs/screenshots/01_시작.jpg) | ![지도](docs/screenshots/03_모험지도_5일.jpg) |
| ![30일 지도](docs/screenshots/04_모험지도_30일.jpg) | ![오늘의 실천](docs/screenshots/05_오늘의실천.jpg) |

## 1. 구조

| 구분 | 선택 | 이유 |
|---|---|---|
| 서버 | Cloudflare Workers (`src/worker.js`) | 서버 시각(한국 시각)으로 오늘·미래 날짜를 판단해야 진짜 잠금이 됩니다. HTTPS 기본, 무료 요금제로 학급 운영 가능 |
| DB | Cloudflare D1 (SQLite) `tumbler-challenge-db` | 여러 학생 기기 사이에서 기록·응원·정원 집계를 실제로 공유 |
| 사진 | D1 BLOB (1장 최대 450KB, 학생당 60장) | 브라우저에서 1080px JPEG로 다시 그려 위치정보(EXIF)를 지운 뒤 업로드. 같은 반 + 공유한 글 + 숨김 아님일 때만 친구가 볼 수 있음 |
| 화면 | `public/` 바닐라 JS 모듈 (빌드 도구 없음) | 선생님이 직접 고치기 쉽고 Workers Static Assets 로 함께 배포 |
| 글꼴 | Jua(제목·버튼), Galmuri11(픽셀 숫자), 본문은 기기 기본 고딕 — 모두 SIL OFL, `public/fonts/`에 포함 | 학교 PC·휴대폰 어디서나 같은 모양 |

```
public/
  index.html            화면 진입점 (/, /teacher, /admin 모두 이 파일)
  js/app.js             주소에 따라 학생·교사·관리자 화면 열기
  js/game.js            학생 화면 11개 (시작~모험 완료)
  js/map.js             모험 지도: 활동 일수만큼 미션 지점 자동 생성, 5일마다 탐험 구역 추가, 길 좌표를 따라 걷기
  js/fx.js              원형 닫힘·픽셀 모자이크·커튼 전환, 스탬프, 반짝임, 꽃가루
  js/audio.js           자체 생성 8비트 효과음·배경음 (음원 파일 없음)
  js/cert.js            인증서 Canvas 그리기·PNG 저장·인쇄
  js/teacher.js         교사 관리실
  js/admin.js           전체 관리자
  js/shared.js          서버와 화면이 함께 쓰는 규칙 (날짜 생성, 입력 제한, 별명 필터, 설문)
  css/game.css          픽셀 RPG 스타일 (PNG 9-slice)
  css/teacher.css       교사용 표·목록 스타일
  assets/               ZIP 에셋 (웹용으로 압축: 배경 WebP, 투명 PNG 256색)
src/worker.js           API (인증·권한·날짜 잠금·저장·집계·내보내기)
src/lib.js              해시·쿠키·검증 도우미
migrations/0001_init.sql D1 스키마
tests/                  API 통합 테스트, 부하 테스트, 화면 흐름 테스트(Playwright)
scripts/                에셋 변환, 미리보기 데모 빌드
demo/                   미리보기 데모 전용 (서버 코드를 브라우저 안에서 실행)
design/docs/            원본 제작 프롬프트와 지도 좌표
```

## 2. 활동 기간 (교사가 자유롭게 지정)

- **자동으로 만들기**: 시작일 + 실천 일수(1~30) + 토·일 빼기 + 빼는 날짜(공휴일·재량휴업일) → 미리 보기 후 저장
- **하나씩 고치기**: 실제 활동 날짜를 직접 바꾸기·더하기·빼기. 날짜 순서대로 1일차, 2일차…
- 학급마다 독립적으로 설정됩니다. 새 학급은 다음 평일부터 5일로 시작합니다.
- 모험 지도는 활동 일수만큼 미션 지점을 만들고, 5일마다 탐험 구역(새싹 숲길 → 맑은 샘터 계곡 → 벚꽃 언덕 → … → 지구 지킴이 광장)을 위로 이어 붙여 세로 스크롤로 확장합니다. 7일이면 4+3처럼 고르게 나눕니다.
- 학생 화면은 "N일차 + 실제 날짜(12/9(수))"로 표시하고, 진행률·스탬프·정원 성장도·인증서가 모두 설정한 일수를 따릅니다.
- **기간을 바꿔도 학생 기록은 지우지 않습니다.** 빠진 날짜의 기록은 보관만 되고(학생·교사 화면에 "보관 중"으로 표시), 그 날짜를 다시 넣으면 다시 집계됩니다.
- 마지막 활동일(서버 한국 시각 기준)부터 최종 소감 쓰기가 열리고, 저장하면 모험 완료·인증서 화면이 나옵니다.

## 3. 데이터·보안

- 테이블: `teachers, classes, activity_days, students, plans, records, photos, reactions, reflections, feedback, sessions, rate_limits, audit_log`
- `records (student_id, date)` UNIQUE + UPSERT → 학생 한 명·하루 한 건 (중복 클릭·동시 저장에도 1건), `reactions (record_id, student_id)` PK → 응원 1인 1회 토글
- 상태: `yes`(실천) / `no`(다음에 도전, 이유+다짐) / `excused`(교사가 결석·쉬는 날 표시, 정원 목표에서 제외). 기록 없음 = 미기록
- 날짜 판단은 서버 한국 시각. 기기 시계를 바꿔도 미래 날짜는 열리지 않습니다.
- 정원 성장도 = 활동일 안의 실천 합계 ÷ (참여 학생 수 × 활동 일수 − 결석 표시 수) × 100. 나무 4단계(0~24 / 25~49 / 50~74 / 75~100%). 실제 컵 절감 개수가 아님을 화면에 표시합니다.
- 교사: 학급 코드 + 비밀번호(PBKDF2 60,000회 + 서버 비밀값). 하드코딩된 공용 관리자 비밀번호 없음. 다른 학급 데이터 접근 불가(모든 교사 API가 세션의 학급으로만 조회)
- 학생: 반 코드 + 이름 선택 + 개인 PIN 4자리(HMAC 저장, 교사 재열람용 AES-GCM 암호문). PIN 끄기 가능(이름만 선택). 틀리면 잠깐 잠김
- 세션: HttpOnly·Secure·SameSite=Strict 쿠키, 쓰기 요청은 `X-TC` 헤더 + Origin 확인(CSRF 방지)
- 입력 길이 제한, 화면 출력은 모두 이스케이프(XSS 방지), 별명 비속어·개인정보 필터, CSP·noindex 헤더
- 친구들 화면 기본값은 "익명 친구". 교사가 텀블러 별명/번호+별명으로 바꿀 수 있습니다. 공유는 학생이 기록마다 켜고 끕니다. 미실천 여부는 다른 친구에게 집계되어 보이지 않습니다.
- 시연 학생(교사 체험)은 정원 집계·친구 목록·내보내기에서 빠지고 "시연 값"으로 표시됩니다.
- 보관·삭제: 활동이 끝나면 [내보내기] 후 [설정 → 학급 기록 초기화] 또는 [학급 삭제]로 서버에서 지웁니다. (권장: 종료 후 1개월 이내)

## 4. 배포 (Cloudflare, 다른 프로그램과 같은 방식)

D1 데이터베이스 `tumbler-challenge-db`(id `64c5f949-…`)는 이미 만들어 두었고 스키마도 적용해 두었습니다.

1. GitHub에 빈 저장소 `cheetamin/tumbler-challenge`를 만들고 이 폴더를 `main`에 올립니다.
2. Cloudflare 대시보드 → Workers & Pages → **Create → Import a repository** → `tumbler-challenge` 선택 (빌드 명령 없음, 배포 명령 `npx wrangler deploy`)
3. Worker 설정 → **Variables and Secrets** 에 비밀값 3개를 넣습니다.
   - `PEPPER` : 32자 이상 무작위 문자열 (**배포 후 바꾸면 기존 PIN·로그인이 모두 무효**가 되므로 처음 값을 안전하게 보관)
   - `ADMIN_PASSWORD` : 전체 관리자(`/admin`) 비밀번호
   - `NEIS_API_KEY` : 나이스 교육정보 개방포털 인증키 (학교 검색용, 없어도 학교 이름 직접 입력 가능)
4. `https://tumbler-challenge.cheetamin.workers.dev` 에서 확인. 이후 `main`에 올리면 자동 배포됩니다.

명령줄로 배포할 때:

```bash
npm install
npx wrangler login
npm run db:migrate:remote      # 이미 적용됨 (다시 실행해도 안전)
npx wrangler secret put PEPPER
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put NEIS_API_KEY
npm run deploy
```

### 무료 요금제 한도 (작성 시점 기준 — Cloudflare 요금 안내에서 최신 값을 확인해 주세요)

- Workers: 하루 요청 10만 건 → 40명이 하루 50번씩 눌러도 2,000건
- D1: 데이터베이스 1개 500MB, 하루 읽기 500만 행·쓰기 10만 행 → 사진을 평균 200KB로 잡으면 약 2,000장 저장 가능. 활동이 끝난 학급은 삭제해 공간을 비워 주세요.

### 로컬 실행

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev                                   # http://localhost:8787
BASE=http://localhost:8787 npm run test:api   # API 통합 테스트 41개
BASE=http://localhost:8787 node tests/load.test.mjs
BASE=http://localhost:8787 python3 tests/ui_flow.py   # 화면 흐름 + 스크린샷 (Playwright)
```

## 5. 선생님 사용법

1. 첫 화면 위 **선생님 관리실** → [새 학급 만들기] → 학교 검색, 학급 이름, 학급 코드(비우면 자동), 비밀번호
2. **학생 명단·PIN**: 엑셀에서 [번호, 이름] 두 칸 복사 → 붙여 넣기 → 미리 보기·중복 확인 → 등록 (최대 40명, PIN 자동 발급) → [PIN 카드 보기·인쇄]
3. **활동 기간**: 시작일·일수·주말 빼기·빼는 날 → 미리 보기 → 저장 (필요하면 날짜를 하나씩 고치기)
4. **현황**의 [학생 화면 체험하기]로 시연 학생으로 미리 둘러보기 (모든 날짜 열림)
5. 상단 [학생 안내 문구 복사] → 학급 알림장에 붙여 넣기
6. 활동 중: **현황표**에서 일별 실천(✔)·다음에 도전(△)·미기록(·)을 확인, 칸을 눌러 결석 표시. 학생 이름을 누르면 약속·기록·소감. **기록 보기**에서 부적절한 글 숨김·사진 삭제
7. 마지막 날: 학생이 최종 소감을 쓰면 인증서가 나옵니다. [내보내기·인쇄]에서 인증서 일괄 인쇄·CSV 내려받기

## 6. 디자인 원칙 (ZIP 에셋)

- references/ 시안은 비교 검수용이며 화면 전체를 배경으로 쓰지 않습니다. 모든 글자·버튼·입력은 HTML입니다.
- 버튼(`buttons/*.png`)·탭(`tabs/*.png`)·패널(`frames/panel_leaf.png`)·입력칸·카드·진행 바는 CSS `border-image` 9-slice로 늘리고, 버튼 높이는 56px(작은 버튼 48px)로 통일했습니다.
- 캐릭터 4색은 모두 320×320 같은 크기·바닥 기준, 걷기 3프레임 0.15초, 왼쪽 이동은 `scaleX(-1)`, `image-rendering: pixelated`
- `backgrounds/framed/*_blank` 는 고정 길이 장식이라 내용 길이가 바뀌는 화면과 맞지 않아 쓰지 않고, 장면 배경 + `panel_leaf` 9-slice로 대신했습니다.
- `prefers-reduced-motion` 이면 걷기·전환·연출을 즉시 처리합니다. 저장이 실제로 성공한 뒤에만 스탬프 연출이 나옵니다.

## 7. 미리보기 데모

`npm run build:demo` → `demo-dist/` : 서버 코드를 브라우저 안(sql.js)에서 돌리는 체험판입니다. 데이터가 그 기기에만 저장되므로 **여러 기기 공유는 되지 않습니다.** 실제 수업은 반드시 Cloudflare 배포 주소를 쓰세요.
