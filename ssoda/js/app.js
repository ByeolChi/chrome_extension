// 앱 컨트롤러: 탭/컬렉션/환경/히스토리/전송
import { store } from './store.js';
import { uid, clone, download, kvRow } from './util.js';
import { countTests, responseContext, runCaptures, runAsserts } from './checks.js';
import {
  newRequest, newRequestItem, newCollection, newFolder, newEnvironment, findInCollections, reassignIds,
  isDescendant, requestSignature, normalizeRequest, normalizeSsh, sshKeyPathProblem, sshJumpProblem, jumpAsTarget,
} from './model.js';
import { buildScope, resolveString } from './variables.js';
import { vault, looksSecretName, stripLiteralSecrets } from './secrets.js';
import { prepareRequest } from './prepare.js';
import { sendRequest, getBrowserCookies, initHttpEngine } from './http.js';
import {
  runCurl, curlOptsOf, pingHelper, testSsh, forgetSshHost, scanSshHost, trustSshHost, parseExtraArgs, versionAtLeast, SSH_HOST_VERSION,
  SSH_LEGACY_HOST_VERSION, KNOWN_HOSTS_PATH_HOST_VERSION, SSH_FEATURES_HOST_VERSION, CurlRunError, configureHelper, sshKeyInfo, describeSshError,
} from './curl-runner.js';

// SSH 비밀번호는 저장하지 않고 이 탭의 메모리에만 둔다. 마지막으로 쓴 뒤 이 시간이 지나면 지운다.
export const SSH_SECRET_TTL_MS = 30 * 60 * 1000;
// SSH 연결 유지 시간 설정(분)의 처음 값과 가장 긴 값
export const SSH_KEEP_DEFAULT_MINUTES = 10;
export const SSH_KEEP_MAX_MINUTES = 120;
import { genCurl } from './codegen.js';
import { parseSetCookie, storeCookie, cookiesForUrl, purgeExpired } from './cookiejar.js';
import { detectImport, exportPostmanCollection, exportPostmanEnvironment } from './postman.js';
import { makeExample, EXAMPLES_MAX } from './resp-tools.js';
import { looksLikeCurl, parseCurl, suggestName } from './curl-parser.js';

