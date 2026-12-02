// ssoda SSH 확장 시험 (도우미 2.1) — 실제 ssh + 시험용 SSH 서버(paramiko) + 실제 도우미(켜 둔 도우미)
// 실행: 저장소 최상위에서 node tests/ssoda-helper/ssh-ext.mjs   (paramiko 가 있는 Python: SSH_TEST_PYTHON)
// ① 서버 질문(키보드 인증)은 켠 환경에서만: 꺼 두면 서버에 키보드 인증 시도 자체가 없음
// ② 키 파일 로그인: 암호 없는 키·암호 걸린 키·틀린 암호, 키 확인(sshKeyInfo), 키만 받는 서버에 비밀번호로
// ③ 서버 질문 중계(Windows ps1 만): 비밀번호 다음 OTP 를 확장에 묻고(sshPrompt) 답(sshAnswer)으로 로그인, 취소, 키 + OTP
// ④ 중계 서버(Windows ps1 만): 지문은 중계 서버 → 대상 서버(중계를 거쳐 가져옴) 차례, 두 서버의 비밀번호·키 암호를 도우미가
//    골라 답함, 중계 서버 OTP, 틀린 중계 비밀번호, 포워딩을 막은 중계 서버. py 도우미는 중계 서버 요청을 거부
// 이 PC(2026-11-30 기준 개발 PC)는 회사 백신이 도우미의 SSH 동작에 반응해 돌리지 않았다. 다른 PC·가상 머신에서 돌린다.
// 준비가 안 되면(paramiko·ssh 없음) 종료 코드 2.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SSODA_DIR, startHost, b64text, reporter, hostScript } from './host.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER_PY = process.env.SSH_TEST_PYTHON || process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const WIN_OPENSSH = 'C:\\Windows\\System32\\OpenSSH';
const sshTool = (name) => (process.platform === 'win32' && fs.existsSync(path.join(WIN_OPENSSH, name + '.exe')) ? path.join(WIN_OPENSSH, name + '.exe') : name);

function notReady(msg) {
  console.log(`준비 안 됨: ${msg}`);
  process.exit(2);
}
if (spawnSync(SERVER_PY, ['-c', 'import paramiko'], { encoding: 'utf8' }).status !== 0) notReady(`${SERVER_PY} 에 paramiko 가 없습니다 (tests/ssoda-helper/README.md 참고)`);
for (const tool of ['ssh', 'ssh-keygen']) {
  if (spawnSync(sshTool(tool), ['-V'], { encoding: 'utf8' }).error) notReady(`${tool} 을(를) 찾을 수 없습니다 (OpenSSH 클라이언트 필요)`);
}

const { check, finish } = reporter('SSH 확장 시험');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ssoda-sshext-'));
const USER = 'tester';
const PASSWORD = 'p@ss w0rd';
const OTP = '246810';
const PASSPHRASE = 'pp 1234';
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 호스트 키, 클라이언트 키(암호 없음 / 암호 걸림), 받을 공개 키 목록
spawnSync(sshTool('ssh-keygen'), ['-q', '-t', 'ed25519', '-N', '', '-f', path.join(tmp, 'hostkey')]);
const KEY_PLAIN = path.join(tmp, 'id_plain');
const KEY_ENC = path.join(tmp, 'id_enc');
spawnSync(sshTool('ssh-keygen'), ['-q', '-t', 'ed25519', '-N', '', '-f', KEY_PLAIN]);
spawnSync(sshTool('ssh-keygen'), ['-q', '-t', 'ed25519', '-N', PASSPHRASE, '-f', KEY_ENC]);
const AUTH_FILE = path.join(tmp, 'authorized_keys');
fs.writeFileSync(AUTH_FILE, fs.readFileSync(KEY_PLAIN + '.pub', 'utf8') + fs.readFileSync(KEY_ENC + '.pub', 'utf8'));

// 시험용 SSH 서버 (모드마다 하나씩). 중계 서버는 다른 사용자·비밀번호로 띄운다
const servers = [];
function startServer(extra, { user = USER, password = PASSWORD } = {}) {
  const log = [];
  const proc = spawn(SERVER_PY, ['-I', path.join(HERE, 'ssh_server.py'), '0', path.join(tmp, 'hostkey'), user, password, ...extra], { windowsHide: true });
  servers.push(proc);
  return new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => {
      for (const l of String(d).split(/\r?\n/).filter(Boolean)) {
        log.push(l);
        const m = l.match(/^READY (\d+)/);
        if (m) resolve({ proc, port: +m[1], log });
      }
    });
    proc.stderr.on('data', (d) => log.push('ERR ' + d));
    setTimeout(() => reject(new Error('시험용 SSH 서버가 뜨지 않았습니다: ' + log.join('\n'))), 20000);
  });
}

