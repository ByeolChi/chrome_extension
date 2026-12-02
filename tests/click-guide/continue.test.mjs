// ClickGuide 이어서 녹화(click-guide/src/common/continue.js)의 순수 함수
//  - 단계 종류(stepKind)와 다시 녹화할 수 있는 단계(canRerecord)
//  - 녹화할 화면 주소 고르기(continueUrl)
//  - 녹화를 끝낼 때 새 단계 배치(arrangeContinued): 맨 끝에·이 단계 뒤에·이 단계 다시 녹화
//  - 다시 녹화한 단계에 남길 글(replacementPatch)
// 실제 녹화·편집기 새로 고침은 브라우저 시험(tests/e2e/click-guide/continue.mjs)이 확인한다.
// 실행: 저장소 최상위에서 npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

const C = await import(new URL('../../click-guide/src/common/continue.js', import.meta.url).href);

const A = 'https://app.example.com';
/* 단계 하나. index 가 순서, 빠진 칸은 클릭 단계의 기본값 */
const st = (id, index, over = {}) => ({
  id, index, type: 'click', url: `${A}/p${index}`, el: { tag: 'button', label: id }, shotId: 'shot_' + id,
  title: id + ' 클릭', description: id + ' 설명', edited: false, ...over
});
// 같은 화면(/form)의 '이름' 입력란
const field = (id, index, type, over = {}) => st(id, index, { type, url: `${A}/form`, el: { tag: 'input', type: 'text', selector: '#name', label: '이름' }, ...over });
const ids = (list) => list.map((s) => s.id);

test('단계 종류: 클릭·값(입력·목록)·이동·그 밖(메모·받은 화면). type 이 없는 예전 단계는 클릭', () => {
  assert.equal(C.stepKind({ type: 'click' }), 'click');
  assert.equal(C.stepKind({}), 'click');
  assert.equal(C.stepKind({ type: 'input' }), 'value');
  assert.equal(C.stepKind({ type: 'select' }), 'value');
  assert.equal(C.stepKind({ type: 'navigate' }), 'navigate');
  assert.equal(C.stepKind({ type: 'note' }), 'other');
  assert.equal(C.stepKind({ type: 'note', shotId: 'shot_1', source: 'cleanshot' }), 'other');
  assert.equal(C.stepKind(null), 'other');
});

test('다시 녹화할 수 있는 단계: 클릭·입력·목록·이동만 (메모와 받은 화면은 다시 할 동작이 없음)', () => {
  assert.equal(C.canRerecord({ type: 'click' }), true);
  assert.equal(C.canRerecord({ type: 'input' }), true);
  assert.equal(C.canRerecord({ type: 'navigate' }), true);
  assert.equal(C.canRerecord({ type: 'note' }), false);
  assert.equal(C.canRerecord({ type: 'note', shotId: 's', source: 'cleanshot' }), false);
});

test('녹화할 주소 — 맨 끝에: 주소가 있는 마지막 단계 (메모·브라우저 내부 주소는 건너뜀)', () => {
  const steps = [st('a', 0), st('b', 1, { url: `${A}/form` }), st('n', 2, { type: 'note', url: '' }), st('x', 3, { url: 'chrome://settings/' })];
  assert.equal(C.continueUrl(steps, { mode: 'append' }), `${A}/form`);
  assert.equal(C.continueUrl([st('f', 0, { url: 'file:///C:/docs/manual.html' })], { mode: 'append' }), 'file:///C:/docs/manual.html');
});

test('녹화할 주소 — 이 단계 뒤에(at = 넣을 자리): 바로 앞 단계, 없으면 더 앞, 그래도 없으면 뒤', () => {
  const steps = [st('a', 0, { url: `${A}/one` }), st('n', 1, { type: 'note', url: '' }), st('c', 2, { url: `${A}/three` })];
  assert.equal(C.continueUrl(steps, { mode: 'insert', at: 1 }), `${A}/one`);   // a 뒤
  assert.equal(C.continueUrl(steps, { mode: 'insert', at: 2 }), `${A}/one`);   // 메모 뒤 → 메모에는 주소가 없어 그 앞 a
  assert.equal(C.continueUrl(steps, { mode: 'insert', at: 3 }), `${A}/three`); // c 뒤
  const leadingNote = [st('n', 0, { type: 'note', url: '' }), st('b', 1, { url: `${A}/two` })];
  assert.equal(C.continueUrl(leadingNote, { mode: 'insert', at: 1 }), `${A}/two`); // 앞에 주소가 없으면 뒤 단계
  assert.equal(C.continueUrl(leadingNote, { mode: 'insert', at: 0 }), `${A}/two`); // 맨 앞에 넣기
});

