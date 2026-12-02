// 진입점: 레이아웃, 탭 바, 환경 선택, 단축키, 연결
import { h, clear, methodClass, methodShort, modKey, copyText, isMac } from './util.js';
import { app, SSH_SECRET_TTL_MS } from './app.js';
import { icon } from './ui/icons.js';
import { toast, openMenu, confirmDialog, openModal } from './ui/overlay.js';
import { setScopeProvider } from './ui/varinput.js';
import { ensureDatalists } from './ui/kvtable.js';
import { Sidebar } from './ui/sidebar.js';
import { RequestView } from './ui/request-view.js';
import { EnvironmentView } from './ui/env-view.js';
import { CollectionView } from './ui/collection-view.js';
import { RunnerView } from './ui/runner-view.js';
import { CompareView } from './ui/compare-view.js';
import { CodePanel } from './ui/code-panel.js';
import { openImport, saveAsDialog, askSaveChanges, openSettings, openCookieManager, openShortcuts, envQuickLook, openSearch, openCurlHelper } from './ui/dialogs.js';
import { generateCode } from './codegen.js';
import { prepareRequest } from './prepare.js';
import { findInCollections } from './model.js';
import { parseCurl } from './curl-parser.js';
import { curlOptsOf, parseExtraArgs } from './curl-runner.js';
import { vault } from './secrets.js';

const MOD = isMac() ? '⌘' : 'Ctrl';
let sidebar;
let codePanel;
let helperCache = null;
const dom = {};

async function boot() {
  // 먼저 열려 있던 Ssoda 탭이 지금까지의 변경을 저장한 뒤에 데이터를 읽는다 (announceInstance 참고)
  const instance = await announceInstance();
  await app.init();
  window.csApp = app; // 디버깅용
  setScopeProvider(() => app.getScope());
  ensureDatalists();
  buildLayout();
  wireUi();
  applyTheme();
  renderAll();
  handlePendingImport();
  // 설정 형식이 바뀌며 값이 바뀐 것 알림 (store.migrateSettings)
  if ((app.store.notes || []).includes('timeout')) {
    toast(`기본 타임아웃을 60초로 바꿨습니다. 응답을 더 오래 기다려야 하면 설정에서 늘리거나 0(무제한)으로 두세요.`, 'info', 8000);
  }
  // 비밀 변수 보관함이 잠겨 있으면 알린다 (그 변수를 쓰는 요청을 보낼 때 비밀번호를 묻는다)
  if (vault.locked && countSecretRows()) toast('비밀 변수가 잠겨 있습니다. 그 변수를 쓰는 요청을 보낼 때 비밀번호를 묻습니다.', 'info', 6000);
  vault.onChange(() => {
    app.ui.refreshVars && app.ui.refreshVars();
    for (const t of app.tabs) if (t.type !== 'request' && app.ui.refreshView) app.ui.refreshView(t);
  });
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.pendingImport && changes.pendingImport.newValue) handlePendingImport();
    });
  }
  // 탭을 닫거나 숨길 때 편집 중인 초안까지 즉시 저장
  const flushAll = () => {
    app.store.pending.add('workspace');
    app.store.flush();
    vault.flushNow();
  };
  window.addEventListener('pagehide', flushAll);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAll();
  });
  instance.ready();
  document.body.classList.remove('booting');
}

// 앱 탭이 두 개 열려 있으면 각 탭이 자기 메모리의 데이터로 저장해 서로의 변경을 덮어쓴다. 그래서 마지막에 연 탭만 저장한다.
// - 새 탭은 데이터를 읽기 전에 알리고, 먼저 열려 있던 탭이 지금까지의 변경을 저장할 때까지 잠시(최대 1초) 기다린다.
// - 먼저 열려 있던 탭은 저장을 마친 뒤 더 이상 저장하지 않고 안내를 띄운다.
async function announceInstance() {
  if (typeof BroadcastChannel !== 'function') return { ready() {} };
  const me = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const chan = new BroadcastChannel('ssoda-app-instance');
  const acks = new Set();
  const flushed = new Set();
  let ready = false;
  let newerTab = false; // 이 탭이 준비되기 전에 더 새 탭이 열림
  const suspend = async () => {
    if (app.store.suspended) return;
    app.store.pending.add('workspace');
    await app.store.flush();
    app.store.suspended = true;
    for (const c of app.controllers.values()) c.abort();
    showSuspended();
  };
  chan.onmessage = async (e) => {
    const m = e.data || {};
    if (m.to === me && m.type === 'ack') acks.add(m.id);
    else if (m.to === me && m.type === 'flushed') flushed.add(m.id);
    else if (m.type === 'open' && m.id !== me) {
      chan.postMessage({ type: 'ack', id: me, to: m.id });
      if (ready) await suspend();
      else newerTab = true;
      chan.postMessage({ type: 'flushed', id: me, to: m.id });
    }
  };
  chan.postMessage({ type: 'open', id: me });
  await new Promise((r) => setTimeout(r, 60));
  const t0 = Date.now();
  while ([...acks].some((id) => !flushed.has(id)) && Date.now() - t0 < 1000) await new Promise((r) => setTimeout(r, 20));
  return {
    ready() {
      ready = true;
      if (newerTab) suspend();
    },
  };
}

