// 환경 변수 편집 탭
import { h, clear, debounce } from '../util.js';
import { KVTable } from './kvtable.js';
import { icon } from './icons.js';
import { openMenu, confirmDialog, toast } from './overlay.js';
import { app, SSH_SECRET_TTL_MS } from '../app.js';
import { normalizeSsh, sshKeyPathProblem, sshJumpProblem } from '../model.js';

export class EnvironmentView {
  constructor(tab) {
    this.tab = tab;
    this.el = h('div.ev');
    this._save = debounce(() => {
      app.store.changed(this.isGlobals ? 'globals' : 'environments');
      app.ui.refreshVars && app.ui.refreshVars();
    }, 250);
    this.build();
  }

  get isGlobals() {
    return this.tab.refId === 'globals';
  }

  get env() {
    if (this.isGlobals) return app.state.globals;
    return app.state.environments.find((e) => e.id === this.tab.refId);
  }

  build() {
    clear(this.el);
    const env = this.env;
    if (!env) {
      this.el.appendChild(h('div.pane-empty', '환경을 찾을 수 없습니다.'));
      return;
    }
    const isActive = app.state.activeEnvId === this.tab.refId;
    const nameEl = this.isGlobals
      ? h('div.ev-name', icon('globe', 18), 'Globals')
      : h('input.ev-name-input', { value: env.name, spellcheck: 'false', 'aria-label': '환경 이름' });
    if (!this.isGlobals) {
      nameEl.addEventListener('change', () => {
        const v = nameEl.value.trim();
        if (!v) return;
        env.name = v;
        this.tab.name = v;
        app.store.changed('environments');
        app.ui.renderTabs();
        app.ui.renderEnvSelector && app.ui.renderEnvSelector();
      });
    }
    const actions = h('div.ev-actions');
    if (!this.isGlobals) {
      actions.appendChild(
        h('button.btn' + (isActive ? '.btn-active' : ''), {
          onclick: () => {
            app.setActiveEnv(isActive ? null : env.id);
            this.build();
          },
        }, icon(isActive ? 'check' : 'bolt', 14), isActive ? '활성 환경' : '활성화')
      );
      const more = h('button.icon-btn', { title: '더 보기' }, icon('more', 16));
      more.addEventListener('click', () =>
        openMenu(more, [
          { label: '복제', icon: 'duplicate', onClick: () => app.duplicateEnvironment(env.id) },
          { label: '내보내기 (Postman)', icon: 'download', onClick: () => app.exportEnvironment(env.id) },
          { divider: true },
          {
            label: '삭제',
            icon: 'trash',
            danger: true,
            onClick: async () => {
              if (await confirmDialog({ title: '환경 삭제', message: `"${env.name}" 환경을 삭제할까요?`, okText: '삭제', danger: true })) app.deleteEnvironment(env.id);
            },
          },
        ], { alignRight: true })
      );
      actions.appendChild(more);
    } else {
      actions.appendChild(h('button.btn', { onclick: () => app.exportEnvironment('globals') }, icon('download', 14), '내보내기'));
    }
    const table = new KVTable({
      rows: () => env.variables,
      keyPlaceholder: '변수 이름',
      valuePlaceholder: '값',
      description: false,
      secrets: app.secretRows(),
      onChange: () => this._save(),
    });
    // DOM 의 append 는 null 을 "null" 글자로 넣으므로 없는 것(잠김 띠)은 뺀다
    this.el.append(...[
      h('div.ev-head', nameEl, actions),
      h('div.ev-info', icon('info', 14),
        this.isGlobals
          ? '글로벌 변수는 모든 요청에서 사용됩니다. 우선순위: 환경 > 컬렉션 > 글로벌'
          : '이 환경이 활성화되면 {{변수명}} 으로 URL·헤더·Body·인증에서 사용할 수 있습니다.',
        ' 토큰·비밀번호는 행 끝의 🔒 로 비밀로 표시하세요 — 값이 가려지고 백업·내보내기·히스토리에서 빠집니다.'),
      app.ui.vaultBanner ? app.ui.vaultBanner(env.variables, () => this.build()) : null,
      h('div.ev-table', table.el),
    ].filter(Boolean));
    if (!this.isGlobals) this.el.insertBefore(this.sshSection(env), this.el.lastChild);
  }

