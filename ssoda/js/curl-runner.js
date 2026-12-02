// 실제 curl 실행 엔진 (Chrome Native Messaging 도우미 경유)
// - 확장 프로그램은 보안상 PC 프로그램을 직접 실행할 수 없으므로, 한 번 설치하는 작은 도우미(PowerShell/Python)를 통해
//   curl 을 셸 없이 인자 배열로 실행한다.
// - Body/폼 값은 임시 파일로 전달해 한글·따옴표·긴 데이터도 바이트 그대로 전송한다.
import { STATUS_TEXT } from './util.js';
import { tokenize, CURL_SHORT_WITH_VALUE, CURL_SHORT_ALIASES, CURL_LONG_WITH_VALUE, CURL_PASSTHROUGH } from './curl-parser.js';
import { DEFAULT_CURL_OPTS } from './model.js';
import { isEventStream, parseSse } from './sse.js';

export const HOST_NAME = 'com.ssoda.runner';
// SSH 터널을 지원하는 최소 도우미 버전 (1.3.0: 서버 키 확인 후 접속, 터널 우회 차단)
export const SSH_HOST_VERSION = '1.3.0';
// 구형 서버 호환(ssh-rsa) 옵션을 지원하는 도우미 버전
export const SSH_LEGACY_HOST_VERSION = '1.3.1';
// 서버 키 파일 경로에 공백이 있어도(macOS 기본 설치 경로 등) 저장한 키를 읽는 도우미 버전
export const KNOWN_HOSTS_PATH_HOST_VERSION = '1.3.2';
// 1.3.2: 위의 경로 문제 수정, curl 인자 이중 검사(--proto 고정 등)
// 2.0.0: Ssoda 탭이 열려 있는 동안 켜 두고 여러 요청을 처리(요청 번호·취소), SSH 연결을 다시 씀
// 2.1.0: 키보드 인증은 켠 환경에서만(서버가 보낸 글이 Windows cmd.exe 를 지나지 않게), 키 파일 로그인, 서버 질문(OTP) 중계(Windows)
//        새 기능은 버전 대신 pong.features 로 켠다: 'kbdOptIn' · 'key' · 'prompt'
export const LATEST_HOST_VERSION = '2.1.0';
export const SSH_FEATURES_HOST_VERSION = '2.1.0';
// 켜 둔 채 요청 번호로 여러 요청을 주고받는 도우미 버전
export const SESSION_HOST_VERSION = '2.0.0';

export function versionAtLeast(v, min) {
  const a = String(v || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const b = String(min).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return true;
}

export { DEFAULT_CURL_OPTS };

export function curlOptsOf(draft) {
  return { ...DEFAULT_CURL_OPTS, ...((draft && draft.settings && draft.settings.curl) || {}) };
}

const hasNative = () => typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.connectNative === 'function';

export class CurlRunError extends Error {
  constructor(message, extra = {}) {
    super(message);
    Object.assign(this, extra);
  }
}

/* ------------------------------------------------------------------ */
/* 인자 구성                                                            */
/* ------------------------------------------------------------------ */

// 결과 파싱용 write-out (curl 7.29+ 에서 모두 지원)
const WRITEOUT = '\\n__CSW__%{http_code}|%{time_namelookup}|%{time_connect}|%{time_appconnect}|%{time_starttransfer}|%{time_total}|%{size_download}|%{num_redirects}|%{remote_ip}|%{remote_port}|%{url_effective}\\n';

// 추가 인자는 허용 목록에 있는 옵션만 전달한다.
// 파일을 읽거나 쓰는 옵션(-T, -d @파일, --trace, -c, --libcurl …)이나 다른 URL 은 공유받은 백업 속 요청으로
// PC 파일을 유출하거나 덮어쓸 수 있으므로 받지 않는다.
const EXTRA_FLAGS = new Set([
  'verbose', 'insecure', 'silent', 'show-error', 'compressed', 'location', 'http1.0', 'http1.1', 'http2', 'max-time',
  'no-progress-meter',
]);
// SSH 터널을 거치지 않게 만드는 옵션과, 터널로 실행할 때는 쓰지 않는 프록시 설정(사용자 정보·인증 방식 등)
const ROUTING_OPTS = new Set([
  'proxy', 'preproxy', 'noproxy', 'socks4', 'socks4a', 'socks5', 'socks5-hostname', 'proxytunnel', 'proxy-user', 'proxy-header',
  'proxy-insecure', 'proxy-cacert', 'proxy-cert', 'proxy-key', 'unix-socket', 'abstract-unix-socket', 'doh-url', 'dns-servers',
  'proxy-basic', 'proxy-digest', 'proxy-ntlm', 'proxy-negotiate', 'proxy-anyauth',
]);

/**
 * 추가 인자 검사 → { args: 실행할 인자(긴 이름으로 정리), removed: [{arg, reason}] }
 * ssh: SSH 터널로 실행할 때 프록시·경로 관련 옵션도 제외
 */
export function parseExtraArgs(extra, { ssh = false } = {}) {
  const text = String(extra || '').trim();
  if (!text) return { args: [], removed: [] };
  let toks;
  try {
    toks = tokenize('curl ' + text).slice(1).filter((t) => !/^\s+$/.test(t));
  } catch (e) {
    toks = text.split(/\s+/);
  }
  const args = [];
  const removed = [];
  const accept = (name, value, raw) => {
    const base = name.startsWith('no-') && !CURL_PASSTHROUGH.has(name) ? name.slice(3) : name;
    if (!CURL_PASSTHROUGH.has(name) && !CURL_PASSTHROUGH.has(base) && !EXTRA_FLAGS.has(name)) {
      removed.push({ arg: raw, reason: 'unsafe' });
    } else if (value != null && String(value).startsWith('@')) {
      // curl 은 "@파일" 값을 PC 파일 내용으로 바꿔 보낸다 (예: --proxy-header @.kube/config → 파일 내용이 프록시로 전송)
      removed.push({ arg: raw, reason: 'file' });
    } else if (ssh && (ROUTING_OPTS.has(name) || ROUTING_OPTS.has(base))) {
      removed.push({ arg: raw, reason: 'ssh' });
    } else {
      args.push('--' + name);
      if (value != null) args.push(value);
    }
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.startsWith('--') && t.length > 2) {
      const eq = t.indexOf('=');
      const name = eq > 0 ? t.slice(2, eq) : t.slice(2);
      let value = eq > 0 ? t.slice(eq + 1) : null;
      if (value == null && CURL_LONG_WITH_VALUE.has(name)) value = toks[++i] ?? '';
      accept(name, value, value != null ? `${t.split('=')[0]} ${value}` : t);
    } else if (t.startsWith('-') && t.length > 1) {
      // 묶음 옵션 (-sSL, -m5 …)
      for (let j = 1; j < t.length; j++) {
        const ch = t[j];
        const name = CURL_SHORT_ALIASES[ch];
        if (!name) {
          removed.push({ arg: '-' + ch, reason: 'unsafe' });
          continue;
        }
        if (CURL_SHORT_WITH_VALUE.has(ch)) {
          const value = j + 1 < t.length ? t.slice(j + 1) : toks[++i] ?? '';
          accept(name, value, `-${ch} ${value}`);
          break;
        }
        accept(name, null, '-' + ch);
      }
    } else {
      // 옵션이 아닌 값(추가 URL 등)
      removed.push({ arg: t, reason: 'unsafe' });
    }
  }
  return { args, removed };
}

// -u 사용자 정보로 curl 이 직접 인증 헤더를 만드는 옵션.
// 이 옵션과 함께 Basic 헤더를 -H 로 넣으면 curl 은 직접 넣은 헤더를 우선해 그대로 보내므로 인증이 실패한다.
const USER_AUTH_OPTS = ['--ntlm', '--digest', '--negotiate', '--anyauth', '--aws-sigv4'];

/** 추가 인자 중 실제로 전달되는 인증 옵션(--ntlm 등)을 찾는다. 없으면 null */
export function userAuthOpt(extra) {
  const { args } = parseExtraArgs(extra);
  return USER_AUTH_OPTS.find((o) => args.includes(o)) || null;
}

export function describeRemovedArgs(removed) {
  const out = [];
  const unsafe = removed.filter((r) => r.reason === 'unsafe').map((r) => r.arg);
  const file = removed.filter((r) => r.reason === 'file').map((r) => r.arg);
  const ssh = removed.filter((r) => r.reason === 'ssh').map((r) => r.arg);
  if (unsafe.length) out.push(`허용되지 않아 제외된 추가 인자: ${unsafe.join(' ')} (파일을 읽거나 쓰는 옵션, 로컬 소켓, 추가 URL, 결과 표시와 충돌하는 옵션은 사용할 수 없습니다)`);
  if (file.length) out.push(`PC 파일에서 값을 읽는 형식(@파일)이라 제외된 추가 인자: ${file.join(' ')}`);
  if (ssh.length) out.push(`SSH 터널을 우회하게 만들어 제외된 추가 인자: ${ssh.join(' ')}`);
  return out;
}

