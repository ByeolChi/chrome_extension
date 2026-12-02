// 테스트 값 채우기: 칸별로 넣을 값 목록 만들기 (test-value-filler/core/plan.js, 설계서 10.2·10.6·10.7·10.8·12.1)
// 실행: 저장소 최상위에서 npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

for (const m of ['text', 'classify', 'data', 'generate', 'plan']) await import(`../../test-value-filler/core/${m}.js`);
const C = globalThis.TvfClassify;
const Pl = globalThis.TvfPlan;

const SETTINGS = { testPassword: 'Test1234!@', fixedEmail: null, plusTagging: true, fixedMobile: null, phoneMiddle: 'zeros' };
const NOW = new Date('2026-12-01T09:00:00+09:00');
const P = {
  familyName: '김', givenName: '서연', fullName: '김서연', romanFamily: 'kim', romanGiven: 'seoyeon',
  birth: { y: 1990, m: 3, d: 15 }, tag: 'k3f', username: 'seoyeon90k3f', email: 'seoyeon.kim90.k3f@example.com',
  mobile: '01000001234', postalCode: '04524', address1: '서울특별시 중구 세종대로 110', address2: '101동 1001호',
  company: '(주)한빛상사', bizNumber: '1248100998', password: 'Test1234!@'
};
let n = 0;
const f = (over = {}) => {
  n += 1;
  return {
    id: 'f' + n, tag: 'input', inputType: 'text', name: '', idAttr: '', autocomplete: '', label: '', placeholder: '', ariaLabel: '',
    title: '', nearbyText: '', required: false, readOnly: false, maxLength: null, minLength: null, pattern: null, min: null, max: null,
    step: null, inputMode: '', options: null, optionLabel: null, groupKey: null, isEmpty: true, order: n, formIndex: 0, ...over
  };
};
const sel = (list, over = {}) => f({ tag: 'select', inputType: 'select-one', options: list.map((t) => ({ value: t, text: t, disabled: false })), ...over });
const run = (fields, opts = {}) => Pl.buildPlan({
  fields, classes: C.classifyFields(fields), mode: 'valid', scope: 'all', overwrite: false, focusedId: null,
  persona: P, settings: SETTINGS, now: NOW, invalidCursor: 0, walk: null, pass: 1, ...opts
});
const itemOf = (plan, field) => plan.items.find((i) => i.id === field.id);

test('10.2 전체·정상 값: 덮어쓰기가 꺼져 있으면 빈 칸만(값 있는 칸은 skipped), 켜져 있으면 모두', () => {
  const name = f({ label: '이름' });
  const email = f({ label: '이메일', isEmpty: false });
  let p = run([name, email]);
  assert.equal(p.ok, true);
  assert.deepEqual(p.items.map((i) => i.id), [name.id]);
  assert.deepEqual(itemOf(p, name), { id: name.id, action: 'setValue', value: '김서연', viaAi: false, invalid: false });
  assert.deepEqual(p.counts, { filled: 1, unknown: 0, skipped: 1 });
  p = run([name, email], { overwrite: true });
  assert.deepEqual(p.items.map((i) => i.id), [name.id, email.id]);
  assert.equal(p.counts.skipped, 0);
});

test('10.2 전체·틀린 값도 덮어쓰기가 꺼져 있으면 빈 칸에만, 쓸 때마다 틀린 값 차례를 올림', () => {
  const a = f({ label: '이름' });
  const b = f({ label: '이메일', isEmpty: false });
  let p = run([a, b], { mode: 'invalid', invalidCursor: 1 });
  assert.deepEqual(p.items.map((i) => [i.id, i.value, i.invalid]), [[a.id, '김123', true]]);
  assert.equal(p.counts.skipped, 1);
  assert.equal(p.invalidCursor, 2);
  p = run([a, b], { mode: 'invalid', invalidCursor: 1, overwrite: true });
  assert.deepEqual(p.items.map((i) => i.id), [a.id, b.id]);
});

test('10.2 채울 칸이 없으면 no-fields, 칸은 있는데 전부 값이 있으면 no-empty-fields', () => {
  assert.deepEqual(run([]), { ok: false, reason: 'no-fields' });
  const p = run([f({ label: '이름', isEmpty: false })]);
  assert.deepEqual([p.ok, p.reason], [false, 'no-empty-fields']);
  const q = run([f({ label: '업태' })]);
  assert.deepEqual([q.ok, q.items.length, q.counts.unknown], [true, 0, 1]);
});

