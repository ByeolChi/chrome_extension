// ClickGuide 받은 화면 + CleanShot Picker "가이드로 보내기" E2E (Playwright Chromium + CDP 직접 제어)
// 실행: 저장소 최상위에서 node tests/e2e/click-guide/inbox.mjs [--headed]
// 확장 셋을 함께 띄운다: ClickGuide(원본 폴더), CleanShot Picker 시험용 사본(host_permissions 만 더함 — key 는 그대로라 ID 고정),
// key 없는 "낯선 확장"(아무 ID). 확장 ID 는 두 manifest 의 key 로 정해진다.
//  1. CleanShot 피커에서 가리기(5)로 비밀번호 칸을 가리고 G 를 누르면 ClickGuide 의 받은 화면에 들어간다:
//     가린 곳이 검게 칠해진 그림(ClickGuide 설정대로 JPEG), 주소·제목, 확장 아이콘 배지 수
//  2. 편집기 위쪽 받은 화면 띠: 그림·제목, 넣을 자리 "1단계 뒤에" → 메모 단계로 들어감, 되돌리기(받은 화면으로 돌아감)·다시 하기
//  3. 열어 둔 편집기에 새로 받은 화면이 바로 보임(한글 ㅎ 키), 버리기(스크린샷도 지움)와 알림의 되돌리기, 새 가이드로 만들기
//  4. 낯선 확장·웹페이지는 보낼 수 없음, 깨진 그림·판이 다른 메시지는 거절, 20장이 차면 거절하고 피커는 정리한 상태를 둠
//  5. ClickGuide 가 녹화하는 중에도 받고(녹화는 그대로), 피커에서 누른 것은 녹화 단계가 되지 않음
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launchChromium, evaluate, sleep } from './cdp.mjs';
import { startServers } from './server.mjs';
import { tempDir } from '../lib/chromium.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const CG_SRC = path.resolve(process.env.CG_EXT || path.join(ROOT, 'click-guide'));
const CS_SRC = path.join(ROOT, 'cleanshot-picker');
const WORK = tempDir('click-guide-inbox-');
const CS_COPY = path.join(WORK, 'cleanshot');
const STRANGER = path.join(WORK, 'stranger');
const PROFILE = path.join(WORK, 'profile');
const PORT = Number(process.env.CDP_PORT) || 9307;
const P1 = 18961;
const A = `http://127.0.0.1:${P1}`;
const HEADED = process.argv.includes('--headed');
const CG_ID = 'aiageoiblanbjihfdogienmgjokgdhil';
const CS_ID = 'fdhmaehlpgpegiemhcfhffecnendgibe';

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`);
}

/* ---------------- 시험용 확장 사본 ---------------- */
function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (e.name === 'dist' || e.name.endsWith('.pem')) continue;
    const a = path.join(from, e.name);
    const b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b); else fs.copyFileSync(a, b);
  }
}
fs.rmSync(WORK, { recursive: true, force: true });
copyDir(CS_SRC, CS_COPY);
const man = JSON.parse(fs.readFileSync(path.join(CS_SRC, 'manifest.json'), 'utf8'));
man.host_permissions = ['<all_urls>'];   // CDP 로는 activeTab(사용자 클릭)을 줄 수 없다 — key 는 그대로 둬 ID 가 같다
fs.writeFileSync(path.join(CS_COPY, 'manifest.json'), JSON.stringify(man, null, 2));
fs.mkdirSync(STRANGER, { recursive: true });
fs.writeFileSync(path.join(STRANGER, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Stranger', version: '1.0', background: { service_worker: 'sw.js' } }));
fs.writeFileSync(path.join(STRANGER, 'sw.js'), '// 아무것도 하지 않는다\n');
fs.writeFileSync(path.join(STRANGER, 'p.html'), '<!doctype html><title>stranger</title>');

const servers = await startServers([P1]);
const { proc, cdp } = await launchChromium({ extPath: [CG_SRC, CS_COPY, STRANGER].join(','), userDataDir: PROFILE, port: PORT, headless: !HEADED });

/* ---------------- 대상·실행 컨텍스트 ---------------- */
const contexts = new Map();
cdp.on((m) => {
  if (!m.sessionId) return;
  if (m.method === 'Runtime.executionContextCreated') {
    if (!contexts.has(m.sessionId)) contexts.set(m.sessionId, new Map());
    contexts.get(m.sessionId).set(m.params.context.id, m.params.context);
  } else if (m.method === 'Runtime.executionContextDestroyed') {
    const c = contexts.get(m.sessionId); if (c) c.delete(m.params.executionContextId);
  } else if (m.method === 'Runtime.executionContextsCleared') {
    contexts.set(m.sessionId, new Map());
  } else if (m.method === 'Page.javascriptDialogOpening') {
    cdp.send('Page.handleJavaScriptDialog', { accept: true }, m.sessionId).catch(() => {});
  }
});
await cdp.send('Target.setDiscoverTargets', { discover: true });

async function swTarget(re) {
  for (let i = 0; i < 60; i++) {
    const { targetInfos } = await cdp.send('Target.getTargets');
    const t = targetInfos.find((x) => x.type === 'service_worker' && re.test(x.url));
    if (t) return t;
    await sleep(200);
  }
  return null;
}
const cgSw = await swTarget(/service-worker\.js$/);
const csSw = await swTarget(/\/background\.js$/);
const stSw = await swTarget(/\/sw\.js$/);
if (!cgSw || !csSw || !stSw) throw new Error('확장 서비스 워커를 찾지 못했습니다');
const STRANGER_ID = new URL(stSw.url).host;

async function attach(targetId) {
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  await cdp.send('Runtime.enable', {}, sessionId);
  return sessionId;
}
async function openPage(url) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const sessionId = await attach(targetId);
  await cdp.send('Page.enable', {}, sessionId);
  const page = { targetId, sessionId, url };
  if (url) await navigate(page, url);
  return page;
}
async function navigate(page, url) {
  const loaded = cdp.waitFor((m) => m.sessionId === page.sessionId && m.method === 'Page.loadEventFired', 15000);
  await cdp.send('Page.navigate', { url }, page.sessionId);
  await loaded;
  page.url = url;
}
const pageEval = (page, expr) => evaluate(cdp, page.sessionId, expr);
const csS = await attach(csSw.targetId);
const csEval = (expr) => evaluate(cdp, csS, expr);
const cgExt = await openPage(`chrome-extension://${CG_ID}/src/options/options.html`);
const cgEval = (expr) => pageEval(cgExt, expr);
const cgSend = (msg) => cgEval(`chrome.runtime.sendMessage(${JSON.stringify(msg)})`);
const inbox = () => cgEval(`chrome.storage.local.get('cg_inbox').then((g) => g.cg_inbox || [])`);
const badge = () => cgEval(`chrome.action.getBadgeText({})`);
const shotInfo = (id) => cgEval(`import('/src/common/db.js').then((db) => db.getShot(${JSON.stringify(id)})).then(async (b) => {
  if (!b) return null;
  const bmp = await createImageBitmap(b);
  return { type: b.type, w: bmp.width, h: bmp.height };
})`);
const stepsOf = (sid) => cgEval(`import('/src/common/db.js').then((db) => db.getSteps(${JSON.stringify(sid)})).then((ss) => ss.map((s) => ({ id: s.id, index: s.index, type: s.type, source: s.source || '', shotId: s.shotId, title: s.title, url: s.url })))`);
const state = async () => ((await cgSend({ type: 'GET_STATE' })) || {}).state || {};

