/* 테스트 값 채우기 — 칸 읽기 (설계서 7장). 페이지 안 코드.
 *
 * 최상위 문서와 그 안의 shadow root 에서 채울 수 있는 input·select·textarea 를 찾아 FieldInfo(6.2)를 만든다.
 * 칸에 적힌 값은 "비었는지" 계산에만 쓰고 어디에도 담지 않는다(7.3). iframe 안은 읽지 않는다(N3).
 * 닫힌 shadow root 는 이름에 '-' 가 든 사용자 정의 요소에서만 chrome.dom.openOrClosedShadowRoot 로 연다(설계서 0.4).
 * globalThis.TvfScan 하나만 만든다. core/text.js 를 먼저 불러야 한다.
 */
(() => {
  'use strict';
  const T = globalThis.TvfText;

  const MAX_FIELDS = 200;                       // 한 번에 읽는 칸 수 (제안값)
  const UI_ID = '__tvf_ui__';                   // 익스텐션이 만든 알림·확인 막대
  const SKIP_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'file', 'range', 'color', 'search']);
  const SPLIT_TYPES = new Set(['text', 'tel', 'number', 'email', '']);   // 나뉜 칸 후보: 글자 칸과 select
  /* 칸·버튼과 편집 가능한 글(contenteditable). 이 안의 글자는 사용자가 적은 값일 수 있어 라벨·앞 글자로 읽지 않는다 (14.2, 설계서 0.4) */
  const CONTROL_SEL = 'input, select, textarea, button, [contenteditable]:not([contenteditable="false"])';
  const TEXT_MAX = 80;
  const MAX_OPTIONS = 300;                      // select 항목 수 (설계서 6.2 는 50 이었으나 연도 목록이 잘려 0.4 에서 늘림)

  /** 열린 shadow root, 또는 이름에 '-' 가 든 사용자 정의 요소의 닫힌 shadow root */
  function shadowRootOf(el) {
    if (el.shadowRoot) return el.shadowRoot;
    if (el.localName && el.localName.includes('-') && globalThis.chrome && chrome.dom && chrome.dom.openOrClosedShadowRoot) {
      try { return chrome.dom.openOrClosedShadowRoot(el) || null; } catch (_) { return null; }
    }
    return null;
  }

  function skipSubtree(tw) {
    for (;;) {
      const s = tw.nextSibling();
      if (s) return s;
      if (!tw.parentNode()) return null;
    }
  }

  /** 문서 순서대로 칸을 모은다. shadow root 안의 칸은 그 호스트 요소 자리에 끼워 넣는다 */
  function collect(root, out, depth) {
    const doc = root.ownerDocument || root;
    const tw = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let n = tw.nextNode();
    while (n) {
      if (n.id === UI_ID) { n = skipSubtree(tw); continue; }
      const tag = n.localName;
      if (tag === 'input' || tag === 'select' || tag === 'textarea') out.push(n);
      const sr = depth < 16 ? shadowRootOf(n) : null;
      if (sr) collect(sr, out, depth + 1);
      n = tw.nextNode();
    }
    return out;
  }

  const typeOf = (el) => (el.localName === 'input' ? String(el.type || 'text').toLowerCase() : el.localName === 'select' ? 'select-one' : 'textarea');
  const isCheck = (el) => el.localName === 'input' && (el.type === 'checkbox' || el.type === 'radio');

  /** 화면에 보이는 칸인지 (7.1): 크기 2px 이하, visibility:hidden, 문서 밖으로 밀어 둔 칸은 빼서 함정 칸을 채우지 않는다.
   *  투명(opacity 0)은 글자 칸만 함정으로 본다 — select 는 꾸민 상자 아래 투명하게 겹쳐 두는 일이 흔하다 (설계서 0.4) */
  function visible(el) {
    if (!el.getClientRects().length) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
    if (Number(cs.opacity) === 0 && el.localName !== 'select' && !isCheck(el)) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2) return false;
    if (r.right + scrollX <= 0 || r.bottom + scrollY <= 0) return false;
    return true;
  }

  /** 체크·라디오는 모양을 바꾸려고 숨겨 두고 라벨만 보이게 한 경우가 많다: 보이는 라벨이 있으면 읽는다 (설계서 0.4) */
  const visibleLabel = (el) => [...(el.labels || [])].some((l) => l.getClientRects().length && getComputedStyle(l).visibility !== 'hidden');

  /** 고르면 다른 주소로 가는 select(바닥글의 "패밀리 사이트", 언어 고르기 등): 항목 값의 절반 이상이 주소 꼴 */
  const URL_VALUE = /^(https?:)?\/\/|^www\.|^\/[\w./?=&%-]*$|\.(html?|jsp|php|aspx?)(\?|#|$)/i;
  function navigationSelect(el) {
    const vals = [...el.options].map((o) => o.value.trim()).filter(Boolean);
    return vals.length > 0 && vals.filter((v) => URL_VALUE.test(v)).length * 2 >= vals.length;
  }

  function usable(el) {
    if (el.matches(':disabled')) return false;   // 잠긴 칸 (잠긴 fieldset 안 포함)
    const type = typeOf(el);
    if (SKIP_TYPES.has(type)) return false;
    if (el.closest('[role="search"], nav, [role="navigation"]')) return false;
    if (el.localName === 'select' && navigationSelect(el)) return false;
    return visible(el) || (isCheck(el) && visibleLabel(el));
  }

  /* ---------------------------------------------------------------- 라벨 (7.2) */

  /** 요소의 글자: 안에 든 칸·버튼·select 항목의 글자는 뺀다 */
  function textOf(node) {
    if (!node) return '';
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || '';
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    if (node.matches(CONTROL_SEL)) return '';
    if (!node.querySelector(CONTROL_SEL)) return node.textContent || '';
    const clone = node.cloneNode(true);
    for (const c of clone.querySelectorAll(CONTROL_SEL + ', option, script, style')) c.remove();
    return clone.textContent || '';
  }
  const clean = (s) => T.cleanLabel(s);

  function forLabel(el) {
    if (!el.id) return '';
    const l = [...(el.labels || [])].find((x) => x.htmlFor === el.id);
    return l ? clean(textOf(l)) : '';
  }
  function wrapLabel(el) {
    const l = el.parentElement && el.parentElement.closest('label');
    return l && l.contains(el) ? clean(textOf(l)) : '';
  }
  function labelledBy(el) {
    const ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    if (!ids.length) return '';
    const root = el.getRootNode();
    return clean(ids.map((id) => textOf(root.getElementById ? root.getElementById(id) : null)).join(' '));
  }
  /** 표: 칸이 든 칸(td) 바로 앞의 <th>, 또는 글자가 있는 <td>. 한 줄에 라벨·칸이 두 쌍인 표(th td th td)에서
   *  둘째 칸이 첫 <th> 를 라벨로 잡지 않게 가까운 쪽부터 본다. 다른 칸이 든 td 를 만나면 멈춘다 (설계서 0.4) */
  function cellLabel(el) {
    const td = el.closest('td');
    if (!td) return '';
    for (let p = td.previousElementSibling; p; p = p.previousElementSibling) {
      if (p.localName === 'th') {
        const t = clean(textOf(p));
        if (t) return t;
      } else if (p.localName === 'td') {
        if (p.querySelector(CONTROL_SEL)) return '';
        const t = clean(textOf(p));
        if (t) return t;
      }
    }
    return '';
  }
  function legendLabel(el) {
    const fs = el.closest('fieldset');
    const lg = fs && [...fs.children].find((c) => c.localName === 'legend');
    return lg ? clean(textOf(lg)) : '';
  }

  /** 바로 앞 글자 (없으면 부모의 앞, 조상 2단계까지). 다른 칸이 든 요소를 만나면 그 칸의 글자이므로 멈춘다.
   *  나뉜 칸 사이의 "-", "@" 같은 구분 기호뿐인 글자는 건너뛴다 */
  function nearbyText(el) {
    let node = el;
    for (let level = 0; level < 3 && node; level++) {
      for (let p = node.previousSibling; p; p = p.previousSibling) {
        if (p.nodeType === Node.ELEMENT_NODE && (p.matches(CONTROL_SEL) || p.querySelector(CONTROL_SEL))) return '';
        const t = clean(textOf(p));
        if (t && !T.isSeparatorText(t)) return t;
      }
      node = node.parentNode;
      if (!node || node.nodeType !== Node.ELEMENT_NODE) break;
    }
    return '';
  }

  /** 7.2 라벨 찾기. 체크·라디오는 항목 글자(optionLabel)와 묶음 제목(label)을 따로 찾는다.
   *  shadow root 안에서 못 찾으면 호스트 요소를 칸으로 보고 바깥 문서에서 4·5번과 앞 글자를 한 번 더 본다 */
  function labelsOf(el) {
    let label = '';
    let optionLabel = null;
    let requiredMark = false;
    if (isCheck(el)) {
      // 항목 글자의 "[필수]"는 다듬을 때 지우므로 그 전에 본다: 필수 동의를 "수신" 같은 선택 낱말보다 앞세우려고 (설계서 0.4)
      const own = [...(el.labels || [])][0] || (el.parentElement && el.parentElement.closest('label'));
      requiredMark = !!own && /필수/.test(textOf(own));
      optionLabel = forLabel(el) || wrapLabel(el) || labelledBy(el);
      label = cellLabel(el) || legendLabel(el);
    } else {
      label = forLabel(el) || wrapLabel(el) || labelledBy(el) || cellLabel(el) || legendLabel(el);
    }
    let near = label ? '' : nearbyText(el);
    const root = el.getRootNode();
    if (!label && root instanceof ShadowRoot && root.host) {   // shadow root 안에서 라벨을 못 찾으면 호스트의 바깥 표·legend (7.2)
      const host = root.host;
      label = cellLabel(host) || legendLabel(host);
      if (!label && !near) near = nearbyText(host);
    }
    return { label, optionLabel, nearbyText: label ? '' : near, requiredMark };
  }

  /* ---------------------------------------------------------------- 비었는지 (7.3) — 값은 이 계산에만 쓴다 */
  function radioGroup(el) {
    if (!el.name) return [el];
    const root = el.getRootNode();
    return [...root.querySelectorAll('input[type="radio"]')].filter((r) => r.name === el.name && r.form === el.form);
  }
  /* select 는 고른 항목이 "선택하세요"·"--" 같은 안내 항목이거나 값이 빈 항목일 때만 빈 칸으로 본다.
     첫 항목이 실제 값(휴대폰 앞자리 010, 통신사 등)이면 이미 값이 있는 칸이다 (설계서 0.4, 7.3 을 좁힘) */
  const isPlaceholderOption = (o) => !o || o.value === '' || /^\s*(선택|--)/.test(o.text || '');
  function isEmpty(el) {
    const type = typeOf(el);
    if (type === 'checkbox') return !el.checked;
    if (type === 'radio') return !radioGroup(el).some((r) => r.checked);
    if (el.localName === 'select') return el.selectedIndex < 0 || isPlaceholderOption(el.options[el.selectedIndex]);
    return String(el.value || '').trim() === '';
  }

  /* ---------------------------------------------------------------- 묶음 (7.4) */
  function formIndexOf(el, forms) {
    const f = el.form;
    if (!f) return -1;
    if (!forms.has(f)) forms.set(f, forms.size);
    return forms.get(f);
  }
  const sameLine = (a, b) => {
    const r1 = a.getBoundingClientRect();
    const r2 = b.getBoundingClientRect();
    return r1.top < r2.bottom && r2.top < r1.bottom;
  };
  function textBetween(a, b) {
    try {
      const range = a.ownerDocument.createRange();
      range.setStartAfter(a);
      range.setEndBefore(b);
      return range.toString();
    } catch (_) {
      return 'x';
    }
  }
  const splitCandidate = (el) => el.localName === 'select' || (el.localName === 'input' && SPLIT_TYPES.has(typeOf(el)));

  /** 칸을 읽어 { items: [{ el, info(번호 없는 FieldInfo) }], truncated } 를 만든다. 번호는 page.js 가 붙인다 */
  function scan() {
    const all = collect(document, [], 0).filter(usable);
    const truncated = all.length > MAX_FIELDS;
    const els = all.slice(0, MAX_FIELDS);
    const forms = new Map();
    const formIdx = els.map((el) => formIndexOf(el, forms));

    // 나뉜 칸 후보: 화면 순서로 이웃한 글자 칸·select 사이가 구분 기호뿐이고, 같은 form·같은 줄·같은 문서(또는 shadow root)
    const groupKey = new Array(els.length).fill(null);
    for (let i = 1; i < els.length; i++) {
      const a = els[i - 1];
      const b = els[i];
      if (!splitCandidate(a) || !splitCandidate(b) || formIdx[i - 1] !== formIdx[i]) continue;
      if (a.getRootNode() !== b.getRootNode() || !sameLine(a, b) || !T.isSeparatorText(textBetween(a, b))) continue;
      groupKey[i] = groupKey[i - 1] || `split:${formIdx[i - 1]}:${i - 1}`;
      groupKey[i - 1] = groupKey[i];
    }

    const items = [];
    els.forEach((el, order) => {
      const type = typeOf(el);
      const { label, optionLabel, nearbyText: near, requiredMark } = labelsOf(el);
      const num = (v) => (typeof v === 'number' && v >= 0 ? v : null);
      items.push({
        el,
        info: {
          tag: el.localName,
          inputType: type,
          name: el.getAttribute('name') || '',
          idAttr: el.id || '',
          autocomplete: el.getAttribute('autocomplete') || '',
          label,
          placeholder: (el.getAttribute('placeholder') || '').slice(0, TEXT_MAX),
          ariaLabel: (el.getAttribute('aria-label') || '').slice(0, TEXT_MAX),
          title: (el.getAttribute('title') || '').slice(0, TEXT_MAX),
          nearbyText: near,
          required: !!el.required || requiredMark,
          readOnly: !!el.readOnly,
          maxLength: el.localName === 'select' ? null : num(el.maxLength),
          minLength: el.localName === 'select' ? null : num(el.minLength),
          pattern: el.getAttribute('pattern'),
          min: el.getAttribute('min'),
          max: el.getAttribute('max'),
          step: el.getAttribute('step'),
          inputMode: el.getAttribute('inputmode') || '',
          options: el.localName === 'select' ? [...el.options].slice(0, MAX_OPTIONS).map((o) => ({ value: o.value, text: (o.text || '').trim().slice(0, TEXT_MAX), disabled: o.disabled })) : null,
          optionLabel,
          groupKey: type === 'radio' ? (el.name ? `radio:${formIdx[order]}:${el.name}` : null) : groupKey[order],
          isEmpty: isEmpty(el),
          // select 가 첫 항목에 머물러 있는지 (값이 아니라 위치만): 안내 항목 없는 생년월일 select 를 빈 칸으로 보려고 (설계서 0.4)
          firstOption: el.localName === 'select' ? el.selectedIndex === 0 : false,
          order,
          formIndex: formIdx[order]
        }
      });
    });
    return { items, truncated };
  }

  /** 지금 커서가 있는 칸 (shadow root 안까지 따라 들어감, 7.6) */
  function deepActiveElement() {
    let a = document.activeElement;
    for (let i = 0; a && i < 16; i++) {
      const sr = shadowRootOf(a);
      if (!sr || !sr.activeElement) break;
      a = sr.activeElement;
    }
    return a;
  }

  globalThis.TvfScan = Object.freeze({ scan, deepActiveElement, MAX_FIELDS });
})();
