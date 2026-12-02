// 테스트 값 채우기: 칸 종류 판정 (test-value-filler/core/classify.js, 설계서 8장)
// 실행: 저장소 최상위에서 npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

await import('../../test-value-filler/core/text.js');
await import('../../test-value-filler/core/classify.js');
const C = globalThis.TvfClassify;

let n = 0;
/** 6.2 의 FieldInfo. 빠진 칸은 "라벨 없는 빈 글자 칸" */
const f = (over = {}) => {
  n += 1;
  return {
    id: 'f' + n, tag: 'input', inputType: 'text', name: '', idAttr: '', autocomplete: '', label: '', placeholder: '',
    ariaLabel: '', title: '', nearbyText: '', required: false, readOnly: false, maxLength: null, minLength: null,
    pattern: null, min: null, max: null, step: null, inputMode: '', options: null, optionLabel: null, groupKey: null,
    isEmpty: true, order: n, formIndex: 0, ...over
  };
};
const one = (over) => C.classifyFields([f(over)])[0];
const typeOf = (over) => one(over).type;
const types = (fields) => C.classifyFields(fields).map((c) => c.type);
const sel = (opts, over = {}) => f({ tag: 'select', inputType: 'select-one', options: opts.map((t) => ({ value: t, text: t, disabled: false })), ...over });

test('11.7 E4 한국어 라벨 20개가 규칙만으로 기대하는 종류가 됨', () => {
  const cases = {
    '이름': 'fullName', '성명': 'fullName', '휴대폰 번호': 'mobile', '연락처': 'mobile', '이메일': 'email',
    '생년월일': 'birthDate', '주소': 'address1', '상세주소': 'address2', '우편번호': 'postalCode', '회사명': 'company',
    '상호': 'company', '사업자등록번호': 'bizNumber', '아이디': 'username', '비밀번호': 'password',
    '비밀번호 확인': 'passwordConfirm', '대표자명': 'fullName', '담당자 연락처': 'mobile', '수령인': 'fullName',
    '배송 요청사항': 'longText', '인증번호': 'unknown'
  };
  for (const [label, want] of Object.entries(cases)) assert.equal(typeOf({ label }), want, label);
});

test('11.7 E5 칸 이름 20개가 규칙만으로 기대하는 종류가 됨', () => {
  const cases = {
    usr_nm: 'fullName', mbr_nm: 'fullName', hp_no: 'mobile', mbtlnum: 'mobile', telno: 'mobile', bizrno: 'bizNumber',
    brno: 'bizNumber', cmpny_nm: 'company', corp_name: 'company', zip: 'postalCode', addr1: 'address1',
    dtl_addr: 'address2', brthdy: 'birthDate', dob: 'birthDate', login_id: 'username', user_pw: 'password',
    pw_confirm: 'passwordConfirm', email_addr: 'email', memo: 'longText', fld_23: 'unknown'
  };
  for (const [name, want] of Object.entries(cases)) assert.equal(typeOf({ name }), want, name);
});

test('8.2 autocomplete 가 가장 먼저 (구역 낱말이 앞에 붙어도), on·off·빈 값은 다음 단계로', () => {
  const cases = {
    name: 'fullName', 'given-name': 'givenName', 'family-name': 'familyName', email: 'email', username: 'username',
    'new-password': 'password', 'current-password': 'password', tel: 'mobile', 'tel-national': 'mobile', bday: 'birthDate',
    'postal-code': 'postalCode', 'street-address': 'address1', 'address-line1': 'address1', 'address-line2': 'address2',
    organization: 'company', 'shipping postal-code': 'postalCode', 'section-a billing tel': 'mobile'
  };
  for (const [autocomplete, want] of Object.entries(cases)) {
    const c = one({ autocomplete, label: '메모' });
    assert.equal(c.type, want, autocomplete);
    assert.equal(c.source, 'autocomplete', autocomplete);
  }
  assert.equal(typeOf({ autocomplete: 'off', label: '이메일' }), 'email');
  assert.equal(typeOf({ autocomplete: 'on', name: 'zipcode' }), 'postalCode');
  for (const [ac, want] of [['bday-year', 'birthYear'], ['bday-month', 'birthMonth'], ['bday-day', 'birthDay']]) {
    assert.equal(C.classifyFields([sel(['1990', '1991'], { autocomplete: ac })])[0].type, want, ac);
  }
});

