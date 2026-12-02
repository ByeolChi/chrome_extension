/* 테스트 값 채우기 — 값 넣기 (설계서 10.1~10.3). 페이지 안 코드.
 *
 * 값을 그냥 대입하면 React·Vue 화면은 값이 바뀐 줄 모른다. 브라우저의 원래 대입 기능을 부르고 input·change 신호를 보낸다.
 * 칸을 한 번 거쳐 가야 오류 문구를 보여 주는 화면이 많아 포커스를 줬다가 뺀다.
 * 넣은 뒤 다시 읽어 맞는지 보고(숫자만 남겨 비교), 다르면 사람이 타이핑한 것과 비슷한 방법(insertText)으로 한 번 더 넣는다.
 * 폼을 보내는 함수는 부르지 않고 제출 단추도 누르지 않는다(14.2). globalThis.TvfFill 하나만 만든다.
 */
(() => {
  'use strict';

  function protoOf(el) {
    if (el instanceof HTMLTextAreaElement) return HTMLTextAreaElement.prototype;
    if (el instanceof HTMLSelectElement) return HTMLSelectElement.prototype;
    return HTMLInputElement.prototype;
  }

  function setNativeValue(el, value) {
    Object.getOwnPropertyDescriptor(protoOf(el), 'value').set.call(el, value);
  }

  function setNativeChecked(el, checked) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked').set.call(el, checked);
  }

  const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true, composed: true }));

  function fillText(el, value) {
    try { el.focus({ preventScroll: true }); } catch (_) { /* 포커스를 못 받는 칸 */ }
    setNativeValue(el, value);
    fire(el, 'input');
    fire(el, 'change');
    el.blur();
  }

  /* 입력 틀을 씌운 칸(전화번호를 자동으로 끊어 주는 칸 등)은 사람이 타이핑한 것과 비슷한 신호를 받아들인다 (10.3) */
  function typeText(el, value) {
    try {
      el.focus({ preventScroll: true });
      if (typeof el.select === 'function') el.select();
      const ok = document.execCommand('insertText', false, value);
      if (!ok || (value === '' && el.value !== '')) setNativeValue(el, value);
      fire(el, 'change');
    } catch (_) {
      /* insertText 를 못 쓰는 칸 */
    }
    el.blur();
  }

  const digits = (s) => String(s).replace(/\D/g, '');
  const accepts = (el) => ['date', 'number', 'email', 'month', 'week', 'time'].includes(String(el.type || '').toLowerCase());

  /** 넣은 값과 지금 값이 같은지. 화면이 스스로 고쳐 쓰는 경우를 위해 숫자만 남겨서도 견준다 */
  function same(el, value) {
    const now = String(el.value);
    if (now === value) return true;
    const d = digits(value);
    return d.length > 0 && d === digits(now) && /^[\d\s\-().+]*$/.test(value) && /^[\d\s\-().+]*$/.test(now);
  }

  /**
   * ApplyItem 하나 넣기. 돌려주는 것: { ok, why } — why 는 실패 이유 또는 'became-empty'(틀린 값이 date·number 칸에서 빈 값이 됨).
   */
  function apply(el, item) {
    if (!el || !el.isConnected) return { ok: false, why: 'gone' };
    if (el.matches(':disabled')) return { ok: false, why: 'disabled' };
    if (item.action === 'setChecked') {
      const want = !!item.checked;
      if (el.checked !== want) {
        if (el.type === 'radio' && !want) {
          setNativeChecked(el, false);
          fire(el, 'input');
          fire(el, 'change');
        } else {
          el.click();
          if (el.checked !== want) {   // 화면이 누름을 막은 경우
            setNativeChecked(el, want);
            fire(el, 'input');
            fire(el, 'change');
          }
        }
      }
      return el.checked === want ? { ok: true } : { ok: false, why: 'rejected' };
    }
    const value = String(item.value == null ? '' : item.value);
    if (item.action === 'selectOption' || el.localName === 'select') {
      // 항목 번호로 고른다: "선택하세요"와 "직접입력"이 둘 다 value="" 인 select 에서도 맞는 항목을 고르려고 (설계서 0.4)
      let idx = Number.isInteger(item.index) ? item.index : -1;
      if (idx < 0 || idx >= el.options.length || el.options[idx].value !== value) idx = [...el.options].findIndex((o) => o.value === value);
      if (idx < 0) return { ok: false, why: 'no-option' };
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex').set.call(el, idx);
      fire(el, 'input');
      fire(el, 'change');
      return el.selectedIndex === idx ? { ok: true } : { ok: false, why: 'rejected' };
    }
    fillText(el, value);
    if (same(el, value)) return { ok: true };
    if (item.invalid && el.value === '' && accepts(el)) return { ok: true, why: 'became-empty' };
    typeText(el, value);
    if (same(el, value)) return { ok: true };
    if (item.invalid && el.value === '' && accepts(el)) return { ok: true, why: 'became-empty' };
    return { ok: false, why: 'rejected' };
  }

  globalThis.TvfFill = Object.freeze({ apply, setNativeValue });
})();
