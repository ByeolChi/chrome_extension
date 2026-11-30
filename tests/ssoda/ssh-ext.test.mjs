// Ssoda SSH 확장 (위험 닫기·키 파일·서버 질문): 확장 쪽 순수 함수와 가짜 Native Messaging 연결
// 실행: 저장소 최상위에서 npm test. 도우미의 실제 SSH 동작은 tests/ssoda-helper/ssh.mjs (다른 환경에서 실행)
import { test, after } from 'node:test';
import assert from 'node:assert/strict';

// chrome.runtime.connectNative 흉내: 보낸 메시지를 모으고, 시험에서 답한다 (helper-session.test.mjs 와 같은 꼴)
const ports = [];
globalThis.chrome = {
  runtime: {
    lastError: null,
    connectNative(name) {
      const p = {
        name, posted: [], onMsg: [], onDisc: [], disconnected: false,
        onMessage: { addListener: (f) => p.onMsg.push(f) },
        onDisconnect: { addListener: (f) => p.onDisc.push(f) },
        postMessage(m) {
          if (p.disconnected) throw new Error('Attempting to use a disconnected port object');
          p.posted.push(JSON.parse(JSON.stringify(m)));
        },
        disconnect() { p.disconnected = true; },
        reply(m) { p.onMsg.forEach((f) => f(m)); },
      };
      ports.push(p);
      return p;
    },
  },
};
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const tick = () => new Promise((r) => setTimeout(r, 0));

const mod = (p) => import(new URL('../../ssoda/js/' + p, import.meta.url).href);
const { newSsh, normalizeSsh, sshKeyPathProblem } = await mod('model.js');
const { curlSettingsSummary } = await mod('backup-check.js');
const { describeSshError, runCurl, curlOptsOf, sshKeyInfo, testSsh, cleanPromptText, helperSession, closeHelperSession, LATEST_HOST_VERSION } = await mod('curl-runner.js');
const { parseCurl } = await mod('curl-parser.js');
const { prepareRequest } = await mod('prepare.js');
after(() => closeHelperSession());

// 켜 둔 도우미를 연다: 첫 요청을 보내고 pong(session) 으로 답한 뒤 그 연결을 돌려준다
async function openFake(features = ['kbdOptIn', 'key', 'prompt']) {
  closeHelperSession();
  const pending = sshKeyInfo('C:\\k\\warmup').catch(() => {});
  await tick();
  const port = ports[ports.length - 1];
  port.reply({ type: 'pong', session: true, hostVersion: '2.1.0', platform: 'windows', features, curlB64: '', pathB64: '', sshB64: '', sshPathB64: '' });
  await tick();
  const warm = port.posted.find((m) => m.type === 'sshKeyInfo');
  port.reply({ type: 'error', id: warm.id, messageB64: b64('warm-up') });
  await pending;
  return port;
}

test('normalizeSsh: 새 칸 기본값 (비밀번호 로그인, 키 경로 없음, 서버 질문 꺼짐, 비밀번호 기억)', () => {
  const s = normalizeSsh({ enabled: true, host: ' h ', user: 'u' });
  assert.equal(s.auth, 'password');
  assert.equal(s.keyPath, '');
  assert.equal(s.kbdInteractive, false);
  assert.equal(s.rememberPassword, true);
  assert.deepEqual(newSsh(), { enabled: false, host: '', port: 22, user: '', legacy: false, auth: 'password', keyPath: '', kbdInteractive: false, rememberPassword: true });
});

test('normalizeSsh: 옛 데이터는 서버 질문 꺼짐으로, 모르는 로그인 방식은 비밀번호로, 키 경로는 다듬고 1024자까지', () => {
  assert.equal(normalizeSsh({ host: 'h', user: 'u', legacy: true }).kbdInteractive, false);
  assert.equal(normalizeSsh({ auth: 'agent' }).auth, 'password');
  assert.equal(normalizeSsh({ auth: 'key', keyPath: '  C:\\k\\id  ' }).keyPath, 'C:\\k\\id');
  assert.equal(normalizeSsh({ keyPath: 'C:\\' + 'a'.repeat(2000) }).keyPath.length, 1024);
  assert.equal(normalizeSsh({ rememberPassword: false }).rememberPassword, false);
  assert.equal(normalizeSsh({ kbdInteractive: 1 }).kbdInteractive, true);
});

