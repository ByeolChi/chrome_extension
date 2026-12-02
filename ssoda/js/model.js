// 데이터 모델 & 트리 헬퍼
import { uid, clone, kvRow } from './util.js';
import { normalizeTests } from './checks.js';

export function newAuth(type = 'inherit') {
  return {
    type,
    bearer: { token: '' },
    basic: { username: '', password: '' },
    apikey: { key: '', value: '', in: 'header' },
  };
}

export function newBody() {
  return {
    mode: 'none',
    raw: '',
    rawLanguage: 'json',
    urlencoded: [],
    formdata: [],
    binary: null,
  };
}

// cURL 실행 옵션 기본값
export const DEFAULT_CURL_OPTS = {
  verbose: false, // -v
  insecure: false, // -k
  silent: false, // -s
  include: false, // -i
  compressed: false, // --compressed
  http: '', // '' | '1.0' | '1.1' | '2'
  extra: '', // 추가 인자 (예: --proxy http://127.0.0.1:8888)
};

export function newRequest(partial = {}) {
  const r = {
    method: 'GET',
    url: '',
    params: [],
    headers: [],
    cookies: [],
    auth: newAuth('inherit'),
    body: newBody(),
    settings: { followRedirects: null, timeout: null, useBrowserCookies: false, useCookieJar: true, engine: null, curl: { ...DEFAULT_CURL_OPTS } },
    tests: { extract: [], assert: [] }, // 응답값 꺼내기·확인 (checks.js)
    pathVars: [], // 경로 변수: 주소의 /:이름 칸에 넣을 값 (Params 탭)
    description: '',
  };
  return normalizeRequest(Object.assign(r, partial));
}

function normKv(list, extra) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((x) => x && typeof x === 'object')
    .map((x) => {
      const row = {
        id: x.id || uid('kv'),
        key: String(x.key ?? ''),
        value: x.value == null ? '' : String(x.value),
        enabled: x.enabled !== false,
        description: String(x.description ?? ''),
      };
      if (x.noEquals) row.noEquals = true;
      if (extra) Object.assign(row, extra(x));
      return row;
    });
}

export function normalizeRequest(r) {
  r = r || {};
  const out = {
    method: String(r.method || 'GET').toUpperCase(),
    url: String(r.url || ''),
    params: normKv(r.params),
    headers: normKv(r.headers),
    cookies: normKv(r.cookies),
    auth: Object.assign(newAuth(), clone(r.auth) || {}),
    body: Object.assign(newBody(), clone(r.body) || {}),
    settings: Object.assign(
      { followRedirects: null, timeout: null, useBrowserCookies: false, useCookieJar: true, engine: null },
      r.settings || {}
    ),
    tests: normalizeTests(r.tests),
    pathVars: normKv(r.pathVars),
    description: String(r.description || ''),
  };
  out.settings.curl = { ...DEFAULT_CURL_OPTS, ...((r.settings && r.settings.curl) || {}) };
  if (!['browser', 'curl'].includes(out.settings.engine)) out.settings.engine = null;
  out.auth.bearer = Object.assign({ token: '' }, out.auth.bearer || {});
  out.auth.basic = Object.assign({ username: '', password: '' }, out.auth.basic || {});
  out.auth.apikey = Object.assign({ key: '', value: '', in: 'header' }, out.auth.apikey || {});
  if (!['inherit', 'none', 'bearer', 'basic', 'apikey'].includes(out.auth.type)) out.auth.type = 'none';
  out.body.urlencoded = normKv(out.body.urlencoded);
  out.body.formdata = normKv(out.body.formdata, (x) => ({
    type: x.type === 'file' ? 'file' : 'text',
    file: x.file || null,
  }));
  if (!['none', 'raw', 'urlencoded', 'formdata', 'binary'].includes(out.body.mode)) out.body.mode = 'none';
  out.body.raw = String(out.body.raw ?? '');
  // 파라미터 테이블이 비어 있으면 URL에서 추출
  if (!out.params.length && out.url.includes('?')) out.params = parseQueryToParams(out.url);
  return out;
}

export function newCollection(name = '새 컬렉션') {
  return { id: uid('col'), name, description: '', auth: newAuth('none'), variables: [], items: [] };
}

export function newFolder(name = '새 폴더') {
  return { id: uid('fld'), type: 'folder', name, description: '', items: [] };
}

export function newRequestItem(name = '새 요청', request) {
  return { id: uid('req'), type: 'request', name, request: normalizeRequest(request || newRequest()) };
}