test('8.2 type: email·password 는 바로, tel·number·textarea 는 사전 먼저, date 는 생년월일일 때만', () => {
  assert.equal(typeOf({ inputType: 'email', label: '아이디' }), 'email');
  assert.equal(typeOf({ inputType: 'password' }), 'password');
  assert.equal(one({ inputType: 'password' }).source, 'inputType');
  assert.equal(typeOf({ inputType: 'tel', label: '우편번호' }), 'postalCode');
  assert.equal(typeOf({ inputType: 'tel' }), 'mobile');
  assert.equal(typeOf({ inputType: 'number', label: '사업자등록번호' }), 'bizNumber');
  assert.equal(typeOf({ inputType: 'number' }), 'number');
  assert.equal(typeOf({ inputType: 'number', label: '수량' }), 'number');
  assert.equal(typeOf({ inputType: 'date', label: '생년월일' }), 'birthDate');
  assert.equal(typeOf({ inputType: 'date', label: '방문 날짜' }), 'unknown');
  assert.equal(typeOf({ tag: 'textarea', inputType: 'textarea' }), 'longText');
  assert.equal(typeOf({ tag: 'textarea', inputType: 'textarea', label: '주소' }), 'address1');
});

test('8.7 건드리지 않는 칸: 인증·주민등록번호·결제 수단·할인 코드·검색은 다른 단서가 있어도 unknown', () => {
  const guarded = [
    { label: '인증번호' }, { label: '보안문자 입력' }, { name: 'otp' }, { name: 'captcha_text' }, { autocomplete: 'one-time-code' },
    { label: '주민등록번호' }, { name: 'jumin1' }, { name: 'rrn' }, { label: '외국인등록번호' },
    { label: '카드번호' }, { name: 'cvc' }, { autocomplete: 'cc-number' }, { label: '환불 계좌' },
    { label: '쿠폰 번호' }, { name: 'promo_code' }, { placeholder: '추천인 아이디' },
    { label: '검색어' }, { name: 'keyword' }, { name: 'query' },
    { label: '인증번호', autocomplete: 'tel', inputType: 'tel' }
  ];
  for (const g of guarded) assert.equal(typeOf(g), 'unknown', JSON.stringify(g));
});

test('8.3 사람 이름이 아닌 "이름"은 fullName 이 아님 (상품 이름, productName, Product name)', () => {
  assert.equal(typeOf({ label: '상품 이름' }), 'unknown');
  assert.equal(typeOf({ name: 'productName' }), 'unknown');
  assert.equal(typeOf({ label: 'Product name' }), 'unknown');
  assert.equal(typeOf({ name: 'file_nm' }), 'unknown');
  assert.equal(typeOf({ label: '예금주 이름' }), 'fullName');
});

test('8.3 userName: 라벨이 "이름"이면 fullName, 라벨이 없으면 username', () => {
  assert.equal(typeOf({ label: '이름', name: 'userName' }), 'fullName');
  assert.equal(typeOf({ name: 'userName' }), 'username');
});

test('8.5 점수: 2점 미만이면 unknown, 같으면 표의 위쪽이 이김', () => {
  assert.equal(typeOf({ nearbyText: '이메일' }), 'unknown');                 // 1점
  assert.equal(typeOf({ nearbyText: '이메일', placeholder: 'abc@d.com 형식' }), 'unknown');
  assert.equal(typeOf({ placeholder: '이메일' }), 'email');                  // 2점
  assert.equal(typeOf({ label: '이메일 주소' }), 'email');
  assert.equal(typeOf({ label: '이메일 도메인' }), 'emailDomain');
  assert.equal(one({ label: '이메일' }).source, 'dictionary');
  assert.equal(typeOf({ label: '성' }), 'familyName');                        // 라벨 전체가 "성"일 때만
  assert.equal(typeOf({ label: '성별' }), 'unknown');
  assert.equal(typeOf({ label: 'First name' }), 'givenName');
  assert.equal(typeOf({ label: 'Last name' }), 'familyName');
});

