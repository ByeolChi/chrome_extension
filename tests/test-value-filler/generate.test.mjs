// 테스트 값 채우기: 값 만들기 (test-value-filler/core/data.js, generate.js, 설계서 9장)
// 실행: 저장소 최상위에서 npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

await import('../../test-value-filler/core/text.js');
await import('../../test-value-filler/core/data.js');
await import('../../test-value-filler/core/generate.js');
await import('../../shared/redact-core.js');
const G = globalThis.TvfGenerate;
const D = globalThis.TvfData;
const RedactCore = globalThis.RedactCore;

const SETTINGS = { testPassword: 'Test1234!@', fixedEmail: null, plusTagging: true, fixedMobile: null, phoneMiddle: 'zeros' };
const NOW = new Date('2026-12-01T09:00:00+09:00');
/** 읽기 쉬운 고정 인물 (설계서 9.2 의 예시 값) */
const P = {
  familyName: '김', givenName: '서연', fullName: '김서연', romanFamily: 'kim', romanGiven: 'seoyeon',
  birth: { y: 1990, m: 3, d: 15 }, tag: 'k3f', username: 'seoyeon90k3f', email: 'seoyeon.kim90.k3f@example.com',
  mobile: '01000001234', postalCode: '04524', address1: '서울특별시 중구 세종대로 110', address2: '101동 1001호',
  company: '(주)한빛상사', bizNumber: '1248100998', password: 'Test1234!@'
};
let n = 0;
const f = (over = {}) => ({
  id: 'f' + (++n), tag: 'input', inputType: 'text', name: '', idAttr: '', autocomplete: '', label: '', placeholder: '', ariaLabel: '',
  title: '', nearbyText: '', required: false, readOnly: false, maxLength: null, minLength: null, pattern: null, min: null, max: null,
  step: null, inputMode: '', options: null, optionLabel: null, groupKey: null, isEmpty: true, order: n, formIndex: 0, ...over
});
const opt = (list) => list.map((x) => (typeof x === 'string' ? { value: x, text: x, disabled: false } : { disabled: false, ...x }));
const val = (type, field, part) => G.validValue({ id: field.id, type, source: 'dictionary', part }, field, P, SETTINGS);

test('9.3 사업자등록번호: 검산 예가 통과하고, 만든 번호 100개가 모두 통과(공용 코어 brnValid 도), 검증 숫자를 1 바꾸면 실패', () => {
  assert.equal(G.isValidBizNumber('124-81-00998'), true);
  assert.equal(G.bizCheckDigit([1, 2, 4, 8, 1, 0, 0, 9, 9]), 8);
  const rng = G.makeRng(42);
  for (let i = 0; i < 100; i++) {
    const b = G.makeBizNumber(rng);
    assert.match(b, /^[1-8]\d{2}81\d{5}$/);
    assert.equal(G.isValidBizNumber(b), true, b);
    assert.equal(RedactCore.brnValid(b), true, b);
    const broken = b.slice(0, 9) + ((Number(b[9]) + 1) % 10);
    assert.equal(G.isValidBizNumber(broken), false, broken);
  }
});

test('9.1 가상 인물: 씨앗이 같으면 같은 인물, 이메일·아이디가 이름에서 나옴, 휴대폰 010-0000-XXXX, 만 20~59세', () => {
  const a = G.makePersona(G.makeRng(7), SETTINGS, NOW);
  const b = G.makePersona(G.makeRng(7), SETTINGS, NOW);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, G.makePersona(G.makeRng(8), SETTINGS, NOW));
  const yy = String(a.birth.y).slice(2);
  assert.match(a.tag, /^[a-z0-9]{3}$/);
  assert.equal(a.fullName, a.familyName + a.givenName);
  assert.equal(a.username, `${a.romanGiven}${yy}${a.tag}`);
  assert.equal(a.email, `${a.romanGiven}.${a.romanFamily}${yy}.${a.tag}@example.com`);
  assert.match(a.mobile, /^0100000\d{4}$/);
  assert.ok(a.birth.y >= 2026 - 59 && a.birth.y <= 2026 - 21, String(a.birth.y));
  assert.ok(a.birth.m >= 1 && a.birth.m <= 12 && a.birth.d >= 1 && a.birth.d <= 28);
  assert.ok(D.ADDRESSES.some((x) => x.postalCode === a.postalCode && x.address === a.address1));
  assert.match(a.address2, /^10[1-9]동 \d{3,4}호$/);
  assert.ok(D.COMPANIES.includes(a.company));
  assert.equal(G.isValidBizNumber(a.bizNumber), true);
  assert.equal(a.password, 'Test1234!@');
  const r = G.makePersona(G.makeRng(9), { ...SETTINGS, phoneMiddle: 'random' }, NOW);
  assert.match(r.mobile, /^010[1-9]\d{7}$/);
});

