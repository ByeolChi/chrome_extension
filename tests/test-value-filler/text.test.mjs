// 테스트 값 채우기: 글자 다듬기 (test-value-filler/core/text.js, 설계서 7.2·7.4·8.4)
// 실행: 저장소 최상위에서 npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

await import('../../test-value-filler/core/text.js');
const T = globalThis.TvfText;

const toks = (s) => [...T.prepare(s).tokens].sort();

test('붙여 쓴 영어를 떼고, 조각과 조각을 모두 붙인 글자를 함께 토큰으로 (8.4)', () => {
  assert.deepEqual(toks('userName'), ['name', 'user', 'username']);
  assert.deepEqual(toks('tel1'), ['1', 'tel', 'tel1']);
  assert.deepEqual(toks('dtl_addr'), ['addr', 'dtl', 'dtladdr']);
  assert.deepEqual(toks('user[pw]'), ['pw', 'user', 'userpw']);
  assert.deepEqual(toks('HPNo'), ['hp', 'hpno', 'no']);
  assert.deepEqual(toks('member.email-addr'), ['addr', 'email', 'member', 'memberemailaddr']);
});

test('한국어는 공백을 모두 지운 글자(compact)로 대조할 수 있게 함 (8.4)', () => {
  const p = T.prepare('휴대폰 번호');
  assert.equal(p.compact, '휴대폰번호');
  assert.ok(p.tokens.has('휴대폰') && p.tokens.has('번호') && p.tokens.has('휴대폰번호'));
  assert.equal(T.prepare('').compact, '');
  assert.equal(T.prepare(null).tokens.size, 0);
});

test('라벨 다듬기: 줄바꿈→공백, 앞뒤 공백, *·:·(필수)·[필수]·필수 제거, 80자 (7.2)', () => {
  assert.equal(T.cleanLabel('* 이름 (필수):'), '이름');
  assert.equal(T.cleanLabel('이메일\n주소'), '이메일 주소');
  assert.equal(T.cleanLabel('필수 아이디'), '아이디');
  assert.equal(T.cleanLabel('  휴대폰 번호 *  '), '휴대폰 번호');
  assert.equal(T.cleanLabel('[필수] 이용약관 동의'), '이용약관 동의');
  assert.equal(T.cleanLabel('[선택] 마케팅 수신 동의'), '[선택] 마케팅 수신 동의');
  assert.equal(T.cleanLabel('가'.repeat(100)).length, 80);
  assert.equal(T.cleanLabel(undefined), '');
});

test('나뉜 칸 사이 글자가 구분 기호뿐인지: -, @, ., /, 년, 월, 일, 공백이고 2자 이하 (7.4)', () => {
  for (const s of ['', ' ', ' - ', '-', '@', '.', '/', '년', '월', '일', ' 년 ']) assert.equal(T.isSeparatorText(s), true, JSON.stringify(s));
  for (const s of ['이메일', '---', '@ 선택', '휴대폰', 'x']) assert.equal(T.isSeparatorText(s), false, JSON.stringify(s));
});