/* 저장된 스크린샷에서 화면 사각형(CSS px) 안쪽이 얼마나 검은지 (가장자리 4px 은 빼고 본다) */
const darkRatio = (shotId, r, viewW) => cgEval(`(async () => {
  const db = await import('/src/common/db.js');
  const blob = await db.getShot(${JSON.stringify(shotId)});
  const bmp = await createImageBitmap(blob);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(bmp, 0, 0);
  const k = bmp.width / ${viewW};
  const r = ${JSON.stringify(r)};
  const x = Math.round((r.x + 4) * k), y = Math.round((r.y + 4) * k);
  const w = Math.max(1, Math.round((r.w - 8) * k)), h = Math.max(1, Math.round((r.h - 8) * k));
  const d = ctx.getImageData(x, y, w, h).data;
  let dark = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) { n++; if (d[i] < 40 && d[i + 1] < 40 && d[i + 2] < 40) dark++; }
  return Math.round((dark / n) * 100) / 100;
})()`);

async function until(fn, ms = 6000, every = 120) {
  const t0 = Date.now();
  let v;
  while (Date.now() - t0 < ms) {
    v = await fn();
    if (v) return v;
    await sleep(every);
  }
  return v;
}

/* ---------------- 웹페이지와 CleanShot 피커 ---------------- */
const P = await openPage(`${A}/cont.html`);
await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }, P.sessionId);
async function activate(page) {
  await cdp.send('Target.activateTarget', { targetId: page.targetId });
  await cgEval(`chrome.tabs.query({ url: '${A}/*' }).then((ts) => ts[0] && chrome.tabs.update(ts[0].id, { active: true })).then(() => true)`);
  await sleep(200);
}
function pickerCtx() {
  for (const c of (contexts.get(P.sessionId) || new Map()).values()) {
    if (c.auxData && c.auxData.type === 'isolated' && c.name === 'CleanShot Picker') return c.id;
  }
  return null;
}
const iso = (expr) => evaluate(cdp, P.sessionId, expr, { contextId: pickerCtx() });
const pickerOn = () => iso(`!!(window.__cleanShot && window.__cleanShot.state.active)`).catch(() => false);
const toastText = () => iso(`(() => { const h = document.getElementById('__cleanshot_host__'); const r = h && chrome.dom.openOrClosedShadowRoot(h); const t = r && r.querySelector('.toast'); return t ? t.textContent : ''; })()`).catch(() => '');
async function openPicker() {
  await activate(P);
  await csEval(`(async () => { await chrome.storage.sync.set({ forceRemove: false, barTop: false }); const [tab] = await chrome.tabs.query({ url: '${A}/*' }); await togglePicker(tab); return true; })()`);
  await until(async () => pickerCtx() && await pickerOn(), 5000, 50);
  await sleep(150);
}
async function closePicker() {
  for (let i = 0; i < 4 && await pickerOn(); i++) await key('Escape', 'Escape', 27);
}
async function key(k, code, vk, text) {
  const base = { key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  await cdp.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...base, ...(text ? { text, unmodifiedText: text } : {}) }, P.sessionId);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base }, P.sessionId);
  await sleep(60);
}
const pressG = () => key('g', 'KeyG', 71, 'g');
const pressHieut = () => key('ㅎ', 'KeyG', 71, 'ㅎ');
async function click(x, y) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, P.sessionId);
  await sleep(40);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 }, P.sessionId);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 }, P.sessionId);
  await sleep(80);
}
/* G 를 누르고 피커 알림을 기다린다 (보냈으면 곧 닫히므로 자주 본다) */
async function sendAndToast(press = pressG, re = /ClickGuide 로 보/) {
  await press();
  let t = '';
  for (const t0 = Date.now(); Date.now() - t0 < 8000; await sleep(25)) {
    t = await toastText();
    if (re.test(t)) break;
  }
  return t;
}
const rectOf = (sel) => pageEval(P, `(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);

/* ---------------- 편집기 ---------------- */
const inboxView = (ed) => pageEval(ed, `(() => {
  const box = document.getElementById('inbox');
  return {
    shown: !box.hidden,
    count: document.getElementById('inbox-count').textContent,
    items: [...box.querySelectorAll('.inbox-item')].map((li) => ({ id: li.dataset.id, title: li.querySelector('.inbox-title').textContent, img: li.querySelector('img').naturalWidth })),
    at: [...document.querySelectorAll('#inbox-at option')].map((o) => o.textContent),
    steps: [...document.querySelectorAll('li.step')].map((li) => li.querySelector('.s-title').value),
    toast: (() => { const t = document.getElementById('toast'); return t && !t.hidden ? t.textContent : ''; })()
  };
})()`).catch((e) => ({ error: e.message, items: [], steps: [] }));
async function history(ed, which, label) {
  await until(() => pageEval(ed, `(() => { const b = document.getElementById('${which === 'undo' ? 'btn-undo' : 'btn-redo'}'); if (b.disabled) return false; b.click(); return true; })()`), 6000, 100);
  const want = `${which === 'undo' ? '되돌렸습니다' : '다시 했습니다'}: ${label}`;
  return until(async () => { const t = (await inboxView(ed)).toast; return t && t.includes(want) ? t : null; }, 8000, 100);
}

try {
  check('0-1 확장 ID: ClickGuide·CleanShot 은 manifest key 로 고정, 낯선 확장은 다른 ID',
    new URL(cgSw.url).host === CG_ID && new URL(csSw.url).host === CS_ID && STRANGER_ID !== CS_ID,
    { cg: new URL(cgSw.url).host, cs: new URL(csSw.url).host, stranger: STRANGER_ID });
  await cgEval(`chrome.storage.local.set({ cg_settings: {} }).then(() => true)`);
  const hello = await csEval(`new Promise((r) => chrome.runtime.sendMessage('${CG_ID}', { type: 'CLICKGUIDE_HELLO' }, (x) => r(x || chrome.runtime.lastError.message)))`);
  check('0-2 CleanShot 이 ClickGuide 에 인사하면 판과 버전을 알려 줌', hello && hello.ok && hello.v === 1 && /^\d+\.\d+\.\d+$/.test(hello.version), hello);

  /* ============ 1. 가리고 G 로 보내기 ============ */
  await openPicker();
  check('1-0 CleanShot 피커에 [가이드로] 단추', await iso(`!!chrome.dom.openOrClosedShadowRoot(document.getElementById('__cleanshot_host__')).querySelector('button.guide')`));
  const secret = await rectOf('#secret');
  await key('5', 'Digit5', 53, '5');
  await click(secret.x + secret.w / 2, secret.y + secret.h / 2);
  const masked = await iso(`window.__cleanShot.state.masks.length`);
  const t1 = await sendAndToast();
  check('1-1 G 를 누르면 ClickGuide 로 보내고 알림 (받은 화면 수·넣을 곳 안내)', /ClickGuide 로 보냈습니다 \(받은 화면 1장\)/.test(t1) && /편집기 위쪽/.test(t1), t1);
  const box1 = await until(async () => { const x = await inbox(); return x.length === 1 ? x : null; });
  const it1 = box1 && box1[0];
  check('1-2 받은 화면 목록에 주소·제목·시각과 함께 들어감', it1 && it1.pageUrl === `${A}/cont.html` && it1.pageTitle === '이어서 녹화 시험' && it1.area === false && it1.from === 'cleanshot' && Math.abs(Date.now() - it1.at) < 60000,
    it1 && { pageUrl: it1.pageUrl, pageTitle: it1.pageTitle, area: it1.area, from: it1.from });
  const view = await pageEval(P, `({ w: document.documentElement.clientWidth })`);
  const info1 = it1 && await shotInfo(it1.shotId);
  check('1-3 그림은 ClickGuide 스크린샷처럼 JPEG·가로 1440px 이하로 다시 그려 저장', info1 && info1.type === 'image/jpeg' && info1.w === it1.width && info1.w <= 1440 && info1.w > 600, info1);
  const darkSecret = it1 && await darkRatio(it1.shotId, secret, view.w);
  const darkB1 = it1 && await darkRatio(it1.shotId, await rectOf('#b1'), view.w);
  check('1-4 CleanShot 에서 가린 비밀번호 칸이 받은 그림에도 검게 칠해짐 (다른 곳은 그대로)', masked === 1 && darkSecret > 0.9 && darkB1 < 0.2, { masked, darkSecret, darkB1 });
  check('1-5 확장 아이콘 배지에 받은 화면 수', (await badge()) === '1', await badge());
  check('1-6 보낸 뒤 피커는 닫힘 (전체 복원)', !!(await until(async () => !(await pickerOn()), 3000)), '');

  /* ============ 2. 편집기에서 넣기 ============ */
  const G = await cgEval(`(async () => {
    const db = await import('/src/common/db.js');
    const s = await db.createSession({ name: '받은 화면 시험' });
    for (let i = 0; i < 2; i++) await db.putStep({ id: db.uid('stp'), sessionId: s.id, index: i, type: 'click', url: '${A}/cont.html', title: '단계 ' + (i + 1), description: '', el: { tag: 'button', label: 'b' + i }, shotId: null, redactions: [], highlight: false });
    await db.updateSession(s.id, { stepCount: 2 });
    return s.id;
  })()`);
  const ed = await openPage(`chrome-extension://${CG_ID}/src/editor/editor.html?session=${G}`);
  let v = await until(async () => { const x = await inboxView(ed); return x.shown && x.items.length === 1 && x.items[0].img > 0 ? x : null; }) || await inboxView(ed);
  check('2-1 편집기 위쪽에 받은 화면 띠 (그림·제목·넣을 자리)', v.shown && v.count === '1' && v.items[0].title === '‘이어서 녹화 시험’ 화면' && v.items[0].img > 0 && v.at.join() === '맨 끝에,맨 앞에,1단계 뒤에', v);
  await pageEval(ed, `(() => { const s = document.getElementById('inbox-at'); s.value = '1'; s.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#inbox .inbox-put').click(); return true; })()`);
  let steps = await until(async () => { const x = await stepsOf(G); return x.length === 3 ? x : null; }) || await stepsOf(G);
  check('2-2 "1단계 뒤에" 넣으면 화면이 붙은 메모 단계로 들어감', steps.length === 3 && steps[1].type === 'note' && steps[1].source === 'cleanshot' && steps[1].shotId === it1.shotId
    && steps[1].title === '‘이어서 녹화 시험’ 화면' && steps[1].url === `${A}/cont.html` && steps.map((s) => s.index).join() === '0,1,2', steps.map((s) => `${s.index}:${s.type}:${s.title}`));
  v = await until(async () => { const x = await inboxView(ed); return !x.shown ? x : null; }) || await inboxView(ed);
  check('2-3 넣은 화면은 받은 화면에서 빠지고 띠가 사라짐, 배지도 지움', !v.shown && (await inbox()).length === 0 && (await badge()) === '', { shown: v.shown, badge: await badge() });
  check('2-4 편집기 알림에 넣은 자리와 [되돌리기]', /받은 화면 1장을 1단계 뒤에 넣었습니다/.test(v.toast) && /되돌리기/.test(v.toast), v.toast);
  let h = await history(ed, 'undo', '받은 화면 넣기');
  steps = await stepsOf(G);
  const back = await inbox();
  check('2-5 되돌리면 단계가 빠지고 받은 화면으로 돌아감 (스크린샷은 그대로)', steps.length === 2 && back.length === 1 && back[0].id === it1.id && !!(await shotInfo(it1.shotId)),
    { steps: steps.length, inbox: back.length, h });
  h = await history(ed, 'redo', '받은 화면 넣기');
  steps = await stepsOf(G);
  check('2-6 다시 하면 다시 들어감', steps.length === 3 && steps[1].shotId === it1.shotId && (await inbox()).length === 0, { steps: steps.length, h });

  /* ============ 3. 열어 둔 편집기에 바로 보임, 버리기, 새 가이드 ============ */
  await openPicker();
  const t3 = await sendAndToast(pressHieut);
  v = await until(async () => { const x = await inboxView(ed); return x.shown && x.items.length === 1 ? x : null; }) || await inboxView(ed);
  check('3-1 한글 입력 상태의 ㅎ 로도 보냄, 열어 둔 편집기에 새로 고치지 않아도 보임', /ClickGuide 로 보냈습니다/.test(t3) && v.shown && v.items.length === 1, { t3, n: v.items.length });
  const it3 = (await inbox())[0];
  await pageEval(ed, `document.querySelector('#inbox .inbox-drop').click(), true`);
  v = await until(async () => { const x = await inboxView(ed); return !x.shown && /버렸습니다/.test(x.toast) ? x : null; }) || await inboxView(ed);
  check('3-2 버리기: 받은 화면에서 빠지고 스크린샷도 지움', !v.shown && (await inbox()).length === 0 && !(await shotInfo(it3.shotId)), { shown: v.shown, shot: !!(await shotInfo(it3.shotId)) });
  await pageEval(ed, `document.querySelector('#toast .toast-act').click(), true`);
  v = await until(async () => { const x = await inboxView(ed); return x.shown && x.items.length === 1 ? x : null; }) || await inboxView(ed);
  check('3-3 알림의 [되돌리기]로 스크린샷과 함께 돌아옴', v.items.length === 1 && v.items[0].id === it3.id && !!(await shotInfo(it3.shotId)), v.items);
  const sessionsBefore = await cgEval(`import('/src/common/db.js').then((db) => db.listSessions()).then((x) => x.length)`);
  await pageEval(ed, `document.getElementById('inbox-new').click(), true`);
  const newId = await until(async () => { const u = await pageEval(ed, `new URLSearchParams(location.search).get('session')`); return u && u !== G ? u : null; });
  steps = newId ? await stepsOf(newId) : [];
  check('3-4 새 가이드로 만들기: 받은 화면만으로 가이드를 만들고 그 가이드를 엶', newId && steps.length === 1 && steps[0].source === 'cleanshot' && steps[0].shotId === it3.shotId && (await inbox()).length === 0
    && (await cgEval(`import('/src/common/db.js').then((db) => db.listSessions()).then((x) => x.length)`)) === sessionsBefore + 1, { newId, steps: steps.length });

  /* 두 장을 "맨 끝에" 차례로 넣기, 넣기를 되돌린 뒤 버린 화면은 다시 하기로 못 넣음 */
  // 보낼 때까지 (피커가 이미 켜져 있으면 열지 않고 바로 G)
  for (let tries = 0; tries < 5 && (await inbox()).length < 2; tries++) {
    if (!(await pickerOn())) await openPicker();
    await sendAndToast(pressG, /ClickGuide 로 보냈습니다/);
    await until(async () => !(await pickerOn()), 3000);
  }
  v = await until(async () => { const x = await inboxView(ed); return x.shown && x.items.length === 2 ? x : null; }) || await inboxView(ed);
  const two = await inbox();
  const shotOf = (id) => (two.find((x) => x.id === id) || {}).shotId;
  const firstId = v.items[0] && v.items[0].id;
  const secondId = v.items[1] && v.items[1].id;
  await pageEval(ed, `document.querySelector('#inbox .inbox-item[data-id="${firstId}"] .inbox-put').click(), true`);
  await until(async () => { const x = await inboxView(ed); return x.items.length === 1 ? x : null; });
  const atLabel = await pageEval(ed, `document.getElementById('inbox-at').selectedOptions[0].textContent`);
  await pageEval(ed, `document.querySelector('#inbox .inbox-item[data-id="${secondId}"] .inbox-put').click(), true`);
  steps = await until(async () => { const x = await stepsOf(newId); return x.length === 3 ? x : null; }) || await stepsOf(newId);
  check('3-5 "맨 끝에"로 한 장 넣은 뒤에도 넣을 자리는 "맨 끝에" 그대로, 다음 장은 그 뒤에', atLabel === '맨 끝에' && steps.length === 3 && steps[1].shotId === shotOf(firstId) && steps[2].shotId === shotOf(secondId),
    { atLabel, steps: steps.map((s) => s.shotId), first: shotOf(firstId), second: shotOf(secondId) });
  await history(ed, 'undo', '받은 화면 넣기');
  await until(async () => { const x = await inboxView(ed); return x.items.length === 1 ? x : null; });
  await pageEval(ed, `document.querySelector('#inbox .inbox-drop').click(), true`);
  await until(async () => { const x = await inboxView(ed); return !x.shown && /버렸습니다/.test(x.toast) ? x : null; });
  await until(() => pageEval(ed, `(() => { const b = document.getElementById('btn-redo'); if (b.disabled) return false; b.click(); return true; })()`), 6000, 100);
  const tRedo = await until(async () => { const t = (await inboxView(ed)).toast; return /다시 하지 못했습니다|다시 했습니다/.test(t) ? t : null; }, 8000, 100);
  steps = await stepsOf(newId);
  check('3-6 넣기를 되돌린 뒤 그 화면을 버렸으면 다시 하기는 넣지 않고 까닭을 알림 (지운 스크린샷을 가리키는 단계가 생기지 않음)',
    /다시 하지 못했습니다/.test(tRedo || '') && steps.length === 2 && !steps.some((s) => s.shotId === shotOf(secondId)) && (await inbox()).length === 0, { tRedo, steps: steps.map((s) => s.shotId) });

  /* ============ 4. 거절 ============ */
  const stranger = await openPage(`chrome-extension://${STRANGER_ID}/p.html`);
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const rs = await pageEval(stranger, `new Promise((r) => chrome.runtime.sendMessage('${CG_ID}', { type: 'CLICKGUIDE_INBOX_ADD', v: 1, image: '${PNG}', pageUrl: 'https://evil.example/' }, (x) => r(x || { lastError: chrome.runtime.lastError && chrome.runtime.lastError.message })))`);
  check('4-1 다른 확장(낯선 ID)이 보낸 것은 거절', rs && rs.ok === false && rs.error === 'not allowed' && (await inbox()).length === 0, rs);
  const web = await pageEval(P, `typeof chrome === 'undefined' || !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function'`);
  check('4-2 웹페이지에는 ClickGuide 로 보낼 통로가 없음 (externally_connectable 없음)', web === true, String(web));
  const bad = await csEval(`CGX.send({ type: 'CLICKGUIDE_INBOX_ADD', v: 1, image: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' })`);
  const badV = await csEval(`CGX.send({ type: 'CLICKGUIDE_INBOX_ADD', v: 2, image: '${PNG}' })`);
  const broken = await csEval(`CGX.send(CGX.message({ image: 'data:image/png;base64,AAAA' }))`);
  check('4-3 그림이 아닌 것(SVG)·판이 다른 메시지·열 수 없는 그림은 까닭과 함께 거절', bad.ok === false && /PNG/.test(bad.error) && badV.ok === false && /버전/.test(badV.error)
    && broken.ok === false && /열 수 없습니다/.test(broken.error) && (await inbox()).length === 0, { bad, badV, broken });
  // 20장 채우기
  const filled = await csEval(`(async () => { let last = null; for (let i = 0; i < 20; i++) last = await CGX.send(CGX.message({ image: '${PNG}', pageUrl: '${A}/x' + i })); return last; })()`);
  const over = await csEval(`CGX.send(CGX.message({ image: '${PNG}' }))`);
  check('4-4 받은 화면이 20장 차면 거절 (꽉 참 표시와 안내)', filled.ok && filled.count === 20 && over.ok === false && over.full === true && /20장/.test(over.error) && (await inbox()).length === 20, { filled, over });
  check('4-5 배지에 20', (await badge()) === '20', await badge());
  await openPicker();
  const tFull = await sendAndToast(pressG, /보내지 못했습니다/);
  check('4-6 피커는 못 보낸 까닭을 알리고 정리한 상태로 남음', /ClickGuide 로 보내지 못했습니다 · 받은 화면이 20장/.test(tFull) && await pickerOn(), tFull);
  await closePicker();
  const all = await inbox();
  await cgSend({ type: 'INBOX_TAKE', ids: all.map((x) => x.id), dropShots: true });
  check('4-7 (정리) 받은 화면을 모두 버림', (await inbox()).length === 0 && (await badge()) === '', await badge());

  /* ============ 5. ClickGuide 가 녹화하는 중 ============ */
  await activate(P);
  const tabId = await cgEval(`chrome.tabs.query({ url: '${A}/*' }).then((ts) => ts[0].id)`);
  const r5 = await cgSend({ type: 'START', tabId });
  await sleep(900);
  await openPicker();
  await key('5', 'Digit5', 53, '5');
  const b2 = await rectOf('#b2');
  await click(b2.x + b2.w / 2, b2.y + b2.h / 2);   // 피커의 가리기 — ClickGuide 녹화 단계가 되면 안 된다
  const masked5 = await iso(`window.__cleanShot.state.masks.length`);
  const gb = await iso(`(() => { const r = chrome.dom.openOrClosedShadowRoot(document.getElementById('__cleanshot_host__')).querySelector('button.guide').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const t5 = await sendAndToast(() => click(gb.x, gb.y));   // 툴바의 [가이드로] — 이것도 녹화 단계가 되면 안 된다
  await sleep(1500);
  const st5 = await state();
  const rec5 = st5.sessionId ? await stepsOf(st5.sessionId) : [];
  const said5 = rec5.map((s) => s.title);
  check('5-1 녹화하는 중에도 받고, 피커 알림은 녹화를 마친 뒤 넣으라고 안내', r5 && r5.ok && /녹화를 마친 뒤/.test(t5) && (await inbox()).length === 1, { t5, r5: r5 && r5.ok });
  check('5-2 피커로 가린 버튼 클릭은 녹화 단계가 되지 않음', masked5 === 1 && !said5.some((x) => /둘째/.test(x)), { masked5, steps: said5 });
  check('5-3 피커 툴바 단추를 누른 것도 녹화 단계가 되지 않음 (녹화는 그대로)', st5.recording && st5.stepCount === 0 && rec5.length === 0, { recording: st5.recording, stepCount: st5.stepCount, steps: said5 });
  check('5-4 녹화 중 배지는 녹화 단계 수', (await badge()) === '0', await badge());
  await closePicker();
  await click(b2.x + b2.w / 2, b2.y + b2.h / 2);   // 피커를 닫은 뒤에는 다시 녹화된다
  const st5b = await until(async () => { const x = await state(); return x.stepCount === 1 ? x : null; }, 5000) || await state();
  check('5-5 피커를 닫은 뒤 페이지를 누르면 다시 녹화 단계가 됨', st5b.stepCount === 1, { stepCount: st5b.stepCount });
  await cgSend({ type: 'STOP', discard: true });
  await until(async () => !(await state()).recording);
  check('5-6 녹화를 끝내면 배지가 받은 화면 수로', (await until(async () => ((await badge()) === '1' ? '1' : null), 3000)) === '1', await badge());
} catch (e) {
  check('시험 진행 중 예외', false, (e && e.stack) || String(e));
} finally {
  try { cdp.close(); } catch (_) { /* noop */ }
  try { proc.kill(); } catch (_) { /* noop */ }
  for (const s of servers) s.close();
}
const failed = results.filter((x) => !x.ok).length;
console.log(`\n결과: ${results.length - failed} / ${results.length} 통과`);
process.exit(failed ? 1 : 0);