test('8.6 비밀번호 확인: 한 form 에 둘이면 뒤의 것, 셋이면 마지막만 (form 마다 따로)', () => {
  assert.deepEqual(types([f({ inputType: 'password' }), f({ inputType: 'password' })]), ['password', 'passwordConfirm']);
  assert.deepEqual(types([f({ inputType: 'password' }), f({ inputType: 'password' }), f({ inputType: 'password' })]), ['password', 'password', 'passwordConfirm']);
  assert.deepEqual(types([f({ inputType: 'password', formIndex: 0 }), f({ inputType: 'password', formIndex: 1 })]), ['password', 'password']);
  assert.deepEqual(types([f({ inputType: 'password' }), f({ inputType: 'password', label: '비밀번호 확인' })]), ['password', 'passwordConfirm']);
});

test('8.6 성과 이름: 한 form 에 성이 있으면 이웃한 이름 칸은 givenName', () => {
  assert.deepEqual(types([f({ label: '성' }), f({ label: '이름' })]), ['familyName', 'givenName']);
  assert.deepEqual(types([f({ label: '이름' }), f({ label: '아이디' })]), ['fullName', 'username']);
});

test('8.6 나뉜 칸: 휴대폰 3칸(첫 칸 select)·사업자번호 3칸·생년월일 3칸·이메일 2칸과 3칸', () => {
  const g = 'split:0:1';
  const phone = C.classifyFields([sel(['010', '011'], { groupKey: g, label: '휴대폰' }), f({ groupKey: g, maxLength: 4 }), f({ groupKey: g, maxLength: 4 })]);
  assert.deepEqual(phone.map((c) => c.type), ['mobile', 'mobile', 'mobile']);
  assert.deepEqual(phone.map((c) => c.part), [{ index: 0, count: 3 }, { index: 1, count: 3 }, { index: 2, count: 3 }]);
  assert.equal(phone[1].source, 'group');

  const biz = C.classifyFields([f({ groupKey: 'split:0:7', name: 'bizrno1' }), f({ groupKey: 'split:0:7', name: 'bizrno2' }), f({ groupKey: 'split:0:7', name: 'bizrno3' })]);
  assert.deepEqual(biz.map((c) => c.type), ['bizNumber', 'bizNumber', 'bizNumber']);
  assert.deepEqual(biz.map((c) => c.part.index), [0, 1, 2]);

  const birth = types([sel(['1990'], { groupKey: 'split:0:9', label: '생년월일' }), sel(['1'], { groupKey: 'split:0:9' }), sel(['1'], { groupKey: 'split:0:9' })]);
  assert.deepEqual(birth, ['birthYear', 'birthMonth', 'birthDay']);

  const mail2 = types([f({ groupKey: 'split:0:12', label: '이메일' }), sel(['naver.com', '직접입력'], { groupKey: 'split:0:12' })]);
  assert.deepEqual(mail2, ['emailLocal', 'emailDomain']);

  const mail3 = types([f({ groupKey: 'split:0:20', label: '이메일' }), f({ groupKey: 'split:0:20' }), sel(['gmail.com', '직접입력'], { groupKey: 'split:0:20' })]);
  assert.deepEqual(mail3, ['emailLocal', 'emailDomain', 'emailDomain']);
});

test('8.6 나뉜 칸: 칸 수가 안 맞거나 다른 종류가 섞이면 묶지 않음', () => {
  assert.deepEqual(types([f({ groupKey: 'split:0:30', label: '휴대폰' }), f({ groupKey: 'split:0:30' })]), ['mobile', 'unknown']);
  assert.deepEqual(types([f({ groupKey: 'split:0:40', placeholder: '이름' }), f({ groupKey: 'split:0:40', placeholder: '이메일' })]), ['fullName', 'email']);
});

test('8.6 라디오는 묶음 하나가 choiceRadio, 체크는 동의 낱말로 필수·선택, 전체 동의는 unknown', () => {
  assert.deepEqual(types([f({ inputType: 'radio', groupKey: 'radio:0:g', optionLabel: '여성' }), f({ inputType: 'radio', groupKey: 'radio:0:g', optionLabel: '남성' })]), ['choiceRadio', 'choiceRadio']);
  const cb = (optionLabel, over = {}) => typeOf({ inputType: 'checkbox', optionLabel, ...over });
  assert.equal(cb('이용약관 동의'), 'agreeRequired');
  assert.equal(cb('개인정보 수집 및 이용 동의'), 'agreeRequired');
  assert.equal(cb('[선택] 마케팅 정보 수신 동의'), 'agreeOptional');
  assert.equal(cb('I agree to the Terms of Service'), 'agreeRequired');
  assert.equal(cb('Subscribe to newsletter (consent)'), 'agreeOptional');
  assert.equal(cb('전체 동의'), 'unknown');
  assert.equal(cb('약관에 모두 동의합니다'), 'unknown');
  assert.equal(cb('로그인 상태 유지'), 'unknown');
  assert.equal(cb('만 14세 이상입니다'), 'agreeRequired');
  assert.equal(cb('개인 정보 확인', { required: true }), 'agreeRequired');
});