export function newEnvironment(name = '새 환경') {
  return { id: uid('env'), name, variables: [], ssh: newSsh() };
}

// 환경별 SSH 터널 설정. enabled 이면 이 환경에서 보내는 요청은 SSH 서버를 거쳐 curl 로 실행된다.
// 비밀번호·키 암호는 저장하지 않는다 (app.sshSecrets 에 메모리로만 잠시 보관). 키 파일은 경로만 둔다.
export function newSsh() {
  return { enabled: false, host: '', port: 22, user: '', legacy: false, auth: 'password', keyPath: '', kbdInteractive: false, rememberPassword: true, jump: newSshJump() };
}

// 중계 서버(점프 호스트, ssh -J 와 같음): 이 PC 에서 바로 닿지 않는 SSH 서버에 이 서버를 거쳐 접속한다.
// 비밀번호·키 암호는 대상 서버처럼 메모리에만 두고, '서버 질문 받기'·'비밀번호 기억하지 않기' 는 환경 설정을 함께 쓴다.
export function newSshJump() {
  return { enabled: false, host: '', port: 22, user: '', auth: 'password', keyPath: '', legacy: false };
}

export const SSH_KEY_PATH_MAX = 1024;

const sshPort = (v) => Math.min(65535, Math.max(1, parseInt(v, 10) || 22));

function normalizeSshJump(j) {
  const src = j && typeof j === 'object' ? j : {};
  return {
    enabled: !!src.enabled,
    host: String(src.host || '').trim(),
    port: sshPort(src.port),
    user: String(src.user || '').trim(),
    auth: src.auth === 'key' ? 'key' : 'password',
    keyPath: String(src.keyPath || '').trim().slice(0, SSH_KEY_PATH_MAX),
    legacy: !!src.legacy,
  };
}

export function normalizeSsh(ssh) {
  const src = ssh && typeof ssh === 'object' ? ssh : {};
  return {
    enabled: !!src.enabled,
    host: String(src.host || '').trim(),
    port: sshPort(src.port),
    user: String(src.user || '').trim(),
    // 구형 서버 호환: SHA-1 기반 ssh-rsa 호스트 키 허용 (사용자가 켠 환경에서만)
    legacy: !!src.legacy,
    // 로그인 방식: 'password' | 'key' (키 파일)
    auth: src.auth === 'key' ? 'key' : 'password',
    keyPath: String(src.keyPath || '').trim().slice(0, SSH_KEY_PATH_MAX),
    // 서버 질문(키보드 인증·OTP) 받기. 서버가 보낸 글이 Windows 에서는 cmd.exe 를 지나가므로 켠 환경에서만 쓴다 (예전 환경도 꺼짐으로 시작)
    kbdInteractive: !!src.kbdInteractive,
    // 끄면 비밀번호를 기억하지 않고 요청마다 새로 접속해 묻는다 (비밀번호 뒤에 OTP 를 붙여 넣는 서버)
    rememberPassword: src.rememberPassword !== false,
    jump: normalizeSshJump(src.jump),
  };
}

/**
 * 중계 서버를 대상 서버 모양으로 (지문 가져오기·확인, 키 확인, 비밀번호 창에 쓴다).
 * 서버 질문 받기·비밀번호 기억하지 않기는 환경 설정을 그대로 따른다.
 */
export function jumpAsTarget(s) {
  const j = normalizeSshJump(s && s.jump);
  return normalizeSsh({ ...j, kbdInteractive: !!(s && s.kbdInteractive), rememberPassword: !(s && s.rememberPassword === false), jump: null });
}

/**
 * 중계 서버 설정 검사 (도우미도 한 번 더 검사한다). 꺼져 있으면 늘 '' (통과).
 * 주소·사용자는 도우미가 중계 연결 명령(ProxyCommand)에 넣으므로 쓸 수 있는 글자를 좁힌다.
 */
