/* 테스트 값 채우기 — 백그라운드 (설계서 5.2, 5.3, 10.6~10.8, 13장, 14.3, 15장)
 *
 * 채우기 한 번을 처음부터 끝까지 지휘한다: 사이트 확인 → 페이지 안 코드 넣기 → 칸 읽기(SCAN) → 종류 판정 → 가상 인물
 * → 넣을 값 목록 → 넣기(APPLY) → (전체 채우기면) 새로 나타난 칸 한 번 더 → 결과 요약.
 * 팝업 버튼·단축키·우클릭 메뉴가 모두 같은 runFill 을 부른다. 크롬은 한가한 백그라운드를 수시로 끄므로
 * 실행과 실행 사이에 변수로 기억하는 것이 없고, 가상 인물·다음 칸 진행 위치는 chrome.storage.session 에 둔다.
 * 페이지 안 코드는 누른 순간에 그 탭에만 넣는다(activeTab). "모든 사이트" 권한을 쓰지 않는다.
 * 네트워크 요청을 보내지 않는다. 칸의 값은 받지도 저장하지도 않는다.
 */
importScripts('core/text.js', 'core/classify.js', 'core/data.js', 'core/generate.js', 'core/plan.js', 'core/settings.js');

const PAGE_FILES = ['core/text.js', 'content/scan.js', 'content/fill.js', 'content/ui.js', 'content/page.js'];
const MENU_ROOT = 'tvf-root';
const MENU_INVALID = 'tvf-focused-invalid';
const MENU_VALID = 'tvf-focused-valid';
const PAGE_TIMEOUT_MS = 4000;          // 페이지 안 코드의 답을 기다리는 시간 (15장 제안값 2초 → 바쁜 PC 에서 코드 넣기가 2초를 넘는 일이 있어 4초)
const SECOND_PASS_DELAY_MS = 300;      // 첫 APPLY 뒤 새로 나타난 칸을 기다리는 시간 (제안값, 10.7)
const SECOND_PASS_BUDGET_MS = 1500;    // 첫 번째가 이보다 오래 걸리면 두 번째를 건너뜀 (제안값, 10.7)
const MAX_FIELDS = 200;                // content/scan.js 의 MAX_FIELDS 와 같음 (7.1)

const MESSAGES = Object.freeze({
  'restricted-page': '이 페이지에서는 사용할 수 없습니다',
  'needs-site-confirm': '처음 쓰는 사이트입니다. 테스트용 화면인지 먼저 확인해 주세요',
  'no-fields': '이 화면에서 채울 칸을 찾지 못했습니다',
  'no-empty-fields': '이미 적힌 칸뿐입니다. 바꾸려면 "덮어쓰기"를 켜세요',
  'no-focused-field': '칸을 먼저 클릭하세요',
  'unknown-focused-field': '이 칸은 종류를 몰라 넣지 못했습니다',
  'readonly-focused-field': '읽기 전용 칸에는 넣지 않습니다',
  'no-invalid-value': '이 칸에는 넣을 수 있는 틀린 값이 없습니다',
  'in-iframe': 'iframe 안의 칸은 첫 버전에서 채우지 않습니다',
  'inject-failed': '화면이 응답하지 않습니다. 새로고침 후 다시 시도하세요',
  busy: '채우는 중입니다',
  internal: '알 수 없는 문제로 채우지 못했습니다'
});

const running = new Set();   // 탭마다 "실행 중" (버튼을 연달아 누르면 두 번째는 무시, 15장)

const fail = (reason) => ({ ok: false, reason, message: MESSAGES[reason] || MESSAGES.internal });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))]);
const isRestrictedError = (e) => /cannot (access|be scripted)|chrome:\/\/|extensions gallery|webstore|cannot access contents|missing host permission|no tab with id/i.test(String((e && e.message) || e));