test('9.1 겹치지 않는 값: 씨앗을 고정해 1,000명을 만들면 아이디와 이메일이 하나도 겹치지 않음', () => {
  const rng = G.makeRng(2026);
  const people = Array.from({ length: 1000 }, () => G.makePersona(rng, SETTINGS, NOW));
  assert.equal(new Set(people.map((p) => p.username)).size, 1000);
  assert.equal(new Set(people.map((p) => p.email)).size, 1000);
});

test('9.1 고정 이메일: +꼬리표는 @ 바로 앞에, 끄면 그대로. 고정 휴대폰은 숫자만', () => {
  const a = G.makePersona(G.makeRng(1), { ...SETTINGS, fixedEmail: 'me@gmail.com' }, NOW);
  assert.equal(a.email, `me+${a.tag}@gmail.com`);
  const b = G.makePersona(G.makeRng(1), { ...SETTINGS, fixedEmail: 'me@gmail.com', plusTagging: false }, NOW);
  assert.equal(b.email, 'me@gmail.com');
  const c = G.makePersona(G.makeRng(1), { ...SETTINGS, fixedMobile: '010-1234-5678' }, NOW);
  assert.equal(c.mobile, '01012345678');
});

test('9.7 자료 목록: 성씨 20, 이름 40(한글·로마자 짝), 주소 20쌍(우편번호 5자리), 회사명 20', () => {
  assert.equal(D.SURNAMES.length, 20);
  assert.equal(D.GIVEN_NAMES.length, 40);
  assert.equal(D.ADDRESSES.length, 20);
  assert.equal(D.COMPANIES.length, 20);
  for (const s of [...D.SURNAMES, ...D.GIVEN_NAMES]) assert.ok(/^[가-힣]+$/.test(s.ko) && /^[a-z]+$/.test(s.roman), JSON.stringify(s));
  for (const a of D.ADDRESSES) assert.match(a.postalCode, /^\d{5}$/);
  assert.equal(new Set(D.GIVEN_NAMES.map((x) => x.roman)).size, 40);
});

test('9.2 하이픈 규칙 (휴대폰, 사업자등록번호): pattern → 없이 낱말 → placeholder → 숫자 칸 → maxLength → 기본 없음', () => {
  const m = (over) => val('mobile', f(over)).value;
  assert.equal(m({ pattern: '\\d{3}-\\d{4}-\\d{4}' }), '010-0000-1234');
  assert.equal(m({ placeholder: '010-0000-0000' }), '010-0000-1234');
  assert.equal(m({ label: '휴대폰 (하이픈 없이)' }), '01000001234');
  assert.equal(m({ placeholder: "'-' 없이 숫자만 입력" }), '01000001234');
  assert.equal(m({ inputType: 'number' }), '01000001234');
  assert.equal(m({ inputMode: 'numeric' }), '01000001234');
  assert.equal(m({ maxLength: 11 }), '01000001234');
  assert.equal(m({ maxLength: 13 }), '010-0000-1234');
  assert.equal(m({}), '01000001234');
  assert.equal(val('bizNumber', f({ placeholder: '000-00-00000' })).value, '124-81-00998');
  assert.equal(val('bizNumber', f({ maxLength: 10 })).value, '1248100998');
});

