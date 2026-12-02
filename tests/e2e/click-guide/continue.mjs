// ClickGuide 이어서 녹화 E2E (Playwright Chromium + CDP 직접 제어)
// 실행: 저장소 최상위에서 node tests/e2e/click-guide/continue.mjs [--headed]
//  1. 시험 페이지(cont.html)에서 단추 둘을 눌러 가이드를 만든다
//  2. 편집기 [이어서 녹화]: 마지막 단계의 화면이 열린 탭에서 녹화가 시작되고(바 글자 "이어서 녹화 · n단계 추가"),
//     녹화하는 동안 그 가이드의 편집기는 읽기 전용, 새 녹화·이어서 녹화는 거절. 끝내면 그 편집기가 새로 읽고 앞으로 나오며
//     새 단계가 맨 끝에 붙는다. 편집기 [되돌리기]로 새 단계를 뺐다가 [다시 하기]로 되살린다
//  3. 단계 메뉴 "이 단계 뒤에 이어서 녹화": 새 단계가 그 자리에 끼워진다
//  4. 단계 메뉴 "이 단계 다시 녹화": 같은 종류의 동작(클릭)을 하면 저절로 끝나고 그 자리를 갈음한다.
//     사용자가 고친 제목은 남고, [되돌리기]로 옛 단계(스크린샷 포함)가 돌아온다. 메모 단계는 다시 녹화할 수 없다
//  5. 이어서 녹화를 "기록 버리고 중단"하면 새 단계만 지우고 가이드는 그대로
//  6. 그 화면이 열린 탭이 없으면 새 탭으로 열고 녹화, 주소가 없는 가이드는 이유를 알리고 거절, 팝업의 가이드 목록
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChromium, evaluate, sleep } from './cdp.mjs';
import { startServers } from './server.mjs';
import { tempDir } from '../lib/chromium.mjs';

const EXT = path.resolve(process.env.CG_EXT || fileURLToPath(new URL('../../../click-guide', import.meta.url)));
const PROFILE = tempDir('click-guide-continue-');
const PORT = Number(process.env.CDP_PORT) || 9305;
const P1 = 18951;
const A = `http://127.0.0.1:${P1}`;
const HEADED = process.argv.includes('--headed');

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

const servers = await startServers([P1]);
const { proc, cdp } = await launchChromium({ extPath: EXT, userDataDir: PROFILE, port: PORT, headless: !HEADED });

/* ---------------- 대상·실행 컨텍스트 ---------------- */
const contexts = new Map();   // sessionId -> Map(contextId -> context)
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
let extId = null;
for (let i = 0; i < 60 && !extId; i++) {
  const { targetInfos } = await cdp.send('Target.getTargets');
  const sw = targetInfos.find((t) => t.type === 'service_worker' && /service-worker\.js$/.test(t.url));
  if (sw) extId = new URL(sw.url).host;
  else await sleep(200);
}
if (!extId) throw new Error('확장 서비스 워커를 찾지 못했습니다');

async function attach(targetId, url = '') {
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Runtime.enable', {}, sessionId);
  return { targetId, sessionId, url };
}
async function openPage(url) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const page = await attach(targetId);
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
const ext = await openPage(`chrome-extension://${extId}/src/options/options.html`);
const extEval = (expr) => pageEval(ext, expr);
const sendMsg = (msg) => extEval(`chrome.runtime.sendMessage(${JSON.stringify(msg)})`);
const state = async () => ((await sendMsg({ type: 'GET_STATE' })) || {}).state || {};

async function tabIdOf(page) {
  const info = await cdp.send('Target.getTargetInfo', { targetId: page.targetId });
  const tabs = await extEval(`chrome.tabs.query({}).then(ts => ts.map(t => ({ id: t.id, url: t.url })))`);
  const hits = tabs.filter((x) => x.url === info.targetInfo.url);
  return hits.length === 1 ? hits[0].id : null;
}
async function activate(page) {
  await cdp.send('Target.activateTarget', { targetId: page.targetId });
  const id = await tabIdOf(page);
  if (id) await extEval(`chrome.tabs.update(${id}, {active:true}).then(()=>true)`);
  await sleep(250);
}
const activeUrl = () => extEval(`chrome.tabs.query({ active: true }).then(ts => (ts[0] && ts[0].url) || '')`);
const targetsLike = async (part) => (await cdp.send('Target.getTargets')).targetInfos.filter((t) => t.type === 'page' && t.url.includes(part));

