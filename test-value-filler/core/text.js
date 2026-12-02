/* 테스트 값 채우기 — 글자 다듬기 (설계서 7.2, 7.4, 8.4)
 *
 * 화면과 무관한 순수 계산. export 없이 globalThis.TvfText 하나만 만든다.
 * 그래서 백그라운드(importScripts), 페이지 안 코드(executeScript files), 단위 시험(import)이 같은 파일을 부른다.
 */
(() => {
  'use strict';

  /**
   * 칸 이름·라벨 같은 글자를 대조하기 좋게 바꾼다 (8.4).
   *  - compact: 소문자로 바꾸고 공백을 모두 지운 글자. 한국어 낱말이 "들어 있는지" 볼 때 쓴다.
   *  - tokens:  붙여 쓴 영어(userName)와 숫자 꼬리표(tel1)를 떼어 낸 조각들과, 조각을 모두 붙인 글자.
   *             영어 낱말은 토큰과 "똑같은지"로 본다 (name 이 username 안에서 걸리지 않게).
   */
  function prepare(text) {
    const s = String(text == null ? '' : text);
    const spaced = s
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')      // HPNo → HP No
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')          // userName → user Name
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')                // dtl_addr, user[pw], a.b-c, (consent) — 글자·숫자 말고는 모두 띄어 씀
      .replace(/([a-z])(\d)/g, '$1 $2')                // tel1 → tel 1
      .replace(/(\d)([a-z])/g, '$1 $2');
    const parts = spaced.split(/\s+/).filter(Boolean);
    const tokens = new Set(parts);
    if (parts.length) tokens.add(parts.join(''));
    return { compact: s.toLowerCase().replace(/\s+/g, ''), tokens };
  }

  /** 찾은 라벨 글자 다듬기 (7.2): 줄바꿈→공백, *·:·(필수)·[필수]·필수 제거, 앞뒤 공백, 80자 */
  function cleanLabel(text) {
    return String(text == null ? '' : text)
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/[(\[]\s*필수\s*[)\]]/g, ' ')
      .replace(/필수/g, ' ')
      .replace(/[*:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  }

  /** 이웃한 두 칸 사이의 글자가 구분 기호뿐인지 (7.4): -, @, ., /, 년, 월, 일, 공백이고, 공백을 뺀 길이가 2자 이하 */
  function isSeparatorText(text) {
    const t = String(text == null ? '' : text).replace(/\s+/g, '');
    return t.length <= 2 && /^[-@./년월일]*$/.test(t);
  }

  globalThis.TvfText = Object.freeze({ prepare, cleanLabel, isSeparatorText });
})();