test('녹화할 주소 — 화면 이동 단계 다시 녹화: 그 단계의 주소(도착한 화면)가 아니라 이동하기 전 화면에서 시작', () => {
  const steps = [st('a', 0, { url: `${A}/list` }), st('go', 1, { type: 'navigate', url: `${A}/detail` }), st('c', 2, { url: `${A}/detail` })];
  assert.equal(C.continueUrl(steps, { mode: 'replace', at: 1 }), `${A}/list`);
  // 맨 앞의 이동 단계는 앞 화면이 없어 그 주소에서 시작
  const first = [st('go', 0, { type: 'navigate', url: `${A}/detail` }), st('c', 1, { url: `${A}/detail` })];
  assert.equal(C.continueUrl(first, { mode: 'replace', at: 0 }), `${A}/detail`);
});

test('녹화할 주소 — 다시 녹화(at = 그 단계): 그 단계, 없으면 앞, 그래도 없으면 뒤. 아무 주소도 없으면 빈 글', () => {
  const steps = [st('a', 0, { url: `${A}/one` }), st('b', 1, { url: '' }), st('c', 2, { url: `${A}/three` })];
  assert.equal(C.continueUrl(steps, { mode: 'replace', at: 2 }), `${A}/three`);
  assert.equal(C.continueUrl(steps, { mode: 'replace', at: 1 }), `${A}/one`);
  assert.equal(C.continueUrl([st('b', 0, { url: '' }), st('c', 1, { url: `${A}/c` })], { mode: 'replace', at: 0 }), `${A}/c`);
  assert.equal(C.continueUrl([st('n', 0, { type: 'note', url: '' })], { mode: 'append' }), '');
  assert.equal(C.continueUrl([], { mode: 'append' }), '');
});

test('맨 끝에: 새 단계(index ≥ 시작 때 단계 수)를 원래 단계 뒤에 녹화한 순서대로', () => {
  const steps = [st('a', 0), st('b', 1), st('d', 3), st('c', 2)];   // 저장 순서가 섞여 있어도 index 로
  const r = C.arrangeContinued(steps, { mode: 'append', baseCount: 2 });
  assert.deepEqual(ids(r.order), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids(r.added), ['c', 'd']);
  assert.deepEqual(r.drop, []);
  assert.equal(r.replaced, null);
});

test('맨 끝에: 새로 녹화한 입력란 클릭 + 같은 칸 입력은 입력 단계 하나로 (클릭 단계를 지움)', () => {
  const steps = [st('a', 0), field('c', 1, 'click'), field('i', 2, 'input', { value: '홍길동' })];
  const r = C.arrangeContinued(steps, { mode: 'append', baseCount: 1 });
  assert.deepEqual(ids(r.order), ['a', 'i']);
  assert.deepEqual(ids(r.drop), ['c']);
  assert.deepEqual(ids(r.added), ['i']);
});

test('맨 끝에: 원래 있던 단계는 합치지 않음 (원래 마지막 입력란 클릭 + 새 입력)', () => {
  const steps = [st('a', 0), field('c', 1, 'click'), field('i', 2, 'input', { value: '홍길동' })];
  const r = C.arrangeContinued(steps, { mode: 'append', baseCount: 2 });
  assert.deepEqual(ids(r.order), ['a', 'c', 'i']);
  assert.deepEqual(r.drop, []);
});

test('이 단계 뒤에: 새 단계를 넣을 자리(at)에 끼우고 뒤 단계는 밀림. 자리가 범위 밖이면 맨 앞·맨 끝', () => {
  const steps = [st('a', 0), st('b', 1), st('c', 2), st('x', 3), st('y', 4)];
  assert.deepEqual(ids(C.arrangeContinued(steps, { mode: 'insert', baseCount: 3, at: 1 }).order), ['a', 'x', 'y', 'b', 'c']);
  assert.deepEqual(ids(C.arrangeContinued(steps, { mode: 'insert', baseCount: 3, at: 0 }).order), ['x', 'y', 'a', 'b', 'c']);
  assert.deepEqual(ids(C.arrangeContinued(steps, { mode: 'insert', baseCount: 3, at: 99 }).order), ['a', 'b', 'c', 'x', 'y']);
  assert.deepEqual(ids(C.arrangeContinued(steps, { mode: 'insert', baseCount: 3, at: -4 }).order), ['x', 'y', 'a', 'b', 'c']);
});

