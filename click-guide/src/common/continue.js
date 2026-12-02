/* 이어서 녹화: 이미 있는 가이드에 단계를 더 녹화한다 (서비스 워커가 쓰는 순수 함수)
 * - append  : 맨 끝에 이어서
 * - insert  : 넣을 자리(at) 앞뒤 단계 사이에 끼워 넣기 ("이 단계 뒤에 이어서 녹화" 는 at = 그 단계 번호 + 1)
 * - replace : 한 단계(at, replaceId)를 다시 녹화. 새로 녹화한 단계 중 그 단계와 같은 종류의 첫 단계가 자리를 갈음한다
 * 녹화하는 동안 새 단계는 시작 때 단계 수(baseCount)부터 번호를 받아 맨 뒤에 쌓이고, 녹화를 끝낼 때 arrangeContinued 로 자리를 잡는다. */
import { fieldClicksToMerge } from './steps.js';

const RECORDABLE_URL = /^(https?|file):/i;

/** 단계 종류: 'click' | 'value'(입력·목록) | 'navigate' | 'other'(메모·받은 화면). type 이 없는 예전 단계는 클릭 */
export function stepKind(step) {
  if (!step) return 'other';
  const t = step.type || 'click';
  if (t === 'click') return 'click';
  if (t === 'input' || t === 'select') return 'value';
  if (t === 'navigate') return 'navigate';
  return 'other';
}

/** 다시 녹화할 수 있는 단계인지 (메모와 받은 화면은 다시 할 동작이 없다) */
export function canRerecord(step) {
  return stepKind(step) !== 'other';
}

/** 다시 녹화하는 중에 이 단계로 녹화를 끝내도 되는지: 갈음할 단계와 같은 종류 */
export function isReplacement(targetKind, step) {
  return targetKind !== 'other' && stepKind(step) === targetKind;
}

const urlOf = (s) => (s && typeof s.url === 'string' && RECORDABLE_URL.test(s.url) ? s.url : '');

/** 녹화할 화면 주소: 그 자리에서 가장 가까운 단계의 주소 (앞쪽 먼저, 없으면 뒤쪽). 없으면 '' */
export function continueUrl(steps, { mode, at } = {}) {
  const list = sortByIndex(steps);
  if (!list.length) return '';
  let from;
  if (mode === 'replace') {
    // 화면 이동 단계의 주소는 도착한 화면이라, 그 앞 화면에서 시작해야 같은 이동을 다시 할 수 있다
    const i = clamp(at, 0, list.length - 1);
    from = stepKind(list[i]) === 'navigate' && i > 0 ? i - 1 : i;
  } else if (mode === 'insert') from = clamp(at, 0, list.length) - 1;
  else from = list.length - 1;
  for (let i = from; i >= 0; i--) if (urlOf(list[i])) return list[i].url;
  for (let i = Math.max(0, from + 1); i < list.length; i++) if (urlOf(list[i])) return list[i].url;
  return '';
}

/** 녹화를 끝낼 때 새 단계의 자리.
 * steps: 그 가이드의 지금 단계 전부. plan: { mode, baseCount, at, replaceId }
 * → { order: 최종 순서, drop: 지울 새 단계, added: 남긴 새 단계, replaced: 갈음된 원래 단계 | null, pick: 갈음한 새 단계 | null } */
export function arrangeContinued(steps, plan = {}) {
  const list = sortByIndex(steps);
  const base = Math.max(0, Number(plan.baseCount) || 0);
  const old = list.filter((s) => s.index < base);
  let added = list.filter((s) => s.index >= base);
  // 새로 녹화한 것끼리만 입력란 클릭을 합친다 (원래 단계는 사용자가 이미 다듬었을 수 있다)
  const merged = fieldClicksToMerge(added);
  added = added.filter((s) => !merged.includes(s));

  if (plan.mode === 'replace') {
    const target = old.find((s) => s.id === plan.replaceId) || null;
    const kind = stepKind(target);
    const pick = target ? added.find((s) => isReplacement(kind, s)) || null : null;
    if (!pick) return { order: old, drop: [...merged, ...added], added: [], replaced: null, pick: null };
    return {
      order: old.map((s) => (s === target ? pick : s)),
      drop: [...merged, ...added.filter((s) => s !== pick)],
      added: [pick],
      replaced: target,
      pick
    };
  }
  const at = plan.mode === 'insert' ? clamp(plan.at, 0, old.length) : old.length;
  return { order: [...old.slice(0, at), ...added, ...old.slice(at)], drop: merged, added, replaced: null, pick: null };
}

/** 다시 녹화한 단계에 남길 글: 사용자가 고쳤거나 AI 가 다듬은 글은 그대로 둔다. 그대로였으면 {} (새 자동 문장) */
export function replacementPatch(target) {
  if (!target) return {};
  if (target.edited) return { title: target.title || '', description: target.description || '', edited: true };
  if (target.aiEnhanced) return { title: target.title || '', description: target.description || '', aiEnhanced: true };
  return {};
}

function sortByIndex(steps) {
  return (Array.isArray(steps) ? steps.filter(Boolean) : []).slice().sort((a, b) => (a.index || 0) - (b.index || 0));
}

function clamp(n, lo, hi) {
  const v = Number.isFinite(Number(n)) ? Math.trunc(Number(n)) : hi;
  return Math.max(lo, Math.min(hi, v));
}
