-- 용기내 챌린지: 지구 지킴이의 모험 — 초기 스키마 (Cloudflare D1 / SQLite)
-- 시각(…_at)은 UTC epoch milliseconds, 활동 날짜(date)는 한국 시각 기준 'YYYY-MM-DD' 문자열입니다.

PRAGMA foreign_keys = ON;

-- 학급 관리 비밀번호 단위의 교사 (학급 코드 + 비밀번호로 로그인)
CREATE TABLE IF NOT EXISTS teachers (
  id           TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT '선생님',
  pw_hash      TEXT NOT NULL,
  pw_salt      TEXT NOT NULL,
  school       TEXT NOT NULL DEFAULT '',
  region       TEXT NOT NULL DEFAULT '',
  school_code  TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS classes (
  id            TEXT PRIMARY KEY,
  teacher_id    TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  code          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  title         TEXT NOT NULL DEFAULT '용기내 챌린지: 지구 지킴이의 모험',
  require_pin   INTEGER NOT NULL DEFAULT 1,           -- 1: 학생 개인 PIN 확인, 0: 이름만 선택
  feed_display  TEXT NOT NULL DEFAULT 'anon',          -- anon: 익명 친구 / alias: 캐릭터 별명 / number: 번호+별명
  -- 활동 기간 자동 생성에 쓴 설정 (실제 활동일은 activity_days 에 저장)
  plan_start    TEXT,
  plan_count    INTEGER NOT NULL DEFAULT 5,
  plan_skip_weekends INTEGER NOT NULL DEFAULT 1,
  plan_excluded TEXT NOT NULL DEFAULT '[]',            -- JSON 배열: 공휴일·재량휴업일 등 제외 날짜
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_classes_teacher ON classes(teacher_id);

-- 학급별 실제 활동 날짜 (1~30개). 일차 번호는 날짜 순서로 계산합니다.
CREATE TABLE IF NOT EXISTS activity_days (
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  date     TEXT NOT NULL,
  PRIMARY KEY (class_id, date)
);

CREATE TABLE IF NOT EXISTS students (
  id          TEXT PRIMARY KEY,
  class_id    TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  number      INTEGER NOT NULL,
  name        TEXT NOT NULL,
  alias       TEXT NOT NULL DEFAULT '',
  avatar      TEXT NOT NULL DEFAULT '',                -- green / pink / blue / purple ('' = 아직 안 고름)
  pin_hash    TEXT,
  pin_enc     TEXT,                                    -- 교사 화면에서 PIN 카드를 다시 인쇄할 수 있도록 서버 비밀값으로 암호화
  active      INTEGER NOT NULL DEFAULT 1,
  is_demo     INTEGER NOT NULL DEFAULT 0,              -- 교사 체험용 시연 학생 (집계·친구 목록·내보내기 제외)
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_students_number ON students(class_id, number) WHERE is_demo = 0;
CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);

-- 나의 지구 지킴이 약속
CREATE TABLE IF NOT EXISTS plans (
  student_id TEXT PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
  reason     TEXT NOT NULL DEFAULT '',
  method     TEXT NOT NULL DEFAULT '',
  remember   TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

-- 날짜별 실천 기록. 활동 기간이 바뀌어도 지우지 않습니다 (기간에서 빠진 날짜의 기록은 보관만 됨).
CREATE TABLE IF NOT EXISTS records (
  id          TEXT PRIMARY KEY,
  student_id  TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  class_id    TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  date        TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('yes','no','excused')),
  times       TEXT NOT NULL DEFAULT '[]',              -- JSON 배열: 사용 시간대
  content     TEXT NOT NULL DEFAULT '',                -- yes: 실천 내용 / no: 실천하지 못한 이유
  reflection  TEXT NOT NULL DEFAULT '',                -- yes: 소감 / no: 내일의 다짐
  photo_id    TEXT,
  shared      INTEGER NOT NULL DEFAULT 0,              -- 친구들에게 공유 동의
  hidden      INTEGER NOT NULL DEFAULT 0,              -- 교사가 친구 목록에서 숨김
  excused_by_teacher INTEGER NOT NULL DEFAULT 0,       -- 교사가 결석 등으로 표시
  version     INTEGER NOT NULL DEFAULT 1,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  UNIQUE (student_id, date)
);
CREATE INDEX IF NOT EXISTS idx_records_class_date ON records(class_id, date);
CREATE INDEX IF NOT EXISTS idx_records_feed ON records(class_id, shared, hidden, updated_at);

-- 사진 (얼굴·이름이 없는 텀블러 사진 권장). 브라우저에서 다시 그려 EXIF 를 지우고 압축한 JPEG 만 받습니다.
CREATE TABLE IF NOT EXISTS photos (
  id         TEXT PRIMARY KEY,
  class_id   TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  data       BLOB NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_photos_student ON photos(student_id);

-- 응원 하트 (1인 1회 토글)
CREATE TABLE IF NOT EXISTS reactions (
  record_id  TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (record_id, student_id)
);

-- 최종 소감 (마지막 활동일부터)
CREATE TABLE IF NOT EXISTS reflections (
  student_id   TEXT PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
  memorable    TEXT NOT NULL DEFAULT '',
  difficulty   TEXT NOT NULL DEFAULT '',
  promise      TEXT NOT NULL DEFAULT '',
  learned      TEXT NOT NULL DEFAULT '',
  updated_at   INTEGER NOT NULL
);

-- 만족도 조사 (학생·교사 1인 1개, 다시 내면 고쳐짐)
CREATE TABLE IF NOT EXISTS feedback (
  id           TEXT PRIMARY KEY,
  role         TEXT NOT NULL CHECK (role IN ('student','teacher')),
  subject_id   TEXT NOT NULL,
  class_id     TEXT,
  answers_json TEXT NOT NULL,
  comment      TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  UNIQUE (role, subject_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash    TEXT PRIMARY KEY,
  role       TEXT NOT NULL CHECK (role IN ('teacher','student')),
  subject_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_subject ON sessions(subject_id);

CREATE TABLE IF NOT EXISTS rate_limits (
  key          TEXT PRIMARY KEY,
  count        INTEGER NOT NULL,
  window_start INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id   TEXT,
  role       TEXT NOT NULL,
  actor_id   TEXT,
  event      TEXT NOT NULL,
  target_id  TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_class ON audit_log(class_id, created_at);