function utf8B64(text) {
  const bytes = new TextEncoder().encode(String(text));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function dataUrlB64(dataUrl) {
  const s = String(dataUrl || '');
  const i = s.indexOf(',');
  if (i < 0) return '';
  const head = s.slice(0, i);
  const data = s.slice(i + 1);
  if (/;base64/i.test(head)) return data;
  return utf8B64(decodeURIComponent(data));
}

function safeFileName(name) {
  return String(name || 'file').replace(/[";\r\n\\]/g, '_');
}

// HTTP 헤더 이름(token) 규칙 (http.js 의 브라우저 전송 검사와 같음)
const HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/**
 * prepared(prepareRequest 결과) + curl 옵션 → 실행용 인자 배열
 * 반환: { argv, files:[{name, b64}], warnings }
 */
export function buildCurlExec(p, opts = DEFAULT_CURL_OPTS, { ssh = false } = {}) {
  let url;
  try {
    url = new URL(p.url);
  } catch (e) {
    throw new CurlRunError('URL 형식이 올바르지 않습니다: ' + p.url, { code: 'INVALID_URL' });
  }
  // file:// 로 PC 파일을 읽거나 gopher:// dict:// 로 PC 안의 다른 서비스(Redis 등)에 임의 데이터를 보내지 못하게 http/https 만 실행
  if (!/^https?:$/.test(url.protocol)) {
    throw new CurlRunError(`지원하지 않는 프로토콜입니다: ${url.protocol} (http, https 만 실행할 수 있습니다)`, { code: 'INVALID_URL' });
  }
  url = url.href; // 한글 등 비ASCII 는 퍼센트 인코딩
  // 리다이렉트로 다른 프로토콜로 넘어가는 것도 막는다
  const argv = ['-sS', '--proto', '=http,https', '--proto-redir', '=http,https'];
  const files = [];
  const warnings = [];
  const addFile = (b64) => {
    const name = 'FILE_' + files.length;
    files.push({ name, b64 });
    return `__CS_${name}__`;
  };
  if (opts.verbose) argv.push('-v');
  if (opts.insecure) argv.push('-k');
  if (opts.compressed) argv.push('--compressed');
  if (opts.http === '1.0') argv.push('--http1.0');
  else if (opts.http === '1.1') argv.push('--http1.1');
  else if (opts.http === '2') argv.push('--http2');
  if (p.settings && p.settings.followRedirects !== false) argv.push('-L');
  if (p.settings && p.settings.timeout > 0) argv.push('--max-time', String(Math.max(1, Math.ceil(p.settings.timeout / 1000))));

  const b = p.body || { mode: 'none' };
  const hasBody = b.mode !== 'none';
  if (p.method === 'HEAD') argv.push('--head');
  else if (p.method !== (hasBody ? 'POST' : 'GET')) argv.push('-X', p.method);

  for (const h of p.headers || []) {
    // 브라우저 전송과 같은 규칙. 특히 "@" 로 시작하는 이름은 curl 이 -H @파일 로 읽어 PC 파일 내용을 헤더로 보낸다.
    if (!HEADER_NAME_RE.test(h.key)) throw new CurlRunError(`헤더 이름이 올바르지 않습니다: "${h.key}"`, { code: 'INVALID_HEADER' });
    if (b.mode === 'formdata' && h.key.toLowerCase() === 'content-type' && /multipart\/form-data/i.test(h.value) && !/boundary=/i.test(h.value)) continue;
    argv.push('-H', h.value === '' ? `${h.key};` : `${h.key}: ${h.value}`);
  }
  // --ntlm 등 인증 옵션을 쓸 때의 사용자 정보 (prepare.js 참고)
  if (p.curlUser) argv.push('--user', `${p.curlUser.username}:${p.curlUser.password}`);

  if (b.mode === 'raw') {
    argv.push('--data-binary', '@' + addFile(utf8B64(b.text)));
  } else if (b.mode === 'urlencoded') {
    const usp = new URLSearchParams();
    b.fields.forEach((f) => usp.append(f.key, f.value));
    argv.push('--data-binary', '@' + addFile(utf8B64(usp.toString())));
  } else if (b.mode === 'formdata') {
    for (const f of b.fields) {
      const key = String(f.key).replace(/=/g, '_');
      if (f.type === 'file') {
        if (!f.file || !(f.file.dataUrl || f.file.b64)) {
          warnings.push(`파일이 선택되지 않은 form-data 항목 "${f.key}" 은(는) 제외되었습니다.`);
          continue;
        }
        const ph = addFile(f.file.b64 || dataUrlB64(f.file.dataUrl));
        const type = String(f.file.type || '').split(';')[0].trim();
        argv.push('-F', `${key}=@${ph};filename="${safeFileName(f.file.name)}"${type ? ';type=' + type : ''}`);
      } else {
        // 값은 파일에서 읽어 텍스트 필드로 전송 (특수문자/한글 안전)
        argv.push('-F', `${key}=<${addFile(utf8B64(f.value))}`);
      }
    }
  } else if (b.mode === 'binary' && b.file) {
    if (b.file.dataUrl || b.file.b64) argv.push('--data-binary', '@' + addFile(b.file.b64 || dataUrlB64(b.file.dataUrl)));
  }

  const extra = parseExtraArgs(opts.extra, { ssh });
  warnings.push(...describeRemovedArgs(extra.removed));
  argv.push(...extra.args);

  argv.push('-D', '__CS_HDR__', '-o', '__CS_BODY__', '-w', WRITEOUT, '--url', url);
  return { argv, files, warnings, url };
}

/* ------------------------------------------------------------------ */
/* 실행                                                                 */
/* ------------------------------------------------------------------ */

const B64_CHUNK = 262144;

function b64ToBytes(b64) {
  if (!b64) return new Uint8Array(0);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64ToText(b64) {
  return new TextDecoder('utf-8').decode(b64ToBytes(b64));
}

function hostError(msg) {
  const m = String(msg || '');
  if (/not found/i.test(m)) {
    return new CurlRunError('cURL 실행 도우미가 설치되어 있지 않습니다.', {
      code: 'NO_HOST',
      hint: 'PC의 curl 을 실행하려면 도우미를 한 번 설치해야 합니다. 아래 [도우미 설치 / 확인] 버튼을 눌러 설치 파일을 받아 실행해 주세요.',
    });
  }
  if (/forbidden/i.test(m)) {
    return new CurlRunError('이 확장 프로그램은 설치된 도우미를 사용할 권한이 없습니다.', {
      code: 'HOST_FORBIDDEN',
      hint: '확장 프로그램 ID가 바뀌었을 수 있습니다 (폴더 이동/재설치). 도우미 설치 파일을 다시 받아 실행해 주세요.',
    });
  }
  if (/exited/i.test(m)) {
    return new CurlRunError('cURL 실행 도우미가 응답 없이 종료되었습니다.', {
      code: 'HOST_EXITED',
      hint: '도우미 설치 파일을 다시 실행해 보세요. 회사 보안 정책으로 PowerShell 실행이 막혀 있을 수도 있습니다.',
    });
  }
  return new CurlRunError('cURL 실행 도우미와 통신할 수 없습니다: ' + m, { code: 'HOST_ERROR', hint: '도우미 설치 파일을 다시 실행해 보세요.' });
}

// ssh 오류 출력(또는 도우미가 키 파일을 거부한 글) → 한국어 안내
// auth: 그 요청의 로그인 방식('password' | 'key'), kbdInteractive: 서버 질문(키보드 인증)을 켠 환경인지
// jump: 중계 서버(점프 호스트)를 거치는 접속이면 그 설정 { host, port, user, auth, keyPath }. 이때는 어느 서버의 일인지 hop('jump' | 'target')을 붙인다
export function describeSshError(log, { auth = 'password', kbdInteractive = false, jump = null } = {}) {
  const m = String(log || '');
  if (!jump || !jump.host) return describeHop(m, { auth, kbdInteractive });
  const fwd = jumpForwardProblem(m);
  if (fwd) return { ...fwd, hop: 'jump' };
  if (sshErrorHop(m, jump) === 'jump') return asJumpHop(describeHop(m, { auth: jump.auth === 'key' ? 'key' : 'password', kbdInteractive }));
  return { ...describeHop(m, { auth, kbdInteractive }), hop: 'target' };
}

// 중계 서버가 다음 서버로 가는 연결(ssh -W)을 열지 못했거나, 중계 연결용 ssh 를 띄우지 못한 경우
function jumpForwardProblem(m) {
  if (/open failed: administratively prohibited/i.test(m)) {
    return { code: 'SSH_JUMP_FORWARD', message: '중계 서버가 다음 서버로 가는 연결을 막고 있습니다.',
      hint: '중계 서버의 sshd 설정(AllowTcpForwarding)이 막혀 있거나, 메뉴로 서버를 고르는 접근 제어 게이트웨이일 수 있습니다. 이런 게이트웨이는 지원하지 않으니 서버 관리자에게 문의하세요.' };
  }
  const failed = m.match(/open failed: connect failed: ([^\r\n]*)/i);
  if (failed || /stdio forwarding failed/i.test(m)) {
    const why = failed ? failed[1].trim() : '';
    return { code: 'SSH_JUMP_CONNECT', message: '중계 서버에서 대상 서버로 연결하지 못했습니다' + (why ? ': ' + why : '.'),
      hint: '대상 서버 주소와 포트가 중계 서버에서 닿는 주소인지 확인하세요. 중계 서버에 접속해 그 주소로 ssh 를 해 보면 알 수 있습니다.' };
  }
  if (/CreateProcessW failed|posix_spawnp?: /i.test(m)) {
    return { code: 'SSH_JUMP_START', message: '중계 서버에 접속할 ssh 를 실행하지 못했습니다.',
      hint: 'Windows 의 "OpenSSH 클라이언트" 가 설치되어 있는지 확인하고, 도우미 설치 파일을 다시 실행해 보세요.' };
  }
  return null;
}

// 경로 비교용: 겹친 \ 와 \ 를 / 로, 소문자로 (ssh 는 중계 설정 파일의 경로를 / 로 보여 준다)
const pathId = (p) => String(p || '').trim().replace(/\\\\/g, '\\').replace(/\\/g, '/').toLowerCase();

// 중계 서버를 거치는 접속의 오류가 중계 서버 쪽 이야기인지: 중계 연결의 ssh 와 대상 연결의 ssh 가 같은 곳에 쓰므로
// 글에 나온 서버 이름·사용자·키 파일로 가린다. 대상 연결은 소켓이 없어 'UNKNOWN port 65535' 로 나온다.
function sshErrorHop(m, jump) {
  const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const host = esc(String(jump.host || '').trim().replace(/^\[|\]$/g, ''));
  const port = parseInt(jump.port, 10) || 22;
  const known = port === 22 ? host : `\\[${host}\\]:${port}`;
  const pats = [
    `host key is known for (?:${known}|${host}) and`,
    `host key for (?:${known}|${host}) has changed`,
    `${esc(String(jump.user || '').trim())}@${host}: Permission denied`,
    `Could not resolve hostname ${host}:`,
    `connect to host ${host} port ${port}:`,
    'Unable to negotiate with (?!UNKNOWN port 65535)',
  ];
  if (pats.some((p) => new RegExp(p, 'i').test(m))) return 'jump';
  if (jump.auth === 'key' && jump.keyPath) {
    const tail = pathId(jump.keyPath).replace(/^~/, '');
    const seen = [...m.matchAll(/Load key "([^"]+)"|Identity file (.+?) not accessible|Permissions for '([^']+)'/gi)].map((x) => pathId(x[1] || x[2] || x[3]));
    if (tail && seen.some((p) => p.endsWith(tail))) return 'jump';
  }
  return 'target';
}

// 중계 서버 쪽 오류: 글 앞에 '중계 서버:' 를 붙이고, 환경 설정을 가리키는 안내는 중계 서버 칸으로
const JUMP_HINTS = {
  SSH_LEGACY: '환경의 SSH 설정에서 중계 서버의 [구형 서버 호환] 을 켜면 접속할 수 있습니다. 이 방식(SHA-1)은 보안이 약하므로, 가능하면 서버 관리자에게 SSH 서버 업데이트를 요청하세요.',
  SSH_KEY_REQUIRED: '환경의 SSH 설정에서 중계 서버의 로그인 방식을 [키 파일] 로 바꾸고, 중계 서버에 등록한 키 파일의 경로를 넣으세요.',
  SSH_KEY_REJECTED: '중계 서버의 ~/.ssh/authorized_keys 에 이 키의 공개 키가 등록되어 있는지, 중계 서버 사용자 이름이 맞는지 확인하세요.',
  SSH_AUTH: '환경의 SSH 설정에서 중계 서버의 사용자 이름과 비밀번호(키 파일이면 키 암호)를 확인하세요.',
  SSH_DNS: '중계 서버 주소(IP 또는 호스트 이름)를 확인하세요.',
  SSH_REFUSED: '중계 서버의 SSH 포트(기본 22)가 맞는지 확인하세요.',
  SSH_TIMEOUT: '이 PC에서 중계 서버의 SSH 포트로 접속이 허용되어 있는지(방화벽·망 정책) 확인하세요.',
};
function asJumpHop(info) {
  return { ...info, message: '중계 서버: ' + info.message, hint: JUMP_HINTS[info.code] || info.hint, hop: 'jump' };
}

// 한 서버(대상 또는 중계)의 ssh 오류 → 안내
function describeHop(m, { auth = 'password', kbdInteractive = false } = {}) {
  const last = m.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^@+$/.test(l)).pop() || 'SSH 연결에 실패했습니다.';
  if (/ssoda: prompt cancelled/i.test(m)) {
    return { code: 'SSH_PROMPT_CANCELLED', message: '서버 질문에 답하지 않아 접속을 멈췄습니다.', hint: '' };
  }
  const keyFile = keyFileProblem(m);
  if (keyFile) return keyFile;
  if (/host key is known for .* you have requested strict checking/i.test(m) && !/IDENTIFICATION HAS CHANGED/i.test(m)) {
    return { code: 'SSH_HOSTKEY_UNKNOWN', message: '처음 접속하는 SSH 서버입니다. 서버 지문을 확인해야 접속할 수 있습니다.',
      hint: '환경의 SSH 설정에서 [연결 테스트] 를 누르면 서버 지문을 확인하고 저장할 수 있습니다.' };
  }
  if (/IDENTIFICATION HAS CHANGED|Host key verification failed/i.test(m)) {
    return { code: 'SSH_HOSTKEY', message: 'SSH 서버의 호스트 키가 처음 접속했을 때와 다릅니다.',
      hint: '서버를 재설치했거나 키를 바꾼 경우라면 환경의 SSH 설정에서 [호스트 키 초기화] 후 다시 시도하세요. 그런 일이 없었다면 중간자 공격일 수 있으니 서버 관리자에게 확인하세요.' };
  }
  if (/no matching (host key type|key exchange method) found/i.test(m)) {
    const offer = (m.match(/Their offer: ([^\r\n]*)/) || [])[1] || '';
    return { code: 'SSH_LEGACY', message: '오래된 SSH 서버라서 보안 방식이 맞지 않습니다' + (offer ? ` (서버 제시: ${offer})` : '') + '.',
      hint: '환경의 SSH 설정에서 [구형 서버 호환] 을 켜면 접속할 수 있습니다. 이 방식(SHA-1)은 보안이 약하므로, 가능하면 서버 관리자에게 SSH 서버 업데이트를 요청하세요.' };
  }
  if (/Permission denied|Authentication failed|Too many authentication failures/i.test(m)) {
    // "Permission denied (publickey,password)." 의 괄호 = 서버가 받는 로그인 방식
    const listed = (m.match(/Permission denied \(([^)]*)\)/i) || [])[1];
    const methods = listed ? listed.split(',').map((s) => s.trim()) : [];
    const mine = auth === 'key' ? 'publickey' : 'password';
    if (methods.length && !kbdInteractive && methods.includes('keyboard-interactive') && !methods.includes(mine)) {
      return { code: 'SSH_KBDINT_REQUIRED', message: '이 서버는 서버 질문(키보드 인증)으로만 로그인을 받습니다.',
        hint: '환경의 SSH 설정에서 [서버 질문 받기] 를 켜고 다시 시도하세요. 서버가 보낸 질문 글을 그대로 받으므로 회사가 관리하는 서버에서만 켜세요.' };
    }
    if (methods.length && auth !== 'key' && methods.includes('publickey') && !methods.includes('password') && !methods.includes('keyboard-interactive')) {
      return { code: 'SSH_KEY_REQUIRED', message: '이 서버는 키 파일 로그인만 받습니다.',
        hint: '환경의 SSH 설정에서 로그인 방식을 [키 파일] 로 바꾸고, 서버에 등록한 키 파일의 경로를 넣으세요.' };
    }
    if (methods.length && auth === 'key' && methods.includes('publickey')) {
      return { code: 'SSH_KEY_REJECTED', message: 'SSH 서버가 이 키를 받지 않았습니다.',
        hint: '서버의 ~/.ssh/authorized_keys 에 이 키의 공개 키가 등록되어 있는지, 사용자 이름이 맞는지 확인하세요. 환경 화면의 [키 확인] 으로 공개 키 지문을 볼 수 있습니다.' };
    }
    return { code: 'SSH_AUTH', message: auth === 'key' ? 'SSH 로그인에 실패했습니다.' : 'SSH 로그인에 실패했습니다 (사용자 이름 또는 비밀번호 오류).',
      hint: kbdInteractive
        ? '환경의 SSH 설정에서 사용자 이름과 비밀번호, 서버 질문(OTP)에 넣은 값을 확인하세요.'
        : '환경의 SSH 설정에서 사용자 이름과 비밀번호를 확인하세요. 서버가 OTP 같은 추가 질문을 한다면 [서버 질문 받기] 를 켜세요.' };
  }
  if (/Could not resolve hostname|Name or service not known|No such host/i.test(m)) {
    return { code: 'SSH_DNS', message: 'SSH 서버 주소를 찾을 수 없습니다.', hint: '서버 주소(IP 또는 호스트 이름)를 확인하세요.' };
  }
  if (/Connection refused/i.test(m)) {
    return { code: 'SSH_REFUSED', message: 'SSH 서버가 연결을 거부했습니다.', hint: 'SSH 포트(기본 22)가 맞는지, 서버에서 sshd 가 실행 중인지 확인하세요.' };
  }
  if (/timed out|Network is unreachable|No route to host/i.test(m)) {
    return { code: 'SSH_TIMEOUT', message: 'SSH 서버에 연결할 수 없습니다 (시간 초과).', hint: '이 PC에서 서버의 SSH 포트로 접속이 허용되어 있는지(방화벽·망 정책) 확인하세요.' };
  }
  if (/ssh(\.exe)? not found/i.test(m)) {
    return { code: 'SSH_MISSING', message: 'ssh 프로그램을 찾을 수 없습니다.', hint: 'Windows: 설정 → 시스템 → 선택적 기능 → "OpenSSH 클라이언트" 를 추가하세요.' };
  }
  return { code: 'SSH_ERROR', message: 'SSH 연결 실패: ' + last, hint: '' };
}

// 키 파일 문제 (ssh 의 출력, 또는 도우미가 경로를 거부한 글)
function keyFileProblem(m) {
  const hint = '환경의 SSH 설정에서 키 파일 경로를 확인하세요. Xshell 의 키는 사용자 키 관리자에서 OpenSSH 형식 파일로 내보내 쓰세요.';
  if (/UNPROTECTED PRIVATE KEY FILE|bad permissions|are too open/i.test(m)) {
    return { code: 'SSH_KEY_PERMS', message: '키 파일을 다른 사용자도 읽을 수 있어 ssh 가 쓰지 않았습니다.',
      hint: 'Windows 는 키 파일의 속성 → 보안에서 본인(과 SYSTEM·Administrators)만 읽을 수 있게 하고, macOS·Linux 는 chmod 600 <키 파일> 로 맞추세요.' };
  }
  if (/incorrect passphrase|bad passphrase/i.test(m)) {
    return { code: 'SSH_KEY_PASSPHRASE', message: '키 파일의 암호가 맞지 않습니다.', hint: '다시 보내면 키 암호를 다시 묻습니다.' };
  }
  if (/network paths are not allowed for the key file/i.test(m)) {
    return { code: 'SSH_KEY_FILE', message: '네트워크 경로(\\\\서버\\…)의 키 파일은 쓸 수 없습니다.', hint };
  }
  if (/key file not found|key file path|Identity file .* not accessible/i.test(m)) {
    return { code: 'SSH_KEY_FILE', message: '키 파일을 찾을 수 없습니다.', hint };
  }
  if (/too large to be an SSH private key|Load key .*: (invalid format|error in libcrypto)/i.test(m)) {
    return { code: 'SSH_KEY_FILE', message: '키 파일을 읽을 수 없습니다 (OpenSSH 형식 개인 키가 필요합니다).', hint };
  }
  return null;
}

/**
 * 서버가 보낸 질문 글(키보드 인증)을 창에 보일 글자로: 터미널 제어 코드와 제어 문자를 빼고 300자까지.
 * 화면에는 글자(textContent)로만 넣는다 — 서버가 보낸 글이므로 HTML 로 해석하지 않는다.
 */
export function cleanPromptText(s) {
  return String(s ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\u001b[@-_]/g, '')
    .replace(/\t/g, ' ')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 300);
}

// 글 → UTF-8 base64 (서버 질문의 답)
function textToB64(s) {
  let bin = '';
  for (const b of new TextEncoder().encode(String(s))) bin += String.fromCharCode(b);
  return btoa(bin);
}

// 서버 질문(sshPrompt)에 답한다: onPrompt({ text, n }) 가 글을 돌려주면 그 답, null 이면 취소. stillOpen() 이 false 면(요청이 끝남) 보내지 않음
async function answerPrompt(m, id, onPrompt, stillOpen) {
  let answer = null;
  try {
    answer = onPrompt ? await onPrompt({ text: cleanPromptText(b64ToText(m.promptB64)), n: m.n }) : null;
  } catch (e) {
    answer = null;
  }
  if (!stillOpen()) return null;
  post(answer == null ? { type: 'sshAnswer', id, n: m.n, cancel: true } : { type: 'sshAnswer', id, n: m.n, answerB64: textToB64(answer) });
  return answer;
}

// 도우미가 보낸 오류 글 → CurlRunError (키 파일 거부는 한국어 안내로). 'jump server: ' 로 시작하면 중계 서버 설정의 일
function hostErrorFrom(text) {
  const jump = /^jump server: /i.test(text);
  const body = jump ? text.replace(/^jump server: /i, '') : text;
  const info = keyFileProblem(body);
  if (info) return new CurlRunError((jump ? '중계 서버: ' : '') + info.message, { code: info.code, hint: info.hint, ...(jump ? { hop: 'jump' } : {}) });
  if (jump) {
    return new CurlRunError('중계 서버 설정을 도우미가 받지 않았습니다: ' + body, { code: 'SSH_JUMP_CONFIG', hop: 'jump', hint: '환경의 SSH 설정에서 중계 서버 주소·포트·사용자를 확인하세요.' });
  }
  return new CurlRunError('도우미 오류: ' + text, { code: 'HOST_ERROR' });
}

// 터널은 열렸지만 curl 이 실패한 경우, ssh 로그로 원인 추정
function tunnelHint(sshLog) {
  const m = String(sshLog || '');
  if (/administratively prohibited/i.test(m)) return 'SSH 서버에서 포트 포워딩이 막혀 있습니다 (sshd_config 의 AllowTcpForwarding). 서버 관리자에게 문의하세요.';
  if (/open failed: connect failed/i.test(m)) return 'SSH 서버에서 이 주소로 연결하지 못했습니다. URL 의 IP·포트가 SSH 서버 기준으로 접근 가능한 주소인지 확인하세요.';
  if (/open failed/i.test(m)) return 'SSH 서버가 요청한 주소로의 연결을 열지 못했습니다: ' + (m.match(/open failed[^\n]*/i) || [''])[0];
  return '';
}

function connect() {
  if (!hasNative()) throw new CurlRunError('이 브라우저에서는 Native Messaging 을 사용할 수 없습니다.', { code: 'NO_NATIVE' });
  try {
    return chrome.runtime.connectNative(HOST_NAME);
  } catch (e) {
    throw hostError(e.message);
  }
}

/* ------------------------------------------------------------------ */
/* 도우미 2.0: 켜 둔 도우미 하나로 여러 요청                             */
/* ------------------------------------------------------------------ */
// Ssoda 탭이 열려 있는 동안 도우미 하나를 켜 두고 요청 번호(id)로 여러 요청을 동시에 주고받는다.
// 요청마다 PowerShell 을 새로 띄우지 않아 0.3~1초가 줄고, SSH 연결은 keepMs 동안 열어 두었다가 다시 쓴다.
// 첫 메시지 {type:'ping', session:true} 에 옛 도우미(1.x)는 session 없이 답하고 끝나므로, 그때는 예전처럼 요청마다 띄운다.

// 요청이 없으면 도우미를 끝내기까지 (SSH 연결 유지 시간이 더 길면 그 시간 + 30초)
const SESSION_IDLE_MS = 10 * 60 * 1000;
const sess = { port: null, opening: null, legacy: false, info: null, handlers: new Map(), seq: 0, idleTimer: null, keepMs: 10 * 60 * 1000 };

function sessionIdleMs() {
  return Math.max(SESSION_IDLE_MS, sess.keepMs + 30000);
}

function armIdle() {
  clearTimeout(sess.idleTimer);
  sess.idleTimer = null;
  if (!sess.port || sess.handlers.size) return;
  sess.idleTimer = setTimeout(() => {
    if (!sess.handlers.size) closeHelperSession();
  }, sessionIdleMs());
}

// 연결을 버리고, 답을 기다리던 요청은 err 로 끝낸다. 반환: 버린 연결
function dropSession(err) {
  const port = sess.port;
  sess.port = null;
  sess.info = null;
  clearTimeout(sess.idleTimer);
  sess.idleTimer = null;
  const pending = [...sess.handlers.values()];
  sess.handlers.clear();
  pending.forEach((h) => h.fail(err));
  return port;
}

/** 켜 둔 도우미를 끝낸다 (열어 둔 SSH 연결도 함께 닫힘). 다음 요청 때 다시 켠다 */
export function closeHelperSession() {
  const port = dropSession(new CurlRunError('cURL 실행 도우미 연결을 닫았습니다.', { code: 'HOST_CLOSED' }));
  if (port) {
    try {
      port.disconnect();
    } catch (e) {
      /* 이미 끊김 */
    }
  }
}

/** 지금 상태 (화면·시험용) */
export function helperSession() {
  return { connected: !!sess.port, legacy: sess.legacy, info: sess.info, pending: sess.handlers.size, keepMs: sess.keepMs };
}

/** SSH 연결 유지 시간(ms). 켜 둔 도우미에도 바로 알린다 (0 이면 쓰지 않는 연결을 바로 닫음) */
export function configureHelper({ keepMs } = {}) {
  if (keepMs != null && Number.isFinite(+keepMs)) sess.keepMs = Math.max(0, Math.round(+keepMs));
  if (sess.port) {
    post({ type: 'config', keepMs: sess.keepMs });
    armIdle();
  }
}

function post(m) {
  if (!sess.port) return false;
  try {
    sess.port.postMessage(m);
    return true;
  } catch (e) {
    return false;
  }
}

function pongInfo(m) {
  return {
    ok: true, hostVersion: m.hostVersion, platform: m.platform, curl: b64ToText(m.curlB64), path: b64ToText(m.pathB64),
    ssh: b64ToText(m.sshB64), sshPath: b64ToText(m.sshPathB64),
    // 도우미가 할 수 있는 것 (2.1.0 부터): 'kbdOptIn' · 'key' · 'prompt'. 옛 도우미는 없음
    features: Array.isArray(m.features) ? m.features.map(String) : [],
  };
}

// 켜 둔 도우미에 연결한다 (이미 있으면 그대로). true: 켜 둔 도우미, false: 옛 도우미(요청마다 띄움)
function openSession(curlPath = '') {
  if (sess.port) return Promise.resolve(true);
  if (sess.legacy) return Promise.resolve(false);
  if (sess.opening) return sess.opening;
  const opening = new Promise((resolve, reject) => {
    let port;
    try {
      port = connect();
    } catch (e) {
      reject(e);
      return;
    }
    let state = 'wait'; // wait → open | legacy | failed → closed
    const settle = (fn, v) => {
      if (sess.opening === opening) sess.opening = null;
      fn(v);
    };
    const drop = () => {
      try {
        port.disconnect();
      } catch (e) {
        /* noop */
      }
    };
    port.onMessage.addListener((m) => {
      if (!m) return;
      if (state === 'wait') {
        if (m.type === 'pong' && m.session) {
          state = 'open';
          sess.port = port;
          sess.info = pongInfo(m);
          armIdle();
          settle(resolve, true);
        } else if (m.type === 'pong') {
          // 옛 도우미: 이 답을 보내고 스스로 끝난다
          state = 'legacy';
          sess.legacy = true;
          drop();
          settle(resolve, false);
        } else if (m.type === 'error') {
          state = 'failed';
          drop();
          settle(reject, new CurlRunError('도우미 오류: ' + b64ToText(m.messageB64), { code: 'HOST_ERROR' }));
        }
        return;
      }
      if (state !== 'open' || sess.port !== port) return;
      const h = m.id != null ? sess.handlers.get(m.id) : null;
      if (h) h.onMessage(m);
      else if (m.type === 'error' && m.id == null) {
        // 도우미 자체의 오류: 도우미가 끝난다
        state = 'closed';
        dropSession(new CurlRunError('도우미 오류: ' + b64ToText(m.messageB64), { code: 'HOST_ERROR' }));
        drop();
      }
    });
    port.onDisconnect.addListener(() => {
      const err = hostError(chrome.runtime.lastError ? chrome.runtime.lastError.message : 'Native host has exited.');
      if (state === 'wait') {
        state = 'failed';
        settle(reject, err);
      } else if (state === 'open' && sess.port === port) {
        state = 'closed';
        dropSession(err);
      }
    });
    port.postMessage({ type: 'ping', session: true, curlPath, keepMs: sess.keepMs });
  });
  sess.opening = opening;
  return opening;
}

// 켜 둔 도우미에 요청 하나를 보낸다. build(id) → 보낼 메시지들, handler: { onMessage(m), fail(err) }. 반환: 요청 번호
function sessionSend(build, handler) {
  const id = 'q' + ++sess.seq;
  if (!sess.port) {
    handler.fail(hostError('Native host has exited.'));
    return id;
  }
  clearTimeout(sess.idleTimer);
  sess.idleTimer = null;
  sess.handlers.set(id, handler);
  for (const m of build(id)) post(m);
  return id;
}

function sessionDone(id) {
  if (sess.handlers.delete(id) && !sess.handlers.size) armIdle();
}

// 도우미 연결 확인
export function pingHelper({ curlPath = '', timeoutMs = 15000 } = {}) {
  return new Promise((resolve) => {
    let port;
    try {
      port = connect();
    } catch (e) {
      resolve({ ok: false, code: e.code, message: e.message, hint: e.hint });
      return;
    }
    let settled = false;
    const finish = (v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        port.disconnect();
      } catch (e) {
        /* ignore */
      }
      resolve(v);
    };
    const timer = setTimeout(() => finish({ ok: false, code: 'TIMEOUT', message: '도우미가 응답하지 않습니다.' }), timeoutMs);
    port.onMessage.addListener((m) => {
      if (m && m.type === 'pong') {
        // 도우미를 새 버전으로 다시 설치했으면 다음 요청부터 켜 둔 도우미로
        if (versionAtLeast(m.hostVersion, SESSION_HOST_VERSION)) sess.legacy = false;
        finish(pongInfo(m));
      } else if (m && m.type === 'error') {
        finish({ ok: false, code: 'HOST_ERROR', message: b64ToText(m.messageB64) });
      }
    });
    port.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError ? chrome.runtime.lastError.message : '';
      const e = hostError(err);
      finish({ ok: false, code: e.code, message: e.message, hint: e.hint });
    });
    port.postMessage({ type: 'ping', curlPath });
  });
}