// 터널 너머의 대상 서버
const target = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('hello-through-ssh ' + req.url);
});
await new Promise((r) => target.listen(0, '127.0.0.1', r));
const TPORT = target.address().port;

// 켜 둔 도우미 하나 (요청 번호로 답을 기다림). onPrompt(m) 이 있으면 sshPrompt 에 답한다
function sessionHost(kind, script, env) {
  const msgs = [];
  const waiters = [];
  let exited = false;
  let onPrompt = null;
  const h = startHost(kind, {
    script,
    env,
    onMessage: (m) => {
      msgs.push(m);
      if (m.type === 'sshPrompt' && onPrompt) onPrompt(m);
      waiters.splice(0).forEach((f) => f());
    },
    onExit: () => {
      exited = true;
      waiters.splice(0).forEach((f) => f());
    },
  });
  const wait = (pred, ms = 60000) => new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    const look = () => {
      const m = msgs.find(pred);
      if (m || exited) {
        clearTimeout(timer);
        resolve(m || null);
      } else waiters.push(look);
    };
    look();
  });
  const bodyOf = (id) => Buffer.concat(msgs.filter((m) => m.id === id && m.type === 'body').map((m) => Buffer.from(m.data, 'base64'))).toString('utf8');
  return { ...h, msgs, wait, bodyOf, setPrompt: (f) => (onPrompt = f) };
}

let seq = 0;
async function trust(s, ssh) {
  const scanId = `scan${++seq}`;
  s.send({ type: 'sshScan', id: scanId, ssh });
  const scan = await s.wait((m) => m.id === scanId);
  const trustId = `trust${++seq}`;
  s.send({ type: 'sshTrust', id: trustId, ssh, keys: b64text(scan && scan.keysB64) });
  const t = await s.wait((m) => m.id === trustId);
  return !!(t && t.added > 0);
}
async function run(s, ssh, { keepMs = 0 } = {}) {
  const id = `run${++seq}`;
  s.send({
    type: 'run', id, ssh, timeoutMs: 30000, curlPath: '', files: [], keepMs,
    args: ['-sS', '-D', '__CS_HDR__', '-o', '__CS_BODY__', '-w', '\\n__CSW__%{http_code}\\n', '--url', `http://127.0.0.1:${TPORT}/via/${id}`],
  });
  const end = await s.wait((m) => m.id === id && ['end', 'error', 'sshError'].includes(m.type), 240000);
  const res = s.msgs.find((m) => m.id === id && m.type === 'result');
  return {
    id,
    ok: !!res && res.exitCode === 0 && s.bodyOf(id).trim() === `hello-through-ssh /via/${id}`,
    type: end ? end.type : 'timeout',
    log: end ? b64text(end.messageB64 || '') : '',
  };
}

// 사용자 폴더 이름에 공백이 있는 것처럼 (Windows 도우미의 known_hosts·임시 폴더 위치)
function winEnv(name) {
  const base = path.join(tmp, name, 'Hong Gildong');
  const env = { ...process.env, LOCALAPPDATA: path.join(base, 'AppData', 'Local'), TEMP: path.join(base, 'Temp'), TMP: path.join(base, 'Temp') };
  fs.mkdirSync(env.LOCALAPPDATA, { recursive: true });
  fs.mkdirSync(env.TEMP, { recursive: true });
  return env;
}