test('9.5 빈 칸에 "빈 값" 차례가 오면 다음 틀린 값으로, 값이 있는 칸은 빈 값 그대로', () => {
  const empty = f({ label: '이름' });
  const full = f({ label: '성명', isEmpty: false });
  const p = run([empty, full], { mode: 'invalid', invalidCursor: 0, overwrite: true });
  assert.equal(itemOf(p, empty).value, '김123');
  assert.equal(itemOf(p, full).value, '');
});

test('7.1 읽기 전용 칸은 우편번호·주소로 판정됐을 때만 넣음', () => {
  const zip = f({ label: '우편번호', readOnly: true });
  const addr = f({ label: '주소', readOnly: true });
  const nm = f({ label: '이름', readOnly: true });
  const dtl = f({ label: '상세주소' });
  const p = run([zip, addr, nm, dtl]);
  assert.deepEqual(p.items.map((i) => i.id), [zip.id, addr.id, dtl.id]);
});

test('10.6 한 칸만: 커서 없음·모르는 칸은 실패, 값이 있어도 바꿈, 묶음이면 묶음 전체', () => {
  const name = f({ label: '이름', isEmpty: false });
  const other = f({ label: '이메일' });
  const unk = f({ label: '업태' });
  const g = 'split:0:x';
  const m1 = f({ groupKey: g, label: '휴대폰', maxLength: 3 });
  const m2 = f({ groupKey: g, maxLength: 4 });
  const m3 = f({ groupKey: g, maxLength: 4 });
  const fields = [name, other, unk, m1, m2, m3];
  assert.deepEqual(run(fields, { scope: 'focused', focusedId: null }), { ok: false, reason: 'no-focused-field' });
  assert.deepEqual(run(fields, { scope: 'focused', focusedId: unk.id }), { ok: false, reason: 'unknown-focused-field' });
  let p = run(fields, { scope: 'focused', focusedId: name.id, mode: 'invalid', invalidCursor: 1 });
  assert.deepEqual(p.items.map((i) => [i.id, i.value]), [[name.id, '김123']]);
  assert.deepEqual(p.single, { typeName: '이름', note: '숫자 섞임' });
  assert.equal(p.invalidCursor, 2);
  p = run(fields, { scope: 'focused', focusedId: m2.id });
  assert.deepEqual(p.items.map((i) => i.value), ['010', '0000', '1234']);
  assert.deepEqual(p.single, { typeName: '휴대폰', note: null });
  assert.equal(p.invalidCursor, 0);
  assert.deepEqual(p.unknownIds, []);
});

test('10.6 비밀번호: 틀린 값은 그 칸에만, 확인 칸에 넣는 틀린 값은 테스트 비밀번호와 다른 값', () => {
  const pw = f({ inputType: 'password' });
  const pc = f({ inputType: 'password' });
  let p = run([pw, pc], { scope: 'focused', focusedId: pw.id, mode: 'invalid' });
  assert.deepEqual(p.items.map((i) => [i.id, i.value]), [[pw.id, '1234']]);
  p = run([pw, pc], { scope: 'focused', focusedId: pc.id, mode: 'invalid' });
  assert.deepEqual(p.items.map((i) => i.id), [pc.id]);
  assert.ok(p.items[0].value && p.items[0].value !== 'Test1234!@');
});

test('9.4 비밀번호 확인 칸은 비밀번호 칸에 넣은 값과 같고, 규칙을 못 맞추면 넣지 않고 경고', () => {
  const pw = f({ inputType: 'password', pattern: '[A-Za-z0-9]{8,}' });
  const pc = f({ inputType: 'password' });
  assert.deepEqual(run([pw, pc]).items.map((i) => i.value), ['Test1234ab', 'Test1234ab']);
  const bad = run([f({ inputType: 'password', pattern: '\\d{4}' })]);
  assert.equal(bad.items.length, 0);
  assert.ok(bad.warnings.includes('비밀번호 규칙을 맞추지 못함'));
});