  /* ---------------- SSH 터널 ---------------- */
  sshSection(env) {
    env.ssh = normalizeSsh(env.ssh);
    const s = env.ssh;
    const changed = () => {
      app.store.changed('environments');
      app.ui.refreshEngines && app.ui.refreshEngines();
    };
    const sec = h('div.ssh-sec' + (s.enabled ? '.on' : ''));
    const sw = h('input.switch', { type: 'checkbox', checked: s.enabled, 'aria-label': 'SSH 터널 사용' });
    sw.addEventListener('change', () => {
      s.enabled = sw.checked;
      changed();
      this.build();
    });
    sec.appendChild(h('label.ssh-head', sw,
      h('span.ssh-title', icon('lock', 14), 'SSH 터널'),
      h('span.muted', s.enabled ? '이 환경의 요청은 SSH 서버를 거쳐 cURL 로 실행됩니다' : '켜면 이 환경의 요청이 SSH 서버를 거쳐 실행됩니다')));
    if (!s.enabled) return sec;

    const field = (label, input, cls = '') => h('label.field.ssh-field' + cls, h('span.field-label', label), input);
    const text = (key, placeholder, attrs = {}) => {
      const el = h('input.input', { value: String(s[key] ?? ''), placeholder, spellcheck: 'false', autocomplete: 'off', ...attrs });
      el.addEventListener('input', () => {
        s[key] = key === 'port' ? parseInt(el.value, 10) || 22 : el.value.trim();
        changed();
      });
      return el;
    };
    // 도우미가 없거나 오래된 경우에는 바로 설치할 수 있게 버튼을 같이 보여 준다
    const HELPER_CODES = ['NO_HOST', 'HOST_FORBIDDEN', 'HOST_EXITED', 'HOST_ERROR', 'NO_NATIVE', 'HOST_OUTDATED', 'TIMEOUT'];
    const helperBtn = () => h('button.btn.btn-sm.btn-primary', { type: 'button', onclick: () => app.ui.openCurlHelper() }, icon('download', 13), '도우미 설치 / 확인');
    // 로그인 방식: 비밀번호 / 키 파일 (키 파일은 경로만 저장하고, 키 암호는 비밀번호처럼 메모리에만)
    const authRow = h('div.ssh-auth', h('span.field-label', '로그인 방식'),
      ...[['password', '비밀번호'], ['key', '키 파일']].map(([value, label]) => {
        const r = h('input', { type: 'radio', name: 'ssh-auth-' + env.id, value, checked: s.auth === value });
        r.addEventListener('change', () => {
          if (!r.checked) return;
          s.auth = value;
          changed();
          this.build();
        });
        return h('label.check', r, h('span', label));
      }));
    // 비밀번호는 저장하지 않는다. 입력하면 이 탭의 메모리에만 두고, 오래 쓰지 않으면 지운다.
    const pw = h('input.input', {
      type: 'password',
      value: s.rememberPassword ? (app.sshSecret(env) || {}).password || '' : '',
      placeholder: s.rememberPassword ? '저장되지 않음 · 보낼 때 물어봄' : '기억하지 않음 · 요청마다 물어봄',
      autocomplete: 'new-password',
      disabled: !s.rememberPassword,
    });
    const memo = h('div.ssh-memo');
    const mins = Math.round(SSH_SECRET_TTL_MS / 60000);
    const what = s.auth === 'key' ? '키 암호' : '비밀번호';
    const renderMemo = () => {
      clear(memo);
      const hit = app.sshSecret(env);
      if (s.auth !== 'key' && !s.rememberPassword) {
        memo.append(icon('lock', 12), '이 환경은 비밀번호를 기억하지 않습니다. 요청마다 묻고, 요청이 끝나면 SSH 연결을 닫습니다.');
      } else if (hit && (s.auth === 'key' ? hit.passphrase != null : hit.password != null)) {
        memo.append(icon('lock', 12), `${what}는 디스크에 저장하지 않고 이 탭의 메모리에만 기억 중입니다 (${mins}분 동안 쓰지 않거나 탭을 닫으면 지워짐). `,
          h('button.link-btn', { type: 'button', onclick: () => { app.forgetSshSecret(env.id); pw.value = ''; renderMemo(); } }, '지금 지우기'));
      } else {
        memo.append(icon('lock', 12), s.auth === 'key'
          ? `키 암호는 저장하지 않습니다. 암호가 걸린 키면 처음 보낼 때 묻고, 이 탭의 메모리에만 ${mins}분까지 기억합니다.`
          : `비밀번호는 저장하지 않습니다. 처음 보낼 때 묻고, 이 탭의 메모리에만 ${mins}분까지 기억합니다.`);
      }
    };
    pw.addEventListener('input', () => {
      if (pw.value) app.rememberSshSecret(env, { password: pw.value });
      else app.forgetSshSecret(env.id);
      renderMemo();
    });
    const noRemember = h('input.cb', { type: 'checkbox', checked: !s.rememberPassword });
    noRemember.addEventListener('change', () => {
      s.rememberPassword = !noRemember.checked;
      if (!s.rememberPassword) app.forgetSshSecret(env.id);
      changed();
      this.build();
    });

    // 키 파일 경로 + [키 확인] (암호가 걸렸는지와 공개 키 지문)
    const keyInput = text('keyPath', '예) C:\\Users\\hong\\.ssh\\id_ed25519');
    const keyHint = h('div.ssh-keyhint');
    const showKeyProblem = () => {
      const p = s.keyPath ? sshKeyPathProblem(s.keyPath) : '';
      keyHint.className = 'ssh-keyhint' + (p ? ' bad' : '');
      keyHint.textContent = p;
    };
    keyInput.addEventListener('input', showKeyProblem);
    showKeyProblem();
    const keyStatus = h('div.ssh-status');
    const setKeyStatus = (cls, ...children) => {
      keyStatus.className = 'ssh-status ' + cls;
      clear(keyStatus);
      keyStatus.append(...children.filter((c) => c != null));
    };
    const keyBtn = h('button.btn.btn-sm', { type: 'button' }, icon('check', 13), '키 확인');
    keyBtn.addEventListener('click', async () => {
      keyBtn.disabled = true;
      setKeyStatus('checking', '확인 중…');
      try {
        const r = await app.sshKeyInfoFor(env);
        if (r.ok) {
          setKeyStatus('ok', icon('check', 13), r.encrypted ? '암호가 걸린 키입니다. 보낼 때 키 암호를 묻습니다 (저장하지 않음).' : '암호가 없는 키입니다.',
            r.fingerprint ? h('div.ssh-fp', '공개 키 지문: ' + r.fingerprint) : null,
            h('div.muted', '서버의 ~/.ssh/authorized_keys 에 이 키의 공개 키가 등록되어 있어야 합니다.'));
        } else {
          setKeyStatus('bad', icon('alert', 13), r.message, r.hint ? h('div.muted', r.hint) : null,
            HELPER_CODES.includes(r.code) ? h('div', helperBtn()) : null);
        }
      } finally {
        keyBtn.disabled = false;
      }
    });

    // 서버 질문(키보드 인증·OTP) 받기: 서버가 보낸 글이 Windows 에서는 cmd.exe 를 지나가므로 켤 때 한 번 확인
    const KBD_WARNING = '이 서버가 보내는 질문 글(예: OTP 인증번호 요청)을 그대로 받아 창으로 보여 줍니다. Windows 에서는 그 글이 PC 의 명령 해석기(cmd.exe)를 지나가므로, 서버가 악의적이면 PC 에서 명령이 실행될 수 있습니다. 회사가 관리하는 서버에서만 켜세요.';
    const askKbd = () => confirmDialog({ title: '서버 질문 받기', message: KBD_WARNING, okText: '켜기' });
    const kbd = h('input.cb', { type: 'checkbox', checked: !!s.kbdInteractive });
    kbd.addEventListener('change', async () => {
      if (kbd.checked && !(await askKbd())) {
        kbd.checked = false;
        return;
      }
      s.kbdInteractive = kbd.checked;
      changed();
    });
    const eye = h('button.icon-btn', { title: '비밀번호 보기', type: 'button' }, icon('eye', 15));
    eye.addEventListener('click', (e) => {
      e.preventDefault();
      pw.type = pw.type === 'password' ? 'text' : 'password';
    });
    renderMemo();

    const legacy = h('input.cb', { type: 'checkbox', checked: !!s.legacy });
    legacy.addEventListener('change', () => {
      s.legacy = legacy.checked;
      changed();
    });
    const status = h('div.ssh-status');
    const setStatus = (cls, ...children) => {
      status.className = 'ssh-status ' + cls;
      clear(status);
      status.append(...children.filter((c) => c != null));
    };
    // 중계 서버(점프 호스트) 칸 (켜면 주소·포트·사용자·로그인 방식·구형 서버 호환)
    const jump = this.sshJumpSection(env, s, changed, { helperBtn, HELPER_CODES });
    const failed = (e) => {
      const helper = HELPER_CODES.includes(e.code);
      // 구형 서버 호환은 그 오류가 난 서버(중계 서버 또는 대상 서버)의 것을 켠다
      const jumpHop = e.hop === 'jump' && s.jump.enabled;
      const legacyBtn = e.code === 'SSH_LEGACY' && !(jumpHop ? s.jump.legacy : s.legacy)
        ? h('button.btn.btn-sm', {
          type: 'button',
          onclick: () => {
            if (jumpHop) {
              s.jump.legacy = true;
              if (jump.legacyCb) jump.legacyCb.checked = true;
            } else {
              s.legacy = true;
              legacy.checked = true;
            }
            changed();
            testBtn.click();
          },
        }, jumpHop ? '중계 서버의 구형 서버 호환 켜고 다시 테스트' : '구형 서버 호환 켜고 다시 테스트')
        : null;
      const kbdBtn = e.code === 'SSH_KBDINT_REQUIRED' && !s.kbdInteractive
        ? h('button.btn.btn-sm', {
          type: 'button',
          onclick: async () => {
            if (!(await askKbd())) return;
            s.kbdInteractive = true;
            kbd.checked = true;
            changed();
            testBtn.click();
          },
        }, '서버 질문 받기 켜고 다시 테스트')
        : null;
      setStatus('bad', icon('alert', 13), e.message,
        e.hint ? h('div.muted', e.hint) : null,
        helper ? h('div', helperBtn()) : null,
        legacyBtn ? h('div', legacyBtn) : null,
        kbdBtn ? h('div', kbdBtn) : null);
    };
    const testBtn = h('button.btn.btn-sm', { type: 'button' }, icon('bolt', 13), '연결 테스트');
    testBtn.addEventListener('click', async () => {
      testBtn.disabled = true;
      setStatus('checking', '연결 중…');
      try {
        const r = await app.testSshFor(env);
        if (s.auth !== 'key' && s.rememberPassword) pw.value = (app.sshSecret(env) || {}).password || '';
        renderMemo();
        if (!r) setStatus('', '');
        else if (r.ok) {
          setStatus('ok', icon('check', 13), `연결 성공 (${(r.connectMs / 1000).toFixed(1)}초)`,
            r.jumpFingerprint ? h('div.ssh-fp', '중계 서버 지문: ' + r.jumpFingerprint.split(/\r?\n/)[0]) : null,
            r.fingerprint ? h('div.ssh-fp', '서버 지문: ' + r.fingerprint.split(/\r?\n/)[0]) : null);
        } else failed(r);
      } catch (e) {
        failed(e);
      } finally {
        testBtn.disabled = false;
      }
    });
    const forgetBtn = h('button.btn.btn-sm.btn-ghost', { type: 'button', title: '서버를 재설치해 호스트 키가 바뀐 경우에 사용' }, icon('refresh', 13), '호스트 키 초기화');
    forgetBtn.addEventListener('click', async () => {
      if (!s.host) return toast('서버 주소를 먼저 입력하세요.', 'error');
      const via = s.jump.enabled && s.jump.host ? ` 와 중계 서버 ${s.jump.host}:${s.jump.port}` : '';
      const ok = await confirmDialog({
        title: '호스트 키 초기화',
        message: `${s.host}:${s.port}${via} 의 저장된 호스트 키를 지웁니다. 다음 접속 때 서버 지문을 다시 확인합니다. 서버 키가 바뀐 이유를 알고 있을 때만 진행하세요.`,
        okText: '초기화',
        danger: true,
      });
      if (!ok) return;
      try {
        const n = await app.forgetSshHostFor(env);
        toast(n ? '저장된 호스트 키를 지웠습니다.' : '저장된 호스트 키가 없습니다.', 'success');
      } catch (e) {
        toast(e.message, 'error', 4000);
      }
    });

    const isKey = s.auth === 'key';
    // DOM 의 append 는 null 을 "null" 글자로 넣으므로 없는 것은 뺀다
    sec.append(...[
      h('div.ssh-grid',
        field('SSH 서버 주소', text('host', '예) 10.10.1.20')),
        field('포트', text('port', '22', { inputmode: 'numeric' }), '.ssh-port'),
        field('사용자', text('user', '예) deploy')),
        isKey ? field('키 파일', h('div.ssh-pw', keyInput, keyBtn), '.ssh-keyfield') : field('비밀번호', h('div.ssh-pw', pw, eye))),
      authRow,
      isKey ? keyHint : null,
      isKey ? keyStatus : null,
      memo,
      isKey ? null : h('label.check.ssh-legacy', noRemember, h('span', '비밀번호 기억하지 않기'),
        h('span.muted', '비밀번호 뒤에 OTP 를 붙여 넣는 서버처럼 매번 다른 값을 넣어야 할 때 켜세요. 요청마다 묻고, 요청이 끝나면 연결을 닫습니다.')),
      h('label.check.ssh-legacy.ssh-kbd', kbd, h('span', '서버 질문(키보드 인증·OTP) 받기'),
        h('span.muted', '서버가 비밀번호 대신, 또는 비밀번호 다음에 묻는 질문(OTP 인증번호 등)에 답해야 할 때만 켜세요. 서버가 보낸 글을 그대로 받으므로 회사가 관리하는 서버에서만 켜세요.')),
      h('label.check.ssh-legacy', legacy, h('span', '구형 서버 호환 (ssh-rsa)'),
        h('span.muted', '오래된 서버가 "no matching host key type found" 로 접속을 거부할 때만 켜세요. SHA-1 기반이라 보안이 약합니다.')),
      jump.el,
      h('div.ssh-actions', testBtn, forgetBtn),
      status,
      h('div.ssh-help', icon('info', 13),
        h('span', 'URL·헤더·Body 는 SSH 서버에서 보내는 것처럼 동작합니다. 아래 변수에 SSH 서버 기준 주소를 넣어 두고 ',
          h('code', '{{baseUrl}}/api/...'), ' 처럼 쓰세요. 예) ', h('code', 'baseUrl = http://10.0.0.5:8080'), ' · 서버 자신은 ', h('code', 'http://localhost:8080'))),
    ].filter(Boolean));
    return sec;
  }