/**
 * curl 실행. 결과 형식은 브라우저 엔진(http.js)과 동일 + engine:'curl', terminal:{...}
 * opts: { signal, curlPath, command(표시용 명령), ssh }
 * ssh: { host, port, user, password, label } 이 있으면 도우미가 SSH 터널(SOCKS5)을 열고 그 위로 curl 을 실행
 * keepMs: 이 요청이 쓴 SSH 연결을 끝난 뒤 열어 둘 시간 (켜 둔 도우미일 때. 0 이면 바로 닫음, 없으면 configureHelper 값)
 */
export async function runCurl(prepared, curlOpts, { signal, curlPath = '', command = '', ssh = null, keepMs = null, onPrompt = null } = {}) {
  const exec = buildCurlExec(prepared, curlOpts, { ssh: !!ssh });
  const t0 = performance.now();
  const aborted = () => new CurlRunError('요청이 취소되었습니다.', { code: 'ABORTED', elapsed: performance.now() - t0 });
  if (signal && signal.aborted) throw aborted();
  const session = await openSession(curlPath);
  if (signal && signal.aborted) throw aborted();
  const timeoutMs = prepared.settings && prepared.settings.timeout > 0 ? prepared.settings.timeout + 5000 : 0;
  const run = { type: 'run', args: exec.argv, files: exec.files.map((f) => f.name), timeoutMs, curlPath };
  if (ssh) run.ssh = sshPayload(ssh);
  // 파일 전송 (청크). id: 켜 둔 도우미에서 이 요청의 번호
  const fileMsgs = (id) => {
    const out = [];
    for (const f of exec.files) {
      if (!f.b64) out.push({ type: 'file', id, name: f.name, data: '' });
      for (let i = 0; i < f.b64.length; i += B64_CHUNK) out.push({ type: 'file', id, name: f.name, data: f.b64.slice(i, i + B64_CHUNK) });
    }
    return out;
  };
  return new Promise((resolve, reject) => {
    let meta = null;
    const chunks = [];
    let done = false;
    let sid = null; // 켜 둔 도우미에서 이 요청의 번호
    let prompts = 0; // 답한 서버 질문 수 (Terminal 탭)
    let close = () => {};
    let cancel = () => {};
    const finish = () => {
      done = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      close();
    };
    const fail = (err) => {
      if (done) return;
      finish();
      reject(err);
    };
    const onAbort = () => {
      if (done) return;
      finish();
      cancel();
      reject(aborted());
    };
    const onMessage = (m) => {
      if (done || !m) return;
      if (m.type === 'result') meta = m;
      else if (m.type === 'body') chunks.push(m.data);
      else if (m.type === 'sshPrompt' && sid != null) {
        // 서버 질문(OTP 등): 창으로 묻고 답을 돌려준다. 요청이 그 사이 끝났으면 보내지 않음
        answerPrompt(m, sid, onPrompt, () => !done).then((a) => { if (a != null) prompts += 1; });
      } else if (m.type === 'sshError') {
        const log = b64ToText(m.messageB64);
        const info = describeSshError(log, sshErrorContext(run.ssh));
        fail(new CurlRunError(info.message, {
          code: info.code,
          hint: info.hint,
          ...(info.hop ? { hop: info.hop } : {}),
          elapsed: performance.now() - t0,
          engine: 'curl',
          terminal: { command, stderr: '', exitCode: null, ssh: { ...sshLabel(ssh), log, failed: true, path: b64ToText(m.pathB64) } },
        }));
      } else if (m.type === 'error') {
        fail(hostErrorFrom(b64ToText(m.messageB64)));
      } else if (m.type === 'end') {
        finish();
        try {
          const res = assemble(meta, chunks, prepared, curlOpts, exec, command, performance.now() - t0, ssh);
          if (prompts && res.terminal && res.terminal.ssh) res.terminal.ssh.prompts = prompts;
          resolve(res);
        } catch (e) {
          reject(e);
        }
      }
    };
    if (signal) signal.addEventListener('abort', onAbort);
    if (session) {
      close = () => sessionDone(sid);
      cancel = () => post({ type: 'cancel', id: sid });
      sid = sessionSend((rid) => [...fileMsgs(rid), { ...run, id: rid, keepMs: keepMs ?? sess.keepMs }], { onMessage, fail });
      return;
    }
    // 옛 도우미(1.x): 요청마다 새로 띄운다. 연결을 끊으면 도우미가 curl 을 멈춘다
    let port;
    try {
      port = connect();
    } catch (e) {
      fail(e);
      return;
    }
    close = () => {
      try {
        port.disconnect();
      } catch (e) {
        /* ignore */
      }
    };
    port.onMessage.addListener(onMessage);
    port.onDisconnect.addListener(() => fail(hostError(chrome.runtime.lastError ? chrome.runtime.lastError.message : 'Native host has exited.')));
    for (const m of fileMsgs(undefined)) port.postMessage(m);
    port.postMessage(run);
  });
}

