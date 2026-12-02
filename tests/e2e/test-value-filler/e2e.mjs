// 테스트 값 채우기 브라우저 시험 (설계서 16.2 "견본 화면 자동 점검", 완료 기준 1~11 중 자동으로 볼 수 있는 것)
// 실행: 저장소 최상위에서 node tests/e2e/test-value-filler/e2e.mjs   (일부만: ONLY=signup,walk  다른 사본: TVF_EXT=<확장 폴더>)
// Playwright Chromium 131 에 확장의 시험용 사본을 올린다. 사본은 코드가 같고 manifest 에 host_permissions <all_urls> 만 더했다 —
// CDP 로는 activeTab(사용자 클릭)을 줄 수 없어서다. 팝업 버튼·단축키·우클릭 메뉴가 부르는 백그라운드 함수(runFill,
// handleCommand, handleMenuClick)를 시험이 직접 부른다. 실제 우클릭 메뉴 항목을 누르는 것만은 CDP 로 할 수 없다.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.mjs';
import { pathToFileURL } from 'node:url';
import { tempDir } from '../lib/chromium.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(process.env.TVF_EXT || path.join(DIR, '..', '..', '..', 'test-value-filler'));
const WORK = tempDir('tvf-e2e-');
const EXT = path.join(WORK, 'ext');
const PORT = Number(process.env.CDP_PORT) || 9306;
const WEB = 8960;
const BASE = `http://127.0.0.1:${WEB}`;
const ASK = 'tvf-ask.example.net';
const ASK2 = 'tvf-ask2.example.net';
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (name) => !ONLY || ONLY.includes(name);
await import(pathToFileURL(path.join(SRC, 'core', 'data.js')).href);
const COMPANIES = globalThis.TvfData.COMPANIES;
const NAME = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8')).name;

/* ---------------------------------------------------------------- 결과 */
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  const d = detail === undefined ? '' : ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail));
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : d}`);
}

/* ---------------------------------------------------------------- 시험용 확장 사본, 시험 페이지 서버 */
fs.cpSync(SRC, EXT, { recursive: true });
{
  const man = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  man.host_permissions = ['<all_urls>'];
  fs.writeFileSync(path.join(EXT, 'manifest.json'), JSON.stringify(man, null, 2));
}
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = path.join(DIR, 'site', path.normalize(u.pathname).replace(/^[\\/]+/, ''));
  if (!p.startsWith(path.join(DIR, 'site')) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.statusCode = 404; res.end('nf'); return; }
  res.setHeader('content-type', p.endsWith('.json') ? 'application/json' : 'text/html; charset=utf-8');
  res.end(fs.readFileSync(p));
});
await new Promise((r) => server.listen(WEB, '127.0.0.1', r));

/* ---------------------------------------------------------------- 브라우저 */
const { proc, cdp } = await launch({
  extPath: EXT, profile: path.join(WORK, 'profile'), port: PORT,
  extraArgs: [`--host-resolver-rules=MAP ${ASK} 127.0.0.1,MAP ${ASK2} 127.0.0.1`]
});

async function evalIn(session, expression, contextId) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, contextId }, session);
  if (r.exceptionDetails) throw new Error('eval: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
  return r.result.value;
}

let swS = null;
for (let i = 0; i < 60 && !swS; i++) {
  const { targetInfos } = await cdp.send('Target.getTargets');
  const t = targetInfos.find((x) => x.type === 'service_worker' && x.url.endsWith('/background.js'));
  if (t) swS = (await cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: true })).sessionId;
  else await sleep(100);
}
if (!swS) throw new Error('백그라운드(service worker)를 찾지 못했습니다');
const sw = (expr) => evalIn(swS, expr);
let EXT_ID = null;
for (let i = 0; i < 100 && !EXT_ID; i++) {   // 막 뜬 서비스 워커는 확장 API 가 붙기까지 잠깐 걸린다
  EXT_ID = await sw(`self.chrome && chrome.runtime && typeof runFill === 'function' ? chrome.runtime.id : null`).catch(() => null);
  if (!EXT_ID) await sleep(100);
}
if (!EXT_ID) throw new Error('백그라운드가 준비되지 않았습니다');

const { targetId: pageT } = await cdp.send('Target.createTarget', { url: 'about:blank' });
const pageS = (await cdp.send('Target.attachToTarget', { targetId: pageT, flatten: true })).sessionId;
const contexts = new Map();
let mainFrameId = null;
cdp.on((m) => {
  if (m.sessionId !== pageS) return;
  if (m.method === 'Runtime.executionContextCreated') contexts.set(m.params.context.id, m.params.context);
  else if (m.method === 'Runtime.executionContextDestroyed') contexts.delete(m.params.executionContextId);
  else if (m.method === 'Runtime.executionContextsCleared') contexts.clear();
});
await cdp.send('Page.enable', {}, pageS);
await cdp.send('Runtime.enable', {}, pageS);
mainFrameId = (await cdp.send('Page.getFrameTree', {}, pageS)).frameTree.frame.id;

const main = (expr) => evalIn(pageS, expr);
function isoId() {
  for (const c of contexts.values()) if (c.auxData && c.auxData.frameId === mainFrameId && c.auxData.type === 'isolated' && c.name === NAME) return c.id;
  return null;
}
const iso = (expr) => evalIn(pageS, expr, isoId());

async function open(url) {
  const loaded = new Promise((resolve) => { const off = cdp.on((m) => { if (m.sessionId === pageS && m.method === 'Page.loadEventFired') { off(); resolve(); } }); });
  await cdp.send('Page.navigate', { url }, pageS);
  await Promise.race([loaded, sleep(5000)]);
  await sleep(150);
}
const PREFIXES = [BASE, `http://${ASK}:${WEB}`, `http://${ASK2}:${WEB}`].map((p) => p + '/');
const tabId = () => sw(`chrome.tabs.query({}).then((ts) => (ts.find((t) => ${JSON.stringify(PREFIXES)}.some((p) => (t.url || '').startsWith(p))) || {}).id)`);
const fill = async (opts) => sw(`runFill(${JSON.stringify({ tabId: await tabId(), origin: 'popup', overwrite: false, ...opts })})`);
const command = async (name) => sw(`chrome.tabs.get(${await tabId()}).then((tab) => handleCommand('${name}', tab))`);
const menu = async (item, frameId = 0) => sw(`chrome.tabs.get(${await tabId()}).then((tab) => handleMenuClick({ menuItemId: '${item}', frameId: ${frameId}, editable: true }, tab))`);
const setSettings = (patch) => sw(`chrome.storage.local.get('settings').then((r) => chrome.storage.local.set({ settings: { ...(r.settings || {}), ...${JSON.stringify(patch)} } })).then(() => true)`);
const getSettings = () => sw(`chrome.storage.local.get('settings').then((r) => r.settings || {})`);