async function scenarios(label, kind, script, env, { relay, allowAuthFailure = false }) {
  const s = sessionHost(kind, script, env);
  s.send({ type: 'ping', session: true, curlPath: '', keepMs: 0 });
  const pong = await s.wait((m) => m.type === 'pong');
  try {
    check(`[${label}] pong: 버전 2.1.0, 기능 목록`, pong && pong.hostVersion === '2.1.0' && Array.isArray(pong.features) && pong.features.includes('kbdOptIn') && pong.features.includes('key') && (!relay || pong.features.includes('prompt')),
      JSON.stringify(pong && { v: pong.hostVersion, f: pong.features }));

    // ① 키보드 인증만 받는 서버
    const kbd = await startServer(['--mode', 'kbd']);
    const sshKbd = { host: '127.0.0.1', port: kbd.port, user: USER, password: PASSWORD };
    await trust(s, sshKbd);
    const before = kbd.log.length;
    const off = await run(s, { ...sshKbd, kbdInteractive: false });
    const tried = kbd.log.slice(before).filter((l) => /^KBD-INT/.test(l)).length;
    check(`[${label}] ① 서버 질문을 꺼 두면 키보드 인증을 시도하지 않음`, !off.ok && /Permission denied \(keyboard-interactive\)/.test(off.log) && tried === 0, `${off.type} · 키보드 인증 시도 ${tried}번 · ${off.log.split('\n').filter(Boolean).pop() || ''}`);
    const on = await run(s, { ...sshKbd, kbdInteractive: true });
    check(`[${label}] ① 켜면 키보드 인증(비밀번호 질문)으로 로그인${allowAuthFailure ? ' (이 PC 는 서버 키 확인까지)' : ''}`, on.ok || (allowAuthFailure && /Permission denied/.test(on.log)), `${on.type} ${on.log.split('\n').filter(Boolean).pop() || ''}`);

    // ② 키 파일
    const keySrv = await startServer(['--mode', 'key', '--authorized', AUTH_FILE]);
    const sshKey = { host: '127.0.0.1', port: keySrv.port, user: USER, auth: 'key' };
    await trust(s, sshKey);
    for (const [k, enc] of [[KEY_PLAIN, false], [KEY_ENC, true]]) {
      const id = `key${++seq}`;
      s.send({ type: 'sshKeyInfo', id, ssh: { auth: 'key', keyPath: k } });
      const r = await s.wait((m) => m.id === id);
      check(`[${label}] ② 키 확인: ${path.basename(k)} 는 암호 ${enc ? '있음' : '없음'}, 지문 SHA256`, r && r.type === 'sshKeyChecked' && r.encrypted === enc && /SHA256:/.test(b64text(r.fingerprintB64)), JSON.stringify(r && { t: r.type, enc: r.encrypted, err: b64text(r.errB64) }));
    }
    const k1 = await run(s, { ...sshKey, keyPath: KEY_PLAIN });
    check(`[${label}] ② 암호 없는 키로 로그인`, k1.ok || (allowAuthFailure && /Permission denied/.test(k1.log)), `${k1.type} ${k1.log.split('\n').filter(Boolean).pop() || ''}`);
    const k2 = await run(s, { ...sshKey, keyPath: KEY_ENC, keyPassphrase: PASSPHRASE });
    check(`[${label}] ② 암호 걸린 키 + 맞는 키 암호로 로그인`, k2.ok || (allowAuthFailure && /Permission denied/.test(k2.log)), `${k2.type} ${k2.log.split('\n').filter(Boolean).pop() || ''}`);
    const k3 = await run(s, { ...sshKey, keyPath: KEY_ENC, keyPassphrase: 'wrong' });
    check(`[${label}] ② 틀린 키 암호는 로그인 실패`, !k3.ok && /passphrase|Permission denied/i.test(k3.log), `${k3.type} ${k3.log.split('\n').filter(Boolean).slice(-2).join(' / ')}`);
    const k4 = await run(s, { host: '127.0.0.1', port: keySrv.port, user: USER, password: PASSWORD });
    check(`[${label}] ② 키만 받는 서버에 비밀번호로 → Permission denied (publickey)`, !k4.ok && /Permission denied \(publickey\)/.test(k4.log), k4.log.split('\n').filter(Boolean).pop() || '');
    const bad = await run(s, { ...sshKey, keyPath: '\\\\srv\\share\\id_rsa' });
    check(`[${label}] ② 네트워크 경로의 키 파일은 도우미가 거부`, bad.type === 'error' && /network paths are not allowed/.test(bad.log), `${bad.type} ${bad.log}`);

    if (relay) {
      // ③ 비밀번호 다음 OTP: 도우미가 비밀번호는 스스로 답하고, OTP 는 확장에 묻는다
      const otp = await startServer(['--mode', 'both', '--otp', OTP]);
      const sshOtp = { host: '127.0.0.1', port: otp.port, user: USER, password: PASSWORD, kbdInteractive: true };
      await trust(s, sshOtp);
      const asked = [];
      s.setPrompt((m) => {
        asked.push(b64text(m.promptB64));
        s.send({ type: 'sshAnswer', id: m.id, n: m.n, answerB64: b64(OTP) });
      });
      const o1 = await run(s, sshOtp);
      check(`[${label}] ③ 비밀번호는 도우미가 답하고 OTP 만 확장에 물어 로그인`, o1.ok && asked.length === 1 && /Verification code/.test(asked[0]) && otp.log.some((l) => /^AUTH ok \(kbd-otp\)/.test(l)),
        `${o1.type} · 물은 질문 ${JSON.stringify(asked)} · ${o1.log.split('\n').filter(Boolean).pop() || ''}`);
      // 취소: 새로 접속하는 연결 테스트에서
      s.setPrompt((m) => s.send({ type: 'sshAnswer', id: m.id, n: m.n, cancel: true }));
      const tid = `test${++seq}`;
      s.send({ type: 'sshTest', id: tid, ssh: sshOtp, keepMs: 0 });
      const t1 = await s.wait((m) => m.id === tid && ['sshOk', 'sshError', 'error'].includes(m.type), 120000);
      check(`[${label}] ③ 질문을 취소하면 접속을 멈추고 'ssoda: prompt cancelled'`, t1 && t1.type === 'sshError' && /ssoda: prompt cancelled/.test(b64text(t1.messageB64)), t1 ? `${t1.type} ${b64text(t1.messageB64).split('\n').filter(Boolean).pop()}` : '응답 없음');
      // 키 + OTP
      const ko = await startServer(['--mode', 'key+otp', '--authorized', AUTH_FILE, '--otp', OTP]);
      const sshKo = { host: '127.0.0.1', port: ko.port, user: USER, auth: 'key', keyPath: KEY_ENC, keyPassphrase: PASSPHRASE, kbdInteractive: true };
      await trust(s, sshKo);
      asked.length = 0;
      s.setPrompt((m) => {
        asked.push(b64text(m.promptB64));
        s.send({ type: 'sshAnswer', id: m.id, n: m.n, answerB64: b64(OTP) });
      });
      const o2 = await run(s, sshKo);
      check(`[${label}] ③ 키(암호 걸림) 다음 OTP: 키 암호는 도우미가, OTP 는 확장이 답해 로그인`, o2.ok && asked.length === 1 && /Verification code/.test(asked[0]), `${o2.type} · ${JSON.stringify(asked)} · ${o2.log.split('\n').filter(Boolean).pop() || ''}`);
    }
  } finally {
    s.close();
  }
}

