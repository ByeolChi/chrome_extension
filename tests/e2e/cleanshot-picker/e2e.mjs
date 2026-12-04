// CleanShot Picker e2e 시험 (0단계 수정 + 전체 페이지 캡처)
// 실행: 저장소 최상위에서 node tests/e2e/cleanshot-picker/e2e.mjs   (화면 배율 2: DPR=2, 다른 사본: CLEANSHOT_EXT=<확장 폴더>,
//       일부만: ONLY=fullPageDoc,fullPagePanel)
// 요구 사항과 시험 내용은 tests/e2e/README.md 참고
// Playwright Chromium 131 에 확장의 시험용 사본을 로드한다. 사본은 코드가 같고
// manifest 에 host_permissions <all_urls> 만 더했다 — CDP 로는 activeTab(사용자 클릭)을 줄 수 없어서다.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep, decodePng, blackRatio, pixel } from './cdp.mjs';
import { tempDir } from '../lib/chromium.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(process.env.CLEANSHOT_EXT || path.join(DIR, '..', '..', '..', 'cleanshot-picker'));
const WORK = tempDir('cleanshot-e2e-');   // 시험용 확장 사본, 브라우저 프로필, 다운로드
const EXT = path.join(WORK, 'ext');
const DPR = Number(process.env.DPR || 1);
const DL = path.join(WORK, 'downloads');
const PORT = Number(process.env.CDP_PORT) || 9302;
const WEB = 8930;
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;

/* ---------------------------------------------------------------- 결과 */
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  const d = detail === undefined ? '' : ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail));
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${d}`);
}
const near = (a, b, tol = 1.5) => !!a && !!b &&
  Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol &&
  Math.abs(a.w - b.w) <= tol && Math.abs(a.h - b.h) <= tol;
const fmt = (r) => r ? `${r.x.toFixed(1)},${r.y.toFixed(1)} ${r.w.toFixed(1)}x${r.h.toFixed(1)}` : 'null';

/* ---------------------------------------------------------------- 시험용 확장 사본 */
function syncExt() {
  fs.rmSync(EXT, { recursive: true, force: true });
  fs.mkdirSync(path.join(EXT, 'icons'), { recursive: true });
  fs.mkdirSync(path.join(EXT, 'shared'), { recursive: true });
  for (const f of ['picker.js', 'background.js', 'settings.js', 'recipes.js', 'clickguide.js', 'options.html', 'options.js', 'shared/redact-core.js']) {
    if (fs.existsSync(path.join(SRC, f))) fs.copyFileSync(path.join(SRC, f), path.join(EXT, f)); // 예전 버전(CLEANSHOT_EXT)에는 없는 파일도 있다
  }
  for (const f of fs.readdirSync(path.join(SRC, 'icons'))) fs.copyFileSync(path.join(SRC, 'icons', f), path.join(EXT, 'icons', f));
  const man = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
  man.host_permissions = ['<all_urls>'];
  fs.writeFileSync(path.join(EXT, 'manifest.json'), JSON.stringify(man, null, 2));
}

/* ---------------------------------------------------------------- 시험 페이지 서버 (127.0.0.1 과 localhost 는 서로 다른 출처) */
function handler(req, res) {
  const u = new URL(req.url, 'http://x');
  const file = u.pathname === '/' ? '/main.html' : u.pathname;
  const p = path.join(DIR, 'site', file);
  res.setHeader('content-type', 'text/html; charset=utf-8');
  if (file === '/nav-target.html') { res.end('<h1 id=navigated>navigated</h1>'); return; }
  if (!fs.existsSync(p)) { res.statusCode = 404; res.end('nf'); return; }
  res.end(fs.readFileSync(p));
}
const servers = [http.createServer(handler), http.createServer(handler)];
await new Promise((r) => servers[0].listen(WEB, '127.0.0.1', r));
await new Promise((r) => servers[1].listen(WEB, '::1', r).on('error', () => r()));

/* ---------------------------------------------------------------- 브라우저 */
syncExt();
fs.rmSync(DL, { recursive: true, force: true });
fs.mkdirSync(DL, { recursive: true });

const { proc, cdp } = await launch({
  extPath: EXT,
  profile: path.join(WORK, 'profile'),
  port: PORT,
  prefs: { download: { default_directory: DL, prompt_for_download: false, directory_upgrade: true } },
  extraArgs: DPR !== 1 ? [`--force-device-scale-factor=${DPR}`] : []
});

let pageS = null;
let pageTargetId = null;
let swS = null;
let mainFrameId = null;
const contexts = new Map();
cdp.on((m) => {
  if (m.sessionId !== pageS) return;
  if (m.method === 'Runtime.executionContextCreated') contexts.set(m.params.context.id, m.params.context);
  else if (m.method === 'Runtime.executionContextDestroyed') contexts.delete(m.params.executionContextId);
  else if (m.method === 'Runtime.executionContextsCleared') contexts.clear();
});
const consoleLines = [];

async function evalIn(session, expression, contextId) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, contextId }, session);
  if (r.exceptionDetails) {
    throw new Error('eval: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
  }
  return r.result.value;
}
const main = (expr) => evalIn(pageS, expr);
function isoId() {
  for (const c of contexts.values()) {
    if (c.auxData && c.auxData.frameId === mainFrameId && c.auxData.type === 'isolated' && c.name === 'CleanShot Picker') return c.id;
  }
  return null;
}
const iso = (expr) => evalIn(pageS, expr, isoId());
const sw = (expr) => evalIn(swS, expr);

/* 닫힌 shadow root 는 격리 world 의 chrome.dom 으로만 연다 */
const UI = `chrome.dom.openOrClosedShadowRoot(document.getElementById('__cleanshot_host__'))`;
const uiRect = (sel) => iso(`(() => { const e = ${UI}.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, display: getComputedStyle(e).display }; })()`);
const masks = () => iso(`window.__cleanShot.state.masks.map((m) => m.view ? { x: m.view.x, y: m.view.y, w: m.view.w, h: m.view.h } : null)`);
const maskBoxes = () => iso(`[...${UI}.querySelectorAll('.mask')].map((e) => { const r = e.getBoundingClientRect(); return getComputedStyle(e).display === 'none' ? null : { x: r.left, y: r.top, w: r.width, h: r.height }; })`);
const toastText = () => iso(`${UI}.querySelector('.toast').textContent`);
/* 알림 글이 re 에 맞을 때까지 (최대 ms) 기다린다. 마지막으로 본 글을 돌려준다 */
async function waitToastText(re, ms = 5000) {
  let t = '';
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(25)) {
    t = await toastText().catch(() => '');
    if (re.test(t)) break;
  }
  return t;
}
const cand = () => iso(`(() => { const c = window.__cleanShot.state.candidate; return c ? { id: c.id, tag: c.localName, inFrame: c.ownerDocument !== document } : null; })()`);

const rectMain = (sel) => main(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
const rectInner = (sel) => main(`(() => { const f = document.getElementById('sameFrame'); const fr = f.getBoundingClientRect(); const r = f.contentDocument.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: fr.left + f.clientLeft + r.left, y: fr.top + f.clientTop + r.top, w: r.width, h: r.height }; })()`);
const rectShadow = (hostSel, innerId, closed) => main(`(() => { const root = ${closed ? 'window.__closedRoot' : `document.querySelector(${JSON.stringify(hostSel)}).shadowRoot`}; const r = root.getElementById(${JSON.stringify(innerId)}).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
const center = (r) => ({ x: Math.round(r.x + r.w / 2), y: Math.round(r.y + r.h / 2) });
/* 클릭 결과는 입력 처리 뒤에 반영된다 — 1초까지 기다리며 확인하고, 걸린 시간을 돌려준다 */
async function waitTrue(fn, timeout = 1000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (await fn()) return Date.now() - t0;
    await sleep(25);
  }
  return -1;
}

/* ---------------------------------------------------------------- 입력 */
async function mouse(type, x, y, extra = {}) {
  await cdp.send('Input.dispatchMouseEvent', { type, x, y, ...extra }, pageS);
}
async function move(x, y, modifiers = 0) { await mouse('mouseMoved', x, y, { modifiers }); await sleep(30); }
async function click(x, y, modifiers = 0) {
  await move(x, y, modifiers);
  await mouse('mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1, modifiers });
  await mouse('mouseReleased', x, y, { button: 'left', buttons: 0, clickCount: 1, modifiers });
  await sleep(60);
}
async function drag(x0, y0, x1, y1, modifiers = 0, steps = 8) {
  await move(x0, y0, modifiers);
  await mouse('mousePressed', x0, y0, { button: 'left', buttons: 1, clickCount: 1, modifiers });
  for (let i = 1; i <= steps; i++) {
    const x = x0 + ((x1 - x0) * i) / steps;
    const y = y0 + ((y1 - y0) * i) / steps;
    await mouse('mouseMoved', x, y, { button: 'left', buttons: 1, modifiers });
    await sleep(16);
  }
  await mouse('mouseReleased', x1, y1, { button: 'left', buttons: 0, clickCount: 1, modifiers });
  await sleep(80);
}
async function wheel(x, y, dy) {
  await mouse('mouseWheel', x, y, { deltaX: 0, deltaY: dy });
  await sleep(350);
}
const KEYS = {
  1: { code: 'Digit1', vk: 49, text: '1' }, 2: { code: 'Digit2', vk: 50, text: '2' },
  3: { code: 'Digit3', vk: 51, text: '3' }, 4: { code: 'Digit4', vk: 52, text: '4' },
  5: { code: 'Digit5', vk: 53, text: '5' }, 6: { code: 'Digit6', vk: 54, text: '6' },
  7: { code: 'Digit7', vk: 55, text: '7' }, 8: { code: 'Digit8', vk: 56, text: '8' },
  9: { code: 'Digit9', vk: 57, text: '9' }, 0: { code: 'Digit0', vk: 48, text: '0' },
  Enter: { code: 'Enter', vk: 13, text: '\r' }, Escape: { code: 'Escape', vk: 27 },
  Tab: { code: 'Tab', vk: 9 }, ArrowUp: { code: 'ArrowUp', vk: 38 }, ArrowDown: { code: 'ArrowDown', vk: 40 },
  ArrowLeft: { code: 'ArrowLeft', vk: 37 }, ArrowRight: { code: 'ArrowRight', vk: 39 },
  Delete: { code: 'Delete', vk: 46 }, Backspace: { code: 'Backspace', vk: 8 },
  z: { code: 'KeyZ', vk: 90, text: 'z' }, a: { code: 'KeyA', vk: 65, text: 'a' }, b: { code: 'KeyB', vk: 66, text: 'b' },
  c: { code: 'KeyC', vk: 67, text: 'c' }, 'ㅊ': { code: 'KeyC', vk: 67, text: 'ㅊ' },
  q: { code: 'KeyQ', vk: 81, text: 'q' }, 'ㅂ': { code: 'KeyQ', vk: 81, text: 'ㅂ' },
  g: { code: 'KeyG', vk: 71, text: 'g' }, 'ㅎ': { code: 'KeyG', vk: 71, text: 'ㅎ' },
  t: { code: 'KeyT', vk: 84, text: 't' }, 'ㅅ': { code: 'KeyT', vk: 84, text: 'ㅅ' },
  ' ': { code: 'Space', vk: 32, text: ' ' }
};
/* 누른 채로 두기·떼기 (Space 페이지 조작) */
async function keyDown(k) {
  const d = KEYS[k];
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: d.code, windowsVirtualKeyCode: d.vk, nativeVirtualKeyCode: d.vk, text: d.text, unmodifiedText: d.text }, pageS);
  await sleep(60);
}
async function keyUp(k) {
  const d = KEYS[k];
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: d.code, windowsVirtualKeyCode: d.vk, nativeVirtualKeyCode: d.vk }, pageS);
  await sleep(60);
}
async function key(k, modifiers = 0) {
  const d = KEYS[k];
  const base = { key: k, code: d.code, windowsVirtualKeyCode: d.vk, nativeVirtualKeyCode: d.vk, modifiers };
  const typed = d.text && !(modifiers & 2);
  await cdp.send('Input.dispatchKeyEvent', { type: typed ? 'keyDown' : 'rawKeyDown', ...base, ...(typed ? { text: d.text, unmodifiedText: d.text } : {}) }, pageS);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base }, pageS);
  await sleep(60);
}
const CTRL = 2;
const SHIFT = 8;

/* ---------------------------------------------------------------- 페이지 열기와 피커 켜기 */
async function freshPage(url = `http://127.0.0.1:${WEB}/main.html`) {
  const loaded = cdp.waitFor((m) => m.sessionId === pageS && m.method === 'Page.loadEventFired', 15000);
  await cdp.send('Page.navigate', { url }, pageS);
  await loaded;
  await sleep(400);
  const tree = await cdp.send('Page.getFrameTree', {}, pageS);
  mainFrameId = tree.frameTree.frame.id;
}

const OUT_KEYS = ['outFormat', 'outScale', 'nameTemplate', 'askWhere', 'stamp', 'hideScrollbars', 'keepAfter', 'autoClean'];

/* 피커를 닫는다. 정리한 것이 있으면 Esc 를 두 번 눌러야 닫히므로(실수 방지) 닫힐 때까지 몇 번 누른다 */
async function closePicker() {
  for (let i = 0; i < 4; i++) {
    if (!(await iso('!!(window.__cleanShot && window.__cleanShot.state.active)').catch(() => false))) return true;
    await key('Escape');
  }
  return !(await iso('window.__cleanShot.state.active').catch(() => false));
}
/* 스크롤 막대를 뺀 문서 화면 크기 (CSS px) — 보이는 화면 캡처는 기본으로 이만큼만 저장한다 */
const clientSize = () => main(`({ w: document.documentElement.clientWidth, h: document.documentElement.clientHeight })`);
async function activate({ keep = false } = {}) {
  // 앞 시험이 저장한 설정(빈자리 제거·툴바 위치·저장 설정·자동 정리)과 사이트별 레시피가 다음 시험에 새지 않게 되돌린다.
  // keep 이면 저장 설정·자동 정리·레시피는 그대로 둔다 (레시피를 다시 켜서 적용하는 시험)
  const reset = keep ? '' : `await chrome.storage.sync.remove(${JSON.stringify(OUT_KEYS)}); await chrome.storage.local.remove('recipes');`;
  const r = await sw(`(async () => { await chrome.storage.sync.set({ forceRemove: false, barTop: false }); ${reset} const [tab] = await chrome.tabs.query({ url: 'http://127.0.0.1:${WEB}/*' }); await togglePicker(tab); return tab.id; })()`);
  for (let i = 0; i < 50 && !isoId(); i++) await sleep(50);
  if (!isoId()) throw new Error('isolated world not found');
  for (let i = 0; i < 50; i++) {
    if (await iso(`!!(window.__cleanShot && window.__cleanShot.state.active)`)) break;
    await sleep(50);
  }
  await sleep(120);
  return r;
}

function listFiles(dir = DL) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p));
    else out.push(p);
  }
  return out;
}

async function waitNewPng(before, timeout = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const files = listFiles().filter((f) => !before.has(f));
    const done = files.filter((f) => f.endsWith('.png'));
    if (done.length && !files.some((f) => f.endsWith('.crdownload'))) {
      await sleep(150);
      return done[0];
    }
    await sleep(80);
  }
  return null;
}

/* 새로 저장된 그림 파일 (확장자 re). 다 받아질 때까지 기다린다 */
async function waitNewFile(before, re = /\.(png|jpg|webp)$/, timeout = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const files = listFiles().filter((f) => !before.has(f));
    const done = files.filter((f) => re.test(f));
    if (done.length && !files.some((f) => f.endsWith('.crdownload'))) {
      await sleep(150);
      return done[0];
    }
    await sleep(80);
  }
  return null;
}

/* JPEG·WebP 는 Node 에서 풀 수 없어 페이지에서 그림으로 읽는다. probes(이미지 픽셀 사각형)마다 어두운 비율·평균색 */
async function imageInfo(file, probes = []) {
  const mime = file.endsWith('.jpg') ? 'image/jpeg' : file.endsWith('.webp') ? 'image/webp' : 'image/png';
  const b64 = fs.readFileSync(file).toString('base64');
  return main(`(async () => {
    const img = new Image();
    img.src = 'data:${mime};base64,${b64}';
    await img.decode();
    const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    const probes = ${JSON.stringify(probes)}.map((r) => {
      const d = x.getImageData(Math.round(r.x), Math.round(r.y), Math.max(1, Math.round(r.w)), Math.max(1, Math.round(r.h))).data;
      let dark = 0; const sum = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) { if (d[i] < 24 && d[i + 1] < 24 && d[i + 2] < 24) dark++; sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; }
      const n = d.length / 4;
      return { dark: dark / n, avg: sum.map((s) => Math.round(s / n)) };
    });
    return { w: img.naturalWidth, h: img.naturalHeight, probes };
  })()`);
}

/* 캡처하고 PNG 를 읽는다. 캡처 직전의 가리기 사각형도 돌려준다. */
async function captureAndRead() {
  const before = new Set(listFiles());
  const views = await masks();
  await key('Enter');
  const file = await waitNewPng(before);
  if (!file) return { file: null, views };
  const img = decodePng(fs.readFileSync(file));
  const last = await sw(`self.__lastCapture || null`).catch(() => null);
  return { file, img, views, last };
}

const scaled = (r, inset = 1) => ({ x: r.x * DPR + inset, y: r.y * DPR + inset, w: r.w * DPR - 2 * inset, h: r.h * DPR - 2 * inset });

/* ---------------------------------------------------------------- 주석(9 화살표·0 번호·T 글상자)·고르기 도우미 */
const rectOut = (r) => r && { x: r.x, y: r.y, w: r.w, h: r.h };
const notesNow = () => iso(`window.__cleanShot.state.notes.map((n) => ({
  kind: n.kind, text: n.text || '', num: n.num || 0, dir: n.dir || null, el: !!(n.anchor && n.anchor.el), sized: !!n.size,
  view: n.view && { x: n.view.x, y: n.view.y, w: n.view.w, h: n.view.h }, last: n.last && { x: n.last.x, y: n.last.y, w: n.last.w, h: n.last.h } }))`);
const selNow = () => iso(`(() => { const s = window.__cleanShot.state.sel; return s ? s.kind : null; })()`);
const ptNear = (a, b, tol = 1.5) => !!a && !!b && Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol;
const fmtPt = (p) => (p ? `${p.x.toFixed(1)},${p.y.toFixed(1)}` : 'null');
/* 화살표의 두 끝 (picker.js 의 arrowEnds 와 같은 계산, 여백 14px) */
function arrowEndsOf(n) {
  const P = 14;
  const L = n.last.x + P, R = n.last.x + n.last.w - P, T = n.last.y + P, B = n.last.y + n.last.h - P;
  return { tail: { x: n.dir.tx ? R : L, y: n.dir.ty ? B : T }, head: { x: n.dir.tx ? L : R, y: n.dir.ty ? T : B } };
}
/* 보이는 핸들 (8방향 data-dir, 화살표 끝 data-end) 의 가운데 */
const handlesNow = () => iso(`[...${UI}.querySelectorAll('.handle')].filter((h) => getComputedStyle(h).display !== 'none')
  .map((h) => { const r = h.getBoundingClientRect(); return { id: h.dataset.dir || h.dataset.end, x: r.left + r.width / 2, y: r.top + r.height / 2 }; })`);
const NOTE_RED = [255, 59, 48];
const HANDLE_IDS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/* ---------------------------------------------------------------- 전체 페이지 캡처 도우미 */
const sameRgb = (p, c) => !!p && !!c && p[0] === c[0] && p[1] === c[1] && p[2] === c[2];
const HDR = [20, 40, 60];
const FTR = [60, 40, 20];
const GREEN = [0, 200, 0];
const BLUE = [0, 0, 255];
const FULL_URL = (q = '') => `http://127.0.0.1:${WEB}/full.html${q}`;
const styleSnap = () => main(`JSON.stringify([...document.querySelectorAll('*')].map((e) => e.getAttribute('style')))`);
const swFull = () => sw(`(async () => { const [tab] = await chrome.tabs.query({ url: 'http://127.0.0.1:${WEB}/*' }); return { runs: fullRuns.size, badge: await chrome.action.getBadgeText({ tabId: tab.id }) }; })()`);

/* full.html 의 배치(문서 좌표). sticky 가 붙기 전(맨 위)에 잰다. hs 는 고정 머리글 안 요소의 화면 좌표. */
const fullLayout = () => main(`(() => {
  const sy = scrollY;
  const doc = (el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top + sy, w: b.width, h: b.height }; };
  const hs = document.getElementById('hdrSecret').getBoundingClientRect();
  return {
    W: document.documentElement.clientWidth, H: document.scrollingElement.scrollHeight, vh: document.documentElement.clientHeight,
    bands: [...document.querySelectorAll('.band')].map((b, i) => ({ ...doc(b), c: window.__bandColor(i) })),
    stk: doc(document.getElementById('stk')), deep: doc(document.getElementById('deep')), tfix: doc(document.getElementById('tfix')),
    hs: { x: hs.left, y: hs.top, w: hs.width, h: hs.height }
  };
})()`);

