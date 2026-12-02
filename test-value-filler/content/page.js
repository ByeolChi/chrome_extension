/* 테스트 값 채우기 — 페이지 안 코드의 창구 (설계서 6.5, 7.5, 7.6)
 *
 * 백그라운드는 executeScript 로 globalThis.__tvf.handle(메시지)를 불러 결과를 바로 돌려받는다.
 * 메시지: PING, SCAN, APPLY, TOAST, CONFIRM_SITE (모양은 설계서 6.5).
 * 임시 번호("f1"…)는 실행(runId)마다 "번호 → 화면 요소" 대응표로만 들고, 화면 요소에 표시용 속성을 덧붙이지 않는다.
 * pageToken 은 처음 들어올 때 만들고, 새로고침·다른 페이지를 불러오면 바뀐다(SPA 의 화면 이동에서는 그대로).
 * 같은 탭에 두 번 들어와도 겹치지 않게 __tvfLoaded 로 막는다.
 */
(() => {
  'use strict';
  if (globalThis.__tvfLoaded) return;
  globalThis.__tvfLoaded = true;

  const pageToken = (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Math.random()).slice(2);
  // runId → { elements: Map(id → 요소), ids: Map(요소 → id), readonly: Set(첫 번째에 읽기 전용이던 요소), next: 다음 번호 }
  const runs = new Map();
  const KEEP_RUNS = 3;

  /**
   * 칸 읽기. 두 번째 읽기(pass 2, 10.7)는 화면 전체를 같은 번호로 다시 돌려주고, 새로 나타난 칸과
   * 첫 번째에는 읽기 전용이었다가 쓸 수 있게 된 칸의 번호를 newIds 로 알려 준다.
   * 백그라운드가 화면 전체로 판정해야 "직접입력"을 고르면 나타나는 email2 같은 칸도 묶음 안의 도메인으로 알아본다 (설계서 0.4).
   */
  function scan(msg) {
    const prev = msg.pass === 2 ? runs.get(msg.runId) : null;
    if (msg.pass === 2 && !prev) return { error: 'unknown-run' };
    if (msg.pass !== 2) globalThis.TvfUi.clearMarks();
    const run = prev || { elements: new Map(), ids: new Map(), readonly: new Set(), next: 1 };
    const { items, truncated } = globalThis.TvfScan.scan();
    const active = globalThis.TvfScan.deepActiveElement();
    let focusedId = null;
    const newIds = [];
    const fields = items.map(({ el, info }) => {
      let id = run.ids.get(el);
      const isNew = !id;
      if (isNew) {
        id = 'f' + run.next++;
        run.ids.set(el, id);
        run.elements.set(id, el);
      }
      if (prev && (isNew || (run.readonly.has(el) && !info.readOnly))) newIds.push(id);
      if (!prev && info.readOnly) run.readonly.add(el);
      if (el === active) focusedId = id;
      return { id, ...info };
    });
    if (!prev) {
      runs.set(msg.runId, run);
      while (runs.size > KEEP_RUNS) runs.delete(runs.keys().next().value);
    }
    const out = { runId: msg.runId, hostname: location.hostname, pageToken, focusedId, fields, truncated };
    if (prev) out.newIds = newIds;
    return out;
  }

  function apply(msg) {
    const run = runs.get(msg.runId);
    const items = Array.isArray(msg.items) ? msg.items : [];
    if (!run) return { runId: msg.runId, applied: [], failed: items.map((i) => ({ id: i.id, why: 'unknown-run' })) };
    const applied = [];
    const failed = [];
    // 값을 넣으며 칸마다 포커스를 줬다 빼므로(10.1), 끝나면 원래 커서가 있던 칸으로 돌려놓는다.
    // 한 칸 채우기를 같은 칸에서 연달아 쓸 수 있게 하기 위해서다(설계서 0.4).
    const before = globalThis.TvfScan.deepActiveElement();
    for (const item of items) {
      const el = run.elements.get(item.id);
      const r = globalThis.TvfFill.apply(el, item);
      if (r.ok) {
        applied.push(item.id);
        globalThis.TvfUi.mark(el, item.invalid ? 'invalid' : item.viaAi ? 'ai' : 'ok');
      } else {
        failed.push({ id: item.id, why: r.why });
        if (el) globalThis.TvfUi.mark(el, 'failed');
      }
    }
    if (before && before !== document.body && before.isConnected && typeof before.focus === 'function') {
      try { before.focus({ preventScroll: true }); } catch (_) { /* 포커스를 못 받는 요소 */ }
    }
    for (const id of msg.unknownIds || []) globalThis.TvfUi.mark(run.elements.get(id), 'unknown');
    if (msg.toast) globalThis.TvfUi.toast(msg.toast);
    return { runId: msg.runId, applied, failed };
  }

  function handle(msg) {
    switch (msg && msg.type) {
      case 'PING': return { pageToken };
      case 'SCAN': return scan(msg);
      case 'APPLY': return apply(msg);
      case 'TOAST': globalThis.TvfUi.toast(msg.text); return { ok: true };
      case 'CONFIRM_SITE': globalThis.TvfUi.confirmBar(msg.hostname, msg.token); return { ok: true };
      default: return { error: 'unknown-message' };
    }
  }

  globalThis.__tvf = Object.freeze({
    handle,
    uiText: () => globalThis.TvfUi.uiText(),
    uiRect: (name) => globalThis.TvfUi.uiRect(name)
  });
})();
