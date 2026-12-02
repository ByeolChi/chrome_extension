/* CleanShot Picker → ClickGuide: "가이드로 보내기" (서비스 워커가 importScripts 로 싣는다)
 * 정리·가리기를 마친 캡처(PNG)를 ClickGuide 확장의 "받은 화면"으로 보낸다. ClickGuide 편집기 위쪽에서 가이드의 단계로 넣는다.
 * ClickGuide 는 이 확장의 고정 ID 에서 온 메시지만 받는다 (두 ID 가 맞는지는 tests/cleanshot-picker/clickguide.test.mjs).
 * 메시지 형식은 click-guide/src/common/inbox.js 와 짝이다: { type: 'CLICKGUIDE_INBOX_ADD', v: 1, image, pageUrl, pageTitle, at, area } */
(function (root) {
  'use strict';

  const ID = 'aiageoiblanbjihfdogienmgjokgdhil';   // ClickGuide (manifest key 로 고정)

  /** ClickGuide 에 보낼 메시지. at 은 Date 또는 밀리초 */
  function message({ image, pageUrl, pageTitle, at, area } = {}) {
    const ms = at instanceof Date ? at.getTime() : Number(at);
    return {
      type: 'CLICKGUIDE_INBOX_ADD',
      v: 1,
      image,
      pageUrl: typeof pageUrl === 'string' ? pageUrl : '',
      pageTitle: typeof pageTitle === 'string' ? pageTitle : '',
      at: Number.isFinite(ms) && ms > 0 ? ms : Date.now(),
      area: !!area
    };
  }

  /** 보내지 못한 까닭을 사람이 읽을 글로 (chrome.runtime.lastError · Error · ClickGuide 의 답) */
  function failText(x) {
    const m = String((x && (x.error || x.message)) || '');
    if (/Receiving end does not exist|Could not establish connection/i.test(m)) {
      return 'ClickGuide 가 설치돼 있지 않거나 꺼져 있습니다. ClickGuide 를 설치하고 켠 뒤 다시 보내 주세요 (설치돼 있으면 새 버전으로 올려 주세요).';
    }
    if (/^not allowed$/i.test(m)) return 'ClickGuide 가 이 CleanShot Picker 의 캡처를 받지 않습니다. 팀에서 받은 CleanShot Picker(확장 ID 고정판)를 쓰고 있는지 확인해 주세요.';
    if (/^unknown message$/i.test(m)) return 'ClickGuide 가 "받은 화면"을 모르는 예전 버전입니다. ClickGuide 를 새 버전으로 올려 주세요.';
    if (!m) return 'ClickGuide 가 답하지 않았습니다.';
    return m;
  }

  /** 보낸다 → { ok: true, count, max, recording } 또는 { ok: false, error, full? } */
  function send(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(ID, msg, (res) => {
          const err = chrome.runtime.lastError;
          if (err) resolve({ ok: false, error: failText(err) });
          else if (!res || !res.ok) resolve(res && res.full ? { ok: false, error: failText(res), full: true } : { ok: false, error: failText(res) });
          else resolve(res);
        });
      } catch (err) {
        resolve({ ok: false, error: failText(err) });
      }
    });
  }

  root.CleanShotClickGuide = { ID, message, failText, send };
})(globalThis);
