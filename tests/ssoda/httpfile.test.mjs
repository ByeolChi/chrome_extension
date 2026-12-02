// Ssoda .http 파일 가져오기 (VS Code REST Client · IntelliJ HTTP Client 형식의 공통 부분)
// 실행: 저장소 최상위에서 npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';

const JS = new URL('../../ssoda/js/', import.meta.url);
const mod = (f) => import(new URL(f, JS).href);
const { importHttpFile, looksLikeHttpFile } = await mod('httpfile.js');
const { detectImport } = await mod('postman.js');
const { generateCode } = await mod('codegen.js');

const reqs = (col) => col.items.map((it) => ({ name: it.name, ...it.request }));
const hdr = (r) => r.headers.map((h) => `${h.key}: ${h.value}`);

const SAMPLE = [
  '@host = https://api.example.com',
  '@token = abc',
  '',
  '### 사용자 목록',
  'GET {{host}}/users?page=1 HTTP/1.1',
  'Accept: application/json',
  'Authorization: Bearer {{token}}',
  '',
  '### 사용자 만들기',
  '// 메모 줄은 넘김',
  'POST {{host}}/users',
  'Content-Type: application/json',
  '',
  '{',
  '  "name": "홍길동",',
  '  "id": 1234567890123456789',
  '}',
  '',
  ''
].join('\n');

test('.http: ### 로 나뉜 요청, 이름, 요청 줄·머리글·본문, 파일 변수는 컬렉션 변수로 ({{}} 는 그대로)', () => {
  const r = importHttpFile(SAMPLE);
  assert.equal(r.count, 2);
  assert.deepEqual(r.collection.variables.map((v) => [v.key, v.value]), [['host', 'https://api.example.com'], ['token', 'abc']]);
  const [a, b] = reqs(r.collection);
  assert.equal(a.name, '사용자 목록');
  assert.equal(a.method, 'GET');
  assert.equal(a.url, '{{host}}/users?page=1');
  assert.deepEqual(hdr(a), ['Accept: application/json', 'Authorization: Bearer {{token}}']);
  assert.equal(a.body.mode, 'none');
  assert.equal(b.name, '사용자 만들기');
  assert.equal(b.method, 'POST');
  assert.equal(b.body.mode, 'raw');
  assert.equal(b.body.raw, '{\n  "name": "홍길동",\n  "id": 1234567890123456789\n}');
  assert.equal(b.body.rawLanguage, 'json');
  assert.deepEqual(r.warnings, []);
});

test('.http: 메서드 없는 주소는 GET, 여러 줄 쿼리(? &)는 이어 붙임, # @name·# @no-redirect', () => {
  const r = importHttpFile([
    '# @name 검색',
    '# @no-redirect',
    'https://api.example.com/search',
    '    ?q=홍길동',
    '    &size=10',
    '',
    '###',
    'DELETE https://api.example.com/users/1'
  ].join('\n'));
  const [a, b] = reqs(r.collection);
  assert.equal(a.name, '검색');
  assert.equal(a.method, 'GET');
  assert.equal(a.url, 'https://api.example.com/search?q=홍길동&size=10');
  assert.equal(a.settings.followRedirects, false);
  assert.equal(b.method, 'DELETE');
  assert.equal(b.name, 'DELETE /users/1');
  assert.equal(b.settings.followRedirects, null);
});

test('.http: x-www-form-urlencoded 본문은 칸으로 (디코딩)', () => {
  const r = importHttpFile('POST https://api.example.com/login\nContent-Type: application/x-www-form-urlencoded\n\nid=hong&pw=a%26b%3Dc&name=%ED%99%8D+%EA%B8%B8%EB%8F%99');
  const [a] = reqs(r.collection);
  assert.equal(a.body.mode, 'urlencoded');
  assert.deepEqual(a.body.urlencoded.map((f) => [f.key, f.value]), [['id', 'hong'], ['pw', 'a&b=c'], ['name', '홍 길동']]);
});