function sshPayload(ssh) {
  const key = ssh.auth === 'key';
  const out = {
    host: String(ssh.host || '').trim(), port: parseInt(ssh.port, 10) || 22, user: String(ssh.user || '').trim(),
    // 키 파일 로그인이면 비밀번호는 보내지 않는다 (키 암호만)
    password: key ? '' : String(ssh.password ?? ''),
    legacy: !!ssh.legacy,
    auth: key ? 'key' : 'password',
    keyPath: key ? String(ssh.keyPath || '').trim() : '',
    keyPassphrase: key ? String(ssh.keyPassphrase ?? '') : '',
    kbdInteractive: !!ssh.kbdInteractive,
  };
  // 중계 서버(점프 호스트, 도우미 features 'jump'): 켜져 있을 때만. 서버 질문 받기는 환경 설정(kbdInteractive)을 두 서버에 함께 쓴다
  const j = ssh.jump;
  if (j && j.enabled) {
    const jkey = j.auth === 'key';
    out.jump = {
      enabled: true, host: String(j.host || '').trim(), port: parseInt(j.port, 10) || 22, user: String(j.user || '').trim(),
      password: jkey ? '' : String(j.password ?? ''),
      legacy: !!j.legacy,
      auth: jkey ? 'key' : 'password',
      keyPath: jkey ? String(j.keyPath || '').trim() : '',
      keyPassphrase: jkey ? String(j.keyPassphrase ?? '') : '',
    };
  }
  return out;
}