function showSuspended() {
  const closeTab = async () => {
    try {
      const t = await chrome.tabs.getCurrent();
      if (t) await chrome.tabs.remove(t.id);
    } catch (e) {
      window.close();
    }
  };
  document.body.appendChild(
    h('div.instance-block', { role: 'alertdialog', 'aria-modal': 'true' },
      h('div.instance-card',
        h('div.instance-title', '다른 탭에서 Ssoda 를 열었습니다'),
        h('p', '두 탭에서 함께 편집하면 나중에 저장한 탭이 다른 탭의 변경을 덮어씁니다. 그래서 이 탭은 지금까지의 변경을 저장하고 더 이상 저장하지 않습니다.'),
        h('div.instance-actions',
          h('button.btn.btn-primary', { onclick: () => location.reload() }, '이 탭에서 계속 사용 (새로고침)'),
          h('button.btn', { onclick: closeTab }, '이 탭 닫기')))));
}

/* ---------------- 레이아웃 ---------------- */
function buildLayout() {
  const root = document.getElementById('app');
  clear(root);
  const logo = h('div.brand', h('img.brand-logo', { src: 'icons/icon32.png', alt: '' }), h('span.brand-name', 'Ssoda', h('span.brand-ko', '쏘다')));
  const searchBtn = h('button.top-search', { onclick: () => openSearch() }, icon('search', 15), h('span', '요청 검색'), h('kbd', `${MOD} K`));
  const themeBtn = h('button.icon-btn.top-ic', { title: '테마 전환', onclick: () => toggleTheme() });
  dom.themeBtn = themeBtn;
  const topbar = h('header.topbar',
    logo,
    h('div.top-center', searchBtn),
    h('div.top-right',
      h('button.btn.btn-sm.btn-ghost', { onclick: () => openImport(), title: '가져오기 (Alt+I)' }, icon('import', 15), 'Import'),
      themeBtn,
      h('button.icon-btn.top-ic', { title: '단축키 & 팁', onclick: () => openShortcuts() }, icon('keyboard', 17)),
      h('button.icon-btn.top-ic', { title: '설정', onclick: () => openSettings() }, icon('settings', 17))));

  // 왼쪽
  const railItem = (id, ic, label) => {
    const b = h('button.rail-item', { dataset: { panel: id }, title: label }, icon(ic, 20), h('span', label));
    b.addEventListener('click', () => {
      const ws = app.state.workspace;
      if (ws.sidebar === id && !ws.sidebarCollapsed) ws.sidebarCollapsed = true;
      else {
        ws.sidebar = id;
        ws.sidebarCollapsed = false;
      }
      app.saveWorkspace();
      renderLeft();
    });
    return b;
  };
  dom.rail = h('nav.rail', railItem('collections', 'collections', 'Collections'), railItem('environments', 'layers', 'Environments'), railItem('history', 'history', 'History'));
  dom.sidebar = h('aside.sidebar');
  dom.sbResizer = h('div.sb-resizer');
  const newBtn = h('button.btn.btn-sm', { title: '새로 만들기' }, 'New');
  newBtn.addEventListener('click', () =>
    openMenu(newBtn, [
      { label: 'HTTP 요청', icon: 'globe', hint: 'Alt+N', onClick: () => app.newRequestTab() },
      { label: 'cURL 붙여넣기로 요청 만들기', icon: 'terminal', onClick: () => openImport() },
      { divider: true },
      { label: '컬렉션', icon: 'collections', onClick: () => { app.state.workspace.sidebar = 'collections'; app.state.workspace.sidebarCollapsed = false; const c = app.createCollection(); sidebar.renaming = c.id; renderLeft(); } },
      { label: '환경', icon: 'layers', onClick: () => { const e = app.createEnvironment(); app.state.workspace.sidebar = 'environments'; app.state.workspace.sidebarCollapsed = false; renderLeft(); app.openEnvironment(e.id); } },
    ])
  );
  dom.left = h('div.left',
    h('div.ws-head', h('span.ws-name', icon('bolt', 14), '내 워크스페이스'), h('div.ws-btns', newBtn, h('button.btn.btn-sm', { onclick: () => openImport() }, 'Import'))),
    h('div.left-body', dom.rail, dom.sidebar));

  // 중앙
  dom.tabs = h('div.tabs', { role: 'tablist' });
  dom.tabsScroll = h('div.tabs-scroll', dom.tabs);
  dom.tabsScroll.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      dom.tabsScroll.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  }, { passive: false });
  const addTabBtn = h('button.icon-btn.tab-add', { title: '새 요청 (Alt+N)', onclick: () => app.newRequestTab() }, icon('plus', 16));
  const tabMore = h('button.icon-btn.tab-add', { title: '탭 목록' }, icon('chevronDown', 16));
  tabMore.addEventListener('click', () => {
    const items = app.tabs.map((t) => ({ label: `${t.type === 'request' ? t.draft.method + ' ' : ''}${t.name}${t.dirty ? ' •' : ''}`, checked: t.id === app.state.workspace.activeTabId, onClick: () => app.setActive(t.id) }));
    if (items.length) items.push({ divider: true });
    items.push({ label: '모든 탭 닫기', icon: 'x', onClick: () => app.closeTabs(app.tabs.map((t) => t.id)) });
    items.push({ label: '저장된 탭만 닫기', onClick: () => app.closeTabs(app.tabs.filter((t) => !t.dirty).map((t) => t.id)) });
    openMenu(tabMore, items, { alignRight: true, minWidth: 260 });
  });
  dom.envBtn = h('button.env-btn', { title: '환경 선택' });
  dom.envBtn.addEventListener('click', () => envMenu());
  const envEye = h('button.icon-btn.env-eye', { title: '환경 변수 빠른 보기' }, icon('eye', 16));
  envEye.addEventListener('click', () => envQuickLook(envEye));
  dom.tabbar = h('div.tabbar', dom.tabsScroll, addTabBtn, tabMore, h('div.flex1'), h('div.env-sel', dom.envBtn, envEye));
  dom.viewHost = h('div.view-host');
  dom.work = h('main.work', dom.tabbar, dom.viewHost);

  // 오른쪽
  dom.codePanel = h('aside.code-panel.hidden');
  dom.cpResizer = h('div.cp-resizer');
  const railRight = h('nav.rail-right',
    h('button.rr-item', { title: 'Code snippet', dataset: { panel: 'code' }, onclick: () => app.ui.toggleCodePanel() }, icon('code', 18)),
    h('button.rr-item', { title: '쿠키 관리자', onclick: () => openCookieManager() }, icon('cookie', 18)),
    h('button.rr-item', { title: '환경 변수 빠른 보기', onclick: (e) => envQuickLook(e.currentTarget) }, icon('eye', 18)));
  dom.railRight = railRight;

  dom.status = h('footer.statusbar',
    h('div.sb-left',
      h('button.sb-link', { onclick: () => { app.state.workspace.sidebarCollapsed = !app.state.workspace.sidebarCollapsed; app.saveWorkspace(); renderLeft(); }, title: '사이드바 토글' }, icon('cols', 14)),
      h('span.sb-text', h('span.dot-ok'), '로컬 저장소 사용 중')),
    h('div.sb-right',
      h('button.sb-link', { onclick: () => openCookieManager() }, icon('cookie', 14), 'Cookies'),
      h('button.sb-link', { onclick: () => toggleLayout(), title: '요청/응답 배치 전환' }, icon('rows', 14), '레이아웃'),
      h('button.sb-link', { onclick: () => openShortcuts() }, icon('keyboard', 14), '단축키')));

  root.append(topbar, h('div.shell', dom.left, dom.sbResizer, dom.work, dom.cpResizer, dom.codePanel, railRight), dom.status);
  sidebar = new Sidebar(dom.sidebar);
  codePanel = new CodePanel(dom.codePanel);
  bindSidebarResize();
  bindCodePanelResize();
}