/* 칸 값 읽기 (열린 shadow root, 시험용으로 열어 둔 닫힌 root 포함). 체크는 true/false, 라디오는 고른 값 */
const READ = `(() => {
  const roots = [document];
  const collect = (root) => { for (const el of root.querySelectorAll('*')) if (el.shadowRoot) { roots.push(el.shadowRoot); collect(el.shadowRoot); } };
  collect(document);
  for (const r of (window.__secrets || [])) roots.push(r);
  const out = {};
  for (const r of roots) for (const el of r.querySelectorAll('input, select, textarea')) {
    const key = el.name || el.id;
    if (!key) continue;
    if (el.type === 'checkbox') out[key] = el.checked;
    else if (el.type === 'radio') { if (el.checked) out[key] = el.value; else if (!(key in out)) out[key] = null; }
    else out[key] = el.value;
  }
  return out;
})()`;
const values = () => main(READ);

async function click(x, y, button = 'left') {
  const buttons = button === 'left' ? 1 : 2;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, pageS);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons, clickCount: 1 }, pageS);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons: 0, clickCount: 1 }, pageS);
  await sleep(60);
}
/* 요소 가운데를 실제 마우스로 누른다. expr 은 페이지(main world)에서 요소를 돌려주는 식 */
async function clickEl(expr) {
  const r = await main(`(() => { const e = ${expr}; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.left + Math.min(12, b.width / 2), y: b.top + b.height / 2 }; })()`);
  await click(r.x, r.y);
}
const ui = () => iso('globalThis.__tvf ? __tvf.uiText() : null').catch(() => null);
async function waitUi(pred, ms = 3000) {
  let last = null;
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(50)) { last = await ui(); if (last && pred(last)) return last; }
  return last;
}
async function waitValues(pred, ms = 3000) {
  let v = null;
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(50)) { v = await values(); if (pred(v)) return v; }
  return v;
}
const diffKeys = (a, b) => Object.keys({ ...a, ...b }).filter((k) => a[k] !== b[k]);
/* 확인 막대의 [맞습니다]로 시작한 채우기는 시험이 기다리지 않으므로, 백그라운드가 다 끝날 때까지(두 번째 채우기·설정 저장) 기다린다 */
async function idle(ms = 5000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(50)) if ((await sw('running.size')) === 0) return true;
  return false;
}
const bizOk = (s) => {
  const d = String(s).replace(/\D/g, '').split('').map(Number);
  if (d.length !== 10) return false;
  const w = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += d[i] * w[i];
  sum += Math.floor((d[8] * 5) / 10);
  return (10 - (sum % 10)) % 10 === d[9];
};

/* 기준 1: 정답 파일과 견주어 맞는 종류로 판정된 칸 수 */
const accuracy = { hit: 0, total: 0, misses: [] };
function score(page, report) {
  const expected = JSON.parse(fs.readFileSync(path.join(DIR, 'site', 'expected', page + '.json'), 'utf8'));
  const diags = report.diagnostics || [];
  for (const [key, type] of Object.entries(expected)) {
    const found = key.startsWith('label:') ? diags.filter((d) => d.label === key.slice(6)) : diags.filter((d) => d.name === key);
    const ok = found.length > 0 && found.every((d) => d.type === type);
    accuracy.total += 1;
    if (ok) accuracy.hit += 1;
    else accuracy.misses.push(`${page}:${key} 기대 ${type}, 실제 ${found.map((d) => d.type).join('/') || '없음'}`);
  }
}

const SUBMIT = `(() => { document.getElementById('submit').click(); return document.getElementById('result').textContent; })()`;
const outline = (id) => main(`(() => { const e = document.getElementById('${id}'); return e.style.outlineStyle + ' ' + e.style.outlineColor; })()`);