test('라디오 묶음: 정상 값은 첫 항목 하나만 켜고, 틀린 값은 묶음 전체를 끔 (한 칸으로 셈)', () => {
  const r1 = f({ inputType: 'radio', groupKey: 'radio:0:g', optionLabel: '여성' });
  const r2 = f({ inputType: 'radio', groupKey: 'radio:0:g', optionLabel: '남성' });
  let p = run([r1, r2]);
  assert.deepEqual(p.items.map((i) => [i.id, i.action, i.checked]), [[r1.id, 'setChecked', true]]);
  assert.equal(p.counts.filled, 1);
  p = run([{ ...r1, isEmpty: false }, { ...r2, isEmpty: false }], { mode: 'invalid', overwrite: true });
  assert.deepEqual(p.items.map((i) => [i.id, i.checked]), [[r1.id, false], [r2.id, false]]);
  assert.equal(p.counts.filled, 1);
});

test('이메일 3칸 묶음: 도메인 select 를 도메인 글자 칸보다 먼저 넣음 (직접입력을 고른 뒤 글자)', () => {
  const g = 'split:0:m';
  const l = f({ groupKey: g, label: '이메일' });
  const d = f({ groupKey: g });
  const s = sel(['선택', 'naver.com', '직접입력'], { groupKey: g });
  const p = run([l, d, s]);
  assert.deepEqual(p.items.map((i) => i.id), [l.id, s.id, d.id]);
  assert.deepEqual(p.items.map((i) => i.value), ['seoyeon.kim90.k3f', '직접입력', 'example.com']);
});

test('10.8 다음 칸 틀리게: 누를 때마다 틀린 칸은 하나, 지난 칸은 되돌림, 끝나면 처음으로·틀린 값 차례 올림, 표식을 잃으면 처음부터', () => {
  const nm = f({ label: '이름', name: 'name' });
  const em = f({ label: '이메일', name: 'email' });
  const mo = f({ label: '휴대폰', name: 'hp' });
  const op = f({ inputType: 'checkbox', optionLabel: '[선택] 마케팅 수신 동의' });
  const unk = f({ label: '업태' });
  const walk = (fields, state, cursor = 0) => run(fields, { scope: 'walk', mode: 'invalid', walk: state, invalidCursor: cursor });
  const inv = (pl) => pl.items.filter((i) => i.invalid);

  const p1 = walk([nm, em, mo, op, unk], null);
  assert.deepEqual(inv(p1).map((i) => [i.id, i.value]), [[nm.id, '']]);
  assert.deepEqual(p1.walk, { index: 1, total: 3 });
  assert.equal(itemOf(p1, em).value, 'seoyeon.kim90.k3f@example.com');
  assert.deepEqual(p1.single, { typeName: '이름', note: '빈 값' });
  assert.ok(p1.walkMarker);

  const filled = [nm, em, mo, op, unk].map((x) => ({ ...x, isEmpty: false }));
  const p2 = walk(filled, { marker: p1.walkMarker });
  assert.deepEqual(inv(p2).map((i) => i.id), [em.id]);
  assert.equal(itemOf(p2, nm).value, '김서연');
  assert.equal(itemOf(p2, mo), undefined);
  assert.deepEqual(p2.walk, { index: 2, total: 3 });
  const p3 = walk(filled, { marker: p2.walkMarker });
  assert.deepEqual(inv(p3).map((i) => i.id), [mo.id]);
  const p4 = walk(filled, { marker: p3.walkMarker });
  assert.equal(inv(p4).length, 0);
  assert.equal(itemOf(p4, mo).value, '01000001234');
  assert.deepEqual([p4.walkDone, p4.walkMarker, p4.invalidCursor], [true, null, 1]);
  const p5 = walk(filled, { marker: null }, 1);
  assert.deepEqual(inv(p5).map((i) => [i.id, i.value]), [[nm.id, '김123']]);
  assert.deepEqual(inv(walk(filled, { marker: 'gone|x|y|99' })).map((i) => i.id), [nm.id]);
  for (const p of [p1, p2, p3, p5]) assert.equal(inv(p).length, 1);
});

test('10.7 두 번째 채우기: 새 칸만 받아 같은 규칙으로, 틀린 값 차례는 올리지 않음, 새 칸이 없어도 실패 아님', () => {
  const d = f({ label: '도메인' });
  const p = run([d], { pass: 2, mode: 'invalid', invalidCursor: 1 });
  assert.equal(p.invalidCursor, 1);
  assert.equal(p.items[0].value, 'example');
  assert.deepEqual([run([], { pass: 2 }).ok, run([], { pass: 2 }).items.length], [true, 0]);
});