function bindSidebarResize() {
  dom.sbResizer.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = app.state.workspace.sidebarWidth || 300;
    document.body.classList.add('resizing-x');
    const move = (ev) => {
      const w = Math.min(560, Math.max(200, startW + ev.clientX - startX));
      app.state.workspace.sidebarWidth = w;
      dom.sidebar.style.width = w + 'px';
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      document.body.classList.remove('resizing-x');
      app.saveWorkspace();
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });
}

function bindCodePanelResize() {
  dom.cpResizer.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = app.state.workspace.codeWidth || 420;
    document.body.classList.add('resizing-x');
    const move = (ev) => {
      const w = Math.min(900, Math.max(280, startW - (ev.clientX - startX)));
      app.state.workspace.codeWidth = w;
      dom.codePanel.style.width = w + 'px';
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      document.body.classList.remove('resizing-x');
      app.saveWorkspace();
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });
}

/* ---------------- 렌더링 ---------------- */
function renderAll() {
  renderLeft();
  renderTabs();
  renderEnvSelector();
  renderMain();
  renderCodePanel();
}

function renderLeft() {
  const ws = app.state.workspace;
  dom.rail.querySelectorAll('.rail-item').forEach((b) => b.classList.toggle('active', b.dataset.panel === ws.sidebar && !ws.sidebarCollapsed));
  dom.sidebar.classList.toggle('collapsed', !!ws.sidebarCollapsed);
  dom.sbResizer.classList.toggle('hidden', !!ws.sidebarCollapsed);
  dom.sidebar.style.width = (ws.sidebarWidth || 300) + 'px';
  sidebar.render();
}

function renderTabs() {
  clear(dom.tabs);
  const ws = app.state.workspace;
  for (const t of ws.tabs) dom.tabs.appendChild(tabEl(t, t.id === ws.activeTabId));
  const act = dom.tabs.querySelector('.tab.active');
  if (act) act.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  document.title = (app.activeTab() ? app.activeTab().name + ' - ' : '') + 'Ssoda';
}