/* ---------------------------------------------------------------- 설정 (13장) */
async function loadSettings() {
  try {
    const r = await chrome.storage.local.get('settings');
    return TvfSettings.normalize(r.settings);
  } catch (_) {
    return TvfSettings.normalize(null);   // 저장소 읽기 실패: 기본 설정으로 계속 (15장)
  }
}
async function patchSettings(fn) {
  const next = TvfSettings.normalize(fn(await loadSettings()));
  await chrome.storage.local.set({ settings: next });
  return next;
}

/* ---------------------------------------------------------------- 페이지 안 코드 */
async function callPage(tabId, msg) {
  const res = await withTimeout(chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    func: (m) => (globalThis.__tvf ? globalThis.__tvf.handle(m) : null),
    args: [msg]
  }), PAGE_TIMEOUT_MS);
  return res && res[0] ? res[0].result : null;
}

/** 페이지 안 코드가 없으면 넣는다. pageToken 을 돌려준다 */
async function ensurePage(tabId) {
  const ping = await callPage(tabId, { type: 'PING' });
  if (ping && ping.pageToken) return ping.pageToken;
  await withTimeout(chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: PAGE_FILES }), PAGE_TIMEOUT_MS);
  const again = await callPage(tabId, { type: 'PING' });
  if (!again || !again.pageToken) throw new Error('inject-failed');
  return again.pageToken;
}

async function toastOn(tabId, text) {
  if (!text) return;
  try {
    await ensurePage(tabId);
    await callPage(tabId, { type: 'TOAST', text });
  } catch (_) { /* 쓸 수 없는 페이지 */ }
}

/* ---------------------------------------------------------------- 가상 인물·다음 칸 진행 위치 (9.1, 10.8) */
const personaKey = (tabId, token) => `persona:${tabId}:${token}`;
const walkKey = (tabId, token) => `walk:${tabId}:${token}`;
const pendingKey = (tabId) => `pending:${tabId}`;

/** 이 탭의 열쇠 가운데 keepToken 이 아닌 화면의 것을 지운다 (keepToken 이 없으면 전부) */
async function clearTab(tabId, keepToken) {
  const all = await chrome.storage.session.get(null);
  const drop = Object.keys(all).filter((k) => {
    const m = k.match(/^(persona|walk):(\d+):(.+)$/);
    return m && Number(m[2]) === tabId && m[3] !== keepToken;
  });
  if (keepToken === undefined) drop.push(pendingKey(tabId));
  if (drop.length) await chrome.storage.session.remove(drop);
}

/** 같은 화면에서는 같은 인물 (탭 + pageToken 에 묶음) */
async function personaFor(tabId, token, settings) {
  const key = personaKey(tabId, token);
  const got = await chrome.storage.session.get(key);
  if (got[key]) return got[key];
  await clearTab(tabId, token);
  const persona = TvfGenerate.makePersona(TvfGenerate.randomRng(), settings, new Date());
  await chrome.storage.session.set({ [key]: persona });
  return persona;
}

/** [새 인물로 바꾸기]: 이 탭의 인물과 다음 칸 진행 위치를 버린다. 이미 채운 칸은 바꾸지 않는다 */
async function resetPersona(tabId) {
  const all = await chrome.storage.session.get(null);
  const drop = Object.keys(all).filter((k) => new RegExp(`^(persona|walk):${tabId}:`).test(k));
  if (drop.length) await chrome.storage.session.remove(drop);
  return { ok: true };
}