try {
  await setSettings({ invalidCursor: 0, allowedHosts: [] });

  /* ================================================================ 견본 1: 일반 가입 */
  if (want('signup')) {
    await open(`${BASE}/signup.html`);
    const r = await fill({ mode: 'valid', scope: 'all' });
    check('signup: 채우기 결과', r && r.ok, r);
    check('signup: 2초 안에 끝남 (기준 2)', r.elapsedMs < 2000, r.elapsedMs);
    const v = await values();
    check('signup: 아이디 = 로마자 이름 + 출생연도 두 자리 + 꼬리표', /^[a-z]+\d{2}[a-z0-9]{3}$/.test(v.userid), v.userid);
    check('signup: 비밀번호와 확인이 같은 테스트 비밀번호', v.pw === 'Test1234!@' && v.pw2 === v.pw, [v.pw, v.pw2]);
    check('signup: 이름은 한글', /^[가-힣]{2,4}$/.test(v.name), v.name);
    check('signup: 생년월일 date 칸', /^\d{4}-\d{2}-\d{2}$/.test(v.birth), v.birth);
    check('signup: 휴대폰 3칸 010·0000·4자리', v.hp1 === '010' && v.hp2 === '0000' && /^\d{4}$/.test(v.hp3), [v.hp1, v.hp2, v.hp3]);
    check('signup: 이메일 도메인 select 는 직접입력, 나타난 도메인 칸을 한 번 더 채움 (10.7)', v.email_sel === 'direct' && v.email_domain === 'example.com' && /^[a-z]+\.[a-z]+\d{2}\.[a-z0-9]{3}$/.test(v.email_id), [v.email_id, v.email_sel, v.email_domain]);
    check('signup: 이메일 아이디와 사이트 아이디가 같은 인물 (9.1)', v.email_id.split('.')[0] === v.userid.replace(/\d{2}[a-z0-9]{3}$/, '') && v.email_id.endsWith('.' + v.userid.slice(-3)), [v.email_id, v.userid]);
    check('signup: 성별은 첫 항목', v.gender === 'F', v.gender);
    check('signup: 필수 동의만 켜고 선택·전체 동의는 그대로', v.agree_terms === true && v.agree_privacy === true && v.agree_marketing === false && v.all === false, v);
    check('signup: 바닥글의 이동용 select(패밀리 사이트)는 건드리지 않아 화면이 그대로', v.family === '' && (await main('location.pathname')) === '/signup.html', [v.family, await main('location.pathname')]);
    check('signup: 함정(인증번호, 2px 숨은 칸)은 비어 있음', v.cert_no === '' && v.homepage === '', [v.cert_no, v.homepage]);
    check('signup: 모르는 칸은 "전체 동의" 하나, 건드리지 않는 칸(인증번호)은 "모름"에 없음', r.unknown === 1 && JSON.stringify(r.unknownLabels) === JSON.stringify(['전체 동의']), [r.unknown, r.unknownLabels]);
    check('signup: 칸 수(묶음은 한 칸)', r.filled === 11 && r.skipped === 0 && r.failed === 0, [r.filled, r.skipped, r.failed]);
    check('signup: 테두리 — 채운 칸 초록 실선, 모르는 칸 주황 실선 (10.4)', /solid/.test(await outline('uid')) && /solid/.test(await outline('all')) && (await outline('uid')) !== (await outline('all')), [await outline('uid'), await outline('all')]);
    check('signup: 건드리지 않는 칸은 테두리 없음', (await outline('cert')).trim() === '', await outline('cert'));
    check('signup: 진단에 칸의 값이 없음 (12.1)', !JSON.stringify(r.diagnostics).includes(v.userid) && !JSON.stringify(r.diagnostics).includes('example.com'));
    check('signup: 진단의 칸 이름 — 구분 기호(-, @) 대신 name, 체크는 항목 글자', !r.diagnostics.some((d) => d.label === '-' || d.label === '@') && r.diagnostics.some((d) => d.name === 'agree_terms' && d.label === '이용약관 동의'), r.diagnostics.map((d) => d.label));
    check('signup: 제출하면 가입 완료', (await main(SUBMIT)) === '가입 완료', await main(`document.getElementById('result').textContent`));
    score('signup', r);
    await sleep(5300);
    check('signup: 테두리는 5초 뒤 원래대로', (await outline('uid')).trim() === '', await outline('uid'));
    const again = await fill({ mode: 'valid', scope: 'all' });
    check('signup: 빈 칸이 없으면 아무것도 바꾸지 않음 (no-empty-fields)', again && again.ok === false && again.reason === 'no-empty-fields', again);

    // 기준 7: 틀린 값으로 채우고 제출하면 필수 칸마다 오류
    await setSettings({ invalidCursor: 0 });
    await open(`${BASE}/signup.html`);
    const bad = await fill({ mode: 'invalid', scope: 'all' });
    const res = await main(SUBMIT);
    const need = ['userid', 'pw', 'pw2', 'name', 'birth', 'hp', 'email', 'gender', 'agree_terms', 'agree_privacy'];
    check('signup: 틀린 값으로 채우면 필수 칸마다 오류 (기준 7)', bad.ok && need.every((k) => res.includes(k)), res);
    check('signup: 틀린 값을 쓴 뒤 다음 차례로 (invalidCursor 1)', (await getSettings()).invalidCursor === 1, await getSettings());
    const vb = await values();
    check('signup: 틀린 값 모드에서도 select 조각(010)과 이메일 도메인 select 는 정상 값', vb.hp1 === '010' && vb.email_sel === 'direct', [vb.hp1, vb.email_sel]);

    // 기준 10: 덮어쓰기가 꺼져 있으면 적어 둔 값은 그대로
    await setSettings({ invalidCursor: 0 });
    await open(`${BASE}/signup.html`);
    await clickEl(`document.getElementById('nm')`);
    await cdp.send('Input.insertText', { text: '직접적음' }, pageS);
    const keep1 = await fill({ mode: 'valid', scope: 'all' });
    check('signup: 정상 값 — 적어 둔 이름은 그대로 (기준 10)', (await values()).name === '직접적음' && keep1.skipped === 1, [(await values()).name, keep1.skipped]);
    await open(`${BASE}/signup.html`);
    await clickEl(`document.getElementById('nm')`);
    await cdp.send('Input.insertText', { text: '직접적음' }, pageS);
    await fill({ mode: 'invalid', scope: 'all' });
    check('signup: 틀린 값 — 적어 둔 이름은 그대로 (기준 10)', (await values()).name === '직접적음', (await values()).name);
  }

  /* ================================================================ 견본 2: React 방식 */
  if (want('react')) {
    await open(`${BASE}/react.html`);
    const r = await fill({ mode: 'valid', scope: 'all' });
    const v = await values();
    check('react: 채우기 결과', r.ok && r.failed === 0, r);
    check('react: 값', /^[가-힣]{2,4}$/.test(v.userName) && v.email.endsWith('@example.com') && /^01000000\d{3}$|^0100000\d{4}$/.test(v.phone) && v.password === 'Test1234!@' && v.passwordCheck === v.password && v.source === 'search' && v.bio.length > 0, v);
    check('react: 숫자만 칸에는 하이픈 없이', !v.phone.includes('-'), v.phone);
    check('react: 제출하면 "빈 칸" 오류 없이 가입 완료 (기준 6)', (await main(SUBMIT)) === '가입 완료', await main(`document.getElementById('result').textContent`));
    score('react', r);
    await setSettings({ invalidCursor: 0 });
    await open(`${BASE}/react.html`);
    await fill({ mode: 'invalid', scope: 'all' });
    const res = await main(SUBMIT);
    check('react: 틀린 값으로 채우면 칸마다 오류 (기준 7)', ['name', 'email', 'phone', 'password', 'source'].every((k) => res.includes(k)) && !res.includes('빈 칸: name'), res);
    check('react: 칸을 떠날 때 뜨는 오류 문구도 뜸', (await main(`document.querySelector('.err[data-for=email]').textContent`)).length > 0);
  }

  /* ================================================================ 견본 3: 주소·배송 */
  if (want('address')) {
    await open(`${BASE}/address.html`);
    const r = await fill({ mode: 'valid', scope: 'all' });
    const v = await values();
    check('address: 표의 <th> 라벨로 수령인·연락처', /^[가-힣]{2,4}$/.test(v.rcv_nm) && /^010-0000-\d{4}$/.test(v.rcv_tel), [v.rcv_nm, v.rcv_tel]);
    check('address: 읽기 전용 우편번호·주소도 채움 (7.1)', /^\d{5}$/.test(v.zipcode) && v.addr1.length > 5, [v.zipcode, v.addr1]);
    check('address: 상세주소, 요청사항(50자 안), 수량(1~10 → 1)', /^\d{3}동 \d{3,4}호$/.test(v.addr2) && v.memo.length > 0 && v.memo.length <= 50 && v.qty === '1', [v.addr2, v.memo, v.qty]);
    check('address: 표 한 줄에 라벨·칸이 두 쌍이면 각자 바로 앞 <th> 를 라벨로', /^[가-힣]{2,4}$/.test(v.ord_nm) && /^010/.test(v.ord_tel), [v.ord_nm, v.ord_tel]);
    check('address: 꾸민 상자 아래 투명한 진짜 select 도 채움', v.ship === 'parcel', v.ship);
    check('address: 검색 칸은 그대로', v.q === '' && v.keyword === '', [v.q, v.keyword]);
    score('address', r);
  }

  /* ================================================================ 견본 4: 사업자 정보 */
  if (want('business')) {
    await open(`${BASE}/business.html`);
    const r = await fill({ mode: 'valid', scope: 'all' });
    const v = await values();
    check('business: 사업자등록번호 3칸이 검증식을 통과 (3·2·5)', /^\d{3}$/.test(v.biz1) && v.biz2 === '81' && /^\d{5}$/.test(v.biz3) && bizOk(v.biz1 + v.biz2 + v.biz3), [v.biz1, v.biz2, v.biz3]);
    check('business: 라벨 없는 약어 칸(bizrno, cmpny_nm)', bizOk(v.bizrno) && v.cmpny_nm.length > 0, [v.bizrno, v.cmpny_nm]);
    check('business: 상호·대표자·담당자 이메일·회사 전화·사업장 주소', v.co.length > 0 && /^[가-힣]{2,4}$/.test(v.ceo) && v.mgr_email.endsWith('@example.com') && /^010\d{8}$/.test(v.co_tel) && v.biz_addr.length > 5, v);
    check('business: 모르는 칸(fld_23, 업태, 종목)은 비워 두고 이름을 알려 줌', v.fld_23 === '' && v.biz_type === '' && v.biz_item === '' && ['fld_23', '업태', '종목'].every((x) => r.unknownLabels.includes(x)), [r.unknownLabels]);
    check('business: [필수] 표시가 있으면 "수신"이 든 동의도 켬', v.agree_tax === true, v.agree_tax);
    check('business: 안내 항목 없이 올해에 머문 생년월일 select 도 채움', Number(v.birth_y) >= 1967 && Number(v.birth_y) <= 2005 && Number(v.birth_m) >= 1 && Number(v.birth_d) >= 1 && Number(v.birth_d) <= 28, [v.birth_y, v.birth_m, v.birth_d]);
    check('business: 잠긴 fieldset 안의 칸은 그대로', v.corp_reg_no === '' && !r.diagnostics.some((d) => d.name === 'corp_reg_no'), v.corp_reg_no);
    check('business: 편집 가능한 글(contenteditable)은 라벨·진단으로 읽지 않음', !JSON.stringify(r.diagnostics).includes('비밀 메모'), r.diagnostics.filter((d) => d.name === 'x_memo2'));
    score('business', r);
  }

  /* ================================================================ 견본 5: 영어 가입 */
  if (want('english')) {
    await open(`${BASE}/english.html`);
    const r = await fill({ mode: 'valid', scope: 'all' });
    const v = await values();
    check('english: autocomplete 로 이름·이메일·전화·회사', v.first.length > 0 && v.last.length > 0 && v.mail.endsWith('@example.com') && /^010\d{8}$/.test(v.phone) && v.org.length > 0, v);
    check('english: 생년월일 select 3개', Number(v.by) >= 1967 && Number(v.by) <= 2005 && Number(v.bm) >= 1 && Number(v.bm) <= 12 && Number(v.bd) >= 1 && Number(v.bd) <= 28, [v.by, v.bm, v.bd]);
    check('english: 비밀번호·확인', v.pass === 'Test1234!@' && v.pass_again === v.pass, [v.pass, v.pass_again]);
    check('english: Coupon code·Product name·검색 칸은 그대로', v.coupon === '' && v.product_name === '' && v.q === '', [v.coupon, v.product_name, v.q]);
    check('english: type=email·autocomplete=username 칸에 이메일', v.login_email.endsWith('@example.com'), v.login_email);
    score('english', r);
  }

  /* ================================================================ 견본 6: 웹 컴포넌트 (기준 3) */
  if (want('components')) {
    await open(`${BASE}/components.html`);
    const r = await fill({ mode: 'valid', scope: 'all' });
    const v = await values();
    check('components: 열린 shadow root 안의 이름·이메일·휴대폰 (기준 3)', /^[가-힣]{2,4}$/.test(v.name) && v.email.endsWith('@example.com') && /^010\d{8}$/.test(v.phone), [v.name, v.email, v.phone]);
    check('components: 닫힌 shadow root 안의 비밀번호·확인 (기준 3)', v.password === 'Test1234!@' && v.password2 === 'Test1234!@', [v.password, v.password2]);
    check('components: 바깥 아이디, shadow 안 인증번호는 그대로', /^[a-z]+\d{2}[a-z0-9]{3}$/.test(v.cid) && v.otp === '', [v.cid, v.otp]);
    check('components: shadow root 안에 안내 글만 있으면 바깥 표의 <th> 를 라벨로', COMPANIES.includes(v.f9), v.f9);
    score('components', r);
    const before = await values();
    await clickEl(`document.querySelectorAll('x-field')[1].shadowRoot.querySelector('input')`);
    const one = await command('fill-focused-invalid');
    const after = await values();
    check('components: shadow root 안 칸에서 한 칸만 틀리게 (기준 3)', one.ok && JSON.stringify(diffKeys(before, after)) === JSON.stringify(['email']), [one, diffKeys(before, after)]);
    const t = await waitUi((u) => u.toast);
    check('components: 알림 "이메일 칸에 틀린 값을 넣었습니다: …"', t && /^이메일 칸에 틀린 값을 넣었습니다: .+/.test(t.toast), t);
    await clickEl(`document.querySelectorAll('x-secret')[1]`);
    await main(`window.__secrets[1].querySelector('input').focus(), true`);
    const sec = await menu('tvf-focused-invalid');
    const vs = await values();
    check('components: 닫힌 shadow root 안 확인 칸에 틀린 값 (테스트 비밀번호와 다름)', sec.ok && vs.password2 !== 'Test1234!@' && vs.password2.length > 0 && vs.password === 'Test1234!@', [sec, vs.password, vs.password2]);
    const back = await menu('tvf-focused-valid');
    check('components: 이 칸만 정상 값으로 되돌림', back.ok && (await values()).password2 === 'Test1234!@', back);
  }

  /* ================================================================ 이메일 도메인 칸 두 가지 (9.6, 10.7) */
  if (want('mail')) {
    await open(`${BASE}/mail.html`);
    const r = await fill({ mode: 'valid', scope: 'all' });
    const v = await values();
    const selB = await main(`(() => { const s = document.getElementById('sb'); return s.options[s.selectedIndex].text; })()`);
    const LOCAL = /^[a-z]+\.[a-z]+\d{2}\.[a-z0-9]{3}$/;
    check('mail: 직접입력을 고르면 나타나는 email2 칸은 도메인 (묶음으로 판정, 10.7)', r.ok && v.email_sel_a === 'direct' && v.email2 === 'example.com' && LOCAL.test(v.email1), [v.email1, v.email_sel_a, v.email2]);
    check('mail: 값이 같은 항목 가운데 "직접입력"을 고르고, 그 뒤 쓸 수 있게 된 도메인 칸을 채움', selB === '직접입력' && v.mail_domain === 'example.com' && LOCAL.test(v.mail_id), [selB, v.mail_id, v.mail_domain]);
  }

  /* ================================================================ 한 칸만 (기준 9) */
  if (want('focused')) {
    await setSettings({ invalidCursor: 0 });
    await open(`${BASE}/signup.html`);
    await fill({ mode: 'valid', scope: 'all' });
    const S = await values();
    await clickEl(`document.getElementById('hp2')`);
    const r = await command('fill-focused-invalid');
    const V = await values();
    const d = diffKeys(S, V);
    check('focused: 휴대폰 묶음만 바뀜 (기준 9)', r.ok && d.length > 0 && d.every((k) => ['hp1', 'hp2', 'hp3'].includes(k)), [r, d]);
    check('focused: 알림과 보라 테두리', /^휴대폰 칸에 틀린 값을 넣었습니다: 9자리$/.test(((await waitUi((u) => u.toast)) || {}).toast || '') && /solid/.test(await outline('hp2')), [await ui(), await outline('hp2')]);
    const ok = await menu('tvf-focused-valid');
    check('focused: 우클릭 메뉴 "이 칸만 정상 값으로"로 되돌림 (같은 인물)', ok.ok && diffKeys(S, await values()).length === 0, diffKeys(S, await values()));
    await main(`document.activeElement && document.activeElement.blur(), true`);
    await click(1200, 860);
    const none = await command('fill-focused-invalid');
    check('focused: 커서가 칸에 없으면 "칸을 먼저 클릭하세요"', none.ok === false && none.reason === 'no-focused-field' && /칸을 먼저 클릭하세요/.test(((await waitUi((u) => /클릭/.test(u.toast || ''))) || {}).toast || ''), none);
    await main(`document.getElementById('all').focus(), true`);
    const unk = await command('fill-focused-invalid');
    check('focused: 모르는 칸이면 "이 칸은 종류를 몰라 넣지 못했습니다"', unk.reason === 'unknown-focused-field' && /종류를 몰라/.test(((await waitUi((u) => /몰라/.test(u.toast || ''))) || {}).toast || ''), unk);
    const frame = await menu('tvf-focused-invalid', 7);
    check('focused: iframe 안 칸에서 고르면 채우지 않는다고 알림', frame.reason === 'in-iframe' && /iframe/.test(((await waitUi((u) => /iframe/.test(u.toast || ''))) || {}).toast || ''), frame);
  }

  /* ================================================================ 다음 칸 틀리게 (기준 11) */
  if (want('walk')) {
    await setSettings({ invalidCursor: 0 });
    await open(`${BASE}/signup.html`);
    await fill({ mode: 'valid', scope: 'all' });
    const S = await values();
    const unitOf = (k) => (/^hp\d$/.test(k) ? 'hp' : /^email_/.test(k) ? 'email' : k);
    let presses = 0;
    let oneEach = true;
    let ended = null;
    const seen = [];
    for (let i = 0; i < 20; i++) {
      const r = await command('fill-next-invalid');
      presses += 1;
      const units = [...new Set(diffKeys(S, await values()).map(unitOf))];
      if (r.walk && r.walk.done) { ended = { r, units }; break; }
      seen.push(units.join('+'));
      if (units.length !== 1) oneEach = false;
    }
    check('walk: 누를 때마다 틀린 값이 든 칸은 하나뿐 (기준 11)', oneEach && seen.length === 10, seen);
    check('walk: 마지막 칸 다음에는 모두 정상 값으로 돌아오고 끝 알림', ended && ended.units.length === 0 && /마지막 칸까지 확인했습니다/.test(((await waitUi((u) => /마지막/.test(u.toast || ''))) || {}).toast || ''), ended);
    check('walk: 한 바퀴 뒤 틀린 값 차례가 1 오름', (await getSettings()).invalidCursor === 1, await getSettings());
    const first = await command('fill-next-invalid');
    check('walk: 다시 누르면 처음 칸부터', first.walk && first.walk.index === 1 && diffKeys(S, await values()).every((k) => k === 'userid'), first.walk);
  }

  /* ================================================================ 가상 인물 (9.1, G3, G8) */
  if (want('persona')) {
    await open(`${BASE}/signup.html`);
    await clickEl(`document.getElementById('em1')`);
    await menu('tvf-focused-valid');
    const local = (await values()).email_id;
    await fill({ mode: 'valid', scope: 'all' });
    const v1 = await values();
    check('persona: 나눠 채워도 같은 인물 (한 칸 먼저, 나머지 나중)', local === v1.email_id && v1.email_id.endsWith('.' + v1.userid.slice(-3)), [local, v1.userid]);
    await open(`${BASE}/signup.html`);
    await fill({ mode: 'valid', scope: 'all' });
    const v2 = await values();
    check('persona: 새로고침하면 새 인물 (아이디·이메일이 겹치지 않음, G8)', v2.userid !== v1.userid && v2.email_id !== v1.email_id, [v1.userid, v2.userid]);
    await sw(`resetPersona(${await tabId()})`);
    await fill({ mode: 'valid', scope: 'all', overwrite: true });
    check('persona: [새 인물로 바꾸기] 뒤 덮어쓰기로 채우면 새 인물', (await values()).userid !== v2.userid, (await values()).userid);
  }

  /* ================================================================ 처음 쓰는 사이트 (3.4, 14.3) */
  if (want('site')) {
    await setSettings({ allowedHosts: [] });
    await open(`http://${ASK}:${WEB}/signup.html`);
    const r = await command('fill-last-mode');
    const bar = await waitUi((u) => u.bar);
    check('site: 처음 쓰는 사이트는 채우기 전에 확인 막대', r.reason === 'needs-site-confirm' && bar && bar.bar.includes(ASK) && (await values()).userid === '', [r, bar]);
    check('site: 확인 막대는 페이지가 열 수 없는 닫힌 shadow root', (await main(`(() => { const h = document.getElementById('__tvf_ui__'); return !!h && h.shadowRoot === null; })()`)) === true);
    const cancel = await iso('__tvf.uiRect("cancel")');
    await click(cancel.x + cancel.w / 2, cancel.y + cancel.h / 2);
    const gone = await waitUi((u) => !u.bar);
    check('site: [취소]를 누르면 채우지 않고 기억하지 않음', gone && !gone.bar && (await values()).userid === '' && !(await getSettings()).allowedHosts.includes(ASK), gone);
    await command('fill-last-mode');
    await waitUi((u) => u.bar);
    const okBtn = await iso('__tvf.uiRect("ok")');
    await click(okBtn.x + okBtn.w / 2, okBtn.y + okBtn.h / 2);
    const filled = await waitValues((v) => v.userid !== '');
    await idle();
    check('site: [맞습니다, 채우기]를 누르면 채우고 사이트를 기억 (사이트 이름만)', filled.userid !== '' && JSON.stringify((await getSettings()).allowedHosts) === JSON.stringify([ASK]), (await getSettings()).allowedHosts);
    await open(`http://${ASK}:${WEB}/react.html`);
    const r2 = await command('fill-last-mode');
    check('site: 확인한 사이트는 다시 묻지 않음', r2.ok && (await values()).userName !== '', r2);
    await open(`http://${ASK2}:${WEB}/signup.html`);
    const wrong = await sw(`runFill({ tabId: ${await tabId()}, mode: 'valid', scope: 'all', origin: 'popup', siteConfirmed: true, confirmedHost: 'other.example' })`);
    check('site: 확인한 사이트 이름이 지금 탭과 다르면 채우지도 기억하지도 않음', wrong.reason === 'needs-site-confirm' && !(await getSettings()).allowedHosts.includes(ASK2) && (await values()).userid === '', wrong);
    await clickEl(`document.getElementById('nm')`);
    const one = await command('fill-focused-invalid');
    await waitUi((u) => u.bar);
    const ok2 = await iso('__tvf.uiRect("ok")');
    await click(ok2.x + ok2.w / 2, ok2.y + ok2.h / 2);
    const after = await waitValues((x) => x.name !== '');
    await idle();
    check('site: 처음 쓰는 사이트에서 한 칸 채우기 → 확인 뒤 그 칸에 들어감', one.reason === 'needs-site-confirm' && after.name !== '' && after.userid === '', [one.reason, after.name, after.userid]);
  }

  /* ================================================================ 팝업 (12.1) */
  if (want('popup')) {
    await setSettings({ allowedHosts: [], invalidCursor: 0, lastMode: 'valid' });
    await open(`${BASE}/signup.html`);
    const id = await tabId();
    const popup = async (forTab) => {
      const { targetId } = await cdp.send('Target.createTarget', { url: `chrome-extension://${EXT_ID}/popup/popup.html?tab=${forTab}` });
      const s = (await cdp.send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
      await sleep(400);
      return { s, close: () => cdp.send('Target.closeTarget', { targetId }), ev: (e) => evalIn(s, e) };
    };
    const p = await popup(id);
    check('popup: 열리면 [정상 값으로 채우기]에 포커스', (await p.ev(`document.activeElement && document.activeElement.id`)) === 'fill-valid');
    await p.ev(`document.getElementById('fill-valid').click(), true`);
    let line = '';
    for (const t0 = Date.now(); Date.now() - t0 < 9000 && !/칸 채움|응답하지|못했/.test(line); await sleep(50)) line = await p.ev(`document.getElementById('result').textContent`);
    check('popup: 결과 한 줄 "N칸 채움 · M칸 모름 (S초)"', /^\d+칸 채움 · \d+칸 모름 \(\d+(\.\d)?초\)$/.test(line), line);
    check('popup: 모르는 칸 이름', (await p.ev(`document.getElementById('unknown').textContent`)) === '모름: 전체 동의');
    check('popup: 결과는 화면 낭독기가 읽는 status 영역', (await p.ev(`document.getElementById('result').closest('[role=status]') !== null`)) === true);
    const copied = await p.ev(`(async () => { let got = null; navigator.clipboard.writeText = async (t) => { got = t; }; document.getElementById('copy-diag').click(); await new Promise((r) => setTimeout(r, 300)); return got; })()`);
    check('popup: [진단 복사]는 칸 이름·종류·근거만 (값 없음)', copied && copied.includes('userid') && copied.includes('username') && !copied.includes('Test1234') && !copied.includes('example.com'), copied && copied.slice(0, 200));
    check('popup: 마지막 모드 기억 (단축키용)', (await getSettings()).lastMode === 'valid');
    await p.close();
    await open(`http://${ASK2}:${WEB}/signup.html`);
    const q = await popup(await tabId());
    await q.ev(`document.getElementById('fill-invalid').click(), true`);
    await sleep(200);
    const ask = await q.ev(`document.getElementById('confirm').hidden === false && document.getElementById('confirm').textContent`);
    check('popup: 처음 쓰는 사이트면 팝업에서 먼저 물음', typeof ask === 'string' && ask.includes(ASK2) && (await values()).userid === '', ask);
    await q.ev(`document.getElementById('confirm-ok').click(), true`);
    let qline = '';
    for (const t0 = Date.now(); Date.now() - t0 < 4000 && !/칸 채움/.test(qline); await sleep(50)) qline = await q.ev(`document.getElementById('result').textContent`);
    const vq = await values();
    check('popup: [맞습니다, 채우기] 뒤 틀린 값으로 채움, 사이트·모드 기억', /칸 채움/.test(qline) && vq.userid === 'ab' && (await getSettings()).allowedHosts.includes(ASK2) && (await getSettings()).lastMode === 'invalid', [qline, vq.userid, await getSettings()]);
    await q.close();
    // chrome:// 페이지: 확장은 주소를 볼 수 없고(권한 없음) 코드를 넣을 수도 없다
    const chromeTab = await sw(`chrome.tabs.create({ url: 'chrome://version', active: false }).then((t) => t.id)`);
    await sleep(300);
    const z = await popup(chromeTab);
    check('popup: 쓸 수 없는 페이지 (3.6)', (await z.ev(`document.getElementById('result').textContent`)) === '이 페이지에서는 사용할 수 없습니다' && (await z.ev(`document.getElementById('fill-valid').hidden`)) === true);
    await z.close();
    const restricted = await sw(`runFill({ tabId: ${chromeTab}, mode: 'valid', scope: 'all', origin: 'command' })`);
    check('popup: 쓸 수 없는 페이지에서 백그라운드도 멈춤', restricted.ok === false && restricted.reason === 'restricted-page', restricted);
    await sw(`chrome.tabs.remove(${chromeTab}).then(() => true)`);
  }

  /* ================================================================ 네트워크 요청 0건 (기준 4), 연달아 누름 */
  if (want('network')) {
    await open(`${BASE}/signup.html`);
    let swReq = 0;
    let pageReq = 0;
    await cdp.send('Network.enable', {}, swS);
    await cdp.send('Network.enable', {}, pageS);
    const off = cdp.on((m) => {
      if (m.method !== 'Network.requestWillBeSent') return;
      if (m.sessionId === swS) swReq += 1;
      if (m.sessionId === pageS && !/favicon/.test(m.params.request.url)) pageReq += 1;
    });
    await fill({ mode: 'valid', scope: 'all' });
    await command('fill-next-invalid');
    await sleep(500);
    off();
    check('network: 채우는 동안 확장이 보낸 네트워크 요청 0건 (기준 4)', swReq === 0 && pageReq === 0, { swReq, pageReq });
    await open(`${BASE}/business.html`);
    const both = await sw(`Promise.all([runFill({ tabId: ${await tabId()}, mode: 'valid', scope: 'all', origin: 'popup' }), runFill({ tabId: ${await tabId()}, mode: 'valid', scope: 'all', origin: 'popup' })])`);
    check('network: 버튼을 연달아 누르면 두 번째는 무시 (15장)', both.filter((x) => x.ok).length === 1 && both.some((x) => x.reason === 'busy'), both.map((x) => x.reason || 'ok'));
    await setSettings({ lastMode: 'valid' });
    await open(`${BASE}/business.html`);
    const toast = await command('fill-last-mode');
    check('network: 단축키로 채우면 화면 알림 "테스트 값 채움: …"', /^테스트 값 채움: \d+칸 · 모름 \d+칸/.test(((await waitUi((u) => /채움/.test(u.toast || ''))) || {}).toast || ''), toast);
  }

  if (!ONLY || ['signup', 'react', 'address', 'business', 'english', 'components'].every((x) => ONLY.includes(x))) {
    const ratio = accuracy.total ? accuracy.hit / accuracy.total : 0;
    check(`견본 화면 6종에서 맞는 종류로 판정된 칸 ${accuracy.hit}/${accuracy.total} (기준 1: 90% 이상)`, ratio >= 0.9, accuracy.misses);
    if (accuracy.misses.length) console.log('틀린 판정: ' + accuracy.misses.join(' | '));
  }
} catch (e) {
  check('시험 실행 중 예외', false, e && e.stack ? e.stack : String(e));
} finally {
  cdp.close();
  proc.kill();
  server.close();
  await sleep(300);
  try { fs.rmSync(WORK, { recursive: true, force: true }); } catch (_) {}
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
process.exit(failed.length ? 1 : 0);