test('sshKeyPathProblem: 전체 경로만, 네트워크 경로·따옴표·%·줄바꿈은 거부', () => {
  for (const ok of ['C:\\Users\\hong\\.ssh\\id_ed25519', 'D:/keys/id_rsa', '/home/hong/.ssh/id_ed25519', '~/.ssh/id_ed25519']) {
    assert.equal(sshKeyPathProblem(ok), '', ok);
  }
  assert.match(sshKeyPathProblem(''), /입력/);
  assert.match(sshKeyPathProblem('\\\\server\\share\\id'), /네트워크/);
  assert.match(sshKeyPathProblem('//server/share/id'), /네트워크/);
  assert.match(sshKeyPathProblem('id_rsa'), /전체 경로/);
  assert.match(sshKeyPathProblem('.ssh\\id_rsa'), /전체 경로/);
  for (const bad of ['C:\\a"b\\id', 'C:\\50%\\id', 'C:\\a\nb', 'C:\\a\rb']) {
    assert.match(sshKeyPathProblem(bad), /쓸 수 없는 글자/, JSON.stringify(bad));
  }
});

test('백업 복원 확인창: SSH 환경 줄에 키 파일과 서버 질문 켬을 덧붙임', () => {
  const data = {
    environments: [
      { name: '운영1', ssh: { enabled: true, host: '10.0.0.1', port: 22, user: 'deploy', auth: 'key', keyPath: 'C:\\k\\id', kbdInteractive: true } },
      { name: '개발', ssh: { enabled: true, host: '10.0.0.2', port: 2222, user: 'dev' } },
    ],
  };
  const { ssh } = curlSettingsSummary(data);
  assert.deepEqual(ssh[0], { name: '운영1', server: 'deploy@10.0.0.1:22', notes: ['키 파일 C:\\k\\id', '서버 질문 켬'] });
  assert.deepEqual(ssh[1], { name: '개발', server: 'dev@10.0.0.2:2222', notes: [] });
});

/* ---------------- ①② 오류 안내 ---------------- */
test('describeSshError: 서버 질문을 꺼 둔 환경에서 서버가 키보드 인증만 받으면 SSH_KBDINT_REQUIRED, 켜 두었으면 로그인 실패', () => {
  const log = 'debug1: Authentications that can continue: keyboard-interactive\r\ntester@127.0.0.1: Permission denied (keyboard-interactive).\r\n';
  assert.equal(describeSshError(log, { auth: 'password', kbdInteractive: false }).code, 'SSH_KBDINT_REQUIRED');
  assert.match(describeSshError(log, { auth: 'password', kbdInteractive: false }).hint, /서버 질문/);
  assert.equal(describeSshError(log, { auth: 'password', kbdInteractive: true }).code, 'SSH_AUTH');
  // 키 파일 로그인인데 서버가 키보드 인증만 받는 경우도
  assert.equal(describeSshError('u@h: Permission denied (keyboard-interactive).', { auth: 'key' }).code, 'SSH_KBDINT_REQUIRED');
});

test('describeSshError: 비밀번호·키 로그인 실패와 키만 받는 서버를 나눔', () => {
  const both = 'u@h: Permission denied (publickey,password,keyboard-interactive).';
  assert.equal(describeSshError(both, { auth: 'password' }).code, 'SSH_AUTH');
  assert.doesNotMatch(describeSshError(both, { auth: 'password' }).hint, /지원하지 않습니다/);
  assert.equal(describeSshError('u@h: Permission denied (publickey).', { auth: 'key' }).code, 'SSH_KEY_REJECTED');
  assert.equal(describeSshError('u@h: Permission denied (publickey).', { auth: 'password' }).code, 'SSH_KEY_REQUIRED');
  // 인자 없이 부르던 옛 호출도 그대로 (비밀번호 로그인으로 봄)
  assert.equal(describeSshError(both).code, 'SSH_AUTH');
});

test('describeSshError: 키 파일 문제 — 암호 틀림·권한·없음·형식, 도우미가 거부한 경로', () => {
  assert.equal(describeSshError('Load key "C:\\\\k\\\\id": incorrect passphrase supplied to decrypt private key\r\nu@h: Permission denied (publickey).', { auth: 'key' }).code, 'SSH_KEY_PASSPHRASE');
  const perms = "@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\r\n@         WARNING: UNPROTECTED PRIVATE KEY FILE!          @\r\n@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\r\nPermissions for 'C:\\\\k\\\\id' are too open.\r\nLoad key \"C:\\\\k\\\\id\": bad permissions\r\nu@h: Permission denied (publickey).";
  assert.equal(describeSshError(perms, { auth: 'key' }).code, 'SSH_KEY_PERMS');
  assert.equal(describeSshError('Warning: Identity file C:\\k\\id not accessible: No such file or directory.\r\nu@h: Permission denied (publickey).', { auth: 'key' }).code, 'SSH_KEY_FILE');
  assert.equal(describeSshError('Load key "C:\\\\k\\\\id": invalid format\r\nu@h: Permission denied (publickey).', { auth: 'key' }).code, 'SSH_KEY_FILE');
  assert.equal(describeSshError('key file not found: C:\\k\\id').code, 'SSH_KEY_FILE');
  assert.equal(describeSshError('network paths are not allowed for the key file').code, 'SSH_KEY_FILE');
});