export const app = {
  store,
  views: new Map(), // tabId → view
  responses: new Map(), // tabId → response
  prevResponses: new Map(), // tabId → 그 앞에 받은 응답 (응답의 비교 탭 기준. 메모리에만, 오류 응답은 넣지 않음)
  controllers: new Map(), // tabId → AbortController
  sshSecrets: new Map(), // envId → { password, server, lastUsed } (메모리에만 보관, 저장하지 않음)
  ui: {}, // 렌더러 훅 (main.js에서 주입)

  get state() {
    return store.state;
  },
  get settings() {
    return store.state.settings;
  },
  get tabs() {
    return store.state.workspace.tabs;
  },

  /* ---------------- 스코프/변수 ---------------- */
  activeEnv() {
    return store.state.environments.find((e) => e.id === store.state.activeEnvId) || null;
  },

  // 요청을 보낼 환경: 보통은 활성 환경. 환경 비교가 환경마다 만드는 탭은 tab.forEnv (null 이면 환경 없이)
  envOf(tab) {
    return tab && tab.forEnv !== undefined ? tab.forEnv : this.activeEnv();
  },

  // 활성 환경의 SSH 터널 설정 (사용 중일 때만)
  tunnelOf(env = this.activeEnv()) {
    return env && env.ssh && env.ssh.enabled ? normalizeSsh(env.ssh) : null;
  },

  // 변수·인증 상속의 기준이 되는 컬렉션 항목 id. 저장된 요청이면 그 항목, 히스토리·복제로 연 탭이면 원래 요청 항목
  // (contextId 는 상속에만 쓰고 저장 위치로는 쓰지 않는다)
  contextIdOf(tab) {
    if (!tab) return null;
    if (tab.itemId) return tab.itemId;
    if (tab.contextId && findInCollections(store.state.collections, tab.contextId)) return tab.contextId;
    return null;
  },

  collectionOfTab(tab) {
    const id = this.contextIdOf(tab);
    if (!id) return null;
    const hit = findInCollections(store.state.collections, id);
    return hit ? hit.collection : null;
  },

  // mask: 비밀 변수를 값 대신 {{이름}} 으로 둔다 (코드 창·cURL 복사처럼 화면이나 클립보드로 나가는 곳)
  getScope(tab = this.activeTab(), { mask = false } = {}) {
    const env = this.envOf(tab);
    const col = tab && tab.type === 'request' ? this.collectionOfTab(tab) : tab && tab.type === 'collection' ? this.findCollection(tab.refId) : null;
    return buildScope([
      // 러너의 데이터 파일 행 (Postman 처럼 환경보다 앞)
      ...(tab && tab.dataVars ? [{ name: 'data', vars: tab.dataVars }] : []),
      { name: 'environment', vars: env ? env.variables : [] },
      { name: 'collection', vars: col ? col.variables : [] },
      { name: 'globals', vars: store.state.globals.variables },
    ], {
      // 비밀 변수의 값은 보관함에 있다. 잠겨 있으면 undefined (그 이름은 scope.locked)
      secret: (v) => (vault.locked ? undefined : mask ? `{{${String(v.key).trim()}}}` : vault.get(v.id) ?? ''),
    });
  },

  /* ---------------- 비밀 변수 ---------------- */
  // 변수 행과 보관함을 맞추고(secrets.js 의 reconcile) 바뀐 곳을 저장한다
  reconcileSecrets() {
    const r = vault.reconcile(store.state);
    r.changed.forEach((k) => store.changed(k));
    if (r.waiting) this.ui.toast && this.ui.toast(`비밀 변수 보관함이 잠겨 있어 비밀 값 ${r.waiting}개를 아직 옮기지 못했습니다. 잠금을 풀면 옮깁니다.`, 'info', 5000);
    return r;
  },

  // 이 요청이 쓰는데 보관함이 잠겨 있어 값을 모르는 비밀 변수 이름
  lockedNamesFor(tab) {
    if (!vault.locked) return [];
    const scope = this.getScope(tab);
    if (!scope.locked.size) return [];
    const inh = this.getInheritedAuth(this.contextIdOf(tab));
    const p = prepareRequest(tab.draft, { scope, inheritedAuth: inh ? inh.auth : null, defaults: this.settings });
    return p.unresolved.filter((n) => scope.locked.has(n));
  },

  // 비밀 변수 보관함이 잠겨 있는데 이 요청이 비밀 변수를 쓰면 비밀번호를 묻는다. 계속해도 되면 true
  async ensureSecretsFor(tab) {
    const need = this.lockedNamesFor(tab);
    return need.length ? this.unlockSecrets(need) : true;
  },

  // 비밀번호를 물어 보관함을 연다 (취소하면 false). names: 이 요청이 쓰는 잠긴 변수 이름 (안내용)
  async unlockSecrets(names = []) {
    if (!vault.locked) return true;
    const ok = this.ui.askVaultPassword ? await this.ui.askVaultPassword(names) : false;
    if (ok) this.afterUnlock();
    return ok;
  },

  // 비밀로 표시한 변수 행 수 (환경·글로벌·컬렉션)
  secretCount() {
    const st = store.state;
    const lists = [st.globals.variables, ...st.environments.map((e) => e.variables), ...st.collections.map((c) => c.variables || [])];
    return lists.reduce((n, l) => n + (l || []).filter((v) => v && v.secret).length, 0);
  },

  // 변수 표(KVTable 의 secrets 옵션): 비밀 행의 값은 행이 아니라 보관함에서 읽고 쓴다
  secretRows() {
    return {
      locked: () => vault.locked,
      get: (row) => (vault.locked ? undefined : vault.get(row.id) ?? ''),
      set: (row, v) => {
        if (!vault.locked) vault.set(row.id, v);
      },
      toggle: (row, on) => {
        if (vault.locked) {
          this.ui.toast && this.ui.toast('비밀 변수 보관함이 잠겨 있습니다. 설정 → 비밀 변수에서 잠금을 푸세요.', 'error', 4000);
          return false;
        }
        if (on) {
          vault.set(row.id, row.value ?? '');
          row.value = '';
          row.secret = true;
        } else {
          row.value = vault.get(row.id) ?? '';
          vault.delete(row.id);
          delete row.secret;
        }
        return true;
      },
      remove: (row) => vault.delete(row.id),
    };
  },

  // 잠금을 푼 뒤: 잠겨 있는 동안 행에 남은 비밀 값을 보관함으로 옮기고 화면을 새로
  afterUnlock() {
    this.reconcileSecrets();
    this.ui.refreshVars && this.ui.refreshVars();
    for (const t of this.tabs) if (t.type !== 'request' && this.ui.refreshView) this.ui.refreshView(t);
  },

  // 상위 폴더/컬렉션에서 상속되는 인증 정보
  getInheritedAuth(itemId) {
    if (!itemId) return null;
    const chain = this.ancestors(itemId);
    for (let i = chain.length - 1; i >= 0; i--) {
      const a = chain[i].auth;
      if (a && a.type && a.type !== 'inherit') return a.type === 'none' ? null : { auth: a, from: chain[i] };
    }
    return null;
  },

  // [collection, folder1, folder2 ...] (항목 자신 제외)
  ancestors(itemId) {
    for (const col of store.state.collections) {
      const path = [];
      const walk = (items) => {
        for (const it of items || []) {
          if (it.id === itemId) return true;
          if (it.type === 'folder') {
            path.push(it);
            if (walk(it.items)) return true;
            path.pop();
          }
        }
        return false;
      };
      if (col.id === itemId) return [];
      if (walk(col.items)) return [col, ...path];
    }
    return [];
  },

  findCollection(id) {
    return store.state.collections.find((c) => c.id === id) || null;
  },

  /* ---------------- 탭 ---------------- */
  activeTab() {
    const ws = store.state.workspace;
    return ws.tabs.find((t) => t.id === ws.activeTabId) || null;
  },

  saveWorkspace() {
    store.save('workspace');
  },

  setActive(tabId) {
    store.state.workspace.activeTabId = tabId;
    this.saveWorkspace();
    this.ui.renderTabs && this.ui.renderTabs();
    this.ui.renderMain && this.ui.renderMain();
    this.ui.renderSidebarSelection && this.ui.renderSidebarSelection();
  },

  addTab(tab, { activate = true, afterActive = true } = {}) {
    const ws = store.state.workspace;
    const idx = ws.tabs.findIndex((t) => t.id === ws.activeTabId);
    if (afterActive && idx >= 0) ws.tabs.splice(idx + 1, 0, tab);
    else ws.tabs.push(tab);
    if (activate) this.setActive(tab.id);
    else {
      this.saveWorkspace();
      this.ui.renderTabs && this.ui.renderTabs();
    }
    return tab;
  },

  newRequestTab(partial = {}, name = 'Untitled Request', { contextId = null } = {}) {
    const draft = normalizeRequest(newRequest(partial));
    const tab = { id: uid('tab'), type: 'request', itemId: null, name, draft, dirty: false };
    if (contextId) tab.contextId = contextId;
    tab.savedSig = requestSignature(tab.name, tab.draft);
    return this.addTab(tab);
  },

  openItem(itemId, { newTab = false } = {}) {
    const hit = findInCollections(store.state.collections, itemId);
    if (!hit) return;
    const it = hit.item;
    if (it.type === 'request') {
      const existing = this.tabs.find((t) => t.type === 'request' && t.itemId === itemId);
      if (existing && !newTab) return this.setActive(existing.id);
      const tab = { id: uid('tab'), type: 'request', itemId, name: it.name, draft: clone(it.request), dirty: false };
      tab.savedSig = requestSignature(it.name, it.request);
      return this.addTab(tab);
    }
    // 컬렉션/폴더 설정 탭
    const existing = this.tabs.find((t) => t.type === 'collection' && t.refId === itemId);
    if (existing) return this.setActive(existing.id);
    return this.addTab({ id: uid('tab'), type: 'collection', refId: itemId, name: it.name, sub: 'overview' });
  },

  // 컬렉션·폴더의 러너 탭 (ui/runner-view.js)
  openRunner(refId) {
    const hit = findInCollections(store.state.collections, refId);
    if (!hit || hit.item.type === 'request') return;
    const existing = this.tabs.find((t) => t.type === 'runner' && t.refId === refId);
    if (existing) return this.setActive(existing.id);
    return this.addTab({ id: uid('tab'), type: 'runner', refId, name: `러너 · ${hit.item.name}` });
  },

  // 요청 탭(또는 저장된 요청)의 환경 비교 탭 (ui/compare-view.js). 요청 탭이 열려 있으면 그 탭의 지금 내용으로 보낸다
  openCompare({ tab = null, itemId = null } = {}) {
    if (tab && tab.type !== 'request') return;
    // 사이드바에서 열어도 그 요청의 탭이 열려 있으면 그 탭의 지금 내용으로
    if (!tab && itemId) tab = this.tabs.find((t) => t.type === 'request' && t.itemId === itemId) || null;
    const refId = (tab && tab.itemId) || itemId || null;
    if (!tab && !refId) return;
    const existing = this.tabs.find((t) => t.type === 'compare' && (refId ? t.refId === refId : t.srcTabId === tab.id));
    if (existing) {
      if (tab) existing.srcTabId = tab.id;
      this.saveWorkspace();
      return this.setActive(existing.id);
    }
    const hit = refId ? findInCollections(store.state.collections, refId) : null;
    const name = tab ? tab.name : hit ? hit.item.name : '요청';
    // 처음에는 활성 환경을 기준으로, 다른 환경을 둘까지 함께 고른다 (운영 환경에 실수로 보내지 않게 열기만 하고 보내지는 않는다)
    const envs = store.state.environments;
    const active = this.activeEnv() || envs[0] || null;
    const picked = active ? [active.id, ...envs.filter((e) => e !== active).slice(0, 2).map((e) => e.id)] : [];
    return this.addTab({
      id: uid('tab'), type: 'compare', refId, srcTabId: tab ? tab.id : null, name: `비교 · ${name}`,
      compare: { envIds: picked, baseId: active ? active.id : null, ignoreBody: '', ignoreHeaders: '' },
    });
  },

  // 비교 탭이 보낼 요청: 요청 탭이 열려 있으면 그 탭의 지금 내용(저장하지 않은 것 포함), 아니면 저장된 요청
  compareSource(ctab) {
    const src = (ctab.srcTabId && this.tabs.find((t) => t.id === ctab.srcTabId && t.type === 'request'))
      || (ctab.refId && this.tabs.find((t) => t.type === 'request' && t.itemId === ctab.refId)) || null;
    if (src) return { draft: src.draft, itemId: src.itemId || null, contextId: src.contextId || null, name: src.name, live: true, tab: src };
    const hit = ctab.refId ? findInCollections(store.state.collections, ctab.refId) : null;
    if (hit && hit.item.type === 'request') return { draft: normalizeRequest(hit.item.request), itemId: hit.item.id, contextId: null, name: hit.item.name, live: false, tab: null };
    return null;
  },

  openEnvironment(envId) {
    const existing = this.tabs.find((t) => t.type === 'environment' && t.refId === envId);
    if (existing) return this.setActive(existing.id);
    const env = envId === 'globals' ? { name: 'Globals' } : store.state.environments.find((e) => e.id === envId);
    if (!env) return;
    return this.addTab({ id: uid('tab'), type: 'environment', refId: envId, name: env.name });
  },

  openHistory(entry) {
    const tab = this.newRequestTab(clone(entry.request), entry.name || suggestName(entry.request.method, entry.request.url), {
      contextId: entry.itemId || entry.contextId || null,
    });
    // 직접 쓴 토큰·비밀번호는 히스토리에 남기지 않았다 (addHistory)
    if (entry.redacted && entry.redacted.length && this.ui.toast) {
      this.ui.toast(`히스토리에는 ${entry.redacted.join(', ')}을(를) 남기지 않았습니다. 다시 넣거나, 비밀 변수({{이름}})로 바꿔 두면 다음부터 그대로 보낼 수 있습니다.`, 'info', 6000);
    }
    return tab;
  },

  async closeTab(tabId, { force = false } = {}) {
    const ws = store.state.workspace;
    const idx = ws.tabs.findIndex((t) => t.id === tabId);
    if (idx < 0) return true;
    const tab = ws.tabs[idx];
    if (tab.type === 'request') tab.dirty = requestSignature(tab.name, tab.draft) !== tab.savedSig;
    if (!force && tab.type === 'request' && tab.dirty) {
      const choice = await this.ui.askSaveChanges(tab);
      if (choice === 'cancel') return false;
      if (choice === 'save') {
        const ok = await this.saveTab(tab);
        if (!ok) return false;
      }
    }
    const i2 = ws.tabs.findIndex((t) => t.id === tabId);
    if (i2 < 0) return true;
    ws.tabs.splice(i2, 1);
    this.controllers.get(tabId)?.abort();
    const view = this.views.get(tabId);
    if (view && view.destroy) view.destroy();
    this.views.delete(tabId);
    this.responses.delete(tabId);
    this.prevResponses.delete(tabId);
    if (ws.activeTabId === tabId) {
      const next = ws.tabs[i2] || ws.tabs[i2 - 1] || null;
      ws.activeTabId = next ? next.id : null;
    }
    this.saveWorkspace();
    this.ui.renderTabs && this.ui.renderTabs();
    this.ui.renderMain && this.ui.renderMain();
    this.ui.renderSidebarSelection && this.ui.renderSidebarSelection();
    return true;
  },

  async closeTabs(ids) {
    for (const id of ids) {
      const ok = await this.closeTab(id);
      if (!ok) break;
    }
  },

  duplicateTab(tab) {
    if (tab.type !== 'request') return;
    return this.newRequestTab(clone(tab.draft), tab.name + ' 복사본', { contextId: this.contextIdOf(tab) });
  },

  // 에디터 변경 시 호출
  markChanged(tab) {
    const sig = requestSignature(tab.name, tab.draft);
    const dirty = sig !== tab.savedSig;
    const was = tab.dirty;
    tab.dirty = dirty;
    this.saveWorkspace();
    if (was !== dirty) this.ui.renderTabs && this.ui.renderTabs();
    else this.ui.updateTabLabel && this.ui.updateTabLabel(tab);
  },

  /* ---------------- 저장 ---------------- */
  async saveTab(tab, { saveAs = false } = {}) {
    if (!tab || tab.type !== 'request') return false;
    const hit = tab.itemId ? findInCollections(store.state.collections, tab.itemId) : null;
    if (hit && !saveAs) {
      hit.item.name = tab.name;
      hit.item.request = clone(tab.draft);
      tab.savedSig = requestSignature(tab.name, tab.draft);
      tab.dirty = false;
      store.changed('collections');
      this.saveWorkspace();
      this.ui.renderTabs && this.ui.renderTabs();
      this.ui.renderSidebar && this.ui.renderSidebar();
      this.ui.refreshView && this.ui.refreshView(tab);
      this.ui.toast('저장되었습니다.', 'success');
      return true;
    }
    const res = await this.ui.saveAsDialog(tab);
    if (!res) return false;
    const item = newRequestItem(res.name, clone(tab.draft));
    const parent = findInCollections(store.state.collections, res.parentId);
    if (!parent) return false;
    parent.item.items.push(item);
    tab.itemId = item.id;
    tab.name = res.name;
    tab.savedSig = requestSignature(tab.name, tab.draft);
    tab.dirty = false;
    store.state.workspace.expanded[parent.collection.id] = true;
    store.state.workspace.expanded[res.parentId] = true;
    store.changed('collections');
    this.saveWorkspace();
    this.ui.renderTabs && this.ui.renderTabs();
    this.ui.renderSidebar && this.ui.renderSidebar();
    this.ui.refreshView && this.ui.refreshView(tab);
    this.ui.toast(`"${parent.item.name}"에 저장되었습니다.`, 'success');
    return true;
  },

  /* ---------------- 전송 ---------------- */
  engineOf(tab) {
    // SSH 터널은 PC의 curl 로만 사용할 수 있음
    if (this.tunnelOf(this.envOf(tab))) return 'curl';
    const e = tab && tab.draft && tab.draft.settings.engine;
    return e === 'curl' || e === 'browser' ? e : this.settings.defaultEngine === 'curl' ? 'curl' : 'browser';
  },

  // 표시용 cURL 명령 (cURL 탭 / Terminal)
  // exact: 실제로 실행한 명령(Terminal). 설정의 기본 타임아웃(--max-time)까지 적는다. 복사·cURL 탭에서는 요청에 넣은 값만 적는다
  curlCommandFor(tab, prepared, { shell, multiline, exact } = {}) {
    const curl = curlOptsOf(tab.draft);
    return genCurl(prepared, {
      shell: shell || this.settings.curlShell || 'bash',
      multiline: multiline ?? this.settings.curlMultiline !== false,
      exact: !!exact,
      short: true,
      curl: { ...curl, extraArgs: parseExtraArgs(curl.extra, { ssh: !!this.tunnelOf(this.envOf(tab)) }).args },
    });
  },

  // mask: 비밀 변수를 {{이름}} 으로 둔 요청 (코드 창·cURL 복사)
  async buildPrepared(tab, { engine, mask = false } = {}) {
    const forCurl = (engine || this.engineOf(tab)) === 'curl';
    const scope = this.getScope(tab, { mask });
    const inh = this.getInheritedAuth(this.contextIdOf(tab));
    const base = prepareRequest(tab.draft, { scope, inheritedAuth: inh ? inh.auth : null, defaults: this.settings });
    let jarCookies = [];
    let browserCookies = [];
    let url = base.url;
    try {
      url = new URL(base.url).href;
    } catch (e) {
      /* invalid url */
    }
    if (tab.draft.settings.useCookieJar !== false) jarCookies = cookiesForUrl(store.state.cookieJar, url);
    if (tab.draft.settings.useBrowserCookies) browserCookies = await getBrowserCookies(url);
    return prepareRequest(tab.draft, {
      scope,
      inheritedAuth: inh ? inh.auth : null,
      jarCookies,
      browserCookies,
      allowBodyForGet: forCurl,
      forCurl,
      defaults: { followRedirects: this.settings.followRedirects, timeout: this.settings.timeout },
    });
  },

  async send(tab = this.activeTab(), { engine } = {}) {
    if (!tab || tab.type !== 'request') return;
    engine = engine || this.engineOf(tab);
    if (this.controllers.has(tab.id)) return this.cancel(tab);
    if (!String(tab.draft.url).trim()) {
      this.ui.toast('URL을 입력하세요.', 'error');
      return;
    }
    const env = this.activeEnv();
    let ssh = null;
    if (this.tunnelOf(env)) {
      if (engine === 'browser') this.ui.toast(`"${env.name}" 환경은 SSH 터널을 사용하므로 cURL로 실행합니다.`, 'info', 3500);
      engine = 'curl';
      ssh = await this.sshConfigFor(env);
      if (!ssh) return;
      if (this.controllers.has(tab.id)) return;
    }
    // 비밀 변수가 잠겨 있으면 비밀번호를 묻는다
    if (!(await this.ensureSecretsFor(tab))) return;
    if (this.controllers.has(tab.id)) return;
    // 히스토리에는 보낸 시점의 요청을 남긴다 (응답을 기다리는 동안 편집한 내용이 섞이지 않게)
    const sentDraft = clone(tab.draft);
    const view = this.views.get(tab.id);
    const ctrl = new AbortController();
    this.controllers.set(tab.id, ctrl);
    view && view.setLoading(true, engine);
    let result;
    try {
      result = await this.execute(tab, {
        engine,
        ssh,
        env,
        signal: ctrl.signal,
        onUnresolved: (names) => this.ui.toast(`정의되지 않은 변수: ${names.map((v) => `{{${v}}}`).join(', ')}`, 'error', 4000),
        onWait: (host) => this.views.get(tab.id)?.setWaiting?.(host),
        // SSE 응답은 받는 대로 보여 준다 (멈춤 = 취소 버튼, 그때까지 받은 것이 결과로 남음)
        onStream: (s) => this.views.get(tab.id)?.showStream?.(s),
      });
    } finally {
      this.controllers.delete(tab.id);
    }
    // Tests 탭: 응답값을 변수로 꺼내고 확인한다 (보낸 시점의 요청 기준)
    if (countTests(sentDraft.tests)) result.checks = this.runChecks(tab, sentDraft.tests, result);
    // 응답의 비교 탭은 이 탭에서 그 앞에 받은 응답과 견준다 (오류 응답은 기준이 되지 않음)
    const old = this.responses.get(tab.id);
    if (old && old.ok) this.prevResponses.set(tab.id, old);
    result.receivedAt = Date.now();
    result.sentFrom = { method: sentDraft.method, url: sentDraft.url }; // 예제에 남길 요청 (변수 그대로)
    this.responses.set(tab.id, result);
    this.addHistory(tab, result, sentDraft);
    const v = this.views.get(tab.id);
    if (v) {
      v.setLoading(false);
      v.showResponse(result);
    }
    return result;
  },

  /**
   * 요청 하나를 보내고 결과를 돌려준다. 화면은 건드리지 않고, 실패도 예외 대신 결과(ok:false)로 돌려준다.
   * send(요청 탭)와 러너가 같이 쓴다. tab 은 화면의 탭이 아니어도 된다:
   *   { draft, itemId | contextId (변수·인증 상속 기준), dataVars (러너 데이터 행, 변수 중 가장 앞), forEnv (환경 비교) }
   * ssh: sshConfigFor() 로 미리 받은 SSH 터널 설정 (env 가 터널을 쓰면 engine 은 'curl')
   */
  async execute(tab, { engine, ssh = null, env = this.envOf(tab), signal, onWait, onStream, onUnresolved } = {}) {
    engine = engine || this.engineOf(tab);
    let prepared;
    let result;
    let command = '';
    try {
      prepared = await this.buildPrepared(tab, { engine });
      if (prepared.unresolved.length && onUnresolved) onUnresolved(prepared.unresolved);
      if (engine === 'curl') {
        command = this.curlCommandFor(tab, prepared, { shell: 'bash', multiline: true, exact: true });
        // 비밀번호를 기억하지 않는 환경(ssh.keepMs 0)은 요청이 끝나면 연결을 닫는다
        const keepMs = ssh && ssh.keepMs != null ? ssh.keepMs : this.sshKeepMs();
        const onPrompt = this.promptHandlerFor(env, ssh);
        const run = () => runCurl(prepared, curlOptsOf(tab.draft), { signal, curlPath: this.settings.curlPath || '', command, ssh, keepMs, onPrompt });
        if (ssh) {
          await this.ensureSshHelper(ssh);
          result = await this.withHostKeyTrust(env, ssh, run);
        } else result = await run();
      } else {
        result = await sendRequest(prepared, { signal, removeOrigin: this.settings.removeOrigin, onWait, onStream });
      }
      this.captureCookies(result);
    } catch (err) {
      result = {
        ok: false,
        engine,
        error: { message: err.message || String(err), code: err.code || 'ERROR', hint: err.hint || '' },
        timing: { total: err.elapsed },
        hops: err.capture ? err.capture.hops : [],
        terminal: err.terminal || (engine === 'curl' ? {
          command, stderr: '', exitCode: null,
          ssh: ssh ? { label: ssh.label, host: ssh.host, port: ssh.port, user: ssh.user, ...(ssh.jump ? { via: `${ssh.jump.user}@${ssh.jump.host}:${ssh.jump.port}` } : {}), failed: true, log: '' } : undefined,
        } : null),
        warnings: err.warnings || (prepared ? prepared.warnings : []),
        sentUrl: prepared ? prepared.url : tab.draft.url,
        method: prepared ? prepared.method : tab.draft.method,
        ts: Date.now(),
      };
      // 비밀번호·키 암호가 틀렸다면 다음 전송 때 다시 묻는다 (중계 서버 것이 틀렸으면 중계 서버 것만)
      if (['SSH_AUTH', 'SSH_KEY_PASSPHRASE'].includes(err.code) && env) this.forgetSshSecret(env.id, err.hop);
    }
    return result;
  },

  /**
   * 환경 비교: 같은 요청을 고른 환경마다 한 번씩, 한꺼번에 보낸다 (ui/compare-view.js).
   * 히스토리에는 남기지 않는다. Tests 탭의 확인은 하지만 꺼낸 값은 변수에 저장하지 않는다 (환경마다 같은 변수를 덮어쓰지 않게).
   * src: compareSource() 의 결과, envs: 보낼 환경 (맨 앞이 기준)
   * onStart({ engine, forced }): 비밀번호를 다 받고 보내기 직전 (forced: SSH 환경 때문에 요청의 실행 방식 대신 cURL 로 보냄)
   * onResult(i, out): 환경마다 응답을 받는 대로
   * 반환 [{ env, engine, ssh, unresolved, result }] (envs 순서) — 비밀번호 창을 취소하면 null
   */
  async compareAcross(src, envs, { signal, onStart, onResult } = {}) {
    const draft = clone(src.draft); // 기다리는 동안 요청 탭에서 고쳐도 환경마다 같은 요청이 나가게
    const tabs = envs.map((env) => ({ type: 'request', itemId: src.itemId || null, contextId: src.contextId || null, draft, forEnv: env }));
    // 잠긴 비밀 변수: 처음에 한 번만 묻는다
    const need = [...new Set(tabs.flatMap((t) => this.lockedNamesFor(t)))];
    if (need.length && !(await this.unlockSecrets(need))) return null;
    // SSH 터널을 쓰는 환경: 비밀번호를 미리 하나씩 묻는다 (창이 겹치지 않게)
    const sshOf = new Map();
    for (const env of envs) {
      if (!this.tunnelOf(env)) continue;
      const ssh = await this.sshConfigFor(env);
      if (!ssh) return null;
      sshOf.set(env.id, ssh);
    }
    if (signal && signal.aborted) return null;
    // 터널을 쓰는 환경이 하나라도 있으면 모두 cURL 로 보낸다 (같은 방식으로 받아야 머리글까지 견줄 수 있다)
    const own = this.engineOf({ draft, forEnv: null });
    const engine = sshOf.size ? 'curl' : own;
    onStart && onStart({ engine, forced: engine !== own });
    return Promise.all(tabs.map(async (t, i) => {
      const env = envs[i];
      let unresolved = [];
      const ssh = sshOf.get(env.id) || null;
      const result = await this.execute(t, { engine, ssh, env, signal, onUnresolved: (names) => (unresolved = names) });
      if (countTests(draft.tests)) result.checks = this.runChecks(t, draft.tests, result, { save: false });
      const out = { env, engine, ssh: !!ssh, unresolved, result };
      onResult && onResult(i, out);
      return out;
    }));
  },

  /* ---------------- SSH ---------------- */
  // 기억한 비밀이 어느 접속 정보의 것인지 (서버·사용자·로그인 방식·키 파일, 중계 서버가 바뀌면 쓰지 않음)
  sshSecretKey(s) {
    const j = s.jump && s.jump.enabled ? s.jump : null;
    const via = j ? `|J:${j.user}@${j.host}:${j.port}|${j.auth}|${j.auth === 'key' ? j.keyPath : ''}` : '';
    return `${s.user}@${s.host}:${s.port}|${s.auth}|${s.auth === 'key' ? s.keyPath : ''}${via}`;
  },

  // 메모리에 있는 비밀번호·키 암호 { password?, passphrase?, jumpPassword?, jumpPassphrase? } (서버 정보가 바뀌었거나 오래 쓰지 않았으면 버림)
  sshSecret(env) {
    const hit = this.sshSecrets.get(env.id);
    if (!hit) return null;
    const s = normalizeSsh(env.ssh);
    if (hit.server !== this.sshSecretKey(s) || Date.now() - hit.lastUsed > SSH_SECRET_TTL_MS) {
      this.sshSecrets.delete(env.id);
      return null;
    }
    return hit;
  },

  // password: 문자열(비밀번호) 또는 { password } · { passphrase } — 같은 접속 정보로 기억한 다른 값은 그대로 둔다
  rememberSshSecret(env, value) {
    const s = normalizeSsh(env.ssh);
    const add = typeof value === 'string' ? { password: value } : value || {};
    const prev = this.sshSecret(env) || {};
    this.sshSecrets.set(env.id, { ...prev, ...add, server: this.sshSecretKey(s), lastUsed: Date.now() });
  },

  // hop: 'jump' 이면 중계 서버 것만, 'target' 이면 대상 서버 것만, 없으면 모두
  forgetSshSecret(envId, hop) {
    const hit = hop ? this.sshSecrets.get(envId) : null;
    if (!hit) {
      this.sshSecrets.delete(envId);
      return;
    }
    if (hop === 'jump') {
      delete hit.jumpPassword;
      delete hit.jumpPassphrase;
    } else {
      delete hit.password;
      delete hit.passphrase;
    }
  },

  purgeSshSecrets() {
    for (const env of store.state.environments) this.sshSecret(env);
    for (const id of [...this.sshSecrets.keys()]) if (!store.state.environments.some((e) => e.id === id)) this.sshSecrets.delete(id);
  },

  // SSH 접속 정보 (비밀번호·키 암호가 없으면 물어봄). 취소하거나 고쳐야 할 것이 있으면 null (안내는 알림으로)
  // 중계 서버(점프 호스트)를 거치면 jump 에 중계 서버의 접속 정보와 비밀을 넣는다 (접속 순서대로 중계 서버 것부터 묻는다)
  async sshConfigFor(env) {
    const s = normalizeSsh(env.ssh);
    if (!s.host || !s.user) {
      this.ui.toast(`"${env.name}" 환경의 SSH 서버 주소와 사용자를 입력하세요.`, 'error', 4000);
      this.openEnvironment(env.id);
      return null;
    }
    const problem = sshJumpProblem(s) || (s.auth === 'key' ? sshKeyPathProblem(s.keyPath) : '');
    if (problem) {
      this.ui.toast(`"${env.name}" 환경의 ${s.auth === 'key' && !/^중계/.test(problem) ? '키 파일: ' : 'SSH 설정: '}${problem}`, 'error', 4500);
      this.openEnvironment(env.id);
      return null;
    }
    const base = { host: s.host, port: s.port, user: s.user, legacy: s.legacy, auth: s.auth, keyPath: s.keyPath, kbdInteractive: s.kbdInteractive, label: env.name };
    let jump = null;
    if (s.jump.enabled) {
      const js = jumpAsTarget(s);
      const sec = await this.sshSecretFor(env, js, 'jump');
      if (!sec) return null;
      jump = { enabled: true, host: js.host, port: js.port, user: js.user, legacy: js.legacy, auth: js.auth, keyPath: js.keyPath, ...sec };
    }
    const sec = await this.sshSecretFor(env, s, 'target');
    if (!sec) return null;
    const out = { ...base, ...sec };
    if (jump) out.jump = jump;
    // 비밀번호 기억하지 않기: 그 요청이 끝나면 연결을 닫는다 (비밀번호 뒤에 OTP 를 붙여 넣는 서버. 다음 요청은 새로 묻고 새로 접속)
    if (!s.rememberPassword && (s.auth !== 'key' || (jump && jump.auth !== 'key'))) out.keepMs = 0;
    return out;
  },

  // 한 서버(hop: 'target' 대상 서버 · 'jump' 중계 서버)의 비밀 → { password, keyPassphrase }. 취소하거나 키 파일에 문제가 있으면 null
  // 키 파일이면 암호가 걸린 키인지 도우미에 묻고 걸렸을 때만 키 암호를, 아니면 비밀번호를 묻는다 (기억한 값이 있으면 그대로)
  async sshSecretFor(env, s, hop) {
    const f = hop === 'jump' ? { pw: 'jumpPassword', pass: 'jumpPassphrase' } : { pw: 'password', pass: 'passphrase' };
    if (s.auth === 'key') {
      let hit = this.sshSecret(env);
      if (!hit || hit[f.pass] == null) {
        const info = await this.sshKeyInfoFor(env, hop);
        if (!info.ok) {
          this.ui.toast(`${hop === 'jump' ? '중계 서버 키 파일: ' : ''}${info.message}${info.hint ? ' ' + info.hint : ''}`, 'error', 6000);
          if (['NO_HOST', 'HOST_FORBIDDEN', 'HOST_EXITED', 'HOST_ERROR', 'NO_NATIVE', 'HOST_OUTDATED', 'TIMEOUT'].includes(info.code)) this.ui.openCurlHelper();
          else this.openEnvironment(env.id);
          return null;
        }
        let passphrase = '';
        if (info.encrypted) {
          passphrase = await this.ui.askSshPassword(env, s, { kind: 'passphrase', hop });
          if (passphrase == null) return null;
        }
        this.rememberSshSecret(env, { [f.pass]: passphrase });
        hit = this.sshSecrets.get(env.id);
      }
      hit.lastUsed = Date.now();
      return { password: '', keyPassphrase: hit[f.pass] };
    }
    // 비밀번호 기억하지 않기: 요청마다 묻는다
    if (!s.rememberPassword) {
      const password = await this.ui.askSshPassword(env, s, { hop });
      if (password == null) return null;
      return { password, keyPassphrase: '' };
    }
    let hit = this.sshSecret(env);
    if (!hit || hit[f.pw] == null) {
      const password = await this.ui.askSshPassword(env, s, { hop });
      if (password == null) return null;
      this.rememberSshSecret(env, { [f.pw]: password });
      hit = this.sshSecrets.get(env.id);
    }
    hit.lastUsed = Date.now();
    return { password: hit[f.pw], keyPassphrase: '' };
  },

  // 키 파일 확인 (환경 화면의 [키 확인], 보내기 전 암호 여부): 도우미가 키 파일 로그인을 지원하는지부터. hop 'jump' 는 중계 서버의 키 파일
  async sshKeyInfoFor(env, hop = 'target') {
    const s = normalizeSsh(env.ssh);
    const keyPath = hop === 'jump' ? s.jump.keyPath : s.keyPath;
    const problem = sshKeyPathProblem(keyPath);
    if (problem) return { ok: false, code: 'SSH_KEY_FILE', message: problem, hint: '' };
    try {
      await this.ensureSshHelper({ auth: 'key' });
    } catch (e) {
      return { ok: false, code: e.code || 'HOST_ERROR', message: e.message, hint: e.hint || '' };
    }
    return sshKeyInfo(keyPath);
  },

  // 처음 접속하는 서버면 지문을 보여 주고, 사용자가 확인하면 저장한 뒤 다시 시도.
  // 중계 서버를 거치면 중계 서버 → 대상 서버 순서로 서버마다 한 번씩 (확인한 서버가 또 모르는 서버로 나오면 멈춤)
  async withHostKeyTrust(env, ssh, fn) {
    const confirmed = new Set();
    for (;;) {
      try {
        return await fn();
      } catch (e) {
        if (e.code !== 'SSH_HOSTKEY_UNKNOWN') throw e;
        const hop = e.hop === 'jump' ? 'jump' : 'target';
        if (confirmed.has(hop)) {
          Object.assign(e, await this.staleHostKeyInfo());
          throw e;
        }
        if (!(await this.confirmHostKey(env, ssh, hop))) {
          e.message = hop === 'jump' ? '중계 서버 지문을 확인하지 않아 접속하지 않았습니다.' : '서버 지문을 확인하지 않아 접속하지 않았습니다.';
          throw e;
        }
        confirmed.add(hop);
      }
    }
  },

  // 서버 키를 방금 저장했는데도 "처음 접속하는 서버" 가 나오는 경우: 구버전 도우미는 서버 키 파일 경로에 공백이 있으면
  // (macOS 기본 설치 경로, 이름에 공백이 있는 Windows 사용자 폴더) 저장한 키를 읽지 못한다.
  async staleHostKeyInfo() {
    const st = await this.ui.helperStatus();
    if (!st || !st.ok || versionAtLeast(st.hostVersion, KNOWN_HOSTS_PATH_HOST_VERSION)) return {};
    return {
      code: 'HOST_OUTDATED',
      message: `설치된 cURL 실행 도우미(v${st.hostVersion || '?'})가 저장한 서버 키를 읽지 못했습니다.`,
      hint: `도우미 v${KNOWN_HOSTS_PATH_HOST_VERSION} 미만은 설치 경로에 공백이 있으면(macOS 는 항상) 서버 키 파일을 찾지 못합니다. 아래 [도우미 설치 / 확인] 버튼으로 설치 파일을 다시 받아 실행해 주세요.`,
    };
  },

  // 여러 환경에 한꺼번에 보낼 때(환경 비교) 지문 확인 창과 서버 질문 창이 겹치지 않게 하나씩 띄운다
  async uiTurn(fn) {
    const prev = this.uiTurnP || Promise.resolve();
    let done;
    const turn = new Promise((r) => (done = r));
    this.uiTurnP = prev.then(() => turn);
    await prev;
    try {
      return await fn();
    } finally {
      done();
    }
  },

  // hop: 'target' 대상 서버 · 'jump' 중계 서버. 중계 서버는 이 PC 에서 바로 지문을 가져오고, 중계 서버 뒤의 서버는
  // 도우미가 중계 서버에 로그인해 받아 온다 (그 사이 중계 서버의 서버 질문은 이 차례 안에서 바로 묻는다 — uiTurn 을 다시 기다리면 멈춤)
  confirmHostKey(env, ssh, hop = 'target') {
    return this.uiTurn(async () => {
      const jumpHop = hop === 'jump' && ssh.jump;
      const target = jumpHop ? { host: ssh.jump.host, port: ssh.jump.port, user: ssh.jump.user, legacy: ssh.jump.legacy, label: ssh.label } : ssh;
      const via = !jumpHop && ssh.jump ? ssh.jump : null;
      const onPrompt = via && ssh.kbdInteractive ? ({ text }) => this.ui.askSshPrompt(env, ssh, text) : null;
      const scan = await scanSshHost(target, { onPrompt });
      if (!scan.keys) {
        if (via) {
          // 중계 서버에 로그인하지 못했거나 중계 서버가 연결을 넘겨 주지 못함: 그 까닭을 그대로
          const info = describeSshError(scan.error, { auth: ssh.auth, kbdInteractive: !!ssh.kbdInteractive, jump: via });
          throw new CurlRunError(info.code === 'SSH_ERROR' ? '중계 서버를 거쳐 서버의 호스트 키를 가져오지 못했습니다.' : info.message, {
            code: info.code === 'SSH_ERROR' ? 'SSH_ERROR' : info.code,
            hint: info.code === 'SSH_ERROR' ? scan.error || '' : info.hint,
            ...(info.hop ? { hop: info.hop } : {}),
          });
        }
        throw new CurlRunError(jumpHop ? '중계 서버의 호스트 키를 가져오지 못했습니다.' : '서버의 호스트 키를 가져오지 못했습니다.', {
          code: 'SSH_ERROR',
          hint: scan.error || (jumpHop ? '중계 서버 주소와 포트를 확인하세요.' : 'SSH 서버 주소와 포트를 확인하세요.'),
          ...(jumpHop ? { hop: 'jump' } : {}),
        });
      }
      if (!(await this.ui.askTrustHostKey(env, target, scan, { hop: jumpHop ? 'jump' : 'target', via }))) return false;
      await trustSshHost(target, scan.keys);
      return true;
    });
  },

  // 서버 질문(OTP 등)에 답할 함수: '서버 질문 받기'를 켠 환경에서만. 창은 하나씩 (취소하면 null)
  promptHandlerFor(env, ssh) {
    if (!ssh || !ssh.kbdInteractive) return null;
    return ({ text }) => this.uiTurn(() => this.ui.askSshPrompt(env, ssh, text));
  },

  // SSH 터널을 지원하는 도우미인지 확인 (구버전 도우미는 터널 없이 바로 요청을 보내 버리므로 실행 전에 막는다)
  // 키 파일 로그인은 도우미가 features 에 'key' 를, 중계 서버는 'jump' 를 알려야 쓴다 (옛 도우미는 모르는 칸을 버리고 바로 접속해 버림)
  async ensureSshHelper(ssh) {
    const jump = !!(ssh && ssh.jump && ssh.jump.enabled);
    const key = !!(ssh && (ssh.auth === 'key' || (jump && ssh.jump.auth === 'key')));
    const features = [...(key ? ['key'] : []), ...(jump ? ['jump'] : [])];
    const legacy = !!(ssh && (ssh.legacy || (jump && ssh.jump.legacy)));
    const need = features.length ? SSH_FEATURES_HOST_VERSION : legacy ? SSH_LEGACY_HOST_VERSION : SSH_HOST_VERSION;
    const enough = (st) => st.ok && versionAtLeast(st.hostVersion, need) && features.every((f) => (st.features || []).includes(f));
    let st = await this.ui.helperStatus();
    if (!enough(st)) st = await this.ui.helperStatus({ force: true });
    if (!st.ok) throw new CurlRunError(st.message || 'cURL 실행 도우미에 연결할 수 없습니다.', { code: st.code || 'NO_HOST', hint: st.hint || 'SSH 터널은 cURL 실행 도우미가 있어야 사용할 수 있습니다.' });
    if (!enough(st)) {
      const what = jump && !(st.features || []).includes('jump') ? '중계 서버(점프 호스트)를' : key ? '키 파일 로그인을' : legacy ? '구형 서버 호환을' : 'SSH 터널을';
      // 중계 서버는 Windows 도우미만 (macOS·Linux 도우미는 최신이어도 아직 없음)
      const notYet = jump && st.platform && st.platform !== 'windows' && versionAtLeast(st.hostVersion, need);
      throw new CurlRunError(`설치된 cURL 실행 도우미(v${st.hostVersion || '?'})가 ${what} 지원하지 않습니다.`, {
        code: notYet ? 'SSH_JUMP_UNSUPPORTED' : 'HOST_OUTDATED',
        hint: notYet
          ? '중계 서버는 지금은 Windows 도우미에서만 쓸 수 있습니다. 이 PC 에서는 중계 서버를 끄고 SSH 서버에 바로 접속하세요.'
          : `도우미 v${need} 이상이 필요합니다. 아래 [도우미 설치 / 확인] 버튼으로 설치 파일을 다시 받아 실행해 주세요.`,
      });
    }
  },

  // SSH 연결 유지 시간(ms): 마지막 요청 뒤 이만큼 연결을 열어 두고 다음 요청에 다시 쓴다 (켜 둔 도우미 2.0). 0 이면 요청마다 새로 접속
  sshKeepMs() {
    const raw = this.settings.sshKeepMinutes;
    const m = raw == null || raw === '' ? SSH_KEEP_DEFAULT_MINUTES : Number(raw);
    return (Number.isFinite(m) ? Math.max(0, Math.min(SSH_KEEP_MAX_MINUTES, m)) : SSH_KEEP_DEFAULT_MINUTES) * 60000;
  },

  // 설정이 바뀌면 켜 둔 도우미에도 알린다 (0 으로 끄면 쓰지 않는 연결을 바로 닫음)
  applyHelperSettings() {
    configureHelper({ keepMs: this.sshKeepMs() });
  },

  async testSshFor(env) {
    const ssh = await this.sshConfigFor(env);
    if (!ssh) return null;
    await this.ensureSshHelper(ssh);
    const keepMs = ssh.keepMs != null ? ssh.keepMs : this.sshKeepMs();
    const onPrompt = this.promptHandlerFor(env, ssh);
    let r = await testSsh(ssh, { keepMs, onPrompt });
    // 처음 접속하는 서버: 서버마다(중계 서버 → 대상 서버) 한 번씩 지문을 확인하고 다시 시험
    const confirmed = new Set();
    while (!r.ok && r.code === 'SSH_HOSTKEY_UNKNOWN') {
      const hop = r.hop === 'jump' ? 'jump' : 'target';
      if (confirmed.has(hop)) {
        r = { ...r, ...(await this.staleHostKeyInfo()) };
        break;
      }
      if (!(await this.confirmHostKey(env, ssh, hop))) {
        return { ok: false, code: 'SSH_HOSTKEY_UNKNOWN', message: hop === 'jump' ? '중계 서버 지문을 확인하지 않아 접속하지 않았습니다.' : '서버 지문을 확인하지 않아 접속하지 않았습니다.', hint: '' };
      }
      confirmed.add(hop);
      r = await testSsh(ssh, { keepMs, onPrompt });
    }
    if (!r.ok && ['SSH_AUTH', 'SSH_KEY_PASSPHRASE'].includes(r.code)) this.forgetSshSecret(env.id, r.hop);
    return r;
  },

  // 저장된 호스트 키를 지운다 (중계 서버를 거치는 환경은 중계 서버의 것도). 지운 줄 수
  async forgetSshHostFor(env) {
    const s = normalizeSsh(env.ssh);
    await this.ensureSshHelper();
    let n = await forgetSshHost({ host: s.host, port: s.port, user: s.user || 'x', password: '' });
    if (s.jump.enabled && s.jump.host) n += await forgetSshHost({ host: s.jump.host, port: s.jump.port, user: s.jump.user || 'x', password: '' });
    return n;
  },

  cancel(tab) {
    const c = this.controllers.get(tab.id);
    if (c) c.abort();
  },

  captureCookies(result) {
    if (!this.settings.autoSaveCookies || !result || !result.ok) return;
    const jar = store.state.cookieJar;
    let n = 0;
    for (const hc of result.hopCookies || []) {
      const c = parseSetCookie(hc.value, hc.url);
      if (c) {
        storeCookie(jar, c);
        n++;
      }
    }
    for (const sc of result.setCookies || []) {
      const c = parseSetCookie(sc, result.url);
      if (c) {
        storeCookie(jar, c);
        n++;
      }
    }
    if (n) {
      store.state.cookieJar = purgeExpired(jar);
      store.changed('cookieJar');
    }
  },

  /* ---------------- 응답값 꺼내기·확인 (Tests 탭) ---------------- */
  // 꺼낸 값을 먼저 변수에 저장하고, 확인의 기대값·식은 저장한 뒤의 변수로 바꾼다 (방금 꺼낸 값도 쓸 수 있게)
  // save: false 면 꺼내기만 하고 저장하지 않는다 (환경 비교: 환경마다 같은 변수를 덮어쓰지 않게)
  runChecks(tab, tests, result, { save = true } = {}) {
    if (!result.ok) return { skipped: '응답을 받지 못해 실행하지 않았습니다.', captures: [], asserts: [], passed: 0, failed: 0 };
    const ctx = responseContext(result);
    const resolver = () => {
      const scope = this.getScope(tab);
      return (s) => resolveString(s, scope);
    };
    const captures = runCaptures(tests.extract, ctx, resolver());
    if (save) this.saveCaptures(tab, captures);
    const asserts = runAsserts(tests.assert, ctx, resolver());
    const failed = asserts.filter((a) => !a.ok).length;
    return { captures, asserts, passed: asserts.length - failed, failed };
  },

  // 꺼낸 값을 고른 곳(현재 환경·컬렉션·글로벌)의 변수로 저장. 고른 곳이 없으면 글로벌에 저장하고 알린다
  saveCaptures(tab, captures) {
    const changed = new Set();
    for (const c of captures) {
      if (!c.ok) continue;
      let vars = null;
      let where = '';
      let key = '';
      if (c.scope === 'env') {
        const env = this.activeEnv();
        if (env) [vars, where, key] = [env.variables, `환경 "${env.name}"`, 'environments'];
        else c.note = '선택된 환경이 없어 글로벌에 저장했습니다.';
      } else if (c.scope === 'collection') {
        const col = this.collectionOfTab(tab);
        if (col) [vars, where, key] = [col.variables, `컬렉션 "${col.name}"`, 'collections'];
        else c.note = '컬렉션에 저장된 요청이 아니어서 글로벌에 저장했습니다.';
      }
      if (!vars) [vars, where, key] = [store.state.globals.variables, '글로벌', 'globals'];
      let row = vars.find((v) => v.key === c.name && v.enabled !== false) || vars.find((v) => v.key === c.name);
      if (!row) {
        // 토큰·비밀번호처럼 보이는 이름이면 처음부터 비밀 변수로 (값을 가리고 백업·내보내기에서 뺀다)
        row = kvRow(c.name, '', true, { description: 'Tests 탭에서 꺼낸 값', ...(looksSecretName(c.name) ? { secret: true } : {}) });
        vars.push(row);
      }
      row.enabled = true;
      if (row.secret) {
        if (vault.locked) {
          c.ok = false;
          c.error = `비밀 변수 보관함이 잠겨 있어 ${where}의 비밀 변수에 저장하지 못했습니다`;
          continue;
        }
        vault.set(row.id, c.value);
        row.value = '';
        c.secret = true;
      } else {
        row.value = c.value;
      }
      c.savedTo = where;
      changed.add(key);
    }
    if (!changed.size) return;
    changed.forEach((k) => store.changed(k));
    this.ui.refreshVars && this.ui.refreshVars();
    // 열려 있는 환경·컬렉션 화면도 새 값으로
    for (const t of this.tabs) if (t.type !== 'request' && this.ui.refreshView) this.ui.refreshView(t);
  },

  addHistory(tab, result, draft = tab.draft) {
    if (!this.settings.historyEnabled) return;
    const req = clone(draft);
    // 히스토리에는 파일 데이터 저장하지 않음
    (req.body.formdata || []).forEach((f) => {
      if (f.file) f.file = { name: f.file.name, missing: true };
    });
    if (req.body.binary) req.body.binary = null;
    // 인증 칸·인증 머리글에 직접 쓴 비밀(토큰·비밀번호·쿠키)은 남기지 않는다. {{변수}} 는 그대로 두므로 비밀 변수를 쓰면 다시 보낼 수 있다
    const redacted = stripLiteralSecrets(req);
    const entry = {
      id: uid('his'),
      ts: Date.now(),
      name: tab.itemId ? tab.name : '',
      itemId: tab.itemId || null,
      contextId: tab.itemId ? null : this.contextIdOf(tab),
      request: req,
      status: result.ok ? result.status : 0,
      statusText: result.ok ? result.statusText : result.error?.message,
      time: result.timing?.total,
      size: result.ok ? result.size.body : 0,
      engine: result.engine || 'browser',
    };
    if (redacted.length) entry.redacted = redacted;
    if (result.checks && !result.checks.skipped && result.checks.asserts.length) entry.checks = { passed: result.checks.passed, failed: result.checks.failed };
    const h = store.state.history;
    h.unshift(entry);
    const limit = this.settings.historyLimit > 0 ? this.settings.historyLimit : 300;
    if (h.length > limit) h.length = limit;
    store.changed('history');
  },

  /* ---------------- 응답 예제 (요청 항목의 examples) ---------------- */
  // 예제는 탭의 draft 가 아니라 저장된 요청 항목에 붙는다 (예제를 더하거나 지워도 탭이 "고침"이 되지 않음)
  requestItemOf(itemId) {
    const hit = itemId ? findInCollections(store.state.collections, itemId) : null;
    return hit && hit.item.type === 'request' ? hit.item : null;
  },

  examplesOf(tab) {
    const item = tab && tab.type === 'request' ? this.requestItemOf(tab.itemId) : null;
    return (item && item.examples) || [];
  },

  /** 받은 응답을 탭의 저장된 요청에 예제로 더한다. 반환 { example, masked } — 저장할 수 없으면 Error (사용자에게 보일 글) */
  saveExample(tab, result, name) {
    const item = tab && tab.type === 'request' ? this.requestItemOf(tab.itemId) : null;
    if (!item) throw new Error('예제는 컬렉션에 저장한 요청에만 둘 수 있습니다. 요청을 먼저 저장하세요.');
    const list = item.examples || [];
    if (list.length >= EXAMPLES_MAX) throw new Error(`요청 하나에 예제는 ${EXAMPLES_MAX}개까지 둘 수 있습니다.`);
    const request = result && result.sentFrom ? result.sentFrom : { method: tab.draft.method, url: tab.draft.url };
    // 비밀 변수 값·Set-Cookie 값·인증 머리글 값은 가려서 저장한다 (예제는 백업·Postman 내보내기에 들어가므로)
    const out = makeExample(result, { name, secrets: vault.secretValues(), request });
    item.examples = [...list, out.example];
    store.changed('collections');
    return out;
  },

  renameExample(itemId, exampleId, name) {
    const item = this.requestItemOf(itemId);
    const ex = item && (item.examples || []).find((x) => x.id === exampleId);
    const n = String(name || '').trim().slice(0, 200);
    if (!ex || !n) return false;
    ex.name = n;
    store.changed('collections');
    return true;
  },

  deleteExample(itemId, exampleId) {
    const item = this.requestItemOf(itemId);
    if (!item || !item.examples) return false;
    const rest = item.examples.filter((x) => x.id !== exampleId);
    if (rest.length === item.examples.length) return false;
    if (rest.length) item.examples = rest;
    else delete item.examples;
    store.changed('collections');
    return true;
  },

  /* ---------------- 컬렉션 ---------------- */
  createCollection(name = '새 컬렉션') {
    const c = newCollection(name);
    store.state.collections.push(c);
    store.state.workspace.expanded[c.id] = true;
    store.changed('collections');
    this.saveWorkspace();
    return c;
  },

  addRequestTo(parentId, name = '새 요청') {
    const hit = findInCollections(store.state.collections, parentId);
    if (!hit) return null;
    const item = newRequestItem(name);
    hit.item.items.push(item);
    store.state.workspace.expanded[parentId] = true;
    store.changed('collections');
    this.saveWorkspace();
    this.openItem(item.id);
    return item;
  },

  addFolderTo(parentId, name = '새 폴더') {
    const hit = findInCollections(store.state.collections, parentId);
    if (!hit) return null;
    const f = newFolder(name);
    hit.item.items.push(f);
    store.state.workspace.expanded[parentId] = true;
    store.changed('collections');
    this.saveWorkspace();
    return f;
  },

  renameItem(id, name) {
    const hit = findInCollections(store.state.collections, id);
    if (!hit || !name) return;
    hit.item.name = name;
    // 열린 탭 이름 동기화
    for (const t of this.tabs) {
      if ((t.type === 'request' && t.itemId === id) || ((t.type === 'collection' || t.type === 'runner' || t.type === 'compare') && t.refId === id)) {
        if (t.type === 'request') {
          const wasDirty = t.dirty;
          t.name = name;
          t.savedSig = requestSignature(name, hit.item.request);
          t.dirty = wasDirty ? requestSignature(t.name, t.draft) !== t.savedSig : false;
        } else t.name = t.type === 'runner' ? `러너 · ${name}` : t.type === 'compare' ? `비교 · ${name}` : name;
        this.ui.refreshView && this.ui.refreshView(t);
      }
    }
    store.changed('collections');
    this.saveWorkspace();
    this.ui.renderTabs && this.ui.renderTabs();
  },

  deleteItem(id) {
    const hit = findInCollections(store.state.collections, id);
    if (!hit) return;
    const ids = new Set([id]);
    const collect = (items) => (items || []).forEach((it) => {
      ids.add(it.id);
      if (it.items) collect(it.items);
    });
    collect(hit.item.items);
    if (!hit.parent) {
      store.state.collections = store.state.collections.filter((c) => c.id !== id);
    } else {
      hit.parent.items = hit.parent.items.filter((x) => x.id !== id);
    }
    // 관련 탭: 저장 안 된 탭으로 전환
    for (const t of [...this.tabs]) {
      if (t.type === 'request' && ids.has(t.itemId)) {
        t.itemId = null;
        t.dirty = true;
        t.savedSig = '';
      } else if ((t.type === 'collection' || t.type === 'runner') && ids.has(t.refId)) {
        this.closeTab(t.id, { force: true });
      } else if (t.type === 'compare' && ids.has(t.refId)) {
        // 요청 탭이 열려 있으면 (저장 안 된 탭이 된) 그 탭으로 계속 비교한다
        t.refId = null;
      }
    }
    store.changed('collections');
    this.saveWorkspace();
    this.ui.renderTabs && this.ui.renderTabs();
    const at = this.activeTab();
    if (at) this.ui.refreshView && this.ui.refreshView(at);
  },

  duplicateItem(id) {
    const hit = findInCollections(store.state.collections, id);
    if (!hit) return;
    const copy = reassignIds(hit.item);
    copy.name = hit.item.name + ' 복사본';
    if (!hit.parent) {
      const i = store.state.collections.indexOf(hit.item);
      store.state.collections.splice(i + 1, 0, copy);
    } else {
      const i = hit.parent.items.indexOf(hit.item);
      hit.parent.items.splice(i + 1, 0, copy);
    }
    store.changed('collections');
  },

  // 드래그앤드롭 이동. position: 'before' | 'after' | 'inside'
  moveItem(dragId, targetId, position) {
    if (dragId === targetId) return false;
    const cols = store.state.collections;
    const src = findInCollections(cols, dragId);
    const dst = findInCollections(cols, targetId);
    if (!src || !dst) return false;
    // 컬렉션 순서 변경
    if (!src.parent) {
      if (dst.parent) return false;
      const from = cols.indexOf(src.item);
      cols.splice(from, 1);
      let to = cols.indexOf(dst.item);
      if (position === 'after' || position === 'inside') to++;
      cols.splice(to, 0, src.item);
      store.changed('collections');
      return true;
    }
    if (src.item.type === 'folder' && (src.item.id === targetId || isDescendant(src.item, targetId))) return false;
    let parent;
    let index;
    if (position === 'inside') {
      if (dst.item.type === 'request') return false;
      parent = dst.item;
      index = parent.items.length;
    } else {
      if (!dst.parent) {
        parent = dst.item;
        index = position === 'before' ? 0 : parent.items.length;
      } else {
        parent = dst.parent;
        index = parent.items.indexOf(dst.item) + (position === 'after' ? 1 : 0);
      }
    }
    const fromArr = src.parent.items;
    const fromIdx = fromArr.indexOf(src.item);
    fromArr.splice(fromIdx, 1);
    if (fromArr === parent.items && fromIdx < index) index--;
    parent.items.splice(index, 0, src.item);
    store.state.workspace.expanded[parent.id] = true;
    store.changed('collections');
    this.saveWorkspace();
    this.ui.renderTabs && this.ui.renderTabs();
    return true;
  },

  exportCollection(id) {
    const col = this.findCollection(id);
    if (!col) return;
    const json = exportPostmanCollection(col);
    download(`${safeFile(col.name)}.postman_collection.json`, JSON.stringify(json, null, 2));
    this.noteSecretsLeftOut(col.variables);
  },

  /* ---------------- 환경 ---------------- */
  createEnvironment(name = '새 환경') {
    const env = newEnvironment(name);
    store.state.environments.push(env);
    store.changed('environments');
    return env;
  },

  setActiveEnv(id) {
    store.state.activeEnvId = id;
    store.changed('activeEnvId');
    this.ui.renderEnvSelector && this.ui.renderEnvSelector();
    this.ui.refreshVars && this.ui.refreshVars();
    this.ui.refreshEngines && this.ui.refreshEngines();
  },

  deleteEnvironment(id) {
    this.forgetSshSecret(id);
    store.state.environments = store.state.environments.filter((e) => e.id !== id);
    if (store.state.activeEnvId === id) store.state.activeEnvId = null;
    for (const t of [...this.tabs]) if (t.type === 'environment' && t.refId === id) this.closeTab(t.id, { force: true });
    store.changed('environments');
    store.changed('activeEnvId');
    this.reconcileSecrets(); // 지운 환경의 비밀 값도 보관함에서 지운다
    this.ui.renderEnvSelector && this.ui.renderEnvSelector();
  },

  duplicateEnvironment(id) {
    const env = store.state.environments.find((e) => e.id === id);
    if (!env) return;
    const c = clone(env);
    c.id = uid('env');
    c.name = env.name + ' 복사본';
    store.state.environments.push(c);
    store.changed('environments');
    this.reconcileSecrets(); // 복사본의 비밀 변수는 새 id 로 값을 따로 갖는다
  },

  exportEnvironment(id) {
    const env = id === 'globals' ? { name: 'Globals', variables: store.state.globals.variables } : store.state.environments.find((e) => e.id === id);
    if (!env) return;
    const json = exportPostmanEnvironment(env);
    if (id === 'globals') json._postman_variable_scope = 'globals';
    download(`${safeFile(env.name)}.postman_environment.json`, JSON.stringify(json, null, 2));
    this.noteSecretsLeftOut(env.variables);
  },

  // 내보낸 것에 비밀 변수가 있었으면 값은 넣지 않았다고 알린다
  noteSecretsLeftOut(vars) {
    const n = (vars || []).filter((v) => v && v.secret).length;
    if (n && this.ui.toast) this.ui.toast(`비밀 변수 ${n}개는 값 없이 내보냈습니다 (이름만 들어 있습니다).`, 'info', 4500);
  },

  /* ---------------- 가져오기 ---------------- */
  // 텍스트(cURL · Postman JSON · OpenAPI JSON/YAML · HAR · URL) 가져오기. 결과 요약 반환
  // sourceUrl: 주소에서 받은 문서면 그 주소 (OpenAPI 의 상대 서버 주소 기준)
  importText(text, { openCurlInTab = true, sourceUrl = '' } = {}) {
    const r = detectImport(text, { sourceUrl });
    if (r.kind === 'curl' || r.kind === 'url') {
      if (openCurlInTab) this.newRequestTab(r.request, r.name || 'Untitled Request');
      return { kind: r.kind, warnings: r.warnings || [], message: 'cURL 명령을 새 탭으로 가져왔습니다.' };
    }
    if (r.kind === 'collection') {
      store.state.collections.push(r.collection);
      store.state.workspace.expanded[r.collection.id] = true;
      store.changed('collections');
      this.reconcileSecrets();
      this.saveWorkspace();
      this.ui.showSidebar && this.ui.showSidebar('collections');
      const from = r.source === 'openapi' ? 'OpenAPI 문서에서 ' : r.source === 'har' ? 'HAR 에서 ' : '';
      const message = from ? `${from}요청 ${r.count}개를 컬렉션 "${r.collection.name}"(으)로 가져왔습니다.` : `컬렉션 "${r.collection.name}"을(를) 가져왔습니다.`;
      return { kind: 'collection', collectionId: r.collection.id, warnings: r.warnings, message };
    }
    if (r.kind === 'environment') {
      store.state.environments.push(r.environment);
      store.changed('environments');
      this.reconcileSecrets();
      this.ui.showSidebar && this.ui.showSidebar('environments');
      return { kind: 'environment', warnings: [], message: `환경 "${r.environment.name}"을(를) 가져왔습니다.` };
    }
    if (r.kind === 'backup') {
      return { kind: 'backup', data: r.data, warnings: [], message: '백업 파일' };
    }
    throw new Error('지원하지 않는 형식입니다.');
  },

  // 주소에서 문서를 받아 가져온다 (예: http://서버/v3/api-docs). {{변수}} 는 지금 환경으로 바꾸고, SSH 환경이면 터널을 거친다
  async importFromUrl(url) {
    const draft = normalizeRequest(newRequest({ method: 'GET', url: String(url || '').trim(), headers: [kvRow('Accept', 'application/json, application/yaml;q=0.9, */*;q=0.8')] }));
    const tab = { type: 'request', draft };
    const env = this.activeEnv();
    let engine = this.engineOf(tab);
    let ssh = null;
    if (this.tunnelOf(env)) {
      ssh = await this.sshConfigFor(env);
      if (!ssh) return { cancelled: true };
      engine = 'curl';
    }
    const res = await this.execute(tab, { engine, ssh, env });
    if (!res.ok) throw new Error(`문서를 받지 못했습니다: ${res.error.message}${res.error.hint ? ' — ' + res.error.hint : ''}`);
    if (res.status >= 400) throw new Error(`문서를 받지 못했습니다: 서버가 ${res.status} ${res.statusText || ''}`.trim() + ' 을(를) 돌려주었습니다.');
    const text = new TextDecoder('utf-8').decode(res.body);
    return this.importText(text, { openCurlInTab: false, sourceUrl: res.url || res.sentUrl || draft.url });
  },

  applyCurlToTab(tab, text) {
    const { request, warnings } = parseCurl(text);
    tab.draft = request;
    if (!tab.itemId && (tab.name === 'Untitled Request' || !tab.name)) tab.name = suggestName(request.method, request.url);
    const view = this.views.get(tab.id);
    if (view && view.destroy) view.destroy();
    this.views.delete(tab.id);
    this.markChanged(tab);
    this.ui.renderTabs && this.ui.renderTabs();
    this.ui.renderMain && this.ui.renderMain();
    return warnings;
  },

  looksLikeCurl,
  pingHelper: (opts) => pingHelper({ curlPath: store.state.settings.curlPath || '', ...(opts || {}) }),

  async init() {
    await store.load();
    this.applyHelperSettings();
    await vault.load();
    await initHttpEngine();
    // 예전에 저장된 SSH 비밀번호(평문) 삭제
    let dirty = false;
    for (const e of store.state.environments) {
      if (e.ssh && ('password' in e.ssh || 'savePassword' in e.ssh)) {
        e.ssh = normalizeSsh(e.ssh);
        dirty = true;
      }
    }
    if (dirty) {
      store.save('environments');
      await store.flush();
    }
    setInterval(() => this.purgeSshSecrets(), 60 * 1000);
    this.reconcileSecrets();
    // 저장된 탭 정규화
    for (const t of this.tabs) {
      if (t.type === 'request') t.draft = normalizeRequest(t.draft);
    }
  },

  backupData() {
    const s = store.state;
    return {
      app: 'ssoda',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: {
        collections: s.collections,
        environments: s.environments.map((e) => (e.ssh ? { ...e, ssh: normalizeSsh(e.ssh) } : e)),
        globals: s.globals,
        activeEnvId: s.activeEnvId,
        history: s.history,
        cookieJar: s.cookieJar,
        settings: s.settings,
      },
    };
  },
};

function safeFile(name) {
  return String(name || 'export').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80);
}

