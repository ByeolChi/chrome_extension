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

test('py 도우미: 버전 2.1.0, 알리는 기능은 kbdOptIn·key (서버 질문 중계·중계 서버는 아직 없음)', { skip: noPython }, () => {
  assert.deepEqual(py("[m['HOST_VERSION'], m['FEATURES']]"), ['2.1.0', ['kbdOptIn', 'key']]);
});

test('py 도우미: 중계 서버가 켜진 요청은 바로 접속하지 않고 거부 (꺼져 있으면 그대로)', { skip: noPython }, () => {
  const base = { host: '10.0.0.1', port: 22, user: 'u', password: 'p' };
  const r = py("[call('refuse_jump', c) for c in a['cs']]", { cs: [{ ...base, jump: { enabled: true, host: 'b', user: 'j' } }, { ...base, jump: { enabled: false } }, base] });
  assert.match(r[0].error || '', /^jump server: /);
  assert.deepEqual(r.slice(1), [{ ok: null }, { ok: null }]);
  // 지문 가져오기도 ssh-keyscan 을 띄우기 전에 거부
  const s = py("call('scan_host_keys', a['c'], a['w'])", { c: { ...base, jump: { enabled: true, host: 'b', user: 'j' } }, w: tmp });
  assert.match(s.error || '', /^jump server: /);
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

// ps1 함수 본문을 파서로만 꺼낸다 (실행하지 않음) → { 이름: 본문 }
function ps1Functions() {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '$t = $null; $e = $null; $ast = [System.Management.Automation.Language.Parser]::ParseFile($env:SSODA_PS1, [ref]$t, [ref]$e); ' +
    '$o = @{}; foreach ($f in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $true)) { $o[$f.Name] = $f.Body.Extent.Text }; ' +
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8; $o | ConvertTo-Json -Compress'],
  { encoding: 'utf8', env: { ...process.env, SSODA_PS1: PS1_HOST }, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('ps1 도우미 ④: 중계 서버 — 기능 목록 jump, 직접 쓴 ProxyCommand·중계용 설정 파일, 지문은 중계를 거쳐 받기만 (파서로만 읽음)', { skip: process.platform === 'win32' ? false : 'Windows 전용' }, () => {
  const fn = ps1Functions();
  const src = fs.readFileSync(PS1_HOST, 'utf8');
  assert.ok(src.includes('"features":["kbdOptIn","key","prompt","jump"]'), '기능 목록에 jump');
  for (const name of ['Test-SshJump', 'Get-SshJumpTarget', 'Write-SshJumpConf', 'Get-SshProxyCommand', 'Get-SshScanArgs', 'New-CsHop', 'Get-CsPromptHops', 'Send-CsScanned']) {
    assert.ok(fn[name], `${name} 함수가 있어야 함`);
  }
  // ProxyCommand: 따옴표로 시작(CreateProcessW 에 그대로), -F 경로도 따옴표, % 는 %%, %h %p 만 남김, 32비트 도우미의 Sysnative 는 System32 로
  const pc = fn['Get-SshProxyCommand'];
  assert.match(pc, /\$head = '"' \+ \$inner \+ '" -F "' \+ \$jumpConf \+ '" -l ' \+ \$jt\.User \+ ' -p ' \+ \$jt\.Port/);
  assert.ok(pc.includes(`$head.Replace('%', '%%') + ' -W "[%h]:%p" ' + $jt.Host.Replace('%', '%%')`), pc);
  assert.match(pc, /Sysnative/);
  // 중계 연결도 지문을 엄격히 확인하고 같은 known_hosts 를 쓴다
  const conf = fn['Write-SshJumpConf'];
  for (const s of ["'StrictHostKeyChecking yes'", 'UserKnownHostsFile', "'NumberOfPasswordPrompts 1'", 'Get-SshAuthOptions $j', '$script:utf8']) assert.ok(conf.includes(s), `중계 설정 파일에 ${s}`);
  // 중계 뒤 서버의 지문 가져오기: 받은 키는 임시 known_hosts 로만, 로그인 방법은 모두 끔
  const scan = fn['Get-SshScanArgs'];
  for (const s of ["'StrictHostKeyChecking=accept-new'", 'scan_known_hosts', "'BatchMode=yes'", "'PasswordAuthentication=no'", "'KbdInteractiveAuthentication=no'", "'PubkeyAuthentication=no'", "'HashKnownHosts=no'"]) {
    assert.ok(scan.includes(s), `지문 가져오기 인자에 ${s}`);
  }
  assert.ok(!scan.includes('$script:knownHosts'), '지문 가져오기는 믿는 known_hosts 에 쓰지 않음');
  // 중계 서버가 있으면 늘 중계 askpass (두 로그인에 각자의 비밀), 서버 질문은 켠 환경만 확장으로
  const nt = fn['New-CsTunnel'];
  assert.ok(nt.includes("$relay = [bool]$cfg.kbdInteractive -or ($null -ne $jt)"), '중계 서버면 relay');
  assert.ok(nt.includes('Ask = [bool]$cfg.kbdInteractive'), '서버 질문은 켠 환경만');
  assert.ok(fn['Update-CsPrompt'].includes('if ($t.Ask) { $job = Find-CsPromptJob $t'), '서버 질문을 끈 환경은 모르는 질문에 답하지 않고 멈춤');
  // 바깥 연결은 중계 서버 로그인(OTP)을 기다릴 수 있게 ConnectTimeout 을 늘림
  assert.ok(fn['Get-SshArgs'].includes("'ConnectTimeout=300'"));
  // 한 번에 하나씩(옛 방식)은 중계 서버를 받지 않음
  assert.ok(fn['Start-SshTunnel'].includes('jump server: needs the helper session'));
  assert.ok(fn['Get-SshHostKeys'].includes('jump server: needs the helper session'));
  // 호스트 키 초기화는 그 서버를 중계 서버로 쓰는 연결도 닫음
  assert.ok(fn['Close-CsHostTunnels'].includes('$t.JumpTarget.Key -eq $tg.Key'));
});