test('describeSshError: 서버 질문을 취소하면 SSH_PROMPT_CANCELLED', () => {
  assert.equal(describeSshError('u@h: Permission denied (keyboard-interactive).\nssoda: prompt cancelled\n', { kbdInteractive: true }).code, 'SSH_PROMPT_CANCELLED');
});

/* ---------------- ①② 도우미와 주고받기 (가짜 연결) ---------------- */
const sendVia = (ssh, opts = {}) => {
  const d = parseCurl("curl http://10.0.0.5:8080/a").request;
  return runCurl(prepareRequest(d, { forCurl: true }), curlOptsOf(d), { ssh, keepMs: 0, ...opts });
};
const okResult = (id, body = 'ok') => [
  { type: 'result', id, exitCode: 0, timedOut: false, elapsedMs: 5, bodySize: body.length, stdoutB64: b64('\n__CSW__200|0|0|0|0|0.005|2|0|10.0.0.5|8080|http://10.0.0.5:8080/a\n'), stderrB64: '', headersB64: b64('HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\n\r\n'), pathB64: b64('C:\\curl.exe'),
    ssh: { port: 50000, connectMs: 300, reused: false, logB64: '', pathB64: b64('C:\\ssh.exe') } },
  { type: 'body', id, data: b64(body) },
  { type: 'end', id },
];

test('보내는 ssh 블록에 로그인 방식·키 경로·키 암호·서버 질문이 들어가고, 키 로그인이면 비밀번호는 보내지 않음', async () => {
  const port = await openFake();
  const pKey = sendVia({ host: '10.0.0.1', port: 22, user: 'u', password: 'pw', auth: 'key', keyPath: 'C:\\k\\id', keyPassphrase: 'kp', kbdInteractive: true }).catch((e) => e);
  const pPw = sendVia({ host: '10.0.0.1', port: 22, user: 'u', password: 'pw' }).catch((e) => e);
  await tick();
  const [rKey, rPw] = port.posted.filter((m) => m.type === 'run');
  assert.deepEqual(rKey.ssh, { host: '10.0.0.1', port: 22, user: 'u', password: '', legacy: false, auth: 'key', keyPath: 'C:\\k\\id', keyPassphrase: 'kp', kbdInteractive: true });
  assert.deepEqual(rPw.ssh, { host: '10.0.0.1', port: 22, user: 'u', password: 'pw', legacy: false, auth: 'password', keyPath: '', keyPassphrase: '', kbdInteractive: false });
  for (const r of [rKey, rPw]) port.reply({ type: 'sshError', id: r.id, exitCode: 255, messageB64: b64('u@h: Permission denied (publickey).'), pathB64: '' });
  const [eKey, ePw] = await Promise.all([pKey, pPw]);
  assert.equal(eKey.code, 'SSH_KEY_REJECTED', '오류 안내는 그 요청의 로그인 방식으로');
  assert.equal(ePw.code, 'SSH_KEY_REQUIRED');
});

test('도우미 기능 목록(features)을 읽고, 키 확인(sshKeyInfo)을 주고받음', async () => {
  const port = await openFake(['kbdOptIn', 'key']);
  assert.deepEqual(helperSession().info.features, ['kbdOptIn', 'key']);
  assert.equal(LATEST_HOST_VERSION, '2.1.0');
  const p = sshKeyInfo('C:\\Users\\hong\\.ssh\\id_ed25519');
  await tick();
  const q = port.posted.filter((m) => m.type === 'sshKeyInfo').pop();
  assert.deepEqual(q.ssh, { auth: 'key', keyPath: 'C:\\Users\\hong\\.ssh\\id_ed25519' });
  port.reply({ type: 'sshKeyChecked', id: q.id, encrypted: true, fingerprintB64: b64('256 SHA256:abc hong@pc (ED25519)\r\n'), publicKeyB64: '', errB64: '' });
  assert.deepEqual(await p, { ok: true, encrypted: true, fingerprint: '256 SHA256:abc hong@pc (ED25519)', publicKey: '', error: '' });
  // 도우미가 경로를 거부하면 ok:false + 한국어 안내
  const p2 = sshKeyInfo('\\\\srv\\share\\id');
  await tick();
  const q2 = port.posted.filter((m) => m.type === 'sshKeyInfo').pop();
  port.reply({ type: 'error', id: q2.id, messageB64: b64('network paths are not allowed for the key file') });
  const r2 = await p2;
  assert.equal(r2.ok, false);
  assert.equal(r2.code, 'SSH_KEY_FILE');
});