test('9.2 나뉜 칸: 휴대폰 3·4·4(첫 칸 select 는 010), 사업자번호 3·2·5', () => {
  assert.equal(val('mobile', f(), { index: 1, count: 3 }).value, '0000');
  assert.equal(val('mobile', f(), { index: 2, count: 3 }).value, '1234');
  const s = val('mobile', f({ tag: 'select', inputType: 'select-one', options: opt(['선택', '011', '010']) }), { index: 0, count: 3 });
  assert.deepEqual([s.action, s.value], ['selectOption', '010']);
  assert.deepEqual([0, 1, 2].map((index) => val('bizNumber', f(), { index, count: 3 }).value), ['124', '81', '00998']);
});

test('9.2 날짜 형식 (생년월일): date 칸, YYYYMMDD·8자, YYMMDD·6자, 점, 빗금, 그 밖', () => {
  const b = (over) => val('birthDate', f(over)).value;
  assert.equal(b({ inputType: 'date' }), '1990-03-15');
  assert.equal(b({ placeholder: 'YYYYMMDD' }), '19900315');
  assert.equal(b({ maxLength: 8 }), '19900315');
  assert.equal(b({ placeholder: 'YYMMDD' }), '900315');
  assert.equal(b({ maxLength: 6 }), '900315');
  assert.equal(b({ placeholder: '1990.01.01' }), '1990.03.15');
  assert.equal(b({ placeholder: 'YYYY/MM/DD' }), '1990/03/15');
  assert.equal(b({}), '1990-03-15');
  assert.equal(val('birthMonth', f({ maxLength: 2 })).value, '03');
  assert.equal(val('birthDay', f()).value, '15');
  assert.equal(val('birthYear', f()).value, '1990');
  const month = val('birthMonth', f({ tag: 'select', inputType: 'select-one', options: opt([{ value: '', text: '월' }, { value: '02', text: '2월' }, { value: '03', text: '3월' }]) }));
  assert.deepEqual([month.action, month.value], ['selectOption', '03']);
});

test('9.2 숫자 규칙: min, max 만 있으면 1과 max 중 작은 값, 없으면 1, step, 금액은 10000', () => {
  const v = (over) => val('number', f({ inputType: 'number', ...over })).value;
  assert.equal(v({ min: '3' }), '3');
  assert.equal(v({ max: '0' }), '0');
  assert.equal(v({}), '1');
  assert.equal(v({ min: '1', max: '10' }), '1');
  assert.equal(v({ step: '5' }), '5');
  assert.equal(v({ label: '금액' }), '10000');
  assert.equal(v({ name: 'price', max: '5000' }), '5000');
});

test('9.2 칸에 맞추기: maxLength 로 자르기, 아이디 minLength·maxLength, 긴 글', () => {
  assert.equal(val('fullName', f({ maxLength: 2 })).value, '김서');
  assert.equal(val('address1', f({ maxLength: 10 })).value.length, 10);
  assert.equal(val('longText', f({ tag: 'textarea', inputType: 'textarea' })).value, '테스트 입력입니다. 자동으로 채운 값입니다.');
  assert.equal(val('longText', f({ tag: 'textarea', inputType: 'textarea', maxLength: 5 })).value.length, 5);
  assert.equal(val('username', f()).value, 'seoyeon90k3f');
  const longer = val('username', f({ minLength: 15 })).value;
  assert.equal(longer.length, 15);
  assert.ok(longer.startsWith('seoyeon90k3f'));
  const shorter = val('username', f({ maxLength: 8 })).value;
  assert.equal(shorter, 'seo90k3f');
  assert.equal(val('postalCode', f()).value, '04524');
  assert.equal(val('company', f()).value, '(주)한빛상사');
  assert.equal(val('emailLocal', f()).value, 'seoyeon.kim90.k3f');
  assert.equal(val('emailDomain', f()).value, 'example.com');
  assert.deepEqual(val('agreeRequired', f({ inputType: 'checkbox' })), { action: 'setChecked', checked: true });
  assert.equal(val('agreeOptional', f({ inputType: 'checkbox' })), null);
});