test('.http: multipart 는 form-data 칸으로, 파일 칸은 다시 고르라고 알림, 경계가 든 Content-Type 은 뺌', () => {
  const text = [
    'POST https://api.example.com/upload',
    'Content-Type: multipart/form-data; boundary=WebAppBoundary',
    'X-A: 1',
    '',
    '--WebAppBoundary',
    'Content-Disposition: form-data; name="title"',
    '',
    '보고서',
    '--WebAppBoundary',
    'Content-Disposition: form-data; name="file"; filename="a.png"',
    'Content-Type: image/png',
    '',
    '< ./a.png',
    '--WebAppBoundary--'
  ].join('\n');
  const r = importHttpFile(text);
  const [a] = reqs(r.collection);
  assert.equal(a.body.mode, 'formdata');
  assert.deepEqual(a.body.formdata.map((f) => [f.key, f.type, f.type === 'file' ? f.file.name : f.value]), [['title', 'text', '보고서'], ['file', 'file', 'a.png']]);
  assert.deepEqual(hdr(a), ['X-A: 1']);
  assert.match(r.warnings.join('\n'), /파일을 다시 골라야/);
});

test('.http: 파일 본문(< ./파일)과 응답 처리 스크립트(> {% %})는 가져오지 않고 알림', () => {
  const r = importHttpFile([
    'PUT https://api.example.com/data',
    'Content-Type: application/json',
    '',
    '< ./data.json',
    '',
    '> {%',
    '  client.global.set("t", response.body.token);',
    '%}',
    '',
    '### 다음',
    'GET https://api.example.com/next',
    '',
    '>> ./out.json'
  ].join('\n'));
  const [a, b] = reqs(r.collection);
  assert.equal(a.body.mode, 'none');
  assert.equal(b.body.mode, 'none');
  const w = r.warnings.join('\n');
  assert.match(w, /파일에서 읽는 본문/);
  assert.match(w, /응답 처리 스크립트/);
});

test('.http: 한 줄짜리 XML 본문(<태그 속성>)은 파일 넣기가 아니라 본문 그대로', () => {
  const r = importHttpFile(['POST https://api.example.com/x', 'Content-Type: application/xml', '', '<user name="kim"/>'].join('\n'));
  const [a] = reqs(r.collection);
  assert.equal(a.body.mode, 'raw');
  assert.equal(a.body.raw, '<user name="kim"/>');
  assert.equal(a.body.rawLanguage, 'xml');
  const enc = importHttpFile(['POST https://api.example.com/x', '', '<@latin1 ./a.txt'].join('\n'));
  assert.equal(reqs(enc.collection)[0].body.mode, 'none');
});

test('.http 알아보기: 요청 줄이나 ### 가 있으면 .http, cURL·주소 하나·JSON 은 원래대로', () => {
  assert.equal(looksLikeHttpFile(SAMPLE), true);
  assert.equal(looksLikeHttpFile('GET https://a.example.com/x'), true);
  assert.equal(looksLikeHttpFile('그냥 글'), false);
  assert.equal(detectImport(SAMPLE).kind, 'collection');
  assert.equal(detectImport(SAMPLE).source, 'http');
  assert.equal(detectImport("curl 'https://a.example.com/x'").kind, 'curl');
  assert.equal(detectImport('https://a.example.com/x').kind, 'url');
  assert.throws(() => detectImport('그냥 글'), /인식할 수 없는 형식/);
});

test('.http: Ssoda 가 만든 .http 코드를 다시 가져오면 같은 요청', () => {
  const p = { method: 'POST', url: 'https://api.example.com/o?a=1', headers: [{ key: 'Content-Type', value: 'application/json' }, { key: 'X-Trace', value: 't1' }], body: { mode: 'raw', text: '{"a":1}' }, settings: { followRedirects: false } };
  const [a] = reqs(importHttpFile(generateCode('http', p)).collection);
  assert.equal(a.method, 'POST');
  assert.equal(a.url, 'https://api.example.com/o?a=1');
  assert.deepEqual(hdr(a), ['Content-Type: application/json', 'X-Trace: t1']);
  assert.equal(a.body.raw, '{"a":1}');
  assert.equal(a.settings.followRedirects, false);
});
