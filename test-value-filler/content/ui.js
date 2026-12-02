/* 테스트 값 채우기 — 테두리, 알림, 확인 막대 (설계서 10.4~10.5). 페이지 안 코드.
 *
 * 테두리는 화면 배치가 밀리지 않게 border 가 아니라 outline 을 쓰고, 5초 뒤 또는 다음 실행이 시작될 때 원래대로 돌린다.
 * 알림과 확인 막대는 닫힌 shadow root 안에 그려 페이지의 꾸밈과 서로 영향을 주지 않고, 페이지가 막대를 눌러 대신 확인할 수 없게 한다
 * (버튼은 사용자가 실제로 누른 신호 isTrusted 만 받는다). 브라우저 기본 확인 창은 화면 전체를 멈추므로 쓰지 않는다.
 * globalThis.TvfUi 하나만 만든다.
 */
(() => {
  'use strict';

  const HOST_ID = '__tvf_ui__';
  const MARK_MS = 5000;
  const TOAST_MS = 3000;
  /* 색만으로 구분하지 않도록 실선·점선을 함께 쓴다 (AI 가 맞힌 칸의 점선은 다음 버전) */
  const MARKS = {
    ok: '2px solid #16a34a',
    unknown: '2px solid #f97316',
    invalid: '2px solid #9333ea',
    failed: '2px solid #dc2626',
    ai: '2px dashed #16a34a'
  };

  const marked = new Map();   // 요소 → 원래 outline
  let markTimer = null;

  function clearMarks() {
    for (const [el, orig] of marked) {
      el.style.removeProperty('outline');
      el.style.removeProperty('outline-offset');
      if (orig.outline) el.style.setProperty('outline', orig.outline, orig.outlinePriority);
      if (orig.offset) el.style.setProperty('outline-offset', orig.offset, orig.offsetPriority);
    }
    marked.clear();
    clearTimeout(markTimer);
    markTimer = null;
  }

  function mark(el, kind) {
    if (!el || !MARKS[kind]) return;
    if (!marked.has(el)) {
      marked.set(el, {
        outline: el.style.getPropertyValue('outline'), outlinePriority: el.style.getPropertyPriority('outline'),
        offset: el.style.getPropertyValue('outline-offset'), offsetPriority: el.style.getPropertyPriority('outline-offset')
      });
    }
    el.style.setProperty('outline', MARKS[kind], 'important');
    el.style.setProperty('outline-offset', '1px', 'important');
    clearTimeout(markTimer);
    markTimer = setTimeout(clearMarks, MARK_MS);
  }

  /* ---------------------------------------------------------------- 알림·확인 막대 */
  const CSS = `
    :host { all: initial; }
    .toast, .bar { position: fixed; z-index: 2147483647; font: 13px/1.5 system-ui, -apple-system, "Malgun Gothic", sans-serif;
      color: #111827; background: #ffffff; border: 1px solid #d1d5db; border-radius: 8px; box-shadow: 0 6px 24px rgba(0,0,0,.18); pointer-events: auto; }
    .toast { right: 16px; bottom: 16px; max-width: 420px; padding: 10px 14px; }
    .bar { left: 50%; top: 12px; transform: translateX(-50%); padding: 10px 12px; display: flex; gap: 10px; align-items: center; max-width: calc(100vw - 32px); }
    .bar p { margin: 0; }
    button { font: inherit; padding: 4px 10px; border-radius: 6px; border: 1px solid #9ca3af; background: #f9fafb; color: #111827; cursor: pointer; }
    button.ok { background: #1d4ed8; border-color: #1d4ed8; color: #ffffff; }
    [hidden] { display: none !important; }
    @media (prefers-color-scheme: dark) {
      .toast, .bar { color: #f3f4f6; background: #1f2937; border-color: #4b5563; }
      button { background: #374151; color: #f3f4f6; border-color: #6b7280; }
    }`;

  let host = null;
  let shadow = null;
  let toastEl = null;
  let barEl = null;
  let toastTimer = null;

  function ensureHost() {
    if (host && host.isConnected) return;
    host = document.createElement('div');
    host.id = HOST_ID;
    shadow = host.attachShadow({ mode: 'closed' });
    shadow.innerHTML = `<style>${CSS}</style>
      <div class="toast" role="status" aria-live="polite" hidden></div>
      <div class="bar" role="alertdialog" aria-label="테스트 값 채우기 사이트 확인" hidden>
        <p></p><button type="button" class="ok">맞습니다, 채우기</button><button type="button" class="cancel">취소</button>
      </div>`;
    toastEl = shadow.querySelector('.toast');
    barEl = shadow.querySelector('.bar');
    (document.body || document.documentElement).appendChild(host);
  }

  function toast(text, ms = TOAST_MS) {
    ensureHost();
    toastEl.textContent = String(text);
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms);
  }

  /**
   * 처음 쓰는 사이트 확인 막대 (3.4). [맞습니다]를 사용자가 실제로 누르면 백그라운드에 알린다.
   * 막대를 열 때 커서가 있던 칸을 기억했다가, 단추를 누르면 그 칸으로 커서를 돌려놓은 뒤 알린다 —
   * 한 칸 채우기는 커서가 있는 칸을 대상으로 하기 때문이다. 단추에 포커스를 주지 않아 칸에 글을 치다가
   * Enter·Space 로 잘못 확인하는 일도 없다 (설계서 0.4).
   */
  function confirmBar(hostname, token) {
    ensureHost();
    const before = globalThis.TvfScan ? globalThis.TvfScan.deepActiveElement() : document.activeElement;
    barEl.querySelector('p').textContent = `${hostname} 은(는) 처음입니다. 테스트용 화면이 맞습니까?`;
    const ok = barEl.querySelector('.ok');
    const cancel = barEl.querySelector('.cancel');
    const close = () => {
      barEl.hidden = true;
      ok.onclick = null;
      cancel.onclick = null;
      if (before && before !== document.body && before.isConnected && typeof before.focus === 'function') {
        try { before.focus({ preventScroll: true }); } catch (_) { /* 포커스를 못 받는 요소 */ }
      }
    };
    ok.onclick = (e) => {
      if (!e.isTrusted) return;
      close();
      chrome.runtime.sendMessage({ type: 'TVF_SITE_OK', token }).catch(() => {});
    };
    cancel.onclick = (e) => {
      if (!e.isTrusted) return;
      close();
      chrome.runtime.sendMessage({ type: 'TVF_SITE_CANCEL', token }).catch(() => {});
    };
    barEl.hidden = false;
  }

  /** 지금 보이는 알림·막대 글자 (시험과 진단용) */
  function uiText() {
    return {
      toast: toastEl && !toastEl.hidden ? toastEl.textContent : null,
      bar: barEl && !barEl.hidden ? barEl.querySelector('p').textContent : null
    };
  }

  function uiRect(name) {
    if (!barEl) return null;
    const b = barEl.querySelector(name === 'ok' ? '.ok' : '.cancel');
    const r = b.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }

  globalThis.TvfUi = Object.freeze({ HOST_ID, mark, clearMarks, toast, confirmBar, uiText, uiRect });
})();