async function click(page, x, y) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, page.sessionId);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }, page.sessionId);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }, page.sessionId);
}
const B1 = [90, 40], B2 = [270, 40], B3 = [450, 40];   // site/cont.html 의 단추 셋 가운데

/* 콘텐츠 스크립트(격리된 월드)에서 녹화 바 글자 읽기 — 닫힌 shadow root 는 chrome.dom 으로만 연다 */
async function contentEval(page, expr) {
  await sleep(50);
  const { frameTree } = await cdp.send('Page.getFrameTree', {}, page.sessionId);
  const all = [...(contexts.get(page.sessionId) || new Map()).values()];
  const ctxs = all.filter((c) => c.auxData && c.auxData.type === 'isolated' && c.auxData.frameId === frameTree.frame.id && /ClickGuide/.test(c.name || ''));
  if (!ctxs.length) throw new Error('콘텐츠 스크립트 컨텍스트 없음');
  return evaluate(cdp, page.sessionId, expr, { contextId: ctxs[ctxs.length - 1].id });
}
const barText = (page) => contentEval(page, `(() => {
  const h = [...document.documentElement.children].find((n) => n.__clickguideWidget);
  const r = h && chrome.dom.openOrClosedShadowRoot(h);
  const t = r && r.querySelector('.txt');
  return t ? t.textContent.replace(/\\s+/g, ' ').trim() : null;
})()`).catch((e) => 'ERR ' + e.message);

async function stepsOf(sessionId) {
  return extEval(`(async () => {
    const db = await import('/src/common/db.js');
    const steps = await db.getSteps(${JSON.stringify(sessionId)});
    return steps.map((s) => ({ id: s.id, index: s.index, type: s.type, title: s.title, edited: !!s.edited, shotId: s.shotId, label: s.el && s.el.label, url: s.url }));
  })()`);
}
const sessionOf = (id) => extEval(`import('/src/common/db.js').then((db) => db.getSession(${JSON.stringify(id)}))`);
const shotExists = (id) => extEval(`import('/src/common/db.js').then((db) => db.getShot(${JSON.stringify(id)})).then((b) => !!b)`);
const shotCount = () => extEval(`(async () => {
  const db = await import('/src/common/db.js');
  const d = await db.openDb();
  return await new Promise((res) => { const r = d.transaction('shots').objectStore('shots').count(); r.onsuccess = () => res(r.result); });
})()`);
const labels = (steps) => steps.map((s) => (s.type === 'navigate' ? 'nav' : s.type === 'note' ? 'note' : s.label)).join(',');

async function until(fn, ms = 6000, every = 150) {
  const t0 = Date.now();
  let v;
  while (Date.now() - t0 < ms) {
    v = await fn();
    if (v) return v;
    await sleep(every);
  }
  return v;
}

