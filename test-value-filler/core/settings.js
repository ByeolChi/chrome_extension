/* 테스트 값 채우기 — 설정과 사이트 확인 규칙 (설계서 13장, 14.3, 3.6)
 *
 * chrome.storage.local 의 'settings' 열쇠 하나에 둔다. 칸 정보·채운 값·가상 인물·방문한 주소는 저장하지 않는다.
 * allowedHosts 에는 사이트 이름(예: shop.example.co.kr)만 넣는다.
 * AI 설정(aiEnabled, aiTimeoutMs, aiSendLabels)은 AI 보조를 붙이는 다음 버전에서 더한다(설계서 0.4).
 * globalThis.TvfSettings 하나만 만든다.
 */
(() => {
  'use strict';

  const DEFAULTS = Object.freeze({
    version: 1,
    lastMode: 'valid',          // 단축키(전체 채우기)가 쓰는 모드
    overwrite: false,           // 이미 적힌 칸도 덮어쓰기
    fixedEmail: null,           // 내 테스트용 이메일
    plusTagging: true,          // 고정 이메일에 +꼬리표
    fixedMobile: null,          // 내 테스트용 휴대폰 (숫자만)
    phoneMiddle: 'zeros',       // 휴대폰 가운데 자리: 'zeros' | 'random'
    testPassword: 'Test1234!@',
    allowedHosts: Object.freeze([]),
    invalidCursor: 0            // 틀린 값을 쓸 때마다 1 증가 (9.5)
  });

  const bool = (v, d) => (typeof v === 'boolean' ? v : d);

  /** 사이트 이름: 경로·포트 없이 소문자. 웹 주소가 아니면 빈 값 */
  function hostOf(url) {
    try {
      const u = new URL(String(url));
      return /^https?:$/.test(u.protocol) ? u.hostname.toLowerCase() : '';
    } catch (_) {
      return '';
    }
  }

  const cleanHosts = (list) => (Array.isArray(list) ? [...new Set(list.filter((h) => typeof h === 'string').map((h) => h.trim().toLowerCase()).filter(Boolean))] : []);

  /** 저장소에서 읽은 값 고르기: 빠지거나 이상한 항목은 기본값, 버전은 1 */
  function normalize(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const email = typeof r.fixedEmail === 'string' ? r.fixedEmail.trim() : '';
    const mobile = typeof r.fixedMobile === 'string' ? r.fixedMobile.replace(/\D/g, '') : '';
    const cursor = Number(r.invalidCursor);
    return {
      version: 1,
      lastMode: r.lastMode === 'invalid' ? 'invalid' : 'valid',
      overwrite: bool(r.overwrite, DEFAULTS.overwrite),
      fixedEmail: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null,
      plusTagging: bool(r.plusTagging, DEFAULTS.plusTagging),
      fixedMobile: mobile.length >= 10 && mobile.length <= 11 ? mobile : null,
      phoneMiddle: r.phoneMiddle === 'random' ? 'random' : 'zeros',
      testPassword: typeof r.testPassword === 'string' && r.testPassword.length > 0 ? r.testPassword : DEFAULTS.testPassword,
      allowedHosts: cleanHosts(r.allowedHosts),
      invalidCursor: Number.isFinite(cursor) && cursor > 0 ? Math.floor(cursor) : 0
    };
  }

  /** 확인을 마친 사이트를 더한 새 설정 */
  function withAllowedHost(settings, host) {
    const s = normalize(settings);
    return { ...s, allowedHosts: cleanHosts([...s.allowedHosts, host]) };
  }

  const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']);
  const LOCAL_SUFFIXES = ['.localhost', '.local', '.test'];

  /**
   * 채우기 전에 사이트를 보는 규칙 (14.3, 3.6).
   * 'restricted' 크롬이 익스텐션 접근을 막는 페이지 / 'local' 개발용 주소 / 'file' 내 컴퓨터의 파일 /
   * 'allowed' 확인한 사이트 / 'ask' 처음 쓰는 사이트(한 번 묻는다)
   */
  function siteRule(url, allowedHosts = []) {
    let u;
    try {
      u = new URL(String(url));
    } catch (_) {
      return 'restricted';
    }
    if (u.protocol === 'file:') return 'file';
    if (!/^https?:$/.test(u.protocol)) return 'restricted';
    const host = u.hostname.toLowerCase();
    if (host === 'chromewebstore.google.com' || (host === 'chrome.google.com' && u.pathname.startsWith('/webstore'))) return 'restricted';
    if (LOCAL_HOSTS.has(host) || LOCAL_SUFFIXES.some((s) => host.endsWith(s))) return 'local';
    if (cleanHosts(allowedHosts).includes(host)) return 'allowed';
    return 'ask';
  }

  globalThis.TvfSettings = Object.freeze({ DEFAULTS, normalize, withAllowedHost, siteRule, hostOf });
})();
