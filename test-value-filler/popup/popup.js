/* 테스트 값 채우기 — 팝업 (설계서 3.1, 3.4, 12.1)
 *
 * 버튼, 결과 표시만 한다. 채우기는 백그라운드가 지휘한다(팝업은 바깥을 누르면 닫히므로).
 * 처음 쓰는 사이트는 채우기 전에 여기서 한 번 묻는다. 결과와 경고는 화면 낭독기가 읽도록 role="status" 에 쓴다.
 * 주소 끝의 ?tab=<탭 번호> 는 브라우저 시험이 팝업을 탭으로 열 때 대상 탭을 정하는 데만 쓴다.
 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const S = globalThis.TvfSettings;
  const params = new URLSearchParams(location.search);

  let tab = null;
  let settings = S.normalize(null);
  let lastReport = null;
  let pendingMode = null;
  let askedHost = null;   // 물어본 사이트 이름 (백그라운드가 지금 탭의 사이트와 같은지 다시 본다)

  const WARNINGS = {
    '실제 메일 도메인이 선택됨, 제출 전 확인': '실제 메일 도메인이 선택됐습니다. 제출 전에 확인하세요',
    '비밀번호 규칙을 맞추지 못함': '이 화면의 비밀번호 규칙을 맞추지 못했습니다'
  };

  const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => null);
  const busy = (on) => { for (const id of ['fill-valid', 'fill-invalid', 'confirm-ok']) $(id).disabled = on; };
  const setResult = (text) => { $('result').textContent = text; };
  function addNote(text) {
    const li = document.createElement('li');
    li.textContent = text;
    $('notes').appendChild(li);
  }

  function render(r) {
    $('unknown').textContent = '';
    $('notes').textContent = '';
    if (!r) { setResult('화면이 응답하지 않습니다. 새로고침 후 다시 시도하세요'); return; }
    if (!r.ok) { setResult(r.message || '채우지 못했습니다'); return; }
    lastReport = r;
    $('copy-diag').disabled = !(r.diagnostics && r.diagnostics.length);
    setResult(`${r.filled}칸 채움 · ${r.unknown}칸 모름 (${(r.elapsedMs / 1000).toFixed(1)}초)`);
    if (r.unknownLabels && r.unknownLabels.length) $('unknown').textContent = '모름: ' + r.unknownLabels.join(', ');
    if (r.skipped) addNote(`이미 적힌 ${r.skipped}칸은 그대로 두었습니다`);
    if (r.failed) addNote(`${r.failed}칸은 화면이 값을 받지 않았습니다`);
    for (const w of r.warnings || []) addNote(WARNINGS[w] || w);
  }

  async function run(mode, confirmed) {
    if (!tab) return;
    const rule = S.siteRule(tab.url || '', settings.allowedHosts);
    if (rule === 'ask' && !confirmed) {
      pendingMode = mode;
      askedHost = S.hostOf(tab.url);
      $('confirm-text').textContent = `${askedHost} 은(는) 처음입니다. 테스트용 화면이 맞습니까?`;
      $('confirm').hidden = false;
      $('confirm-ok').focus();
      return;
    }
    $('confirm').hidden = true;
    busy(true);
    setResult('채우는 중…');
    $('unknown').textContent = '';
    $('notes').textContent = '';
    const msg = { type: 'RUN_FILL', tabId: tab.id, mode, scope: 'all', overwrite: $('overwrite').checked, siteConfirmed: !!confirmed, confirmedHost: confirmed ? askedHost : null };
    let r = await send(msg);
    if (!r) {   // 백그라운드가 도중에 꺼짐: 2초 뒤 한 번 다시 (15장)
      await new Promise((res) => setTimeout(res, 2000));
      r = await send(msg);
    }
    busy(false);
    if (confirmed && r && r.ok) settings = S.withAllowedHost(settings, askedHost);
    render(r);
  }

  async function saveOverwrite() {
    const latest = S.normalize((await chrome.storage.local.get('settings')).settings);
    settings = { ...latest, overwrite: $('overwrite').checked };
    await chrome.storage.local.set({ settings });
  }

  async function copyDiagnostics() {
    if (!lastReport) return;
    const lines = ['칸 이름\tname\t종류\t근거', ...lastReport.diagnostics.map((d) => [d.label, d.name, d.type, d.source || '-'].join('\t'))];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      addNote('판정 결과를 복사했습니다');
    } catch (_) {
      addNote('복사하지 못했습니다');
    }
  }

  async function init() {
    const forced = Number(params.get('tab'));
    tab = forced
      ? await chrome.tabs.get(forced).catch(() => null)
      : ((await chrome.tabs.query({ active: true, currentWindow: true }))[0] || null);
    settings = S.normalize((await chrome.storage.local.get('settings')).settings);
    $('overwrite').checked = settings.overwrite;
    const rule = tab ? S.siteRule(tab.url || '', settings.allowedHosts) : 'restricted';
    if (rule === 'restricted') {
      for (const id of ['fill-valid', 'fill-invalid', 'overwrite-row']) $(id).hidden = true;
      $('new-persona').disabled = true;
      setResult('이 페이지에서는 사용할 수 없습니다');
      return;
    }
    $('fill-valid').focus();
  }

  $('fill-valid').addEventListener('click', () => run('valid', false));
  $('fill-invalid').addEventListener('click', () => run('invalid', false));
  $('confirm-ok').addEventListener('click', () => run(pendingMode || 'valid', true));
  $('confirm-cancel').addEventListener('click', () => { $('confirm').hidden = true; pendingMode = null; $('fill-valid').focus(); });
  $('overwrite').addEventListener('change', saveOverwrite);
  $('new-persona').addEventListener('click', async () => {
    if (!tab) return;
    await send({ type: 'RESET_PERSONA', tabId: tab.id });
    setResult('새 인물로 바꿨습니다. 다음 채우기부터 적용됩니다');
  });
  $('copy-diag').addEventListener('click', copyDiagnostics);
  $('open-options').addEventListener('click', () => chrome.runtime.openOptionsPage());

  init();
})();
