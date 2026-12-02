// ClickGuide 받은 화면(click-guide/src/common/inbox.js)의 순수 함수
//  - 다른 확장 중 CleanShot Picker(고정 ID)가 보낸 것만 받음 (fromCleanShot)
//  - 받은 그림 data URL 검사(checkImageDataUrl): PNG·JPEG·WebP 의 base64 만, 크기 상한
//  - 함께 온 정보 다듬기(inboxMeta): 주소는 http(s)·file 만, 제목 길이·로컬 파일 폴더 경로
//  - 가이드에 넣을 단계 만들기(inboxStep): 메모 단계 + 스크린샷, 하이라이트 없음
// 실제로 받고 편집기에서 넣는 것은 브라우저 시험(tests/e2e/click-guide/inbox.mjs)이 확인한다.
// 실행: 저장소 최상위에서 npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

const I = await import(new URL('../../click-guide/src/common/inbox.js', import.meta.url).href);

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const NOW = Date.UTC(2026, 11, 2, 3, 0, 0);

test('CleanShot Picker 의 고정 ID 에서 온 메시지만 받음 (다른 확장·ID 없는 보낸 곳은 거절)', () => {
  assert.equal(I.fromCleanShot({ id: 'fdhmaehlpgpegiemhcfhffecnendgibe' }), true);
  assert.equal(I.fromCleanShot({ id: 'aiageoiblanbjihfdogienmgjokgdhil' }), false);
  assert.equal(I.fromCleanShot({ id: 'abcdefghijklmnopabcdefghijklmnop' }), false);
  assert.equal(I.fromCleanShot({ url: 'https://evil.example/' }), false);
  assert.equal(I.fromCleanShot(null), false);
});

test('그림 검사: PNG·JPEG·WebP 의 base64 data URL 은 받고 종류와 본문을 돌려줌', () => {
  assert.deepEqual(I.checkImageDataUrl(PNG), { ok: true, mime: 'image/png', base64: PNG.slice(PNG.indexOf(',') + 1) });
  assert.equal(I.checkImageDataUrl('data:image/jpeg;base64,/9j/4AAQ').mime, 'image/jpeg');
  assert.equal(I.checkImageDataUrl('data:image/webp;base64,UklGRg==').mime, 'image/webp');
});

test('그림 검사: SVG·HTML·base64 아닌 것·깨진 글자·빈 것·글자가 아닌 것은 거절하고 까닭을 알려 줌', () => {
  for (const bad of [
    'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    'data:text/html;base64,PGgxPmhpPC9oMT4=',
    'data:image/png,%89PNG',
    'data:image/png;base64,abc$%^',
    'data:image/png;base64,',
    'https://example.com/a.png',
    '',
    null,
    { url: PNG }
  ]) {
    const r = I.checkImageDataUrl(bad);
    assert.equal(r.ok, false, String(bad).slice(0, 40));
    assert.ok(typeof r.error === 'string' && r.error.length > 0, '까닭');
  }
});

test('그림 검사: 글자 수 상한을 넘으면 거절 (기본 상한은 48MB)', () => {
  assert.equal(I.checkImageDataUrl(PNG, { maxChars: PNG.length }).ok, true);
  assert.equal(I.checkImageDataUrl(PNG, { maxChars: PNG.length - 1 }).ok, false);
  assert.equal(I.IMAGE_MAX_CHARS, 48 * 1024 * 1024);
});

