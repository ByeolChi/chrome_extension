// CleanShot Picker → ClickGuide "가이드로 보내기"(cleanshot-picker/clickguide.js)
//  - 두 확장이 서로의 고정 ID 를 맞게 알고 있는지 (manifest key 에서 나오는 ID 와 대조)
//  - ClickGuide 에 보낼 메시지 모양 (ClickGuide 의 받은 화면 검사를 그대로 통과하는지)
//  - 보내지 못한 까닭을 사람이 읽을 글로 (ClickGuide 없음·꺼짐·예전 버전·받지 않음·꽉 참)
// 실제로 보내고 ClickGuide 편집기에서 넣는 것은 브라우저 시험(tests/e2e/click-guide/inbox.mjs)이 확인한다.
// 실행: 저장소 최상위에서 npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';

await import('../../cleanshot-picker/clickguide.js');
const CG = globalThis.CleanShotClickGuide;
const I = await import('../../click-guide/src/common/inbox.js');

const ROOT = new URL('../../', import.meta.url);
const manifest = (dir) => JSON.parse(fs.readFileSync(new URL(`${dir}/manifest.json`, ROOT), 'utf8'));
function idFromKey(key) {
  const hex = crypto.createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32);
  return [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');

test('서비스 워커가 clickguide.js 를 싣고, 배포 zip 에 들어감', () => {
  assert.match(read('cleanshot-picker/background.js'), /importScripts\([^)]*'clickguide\.js'[^)]*\)/);
  const zip = (read('scripts/build-zip.ps1').match(/'cleanshot-picker'\s*=\s*@\(([^)]*)\)/) || [])[1] || '';
  assert.match(zip, /'clickguide\.js'/);
});

test('ClickGuide 녹화가 누르기를 기록하지 않는 CleanShot 피커 요소 id 가 피커의 HOST_ID 와 같음', () => {
  const host = (read('cleanshot-picker/picker.js').match(/const HOST_ID = '([^']+)'/) || [])[1];
  const ignored = (read('click-guide/src/content/recorder.js').match(/const CLEANSHOT_HOST_ID = '([^']+)'/) || [])[1];
  assert.ok(host, 'picker.js 의 HOST_ID 를 찾지 못함');
  assert.equal(ignored, host);
});

test('피커는 누르기·클릭을 창(window)에서 먼저 받아 막음 — 문서에 먼저 걸린 녹화·페이지 리스너가 가로채지 않게', () => {
  const src = read('cleanshot-picker/picker.js');
  for (const t of ['pointerdown', 'pointerup', 'pointermove']) {
    assert.ok(src.includes(`win.addEventListener('${t}', `), `${t}: 창에 걸어야 함`);
    assert.ok(!src.includes(`doc.addEventListener('${t}'`), `${t}: 문서에 걸면 먼저 걸린 리스너가 가로챔`);
  }
  assert.match(src, /BLOCKED\.forEach\(\(t\) => win\.addEventListener\(t, onBlocked, true\)\)/);
});

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const NOW = Date.UTC(2026, 11, 2, 3, 0, 0);

test('CleanShot 이 아는 ClickGuide ID 와, ClickGuide 가 받아 주는 CleanShot ID 가 두 manifest 의 key 와 맞음', () => {
  assert.equal(CG.ID, idFromKey(manifest('click-guide').key));
  assert.equal(I.CLEANSHOT_ID, idFromKey(manifest('cleanshot-picker').key));
});

test('보낼 메시지: 종류·판 1·그림·주소·제목·시각(밀리초)·영역 여부', () => {
  const m = CG.message({ image: PNG, pageUrl: 'https://shop.example.com/order', pageTitle: '주문 목록', at: new Date(NOW), area: 1 });
  assert.deepEqual(m, { type: 'CLICKGUIDE_INBOX_ADD', v: 1, image: PNG, pageUrl: 'https://shop.example.com/order', pageTitle: '주문 목록', at: NOW, area: true });
  assert.equal(CG.message({ image: PNG, at: NOW }).at, NOW);
  assert.deepEqual([CG.message({ image: PNG }).pageUrl, CG.message({ image: PNG }).pageTitle, CG.message({ image: PNG }).area], ['', '', false]);
});

test('보낼 메시지는 ClickGuide 의 받은 화면 검사를 그대로 통과함', () => {
  const m = CG.message({ image: PNG, pageUrl: 'https://shop.example.com/order', pageTitle: '주문 목록', at: NOW, area: false });
  assert.equal(I.checkImageDataUrl(m.image).ok, true);
  assert.deepEqual(I.inboxMeta(m, NOW), { pageUrl: 'https://shop.example.com/order', pageTitle: '주문 목록', at: NOW, area: false });
});

test('못 보낸 까닭: ClickGuide 가 없거나 꺼져 있으면 설치·켜기를 안내', () => {
  for (const e of [
    { message: 'Could not establish connection. Receiving end does not exist.' },
    new Error('Could not establish connection. Receiving end does not exist.')
  ]) assert.match(CG.failText(e), /ClickGuide 가 설치돼 있지 않거나 꺼져 있습니다/);
});

test('못 보낸 까닭: 받지 않음(다른 CleanShot)·예전 ClickGuide·판이 다름·답 없음', () => {
  assert.match(CG.failText({ ok: false, error: 'not allowed' }), /받지 않습니다/);
  assert.match(CG.failText({ ok: false, error: 'unknown message' }), /예전 버전/);
  assert.match(CG.failText(undefined), /답하지 않았습니다/);
  assert.match(CG.failText({ ok: false }), /답하지 않았습니다/);
});

test('못 보낸 까닭: ClickGuide 가 알려 준 글(꽉 참·그림이 깨짐 등)은 그대로', () => {
  const full = '받은 화면이 20장 쌓여 더 받을 수 없습니다. ClickGuide 편집기 위쪽에서 가이드에 넣거나 버린 뒤 다시 보내 주세요.';
  assert.equal(CG.failText({ ok: false, full: true, error: full }), full);
});

test('보내기: ClickGuide ID 로 보내고 답을 그대로, 실패는 까닭 글로 (꽉 참 표시 유지)', async () => {
  const sent = [];
  let reply = null;
  let lastError = null;
  globalThis.chrome = {
    runtime: {
      get lastError() { return lastError; },
      sendMessage(id, msg, cb) { sent.push({ id, msg }); cb(reply); }
    }
  };
  try {
    reply = { ok: true, count: 3, max: 20, recording: false };
    assert.deepEqual(await CG.send({ type: 'CLICKGUIDE_INBOX_ADD' }), reply);
    assert.equal(sent[0].id, CG.ID);
    reply = { ok: false, full: true, error: '꽉 참' };
    assert.deepEqual(await CG.send({}), { ok: false, error: '꽉 참', full: true });
    reply = undefined;
    lastError = { message: 'Could not establish connection. Receiving end does not exist.' };
    const r = await CG.send({});
    assert.equal(r.ok, false);
    assert.match(r.error, /설치돼 있지 않거나/);
  } finally {
    delete globalThis.chrome;
  }
});