export function sshJumpProblem(s) {
  const j = s && s.jump;
  if (!j || !j.enabled) return '';
  if (!j.host || !j.user) return '중계 서버 주소와 사용자를 입력하세요.';
  if (!/^\[?[A-Za-z0-9._:-]{1,253}\]?$/.test(j.host) || j.host.startsWith('-')) return '중계 서버 주소에 쓸 수 없는 글자가 있습니다 (영문·숫자·. - : 만).';
  if (j.user.startsWith('-') || /[\s"'%]/.test(j.user)) return '중계 서버 사용자 이름에 쓸 수 없는 글자(공백 " \' %)가 있습니다.';
  const bare = (h) => String(h || '').replace(/^\[|\]$/g, '').toLowerCase();
  if (bare(j.host) === bare(s.host) && (parseInt(j.port, 10) || 22) === (parseInt(s.port, 10) || 22)) {
    return '중계 서버가 대상 서버와 같습니다. 중계 서버를 끄거나 다른 서버를 입력하세요.';
  }
  if (j.auth === 'key') {
    const p = sshKeyPathProblem(j.keyPath);
    if (p) return '중계 서버 키 파일: ' + p;
  }
  return '';
}

/**
 * 키 파일 경로 검사 (도우미도 한 번 더 검사한다). '' 이면 통과.
 * 네트워크 경로(\\서버\…)를 열면 Windows 가 그 서버로 로그인 정보(NTLM)를 보낼 수 있어 막는다.
 */
export function sshKeyPathProblem(path) {
  const p = String(path || '').trim();
  if (!p) return '키 파일 경로를 입력하세요.';
  if (/^[\\/]{2}/.test(p)) return '네트워크 경로(\\\\서버\\…)는 쓸 수 없습니다. 이 PC 의 파일 경로를 입력하세요.';
  if (/["%\r\n]/.test(p)) return '경로에 쓸 수 없는 글자(" % 줄바꿈)가 있습니다.';
  if (!/^(?:[A-Za-z]:[\\/]|\/|~[\\/])/.test(p)) return '전체 경로를 입력하세요. 예) C:\\Users\\hong\\.ssh\\id_ed25519';
  return '';
}

/* ---------------- 트리 헬퍼 ---------------- */

// 컬렉션 트리에서 id로 항목 찾기 → {item, parent(items 배열을 가진 객체), collection, path:[names]}
export function findInCollections(collections, id) {
  for (const col of collections) {
    if (col.id === id) return { item: col, parent: null, collection: col, path: [] };
    const r = findInItems(col, col.items, id, col, [col.name]);
    if (r) return r;
  }
  return null;
}

function findInItems(parent, items, id, collection, path) {
  for (const it of items || []) {
    if (it.id === id) return { item: it, parent, collection, path };
    if (it.type === 'folder') {
      const r = findInItems(it, it.items, id, collection, path.concat(it.name));
      if (r) return r;
    }
  }
  return null;
}

export function walkItems(items, fn, parents = []) {
  for (const it of items || []) {
    fn(it, parents);
    if (it.type === 'folder') walkItems(it.items, fn, parents.concat(it));
  }
}

export function countRequests(items) {
  let n = 0;
  walkItems(items, (it) => {
    if (it.type === 'request') n++;
  });
  return n;
}

// 폴더/컬렉션 복제 시 새 id 부여
export function reassignIds(item) {
  const c = clone(item);
  const walk = (it) => {
    if (it.type === 'folder') it.id = uid('fld');
    else if (it.type === 'request') it.id = uid('req');
    else it.id = uid('col');
    (it.items || []).forEach(walk);
  };
  walk(c);
  return c;
}

export function isDescendant(ancestor, id) {
  let found = false;
  walkItems(ancestor.items, (it) => {
    if (it.id === id) found = true;
  });
  return found;
}

/* ---------------- URL ↔ Params 동기화 ---------------- */

export function splitUrl(url) {
  const s = String(url || '');
  const hashIdx = s.indexOf('#');
  const noHash = hashIdx >= 0 ? s.slice(0, hashIdx) : s;
  const hash = hashIdx >= 0 ? s.slice(hashIdx) : '';
  const qIdx = noHash.indexOf('?');
  if (qIdx < 0) return { base: noHash, query: null, hash };
  return { base: noHash.slice(0, qIdx), query: noHash.slice(qIdx + 1), hash };
}

export function parseQueryToParams(url) {
  const { query } = splitUrl(url);
  if (query == null || query === '') return [];
  return query
    .split('&')
    .filter((p) => p !== '')
    .map((pair) => {
      const i = pair.indexOf('=');
      const k = i >= 0 ? pair.slice(0, i) : pair;
      const v = i >= 0 ? pair.slice(i + 1) : '';
      return kvRow(safeDecode(k), safeDecode(v), true, { noEquals: i < 0 });
    });
}

function safeDecode(s) {
  // 원본(인코딩된 상태) 그대로 표시
  return s;
}

// 쿼리 구조를 깨는 문자만 인코딩 (변수 {{ }} 와 나머지는 원본 유지)
export function encodeQueryPart(s, isKey) {
  let out = String(s ?? '').replace(/[&#]/g, (ch) => encodeURIComponent(ch));
  if (isKey) out = out.replace(/=/g, '%3D');
  return out;
}

export function buildUrlFromParams(url, params) {
  const { base, hash } = splitUrl(url);
  const enabled = (params || []).filter((p) => p.enabled && (p.key !== '' || p.value !== ''));
  if (!enabled.length) {
    // 원래 '?' 로 끝나던 경우 유지
    const { query } = splitUrl(url);
    return base + (query === '' ? '?' : '') + hash;
  }
  const q = enabled
    .map((p) => {
      const k = encodeQueryPart(p.key, true);
      if (p.noEquals && p.value === '') return k;
      return k + '=' + encodeQueryPart(p.value, false);
    })
    .join('&');
  return base + '?' + q + hash;
}

// URL 입력이 바뀌었을 때: URL 쿼리에서 활성 params를 재구성하고, 비활성 params는 제자리에 유지
export function syncParamsFromUrl(url, oldParams) {
  const fromUrl = parseQueryToParams(url);
  const old = oldParams || [];
  const enabledOld = old.filter((p) => p.enabled);
  // 같은 키의 기존 행 id/설명 재사용
  const used = new Set();
  fromUrl.forEach((p, i) => {
    let prev = enabledOld.find((o) => !used.has(o) && o.key === p.key);
    if (!prev && enabledOld[i] && !used.has(enabledOld[i])) prev = enabledOld[i];
    if (prev) {
      used.add(prev);
      p.id = prev.id;
      p.description = prev.description || '';
    }
  });
  const out = [];
  const queue = fromUrl.slice();
  for (const o of old) {
    if (!o.enabled) out.push(o);
    else if (queue.length) out.push(queue.shift());
  }
  return out.concat(queue);
}

export function requestSignature(name, req) {
  return JSON.stringify({ name, r: stripIds(normalizeRequest(req)) });
}

function stripIds(req) {
  const c = clone(req);
  const s = (list) => (list || []).map(({ id, ...rest }) => rest);
  c.params = s(c.params);
  c.headers = s(c.headers);
  c.cookies = s(c.cookies);
  if (c.body) {
    c.body.urlencoded = s(c.body.urlencoded);
    c.body.formdata = s(c.body.formdata);
  }
  if (c.tests) c.tests = { extract: s(c.tests.extract), assert: s(c.tests.assert) };
  c.pathVars = s(c.pathVars);
  return c;
}

/* ---------------- 경로 변수 (/:이름) ---------------- */
// Postman 처럼 경로 칸 전체가 :이름 이면 경로 변수다. 포트(host:8080)나 시각(12:30)처럼 칸 처음이 ':' 가 아니면 고르지 않는다
const PATH_VAR_SEG = /^:([A-Za-z_][A-Za-z0-9_-]*)$/;

/** 주소의 경로 변수 이름 (나온 순서, 겹치지 않게) */
export function pathVarNames(url) {
  const path = String(url || '').split(/[?#]/)[0];
  const names = [];
  for (const seg of path.split('/')) {
    const m = seg.match(PATH_VAR_SEG);
    if (m && !names.includes(m[1])) names.push(m[1]);
  }
  return names;
}

/** 주소에 맞춰 경로 변수 표를 고친다: 있던 값은 그대로, 주소에서 없어진 이름은 빼고, 새 이름은 빈 값으로 */
export function syncPathVars(url, oldVars) {
  return pathVarNames(url).map((k) => (oldVars || []).find((v) => v.key === k) || kvRow(k, ''));
}

/** 주소의 /:이름 칸을 값으로 바꾼다. vals: Map(이름 → 값). 값이 빈 이름은 그대로 두고 missing 에 넣는다 */
export function fillPathVars(url, vals, missing = []) {
  const s = String(url || '');
  const cut = s.search(/[?#]/);
  const head = cut < 0 ? s : s.slice(0, cut);
  const tail = cut < 0 ? '' : s.slice(cut);
  return head.split('/').map((seg) => {
    const m = seg.match(PATH_VAR_SEG);
    if (!m || !vals.has(m[1])) return seg;
    const v = vals.get(m[1]);
    if (v === '') {
      if (!missing.includes(m[1])) missing.push(m[1]);
      return seg;
    }
    return v;
  }).join('/') + tail;
}