// ssh 오류를 풀 때 쓰는 그 요청의 설정 (보낸 ssh 블록에서)
function sshErrorContext(p) {
  const s = p || {};
  return { auth: s.auth, kbdInteractive: !!s.kbdInteractive, jump: s.jump || null };
}

// 터미널 표시용 (비밀번호 제외). via: 거친 중계 서버
function sshLabel(ssh) {
  if (!ssh) return {};
  const p = sshPayload(ssh);
  const out = { label: ssh.label || '', host: p.host, port: p.port, user: p.user };
  if (p.jump) out.via = `${p.jump.user}@${p.jump.host}:${p.jump.port}`;
  return out;
}

// 도우미에 한 번 요청하고 응답 하나를 받는다 (SSH 연결 테스트 / 호스트 키 초기화)
function hostRequest(msg, expect, timeoutMs) {
  return new Promise((resolve, reject) => {
    let port;
    try {
      port = connect();
    } catch (e) {
      reject(e);
      return;
    }
    let settled = false;
    const finish = (fn, v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        port.disconnect();
      } catch (e) {
        /* ignore */
      }
      fn(v);
    };
    const timer = setTimeout(() => finish(reject, new CurlRunError('도우미가 응답하지 않습니다.', { code: 'TIMEOUT' })), timeoutMs);
    port.onMessage.addListener((m) => {
      if (!m) return;
      if (expect.includes(m.type)) finish(resolve, m);
      else if (m.type === 'error') finish(reject, hostErrorFrom(b64ToText(m.messageB64)));
    });
    port.onDisconnect.addListener(() =>
      finish(reject, hostError(chrome.runtime.lastError ? chrome.runtime.lastError.message : 'Native host has exited.')));
    port.postMessage(msg);
  });
}

