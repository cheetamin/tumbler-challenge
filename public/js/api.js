// 서버 요청 도우미: 쿠키 로그인 + CSRF 헤더 + 네트워크 오류 재시도 + 학생이 이해할 수 있는 오류 문구

export class ApiError extends Error {
  constructor(status, code, message, data) { super(message); this.status = status; this.code = code; this.data = data || {}; }
}

const NET_MSG = '인터넷 연결이 불안정해요. 와이파이나 데이터를 확인하고 다시 눌러 주세요.';

async function once(method, path, body, { timeout = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const headers = { 'X-TC': '1' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin', signal: ctrl.signal });
    let data = {};
    try { data = await res.json(); } catch { /* 빈 응답 */ }
    if (!res.ok) {
      const msg = data.message || (res.status >= 500 ? '서버에 잠시 문제가 생겼어요. 잠시 후 다시 해 보세요.' : '요청을 처리하지 못했어요.');
      throw new ApiError(res.status, data.error || 'error', msg, data);
    }
    return data;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, 'network', NET_MSG);
  } finally {
    clearTimeout(timer);
  }
}

/** GET·PUT 처럼 여러 번 보내도 결과가 같은 요청만 자동 재시도합니다. */
export async function api(method, path, body, opts = {}) {
  const idempotent = method === 'GET' || method === 'PUT' || opts.retry;
  const tries = idempotent ? 3 : 1;
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await once(method, path, body, opts); }
    catch (e) {
      last = e;
      const retryable = e.code === 'network' || e.status === 502 || e.status === 503 || e.status === 504;
      if (!retryable || i === tries - 1) break;
      await new Promise((r) => setTimeout(r, 600 * (i + 1)));
    }
  }
  if (last.status === 401 && typeof api.onAuthLost === 'function' && !opts.noAuthHook) api.onAuthLost(last);
  throw last;
}
api.get = (p, o) => api('GET', p, undefined, o);
api.post = (p, b = {}, o) => api('POST', p, b, o);
api.put = (p, b = {}, o) => api('PUT', p, b, o);
api.patch = (p, b = {}, o) => api('PATCH', p, b, o);
api.del = (p, o) => api('DELETE', p, undefined, o);

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
