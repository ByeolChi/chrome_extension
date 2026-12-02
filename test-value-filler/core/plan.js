/* 테스트 값 채우기 — 칸별로 넣을 값 목록 만들기 (설계서 10.2, 10.6, 10.7, 10.8, 12.1)
 *
 * 칸 정보(6.2)와 판정 결과(6.3), 가상 인물을 받아 APPLY 에 실을 ApplyItem(6.5) 목록과 결과 요약을 만든다.
 * 화면과 무관한 순수 계산. 칸의 값은 받지 않는다(빈 칸인지 여부만).
 * "단위"는 화면에서 하나로 다루는 것: 칸 하나, 나뉜 칸 묶음(휴대폰 3칸 등), 라디오 묶음. 칸 수도 단위로 센다(3.7).
 * globalThis.TvfPlan 하나만 만든다. core/generate.js 를 먼저 불러야 한다.
 */
(() => {
  'use strict';
  const G = globalThis.TvfGenerate;

  /** 알림에 쓰는 종류 이름 */
  const TYPE_NAMES = Object.freeze({
    fullName: '이름', familyName: '성', givenName: '이름', email: '이메일', emailLocal: '이메일', emailDomain: '이메일 도메인',
    mobile: '휴대폰', birthDate: '생년월일', birthYear: '생년월일', birthMonth: '생년월일', birthDay: '생년월일',
    postalCode: '우편번호', address1: '주소', address2: '상세주소', company: '회사명', bizNumber: '사업자등록번호',
    username: '아이디', password: '비밀번호', passwordConfirm: '비밀번호 확인', number: '숫자', longText: '긴 글',
    choiceSelect: '선택', choiceRadio: '선택', agreeRequired: '동의', agreeOptional: '동의', unknown: '모르는'
  });

  const SPLIT_TYPES = new Set(['mobile', 'bizNumber', 'birthYear', 'birthMonth', 'birthDay', 'emailLocal', 'emailDomain']);
  const READONLY_OK = new Set(['postalCode', 'address1']);  // 7.1 읽기 전용 칸은 이 둘로 판정됐을 때만 넣는다
  const MAX_UNKNOWN_LABELS = 10;

  /** 칸 이름 (12.1): 라벨 → 체크·라디오의 항목 글자 → placeholder → aria-label → 앞 글자 → name → id */
  const displayName = (fd) => fd.label || fd.optionLabel || fd.placeholder || fd.ariaLabel || fd.nearbyText || fd.name || fd.idAttr || '';

  /** 다음 칸 틀리게(10.8)의 칸 표식: 실행마다 바뀌는 임시 번호 대신 form 순서·name·id.
   *  화면 순서는 name 과 id 가 둘 다 없을 때만 쓴다 — 앞에 칸이 나타나거나 사라지면 순서가 밀리기 때문 (설계서 0.4) */
  const markerOf = (fd) => (fd.name || fd.idAttr
    ? [fd.formIndex, fd.name || '', fd.idAttr || ''].join('|')
    : [fd.formIndex, '', '', fd.order].join('|'));

  function unitKeyOf(fd, cls) {
    const gk = fd.groupKey ? String(fd.groupKey) : '';
    if (gk.startsWith('split:') && cls.source === 'group' && SPLIT_TYPES.has(cls.type)) return gk;
    if (gk.startsWith('radio:') && cls.type === 'choiceRadio') return gk;
    return 'id:' + fd.id;
  }

  /* 이메일 묶음 안에서는 도메인 select 를 도메인 글자 칸보다 먼저 넣는다 ("직접입력"을 고르면 글자 칸을 비우는 화면이 있어서) */
  const memberRank = (m) => (m.cls.type === 'emailLocal' ? 0 : m.cls.type === 'emailDomain' ? (m.field.tag === 'select' ? 1 : 2) : 0);

  function buildUnits(fields, classes) {
    const byId = new Map(classes.map((c) => [c.id, c]));
    const units = [];
    const index = new Map();
    fields.map((fd, i) => ({ fd, i }))
      .sort((a, b) => (a.fd.order - b.fd.order) || (a.i - b.i))
      .forEach(({ fd }) => {
        const cls = byId.get(fd.id) || { id: fd.id, type: 'unknown', source: null };
        const key = unitKeyOf(fd, cls);
        let u = index.get(key);
        if (!u) {
          u = { key, members: [] };
          index.set(key, u);
          units.push(u);
        }
        u.members.push({ field: fd, cls });
      });
    const seen = new Map();
    for (const u of units) {
      u.members.sort((a, b) => memberRank(a) - memberRank(b) || a.field.order - b.field.order);
      const first = u.members[0];
      const top = u.members.reduce((a, b) => (a.field.order <= b.field.order ? a : b)).field;
      u.type = first.cls.type;
      u.guarded = u.members.some((m) => m.cls.guarded);
      u.unknown = u.members.every((m) => m.cls.type === 'unknown');
      u.radio = u.type === 'choiceRadio';
      u.split = u.members.length > 1 && u.key.startsWith('split:');
      u.fillable = u.members.filter((m) => !m.field.readOnly || READONLY_OK.has(m.cls.type));
      // 표식이 같은 단위(name 이 같은 동의 체크 등)는 몇 번째인지를 붙여 구별한다 (설계서 0.4)
      const base = markerOf(top);
      const k = seen.get(base) || 0;
      seen.set(base, k + 1);
      u.marker = k ? `${base}|#${k}` : base;
      u.name = displayName(top);
    }
    return units;
  }

  const BIRTH_PARTS = new Set(['birthYear', 'birthMonth', 'birthDay']);
  /** 빈 칸인지: 페이지 안 코드가 본 isEmpty, 그리고 안내 항목 없이 첫 항목에 머문 생년월일 select (7.3, 설계서 0.4) */
  const emptyFor = (m) => m.field.isEmpty || (m.field.tag === 'select' && m.field.firstOption === true && BIRTH_PARTS.has(m.cls.type));

  /** form 마다 비밀번호 칸에 넣을 값. 확인 칸이 같은 값을 쓰게 한다 (9.4) */
  function formPasswords(units, ctx) {
    const map = new Map();
    for (const u of units) for (const m of u.members) {
      if (m.cls.type === 'password' && !map.has(m.field.formIndex)) {
        const pw = G.choosePassword(m.field, ctx.settings);
        if (pw != null) map.set(m.field.formIndex, pw);
      }
    }
    return map;
  }

  function validFor(m, ctx) {
    if (m.cls.type === 'passwordConfirm' && ctx.passwords.has(m.field.formIndex)) return { action: 'setValue', value: ctx.passwords.get(m.field.formIndex) };
    if (m.cls.type === 'password' && ctx.passwords.has(m.field.formIndex)) return { action: 'setValue', value: ctx.passwords.get(m.field.formIndex) };
    return G.validValue(m.cls, m.field, ctx.persona, ctx.settings);
  }

  /**
   * 틀린 값. skipEmpty 면 빈 칸에 "빈 값" 차례가 왔을 때 다음 것으로 (9.5).
   * standalone(한 칸, 다음 칸)이면 짝으로만 뜻이 있는 값(비밀번호 틀린 값 2: 정상 비밀번호)도 건너뛴다 (설계서 0.4)
   */
  function invalidFor(m, ctx, variant, skipEmpty, standalone) {
    let r = null;
    for (let k = 0; k < 3; k++) {
      r = G.invalidValue(m.cls, m.field, ctx.persona, variant + k, ctx.settings, ctx.now);
      if (!r) return null;
      if (standalone && r.pairOnly) continue;
      if (skipEmpty && emptyFor(m) && r.action === 'setValue' && r.value === '') continue;
      return r;
    }
    return r;
  }

  /** 이 단위에 틀린 값을 넣을 수 있는지 (안내 항목 없는 select 는 못 넣음) — 다음 칸 틀리게의 차례에서 뺀다 */
  function canInvalidate(u, ctx) {
    if (u.radio) return true;
    return u.fillable.some((m) => !(u.split && m.field.tag === 'select') &&
      [0, 1, 2].some((v) => { const r = G.invalidValue(m.cls, m.field, ctx.persona, v, ctx.settings, ctx.now); return !!r && !r.pairOnly; }));
  }

  function toItem(id, r, invalid) {
    if (!r || !r.action || r.action === 'none') return null;
    const it = { id, action: r.action };
    if (r.action === 'setChecked') it.checked = !!r.checked;
    else it.value = String(r.value);
    if (r.action === 'selectOption' && Number.isInteger(r.index)) it.index = r.index;   // 값이 같은 항목을 구별 (9.6)
    it.viaAi = false;
    it.invalid = !!invalid;
    return it;
  }

  /**
   * 단위 하나에 넣을 항목들. how: { invalid, variant, skipEmpty, members(대상 칸), radioPick(정상 값일 때 켤 라디오) }
   * 돌려주는 것: { items, note } — note 는 틀린 값의 설명(첫 칸 기준)
   */
  function unitItems(u, ctx, how) {
    const items = [];
    let note = null;
    const record = (m, r, invalid) => {
      if (r && r.warning) ctx.warnings.add(r.warning);
      const it = toItem(m.field.id, r, invalid);
      if (it) {
        items.push(it);
        if (!note && invalid && r.note) note = r.note;
      }
    };
    if (u.radio) {
      if (how.invalid) for (const m of how.members) record(m, { action: 'setChecked', checked: false, note: '선택 안 함' }, true);
      else record(how.radioPick || how.members[0], { action: 'setChecked', checked: true }, false);
      return { items, note };
    }
    /* 나뉜 칸 묶음 안의 select 는 틀린 값에서도 정상 값을 둔다: 휴대폰 앞자리 010, 이메일 도메인 "직접입력"(빈 항목으로 바꾸면
       도메인 칸이 사라져 되돌릴 때 비고, 다음 칸 틀리게의 순서도 흔들림. 설계서 0.4) */
    for (const m of how.members) {
      const asValid = !how.invalid || (u.split && m.field.tag === 'select');
      let r;
      if (asValid) r = validFor(m, ctx);
      else r = invalidFor(m, ctx, m.cls.type === 'passwordConfirm' && how.confirmDiffers ? 1 : how.variant, how.skipEmpty, how.standalone);
      if (!how.invalid && how.forceOptional && m.cls.type === 'agreeOptional') r = { action: 'setChecked', checked: true };
      record(m, r, !asValid);
    }
    return { items, note };
  }

  function reportBase(units, extra) {
    const only = extra.only || null;   // 두 번째 채우기: 새로 다룬 칸만 세고 진단한다
    const inOnly = (m) => !only || only.has(m.field.id);
    const unknownUnits = extra.scope === 'all' ? units.filter((u) => u.unknown && !u.guarded && u.fillable.length && u.members.some(inOnly)) : [];
    return {
      ok: true,
      items: extra.items,
      unknownIds: unknownUnits.flatMap((u) => u.members.map((m) => m.field.id)),
      counts: { filled: extra.filled, unknown: unknownUnits.length, skipped: extra.skipped || 0 },
      warnings: [...extra.ctx.warnings],
      single: extra.single || null,
      walk: extra.walk || null,
      walkMarker: extra.walkMarker === undefined ? null : extra.walkMarker,
      walkDone: !!extra.walkDone,
      invalidCursor: extra.invalidCursor,
      unknownLabels: unknownUnits.map((u) => u.name).filter(Boolean).slice(0, MAX_UNKNOWN_LABELS),
      diagnostics: units.flatMap((u) => u.members.filter(inOnly).map((m) => ({ label: displayName(m.field), name: m.field.name || '', type: m.cls.type, source: m.cls.source || null })))
    };
  }

  /* ---------------------------------------------------------------- 전체 채우기 (10.2, 10.7) */
  function allPlan(units, ctx, o) {
    if (!units.length) return o.pass === 2 ? reportBase(units, { scope: 'all', items: [], filled: 0, ctx, invalidCursor: o.cursor }) : { ok: false, reason: 'no-fields' };
    const invalid = o.mode === 'invalid';
    const items = [];
    let filled = 0;
    let skipped = 0;
    for (const u of units) {
      if (u.guarded || u.unknown || !u.fillable.length) continue;
      // 두 번째 채우기(10.7)는 화면 전체로 판정하되(묶음을 알아보려고) 새로 나타났거나 쓸 수 있게 된 칸만 채운다
      const pool = o.onlyIds ? u.fillable.filter((m) => o.onlyIds.has(m.field.id)) : u.fillable;
      if (!pool.length) continue;
      const members = o.overwrite ? pool : pool.filter(emptyFor);
      if (!members.length) { skipped += 1; continue; }
      const r = unitItems(u, ctx, { invalid, variant: o.cursor, skipEmpty: true, members });
      if (r.items.length) { items.push(...r.items); filled += 1; }
    }
    if (!items.length && skipped > 0 && o.pass !== 2) return { ok: false, reason: 'no-empty-fields' };
    const next = invalid && o.pass !== 2 ? o.cursor + 1 : o.cursor;
    return reportBase(units, { scope: 'all', items, filled, skipped, ctx, invalidCursor: next, only: o.onlyIds });
  }

  /* ---------------------------------------------------------------- 한 칸만 (10.6) */
  function focusedPlan(units, ctx, o) {
    const u = o.focusedId ? units.find((x) => x.members.some((m) => m.field.id === o.focusedId)) : null;
    if (!u) return { ok: false, reason: 'no-focused-field' };
    if (u.guarded || u.unknown) return { ok: false, reason: 'unknown-focused-field' };
    if (!u.fillable.length) return { ok: false, reason: 'readonly-focused-field' };
    const invalid = o.mode === 'invalid';
    const focused = u.members.find((m) => m.field.id === o.focusedId);
    const r = unitItems(u, ctx, { invalid, variant: o.cursor, skipEmpty: true, standalone: true, members: u.fillable, radioPick: focused, confirmDiffers: true, forceOptional: true });
    // 틀린 값을 하나도 넣지 못했으면(안내 항목 없는 select 등) 넣었다고 알리지 않는다 (설계서 0.4)
    if (invalid && !r.items.some((it) => it.invalid)) return { ok: false, reason: 'no-invalid-value' };
    const single = { typeName: TYPE_NAMES[u.type] || '', note: invalid ? (r.note || '') : null };
    return reportBase(units, { scope: 'focused', items: r.items, filled: r.items.length ? 1 : 0, ctx, single, invalidCursor: invalid ? o.cursor + 1 : o.cursor });
  }

  /* ---------------------------------------------------------------- 다음 칸 틀리게 (10.8) */
  function walkPlan(units, ctx, o) {
    const round = units.filter((u) => !u.guarded && !u.unknown && u.type !== 'agreeOptional' && u.fillable.length && canInvalidate(u, ctx));
    if (!round.length) return { ok: false, reason: 'no-fields' };
    const marker = o.walk && o.walk.marker ? o.walk.marker : null;
    const prev = marker ? round.findIndex((u) => u.marker === marker) : -1;
    const done = prev === round.length - 1;
    const cur = done ? -1 : prev + 1;
    const items = [];
    let filled = 0;
    let single = null;
    for (const u of units) {
      if (u.guarded || u.unknown || !u.fillable.length) continue;
      let r = null;
      if (prev >= 0 && u === round[prev]) r = unitItems(u, ctx, { invalid: false, members: u.fillable });
      else if (cur >= 0 && u === round[cur]) {
        r = unitItems(u, ctx, { invalid: true, variant: o.cursor, skipEmpty: false, standalone: true, members: u.fillable });
        single = { typeName: TYPE_NAMES[u.type] || '', note: r.note || '' };
      } else {
        const empty = u.fillable.filter(emptyFor);
        if (empty.length) r = unitItems(u, ctx, { invalid: false, members: empty });
      }
      if (r && r.items.length) { items.push(...r.items); filled += 1; }
    }
    if (done) {
      return reportBase(units, { scope: 'walk', items, filled, ctx, walk: { index: round.length, total: round.length }, walkMarker: null, walkDone: true, invalidCursor: o.cursor + 1 });
    }
    return reportBase(units, { scope: 'walk', items, filled, ctx, single, walk: { index: cur + 1, total: round.length }, walkMarker: round[cur].marker, invalidCursor: o.cursor });
  }

  /**
   * 넣을 값 목록과 결과 요약.
   * input: { fields, classes, mode: 'valid'|'invalid', scope: 'all'|'focused'|'walk', overwrite, focusedId,
   *          persona, settings, now, invalidCursor, walk: {marker}|null, pass: 1|2, onlyIds?: string[] }
   * onlyIds: 두 번째 채우기에서 채울 칸(새로 나타났거나 쓸 수 있게 된 칸). fields 는 화면 전체.
   * 실패면 { ok: false, reason }. reason: no-fields, no-empty-fields, no-focused-field, unknown-focused-field,
   * readonly-focused-field, no-invalid-value
   */
  function buildPlan(input) {
    const o = {
      mode: input.mode === 'invalid' ? 'invalid' : 'valid',
      scope: input.scope || 'all',
      overwrite: !!input.overwrite,
      focusedId: input.focusedId || null,
      cursor: Math.max(0, Math.floor(Number(input.invalidCursor) || 0)),
      walk: input.walk || null,
      pass: input.pass === 2 ? 2 : 1,
      onlyIds: Array.isArray(input.onlyIds) ? new Set(input.onlyIds) : null
    };
    const units = buildUnits(input.fields || [], input.classes || []);
    const ctx = { persona: input.persona, settings: input.settings || {}, now: input.now || new Date(), warnings: new Set() };
    ctx.passwords = formPasswords(units, ctx);
    if (o.scope === 'focused') return focusedPlan(units, ctx, o);
    if (o.scope === 'walk') return walkPlan(units, ctx, o);
    return allPlan(units, ctx, o);
  }

  globalThis.TvfPlan = Object.freeze({ TYPE_NAMES, buildPlan, displayName, markerOf });
})();