function tabEl(t, active) {
  let lead;
  if (t.type === 'request') lead = h('span.tab-method.' + methodClass(t.draft.method), methodShort(t.draft.method));
  else if (t.type === 'environment') lead = icon(t.refId === 'globals' ? 'globe' : 'layers', 14, 'tab-ic');
  else if (t.type === 'runner') lead = icon('play', 14, 'tab-ic');
  else if (t.type === 'compare') lead = icon('compare', 14, 'tab-ic');
  else lead = icon('collections', 14, 'tab-ic');
  const close = h('button.tab-close', { title: '닫기 (Alt+W)' }, icon('x', 13));
  close.addEventListener('click', (e) => {
    e.stopPropagation();
    app.closeTab(t.id);
  });
  const el = h('div.tab' + (active ? '.active' : '') + (t.dirty ? '.dirty' : '') + (t.type === 'request' && !t.itemId ? '.unsaved' : ''), {
    role: 'tab',
    title: t.type === 'request' ? `${t.draft.method} ${t.draft.url || '(URL 없음)'}` : t.name,
    dataset: { id: t.id },
    draggable: 'true',
  }, lead, h('span.tab-name', tabLabel(t)), h('span.tab-dot'), close);
  el.addEventListener('mousedown', (e) => {
    if (e.button === 1) {
      e.preventDefault();
      app.closeTab(t.id);
    }
  });
  el.addEventListener('click', () => app.setActive(t.id));
  el.addEventListener('dblclick', () => {
    if (t.type === 'request') {
      const v = app.views.get(t.id);
      if (v && v.headerEl) v.headerEl.querySelector('.crumb-name')?.click();
    }
  });
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const idx = app.tabs.indexOf(t);
    openMenu({ x: e.clientX, y: e.clientY }, [
      t.type === 'request' ? { label: '저장', icon: 'save', hint: `${MOD}+S`, onClick: () => app.saveTab(t) } : null,
      t.type === 'request' ? { label: '탭 복제', icon: 'duplicate', onClick: () => app.duplicateTab(t) } : null,
      t.type === 'request' ? { label: 'cURL로 복사', icon: 'terminal', onClick: () => copyAsCurl(t) } : null,
      t.type === 'request' ? { label: '환경 비교', icon: 'compare', onClick: () => app.openCompare({ tab: t }) } : null,
      t.type === 'request' ? { divider: true } : null,
      { label: '닫기', hint: 'Alt+W', onClick: () => app.closeTab(t.id) },
      { label: '다른 탭 모두 닫기', onClick: () => app.closeTabs(app.tabs.filter((x) => x.id !== t.id).map((x) => x.id)) },
      { label: '오른쪽 탭 모두 닫기', onClick: () => app.closeTabs(app.tabs.slice(idx + 1).map((x) => x.id)) },
      { label: '모든 탭 닫기', onClick: () => app.closeTabs(app.tabs.map((x) => x.id)) },
    ]);
  });
  // 탭 순서 드래그
  el.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('application/x-cs-tab', t.id);
    e.dataTransfer.effectAllowed = 'move';
    el.classList.add('dragging');
  });
  el.addEventListener('dragend', () => el.classList.remove('dragging'));
  el.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes('application/x-cs-tab')) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    el.classList.toggle('drop-left', e.clientX < r.left + r.width / 2);
    el.classList.toggle('drop-right', e.clientX >= r.left + r.width / 2);
  });
  el.addEventListener('dragleave', () => el.classList.remove('drop-left', 'drop-right'));
  el.addEventListener('drop', (e) => {
    const id = e.dataTransfer.getData('application/x-cs-tab');
    el.classList.remove('drop-left', 'drop-right');
    if (!id || id === t.id) return;
    e.preventDefault();
    const tabs = app.tabs;
    const from = tabs.findIndex((x) => x.id === id);
    const [moved] = tabs.splice(from, 1);
    let to = tabs.indexOf(t);
    const r = el.getBoundingClientRect();
    if (e.clientX >= r.left + r.width / 2) to++;
    tabs.splice(to, 0, moved);
    app.saveWorkspace();
    renderTabs();
  });
  return el;
}

function updateTabLabel(tab) {
  const el = dom.tabs.querySelector(`.tab[data-id="${CSS.escape(tab.id)}"]`);
  if (!el) return renderTabs();
  el.classList.toggle('dirty', !!tab.dirty);
  const m = el.querySelector('.tab-method');
  if (m && tab.type === 'request') {
    m.className = 'tab-method ' + methodClass(tab.draft.method);
    m.textContent = methodShort(tab.draft.method);
  }
  const n = el.querySelector('.tab-name');
  if (n) n.textContent = tabLabel(tab);
}

