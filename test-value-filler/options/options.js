/* 테스트 값 채우기 — 옵션 페이지 (설계서 12.2, 13장)
 * 바꾸면 바로 chrome.storage.local 의 settings 에 저장한다(쓰기 직전에 최신 값을 다시 읽는다).
 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const S = globalThis.TvfSettings;
  let savedTimer = null;

  const read = async () => S.normalize((await chrome.storage.local.get('settings')).settings);

  async function save(patch, note = '저장했습니다') {
    const next = S.normalize({ ...(await read()), ...patch });
    await chrome.storage.local.set({ settings: next });
    $('saved').textContent = note;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => { $('saved').textContent = ''; }, 2500);
    return next;
  }

  function renderHosts(s) {
    const ul = $('hosts');
    ul.textContent = '';
    for (const host of s.allowedHosts) {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = host;
      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = '삭제';
      del.setAttribute('aria-label', `${host} 삭제`);
      del.addEventListener('click', async () => {
        const latest = await read();
        renderHosts(await save({ allowedHosts: latest.allowedHosts.filter((h) => h !== host) }, `${host} 을(를) 지웠습니다`));
      });
      li.append(name, del);
      ul.appendChild(li);
    }
    $('no-hosts').hidden = s.allowedHosts.length > 0;
  }

  async function renderKeys() {
    const names = { 'fill-last-mode': '마지막에 쓴 모드로 채우기', 'fill-focused-invalid': '커서가 있는 칸만 틀린 값으로', 'fill-next-invalid': '다음 칸 틀리게' };
    const ul = $('keys');
    ul.textContent = '';
    for (const c of await chrome.commands.getAll()) {
      if (!names[c.name]) continue;
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = names[c.name];
      const key = document.createElement('kbd');
      key.textContent = c.shortcut || '지정 안 됨';
      li.append(label, key);
      ul.appendChild(li);
    }
  }

  async function init() {
    const s = await read();
    $('fixedEmail').value = s.fixedEmail || '';
    $('plusTagging').checked = s.plusTagging;
    $('fixedMobile').value = s.fixedMobile || '';
    for (const r of document.querySelectorAll('input[name=phoneMiddle]')) r.checked = r.value === s.phoneMiddle;
    $('testPassword').value = s.testPassword;
    renderHosts(s);
    renderKeys();
  }

  $('fixedEmail').addEventListener('change', async (e) => {
    const v = e.target.value.trim();
    const s = await save({ fixedEmail: v || null });
    if (v && !s.fixedEmail) $('saved').textContent = '이메일 형식이 아니어서 비워 두었습니다';
  });
  $('plusTagging').addEventListener('change', (e) => save({ plusTagging: e.target.checked }));
  $('fixedMobile').addEventListener('change', async (e) => {
    const v = e.target.value.trim();
    const s = await save({ fixedMobile: v || null });
    if (v && !s.fixedMobile) $('saved').textContent = '휴대폰 번호(숫자 10~11자리)가 아니어서 비워 두었습니다';
  });
  for (const r of document.querySelectorAll('input[name=phoneMiddle]')) r.addEventListener('change', (e) => save({ phoneMiddle: e.target.value }));
  $('testPassword').addEventListener('change', async (e) => {
    const s = await save({ testPassword: e.target.value });
    e.target.value = s.testPassword;
  });
  $('open-shortcuts').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) renderHosts(S.normalize(changes.settings.newValue));
  });

  init();
})();