test('8.6 select: 사전이 구체적인 종류면 그대로, 이메일이면 도메인, 아니면 choiceSelect', () => {
  assert.equal(C.classifyFields([sel(['A', 'B'], { label: '가입 경로' })])[0].type, 'choiceSelect');
  assert.equal(C.classifyFields([sel(['1990'], { label: '출생연도' })])[0].type, 'birthYear');
  assert.equal(C.classifyFields([sel(['naver.com', '직접입력'], { label: '이메일' })])[0].type, 'emailDomain');
  assert.equal(C.classifyFields([sel(['SKT', 'KT'], { label: '휴대폰' })])[0].type, 'choiceSelect');
  assert.equal(C.classifyFields([sel(['신한', '국민'], { label: '은행' })])[0].type, 'choiceSelect');
});

test('8.8 모양 검사: 종류와 칸 모양이 안 맞으면 unknown', () => {
  assert.equal(typeOf({ inputType: 'email', autocomplete: 'tel' }), 'email');   // autocomplete 가 모양에 안 맞으면 type 으로 (0.4)
  assert.equal(typeOf({ inputType: 'number', label: '이메일' }), 'unknown');
  assert.equal(typeOf({ inputType: 'url', label: '홈페이지 주소' }), 'unknown');
  assert.equal(typeOf({ inputType: 'checkbox', optionLabel: '이메일' }), 'unknown');
  assert.equal(typeOf({ inputType: 'tel', label: '휴대폰' }), 'mobile');
  assert.equal(typeOf({ inputType: 'date', autocomplete: 'bday' }), 'birthDate');
  assert.equal(typeOf({ tag: 'textarea', inputType: 'textarea', label: '이메일' }), 'unknown');
});

test('결과는 칸마다 하나, 칸 순서 그대로, 칸의 값은 다루지 않음', () => {
  const fields = [f({ label: '이름' }), f({ label: '이메일' }), f({ label: '???' })];
  const r = C.classifyFields(fields);
  assert.deepEqual(r.map((c) => c.id), fields.map((x) => x.id));
  assert.equal(r[2].source, null);
});

test('8.7 건드리지 않는 칸은 guarded 로 표시 (모르는 칸과 구별해 테두리·"모름" 목록에서 뺌)', () => {
  const r = C.classifyFields([f({ label: '인증번호' }), f({ label: '업태' }), f({ label: '이름' })]);
  assert.deepEqual(r.map((c) => !!c.guarded), [true, false, false]);
  assert.deepEqual(r.map((c) => c.type), ['unknown', 'unknown', 'fullName']);
});

test('8.6 필수(required) 동의는 선택 낱말이 있어도 필수 — "[필수] 서비스 이용 알림 수신 동의"', () => {
  assert.equal(typeOf({ inputType: 'checkbox', optionLabel: '서비스 이용 알림 수신 동의', required: true }), 'agreeRequired');
});

test('8.2 autocomplete 의 종류가 칸 모양에 안 맞으면 type·사전으로 넘어감 (type=email·autocomplete=username → email)', () => {
  assert.equal(typeOf({ inputType: 'email', autocomplete: 'username' }), 'email');
  assert.equal(typeOf({ inputType: 'tel', autocomplete: 'username', label: '휴대폰' }), 'mobile');
  assert.equal(typeOf({ inputType: 'text', autocomplete: 'username' }), 'username');
});

test('8.6 이메일 낱말이 든 select 는 항목이 도메인 꼴이거나 직접입력이 있을 때만 도메인', () => {
  assert.equal(C.classifyFields([sel(['동의', '거부'], { label: '이메일 수신 여부' })])[0].type, 'choiceSelect');
  assert.equal(C.classifyFields([sel(['naver.com', 'gmail.com'], { label: '이메일' })])[0].type, 'emailDomain');
});
