// SPDX-License-Identifier: MPL-2.0

import type { Fact, Project, Rule, RunState, Wheel, WheelItem } from '../core';
import { wheelNumber, wheelTitle } from './wheelEditing';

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
  const targets: string[] = [];
  if (count) project.wheels.forEach((target, i) => {
    target.items.forEach((entry, j) => {
      if (affected.has(entry.id)) targets.push(`${wheelNumber(target, i)}「${wheelTitle(target)}」第 ${j + 1} 项「${entry.text || '空白选项'}」`);
    });
  });
  const impact = count ? [`将同时移除 ${count} 条作品规则，影响：`, ...targets] : [];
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

export function changeRules(project: Project, run: RunState, rules: Rule[], facts: Fact[]) {
  const next: Project = project.version === 3 ? { ...project, rules, facts }
    : facts.some((fact) => fact.scope === 'target') || rules.some((rule) => rule.kind === 'redraw')
      ? { version: 3, wheels: project.wheels, rules, facts, entities: [], flows: [] }
      : { version: 2, wheels: project.wheels, rules, facts };
  if (!project.facts || project.facts === facts) return { project: next, run };

  // 改归属不推断原事实应该送给谁，也不能在切回时复活旧值。
  const scopes = new Map(facts.map((fact) => [fact.id, fact.scope]));
  const reset = project.facts.filter((fact) => !scopes.has(fact.id) || fact.scope !== scopes.get(fact.id));
  if (!reset.length) return { project: next, run };
  const shared = new Set(run.facts);
  const entityFacts = new Map(run.entityFacts);
  for (const fact of reset) {
    shared.delete(fact.id);
    for (const [id, values] of entityFacts) {
      if (!values.has(fact.id)) continue;
      const kept = new Set(values);
      kept.delete(fact.id);
      if (kept.size) entityFacts.set(id, kept);
      else entityFacts.delete(id);
    }
  }
  return { project: next, run: { ...run, facts: shared, entityFacts } };
}

export function forgetResult(run: RunState, wheelId: string, itemId?: string) {
  const last = run.results.get(wheelId);
  if (!last || (itemId && last !== itemId)) return run;
  const results = new Map(run.results);
  results.delete(wheelId);
  return { ...run, results };
}
