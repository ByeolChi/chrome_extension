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
const { newSsh, normalizeSsh, sshKeyPathProblem, sshJumpProblem, jumpAsTarget } = await mod('model.js');
const { curlSettingsSummary } = await mod('backup-check.js');
const { describeSshError, runCurl, curlOptsOf, sshKeyInfo, testSsh, scanSshHost, cleanPromptText, helperSession, closeHelperSession, LATEST_HOST_VERSION } = await mod('curl-runner.js');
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
  const jump0 = { enabled: false, host: '', port: 22, user: '', auth: 'password', keyPath: '', legacy: false };
  assert.deepEqual(s.jump, jump0);
  assert.deepEqual(newSsh(), { enabled: false, host: '', port: 22, user: '', legacy: false, auth: 'password', keyPath: '', kbdInteractive: false, rememberPassword: true, jump: jump0 });
});

test('④ normalizeSsh: 중계 서버 칸 다듬기 (모르는 방식은 비밀번호, 포트 범위, 서버 질문 칸은 없음)', () => {
  const s = normalizeSsh({ host: 'h', user: 'u', jump: { enabled: 1, host: ' bastion.corp ', port: '70000', user: ' hong ', auth: 'agent', keyPath: ' C:\\k\\j ', legacy: 1, kbdInteractive: true } });
  assert.deepEqual(s.jump, { enabled: true, host: 'bastion.corp', port: 65535, user: 'hong', auth: 'password', keyPath: 'C:\\k\\j', legacy: true });
  assert.deepEqual(jumpAsTarget(s), { enabled: true, host: 'bastion.corp', port: 65535, user: 'hong', legacy: true, auth: 'password', keyPath: 'C:\\k\\j', kbdInteractive: false, rememberPassword: true, jump: newSsh().jump });
  // 서버 질문 받기·비밀번호 기억하지 않기는 환경 설정을 그대로 따른다
  const t = jumpAsTarget(normalizeSsh({ kbdInteractive: true, rememberPassword: false, jump: { enabled: true, host: 'b', user: 'j', auth: 'key', keyPath: 'C:\\k\\j' } }));
  assert.equal(t.kbdInteractive, true);
  assert.equal(t.rememberPassword, false);
  assert.equal(t.auth, 'key');
});

test('④ sshJumpProblem: 꺼져 있으면 통과, 켜면 주소·사용자 필수, 대상과 같으면 거부, 쓸 수 없는 글자, 키 파일 경로 검사', () => {
  const base = { host: '10.0.0.5', port: 22, user: 'deploy' };
  assert.equal(sshJumpProblem(normalizeSsh(base)), '');
  assert.equal(sshJumpProblem(normalizeSsh({ ...base, jump: { enabled: false, host: '', user: '' } })), '');
  assert.match(sshJumpProblem(normalizeSsh({ ...base, jump: { enabled: true, host: '', user: 'hong' } })), /중계 서버 주소/);
  assert.match(sshJumpProblem(normalizeSsh({ ...base, jump: { enabled: true, host: 'b', user: '' } })), /중계 서버 주소/);
  assert.match(sshJumpProblem(normalizeSsh({ ...base, jump: { enabled: true, host: '10.0.0.5', port: 22, user: 'deploy' } })), /대상 서버와 같/);
  assert.match(sshJumpProblem(normalizeSsh({ ...base, jump: { enabled: true, host: '10.0.0.5', port: 22, user: 'other' } })), /대상 서버와 같/);
  assert.equal(sshJumpProblem(normalizeSsh({ ...base, jump: { enabled: true, host: '10.0.0.5', port: 2222, user: 'deploy' } })), '', '같은 서버의 다른 포트는 됨');
  assert.match(sshJumpProblem(normalizeSsh({ ...base, jump: { enabled: true, host: 'b c', user: 'hong' } })), /주소에 쓸 수 없는/);
  assert.match(sshJumpProblem(normalizeSsh({ ...base, jump: { enabled: true, host: '-oProxyCommand=x', user: 'hong' } })), /주소에 쓸 수 없는/);
  for (const u of ['-l', 'a b', 'a%b', 'a"b', "a'b"]) {
    assert.match(sshJumpProblem(normalizeSsh({ ...base, jump: { enabled: true, host: 'b', user: u } })), /사용자 이름에 쓸 수 없는/, u);
  }
  assert.match(sshJumpProblem(normalizeSsh({ ...base, jump: { enabled: true, host: 'b', user: 'hong', auth: 'key', keyPath: '\\\\srv\\k' } })), /중계 서버 키 파일: .*네트워크/);
  assert.equal(sshJumpProblem(normalizeSsh({ ...base, jump: { enabled: true, host: 'bastion', user: 'hong' } })), '');
  assert.equal(sshJumpProblem(normalizeSsh({ ...base, jump: { enabled: true, host: '[fd00::1]', user: 'corp\\hong' } })), '');
});