// 도우미에 요청 하나를 보내고 답 하나를 받는다: 켜 둔 도우미가 있으면 그쪽으로, 옛 도우미면 새로 띄워서
// onPrompt: 서버 질문(sshPrompt)에 답할 함수 (연결 테스트). 묻는 동안은 시간 제한을 멈추고, 답한 뒤 2분을 더 준다
async function hostCall(msg, expect, timeoutMs, { onPrompt = null } = {}) {
  if (!(await openSession())) return hostRequest(msg, expect, timeoutMs);
  return new Promise((resolve, reject) => {
    let id = null;
    let timer = null;
    const done = () => {
      clearTimeout(timer);
      sessionDone(id);
    };
    const onTimeout = () => {
      if (!sess.handlers.has(id)) return;
      done();
      post({ type: 'cancel', id });
      reject(new CurlRunError('도우미가 응답하지 않습니다.', { code: 'TIMEOUT' }));
    };
    id = sessionSend((rid) => [{ ...msg, id: rid }], {
      onMessage: (m) => {
        if (expect.includes(m.type)) {
          done();
          resolve(m);
        } else if (m.type === 'sshPrompt') {
          clearTimeout(timer);
          answerPrompt(m, id, onPrompt, () => sess.handlers.has(id)).then(() => {
            if (!sess.handlers.has(id)) return;
            clearTimeout(timer);
            timer = setTimeout(onTimeout, timeoutMs + 120000);
          });
        } else if (m.type === 'error') {
          done();
          reject(hostErrorFrom(b64ToText(m.messageB64)));
        }
      },
      fail: (err) => {
        clearTimeout(timer);
        reject(err);
      },
    });
    timer = setTimeout(onTimeout, timeoutMs);
  });
}

// SSH 접속만 시험. 옛 도우미는 터널을 열었다가 바로 닫고, 켜 둔 도우미는 새로 접속한 연결을 keepMs 동안 열어 두어 다음 요청에 쓴다
export async function testSsh(ssh, { keepMs = null, onPrompt = null } = {}) {
  const payload = sshPayload(ssh);
  const m = await hostCall({ type: 'sshTest', ssh: payload, keepMs: keepMs ?? sess.keepMs }, ['sshOk', 'sshError'], 40000, { onPrompt });
  const log = b64ToText(m.logB64 || m.messageB64);
  if (m.type === 'sshError') return { ok: false, ...describeSshError(log, sshErrorContext(payload)), log };
  return {
    ok: true, connectMs: m.connectMs, fingerprint: b64ToText(m.fingerprintB64), jumpFingerprint: b64ToText(m.jumpFingerprintB64),
    firstTime: /Permanently added/i.test(log), log, path: b64ToText(m.pathB64),
  };
}