/* 편집기 */
const editorInfo = (ed) => pageEval(ed, `(() => ({
  steps: [...document.querySelectorAll('li.step')].map((li) => li.querySelector('.s-title').value),
  locked: document.body.classList.contains('rec-locked'),
  banner: (() => { const b = document.getElementById('rec-banner'); return b && !b.hidden ? b.textContent.replace(/\\s+/g, ' ').trim() : ''; })(),
  toast: (() => { const t = document.getElementById('toast'); return t && !t.hidden ? t.textContent : ''; })(),
  undo: !document.getElementById('btn-undo').disabled
}))()`).catch((e) => ({ steps: [], error: e.message }));
const stepMenu = (ed, i, act) => pageEval(ed, `(() => {
  const li = document.querySelectorAll('li.step')[${i}];
  li.querySelector('.t-more').click();
  const b = li.querySelector('[data-act="${act}"]');
  const disabled = !!(b && b.disabled);
  if (b && !disabled) b.click();
  else li.querySelector('.t-more').click();
  return { found: !!b, disabled };
})()`);
const editorButton = (ed, sel) => pageEval(ed, `(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
/* 되돌리기·다시 하기는 앞 작업이 다 끝나야 켜진다 — 켜질 때까지 기다렸다 누른다 */
const pressWhenReady = (ed, sel, ms = 6000) => until(() => editorButton(ed, sel), ms, 100);
/* 되돌리기·다시 하기를 누르고 다 끝날 때까지(편집기 알림 "되돌렸습니다: 이름") 기다린다 */
async function history(ed, which, label) {
  await pressWhenReady(ed, which === 'undo' ? '#btn-undo' : '#btn-redo');
  const want = `${which === 'undo' ? '되돌렸습니다' : '다시 했습니다'}: ${label}`;
  const t = await until(async () => { const x = (await editorInfo(ed)).toast; return x && x.includes(want) ? x : null; }, 8000, 100);
  return t || (await editorInfo(ed)).toast;
}

async function waitRecording(on, ms = 8000) {
  return until(async () => { const s = await state(); return (!!s.recording === on) ? s : null; }, ms);
}

try {
  await extEval(`chrome.storage.local.set({ cg_settings: {} }).then(() => true)`);

  /* ============ 1. 가이드 만들기: 단추 둘 ============ */
  const P = await openPage(`${A}/cont.html`);
  await activate(P);
  const r0 = await sendMsg({ type: 'START', tabId: await tabIdOf(P) });
  await sleep(800);
  await click(P, ...B1); await sleep(1300);
  await click(P, ...B2); await sleep(1300);
  const G = r0 && r0.sessionId;
  await until(async () => (await stepsOf(G)).length >= 2);
  await sendMsg({ type: 'STOP', openEditor: false });
  let steps = await stepsOf(G);
  check('1-1 가이드를 만듦 (단추 둘)', r0 && r0.ok && labels(steps) === '첫째,둘째', labels(steps));

  /* ============ 2. 편집기 [이어서 녹화] → 맨 끝에 ============ */
  const ed = await openPage(`chrome-extension://${extId}/src/editor/editor.html?session=${G}`);
  await until(async () => (await editorInfo(ed)).steps.length === 2);
  const shots0 = await shotCount();
  const editorsBefore = (await targetsLike('editor.html')).length;
  check('2-0 편집기에 [이어서 녹화] 단추가 있음', await pageEval(ed, `!!document.getElementById('btn-continue')`));
  const atClick = await pageEval(ed, `(() => { const b = document.getElementById('btn-continue'); if (!b || b.disabled) return null; b.click(); return { locked: document.body.classList.contains('rec-locked'), inert: document.getElementById('doc').inert }; })()`);
  check('2-0b 누르자마자 (녹화 탭이 열리기 전에도) 편집기를 잠금 — 그 사이에 넣은 단계를 새로 녹화한 단계로 잘못 세지 않게', !!(atClick && atClick.locked && atClick.inert), atClick);
  let st = await waitRecording(true);
  check('2-1 편집기에서 이어서 녹화를 누르면 그 가이드에 녹화가 시작됨 (맨 끝에)',
    st && st.sessionId === G && st.cont && st.cont.mode === 'append' && st.cont.baseCount === 2 && st.stepCount === 2,
    JSON.stringify(st && { sessionId: st.sessionId === G, cont: st.cont, stepCount: st.stepCount }));
  check('2-2 마지막 단계의 화면이 열린 탭이 앞으로 나옴', (await activeUrl()) === `${A}/cont.html`, await activeUrl());
  await sleep(700);
  check('2-3 녹화 바: "이어서 녹화 · 0단계 추가"', /ClickGuide 이어서 녹화 · 0단계 추가/.test(await barText(P)), await barText(P));
  let info = await until(async () => { const x = await editorInfo(ed); return x.locked ? x : null; }, 3000) || await editorInfo(ed);
  check('2-4 녹화하는 동안 그 가이드의 편집기는 읽기 전용 + 안내 띠', info.locked && /이어서 녹화하는 중/.test(info.banner), JSON.stringify(info));
  const again = await sendMsg({ type: 'START', tabId: await tabIdOf(P) });
  const again2 = await sendMsg({ type: 'CONTINUE', sessionId: G, mode: 'append' });
  check('2-5 녹화하는 동안 새 녹화·이어서 녹화는 거절', again && again.ok === false && /이미 녹화/.test(again.error || '') && again2 && again2.ok === false,
    JSON.stringify({ again, again2 }));
  st = await state();
  check('2-6 거절해도 지금 녹화는 그대로', st.recording && st.sessionId === G, JSON.stringify({ recording: st.recording }));

  await click(P, ...B3);
  await until(async () => (await state()).stepCount >= 3);
  await sleep(400);
  check('2-7 녹화 바: 새 단계 수만 셈 ("1단계 추가")', /1단계 추가/.test(await barText(P)), await barText(P));
  await sendMsg({ type: 'STOP' });
  await waitRecording(false);
  info = await until(async () => { const x = await editorInfo(ed); return x.steps.length === 3 && !x.locked ? x : null; }, 8000) || await editorInfo(ed);
  steps = await stepsOf(G);
  check('2-8 끝내면 새 단계가 맨 끝에 (첫째·둘째·셋째)', labels(steps) === '첫째,둘째,셋째' && steps.map((s) => s.index).join() === '0,1,2', labels(steps));
  check('2-9 그 편집기가 새로 읽고 알림을 띄움', info.steps.length === 3 && !info.locked && /1개/.test(info.toast) && /넣었습니다/.test(info.toast), JSON.stringify(info));
  check('2-10 편집기 탭이 앞으로 나오고 편집기를 새로 열지 않음',
    /editor\.html/.test(await activeUrl()) && (await targetsLike('editor.html')).length === editorsBefore, `${await activeUrl()} 편집기 ${(await targetsLike('editor.html')).length}개`);
  const ses2 = await sessionOf(G);
  check('2-11 가이드 단계 수 3, 알림 기록은 한 번 띄우고 지움', ses2.stepCount === 3 && !ses2.continued, JSON.stringify({ stepCount: ses2.stepCount, continued: ses2.continued }));
  let h = await history(ed, 'undo', '이어서 녹화');
  check('2-12 [되돌리기]로 새로 녹화한 단계를 뺌', labels(await stepsOf(G)) === '첫째,둘째', `${labels(await stepsOf(G))} / ${h}`);
  h = await history(ed, 'redo', '이어서 녹화');
  steps = await stepsOf(G);
  check('2-13 [다시 하기]로 되살림 (스크린샷 포함)', labels(steps) === '첫째,둘째,셋째' && await shotExists(steps[2].shotId), labels(steps));
  check('2-14 스크린샷 수: 새 단계 하나만큼 늘어남', (await shotCount()) === shots0 + 1, `${shots0} → ${await shotCount()}`);

  /* ============ 3. 이 단계 뒤에 이어서 녹화 ============ */
  let m = await stepMenu(ed, 0, 'continue-after');
  st = await waitRecording(true);
  check('3-1 "이 단계 뒤에 이어서 녹화": 넣을 자리 = 그 단계 다음', m.found && st && st.cont && st.cont.mode === 'insert' && st.cont.at === 1,
    JSON.stringify({ m, cont: st && st.cont }));
  await sleep(700);
  await click(P, ...B3);
  await until(async () => (await state()).stepCount >= 4);
  await sendMsg({ type: 'STOP' });
  await waitRecording(false);
  await until(async () => (await editorInfo(ed)).steps.length === 4, 8000);
  steps = await stepsOf(G);
  check('3-2 새 단계가 첫째 단계 뒤에 끼워짐 (첫째·셋째·둘째·셋째)', labels(steps) === '첫째,셋째,둘째,셋째' && steps.map((s) => s.index).join() === '0,1,2,3', labels(steps));

  /* ============ 4. 이 단계 다시 녹화 ============ */
  // 둘째 단계(2번 자리)의 제목을 고친 뒤 다시 녹화한다 — 고친 제목은 남아야 한다
  await pageEval(ed, `(() => { const t = document.querySelectorAll('li.step')[2].querySelector('.s-title'); t.value = '내가 고친 제목'; t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await sleep(800);
  const old = (await stepsOf(G))[2];
  const shots1 = await shotCount();
  m = await stepMenu(ed, 2, 'rerecord');
  st = await waitRecording(true);
  check('4-1 "이 단계 다시 녹화": 그 단계를 갈음하는 녹화가 시작됨', m.found && !m.disabled && st && st.cont && st.cont.mode === 'replace' && st.cont.replaceId === old.id,
    JSON.stringify({ m, cont: st && st.cont }));
  await sleep(700);
  check('4-2 녹화 바: 다시 녹화할 단계 제목과 할 일', /다시 녹화: ‘내가 고친 제목’/.test(await barText(P)), await barText(P));
  await click(P, ...B1);
  const stopped = await waitRecording(false, 8000);
  check('4-3 같은 종류의 동작(클릭)을 하면 저절로 끝남', !!stopped, JSON.stringify(stopped && { recording: stopped.recording }));
  info = await until(async () => { const x = await editorInfo(ed); return x.steps.length === 4 && /다시 녹화/.test(x.toast) ? x : null; }, 8000) || await editorInfo(ed);
  steps = await stepsOf(G);
  check('4-4 그 자리를 새 클릭이 갈음하고, 고친 제목은 남음', steps.length === 4 && steps[2].id !== old.id && steps[2].label === '첫째' && steps[2].title === '내가 고친 제목' && steps[2].edited,
    JSON.stringify(steps[2]));
  check('4-5 편집기 알림에 [되돌리기]', /다시 녹화/.test(info.toast) && /되돌리기/.test(info.toast), info.toast);
  const ses4 = await sessionOf(G);
  check('4-6 옛 단계의 스크린샷은 편집기가 받아 간 뒤 지움 (스크린샷 수 그대로)', !ses4.replaced && !(await shotExists(old.shotId)) && (await shotCount()) === shots1,
    JSON.stringify({ replaced: !!ses4.replaced, oldShot: await shotExists(old.shotId), shots: `${shots1} → ${await shotCount()}` }));
  h = await history(ed, 'undo', '단계 다시 녹화');
  steps = await stepsOf(G);
  check('4-7 [되돌리기]로 옛 단계가 스크린샷과 함께 돌아옴', steps[2].id === old.id && steps.length === 4 && await shotExists(old.shotId) && (await shotCount()) === shots1,
    JSON.stringify({ id: steps[2].id === old.id, n: steps.length, shot: await shotExists(old.shotId), shots: await shotCount() }));
  h = await history(ed, 'redo', '단계 다시 녹화');
  steps = await stepsOf(G);
  check('4-8 [다시 하기]로 다시 새 클릭으로', steps.length === 4 && steps[2].label === '첫째' && steps[2].title === '내가 고친 제목', `${labels(steps)} / ${h}`);

  // 메모 단계는 다시 녹화할 수 없다
  await until(async () => (await editorInfo(ed)).steps.length === 4);
  await stepMenu(ed, 3, 'note-below');
  await until(async () => (await stepsOf(G)).length === 5 && (await editorInfo(ed)).steps.length === 5);
  m = await stepMenu(ed, 4, 'rerecord');
  check('4-9 메모 단계의 "이 단계 다시 녹화"는 꺼져 있음', m.found && m.disabled, JSON.stringify(m));
  const rn = await sendMsg({ type: 'CONTINUE', sessionId: G, mode: 'replace', stepId: (await stepsOf(G))[4].id });
  check('4-10 메모 단계를 다시 녹화하라는 요청은 거절', rn && rn.ok === false && /메모/.test(rn.error || ''), JSON.stringify(rn));

  /* ============ 5. 이어서 녹화를 버리고 중단 ============ */
  const before5 = await stepsOf(G);
  const shots5 = await shotCount();
  await editorButton(ed, '#btn-continue');
  await waitRecording(true);
  await sleep(700);
  await click(P, ...B2);
  await until(async () => (await state()).stepCount > before5.length);
  await sendMsg({ type: 'STOP', discard: true });
  await waitRecording(false);
  await sleep(600);
  const after5 = await stepsOf(G);
  const ses5 = await sessionOf(G);
  check('5-1 "기록 버리고 중단": 새 단계만 지우고 가이드는 그대로', ses5 && after5.map((s) => s.id).join() === before5.map((s) => s.id).join() && ses5.stepCount === before5.length,
    `${labels(before5)} → ${labels(after5)} (가이드 ${ses5 ? '있음' : '없음'})`);
  check('5-2 버린 단계의 스크린샷도 지움', (await shotCount()) === shots5, `${shots5} → ${await shotCount()}`);
  info = await until(async () => { const x = await editorInfo(ed); return !x.locked ? x : null; }, 3000) || await editorInfo(ed);
  check('5-3 편집기 읽기 전용이 풀림', !info.locked, JSON.stringify(info));

  /* ============ 6. 탭 찾기·주소 없음·팝업 ============ */
  // 마지막 단계가 cont2.html 인 가이드: 그 화면이 열린 탭이 없으면 새 탭으로 연다
  const g2 = await extEval(`(async () => {
    const db = await import('/src/common/db.js');
    const s = await db.createSession({ name: '다른 화면', startUrl: '${A}/cont2.html' });
    await db.putStep({ id: db.uid('stp'), sessionId: s.id, index: 0, type: 'click', url: '${A}/cont2.html', title: '넷째 클릭', description: '', el: { tag: 'button', label: '넷째' }, shotId: null, redactions: [], highlight: false });
    await db.updateSession(s.id, { stepCount: 1 });
    return s.id;
  })()`);
  const before6 = (await targetsLike('cont2.html')).length;
  const r6 = await sendMsg({ type: 'CONTINUE', sessionId: g2, mode: 'append' });
  st = await waitRecording(true);
  const t6 = await targetsLike('cont2.html');
  check('6-1 그 화면이 열린 탭이 없으면 새 탭으로 열고 녹화', r6 && r6.ok && st && st.sessionId === g2 && t6.length === before6 + 1, JSON.stringify({ r6, tabs: t6.length }));
  if (t6.length) {
    const P2 = await attach(t6[t6.length - 1].targetId);
    await sleep(500);
    check('6-2 새 탭에 녹화 바가 붙음', /이어서 녹화/.test(await barText(P2)), await barText(P2));
  }
  await sendMsg({ type: 'STOP', discard: true });
  await waitRecording(false);

  const g3 = await extEval(`(async () => {
    const db = await import('/src/common/db.js');
    const s = await db.createSession({ name: '메모뿐' });
    await db.putStep({ id: db.uid('stp'), sessionId: s.id, index: 0, type: 'note', url: '', title: '메모', description: '', el: null, shotId: null });
    await db.updateSession(s.id, { stepCount: 1 });
    return s.id;
  })()`);
  const r7 = await sendMsg({ type: 'CONTINUE', sessionId: g3, mode: 'append' });
  check('6-3 화면 주소가 없는 가이드는 이유를 알리고 시작하지 않음', r7 && r7.ok === false && /주소/.test(r7.error || '') && !(await state()).recording, JSON.stringify(r7));
  const r8 = await sendMsg({ type: 'CONTINUE', sessionId: G, mode: 'append', tabId: await tabIdOf(P) });
  st = await waitRecording(true);
  check('6-4 팝업처럼 탭을 정해 이어서 녹화 (지금 탭에서)', r8 && r8.ok && st && st.sessionId === G && st.tabIds.length === 1, JSON.stringify(r8));
  await sendMsg({ type: 'STOP', discard: true });
  await waitRecording(false);

  const pop = await openPage(`chrome-extension://${extId}/src/popup/popup.html`);
  await sleep(600);
  const opts = await pageEval(pop, `[...document.querySelectorAll('#cont-select option')].map((o) => ({ v: o.value, t: o.textContent }))`);
  check('6-5 팝업에 "기존 가이드에 이어서 녹화" 목록 (가이드 이름·단계 수)', opts.some((o) => o.v === G && /단계/.test(o.t)) && await pageEval(pop, `!!document.getElementById('cont-start')`),
    JSON.stringify(opts).slice(0, 200));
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