test('다시 녹화(클릭): 새 단계 중 첫 클릭이 그 자리를 갈음하고, 나머지 새 단계(이동 등)는 지움', () => {
  const steps = [st('a', 0), st('b', 1), st('c', 2), st('nav', 3, { type: 'navigate' }), st('k', 4), st('k2', 5)];
  const r = C.arrangeContinued(steps, { mode: 'replace', baseCount: 3, replaceId: 'b' });
  assert.deepEqual(ids(r.order), ['a', 'k', 'c']);
  assert.equal(r.pick.id, 'k');
  assert.equal(r.replaced.id, 'b');
  assert.deepEqual(ids(r.drop).sort(), ['k2', 'nav']);
  assert.deepEqual(ids(r.added), ['k']);
});

test('다시 녹화(입력): 칸을 누른 클릭이 먼저 기록돼도 입력 단계가 갈음함', () => {
  const steps = [st('a', 0), field('old', 1, 'input', { value: '김철수' }), field('c', 2, 'click'), field('i', 3, 'input', { value: '홍길동' })];
  const r = C.arrangeContinued(steps, { mode: 'replace', baseCount: 2, replaceId: 'old' });
  assert.deepEqual(ids(r.order), ['a', 'i']);
  assert.deepEqual(ids(r.drop), ['c']);
  assert.equal(r.replaced.id, 'old');
});

test('다시 녹화(이동): 링크를 누른 클릭이 아니라 화면 이동 단계가 갈음함', () => {
  const steps = [st('nav0', 0, { type: 'navigate' }), st('b', 1), st('lk', 2), st('nav1', 3, { type: 'navigate' })];
  const r = C.arrangeContinued(steps, { mode: 'replace', baseCount: 2, replaceId: 'nav0' });
  assert.deepEqual(ids(r.order), ['nav1', 'b']);
  assert.deepEqual(ids(r.drop), ['lk']);
});

test('다시 녹화: 같은 종류의 새 단계가 없으면 원래 단계를 두고 새 단계는 모두 지움', () => {
  const steps = [st('a', 0), st('b', 1), st('nav', 2, { type: 'navigate' })];
  const r = C.arrangeContinued(steps, { mode: 'replace', baseCount: 2, replaceId: 'b' });
  assert.deepEqual(ids(r.order), ['a', 'b']);
  assert.equal(r.pick, null);
  assert.equal(r.replaced, null);
  assert.deepEqual(ids(r.drop), ['nav']);
});

test('다시 녹화: 갈음할 단계가 없어졌으면 새 단계를 모두 지움', () => {
  const steps = [st('a', 0), st('k', 1)];
  const r = C.arrangeContinued(steps, { mode: 'replace', baseCount: 1, replaceId: 'gone' });
  assert.deepEqual(ids(r.order), ['a']);
  assert.deepEqual(ids(r.drop), ['k']);
  assert.equal(r.replaced, null);
  assert.equal(r.pick, null);
});

test('다시 녹화한 단계의 글: 사용자가 고쳤거나 AI 가 다듬은 글은 남기고, 그대로였으면 새 자동 문장', () => {
  const edited = st('b', 1, { title: '내가 쓴 제목', description: '내가 쓴 설명', edited: true });
  assert.deepEqual(C.replacementPatch(edited), { title: '내가 쓴 제목', description: '내가 쓴 설명', edited: true });
  const ai = st('b', 1, { title: 'AI 제목', description: 'AI 설명', aiEnhanced: true });
  assert.deepEqual(C.replacementPatch(ai), { title: 'AI 제목', description: 'AI 설명', aiEnhanced: true });
  assert.deepEqual(C.replacementPatch(st('b', 1)), {});
});

test('다시 녹화로 끝낼 단계: 갈음할 단계와 같은 종류일 때만', () => {
  assert.equal(C.isReplacement('click', { type: 'click' }), true);
  assert.equal(C.isReplacement('click', { type: 'navigate' }), false);
  assert.equal(C.isReplacement('value', { type: 'select' }), true);
  assert.equal(C.isReplacement('value', { type: 'click' }), false);
  assert.equal(C.isReplacement('navigate', { type: 'navigate' }), true);
  assert.equal(C.isReplacement('other', { type: 'note' }), false);
});