/**
 * 키 파일 확인 (도우미 2.1.0, features 'key'): 암호가 걸렸는지와 공개 키 지문. 키 암호는 보내지 않는다.
 * → { ok, encrypted, fingerprint, publicKey, error } · 실패하면 { ok: false, code, message, hint, error }
 */
export async function sshKeyInfo(keyPath) {
  try {
    const m = await hostCall({ type: 'sshKeyInfo', ssh: { auth: 'key', keyPath: String(keyPath || '').trim() } }, ['sshKeyChecked'], 20000);
    const error = b64ToText(m.errB64).trim();
    const out = { ok: !error, encrypted: !!m.encrypted, fingerprint: b64ToText(m.fingerprintB64).trim(), publicKey: b64ToText(m.publicKeyB64).trim(), error };
    if (!error) return out;
    const info = describeSshError(error, { auth: 'key' });
    return { ...out, code: info.code, message: info.code === 'SSH_ERROR' ? '키 파일을 확인하지 못했습니다: ' + error : info.message, hint: info.hint };
  } catch (e) {
    return { ok: false, encrypted: false, fingerprint: '', publicKey: '', error: e.message, code: e.code || 'ERROR', message: e.message, hint: e.hint || '' };
  }
}

// 서버 호스트 키 가져오기 (아직 신뢰하지 않음) → { keys, fingerprints:[...] }
// 중계 서버 뒤의 서버는 도우미가 중계 서버에 로그인해 받아 온다 (그 사이 중계 서버의 서버 질문은 onPrompt 로)
export async function scanSshHost(ssh, { onPrompt = null } = {}) {
  const m = await hostCall({ type: 'sshScan', ssh: sshPayload(ssh) }, ['sshScanned'], 40000, { onPrompt });
  const keys = b64ToText(m.keysB64);
  return { keys, fingerprints: b64ToText(m.fingerprintsB64).split(/\r?\n/).filter(Boolean), error: b64ToText(m.errB64) };
}

// 사용자가 확인한 호스트 키 저장
export async function trustSshHost(ssh, keys) {
  const m = await hostCall({ type: 'sshTrust', ssh: sshPayload(ssh), keys }, ['sshTrusted'], 15000);
  return m.added || 0;
}

// 저장된 호스트 키 삭제 (서버 키가 정상적으로 바뀐 경우). 켜 둔 도우미는 그 서버로 열어 둔 연결도 닫는다
export async function forgetSshHost(ssh) {
  const m = await hostCall({ type: 'sshForget', ssh: sshPayload(ssh) }, ['sshForgot'], 15000);
  return m.removed || 0;
}

/* ------------------------------------------------------------------ */
/* 결과 해석                                                            */
/* ------------------------------------------------------------------ */

