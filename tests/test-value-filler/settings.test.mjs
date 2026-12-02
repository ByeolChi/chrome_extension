// 테스트 값 채우기: 설정과 사이트 확인 규칙 (test-value-filler/core/settings.js, 설계서 13장, 14.3, 3.6)
// 실행: 저장소 최상위에서 npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

await import('../../test-value-filler/core/settings.js');
const S = globalThis.TvfSettings;

test('13장 기본값 (AI 설정은 다음 버전)', () => {
  assert.deepEqual(S.DEFAULTS, {
    version: 1, lastMode: 'valid', overwrite: false, fixedEmail: null, plusTagging: true, fixedMobile: null,
    phoneMiddle: 'zeros', testPassword: 'Test1234!@', allowedHosts: [], invalidCursor: 0
  });
  assert.ok(Object.isFrozen(S.DEFAULTS));
});

test('13장 읽을 때: 빠지거나 이상한 항목은 기본값, 맞는 값은 그대로, 버전은 1', () => {
  assert.deepEqual(S.normalize(undefined), S.DEFAULTS);
  assert.deepEqual(S.normalize({ version: 7, lastMode: 'weird', overwrite: 'yes', plusTagging: 0, phoneMiddle: 'x', testPassword: '', invalidCursor: -3, allowedHosts: 'a' }), S.DEFAULTS);
  const s = S.normalize({ lastMode: 'invalid', overwrite: true, fixedEmail: '  me@gmail.com ', plusTagging: false, fixedMobile: '010-1234-5678', phoneMiddle: 'random', testPassword: 'Pw!12345', invalidCursor: 4.7, allowedHosts: ['Shop.Example.co.kr', 'shop.example.co.kr', 3, ''] });
  assert.deepEqual(s, {
    version: 1, lastMode: 'invalid', overwrite: true, fixedEmail: 'me@gmail.com', plusTagging: false, fixedMobile: '01012345678',
    phoneMiddle: 'random', testPassword: 'Pw!12345', allowedHosts: ['shop.example.co.kr'], invalidCursor: 4
  });
  assert.equal(S.normalize({ fixedEmail: '   ' }).fixedEmail, null);
  assert.equal(S.normalize({ fixedEmail: 'not-an-email' }).fixedEmail, null);
  assert.equal(S.normalize({ fixedMobile: '12' }).fixedMobile, null);
});

test('14.3·3.6 사이트 확인: 쓸 수 없는 페이지, 개발용 주소, 내 파일, 확인한 사이트, 그 밖은 물음', () => {
  const rule = (u, hosts = []) => S.siteRule(u, hosts);
  for (const u of ['chrome://extensions', 'chrome-extension://abc/popup.html', 'edge://settings', 'about:blank', 'data:text/html,hi',
    'view-source:https://a.com', 'https://chromewebstore.google.com/detail/x', 'https://chrome.google.com/webstore/detail/x', '', 'not a url']) {
    assert.equal(rule(u), 'restricted', u);
  }
  for (const u of ['http://localhost:3000/join', 'http://127.0.0.1:8960/a.html', 'http://[::1]:5173/', 'http://app.localhost/', 'http://dev.local/', 'https://shop.test/'])
    assert.equal(rule(u), 'local', u);
  assert.equal(rule('file:///C:/forms/signup.html'), 'file');
  assert.equal(rule('https://shop.example.co.kr/join', ['shop.example.co.kr']), 'allowed');
  assert.equal(rule('https://SHOP.example.co.kr:8443/join', ['shop.example.co.kr']), 'allowed');
  assert.equal(rule('https://shop.example.co.kr/join'), 'ask');
  assert.equal(rule('https://chrome.google.com/search'), 'ask');
  assert.equal(rule('http://192.168.0.10:8080/'), 'ask');
});

test('사이트 이름은 경로·포트 없이 소문자 (allowedHosts 에 넣는 것)', () => {
  assert.equal(S.hostOf('https://Shop.Example.co.kr:8443/join?x=1#y'), 'shop.example.co.kr');
  assert.equal(S.hostOf('file:///C:/a.html'), '');
  assert.equal(S.hostOf('nope'), '');
  assert.deepEqual(S.withAllowedHost(S.DEFAULTS, 'a.com').allowedHosts, ['a.com']);
  assert.deepEqual(S.withAllowedHost({ ...S.DEFAULTS, allowedHosts: ['a.com'] }, 'A.com').allowedHosts, ['a.com']);
  assert.deepEqual(S.DEFAULTS.allowedHosts, []);
});