// 저장되지 않은 기본 이름 탭은 URL을 제목으로 표시
function tabLabel(t) {
  if (t.type === 'request' && !t.itemId && t.name === 'Untitled Request' && t.draft.url.trim()) {
    return t.draft.url.trim().replace(/^https?:\/\//, '');
  }
  return t.name;
}

function getView(tab) {
  let v = app.views.get(tab.id);
  if (v) return v;
  if (tab.type === 'request') v = new RequestView(tab);
  else if (tab.type === 'environment') v = new EnvironmentView(tab);
  else if (tab.type === 'runner') v = new RunnerView(tab);
  else if (tab.type === 'compare') v = new CompareView(tab);
  else v = new CollectionView(tab);
  app.views.set(tab.id, v);
  return v;
}

function renderMain() {
  const tab = app.activeTab();
  const host = dom.viewHost;
  while (host.firstChild) host.removeChild(host.firstChild);
  if (!tab) {
    host.appendChild(landing());
    renderCodePanel();
    return;
  }
  const v = getView(tab);
  if (v.stale && v.refresh) {
    v.refresh();
    v.stale = false;
  }
  if (v.varsStale && v.refreshVars) {
    v.varsStale = false;
    v.refreshVars();
  }
  host.appendChild(v.el);
  renderCodePanel();
}

function landing() {
  const ta = h('textarea.quick-curl', { placeholder: "curl 'https://httpbin.org/get' -H 'Accept: application/json'", spellcheck: 'false' });
  const run = async (send, engine) => {
    const text = ta.value.trim();
    if (!text) return toast('cURL 명령 또는 URL을 입력하세요.', 'error');
    try {
      const res = app.importText(text);
      (res.warnings || []).forEach((w) => toast(w, 'info', 5000));
      if ((res.kind === 'curl' || res.kind === 'url') && send) {
        const t = app.activeTab();
        if (engine) {
          t.draft.settings.engine = engine;
          app.markChanged(t);
          const v = app.views.get(t.id);
          if (v) {
            v.renderSendBtn(false);
            v.updateCounts();
          }
        }
        app.send(t, { engine });
      }
      else if (res.kind !== 'curl' && res.kind !== 'url') toast(res.message, 'success');
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  ta.addEventListener('keydown', (e) => {
    if (modKey(e) && e.key === 'Enter') {
      e.preventDefault();
      run(true, app.settings.defaultEngine === 'curl' ? 'curl' : 'browser');
    }
  });
  const card = (ic, title, sub, onClick) => h('button.land-card', { onclick: onClick }, icon(ic, 22), h('div', h('div.land-card-title', title), h('div.land-card-sub', sub)));
  return h('div.landing',
    h('div.land-inner',
      h('div.land-hero', h('img', { src: 'icons/icon128.png', alt: '', width: 56, height: 56 }), h('div', h('h1', 'Ssoda ', h('span.hero-ko', '쏘다')), h('p', 'API를 쏘다 — cURL 명령을 붙여넣고 바로 쏘세요. 자주 쓰는 요청은 컬렉션에 저장해 다시 쓰면 됩니다.'))),
      h('div.quick-box',
        h('div.quick-head', icon('terminal', 16), h('b', 'cURL 바로 쏘기'), h('span.muted', `${MOD}+Enter`)),
        ta,
        h('div.quick-actions',
          h('button.btn', { onclick: () => run(false) }, '탭으로 열기'),
          h('button.btn.btn-run-curl', { onclick: () => run(true, 'curl'), title: 'PC의 curl 로 실행 (도우미 필요)' }, icon('terminal', 14), 'cURL로 실행'),
          h('button.btn.btn-send', { onclick: () => run(true, 'browser'), title: '브라우저로 전송' }, '브라우저로 실행', icon('send', 14)))),
      h('div.land-cards',
        card('globe', '새 HTTP 요청', 'Alt+N', () => app.newRequestTab()),
        card('import', '가져오기', 'Postman 컬렉션 · 환경 · cURL', () => openImport()),
        card('collections', '새 컬렉션', '요청을 폴더로 정리', () => { app.state.workspace.sidebar = 'collections'; app.state.workspace.sidebarCollapsed = false; const c = app.createCollection(); sidebar.renaming = c.id; renderLeft(); }),
        card('layers', '새 환경', 'dev / prod 변수 관리', () => { const e = app.createEnvironment(); app.state.workspace.sidebar = 'environments'; renderLeft(); app.openEnvironment(e.id); })),
      h('div.land-tip', icon('info', 14), '웹페이지에서 cURL 명령을 드래그로 선택하고 우클릭 → "Ssoda로 열기"로 바로 가져올 수 있습니다. Chrome 개발자도구 Network 탭의 "Copy as cURL (bash/cmd)" 결과도 지원합니다.')));
}

function renderEnvSelector() {
  const env = app.activeEnv();
  clear(dom.envBtn);
  const ssh = app.tunnelOf(env);
  if (ssh) dom.envBtn.append(h('span.env-ssh', { title: `SSH 터널: ${ssh.user}@${ssh.host}:${ssh.port}` }, icon('lock', 12), 'SSH'));
  dom.envBtn.append(h('span.env-name' + (env ? '' : '.muted'), env ? env.name : 'No Environment'), icon('chevronDown', 14));
  dom.envBtn.classList.toggle('has-env', !!env);
  dom.envBtn.title = ssh ? `이 환경의 요청은 SSH 서버 ${ssh.user}@${ssh.host}:${ssh.port} 를 거쳐 실행됩니다` : '환경 선택';
}

function envMenu() {
  const items = [{ label: 'No Environment', checked: !app.state.activeEnvId, onClick: () => app.setActiveEnv(null) }];
  if (app.state.environments.length) items.push({ divider: true });
  app.state.environments.forEach((e) => {
    const ssh = app.tunnelOf(e);
    items.push({ label: e.name, hint: ssh ? 'SSH ' + ssh.host : '', checked: app.state.activeEnvId === e.id, onClick: () => app.setActiveEnv(e.id) });
  });
  items.push({ divider: true });
  items.push({ label: '환경 관리', icon: 'settings', onClick: () => { app.state.workspace.sidebar = 'environments'; app.state.workspace.sidebarCollapsed = false; renderLeft(); } });
  items.push({ label: '새 환경 만들기', icon: 'plus', onClick: () => { const e = app.createEnvironment(); app.state.workspace.sidebar = 'environments'; renderLeft(); app.openEnvironment(e.id); } });
  openMenu(dom.envBtn, items, { alignRight: true, minWidth: 220 });
}

/* ---------------- 비밀 변수 보관함 ---------------- */
function countSecretRows() {
  return app.secretCount();
}

// 잠긴 보관함의 비밀번호를 묻고 연다. 열었으면 true (취소하면 false). names: 이 요청이 쓰는 잠긴 변수 (안내용)
function askVaultPassword(names = []) {
  return new Promise((resolve) => {
    let result = false;
    const input = h('input.input', { type: 'password', autocomplete: 'current-password', autofocus: true, 'aria-label': '비밀 변수 비밀번호' });
    const err = h('div.field-err');
    const okBtn = h('button.btn.btn-primary', '잠금 해제');
    const submit = async () => {
      if (!input.value) return input.focus();
      okBtn.disabled = true;
      err.textContent = '확인하는 중…';
      const ok = await vault.unlock(input.value);
      okBtn.disabled = false;
      if (!ok) {
        err.textContent = '비밀번호가 맞지 않습니다.';
        input.select();
        return;
      }
      result = true;
      m.close();
    };
    okBtn.addEventListener('click', submit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) submit();
    });
    const m = openModal({
      title: '비밀 변수 잠금 해제',
      subtitle: names.length ? `이 요청이 쓰는 비밀 변수: ${names.map((n) => `{{${n}}}`).join(', ')}` : '',
      width: 440,
      body: h('div',
        h('label.field', h('span.field-label', '비밀번호'), input),
        err,
        h('div.muted', '비밀 변수 보관함을 만들 때 정한 비밀번호입니다. 연 상태는 브라우저를 닫을 때까지 유지됩니다(설정에서 언제든 다시 잠글 수 있습니다).')),
      footer: [h('button.btn', { onclick: () => m.close() }, '취소'), okBtn],
      onClose: () => resolve(result),
    });
  });
}

// 변수 표 위의 띠: 보관함이 잠겨 있고 이 표에 비밀 변수가 있으면 잠금 해제 단추
function vaultBanner(vars, rerender) {
  if (!vault.locked || !(vars || []).some((v) => v && v.secret)) return null;
  return h('div.vault-banner', icon('lock', 14), '비밀 변수가 잠겨 있어 값을 보거나 고칠 수 없습니다.',
    h('button.btn.btn-sm', { onclick: async () => { if (await app.unlockSecrets()) rerender && rerender(); } }, '잠금 해제'));
}

// SSH 비밀번호 / 키 암호 입력 (취소하면 null). kind: 'password' | 'passphrase', hop: 'jump' 이면 중계 서버의 것 (ssh 는 중계 서버 정보)
function askSshPassword(env, ssh, { kind = 'password', hop = 'target' } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const passphrase = kind === 'passphrase';
    const remember = passphrase || ssh.rememberPassword !== false;
    const input = h('input.input', { type: 'password', autocomplete: 'new-password', autofocus: true, 'aria-label': passphrase ? '키 암호' : '비밀번호' });
    const submit = () => {
      if (!input.value) return input.focus();
      result = input.value;
      m.close();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) submit();
    });
    const keyName = String(ssh.keyPath || '').split(/[\\/]/).pop();
    const mins = Math.round(SSH_SECRET_TTL_MS / 60000);
    const jump = hop === 'jump';
    const m = openModal({
      title: `${jump ? '중계 서버' : 'SSH'} ${passphrase ? '키 암호' : '비밀번호'}`,
      subtitle: `${env.name} · ${jump ? '중계 ' : ''}${ssh.user}@${ssh.host}:${ssh.port}${passphrase ? ` · 키 ${keyName}` : ''}`,
      width: 420,
      body: h('div',
        h('label.field', h('span.field-label', passphrase ? `키 파일 ${keyName} 의 암호` : '비밀번호'), input),
        h('div.muted', remember
          ? `${passphrase ? '키 암호' : '비밀번호'}는 저장하지 않습니다. 이 탭의 메모리에만 두고, ${mins}분 동안 쓰지 않거나 탭을 닫으면 지웁니다.`
          : '이 환경은 비밀번호를 기억하지 않습니다. 이번 요청에만 쓰고, 요청이 끝나면 연결을 닫습니다.')),
      footer: [h('button.btn', { onclick: () => m.close() }, '취소'), h('button.btn.btn-primary', { onclick: submit }, '연결')],
      onClose: () => resolve(result),
    });
  });
}