test('9.4 비밀번호: 칸 규칙(pattern, minLength, maxLength)에 맞는 후보를 차례로, 전부 안 맞으면 null', () => {
  assert.equal(G.choosePassword(f({ inputType: 'password' }), SETTINGS), 'Test1234!@');
  assert.equal(G.choosePassword(f({ pattern: '[A-Za-z0-9]{8,}' }), SETTINGS), 'Test1234ab');
  assert.equal(G.choosePassword(f({ minLength: 16 }), SETTINGS), 'Test1234!@Test1234!@');
  assert.equal(G.choosePassword(f({ pattern: '[a-z0-9]{8,}' }), SETTINGS), 'test12345678');
  assert.equal(G.choosePassword(f({ pattern: '\\d{4}' }), SETTINGS), null);
  assert.equal(G.choosePassword(f({ maxLength: 4 }), SETTINGS), null);
});

test('9.6 선택 칸: "선택하세요"·"--"·잠긴 항목은 건너뜀, 이메일 도메인은 example.com → 직접입력 → 첫 항목+경고', () => {
  const choice = val('choiceSelect', f({ tag: 'select', inputType: 'select-one', options: opt([{ value: '', text: '선택하세요' }, { value: 'x', text: '-- 고르세요 --' }, { value: 'a', text: 'A', disabled: true }, { value: 'b', text: 'B' }]) }));
  assert.deepEqual([choice.action, choice.value], ['selectOption', 'b']);
  const dom = (list) => val('emailDomain', f({ tag: 'select', inputType: 'select-one', options: opt(list) }));
  assert.equal(dom(['naver.com', 'example.com', '직접입력']).value, 'example.com');
  assert.equal(dom([{ value: '', text: '선택' }, 'naver.com', { value: 'self', text: '직접 입력' }]).value, 'self');
  const real = dom([{ value: '', text: '선택' }, 'naver.com', 'daum.net']);
  assert.equal(real.value, 'naver.com');
  assert.match(real.warning, /실제 메일 도메인/);
});

test('9.5 틀린 값: 종류마다 세 가지, 설명이 붙고, 대표 값이 설계서 표와 같음', () => {
  const inv = (type, variant, over = {}) => G.invalidValue({ id: 'x', type, source: 'dictionary' }, f(over), P, variant, SETTINGS, NOW);
  const types = ['fullName', 'familyName', 'givenName', 'email', 'emailLocal', 'emailDomain', 'mobile', 'birthDate', 'birthYear', 'birthMonth',
    'birthDay', 'postalCode', 'address1', 'address2', 'company', 'bizNumber', 'username', 'password', 'passwordConfirm', 'number', 'longText'];
  for (const t of types) for (const v of [0, 1, 2]) {
    const r = inv(t, v);
    assert.ok(r && r.action === 'setValue' && typeof r.value === 'string' && r.note, `${t} ${v}`);
  }
  assert.deepEqual([0, 1, 2].map((v) => inv('fullName', v).value), ['', '김123', '가'.repeat(51)]);
  assert.deepEqual([0, 1, 2].map((v) => inv('email', v).value), ['seoyeon@', 'seoyeon.example.com', '']);
  assert.equal(inv('mobile', 0).value, '010123456');
  assert.equal(inv('mobile', 0).note, '9자리');
  assert.equal(inv('mobile', 1).value, '010-abcd-1234');
  assert.equal(inv('birthDate', 0).value, '2027-01-01');
  assert.equal(inv('birthDate', 1).value, '1990-13-01');
  assert.equal(inv('birthDate', 2, { placeholder: 'YYYYMMDD' }).value, '19900230');
  const biz = inv('bizNumber', 0).value.replace(/\D/g, '');
  assert.equal(biz.length, 10);
  assert.equal(G.isValidBizNumber(biz), false);
  assert.equal(inv('bizNumber', 1).value.replace(/\D/g, '').length, 9);
  assert.deepEqual([0, 1, 2].map((v) => inv('username', v).value), ['ab', 'user name', '한글아이디']);
  assert.equal(inv('number', 0, { min: '1' }).value, '0');
  assert.equal(inv('number', 1, { max: '10' }).value, '11');
  assert.equal(inv('number', 0).value, '-1');
  assert.equal(inv('number', 1).value, '999999999999');
  assert.equal(inv('longText', 0).value.length, 5000);
  assert.equal(inv('postalCode', 0).value, '1234');
  assert.equal(inv('company', 2).value.length, 101);
  assert.equal(inv('address1', 1).value.length, 201);
  assert.equal(inv('passwordConfirm', 0).value === P.password, false);
  assert.deepEqual(inv('agreeRequired', 0, { inputType: 'checkbox' }), { action: 'setChecked', checked: false, note: '체크하지 않음' });
  const s = inv('choiceSelect', 0, { tag: 'select', inputType: 'select-one', options: opt([{ value: '', text: '선택하세요' }, 'A']) });
  assert.deepEqual([s.action, s.value], ['selectOption', '']);
  assert.equal(inv('choiceSelect', 0, { tag: 'select', inputType: 'select-one', options: opt(['A', 'B']) }), null);
});