/* 전체 캡처를 시작하고 새 PNG 를 기다리며, 그동안 뜬 안내 문구를 모은다. want 가 있으면 그 문구가 뜰 때까지 조금 더 본다. */
async function fullShot(start, { timeout = 45000, want = null } = {}) {
  const before = new Set(listFiles());
  const t0 = Date.now();
  await start();
  const toasts = new Set();
  let file = null;
  let fileAt = 0;
  while (Date.now() - t0 < timeout) {
    const t = await toastText().catch(() => '');
    if (t) toasts.add(t);
    if (!file) {
      const files = listFiles().filter((f) => !before.has(f));
      const done = files.filter((f) => f.endsWith('.png'));
      if (done.length && !files.some((f) => f.endsWith('.crdownload'))) { file = done[0]; fileAt = Date.now(); }
    }
    if (file && (!want || [...toasts].some((x) => want.test(x)) || Date.now() - fileAt > 1500)) break;
    await sleep(40);
  }
  if (file) await sleep(150);
  return { file, img: file ? decodePng(fs.readFileSync(file)) : null, ms: (fileAt || Date.now()) - t0, toasts: [...toasts] };
}

/* 새로 생긴 PNG 들 (멈춘 시험에서 아무것도 저장되지 않았는지 볼 때) */
const newPngs = (before) => listFiles().filter((f) => !before.has(f) && f.endsWith('.png'));

/* 이미지의 세로줄 x(CSS px)를 맨 위부터 맨 아래까지 모두 보고, 기대 색 expect(문서 y)와 다른 줄을 모은다.
   expect 가 null 이면 그 줄은 보지 않고, 기대 색이 바뀌는 경계의 앞뒤 한 줄도 건너뛴다(반올림).
   장 사이 이음매의 빈 줄·어긋남, 장마다 되풀이된 머리글·바닥글·sticky·검정 박스를 모두 잡는다. */
function columnErrors(img, x, scale, expect) {
  const bad = [];
  const px = Math.round(x * scale);
  const at = (row) => expect((row + 0.5) / scale);
  for (let row = 0; row < img.height; row++) {
    const want = at(row);
    if (!want || at(row - 1) !== want || at(row + 1) !== want) continue;
    const got = pixel(img, px, row);
    if (!sameRgb(got, want) || got[3] !== 255) bad.push({ row, y: Math.round((row + 0.5) / scale), want, got });
  }
  return bad;
}

/* full.html 의 문서 y 에서 기대하는 색 (머리글·바닥글 자리는 보지 않음). H 를 주면 그 높이를 문서 끝으로 본다. */
const fullExpect = (L, H = L.H) => (y) => {
  if (y < 50 || y >= H - 40) return null;
  if (y >= L.stk.y && y < L.stk.y + L.stk.h) return GREEN;
  const b = L.bands.find((q) => y >= q.y && y < q.y + q.h);
  return b ? b.c : null;
};
const BLACK = [0, 0, 0];
const WHITE = [255, 255, 255];

/* ---------------------------------------------------------------- 한 번에 정리·사이트별 레시피 도우미 */
const CLEAN_URL = `http://127.0.0.1:${WEB}/clean.html`;
const CLEAN_HIDE = ['appBanner', 'ckBar', 'qcBox', 'chatBtn', 'layerPop', 'dim'];   // 정리로 숨길 것 (site/clean.html)
const CLEAN_KEEP = ['top', 'side', 'cookieDoc', 'topBtn', 'policy'];              // 비슷하지만 숨기면 안 되는 것
const RECIPE_HOST = `127.0.0.1:${WEB}`;
/* id 로 찾은 요소가 보이는지와 인라인 style 속성 (되돌린 뒤 원래대로인지 본다) */
const shownOf = (ids) => main(`(${JSON.stringify(ids)}).map((id) => { const e = document.getElementById(id); const cs = getComputedStyle(e);
  return { id, shown: cs.display !== 'none' && cs.visibility !== 'hidden', style: e.getAttribute('style') }; })`);
const storedRecipes = () => sw(`chrome.storage.local.get('recipes').then((v) => v.recipes || null)`);

/* ---------------------------------------------------------------- 시작 */
async function setup() {
  let swT = null;
  for (let i = 0; i < 60 && !swT; i++) {
    const { targetInfos } = await cdp.send('Target.getTargets');
    swT = targetInfos.find((t) => t.type === 'service_worker' && t.url.endsWith('/background.js'));
    if (!swT) await sleep(150);
  }
  if (!swT) throw new Error('service worker not found');
  swS = (await cdp.send('Target.attachToTarget', { targetId: swT.targetId, flatten: true })).sessionId;
  await cdp.send('Runtime.enable', {}, swS);
  // 저장 시간 재기 — 메시지 처리기를 감싼다 (onMessage 가 HANDLERS 를 매번 찾아 쓰므로 그대로 반영된다)
  await sw(`(() => { if (self.__wrapped) return; self.__wrapped = true; const orig = HANDLERS.CLEANSHOT_CAPTURE; HANDLERS.CLEANSHOT_CAPTURE = async (m, s) => { const t = performance.now(); const r = await orig(m, s); self.__lastCapture = { ms: Math.round(performance.now() - t), masks: (m.masks || []).length, ok: !!r.ok, fallback: !!r.fallback, error: r.error || '' }; return r; }; })()`);

  const { targetInfos } = await cdp.send('Target.getTargets');
  const pageT = targetInfos.find((t) => t.type === 'page');
  pageTargetId = pageT.targetId;
  pageS = (await cdp.send('Target.attachToTarget', { targetId: pageT.targetId, flatten: true })).sessionId;
  await cdp.send('Page.enable', {}, pageS);
  await cdp.send('Runtime.enable', {}, pageS);
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }, pageS);
  cdp.on((m) => {
    if (m.sessionId === pageS && m.method === 'Runtime.consoleAPICalled') {
      consoleLines.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    }
  });
  // Browser.setDownloadBehavior 를 쓰면 chrome.downloads 의 파일 이름(cleanshot/…)이 무시된다. 프로필 기본 폴더만 쓴다.
}

/* ================================================================ 시험 */

