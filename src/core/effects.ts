// SPDX-License-Identifier: MPL-2.0

import type { Draw, Fact, RunState, Stat, WheelItem } from './index.ts';

export const maxExtras = 32;
export type Extra = Readonly<{ remaining: number; used: number; source: string }>;

function byId<T extends { id: string }>(entries: readonly T[]) {
  const index = new Map<string, T>();
  for (const entry of entries) index.set(entry.id, entry);
  return index;
}

// 只修改本次结算触及的集合。全部效果可提交时，才同时替换结果、事实和属性。
export function settle(draw: Extract<Draw, { status: 'ready' | 'waiting' }>, item: WheelItem): Draw {
  const { project, wheel, preview, count, options, run } = draw;
  const { targetId } = preview;
  const chain = draw.status === 'ready' ? draw.chain : undefined;
  const used = chain ? chain.used + 1 : 0;
  let remaining = chain ? chain.remaining - 1 : 0;
  let source = chain?.source;
  let facts: Set<string> | undefined;
  let owned: Set<string> | undefined;
  let stats: Map<string, number> | undefined;
  let ownedStats: Map<string, number> | undefined;
  let changes: string[] | undefined;
  let target: string | undefined;

  function owner(scoped: boolean) {
    if (!scoped) return '本局';
    if (!target) {
      const index = project.entities!.findIndex(entity => entity.id === targetId);
      target = `第 ${index + 1} 个目标「${project.entities![index].name.trim() || '未命名目标'}」`;
    }
    return target;
  }

  function write(fact: Fact, value: boolean, reason: string, consume = false) {
    const scoped = fact.scope === 'target';
    const current = scoped ? owned ?? run.entityFacts.get(targetId!) : facts ?? run.facts;
    if ((current?.has(fact.id) ?? false) === value) return;
    const changed = scoped ? owned ??= new Set(current) : facts ??= new Set(current);
    if (value) changed.add(fact.id);
    else changed.delete(fact.id);
    const action = consume ? '消耗' : value ? '确立' : '取消';
    (changes ??= []).push(`${owner(scoped)}${action}事实「${fact.name.trim() || '未命名事实'}」（${reason}）`);
  }

  // 先消费本盘实际使用的修正，再按所选项的规则写入；同一事实可在本次重新确立。
  if (preview.consumptions) {
    for (const [fact, reason] of preview.consumptions) write(fact, false, reason, true);
  }
  if (project.rules) {
    let factIndex: Map<string, Fact> | undefined;
    let statIndex: Map<string, Stat> | undefined;
    for (let i = 0; i < project.rules.length; i++) {
      const rule = project.rules[i];
      if (rule.itemId !== item.id) continue;
      if (rule.kind === 'set') {
        factIndex ??= byId(project.facts);
        write(factIndex.get(rule.factId)!, rule.value, `第 ${i + 1} 条规则`);
      } else if (rule.kind === 'gain') {
        statIndex ??= byId(project.stats!);
        const stat = statIndex.get(rule.statId)!;
        const scoped = stat.scope === 'target';
        const current = scoped ? ownedStats ?? run.entityStats?.get(targetId!) : stats ?? run.stats;
        const before = current?.get(stat.id) ?? 0;
        const after = before + rule.amount;
        const label = `${owner(scoped)}属性「${stat.name.trim() || '未命名属性'}」`;
        if (!Number.isSafeInteger(after)) {
          const problem = `第 ${i + 1} 条规则使${label}超出安全整数范围，本次未结算`;
          return { project, wheel, preview, run, count, options, status: 'blocked', problem };
        }
        const changed = scoped ? ownedStats ??= new Map(current) : stats ??= new Map(current);
        changed.set(stat.id, after);
        (changes ??= []).push(`${label}：${before} → ${after}（第 ${i + 1} 条规则）`);
      } else if (rule.kind === 'extra') {
        const grant = `选项「${item.text.trim() || '空白选项'}」的第 ${i + 1} 条规则`;
        if (!Number.isSafeInteger(remaining + rule.count)) {
          const problem = `${grant}使追加抽取次数超出安全整数范围，本次未结算`;
          return { project, wheel, preview, run, count, options, status: 'blocked', problem };
        }
        // 首次越过上限的规则就是第 33 次的来源；后续命中不得将其覆盖。
        if (remaining <= maxExtras - used) source = grant;
        remaining += rule.count;
        (changes ??= []).push(`追加抽取 ${rule.count} 次（${grant}）`);
      }
    }
  }

  const next: RunState = { ...run };
  if (run.results.get(wheel.id) !== item.id) next.results = new Map(run.results).set(wheel.id, item.id);
  if (facts) next.facts = facts;
  if (owned) {
    const updated = new Map(run.entityFacts);
    if (owned.size) updated.set(targetId!, owned);
    else updated.delete(targetId!);
    next.entityFacts = updated;
  }
  if (stats) next.stats = stats;
  if (ownedStats) next.entityStats = new Map(run.entityStats).set(targetId!, ownedStats);
  const extra = remaining ? { remaining, used, source: source! } : undefined;
  return { project, wheel, preview, count, options, status: 'done', run: next, extra, changes };
}
