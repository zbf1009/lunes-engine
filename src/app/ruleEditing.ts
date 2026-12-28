// SPDX-License-Identifier: MPL-2.0

import type { Fact, Project, Rule, RunState, Stat, Wheel, WheelItem } from '../core';
import { readWeight, wheelNumber, wheelTitle } from './wheelEditing';

export function readEffectNumber(kind: 'gain' | 'extra' | 'boost', text: string) {
  if (kind === 'boost') {
    const factor = readWeight(text);
    return factor !== undefined && factor > 0 && factor !== 1 ? factor : undefined;
  }
  if (!(kind === 'gain' ? /^[+-]?\d+$/ : /^\d+$/).test(text)) return undefined;
  const value = Number(text);
  return Number.isSafeInteger(value) && value !== 0 ? value : undefined;
}

export function statValue(stat: Stat, run: RunState, targetId?: string) {
  if (stat.scope !== 'target') return run.stats?.get(stat.id) ?? 0;
  return targetId === undefined ? undefined : run.entityStats?.get(targetId)?.get(stat.id) ?? 0;
}

export function readChoiceCount(text: string) {
  if (!/^\d+$/.test(text)) return undefined;
  const count = Number(text);
  return Number.isSafeInteger(count) && count >= 2 ? count : undefined;
}

export function rulesForWheel(project: Project, wheel: Wheel) {
  const groups = new Map<string, Rule[]>();
  if (project.rules?.length) {
    const ids = new Set(wheel.items.map((item) => item.id));
    for (const rule of project.rules) {
      if (!ids.has(rule.itemId)) continue;
      const group = groups.get(rule.itemId);
      if (group) group.push(rule);
      else groups.set(rule.itemId, [rule]);
    }
  }
  return groups;
}

export function ruleLocations(project: Project, affected: ReadonlySet<string>) {
  const targets: string[] = [];
  project.wheels.forEach((target, i) => {
    target.items.forEach((entry, j) => {
      if (affected.has(entry.id)) targets.push(`${wheelNumber(target, i)}「${wheelTitle(target)}」第 ${j + 1} 项「${entry.text || '空白选项'}」`);
    });
  });
  return targets;
}

// 删除前同时检查规则的作用对象和判定来源，避免仅清掉盘内的规则。
export function removalPlan(project: Project, wheel: Wheel, item?: WheelItem) {
  const removed = new Set(item ? [item.id] : wheel.items.map((entry) => entry.id));
  const nextRules: Rule[] = [];
  const affected = new Set<string>();
  let count = 0;
  for (const rule of project.rules ?? []) {
    if (removed.has(rule.itemId) || (rule.kind === 'result' && removed.has(rule.sourceItemId))) {
      count++;
      affected.add(rule.itemId);
    } else nextRules.push(rule);
  }
  const impact = count ? [`将同时移除 ${count} 条作品规则，影响：`, ...ruleLocations(project, affected)] : [];
  let next = count && project.version !== 1 ? { ...project, rules: nextRules } : project;
  if (!item && next.version === 3) {
    const flows = next.flows.map((flow, i) => {
      if (!flow.steps.some((step) => step.kind === 'wheel' && step.wheelId === wheel.id)) return flow;
      const steps = flow.steps.map((step, j) => {
        if (step.kind !== 'wheel' || step.wheelId !== wheel.id) return step;
        impact.push(`第 ${i + 1} 个流程「${flow.name || '未命名流程'}」第 ${j + 1} 步将需要重新指定转盘。`);
        return { ...step, wheelId: '' };
      });
      return { ...flow, steps };
    });
    next = { ...next, flows };
  }
  return { impact: impact.join('\n'), project: next };
}

// 改归属不推断旧值应该送给谁，也不能在切回时复活旧值。
function changedScopes(before: (Fact | Stat)[] | undefined, after: (Fact | Stat)[] | undefined) {
  if (!before?.length || before === after) return;
  const scopes = new Map(after?.map((entry) => [entry.id, entry.scope]));
  return before.filter((entry) => !scopes.has(entry.id) || entry.scope !== scopes.get(entry.id));
}

export function changeRules(project: Project, run: RunState, rules: Rule[], facts: Fact[], stats = project.stats) {
  let next: Project;
  if (project.version === 3 || stats?.length || facts.some((fact) => fact.scope === 'target') ||
    rules.some(({ kind }) => kind === 'redraw' || kind === 'gain' || kind === 'extra' || kind === 'boost')) {
    next = { ...project, version: 3, rules, facts, entities: project.entities ?? [], flows: project.flows ?? [] };
    if (stats) next.stats = stats;
  } else next = { version: 2, wheels: project.wheels, rules, facts };

  const resetFacts = changedScopes(project.facts, facts);
  const resetStats = changedScopes(project.stats, stats);
  if (!resetFacts?.length && !resetStats?.length) return { project: next, run };
  const updated = { ...run };
  if (resetFacts?.length) {
    const shared = new Set(run.facts);
    const entityFacts = new Map(run.entityFacts);
    for (const fact of resetFacts) {
      shared.delete(fact.id);
      for (const [id, values] of entityFacts) {
        if (!values.has(fact.id)) continue;
        const kept = new Set(values);
        kept.delete(fact.id);
        if (kept.size) entityFacts.set(id, kept);
        else entityFacts.delete(id);
      }
    }
    updated.facts = shared;
    updated.entityFacts = entityFacts;
  }
  if (resetStats?.length) {
    if (run.stats) {
      const shared = new Map(run.stats);
      for (const stat of resetStats) shared.delete(stat.id);
      updated.stats = shared;
    }
    if (run.entityStats) {
      const entityStats = new Map(run.entityStats);
      for (const [id, values] of entityStats) {
        if (!resetStats.some((stat) => values.has(stat.id))) continue;
        const kept = new Map(values);
        for (const stat of resetStats) kept.delete(stat.id);
        if (kept.size) entityStats.set(id, kept);
        else entityStats.delete(id);
      }
      updated.entityStats = entityStats;
    }
  }
  return { project: next, run: updated };
}

export function forgetResult(run: RunState, wheelId: string, itemId?: string) {
  const last = run.results.get(wheelId);
  if (!last || (itemId && last !== itemId)) return run;
  const results = new Map(run.results);
  results.delete(wheelId);
  return { ...run, results };
}