const cases = {
  /* closed shadow root, popover(top layer) */
  async overlay() {
    await freshPage();
    await activate();
    check('툴바 shadow root 가 closed (페이지에서 host.shadowRoot === null)', await main(`document.getElementById('__cleanshot_host__').shadowRoot === null`));
    check('오버레이가 popover 로 top layer 에 올라감', await main(`document.getElementById('__cleanshot_host__').matches(':popover-open')`));
    const bar = await uiRect('.bar');
    const hitBar = await main(`document.elementFromPoint(${center(bar).x}, ${center(bar).y})?.id`);
    check('툴바 위치에서 elementFromPoint 가 오버레이 host', hitBar === '__cleanshot_host__', hitBar);
  },

  /* 1-a 고정 요소를 가린 뒤 스크롤 */
  async fixedScroll() {
    await freshPage();
    await activate();
    await key('5');
    const r0 = await rectMain('#fixedSecret');
    await click(center(r0).x, center(r0).y);
    let v = (await masks())[0];
    check('고정 요소 가리기: 박스가 요소 위치', near(v, r0), `${fmt(v)} vs ${fmt(r0)}`);
    await wheel(640, 500, 400);
    const sy = await main('scrollY');
    const r1 = await rectMain('#fixedSecret');
    v = (await masks())[0];
    const box = (await maskBoxes())[0];
    check('고정 요소 가리기: 스크롤 후에도 요소를 따라감', sy > 100 && near(v, r1) && near(box, r1), `scrollY=${sy} mask=${fmt(v)} dom=${fmt(box)} el=${fmt(r1)}`);
    const shot = await captureAndRead();
    check('고정 요소 가리기: 스크롤 후 캡처한 PNG 에서 요소 자리가 검정', shot.img && blackRatio(shot.img, ...Object.values(scaled(r1))) > 0.999,
      shot.img ? `black=${blackRatio(shot.img, ...Object.values(scaled(r1))).toFixed(4)} file=${path.basename(shot.file)} ${JSON.stringify(shot.last)}` : 'no file');
  },

  /* 1-b sticky 요소 */
  async stickyScroll() {
    await freshPage();
    await activate();
    await key('5');
    await main('scrollTo(0, 700)');
    await sleep(200);
    const r0 = await rectMain('#stickySecret');
    await click(center(r0).x, center(r0).y);
    await wheel(640, 500, 300);
    const r1 = await rectMain('#stickySecret');
    const v = (await masks())[0];
    check('sticky 요소 가리기: 스크롤 후에도 따라감', near(v, r1) && Math.abs(r1.y - r0.y) < 2, `mask=${fmt(v)} el=${fmt(r1)} before=${fmt(r0)}`);
  },

  /* 1-c 빈자리 제거로 레이아웃이 밀릴 때 */
  async layoutShift() {
    await freshPage();
    await activate();
    await key('5');
    const r0 = await rectMain('#flowSecret');
    await click(center(r0).x, center(r0).y);
    const mode = await uiRect('.mode');
    await click(center(mode).x, center(mode).y);
    check('툴바 버튼을 실제 클릭으로 누를 수 있음 (빈자리 제거 켜짐)', await iso('window.__cleanShot.state.forceRemove === true'));
    await key('1');
    const b = await rectMain('#banner');
    await click(center(b).x, center(b).y);
    const r1 = await rectMain('#flowSecret');
    const v = (await masks())[0];
    check('빈자리 제거로 밀린 요소: 박스가 따라감', Math.abs(r1.y - (r0.y - 120)) < 1.5 && near(v, r1), `mask=${fmt(v)} el=${fmt(r1)} before=${fmt(r0)}`);
    await key('z', CTRL);
    const r2 = await rectMain('#flowSecret');
    const v2 = (await masks())[0];
    check('되돌리기 후 다시 따라감', near(v2, r2) && near(r2, r0), `mask=${fmt(v2)} el=${fmt(r2)}`);
    // 이동 도구로 옮겨도 따라간다
    await key('2');
    await drag(center(r2).x, center(r2).y, center(r2).x + 50, center(r2).y + 20);
    const r3 = await rectMain('#flowSecret');
    const v3 = (await masks())[0];
    check('이동 도구로 옮긴 요소: 박스가 따라감', Math.abs(r3.x - r2.x - 50) < 1.5 && near(v3, r3), `mask=${fmt(v3)} el=${fmt(r3)}`);
    // 크기 도구
    await key('3');
    await move(center(r3).x, center(r3).y);
    const se = await iso(`(() => { const h = [...${UI}.querySelectorAll('.handle')].find((x) => x.dataset.dir === 'se'); const r = h.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await drag(se.x, se.y, se.x + 40, se.y + 10);
    const r4 = await rectMain('#flowSecret');
    const v4 = (await masks())[0];
    check('크기 도구로 키운 요소: 박스가 따라감', Math.abs(r4.w - r3.w - 40) < 1.5 && near(v4, r4), `mask=${fmt(v4)} el=${fmt(r4)}`);
  },

  /* 1-d 내부 스크롤 영역 */
  async innerScroll() {
    await freshPage();
    await activate();
    await key('5');
    const sc = await rectMain('#scroller');
    const r0 = await rectMain('#scrollSecret');
    await click(center(r0).x, center(r0).y);
    await wheel(center(sc).x, center(sc).y, 60);
    let st = await main(`document.getElementById('scroller').scrollTop`);
    let r1 = await rectMain('#scrollSecret');
    let v = (await masks())[0];
    check('내부 스크롤: 스크롤해도 박스가 요소를 따라감', st > 0 && near(v, r1), `scrollTop=${st} mask=${fmt(v)} el=${fmt(r1)}`);
    await main(`document.getElementById('scroller').scrollTop = 140`);
    await sleep(200);
    r1 = await rectMain('#scrollSecret');
    v = (await masks())[0];
    const expect = { x: r1.x, y: sc.y, w: r1.w, h: r1.y + r1.h - sc.y };
    check('내부 스크롤: 영역 밖으로 반쯤 나가면 보이는 부분만 가림', near(v, expect), `mask=${fmt(v)} expect=${fmt(expect)}`);
    await main(`document.getElementById('scroller').scrollTop = 400`);
    await sleep(200);
    v = (await masks())[0];
    const box = (await maskBoxes())[0];
    check('내부 스크롤: 완전히 나가면 박스를 숨김', v === null && box === null, `mask=${fmt(v)} dom=${fmt(box)}`);
  },

  /* 눈으로 확인할 화면 두 장 (기본, 모달 dialog 위) — 판정 없음 */
  async screens() {
    const shot = async (name) => {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' }, pageS);
      const out = path.join(os.tmpdir(), `cleanshot-screen-${name}-dpr${DPR}.png`);
      fs.writeFileSync(out, Buffer.from(data, 'base64'));
      console.log('   화면 저장: ' + out);
    };
    await freshPage();
    await activate();
    await key('5');
    const r = await rectMain('#flowSecret');
    await click(center(r).x, center(r).y);
    const s = await rectMain('#scrollSecret');
    await move(center(s).x, center(s).y);
    await sleep(100);
    await shot('normal');
    await closePicker();
    await main(`document.getElementById('dlg').showModal()`);
    await activate();
    await key('5');
    const d = await rectMain('#dlgSecret');
    await click(center(d).x, center(d).y);
    await move(10, 300);
    await sleep(100);
    await shot('dialog');
    await closePicker();
    await main(`document.getElementById('dlg').close()`);
    // 6 영역: 고른 부분 테두리와 바깥 어둡게
    await activate();
    await key('6');
    const fs2 = await rectMain('#flowSecret');
    await drag(fs2.x - 12, fs2.y - 12, fs2.x + fs2.w + 120, fs2.y + fs2.h + 60, SHIFT);
    await move(10, 300);
    await sleep(100);
    await shot('region');
    await key('z', CTRL);
    // 7 강조·8 스포트라이트
    await key('7');
    await click(center(fs2).x, center(fs2).y);
    await key('8');
    const ad = await rectMain('#textTarget');
    await click(center(ad).x, center(ad).y);
    await move(10, 300);
    await sleep(100);
    await shot('notes');
    await closePicker();
    // 9 화살표·0 번호·T 글상자와 고른 화살표(두 끝 핸들), 고른 강조(8방향 핸들)
    await activate();
    const bn = await rectMain('#banner');
    await key('9');
    await drag(160, bn.y + 105, 520, bn.y + 35);
    await key('0');
    await click(620, bn.y + 60);
    await click(700, bn.y + 60);
    await key('t');
    await click(780, bn.y + 30);
    await cdp.send('Input.insertText', { text: '여기를 누르세요' }, pageS);
    await key('Enter');
    await key('7');
    await click(center(fs2).x, center(fs2).y);
    await click(fs2.x - 2, fs2.y + fs2.h / 2); // 테두리를 눌러 고른다
    await move(10, 330);
    await sleep(100);
    await shot('annotate');
    await closePicker();
    // 주소·시각 띠를 붙여 저장한 그림 (띠 모양 확인용)
    await activate();
    await sw(`chrome.storage.sync.set({ stamp: true }).then(() => true)`);
    const before = new Set(listFiles());
    await key('Enter');
    const stamped = await waitNewFile(before, /\.png$/);
    if (stamped) {
      const out = path.join(os.tmpdir(), `cleanshot-screen-stamp-dpr${DPR}.png`);
      fs.copyFileSync(stamped, out);
      console.log('   화면 저장: ' + out);
    }
    await sleep(900);
    // 한 번에 정리: 정리한 뒤의 화면과 툴바 (정리·레시피 저장 단추, 알림)
    await freshPage(CLEAN_URL);
    await activate();
    await key('q');
    await waitToastText(/정리했습니다/);
    await move(10, 300);
    await sleep(100);
    await shot('clean');
    await closePicker();
    // 설정 화면 (밝게·어둡게) — 사이트별 레시피 목록이 보이게 예시 두 개를 넣고 하나는 펼친다
    await sw(`chrome.storage.local.set({ recipes: {
      'erp.example.com': { on: true, cleanup: true, at: 2, items: [
        { kind: 'hide', path: [], sel: '#notice-banner', label: 'div#notice-banner', remove: false },
        { kind: 'mask', path: ['#content-frame'], sel: 'td.acct-no', label: 'td.acct-no' },
        { kind: 'text', path: [], sel: 'span.user-name', label: 'span.user-name', text: '홍길동' } ] },
      'shop.example.com': { on: false, cleanup: false, at: 1, items: [{ kind: 'hide', path: [], sel: 'div.promo-bar', label: 'div.promo-bar', remove: true }] } } }).then(() => true)`);
    const extId = await sw('chrome.runtime.id');
    const { targetId } = await cdp.send('Target.createTarget', { url: `chrome-extension://${extId}/options.html` });
    const optS = (await cdp.send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
    try {
      await cdp.send('Page.enable', {}, optS);
      await sleep(800);
      await cdp.send('Runtime.evaluate', { expression: `document.querySelector('.recipe-site details') && (document.querySelector('.recipe-site details').open = true)` }, optS);
      await sleep(100);
      for (const scheme of ['light', 'dark']) {
        await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] }, optS);
        await sleep(200);
        const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }, optS);
        const out = path.join(os.tmpdir(), `cleanshot-screen-options-${scheme}-dpr${DPR}.png`);
        fs.writeFileSync(out, Buffer.from(data, 'base64'));
        console.log('   화면 저장: ' + out);
      }
    } finally {
      await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
      await cdp.send('Target.activateTarget', { targetId: pageTargetId }).catch(() => {});
      await sw(`chrome.storage.local.remove('recipes').then(() => true)`);
    }
    check('화면 저장 (기본·dialog·영역·주석·글상자 등·띠·정리·설정 화면)', true);
  },

  /* 여러 요소에 걸친 영역은 예전처럼 문서 좌표에 붙는다 */
  async regionDoc() {
    await freshPage();
    await activate();
    await key('5');
    await drag(30, 160, 400, 230, SHIFT); // 배너 아래쪽과 flowSecret 에 걸침
    const a0 = (await masks())[0];
    await wheel(640, 600, 100);
    const sy = await main('scrollY');
    const a1 = (await masks())[0];
    const expect = { x: a0.x, y: a0.y - sy, w: a0.w, h: a0.h };
    check('여러 요소에 걸친 영역: 문서와 함께 스크롤', sy > 0 && near(a1, expect), `scrollY=${sy} ${fmt(a1)} vs ${fmt(expect)}`);
  },

  /* 같은 출처 iframe 안의 텍스트 편집과 되돌리기 */
  async iframeText() {
    await freshPage();
    await activate();
    await key('4');
    const r = await rectInner('#innerText');
    await click(r.x + 20, center(r).y);
    const ed = await iso(`(() => { const e = window.__cleanShot.state.editing; return e ? { id: e.id, inFrame: e.ownerDocument !== document } : null; })()`);
    check('iframe 안 텍스트 편집 시작', ed && ed.id === 'innerText' && ed.inFrame, ed);
    await key('a', CTRL);
    await cdp.send('Input.insertText', { text: '아이프레임 수정' }, pageS);
    await key('Escape'); // 포커스가 iframe 안에 있어도 Esc 가 먹어야 한다
    const mid = await main(`document.getElementById('sameFrame').contentDocument.getElementById('innerText').textContent`);
    const stillOn = await iso(`window.__cleanShot.state.active && !window.__cleanShot.state.editing`);
    check('iframe 안 편집 반영, Esc 는 편집만 끝냄', mid === '아이프레임 수정' && stillOn, { mid, stillOn });
    await key('z', CTRL);
    const back = await main(`document.getElementById('sameFrame').contentDocument.getElementById('innerText').textContent`);
    check('iframe 안 편집 되돌리기', back === 'inner text here', back);
  },

  /* 페이지 확대(150%)에서도 PNG 의 검정 위치가 맞는지 */
  async zoom() {
    await freshPage();
    await sw(`(async () => { const [tab] = await chrome.tabs.query({ url: 'http://127.0.0.1:${WEB}/*' }); await chrome.tabs.setZoom(tab.id, 1.5); })()`);
    await sleep(400);
    try {
      await activate();
      await key('5');
      const r = await rectMain('#flowSecret');
      await click(center(r).x, center(r).y);
      const shot = await captureAndRead();
      const z = 1.5;
      const sr = { x: r.x * DPR * z + 1, y: r.y * DPR * z + 1, w: r.w * DPR * z - 2, h: r.h * DPR * z - 2 };
      const br = shot.img ? blackRatio(shot.img, sr.x, sr.y, sr.w, sr.h) : -1;
      const vw = await main('innerWidth');
      check('확대 150%: PNG 에서 가린 자리가 검정', br > 0.999, `black=${br.toFixed(4)} img=${shot.img && shot.img.width} vw(css)=${vw}`);
    } finally {
      await sw(`(async () => { const [tab] = await chrome.tabs.query({ url: 'http://127.0.0.1:${WEB}/*' }); await chrome.tabs.setZoom(tab.id, 1); })()`);
      await sleep(900);
    }
  },

  /* 1-e 영역 가리기(Shift+드래그) */
  async regions() {
    await freshPage();
    await activate();
    await key('5');
    // 고정 바 위의 영역
    await drag(300, 15, 500, 45, SHIFT);
    // 내부 스크롤 영역 안, 두 항목에 걸친 영역
    const sc = await rectMain('#scroller');
    await drag(sc.x + 20, sc.y + 50, sc.x + 200, sc.y + 110, SHIFT);
    let [a, b] = await masks();
    check('영역 가리기 2개 생성', !!a && !!b, `${fmt(a)} | ${fmt(b)}`);
    const a0 = a, b0 = b;
    await wheel(640, 600, 300);
    [a, b] = await masks();
    const sy = await main('scrollY');
    check('고정 바 위 영역: 페이지 스크롤에도 제자리(고정 바를 따라감)', sy > 100 && near(a, a0), `scrollY=${sy} ${fmt(a)} vs ${fmt(a0)}`);
    await main('scrollTo(0, 0)');
    await sleep(200);
    await main(`document.getElementById('scroller').scrollTop = 30`);
    await sleep(200);
    [a, b] = await masks();
    const expectB = { x: b0.x, y: b0.y - 30, w: b0.w, h: b0.h };
    check('스크롤 영역 안의 영역: 내용과 함께 움직임', near(b, expectB), `${fmt(b)} vs ${fmt(expectB)}`);
  },

  /* 4 shadow DOM 과 같은 출처·다른 출처 iframe */
  async picking() {
    await freshPage();
    await activate();
    await key('1');
    // open shadow
    let r = await rectShadow('#shadowHost', 'shadowInner', false);
    await move(center(r).x, center(r).y);
    let c = await cand();
    check('open shadow DOM 안의 요소를 고름', c && c.id === 'shadowInner', c);
    await click(center(r).x, center(r).y);
    let waited = await waitTrue(() => main(`document.getElementById('shadowHost').shadowRoot.getElementById('shadowInner').style.visibility === 'hidden'`));
    check('open shadow DOM 안 요소 지우기', waited >= 0, `반영까지 ${waited}ms`);
    // closed shadow
    r = await rectShadow('#closedHost', 'closedInner', true);
    await move(center(r).x, center(r).y);
    c = await cand();
    check('closed shadow DOM 안의 요소를 고름', c && c.id === 'closedInner', c);
    // 같은 출처 iframe
    r = await rectInner('#innerSecret');
    await move(center(r).x, center(r).y);
    c = await cand();
    const hl = await uiRect('.hl');
    check('같은 출처 iframe 안의 요소를 고름', c && c.id === 'innerSecret' && c.inFrame, c);
    check('iframe 안 요소의 강조 상자가 제자리', near(hl, r, 1), `hl=${fmt(hl)} el=${fmt(r)}`);
    await click(center(r).x, center(r).y);
    // innerSecret 은 position:absolute 라 지우기가 display:none 으로 공간까지 없앤다
    waited = await waitTrue(() => main(`document.getElementById('sameFrame').contentDocument.getElementById('innerSecret').style.display === 'none'`));
    check('iframe 안 요소 지우기', waited >= 0, `반영까지 ${waited}ms; history=${JSON.stringify(await iso('window.__cleanShot.state.history.map((h) => h.kind + ":" + (h.el && h.el.id))'))}`);
    // iframe 안의 링크 클릭이 페이지로 새지 않음
    const ln = await rectInner('#innerLink');
    await click(center(ln).x, center(ln).y);
    const innerState = await main(`(() => { const w = document.getElementById('sameFrame').contentWindow; return { clicks: w.__innerClicks, path: w.location.pathname }; })()`);
    check('iframe 안 링크 클릭이 막힘', innerState.clicks === 0 && innerState.path === '/inner.html', innerState);
    // iframe 을 누른 뒤에도 단축키가 먹음 (포커스가 iframe 으로 가도)
    await key('5');
    check('iframe 안을 누른 뒤에도 단축키 동작', await iso(`window.__cleanShot.state.tool === 'mask'`));
    await key('1');
    // ↑ 로 iframe 자체까지 올라감
    const it = await rectInner('#innerText');
    await move(center(it).x, center(it).y);
    await key('ArrowUp');
    c = await cand();
    check('iframe 안 맨 위 요소에서 ↑ 하면 iframe 자체', c && c.id === 'sameFrame' && !c.inFrame, c);
    await key('ArrowDown');
    c = await cand();
    check('↓ 로 다시 iframe 안으로', c && c.id === 'innerText' && c.inFrame, c);
    // 다른 출처 iframe
    const pe = await main(`getComputedStyle(document.getElementById('xoFrame')).pointerEvents`);
    check('다른 출처 iframe 은 선택 모드 동안 pointer-events:none', pe === 'none', pe);
    r = await rectMain('#xoFrame');
    await move(center(r).x, center(r).y);
    c = await cand();
    check('다른 출처 iframe 을 통째로 고름', c && c.id === 'xoFrame', c);
    await click(center(r).x, center(r).y);
    waited = await waitTrue(() => main(`document.getElementById('xoFrame').style.visibility === 'hidden'`));
    await sleep(150);
    const xo = await main(`({ clicks: window.__xoClicks, vis: document.getElementById('xoFrame').style.visibility, waited: ${waited} })`);
    check('다른 출처 iframe 지우기, 클릭이 iframe 안으로 새지 않음', xo.clicks === 0 && xo.vis === 'hidden', xo);
    // 링크 클릭 차단 (최상위)
    const l1 = await rectMain('#link1');
    await key('5');
    await click(center(l1).x, center(l1).y);
    check('최상위 링크 클릭 차단', await main(`window.__navClicks === 0 && location.pathname === '/main.html'`));
    // 닫으면 모두 원래대로
    await closePicker();
    await sleep(100);
    const after = await main(`(() => { const f = document.getElementById('xoFrame'); const d = document.getElementById('sameFrame').contentDocument; return { xoStyle: f.getAttribute('style'), xoPe: getComputedStyle(f).pointerEvents, innerStyle: d.getElementById('innerSecret').getAttribute('style'), frameCursor: [...d.querySelectorAll('style')].length, topCursor: !!document.getElementById('__cleanshot_cursor__'), host: !!document.getElementById('__cleanshot_host__'), shadow: document.getElementById('shadowHost').shadowRoot.getElementById('shadowInner').getAttribute('style') }; })()`);
    check('Esc 후 iframe·shadow·커서 스타일이 모두 원래대로', after.xoStyle === null && after.xoPe === 'auto' && after.innerStyle === null && after.frameCursor === 1 && !after.topCursor && !after.host && after.shadow === 'display:inline-block;width:150px;height:40px;background:rgb(255,0,0);color:#fff', after);
  },

  /* 같은 출처 iframe 안 요소의 가리기와 iframe 스크롤 */
  async iframeMask() {
    await freshPage();
    await activate();
    await key('5');
    let r = await rectInner('#innerSecret');
    await click(center(r).x, center(r).y);
    const fr = await rectMain('#sameFrame');
    await wheel(center(fr).x, center(fr).y, 50);
    const sy = await main(`document.getElementById('sameFrame').contentWindow.scrollY`);
    r = await rectInner('#innerSecret');
    const v = (await masks())[0];
    check('iframe 안 요소 가리기: iframe 을 스크롤해도 따라감', sy > 0 && near(v, r), `iframe scrollY=${sy} mask=${fmt(v)} el=${fmt(r)}`);
    await main(`document.getElementById('sameFrame').contentWindow.scrollTo(0, 120)`);
    await sleep(200);
    r = await rectInner('#innerSecret');
    const v2 = (await masks())[0];
    const expect = { x: r.x, y: fr.y, w: r.w, h: r.y + r.h - fr.y };
    check('iframe 안 요소 가리기: iframe 화면 밖으로 나간 부분은 자름', near(v2, expect), `mask=${fmt(v2)} expect=${fmt(expect)}`);
  },

  /* 2 텍스트 되돌리기가 원래 노드 객체를 돌려놓는지 */
  async textUndo() {
    await freshPage();
    await activate();
    await key('4');
    const r = await rectMain('#bold');
    await click(center(r).x, center(r).y);
    check('텍스트 편집 시작', await iso(`window.__cleanShot.state.editing && window.__cleanShot.state.editing.id === 'bold'`));
    await key('a', CTRL);
    await cdp.send('Input.insertText', { text: '바뀐 글자' }, pageS);
    await sleep(80);
    await key('Escape');
    const mid = await main(`({ text: document.getElementById('bold').textContent, sameText: window.__refs.worldText.parentNode === document.getElementById('bold') })`);
    check('편집이 반영됨', mid.text === '바뀐 글자', mid);
    await key('z', CTRL);
    const after = await main(`(() => { const b = document.getElementById('bold'); const p = document.getElementById('textTarget'); return { sameBold: b === window.__refs.bold, sameText: b.firstChild === window.__refs.worldText && b.childNodes.length === 1, sameHello: p.firstChild === window.__refs.hello, text: p.textContent, ce: b.getAttribute('contenteditable') }; })()`);
    check('되돌리기 후 원래 노드 객체와 글자 그대로', after.sameBold && after.sameText && after.sameHello && after.text === 'Hello world!' && after.ce === null, after);
    await closePicker();
    await main(`document.getElementById('bold').click()`);
    check('되돌린 요소의 이벤트 리스너가 살아 있음', await main(`window.__boldClicks === 1`));
    // 더 깊은 편집: 부모 문단 전체를 고쳐 쓴 뒤 되돌리기
    await activate();
    await key('4');
    const h = await rectMain('#textTarget');
    await click(h.x + 10, center(h).y);
    await key('a', CTRL);
    await cdp.send('Input.insertText', { text: '전부 다른 문장' }, pageS);
    await key('Escape');
    const mid2 = await main(`document.getElementById('textTarget').textContent`);
    await key('z', CTRL);
    const after2 = await main(`(() => { const b = document.getElementById('bold'); const p = document.getElementById('textTarget'); return { sameBold: b === window.__refs.bold, boldParent: b && b.parentNode === p, sameHello: p.firstChild === window.__refs.hello, text: p.textContent }; })()`);
    check('문단 전체를 고친 뒤 되돌려도 하위 요소 객체가 그대로', mid2 === '전부 다른 문장' && after2.sameBold && after2.boldParent && after2.sameHello && after2.text === 'Hello world!', { mid2, ...after2 });
  },

  /* top layer: 모달 dialog */
  async dialog() {
    await freshPage();
    await main(`document.getElementById('dlg').showModal()`);
    await activate();
    const parent = await main(`document.getElementById('__cleanshot_host__').parentElement.id`);
    check('모달 dialog 가 열려 있으면 오버레이를 그 안에 붙임', parent === 'dlg', parent);
    const btn = await iso(`(() => { const b = ${UI}.querySelector('.tool[data-tool="mask"]'); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await click(btn.x, btn.y);
    check('모달이 열린 상태에서 툴바 버튼이 눌림 (inert 아님)', await iso(`window.__cleanShot.state.tool === 'mask'`));
    const r = await rectMain('#dlgSecret');
    await click(center(r).x, center(r).y);
    const v = (await masks())[0];
    check('dialog 안 요소 가리기', near(v, r), `mask=${fmt(v)} el=${fmt(r)}`);
    const hitMask = await main(`(() => { const e = document.elementFromPoint(${center(r).x}, ${center(r).y}); return e && e.id; })()`);
    const shot = await captureAndRead();
    const br = shot.img ? blackRatio(shot.img, ...Object.values(scaled(r))) : -1;
    check('dialog 안 요소: 캡처 PNG 에서 검정', br > 0.999, `black=${br.toFixed(4)} ${JSON.stringify(shot.last)}`);
    await sleep(900);
    // 모달이 나중에 열리는 경우
    await main(`document.getElementById('dlg').close()`);
    await activate();
    await main(`document.getElementById('dlg').showModal()`);
    await sleep(100);
    const parent2 = await main(`document.getElementById('__cleanshot_host__').parentElement.id`);
    check('켠 뒤에 모달이 열려도 오버레이를 그 안으로 옮김', parent2 === 'dlg', parent2);
    await main(`document.getElementById('dlg').close()`);
    await sleep(100);
    const parent3 = await main(`(() => { const h = document.getElementById('__cleanshot_host__'); return { parent: h.parentElement.tagName, open: h.matches(':popover-open') }; })()`);
    check('모달이 닫히면 오버레이를 body 로 되돌림', parent3.parent === 'BODY' && parent3.open, parent3);
  },

  /* top layer: 페이지 popover 가 오버레이보다 나중에 열려도 PNG 에는 검정이 남는다 (service worker 가 직접 칠함) */
  async popoverBurn() {
    await freshPage();
    await activate();
    await main(`document.getElementById('pop').showPopover()`);
    await sleep(100);
    await key('5');
    const r = await rectMain('#popSecret');
    await click(center(r).x, center(r).y);
    const v = (await masks())[0];
    check('popover 안 요소 가리기', near(v, r), `mask=${fmt(v)} el=${fmt(r)}`);
    // 화면의 박스를 일부러 숨겨, PNG 의 검정이 service worker 가 칠한 것인지 확인한다
    await iso(`${UI}.querySelector('.masks').style.visibility = 'hidden'`);
    const shot = await captureAndRead();
    const br = shot.img ? blackRatio(shot.img, ...Object.values(scaled(r))) : -1;
    check('화면의 박스가 없어도 PNG 에 검정이 칠해짐 (service worker)', br > 0.999, `black=${br.toFixed(4)} ${JSON.stringify(shot.last)}`);
    // 가리지 않은 부분은 그대로
    const pr = await rectMain('#pop');
    const px = shot.img ? pixel(shot.img, Math.round((pr.x + pr.w - 4) * DPR), Math.round((pr.y + pr.h / 2) * DPR)) : null;
    check('가리지 않은 popover 테두리 안쪽 픽셀은 흰색 그대로', px && px[0] === 255 && px[1] === 255 && px[2] === 255, px);
  },

  /* 클립보드에 복사 (C 키): 막히면 정리한 상태를 두고 알림, 되면 가리기를 칠한 PNG 가 클립보드에 들어가고 파일은 만들지 않음 */
  async clipboard() {
    const ORIGIN = `http://127.0.0.1:${WEB}`;
    const toastText = () => iso(`(() => { const h = document.getElementById('__cleanshot_host__'); return h ? chrome.dom.openOrClosedShadowRoot(h).querySelector('.toast').textContent : ''; })()`);
    const waitToast = async (re) => {
      let t = '';
      for (let i = 0; i < 160 && !re.test(t); i++) { t = await toastText(); await sleep(25); }
      return t;
    };
    await freshPage();
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }, pageS);
    await cdp.send('Browser.setPermission', { origin: ORIGIN, permission: { name: 'clipboard-write' }, setting: 'denied' });
    try {
      await activate();
      await key('5');
      const r = await rectMain('#fixedSecret');
      await click(center(r).x, center(r).y);
      const before = new Set(listFiles());

      // 1) 클립보드 쓰기가 막힌 경우
      await key('c');
      const t1 = await waitToast(/복사하지 못했습니다|복사했습니다/);
      await sleep(300);
      const stillOn = await iso(`!!(window.__cleanShot && window.__cleanShot.state.active && window.__cleanShot.state.masks.length === 1)`);
      check('클립보드가 막히면 이유를 알리고, 정리한 상태(가리기)는 그대로 둠', /클립보드에 복사하지 못했습니다/.test(t1) && stillOn, `${t1} active+mask=${stillOn}`);

      // 2) 허용된 경우 — 한글 입력 상태(ㅊ)로 눌러도 C 키로 본다
      await cdp.send('Browser.grantPermissions', { origin: ORIGIN, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
      await iso(`(() => { const h = document.getElementById('__cleanshot_host__'); chrome.dom.openOrClosedShadowRoot(h).querySelector('.toast').textContent = ''; return true; })()`);   // 앞의 알림을 지운다
      await key('ㅊ');
      const t2 = await waitToast(/클립보드에 복사했습니다|복사하지 못했습니다/);
      check('C 키(한글 입력 상태 포함): 클립보드에 복사했다고 알림', /클립보드에 복사했습니다/.test(t2), t2);
      await sleep(900);
      check('복사는 파일로 저장하지 않음', listFiles().filter((f) => !before.has(f)).length === 0);
      const box = scaled(r);
      const clip = await main(`(async () => {
        const items = await navigator.clipboard.read();
        const it = items.find((x) => x.types.includes('image/png'));
        if (!it) return { types: items.map((x) => x.types) };
        const bmp = await createImageBitmap(await it.getType('image/png'));
        const c = new OffscreenCanvas(bmp.width, bmp.height); const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
        const r = ${JSON.stringify(box)};
        const d = x.getImageData(Math.round(r.x), Math.round(r.y), Math.max(1, Math.round(r.w)), Math.max(1, Math.round(r.h))).data;
        let black = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 8 && d[i + 1] < 8 && d[i + 2] < 8) black++;
        return { w: bmp.width, h: bmp.height, black: black / (d.length / 4), vw: Math.round(document.documentElement.clientWidth * devicePixelRatio) };
      })()`);
      check('클립보드의 PNG 는 보이는 화면 크기이고 가리기가 칠해짐', !!clip && clip.w === clip.vw && clip.black > 0.999, JSON.stringify(clip));
      const off = await iso(`!(window.__cleanShot && window.__cleanShot.state.active)`);
      check('복사한 뒤에는 전체 복원 후 닫힘 (저장과 같음)', off);
    } finally {
      await cdp.send('Browser.resetPermissions', {}).catch(() => {});
      await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false }, pageS).catch(() => {});
      await sleep(300);
    }
  },

  /* 가이드로 보내기 (G 키): 이 시험에는 ClickGuide 가 없다 — 까닭을 알리고 정리한 상태를 두며, 파일은 만들지 않음.
     ClickGuide 가 있을 때 받은 화면으로 들어가는 것은 tests/e2e/click-guide/inbox.mjs */
  async guide() {
    const toastText = () => iso(`(() => { const h = document.getElementById('__cleanshot_host__'); return h ? chrome.dom.openOrClosedShadowRoot(h).querySelector('.toast').textContent : ''; })()`);
    await freshPage();
    await activate();
    const btn = await iso(`(() => { const b = chrome.dom.openOrClosedShadowRoot(document.getElementById('__cleanshot_host__')).querySelector('button.guide'); return b ? b.textContent : ''; })()`);
    check('툴바에 [가이드로] 단추', btn === '가이드로', btn);
    await key('5');
    const r = await rectMain('#fixedSecret');
    await click(center(r).x, center(r).y);
    const before = new Set(listFiles());
    await key('ㅎ');   // 한글 입력 상태에서도 G 자리
    let t = '';
    for (let i = 0; i < 200 && !/ClickGuide 로 보내지 못했습니다/.test(t); i++) { t = await toastText(); await sleep(25); }
    await sleep(300);
    const stillOn = await iso(`!!(window.__cleanShot && window.__cleanShot.state.active && window.__cleanShot.state.masks.length === 1)`);
    check('ClickGuide 가 없으면 설치·켜기를 안내하고, 정리한 상태(가리기)는 그대로 둠', /ClickGuide 로 보내지 못했습니다 · ClickGuide 가 설치돼 있지 않거나 꺼져 있습니다/.test(t) && stillOn, `${t} active+mask=${stillOn}`);
    check('가이드로 보내기는 파일로 저장하지 않음', listFiles().filter((f) => !before.has(f)).length === 0);
  },

  /* 6 영역: 고른 요소·끈 영역만 저장(가리기는 칠한 채), 바깥을 어둡게 한 표시는 찍히지 않음, 되돌리기, 복사도 그 부분만 */
  async region() {
    const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;
    // 1) 가리기를 품은 영역을 Shift+드래그 → 그 부분만, 가린 곳은 검정, 바깥 여백은 어둡지 않음
    await freshPage();
    await activate();
    await key('5');
    const r = await rectMain('#flowSecret');
    await click(center(r).x, center(r).y);
    await key('6');
    const M = 12;
    await drag(r.x - M, r.y - M, r.x + r.w + M, r.y + r.h + M, SHIFT);
    const a = await captureAndRead();
    const okName = !!a.file && /-area\.png$/.test(a.file);
    check('영역(Shift+드래그)을 고르면 그 부분만 -area.png 로 저장', okName && near(a.img.width, (r.w + 2 * M) * DPR, 2 * DPR) && near(a.img.height, (r.h + 2 * M) * DPR, 2 * DPR),
      a.file ? `${path.basename(a.file)} ${a.img.width}×${a.img.height} (기대 ${(r.w + 2 * M) * DPR}×${(r.h + 2 * M) * DPR})` : 'no file');
    if (a.img) {
      const inner = blackRatio(a.img, (M + 1) * DPR, (M + 1) * DPR, (r.w - 2) * DPR, (r.h - 2) * DPR);
      // 가린 칸 왼쪽 옆 여백(흰 바탕) — 영역 표시의 어둡게 한 그림자가 찍혔다면 어둡다
      const side = pixel(a.img, Math.round(4 * DPR), Math.round((M + r.h / 2) * DPR));
      check('잘라 낸 그림에도 가리기가 칠해지고, 영역 표시(바깥 어둡게)는 찍히지 않음', inner > 0.999 && sameRgb(side, [255, 255, 255]), `black=${inner.toFixed(4)} side=${side}`);
    }
    await sleep(900);

    // 2) 요소를 누르면 그 요소 크기 그대로
    await freshPage();
    await activate();
    await key('6');
    const b = await rectMain('#banner');
    await click(center(b).x, center(b).y);
    const c = await captureAndRead();
    const mid = c.img ? pixel(c.img, Math.floor(c.img.width / 2), Math.floor(c.img.height / 3)) : null;
    check('요소(배너)를 누르면 그 요소만 저장', !!c.img && near(c.img.width, b.w * DPR, 2 * DPR) && near(c.img.height, b.h * DPR, 2 * DPR) && sameRgb(mid, [0, 128, 255]),
      c.img ? `${c.img.width}×${c.img.height} (기대 ${b.w * DPR}×${b.h * DPR}) mid=${mid}` : 'no file');
    await sleep(900);

    // 3) 되돌리기로 영역을 없앰
    await freshPage();
    await activate();
    await key('6');
    await click(center(b).x, center(b).y);
    const set = await iso(`!!window.__cleanShot.state.crop`);
    await key('z', CTRL);
    const unset = await iso(`window.__cleanShot.state.crop === null`);
    check('Ctrl+Z 로 고른 영역을 없앰', set && unset, JSON.stringify({ set, unset }));
    await closePicker();
    await sleep(300);

    // 4) 복사도 고른 부분만
    const ORIGIN = `http://127.0.0.1:${WEB}`;
    await freshPage();
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }, pageS);
    await cdp.send('Browser.grantPermissions', { origin: ORIGIN, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
    try {
      await activate();
      await key('6');
      await click(center(b).x, center(b).y);
      await key('c');
      // 고정 시간 대신 복사가 끝났다는 알림을 기다린다 (바쁠 때는 900ms 를 넘길 수 있다)
      let t = '';
      for (let i = 0; i < 200 && !/복사했습니다|복사하지 못했습니다|복사 실패/.test(t); i++) {
        t = await iso(`(() => { const h = document.getElementById('__cleanshot_host__'); return h ? chrome.dom.openOrClosedShadowRoot(h).querySelector('.toast').textContent : ''; })()`).catch(() => '');
        await sleep(25);
      }
      await sleep(200);
      const clip = await main(`(async () => {
        const items = await navigator.clipboard.read();
        const it = items.find((x) => x.types.includes('image/png'));
        if (!it) return null;
        const bmp = await createImageBitmap(await it.getType('image/png'));
        return { w: bmp.width, h: bmp.height };
      })()`);
      const last = await sw('self.__lastCapture || null').catch(() => null);
      check('C 로 복사해도 고른 요소 부분만', !!clip && near(clip.w, b.w * DPR, 2 * DPR) && near(clip.h, b.h * DPR, 2 * DPR), `${JSON.stringify(clip)} ${t} ${JSON.stringify(last)}`);
    } finally {
      await cdp.send('Browser.resetPermissions', {}).catch(() => {});
      await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false }, pageS).catch(() => {});
      await sleep(300);
    }
  },

  /* 7 강조·8 스포트라이트: 빨간 테두리는 요소 바깥에 찍히고, 스포트라이트는 고른 곳 밖만 어둡게, Ctrl+Z, 영역과 함께 */
  async notes() {
    const red = (p) => !!p && p[0] > 200 && p[1] < 110 && p[2] < 110;
    await freshPage();
    await activate();
    await key('7');
    const r = await rectMain('#flowSecret');
    await click(center(r).x, center(r).y);
    const a = await captureAndRead();
    const edge = a.img ? pixel(a.img, Math.round((r.x - 2) * DPR), Math.round((r.y + r.h / 2) * DPR)) : null;
    const inside = a.img ? pixel(a.img, Math.round((r.x + 4) * DPR), Math.round((r.y + r.h / 2) * DPR)) : null;
    const outside = a.img ? pixel(a.img, Math.round((r.x - 12) * DPR), Math.round((r.y + r.h / 2) * DPR)) : null;
    check('강조(7): 누른 요소 바깥에 빨간 테두리가 찍히고 요소 안과 더 바깥은 그대로', red(edge) && sameRgb(inside, [255, 0, 0]) && sameRgb(outside, [255, 255, 255]),
      `edge=${edge} inside=${inside} outside=${outside}`);
    await sleep(900);

    await freshPage();
    await activate();
    await key('8');
    await click(center(r).x, center(r).y);
    const s = await captureAndRead();
    const b = await rectMain('#banner');
    const sIn = s.img ? pixel(s.img, Math.round((r.x + 4) * DPR), Math.round((r.y + r.h / 2) * DPR)) : null;
    const sOut = s.img ? pixel(s.img, Math.round((b.x + b.w / 2) * DPR), Math.round((b.y + b.h / 2) * DPR)) : null;
    check('스포트라이트(8): 고른 요소는 그대로, 바깥(배너)은 어둡게 찍힘', sameRgb(sIn, [255, 0, 0]) && !!sOut && sOut[2] > 90 && sOut[2] < 160 && sOut[1] < 90,
      `in=${sIn} banner=${sOut}`);
    await sleep(900);

    await freshPage();
    await activate();
    await key('8');
    await click(center(r).x, center(r).y);
    await key('7');
    await click(center(r).x, center(r).y);
    const before = await iso(`[window.__cleanShot.state.notes.length, !!window.__cleanShot.state.spot]`);
    await key('z', CTRL);
    await key('z', CTRL);
    const after = await iso(`[window.__cleanShot.state.notes.length, !!window.__cleanShot.state.spot]`);
    check('Ctrl+Z 로 강조·스포트라이트를 차례로 없앰', JSON.stringify(before) === '[1,true]' && JSON.stringify(after) === '[0,false]', `${JSON.stringify(before)} → ${JSON.stringify(after)}`);

    // 영역과 함께: 강조 테두리가 잘라 낸 그림 안에 들어감
    await key('7');
    await click(center(r).x, center(r).y);
    await key('6');
    const M = 16;
    await drag(r.x - M, r.y - M, r.x + r.w + M, r.y + r.h + M, SHIFT);
    const c = await captureAndRead();
    const cEdge = c.img ? pixel(c.img, Math.round((M - 2) * DPR), Math.round((M + r.h / 2) * DPR)) : null;
    check('영역으로 잘라도 강조 테두리가 함께 들어감', !!c.img && red(cEdge), `${c.img ? `${c.img.width}×${c.img.height}` : 'no file'} edge=${cEdge}`);
    await sleep(900);
  },

  /* 9 화살표·0 번호·T 글상자: 그리기, 캡처 PNG 에 찍힘, 글상자에 쓰는 키가 페이지 단축키에 닿지 않음 */
  async annotate() {
    const red = (p) => !!p && p[0] > 200 && p[1] < 110 && p[2] < 110;
    const BANNER = [0, 128, 255];
    await freshPage();
    await activate();
    const b = await rectMain('#banner'); // 파란 띠 — 이 위에 그린다

    // 1) 화살표: 꼬리에서 머리 쪽으로 끈다
    await key('9');
    const A0 = { x: 200, y: b.y + 100 };
    const A1 = { x: 560, y: b.y + 30 };
    await drag(A0.x, A0.y, A1.x, A1.y);
    let ns = await notesNow();
    const a1 = ns.find((n) => n.kind === 'arrow');
    const e1 = a1 && a1.last ? arrowEndsOf(a1) : null;
    check('화살표(9): 끈 방향으로 꼬리·머리가 놓임', !!e1 && ptNear(e1.tail, A0) && ptNear(e1.head, A1),
      e1 ? `tail=${fmtPt(e1.tail)} head=${fmtPt(e1.head)}` : JSON.stringify(ns));

    // 2) 그냥 누르면 누른 곳을 머리로 하는 화살표 (왼쪽 아래에서)
    const C = { x: 900, y: b.y + 60 };
    await click(C.x, C.y);
    ns = await notesNow();
    const a2 = ns.filter((n) => n.kind === 'arrow')[1];
    const e2 = a2 && a2.last ? arrowEndsOf(a2) : null;
    check('화살표: 그냥 누르면 누른 곳을 가리키는 화살표', !!e2 && ptNear(e2.head, C) && e2.tail.x < C.x - 30 && e2.tail.y > C.y + 30,
      e2 ? `tail=${fmtPt(e2.tail)} head=${fmtPt(e2.head)}` : JSON.stringify(ns));

    // 3) 번호: 누를 때마다 1, 2
    await key('0');
    const B1 = { x: 700, y: b.y + 60 };
    const B2 = { x: 780, y: b.y + 60 };
    await click(B1.x, B1.y);
    await click(B2.x, B2.y);
    const badgeText = await iso(`[...${UI}.querySelectorAll('.note-badge')].map((e) => e.textContent)`);
    check('번호(0): 누를 때마다 1, 2 가 붙음', JSON.stringify(badgeText) === '["1","2"]', badgeText);

    // 4) 글상자: 한글 입력 상태(ㅅ)로 눌러도 T. 누른 곳에서 바로 쓰고 Shift+Enter 줄바꿈, Enter 로 끝냄
    await main(`window.__pageKeys = 0; document.addEventListener('keydown', () => { window.__pageKeys++; }); true`);
    await key('ㅅ');
    const tool = await iso('window.__cleanShot.state.tool');
    await click(1000, b.y + 20);
    const editing = await iso('!!window.__cleanShot.state.noteEdit');
    await key('a');
    await cdp.send('Input.insertText', { text: '확인' }, pageS);
    await key('Enter', SHIFT);
    await cdp.send('Input.insertText', { text: '필요' }, pageS);
    await key('Enter');
    ns = await notesNow();
    const lb = ns.find((n) => n.kind === 'label');
    const done = !(await iso('!!window.__cleanShot.state.noteEdit'));
    check('글상자(T·ㅅ): 누른 곳에서 바로 쓰고, Shift+Enter 줄바꿈, Enter 로 끝냄',
      tool === 'label' && editing && done && !!lb && lb.text === 'a확인\n필요', `tool=${tool} editing=${editing} done=${done} text=${JSON.stringify(lb && lb.text)}`);
    const keys1 = await main('window.__pageKeys');
    await key('b'); // 피커가 쓰지 않는 키는 페이지로 간다 — 페이지 리스너가 살아 있음을 확인
    const keys2 = await main('window.__pageKeys');
    check('글상자에 쓰는 동안 누른 키가 페이지 단축키(keydown)에 닿지 않음', keys1 === 0 && keys2 === 1, { keys1, keys2 });

    // 5) 캡처 PNG 에 셋 다 찍힘
    const shot = await captureAndRead();
    if (!shot.img) { check('주석 캡처 PNG', false, 'no file'); return; }
    const at = (x, y) => pixel(shot.img, Math.round(x * DPR), Math.round(y * DPR));
    const mid = { x: (A0.x + A1.x) / 2, y: (A0.y + A1.y) / 2 };
    const len = Math.hypot(A1.x - A0.x, A1.y - A0.y);
    const ux = (A1.x - A0.x) / len;
    const uy = (A1.y - A0.y) / len;
    const side = { x: mid.x - uy * 20, y: mid.y + ux * 20 };       // 몸통에서 옆으로 20px
    const nearTip = { x: A1.x - ux * 6, y: A1.y - uy * 6 };         // 머리 끝에서 6px 안쪽
    check('캡처 PNG: 화살표 몸통·머리는 빨강, 옆은 바탕 그대로', red(at(mid.x, mid.y)) && red(at(nearTip.x, nearTip.y)) && sameRgb(at(side.x, side.y), BANNER),
      `mid=${at(mid.x, mid.y)} tip=${at(nearTip.x, nearTip.y)} side=${at(side.x, side.y)}`);
    const ring = at(B1.x, B1.y - 13);
    check('캡처 PNG: 번호 배지는 빨간 원에 흰 테두리', red(at(B1.x - 8, B1.y + 6)) && ring[0] > 200 && ring[1] > 200 && ring[2] > 200,
      `fill=${at(B1.x - 8, B1.y + 6)} ring=${ring}`);
    const L = lb.last;
    check('캡처 PNG: 글상자는 빨간 바탕, 바깥은 그대로', sameRgb(at(L.x + 3, L.y + L.h / 2), NOTE_RED) && sameRgb(at(L.x - 6, L.y + L.h / 2), BANNER),
      `in=${at(L.x + 3, L.y + L.h / 2)} out=${at(L.x - 6, L.y + L.h / 2)} ${fmt(L)}`);
    await sleep(900);
  },

  /* 그린 것 고르기·옮기기·크기·지우기: 테두리를 끌어 옮김, 핸들로 크기, 화살표 끝, Delete, Esc 는 고르기만, 글상자 다시 쓰기, 가리기 옮김 */
  async grab() {
    const grow = (r, d) => ({ x: r.x - d, y: r.y - d, w: r.w + 2 * d, h: r.h + 2 * d });
    await freshPage();
    await activate();

    // 1) 강조를 테두리에서 끌면 옮겨지고 골라짐 (8방향 핸들)
    await key('7');
    const r = await rectMain('#flowSecret');
    await click(center(r).x, center(r).y);
    const d0 = grow((await notesNow())[0].view, 3); // 요소를 감싼 강조는 바깥으로 3px
    await drag(d0.x + 1, d0.y + d0.h / 2, d0.x + 61, d0.y + d0.h / 2 + 40);
    const n1 = (await notesNow())[0];
    const hs1 = await handlesNow();
    check('강조를 테두리에서 끌면 옮겨짐 (+60, +40)', near(n1.view, { x: d0.x + 60, y: d0.y + 40, w: d0.w, h: d0.h }), `${fmt(n1.view)} 기대 ${fmt({ x: d0.x + 60, y: d0.y + 40, w: d0.w, h: d0.h })}`);
    check('옮긴 강조가 골라지고 8방향 핸들이 그 둘레에 보임', (await selNow()) === 'box' && hs1.filter((h) => HANDLE_IDS.includes(h.id)).length === 8 &&
      ptNear(hs1.find((h) => h.id === 'nw'), { x: d0.x + 60, y: d0.y + 40 }, 1), JSON.stringify(hs1.map((h) => h.id)));

    // 2) 모서리 핸들로 크기
    const se = hs1.find((h) => h.id === 'se');
    await drag(se.x, se.y, se.x + 30, se.y + 20);
    const n2 = (await notesNow())[0];
    check('고른 강조의 모서리 핸들을 끌면 크기가 바뀜 (+30, +20)', Math.abs(n2.view.w - (d0.w + 30)) < 1.5 && Math.abs(n2.view.h - (d0.h + 20)) < 1.5 && ptNear(n2.view, n1.view),
      `${fmt(n2.view)} (전 ${fmt(n1.view)})`);

    // 3) Ctrl+Z 두 번 → 처음처럼 요소를 감쌈
    await key('z', CTRL);
    await key('z', CTRL);
    const n3 = (await notesNow())[0];
    check('Ctrl+Z 두 번으로 크기·자리가 처음대로 (다시 요소를 따라 감쌈)', n3.el && !n3.sized && near(grow(n3.view, 3), d0), `${fmt(grow(n3.view, 3))} vs ${fmt(d0)}`);

    // 4) 안쪽을 누르면 잡지 않고 지금처럼 요소를 고른다 → 강조가 하나 더
    await click(center(r).x, center(r).y);
    check('테두리만 잡힘: 강조 안쪽을 누르면 요소 강조가 하나 더 생김', (await notesNow()).length === 2, (await notesNow()).length);
    await key('z', CTRL);

    // 5) 화살표: 몸통을 눌러 고르면 두 끝 핸들, 머리 핸들을 끌면 머리만 옮겨짐
    await key('9');
    const b = await rectMain('#banner');
    const T = { x: 200, y: b.y + 100 };
    const H = { x: 400, y: b.y + 30 };
    await drag(T.x, T.y, H.x, H.y);
    await click((T.x + H.x) / 2, (T.y + H.y) / 2);
    const hs2 = await handlesNow();
    const headH = hs2.find((h) => h.id === 'head');
    check('화살표를 누르면 골라지고 두 끝에 핸들', (await selNow()) === 'arrow' && hs2.length === 2 && ptNear(headH, H, 1) && ptNear(hs2.find((h) => h.id === 'tail'), T, 1),
      JSON.stringify(hs2));
    const H2 = { x: 520, y: b.y + 80 };
    await drag(headH.x, headH.y, H2.x, H2.y);
    const ar = (await notesNow()).find((n) => n.kind === 'arrow');
    const ae = arrowEndsOf(ar);
    check('머리 핸들을 끌면 머리만 옮겨짐', ptNear(ae.head, H2) && ptNear(ae.tail, T), `tail=${fmtPt(ae.tail)} head=${fmtPt(ae.head)}`);

    // 6) 방향키로 1px·Shift 10px 옮기기, Ctrl+Z 한 번에 묶여 풀림
    const before = arrowEndsOf((await notesNow()).find((n) => n.kind === 'arrow'));
    await key('ArrowRight');
    await key('ArrowRight', SHIFT);
    const moved = arrowEndsOf((await notesNow()).find((n) => n.kind === 'arrow'));
    await key('z', CTRL);
    const back = arrowEndsOf((await notesNow()).find((n) => n.kind === 'arrow'));
    check('고른 화살표를 방향키로 옮김 (1px + Shift 10px), Ctrl+Z 한 번에 되돌림',
      Math.abs(moved.head.x - before.head.x - 11) < 0.6 && ptNear(back.head, before.head, 0.6) && ptNear(back.tail, before.tail, 0.6),
      `before=${fmtPt(before.head)} moved=${fmtPt(moved.head)} back=${fmtPt(back.head)}`);

    // 7) Delete 로 지우고 Ctrl+Z 로 되살림. Esc 는 고르기만 풀고, 한 번 더 누르면 닫힘
    await key('0');
    const P = { x: 760, y: b.y + 60 };
    await click(P.x, P.y);
    await click(P.x, P.y); // 그린 번호를 누르면 골라진다 (새 번호가 생기지 않음)
    const one = (await notesNow()).filter((n) => n.kind === 'badge').length;
    const selB = await selNow();
    await key('Delete');
    const gone = (await notesNow()).filter((n) => n.kind === 'badge').length;
    await key('z', CTRL);
    const again = (await notesNow()).filter((n) => n.kind === 'badge').length;
    check('번호를 누르면 골라지고(새로 생기지 않음) Delete 로 지움, Ctrl+Z 로 되살림', one === 1 && selB === 'badge' && gone === 0 && again === 1, { one, selB, gone, again });
    await click(P.x, P.y);
    await key('Escape');
    const stillOn = await iso('window.__cleanShot.state.active && !window.__cleanShot.state.sel');
    check('고른 것이 있을 때 Esc 는 고르기만 풀고 피커는 켜진 채', stillOn);

    // 8) 고른 글상자를 한 번 더 누르면 글을 고침, Ctrl+Z 로 이전 글
    await key('t');
    const Lp = { x: 1000, y: b.y + 30 };
    await click(Lp.x, Lp.y);
    await cdp.send('Input.insertText', { text: '처음' }, pageS);
    await key('Enter');
    let lb = (await notesNow()).find((n) => n.kind === 'label');
    const lc = { x: lb.view.x + lb.view.w / 2, y: lb.view.y + lb.view.h / 2 };
    await click(lc.x, lc.y);            // 고르기
    const editA = await iso('!!window.__cleanShot.state.noteEdit');
    await click(lc.x, lc.y);            // 한 번 더 → 고치기
    const editB = await iso('!!window.__cleanShot.state.noteEdit');
    await cdp.send('Input.insertText', { text: ' 다음' }, pageS);
    await key('Escape');                 // Esc 도 쓰기를 끝낸다 (글은 남김)
    lb = (await notesNow()).find((n) => n.kind === 'label');
    const t1 = lb.text;
    await key('z', CTRL);
    const t2 = (await notesNow()).find((n) => n.kind === 'label').text;
    check('고른 글상자를 한 번 더 누르면 고쳐 쓰고(Esc 로 끝내도 글은 남음), Ctrl+Z 로 이전 글', !editA && editB && t1 === '처음 다음' && t2 === '처음', { editA, editB, t1, t2 });
    // 빈 글상자는 남지 않는다
    await click(Lp.x, Lp.y + 200);
    await key('Escape');
    check('아무것도 쓰지 않은 글상자는 없어짐', (await notesNow()).filter((n) => n.kind === 'label').length === 1);
    await key('Escape');
    await key('Escape');
    check('작업이 있으면 Esc 를 두 번 눌러야 닫힘 (실수 방지)', !(await iso('window.__cleanShot.state.active')));

    // 9) 가리기 박스를 끌어 옮기면 캡처 PNG 의 새 자리가 검정, 원래 자리는 그대로. 고른 표시(점선)는 찍히지 않음
    await sleep(300);
    await activate();
    await key('5');
    const fsr = await rectMain('#fixedSecret');
    await click(center(fsr).x, center(fsr).y);
    await drag(center(fsr).x, center(fsr).y, center(fsr).x - 400, center(fsr).y);
    const mv = (await masks())[0];
    const selbox = await uiRect('.selbox');
    check('가리기 박스를 끌어 옮김 (-400)', near(mv, { x: fsr.x - 400, y: fsr.y, w: fsr.w, h: fsr.h }), `${fmt(mv)} vs ${fmt({ x: fsr.x - 400, y: fsr.y, w: fsr.w, h: fsr.h })}`);
    const shot = await captureAndRead();
    if (!shot.img) { check('옮긴 가리기 캡처 PNG', false, 'no file'); return; }
    const black = blackRatio(shot.img, ...Object.values(scaled(mv)));
    const orig = pixel(shot.img, Math.round((fsr.x + fsr.w - 6) * DPR), Math.round((fsr.y + fsr.h - 6) * DPR)); // 글자 없는 모서리
    const dash = pixel(shot.img, Math.round((selbox.x - 4) * DPR), Math.round((selbox.y + selbox.h / 2) * DPR));
    check('캡처 PNG: 옮긴 자리가 검정이고 원래 자리는 빨강 그대로', black > 0.999 && orig[0] > 200 && orig[1] < 40, `black=${black.toFixed(4)} orig=${orig}`);
    check('캡처 PNG: 고른 표시(파란 점선)는 찍히지 않음', sameRgb(dash, [200, 200, 200]), `${dash} at ${fmt(selbox)}`);
    await sleep(900);
  },

  /* 전체 페이지 캡처에 주석: 이음매에 걸친 강조에 가짜 줄이 없음, 아래쪽 번호는 제자리에 한 번, 머리글 안 강조는 첫 장에만,
     스포트라이트는 구멍이 없는 장도 어둡게 */
  async fullPageNotes() {
    await freshPage(FULL_URL());
    const L = await fullLayout();
    await activate();
    // 머리글 안 요소 강조 (첫 장에만 나와야 한다)
    await key('7');
    const hs = await rectMain('#hdrSecret');
    await click(center(hs).x, center(hs).y);
    // 툴바를 위로 옮기고, 첫 장과 둘째 장의 이음매(문서 y = 화면 높이 - 1)에 걸친 강조를 끈다
    await key('Tab');
    await main('scrollTo(0, 100)');
    await sleep(200);
    const vh = L.vh;
    await drag(900, vh - 160, 1100, vh - 60, SHIFT);
    const seam = { x: 900, y: vh - 60, w: 200, h: 100 }; // 문서 좌표
    // 아래쪽 띠 30 위에 번호
    await key('0');
    await main(`document.getElementById('band30').scrollIntoView({ block: 'center' })`);
    await sleep(200);
    const b30 = await rectMain('#band30');
    const sy30 = await main('scrollY');
    await click(600, b30.y + 50);
    const badgeDoc = { x: 600, y: b30.y + 50 + sy30 };
    await main('scrollTo(0, 0)');
    await sleep(200);
    const nn = await notesNow();
    check('전체 페이지 주석 준비: 강조 2개와 번호 1개', nn.filter((n) => n.kind === 'box').length === 2 && nn.filter((n) => n.kind === 'badge').length === 1, nn.map((n) => n.kind));

    const shot = await fullShot(() => key('Enter', SHIFT));
    if (!shot.img) { check('주석 넣은 전체 페이지 PNG', false, `파일 없음 ${JSON.stringify(shot.toasts)}`); return; }
    const img = shot.img;
    const at = (x, y) => pixel(img, Math.round(x * DPR), Math.round(y * DPR));
    const exp = fullExpect(L);
    check('전체 페이지 안내에 "주석은 넣지 않습니다" 류 문구가 없음', !shot.toasts.some((t) => /넣지 않습니다/.test(t)), shot.toasts);

    // 이음매에 걸친 강조: 안쪽 세로줄에는 위·아래 테두리 말고 빨간 줄이 없다 (잘린 자리에 가짜 테두리를 긋지 않음)
    const inside = columnErrors(img, seam.x + 100, DPR, (y) => {
      if (y >= seam.y - 2 && y < seam.y + 5) return null;
      if (y >= seam.y + seam.h - 5 && y < seam.y + seam.h + 2) return null;
      return exp(y);
    });
    check('이음매에 걸친 강조: 안쪽 세로줄 전체가 문서와 같음 (이음매에 가짜 테두리 없음)', inside.length === 0, inside.slice(0, 4));
    const edge = columnErrors(img, seam.x + 1, DPR, (y) => (y >= seam.y + 6 && y < seam.y + seam.h - 6 ? NOTE_RED : null));
    check('이음매에 걸친 강조: 왼쪽 테두리가 이음매를 지나 끊기지 않음', edge.length === 0, edge.slice(0, 4));
    check('이음매에 걸친 강조: 위·아래 테두리가 문서 자리에', sameRgb(at(seam.x + 100, seam.y + 1), NOTE_RED) && sameRgb(at(seam.x + 100, seam.y + seam.h - 2), NOTE_RED),
      [at(seam.x + 100, seam.y + 1), at(seam.x + 100, seam.y + seam.h - 2)]);

    // 아래쪽 번호: 제자리에 한 번
    const fill = at(badgeDoc.x - 8, badgeDoc.y + 6);
    check('아래쪽 번호: 문서 제자리에 찍힘', fill[0] > 200 && fill[1] < 110 && fill[2] < 110, `${fill} at ${fmtPt(badgeDoc)}`);
    const colB = columnErrors(img, badgeDoc.x - 8, DPR, (y) => (Math.abs(y - badgeDoc.y) < 19 ? null : exp(y)));
    check('아래쪽 번호: 다른 장에 되풀이되지 않음 (그 세로줄 나머지가 문서와 같음)', colB.length === 0, colB.slice(0, 4));

    // 머리글 안 강조: 맨 위에 한 번, 아래 장들에는 없음
    check('머리글 안 요소 강조: 맨 위에 찍힘', sameRgb(at(hs.x - 2, hs.y + hs.h / 2), NOTE_RED), at(hs.x - 2, hs.y + hs.h / 2));
    // 이 세로줄은 페이지의 빨간 #deep 도 지난다 (가리지 않았으므로 빨강 그대로)
    const colH = columnErrors(img, hs.x - 2, DPR, (y) => (y >= L.deep.y && y < L.deep.y + L.deep.h ? [255, 0, 0] : exp(y)));
    check('머리글 안 요소 강조: 다음 장들에 되풀이되지 않음', colH.length === 0, colH.slice(0, 4));
    await sleep(900);

    // 스포트라이트: 구멍(띠 5)만 밝고, 구멍이 없는 장(띠 25)도 어둡게
    await freshPage(FULL_URL());
    const L2 = await fullLayout();
    await activate();
    await key('8');
    const b5 = await rectMain('#band5');
    await click(1000, b5.y + 50);
    const shot2 = await fullShot(() => key('Enter', SHIFT));
    if (!shot2.img) { check('스포트라이트 전체 페이지 PNG', false, `파일 없음 ${JSON.stringify(shot2.toasts)}`); return; }
    const at2 = (x, y) => pixel(shot2.img, Math.round(x * DPR), Math.round(y * DPR));
    const half = (got, c) => !!got && got.slice(0, 3).every((v, i) => Math.abs(v - c[i] / 2) <= 3);
    const in5 = at2(1000, L2.bands[5].y + 50);
    const out25 = at2(1000, L2.bands[25].y + 50);
    const out1 = at2(1000, L2.bands[1].y + 50);
    check('전체 페이지 스포트라이트: 구멍은 그대로, 같은 장 바깥(띠 1)과 구멍이 없는 장(띠 25)은 어둡게',
      sameRgb(in5, L2.bands[5].c) && half(out1, L2.bands[1].c) && half(out25, L2.bands[25].c),
      { in5, c5: L2.bands[5].c, out1, c1: L2.bands[1].c, out25, c25: L2.bands[25].c });
    await sleep(900);
  },

  /* 저장 설정: JPEG·WebP(가리기는 그대로), 크기 1배·2배, 파일 이름 양식, 주소·시각 띠(? 뒤 뺌), 저장 위치 묻기, 복사는 늘 PNG */
  async output() {
    const setOut = (v) => sw(`chrome.storage.sync.set(${JSON.stringify(v)}).then(() => true)`);
    const T = DPR === 1 ? 2 : 1; // 화면 배율과 다른 크기
    const waitToast = async (re) => {
      let t = '';
      for (let i = 0; i < 200 && !re.test(t); i++) { t = await toastText().catch(() => ''); await sleep(25); }
      return t;
    };

    // 1) JPEG: 가리기는 그대로 검정, 가리지 않은 빨강은 빨강
    await freshPage();
    const { w: vw, h: vh } = await clientSize(); // 보이는 화면 캡처는 기본으로 스크롤 막대를 뺀다
    await activate();
    await setOut({ outFormat: 'jpeg' });
    await key('5');
    const r = await rectMain('#fixedSecret');
    await click(center(r).x, center(r).y);
    const rc = await rectShadow('#closedHost', 'closedInner', true);
    let before = new Set(listFiles());
    await key('Enter');
    let file = await waitNewFile(before);
    const jpg = !!file && /\.jpg$/.test(file) && fs.readFileSync(file).subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
    const ji = jpg ? await imageInfo(file, [scaled(r, 2 * DPR), scaled({ x: rc.x + 4, y: rc.y + 24, w: 40, h: 12 }, 0)]) : null;
    check('JPEG: .jpg 파일, 크기는 화면 그대로, 가린 자리는 검정·가리지 않은 빨강은 그대로',
      jpg && ji.w === Math.round(vw * DPR) && ji.probes[0].dark > 0.98 && ji.probes[1].avg[0] > 200 && ji.probes[1].avg[1] < 60,
      file ? `${path.basename(file)} ${ji ? `${ji.w}x${ji.h} ${JSON.stringify(ji.probes)}` : ''}` : 'no file');
    await sleep(900);

    // 2) WebP
    await freshPage();
    await activate();
    await setOut({ outFormat: 'webp' });
    before = new Set(listFiles());
    await key('Enter');
    file = await waitNewFile(before);
    const head = file ? fs.readFileSync(file).subarray(0, 12) : null;
    const webp = !!file && /\.webp$/.test(file) && head.subarray(0, 4).toString() === 'RIFF' && head.subarray(8, 12).toString() === 'WEBP';
    const wi = webp ? await imageInfo(file) : null;
    check('WebP: .webp 파일(RIFF·WEBP), 크기는 화면 그대로', webp && wi.w === Math.round(vw * DPR), file ? `${path.basename(file)} ${wi ? `${wi.w}x${wi.h}` : ''}` : 'no file');
    await sleep(900);

    // 3) 크기: 화면 배율과 다른 배율로. 가리기도 그 배율 자리에 검정
    await freshPage();
    await activate();
    await setOut({ outScale: String(T) });
    await key('5');
    await click(center(r).x, center(r).y);
    before = new Set(listFiles());
    await key('Enter');
    file = await waitNewFile(before, /\.png$/);
    const si = file ? decodePng(fs.readFileSync(file)) : null;
    const sb = si ? blackRatio(si, r.x * T + 2, r.y * T + 2, r.w * T - 4, r.h * T - 4) : 0;
    check(`크기 ${T}배: PNG = 화면 CSS 크기 × ${T}, 가리기도 그 자리에 검정`,
      !!si && si.width === Math.round(vw * T) && Math.abs(si.height - vh * T) <= 1 && sb > 0.99,
      si ? `${si.width}x${si.height} (CSS ${vw}x${vh}) black=${sb.toFixed(4)}` : 'no file');
    await sleep(900);

    // 4) 파일 이름 양식: 폴더·날짜·제목 칸, 제목의 쓸 수 없는 글자와 / 는 _ 로
    await freshPage();
    await activate();
    await setOut({ nameTemplate: 'shots/{date}/{title}-{time}' });
    await main(`document.title = ${JSON.stringify('a<b>:c?"d|e*/f')}; true`);
    before = new Set(listFiles());
    await key('Enter');
    file = await waitNewFile(before);
    const rel = file ? path.relative(DL, file) : '';
    check('파일 이름 양식: shots/날짜/제목-시각, 제목의 쓸 수 없는 글자·/ 는 _ 로', /^shots[\\/]\d{8}[\\/]a_b__c__d_e__f-\d{6}\.png$/.test(rel), rel || 'no file');
    await sleep(900);

    // 5) 주소·시각 띠: 그림 아래에 덧붙이고(화면은 가리지 않음), 주소에 ? 뒤·# 뒤가 없음
    await freshPage(`http://127.0.0.1:${WEB}/main.html?token=SECRET#frag`);
    await activate();
    await setOut({ stamp: true });
    await sw(`(() => { if (!self.__origAddStamp) self.__origAddStamp = addStamp; self.__stamps = []; addStamp = (c, f, t) => { self.__stamps.push(t); return self.__origAddStamp(c, f, t); }; return true; })()`);
    try {
      before = new Set(listFiles());
      await key('Enter');
      file = await waitNewFile(before, /\.png$/);
      const img = file ? decodePng(fs.readFileSync(file)) : null;
      const stripH = Math.round(26 * DPR);
      const st = await sw('self.__stamps');
      let light = 0;
      let total = 0;
      if (img) {
        for (let y = img.height - stripH; y < img.height; y++) {
          for (let x = 0; x < img.width; x += 2) { const p = pixel(img, x, y); total++; if (p[0] > 180 && p[1] > 180 && p[2] > 180) light++; }
        }
      }
      check('주소·시각 띠: 그림 아래에 덧붙임(높이 = 화면 + 26px × 배율), 화면 부분은 그대로, 띠에 글자가 있음',
        !!img && img.height === Math.round(vh * DPR) + stripH && sameRgb(pixel(img, 2, img.height - 2), [28, 28, 31]) &&
          sameRgb(pixel(img, Math.round(5 * DPR), Math.round(5 * DPR)), [200, 200, 200]) && light / total > 0.005,
        img ? `${img.width}x${img.height} 글자 픽셀 ${(100 * light / total).toFixed(2)}%` : 'no file');
      check('주소·시각 띠의 주소에 ? 뒤(토큰)와 # 뒤가 없고, 시각에 시간대가 있음',
        Array.isArray(st) && st.length === 1 && st[0].url === `http://127.0.0.1:${WEB}/main.html` && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d \(UTC[+-]\d\d:\d\d\)$/.test(st[0].when),
        JSON.stringify(st));
    } finally {
      await sw(`(() => { if (self.__origAddStamp) addStamp = self.__origAddStamp; return true; })()`);
    }
    await sleep(900);

    // 6) 저장 위치 묻기: 헤드리스는 저장 위치 창을 바로 닫는다(USER_CANCELED) → 저장하지 않고 알림, 정리한 상태는 그대로
    await freshPage();
    await activate();
    await setOut({ askWhere: true });
    await key('5');
    await click(center(r).x, center(r).y);
    before = new Set(listFiles());
    await key('Enter');
    const t6 = await waitToast(/저장하지 않았습니다|저장했습니다|실패/);
    await sleep(700);
    const got = listFiles().filter((f) => !before.has(f));
    const keep = await iso('!!(window.__cleanShot.state.active && !window.__cleanShot.state.busy && window.__cleanShot.state.masks.length === 1)');
    check('저장 위치 묻기: 창을 닫으면 저장하지 않고(대신 받기도 안 함) 알림, 정리한 상태는 그대로',
      /저장 위치 창을 닫아 저장하지 않았습니다/.test(t6) && got.length === 0 && keep, `${t6} files=${got.length} keep=${keep}`);
    await closePicker();
    const decided = await sw(`(async () => { const id = await chrome.downloads.download({ url: 'data:text/plain,hi', filename: 'cleanshot/decide.txt', saveAs: false }); return downloadDecision(id, 5000); })()`);
    check('저장 위치가 정해지면 그 경로를 받음 (같은 기다리기, 창 없이)', !!decided && /decide\.txt$/.test(decided.filename || ''), JSON.stringify(decided));
    await sleep(600);

    // 7) 복사: 형식(JPEG)과 상관없이 PNG, 크기 설정은 따름
    const ORIGIN = `http://127.0.0.1:${WEB}`;
    await freshPage();
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }, pageS);
    await cdp.send('Browser.grantPermissions', { origin: ORIGIN, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
    try {
      await activate();
      await setOut({ outFormat: 'jpeg', outScale: String(T) });
      before = new Set(listFiles());
      await key('c');
      await waitToast(/클립보드에 복사했습니다|복사하지 못했습니다|복사 실패/);
      await sleep(300);
      const clip = await main(`(async () => {
        const items = await navigator.clipboard.read();
        const it = items.find((x) => x.types.includes('image/png'));
        if (!it) return { types: items.map((x) => x.types) };
        const bmp = await createImageBitmap(await it.getType('image/png'));
        return { w: bmp.width, h: bmp.height };
      })()`);
      check(`복사: 형식(JPEG)과 상관없이 PNG, 크기 설정(${T}배)은 따름, 파일은 만들지 않음`,
        !!clip && clip.w === Math.round(vw * T) && listFiles().filter((f) => !before.has(f)).length === 0, JSON.stringify(clip));
    } finally {
      await cdp.send('Browser.resetPermissions', {}).catch(() => {});
      await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false }, pageS).catch(() => {});
      await sleep(300);
    }
  },

  /* 전체 페이지도 저장 설정의 크기를 따른다 (이어 붙인 뒤 한 번에 바꾼다) */
  async outputFull() {
    await freshPage(FULL_URL());
    const L = await fullLayout();
    const T = DPR === 1 ? 2 : 1;
    await activate();
    await sw(`chrome.storage.sync.set({ outScale: '${T}' }).then(() => true)`);
    const shot = await fullShot(() => key('Enter', SHIFT));
    if (!shot.img) { check(`전체 페이지 크기 ${T}배: PNG 저장`, false, `파일 없음 ${JSON.stringify(shot.toasts)}`); return; }
    const img = shot.img;
    check(`전체 페이지 크기 ${T}배: PNG = 문서 CSS 크기 × ${T}`, Math.abs(img.width - L.W * T) <= 1 && Math.abs(img.height - L.H * T) <= 1,
      `${img.width}x${img.height} 기대 ${L.W * T}x${L.H * T}`);
    const close = (p, c) => !!p && c.every((v, k) => Math.abs(p[k] - v) <= 2);
    const at = (x, y) => pixel(img, Math.round(x * T), Math.round(y * T));
    // 띠 가운데에서 보되, 고정 머리글(위 50px)·바닥글(아래 40px) 자리와 그 경계는 피한다
    const mid = (b) => Math.min(Math.max(b.y + b.h / 2, 60), L.H - 50);
    const bad = L.bands.filter((b) => !close(at(1000, mid(b)), b.c)).map((b) => ({ y: mid(b), want: b.c, got: at(1000, mid(b)) }));
    check(`전체 페이지 크기 ${T}배: 띠마다 제자리 색, 머리글·바닥글은 맨 위·맨 아래`, bad.length === 0 && close(at(1000, 25), HDR) && close(at(1000, L.H - 20), FTR),
      bad.length ? bad.slice(0, 3) : `띠 ${L.bands.length}개`);
    await sleep(900);
  },

  /* 설정 화면: 툴바 "설정" 단추로 열림, 기본값·미리 보기, 고르면 바로 저장, 모르는 칸 경고, 기본값 단추 */
  async optionsPage() {
    const extId = await sw('chrome.runtime.id');
    await freshPage();
    await activate();
    const ob = await uiRect('.opts');
    await click(center(ob).x, center(ob).y);
    let opt = null;
    for (let i = 0; i < 50 && !opt; i++) {
      const { targetInfos } = await cdp.send('Target.getTargets');
      opt = targetInfos.find((t) => t.type === 'page' && t.url.startsWith(`chrome-extension://${extId}/options.html`));
      if (!opt) await sleep(100);
    }
    check('툴바의 "설정" 단추로 설정 화면이 열리고 피커는 켜진 채', !!opt && (await iso('window.__cleanShot.state.active')), opt ? opt.url : 'no options page');
    if (!opt) return;
    const s = (await cdp.send('Target.attachToTarget', { targetId: opt.targetId, flatten: true })).sessionId;
    try {
      await cdp.send('Runtime.enable', {}, s);
      const page = (expr) => evalIn(s, expr);
      for (let i = 0; i < 50; i++) {
        if (await page(`document.readyState === 'complete' && !!document.querySelector('input[name=outFormat]:checked')`).catch(() => false)) break;
        await sleep(100);
      }
      const init = await page(`({ f: document.querySelector('input[name=outFormat]:checked').value, s: document.querySelector('input[name=outScale]:checked').value,
        n: document.getElementById('nameTemplate').value, preview: document.getElementById('namePreview').textContent,
        hs: document.getElementById('hideScrollbars').checked, ka: document.getElementById('keepAfter').checked })`);
      check('설정 화면: 기본값(PNG·화면 그대로·기본 양식·스크롤 막대 빼기 켬·이어서 찍기 끔)과 파일 이름 미리 보기',
        init.f === 'png' && init.s === 'device' && init.n === 'cleanshot/{host}-{date}-{time}' && init.hs === true && init.ka === false && /cleanshot\/example\.com-\d{8}-\d{6}\.png/.test(init.preview), JSON.stringify(init));
      await page(`(() => {
        document.querySelector('input[name=outFormat][value=webp]').click();
        document.querySelector('input[name=outScale][value="1"]').click();
        document.getElementById('stamp').click();
        const n = document.getElementById('nameTemplate');
        n.value = 'x/{nope}';
        n.dispatchEvent(new Event('change'));
        return true;
      })()`);
      await sleep(400);
      const stored = await sw(`chrome.storage.sync.get(${JSON.stringify(OUT_KEYS)})`);
      const view = await page(`({ preview: document.getElementById('namePreview').textContent, warn: document.getElementById('nameWarn').hidden ? '' : document.getElementById('nameWarn').textContent })`);
      check('설정 화면: 고르면 바로 저장되고, 미리 보기는 그 형식의 확장자', stored.outFormat === 'webp' && stored.outScale === '1' && stored.stamp === true && stored.nameTemplate === 'x/{nope}' &&
        /x\/\{nope\}\.webp/.test(view.preview), JSON.stringify({ stored, preview: view.preview }));
      check('설정 화면: 모르는 칸과 이름이 겹치기 쉬운 양식을 알려 줌', /\{nope\}/.test(view.warn) && /겹치기 쉽습니다/.test(view.warn), view.warn);
      await page(`document.getElementById('nameReset').click(); true`);
      await sleep(300);
      const reset = await sw(`chrome.storage.sync.get('nameTemplate')`);
      check('설정 화면: "기본값" 단추로 파일 이름 양식을 되돌림', reset.nameTemplate === 'cleanshot/{host}-{date}-{time}', JSON.stringify(reset));
    } finally {
      await cdp.send('Target.closeTarget', { targetId: opt.targetId }).catch(() => {});
      await cdp.send('Target.activateTarget', { targetId: pageTargetId }).catch(() => {});
      await sleep(300);
    }
    await closePicker();
  },

  /* 작업 흐름: Esc 실수 방지(정리한 것이 있으면 두 번), 찍고 계속(연속 캡처), Space 를 누른 채 페이지 조작, 스크롤 막대 빼기 */
  async workflow() {
    const waitToast = async (re, n = 200) => {
      let t = '';
      for (let i = 0; i < n && !re.test(t); i++) { t = await toastText().catch(() => ''); await sleep(25); }
      return t;
    };
    const active = () => iso('!!(window.__cleanShot && window.__cleanShot.state.active)').catch(() => false);

    // 1) Esc: 정리한 것이 없으면 한 번에 닫힘
    await freshPage();
    await activate();
    await key('Escape');
    check('정리한 것이 없으면 Esc 한 번에 닫힘', !(await active()));

    // 2) 정리한 것이 있으면 한 번은 알림만, 곧바로 한 번 더 누르면 모두 되돌리고 닫힘
    await activate();
    await key('1');
    const bn = await rectMain('#banner');
    await click(center(bn).x, center(bn).y);
    await key('Escape');
    const t1 = await waitToast(/한 번 더/);
    const on1 = await active();
    const hidden1 = await main(`document.getElementById('banner').style.visibility`);
    await key('Escape');
    await sleep(150);
    const on2 = await active();
    const hidden2 = await main(`document.getElementById('banner').getAttribute('style')`);
    check('정리한 것이 있으면 Esc 한 번은 알림만(그대로 둠), 한 번 더 누르면 모두 되돌리고 닫힘',
      on1 && hidden1 === 'hidden' && /작업 1개를 모두 되돌리고 닫으려면 Esc 를 한 번 더/.test(t1) && !on2 && hidden2 === null, { t1, on1, hidden1, on2, hidden2 });

    // 3) 두 번째 Esc 가 늦으면(2.5초 넘게) 다시 알림만
    await activate();
    await key('1');
    await click(center(bn).x, center(bn).y);
    await key('Escape');
    await sleep(2800);
    await key('Escape');
    const on3 = await active();
    await key('Escape');
    const on4 = await active();
    check('두 번째 Esc 가 2.5초를 넘기면 다시 알림만, 곧바로 한 번 더 누르면 닫힘', on3 && !on4, { on3, on4 });

    // 4) 찍고 계속: 툴바 단추로 켜면 저장한 뒤에도 정리한 상태가 남고 이어서 또 찍을 수 있음
    await activate();
    const kb = await uiRect('.keep');
    await click(center(kb).x, center(kb).y);
    const label = await iso(`${UI}.querySelector('.keep').textContent`);
    const stored = await sw(`chrome.storage.sync.get('keepAfter')`);
    await key('5');
    const fsr = await rectMain('#fixedSecret');
    await click(center(fsr).x, center(fsr).y);
    let before = new Set(listFiles());
    await key('Enter');
    const f1 = await waitNewFile(before);
    const t4 = await waitToast(/이어서 찍을 수 있습니다/);
    await sleep(900);
    const kept = await iso('!!(window.__cleanShot.state.active && window.__cleanShot.state.masks.length === 1 && window.__cleanShot.state.history.length === 1)');
    before = new Set(listFiles());
    await key('Enter');
    const f2 = await waitNewFile(before);
    const img2 = f2 ? decodePng(fs.readFileSync(f2)) : null;
    const br2 = img2 ? blackRatio(img2, ...Object.values(scaled(fsr))) : 0;
    check('찍고 계속: 툴바 단추로 켜면(설정에 남음) 저장한 뒤에도 정리한 상태가 남고, 이어서 찍은 그림에도 가리기',
      label === '찍고 계속' && stored.keepAfter === true && !!f1 && kept && /이어서 찍을 수 있습니다/.test(t4) && !!f2 && br2 > 0.999,
      { label, stored, f1: !!f1, kept, t4, f2: !!f2, black: br2.toFixed(4) });
    check('찍고 계속에서도 닫으면 모두 되돌림', (await closePicker()) && (await main(`document.getElementById('fixedSecret').getAttribute('style')`)) === null);
    await sleep(600);

    // 5) Space 를 누른 채 누르면 페이지가 클릭을 받고(메뉴가 열림), 떼면 다시 막음. 연 메뉴는 Enter 로 찍힘
    await freshPage();
    await activate();
    await key('3'); // 클릭만으로는 아무것도 하지 않는 도구 (기본 도구 지우기는 단추를 숨겨 버린다)
    const dd = await rectMain('#dd');
    await click(center(dd).x, center(dd).y);
    const blocked = await main(`({ clicks: window.__ddClicks, open: !document.getElementById('ddMenu').hidden })`);
    await keyDown(' ');
    const during = await iso(`({ pass: !!window.__cleanShot.state.pass, cursor: document.getElementById('__cleanshot_cursor__') ? document.getElementById('__cleanshot_cursor__').textContent : null })`);
    const xoDuring = await main(`document.getElementById('xoFrame').style.pointerEvents`);
    await click(center(dd).x, center(dd).y);
    await keyUp(' ');
    const after = await main(`({ clicks: window.__ddClicks, open: !document.getElementById('ddMenu').hidden, y: scrollY })`);
    const passAfter = await iso('!!window.__cleanShot.state.pass');
    const xoAfter = await main(`document.getElementById('xoFrame').style.pointerEvents`);
    check('Space 를 누르지 않으면 페이지 클릭을 막음', blocked.clicks === 0 && !blocked.open, blocked);
    check('Space 를 누르는 동안 페이지가 클릭을 받아 메뉴가 열리고(페이지는 스크롤되지 않음), 도구 커서·다른 출처 iframe 막기를 풂',
      during.pass && during.cursor === '' && xoDuring === '' && after.clicks === 1 && after.open && after.y === 0, { during, xoDuring, after });
    check('Space 를 떼면 다시 막음 (iframe 막기·도구 커서 되돌림)', !passAfter && xoAfter === 'none', { passAfter, xoAfter });
    const mr = await rectMain('#ddMenu');
    before = new Set(listFiles());
    await key('Enter');
    const f5 = await waitNewFile(before, /\.png$/);
    const img5 = f5 ? decodePng(fs.readFileSync(f5)) : null;
    const px5 = img5 ? pixel(img5, Math.round((mr.x + mr.w / 2) * DPR), Math.round((mr.y + mr.h / 2) * DPR)) : null;
    check('연 메뉴는 Enter 로 찍어도 닫히지 않고 그림에 남음', !!px5 && sameRgb(px5, [255, 128, 0]), px5);
    await sleep(900);

    // 6) 스크롤 막대: 기본으로 빼고 찍음, 설정을 끄면 화면 그대로
    await freshPage();
    const cs = await clientSize();
    const iw = await main('innerWidth');
    await activate();
    before = new Set(listFiles());
    await key('Enter');
    const fa = await waitNewFile(before, /\.png$/);
    const ia = fa ? decodePng(fs.readFileSync(fa)) : null;
    await sleep(900);
    await activate();
    await sw(`chrome.storage.sync.set({ hideScrollbars: false }).then(() => true)`);
    before = new Set(listFiles());
    await key('Enter');
    const fb = await waitNewFile(before, /\.png$/);
    const ib = fb ? decodePng(fs.readFileSync(fb)) : null;
    check('스크롤 막대: 기본으로 빼고 찍음(너비 = 문서 화면), 설정을 끄면 화면 그대로(막대 포함)',
      cs.w < iw && !!ia && ia.width === Math.round(cs.w * DPR) && !!ib && ib.width === Math.round(iw * DPR),
      { client: cs.w, inner: iw, a: ia && ia.width, b: ib && ib.width });
    await sleep(900);
  },

  /* 한 번에 정리(Q): 내장 목록과 규칙으로 쿠키 배너·채팅 버튼·앱 설치 배너·공지 팝업(가림막째)을 한 작업으로 숨긴다.
     머리글 메뉴·옆 메뉴·본문 문단·맨 위로 단추·정책 링크 띠처럼 비슷하지만 아닌 것은 그대로 둔다 (site/clean.html) */
  async clean() {
    await freshPage(CLEAN_URL);
    await activate();
    const bad = await iso(`Object.values(CleanShotRecipes.VENDORS).flat().filter((s) => { try { document.querySelectorAll(s); return false; } catch (_) { return true; } })`);
    check('내장 목록의 선택자를 브라우저가 모두 읽음', Array.isArray(bad) && bad.length === 0, bad);

    // 시험 페이지 확인: 정리하기 전 캡처에는 배너들이 찍혀 있다 (판정할 자리가 맞는지)
    const cs = await clientSize();
    const spots = { header: [cs.w - 100, 25], ck: [Math.round(cs.w / 2), cs.h - 30], chat: [cs.w - 50, cs.h - 210], pop: [610, 350], empty: [1000, 620] };
    const read = async () => {
      const before = new Set(listFiles());
      await key('Enter');
      const f = await waitNewFile(before, /\.png$/);
      const img = f ? decodePng(fs.readFileSync(f)) : null;
      const out = {};
      for (const [k, [x, y]] of Object.entries(spots)) out[k] = img ? [...pixel(img, Math.round(x * DPR), Math.round(y * DPR))].slice(0, 3) : null;
      await sleep(900); // 저장하면 닫힌다
      return out;
    };
    const p0 = await read();
    check('시험 페이지: 정리 전 캡처에는 앱 설치 배너·쿠키 배너·채팅 버튼·팝업·가림막이 찍힘',
      !sameRgb(p0.header, [30, 30, 30]) && ['ck', 'chat', 'pop', 'empty'].every((k) => !sameRgb(p0[k], WHITE)), p0);

    await activate();
    const t0 = Date.now();
    await key('ㅂ'); // 한글 입력 상태에서도 Q 자리 키
    const t = await waitToastText(/정리했습니다/);
    const ms = Date.now() - t0;
    const hid = await shownOf(CLEAN_HIDE);
    const kept = await shownOf(CLEAN_KEEP);
    const hist = await iso(`window.__cleanShot.state.history.map((h) => h.kind)`);
    check('Q: 쿠키 배너 둘(화면 아래 띠·내장 목록)·채팅 버튼·앱 설치 배너·공지 팝업과 가림막을 숨김', hid.every((x) => !x.shown), hid);
    check('Q: 머리글 메뉴(앱 다운로드 링크)·옆 메뉴(쿠키 관리)·본문의 쿠키 문단·맨 위로 단추·정책 링크 띠는 그대로', kept.every((x) => x.shown && x.style === null), kept);
    check('Q: 한 작업으로 쌓이고 분류별 개수를 알림', JSON.stringify(hist) === '["cleanup"]' &&
      /쿠키 배너 2/.test(t) && /채팅 버튼 1/.test(t) && /앱 설치 배너 1/.test(t) && /공지 팝업 1/.test(t), { hist, t, ms });

    await key('q');
    const t2 = await waitToastText(/찾지 못했습니다/);
    check('Q 를 다시 누르면 더 숨길 것이 없다고 알리고 작업이 늘지 않음',
      /찾지 못했습니다/.test(t2) && (await iso('window.__cleanShot.state.history.length')) === 1, t2);

    await key('z', CTRL);
    const back = await shownOf(CLEAN_HIDE);
    check('Ctrl+Z 한 번에 정리한 것이 모두 돌아옴 (인라인 스타일도 원래대로)', back.every((x) => x.shown && x.style === null), back);

    // 정리하고 찍으면 배너 자리는 그 아래 화면(머리글 색·흰 바탕)이다
    const ob = await uiRect('.clean');
    await click(center(ob).x, center(ob).y); // 툴바 "정리" 단추도 같다
    await waitToastText(/정리했습니다/);
    const p1 = await read();
    check('정리하고 찍은 PNG: 배너·채팅 버튼·팝업·가림막 자리가 그 아래 화면 색', sameRgb(p1.header, [30, 30, 30]) &&
      ['ck', 'chat', 'pop', 'empty'].every((k) => sameRgb(p1[k], WHITE)), p1);
    const after = await shownOf([...CLEAN_HIDE, ...CLEAN_KEEP]);
    check('찍고 닫으면 정리한 것도 모두 되돌림', after.every((x) => x.shown && x.style === null), after);
  },

  /* 모달 dialog 로 뜬 쿠키 창: 툴바가 그 안에 붙어 있으므로 숨기지 않는다 (숨기면 툴바까지 사라진다) */
  async cleanDialog() {
    await freshPage(CLEAN_URL);
    await main(`document.getElementById('ckDialog').showModal()`);
    await activate();
    const parent = await main(`document.getElementById('__cleanshot_host__').parentElement.id`);
    await key('q');
    await waitToastText(/정리했습니다/);
    const dlg = await main(`(() => { const d = document.getElementById('ckDialog'); return { open: d.open, display: getComputedStyle(d).display }; })()`);
    const bar = await uiRect('.bar');
    check('모달 dialog 로 뜬 쿠키 창 안에 툴바가 있으면 그 창은 숨기지 않음 (툴바가 함께 사라지지 않게)',
      parent === 'ckDialog' && dlg.open && dlg.display !== 'none' && !!bar && bar.w > 0 && bar.h > 0, { parent, dlg, bar });
    check('그때도 다른 배너는 숨김', (await shownOf(['appBanner', 'chatBtn', 'ckBar'])).every((x) => !x.shown));
    await closePicker();
    // 레시피도 같다: 툴바를 품은 요소를 지우는 항목은 건너뛴다
    await sw(`chrome.storage.local.set({ recipes: { '${RECIPE_HOST}': { on: true, cleanup: false, at: 1, items: [
      { kind: 'hide', path: [], sel: '#ckDialog', label: 'dialog#ckDialog', remove: false }, { kind: 'hide', path: [], sel: '#topBtn', label: 'button#topBtn', remove: false } ] } } }).then(() => true)`);
    await activate({ keep: true });
    const t = await waitToastText(/레시피/);
    const dlg2 = await main(`getComputedStyle(document.getElementById('ckDialog')).display`);
    const bar2 = await uiRect('.bar');
    check('레시피가 툴바를 품은 요소를 지우라고 해도 건너뛰고(못 찾음으로 셈) 나머지는 적용',
      dlg2 !== 'none' && !!bar2 && bar2.w > 0 && !(await shownOf(['topBtn']))[0].shown && /지우기 1/.test(t) && /못 찾음 1/.test(t), { dlg2, bar2, t });
    await closePicker();
    await main(`document.getElementById('ckDialog').close()`);
    await sw(`chrome.storage.local.remove('recipes').then(() => true)`);
  },

  /* 한 번에 정리의 속도: 요소 2만 7,500개짜리 표를 더한 페이지에서 Q 를 누르고 알림이 뜰 때까지 (세 번) */
  async cleanSpeed() {
    await freshPage(CLEAN_URL);
    const n = await main(`(() => {
      const t = document.createElement('table');
      const b = t.createTBody();
      for (let i = 0; i < 2750; i++) { const tr = b.insertRow(); for (let j = 0; j < 9; j++) tr.insertCell().textContent = 'r' + i + 'c' + j; }
      document.getElementById('content').appendChild(t);
      return document.getElementsByTagName('*').length;
    })()`);
    const runs = [];
    for (let i = 0; i < 3; i++) {
      await activate();
      await sleep(1000); // 켤 때 거는 커서 규칙의 스타일 다시 계산(큰 페이지에서 수백 ms)이 끝난 뒤에 잰다
      const t0 = Date.now();
      await key('q');
      const t = await waitToastText(/정리했습니다/);
      runs.push(Date.now() - t0);
      check(`큰 페이지(요소 ${n}개)에서도 정리 ${i + 1}`, /쿠키 배너 2 · 채팅 버튼 1 · 앱 설치 배너 1 · 공지 팝업 1/.test(t), t);
      await closePicker();
    }
    console.log(`   정리(Q) 키 누름부터 알림까지 ms (요소 ${n}개, 입력·알림 확인 25ms 간격 포함): ${JSON.stringify(runs)}`);
  },

  /* 설정 "켤 때 자동으로 정리": 켜자마자 정리하고 Ctrl+Z 한 번이면 이번만 뺀다. 끄면 하지 않는다 */
  async cleanAuto() {
    await freshPage(CLEAN_URL);
    await sw(`chrome.storage.local.remove('recipes').then(() => chrome.storage.sync.set({ autoClean: true })).then(() => true)`);
    await activate({ keep: true });
    const t = await waitToastText(/정리/);
    const hid = await shownOf(CLEAN_HIDE);
    const hist = await iso(`window.__cleanShot.state.history.map((h) => h.kind)`);
    check('자동 정리 켬: 선택 모드를 켜자마자 정리하고 한 작업으로 쌓임', hid.every((x) => !x.shown) && JSON.stringify(hist) === '["auto"]' && /Ctrl\+Z/.test(t), { hid, hist, t });
    await key('z', CTRL);
    check('자동 정리도 Ctrl+Z 한 번이면 이번만 빼고 원래대로', (await shownOf(CLEAN_HIDE)).every((x) => x.shown && x.style === null));
    await closePicker();
    await sw(`chrome.storage.sync.set({ autoClean: false }).then(() => true)`);
    await activate({ keep: true });
    await sleep(400);
    check('자동 정리 끔: 켤 때 정리하지 않음', (await shownOf(CLEAN_HIDE)).every((x) => x.shown) && (await iso('window.__cleanShot.state.history.length')) === 0);
    await closePicker();
  },

  /* 사이트별 레시피: 지운 것·요소째 가린 것·고친 글(같은 출처 iframe·닫힌 shadow DOM 안 포함)을 선택자로 저장하고,
     다음에 켜면 한 작업으로 바로 적용한다. 페이지 글자는 저장하지 않는다 */
  async recipe() {
    await freshPage();
    const closedStyle0 = await main(`window.__closedRoot.getElementById('closedInner').getAttribute('style')`); // 시험 페이지가 준 인라인 스타일
    await activate();
    const rb = await uiRect('.recipe');
    await click(center(rb).x, center(rb).y);
    const t0 = await waitToastText(/저장할 것이 없습니다/);
    check('정리한 것이 없으면 레시피를 만들지 않고 알림', /저장할 것이 없습니다/.test(t0) && (await storedRecipes()) === null, t0);

    await key('1');
    for (const r of [await rectMain('#banner'), await rectMain('#scroller .item:nth-child(5)'), await rectShadow(null, 'closedInner', true)]) {
      await click(center(r).x, center(r).y);
    }
    await key('4');
    const br = await rectMain('#bold');
    await click(center(br).x, center(br).y);
    await key('a', CTRL);
    await cdp.send('Input.insertText', { text: 'planet' }, pageS);
    await sleep(80);
    await key('Escape');
    await key('5');
    for (const r of [await rectMain('#flowSecret'), await rectInner('#innerSecret')]) await click(center(r).x, center(r).y);
    await key('7'); // 강조(주석)는 레시피에 넣지 않는다
    const ddr = await rectMain('#dd');
    await click(center(ddr).x, center(ddr).y);
    await click(center(rb).x, center(rb).y);
    const t1 = await waitToastText(/레시피에 저장했습니다/);
    const saved = await storedRecipes();
    const rec = saved && saved[RECIPE_HOST];
    const items = rec ? rec.items : [];
    const find = (kind, sel, p = []) => items.find((i) => i.kind === kind && i.sel === sel && JSON.stringify(i.path) === JSON.stringify(p));
    check('레시피 저장: 이 사이트(127.0.0.1:8930)에 지우기 3·가리기 2·글 고침 1 — iframe·닫힌 shadow DOM 안은 경로와 함께, 주석은 넣지 않음',
      !!rec && rec.on === true && rec.cleanup === false && items.length === 6 &&
      !!find('hide', '#banner') && !!find('mask', '#flowSecret') && !!find('mask', '#innerSecret', ['#sameFrame']) &&
      !!find('hide', '#closedInner', ['#closedHost']) && !!find('text', '#bold') && find('text', '#bold').text === 'planet' &&
      items.some((i) => i.kind === 'hide' && /nth-of-type\(5\)/.test(i.sel)) && /지우기 3 · 가리기 2 · 글 고침 1/.test(t1),
      { t1, items });
    const json = JSON.stringify(saved);
    check('레시피에 페이지 글자는 남지 않음 (직접 고쳐 쓴 글만)', !/flow secret|inner secret|closed shadow|item 4|world|banner<|menu/.test(json) && /planet/.test(json), json.slice(0, 400));

    await closePicker();
    await activate({ keep: true });
    const t2 = await waitToastText(/레시피/);
    const st = await main(`(() => {
      const vis = (e) => getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none';
      const items = document.querySelectorAll('#scroller .item');
      return { banner: vis(document.getElementById('banner')), item4: vis(items[4]), item3: vis(items[3]), closed: vis(window.__closedRoot.getElementById('closedInner')), bold: document.getElementById('bold').textContent };
    })()`);
    const fr = await rectMain('#flowSecret');
    const ir = await rectInner('#innerSecret');
    const mv = await masks();
    const hist = await iso(`window.__cleanShot.state.history.map((h) => h.kind)`);
    check('다시 켜면 레시피를 바로 적용: 지운 것(iframe·shadow 안 포함)·고친 글·가리기가 제자리에, 한 작업으로',
      !st.banner && !st.item4 && st.item3 && !st.closed && st.bold === 'planet' && mv.length === 2 && mv.some((m) => near(m, fr)) && mv.some((m) => near(m, ir)) &&
      JSON.stringify(hist) === '["auto"]' && /Ctrl\+Z/.test(t2), { st, mv, fr, ir, hist, t2 });
    const shot = await captureAndRead();
    const b1 = shot.img ? blackRatio(shot.img, ...Object.values(scaled(fr))) : -1;
    const b2 = shot.img ? blackRatio(shot.img, ...Object.values(scaled(ir))) : -1;
    check('레시피로 가린 곳이 캡처 PNG 에서 검정', b1 > 0.999 && b2 > 0.999, { b1, b2 });
    await sleep(900);

    await activate({ keep: true });
    await waitToastText(/레시피/);
    await key('z', CTRL);
    const back = await main(`(() => { const b = document.getElementById('bold'); return { banner: document.getElementById('banner').getAttribute('style'),
      sameText: b === window.__refs.bold && b.firstChild === window.__refs.worldText && b.childNodes.length === 1, text: document.getElementById('textTarget').textContent,
      closed: window.__closedRoot.getElementById('closedInner').getAttribute('style') }; })()`);
    check('Ctrl+Z 한 번이면 이번만 빼고 원래대로 (글자 노드 객체도 그대로)', back.banner === null && back.sameText && back.text === 'Hello world!' &&
      back.closed === closedStyle0 && !!closedStyle0 && (await masks()).length === 0, { ...back, closedStyle0 });
    await closePicker();

    await sw(`chrome.storage.local.get('recipes').then((v) => { v.recipes['${RECIPE_HOST}'].on = false; return chrome.storage.local.set(v); }).then(() => true)`);
    await activate({ keep: true });
    await sleep(400);
    check('끈 레시피는 켤 때 적용하지 않음', (await iso('window.__cleanShot.state.history.length')) === 0 && (await main(`document.getElementById('banner').getAttribute('style')`)) === null);
    await key('1');
    const bn = await rectMain('#banner');
    await click(center(bn).x, center(bn).y);
    await click(center(rb).x, center(rb).y);
    await waitToastText(/레시피에 저장했습니다/);
    const again = (await storedRecipes())[RECIPE_HOST];
    check('끈 레시피에 다시 저장하면 켜지고, 이미 있는 항목은 겹치지 않음', again.on === true && again.items.length === 6, again);
    await closePicker();
  },

  /* 정리를 쓰고 레시피를 저장하면 "정리 포함" — 다시 켜면 정리까지 바로 적용한다 */
  async recipeClean() {
    await freshPage(CLEAN_URL);
    await activate();
    await key('q');
    await waitToastText(/정리했습니다/);
    const rb = await uiRect('.recipe');
    await click(center(rb).x, center(rb).y);
    const t = await waitToastText(/레시피에 저장했습니다/);
    const rec = ((await storedRecipes()) || {})[RECIPE_HOST];
    check('정리를 쓰고 저장하면 레시피에 정리 포함 (정리로 숨긴 요소는 항목으로 남기지 않음)', !!rec && rec.cleanup === true && rec.items.length === 0 && /정리/.test(t), { rec, t });
    await closePicker();
    await activate({ keep: true });
    const t2 = await waitToastText(/레시피/);
    const hid = await shownOf(CLEAN_HIDE);
    const hist = await iso(`window.__cleanShot.state.history.map((h) => h.kind)`);
    check('정리 포함 레시피: 다시 켜면 정리까지 바로 적용 (한 작업)', hid.every((x) => !x.shown) && JSON.stringify(hist) === '["auto"]', { hid, hist, t2 });
    await closePicker();
  },

  /* 설정 화면의 사이트별 레시피: 목록(최근 저장 순)·켬/끔·정리 포함·항목 지우기·사이트 지우기(두 번 눌러야)·자동 정리 */
  async recipeOptions() {
    const extId = await sw('chrome.runtime.id');
    await sw(`chrome.storage.local.set({ recipes: {
      'b.example.com': { on: false, cleanup: false, at: 1, items: [{ kind: 'hide', path: [], sel: '.ad', label: 'div.ad', remove: true }] },
      'a.example.com': { on: true, cleanup: true, at: 2, items: [
        { kind: 'hide', path: [], sel: '#notice', label: 'div#notice', remove: false },
        { kind: 'mask', path: ['#frame'], sel: '#acct', label: 'span#acct' },
        { kind: 'text', path: [], sel: '#user', label: 'span#user', text: '홍길동' } ] } } }).then(() => chrome.storage.sync.remove('autoClean')).then(() => true)`);
    const { targetId } = await cdp.send('Target.createTarget', { url: `chrome-extension://${extId}/options.html` });
    const s = (await cdp.send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
    try {
      await cdp.send('Runtime.enable', {}, s);
      const page = (expr) => evalIn(s, expr);
      for (let i = 0; i < 50; i++) {
        if (await page(`document.querySelectorAll('.recipe-site').length === 2`).catch(() => false)) break;
        await sleep(100);
      }
      const view = await page(`[...document.querySelectorAll('.recipe-site')].map((e) => ({ host: e.dataset.host, on: e.querySelector('input.on').checked,
        cleanup: e.querySelector('input.cleanup').checked, items: e.querySelectorAll('.item').length, text: e.textContent }))`);
      check('설정 화면: 사이트별 레시피 목록(최근 저장 순), 켬·끔, 정리 포함, 항목과 요약',
        view.length === 2 && view[0].host === 'a.example.com' && view[0].on && view[0].cleanup && view[0].items === 3 && !view[1].on &&
        /지우기 1 · 가리기 1 · 글 고침 1 · 정리 포함/.test(view[0].text) && /홍길동/.test(view[0].text) && /#notice/.test(view[0].text), view);
      const stored = () => sw(`chrome.storage.local.get('recipes').then((v) => v.recipes || {})`);
      await page(`document.querySelector('.recipe-site[data-host="a.example.com"] input.on').click(); document.querySelector('.recipe-site[data-host="a.example.com"] input.cleanup').click(); true`);
      await sleep(300);
      let st = await stored();
      check('설정 화면: 켬·끔과 정리 포함을 바꾸면 바로 저장', st['a.example.com'].on === false && st['a.example.com'].cleanup === false, st['a.example.com']);
      await page(`document.querySelector('.recipe-site[data-host="a.example.com"] .item[data-index="1"] button.del').click(); true`);
      await sleep(300);
      st = await stored();
      check('설정 화면: 항목 하나 지우기', st['a.example.com'].items.length === 2 && !st['a.example.com'].items.some((i) => i.sel === '#acct'), st['a.example.com'].items);
      await page(`document.querySelector('.recipe-site[data-host="b.example.com"] button.drop').click(); true`);
      await sleep(300);
      const armed = await stored();
      await page(`document.querySelector('.recipe-site[data-host="b.example.com"] button.drop').click(); true`);
      await sleep(300);
      st = await stored();
      const left = await page(`document.querySelectorAll('.recipe-site').length`);
      check('설정 화면: 사이트 레시피 지우기는 두 번 눌러야', 'b.example.com' in armed && !('b.example.com' in st) && left === 1, { armed: Object.keys(armed), st: Object.keys(st), left });
      await page(`document.getElementById('autoClean').click(); true`);
      await sleep(300);
      const ac = await sw(`chrome.storage.sync.get('autoClean')`);
      check('설정 화면: 켤 때 자동으로 정리 (기본 끔 → 켬 저장)', ac.autoClean === true, ac);
    } finally {
      await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
      await cdp.send('Target.activateTarget', { targetId: pageTargetId }).catch(() => {});
      await sw(`chrome.storage.local.remove('recipes').then(() => chrome.storage.sync.remove('autoClean')).then(() => true)`);
      await sleep(300);
    }
  },

  /* 알림창(alert·confirm)이 떠 있으면 페이지가 멈춰 켜기를 처리하지 못한다. 그동안 아이콘에 '대기' 배지와
     "알림창을 닫으면 켜집니다" 안내를 띄우고, 닫으면 미뤄 둔 켜기가 이어진 뒤 배지를 지운다.
     기다리는 동안 다시 누른 것은 겹치지 않는다 (닫자마자 켜졌다가 바로 꺼지지 않게) */
  async dialogWait() {
    await freshPage();
    await sw(`chrome.storage.local.remove('recipes').then(() => chrome.storage.sync.remove(${JSON.stringify(OUT_KEYS)})).then(() => true)`);
    const TAB = `(await chrome.tabs.query({ url: 'http://127.0.0.1:${WEB}/*' }))[0]`;
    const icon = () => sw(`(async () => { const t = ${TAB}; return { badge: await chrome.action.getBadgeText({ tabId: t.id }), title: await chrome.action.getTitle({ tabId: t.id }) }; })()`);
    const defaultTitle = await sw(`chrome.runtime.getManifest().action.default_title`);
    const opened = cdp.waitFor((m) => m.sessionId === pageS && m.method === 'Page.javascriptDialogOpening', 5000);
    await cdp.send('Runtime.evaluate', { expression: `setTimeout(() => alert('저장되었습니다'), 0); true` }, pageS);
    await opened;
    await sw(`(async () => { togglePicker(${TAB}); return true; })()`); // 아이콘 누름 — 끝나기를 기다리지 않는다
    await sleep(1200);
    const busy = await icon();
    await sw(`(async () => { togglePicker(${TAB}); return true; })()`); // 기다리는 동안 한 번 더
    await sleep(300);
    await cdp.send('Page.handleJavaScriptDialog', { accept: true }, pageS);
    let on = false;
    for (let i = 0; i < 80 && !on; i++) {
      on = await iso('!!(window.__cleanShot && window.__cleanShot.state.active)').catch(() => false);
      if (!on) await sleep(50);
    }
    await sleep(800); // 두 번째 누름이 미뤄졌다가 끄지 않는지
    const still = await iso('!!(window.__cleanShot && window.__cleanShot.state.active)').catch(() => false);
    const after = await icon();
    check('알림창 때문에 페이지가 답하지 않으면 아이콘에 대기 배지와 "알림창을 닫으면 켜집니다" 안내', busy.badge === '대기' && /알림창을 닫으면/.test(busy.title), busy);
    check('알림창을 닫으면 미뤄 둔 켜기가 이어지고, 기다리는 동안 다시 누른 것은 겹치지 않음(켜진 채)', on && still, { on, still });
    check('켜지면 대기 배지를 지우고 안내를 원래 이름으로', after.badge === '' && after.title === defaultTitle, { after, defaultTitle });
    await closePicker();
  },

  /* 오른쪽 클릭 메뉴 "CleanShot 으로 정리·캡처": 아이콘과 같이 켜고 끈다. 툴바가 없는 새 창 팝업(window.open)에서도 켜서 저장 */
  async contextMenu() {
    await freshPage();
    await sw(`chrome.storage.local.remove('recipes').then(() => chrome.storage.sync.remove(${JSON.stringify(OUT_KEYS)})).then(() => true)`);
    const menu = await sw(`new Promise((ok) => { try { chrome.contextMenus.update('cleanshot-toggle', {}, () => ok(chrome.runtime.lastError ? chrome.runtime.lastError.message : 'ok')); } catch (e) { ok(String(e && e.message || e)); } })`);
    const listening = await sw(`typeof onMenuClicked === 'function' && chrome.contextMenus.onClicked.hasListener(onMenuClicked)`);
    check('오른쪽 클릭 메뉴 항목이 있고, 누르면 처리하는 함수가 걸려 있음', menu === 'ok' && listening === true, { menu, listening });
    const TAB = `(await chrome.tabs.query({ url: 'http://127.0.0.1:${WEB}/main.html' }))[0]`;
    const activeIn = (tabExpr) => sw(`(async () => { const t = ${tabExpr}; const r = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => !!(window.__cleanShot && window.__cleanShot.state.active) }); return r[0].result; })()`);
    await sw(`(async () => { onMenuClicked({ menuItemId: 'cleanshot-toggle' }, ${TAB}); return true; })()`);
    await sleep(600);
    const on1 = await activeIn(TAB);
    await sw(`(async () => { onMenuClicked({ menuItemId: 'cleanshot-toggle' }, ${TAB}); return true; })()`);
    await sleep(400);
    const on2 = await activeIn(TAB);
    await sw(`(async () => { onMenuClicked({ menuItemId: 'other-menu' }, ${TAB}); return true; })()`);
    await sleep(400);
    const on3 = await activeIn(TAB);
    check('메뉴를 누르면 켜지고, 한 번 더 누르면 꺼짐(아이콘과 같음), 다른 메뉴 항목은 무시', on1 === true && on2 === false && on3 === false, { on1, on2, on3 });

    // 새 창 팝업: 툴바(아이콘)가 없는 창에서 메뉴로 켜고 Enter 로 저장
    await cdp.send('Runtime.evaluate', { expression: `window.open(location.origin + '/main.html?popup=1', 'cspop', 'popup,width=900,height=640'); true`, userGesture: true }, pageS);
    let popT = null;
    for (let i = 0; i < 60 && !popT; i++) {
      const { targetInfos } = await cdp.send('Target.getTargets');
      popT = targetInfos.find((t) => t.type === 'page' && t.url.includes('popup=1'));
      if (!popT) await sleep(100);
    }
    const POP = `(await chrome.windows.getAll({ populate: true })).find((w) => w.type === 'popup').tabs[0]`;
    try {
      const popS = (await cdp.send('Target.attachToTarget', { targetId: popT.targetId, flatten: true })).sessionId;
      await cdp.send('Runtime.enable', {}, popS);
      await sleep(700);
      const win = await sw(`(async () => { const w = (await chrome.windows.getAll({ populate: true })).find((x) => x.type === 'popup'); return w ? { type: w.type, url: w.tabs[0].url } : null; })()`);
      await sw(`(async () => { onMenuClicked({ menuItemId: 'cleanshot-toggle' }, ${POP}); return true; })()`);
      await sleep(700);
      const onPop = await activeIn(POP);
      const before = new Set(listFiles());
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' }, popS);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }, popS);
      const f = await waitNewFile(before, /\.png$/);
      const img = f ? decodePng(fs.readFileSync(f)) : null;
      check('툴바가 없는 새 창 팝업에서도 메뉴로 켜서 Enter 로 저장 (그 창 화면)', !!win && win.type === 'popup' && onPop === true && !!img && img.width > 0,
        { win, onPop, file: f && path.basename(f), size: img && `${img.width}x${img.height}` });
    } finally {
      await sw(`(async () => { const w = (await chrome.windows.getAll()).find((x) => x.type === 'popup'); if (w) await chrome.windows.remove(w.id); return true; })()`).catch(() => {});
      await cdp.send('Target.activateTarget', { targetId: pageTargetId }).catch(() => {});
      await sleep(400);
    }
  },

  /* 3 저장 실패 시 대체 경로 */
  async fallback() {
    await freshPage();
    const patched = await sw(`(() => { self.__origDownload = chrome.downloads.download; try { chrome.downloads.download = () => Promise.reject(new Error('시험용 차단')); } catch (e) {} if (chrome.downloads.download === self.__origDownload) { Object.defineProperty(chrome.downloads, 'download', { value: () => Promise.reject(new Error('시험용 차단')), configurable: true, writable: true }); } return chrome.downloads.download !== self.__origDownload; })()`);
    check('시험 준비: downloads.download 를 실패하게 바꿈', patched);
    try {
      await activate();
      await key('5');
      const r = await rectMain('#fixedSecret');
      await click(center(r).x, center(r).y);
      const before = new Set(listFiles());
      await key('Enter');
      // 안내 문구는 700ms 뒤 피커가 닫히면 사라진다 — 파일을 기다리기 전에 읽어 둔다
      let t = '';
      for (let i = 0; i < 80 && !/저장했습니다|실패/.test(t); i++) {
        t = await iso(`(() => { const h = document.getElementById('__cleanshot_host__'); return h ? chrome.dom.openOrClosedShadowRoot(h).querySelector('.toast').textContent : ''; })()`);
        await sleep(25);
      }
      const file = await waitNewPng(before);
      const last = await sw(`self.__lastCapture`);
      check('downloads 실패 시 페이지에서 내려받음', !!file && path.dirname(file) === DL, `${file ? path.basename(file) : 'no file'} ${JSON.stringify(last)}`);
      check('대체 저장 안내 문구', /브라우저 다운로드로 저장했습니다/.test(t), t);
      if (file) {
        const img = decodePng(fs.readFileSync(file));
        const br = blackRatio(img, ...Object.values(scaled(r)));
        check('대체 저장된 PNG 에도 가리기가 들어감', br > 0.999, `black=${br.toFixed(4)}`);
      }
    } finally {
      await sw(`(() => { try { chrome.downloads.download = self.__origDownload; } catch (e) {} if (chrome.downloads.download !== self.__origDownload) Object.defineProperty(chrome.downloads, 'download', { value: self.__origDownload, configurable: true, writable: true }); return chrome.downloads.download === self.__origDownload; })()`);
      await sleep(900);
    }
  },

  /* 여러 가리기를 한 번에 캡처 + 가리지 않은 것은 남는지 + 정리 후 원상복구 */
  async fullCapture() {
    await freshPage();
    const snapBefore = await main(`JSON.stringify([...document.querySelectorAll('*')].map((e) => e.getAttribute('style')))`);
    await activate();
    await key('5');
    const ids = ['#fixedSecret', '#flowSecret', '#scrollSecret'];
    const rects = [];
    for (const s of ids) { const r = await rectMain(s); rects.push(r); await click(center(r).x, center(r).y); }
    const ri = await rectInner('#innerSecret');
    rects.push(ri);
    await click(center(ri).x, center(ri).y);
    const rs = await rectShadow('#shadowHost', 'shadowInner', false);
    rects.push(rs);
    await click(center(rs).x, center(rs).y);
    // 영역 가리기 하나
    await drag(700, 120, 800, 160, SHIFT);
    rects.push({ x: 700, y: 120, w: 100, h: 40 });
    const shot = await captureAndRead();
    if (!shot.img) { check('캡처 파일', false, 'no file'); return; }
    const vw = (await clientSize()).w; // 스크롤 막대를 뺀 화면 (기본 설정)
    check(`PNG 크기 = 스크롤 막대를 뺀 화면 × DPR(${DPR})`, shot.img.width === Math.round(vw * DPR), `${shot.img.width}x${shot.img.height} vw=${vw}`);
    rects.forEach((r, i) => {
      const br = blackRatio(shot.img, ...Object.values(scaled(r)));
      check(`가린 영역 ${i + 1} 이 PNG 에서 검정`, br > 0.999, `${fmt(r)} black=${br.toFixed(4)}`);
    });
    const rc = await rectShadow('#closedHost', 'closedInner', true);
    const px = pixel(shot.img, Math.round((rc.x + 10) * DPR), Math.round((rc.y + rc.h / 2) * DPR));
    check('가리지 않은 빨간 요소는 빨강 그대로', px[0] === 255 && px[1] === 0 && px[2] === 0, px);
    const barPx = pixel(shot.img, Math.round(vw / 2 * DPR), Math.round((await main('innerHeight') - 40) * DPR));
    check('툴바가 PNG 에 새지 않음 (툴바 자리 픽셀이 툴바 색이 아님)', !(barPx[0] < 40 && barPx[1] < 40 && barPx[2] < 45 && barPx[0] > 10), barPx);
    console.log('   capture timing:', JSON.stringify(shot.last));
    await sleep(1000);
    const snapAfter = await main(`JSON.stringify([...document.querySelectorAll('*')].map((e) => e.getAttribute('style')))`);
    check('저장 후 페이지 인라인 스타일이 모두 원래대로', snapAfter === snapBefore);
  },

  /* 전체 페이지(문서 스크롤): 띠가 모두 제자리, 고정 머리글·바닥글은 한 번씩, sticky 는 제자리 한 번,
     장마다 가리기, transform 안 fixed 는 내용과 함께, 끝나면 스크롤·스타일 복원 */
  async fullPageDoc() {
    await freshPage(FULL_URL());
    const L = await fullLayout();
    await main('scrollTo(0, 700)');
    await sleep(150);
    const styleBefore = await styleSnap();
    await activate();
    await key('5');
    const hs = await rectMain('#hdrSecret');
    await click(center(hs).x, center(hs).y);
    await main(`document.getElementById('deep').scrollIntoView({ block: 'center' })`);
    await sleep(250);
    const dp = await rectMain('#deep');
    await click(center(dp).x, center(dp).y);
    await main('scrollTo(0, 700)');
    await sleep(250);
    check('전체 페이지 준비: 가리기 2개 (고정 머리글 안, 아래쪽)', (await masks()).length === 2);

    const shot = await fullShot(() => key('Enter', SHIFT));
    if (!shot.img) { check('전체 페이지 PNG 저장 (Shift+Enter)', false, `파일 없음 ${JSON.stringify(shot.toasts)}`); return; }
    const img = shot.img;
    const at = (x, y) => pixel(img, Math.round(x * DPR), Math.round(y * DPR));
    const X = 1000; // 다른 요소가 없는 세로줄
    console.log(`   전체 페이지 ${Math.ceil(L.H / L.vh)}장 ${img.width}x${img.height}: ${shot.ms}ms`);
    check('전체 페이지: 파일 이름이 -full.png 로 끝남', /-full\.png$/.test(shot.file), path.basename(shot.file));
    check('전체 페이지: PNG 크기 = 문서 너비(스크롤 막대 제외) × 전체 높이 × DPR',
      Math.abs(img.width - L.W * DPR) <= 1 && Math.abs(img.height - L.H * DPR) <= 1, `${img.width}x${img.height} 기대 ${L.W * DPR}x${L.H * DPR}`);

    const exp = fullExpect(L);
    const col = columnErrors(img, X, DPR, exp);
    check('전체 페이지: 세로줄 전체가 문서와 같음 (띠 제자리, 이음매 빈 줄 없음, 머리글·바닥글·sticky 되풀이 없음)',
      col.length === 0, col.length ? col.slice(0, 4) : `띠 ${L.bands.length}개, ${img.height}줄`);
    check('고정 머리글: 맨 위에 한 번', sameRgb(at(X, 25), HDR), at(X, 25));
    check('고정 바닥글: 맨 아래에 한 번', sameRgb(at(X, L.H - 20), FTR) && sameRgb(at(X, L.H - 39), FTR), [at(X, L.H - 39), at(X, L.H - 20)]);
    check('sticky 막대: 제자리에 한 번', sameRgb(at(X, L.stk.y + 15), GREEN), at(X, L.stk.y + 15));

    const br1 = blackRatio(img, ...Object.values(scaled(L.hs)));
    check('고정 머리글 안 요소 가리기: 맨 위에 검정', br1 > 0.999, `black=${br1.toFixed(4)}`);
    const col2 = columnErrors(img, L.hs.x + 60, DPR, (y) => (y >= L.deep.y && y < L.deep.y + L.deep.h ? BLACK : exp(y)));
    check('고정 머리글 안 요소 가리기: 다음 장들에 검정 박스가 되풀이되지 않음 (그 세로줄 전체가 문서와 같음)', col2.length === 0, col2.slice(0, 4));
    const br2 = blackRatio(img, ...Object.values(scaled(L.deep)));
    check('아래쪽 요소 가리기: 제자리에 검정', br2 > 0.999, `black=${br2.toFixed(4)} ${fmt(L.deep)}`);
    check('transform 안의 fixed 요소는 내용과 함께 제자리에', sameRgb(at(L.tfix.x + 50, L.tfix.y + 20), BLUE), at(L.tfix.x + 50, L.tfix.y + 20));

    await sleep(1200);
    const sy = await main('scrollY');
    check('전체 캡처 뒤 스크롤 위치 복원', Math.abs(sy - 700) < 1, sy);
    check('전체 캡처 뒤 페이지 인라인 스타일이 모두 원래대로', (await styleSnap()) === styleBefore);
    check('전체 캡처 뒤 피커가 닫힘', !(await iso('window.__cleanShot.state.active')));
    const s = await swFull();
    check('전체 캡처 뒤 service worker 정리 (진행 목록 비움, 배지 지움)', s.runs === 0 && s.badge === '', s);
  },

  /* 전체 페이지(안쪽 스크롤 영역): 문서는 스크롤되지 않는 관리 화면. 툴바의 "전체" 버튼으로 찍는다. */
  async fullPagePanel() {
    await freshPage(`http://127.0.0.1:${WEB}/panel.html`);
    const L = await main(`(() => {
      const m = document.getElementById('main');
      const mr = m.getBoundingClientRect();
      const clip = { x: mr.left + m.clientLeft, y: mr.top + m.clientTop, w: m.clientWidth, h: m.clientHeight };
      const c = (el) => { const b = el.getBoundingClientRect(); return { x: b.left - clip.x, y: b.top - clip.y + m.scrollTop, w: b.width, h: b.height }; };
      const f = document.getElementById('fab').getBoundingClientRect();
      return { clip, total: m.scrollHeight, bands: [...m.querySelectorAll('.band')].map((b, i) => ({ ...c(b), c: window.__bandColor(i) })),
        stk: c(document.getElementById('pstk')), secret: c(document.getElementById('psecret')),
        fab: { x: f.left - clip.x, y: f.top - clip.y, w: f.width, h: f.height } };
    })()`);
    await main(`document.getElementById('main').scrollTop = 300`);
    await sleep(150);
    const styleBefore = await styleSnap();
    await activate();
    await key('5');
    await main(`document.getElementById('psecret').scrollIntoView({ block: 'center' })`);
    await sleep(250);
    const ps = await rectMain('#psecret');
    await click(center(ps).x, center(ps).y);
    await main(`document.getElementById('main').scrollTop = 300`);
    await sleep(250);

    const btn = await uiRect('.full');
    const shot = await fullShot(() => click(center(btn).x, center(btn).y), { want: /스크롤 영역 전체를 저장했습니다/ });
    if (!shot.img) { check('스크롤 영역: PNG 저장 ("전체" 버튼)', false, `파일 없음 ${JSON.stringify(shot.toasts)}`); return; }
    const img = shot.img;
    const at = (x, y) => pixel(img, Math.round(x * DPR), Math.round(y * DPR));
    const X = 400;
    console.log(`   스크롤 영역 ${Math.ceil(L.total / L.clip.h)}장 ${img.width}x${img.height}: ${shot.ms}ms`);
    check('스크롤 영역: PNG 크기 = 영역 너비 × 내용 높이 × DPR (머리글·옆 메뉴 빠짐)',
      Math.abs(img.width - L.clip.w * DPR) <= 1 && Math.abs(img.height - L.total * DPR) <= 1, `${img.width}x${img.height} 기대 ${L.clip.w * DPR}x${L.total * DPR}`);
    check('스크롤 영역: 맨 위가 머리글이 아니라 첫 띠', sameRgb(at(X, 20), L.bands[0].c), at(X, 20));
    check('스크롤 영역 안내 문구', shot.toasts.some((t) => /스크롤 영역 전체를 저장했습니다/.test(t)), shot.toasts);
    const pexp = (y) => {
      if (y >= L.stk.y && y < L.stk.y + L.stk.h) return GREEN;
      if (y >= L.secret.y - 30 && y < L.secret.y + L.secret.h + 30) return WHITE; // #psecret 이 있는 줄(여백 포함)의 빈 바탕
      const b = L.bands.find((q) => y >= q.y && y < q.y + q.h);
      return b ? b.c : null;
    };
    const col = columnErrors(img, X, DPR, pexp);
    check('스크롤 영역: 세로줄 전체가 내용과 같음 (띠 제자리, 이음매 빈 줄 없음, sticky 되풀이 없음)', col.length === 0, col.slice(0, 4));
    check('스크롤 영역 sticky: 제자리에 한 번', sameRgb(at(X, L.stk.y + 15), GREEN), at(X, L.stk.y + 15));
    const br = blackRatio(img, ...Object.values(scaled(L.secret)));
    check('스크롤 영역 안 요소 가리기: 제자리에 검정', br > 0.999, `black=${br.toFixed(4)} ${fmt(L.secret)}`);
    const fabY = L.total - L.clip.h + L.fab.y; // 마지막 장(맨 끝)에서 버튼이 놓이는 내용 좌표
    check('화면에 붙은 버튼(fixed): 마지막 장 자리에 한 번', sameRgb(at(L.fab.x + 25, fabY + 25), BLUE), at(L.fab.x + 25, fabY + 25));
    const colFab = columnErrors(img, L.fab.x + 25, DPR, (y) => (y >= fabY && y < fabY + L.fab.h ? BLUE : pexp(y)));
    check('화면에 붙은 버튼(fixed): 앞 장들에는 없음 (그 세로줄 전체가 내용과 같음)', colFab.length === 0, colFab.slice(0, 4));

    await sleep(1200);
    const st = await main(`document.getElementById('main').scrollTop`);
    check('스크롤 영역 캡처 뒤 스크롤 위치 복원', Math.abs(st - 300) < 1, st);
    check('스크롤 영역 캡처 뒤 인라인 스타일이 모두 원래대로', (await styleSnap()) === styleBefore);
  },

  /* 전체 캡처 도중 Esc: 저장하지 않고, 찍느라 바꾼 것만 되돌리고, 사용자가 정리한 것은 남긴다 */
  async fullPageCancel() {
    await freshPage(FULL_URL('?bands=80'));
    await main('scrollTo(0, 400)');
    await sleep(150);
    await activate();
    await key('1');
    const b = await rectMain('#band5');
    await click(center(b).x, center(b).y);
    check('멈춤 시험 준비: 띠 하나를 지움', await main(`document.getElementById('band5').style.visibility === 'hidden'`));
    const before = new Set(listFiles());
    await key('Enter', SHIFT);
    await sleep(2300); // 안내 0.7초 + 두세 장
    const mid = await main('scrollY');
    const midRuns = (await swFull()).runs;
    await key('Escape');
    let t = '';
    for (let i = 0; i < 160 && !/멈췄습니다/.test(t); i++) { t = await toastText().catch(() => ''); await sleep(25); }
    await sleep(1500);
    const files = newPngs(before);
    check('멈추면 파일을 저장하지 않음', files.length === 0, files.map((f) => path.basename(f)));
    check('멈춤 안내 문구', /멈췄습니다/.test(t), t);
    const s = await main(`({ sy: scrollY, vis: document.getElementById('band5').style.visibility, hdr: document.getElementById('hdr').getAttribute('style'), ftr: document.getElementById('ftr').getAttribute('style'), stk: document.getElementById('stk').getAttribute('style'), html: document.documentElement.getAttribute('style'), body: document.body.getAttribute('style') })`);
    check('멈춘 뒤 스크롤 위치와 찍느라 바꾼 스타일 복원, 정리한 것은 그대로',
      Math.abs(s.sy - 400) < 1 && s.vis === 'hidden' && s.hdr === null && s.ftr === null && s.stk === null && s.html === null && s.body === null, { mid, midRuns, ...s });
    check('멈춘 뒤 피커는 켜진 채 다시 쓸 수 있음', await iso('window.__cleanShot.state.active && !window.__cleanShot.state.busy && !window.__cleanShot.state.full'));
    const w = await swFull();
    check('멈춘 뒤 service worker 가 쌓던 이미지를 버리고 배지를 지움', w.runs === 0 && w.badge === '', w);
    await closePicker();
  },

  /* 찍는 사이 탭이 활성 탭이 아니게 되면(시험에서는 확인 함수를 바꿔 흉내) 멈추고 저장하지 않는다 */
  async fullPageSwitchSim() {
    await freshPage(FULL_URL('?bands=60'));
    await sw(`(() => { self.__origStill = stillActive; let n = 0; stillActive = async (run) => (++n <= 3) && self.__origStill(run); })()`);
    try {
      await activate();
      const before = new Set(listFiles());
      await key('Enter', SHIFT);
      let t = '';
      for (let i = 0; i < 300 && !/다른 탭/.test(t); i++) { t = await toastText().catch(() => ''); await sleep(40); }
      await sleep(1200);
      check('활성 탭이 아니게 되면 멈추고 알림', /다른 탭으로 바뀌어 멈췄습니다/.test(t), t);
      check('활성 탭이 아니게 되면 저장하지 않음', newPngs(before).length === 0, newPngs(before).map((f) => path.basename(f)));
      const w = await swFull();
      check('멈춘 뒤 service worker 정리', w.runs === 0 && w.badge === '', w);
      check('멈춘 뒤 스크롤 위치 복원', Math.abs((await main('scrollY')) - 0) < 1);
    } finally {
      await sw(`stillActive = self.__origStill`);
    }
    await closePicker();
  },

  /* 실제로 다른 탭을 열었다 닫아도, 다른 탭 화면(자홍색)이 저장된 이미지에 섞이지 않는다 */
  async fullPageSwitch() {
    await freshPage(FULL_URL('?bands=80'));
    await activate();
    const before = new Set(listFiles());
    await key('Enter', SHIFT);
    await sleep(1800);
    const { targetId } = await cdp.send('Target.createTarget', { url: 'data:text/html,<body style="margin:0;background:rgb(250,0,250)"></body>' });
    await sleep(2500);
    const activeUrl = await sw(`chrome.tabs.query({ active: true }).then((t) => t.map((x) => (x.url || x.pendingUrl || '').slice(0, 24)))`);
    await cdp.send('Target.closeTarget', { targetId });
    await cdp.send('Target.activateTarget', { targetId: pageTargetId });
    for (let i = 0; i < 600; i++) {
      if (!(await iso('!!window.__cleanShot.state.busy').catch(() => false))) break;
      await sleep(50);
    }
    await sleep(1500);
    let t = await toastText().catch(() => '');
    const files = newPngs(before);
    let magenta = 0;
    for (const f of files) {
      const img = decodePng(fs.readFileSync(f));
      for (let y = 0; y < img.height; y += 7) for (let x = 0; x < img.width; x += 13) if (sameRgb(pixel(img, x, y), [250, 0, 250])) magenta++;
    }
    console.log(`   다른 탭 연 동안 활성 탭: ${JSON.stringify(activeUrl)} → 결과: ${files.length ? '끝까지 찍어 저장' : '멈춤'} ${t}`);
    check('다른 탭을 연 동안 그 탭 화면이 이미지에 섞이지 않음', magenta === 0, { files: files.map((f) => path.basename(f)), magenta });
    const w = await swFull();
    check('다른 탭 시험 뒤 service worker 정리', w.runs === 0 && w.badge === '', w);
    await closePicker();
  },

  /* 너무 긴 페이지: 캔버스 한도(시험에서 1500px 로 줄임)까지만 저장하고 알린다 */
  async fullPageTruncate() {
    await freshPage(FULL_URL());
    const W = await main('document.documentElement.clientWidth');
    const L = await fullLayout();
    await sw(`FULL_LIMITS.area = ${Math.round(W * DPR)} * ${Math.round(1500 * DPR)}`);
    try {
      await activate();
      const shot = await fullShot(() => key('Enter', SHIFT), { want: /너무 길어/ });
      if (!shot.img) { check('긴 페이지: PNG 저장', false, `파일 없음 ${JSON.stringify(shot.toasts)}`); return; }
      const img = shot.img;
      check('긴 페이지: 한도 높이까지만 저장', Math.abs(img.height - 1500 * DPR) <= 1 && Math.abs(img.width - W * DPR) <= 1, `${img.width}x${img.height}`);
      check('긴 페이지: 잘랐다는 안내', shot.toasts.some((t) => /너무 길어 위에서 1500px 까지만/.test(t)), shot.toasts);
      const col = columnErrors(img, 1000, DPR, fullExpect(L, 1500));
      check('긴 페이지: 저장한 부분의 세로줄 전체가 문서와 같음', col.length === 0, col.slice(0, 4));
      check('긴 페이지: 바닥글은 저장한 부분의 맨 아래에', sameRgb(pixel(img, Math.round(1000 * DPR), Math.round(1480 * DPR)), FTR), pixel(img, Math.round(1000 * DPR), Math.round(1480 * DPR)));
    } finally {
      await sw(`FULL_LIMITS.area = 2 ** 26`);
    }
    await sleep(900);
  },

  /* 페이지 확대 150% 에서도 이어 붙인 자리가 맞는지 */
  async fullPageZoom() {
    await freshPage(FULL_URL());
    await sw(`(async () => { const [tab] = await chrome.tabs.query({ url: 'http://127.0.0.1:${WEB}/*' }); await chrome.tabs.setZoom(tab.id, 1.5); })()`);
    await sleep(500);
    try {
      const L = await fullLayout();
      await activate();
      const shot = await fullShot(() => key('Enter', SHIFT));
      if (!shot.img) { check('확대 150% 전체 페이지: PNG 저장', false, `파일 없음 ${JSON.stringify(shot.toasts)}`); return; }
      const img = shot.img;
      const z = DPR * 1.5;
      const X = 600; // 확대하면 화면 너비가 약 850 CSS px 로 줄어든다
      check('확대 150% 전체 페이지: PNG 크기 = 문서 × 배율 × 1.5', Math.abs(img.width - L.W * z) <= 2 && Math.abs(img.height - L.H * z) <= 2, `${img.width}x${img.height} 기대 ${L.W * z}x${L.H * z}`);
      const col = columnErrors(img, X, z, fullExpect(L));
      check('확대 150% 전체 페이지: 세로줄 전체가 문서와 같음 (이음매 빈 줄 없음)', col.length === 0, col.slice(0, 4));
      check('확대 150% 전체 페이지: 바닥글이 맨 아래에', sameRgb(pixel(img, Math.round(X * z), img.height - Math.round(20 * z)), FTR), pixel(img, Math.round(X * z), img.height - Math.round(20 * z)));
    } finally {
      await sw(`(async () => { const [tab] = await chrome.tabs.query({ url: 'http://127.0.0.1:${WEB}/*' }); await chrome.tabs.setZoom(tab.id, 1); })()`);
      await sleep(900);
    }
  },

  /* 가리기 없을 때 저장 시간 (빠른 경로 유지 확인) */
  async timing() {
    await freshPage();
    const runs = [];
    for (let i = 0; i < 3; i++) {
      await activate();
      const before = new Set(listFiles());
      const t0 = Date.now();
      await key('Enter');
      const f = await waitNewPng(before);
      const last = await sw(`self.__lastCapture`);
      runs.push({ none: last.ms, e2e: Date.now() - t0, ok: !!f });
      await sleep(900);
    }
    for (let i = 0; i < 3; i++) {
      await activate();
      await key('5');
      const r = await rectMain('#fixedSecret');
      await click(center(r).x, center(r).y);
      const before = new Set(listFiles());
      const t0 = Date.now();
      await key('Enter');
      const f = await waitNewPng(before);
      const last = await sw(`self.__lastCapture`);
      runs.push({ withMask: last.ms, e2e: Date.now() - t0, ok: !!f });
      await sleep(900);
    }
    console.log('   timing runs (service worker ms, e2e ms incl. polling):', JSON.stringify(runs));
    check('저장 시간 측정 완료', runs.every((x) => x.ok));
  }
};

let exitCode = 0;
try {
  await setup();
  for (const [name, fn] of Object.entries(cases)) {
    if (ONLY ? !ONLY.includes(name) : name === 'screens') continue; // screens 는 눈으로 볼 화면만 저장한다
    console.log(`\n== ${name} (DPR ${DPR})`);
    try { await fn(); } catch (err) { check(`${name} 실행`, false, String(err && err.stack || err)); }
  }
} finally {
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed (DPR ${DPR})`);
  if (failed.length) { exitCode = 1; console.log('FAILED:\n' + failed.map((f) => ' - ' + f.name).join('\n')); }
  if (consoleLines.length) console.log('page console:', consoleLines.slice(-10));
  cdp.close();
  proc.kill();
  servers.forEach((s) => s.close());
  await sleep(500);
  try { fs.rmSync(WORK, { recursive: true, force: true }); } catch (_) { /* 브라우저가 아직 파일을 잡고 있을 수 있음 */ }
  process.exitCode = exitCode;
}
