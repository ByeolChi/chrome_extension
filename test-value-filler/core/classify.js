/* 테스트 값 채우기 — 칸 종류 판정 (설계서 8장)
 *
 * 화면과 무관한 순수 계산. FieldInfo 목록(6.2)을 받아 칸마다 Classification(6.3)을 돌려준다.
 * 판정 순서(8.1): 건드리지 않는 칸 → 입력 형식 표시(autocomplete, type) → 낱말 사전 → 묶음 → 모양 검사.
 * 첫 버전에는 AI 단계가 없다(설계서 0.4).
 * 칸의 값은 받지도 다루지도 않는다. globalThis.TvfClassify 하나만 만든다. core/text.js 를 먼저 불러야 한다.
 */
(() => {
  'use strict';
  const T = globalThis.TvfText;

  /* 8.3 낱말 사전. 위쪽이 더 구체적인 종류이고, 점수가 같으면 위쪽이 이긴다.
     ko: 공백을 지운 글자 안에 "들어 있으면" 걸림. en: 토큰과 "똑같으면" 걸림. koExact: 라벨 전체가 그 글자일 때만. */
  const DICTIONARY = Object.freeze([
    { type: 'passwordConfirm', ko: ['비밀번호확인', '비밀번호재입력', '비번확인', '패스워드확인', '암호확인'], en: ['passwordconfirm', 'confirmpassword', 'password2', 'repassword', 'pwconfirm', 'pwchk', 'pwd2'] },
    { type: 'password', ko: ['비밀번호', '비번', '패스워드', '암호'], en: ['password', 'passwd', 'pwd', 'pw', 'userpw'] },
    { type: 'username', ko: ['아이디', '로그인아이디', '회원아이디', '사용자아이디'], en: ['userid', 'username', 'loginid', 'login', 'uid', 'memberid', 'mbrid'] },
    { type: 'bizNumber', ko: ['사업자등록번호', '사업자번호', '사업자등록'], en: ['bizno', 'biznum', 'bizrno', 'brno', 'brn', 'businessnumber', 'bizregno', 'corpno'] },
    { type: 'company', ko: ['회사명', '상호', '상호명', '법인명', '업체명', '사업자명', '기관명', '소속', '회사이름', '업체이름', '법인이름'], en: ['company', 'companyname', 'corp', 'corpname', 'organization', 'org', 'bizname', 'cmpny', 'cmpnynm'] },
    { type: 'emailDomain', ko: ['도메인', '메일도메인'], en: ['emaildomain', 'domain'] },
    { type: 'email', ko: ['이메일', '전자우편', '메일주소', '메일'], en: ['email', 'mail', 'emailaddr', 'emailaddress'] },
    { type: 'postalCode', ko: ['우편번호', '우편'], en: ['zip', 'zipcode', 'postcode', 'postal', 'postalcode', 'zonecode'] },
    { type: 'address2', ko: ['상세주소', '나머지주소'], koExact: ['상세'], en: ['address2', 'addr2', 'addressdetail', 'detailaddress', 'addrdetail', 'dtladdr'] },
    { type: 'address1', ko: ['주소', '도로명주소', '기본주소', '배송지'], en: ['address', 'addr', 'address1', 'addr1', 'roadaddress', 'street'] },
    { type: 'mobile', ko: ['휴대폰', '핸드폰', '휴대전화', '연락처', '전화번호', '전화', '모바일'], en: ['mobile', 'phone', 'tel', 'hp', 'cell', 'cellphone', 'phonenumber', 'telno', 'mobileno', 'hpno', 'mbtlnum'] },
    { type: 'birthYear', ko: ['출생연도', '태어난해'], en: ['birthyear', 'byear'] },
    { type: 'birthDate', ko: ['생년월일', '생일', '출생'], en: ['birth', 'birthday', 'birthdate', 'dob', 'brthdy', 'bday'] },
    { type: 'familyName', ko: [], koExact: ['성'], en: ['lastname', 'familyname', 'surname', 'lname'] },
    { type: 'givenName', ko: [], en: ['firstname', 'givenname', 'fname'] },
    { type: 'fullName', ko: ['이름', '성명', '성함', '실명', '예금주', '수령인', '받는분', '받는사람', '주문자', '대표자', '담당자'], en: ['name', 'fullname', 'realname', 'nm', 'usernm', 'mbrnm', 'custnm'] },
    { type: 'number', ko: ['금액', '가격', '수량', '인원', '개수', '나이'], en: ['amount', 'price', 'qty', 'quantity', 'count', 'age'] },
    { type: 'longText', ko: ['내용', '메모', '요청사항', '문의', '소개', '비고'], en: ['message', 'content', 'memo', 'comment', 'note', 'description', 'bio'] }
  ].map((e) => Object.freeze({ koExact: [], ...e })));

  /* 사람 이름이 아닌 "이름" (8.3): 이 낱말이 함께 나오면 fullName 의 이름·name·nm 은 걸리지 않은 것으로 친다 */
  const NOT_PERSON_KO = ['상품', '제품', '파일', '프로젝트', '팀', '매장', '은행', '행사', '회사', '업체'];
  const NOT_PERSON_EN = ['product', 'prod', 'prd', 'item', 'goods', 'file', 'project', 'team', 'group', 'store', 'shop', 'bank', 'event', 'class', 'nick', 'company'];
  const GENERIC_NAME = new Set(['이름', 'name', 'nm']);

  /* 8.7 건드리지 않는 칸 */
  const GUARD_KO = ['인증번호', '인증코드', '보안문자', '자동입력방지', '주민', '주민등록', '외국인등록', '카드번호', '카드', '유효기간', '계좌', '쿠폰', '추천인', '프로모션', '검색', '검색어'];
  const GUARD_EN = ['otp', 'verification', 'captcha', 'jumin', 'rrn', 'ssn', 'resident', 'cardnumber', 'ccnumber', 'cvc', 'cvv', 'bankaccount', 'coupon', 'referral', 'promo', 'search', 'query', 'keyword'];

  /* 8.2 autocomplete */
  const AUTOCOMPLETE = Object.freeze({
    name: 'fullName', 'given-name': 'givenName', 'family-name': 'familyName', email: 'email', username: 'username',
    'new-password': 'password', 'current-password': 'password', tel: 'mobile', 'tel-national': 'mobile',
    bday: 'birthDate', 'bday-year': 'birthYear', 'bday-month': 'birthMonth', 'bday-day': 'birthDay',
    'postal-code': 'postalCode', 'street-address': 'address1', 'address-line1': 'address1', 'address-line2': 'address2',
    organization: 'company'
  });

  /* 8.6 동의 체크 */
  const AGREE_KO = ['동의', '약관', '개인정보', '14세'];
  const AGREE_EN = ['agree', 'terms', 'consent', 'privacy'];
  const OPTIONAL_KO = ['선택', '마케팅', '광고', '수신', '이벤트', '혜택'];
  const OPTIONAL_EN = ['optional', 'marketing', 'newsletter'];
  const ALL_KO = ['전체동의', '모두동의', '전체약관', '전체선택'];
  const ALL_EN = ['agreeall', 'allagree', 'checkall', 'selectall'];

  /* 8.6 나뉜 칸: 종류 묶음별 칸 수와, 묶음 안 칸이 따로 받은 판정으로 허용하는 것 */
  const SPLIT = {
    mobile: { counts: [3], ok: new Set(['mobile', 'number', 'unknown', 'choiceSelect']) },
    bizNumber: { counts: [3], ok: new Set(['bizNumber', 'number', 'unknown']) },
    birth: { counts: [3], ok: new Set(['birthDate', 'birthYear', 'birthMonth', 'birthDay', 'number', 'unknown', 'choiceSelect']) },
    email: { counts: [2, 3], ok: new Set(['email', 'emailLocal', 'emailDomain', 'unknown', 'choiceSelect']) }
  };
  const KIND_OF = {
    mobile: 'mobile', bizNumber: 'bizNumber', birthDate: 'birth', birthYear: 'birth', birthMonth: 'birth', birthDay: 'birth',
    email: 'email', emailLocal: 'email', emailDomain: 'email'
  };

  /* 8.8 글자로 넣는 종류 */
  const TEXT_TYPES = new Set(['fullName', 'familyName', 'givenName', 'email', 'emailLocal', 'emailDomain', 'mobile', 'birthDate',
    'birthYear', 'birthMonth', 'birthDay', 'postalCode', 'address1', 'address2', 'company', 'bizNumber', 'username', 'password',
    'passwordConfirm', 'number', 'longText']);
  const SELECT_TYPES = new Set(['choiceSelect', 'birthYear', 'birthMonth', 'birthDay', 'emailDomain']);
  const NUMERIC_TYPES = ['number', 'mobile', 'bizNumber', 'postalCode', 'birthDate', 'birthYear', 'birthMonth', 'birthDay'];

  const kindOfField = (field) => (field.tag === 'select' ? 'select' : field.tag === 'textarea' ? 'textarea' : String(field.inputType || 'text').toLowerCase() || 'text');
  /* "이메일 수신 여부: 동의/거부" 같은 select 를 도메인으로 보지 않도록, 항목이 도메인 꼴이거나 "직접입력"이 있을 때만 (설계서 0.4) */
  const DOMAIN_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
  const looksLikeDomainSelect = (field) => (field.options || []).some((o) => DOMAIN_RE.test(String(o.value || '').trim()) || DOMAIN_RE.test(String(o.text || '').trim()) || /직접\s*입력|direct/i.test(o.text || ''));
  const hasAny = (p, ko, en) => ko.some((w) => p.compact.includes(w)) || en.some((w) => p.tokens.has(w));
  const prepAll = (texts) => texts.filter((t) => t).map((t) => T.prepare(t));
  const acTokens = (ac) => String(ac || '').toLowerCase().trim().split(/\s+/).filter(Boolean);

  /** autocomplete 에서 종류: 구역 낱말(section-*, shipping, billing …)이 앞에 붙어도 뒤에서부터 찾는다 */
  function autocompleteType(ac) {
    const toks = acTokens(ac);
    for (let i = toks.length - 1; i >= 0; i--) if (AUTOCOMPLETE[toks[i]]) return AUTOCOMPLETE[toks[i]];
    return null;
  }

  /** 8.7 건드리지 않는 칸인지 */
  function guarded(field) {
    const toks = acTokens(field.autocomplete);
    if (toks.includes('one-time-code') || toks.some((t) => t.startsWith('cc-'))) return true;
    return prepAll([field.label, field.name, field.idAttr, field.placeholder, field.ariaLabel, field.title]).some((p) => hasAny(p, GUARD_KO, GUARD_EN));
  }

  function matches(entry, p, isLabel) {
    const notPerson = entry.type === 'fullName' && hasAny(p, NOT_PERSON_KO, NOT_PERSON_EN);
    for (const w of entry.ko) if (!(notPerson && GENERIC_NAME.has(w)) && p.compact.includes(w)) return true;
    if (isLabel && entry.koExact.includes(p.compact)) return true;
    for (const w of entry.en) if (!(notPerson && GENERIC_NAME.has(w)) && p.tokens.has(w)) return true;
    return false;
  }

  /* 8.5 점수: 한 종류 안에서 같은 곳은 한 번만 센다 */
  const SOURCES = [
    { pts: 3, label: true, texts: (fd) => [fd.label] },
    { pts: 2, texts: (fd) => [fd.name, fd.idAttr] },
    { pts: 2, texts: (fd) => [fd.placeholder] },
    { pts: 2, texts: (fd) => [fd.ariaLabel, fd.title] },
    { pts: 1, texts: (fd) => [fd.nearbyText] }
  ];

  /** 종류별 점수 (Map). 진단·시험용으로도 내보낸다 */
  function scoreField(field) {
    const scores = new Map();
    for (const src of SOURCES) {
      const preps = prepAll(src.texts(field));
      if (!preps.length) continue;
      for (const entry of DICTIONARY) {
        if (preps.some((p) => matches(entry, p, !!src.label))) scores.set(entry.type, (scores.get(entry.type) || 0) + src.pts);
      }
    }
    return scores;
  }

  /** 낱말 사전으로 고른 종류. 최고 점수가 2점 미만이면 null, 같으면 사전의 위쪽 */
  function dictionaryType(field) {
    const scores = scoreField(field);
    let best = null;
    let bestScore = 1;
    for (const entry of DICTIONARY) {
      const s = scores.get(entry.type) || 0;
      if (s > bestScore) { best = entry.type; bestScore = s; }
    }
    return best;
  }

  /** 8.6 체크: 동의 낱말이 있으면 필수, 그 안에 선택 낱말이 있으면 선택. 전체 동의는 unknown */
  function agreeType(field) {
    const own = prepAll([field.optionLabel || field.label]);
    const all = prepAll([field.optionLabel, field.label, field.name, field.idAttr, field.ariaLabel, field.title]);
    if (own.concat(prepAll([field.name, field.idAttr])).some((p) => hasAny(p, ALL_KO, ALL_EN))) return null;
    // 필수 표시(required 속성, 또는 페이지 안 코드가 라벨의 "필수"를 보고 켠 required)는 선택 낱말("수신" 등)보다 앞선다 (설계서 0.4)
    if (field.required) return 'agreeRequired';
    if (!all.some((p) => hasAny(p, AGREE_KO, AGREE_EN))) return null;
    return own.concat(prepAll([field.name, field.idAttr])).some((p) => hasAny(p, OPTIONAL_KO, OPTIONAL_EN)) ? 'agreeOptional' : 'agreeRequired';
  }

  const UNKNOWN = (locked) => ({ type: 'unknown', source: null, locked: !!locked });

  /** 8.2~8.5: 칸 하나만 보고 정하는 종류 */
  function baseType(field) {
    if (guarded(field)) return UNKNOWN(true);
    const kind = kindOfField(field);
    if (kind === 'radio') return { type: 'choiceRadio', source: 'inputType' };
    if (kind === 'checkbox') {
      const t = agreeType(field);
      return t ? { type: t, source: 'group' } : UNKNOWN();
    }
    // autocomplete 의 종류가 칸 모양에 안 맞으면(type=email 에 username 등) 다음 단계로 넘어간다 (설계서 0.4)
    const ac = autocompleteType(field.autocomplete);
    if (ac && shapeAllows(field, ac)) return { type: ac, source: 'autocomplete' };
    if (kind === 'email') return { type: 'email', source: 'inputType' };
    if (kind === 'password') return { type: 'password', source: 'inputType' };
    const dict = dictionaryType(field);
    const byDict = dict ? { type: dict, source: 'dictionary' } : null;
    if (kind === 'tel') return byDict || { type: 'mobile', source: 'inputType' };
    if (kind === 'number') return byDict || { type: 'number', source: 'inputType' };
    if (kind === 'date') return dict === 'birthDate' ? byDict : UNKNOWN();
    if (kind === 'textarea') return byDict || { type: 'longText', source: 'inputType' };
    return byDict || UNKNOWN();
  }

  /** 8.8 종류와 칸 모양이 맞는지 */
  function shapeAllows(field, type, part) {
    if (type === 'unknown') return true;
    const kind = kindOfField(field);
    switch (kind) {
      case 'select': return SELECT_TYPES.has(type) || (type === 'mobile' && !!part && part.index === 0);
      case 'textarea': return type === 'longText' || type === 'address1' || type === 'address2';
      case 'text': return TEXT_TYPES.has(type);
      case 'email': return type === 'email' || type === 'emailLocal';
      case 'tel': return NUMERIC_TYPES.includes(type);
      case 'password': return type === 'password' || type === 'passwordConfirm';
      case 'number': return NUMERIC_TYPES.includes(type);
      case 'date': return type === 'birthDate';
      case 'checkbox': return type === 'agreeRequired' || type === 'agreeOptional';
      case 'radio': return type === 'choiceRadio';
      default: return false;
    }
  }

  const byForm = (fields) => {
    const m = new Map();
    fields.forEach((fd, i) => {
      const k = fd.formIndex == null ? -1 : fd.formIndex;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(i);
    });
    for (const list of m.values()) list.sort((a, b) => fields[a].order - fields[b].order);
    return m;
  };

  /** 8.6 묶음 처리. res[i] 를 고친다 */
  function applyGroups(fields, res) {
    const forms = byForm(fields);

    // 비밀번호 확인: 한 form 에 password 가 둘이면 뒤의 것, 셋 이상이면 마지막 것만
    for (const list of forms.values()) {
      if (list.some((i) => res[i].type === 'passwordConfirm')) continue;
      const pw = list.filter((i) => res[i].type === 'password');
      if (pw.length >= 2) res[pw[pw.length - 1]] = { type: 'passwordConfirm', source: 'group' };
    }

    // 성과 이름: 성 칸의 이웃한 이름 칸은 givenName
    for (const list of forms.values()) {
      list.forEach((i, k) => {
        if (res[i].type !== 'familyName') return;
        for (const j of [list[k - 1], list[k + 1]]) if (j !== undefined && res[j].type === 'fullName') res[j] = { type: 'givenName', source: 'group' };
      });
    }

    // 나뉜 칸
    const groups = new Map();
    fields.forEach((fd, i) => {
      if (fd.groupKey && String(fd.groupKey).startsWith('split:')) {
        if (!groups.has(fd.groupKey)) groups.set(fd.groupKey, []);
        groups.get(fd.groupKey).push(i);
      }
    });
    for (const members of groups.values()) {
      members.sort((a, b) => fields[a].order - fields[b].order);
      if (members.some((i) => res[i].locked)) continue;
      const kinds = new Set(members.map((i) => KIND_OF[res[i].type]).filter(Boolean));
      if (kinds.size !== 1) continue;
      const kind = [...kinds][0];
      const rule = SPLIT[kind];
      if (!rule.counts.includes(members.length) || !members.every((i) => rule.ok.has(res[i].type))) continue;
      const count = members.length;
      members.forEach((i, index) => {
        if (kind === 'mobile' || kind === 'bizNumber') res[i] = { type: kind, source: 'group', part: { index, count } };
        else if (kind === 'birth') res[i] = { type: ['birthYear', 'birthMonth', 'birthDay'][index], source: 'group' };
        else res[i] = { type: index === 0 ? 'emailLocal' : 'emailDomain', source: 'group' };
      });
    }

    // 라디오: 묶음 하나가 choiceRadio. 묶음 안에 건드리지 않는 칸이 하나라도 있으면 묶음 전체를 건드리지 않는다
    const radios = new Map();
    fields.forEach((fd, i) => {
      if (kindOfField(fd) !== 'radio') return;
      const k = fd.groupKey || 'radio-alone:' + fd.id;
      if (!radios.has(k)) radios.set(k, []);
      radios.get(k).push(i);
    });
    for (const members of radios.values()) {
      const locked = members.some((i) => res[i].locked);
      for (const i of members) res[i] = locked ? UNKNOWN(true) : { type: 'choiceRadio', source: 'group' };
    }

    // select: 구체적인 종류면 그대로, 이메일은 항목이 도메인 꼴이거나 "직접입력"이 있을 때만 도메인, 아니면 choiceSelect
    fields.forEach((fd, i) => {
      if (kindOfField(fd) !== 'select' || res[i].locked) return;
      const r = res[i];
      if (SELECT_TYPES.has(r.type) || (r.type === 'mobile' && r.part && r.part.index === 0)) return;
      if (r.type === 'email' && looksLikeDomainSelect(fd)) res[i] = { type: 'emailDomain', source: r.source };
      else res[i] = { type: 'choiceSelect', source: 'inputType' };
    });
  }

  /**
   * FieldInfo 목록 → Classification 목록 (칸 순서 그대로).
   * @returns {{id:string, type:string, source:(string|null), part?:{index:number, count:number}, guarded?:true}[]}
   */
  function classifyFields(fields) {
    const list = Array.isArray(fields) ? fields : [];
    const res = list.map(baseType);
    applyGroups(list, res);
    return list.map((fd, i) => {
      const r = res[i];
      const ok = shapeAllows(fd, r.type, r.part);
      const out = { id: fd.id, type: ok ? r.type : 'unknown', source: ok && r.type !== 'unknown' ? r.source : null };
      if (ok && r.part) out.part = r.part;
      if (r.locked) out.guarded = true;  // 8.7 건드리지 않는 칸 (모르는 칸과 구별)
      return out;
    });
  }

  globalThis.TvfClassify = Object.freeze({ DICTIONARY, classifyFields, scoreField, dictionaryType, guarded, shapeAllows, autocompleteType });
})();
