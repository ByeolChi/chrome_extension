/* 받은 화면: CleanShot Picker 가 "가이드로 보내기"로 보낸 캡처 (서비스 워커·편집기가 함께 쓰는 순수 함수)
 * - 다른 확장 중에는 CleanShot Picker(고정 ID)가 보낸 것만 받는다. 웹페이지는 보낼 수 없다(manifest 에 externally_connectable 없음).
 * - 받은 그림은 서비스 워커가 스크린샷 저장소에 두고 목록(chrome.storage.local 'cg_inbox')에 적는다.
 *   편집기 위쪽 "받은 화면" 띠에서 넣을 자리를 골라 가이드의 단계(스크린샷이 붙은 메모 단계)로 넣는다. */
import { cleanLabel } from './describe.js';
import { placeName, localPageTitle } from './util.js';

export const CLEANSHOT_ID = 'fdhmaehlpgpegiemhcfhffecnendgibe';
export const INBOX_KEY = 'cg_inbox';
export const INBOX_MAX = 20;                       // 넣지 않은 받은 화면은 20장까지
export const IMAGE_MAX_CHARS = 48 * 1024 * 1024;   // 받는 data URL 글자 수 상한 (4K 화면 2배 PNG 도 들어감)
export const IMAGE_MAX_SIDE = 20000;               // 가로·세로 픽셀 상한

const URL_MAX = 2048;
const TITLE_MAX = 200;
const DAY = 86400000;

/** CleanShot Picker 가 보낸 메시지인지 (chrome.runtime.onMessageExternal 의 sender) */
export function fromCleanShot(sender) {
  return !!(sender && sender.id === CLEANSHOT_ID);
}

const DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** 받은 그림(data URL) 검사 → { ok: true, mime, base64 } 또는 { ok: false, error } */
export function checkImageDataUrl(s, { maxChars = IMAGE_MAX_CHARS } = {}) {
  if (typeof s !== 'string' || !s) return { ok: false, error: '그림이 없습니다.' };
  if (s.length > maxChars) return { ok: false, error: '그림이 너무 큽니다.' };
  const m = s.match(DATA_URL);
  if (!m) return { ok: false, error: 'PNG·JPEG·WebP 그림만 받습니다.' };
  const base64 = s.slice(m[0].length);
  if (!base64 || !BASE64.test(base64)) return { ok: false, error: '그림 데이터가 깨져 있습니다.' };
  return { ok: true, mime: m[1], base64 };
}

/** 함께 온 정보 다듬기 → { pageUrl, pageTitle, at, area } */
export function inboxMeta(msg, now = Date.now()) {
  const m = msg || {};
  const rawUrl = typeof m.pageUrl === 'string' ? m.pageUrl : '';
  const pageUrl = rawUrl.length <= URL_MAX && /^(https?|file):/i.test(rawUrl) ? rawUrl : '';
  let pageTitle = typeof m.pageTitle === 'string' ? m.pageTitle.replace(/\s+/g, ' ').trim() : '';
  pageTitle = localPageTitle(pageTitle, pageUrl).slice(0, TITLE_MAX);
  const at = Number.isFinite(m.at) && m.at > 0 && m.at <= now + DAY ? m.at : now;
  return { pageUrl, pageTitle, at, area: !!m.area };
}

/** 받은 화면의 단계 제목: 페이지 제목 → 사이트 이름 → "CleanShot 화면" */
export function inboxStepTitle(item, lang = 'ko') {
  const en = lang === 'en';
  const title = cleanLabel((item && item.pageTitle) || '', 56);
  if (title) return en ? `Screen: ${title}` : `‘${title}’ 화면`;
  const place = placeName((item && item.pageUrl) || '');
  if (place) return en ? `${place} screen` : `${place} 화면`;
  return en ? 'CleanShot screen' : 'CleanShot 화면';
}

/** 받은 화면 → 가이드에 넣을 단계 (스크린샷이 붙은 메모 단계. 하이라이트·요소 정보는 없다) */
export function inboxStep(item, { id, sessionId, index, lang = 'ko' }) {
  return {
    id, sessionId, index,
    type: 'note', source: 'cleanshot',
    ts: item.at || Date.now(),
    url: item.pageUrl || '',
    pageTitle: item.pageTitle || '',
    el: null, value: '', masked: false,
    nrect: null, redactions: [], annotations: [], crop: null,
    shotId: item.shotId, shotError: '',
    shotW: item.width || 0, shotH: item.height || 0,
    highlight: false, lateMs: 0, edited: false,
    title: inboxStepTitle(item, lang),
    description: ''
  };
}