test('12.1 모르는 칸 이름(라벨 → placeholder → name, 최대 10개)과 진단: 칸의 값은 없고, 건드리지 않는 칸은 "모름"에서 뺌', () => {
  const fields = [f({ label: '업태' }), f({ placeholder: '종목' }), f({ name: 'fld_23' }), f({ label: '인증번호' }), f({ label: '이름' }),
    ...Array.from({ length: 10 }, (_, i) => f({ label: '알수없음' + i }))];
  const p = run(fields);
  assert.deepEqual(p.unknownLabels.slice(0, 3), ['업태', '종목', 'fld_23']);
  assert.equal(p.unknownLabels.length, 10);
  assert.equal(p.counts.unknown, 13);
  assert.equal(p.unknownIds.length, 13);
  assert.ok(!p.unknownLabels.includes('인증번호'));
  assert.deepEqual(Object.keys(p.diagnostics[0]).sort(), ['label', 'name', 'source', 'type']);
  assert.equal(p.diagnostics.find((x) => x.label === '이름').type, 'fullName');
  assert.ok(!JSON.stringify(p.diagnostics).includes('김서연'));
});

test('9.6 실제 메일 도메인을 고르면 warnings 에 남김', () => {
  const p = run([sel(['선택', 'naver.com', 'daum.net'], { label: '이메일' })]);
  assert.ok(p.warnings.some((w) => /실제 메일 도메인/.test(w)));
});

test('12.1 체크·라디오의 칸 이름은 항목 글자(optionLabel)로: 라벨이 없을 때 "전체 동의"가 id 대신 보임', () => {
  const all = f({ inputType: 'checkbox', idAttr: 'all', optionLabel: '전체 동의' });
  const terms = f({ inputType: 'checkbox', name: 'agree_terms', optionLabel: '이용약관 동의' });
  const p = run([all, terms]);
  assert.deepEqual(p.unknownLabels, ['전체 동의']);
  assert.equal(p.diagnostics.find((d) => d.name === 'agree_terms').label, '이용약관 동의');
});

test('10.6 나뉜 칸의 틀린 값 설명은 select 조각이 아니라 글자 조각에서 (휴대폰 → "9자리")', () => {
  const g = 'split:0:sel';
  const s = sel(['010', '011'], { groupKey: g, label: '휴대폰' });
  const m2 = f({ groupKey: g, maxLength: 4, isEmpty: false });
  const m3 = f({ groupKey: g, maxLength: 4, isEmpty: false });
  const p = run([s, m2, m3], { scope: 'focused', focusedId: m2.id, mode: 'invalid' });
  assert.deepEqual(p.single, { typeName: '휴대폰', note: '9자리' });
});

test('9.5 틀린 값에서도 나뉜 칸 묶음 안의 select 는 정상 값 (이메일 도메인 "직접입력"을 두어 도메인 칸이 사라지지 않게)', () => {
  const g = 'split:0:em';
  const l = f({ groupKey: g, label: '이메일', isEmpty: false });
  const s = sel(['선택', 'naver.com', '직접입력'], { groupKey: g, isEmpty: false });
  const d = f({ groupKey: g, isEmpty: false });
  for (const scope of ['all', 'focused', 'walk']) {
    const p = run([l, s, d], { mode: 'invalid', scope, overwrite: true, focusedId: l.id });
    const it = itemOf(p, s);
    assert.ok(it && it.value === '직접입력', `${scope}: ${JSON.stringify(it)}`);
    assert.equal(itemOf(p, l).value, '', scope);
  }
  const alone = run([sel(['선택', 'naver.com', '직접입력'], { label: '이메일', isEmpty: false })], { mode: 'invalid', overwrite: true });
  assert.equal(alone.items[0].value, '선택');
});

test('10.8 다음 칸 표식은 name·id 로 (화면 순서는 둘 다 없을 때만): 앞에 칸이 나타나 순서가 밀려도 이어감', () => {
  const a = f({ label: '이름', name: 'nm', order: 10 });
  const b = f({ label: '이메일', name: 'em', order: 11 });
  const c = f({ label: '휴대폰', name: 'hp', order: 12 });
  const p1 = run([a, b, c], { scope: 'walk', mode: 'invalid' });
  assert.equal(p1.walkMarker, '0|nm|');
  const extra = f({ label: '회사명', name: 'co', order: 5 });
  const shifted = [extra, { ...a, order: 11, isEmpty: false }, { ...b, order: 12, isEmpty: false }, { ...c, order: 13, isEmpty: false }];
  const p2 = run(shifted, { scope: 'walk', mode: 'invalid', walk: { marker: p1.walkMarker } });
  assert.deepEqual(p2.items.filter((i) => i.invalid).map((i) => i.id), [b.id]);
  assert.equal(Pl.markerOf(f({ order: 3, formIndex: 1 })), '1|||3');
});