test('④ 백업 복원 확인창: SSH 환경 줄에 중계 서버', () => {
  const { ssh } = curlSettingsSummary({ environments: [{ name: '운영', ssh: { enabled: true, host: '10.0.0.5', user: 'deploy', jump: { enabled: true, host: 'bastion', port: 2222, user: 'hong', auth: 'key', keyPath: 'C:\\k\\j' } } }] });
  assert.deepEqual(ssh[0].notes, ['중계 hong@bastion:2222 (키 파일 C:\\k\\j)']);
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

/* ---------------- ④ 중계 서버(점프 호스트) ---------------- */
const jumpOf = (extra = {}) => ({ enabled: true, host: 'bastion', port: 22, user: 'hong', auth: 'password', keyPath: '', legacy: false, password: 'jpw', ...extra });
const viaJump = (extra = {}) => ({ host: '10.0.0.5', port: 22, user: 'deploy', password: 'tpw', jump: jumpOf(extra) });
const jumpCtx = (extra = {}) => ({ auth: 'password', jump: jumpOf(extra) });

test('④ 보내는 ssh 블록: 중계 서버가 켜져 있을 때만 jump 를 넣고, 키 로그인이면 비밀번호 없이 키 암호만', async () => {
  const port = await openFake(['kbdOptIn', 'key', 'prompt', 'jump']);
  const pPw = sendVia(viaJump()).catch((e) => e);
  const pKey = sendVia(viaJump({ auth: 'key', keyPath: 'C:\\k\\j', keyPassphrase: 'jkp', legacy: true })).catch((e) => e);
  const pOff = sendVia({ host: '10.0.0.5', port: 22, user: 'deploy', password: 'tpw', jump: { ...jumpOf(), enabled: false } }).catch((e) => e);
  await tick();
  const [rPw, rKey, rOff] = port.posted.filter((m) => m.type === 'run');
  assert.deepEqual(rPw.ssh.jump, { enabled: true, host: 'bastion', port: 22, user: 'hong', password: 'jpw', legacy: false, auth: 'password', keyPath: '', keyPassphrase: '' });
  assert.deepEqual(rKey.ssh.jump, { enabled: true, host: 'bastion', port: 22, user: 'hong', password: '', legacy: true, auth: 'key', keyPath: 'C:\\k\\j', keyPassphrase: 'jkp' });
  assert.equal('jump' in rOff.ssh, false, '꺼진 중계 서버는 보내지 않음');
  assert.equal(rPw.ssh.password, 'tpw');
  for (const r of [rPw, rKey, rOff]) port.reply({ type: 'sshError', id: r.id, exitCode: 255, messageB64: b64('hong@bastion: Permission denied (password).\r\nkex_exchange_identification: Connection closed by remote host\r\nConnection closed by UNKNOWN port 65535\r\n'), pathB64: '' });
  const [ePw] = await Promise.all([pPw, pKey, pOff]);
  assert.equal(ePw.code, 'SSH_AUTH');
  assert.equal(ePw.hop, 'jump', '오류에 어느 서버의 일인지');
  assert.match(ePw.message, /^중계 서버/);
  assert.equal(ePw.terminal.ssh.via, 'hong@bastion:22', '터미널 표시에 중계 서버');
});

test('④ describeSshError: 지문 모름·바뀜은 글에 나온 서버 이름으로 중계 서버/대상 서버를 가림', () => {
  const unknownJump = 'No ED25519 host key is known for bastion and you have requested strict checking.\r\nHost key verification failed.\r\nkex_exchange_identification: Connection closed by remote host\r\nConnection closed by UNKNOWN port 65535\r\n';
  const a = describeSshError(unknownJump, jumpCtx());
  assert.equal(a.code, 'SSH_HOSTKEY_UNKNOWN');
  assert.equal(a.hop, 'jump');
  assert.match(a.message, /중계 서버/);
  const b = describeSshError('No ED25519 host key is known for 10.0.0.5 and you have requested strict checking.\r\nHost key verification failed.\r\n', jumpCtx());
  assert.equal(b.code, 'SSH_HOSTKEY_UNKNOWN');
  assert.equal(b.hop, 'target');
  assert.doesNotMatch(b.message, /중계 서버/);
  // 22 가 아닌 포트는 [이름]:포트 로 나온다
  assert.equal(describeSshError('No ECDSA host key is known for [bastion]:2222 and you have requested strict checking.', jumpCtx({ port: 2222 })).hop, 'jump');
  const changed = '@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\r\n@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\r\n@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\r\nHost key for bastion has changed and you have requested strict checking.\r\nHost key verification failed.\r\n';
  const c = describeSshError(changed, jumpCtx());
  assert.equal(c.code, 'SSH_HOSTKEY');
  assert.equal(c.hop, 'jump');
  // 중계 서버가 없으면 예전과 같고 hop 도 없음
  assert.equal('hop' in describeSshError(unknownJump), false);
});

test('④ describeSshError: 로그인 실패·키·서버 질문은 그 서버의 로그인 방식으로 판단', () => {
  // 중계 서버가 키만 받는데 중계 서버를 비밀번호로 설정
  const k = describeSshError('hong@bastion: Permission denied (publickey).\r\n', jumpCtx());
  assert.equal(k.code, 'SSH_KEY_REQUIRED');
  assert.equal(k.hop, 'jump');
  assert.match(k.hint, /중계 서버/);
  // 대상 서버는 비밀번호인데 중계 서버는 키 파일: 중계 서버가 키를 거절
  assert.equal(describeSshError('hong@bastion: Permission denied (publickey).', { auth: 'password', jump: jumpOf({ auth: 'key', keyPath: 'C:\\k\\j' }) }).code, 'SSH_KEY_REJECTED');
  // 대상 서버 쪽 로그인 실패는 대상 서버 이야기
  const t = describeSshError('deploy@10.0.0.5: Permission denied (password).', jumpCtx());
  assert.equal(t.code, 'SSH_AUTH');
  assert.equal(t.hop, 'target');
  // 중계 서버 키 파일의 암호 틀림 (중계 설정 파일은 / 로 쓴다)
  const p = describeSshError('Load key "C:/k/j": incorrect passphrase supplied to decrypt private key\r\nhong@bastion: Permission denied (publickey).', { auth: 'password', jump: jumpOf({ auth: 'key', keyPath: 'C:\\k\\j' }) });
  assert.equal(p.code, 'SSH_KEY_PASSPHRASE');
  assert.equal(p.hop, 'jump');
  // 중계 서버가 서버 질문으로만 로그인을 받음
  assert.equal(describeSshError('hong@bastion: Permission denied (keyboard-interactive).', jumpCtx()).code, 'SSH_KBDINT_REQUIRED');
});

test('④ describeSshError: 중계 서버가 다음 서버로 연결을 넘겨 주지 못함 — 막힘·대상 서버 거부·주소 모름·실행 실패', () => {
  const denied = describeSshError('channel 0: open failed: administratively prohibited: open failed\r\nstdio forwarding failed\r\nkex_exchange_identification: Connection closed by remote host\r\n', jumpCtx());
  assert.equal(denied.code, 'SSH_JUMP_FORWARD');
  assert.equal(denied.hop, 'jump');
  assert.match(denied.hint, /AllowTcpForwarding|게이트웨이/);
  const refused = describeSshError('channel 0: open failed: connect failed: Connection refused\r\nstdio forwarding failed\r\n', jumpCtx());
  assert.equal(refused.code, 'SSH_JUMP_CONNECT');
  assert.match(refused.message, /10\.0\.0\.5|대상 서버/);
  assert.match(refused.message, /Connection refused/);
  const dns = describeSshError('channel 0: open failed: connect failed: Name or service not known\r\nstdio forwarding failed\r\n', jumpCtx());
  assert.equal(dns.code, 'SSH_JUMP_CONNECT');
  const start = describeSshError('CreateProcessW failed error:2\r\nposix_spawnp: No such file or directory\r\n', jumpCtx());
  assert.equal(start.code, 'SSH_JUMP_START');
  // 중계 서버 자체에 닿지 못함
  const dnsJump = describeSshError('ssh: Could not resolve hostname bastion: No such host is known.\r\nkex_exchange_identification: Connection closed by remote host\r\n', jumpCtx());
  assert.equal(dnsJump.code, 'SSH_DNS');
  assert.equal(dnsJump.hop, 'jump');
  assert.equal(describeSshError('ssh: connect to host bastion port 22: Connection timed out\r\n', jumpCtx()).hop, 'jump');
  // 오래된 중계 서버: 중계 연결은 실제 주소, 대상 연결은 UNKNOWN port 65535 로 나온다
  const legacyJump = describeSshError('Unable to negotiate with 10.9.9.9 port 22: no matching host key type found. Their offer: ssh-rsa\r\n', jumpCtx());
  assert.equal(legacyJump.code, 'SSH_LEGACY');
  assert.equal(legacyJump.hop, 'jump');
  assert.match(legacyJump.hint, /중계 서버/);
  assert.equal(describeSshError('Unable to negotiate with UNKNOWN port 65535: no matching host key type found. Their offer: ssh-rsa\r\n', jumpCtx()).hop, 'target');
});

test('④ 도우미가 중계 서버 설정을 거부한 글(jump server: …)은 중계 서버 이야기로', async () => {
  const port = await openFake(['kbdOptIn', 'key', 'prompt', 'jump']);
  const p = sendVia(viaJump({ auth: 'key', keyPath: 'C:\\k\\j' })).catch((e) => e);
  await tick();
  const run = port.posted.filter((m) => m.type === 'run').pop();
  port.reply({ type: 'error', id: run.id, messageB64: b64('jump server: key file not found: C:\\k\\j') });
  const e = await p;
  assert.equal(e.code, 'SSH_KEY_FILE');
  assert.equal(e.hop, 'jump');
  assert.match(e.message, /^중계 서버/);
});

test('④ 지문 가져오기: 중계 서버 뒤의 서버는 jump 를 함께 보내고, 그 사이 서버 질문에 답함 · 중계 서버 자신은 jump 없이', async () => {
  const port = await openFake(['kbdOptIn', 'key', 'prompt', 'jump']);
  const asked = [];
  const p = scanSshHost({ ...viaJump(), kbdInteractive: true }, { onPrompt: async (q) => { asked.push(q.text); return '777777'; } });
  await tick();
  const q = port.posted.filter((m) => m.type === 'sshScan').pop();
  assert.equal(q.ssh.jump.host, 'bastion');
  assert.equal(q.ssh.jump.password, 'jpw');
  port.reply({ type: 'sshPrompt', id: q.id, n: 1, promptB64: b64('(hong@bastion) OTP: ') });
  await tick();
  await tick();
  assert.deepEqual(asked, ['(hong@bastion) OTP:']);
  assert.deepEqual(port.posted.filter((m) => m.type === 'sshAnswer' && m.id === q.id), [{ type: 'sshAnswer', id: q.id, n: 1, answerB64: b64('777777') }]);
  port.reply({ type: 'sshScanned', id: q.id, keysB64: b64('10.0.0.5 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIE2e'), fingerprintsB64: b64('256 SHA256:tgt 10.0.0.5 (ED25519)\n'), errB64: '' });
  const r = await p;
  assert.deepEqual(r.fingerprints, ['256 SHA256:tgt 10.0.0.5 (ED25519)']);
  const p2 = scanSshHost({ host: 'bastion', port: 22, user: 'hong', password: '' });
  await tick();
  const q2 = port.posted.filter((m) => m.type === 'sshScan').pop();
  assert.equal('jump' in q2.ssh, false);
  port.reply({ type: 'sshScanned', id: q2.id, keysB64: '', fingerprintsB64: '', errB64: '' });
  await p2;
});

test('④ 연결 테스트: 중계 서버 지문도 받아 보여 줄 수 있게', async () => {
  const port = await openFake(['kbdOptIn', 'key', 'prompt', 'jump']);
  const p = testSsh(viaJump(), { keepMs: 0 });
  await tick();
  const q = port.posted.filter((m) => m.type === 'sshTest').pop();
  assert.equal(q.ssh.jump.user, 'hong');
  port.reply({ type: 'sshOk', id: q.id, connectMs: 900, logB64: '', fingerprintB64: b64('256 SHA256:tgt 10.0.0.5 (ED25519)'), jumpFingerprintB64: b64('256 SHA256:jmp bastion (ED25519)'), pathB64: '' });
  const r = await p;
  assert.equal(r.ok, true);
  assert.equal(r.jumpFingerprint, '256 SHA256:jmp bastion (ED25519)');
  // 실패도 어느 서버의 일인지
  const p2 = testSsh(viaJump(), { keepMs: 0 });
  await tick();
  const q2 = port.posted.filter((m) => m.type === 'sshTest').pop();
  port.reply({ type: 'sshError', id: q2.id, exitCode: 255, messageB64: b64('No ED25519 host key is known for bastion and you have requested strict checking.\r\n'), pathB64: '' });
  const r2 = await p2;
  assert.equal(r2.code, 'SSH_HOSTKEY_UNKNOWN');
  assert.equal(r2.hop, 'jump');
});