// ④ 중계 서버(점프 호스트). 중계 서버와 대상 서버 모두 127.0.0.1 의 다른 포트 (known_hosts 에서는 [127.0.0.1]:포트 로 나뉨)
const JUSER = 'jumper';
const JPASSWORD = 'j@mp 9';
const lastLine = (s) => String(s || '').split('\n').filter(Boolean).pop() || '';
async function jumpScenarios(label, kind, script, env) {
  const s = sessionHost(kind, script, env);
  s.send({ type: 'ping', session: true, curlPath: '', keepMs: 0 });
  const pong = await s.wait((m) => m.type === 'pong');
  try {
    check(`[${label}] ④ pong 기능 목록에 jump`, !!(pong && pong.features && pong.features.includes('jump')), JSON.stringify(pong && pong.features));
    const jsrv = await startServer(['--mode', 'password'], { user: JUSER, password: JPASSWORD });
    const tsrv = await startServer(['--mode', 'password']);
    const jump = { enabled: true, host: '127.0.0.1', port: jsrv.port, user: JUSER, password: JPASSWORD };
    const ssh = { host: '127.0.0.1', port: tsrv.port, user: USER, password: PASSWORD, jump };

    // 처음: 중계 서버 지문을 모름 → (이 PC 에서 바로) 가져와 저장 → 대상 서버 지문을 모름 → 중계를 거쳐 가져와 저장 → 성공
    const r1 = await run(s, ssh);
    check(`[${label}] ④ 처음엔 중계 서버 지문 모름 ([127.0.0.1]:${jsrv.port})`, !r1.ok && new RegExp(`host key is known for \\[127\\.0\\.0\\.1\\]:${jsrv.port} and`).test(r1.log), lastLine(r1.log));
    const jtrusted = await trust(s, { host: '127.0.0.1', port: jsrv.port, user: JUSER });
    const r2 = await run(s, ssh);
    check(`[${label}] ④ 중계 서버를 믿으면 다음은 대상 서버 지문 모름 ([127.0.0.1]:${tsrv.port})`, jtrusted && !r2.ok && new RegExp(`host key is known for \\[127\\.0\\.0\\.1\\]:${tsrv.port} and`).test(r2.log), lastLine(r2.log));
    const scanId = `scan${++seq}`;
    const tBefore = tsrv.log.length;
    s.send({ type: 'sshScan', id: scanId, ssh });
    const scan = await s.wait((m) => m.id === scanId, 120000);
    const keys = b64text(scan && scan.keysB64);
    const scanAuth = tsrv.log.slice(tBefore).filter((l) => /^AUTH/.test(l));
    check(`[${label}] ④ 대상 서버 지문은 중계를 거쳐 가져오고, 대상 서버에는 로그인하지 않음`,
      !!scan && scan.type === 'sshScanned' && new RegExp(`^\\[127\\.0\\.0\\.1\\]:${tsrv.port} ssh-ed25519 `).test(keys) && /SHA256:/.test(b64text(scan.fingerprintsB64)) && scanAuth.length === 0 && jsrv.log.some((l) => l.startsWith('FORWARD')),
      `${scan && scan.type} · ${keys.slice(0, 40)} · 대상 로그인 시도 ${scanAuth.length} · ${b64text(scan && scan.errB64).split('\n').filter(Boolean).pop() || ''}`);
    const trustId = `trust${++seq}`;
    s.send({ type: 'sshTrust', id: trustId, ssh, keys });
    const tr = await s.wait((m) => m.id === trustId);
    const r3 = await run(s, ssh);
    check(`[${label}] ④ 두 서버 지문을 믿은 뒤 중계 서버를 거쳐 요청 성공 (두 비밀번호를 도우미가 골라 답함)`, !!(tr && tr.added > 0) && r3.ok && jsrv.log.some((l) => l === `AUTH ok password ${JUSER}`) && tsrv.log.some((l) => l === `AUTH ok password ${USER}`),
      `${r3.type} ${lastLine(r3.log)}`);

    // 연결 테스트: 중계 서버 지문도 돌려줌
    const tid = `test${++seq}`;
    s.send({ type: 'sshTest', id: tid, ssh, keepMs: 0 });
    const t1 = await s.wait((m) => m.id === tid && ['sshOk', 'sshError', 'error'].includes(m.type), 120000);
    check(`[${label}] ④ 연결 테스트: 성공, 대상·중계 서버 지문`, !!t1 && t1.type === 'sshOk' && /SHA256:/.test(b64text(t1.fingerprintB64)) && /SHA256:/.test(b64text(t1.jumpFingerprintB64)),
      t1 ? `${t1.type} ${lastLine(b64text(t1.messageB64))}` : '응답 없음');

    // 틀린 중계 서버 비밀번호: 중계 서버 쪽 로그인 실패로 보임 (대상 서버 비밀번호는 맞음)
    const r4 = await run(s, { ...ssh, jump: { ...jump, password: 'wrong' } });
    check(`[${label}] ④ 틀린 중계 서버 비밀번호 → "${JUSER}@127.0.0.1: Permission denied"`, !r4.ok && new RegExp(`${JUSER}@127\\.0\\.0\\.1: Permission denied`).test(r4.log), lastLine(r4.log));

    // 중계 서버는 암호 걸린 키, 대상 서버는 비밀번호
    const jkey = await startServer(['--mode', 'key', '--authorized', AUTH_FILE], { user: JUSER, password: JPASSWORD });
    const jumpKey = { enabled: true, host: '127.0.0.1', port: jkey.port, user: JUSER, auth: 'key', keyPath: KEY_ENC, keyPassphrase: PASSPHRASE };
    await trust(s, { host: '127.0.0.1', port: jkey.port, user: JUSER });
    const r5 = await run(s, { ...ssh, jump: jumpKey });
    check(`[${label}] ④ 중계 서버 키(암호 걸림) + 대상 서버 비밀번호`, r5.ok && jkey.log.some((l) => l === `AUTH ok publickey ${JUSER}`), `${r5.type} ${lastLine(r5.log)}`);

    // 중계 서버가 비밀번호 다음 OTP 를 물음: 서버 질문을 켠 환경에서 OTP 만 확장에 물음
    const jotp = await startServer(['--mode', 'both', '--otp', OTP], { user: JUSER, password: JPASSWORD });
    await trust(s, { host: '127.0.0.1', port: jotp.port, user: JUSER });
    const asked = [];
    s.setPrompt((m) => {
      asked.push(b64text(m.promptB64));
      s.send({ type: 'sshAnswer', id: m.id, n: m.n, answerB64: b64(OTP) });
    });
    const r6 = await run(s, { ...ssh, kbdInteractive: true, jump: { ...jump, port: jotp.port } });
    check(`[${label}] ④ 중계 서버 OTP: 비밀번호는 도우미가, OTP 만 확장에 물어 성공`, r6.ok && asked.length === 1 && /Verification code/.test(asked[0]) && jotp.log.some((l) => /^AUTH ok \(kbd-otp\)/.test(l)),
      `${r6.type} · ${JSON.stringify(asked)} · ${lastLine(r6.log)}`);
    s.setPrompt(null);

    // 서버 질문을 끈 환경은 중계 서버가 OTP 를 물어도 답하지 않음 (키보드 인증을 쓰지 않으므로 질문 자체가 없음)
    const r7 = await run(s, { ...ssh, jump: { ...jump, port: jotp.port } });
    check(`[${label}] ④ 서버 질문을 끈 환경: 중계 서버의 키보드 인증을 쓰지 않고 실패`, !r7.ok && /Permission denied/.test(r7.log), lastLine(r7.log));

    // 포워딩을 막은 중계 서버 (AllowTcpForwarding no)
    const jno = await startServer(['--mode', 'password', '--forward', 'no'], { user: JUSER, password: JPASSWORD });
    await trust(s, { host: '127.0.0.1', port: jno.port, user: JUSER });
    const r8 = await run(s, { ...ssh, jump: { ...jump, port: jno.port } });
    check(`[${label}] ④ 포워딩을 막은 중계 서버 → "open failed: administratively prohibited"`, !r8.ok && /open failed: administratively prohibited/i.test(r8.log), lastLine(r8.log));

    // 도우미가 거부하는 중계 서버 설정
    const r9 = await run(s, { ...ssh, jump: { ...jump, port: tsrv.port } });
    check(`[${label}] ④ 대상 서버와 같은 중계 서버는 거부`, r9.type === 'error' && /^jump server: /.test(r9.log), `${r9.type} ${r9.log}`);
    const r10 = await run(s, { ...ssh, jump: { ...jumpKey, keyPath: '\\\\srv\\share\\id_rsa' } });
    check(`[${label}] ④ 중계 서버 키 파일의 네트워크 경로는 거부`, r10.type === 'error' && /^jump server: network paths are not allowed/.test(r10.log), `${r10.type} ${r10.log}`);
  } finally {
    s.close();
  }
}