/* ---------------------------------------------------------------- 결과 문구 (12.3) */
function toastText(report, scope) {
  if (!report.ok) return report.message;
  if (scope === 'focused' && report.single) {
    const { typeName, note } = report.single;
    if (note === null || note === undefined) return `${typeName} 칸을 채웠습니다`;
    return note ? `${typeName} 칸에 틀린 값을 넣었습니다: ${note}` : `${typeName} 칸에 틀린 값을 넣었습니다`;
  }
  if (scope === 'walk' && report.walk) {
    if (report.walk.done) return '마지막 칸까지 확인했습니다. 다시 누르면 처음부터 시작합니다';
    const s = report.single || { typeName: '', note: '' };
    return `${report.walk.index}/${report.walk.total} ${s.typeName} 칸에 틀린 값${s.note ? `: ${s.note}` : ''}`;
  }
  let t = `테스트 값 채움: ${report.filled}칸 · 모름 ${report.unknown}칸`;
  if (report.skipped) t += ` · 그대로 둔 칸 ${report.skipped}`;
  if (report.failed) t += ` · 받지 않은 칸 ${report.failed}`;
  return t;
}

/* ---------------------------------------------------------------- 채우기 한 번 (5.2) */
/**
 * opts: { tabId, mode: 'valid'|'invalid', scope: 'all'|'focused'|'walk', overwrite, siteConfirmed, origin: 'popup'|'command'|'menu' }
 * 돌려주는 것: FillReport (설계서 6.5)
 */