// SSH 서버가 보낸 질문(OTP 인증번호 등)에 답하기 (취소하면 null). 질문 글은 서버가 보낸 그대로 글자로만 보인다
function askSshPrompt(env, ssh, text) {
  return new Promise((resolve) => {
    let result = null;
    const input = h('input.input', { type: 'password', autocomplete: 'one-time-code', autofocus: true, 'aria-label': '답' });
    const eye = h('button.icon-btn', { title: '입력한 값 보기', type: 'button' }, icon('eye', 15));
    eye.addEventListener('click', (e) => {
      e.preventDefault();
      input.type = input.type === 'password' ? 'text' : 'password';
    });
    const submit = () => {
      result = input.value;
      m.close();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) submit();
    });
    // 중계 서버를 거치면 질문은 중계 서버의 것일 수도 있다 (새 OpenSSH 는 질문 앞에 (사용자@서버) 를 붙인다)
    const via = ssh.jump && ssh.jump.enabled ? ` · 중계 ${ssh.jump.user}@${ssh.jump.host}:${ssh.jump.port}` : '';
    const m = openModal({
      title: 'SSH 서버가 묻습니다',
      subtitle: `${env.name} · ${ssh.user}@${ssh.host}:${ssh.port}${via}`,
      width: 460,
      className: 'ask-prompt-modal',
      body: h('div.ask-prompt',
        h('pre.ask-prompt-text', text || '(질문 글 없음)'),
        h('label.field', h('span.field-label', '답'), h('div.ssh-pw', input, eye)),
        h('div.muted', '답은 저장하지 않고 이번 접속에만 씁니다. 위 글은 서버가 보낸 그대로입니다.')),
      footer: [h('button.btn', { onclick: () => m.close() }, '취소'), h('button.btn.btn-primary', { onclick: submit }, '보내기')],
      onClose: () => resolve(result),
    });
  });
}

// 처음 접속하는 SSH 서버의 지문 확인 (신뢰하면 true). hop: 'jump' 이면 중계 서버(ssh 는 중계 서버 정보), via: 중계 서버를 거쳐 받은 지문이면 그 중계 서버
function askTrustHostKey(env, ssh, scan, { hop = 'target', via = null } = {}) {
  return new Promise((resolve) => {
    let result = false;
    const jump = hop === 'jump';
    const ok = h('button.btn.btn-primary', { onclick: () => { result = true; m.close(); } }, '지문이 같습니다 · 저장하고 접속');
    const m = openModal({
      title: jump ? '처음 접속하는 중계 서버' : '처음 접속하는 SSH 서버',
      subtitle: `${env.name} · ${jump ? '중계 ' : ''}${ssh.user}@${ssh.host}:${ssh.port}`,
      width: 600,
      body: h('div.hostkey-dlg',
        h('div', '이 PC에서 처음 접속하는 서버입니다. 아래 지문이 실제 서버의 지문과 같은지 확인한 뒤에만 접속하세요. 다르면 다른 서버가 중간에서 응답하고 있는 것일 수 있습니다.'),
        via ? h('div.muted', `이 지문은 중계 서버 ${via.user}@${via.host}:${via.port} 를 거쳐 받았습니다 (중계 서버에만 로그인하고, 이 서버에는 아직 로그인하지 않았습니다).`) : null,
        h('ul.hostkey-list', scan.fingerprints.map((f) => h('li', f))),
        h('div.muted', '서버 관리자에게 지문을 받거나, 서버에서 ', h('code', 'ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub'),
          ' (RSA 는 ssh_host_rsa_key.pub) 결과와 비교하세요. 확인하면 이후에는 묻지 않으며, 서버 키가 바뀌면 접속을 막습니다.')),
      footer: [h('button.btn', { onclick: () => m.close() }, '취소'), ok],
      onClose: () => resolve(result),
    });
  });
}

