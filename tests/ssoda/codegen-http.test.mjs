// Ssoda 코드 보기의 .http 형식 (VS Code REST Client · IntelliJ HTTP Client 가 함께 읽는 부분)
// 실행: 저장소 최상위에서 npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

const JS = new URL('../../ssoda/js/', import.meta.url);
const mod = (f) => import(new URL(f, JS).href);
const { generateCode, CODEGEN_LANGS } = await mod('codegen.js');
const { prepareRequest } = await mod('prepare.js');

const req = (over = {}) => ({ method: 'GET', url: 'https://api.example.com/users?page=2', headers: [], body: { mode: 'none' }, settings: {}, ...over });

test('.http 형식이 코드 보기 목록에 있음', () => {
  const it = CODEGEN_LANGS.find((x) => x.id === 'http');
  assert.ok(it, 'http 항목 없음');
  assert.match(it.label, /\.http/);
});

test('.http: 요청 줄과 머리글, 본문이 없으면 빈 줄 없이 끝', () => {
  const out = generateCode('http', req({ headers: [{ key: 'Accept', value: 'application/json' }, { key: 'X-Empty', value: '' }] }));
  assert.equal(out, '###\nGET https://api.example.com/users?page=2\nAccept: application/json\nX-Empty:');
});

test('.http: raw 본문은 빈 줄 다음에 그대로 (JSON 을 바꾸지 않음)', () => {
  const text = '{\n  "id": 1234567890123456789,\n  "name": "홍길동"\n}';
  const out = generateCode('http', req({ method: 'POST', headers: [{ key: 'Content-Type', value: 'application/json' }], body: { mode: 'raw', text } }));
  assert.equal(out, `###\nPOST https://api.example.com/users?page=2\nContent-Type: application/json\n\n${text}`);
});

test('.http: urlencoded 는 인코딩한 한 줄, Content-Type 이 없으면 넣음', () => {
  const body = { mode: 'urlencoded', fields: [{ key: 'name', value: '홍 길동' }, { key: 'a&b', value: 'x=y' }] };
  const out = generateCode('http', req({ method: 'POST', body }));
  assert.equal(out, '###\nPOST https://api.example.com/users?page=2\nContent-Type: application/x-www-form-urlencoded\n\nname=%ED%99%8D%20%EA%B8%B8%EB%8F%99&a%26b=x%3Dy');
  const own = generateCode('http', req({ method: 'POST', headers: [{ key: 'content-type', value: 'application/x-www-form-urlencoded; charset=UTF-8' }], body }));
  assert.equal(own.match(/content-type/gi).length, 1);
});

test('.http: multipart 는 경계를 정해 칸마다 나누고 파일은 < ./이름, 원래 multipart Content-Type 은 뺌', () => {
  const body = { mode: 'formdata', fields: [
    { key: 'title', value: '보고서', type: 'text' },
    { key: 'file', type: 'file', file: { name: 'a b.png' } }
  ] };
  const out = generateCode('http', req({ method: 'POST', headers: [{ key: 'Content-Type', value: 'multipart/form-data; boundary=x' }, { key: 'X-A', value: '1' }], body }));
  assert.equal(out, [
    '###',
    'POST https://api.example.com/users?page=2',
    'X-A: 1',
    'Content-Type: multipart/form-data; boundary=SsodaBoundary',
    '',
    '--SsodaBoundary',
    'Content-Disposition: form-data; name="title"',
    '',
    '보고서',
    '--SsodaBoundary',
    'Content-Disposition: form-data; name="file"; filename="a b.png"',
    'Content-Type: application/octet-stream',
    '',
    '< ./a b.png',
    '--SsodaBoundary--'
  ].join('\n'));
});

test('.http: binary 는 < ./파일 이름', () => {
  const out = generateCode('http', req({ method: 'PUT', body: { mode: 'binary', file: { name: 'data.bin' } } }));
  assert.equal(out, '###\nPUT https://api.example.com/users?page=2\n\n< ./data.bin');
});

test('.http: 리디렉션을 따르지 않으면 # @no-redirect', () => {
  const out = generateCode('http', req({ settings: { followRedirects: false } }));
  assert.equal(out, '###\n# @no-redirect\nGET https://api.example.com/users?page=2');
});

test('.http: 본문에 ### 로 시작하는 줄이 있으면 다른 요청으로 나뉜다고 알림', () => {
  const out = generateCode('http', req({ method: 'POST', body: { mode: 'raw', text: 'a\n### b' } }));
  assert.match(out.split('\n')[1], /^# 주의: 본문에 ### 로 시작하는 줄/);
});

test('.http: 타임아웃은 적지 않음 (설정 기본값이든 직접 넣은 값이든)', () => {
  const draft = (timeout) => ({ method: 'GET', url: 'https://api.example.com/a', headers: [], params: [], cookies: [], body: { mode: 'none' }, auth: { type: 'none' }, settings: { timeout } });
  for (const t of [null, 5000]) {
    const p = prepareRequest(draft(t), { defaults: { timeout: 60000 } });
    assert.doesNotMatch(generateCode('http', p), /timeout/i);
  }
});