async function runFill(opts) {
  const tabId = opts.tabId;
  if (running.has(tabId)) return fail('busy');
  running.add(tabId);
  const t0 = Date.now();
  const scope = opts.scope === 'focused' || opts.scope === 'walk' ? opts.scope : 'all';
  const mode = opts.mode === 'invalid' ? 'invalid' : 'valid';
  const viaPopup = opts.origin === 'popup';
  const done = async (report) => {
    if (!viaPopup && report.reason !== 'restricted-page' && report.reason !== 'busy' && report.reason !== 'needs-site-confirm') await toastOn(tabId, toastText(report, scope));
    return report;
  };
  try {
    let tab;
    try { tab = await chrome.tabs.get(tabId); } catch (_) { return fail('internal'); }
    let settings = await loadSettings();
    const rule = TvfSettings.siteRule(tab.url || '', settings.allowedHosts);
    if (rule === 'restricted') return fail('restricted-page');
    const hostname = TvfSettings.hostOf(tab.url || '');
    if (rule === 'ask' && !opts.siteConfirmed) {
      if (viaPopup) return fail('needs-site-confirm');
      // 단축키·우클릭: 페이지 위에 확인 막대를 띄우고, 사용자가 [맞습니다]를 누르면 TVF_SITE_OK 로 다시 시작한다 (3.4)
      try { await ensurePage(tabId); } catch (e) { return fail(isRestrictedError(e) ? 'restricted-page' : 'inject-failed'); }
      const token = crypto.randomUUID();
      await chrome.storage.session.set({ [pendingKey(tabId)]: { token, hostname, opts: { ...opts, siteConfirmed: false } } });
      await callPage(tabId, { type: 'CONFIRM_SITE', hostname, token });
      return fail('needs-site-confirm');
    }
    // 확인한 사이트 이름이 지금 탭의 사이트와 같을 때만 기억하고 채운다 — 묻는 사이에 탭이 다른 사이트로 갔을 수 있다 (설계서 0.4)
    if (rule === 'ask' && opts.siteConfirmed && (!hostname || opts.confirmedHost !== hostname)) return fail('needs-site-confirm');
    if (rule === 'ask' && opts.siteConfirmed) settings = await patchSettings((s) => TvfSettings.withAllowedHost(s, hostname));

    let token;
    try { token = await ensurePage(tabId); } catch (e) { return done(fail(isRestrictedError(e) ? 'restricted-page' : 'inject-failed')); }
    const runId = crypto.randomUUID();
    const scan = await callPage(tabId, { type: 'SCAN', runId, pass: 1 });
    if (!scan || !Array.isArray(scan.fields)) return done(fail('inject-failed'));
    const persona = await personaFor(tabId, scan.pageToken || token, settings);
    const walkState = scope === 'walk' ? (await chrome.storage.session.get(walkKey(tabId, scan.pageToken)))[walkKey(tabId, scan.pageToken)] || null : null;
    const base = {
      mode, scope, overwrite: scope === 'all' ? !!opts.overwrite : false, persona, settings, now: new Date(),
      invalidCursor: settings.invalidCursor, walk: walkState
    };
    const plan = TvfPlan.buildPlan({ ...base, fields: scan.fields, classes: TvfClassify.classifyFields(scan.fields), focusedId: scan.focusedId, pass: 1 });
    if (!plan.ok) return done(fail(plan.reason));
    const applied = await callPage(tabId, { type: 'APPLY', runId, items: plan.items, unknownIds: plan.unknownIds, toast: null });
    if (!applied) return done(fail('inject-failed'));

    const report = {
      ok: true, filled: plan.counts.filled, aiFilled: 0, unknown: plan.counts.unknown, skipped: plan.counts.skipped,
      failed: (applied.failed || []).length, elapsedMs: 0, aiNote: null,
      warnings: [...plan.warnings, ...(scan.truncated ? [`칸이 ${MAX_FIELDS}개를 넘어 앞의 ${MAX_FIELDS}칸만 읽었습니다`] : [])],
      single: plan.single, walk: plan.walk ? { ...plan.walk, done: !!plan.walkDone } : null,
      unknownLabels: plan.unknownLabels, diagnostics: plan.diagnostics
    };

    // 10.7 새로 나타난 칸 한 번 더 (전체 채우기만, 최대 한 번). 판정은 화면 전체로 하고(묶음을 알아보려고),
    // 채우기는 새로 나타났거나 쓸 수 있게 된 칸(newIds)만 한다 (설계서 0.4)
    if (scope === 'all' && Date.now() - t0 <= SECOND_PASS_BUDGET_MS) {
      await sleep(SECOND_PASS_DELAY_MS);
      const scan2 = await callPage(tabId, { type: 'SCAN', runId, pass: 2 }).catch(() => null);
      if (scan2 && Array.isArray(scan2.fields) && Array.isArray(scan2.newIds) && scan2.newIds.length) {
        const plan2 = TvfPlan.buildPlan({ ...base, fields: scan2.fields, classes: TvfClassify.classifyFields(scan2.fields), focusedId: null, pass: 2, onlyIds: scan2.newIds });
        if (plan2.ok && (plan2.items.length || plan2.unknownIds.length)) {
          const applied2 = await callPage(tabId, { type: 'APPLY', runId, items: plan2.items, unknownIds: plan2.unknownIds, toast: null }).catch(() => null);
          report.filled += plan2.counts.filled;
          report.unknown += plan2.counts.unknown;
          report.failed += applied2 ? (applied2.failed || []).length : plan2.items.length;
          report.warnings.push(...plan2.warnings);
          report.unknownLabels = [...report.unknownLabels, ...plan2.unknownLabels].slice(0, 10);
          report.diagnostics = [...report.diagnostics, ...plan2.diagnostics];
        }
      }
    }
    report.warnings = [...new Set(report.warnings)];

    // 남길 것: 틀린 값 차례, 다음 칸 진행 위치, 팝업에서 고른 모드
    if (plan.invalidCursor !== settings.invalidCursor || (viaPopup && scope === 'all' && settings.lastMode !== mode)) {
      await patchSettings((s) => ({ ...s, invalidCursor: plan.invalidCursor, ...(viaPopup && scope === 'all' ? { lastMode: mode } : {}) }));
    }
    if (scope === 'walk') await chrome.storage.session.set({ [walkKey(tabId, scan.pageToken)]: { marker: plan.walkMarker } });
    report.elapsedMs = Date.now() - t0;
    return done(report);
  } catch (e) {
    return done(fail(isRestrictedError(e) ? 'restricted-page' : String(e && e.message) === 'timeout' ? 'inject-failed' : 'internal'));
  } finally {
    running.delete(tabId);
  }
}

/* ---------------------------------------------------------------- 단축키, 우클릭 메뉴, 메시지 */
async function activeTab(tab) {
  if (tab && tab.id != null) return tab;
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return t || null;
}

