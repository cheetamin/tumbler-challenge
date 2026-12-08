// 공용 유틸: 응답, 쿠키, 해시, 난수, 검증
// 이 파일은 Cloudflare Workers 와 일반 브라우저(미리보기 데모) 양쪽에서 동작하도록
// 표준 Web API(crypto.subtle, Request, Response)만 사용합니다.

export const SECURITY_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'Pragma': 'no-cache',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
};

export class HttpError extends Error {
  constructor(status, code, message, extra) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.extra = extra || {};
  }
}

export function json(data, status = 200, extraHeaders = {}) {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', ...SECURITY_HEADERS });
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
    else headers.set(k, v);
    // 브라우저 미리보기 데모에서만 쓰는 쿠키 전달 통로 (Workers 에서는 정의되지 않음)
    if (k === 'Set-Cookie' && typeof globalThis.__tcCookieSink === 'function') globalThis.__tcCookieSink(v);
  }
  return new Response(JSON.stringify(data), { status, headers });
}

export async function readJson(request, maxBytes = 64 * 1024) {
  const text = await request.text();
  if (text.length > maxBytes) throw new HttpError(413, 'too_large', '보내는 내용이 너무 길어요.');
  if (!text) return {};
  try {
    const v = JSON.parse(text);
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('bad');
    return v;
  } catch {
    throw new HttpError(400, 'bad_json', '요청 형식이 올바르지 않아요.');
  }
}

export function getCookie(request, name) {
  // 브라우저 미리보기 데모에서는 Request 에 Cookie 헤더를 넣을 수 없어 별도 헤더를 씁니다 (Workers 에서는 꺼져 있음).
  const raw = request.headers.get('Cookie') || (globalThis.__TC_DEMO_COOKIE === true ? request.headers.get('X-Demo-Cookie') : '') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export function cookieHeader(name, value, maxAgeSec) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'Secure', 'SameSite=Strict'];
  parts.push(`Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`);
  return parts.join('; ');
}

const enc = new TextEncoder();

export function toHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomBytes(n) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return a;
}

export function newId() {
  return crypto.randomUUID();
}

// 혼동하기 쉬운 문자(0/O, 1/I/L, U)를 뺀 Crockford Base32
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function randomBase32(len) {
  // 거부 샘플링 없이 256 % 32 == 0 이므로 편향 없음
  const bytes = randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += B32[bytes[i] & 31];
  return s;
}

/** 학생 PIN: 4자리 숫자 (실패 제한으로 무차별 대입을 막고, 서버 비밀값으로 HMAC) */
export function newPin() {
  const b = randomBytes(4);
  const n = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
  return String(n % 10000).padStart(4, '0');
}

/** 학급 코드: 6자리 */
export function newClassCode() {
  return randomBase32(6);
}

const keyCache = new Map();
async function hmacKey(secret) {
  if (keyCache.has(secret)) return keyCache.get(secret);
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  keyCache.set(secret, k);
  return k;
}

export async function hmac(secret, message) {
  const k = await hmacKey(secret);
  return toHex(await crypto.subtle.sign('HMAC', k, enc.encode(message)));
}

export async function pbkdf2(password, saltHex, iterations) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(saltHex.match(/.{2}/g).map((h) => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, 256);
  return toHex(bits);
}

export function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// ---------- 입력 검증 ----------
export function str(v, max, { required = false, label = '항목' } = {}) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw new HttpError(400, 'bad_input', `${label} 형식이 올바르지 않아요.`);
  // 제어 문자 제거 (줄바꿈·탭은 유지)
  v = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  if (v.length > max) throw new HttpError(400, 'too_long', `${label}은(는) ${max}자 이내로 써 주세요.`);
  if (required && !v.trim()) throw new HttpError(400, 'required', `${label}을(를) 입력해 주세요.`);
  return v;
}

export function int(v, { min = -Infinity, max = Infinity, label = '숫자' } = {}) {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, 'bad_input', `${label}이(가) 올바르지 않아요.`);
  return n;
}

// ---------------------------------------------------------------- 작은 비밀값 암호화 (학생 PIN을 교사가 다시 볼 수 있도록)
async function aesKey(secret) {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(`student-pin-key:${secret}`));
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
function fromB64url(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
export async function sealSmall(secret, text, aad) {
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, await aesKey(secret), enc.encode(text)));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return b64url(out);
}
export async function openSmall(secret, sealed, aad) {
  if (!sealed) return null;
  try {
    const b = fromB64url(sealed);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: enc.encode(aad) }, await aesKey(secret), b.slice(12));
    return new TextDecoder().decode(pt);
  } catch { return null; }
}