test('9.5 나뉜 칸의 틀린 값: 휴대폰 9자리를 3·4·4 로 나눠 넣음, select 조각은 정상 값', () => {
  const part = (index, over = {}) => G.invalidValue({ id: 'x', type: 'mobile', source: 'group', part: { index, count: 3 } }, f(over), P, 0, SETTINGS, NOW);
  assert.deepEqual([0, 1, 2].map((i) => part(i).value), ['010', '1234', '56']);
  const sel = part(0, { tag: 'select', inputType: 'select-one', options: opt(['010', '011']) });
  assert.deepEqual([sel.action, sel.value], ['selectOption', '010']);
});

test('9.2 하이픈 규칙: pattern 이 있으면 하이픈을 넣은 값·뺀 값 가운데 pattern 에 맞는 것 (숫자 키패드용 [0-9]* 등)', () => {
  const m = (pattern) => val('mobile', f({ pattern })).value;
  assert.equal(m('[0-9]*'), '01000001234');
  assert.equal(m('[0-9]{10,11}'), '01000001234');
  assert.equal(m('01[0-9]{8,9}'), '01000001234');
  assert.equal(m('\\d{3}-\\d{4}-\\d{4}'), '010-0000-1234');
  assert.equal(m('[0-9-]{13}'), '010-0000-1234');
  assert.equal(val('bizNumber', f({ pattern: '[0-9]{10}' })).value, '1248100998');
  assert.equal(val('bizNumber', f({ pattern: '\\d{3}-\\d{2}-\\d{5}' })).value, '124-81-00998');
});

test('9.2 출생연도를 두 글자 칸에 넣으면 뒤 두 자리', () => {
  assert.equal(val('birthYear', f({ maxLength: 2 })).value, '90');
  assert.equal(val('birthYear', f({ maxLength: 4 })).value, '1990');
});

test('9.6 select 는 항목 번호(index)도 함께: 값이 같은 항목("선택하세요"·"직접입력" 모두 value="")에서도 직접입력을 고름', () => {
  const s = val('emailDomain', f({ tag: 'select', inputType: 'select-one', options: opt([{ value: '', text: '선택하세요' }, 'naver.com', { value: '', text: '직접입력' }]) }));
  assert.deepEqual([s.action, s.value, s.index], ['selectOption', '', 2]);
  const c = val('choiceSelect', f({ tag: 'select', inputType: 'select-one', options: opt([{ value: '', text: '선택' }, 'A']) }));
  assert.equal(c.index, 1);
  const inv = G.invalidValue({ id: 'x', type: 'choiceSelect', source: 'inputType' }, f({ tag: 'select', inputType: 'select-one', options: opt(['A', { value: '', text: '선택' }]) }), P, 0, SETTINGS, NOW);
  assert.equal(inv.index, 1);
});

test('9.5 비밀번호 틀린 값 2(정상 비밀번호, 확인 칸만 다름)는 짝으로만 뜻이 있다고 표시 (pairOnly)', () => {
  const pw = (v) => G.invalidValue({ id: 'x', type: 'password', source: 'inputType' }, f({ inputType: 'password' }), P, v, SETTINGS, NOW);
  assert.equal(pw(1).pairOnly, true);
  assert.equal(pw(0).pairOnly, undefined);
  assert.equal(pw(2).pairOnly, undefined);
});