  /**
   * 중계 서버(점프 호스트) 칸: 이 PC 에서 바로 닿지 않는 서버에 이 서버를 거쳐 접속한다 (ssh -J 와 같음).
   * 비밀번호·키 암호는 대상 서버처럼 메모리에만, 서버 질문 받기·비밀번호 기억하지 않기는 환경 설정을 함께 쓴다.
   * → { el, legacyCb }
   */
  sshJumpSection(env, s, changed, { helperBtn, HELPER_CODES }) {
    const j = s.jump;
    const on = h('input.cb', { type: 'checkbox', checked: !!j.enabled, 'aria-label': '중계 서버 거치기' });
    on.addEventListener('change', () => {
      j.enabled = on.checked;
      changed();
      this.build();
    });
    const head = h('label.check.ssh-legacy.ssh-jump-on', on, h('span', '중계 서버(점프 호스트) 거치기'),
      h('span.muted', '이 PC 에서 바로 닿지 않는 서버에 중계 서버를 거쳐 접속합니다 (ssh -J 와 같음). 메뉴로 서버를 고르는 접근 제어 게이트웨이는 지원하지 않습니다.'));
    if (!j.enabled) return { el: head, legacyCb: null };

    const field = (label, input, cls = '') => h('label.field.ssh-field' + cls, h('span.field-label', label), input);
    const problem = h('div.ssh-keyhint.ssh-jump-problem');
    const showProblem = () => {
      const p = j.host || j.user || j.keyPath ? sshJumpProblem(s) : '';
      problem.className = 'ssh-keyhint ssh-jump-problem' + (p ? ' bad' : '');
      problem.textContent = p;
    };
    const text = (key, placeholder, attrs = {}) => {
      const el = h('input.input', { value: String(j[key] ?? ''), placeholder, spellcheck: 'false', autocomplete: 'off', ...attrs });
      el.addEventListener('input', () => {
        j[key] = key === 'port' ? parseInt(el.value, 10) || 22 : el.value.trim();
        changed();
        showProblem();
      });
      return el;
    };
    const authRow = h('div.ssh-auth', h('span.field-label', '중계 서버 로그인'),
      ...[['password', '비밀번호'], ['key', '키 파일']].map(([value, label]) => {
        const r = h('input', { type: 'radio', name: 'ssh-jauth-' + env.id, value, checked: j.auth === value });
        r.addEventListener('change', () => {
          if (!r.checked) return;
          j.auth = value;
          changed();
          this.build();
        });
        return h('label.check', r, h('span', label));
      }));

    let secret;
    let keyStatus = null;
    if (j.auth === 'key') {
      const keyInput = text('keyPath', '예) C:\\Users\\hong\\.ssh\\id_ed25519');
      keyStatus = h('div.ssh-status');
      const setKeyStatus = (cls, ...children) => {
        keyStatus.className = 'ssh-status ' + cls;
        clear(keyStatus);
        keyStatus.append(...children.filter((c) => c != null));
      };
      const keyBtn = h('button.btn.btn-sm', { type: 'button' }, icon('check', 13), '키 확인');
      keyBtn.addEventListener('click', async () => {
        keyBtn.disabled = true;
        setKeyStatus('checking', '확인 중…');
        try {
          const r = await app.sshKeyInfoFor(env, 'jump');
          if (r.ok) {
            setKeyStatus('ok', icon('check', 13), r.encrypted ? '암호가 걸린 키입니다. 보낼 때 키 암호를 묻습니다 (저장하지 않음).' : '암호가 없는 키입니다.',
              r.fingerprint ? h('div.ssh-fp', '공개 키 지문: ' + r.fingerprint) : null,
              h('div.muted', '중계 서버의 ~/.ssh/authorized_keys 에 이 키의 공개 키가 등록되어 있어야 합니다.'));
          } else {
            setKeyStatus('bad', icon('alert', 13), r.message, r.hint ? h('div.muted', r.hint) : null,
              HELPER_CODES.includes(r.code) ? h('div', helperBtn()) : null);
          }
        } finally {
          keyBtn.disabled = false;
        }
      });
      secret = field('키 파일', h('div.ssh-pw', keyInput, keyBtn), '.ssh-keyfield');
    } else {
      // 비밀번호는 저장하지 않는다 (대상 서버와 같이 이 탭의 메모리에만)
      const pw = h('input.input', {
        type: 'password',
        value: s.rememberPassword ? (app.sshSecret(env) || {}).jumpPassword || '' : '',
        placeholder: s.rememberPassword ? '저장되지 않음 · 보낼 때 물어봄' : '기억하지 않음 · 요청마다 물어봄',
        autocomplete: 'new-password',
        disabled: !s.rememberPassword,
        'aria-label': '중계 서버 비밀번호',
      });
      pw.addEventListener('input', () => {
        if (pw.value) app.rememberSshSecret(env, { jumpPassword: pw.value });
        else app.forgetSshSecret(env.id, 'jump');
      });
      secret = field('비밀번호', h('div.ssh-pw', pw));
    }
    const legacyCb = h('input.cb', { type: 'checkbox', checked: !!j.legacy });
    legacyCb.addEventListener('change', () => {
      j.legacy = legacyCb.checked;
      changed();
    });
    showProblem();
    const el = h('div.ssh-jump',
      head,
      h('div.ssh-grid',
        field('중계 서버 주소', text('host', '예) bastion.corp.local')),
        field('포트', text('port', '22', { inputmode: 'numeric' }), '.ssh-port'),
        field('사용자', text('user', '예) hong')),
        secret),
      authRow,
      problem,
      keyStatus,
      h('label.check.ssh-legacy', legacyCb, h('span', '구형 서버 호환 (ssh-rsa)'),
        h('span.muted', '오래된 중계 서버가 "no matching host key type found" 로 접속을 거부할 때만 켜세요.')),
      h('div.muted.ssh-jump-note', '처음 접속하면 중계 서버와 대상 서버의 지문을 차례로 확인합니다. 대상 서버의 지문은 중계 서버에 로그인해 받아 오므로 중계 서버 비밀번호(·OTP)를 한 번 더 넣을 수 있습니다.'));
    return { el, legacyCb };
  }

  refresh() {
    this.build();
  }
}