async function handleCommand(command, tab) {
  const t = await activeTab(tab);
  if (!t) return fail('internal');
  const s = await loadSettings();
  if (command === 'fill-last-mode') return runFill({ tabId: t.id, mode: s.lastMode, scope: 'all', overwrite: s.overwrite, origin: 'command' });
  if (command === 'fill-focused-invalid') return runFill({ tabId: t.id, mode: 'invalid', scope: 'focused', origin: 'command' });
  if (command === 'fill-next-invalid') return runFill({ tabId: t.id, mode: 'invalid', scope: 'walk', origin: 'command' });
  return fail('internal');
}

async function handleMenuClick(info, tab) {
  if (info.menuItemId !== MENU_INVALID && info.menuItemId !== MENU_VALID) return fail('internal');
  const t = await activeTab(tab);
  if (!t) return fail('internal');
  if (info.frameId) {   // 칸이 iframe 안에 있음: 첫 버전은 최상위 문서만 다룬다 (N3)
    await toastOn(t.id, MESSAGES['in-iframe']);
    return fail('in-iframe');
  }
  return runFill({ tabId: t.id, mode: info.menuItemId === MENU_INVALID ? 'invalid' : 'valid', scope: 'focused', origin: 'menu' });
}

/** 확인 막대에서 [맞습니다]를 누름: 같은 확인인지 보고, 사이트를 기억한 뒤 미뤄 둔 채우기를 한다 */
async function siteConfirmed(tabId, token) {
  const key = pendingKey(tabId);
  const pending = (await chrome.storage.session.get(key))[key];
  if (!pending || pending.token !== token) return fail('internal');
  await chrome.storage.session.remove(key);
  // 막대에 보여 준 사이트 이름을 넘긴다. runFill 이 지금 탭의 사이트와 같은지 다시 본다
  return runFill({ ...pending.opts, tabId, siteConfirmed: true, confirmedHost: pending.hostname });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_ROOT, title: '테스트 값 채우기', contexts: ['editable'] });
    chrome.contextMenus.create({ id: MENU_INVALID, parentId: MENU_ROOT, title: '이 칸만 틀린 값으로', contexts: ['editable'] });
    chrome.contextMenus.create({ id: MENU_VALID, parentId: MENU_ROOT, title: '이 칸만 정상 값으로', contexts: ['editable'] });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => { handleMenuClick(info, tab); });
chrome.commands.onCommand.addListener((command, tab) => { handleCommand(command, tab); });
chrome.tabs.onRemoved.addListener((tabId) => { clearTab(tabId).catch(() => {}); });

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || sender.id !== chrome.runtime.id) return false;
  // 팝업·옵션 같은 확장 자기 페이지에서 온 것인지, 페이지 안 코드(웹 페이지 탭)에서 온 것인지
  const fromExtensionPage = typeof sender.url === 'string' && sender.url.startsWith(chrome.runtime.getURL(''));
  const fromPage = !fromExtensionPage && !!sender.tab;
  if (msg.type === 'RUN_FILL' && fromExtensionPage) {
    runFill({ tabId: msg.tabId, mode: msg.mode, scope: msg.scope || 'all', overwrite: !!msg.overwrite, siteConfirmed: !!msg.siteConfirmed, confirmedHost: msg.confirmedHost || null, origin: 'popup' }).then(sendResponse);
    return true;
  }
  if (msg.type === 'RESET_PERSONA' && fromExtensionPage) {
    resetPersona(msg.tabId).then(sendResponse);
    return true;
  }
  if (msg.type === 'TVF_SITE_OK' && fromPage) {
    siteConfirmed(sender.tab.id, msg.token).then(sendResponse);
    return true;
  }
  if (msg.type === 'TVF_SITE_CANCEL' && fromPage) {
    chrome.storage.session.remove(pendingKey(sender.tab.id)).then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});