/* ---------------- ③ 서버 질문 중계 ---------------- */
test('cleanPromptText: 제어 문자·터미널 색 코드를 빼고 300자까지, 꺾쇠는 글자 그대로', () => {
  assert.equal(cleanPromptText('\u001b[31mVerification code:\u001b[0m \u0007'), 'Verification code:');
  assert.equal(cleanPromptText('a\u0000b\tc\r\nd'), 'ab c\nd');
  assert.equal(cleanPromptText('x'.repeat(400)).length, 300);
  assert.equal(cleanPromptText('<b>OTP</b> 입력: '), '<b>OTP</b> 입력:');
  assert.equal(cleanPromptText(null), '');
});

const ssh1 = { host: '10.0.0.1', port: 22, user: 'u', password: 'pw', kbdInteractive: true };

test('서버 질문: 도우미가 sshPrompt 를 보내면 정리한 글로 묻고, 답을 sshAnswer 로 돌려줌 (터미널에 답한 수)', async () => {
  const port = await openFake();
  const asked = [];
  const p = sendVia(ssh1, { onPrompt: async (q) => { asked.push(q); return '123456'; } });
  await tick();
  const run = port.posted.filter((m) => m.type === 'run').pop();
  port.reply({ type: 'sshPrompt', id: run.id, n: 1, promptB64: b64('(u@10.0.0.1) Verification code: \u0007') });
  await tick();
  await tick();
  assert.deepEqual(asked, [{ text: '(u@10.0.0.1) Verification code:', n: 1 }]);
  assert.deepEqual(port.posted.filter((m) => m.type === 'sshAnswer'), [{ type: 'sshAnswer', id: run.id, n: 1, answerB64: b64('123456') }]);
  okResult(run.id).forEach((m) => port.reply(m));
  const res = await p;
  assert.equal(res.ok, true);
  assert.equal(res.terminal.ssh.prompts, 1);
});

test('서버 질문: 창을 취소하면(null) cancel 로 알림 · 요청을 멈추면 늦게 온 답은 보내지 않음', async () => {
  const port = await openFake();
  const p = sendVia(ssh1, { onPrompt: async () => null }).catch((e) => e);
  await tick();
  const run = port.posted.filter((m) => m.type === 'run').pop();
  port.reply({ type: 'sshPrompt', id: run.id, n: 3, promptB64: b64('OTP: ') });
  await tick();
  await tick();
  assert.deepEqual(port.posted.filter((m) => m.type === 'sshAnswer').pop(), { type: 'sshAnswer', id: run.id, n: 3, cancel: true });
  port.reply({ type: 'sshError', id: run.id, exitCode: 255, messageB64: b64('u@h: Permission denied (keyboard-interactive).\nssoda: prompt cancelled\n'), pathB64: '' });
  assert.equal((await p).code, 'SSH_PROMPT_CANCELLED');

  // 질문 창이 떠 있는 동안 요청을 멈춤 → cancel 은 run 에, 늦게 닫힌 창의 답은 보내지 않음
  let release;
  const ctrl = new AbortController();
  const p2 = sendVia(ssh1, { signal: ctrl.signal, onPrompt: () => new Promise((r) => (release = r)) }).catch((e) => e);
  await tick();
  const run2 = port.posted.filter((m) => m.type === 'run').pop();
  port.reply({ type: 'sshPrompt', id: run2.id, n: 1, promptB64: b64('OTP: ') });
  await tick();
  ctrl.abort();
  assert.equal((await p2).code, 'ABORTED');
  release('999999');
  await tick();
  await tick();
  assert.ok(port.posted.some((m) => m.type === 'cancel' && m.id === run2.id));
  assert.ok(!port.posted.some((m) => m.type === 'sshAnswer' && m.id === run2.id), '멈춘 요청에는 답을 보내지 않음');
});

test('서버 질문: 연결 테스트(sshTest)도 질문을 받아 답하고 성공', async () => {
  const port = await openFake();
  const p = testSsh(ssh1, { keepMs: 0, onPrompt: async () => '424242' });
  await tick();
  const q = port.posted.filter((m) => m.type === 'sshTest').pop();
  assert.equal(q.ssh.kbdInteractive, true);
  port.reply({ type: 'sshPrompt', id: q.id, n: 1, promptB64: b64('Verification code: ') });
  await tick();
  await tick();
  assert.deepEqual(port.posted.filter((m) => m.type === 'sshAnswer' && m.id === q.id), [{ type: 'sshAnswer', id: q.id, n: 1, answerB64: b64('424242') }]);
  port.reply({ type: 'sshOk', id: q.id, connectMs: 800, logB64: '', fingerprintB64: '', pathB64: '' });
  assert.equal((await p).ok, true);
});
