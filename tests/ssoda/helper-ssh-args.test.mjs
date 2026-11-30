// Ssoda 도우미의 SSH 로그인 옵션·키 경로 검사 (ssh 를 띄우지 않는 부분만)
// - py 도우미: runpy 로 함수만 불러 확인한다 (main 은 실행되지 않음)
// - ps1 도우미: PowerShell 파서로 구문만 확인한다. 실행하지 않는다 — 회사 백신이 도우미의 SSH 동작에 반응해
//   도우미를 멈추고 파일을 지운 적이 있다(2026-11-30). 실제 SSH 시험은 tests/ssoda-helper/ssh.mjs (다른 환경에서)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST_DIR = fileURLToPath(new URL('../../ssoda/native-host/', import.meta.url));
const PY_HOST = path.join(HOST_DIR, 'ssoda-host.py');
const PS1_HOST = path.join(HOST_DIR, 'ssoda-host.ps1');
const PYTHON = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const hasPython = spawnSync(PYTHON, ['--version'], { encoding: 'utf8' }).status === 0;
const noPython = hasPython ? false : `${PYTHON} 없음`;

// py 도우미를 모듈로 불러 식 하나를 계산해 JSON 으로 받는다. a = 넘긴 값
function py(expr, a = {}) {
  const code = [
    'import json, runpy, sys',
    "m = runpy.run_path(sys.argv[1], run_name='ssoda_test')",
    'a = json.loads(sys.argv[2])',
    'def call(name, *args, **kw):',
    '    try:',
    "        return {'ok': m[name](*args, **kw)}",
    '    except Exception as e:',
    "        return {'error': str(e)}",
    `print(json.dumps(${expr}))`,
  ].join('\n');
  const r = spawnSync(PYTHON, ['-I', '-c', code, PY_HOST, JSON.stringify(a)], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr || 'python failed');
  return JSON.parse(r.stdout);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ssoda-keyargs-'));
const keyFile = path.join(tmp, 'id_test');
fs.writeFileSync(keyFile, '-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----\n');
const bigFile = path.join(tmp, 'big');
fs.writeFileSync(bigFile, 'x'.repeat(70000));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));

test('py 도우미: 로그인 옵션 — 기본(비밀번호)은 키보드 인증을 쓰지 않음, 켠 환경만 키보드 인증, 키 파일은 그 파일만', { skip: noPython }, () => {
  const o = py("[m['ssh_auth_opts']('password', False), m['ssh_auth_opts']('password', True), m['ssh_auth_opts']('key', False, a['k']), m['ssh_auth_opts']('key', True, a['k'])]", { k: keyFile });
  assert.deepEqual(o[0], ['-o', 'PubkeyAuthentication=no', '-o', 'KbdInteractiveAuthentication=no', '-o', 'PreferredAuthentications=password']);
  assert.deepEqual(o[1], ['-o', 'PubkeyAuthentication=no', '-o', 'KbdInteractiveAuthentication=yes', '-o', 'PreferredAuthentications=keyboard-interactive,password']);
  assert.deepEqual(o[2], ['-o', 'PubkeyAuthentication=yes', '-o', 'IdentitiesOnly=yes', '-o', 'IdentityAgent=none', '-o', `IdentityFile="${keyFile}"`,
    '-o', 'KbdInteractiveAuthentication=no', '-o', 'PreferredAuthentications=publickey']);
  assert.deepEqual(o[3].slice(-4), ['-o', 'KbdInteractiveAuthentication=yes', '-o', 'PreferredAuthentications=publickey,keyboard-interactive']);
});

test('py 도우미: 키 경로 — 네트워크 경로·상대 경로·" % 줄바꿈 거부, 없는 파일·폴더·64KB 넘는 파일 거부', { skip: noPython }, () => {
  const r = py("[m['key_path_problem'](p) for p in a['ps']]", { ps: ['', '\\\\srv\\share\\id', '//srv/share/id', 'id_rsa', '/a"b/id', '/a%b/id', '/a\nb', '/home/u/.ssh/id', '~/.ssh/id', 'C:\\Users\\u\\.ssh\\id'] });
  assert.deepEqual(r.map((x) => x !== ''), [true, true, true, true, true, true, true, false, false, false]);
  const ok = py("call('resolve_key_path', a['k'])", { k: keyFile });
  assert.equal(path.resolve(ok.ok), path.resolve(keyFile));
  for (const bad of [path.join(tmp, 'missing'), tmp, bigFile, '\\\\srv\\share\\id']) {
    const e = py("call('resolve_key_path', a['k'])", { k: bad });
    assert.ok(e.error, `${bad} 는 거부되어야 함`);
  }
});

test('py 도우미: 열어 둔 연결을 고르는 기준에 로그인 방식·키 경로·서버 질문·키 암호가 들어감', { skip: noPython }, () => {
  const base = { host: '10.0.0.1', port: 22, user: 'u', password: 'p' };
  const keys = py("[m['tunnel_key'](c) for c in a['cs']]", {
    cs: [base, { ...base }, { ...base, kbdInteractive: true }, { ...base, auth: 'key', keyPath: keyFile }, { ...base, auth: 'key', keyPath: keyFile, keyPassphrase: 'x' }],
  });
  assert.equal(keys[0], keys[1]);
  assert.equal(new Set(keys).size, 4, '서버 질문·키 경로·키 암호가 다르면 다른 연결');
  assert.ok(!keys.some((k) => k.includes('p') && k.endsWith('|p')), '비밀번호는 해시로만');
});

test('py 도우미: 버전 2.1.0, 알리는 기능은 kbdOptIn·key (서버 질문 중계는 아직 없음)', { skip: noPython }, () => {
  assert.deepEqual(py("[m['HOST_VERSION'], m['FEATURES']]"), ['2.1.0', ['kbdOptIn', 'key']]);
});

test('ps1 도우미: 구문 오류 없음(파서로만 읽음), 같은 로그인 규칙과 버전 2.1.0', { skip: process.platform === 'win32' ? false : 'Windows 전용' }, () => {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '$t = $null; $e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile($env:SSODA_PS1, [ref]$t, [ref]$e); ($e | ForEach-Object { $_.Message + " @" + $_.Extent.StartLineNumber }) -join "`n"; "ERRORS=" + @($e).Count'],
  { encoding: 'utf8', env: { ...process.env, SSODA_PS1: PS1_HOST }, windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /ERRORS=0/, r.stdout);
  const src = fs.readFileSync(PS1_HOST, 'utf8');
  assert.match(src, /\$HostVersion = '2\.1\.0'/);
  for (const s of ["'PreferredAuthentications=password'", "'PreferredAuthentications=keyboard-interactive,password'", "'PreferredAuthentications=publickey'",
    "'IdentitiesOnly=yes'", "'IdentityAgent=none'", 'KbdInteractiveAuthentication=', '"features":["kbdOptIn","key"']) {
    assert.ok(src.includes(s), `ps1 에 ${s} 가 있어야 함`);
  }
  assert.ok(!src.includes("'PreferredAuthentications=keyboard-interactive,password')"), '옛 고정 옵션(키보드 인증 먼저)이 남아 있으면 안 됨');
});
