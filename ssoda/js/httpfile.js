// .http 파일 가져오기 — VS Code REST Client · IntelliJ HTTP Client 가 함께 읽는 부분
//  ### 로 요청을 나누고(### 뒤의 글은 요청 이름), 요청마다 [메모·설정 줄] 요청 줄 [? & 로 이어지는 쿼리] 머리글 빈 줄 본문.
//  @이름 = 값 은 파일 변수 → 컬렉션 변수. {{변수}} 는 Ssoda 와 같은 꼴이라 그대로 둔다.
//  # @name 이름 은 요청 이름, # @no-redirect 는 리디렉션을 따르지 않음.
//  파일에서 읽는 본문(< ./파일)과 IntelliJ 의 응답 처리 스크립트(> {% %})·응답 저장(>> 파일)은 가져오지 않고 알린다.
import { newCollection, newRequestItem, newRequest, parseQueryToParams } from './model.js';
import { kvRow } from './util.js';

const METHODS = 'GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE|CONNECT';
const WITH_METHOD = new RegExp(`^(${METHODS})\\s+(\\S+)(?:\\s+HTTP\\/\\d(?:\\.\\d)?)?\\s*$`, 'i');
const BARE_URL = /^((?:https?:\/\/|\{\{)\S+)(?:\s+HTTP\/\d(?:\.\d)?)?\s*$/i;
const SEPARATOR = /^###/;
const FILE_VAR = /^@([A-Za-z_][\w.-]*)\s*=\s*(.*?)\s*$/;
const COMMENT = /^\s*(?:#|\/\/)/;
const SETTING = /^\s*(?:#|\/\/)\s*@([\w-]+)\s*(.*?)\s*$/;
const HEADER = /^([^\s:][^:]*?)\s*:\s?(.*)$/;
const FILE_BODY = /^<(?:@\w*)?\s+\S/; // < ./파일, <@ ./파일, <@latin1 ./파일 (XML 의 <태그 는 아님)

/** .http 파일로 보이는지: ### 구분 줄이나 "메서드 주소" 요청 줄이 있다 */
export function looksLikeHttpFile(text) {
  return String(text || '').split(/\r?\n/).some((l) => SEPARATOR.test(l) || WITH_METHOD.test(l.trim()));
}

/** .http 글 → { collection, warnings, count } */
export function importHttpFile(text, { name = '.http 가져오기' } = {}) {
  const warnings = new Set();
  const col = newCollection(name);
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/);
  const blocks = [];
  let cur = { title: '', lines: [] };
  for (const l of lines) {
    if (SEPARATOR.test(l)) {
      blocks.push(cur);
      cur = { title: l.replace(/^#+/, '').trim(), lines: [] };
    } else cur.lines.push(l);
  }
  blocks.push(cur);
  for (const b of blocks) {
    const item = readBlock(b, col, warnings);
    if (item) col.items.push(item);
  }
  if (!col.items.length) warnings.add('가져올 요청이 없습니다.');
  return { collection: col, warnings: [...warnings], count: col.items.length };
}

function readBlock(block, col, warnings) {
  const ls = block.lines;
  let i = 0;
  let name = block.title;
  let noRedirect = false;
  // 요청 줄 앞: 빈 줄, 메모, 설정(# @name·# @no-redirect), 파일 변수
  let method = '';
  let url = '';
  for (; i < ls.length; i++) {
    const l = ls[i];
    const t = l.trim();
    if (!t) continue;
    const set = SETTING.exec(l);
    if (set) {
      if (set[1] === 'name' && set[2]) name = name || set[2];
      else if (set[1] === 'no-redirect') noRedirect = true;
      continue;
    }
    if (COMMENT.test(l)) continue;
    const v = FILE_VAR.exec(t);
    if (v) {
      col.variables.push(kvRow(v[1], v[2]));
      continue;
    }
    const m = WITH_METHOD.exec(t) || BARE_URL.exec(t);
    if (!m) {
      warnings.add(`요청 줄로 읽을 수 없는 줄은 건너뛰었습니다: ${t.slice(0, 60)}`);
      return null;
    }
    if (m.length > 2 && WITH_METHOD.test(t)) {
      method = m[1].toUpperCase();
      url = m[2];
    } else {
      method = 'GET';
      url = m[1];
    }
    i++;
    break;
  }
  if (!url) return null;
  // 여러 줄 쿼리: 요청 줄 다음의 ? · & 로 시작하는 줄
  for (; i < ls.length && /^\s*[?&]/.test(ls[i]); i++) url += ls[i].trim();
  // 머리글: 빈 줄까지
  const headers = [];
  for (; i < ls.length; i++) {
    const l = ls[i];
    if (!l.trim()) { i++; break; }
    if (COMMENT.test(l)) continue;
    const h = HEADER.exec(l);
    if (h) headers.push(kvRow(h[1], h[2]));
    else warnings.add(`머리글로 읽을 수 없는 줄은 건너뛰었습니다: ${l.trim().slice(0, 60)}`);
  }
  const req = newRequest({ method, url, headers, params: parseQueryToParams(url) });
  if (noRedirect) req.settings.followRedirects = false;
  setBody(req, bodyLines(ls.slice(i), warnings), warnings);
  return newRequestItem(name || defaultName(method, url), req);
}

/* 본문 줄에서 IntelliJ 의 응답 처리 스크립트·응답 저장·응답 비교 줄을 뺀다 */
function bodyLines(ls, warnings) {
  const out = [];
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    if (/^>\s*\{%/.test(l)) {
      warnings.add('IntelliJ 의 응답 처리 스크립트(> {% %})는 가져오지 않았습니다. Tests 탭에서 다시 만드세요.');
      while (i < ls.length && !/%\}/.test(ls[i])) i++;
      continue;
    }
    if (/^>{1,2}!?\s+\S/.test(l) || /^<>\s+\S/.test(l)) {
      warnings.add('IntelliJ 의 응답 처리 스크립트·응답 저장(> 파일, >> 파일) 줄은 가져오지 않았습니다.');
      continue;
    }
    out.push(l);
  }
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out;
}

function setBody(req, ls, warnings) {
  if (!ls.length || (ls.length && req.method === 'GET' && ls.every((l) => !l.trim()))) return;
  const text = ls.join('\n');
  if (ls.length === 1 && FILE_BODY.test(ls[0].trim())) {
    warnings.add(`파일에서 읽는 본문(${ls[0].trim().slice(0, 60)})은 가져오지 않았습니다. Body 탭에서 파일을 고르거나 내용을 붙여 넣으세요.`);
    return;
  }
  const ctRow = req.headers.find((h) => h.key.toLowerCase() === 'content-type');
  const ct = ctRow ? ctRow.value : '';
  if (/application\/x-www-form-urlencoded/i.test(ct)) {
    req.body.mode = 'urlencoded';
    req.body.urlencoded = ls.map((l) => l.trim()).join('').split('&').filter(Boolean).map((pair) => {
      const k = pair.indexOf('=');
      return kvRow(formDecode(k >= 0 ? pair.slice(0, k) : pair), formDecode(k >= 0 ? pair.slice(k + 1) : ''));
    });
    return;
  }
  const bm = /multipart\/form-data.*?boundary="?([^";\s]+)"?/i.exec(ct);
  if (bm) {
    const rows = multipartRows(ls, bm[1]);
    if (rows) {
      req.body.mode = 'formdata';
      req.body.formdata = rows;
      // 경계값은 보낼 때 새로 만든다
      req.headers = req.headers.filter((h) => h !== ctRow);
      if (rows.some((r) => r.type === 'file')) warnings.add('파일을 올리는 form-data 칸은 Body 탭에서 파일을 다시 골라야 합니다.');
      return;
    }
  }
  req.body.mode = 'raw';
  req.body.raw = text;
  req.body.rawLanguage = langOf(ct, text);
}

function multipartRows(ls, boundary) {
  const rows = [];
  let part = null;
  const flush = () => {
    if (!part) return;
    const blank = part.lines.findIndex((l) => !l.trim());
    const head = blank >= 0 ? part.lines.slice(0, blank) : part.lines;
    const content = blank >= 0 ? part.lines.slice(blank + 1) : [];
    while (content.length && !content[content.length - 1].trim()) content.pop();
    const disp = head.find((l) => /^content-disposition\s*:/i.test(l)) || '';
    const nm = /\bname="([^"]*)"/i.exec(disp);
    const fn = /\bfilename="([^"]*)"/i.exec(disp);
    if (!nm) return;
    if (fn || (content.length === 1 && FILE_BODY.test(content[0].trim()))) {
      const file = fn ? fn[1] : content[0].trim().replace(/^<(?:@\w*)?\s+/, '').replace(/^.*[\\/]/, '');
      rows.push(kvRow(nm[1], '', true, { type: 'file', file: { name: file, missing: true } }));
    } else rows.push(kvRow(nm[1], content.join('\n'), true, { type: 'text', file: null }));
  };
  for (const l of ls) {
    const t = l.trim();
    if (t === `--${boundary}` || t === `--${boundary}--`) {
      flush();
      part = t.endsWith('--') && t !== `--${boundary}` ? null : { lines: [] };
      continue;
    }
    if (part) part.lines.push(l);
  }
  flush();
  return rows.length ? rows : null;
}

function formDecode(s) {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch (e) {
    return s;
  }
}

function langOf(ct, text) {
  if (/json/i.test(ct)) return 'json';
  if (/xml/i.test(ct)) return 'xml';
  if (/html/i.test(ct)) return 'html';
  if (/javascript/i.test(ct)) return 'javascript';
  const t = String(text || '').trim();
  return t.startsWith('{') || t.startsWith('[') ? 'json' : 'text';
}

function defaultName(method, url) {
  try {
    const u = new URL(url);
    return `${method} ${u.pathname}${u.search ? '?…' : ''}`.slice(0, 120);
  } catch (e) {
    return `${method} ${url}`.slice(0, 120);
  }
}