// py 도우미는 중계 서버가 없다: 바로 접속하지 않고 거부
async function jumpRefused(label, kind, script, env) {
  const s = sessionHost(kind, script, env);
  s.send({ type: 'ping', session: true, curlPath: '', keepMs: 0 });
  const pong = await s.wait((m) => m.type === 'pong');
  try {
    check(`[${label}] ④ 기능 목록에 jump 없음`, !!pong && !(pong.features || []).includes('jump'), JSON.stringify(pong && pong.features));
    const r = await run(s, { host: '127.0.0.1', port: 22, user: USER, password: PASSWORD, jump: { enabled: true, host: '127.0.0.2', port: 22, user: JUSER, password: JPASSWORD } });
    check(`[${label}] ④ 중계 서버 요청은 "jump server: …" 로 거부`, r.type === 'error' && /^jump server: /.test(r.log), `${r.type} ${r.log}`);
  } finally {
    s.close();
  }
}

console.log(`시험할 ssoda: ${SSODA_DIR}`);
console.log(`ssh: ${(spawnSync(sshTool('ssh'), ['-V'], { encoding: 'utf8' }).stderr || '').trim()}, 시험용 서버 Python: ${SERVER_PY}\n`);
try {
  if (process.platform === 'win32') {
    await scenarios('ps1', 'ps1', hostScript('ps1'), winEnv('ps1'), { relay: true });
    await jumpScenarios('ps1', 'ps1', hostScript('ps1'), winEnv('ps1-jump'));
  }
  // Windows 에서 py 도우미는 PATH 의 ssh 와 sh 스크립트(SSH_ASKPASS)를 쓰므로 로그인은 환경에 따라 다를 수 있다
  await scenarios('py', 'py', hostScript('py'), process.env, { relay: false, allowAuthFailure: process.platform === 'win32' });
  await jumpRefused('py', 'py', hostScript('py'), process.env);
} finally {
  for (const p of servers) p.kill();
  target.close();
  await sleep(300);
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(finish());