test('10.6·10.8 짝으로만 뜻이 있는 틀린 값(비밀번호 2)은 한 칸·다음 칸에서 건너뜀', () => {
  const pw = f({ inputType: 'password', isEmpty: false });
  const pc = f({ inputType: 'password', isEmpty: false });
  const p = run([pw, pc], { scope: 'focused', focusedId: pw.id, mode: 'invalid', invalidCursor: 1 });
  assert.deepEqual(p.items.map((i) => i.value), ['']);
  assert.equal(p.single.note, '빈 값');
  const w = run([pw, pc], { scope: 'walk', mode: 'invalid', invalidCursor: 1 });
  assert.deepEqual(w.items.filter((i) => i.invalid).map((i) => [i.id, i.value]), [[pw.id, '']]);
});

test('10.6·10.8 틀린 값을 만들 수 없는 칸(안내 항목 없는 select)은 한 칸만에서 실패로 알리고 다음 칸 틀리게의 차례에서 뺌', () => {
  const s = sel(['SKT', 'KT', 'LGU+'], { label: '통신사', isEmpty: false });
  const nm = f({ label: '이름', name: 'nm', isEmpty: false });
  assert.deepEqual(run([s, nm], { scope: 'focused', focusedId: s.id, mode: 'invalid' }), { ok: false, reason: 'no-invalid-value' });
  const w = run([s, nm], { scope: 'walk', mode: 'invalid' });
  assert.deepEqual(w.walk, { index: 1, total: 1 });
  assert.deepEqual(w.items.filter((i) => i.invalid).map((i) => i.id), [nm.id]);
});

test('10.8 name 이 같은 칸이 여럿이어도(동의 체크 agree) 다음 칸 틀리게가 끝까지 감', () => {
  const a = f({ inputType: 'checkbox', name: 'agree', optionLabel: '이용약관 동의', isEmpty: false });
  const b = f({ inputType: 'checkbox', name: 'agree', optionLabel: '개인정보 동의', isEmpty: false });
  let state = null;
  const seen = [];
  for (let i = 0; i < 5; i++) {
    const p = run([a, b], { scope: 'walk', mode: 'invalid', walk: state });
    if (p.walkDone) { seen.push('done'); break; }
    seen.push(p.items.filter((x) => x.invalid).map((x) => x.id).join());
    state = { marker: p.walkMarker };
  }
  assert.deepEqual(seen, [a.id, b.id, 'done']);
});

test('10.7 두 번째 채우기는 화면 전체를 판정하고 새로 나타난(또는 쓸 수 있게 된) 칸만 채움 — email2 같은 이름도 묶음 안에서 도메인', () => {
  const g = 'split:0:m2';
  const l = f({ groupKey: g, label: '이메일', name: 'email1', isEmpty: false });
  const s = sel(['선택', 'naver.com', '직접입력'], { groupKey: g, name: 'email_sel', isEmpty: false });
  const d = f({ groupKey: g, name: 'email2' });
  const p = run([l, s, d], { pass: 2, onlyIds: [d.id] });
  assert.deepEqual(p.items.map((i) => [i.id, i.value]), [[d.id, 'example.com']]);
  assert.equal(p.counts.filled, 1);
});

test('7.3 select 가 첫 항목에 머물러 있으면 생년월일 조각만 빈 칸으로 봄 (안내 항목 없이 올해가 첫 항목인 연도 select)', () => {
  const y = sel(['2026', '2025', '1990'], { label: '출생연도', isEmpty: false, firstOption: true });
  const c = sel(['SKT', 'KT'], { label: '통신사', isEmpty: false, firstOption: true });
  const p = run([y, c]);
  assert.deepEqual(p.items.map((i) => [i.id, i.value]), [[y.id, '1990']]);
  assert.equal(p.counts.skipped, 1);
});