export function parseHeaderBlocks(text) {
  const blocks = [];
  const norm = String(text || '').replace(/\r\n/g, '\n');
  for (const raw of norm.split(/\n\n+/)) {
    const lines = raw.split('\n').filter((l) => l !== '');
    if (!lines.length || !/^HTTP\//i.test(lines[0])) continue;
    const statusLine = lines[0].trim();
    const m = statusLine.match(/^HTTP\/([\d.]+)\s+(\d{3})\s*(.*)$/i);
    const headers = [];
    for (const l of lines.slice(1)) {
      const i = l.indexOf(':');
      if (i > 0) headers.push({ name: l.slice(0, i).trim(), value: l.slice(i + 1).trim() });
    }
    blocks.push({ statusLine, httpVersion: m ? 'HTTP/' + m[1] : '', status: m ? +m[2] : 0, reason: m ? m[3] : '', headers });
  }
  return blocks;
}

export function parseWriteOut(stdout) {
  const line = String(stdout || '').split('\n').find((l) => l.startsWith('__CSW__'));
  if (!line) return null;
  const parts = line.slice(7).split('|');
  const num = (i) => parseFloat(parts[i]) || 0;
  return {
    httpCode: parseInt(parts[0], 10) || 0,
    namelookup: num(1),
    connect: num(2),
    appconnect: num(3),
    starttransfer: num(4),
    total: num(5),
    sizeDownload: num(6),
    numRedirects: parseInt(parts[7], 10) || 0,
    remoteIp: parts[8] || '',
    remotePort: parts[9] || '',
    urlEffective: parts.slice(10).join('|').trim(),
  };
}

const CURL_HINTS = {
  1: '지원하지 않는 프로토콜입니다. URL의 http/https 를 확인하세요.',
  2: 'curl 초기화에 실패했습니다. 추가 인자를 확인하세요.',
  3: 'URL 형식이 올바르지 않습니다.',
  5: '프록시 주소를 찾을 수 없습니다.',
  6: '호스트 이름을 찾을 수 없습니다 (DNS). 주소를 확인하세요.',
  7: '서버에 연결할 수 없습니다. 서버가 실행 중인지, 포트/방화벽을 확인하세요.',
  18: '응답을 끝까지 받지 못했습니다.',
  22: '-f 옵션으로 인해 HTTP 오류가 실패로 처리되었습니다.',
  26: '업로드할 파일을 읽을 수 없습니다.',
  28: '시간이 초과되었습니다. 타임아웃 설정을 늘리거나 서버 상태를 확인하세요.',
  35: 'SSL/TLS 연결에 실패했습니다. http/https 스킴과 TLS 버전을 확인하세요.',
  47: '리다이렉트가 너무 많습니다.',
  51: '서버 인증서가 올바르지 않습니다. 테스트 서버라면 cURL 탭에서 -k (SSL 무시)를 켜 보세요.',
  52: '서버가 빈 응답을 보냈습니다.',
  55: '데이터 전송에 실패했습니다.',
  56: '데이터 수신에 실패했습니다 (연결 끊김).',
  58: '클라이언트 인증서에 문제가 있습니다.',
  60: '서버 인증서를 신뢰할 수 없습니다. 자체 서명 인증서라면 cURL 탭에서 -k (SSL 무시)를 켜 보세요.',
};

// SSH 터널로 실행했을 때 curl 오류 안내 (주소는 SSH 서버 기준으로 해석됨)
const SSH_CURL_HINTS = {
  6: 'SSH 서버에서 이 호스트 이름을 찾지 못했습니다. URL 은 SSH 서버에서 접근하는 주소로 입력하세요.',
  7: 'SSH 서버에서 이 주소·포트로 연결하지 못했습니다. URL 은 SSH 서버 기준 주소입니다 (예: http://localhost:8080, http://10.0.0.5:8080).',
  97: 'SSH 터널(SOCKS)을 통한 연결에 실패했습니다. URL 의 주소가 SSH 서버에서 접근 가능한지, 서버에서 포트 포워딩이 허용되는지 확인하세요.',
};

function unsupportedOptionHint(opt, curlPath) {
  const sysCurl = /\\System32\\curl\.exe$/i.test(curlPath || '');
  return (
    (sysCurl ? `Windows 에 기본으로 들어 있는 curl(${curlPath})은 ${opt} 옵션을 지원하지 않습니다. ` : '') +
    `cURL 탭 → 도우미 설정의 "curl 실행 파일 경로"에 ${opt} 옵션을 지원하는 curl 을 지정하세요` +
    (sysCurl && /ntlm/i.test(opt) ? ' (예: Git for Windows 의 C:\\Program Files\\Git\\mingw64\\bin\\curl.exe)' : '') +
    '. 지원 여부는 curl -V 의 Features 줄에서 확인할 수 있습니다.'
  );
}

// 프록시가 407 로 인증을 요구했을 때의 안내. 응답 헤더(Proxy-Authenticate)에서 프록시가 받는 방식을 읽어 넣을 옵션을 알려 준다.
const PROXY_AUTH_OPTS = { digest: '--proxy-digest', ntlm: '--proxy-ntlm', negotiate: '--proxy-negotiate' };
function proxyAuthHint(headersText) {
  const schemes = [...new Set((String(headersText || '').match(/^proxy-authenticate:[ \t]*[\w-]+/gim) || []).map((l) => l.replace(/^[^:]*:[ \t]*/, '')))];
  const opts = [...new Set(schemes.map((s) => PROXY_AUTH_OPTS[s.toLowerCase()]).filter(Boolean))];
  return (
    '프록시가 인증을 요구했습니다 (407).' +
    (schemes.length ? ` 프록시가 받는 인증 방식: ${schemes.join(', ')}.` : '') +
    ' cURL 탭 추가 인자에 프록시 사용자 정보(-U 사용자:비밀번호)' +
    (opts.length ? `와 인증 방식(${opts.join(' 또는 ')})을` : '를') +
    ' 넣었는지, 사용자 이름·비밀번호가 맞는지 확인하세요.' +
    (opts.some((o) => o === '--proxy-ntlm' || o === '--proxy-negotiate') ? ' Windows 로그인 계정으로 인증하려면 -U 값에 콜론(:)만 넣으세요.' : '')
  );
}

function assemble(meta, chunks, prepared, curlOpts, exec, command, elapsed, ssh) {
  if (!meta) throw new CurlRunError('도우미가 결과를 보내지 않았습니다.', { code: 'HOST_ERROR' });
  const stderr = b64ToText(meta.stderrB64);
  const stdout = b64ToText(meta.stdoutB64);
  const headersText = b64ToText(meta.headersB64);
  const curlPath = b64ToText(meta.pathB64);
  const parts = chunks.map(b64ToBytes);
  const total = parts.reduce((n, p) => n + p.length, 0);
  const body = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    body.set(p, off);
    off += p.length;
  }
  const wo = parseWriteOut(stdout);
  const terminal = {
    command,
    argv: exec.argv,
    stderr: stderr.replace(/(^|\n)__CSW__[^\n]*/g, ''),
    stdout: stdout.replace(/\n?__CSW__[^\n]*\n?/g, ''),
    headersText,
    exitCode: meta.exitCode,
    curlPath,
    elapsedMs: meta.elapsedMs,
    include: !!curlOpts.include,
    silent: !!curlOpts.silent,
    verbose: !!curlOpts.verbose,
  };
  if (ssh) {
    // 이 요청이 터널 없이 실행됐다면(구버전 도우미) 결과를 믿을 수 없음
    if (!meta.ssh) {
      throw new CurlRunError('설치된 cURL 실행 도우미가 SSH 터널을 지원하지 않는 버전입니다.', {
        code: 'HOST_OUTDATED',
        hint: 'cURL 탭 → 도우미 설정에서 설치 파일을 다시 받아 실행해 주세요.',
        elapsed,
        terminal,
        engine: 'curl',
      });
    }
    // reused: 열어 둔 연결을 다시 씀 (켜 둔 도우미, 이때 connectMs 는 0)
    terminal.ssh = {
      ...sshLabel(ssh), socksPort: meta.ssh.port, connectMs: meta.ssh.connectMs, reused: !!meta.ssh.reused,
      log: b64ToText(meta.ssh.logB64), path: b64ToText(meta.ssh.pathB64),
    };
  }
  const warnings = [...(prepared.warnings || []).filter((w) => !/Body가 제외/.test(w)), ...exec.warnings];
  // SSE(text/event-stream)를 받다가 시간이 다 되어 끊기면(curl 종료 코드 28) 받은 데까지 응답으로 쓴다 (브라우저로 보낼 때와 같게)
  const blocks0 = parseHeaderBlocks(headersText).filter((b) => !(b.status >= 100 && b.status < 200));
  const last0 = blocks0[blocks0.length - 1];
  const ct0 = last0 ? (last0.headers.find((x) => x.name.toLowerCase() === 'content-type') || {}).value || '' : '';
  const streamCut = (meta.exitCode === 28 || !!meta.timedOut) && !!last0 && last0.status >= 200 && last0.status < 300 && isEventStream(ct0);
  if ((meta.exitCode !== 0 || meta.timedOut) && !streamCut) {
    // 이 curl 빌드가 지원하지 않는 옵션 (예: Windows 기본 curl 의 --ntlm)
    const unsupported = !meta.timedOut && stderr.match(/curl: option (-{1,2}[\w.-]+): the installed libcurl version does(?: not|n't) support this/);
    if (unsupported) {
      throw new CurlRunError(`이 PC의 curl 이 ${unsupported[1]} 옵션을 지원하지 않습니다.`, {
        code: 'CURL_UNSUPPORTED_OPTION',
        hint: unsupportedOptionHint(unsupported[1], curlPath),
        elapsed,
        terminal,
        engine: 'curl',
        warnings,
      });
    }
    const lastErr = (stderr.match(/curl: \(\d+\)[^\n]*/g) || []).pop();
    const code = meta.timedOut ? 28 : meta.exitCode;
    // CONNECT 로 터널을 열 때 프록시가 407 을 돌려주면 curl 은 연결 실패(7, 이전 버전은 56)로 끝난다
    const proxy407 = !meta.timedOut && /CONNECT tunnel failed, response 407|Received HTTP code 407 from proxy after CONNECT/.test(stderr);
    throw new CurlRunError(lastErr || (meta.timedOut ? '시간이 초과되었습니다.' : `curl 이 종료 코드 ${meta.exitCode} 로 끝났습니다.`), {
      code: 'CURL_' + code,
      hint: (proxy407 && proxyAuthHint(headersText)) || (terminal.ssh && tunnelHint(terminal.ssh.log)) || (terminal.ssh && SSH_CURL_HINTS[code]) || CURL_HINTS[code] || '',
      elapsed,
      terminal,
      engine: 'curl',
      warnings,
    });
  }
  const finalBlocks = parseHeaderBlocks(headersText).filter((b) => !(b.status >= 100 && b.status < 200));
  const last = finalBlocks[finalBlocks.length - 1] || { statusLine: '', status: wo ? wo.httpCode : 0, reason: '', headers: [], httpVersion: '' };
  const status = wo && wo.httpCode ? wo.httpCode : last.status;
  if (status === 407) warnings.push(proxyAuthHint(headersText));
  const headers = last.headers;
  const setCookies = headers.filter((x) => x.name.toLowerCase() === 'set-cookie').map((x) => x.value);
  const hopCookies = [];
  finalBlocks.slice(0, -1).forEach((b) =>
    b.headers.filter((x) => x.name.toLowerCase() === 'set-cookie').forEach((x) => hopCookies.push({ url: exec.url, value: x.value }))
  );
  const contentType = (headers.find((x) => x.name.toLowerCase() === 'content-type') || {}).value || '';
  const headersSize = headers.reduce((n, x) => n + x.name.length + x.value.length + 4, last.statusLine.length + 2);
  // curl 은 끝난 뒤 한꺼번에 받으므로 이벤트별 시각은 없다
  const stream = isEventStream(contentType) ? { kind: 'sse', end: streamCut ? 'timeout' : 'closed', ...parseSse(new TextDecoder('utf-8').decode(body)) } : null;
  if (streamCut) {
    warnings.push(`타임아웃(${prepared.settings?.timeout || 0} ms)이 되어 curl 이 스트림을 끊었습니다. 그때까지 받은 이벤트 ${stream.events.length}개를 보여 줍니다. 더 오래 받으려면 요청의 Settings 탭이나 설정에서 타임아웃을 늘리거나 0(무제한)으로 두세요.`);
  }
  const ms = (s) => Math.round(s * 1000 * 10) / 10;
  const timing = wo
    ? {
        total: ms(wo.total),
        dns: ms(wo.namelookup),
        connect: ms(Math.max(0, wo.connect - wo.namelookup)),
        tls: wo.appconnect ? ms(Math.max(0, wo.appconnect - wo.connect)) : 0,
        ttfb: ms(Math.max(0, wo.starttransfer - (wo.appconnect || wo.connect))),
        download: ms(Math.max(0, wo.total - wo.starttransfer)),
        process: Math.max(0, elapsed - wo.total * 1000),
      }
    : { total: meta.elapsedMs, ttfb: meta.elapsedMs, download: 0 };
  return {
    ok: true,
    engine: 'curl',
    status,
    statusText: last.reason || STATUS_TEXT[status] || '',
    httpVersion: last.httpVersion,
    statusLine: last.statusLine,
    url: (wo && wo.urlEffective) || exec.url,
    redirected: !!(wo && wo.numRedirects),
    opaqueRedirect: false,
    headers,
    setCookies,
    hopCookies,
    contentType,
    body,
    size: { body: body.byteLength, headers: headersSize },
    timing,
    hops: [],
    redirects: finalBlocks.slice(0, -1).map((b) => ({ statusLine: b.statusLine, location: (b.headers.find((x) => x.name.toLowerCase() === 'location') || {}).value || '' })),
    remoteIp: wo ? wo.remoteIp + (wo.remotePort ? ':' + wo.remotePort : '') : '',
    fromCache: false,
    sentUrl: exec.url,
    method: prepared.method,
    requestBodyPreview: '',
    stream,
    warnings,
    terminal,
    ts: Date.now(),
  };
}
