// 테스트 값 채우기: 확장 껍데기와 약속 검사 (설계서 5.4·5.5·14장)
//  - manifest: 권한 네 개뿐, host_permissions·content_scripts 없음, 최소 크롬 116, key 로 ID 고정, 단축키 셋
//  - 백그라운드가 core 파일을, 페이지 안 코드가 정해진 파일을 정해진 순서로 싣는지
//  - 14.2 약속: 네트워크 요청 코드·제출 코드·콘솔 로그가 없음 (코드 검색)
//  - 저장소 연결: 배포 zip 포함 목록, 브라우저 시험 등록, 저장소 README 표
// 실제 동작은 브라우저 시험(tests/e2e/test-value-filler)이 확인한다.
// 실행: 저장소 최상위에서 npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EXT = path.join(ROOT, 'test-value-filler');
const ID = 'oabfnbfgmkgeabbcccnkbpkkhfmgeecl';
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const manifest = JSON.parse(read('test-value-filler/manifest.json'));

const CORE_FILES = ['core/text.js', 'core/classify.js', 'core/data.js', 'core/generate.js', 'core/plan.js', 'core/settings.js'];
const PAGE_FILES = ['core/text.js', 'content/scan.js', 'content/fill.js', 'content/ui.js', 'content/page.js'];

function idFromKey(key) {
  const hex = crypto.createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32);
  return [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
}
const codeFiles = () => walk(EXT).filter((p) => /\.(js|html|css|json)$/.test(p));

test('5.5 manifest: MV3, 권한은 activeTab·contextMenus·scripting·storage 넷뿐, host_permissions·content_scripts 없음, 최소 크롬 116', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'contextMenus', 'scripting', 'storage']);
  for (const k of ['host_permissions', 'optional_host_permissions', 'optional_permissions', 'content_scripts', 'web_accessible_resources', 'externally_connectable']) assert.equal(manifest[k], undefined, k);
  assert.equal(manifest.minimum_chrome_version, '116');
  assert.deepEqual(manifest.background, { service_worker: 'background.js' });
  assert.equal(manifest.action.default_popup, 'popup/popup.html');
  assert.equal(manifest.options_page, 'options/options.html');
  for (const p of [...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)]) assert.ok(fs.existsSync(path.join(EXT, p)), p);
});

test('5.5 단축키 셋: 마지막 모드로 채우기 Alt+Shift+F, 이 칸만 틀린 값 Alt+Shift+X, 다음 칸 틀리게 Alt+Shift+N', () => {
  const keys = Object.fromEntries(Object.entries(manifest.commands).map(([k, v]) => [k, v.suggested_key.default]));
  assert.deepEqual(keys, { 'fill-last-mode': 'Alt+Shift+F', 'fill-focused-invalid': 'Alt+Shift+X', 'fill-next-invalid': 'Alt+Shift+N' });
});

test(`5.5 확장 ID 는 manifest 의 key 로 ${ID} 에 고정되고, README 에 같은 ID 가 적혀 있음`, () => {
  assert.ok(typeof manifest.key === 'string' && manifest.key.length > 300);
  assert.equal(idFromKey(manifest.key), ID);
  const readme = read('test-value-filler/README.md');
  const m = readme.match(/ID\s*는\s*`([a-p]{32})`\s*로 고정/);
  assert.ok(m, 'README 에 "ID 는 `…` 로 고정" 문구가 없음');
  assert.equal(m[1], ID);
  assert.deepEqual([...new Set(readme.match(/\b[a-p]{32}\b/g))], [ID]);
});

test('5.4 백그라운드는 core 파일을 순서대로 importScripts, 페이지 안 코드는 정해진 파일을 한 목록으로 주입', () => {
  const bg = read('test-value-filler/background.js');
  const imp = bg.match(/importScripts\(([^)]*)\)/);
  assert.ok(imp, 'importScripts 가 없음');
  assert.deepEqual(imp[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')), CORE_FILES);
  const files = bg.match(/const PAGE_FILES = \[([^\]]*)\]/);
  assert.ok(files, 'PAGE_FILES 목록이 없음');
  assert.deepEqual(files[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')), PAGE_FILES);
  assert.equal((bg.match(/files: PAGE_FILES/g) || []).length, 1, '페이지 안 코드는 한 곳에서만 넣음');
  for (const f of new Set([...CORE_FILES, ...PAGE_FILES])) assert.ok(fs.existsSync(path.join(EXT, f)), f);
});

test('팝업·옵션 화면은 core/settings.js 를 자기 스크립트보다 먼저 싣는다', () => {
  for (const [html, own] of [['popup/popup.html', 'popup.js'], ['options/options.html', 'options.js']]) {
    const t = read(`test-value-filler/${html}`);
    const a = t.indexOf('src="../core/settings.js"');
    const b = t.indexOf(`src="${own}"`);
    assert.ok(a > 0 && b > a, html);
  }
});

test('14.2 약속: 네트워크 요청 코드, 제출 코드, 콘솔 로그가 확장 코드에 없음', () => {
  const NET = /\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket|EventSource|sendBeacon|https?:\/\/|<img\s[^>]*src=["']?http|@import/;
  const SUBMIT = /\.submit\s*\(|requestSubmit/;
  const LOG = /console\.(log|info|debug|table)\s*\(/;
  for (const p of codeFiles()) {
    const rel = path.relative(EXT, p);
    if (rel === 'manifest.json') continue;
    const t = fs.readFileSync(p, 'utf8');
    assert.doesNotMatch(t, NET, `${rel}: 네트워크`);
    assert.doesNotMatch(t, SUBMIT, `${rel}: 제출`);
    assert.doesNotMatch(t, LOG, `${rel}: 콘솔 로그`);
  }
});

test('저장소 연결: 배포 zip 포함 목록, 브라우저 시험 등록, 저장소 README 표의 버전', () => {
  const zip = (read('scripts/build-zip.ps1').match(/'test-value-filler'\s*=\s*@\(([^)]*)\)/) || [])[1] || '';
  for (const item of ['manifest.json', 'background.js', 'core', 'content', 'popup', 'options', 'icons', 'README.md']) assert.match(zip, new RegExp(`'${item}'`), item);
  assert.match(read('scripts/build-zip.ps1'), /ValidateSet\([^)]*'test-value-filler'/);
  assert.match(read('tests/e2e/run.mjs'), /'test-value-filler':\s*\[/);
  const row = read('README.md').split(/\r?\n/).find((l) => l.includes('[`test-value-filler`](./test-value-filler)'));
  assert.ok(row, '저장소 README 표에 줄이 없음');
  assert.ok(row.includes(`| ${manifest.version} |`), row);
});
