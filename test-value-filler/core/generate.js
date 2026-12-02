/* 테스트 값 채우기 — 값 만들기 (설계서 9장)
 *
 * 화면과 무관한 순수 계산: 가상 인물(9.1), 종류별 정상 값과 칸 형식 맞추기(9.2), 사업자등록번호(9.3),
 * 비밀번호(9.4), 틀린 값(9.5), 선택 칸(9.6). 무작위 함수는 바깥에서 넣어 주므로 시험에서는 결과가 고정된다.
 * 반환하는 "넣을 것"은 { action: 'setValue'|'selectOption'|'setChecked'|'none', value?, checked?, note?, warning? }.
 * globalThis.TvfGenerate 하나만 만든다. core/text.js, core/data.js 를 먼저 불러야 한다.
 */
(() => {
  'use strict';
  const T = globalThis.TvfText;
  const D = globalThis.TvfData;

  const DEFAULT_PASSWORD = 'Test1234!@';
  const LONG_TEXT = '테스트 입력입니다. 자동으로 채운 값입니다.';
  const TAG_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

  /* ---------------------------------------------------------------- 무작위 */

  /** 씨앗이 같으면 늘 같은 수열을 내는 무작위 함수 (mulberry32). 0 이상 1 미만 */
  function makeRng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** 실제로 쓰는 무작위 함수 (crypto) */
  function randomRng() {
    const buf = new Uint32Array(1);
    return () => {
      globalThis.crypto.getRandomValues(buf);
      return buf[0] / 4294967296;
    };
  }

  const randInt = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
  const pick = (rng, list) => list[Math.floor(rng() * list.length)];
  const digitsOf = (s) => String(s == null ? '' : s).replace(/\D/g, '');

  /* ---------------------------------------------------------------- 9.3 사업자등록번호 */

  const BIZ_WEIGHTS = [1, 3, 7, 1, 3, 7, 1, 3, 5];

  /** 앞 9자리(숫자 배열)로 마지막 검증 숫자를 계산한다 */
  function bizCheckDigit(first9) {
    let sum = 0;
    for (let i = 0; i < 9; i++) sum += first9[i] * BIZ_WEIGHTS[i];
    sum += Math.floor((first9[8] * 5) / 10);
    return (10 - (sum % 10)) % 10;
  }

  /** 10자리가 검증식을 통과하는지 본다. 하이픈은 무시한다 */
  function isValidBizNumber(s) {
    const d = digitsOf(s).split('').map(Number);
    return d.length === 10 && bizCheckDigit(d.slice(0, 9)) === d[9];
  }

  /** 검증식을 통과하는 가짜 번호. 앞 3자리 100~899, 가운데 81(법인 꼴, 형식만 맞추면 됨) */
  function makeBizNumber(rng) {
    const first9 = [randInt(rng, 1, 8), randInt(rng, 0, 9), randInt(rng, 0, 9), 8, 1, randInt(rng, 0, 9), randInt(rng, 0, 9), randInt(rng, 0, 9), randInt(rng, 0, 9)];
    return [...first9, bizCheckDigit(first9)].join('');
  }

  /* ---------------------------------------------------------------- 9.1 가상 인물 */

  /**
   * 가상 인물 한 명 (6.4). 생년은 만 20~59세가 되는 해, 날은 1~28일.
   * 아이디 = 로마자 이름 + 출생연도 뒤 두 자리 + 꼬리표 3자, 이메일 = 이름.성+두 자리.꼬리표@example.com
   */
  function makePersona(rng, settings = {}, now = new Date()) {
    const fam = pick(rng, D.SURNAMES);
    const giv = pick(rng, D.GIVEN_NAMES);
    const nowY = now.getFullYear();
    const birth = { y: randInt(rng, nowY - 59, nowY - 21), m: randInt(rng, 1, 12), d: randInt(rng, 1, 28) };
    let tag = '';
    for (let i = 0; i < 3; i++) tag += TAG_CHARS[Math.floor(rng() * TAG_CHARS.length)];
    const yy = String(birth.y).slice(2);

    let email = `${giv.roman}.${fam.roman}${yy}.${tag}@example.com`;
    const fixed = String(settings.fixedEmail || '').trim();
    if (fixed && fixed.includes('@')) {
      const at = fixed.lastIndexOf('@');
      email = settings.plusTagging === false ? fixed : `${fixed.slice(0, at)}+${tag}${fixed.slice(at)}`;
    }

    const middle = settings.phoneMiddle === 'random' ? String(randInt(rng, 1000, 9999)) : '0000';
    const last = String(randInt(rng, 0, 9999)).padStart(4, '0');
    const fixedMobile = digitsOf(settings.fixedMobile);
    const mobile = fixedMobile.length >= 10 ? fixedMobile : `010${middle}${last}`;

    const place = pick(rng, D.ADDRESSES);
    const address2 = `${randInt(rng, 101, 109)}동 ${randInt(rng, 1, 20)}${String(randInt(rng, 1, 4)).padStart(2, '0')}호`;
    const company = pick(rng, D.COMPANIES);
    const bizNumber = makeBizNumber(rng);

    return {
      familyName: fam.ko, givenName: giv.ko, fullName: fam.ko + giv.ko, romanFamily: fam.roman, romanGiven: giv.roman,
      birth, tag, username: `${giv.roman}${yy}${tag}`, email, mobile,
      postalCode: place.postalCode, address1: place.address, address2, company, bizNumber,
      password: settings.testPassword || DEFAULT_PASSWORD
    };
  }

  /* ---------------------------------------------------------------- 9.2 칸 형식 맞추기 */

  const fieldKind = (field) => (field.tag === 'select' ? 'select' : field.tag === 'textarea' ? 'textarea' : String(field.inputType || 'text').toLowerCase());
  const maxLen = (field) => (field.maxLength != null && field.maxLength >= 0 ? field.maxLength : null);
  const clip = (field, v) => {
    const m = maxLen(field);
    return m == null ? v : v.slice(0, m);
  };
  const setValue = (field, v) => ({ action: 'setValue', value: clip(field, String(v)) });
  const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

  /* 하이픈을 빼라는 말 (따옴표·괄호·공백을 지운 소문자 글자에서 찾는다) */
  const NO_HYPHEN = ['-없이', '하이픈없이', '숫자만', '-제외', '하이픈제외', 'withouthyphen', 'digitsonly', 'numbersonly'];

  /** 칸의 pattern 을 브라우저처럼 전체 일치로 (v 플래그, 안 되면 u). 해석할 수 없으면 null */
  function compilePattern(pattern) {
    for (const flags of ['v', 'u']) {
      try { return new RegExp(`^(?:${pattern})$`, flags); } catch (_) { /* 다음 플래그 */ }
    }
    return null;
  }

  /**
   * 하이픈 규칙 (9.2). 하이픈을 넣은 값을 쓸지(true) 뺀 값을 쓸지(false). 위에서부터 처음 맞는 것:
   * pattern 이 둘 중 하나만 받으면 그것, 빼라는 말 → 뺌, placeholder 에 '-' → 넣음, number 칸·숫자 키패드 → 뺌,
   * maxLength 가 숫자만의 길이 → 뺌 / 하이픈 포함 길이 → 넣음, 그 밖 → 뺌.
   * (설계서 0.4: pattern 은 '-' 가 들었는지가 아니라 실제로 맞춰 본다 — [0-9]* 의 '-' 는 범위라서.
   *  빼라는 말을 placeholder 의 '-' 보다 먼저 본다 — "'-' 없이 입력" 같은 안내에도 '-' 가 들어 있어서)
   */
  function wantsHyphen(field, plain, hyphened) {
    if (field.pattern) {
      const re = compilePattern(field.pattern);
      if (re) {
        const a = re.test(plain);
        const b = re.test(hyphened);
        if (a !== b) return b;
      } else if (String(field.pattern).includes('-')) {
        return true;
      }
    }
    const texts = [field.label, field.placeholder, field.nearbyText].map((s) => String(s || '').toLowerCase().replace(/['"`‘’“”()[\]\s]/g, ''));
    if (texts.some((t) => NO_HYPHEN.some((w) => t.includes(w)))) return false;
    if (String(field.placeholder || '').includes('-')) return true;
    if (fieldKind(field) === 'number' || String(field.inputMode || '').toLowerCase() === 'numeric') return false;
    if (maxLen(field) === plain.length) return false;
    if (maxLen(field) === hyphened.length) return true;
    return false;
  }

  const mobileParts = (d) => (d.length === 10 ? [d.slice(0, 3), d.slice(3, 6), d.slice(6)] : [d.slice(0, 3), d.slice(3, 7), d.slice(7)]);
  const bizParts = (d) => [d.slice(0, 3), d.slice(3, 5), d.slice(5)];

  /** 날짜 형식 (9.2): date 칸은 ISO, 글자 칸은 placeholder·maxLength 로 */
  function dateFormat(field) {
    if (fieldKind(field) === 'date') return 'iso';
    const ph = String(field.placeholder || '').replace(/\s/g, '');
    if (/^y{4}m{2}d{2}$/i.test(ph) || /^\D*\d{8}\D*$/.test(ph) || maxLen(field) === 8) return 'ymd8';
    if (/^y{2}m{2}d{2}$/i.test(ph) || /^\D*\d{6}\D*$/.test(ph) || maxLen(field) === 6) return 'ymd6';
    if (ph.includes('.')) return 'dot';
    if (ph.includes('/')) return 'slash';
    return 'iso';
  }

  function formatDate(y, m, d, fmt) {
    const yyyy = String(y).padStart(4, '0');
    const mm = String(m).padStart(2, '0');
    const dd = String(d).padStart(2, '0');
    switch (fmt) {
      case 'ymd8': return yyyy + mm + dd;
      case 'ymd6': return yyyy.slice(2) + mm + dd;
      case 'dot': return `${yyyy}.${mm}.${dd}`;
      case 'slash': return `${yyyy}/${mm}/${dd}`;
      default: return `${yyyy}-${mm}-${dd}`;
    }
  }

  const MONEY_KO = ['금액', '가격'];
  const MONEY_EN = ['price', 'amount'];
  const isMoney = (field) => [field.label, field.name, field.idAttr, field.placeholder].filter(Boolean).map((s) => T.prepare(s))
    .some((p) => MONEY_KO.some((w) => p.compact.includes(w)) || MONEY_EN.some((w) => p.tokens.has(w)));

  /** 숫자 규칙 (9.2): min 이 있으면 min, max 만 있으면 1과 max 중 작은 값, 둘 다 없으면 1. step 의 배수. 금액은 10000 */
  function numberValue(field) {
    const min = num(field.min);
    const max = num(field.max);
    const step = num(field.step);
    let v;
    if (isMoney(field)) v = min != null && min > 10000 ? min : 10000;
    else if (min != null) v = min;
    else if (max != null) v = Math.min(1, max);
    else v = 1;
    if (step != null && step > 0) {
      const base = min != null ? min : 0;
      v = base + Math.ceil((v - base) / step) * step;
      if (max != null && v > max) v -= step;
    }
    if (max != null && v > max) v = max;
    return String(v);
  }

  /** 아이디: minLength 보다 짧으면 숫자를 붙이고, maxLength 보다 길면 이름 쪽을 줄인다(출생연도·꼬리표는 남김) */
  function usernameFor(field, persona) {
    let u = persona.username;
    const m = maxLen(field);
    if (m != null && u.length > m) {
      const tail = String(persona.birth.y).slice(2) + persona.tag;
      u = (persona.romanGiven.slice(0, Math.max(1, m - tail.length)) + tail).slice(0, m);
    }
    const min = num(field.minLength);
    for (let i = 1; min != null && u.length < min; i = (i % 9) + 1) u += String(i);
    return u;
  }

  /* ---------------------------------------------------------------- 9.4 비밀번호 */

  function fitsField(v, field) {
    const min = num(field.minLength);
    const m = maxLen(field);
    if (min != null && v.length < min) return false;
    if (m != null && v.length > m) return false;
    if (field.pattern) {
      const re = compilePattern(field.pattern);
      if (re && !re.test(v)) return false;
    }
    return true;
  }

  /** 테스트 비밀번호부터 차례로: 특수문자 뺀 것, 더 긴 것, 숫자와 소문자만. 전부 안 맞으면 null */
  function choosePassword(field, settings = {}) {
    const pw = settings.testPassword || DEFAULT_PASSWORD;
    for (const c of [pw, 'Test1234ab', 'Test1234!@Test1234!@', 'test12345678']) if (fitsField(c, field)) return c;
    return null;
  }

  /* ---------------------------------------------------------------- 9.6 선택 칸 */

  /* 항목마다 번호(index)를 붙여 둔다: 값이 같은 항목("선택하세요"와 "직접입력"이 모두 value="")도 구별해 고르기 위해 (설계서 0.4) */
  const DIRECT_RE = /직접\s*입력|직접|direct|self|custom/i;
  const opts = (field) => (Array.isArray(field.options) ? field.options.map((o, index) => ({ ...o, index })) : []);
  const isPlaceholderOption = (o) => (o.value === '' && !DIRECT_RE.test(o.text || '')) || /^\s*(선택|--)/.test(o.text || '');
  const firstChoice = (field) => opts(field).find((o) => !o.disabled && !isPlaceholderOption(o)) || null;
  const placeholderOption = (field) => opts(field).find((o) => !o.disabled && isPlaceholderOption(o)) || null;
  const select = (o) => ({ action: 'selectOption', value: o.value, index: o.index });

  /** 숫자로 맞는 항목: "3", "03", "3월" 을 모두 같은 것으로 본다 */
  function optionByNumber(field, n) {
    return opts(field).find((o) => !o.disabled && [o.value, o.text].some((s) => digitsOf(s) !== '' && Number(digitsOf(s)) === n)) || null;
  }

  function choiceSelectValue(field) {
    const o = firstChoice(field);
    return o ? select(o) : null;
  }

  function emailDomainSelect(field, domain) {
    const list = opts(field).filter((o) => !o.disabled);
    const same = list.find((o) => [o.value, o.text].some((s) => String(s || '').trim().toLowerCase() === domain));
    if (same) return select(same);
    const direct = list.find((o) => DIRECT_RE.test(o.text || '') || DIRECT_RE.test(o.value || ''));
    if (direct) return select(direct);
    const first = firstChoice(field);
    return first ? { ...select(first), warning: '실제 메일 도메인이 선택됨, 제출 전 확인' } : null;
  }

  /* ---------------------------------------------------------------- 9.2 정상 값 */

  /**
   * 정상 값 (9.2, 9.6). cls 는 6.3 의 Classification. 넣을 것이 없으면 null.
   * 비밀번호 규칙을 못 맞추면 { action: 'none', warning }.
   */
  function validValue(cls, field, persona, settings = {}) {
    const type = cls.type;
    const part = cls.part || null;
    const isSelect = fieldKind(field) === 'select';
    const [local, domain] = [persona.email.slice(0, persona.email.lastIndexOf('@')), persona.email.slice(persona.email.lastIndexOf('@') + 1).toLowerCase()];
    switch (type) {
      case 'fullName': return setValue(field, persona.fullName);
      case 'familyName': return setValue(field, persona.familyName);
      case 'givenName': return setValue(field, persona.givenName);
      case 'email': return setValue(field, persona.email);
      case 'emailLocal': return setValue(field, local);
      case 'emailDomain': return isSelect ? emailDomainSelect(field, domain) : setValue(field, domain);
      case 'mobile': {
        const d = digitsOf(persona.mobile);
        if (part) {
          const piece = mobileParts(d)[part.index] || '';
          if (isSelect) {
            const o = opts(field).find((x) => !x.disabled && [x.value, x.text].some((s) => digitsOf(s) === piece));
            return o ? select(o) : choiceSelectValue(field);
          }
          return setValue(field, piece);
        }
        const hyphened = mobileParts(d).join('-');
        return setValue(field, wantsHyphen(field, d, hyphened) ? hyphened : d);
      }
      case 'birthDate': return setValue(field, formatDate(persona.birth.y, persona.birth.m, persona.birth.d, dateFormat(field)));
      case 'birthYear':
      case 'birthMonth':
      case 'birthDay': {
        const n = type === 'birthYear' ? persona.birth.y : type === 'birthMonth' ? persona.birth.m : persona.birth.d;
        if (isSelect) {
          const o = optionByNumber(field, n);
          return o ? select(o) : choiceSelectValue(field);
        }
        if (maxLen(field) === 2) return setValue(field, type === 'birthYear' ? String(n).slice(-2) : String(n).padStart(2, '0'));
        return setValue(field, String(n));
      }
      case 'postalCode': return setValue(field, persona.postalCode);
      case 'address1': return setValue(field, persona.address1);
      case 'address2': return setValue(field, persona.address2);
      case 'company': return setValue(field, persona.company);
      case 'bizNumber': {
        const d = digitsOf(persona.bizNumber);
        if (part) return setValue(field, bizParts(d)[part.index] || '');
        const hyphened = bizParts(d).join('-');
        return setValue(field, wantsHyphen(field, d, hyphened) ? hyphened : d);
      }
      case 'username': return { action: 'setValue', value: usernameFor(field, persona) };
      case 'password':
      case 'passwordConfirm': {
        const pw = choosePassword(field, settings);
        return pw == null ? { action: 'none', warning: '비밀번호 규칙을 맞추지 못함' } : { action: 'setValue', value: pw };
      }
      case 'number': return { action: 'setValue', value: numberValue(field) };
      case 'longText': return setValue(field, LONG_TEXT);
      case 'choiceSelect': return choiceSelectValue(field);
      case 'choiceRadio': return { action: 'setChecked', checked: true };
      case 'agreeRequired': return { action: 'setChecked', checked: true };
      default: return null;  // agreeOptional 은 그대로 둔다, unknown 은 건드리지 않는다
    }
  }

  /* ---------------------------------------------------------------- 9.5 틀린 값 */

  const rep = (s, n) => s.repeat(Math.ceil(n / s.length)).slice(0, n);
  const NAME_BAD = [['', '빈 값'], ['김123', '숫자 섞임'], [rep('가', 51), '한글 51자']];
  const ADDRESS_BAD = [['', '빈 값'], [rep('가', 201), '201자'], ['!@#$%^&*', '특수문자만']];

  /** 종류별 틀린 값 세 가지 [값, 설명] */
  function badList(type, field, persona, settings, now) {
    const r = persona.romanGiven;
    const fmt = dateFormat(field);
    const pw = choosePassword(field, settings) || settings.testPassword || DEFAULT_PASSWORD;
    switch (type) {
      case 'fullName': case 'familyName': case 'givenName': return NAME_BAD;
      case 'email': return [[`${r}@`, '@ 뒤가 없음'], [`${r}.example.com`, '@ 없음'], ['', '빈 값']];
      case 'emailLocal': return [['', '빈 값'], [`${r.slice(0, 3)} ${r.slice(3)}`, '공백이 든 값'], ['서연', '한글']];
      case 'emailDomain': return [['', '빈 값'], ['example', '점 없음'], ['exa mple.com', '공백이 든 값']];
      case 'mobile': return [['010123456', '9자리'], ['010-abcd-1234', '글자 섞임'], ['', '빈 값']];
      case 'birthDate': return [[formatDate(now.getFullYear() + 1, 1, 1, fmt), '내년 날짜'], [formatDate(persona.birth.y, 13, 1, fmt), '없는 달(13월)'], [formatDate(persona.birth.y, 2, 30, fmt), '없는 날(2월 30일)']];
      case 'birthYear': return [['3000', '3000년'], ['', '빈 값'], ['가', '글자']];
      case 'birthMonth': return [['13', '13월'], ['', '빈 값'], ['가', '글자']];
      case 'birthDay': return [['32', '32일'], ['', '빈 값'], ['가', '글자']];
      case 'postalCode': return [['1234', '4자리'], ['abcde', '글자'], ['', '빈 값']];
      case 'address1': case 'address2': return ADDRESS_BAD;
      case 'company': return [['', '빈 값'], ['!!!', '특수문자만'], [rep('가', 101), '101자']];
      case 'bizNumber': {
        const d = digitsOf(persona.bizNumber);
        const broken = d.slice(0, 9) + ((Number(d[9]) + 1) % 10);
        const first = wantsHyphen(field, broken, bizParts(broken).join('-')) ? bizParts(broken).join('-') : broken;
        return [[first, '검증 숫자가 틀림'], [d.slice(0, 9), '9자리'], [d.slice(0, 5) + 'ab' + d.slice(7), '글자 섞임']];
      }
      case 'username': return [['ab', '2자'], ['user name', '공백'], ['한글아이디', '한글']];
      case 'password': return [['1234', '짧은 값(확인 칸도 1234)'], [pw, '정상 비밀번호(확인 칸만 다름)'], ['', '빈 값']];
      case 'passwordConfirm': return [['1234', '짧은 값'], [pw + '9', '비밀번호와 다름'], ['', '빈 값']];
      case 'number': {
        const min = num(field.min);
        const max = num(field.max);
        return [[String(min != null ? min - 1 : -1), min != null ? 'min보다 1 작음' : '음수'], [String(max != null ? max + 1 : 999999999999), max != null ? 'max보다 1 큼' : '아주 큰 수'], ['', '빈 값']];
      }
      case 'longText': return [[rep('테스트 ', 5000), '5,000자'], ['<b>굵게</b> <i>기울임</i> &amp; 😀👍', '태그와 이모지'], ['', '빈 값']];
      default: return null;
    }
  }

  /**
   * 틀린 값 (9.5). variant 는 0, 1, 2 (설계서 표의 "틀린 값 1~3"). 만들 수 없으면 null.
   * 나뉜 칸은 묶음 전체의 틀린 값을 칸 길이대로 나눠 넣고, select 조각은 정상 값을 둔다.
   */
  function invalidValue(cls, field, persona, variant, settings = {}, now = new Date()) {
    const type = cls.type;
    const v = ((Number(variant) % 3) + 3) % 3;
    const kind = fieldKind(field);
    if (type === 'agreeRequired' || type === 'agreeOptional') return { action: 'setChecked', checked: false, note: '체크하지 않음' };
    if (type === 'choiceRadio') return { action: 'setChecked', checked: false, note: '선택 안 함' };
    if (kind === 'select' || type === 'choiceSelect') {
      if (cls.part) {
        const ok = validValue(cls, field, persona, settings);
        return ok ? { ...ok, note: '' } : null;
      }
      const o = placeholderOption(field);
      return o ? { ...select(o), note: '선택 안 함' } : null;
    }
    const list = badList(type, field, persona, settings, now);
    if (!list) return null;
    const [value, note] = list[v];
    // 비밀번호 틀린 값 2 는 "정상 비밀번호 + 다른 확인 값" 짝이라, 비밀번호 칸 하나만 바꾸는 곳(한 칸, 다음 칸)에서는 틀린 값이 아니다
    if (type === 'password' && v === 1) return { action: 'setValue', value, note, pairOnly: true };
    if (cls.part && (type === 'mobile' || type === 'bizNumber')) {
      const flat = value.replace(/-/g, '');
      const lens = type === 'mobile' ? [3, 4, 4] : [3, 2, 5];
      const start = lens.slice(0, cls.part.index).reduce((a, b) => a + b, 0);
      return { action: 'setValue', value: flat.slice(start, start + lens[cls.part.index]), note };
    }
    return { action: 'setValue', value, note };
  }

  globalThis.TvfGenerate = Object.freeze({
    DEFAULT_PASSWORD, LONG_TEXT, makeRng, randomRng, makePersona, bizCheckDigit, isValidBizNumber, makeBizNumber,
    wantsHyphen, dateFormat, formatDate, numberValue, choosePassword, validValue, invalidValue, firstChoice, placeholderOption
  });
})();