test('함께 온 정보: 주소는 http(s)·file 만 남기고, 제목은 공백을 줄여 200자로', () => {
  const m = I.inboxMeta({ pageUrl: 'https://shop.example.com/order?id=7', pageTitle: '  주문\n  목록  ', at: NOW - 1000, area: 1 }, NOW);
  assert.deepEqual(m, { pageUrl: 'https://shop.example.com/order?id=7', pageTitle: '주문 목록', at: NOW - 1000, area: true });
  assert.equal(I.inboxMeta({ pageUrl: 'javascript:alert(1)' }, NOW).pageUrl, '');
  assert.equal(I.inboxMeta({ pageUrl: 'chrome://settings/' }, NOW).pageUrl, '');
  assert.equal(I.inboxMeta({ pageUrl: 'https://a.example/' + 'x'.repeat(5000) }, NOW).pageUrl, '');
  assert.equal(I.inboxMeta({ pageTitle: '가'.repeat(300) }, NOW).pageTitle.length, 200);
  assert.equal(I.inboxMeta({ pageTitle: 42 }, NOW).pageTitle, '');
});

test('함께 온 정보: 시각이 없거나 터무니없으면 받은 시각, 영역 여부는 참·거짓으로', () => {
  assert.equal(I.inboxMeta({}, NOW).at, NOW);
  assert.equal(I.inboxMeta({ at: 'yesterday' }, NOW).at, NOW);
  assert.equal(I.inboxMeta({ at: NOW + 3 * 86400000 }, NOW).at, NOW);
  assert.equal(I.inboxMeta({ at: 0 }, NOW).at, NOW);
  assert.equal(I.inboxMeta({}, NOW).area, false);
});

test('함께 온 정보: 로컬 파일 제목에 든 폴더 경로(사용자 이름)는 파일 이름으로', () => {
  const m = I.inboxMeta({ pageUrl: 'file:///C:/Users/hong/docs/manual.html', pageTitle: 'C:\\Users\\hong\\docs\\manual.html' }, NOW);
  assert.equal(m.pageTitle, 'manual.html');
});

const item = (over = {}) => ({ id: 'inb_1', shotId: 'shot_1', width: 1280, height: 720, pageUrl: 'https://shop.example.com/order', pageTitle: '주문 목록', at: NOW, area: false, ...over });

test('넣을 단계: 스크린샷이 붙은 메모 단계(하이라이트·요소 정보 없음), 받은 화면 표시와 주소·시각을 남김', () => {
  const s = I.inboxStep(item(), { id: 'stp_1', sessionId: 'ses_1', index: 3, lang: 'ko' });
  assert.deepEqual(s, {
    id: 'stp_1', sessionId: 'ses_1', index: 3, type: 'note', source: 'cleanshot', ts: NOW,
    url: 'https://shop.example.com/order', pageTitle: '주문 목록', el: null, value: '', masked: false,
    nrect: null, redactions: [], annotations: [], crop: null,
    shotId: 'shot_1', shotError: '', shotW: 1280, shotH: 720, highlight: false, lateMs: 0, edited: false,
    title: '‘주문 목록’ 화면', description: ''
  });
});

test('넣을 단계 제목: 제목 → 사이트 이름 → "CleanShot 화면" 차례, 영어 설정이면 영어', () => {
  assert.equal(I.inboxStep(item({ pageTitle: '' }), { id: 'x', sessionId: 's', index: 0, lang: 'ko' }).title, 'shop.example.com 화면');
  assert.equal(I.inboxStep(item({ pageTitle: '', pageUrl: '' }), { id: 'x', sessionId: 's', index: 0, lang: 'ko' }).title, 'CleanShot 화면');
  assert.equal(I.inboxStep(item(), { id: 'x', sessionId: 's', index: 0, lang: 'en' }).title, 'Screen: 주문 목록');
  assert.equal(I.inboxStep(item({ pageTitle: '' }), { id: 'x', sessionId: 's', index: 0, lang: 'en' }).title, 'shop.example.com screen');
  assert.equal(I.inboxStep(item({ pageTitle: '' , pageUrl: '' }), { id: 'x', sessionId: 's', index: 0, lang: 'en' }).title, 'CleanShot screen');
  assert.equal(I.inboxStep(item({ pageTitle: '아주 긴 제목 '.repeat(20) }), { id: 'x', sessionId: 's', index: 0, lang: 'ko' }).title.length <= 64, true);
});