function renderCodePanel() {
  const open = app.state.workspace.rightPanel === 'code';
  dom.codePanel.style.width = (app.state.workspace.codeWidth || 420) + 'px';
  dom.cpResizer.classList.toggle('hidden', !open);
  dom.railRight.querySelector('[data-panel="code"]').classList.toggle('active', open);
  codePanel.render();
}

/* ---------------- 테마/레이아웃 ---------------- */
const mq = window.matchMedia('(prefers-color-scheme: dark)');
function resolvedTheme() {
  const t = app.settings.theme;
  if (t === 'light' || t === 'dark') return t;
  return mq.matches ? 'dark' : 'light';
}
function applyTheme() {
  const t = resolvedTheme();
  document.documentElement.dataset.theme = t;
  clear(dom.themeBtn);
  dom.themeBtn.appendChild(icon(t === 'dark' ? 'sun' : 'moon', 17));
}
mq.addEventListener('change', () => app.settings.theme === 'system' && applyTheme());
function toggleTheme() {
  app.settings.theme = resolvedTheme() === 'dark' ? 'light' : 'dark';
  app.store.changed('settings');
  applyTheme();
}
function toggleLayout() {
  app.settings.layout = app.settings.layout === 'vertical' ? 'horizontal' : 'vertical';
  app.store.changed('settings');
  applySplitAll();
}
function applySplitAll() {
  app.views.forEach((v) => v.applySplit && v.applySplit());
}

/* ---------------- cURL 복사 ---------------- */
// 클립보드로 나가는 명령에는 비밀 변수의 값 대신 {{이름}} 을 넣는다 (메신저·티켓에 붙여 넣어 새지 않게).
// 값까지 넣은 명령은 코드 창의 "비밀 값 넣기"를 켜고 복사한다.
function maskedNote(scope, text) {
  const names = [...scope.entries()].filter(([, e]) => e.secret).map(([k]) => k).filter((k) => text.includes(`{{${k}}}`));
  return names.length ? ` · 비밀 변수 ${names.map((n) => `{{${n}}}`).join(', ')} 는 값 대신 이름으로 넣었습니다` : '';
}
async function copyAsCurl(tab) {
  try {
    const p = await app.buildPrepared(tab, { engine: 'curl', mask: true });
    const text = app.curlCommandFor(tab, p);
    const ok = await copyText(text);
    toast(ok ? 'cURL 명령을 복사했습니다' + maskedNote(app.getScope(tab, { mask: true }), text) : '복사 실패', ok ? 'success' : 'error', 4000);
  } catch (e) {
    toast('복사 실패: ' + e.message, 'error');
  }
}
async function copyRequestAsCurl(request, itemId = null) {
  const inh = app.getInheritedAuth(itemId);
  const scope = app.getScope(itemId ? { type: 'request', itemId } : null, { mask: true });
  const p = prepareRequest(request, { scope, inheritedAuth: inh ? inh.auth : null, defaults: app.settings, forCurl: true });
  // 탭의 cURL 복사와 같게 cURL 탭 옵션(-k, --ntlm 같은 추가 인자 등)을 반영
  const curl = curlOptsOf(request);
  const text = generateCode('curl', p, { curl: { ...curl, extraArgs: parseExtraArgs(curl.extra).args } });
  const ok = await copyText(text);
  toast(ok ? 'cURL 명령을 복사했습니다' + maskedNote(scope, text) : '복사 실패', ok ? 'success' : 'error', 4000);
}
function copyItemAsCurl(itemId) {
  const hit = findInCollections(app.state.collections, itemId);
  if (hit) copyRequestAsCurl(hit.item.request, itemId);
}

