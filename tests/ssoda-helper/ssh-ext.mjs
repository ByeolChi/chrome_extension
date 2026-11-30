// ssoda SSH 확장 시험 (도우미 2.1) — 실제 ssh + 시험용 SSH 서버(paramiko) + 실제 도우미(켜 둔 도우미)
// 실행: 저장소 최상위에서 node tests/ssoda-helper/ssh-ext.mjs   (paramiko 가 있는 Python: SSH_TEST_PYTHON)
// ① 서버 질문(키보드 인증)은 켠 환경에서만: 꺼 두면 서버에 키보드 인증 시도 자체가 없음
// ② 키 파일 로그인: 암호 없는 키·암호 걸린 키·틀린 암호, 키 확인(sshKeyInfo), 키만 받는 서버에 비밀번호로
// ③ 서버 질문 중계(Windows ps1 만): 비밀번호 다음 OTP 를 확장에 묻고(sshPrompt) 답(sshAnswer)으로 로그인, 취소, 키 + OTP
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

// 시험용 SSH 서버 (모드마다 하나씩)
const servers = [];
function startServer(extra) {
  const log = [];
  const proc = spawn(SERVER_PY, ['-I', path.join(HERE, 'ssh_server.py'), '0', path.join(tmp, 'hostkey'), USER, PASSWORD, ...extra], { windowsHide: true });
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

console.log(`시험할 ssoda: ${SSODA_DIR}`);
console.log(`ssh: ${(spawnSync(sshTool('ssh'), ['-V'], { encoding: 'utf8' }).stderr || '').trim()}, 시험용 서버 Python: ${SERVER_PY}\n`);
try {
  if (process.platform === 'win32') await scenarios('ps1', 'ps1', hostScript('ps1'), winEnv('ps1'), { relay: true });
  // Windows 에서 py 도우미는 PATH 의 ssh 와 sh 스크립트(SSH_ASKPASS)를 쓰므로 로그인은 환경에 따라 다를 수 있다
  await scenarios('py', 'py', hostScript('py'), process.env, { relay: false, allowAuthFailure: process.platform === 'win32' });
} finally {
  for (const p of servers) p.kill();
  target.close();
  await sleep(300);
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(finish());