/* ---------------- 외부에서 전달된 가져오기 (우클릭 메뉴) ---------------- */
async function handlePendingImport() {
  if (typeof chrome === 'undefined' || !chrome.storage) return;
  const { pendingImport } = await chrome.storage.local.get('pendingImport');
  if (!pendingImport) return;
  await chrome.storage.local.remove('pendingImport');
  if (Date.now() - (pendingImport.ts || 0) > 60000) return;
  const text = String(pendingImport.text || '').trim();
  if (pendingImport.kind === 'url') {
    app.newRequestTab({ url: text }, text.replace(/^https?:\/\//, '').slice(0, 50));
    toast('링크를 새 요청으로 열었습니다.', 'success');
    return;
  }
  if (app.looksLikeCurl(text)) {
    try {
      const { request, warnings, name } = parseCurl(text);
      app.newRequestTab(request, name);
      toast('선택한 cURL 명령을 가져왔습니다.', 'success');
      warnings.forEach((w) => toast(w, 'info', 5000));
      return;
    } catch (e) {
      /* 가져오기 창으로 */
    }
  }
  openImport(text);
}

/* ---------------- 단축키 ---------------- */
function bindKeys() {
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.modal-backdrop')) return;
    const k = e.key.toLowerCase();
    if (modKey(e) && k === 'enter') {
      e.preventDefault();
      const t = app.activeTab();
      if (t && t.type === 'request') app.send(t);
    } else if (modKey(e) && k === 's') {
      e.preventDefault();
      const t = app.activeTab();
      if (t && t.type === 'request') app.saveTab(t, { saveAs: e.shiftKey });
      else if (t) toast('자동 저장되었습니다.', 'success');
    } else if (modKey(e) && k === 'k') {
      e.preventDefault();
      openSearch();
    } else if (e.altKey && !e.ctrlKey && !e.metaKey && k === 'n') {
      e.preventDefault();
      app.newRequestTab();
    } else if (e.altKey && !e.ctrlKey && !e.metaKey && k === 'w') {
      e.preventDefault();
      const t = app.activeTab();
      if (t) app.closeTab(t.id);
    } else if (e.altKey && !e.ctrlKey && !e.metaKey && k === 'i') {
      e.preventDefault();
      openImport();
    } else if (e.altKey && !e.ctrlKey && !e.metaKey && (k === 'arrowleft' || k === 'arrowright')) {
      const tabs = app.tabs;
      if (!tabs.length) return;
      e.preventDefault();
      const i = tabs.findIndex((t) => t.id === app.state.workspace.activeTabId);
      const n = (i + (k === 'arrowright' ? 1 : -1) + tabs.length) % tabs.length;
      app.setActive(tabs[n].id);
    }
  });
  // 페이지 어디서든 cURL 붙여넣기 (입력창이 아닐 때)
  document.addEventListener('paste', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (document.querySelector('.modal-backdrop')) return;
    const text = (e.clipboardData || window.clipboardData).getData('text');
    if (app.looksLikeCurl(text)) {
      e.preventDefault();
      try {
        const { request, warnings, name } = parseCurl(text);
        app.newRequestTab(request, name);
        toast('cURL 명령을 새 탭으로 가져왔습니다.', 'success');
        warnings.forEach((w) => toast(w, 'info', 5000));
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  });
  window.addEventListener('beforeunload', (e) => {
    app.store.flush();
  });
}

/* ---------------- 연결 ---------------- */
function wireUi() {
  app.ui = {
    toast,
    renderTabs,
    updateTabLabel,
    renderMain,
    renderSidebar: () => sidebar.render(),
    renderSidebarSelection: () => sidebar.markActive(),
    renderEnvSelector,
    showSidebar: (panel) => {
      app.state.workspace.sidebar = panel;
      app.state.workspace.sidebarCollapsed = false;
      app.saveWorkspace();
      renderLeft();
    },
    refreshView: (tab) => {
      const v = app.views.get(tab.id);
      if (!v) return;
      if (tab.type === 'request') v.renderHeader();
      else if (app.activeTab() === tab) v.refresh();
      else v.stale = true;
    },
    refreshVars: () => {
      const activeId = app.state.workspace.activeTabId;
      app.views.forEach((v, id) => {
        if (!(v instanceof RequestView)) return;
        if (id === activeId) v.refreshVars();
        else v.varsStale = true;
      });
      codePanel.update();
      sidebar.render();
    },
    onDraftChanged: () => {
      codePanel.update();
      // 환경 비교 탭의 머리(메서드·주소)는 다음에 그 탭을 열 때 새로 그린다
      app.views.forEach((v) => {
        if (v instanceof CompareView) v.stale = true;
      });
    },
    newEnvironment: () => {
      const e = app.createEnvironment();
      app.state.workspace.sidebar = 'environments';
      renderLeft();
      app.openEnvironment(e.id);
    },
    askSaveChanges,
    saveAsDialog,
    openImport,
    openCookieManager,
    toggleCodePanel: (force) => {
      const ws = app.state.workspace;
      const open = force === undefined ? ws.rightPanel !== 'code' : force;
      ws.rightPanel = open ? 'code' : null;
      app.saveWorkspace();
      renderCodePanel();
    },
    copyAsCurl,
    copyItemAsCurl,
    openCurlHelper,
    // 도우미 상태 (세션 동안 캐시)
    helperStatus: ({ force = false } = {}) => {
      if (force || !helperCache) helperCache = app.pingHelper();
      return helperCache;
    },
    ensureCurlHelper: async () => {
      const st = await app.ui.helperStatus();
      if (!st.ok) openCurlHelper();
    },
    refreshEngines: () => {
      app.views.forEach((v) => {
        if (v instanceof RequestView) {
          v.renderSendBtn(app.controllers.has(v.tab.id));
          v.updateCounts();
          if (v.sub === 'curl') v.renderPane();
        }
      });
    },
    copyRequestAsCurl: (req, itemId = null) => copyRequestAsCurl(req, itemId && findInCollections(app.state.collections, itemId) ? itemId : null),
    askSshPassword,
    askSshPrompt,
    askTrustHostKey,
    askVaultPassword,
    vaultBanner,
    applyTheme,
    applySplitAll,
  };
  app.store.on('collections', () => {
    sidebar.render();
    app.views.forEach((v) => {
      if (v instanceof RequestView) v.renderHeader();
    });
  });
  app.store.on('environments', () => {
    if (app.state.workspace.sidebar === 'environments') sidebar.render();
    renderEnvSelector();
    app.ui.refreshEngines();
    // 환경 비교 탭의 환경 칩 (이름·SSH·지운 환경)
    for (const t of app.tabs) if (t.type === 'compare') app.ui.refreshView(t);
  });
  app.store.on('history', () => {
    if (app.state.workspace.sidebar === 'history') sidebar.render();
  });
  app.store.on('error', (msg) => toast(msg, 'error', 5000));
  bindKeys();
}

boot().catch((e) => {
  console.error(e);
  document.body.classList.remove('booting');
  document.getElementById('app').textContent = '초기화 오류: ' + e.message;
});
